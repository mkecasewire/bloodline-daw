// Standalone security & stress test for companion/src/linux/files.cpp.
// Build: g++ -std=c++20 -O2 -Wall -Wextra -Werror -DBLOODLINE_FILES_TESTING -fsanitize=address,undefined -pthread companion/test/linux_files.cpp companion/src/linux/files.cpp companion/src/common.cpp -o /tmp/linux_files_test
#include "../src/files.h"

#include <atomic>
#include <cassert>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dirent.h>
#include <fcntl.h>
#include <fstream>
#include <iostream>
#include <string>
#include <sys/stat.h>
#include <thread>
#include <unistd.h>
#include <vector>

void set_test_mount_roots (const std::vector<std::string>& roots);
void clear_test_mount_roots ();

namespace {

using Clock = std::chrono::steady_clock;

double ms_since (Clock::time_point start) {
	return std::chrono::duration<double, std::milli> (Clock::now () - start).count ();
}

int count_open_fds () {
	DIR* d = ::opendir ("/proc/self/fd");
	if (!d) return -1;
	int count = 0;
	while (::readdir (d)) count++;
	::closedir (d);
	return count;
}

void write_bytes (const std::string& path, const unsigned char* data, size_t len) {
	std::ofstream out (path, std::ios::binary | std::ios::trunc);
	assert (out.good ());
	out.write (reinterpret_cast<const char*> (data), static_cast<std::streamsize> (len));
	assert (out.good ());
}

void write_str (const std::string& path, const std::string& s) {
	write_bytes (path, reinterpret_cast<const unsigned char*> (s.data ()), s.size ());
}

Bytes make_wav (size_t size, unsigned char fill = 'a') {
	assert (size >= 12);
	Bytes b (size, fill);
	memcpy (b.data (), "RIFF", 4);
	memcpy (b.data () + 8, "WAVE", 4);
	return b;
}

Bytes make_als (size_t size) {
	assert (size >= 12);
	Bytes b (size, 'x');
	b[0] = 0x1F;
	b[1] = 0x8B;
	return b;
}

bool mk_dir (const std::string& path) {
	if (path.empty ()) return false;
	for (size_t at = 1; at < path.size (); at++) {
		if (path[at] == '/') {
			std::string sub = path.substr (0, at);
			if (::mkdir (sub.c_str (), 0755) != 0 && errno != EEXIST) return false;
		}
	}
	return ::mkdir (path.c_str (), 0755) == 0 || errno == EEXIST;
}

void rm_rf (const std::string& path) {
	struct stat st {};
	if (::lstat (path.c_str (), &st) != 0) return;
	if (S_ISDIR (st.st_mode)) {
		DIR* d = ::opendir (path.c_str ());
		if (d) {
			while (struct dirent* e = ::readdir (d)) {
				std::string name = e->d_name;
				if (name == "." || name == "..") continue;
				rm_rf (path + "/" + name);
			}
			::closedir (d);
		}
		::rmdir (path.c_str ());
	} else {
		::unlink (path.c_str ());
	}
}

bool is_valid_utf8 (const std::string& text) {
	size_t at = 0;
	while (at < text.size ()) {
		auto* b = reinterpret_cast<const unsigned char*> (text.data () + at);
		size_t left = text.size () - at;
		if (b[0] < 0x80) { at += 1; continue; }
		size_t size = b[0] >= 0xC2 && b[0] < 0xE0 ? 2 : (b[0] & 0xF0) == 0xE0 ? 3 : b[0] >= 0xF0 && b[0] < 0xF5 ? 4 : 0;
		if (!size || size > left) return false;
		for (size_t i = 1; i < size; i++) if ((b[i] & 0xC0) != 0x80) return false;
		bool wrong = (b[0] == 0xE0 && b[1] < 0xA0) || (b[0] == 0xED && b[1] > 0x9F) || (b[0] == 0xF0 && b[1] < 0x90) || (b[0] == 0xF4 && b[1] > 0x8F);
		if (wrong) return false;
		at += size;
	}
	return true;
}

void assert_audio_refused (const std::string& path, const char* why) {
	uint64_t size = 12345;
	Bytes part;
	if (audio_size (path, size)) {
		std::cerr << "FAIL: audio_size allowed " << why << " (" << path << ")\n";
		std::abort ();
	}
	if (audio_part (path, 0, part)) {
		std::cerr << "FAIL: audio_part allowed " << why << " (" << path << ")\n";
		std::abort ();
	}
}

void assert_sample_refused (const std::string& folder, const std::string& path, const char* why) {
	uint64_t size = 12345;
	Bytes part;
	if (sample_size (folder, path, size)) {
		std::cerr << "FAIL: sample_size allowed " << why << " (" << path << ")\n";
		std::abort ();
	}
	if (sample_part (folder, path, 0, part)) {
		std::cerr << "FAIL: sample_part allowed " << why << " (" << path << ")\n";
		std::abort ();
	}
}

void step (const std::string& msg) {
	std::cout << "ok  " << msg << "\n";
}

} // namespace

int main () {
	char tmpl[] = "/tmp/bloodline-linux-files-XXXXXX";
	char* made = ::mkdtemp (tmpl);
	assert (made != nullptr);
	const std::string root = made;
	int fds_start = count_open_fds ();

	// ---- 1. Valid audio files & multi-part read
	const std::string uni_dir = root + "/Ünï  ᴄʟᴀᴘ";
	assert (mk_dir (uni_dir));
	Bytes big_wav = make_wav (700001, 'b');
	const std::string wav_path = uni_dir + "/{kick} 1.WAV";
	write_bytes (wav_path, big_wav.data (), big_wav.size ());

	uint64_t sz = 0;
	assert (audio_size (wav_path, sz) && sz == big_wav.size ());
	Bytes assembled;
	for (uint64_t at = 0; at < sz; at += PART) {
		Bytes chunk;
		assert (audio_part (wav_path, at, chunk));
		assert (!chunk.empty () && chunk.size () <= PART);
		assembled.insert (assembled.end (), chunk.begin (), chunk.end ());
	}
	assert (assembled == big_wav);
	// Reading past EOF returns empty part and succeeds (matching Windows behavior)
	Bytes tail;
	assert (audio_part (wav_path, sz + 100, tail) && tail.empty ());

	// Check FLAC, OGG, AIFF, M4A, MP3 magic headers
	write_str (root + "/a.flac", "fLaC0123456789");
	write_str (root + "/a.ogg", "OggS0123456789");
	write_str (root + "/a.aiff", "FORM0000AIFF00");
	write_str (root + "/a.m4a", "0000ftypM4A 00");
	write_str (root + "/a.mp3", std::string ("ID3\x04\x00\x00\x00\x00\x00\x00\x00\x00", 12));
	for (const char* name : {"/a.flac", "/a.ogg", "/a.aiff", "/a.m4a", "/a.mp3"})
		assert (audio_size (root + name, sz) && sz >= 12);
	step ("valid audio formats and multi-part reads work");

	// ---- 2. Extension vs magic bytes mismatch & bad paths
	write_bytes (root + "/audio.txt", big_wav.data (), 64);
	write_str (root + "/fake.wav", "secret password not audio");
	write_str (root + "/small.wav", "RIFF");
	assert_audio_refused (root + "/audio.txt", "audio bytes named .txt");
	assert_audio_refused (root + "/fake.wav", "text bytes named .wav");
	assert_audio_refused (root + "/small.wav", "truncated 4-byte .wav");
	assert_audio_refused (root + "/missing.wav", "missing file");
	assert_audio_refused (root, "directory");
	assert_audio_refused (uni_dir + "/../Ünï  ᴄʟᴀᴘ/{kick} 1.WAV", ".. segment");
	assert_audio_refused (root + "/./a.flac", ". segment");
	assert_audio_refused ("relative/a.wav", "relative path");
	assert_audio_refused ("//127.0.0.1/share/a.wav", "// network path");
	assert_audio_refused (root + "//a.flac", "double slash");
	assert_audio_refused (root + "/a.flac/", "trailing slash");
	assert_audio_refused (root + "/a.flac\n", "control char");
	assert_audio_refused ("", "empty path");
	assert_audio_refused (std::string (9000, 'x'), "oversized path");
	std::string with_nul = root + "/a.flac";
	with_nul.push_back ('\0');
	with_nul += "evil";
	assert_audio_refused (with_nul, "embedded NUL");
	step ("extension/magic mismatch and malformed paths refused");

	// ---- 3. /proc, /sys, /dev (direct and via symlinks)
	assert_audio_refused ("/proc/self/environ", "/proc/self/environ");
	assert_audio_refused ("/sys/kernel/notes", "/sys");
	assert_audio_refused ("/dev/zero", "/dev/zero");
	assert_audio_refused ("/dev/null", "/dev/null");
	assert (::symlink ("/proc/self/environ", (root + "/proc_link.wav").c_str ()) == 0);
	assert (::symlink ("/dev/zero", (root + "/zero_link.wav").c_str ()) == 0);
	assert (::symlink ("/dev/null", (root + "/null_link.wav").c_str ()) == 0);
	assert (::symlink ("/sys/kernel/notes", (root + "/sys_link.wav").c_str ()) == 0);
	assert_audio_refused (root + "/proc_link.wav", "symlink to /proc/self/environ");
	assert_audio_refused (root + "/zero_link.wav", "symlink to /dev/zero");
	assert_audio_refused (root + "/null_link.wav", "symlink to /dev/null");
	assert_audio_refused (root + "/sys_link.wav", "symlink to /sys");
	assert (!is_folder ("/proc"));
	assert (!is_folder ("/proc/self"));
	assert (!is_folder ("/sys"));
	assert (!is_folder ("/dev"));
	step ("/proc, /sys, /dev refused directly and through symlinks");

	// ---- 4. FIFO / named pipe named a.wav (must not block!)
	const std::string fifo_path = root + "/pipe.wav";
	assert (::mkfifo (fifo_path.c_str (), 0600) == 0);
	auto t_fifo = Clock::now ();
	assert_audio_refused (fifo_path, "FIFO named pipe.wav");
	double fifo_ms = ms_since (t_fifo);
	assert (fifo_ms < 500.0);
	step ("FIFO named pipe.wav refused without blocking (" + std::to_string (fifo_ms) + " ms)");

	// ---- 5. Sound folders: symlink escapes, loops, FIFO, hidden, invalid UTF-8
	const std::string packs = root + "/packs";
	const std::string outside = root + "/outside";
	assert (mk_dir (packs));
	assert (mk_dir (outside));
	assert (mk_dir (packs + "/Sub"));
	assert (mk_dir (packs + "/.hidden"));
	assert (mk_dir (packs + "/node_modules"));
	Bytes small_wav = make_wav (128, 'w');
	write_bytes (packs + "/ok.wav", small_wav.data (), small_wav.size ());
	write_bytes (packs + "/Sub/deep.wav", small_wav.data (), small_wav.size ());
	write_bytes (packs + "/.hidden/secret.wav", small_wav.data (), small_wav.size ());
	write_bytes (packs + "/node_modules/mod.wav", small_wav.data (), small_wav.size ());
	write_str (packs + "/fake.wav", "not really audio");
	write_str (packs + "/notes.txt", "hello");
	write_bytes (outside + "/secret.wav", small_wav.data (), small_wav.size ());
	// Invalid UTF-8 filename
	std::string bad_utf8 = packs + "/bad_\xFF\xFE.wav";
	write_bytes (bad_utf8, small_wav.data (), small_wav.size ());
	// Symlinks escaping folder
	assert (::symlink ((outside + "/secret.wav").c_str (), (packs + "/escape_file.wav").c_str ()) == 0);
	assert (::symlink (outside.c_str (), (packs + "/escape_dir").c_str ()) == 0);
	assert (::symlink ("/proc/self/environ", (packs + "/escape_proc.wav").c_str ()) == 0);
	// Symlink loop
	assert (::symlink ((packs + "/loop_b").c_str (), (packs + "/loop_a").c_str ()) == 0);
	assert (::symlink ((packs + "/loop_a").c_str (), (packs + "/loop_b").c_str ()) == 0);
	assert_audio_refused (packs + "/loop_a", "symlink loop");
	assert_sample_refused (packs, "loop_a", "symlink loop in folder");
	// FIFO inside folder
	assert (::mkfifo ((packs + "/fifo.wav").c_str (), 0600) == 0);

	assert (is_folder (packs));
	assert (sample_size (packs, "ok.wav", sz) && sz == small_wav.size ());
	assert (sample_size (packs, "Sub/deep.wav", sz) && sz == small_wav.size ());
	Bytes sample_data;
	assert (sample_part (packs, "Sub/deep.wav", 0, sample_data) && sample_data == small_wav);

	assert_sample_refused (packs, "../outside/secret.wav", "parent traversal");
	assert_sample_refused (packs, "Sub/../ok.wav", "mid-path ..");
	assert_sample_refused (packs, outside + "/secret.wav", "absolute path");
	assert_sample_refused (packs, "/ok.wav", "leading slash");
	assert_sample_refused (packs, "escape_file.wav", "symlink to outside file");
	assert_sample_refused (packs, "escape_dir/secret.wav", "symlink to outside dir");
	assert_sample_refused (packs, "escape_proc.wav", "symlink to /proc/self/environ");
	assert_sample_refused (packs, "fifo.wav", "FIFO inside folder");
	assert_sample_refused (packs, "fake.wav", "non-audio magic");
	assert_sample_refused (packs, "notes.txt", "non-audio extension");
	assert_sample_refused (packs, "", "empty rel path");

	std::string all_listed;
	assert (list_samples (packs, [&] (const std::string& chunk) {
		if (!chunk.empty ()) {
			assert (is_valid_utf8 (chunk));
			all_listed += (all_listed.empty () ? "" : ",") + chunk;
		}
		return true;
	}));
	assert (all_listed.find ("\"ok.wav\"") != std::string::npos);
	assert (all_listed.find ("\"Sub/deep.wav\"") != std::string::npos);
	assert (all_listed.find ("secret.wav") == std::string::npos);
	assert (all_listed.find ("mod.wav") == std::string::npos);
	assert (all_listed.find ("escape_") == std::string::npos);
	assert (all_listed.find ("loop_") == std::string::npos);
	assert (all_listed.find ("bad_") == std::string::npos);
	step ("sound folders block escapes, loops, FIFOs, hidden, node_modules, and invalid UTF-8");

	// ---- 6. TOCTOU symlink swap while reading
	const std::string swap_link = root + "/swap.wav";
	const std::string good_target = root + "/good_swap.wav";
	const std::string bad_target = "/etc/passwd";
	write_bytes (good_target, big_wav.data (), 4096);
	assert (::symlink (good_target.c_str (), swap_link.c_str ()) == 0);
	std::atomic<bool> stop_swap {false};
	std::thread swapper ([&] () {
		int i = 0;
		while (!stop_swap.load ()) {
			const std::string tmp = root + "/swap.tmp";
			::unlink (tmp.c_str ());
			if (::symlink ((i++ & 1) ? bad_target.c_str () : good_target.c_str (), tmp.c_str ()) == 0)
				::rename (tmp.c_str (), swap_link.c_str ());
		}
	});
	int good_reads = 0;
	for (int i = 0; i < 500; i++) {
		Bytes out;
		if (audio_part (swap_link, 0, out)) {
			assert (out.size () >= 12);
			assert (!memcmp (out.data (), "RIFF", 4) && !memcmp (out.data () + 8, "WAVE", 4));
			good_reads++;
		}
	}
	stop_swap = true;
	swapper.join ();
	std::cout << "    TOCTOU swap test: " << good_reads << "/500 valid reads, 0 leaks\n";
	step ("symlink swap TOCTOU never leaks non-audio target");

	// ---- 7. Cross-platform C:\ and /Volumes/ mapping
	const std::string fake_mount = root + "/mnt_drive";
	assert (mk_dir (fake_mount + "/Samples/Drums"));
	write_bytes (fake_mount + "/Samples/Drums/snare.wav", small_wav.data (), small_wav.size ());
	set_test_mount_roots ({fake_mount});
	assert (audio_size ("C:\\Samples\\Drums\\snare.wav", sz) && sz == small_wav.size ());
	assert (audio_size ("D:/Samples/Drums/snare.wav", sz) && sz == small_wav.size ());
	assert (audio_size ("/Volumes/External/Samples/Drums/snare.wav", sz) && sz == small_wav.size ());
	assert_audio_refused ("C:\\Samples\\..\\outside\\secret.wav", "Windows path traversal");
	assert_audio_refused ("/Volumes/External/Samples/../../outside/secret.wav", "macOS path traversal");
	assert_audio_refused ("//server/share/Samples/Drums/snare.wav", "UNC share path");
	clear_test_mount_roots ();
	step ("cross-platform C:\\ and /Volumes/ paths resolve under mounts and reject ..");

	// ---- 8. Live sets: allow_sets gate, BFS order (Music before rest of HOME), skip hidden/node_modules/symlinks/invalid UTF-8
	const std::string fake_home = root + "/home";
	assert (mk_dir (fake_home + "/Music/a/b/c"));
	assert (mk_dir (fake_home + "/Other"));
	assert (mk_dir (fake_home + "/.hidden_sets"));
	assert (mk_dir (fake_home + "/node_modules"));
	Bytes als = make_als (64);
	const std::string music_als = fake_home + "/Music/a/b/c/deep_music.als";
	const std::string other_als = fake_home + "/Other/shallow.als";
	write_bytes (music_als, als.data (), als.size ());
	write_bytes (other_als, als.data (), als.size ());
	write_bytes (fake_home + "/.hidden_sets/h.als", als.data (), als.size ());
	write_bytes (fake_home + "/node_modules/n.als", als.data (), als.size ());
	write_str (fake_home + "/fake.als", "not gzip");
	write_bytes (fake_home + "/bad_\xFF.als", als.data (), als.size ());
	assert (::symlink (outside.c_str (), (fake_home + "/link_dir").c_str ()) == 0);
	write_bytes (outside + "/linked.als", als.data (), als.size ());

	allow_sets (false);
	assert_audio_refused (music_als, ".als while sets disallowed");
	std::string sets_off;
	find_sets ([&] (const std::string& s) { sets_off += s; return true; });
	assert (sets_off.empty ());

	allow_sets (true);
	assert (audio_size (music_als, sz) && sz == als.size ());
	assert_audio_refused (fake_home + "/fake.als", "fake .als magic");

	// Point HOME to fake_home for deterministic BFS test
	std::string old_home = std::getenv ("HOME") ? std::getenv ("HOME") : "";
	::setenv ("HOME", fake_home.c_str (), 1);
	::setenv ("XDG_CONFIG_HOME", (fake_home + "/.config").c_str (), 1);
	std::vector<std::string> set_chunks;
	find_sets ([&] (const std::string& s) {
		if (!s.empty ()) {
			assert (is_valid_utf8 (s));
			set_chunks.push_back (s);
		}
		// Stop once we have seen both sets so we don't crawl the whole test host disk
		std::string joined;
		for (auto& c : set_chunks) joined += c;
		if (joined.find ("deep_music.als") != std::string::npos && joined.find ("shallow.als") != std::string::npos)
			return false;
		return true;
	});
	std::string joined_sets;
	for (auto& c : set_chunks) joined_sets += c;
	auto pos_music = joined_sets.find ("deep_music.als");
	auto pos_other = joined_sets.find ("shallow.als");
	assert (pos_music != std::string::npos && pos_other != std::string::npos);
	assert (pos_music < pos_other);
	assert (joined_sets.find ("h.als") == std::string::npos);
	assert (joined_sets.find ("n.als") == std::string::npos);
	assert (joined_sets.find ("link_dir") == std::string::npos);
	assert (joined_sets.find ("bad_") == std::string::npos);

	// Cancel find_sets via allow_sets(false)
	auto t_cancel = Clock::now ();
	find_sets ([&] (const std::string&) {
		allow_sets (false);
		return true;
	});
	double cancel_ms = ms_since (t_cancel);
	assert (cancel_ms < 1000.0);
	step ("Live sets obey allow_sets, BFS order, skip rules, and cancel in " + std::to_string (cancel_ms) + " ms");

	if (!old_home.empty ()) ::setenv ("HOME", old_home.c_str (), 1);

	// ---- 9. 100,000 files stress test (BFS speed, cancel responsiveness, no fd leak)
	const std::string stress = root + "/stress100k";
	assert (mk_dir (stress));
	constexpr int DIRS = 100;
	constexpr int PER_DIR = 1000;
	for (int d = 0; d < DIRS; d++) {
		std::string sub = stress + "/d" + std::to_string (d);
		assert (mk_dir (sub));
		for (int f = 0; f < PER_DIR; f++) {
			std::string p = sub + "/f" + std::to_string (f) + ".wav";
			int fd = ::open (p.c_str (), O_WRONLY | O_CREAT | O_CLOEXEC, 0644);
			assert (fd >= 0);
			::close (fd);
		}
	}
	int fds_before_walk = count_open_fds ();
	auto t_walk = Clock::now ();
	size_t bytes_listed = 0;
	assert (list_samples (stress, [&] (const std::string& chunk) {
		bytes_listed += chunk.size ();
		return true;
	}));
	double walk_ms = ms_since (t_walk);
	int fds_after_walk = count_open_fds ();
	assert (bytes_listed > 1000000);
	assert (fds_after_walk <= fds_before_walk + 1);

	// Cancel mid-walk on 100k files
	auto t_cancel2 = Clock::now ();
	int calls = 0;
	assert (list_samples (stress, [&] (const std::string&) {
		return (++calls < 2);
	}));
	double cancel2_ms = ms_since (t_cancel2);
	assert (cancel2_ms < 1000.0);
	step ("100k files walked in " + std::to_string (walk_ms) + " ms (cancel " + std::to_string (cancel2_ms) + " ms, fds " + std::to_string (fds_before_walk) + "->" + std::to_string (fds_after_walk) + ")");

	// ---- 10. Verify fd count did not leak overall
	rm_rf (root);
	int fds_end = count_open_fds ();
	assert (fds_end <= fds_start + 1);
	step ("no file descriptor leaks (" + std::to_string (fds_start) + "->" + std::to_string (fds_end) + ")");
	std::cout << "ALL LINUX FILES TESTS PASSED\n";
	return 0;
}
