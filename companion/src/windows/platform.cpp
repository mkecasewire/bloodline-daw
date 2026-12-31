// Processes, hashes, files, sockets and the main thread on Windows.
#include "system.h"
#include "../platform.h"
#include "public.sdk/source/vst/hosting/module.h"
#include <bcrypt.h>
#include <ole2.h>
#include <shlobj.h>
#include <ws2tcpip.h>
#include <xmmintrin.h>
#include <algorithm>
#include <sstream>

const char* const SYSTEM = "Windows";

std::string narrow (const std::wstring& text) {
	std::string result (static_cast<size_t> (WideCharToMultiByte (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), nullptr, 0, nullptr, nullptr)), 0);
	WideCharToMultiByte (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), &result[0], static_cast<int> (result.size ()), nullptr, nullptr);
	return result;
}
std::wstring widen (const std::string& text) {
	std::wstring result (static_cast<size_t> (MultiByteToWideChar (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), nullptr, 0)), 0);
	MultiByteToWideChar (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), &result[0], static_cast<int> (result.size ()));
	return result;
}

// ---- Processes

static HANDLE handle (Stream stream) { return reinterpret_cast<HANDLE> (stream); }

bool write_all (Stream to, const void* data, size_t size) {
	auto* at = static_cast<const char*> (data);
	for (DWORD done; size; at += done, size -= done)
		if (!WriteFile (handle (to), at, static_cast<DWORD> (std::min<size_t> (size, 1u << 20)), &done, nullptr)) return false;
	return true;
}
bool read_all (Stream from, void* data, size_t size) {
	auto* at = static_cast<char*> (data);
	for (DWORD done; size; at += done, size -= done)
		if (!ReadFile (handle (from), at, static_cast<DWORD> (std::min<size_t> (size, 1u << 20)), &done, nullptr) || !done) return false;
	return true;
}
void close_stream (Stream stream) { CloseHandle (handle (stream)); }

/** Ends every helper when the companion ends, however that happens. */
static HANDLE family () {
	static HANDLE job = [] {
		HANDLE made = CreateJobObjectW (nullptr, nullptr);
		JOBOBJECT_EXTENDED_LIMIT_INFORMATION limits {};
		limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
		SetInformationJobObject (made, JobObjectExtendedLimitInformation, &limits, sizeof limits);
		return made;
	}();
	return job;
}

struct WindowsProcess : Process {
	HANDLE process;
	explicit WindowsProcess (HANDLE process) : process (process) {}
	~WindowsProcess () override { CloseHandle (process); }
	bool wait (int milliseconds) override { return WaitForSingleObject (process, static_cast<DWORD> (milliseconds)) == WAIT_OBJECT_0; }
	void kill () override { TerminateProcess (process, 1); }
	int exit_code () override {
		DWORD code = 0;
		GetExitCodeProcess (process, &code);
		return static_cast<int> (code);
	}
};

std::unique_ptr<Process> Process::start (const std::vector<std::string>& arguments, Stream& in, Stream& out) {
	SECURITY_ATTRIBUTES inherit {sizeof inherit, nullptr, TRUE};
	HANDLE theirs[2] {}, ours_out {}, ours_in {};
	if (!CreatePipe (&theirs[0], &ours_out, &inherit, 1 << 20)) return nullptr;
	if (!CreatePipe (&ours_in, &theirs[1], &inherit, 1 << 20)) {
		CloseHandle (theirs[0]); CloseHandle (ours_out);
		return nullptr;
	}
	SetHandleInformation (ours_out, HANDLE_FLAG_INHERIT, 0);
	SetHandleInformation (ours_in, HANDLE_FLAG_INHERIT, 0);

	// Only these two handles are passed on. Otherwise one helper would keep the pipes of another open. A helper belongs to the
	// family from its first moment.
	HANDLE job = family ();
	SIZE_T size = 0;
	InitializeProcThreadAttributeList (nullptr, 2, 0, &size);
	Bytes room (size);
	STARTUPINFOEXW start {};
	start.StartupInfo.cb = sizeof start;
	start.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST> (room.data ());
	InitializeProcThreadAttributeList (start.lpAttributeList, 2, 0, &size);
	UpdateProcThreadAttribute (start.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, theirs, sizeof theirs, nullptr, nullptr);
	UpdateProcThreadAttribute (start.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST, &job, sizeof job, nullptr, nullptr);

	wchar_t self[32768];
	GetModuleFileNameW (nullptr, self, 32768);
	std::wstring line = L"\"" + std::wstring (self) + L"\" --helper " + std::to_wstring (reinterpret_cast<uintptr_t> (theirs[0])) + L" " +
		std::to_wstring (reinterpret_cast<uintptr_t> (theirs[1]));
	// None of them has a quote in it: they are numbers, ids and the paths of files.
	for (auto& argument : arguments) line += L" \"" + widen (argument) + L"\"";
	PROCESS_INFORMATION made {};
	bool ok = CreateProcessW (self, &line[0], nullptr, nullptr, TRUE, EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &start.StartupInfo, &made);
	DeleteProcThreadAttributeList (start.lpAttributeList);
	CloseHandle (theirs[0]);
	CloseHandle (theirs[1]);
	if (!ok) {
		CloseHandle (ours_in); CloseHandle (ours_out);
		return nullptr;
	}
	in = reinterpret_cast<Stream> (ours_in);
	out = reinterpret_cast<Stream> (ours_out);
	CloseHandle (made.hThread);
	return std::make_unique<WindowsProcess> (made.hProcess);
}

// ---- Random numbers and hashes

Bytes random_bytes (size_t count) {
	Bytes bytes (count);
	if (BCryptGenRandom (nullptr, bytes.data (), static_cast<ULONG> (count), BCRYPT_USE_SYSTEM_PREFERRED_RNG)) ExitProcess (1);
	return bytes;
}
static Bytes hash (LPCWSTR kind, size_t size, const std::string& text) {
	Bytes result (size);
	BCRYPT_ALG_HANDLE algorithm;
	BCRYPT_HASH_HANDLE work;
	if (BCryptOpenAlgorithmProvider (&algorithm, kind, nullptr, 0) || BCryptCreateHash (algorithm, &work, nullptr, 0, nullptr, 0, 0)) ExitProcess (1);
	BCryptHashData (work, reinterpret_cast<PUCHAR> (const_cast<char*> (text.data ())), static_cast<ULONG> (text.size ()), 0);
	BCryptFinishHash (work, result.data (), static_cast<ULONG> (size), 0);
	BCryptDestroyHash (work);
	BCryptCloseAlgorithmProvider (algorithm, 0);
	return result;
}
Bytes sha1 (const std::string& text) { return hash (BCRYPT_SHA1_ALGORITHM, 20, text); }
Bytes sha256 (const std::string& text) { return hash (BCRYPT_SHA256_ALGORITHM, 32, text); }

// ---- Files

/** With `\` alone, as paths are kept. */
static std::string native (std::string path) {
	std::replace (path.begin (), path.end (), '/', '\\');
	return path;
}

std::string data_folder () {
	wchar_t* local = nullptr;
	SHGetKnownFolderPath (FOLDERID_LocalAppData, 0, nullptr, &local);
	std::wstring folder = std::wstring (local ? local : L".") + L"\\Bloodline Companion";
	CoTaskMemFree (local);
	CreateDirectoryW (folder.c_str (), nullptr);
	return narrow (folder);
}
FILE* open_file (const std::string& path, const char* mode) { return _wfopen (widen (native (path)).c_str (), widen (mode).c_str ()); }
void remove_file (const std::string& path) { DeleteFileW (widen (native (path)).c_str ()); }
std::string last_name (const std::string& path) { return path.substr (path.find_last_of ("\\/") + 1); }

std::vector<std::string> plugin_paths () {
	auto paths = VST3::Hosting::Module::getModulePaths ();
	std::transform (paths.begin (), paths.end (), paths.begin (), native);
	return paths;
}

std::vector<std::string> clap_folders () {
	std::vector<std::string> folders;
	auto add = [&] (const KNOWNFOLDERID& id, const char* below) {
		wchar_t* known = nullptr;
		if (SHGetKnownFolderPath (id, KF_FLAG_DONT_VERIFY, nullptr, &known) == S_OK) folders.push_back (narrow (known) + below);
		CoTaskMemFree (known);
	};
	// `C:\Program Files\Common Files\CLAP`, and one for this user alone.
	add (FOLDERID_ProgramFilesCommon, "\\CLAP");
	add (FOLDERID_LocalAppData, "\\Programs\\Common\\CLAP");
	const wchar_t* more = _wgetenv (L"CLAP_PATH");
	std::stringstream list (more ? narrow (more) : "");
	for (std::string folder; std::getline (list, folder, ';');) folders.push_back (native (folder));
	return folders;
}

uint64_t changed_at (const std::string& plugin) {
	uint64_t stamp = 0;
	// A plugin may be a folder with the real file inside.
	for (auto& file : {plugin, plugin + "\\Contents\\x86_64-win\\" + last_name (plugin)}) {
		WIN32_FILE_ATTRIBUTE_DATA about;
		if (!GetFileAttributesExW (widen (file).c_str (), GetFileExInfoStandard, &about)) continue;
		auto time = static_cast<uint64_t> (about.ftLastWriteTime.dwHighDateTime) << 32 | about.ftLastWriteTime.dwLowDateTime;
		auto size = static_cast<uint64_t> (about.nFileSizeHigh) << 32 | about.nFileSizeLow;
		stamp = (stamp * 1099511628211ull + time) * 1099511628211ull + size;
	}
	return stamp;
}

// ---- Sockets

static SOCKET plug (Socket socket) { return static_cast<SOCKET> (socket); }

Socket listen_at (int& port) {
	WSADATA data;
	if (WSAStartup (MAKEWORD (2, 2), &data)) return NO_SOCKET;
	SOCKET door = socket (AF_INET, SOCK_STREAM, 0);
	sockaddr_in address {};
	address.sin_family = AF_INET;
	address.sin_port = htons (static_cast<u_short> (port));
	address.sin_addr.s_addr = htonl (INADDR_LOOPBACK);
	int only = 1;
	setsockopt (door, SOL_SOCKET, SO_EXCLUSIVEADDRUSE, reinterpret_cast<char*> (&only), sizeof only);
	if (bind (door, reinterpret_cast<sockaddr*> (&address), sizeof address) || listen (door, 8)) { closesocket (door); return NO_SOCKET; }
	int size = sizeof address;
	if (::getsockname (door, reinterpret_cast<sockaddr*> (&address), &size)) { closesocket (door); return NO_SOCKET; }
	port = ntohs (address.sin_port);
	return static_cast<Socket> (door);
}
Socket accept_from (Socket door) {
	SOCKET next = accept (plug (door), nullptr, nullptr);
	if (next == INVALID_SOCKET) return NO_SOCKET;
	int on = 1;
	setsockopt (next, IPPROTO_TCP, TCP_NODELAY, reinterpret_cast<char*> (&on), sizeof on);
	return static_cast<Socket> (next);
}
bool send_all (Socket socket, const void* data, size_t size) {
	auto* at = static_cast<const char*> (data);
	while (size) {
		int done = send (plug (socket), at, static_cast<int> (std::min<size_t> (size, 1u << 20)), 0);
		if (done <= 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}
bool receive_all (Socket socket, void* data, size_t size) {
	auto* at = static_cast<char*> (data);
	while (size) {
		int done = recv (plug (socket), at, static_cast<int> (std::min<size_t> (size, 1u << 20)), 0);
		if (done <= 0) return false;
		at += done;
		size -= static_cast<size_t> (done);
	}
	return true;
}
void set_patience (Socket socket, int milliseconds) {
	DWORD patience = static_cast<DWORD> (milliseconds);
	setsockopt (plug (socket), SOL_SOCKET, SO_RCVTIMEO, reinterpret_cast<char*> (&patience), sizeof patience);
}
void end_socket (Socket socket) { shutdown (plug (socket), SD_BOTH); }
void close_socket (Socket socket) { closesocket (plug (socket)); }

// ---- The main thread

/** Receives the work for the main thread. It is never seen. */
static HWND messages;
HWND own_window;
static const UINT WORK = WM_APP + 1, WORK_AND_WAIT = WM_APP + 2, WORK_LATER = WM_APP + 3;

static LRESULT CALLBACK on_work (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
	// Only the thread of a window may start its timers. A timer comes after all other messages, and after drawing.
	if (kind == WORK_LATER && SetTimer (hwnd, static_cast<UINT_PTR> (second), static_cast<UINT> (first), nullptr)) return 0;
	if (kind == WM_TIMER) {
		KillTimer (hwnd, first);
		second = static_cast<LPARAM> (first);
	}
	if (kind == WORK || kind == WORK_LATER || kind == WM_TIMER) {
		std::unique_ptr<std::function<void ()>> work (reinterpret_cast<std::function<void ()>*> (second));
		(*work) ();
		return 0;
	}
	if (kind == WORK_AND_WAIT) {
		(*reinterpret_cast<const std::function<void ()>*> (second)) ();
		return 0;
	}
	return DefWindowProcW (hwnd, kind, first, second);
}

void start_main () {
	OleInitialize (nullptr);
	WNDCLASSW kind {};
	kind.lpfnWndProc = on_work;
	kind.hInstance = GetModuleHandleW (nullptr);
	kind.lpszClassName = L"BloodlineMessages";
	RegisterClassW (&kind);
	messages = CreateWindowW (kind.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, kind.hInstance, nullptr);
}
void post_to_main (std::function<void ()> work) {
	auto* moved = new std::function<void ()> (std::move (work));
	if (!PostMessageW (messages, WORK, 0, reinterpret_cast<LPARAM> (moved))) delete moved;
}
void post_to_main_after_drawing (int milliseconds, std::function<void ()> work) {
	auto* moved = new std::function<void ()> (std::move (work));
	if (!PostMessageW (messages, WORK_LATER, static_cast<WPARAM> (milliseconds), reinterpret_cast<LPARAM> (moved))) delete moved;
}
void do_on_main (const std::function<void ()>& work) { SendMessageW (messages, WORK_AND_WAIT, 0, reinterpret_cast<LPARAM> (&work)); }
void run_main () {
	MSG next;
	while (GetMessageW (&next, nullptr, 0, 0) > 0) {
		if (own_window && IsDialogMessageW (own_window, &next)) continue;
		if (took_space (next)) continue;
		TranslateMessage (&next);
		DispatchMessageW (&next);
	}
}
void stop_main () { PostMessageW (messages, WM_QUIT, 0, 0); }

struct WindowsBell : Bell {
	HANDLE event {CreateEventW (nullptr, FALSE, FALSE, nullptr)};
	~WindowsBell () override { CloseHandle (event); }
	void ring () override { SetEvent (event); }
	void wait (int milliseconds) override { WaitForSingleObject (event, static_cast<DWORD> (milliseconds)); }
};
std::unique_ptr<Bell> Bell::make () { return std::make_unique<WindowsBell> (); }

void prepare_sound_thread () {
	_mm_setcsr (_mm_getcsr () | 0x8040);
	SetThreadPriority (GetCurrentThread (), THREAD_PRIORITY_ABOVE_NORMAL);
}
