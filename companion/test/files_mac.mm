// Breaks every rule about files on a Mac, one after the other, with made-up files in a folder of its own that it removes again.
// The home folder and the drives are made up too, so nobody's files are looked at. Usage: FilesTest
#import <Foundation/Foundation.h>
#include "../src/files.h"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdarg>
#include <dirent.h>
#include <dlfcn.h>
#include <fcntl.h>
#include <filesystem>
#include <set>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <thread>
#include <unistd.h>

// ---- Between the companion and macOS: what it opens, a file that is only in iCloud, and a folder about which macOS asks the user

static std::mutex opened_lock;
static std::string opened;
static std::atomic<bool> asking {false};
extern "C" int open (const char* path, int how, ...) {
	va_list more;
	va_start (more, how);
	int mode = how & O_CREAT ? va_arg (more, int) : 0;
	va_end (more);
	{ std::lock_guard<std::mutex> guard (opened_lock); opened += std::string (path) + "\n"; }
	return reinterpret_cast<int (*) (const char*, int, ...)> (dlsym (RTLD_NEXT, "open")) (path, how, mode);
}
static void only_in_cloud (const char* path, struct stat* about) { if (strstr (path, "cloud")) about->st_flags |= SF_DATALESS; }
extern "C" int lstat (const char* path, struct stat* about) {
	return fstatat (AT_FDCWD, path, about, AT_SYMLINK_NOFOLLOW);
}
extern "C" int fstatat (int folder, const char* path, struct stat* about, int how) {
	static auto real = reinterpret_cast<int (*) (int, const char*, struct stat*, int)> (dlsym (RTLD_NEXT, "fstatat"));
	int result = real (folder, path, about, how);
	if (!result) only_in_cloud (path, about);
	return result;
}
extern "C" DIR* fdopendir (int folder) {
	char path[PATH_MAX];
	if (asking && !fcntl (folder, F_GETPATH, path) && strstr (path, "Slow")) std::this_thread::sleep_for (std::chrono::seconds (3));
	return reinterpret_cast<DIR* (*) (int)> (dlsym (RTLD_NEXT, "fdopendir")) (folder);
}

// ---- Tools

static int wrong;
static void check (bool right, const std::string& what) {
	printf ("%s  %s\n", right ? "ok" : "WRONG", what.c_str ());
	if (!right) wrong++;
}
static std::string top, home, drive;
static const std::string WAVE = "RIFF    WAVE", ZIPPED = "\x1f\x8b          ";
static std::string put (const std::string& path, const std::string& data = WAVE + "inside") {
	std::filesystem::create_directories (path.substr (0, path.rfind ('/')));
	FILE* to = fopen (path.c_str (), "wb");
	fwrite (data.data (), 1, data.size (), to);
	fclose (to);
	return path;
}
/** What a page gets for this path, or "no". */
static std::string answer (bool there, uint64_t size, bool read, const Bytes& part) {
	if (there != read || (there && size != part.size ())) return "two answers";
	return there ? std::string (part.begin (), part.end ()) : "no";
}
static std::string song (const std::string& path) {
	uint64_t size = 0;
	Bytes part;
	bool there = audio_size (path, size);
	return answer (there, size, audio_part (path, 0, part), part);
}
static std::string sample (const std::string& folder, const std::string& path) {
	uint64_t size = 0;
	Bytes part;
	bool there = sample_size (folder, path, size);
	return answer (there, size, sample_part (folder, path, 0, part), part);
}
/** Whether it was refused without being opened. */
static bool untouched (const std::string& path) {
	{ std::lock_guard<std::mutex> guard (opened_lock); opened.clear (); }
	auto result = song (path);
	std::lock_guard<std::mutex> guard (opened_lock);
	return result == "no" && opened.empty ();
}
/** The paths of all sets, in the order in which they come, from the made-up folder on. */
static std::vector<std::string> sets () {
	std::string text;
	find_sets ([&text] (const std::string& some) { text += some; return true; });
	std::vector<std::string> all;
	const std::string before = "{\"path\":\"" + top + "/";
	for (size_t at = 0; (at = text.find (before, at)) != std::string::npos;) {
		at += before.size ();
		all.push_back (text.substr (at, text.find ('"', at) - at));
	}
	return all;
}
static std::set<std::string> samples (const std::string& folder) {
	std::string text;
	list_samples (folder, [&text] (const std::string& some) { text += some.empty () ? "" : some + ","; return true; });
	std::set<std::string> all;
	for (size_t at = 0, end; (end = text.find ("\",", at)) != std::string::npos; at = end + 2) all.insert (text.substr (at + 1, end - at - 1));
	return all;
}
static double seconds (const std::function<void ()>& work) {
	auto start = std::chrono::steady_clock::now ();
	work ();
	return std::chrono::duration<double> (std::chrono::steady_clock::now () - start).count ();
}
static std::string rounded (double number) { char text[32]; snprintf (text, sizeof text, "%.2f s", number); return text; }

// ---- The rules

static void about_songs () {
	auto kick = put (home + "/Söngs/Kick (1).WAV");
	const auto good = WAVE + "inside";
	check (song (kick) == good, "a song's file is read");
	check (song (home + "/SÖNGS/kick (1).wav") == good && song (home + "/So\xCC\x88ngs/Kick (1).WAV") == good, "also with other capitals, or an accent that is written in another way");
	put (home + "/Söngs/secret.txt");
	put (home + "/Söngs/fake.wav", "a password, not audio");
	put (home + "/Söngs/small.wav", "RIFF");
	put (home + "/Söngs/noending");
	put (home + "/Söngs/other.aif");
	bool all = true;
	for (std::string path : {"secret.txt", "fake.wav", "small.wav", "noending", "other.aif", "none.wav"}) all = all && song (home + "/Söngs/" + path) == "no";
	check (all, "not without the ending and the beginning of the same kind of audio");
	all = true;
	for (auto& path : std::vector<std::string> {"", "/", "kick.wav", "." + kick, home + "/Söngs/../Söngs/Kick (1).WAV", home + "/Söngs/./Kick (1).WAV", home + "//Söngs/Kick (1).WAV", "/" + kick, kick + "/",
		kick + "\n", kick + std::string ("\0.wav", 5), kick + "/..namedfork/rsrc", "file://" + kick, "~/Söngs/Kick (1).WAV", ":Söngs:Kick (1).WAV", "C:Kick (1).WAV", "/" + std::string (5000, 'x') + ".wav"}) all = all && song (path) == "no";
	check (all, "only whole paths, without a way up");

	symlink ((home + "/Söngs/secret.txt").c_str (), (home + "/Söngs/link.wav").c_str ());
	symlink (kick.c_str (), (home + "/Söngs/good.wav").c_str ());
	symlink ("b.wav", (home + "/Söngs/a.wav").c_str ());
	symlink ("a.wav", (home + "/Söngs/b.wav").c_str ());
	symlink ("/dev/zero", (home + "/Söngs/zero.wav").c_str ());
	check (song (home + "/Söngs/link.wav") == "no", "a link named .wav does not lead to a file of another kind");
	check (song (home + "/Söngs/good.wav") == good, "a link to audio is followed");
	check (untouched (home + "/Söngs/a.wav"), "a loop of links ends");

	mkfifo ((home + "/Söngs/pipe.wav").c_str (), 0600);
	int plug = socket (AF_UNIX, SOCK_STREAM, 0);
	sockaddr_un address {};
	address.sun_family = AF_UNIX;
	// The path of a socket has to be short.
	chdir ((home + "/Söngs").c_str ());
	strcpy (address.sun_path, "socket.wav");
	bind (plug, reinterpret_cast<sockaddr*> (&address), sizeof address);
	chdir ("/");
	mkdir ((home + "/Söngs/folder.wav").c_str (), 0700);
	struct stat about;
	stat (home.c_str (), &about);
	auto by_number = "/.vol/" + std::to_string (about.st_dev) + "/" + std::to_string (about.st_ino) + "/Söngs/Kick (1).WAV";
	all = !access (by_number.c_str (), R_OK);
	double took = seconds ([&] {
		for (auto& path : {home + "/Söngs/pipe.wav", home + "/Söngs/socket.wav", home + "/Söngs/folder.wav", home + "/Söngs/zero.wav", std::string ("/dev/zero"), std::string ("/dev/fd/0.wav"), std::string ("/DEV/null"), by_number,
			std::string ("/net/example.test/a.wav"), std::string ("/home/someone/a.wav"), std::string ("/System/Volumes/Data/home/someone/a.wav")}) all = all && untouched (path);
	});
	check (all && took < 1, "a pipe, a socket, a folder, a device, a file by its number and another computer are refused, and never opened");
	put (home + "/Söngs/cloud.wav");
	check (untouched (home + "/Söngs/cloud.wav"), "a file that is only in iCloud is not there, and is not opened");

	uint64_t size;
	Bytes part;
	auto big = put (home + "/Söngs/big.wav", WAVE + std::string (PART, 'x') + "end");
	check (audio_size (big, size) && size == PART + 15 && audio_part (big, 0, part) && part.size () == PART && audio_part (big, PART, part) && part.size () == 15 &&
		audio_part (big, size, part) && part.empty () && audio_part (big, UINT64_MAX, part) && part.empty (), "a long file comes in parts, and nothing after its end");
}

/** Before the user has said yes there must be no question of macOS. */
static void about_questions () {
	std::vector<std::string> asked;
	for (std::string folder : {"Desktop", "Documents", "Downloads", "Library/Mobile Documents"}) asked.push_back (put (home + "/" + folder + "/a.wav"));
	asked.push_back (put (drive + "/a.wav"));
	asked.push_back (home + "/DOCUMENTS/a.wav");
	symlink ((home + "/Documents").c_str (), (home + "/Söngs/way").c_str ());
	symlink (asked[1].c_str (), (home + "/Söngs/way.wav").c_str ());
	asked.push_back (home + "/Söngs/way/a.wav");
	asked.push_back (home + "/Söngs/way.wav");
	auto set = put (home + "/Söngs/Söng.als", ZIPPED);
	bool all = song (set) == "no";
	for (auto& path : asked) all = all && untouched (path);
	check (all, "before a yes, the folders that macOS asks about are not opened, and no set is read");
	allow_sets (true);
	all = song (set) == ZIPPED;
	for (auto& path : asked) all = all && song (path) == WAVE + "inside";
	check (all, "after a yes they are read");
	allow_sets (false);
	check (song (set) == "no" && untouched (asked[1]), "and no longer after it was taken back");
	allow_sets (true);
}

static void about_drives () {
	auto there = put (drive + "/Album/snare.wav");
	auto here = put (home + "/Album/hat.wav");
	const auto good = WAVE + "inside";
	check (song (top + "/drives/Old name/Album/snare.wav") == good && song ("/Album/snare.wav") == good, "a drive may have another name now");
	check (song (top + "/drives/Old name" + here) == good, "or be the one of the Mac");
	auto old = "Macintosh HD" + here;
	std::replace (old.begin (), old.end (), '/', ':');
	check (song (old) == good && song ("Old name:Album:snare.wav") == good, "the old form with : is understood");
	put (home + "/Album/a:b.wav");
	check (song (old.substr (0, old.size () - 7) + "a/b.wav") == good, "with a / in a name");
	check (song ("Old name:Album::Album:snare.wav") == "no", "but no way up in it");
	check (song ("C:\\Album\\snare.wav") == good && song ("D:/Album/snare.wav") == good, "so are paths of Windows");
	check (song ("C:\\Album\\..\\Album\\snare.wav") == "no" && song ("\\\\server\\Album\\snare.wav") == "no", "but no way up, and no other computer");
}

static void about_the_search () {
	put (home + "/Music/1/2/3/4/5/deep in music.als", ZIPPED);
	put (home + "/Documents/document.als", ZIPPED);
	put (home + "/Desktop/desktop.ALS", ZIPPED);
	put (home + "/Projects/A Project v1.2/project.als", ZIPPED);
	put (home + "/Downloads/1/2/3/4/5/6/deep.als", ZIPPED);
	put (home + "/high.als", ZIPPED);
	put (drive + "/on the drive.als", ZIPPED);
	put (drive + "/Folder/Library/fine.als", ZIPPED);
	for (std::string path : {"Library/no.als", "Applications/no.als", ".hidden/no.als", "Projects/.no.als", "Projects/Some.app/Contents/no.als", "Projects/Song.logicx/no.als", "Projects/node_modules/no.als", "Projects/AppData/no.als",
		"Projects/Thing.other/Contents/no.als", "Projects/no.als.txt", "Projects/no cloud.als", "Projects/Hidden/no.als", "Projects/Closed/no.als"}) put (home + "/" + path, ZIPPED);
	for (std::string path : {"Library/no.als", "System/no.als", "Applications/no.als", "Backups.backupdb/no.als"}) put (drive + "/" + path, ZIPPED);
	put (home + "/Projects/Thing.other/Contents/Info.plist");
	mkdir ((home + "/Projects/no folder.als").c_str (), 0700);
	mkfifo ((home + "/Projects/no pipe.als").c_str (), 0600);
	chflags ((home + "/Projects/Hidden").c_str (), UF_HIDDEN);
	chmod ((home + "/Projects/Closed").c_str (), 0);
	symlink ((home + "/high.als").c_str (), (home + "/Projects/no link.als").c_str ());
	symlink (home.c_str (), (home + "/Projects/round").c_str ());
	symlink ("/", (top + "/drives/Macintosh HD").c_str ());
	auto found = sets ();
	const std::vector<std::string> want {"home/Music/1/2/3/4/5/deep in music.als", "home/Documents/document.als", "home/Desktop/desktop.ALS", "home/high.als", "home/Projects/A Project v1.2/project.als", "home/Downloads/1/2/3/4/5/6/deep.als",
		"drives/Drive/on the drive.als", "drives/Drive/Folder/Library/fine.als"};
	std::vector<std::string> mine;
	for (auto& path : found) if (path != "home/Söngs/Söng.als") mine.push_back (path);
	check (mine == want && found.size () == want.size () + 1, "sets are found once each: music, documents and desktop first, then the home folder, then the drives, high ones before deep ones");
	if (mine != want) for (auto& path : found) printf ("       %s\n", path.c_str ());
	check (std::none_of (found.begin (), found.end (), [] (const std::string& path) { return path.find ("/no") != std::string::npos; }),
		"not in Library, System, Applications, programs, bundles, hidden or closed folders, nor by links, nor what is only in iCloud");
	chmod ((home + "/Projects/Closed").c_str (), 0700);

	put (home + "/Music/Slow/a.als", ZIPPED);
	asking = true;
	int calls = 0;
	double took = seconds ([&] { find_sets ([&] (const std::string&) { return ++calls < 3; }); });
	check (took < 1, "the search ends while a question of macOS is open: " + rounded (took));
	std::this_thread::sleep_for (std::chrono::seconds (4));
	asking = false;
}

static void about_samples () {
	auto packs = home + "/Documents/Packs";
	put (packs + "/Ünï (1)/kick.wav");
	put (packs + "/loop.MP3", "ID3 123456789");
	for (std::string path : {"notes.txt", ".hidden.wav", ".hidden/a.wav", "Some.app/Contents/a.wav"}) put (packs + "/" + path);
	put (packs + "/fake.wav", "a password, not audio");
	auto outside = put (home + "/Documents/Packs 2/outside.wav", WAVE + "outside");
	symlink (outside.c_str (), (packs + "/link.wav").c_str ());
	symlink ("../Packs 2", (packs + "/linked").c_str ());
	symlink ("Ünï (1)/kick.wav", (packs + "/within.wav").c_str ());
	symlink (packs.c_str (), (packs + "/round").c_str ());
	mkfifo ((packs + "/pipe.wav").c_str (), 0600);
	allow_sets (false);
	check (samples (packs) == std::set<std::string> {"Ünï (1)/kick.wav", "loop.MP3", "fake.wav"}, "a chosen folder is listed: no links, nothing hidden, no programs, no other files");
	check (sample (packs, "Ünï (1)/kick.wav") == WAVE + "inside" && sample (packs, "ünï (1)/KICK.wav") == WAVE + "inside" && sample (packs, "within.wav") == WAVE + "inside", "its files are read, though it lies in the documents and nobody has said yes to sets");
	bool all = true;
	for (std::string path : {"link.wav", "linked/outside.wav", "../Packs 2/outside.wav", "Ünï (1)/../loop.MP3", "/Ünï (1)/kick.wav", "pipe.wav", "notes.txt", "fake.wav", "", "none.wav"}) all = all && sample (packs, path) == "no";
	check (all && sample (packs, outside) == "no", "nothing outside of it is, nor what is no audio");
	symlink (packs.c_str (), (home + "/chosen").c_str ());
	check (is_folder (home + "/chosen") && samples (home + "/chosen").size () == 3 && sample (home + "/chosen", "loop.MP3") != "no" && sample (home + "/chosen", "link.wav") == "no", "the same for a folder that was chosen by a link");
	check (is_folder (drive) && is_folder (packs) && !is_folder (outside) && !is_folder (packs + "/none") && !is_folder ("/dev") && !is_folder ("/dev/fd") && !is_folder ("/net") && !is_folder ("") && !is_folder ("Packs"), "only folders on drives of this computer are taken");

	// Another program puts a link in the place of a file and of a folder, again and again, while they are read.
	auto swap = [&packs] (const std::string& name, const std::string& to) { symlink (to.c_str (), (packs + "/.swap").c_str ()); renamex_np ((packs + "/.swap").c_str (), (packs + "/" + name).c_str (), RENAME_SWAP); };
	put (packs + "/Swapped/outside.wav");
	put (packs + "/swapped.wav");
	for (std::string name : {"swapped.wav", "Swapped"}) {
		std::atomic<bool> stop {false};
		std::atomic<int> swaps {0};
		swap (name, name == "Swapped" ? "../Packs 2" : outside);
		std::thread other ([&] { while (!stop) { renamex_np ((packs + "/.swap").c_str (), (packs + "/" + name).c_str (), RENAME_SWAP); swaps++; } });
		int good = 0, refused = 0, bad = 0;
		for (auto end = std::chrono::steady_clock::now () + std::chrono::milliseconds (1500); std::chrono::steady_clock::now () < end;) {
			Bytes part;
			bool read = sample_part (packs, name == "Swapped" ? "Swapped/outside.wav" : name, 0, part);
			std::string text (part.begin (), part.end ());
			(!read ? refused : text == WAVE + "inside" ? good : bad)++;
		}
		stop = true;
		other.join ();
		check (!bad && good && refused, "a link that takes the place of a " + std::string (name == "Swapped" ? "folder" : "file") + " while it is read never leads outside: " + std::to_string (swaps) + " swaps, " + std::to_string (good) + " read, " + std::to_string (refused) + " refused");
		std::filesystem::remove_all (packs + "/.swap");
	}
}

static void about_many () {
	auto many = home + "/Many";
	mkdir (many.c_str (), 0700);
	auto file = put (many + "/first.wav");
	for (int i = 0; i < 100; i++) {
		auto folder = many + "/" + std::to_string (i);
		mkdir (folder.c_str (), 0700);
		// Half of them in one folder. A second name for one file is made faster than another file.
		for (int k = 0; k < (i ? 505 : 50000); k++) link (file.c_str (), (folder + "/" + std::to_string (k) + (k % 2 ? ".wav" : ".als")).c_str ());
	}
	size_t count = 0;
	double took = seconds ([&] { count = samples (many).size (); });
	check (count == 1 + 25000 + 99 * 252, "in 100,000 files the " + std::to_string (count) + " with audio names are listed, in " + rounded (took));
	allow_sets (true);
	took = seconds ([&] { count = sets ().size (); });
	check (count > 25000 + 99 * 252, "and " + std::to_string (count) + " sets, in " + rounded (took));
	took = seconds ([&] { find_sets ([] (const std::string& some) { return some.empty (); }); });
	double listed = seconds ([&] { list_samples (many, [] (const std::string&) { return false; }); });
	check (took < 1 && listed < 1, "both end at once when they are told to: " + rounded (took) + ", " + rounded (listed));
}

int main () { @autoreleasepool {
	char made[] = "/tmp/bloodline-files-XXXXXX";
	char real[PATH_MAX];
	if (!mkdtemp (made) || !realpath (made, real)) return 1;
	top = real;
	home = top + "/home";
	drive = top + "/drives/Drive";
	setenv ("CFFIXED_USER_HOME", home.c_str (), 1);
	setenv ("BLOODLINE_DRIVES", (top + "/drives").c_str (), 1);
	put (home + "/.made");
	put (drive + "/.made");
	if (!realpath (NSHomeDirectory ().fileSystemRepresentation, real) || home != real) { puts ("The home folder is not the made-up one"); return 1; }
	about_songs ();
	about_questions ();
	about_drives ();
	// If the drives were not the made-up ones, the search would go through real ones.
	if (!wrong) {
		about_the_search ();
		about_samples ();
		about_many ();
	}
	std::filesystem::remove_all (top);
	printf ("%s\n", wrong ? "Something is WRONG" : "All right");
	return wrong ? 1 : 0;
} }
