// Hands a page the audio files that a song names, the Live sets that it finds, and the audio files in the folders that the user
// chose. It lists nothing else and never writes. The rules are in docs/design/companion.md.
#include "system.h"
#include "../files.h"
#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <deque>
#include <dirent.h>
#include <fcntl.h>
#include <set>
#include <sys/mount.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>

static std::atomic<bool> sets_allowed {false};
void allow_sets (bool on) { sets_allowed = on; }

/** The kind of audio in the first twelve bytes, by the endings such files have; empty for anything else. */
static std::string endings (const unsigned char* b) {
	auto is = [b] (int at, const char* word) { return !memcmp (b + at, word, 4); };
	if ((is (0, "RIFF") || is (0, "RF64")) && is (8, "WAVE")) return ".wav.wave.bwf.";
	if (is (0, "FORM") && (is (8, "AIFF") || is (8, "AIFC"))) return ".aif.aiff.aifc.";
	if (is (0, "fLaC")) return ".flac.";
	if (is (0, "OggS")) return ".ogg.oga.opus.";
	if (b[0] == 0x1F && b[1] == 0x8B && sets_allowed) return ".als.";
	if (is (4, "ftyp")) return ".m4a.m4b.mp4.";
	if (!memcmp (b, "ID3", 3) || (b[0] == 0xFF && (b[1] & 0xE6) == 0xE2)) return ".mp3.";
	return "";
}
/** `.wav.` for `a/Kick.WAV`. No kind of audio has the one for a name without an ending. */
static std::string ending (const std::string& path) {
	auto name = last_name (path);
	auto dot = name.rfind ('.');
	auto text = dot == std::string::npos ? "?" : name.substr (dot) + ".";
	std::transform (text.begin (), text.end (), text.begin (), [] (unsigned char c) { return static_cast<char> (tolower (c)); });
	return text;
}
static bool among (const std::string& name, std::initializer_list<const char*> names) {
	return std::any_of (names.begin (), names.end (), [&] (const char* one) { return !strcasecmp (one, name.c_str ()); });
}

/** For this thread: what is only in iCloud is not there, instead of being downloaded. */
static void no_downloads () { setiopolicy_np (IOPOL_TYPE_VFS_MATERIALIZE_DATALESS_FILES, IOPOL_SCOPE_THREAD, IOPOL_MATERIALIZE_DATALESS_FILES_OFF); }

// ---- Places

/** Where macOS shows the drives. A build for tests may be given made-up ones when it is started, which no page can do. */
static std::string drives_folder () {
#ifdef MADE_UP_DRIVES
	if (auto* folder = getenv ("BLOODLINE_DRIVES")) return folder;
#endif
	return "/Volumes";
}

/** What macOS has in its list, without asking a drive or a computer that may not answer. */
static std::vector<struct statfs> mounted () {
	std::vector<struct statfs> all (static_cast<size_t> (std::max (0, getfsstat (nullptr, 0, MNT_NOWAIT))) + 8);
	all.resize (static_cast<size_t> (std::max (0, getfsstat (all.data (), static_cast<int> (all.size () * sizeof all[0]), MNT_NOWAIT))));
	return all;
}
static bool is_local (const struct statfs& drive) { return drive.f_flags & MNT_LOCAL && strcmp (drive.f_fstypename, "devfs") && strcmp (drive.f_fstypename, "autofs"); }

/** The drives of this computer beside its own. */
static std::vector<std::string> drives () {
	std::vector<std::string> all;
	auto folder = drives_folder () + "/";
	if (folder == "/Volumes/") {
		for (auto& one : mounted ()) if (is_local (one) && !(one.f_flags & MNT_DONTBROWSE) && !strncmp (one.f_mntonname, folder.c_str (), folder.size ())) all.push_back (one.f_mntonname);
	} else if (DIR* list = opendir (folder.c_str ())) {
		while (auto* one = readdir (list)) if (one->d_type == DT_DIR && one->d_name[0] != '.') all.push_back (folder + one->d_name);
		closedir (list);
	}
	std::sort (all.begin (), all.end ());
	return all;
}

/** Without a look at the drive: whether a path leads to devices, to files by their number, or to another computer. */
static bool is_elsewhere (const std::string& path) {
	auto below = [&path] (const char* top) {
		auto size = strlen (top);
		return !strncasecmp (path.c_str (), top, size) && (path.size () == size || path[size] == '/');
	};
	for (auto top : {"/dev", "/.vol", "/net", "/home", "/Network"}) if (below (top)) return true;
	for (auto& one : mounted ()) if (!is_local (one) && below (one.f_mntonname)) return true;
	return false;
}

/** Whether macOS may ask the user before a program reads there. The names may be written in other ways, so the folders themselves are compared. */
static bool macos_asks (const std::string& path) {
	std::set<std::pair<dev_t, ino_t>> places;
	struct stat about;
	std::string home = NSHomeDirectory ().fileSystemRepresentation;
	auto all = drives ();
	for (auto name : {"/Desktop", "/Documents", "/Downloads", "/Library"}) all.push_back (home + name);
	for (auto& one : all) if (!stat (one.c_str (), &about)) places.insert ({about.st_dev, about.st_ino});
	// From the top on, so that nothing below such a place is touched.
	for (auto end = path.find ('/', 1); ; end = path.find ('/', end + 1)) {
		if (stat (path.substr (0, end).c_str (), &about)) return false;
		if (places.count ({about.st_dev, about.st_ino})) return true;
		if (end == std::string::npos) return false;
	}
}

/** Where an open file or folder really is, with its names as they are on the drive; empty if macOS does not say. */
static std::string real_path (int file) {
	char path[PATH_MAX];
	return fcntl (file, F_GETPATH, path) ? "" : path;
}

/** No part may be empty, lead up or lead into a file. */
static bool is_whole (const std::string& path) {
	if (path.size () < 2 || path[0] != '/' || path.size () > 4096) return false;
	if (std::any_of (path.begin (), path.end (), [] (unsigned char c) { return c < 32; })) return false;
	for (size_t at = 0; at < path.size ();) {
		auto end = std::min (path.find ('/', at + 1), path.size ());
		if (among (path.substr (at + 1, end - at - 1), {"", ".", "..", "..namedfork"})) return false;
		at = end;
	}
	return true;
}

/** Where a file may be that a song has at `path`: there, and at the same place on the other drives. Empty for a path of any other form. */
static std::vector<std::string> places (const std::string& path) {
	std::vector<std::string> all;
	auto top = drives_folder () + "/";
	std::string below;
	if (path.size () > 4096) return all;
	if (path.size () > 3 && isalpha (static_cast<unsigned char> (path[0])) && path[1] == ':' && (path[2] == '\\' || path[2] == '/')) {
		// From Windows.
		below = path.substr (2);
		std::replace (below.begin (), below.end (), '\\', '/');
	} else if (!path.compare (0, 1, "/")) {
		all.push_back (path);
		below = path;
		if (!path.compare (0, top.size (), top)) below = path.substr (std::min (path.find ('/', top.size ()), path.size ()));
	} else {
		// `Macintosh HD:Users:me:a.wav`, where a `/` in a name stands for what is a `:` elsewhere.
		auto colon = path.find (':');
		if (!colon || colon == std::string::npos) return all;
		auto turned = path;
		for (auto& c : turned) c = c == ':' ? '/' : c == '/' ? ':' : c;
		all.push_back (top + turned);
		below = turned.substr (colon);
	}
	all.push_back (below);
	for (auto& drive : drives ()) all.push_back (drive + below);
	return std::all_of (all.begin (), all.end (), is_whole) ? all : std::vector<std::string> {};
}

// ---- Reading

/** An open file that may be read, or -1. With `inside`, the real path of a folder that the user chose, it must lie below that. */
static int open_at (const std::string& path, uint64_t& size, const std::string& inside = "") {
	auto wrong = [&] (const std::string& at) { return is_elsewhere (at) || (inside.empty () && !sets_allowed && macos_asks (at)); };
	char resolved[PATH_MAX];
	struct stat about;
	if (wrong (path) || !realpath (path.c_str (), resolved) || wrong (resolved)) return -1;
	// To open a device or a pipe may do something, and what is only in iCloud would be downloaded.
	if (lstat (resolved, &about) || !S_ISREG (about.st_mode) || about.st_flags & SF_DATALESS) return -1;
	// Links have been followed by now. One that has been put there since is refused. From here on only the open file counts.
	int file = open (resolved, O_RDONLY | O_NONBLOCK | O_NOCTTY | O_CLOEXEC | O_NOFOLLOW_ANY);
	if (file < 0) return -1;
	struct statfs drive;
	unsigned char start[12];
	auto real = real_path (file);
	bool right = !fstat (file, &about) && S_ISREG (about.st_mode) && !fstatfs (file, &drive) && is_local (drive) &&
		!real.empty () && (inside.empty () || !real.compare (0, inside.size () + 1, inside + "/")) &&
		pread (file, start, sizeof start, 0) == sizeof start &&
		// A link may have a name of its own.
		endings (start).find (ending (real)) != std::string::npos && endings (start).find (ending (path)) != std::string::npos;
	if (!right) { close (file); return -1; }
	size = static_cast<uint64_t> (about.st_size);
	return file;
}

static int open_audio (const std::string& path, uint64_t& size) {
	@autoreleasepool {
		no_downloads ();
		int file = -1;
		for (auto& place : places (path)) if (file < 0) file = open_at (place, size);
		return file;
	}
}

static bool close_size (int file) {
	if (file < 0) return false;
	close (file);
	return true;
}

/** Reads a part and closes the file. */
static bool read_part (int file, uint64_t size, uint64_t at, Bytes& part) {
	if (file < 0) return false;
	at = std::min (at, size);
	part.resize (static_cast<size_t> (std::min<uint64_t> (PART, size - at)));
	size_t done = 0;
	for (ssize_t more = 1; more > 0 && done < part.size ();) {
		more = pread (file, part.data () + done, part.size () - done, static_cast<off_t> (at + done));
		if (more > 0) done += static_cast<size_t> (more);
	}
	close (file);
	return done == part.size ();
}

bool audio_size (const std::string& path, uint64_t& size) { return close_size (open_audio (path, size)); }
bool audio_part (const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	int file = open_audio (path, size);
	return read_part (file, size, at, part);
}

// ---- Looking through folders

/** A search has a thread of its own: a question of macOS or a slow drive holds it up, and it must still end when it is told to. */
class Search {
public:
	std::atomic<bool> stopped {false};

	/** Gives what `look` adds until it is through, or until `give` returns false. */
	static void run (std::function<void (Search&)> look, const std::function<bool (const std::string&)>& give) {
		auto search = std::make_shared<Search> ();
		std::thread ([search, look] {
			no_downloads ();
			look (*search);
			search->hand_over (true);
		}).detach ();
		for (bool last = false; !last;) {
			std::string some;
			{
				std::unique_lock<std::mutex> guard (search->lock);
				search->news.wait_for (guard, std::chrono::milliseconds (100), [&] { return search->done || !search->ready.empty (); });
				if (!search->ready.empty ()) {
					some = std::move (search->ready.front ());
					search->ready.pop_front ();
				}
				last = search->done && search->ready.empty ();
			}
			if (!give (some)) { search->stopped = true; return; }
		}
	}
	void add (const std::string& item) {
		found += (found.empty () ? "" : ",") + item;
		if (found.size () > 65536) hand_over (false);
	}
	/** Now and then, so that the first ones are soon seen. */
	void pause () { if (!found.empty () && std::chrono::steady_clock::now () - given > std::chrono::milliseconds (250)) hand_over (false); }

private:
	std::mutex lock;
	std::condition_variable news;
	std::deque<std::string> ready;
	bool done {false};
	std::string found;
	std::chrono::steady_clock::time_point given {std::chrono::steady_clock::now ()};
	void hand_over (bool last) {
		std::lock_guard<std::mutex> guard (lock);
		if (!found.empty ()) ready.push_back (std::move (found));
		found.clear ();
		given = std::chrono::steady_clock::now ();
		done = last;
		news.notify_one ();
	}
};

/** Folders that belong to macOS, to Windows or to programs. Songs are never there, and looking through them takes minutes. `top` is a home folder or a drive. */
static bool is_foreign (const std::string& path, bool top) {
	auto name = last_name (path);
	if (among (name, {"AppData", "node_modules", "Backups.backupdb"}) || (top && among (name, {"Library", "System", "Applications"}))) return true;
	// Without a dot it is none.
	if (name.find ('.') == std::string::npos) return false;
	NSNumber* package = nil;
	[[NSURL fileURLWithPath:@(path.c_str ()) isDirectory:YES] getResourceValue:&package forKey:NSURLIsPackageKey error:nil];
	return package.boolValue || !access ((path + "/Contents/Info.plist").c_str (), F_OK);
}

struct Folder {
	std::string path;
	/** It is looked through with all that is in it before the next one. Else one level comes after the other. */
	bool whole;
	/** Below a home folder or a drive, which are 0. */
	int depth {0};
	dev_t drive {0};
};

/** Calls `file` with the path of each file, its name and the open folder it is in. Links and hidden ones are left out, and `apart`, which have their own place in the list. */
static void look_through (Search& search, std::deque<Folder> open, const std::set<std::string>& apart, const std::function<void (const std::string&, const char*, int)>& file) {
	// A song is seldom deep, and one full folder must not hold up all others. From `DEEP` on, a folder is finished before the
	// next one, so that the list of open folders stays short.
	constexpr int DEEP = 4;
	while (!open.empty () && !search.stopped) @autoreleasepool {
		auto folder = open.front ();
		open.pop_front ();
		bool first = !folder.depth;
		int inside = ::open (folder.path.c_str (), O_RDONLY | O_DIRECTORY | O_NONBLOCK | O_CLOEXEC | O_NOFOLLOW_ANY);
		// A no of the user to macOS ends here too, and the search goes on with the next folder.
		if (inside < 0) continue;
		struct stat about;
		struct statfs drive;
		// Another drive may be shown inside a folder.
		bool right = !fstat (inside, &about) && (first ? !fstatfs (inside, &drive) && is_local (drive) : about.st_dev == folder.drive && !(about.st_flags & UF_HIDDEN));
		DIR* list = right ? fdopendir (inside) : nullptr;
		if (!list) { close (inside); continue; }
		bool whole = folder.whole || folder.depth >= DEEP;
		while (auto* entry = search.stopped ? nullptr : readdir (list)) {
			if (entry->d_name[0] == '.') continue;
			auto kind = entry->d_type;
			struct stat it;
			if (kind == DT_UNKNOWN && !fstatat (inside, entry->d_name, &it, AT_SYMLINK_NOFOLLOW)) kind = S_ISDIR (it.st_mode) ? DT_DIR : S_ISREG (it.st_mode) ? DT_REG : DT_UNKNOWN;
			auto path = folder.path + "/" + entry->d_name;
			if (kind == DT_REG) file (path, entry->d_name, inside);
			if (kind != DT_DIR || apart.count (path) || is_foreign (path, first && !folder.whole)) continue;
			Folder next {path, whole, folder.depth + 1, about.st_dev};
			if (whole) open.push_front (next); else open.push_back (next);
		}
		closedir (list);
		search.pause ();
	}
}

/** The real path of a folder on a drive of this computer, or empty. */
static std::string folder_at (const std::string& path) {
	char resolved[PATH_MAX];
	struct stat about;
	struct statfs drive;
	bool right = is_whole (path) && !is_elsewhere (path) && realpath (path.c_str (), resolved) && !is_elsewhere (resolved) &&
		!stat (resolved, &about) && S_ISDIR (about.st_mode) && !statfs (resolved, &drive) && is_local (drive);
	return right ? resolved : "";
}

void find_sets (const std::function<bool (const std::string&)>& give) {
	Search::run ([] (Search& search) {
		// The person's own folders are looked through first, with all that is in them.
		std::deque<Folder> own, rest, others;
		std::set<std::string> apart;
		@autoreleasepool {
			std::string home = NSHomeDirectory ().fileSystemRepresentation;
			for (auto name : {"/Music", "/Documents", "/Desktop"}) if (auto path = folder_at (home + name); !path.empty () && apart.insert (path).second) own.push_back ({path, true});
			if (auto path = folder_at (home); !path.empty ()) rest.push_back ({path, false});
			for (auto& drive : drives ()) if (auto path = folder_at (drive); !path.empty ()) others.push_back ({path, false});
		}
		auto set = [&search] (const std::string& path, const char* name, int folder) {
			struct stat about;
			if (ending (name) != ".als." || fstatat (folder, name, &about, AT_SYMLINK_NOFOLLOW) || !S_ISREG (about.st_mode) || about.st_flags & (SF_DATALESS | UF_HIDDEN)) return;
			auto time = static_cast<int64_t> (about.st_mtimespec.tv_sec) * 1000 + about.st_mtimespec.tv_nsec / 1000000;
			search.add ("{\"path\":" + quoted (path) + ",\"size\":" + std::to_string (about.st_size) + ",\"time\":" + std::to_string (time) + "}");
		};
		for (auto& part : {own, rest, others}) look_through (search, part, apart, set);
	}, give);
}

// ---- Folders of sounds that the user chose

bool is_folder (const std::string& folder) { return !folder_at (folder).empty (); }

static bool is_audio_name (const std::string& name) {
	return std::string (".wav.wave.bwf.aif.aiff.aifc.flac.ogg.oga.opus.m4a.m4b.mp3.").find (ending (name)) != std::string::npos;
}

bool list_samples (const std::string& chosen, const std::function<bool (const std::string&)>& give) {
	auto folder = folder_at (chosen);
	if (folder.empty ()) return false;
	Search::run ([folder] (Search& search) {
		look_through (search, {{folder, true}}, {}, [&] (const std::string& path, const char* name, int) {
			if (is_audio_name (name)) search.add (quoted (path.substr (folder.size () + 1)));
		});
	}, give);
	return true;
}

static int open_sample (const std::string& folder, const std::string& path, uint64_t& size) {
	@autoreleasepool {
		no_downloads ();
		auto at = folder + "/" + path;
		auto real = folder_at (folder);
		if (!is_whole (at) || real.empty ()) return -1;
		int top = open (real.c_str (), O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW_ANY);
		if (top < 0) return -1;
		auto inside = real_path (top);
		close (top);
		return inside.empty () ? -1 : open_at (at, size, inside);
	}
}

bool sample_size (const std::string& folder, const std::string& path, uint64_t& size) { return close_size (open_sample (folder, path, size)); }
bool sample_part (const std::string& folder, const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	int file = open_sample (folder, path, size);
	return read_part (file, size, at, part);
}
