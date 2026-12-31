// Processes, hashes, files, sockets and the main thread on macOS.
#import <Cocoa/Cocoa.h>
#include "../platform.h"
#include "public.sdk/source/vst/hosting/module.h"
#include <CommonCrypto/CommonDigest.h>
#include <algorithm>
#include <cerrno>
#include <climits>
#include <crt_externs.h>
#include <csignal>
#include <deque>
#include <dispatch/dispatch.h>
#include <dirent.h>
#include <fcntl.h>
#include <fenv.h>
#include <mach-o/dyld.h>
#include <mutex>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <pthread/qos.h>
#include <spawn.h>
#include <sstream>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <thread>
#include <unistd.h>

const char* const SYSTEM = "macOS";

// ---- Processes

/** Calls `read`, `write` or their like until all is done. */
template <typename Data, typename Step> static bool all (Data* at, size_t size, Step step) {
	while (size) {
		ssize_t done = step (at, std::min<size_t> (size, 1u << 20));
		if (done < 0 && errno == EINTR) continue;
		if (done <= 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}

bool write_all (Stream to, const void* data, size_t size) {
	return all (static_cast<const char*> (data), size, [to] (const char* at, size_t most) { return write (static_cast<int> (to), at, most); });
}
bool read_all (Stream from, void* data, size_t size) {
	return all (static_cast<char*> (data), size, [from] (char* at, size_t most) { return read (static_cast<int> (from), at, most); });
}
void close_stream (Stream stream) { close (static_cast<int> (stream)); }

struct MacProcess : Process {
	const pid_t process;
	int state {0};
	bool ended {false};
	explicit MacProcess (pid_t process) : process (process) {}
	/** Nobody listens to it any more. macOS keeps what has ended until someone asks how. */
	~MacProcess () override {
		if (look (WNOHANG)) return;
		kill ();
		look (0);
	}
	bool look (int how) {
		pid_t answer;
		while (!ended && (answer = waitpid (process, &state, how)) != 0) ended = answer == process || errno != EINTR;
		return ended;
	}
	bool wait (int milliseconds) override {
		auto end = std::chrono::steady_clock::now () + std::chrono::milliseconds (milliseconds);
		while (!look (WNOHANG)) {
			if (std::chrono::steady_clock::now () >= end) return false;
			std::this_thread::sleep_for (std::chrono::milliseconds (5));
		}
		return true;
	}
	void kill () override { if (!ended) ::kill (process, SIGKILL); }
	/** As a shell writes it: 128 and the signal for a crash. */
	int exit_code () override { return WIFSIGNALED (state) ? 128 + WTERMSIG (state) : WEXITSTATUS (state); }
};

std::unique_ptr<Process> Process::start (const std::vector<std::string>& arguments, Stream& in, Stream& out) {
	// Every helper is this program itself. One for plugins that are for Intel only would be chosen here.
	char self[PATH_MAX];
	uint32_t room = sizeof self;
	if (_NSGetExecutablePath (self, &room)) return nullptr;
	int to[2], from[2];
	if (pipe (to)) return nullptr;
	if (pipe (from)) {
		close (to[0]); close (to[1]);
		return nullptr;
	}
	std::vector<std::string> words {self, "--helper", std::to_string (to[0]), std::to_string (from[1])};
	words.insert (words.end (), arguments.begin (), arguments.end ());
	std::vector<char*> line;
	for (auto& word : words) line.push_back (&word[0]);
	line.push_back (nullptr);

	// Only these two ends are passed on. Otherwise one helper would keep the pipes of another open.
	posix_spawnattr_t how;
	posix_spawnattr_init (&how);
	posix_spawnattr_setflags (&how, POSIX_SPAWN_CLOEXEC_DEFAULT);
	posix_spawn_file_actions_t files;
	posix_spawn_file_actions_init (&files);
	for (int standard : {0, 1, 2}) posix_spawn_file_actions_addopen (&files, standard, "/dev/null", O_RDWR, 0);
	for (int theirs : {to[0], from[1]}) posix_spawn_file_actions_addinherit_np (&files, theirs);
	pid_t made;
	int failed = posix_spawn (&made, self, &files, &how, line.data (), *_NSGetEnviron ());
	posix_spawn_file_actions_destroy (&files);
	posix_spawnattr_destroy (&how);
	close (to[0]);
	close (from[1]);
	if (failed) {
		close (to[1]); close (from[0]);
		return nullptr;
	}
	in = from[0];
	out = to[1];
	return std::make_unique<MacProcess> (made);
}

// ---- Random numbers and hashes

Bytes random_bytes (size_t count) {
	Bytes bytes (count);
	arc4random_buf (bytes.data (), count);
	return bytes;
}
Bytes sha1 (const std::string& text) {
	Bytes result (CC_SHA1_DIGEST_LENGTH);
	CC_SHA1 (text.data (), static_cast<CC_LONG> (text.size ()), result.data ());
	return result;
}
Bytes sha256 (const std::string& text) {
	Bytes result (CC_SHA256_DIGEST_LENGTH);
	CC_SHA256 (text.data (), static_cast<CC_LONG> (text.size ()), result.data ());
	return result;
}

// ---- Files

std::string data_folder () {
	@autoreleasepool {
		NSString* library = NSSearchPathForDirectoriesInDomains (NSApplicationSupportDirectory, NSUserDomainMask, YES).firstObject;
		NSString* folder = [library stringByAppendingPathComponent:@"Bloodline Companion"];
		[NSFileManager.defaultManager createDirectoryAtPath:folder withIntermediateDirectories:YES attributes:nil error:nil];
		chmod (folder.fileSystemRepresentation, 0700);
		return folder.fileSystemRepresentation;
	}
}
FILE* open_file (const std::string& path, const char* mode) {
	// Others on this Mac may not read it.
	int file = open (path.c_str (), (*mode == 'w' ? O_WRONLY | O_CREAT | O_TRUNC : O_RDONLY) | O_CLOEXEC, 0600);
	return file < 0 ? nullptr : fdopen (file, mode);
}
void remove_file (const std::string& path) { unlink (path.c_str ()); }
std::string last_name (const std::string& path) { return path.substr (path.rfind ('/') + 1); }

std::vector<std::string> plugin_paths () {
	@autoreleasepool { return VST3::Hosting::Module::getModulePaths (); }
}

std::vector<std::string> clap_folders () {
	std::vector<std::string> folders {"/Library/Audio/Plug-Ins/CLAP"};
	@autoreleasepool {
		if (NSString* library = NSSearchPathForDirectoriesInDomains (NSLibraryDirectory, NSUserDomainMask, YES).firstObject)
			folders.push_back ([library stringByAppendingPathComponent:@"Audio/Plug-Ins/CLAP"].fileSystemRepresentation);
	}
	const char* more = getenv ("CLAP_PATH");
	std::stringstream list (more ? more : "");
	for (std::string folder; std::getline (list, folder, ':');) folders.push_back (folder);
	return folders;
}

uint64_t changed_at (const std::string& plugin) {
	// A plugin is a folder. An older version may be put back, so this is no time but a mix of times and sizes.
	std::vector<std::string> files;
	auto programs = plugin + "/Contents/MacOS";
	if (DIR* folder = opendir (programs.c_str ())) {
		while (auto* one = readdir (folder)) if (one->d_type != DT_DIR) files.push_back (programs + "/" + one->d_name);
		closedir (folder);
	}
	std::sort (files.begin (), files.end ());
	files.push_back (plugin + "/Contents/Info.plist");
	uint64_t mix = 0;
	for (auto& file : files) {
		struct stat about {};
		if (stat (file.c_str (), &about)) continue;
		for (auto part : {about.st_mtimespec.tv_sec, about.st_mtimespec.tv_nsec, static_cast<long> (about.st_size)}) mix = mix * 1099511628211u + static_cast<uint64_t> (part);
	}
	return mix;
}

// ---- Sockets

static int plug (Socket socket) { return static_cast<int> (socket); }

Socket listen_at (int& port) {
	int door = socket (AF_INET, SOCK_STREAM, 0);
	if (door < 0) return NO_SOCKET;
	sockaddr_in address {};
	address.sin_family = AF_INET;
	address.sin_port = htons (static_cast<in_port_t> (port));
	address.sin_addr.s_addr = htonl (INADDR_LOOPBACK);
	// Connections that have just ended would otherwise hold the port for a while. It is still refused while another program listens.
	int on = 1;
	setsockopt (door, SOL_SOCKET, SO_REUSEADDR, &on, sizeof on);
	if (bind (door, reinterpret_cast<sockaddr*> (&address), sizeof address) || listen (door, 8)) {
		close (door);
		return NO_SOCKET;
	}
	socklen_t size = sizeof address;
	if (::getsockname (door, reinterpret_cast<sockaddr*> (&address), &size)) { ::close (door); return NO_SOCKET; }
	port = ntohs (address.sin_port);
	return door;
}
Socket accept_from (Socket door) {
	int next = accept (plug (door), nullptr, nullptr);
	if (next < 0) return NO_SOCKET;
	int on = 1;
	setsockopt (next, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
	return next;
}
bool send_all (Socket socket, const void* data, size_t size) {
	return all (static_cast<const char*> (data), size, [socket] (const char* at, size_t most) { return send (plug (socket), at, most, 0); });
}
bool receive_all (Socket socket, void* data, size_t size) {
	return all (static_cast<char*> (data), size, [socket] (char* at, size_t most) { return recv (plug (socket), at, most, 0); });
}
void set_patience (Socket socket, int milliseconds) {
	timeval patience {milliseconds / 1000, milliseconds % 1000 * 1000};
	setsockopt (plug (socket), SOL_SOCKET, SO_RCVTIMEO, &patience, sizeof patience);
}
void end_socket (Socket socket) { shutdown (plug (socket), SHUT_RDWR); }
void close_socket (Socket socket) { close (plug (socket)); }

// ---- The main thread

// The main queue of macOS does not go on while a piece of its work waits for a window, so this is a list of our own.
static std::mutex work_lock;
static std::deque<std::function<void ()>> work_waiting;

static void wake_main () {
	CFRunLoopPerformBlock (CFRunLoopGetMain (), kCFRunLoopCommonModes, ^{
		std::function<void ()> work;
		{
			std::lock_guard<std::mutex> guard (work_lock);
			if (work_waiting.empty ()) return;
			work = std::move (work_waiting.front ());
			work_waiting.pop_front ();
			// This piece may wait for a window, and the others must not.
			if (!work_waiting.empty ()) wake_main ();
		}
		work ();
	});
	CFRunLoopWakeUp (CFRunLoopGetMain ());
}

void start_main () { [NSApplication sharedApplication]; }
void post_to_main (std::function<void ()> work) {
	{
		std::lock_guard<std::mutex> guard (work_lock);
		work_waiting.push_back (std::move (work));
	}
	wake_main ();
}
/** Once the loop has ended there may be nothing left that such work can touch, though a plugin that closes may still run the loop. */
static bool ended;

void post_to_main_after_drawing (int milliseconds, std::function<void ()> work) {
	__block auto later = std::move (work);
	auto timer = CFRunLoopTimerCreateWithHandler (nullptr, CFAbsoluteTimeGetCurrent () + milliseconds / 1000.0, 0, 0, 0, ^(CFRunLoopTimerRef) {
		// The loop says so before it sleeps, when no event, timer or other work is left. macOS draws then too, with a lower number.
		auto idle = CFRunLoopObserverCreateWithHandler (nullptr, kCFRunLoopBeforeWaiting, false, INT_MAX - 1, ^(CFRunLoopObserverRef, CFRunLoopActivity) {
			if (!ended) later ();
			// What has changed now is drawn in another round.
			CFRunLoopWakeUp (CFRunLoopGetMain ());
		});
		CFRunLoopAddObserver (CFRunLoopGetMain (), idle, kCFRunLoopCommonModes);
		CFRelease (idle);
	});
	CFRunLoopAddTimer (CFRunLoopGetMain (), timer, kCFRunLoopCommonModes);
	CFRelease (timer);
	CFRunLoopWakeUp (CFRunLoopGetMain ());
}
void do_on_main (const std::function<void ()>& work) {
	auto done = dispatch_semaphore_create (0);
	post_to_main ([&work, done] {
		work ();
		dispatch_semaphore_signal (done);
	});
	dispatch_semaphore_wait (done, DISPATCH_TIME_FOREVER);
}
void run_main () {
	[NSApp run];
	ended = true;
}
void stop_main () {
	post_to_main ([] {
		[NSApp stop:nil];
		// The loop looks whether to stop only after an event.
		[NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0] atStart:YES];
	});
}

struct MacBell : Bell {
	dispatch_semaphore_t signal {dispatch_semaphore_create (0)};
	void ring () override { dispatch_semaphore_signal (signal); }
	void wait (int milliseconds) override { dispatch_semaphore_wait (signal, dispatch_time (DISPATCH_TIME_NOW, milliseconds * static_cast<int64_t> (NSEC_PER_MSEC))); }
};
std::unique_ptr<Bell> Bell::make () { return std::make_unique<MacBell> (); }

void prepare_sound_thread () {
#if defined(__arm64__)
	fesetenv (FE_DFL_DISABLE_DENORMS_ENV);
#else
	fesetenv (FE_DFL_DISABLE_SSE_DENORMS_ENV);
#endif
	pthread_set_qos_class_self_np (QOS_CLASS_USER_INITIATED, 0);
}
