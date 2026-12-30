#include "children.h"
#include "public.sdk/source/vst/hosting/module.h"
#include <algorithm>
#include <cstdio>
#include <sstream>

static bool write_all (HANDLE to, const void* data, size_t size) {
	auto* at = static_cast<const char*> (data);
	for (DWORD done; size; at += done, size -= done)
		if (!WriteFile (to, at, static_cast<DWORD> (std::min<size_t> (size, 1u << 20)), &done, nullptr)) return false;
	return true;
}
static bool read_all (HANDLE from, void* data, size_t size) {
	auto* at = static_cast<char*> (data);
	for (DWORD done; size; at += done, size -= done)
		if (!ReadFile (from, at, static_cast<DWORD> (std::min<size_t> (size, 1u << 20)), &done, nullptr) || !done) return false;
	return true;
}

bool Pipe::send (Type type, const void* data, size_t size) {
	std::lock_guard<std::mutex> guard (lock);
	uint32_t head[2] {type, static_cast<uint32_t> (size)};
	return write_all (out, head, sizeof head) && write_all (out, data, size);
}
bool Pipe::receive (Type& type, Bytes& data) {
	uint32_t head[2];
	if (!read_all (in, head, sizeof head) || head[1] > MAX_MESSAGE) return false;
	type = static_cast<Type> (head[0]);
	data.resize (head[1]);
	return data.empty () || read_all (in, data.data (), data.size ());
}
void Pipe::close () {
	if (in) CloseHandle (in);
	if (out) CloseHandle (out);
	in = out = nullptr;
}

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

HANDLE start_child (const std::wstring& arguments, Pipe& pipe) {
	SECURITY_ATTRIBUTES inherit {sizeof inherit, nullptr, TRUE};
	HANDLE theirs[2] {}, ours_out {}, ours_in {};
	if (!CreatePipe (&theirs[0], &ours_out, &inherit, 1 << 20)) return nullptr;
	if (!CreatePipe (&ours_in, &theirs[1], &inherit, 1 << 20)) {
		CloseHandle (theirs[0]); CloseHandle (ours_out);
		return nullptr;
	}
	SetHandleInformation (ours_out, HANDLE_FLAG_INHERIT, 0);
	SetHandleInformation (ours_in, HANDLE_FLAG_INHERIT, 0);

	// Only these two handles are passed on. Otherwise one helper would keep the pipes of another open.
	SIZE_T size = 0;
	InitializeProcThreadAttributeList (nullptr, 1, 0, &size);
	Bytes room (size);
	STARTUPINFOEXW start {};
	start.StartupInfo.cb = sizeof start;
	start.lpAttributeList = reinterpret_cast<LPPROC_THREAD_ATTRIBUTE_LIST> (room.data ());
	InitializeProcThreadAttributeList (start.lpAttributeList, 1, 0, &size);
	UpdateProcThreadAttribute (start.lpAttributeList, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, theirs, sizeof theirs, nullptr, nullptr);

	wchar_t self[32768];
	GetModuleFileNameW (nullptr, self, 32768);
	std::wstring line = L"\"" + std::wstring (self) + L"\" --helper " + std::to_wstring (reinterpret_cast<uintptr_t> (theirs[0])) + L" " +
		std::to_wstring (reinterpret_cast<uintptr_t> (theirs[1])) + L" " + arguments;
	PROCESS_INFORMATION made {};
	bool ok = CreateProcessW (self, &line[0], nullptr, nullptr, TRUE, CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT, nullptr, nullptr, &start.StartupInfo, &made);
	DeleteProcThreadAttributeList (start.lpAttributeList);
	CloseHandle (theirs[0]);
	CloseHandle (theirs[1]);
	pipe.in = ours_in;
	pipe.out = ours_out;
	if (!ok) { pipe.close (); return nullptr; }
	AssignProcessToJobObject (family (), made.hProcess);
	ResumeThread (made.hThread);
	CloseHandle (made.hThread);
	return made.hProcess;
}

// Every thread that uses the handles also holds the child, so nobody is using them here.
Child::~Child () {
	if (process) CloseHandle (process);
	pipe.close ();
}

std::shared_ptr<Child> Child::start (const std::wstring& arguments, Receive receive, std::function<void ()> gone) {
	auto child = std::make_shared<Child> ();
	child->process = start_child (arguments, child->pipe);
	if (!child->process) return nullptr;
	std::thread writer ([child] { child->write (); });
	std::thread ([child, receive, gone, writer = std::move (writer)] () mutable {
		Pipe::Type type;
		Bytes data;
		while (child->pipe.receive (type, data)) if (!child->stopped) receive (type, data);
		if (!child->stopped) gone ();
		child->finish ();
		writer.join ();
	}).detach ();
	return child;
}

bool Child::send (Pipe::Type type, Bytes data) {
	std::lock_guard<std::mutex> guard (lock);
	if (stopping || waiting.size () >= 32) return false;
	waiting.push_back ({type, std::move (data)});
	more.notify_one ();
	return true;
}

void Child::write () {
	for (;;) {
		Item item;
		{
			std::unique_lock<std::mutex> guard (lock);
			more.wait (guard, [this] { return stopping || !waiting.empty (); });
			if (stopping) return;
			item = std::move (waiting.front ());
			waiting.pop_front ();
		}
		if (!pipe.send (item.type, item.data.data (), item.data.size ())) return;
	}
}

void Child::finish () {
	std::lock_guard<std::mutex> guard (lock);
	stopping = true;
	more.notify_one ();
}

void Child::stop () {
	if (stopped.exchange (true)) return;
	finish ();
	std::thread ([self = shared_from_this ()] {
		// A plugin that hangs leaves the pipe full, so this may wait until the process has been ended.
		std::thread ask ([self] { self->pipe.send ("0 close"); });
		if (WaitForSingleObject (self->process, 3000) != WAIT_OBJECT_0) TerminateProcess (self->process, 1);
		ask.join ();
	}).detach ();
}

// ---- The list of plugins

static uint64_t changed_at (const std::wstring& path) {
	uint64_t newest = 0;
	// A plugin may be a folder with the real file inside.
	auto name = path.substr (path.find_last_of (L"\\/") + 1);
	for (auto& file : {path, path + L"\\Contents\\x86_64-win\\" + name}) {
		WIN32_FILE_ATTRIBUTE_DATA about;
		if (GetFileAttributesExW (file.c_str (), GetFileExInfoStandard, &about))
			newest = std::max (newest, static_cast<uint64_t> (about.ftLastWriteTime.dwHighDateTime) << 32 | about.ftLastWriteTime.dwLowDateTime);
	}
	return newest;
}

static std::vector<std::string> split (const std::string& line, char at) {
	std::vector<std::string> parts;
	std::stringstream stream (line);
	for (std::string part; std::getline (stream, part, at);) parts.push_back (part);
	return parts;
}

/** One line for each plugin: id, name, vendor, version, instrument. */
static std::vector<Found> read_plugins (const std::string& text, const std::wstring& path) {
	std::vector<Found> plugins;
	for (auto& line : split (text, '\n')) {
		auto part = split (line, '\t');
		if (part.size () == 5) plugins.push_back ({part[0], part[1], part[2], part[3], part[4] == "1", path});
	}
	return plugins;
}
static std::string write_plugins (const std::vector<Found>& plugins) {
	std::string text;
	for (auto& p : plugins) text += p.id + "\t" + p.name + "\t" + p.vendor + "\t" + p.version + "\t" + (p.instrument ? "1" : "0") + "\n";
	return text;
}

/** Opens a file in its own process. Returns why that failed, or nothing. */
static std::string look_inside (const std::wstring& path, std::vector<Found>& plugins) {
	Pipe pipe;
	HANDLE process = start_child (L"scan \"" + path + L"\"", pipe);
	if (!process) return "Windows could not start a process for it";
	std::string text, why = "It crashed";
	std::thread reader ([&] {
		Pipe::Type type;
		Bytes data;
		if (!pipe.receive (type, data)) return;
		text.assign (data.begin (), data.end ());
		why = type == Pipe::TEXT ? "" : text;
	});
	bool late = WaitForSingleObject (process, 30000) != WAIT_OBJECT_0;
	if (late) TerminateProcess (process, 1);
	reader.join ();
	DWORD code = 0;
	GetExitCodeProcess (process, &code);
	CloseHandle (process);
	pipe.close ();
	if (why.empty ()) plugins = read_plugins (text, path);
	else if (late) why = "It did not answer within 30 seconds";
	else if (text.empty ()) why += " (code " + std::to_string (code) + ")";
	return why;
}

void Scanner::start (std::wstring folder, std::function<void ()> on_done) {
	cache = folder + L"\\plugins.txt";
	done = std::move (on_done);
	load ();
	scan (false);
}

void Scanner::scan (bool failed) {
	if (scanning.exchange (true)) return;
	std::thread ([this, failed] { run (failed); scanning = false; done (); }).detach ();
}

void Scanner::run (bool failed) {
	std::vector<File> before, now;
	{ std::lock_guard<std::mutex> guard (lock); before = files; }
	for (auto& name : VST3::Hosting::Module::getModulePaths ()) {
		auto path = widen (name);
		std::replace (path.begin (), path.end (), L'/', L'\\');
		auto changed = changed_at (path);
		auto known = std::find_if (before.begin (), before.end (), [&] (const File& f) { return f.path == path && f.changed == changed; });
		if (known != before.end () && !(failed && !known->why.empty ())) { now.push_back (*known); continue; }
		File file {path, changed, "", {}};
		file.why = look_inside (path, file.plugins);
		now.push_back (std::move (file));
		// Pages can use what is known so far, and a restart does not begin again.
		std::lock_guard<std::mutex> guard (lock);
		files = now;
		for (auto& old : before)
			if (std::none_of (now.begin (), now.end (), [&] (const File& f) { return f.path == old.path; })) files.push_back (old);
		save ();
	}
	std::lock_guard<std::mutex> guard (lock);
	files = std::move (now);
	save ();
}

// A block for each file: its path, when it changed, and "ok" or why it failed. Then its plugins, then an empty line.
void Scanner::load () {
	FILE* from = _wfopen (cache.c_str (), L"rb");
	if (!from) return;
	std::string text;
	char part[4096];
	for (size_t n; (n = fread (part, 1, sizeof part, from)) > 0;) text.append (part, n);
	fclose (from);
	std::lock_guard<std::mutex> guard (lock);
	for (size_t at = 0, end; (end = text.find ("\n\n", at)) != std::string::npos; at = end + 2) {
		auto block = text.substr (at, end - at + 1);
		auto first = block.find ('\n');
		auto head = split (block.substr (0, first), '\t');
		if (head.size () != 3) continue;
		File file {widen (head[0]), strtoull (head[1].c_str (), nullptr, 10), head[2] == "ok" ? "" : head[2], {}};
		file.plugins = read_plugins (block.substr (first + 1), file.path);
		files.push_back (std::move (file));
	}
}
void Scanner::save () {
	FILE* to = _wfopen (cache.c_str (), L"wb");
	if (!to) return;
	for (auto& f : files) {
		auto text = narrow (f.path) + "\t" + std::to_string (f.changed) + "\t" + (f.why.empty () ? "ok" : f.why) + "\n" + write_plugins (f.plugins) + "\n";
		fwrite (text.data (), 1, text.size (), to);
	}
	fclose (to);
}

std::string Scanner::list () {
	std::string plugins, failed;
	std::lock_guard<std::mutex> guard (lock);
	for (auto& file : files) {
		if (!file.why.empty ())
			failed += (failed.empty () ? "" : ",") + ("{\"file\":" + quoted (narrow (file.path.substr (file.path.find_last_of (L'\\') + 1)))) + ",\"why\":" + quoted (file.why) + "}";
		for (auto& p : file.plugins)
			plugins += (plugins.empty () ? "" : ",") + ("{\"id\":" + quoted (p.id)) + ",\"name\":" + quoted (p.name) + ",\"vendor\":" + quoted (p.vendor) +
				",\"version\":" + quoted (p.version) + ",\"instrument\":" + (p.instrument ? "true}" : "false}");
	}
	return std::string (",\"scanning\":") + (scanning ? "true" : "false") + ",\"plugins\":[" + plugins + "],\"failed\":[" + failed + "]}";
}

bool Scanner::find (const std::string& id, Found& found) {
	std::lock_guard<std::mutex> guard (lock);
	for (auto& file : files)
		for (auto& p : file.plugins)
			if (p.id == id) { found = p; return true; }
	return false;
}
