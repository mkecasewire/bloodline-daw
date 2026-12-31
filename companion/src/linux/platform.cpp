// Processes, hashes, files, sockets and the main thread on Linux.
#include "../platform.h"
#include "hash.h"
#include "plugin_window.h"
#include "system.h"
#include <arpa/inet.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <semaphore.h>
#include <signal.h>
#include <sys/eventfd.h>
#include <sys/random.h>
#include <sys/resource.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/time.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>
#if defined(__x86_64__) || defined(_M_X64)
#include <xmmintrin.h>
#endif
#include <algorithm>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <mutex>
#include <queue>
#include <set>
#include <sstream>
#include <thread>

const char* const SYSTEM = "Linux";

// ---- Processes

static int to_fd (Stream stream) { return static_cast<int> (stream); }

bool write_all (Stream to, const void* data, size_t size) {
	if (to == NO_STREAM) return false;
	auto* at = static_cast<const unsigned char*> (data);
	while (size) {
		ssize_t done = ::write (to_fd (to), at, std::min<size_t> (size, 1u << 20));
		if (done < 0) {
			if (errno == EINTR) continue;
			return false;
		}
		if (done == 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}

bool read_all (Stream from, void* data, size_t size) {
	if (from == NO_STREAM) return false;
	auto* at = static_cast<unsigned char*> (data);
	while (size) {
		ssize_t done = ::read (to_fd (from), at, std::min<size_t> (size, 1u << 20));
		if (done < 0) {
			if (errno == EINTR) continue;
			return false;
		}
		if (done == 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}

void close_stream (Stream stream) {
	if (stream != NO_STREAM) ::close (to_fd (stream));
}

namespace {

constexpr int CHILD_IN_FD = 3;
constexpr int CHILD_OUT_FD = 4;

/** Moves `from` to `to` without closing the other pipe end if it already sits on `to`. */
void place_child_fds (int in_fd, int out_fd) {
	auto move_away = [] (int& fd, int avoid_a, int avoid_b) {
		if (fd == avoid_a || fd == avoid_b) {
			int moved = ::fcntl (fd, F_DUPFD, 5);
			if (moved >= 0) {
				::close (fd);
				fd = moved;
			}
		}
	};
	if (in_fd != CHILD_IN_FD && out_fd == CHILD_IN_FD) move_away (out_fd, CHILD_IN_FD, CHILD_OUT_FD);
	if (out_fd != CHILD_OUT_FD && in_fd == CHILD_OUT_FD) move_away (in_fd, CHILD_IN_FD, CHILD_OUT_FD);

	if (in_fd != CHILD_IN_FD) {
		if (::dup2 (in_fd, CHILD_IN_FD) < 0) ::_exit (127);
		::close (in_fd);
	}
	if (out_fd != CHILD_OUT_FD) {
		if (::dup2 (out_fd, CHILD_OUT_FD) < 0) ::_exit (127);
		::close (out_fd);
	}
	// Clear FD_CLOEXEC so the two pipe descriptors survive execv.
	::fcntl (CHILD_IN_FD, F_SETFD, 0);
	::fcntl (CHILD_OUT_FD, F_SETFD, 0);
}

/** Closes every file descriptor except the two pipe ends (and stdio 0..2 redirected to /dev/null). */
void close_other_fds () {
	// Close stdio 0..2 if open so no plugin inherits a pipe or socket on them, and replace with /dev/null.
	int devnull = ::open ("/dev/null", O_RDWR | O_CLOEXEC);
	if (devnull >= 0) {
		for (int fd = 0; fd <= 2; fd++) {
			if (devnull != fd) ::dup2 (devnull, fd);
		}
		if (devnull >= 5) ::close (devnull);
	}
#ifdef SYS_close_range
	if (::syscall (SYS_close_range, 5u, ~0u, 0u) == 0) return;
#endif
	// Fallback when close_range is unavailable: scan /proc/self/fd.
	DIR* dir = ::opendir ("/proc/self/fd");
	if (dir) {
		int dir_fd = ::dirfd (dir);
		while (dirent* entry = ::readdir (dir)) {
			if (entry->d_name[0] == '.') continue;
			char* end = nullptr;
			long fd = ::strtol (entry->d_name, &end, 10);
			if (!end || *end || fd < 5 || fd == dir_fd) continue;
			::close (static_cast<int> (fd));
		}
		::closedir (dir);
		return;
	}
	long max_fd = ::sysconf (_SC_OPEN_MAX);
	if (max_fd < 5 || max_fd > 65536) max_fd = 4096;
	for (int fd = 5; fd < static_cast<int> (max_fd); fd++) ::close (fd);
}

struct LinuxProcess : Process {
	pid_t pid;
	std::mutex lock;
	bool reaped {false};
	int status {0};

	explicit LinuxProcess (pid_t pid) : pid (pid) {}
	~LinuxProcess () override {
		std::lock_guard<std::mutex> guard (lock);
		if (!reaped) {
			int got = ::waitpid (pid, &status, WNOHANG);
			if (got == pid || (got < 0 && errno == ECHILD)) reaped = true;
		}
	}

	bool wait (int milliseconds) override {
		using Clock = std::chrono::steady_clock;
		auto deadline = Clock::now () + std::chrono::milliseconds (std::max (0, milliseconds));
		int sleep_ms = 1;
		for (;;) {
			{
				std::lock_guard<std::mutex> guard (lock);
				if (reaped) return true;
				int got = ::waitpid (pid, &status, WNOHANG);
				if (got == pid) { reaped = true; return true; }
				if (got < 0) {
					if (errno == EINTR) continue;
					if (errno == ECHILD) { reaped = true; return true; }
					return true;
				}
			}
			if (milliseconds <= 0 || Clock::now () >= deadline) return false;
			auto left = std::chrono::duration_cast<std::chrono::milliseconds> (deadline - Clock::now ()).count ();
			if (left <= 0) return false;
			std::this_thread::sleep_for (std::chrono::milliseconds (std::min<long long> (sleep_ms, left)));
			if (sleep_ms < 10) sleep_ms++;
		}
	}

	void kill () override {
		std::lock_guard<std::mutex> guard (lock);
		if (reaped) return;
		::kill (pid, SIGKILL);
		for (;;) {
			int got = ::waitpid (pid, &status, 0);
			if (got == pid || (got < 0 && errno == ECHILD)) { reaped = true; break; }
			if (got < 0 && errno != EINTR) break;
		}
	}

	int exit_code () override {
		std::lock_guard<std::mutex> guard (lock);
		if (WIFEXITED (status)) return WEXITSTATUS (status);
		if (WIFSIGNALED (status)) return 128 + WTERMSIG (status);
		return status;
	}
};

std::string self_path () {
	std::string buffer (4096, '\0');
	for (;;) {
		ssize_t n = ::readlink ("/proc/self/exe", &buffer[0], buffer.size ());
		if (n < 0) return "";
		if (static_cast<size_t> (n) < buffer.size ()) {
			buffer.resize (static_cast<size_t> (n));
			return buffer;
		}
		if (buffer.size () >= (1u << 20)) return "";
		buffer.resize (buffer.size () * 2);
	}
}

} // namespace

std::unique_ptr<Process> Process::start (const std::vector<std::string>& arguments, Stream& in, Stream& out) {
	std::string exe = self_path ();
	if (exe.empty ()) return nullptr;

	int to_child[2] {-1, -1};
	int from_child[2] {-1, -1};
	if (::pipe2 (to_child, O_CLOEXEC) != 0) return nullptr;
	if (::pipe2 (from_child, O_CLOEXEC) != 0) {
		::close (to_child[0]);
		::close (to_child[1]);
		return nullptr;
	}

	// Build argv before fork so the child does no heap allocation between fork and execv.
	std::string in_arg = std::to_string (CHILD_IN_FD);
	std::string out_arg = std::to_string (CHILD_OUT_FD);
	std::vector<char*> argv;
	argv.reserve (arguments.size () + 5);
	argv.push_back (const_cast<char*> (exe.c_str ()));
	argv.push_back (const_cast<char*> ("--helper"));
	argv.push_back (const_cast<char*> (in_arg.c_str ()));
	argv.push_back (const_cast<char*> (out_arg.c_str ()));
	for (auto& arg : arguments) argv.push_back (const_cast<char*> (arg.c_str ()));
	argv.push_back (nullptr);

	pid_t pid = ::fork ();
	if (pid < 0) {
		::close (to_child[0]); ::close (to_child[1]);
		::close (from_child[0]); ::close (from_child[1]);
		return nullptr;
	}
	if (pid == 0) {
		::close (to_child[1]);
		::close (from_child[0]);
		place_child_fds (to_child[0], from_child[1]);
		close_other_fds ();

		::execv (exe.c_str (), argv.data ());
		::_exit (127);
	}

	::close (to_child[0]);
	::close (from_child[1]);
	in = static_cast<Stream> (from_child[0]);
	out = static_cast<Stream> (to_child[1]);
	return std::make_unique<LinuxProcess> (pid);
}

// ---- Random numbers and hashes

Bytes random_bytes (size_t count) {
	Bytes bytes (count);
	size_t done = 0;
	while (done < count) {
		ssize_t n = ::getrandom (bytes.data () + done, count - done, 0);
		if (n < 0) {
			if (errno == EINTR) continue;
			if (errno == ENOSYS) {
				int fd = ::open ("/dev/urandom", O_RDONLY | O_CLOEXEC);
				if (fd < 0) ::_exit (1);
				while (done < count) {
					ssize_t r = ::read (fd, bytes.data () + done, count - done);
					if (r < 0) {
						if (errno == EINTR) continue;
						::close (fd);
						::_exit (1);
					}
					if (r == 0) { ::close (fd); ::_exit (1); }
					done += static_cast<size_t> (r);
				}
				::close (fd);
				return bytes;
			}
			::_exit (1);
		}
		done += static_cast<size_t> (n);
	}
	return bytes;
}

Bytes sha1 (const std::string& text) { return linux_hash::sha1_bytes (text.data (), text.size ()); }
Bytes sha256 (const std::string& text) { return linux_hash::sha256_bytes (text.data (), text.size ()); }

// ---- Files

namespace {

bool ensure_dirs (const std::string& path, mode_t leaf_mode) {
	if (path.empty ()) return false;
	for (size_t i = 1; i < path.size (); i++) {
		if (path[i] == '/') {
			std::string parent = path.substr (0, i);
			::mkdir (parent.c_str (), 0755);
		}
	}
	if (::mkdir (path.c_str (), leaf_mode) != 0 && errno != EEXIST) return false;
	::chmod (path.c_str (), leaf_mode);
	return true;
}

void hash_mix (uint64_t& h, uint64_t value) {
	h ^= value + 0x9e3779b97f4a7c15ull + (h << 6) + (h >> 2);
}

void hash_stat (uint64_t& h, const struct stat& st) {
	uint64_t ns = static_cast<uint64_t> (st.st_mtim.tv_sec) * 1000000000ull + static_cast<uint64_t> (st.st_mtim.tv_nsec);
	hash_mix (h, ns);
	hash_mix (h, static_cast<uint64_t> (st.st_size));
}

bool ends_with (const std::string& text, const std::string& suffix) {
	return text.size () >= suffix.size () && text.compare (text.size () - suffix.size (), suffix.size (), suffix) == 0;
}

std::string plugin_arch_folder () {
#if defined(__x86_64__)
	return "x86_64-linux";
#elif defined(__aarch64__)
	return "aarch64-linux";
#elif defined(__i386__)
	return "i386-linux";
#else
	return "x86_64-linux";
#endif
}

void collect_plugins_in (const std::string& root, const std::string& ending, std::vector<std::string>& out, int depth = 0) {
	if (depth > 8) return;
	DIR* dir = ::opendir (root.c_str ());
	if (!dir) return;
	while (dirent* entry = ::readdir (dir)) {
		if (!entry->d_name[0] || !strcmp (entry->d_name, ".") || !strcmp (entry->d_name, "..")) continue;
		std::string full = root + "/" + entry->d_name;
		if (ends_with (entry->d_name, ending)) {
			out.push_back (std::move (full));
			continue;
		}
		struct stat st {};
		if (::stat (full.c_str (), &st) == 0 && S_ISDIR (st.st_mode)) {
			collect_plugins_in (full, ending, out, depth + 1);
		}
	}
	::closedir (dir);
}

} // namespace

std::string data_folder () {
	const char* xdg = ::getenv ("XDG_DATA_HOME");
	std::string base;
	if (xdg && xdg[0] == '/') {
		base = xdg;
	} else {
		const char* home = ::getenv ("HOME");
		if (!home || !home[0]) return "";
		base = std::string (home) + "/.local/share";
	}
	while (base.size () > 1 && base.back () == '/') base.pop_back ();
	std::string folder = base + "/bloodline-companion";
	if (!ensure_dirs (folder, 0700)) return "";
	return folder;
}

FILE* open_file (const std::string& path, const char* mode) {
	if (path.empty () || !mode) return nullptr;
	bool read = strchr (mode, 'r') != nullptr;
	bool write = strchr (mode, 'w') != nullptr;
	bool append = strchr (mode, 'a') != nullptr;
	bool plus = strchr (mode, '+') != nullptr;
	int flags = O_CLOEXEC;
	if (plus) flags |= O_RDWR;
	else if (write || append) flags |= O_WRONLY;
	else if (read) flags |= O_RDONLY;
	else return nullptr;
	if (write) flags |= O_CREAT | O_TRUNC;
	if (append) flags |= O_CREAT | O_APPEND;

	int fd = ::open (path.c_str (), flags, 0600);
	if (fd < 0) return nullptr;
	if (write || append) ::fchmod (fd, 0600);
	FILE* file = ::fdopen (fd, mode);
	if (!file) ::close (fd);
	return file;
}

void remove_file (const std::string& path) {
	if (!path.empty ()) ::unlink (path.c_str ());
}

std::string last_name (const std::string& path) {
	auto pos = path.rfind ('/');
	return pos == std::string::npos ? path : path.substr (pos + 1);
}

std::vector<std::string> plugin_paths () {
	std::vector<std::string> paths;
	std::set<std::pair<dev_t, ino_t>> seen;
	const char* home = ::getenv ("HOME");
	if (home && home[0]) collect_plugins_in (std::string (home) + "/.vst3", ".vst3", paths);
	// Fedora's packages use lib64. On Arch that is another name for lib, so a folder is looked through only once.
	for (std::string folder : {"/usr/lib/vst3", "/usr/lib64/vst3", "/usr/local/lib/vst3", "/usr/local/lib64/vst3"}) {
		struct stat st {};
		if (::stat (folder.c_str (), &st) == 0 && seen.insert ({st.st_dev, st.st_ino}).second) collect_plugins_in (folder, ".vst3", paths);
	}
	std::sort (paths.begin (), paths.end ());
	paths.erase (std::unique (paths.begin (), paths.end ()), paths.end ());
	return paths;
}

std::vector<std::string> clap_folders () {
	std::vector<std::string> folders {"/usr/lib/clap", "/usr/lib64/clap", "/usr/local/lib/clap", "/usr/local/lib64/clap"};
	const char* home = ::getenv ("HOME");
	if (home && home[0]) folders.push_back (std::string (home) + "/.clap");
	const char* more = ::getenv ("CLAP_PATH");
	std::stringstream list (more ? more : "");
	for (std::string folder; std::getline (list, folder, ':');) folders.push_back (folder);
	return folders;
}

uint64_t changed_at (const std::string& plugin) {
	// On Linux, a VST3 plugin is a folder containing Contents/<arch>-linux/*.so.
	// Hash the mtime and size of the shared library file(s) inside, not the folder itself.
	std::string arch_dir = plugin + "/Contents/" + plugin_arch_folder ();
	DIR* dir = ::opendir (arch_dir.c_str ());
	if (dir) {
		std::vector<std::string> sos;
		while (dirent* entry = ::readdir (dir)) {
			if (!entry->d_name[0] || !strcmp (entry->d_name, ".") || !strcmp (entry->d_name, "..")) continue;
			if (ends_with (entry->d_name, ".so")) sos.push_back (arch_dir + "/" + entry->d_name);
		}
		::closedir (dir);
		if (!sos.empty ()) {
			std::sort (sos.begin (), sos.end ());
			uint64_t hash = 0;
			bool any = false;
			for (auto& so : sos) {
				struct stat st {};
				if (::stat (so.c_str (), &st) == 0) {
					hash_stat (hash, st);
					any = true;
				}
			}
			if (any) return hash;
		}
	}
	struct stat st {};
	if (::stat (plugin.c_str (), &st) == 0) {
		uint64_t hash = 0;
		hash_stat (hash, st);
		return hash;
	}
	return 0;
}

// ---- Sockets

static int sock_fd (Socket socket) { return static_cast<int> (socket); }

Socket listen_at (int& port) {
	int door = ::socket (AF_INET, SOCK_STREAM | SOCK_CLOEXEC, 0);
	if (door < 0) return NO_SOCKET;
	int reuse = 1;
	::setsockopt (door, SOL_SOCKET, SO_REUSEADDR, &reuse, sizeof reuse);
	sockaddr_in address {};
	address.sin_family = AF_INET;
	address.sin_port = htons (static_cast<uint16_t> (port));
	address.sin_addr.s_addr = htonl (INADDR_LOOPBACK);
	if (::bind (door, reinterpret_cast<sockaddr*> (&address), sizeof address) != 0 || ::listen (door, 8) != 0) {
		::close (door);
		return NO_SOCKET;
	}
	socklen_t size = sizeof address;
	if (::getsockname (door, reinterpret_cast<sockaddr*> (&address), &size)) { ::close (door); return NO_SOCKET; }
	port = ntohs (address.sin_port);
	return static_cast<Socket> (door);
}

Socket accept_from (Socket door) {
	int next = ::accept4 (sock_fd (door), nullptr, nullptr, SOCK_CLOEXEC);
	if (next < 0) return NO_SOCKET;
	int on = 1;
	::setsockopt (next, IPPROTO_TCP, TCP_NODELAY, &on, sizeof on);
	return static_cast<Socket> (next);
}

bool send_all (Socket socket, const void* data, size_t size) {
	if (socket == NO_SOCKET) return false;
	auto* at = static_cast<const unsigned char*> (data);
	while (size) {
		ssize_t done = ::send (sock_fd (socket), at, std::min<size_t> (size, 1u << 20), MSG_NOSIGNAL);
		if (done < 0) {
			if (errno == EINTR) continue;
			return false;
		}
		if (done == 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}

bool receive_all (Socket socket, void* data, size_t size) {
	if (socket == NO_SOCKET) return false;
	auto* at = static_cast<unsigned char*> (data);
	while (size) {
		ssize_t done = ::recv (sock_fd (socket), at, std::min<size_t> (size, 1u << 20), 0);
		if (done < 0) {
			if (errno == EINTR) continue;
			return false;
		}
		if (done == 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}

void set_patience (Socket socket, int milliseconds) {
	if (socket == NO_SOCKET) return;
	timeval patience {};
	if (milliseconds > 0) {
		patience.tv_sec = milliseconds / 1000;
		patience.tv_usec = (milliseconds % 1000) * 1000;
	}
	::setsockopt (sock_fd (socket), SOL_SOCKET, SO_RCVTIMEO, &patience, sizeof patience);
}

void end_socket (Socket socket) {
	if (socket != NO_SOCKET) ::shutdown (sock_fd (socket), SHUT_RDWR);
}

void close_socket (Socket socket) {
	if (socket != NO_SOCKET) ::close (sock_fd (socket));
}

// ---- The main thread

namespace {

using SteadyClock = std::chrono::steady_clock;

struct DelayedWork {
	SteadyClock::time_point when;
	uint64_t order;
	std::function<void ()> work;
	bool operator> (const DelayedWork& other) const {
		return when != other.when ? when > other.when : order > other.order;
	}
};

std::mutex main_lock;
std::deque<std::function<void ()>> immediate_work;
std::priority_queue<DelayedWork, std::vector<DelayedWork>, std::greater<DelayedWork>> delayed_work;
uint64_t next_order {0};
std::atomic<bool> stopping {false};
int wake_fd {-1};
std::thread::id main_thread_id;

void wake_main () {
	if (wake_fd < 0) return;
	uint64_t one = 1;
	ssize_t ignored = ::write (wake_fd, &one, sizeof one);
	(void) ignored;
}

void drain_wake () {
	if (wake_fd < 0) return;
	uint64_t count = 0;
	while (::read (wake_fd, &count, sizeof count) == sizeof count) {}
}

} // namespace

void start_main () {
	::signal (SIGPIPE, SIG_IGN);
	main_thread_id = std::this_thread::get_id ();
	stopping = false;
	if (wake_fd < 0) wake_fd = ::eventfd (0, EFD_NONBLOCK | EFD_CLOEXEC);
}

void post_to_main (std::function<void ()> work) {
	{
		std::lock_guard<std::mutex> guard (main_lock);
		immediate_work.push_back (std::move (work));
	}
	wake_main ();
}

void post_to_main_after_drawing (int milliseconds, std::function<void ()> work) {
	auto when = SteadyClock::now () + std::chrono::milliseconds (std::max (0, milliseconds));
	{
		std::lock_guard<std::mutex> guard (main_lock);
		delayed_work.push ({when, next_order++, std::move (work)});
	}
	wake_main ();
}

void do_on_main (const std::function<void ()>& work) {
	if (std::this_thread::get_id () == main_thread_id) {
		work ();
		return;
	}
	std::mutex done_lock;
	std::condition_variable done_cv;
	bool done = false;
	post_to_main ([&] {
		work ();
		{
			std::lock_guard<std::mutex> guard (done_lock);
			done = true;
		}
		done_cv.notify_one ();
	});
	std::unique_lock<std::mutex> guard (done_lock);
	done_cv.wait (guard, [&] { return done || stopping.load (); });
}

int do_work () {
	drain_wake ();
	for (;;) {
		std::function<void ()> job;
		{
			std::lock_guard<std::mutex> guard (main_lock);
			if (immediate_work.empty ()) break;
			job = std::move (immediate_work.front ());
			immediate_work.pop_front ();
		}
		if (job) job ();
		if (stopping) return 0;
	}

	// One delayed task at a time, or slow ones would leave the window of a plugin no turn.
	std::function<void ()> later;
	{
		std::lock_guard<std::mutex> guard (main_lock);
		if (!delayed_work.empty () && delayed_work.top ().when <= SteadyClock::now ()) {
			later = std::move (const_cast<DelayedWork&> (delayed_work.top ()).work);
			delayed_work.pop ();
		}
	}
	if (later) later ();
	if (stopping) return 0;

	std::lock_guard<std::mutex> guard (main_lock);
	if (!immediate_work.empty ()) return 0;
	if (delayed_work.empty ()) return -1;
	auto left = std::chrono::duration_cast<std::chrono::milliseconds> (delayed_work.top ().when - SteadyClock::now ()).count ();
	return left > 0 ? static_cast<int> (std::min<long long> (left, 60000)) : 0;
}

int work_waits () { return wake_fd; }

void run_main () {
	while (!stopping) {
		int timeout_ms = do_work ();
		if (stopping) return;
		std::vector<pollfd> waiting {{wake_fd, POLLIN, 0}};
		int windows_ms = windows_wait (waiting);
		if (windows_ms >= 0 && (timeout_ms < 0 || windows_ms < timeout_ms)) timeout_ms = windows_ms;
		// After a failed poll nothing is ready. `poll` says nothing about that in `revents`.
		if (::poll (waiting.data (), waiting.size (), timeout_ms) < 0) for (auto& one : waiting) one.revents = 0;
		windows_turn (waiting);
	}
}

void stop_main () {
	stopping = true;
	wake_main ();
}

struct LinuxBell : Bell {
	sem_t signal;
	LinuxBell () { ::sem_init (&signal, 0, 0); }
	~LinuxBell () override { ::sem_destroy (&signal); }
	void ring () override { ::sem_post (&signal); }
	void wait (int milliseconds) override {
		timespec until;
		::clock_gettime (CLOCK_REALTIME, &until);
		until.tv_nsec += static_cast<long> (milliseconds % 1000) * 1000000;
		until.tv_sec += milliseconds / 1000 + until.tv_nsec / 1000000000;
		until.tv_nsec %= 1000000000;
		::sem_timedwait (&signal, &until);
	}
};
std::unique_ptr<Bell> Bell::make () { return std::make_unique<LinuxBell> (); }

void prepare_sound_thread () {
#if defined(__x86_64__) || defined(_M_X64)
	_mm_setcsr (_mm_getcsr () | 0x8040);
#endif
	// Best effort: unprivileged processes typically cannot lower nice value.
	::setpriority (PRIO_PROCESS, 0, -5);
}
