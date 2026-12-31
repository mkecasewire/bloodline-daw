#include "children.h"
#include "clap.h"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <filesystem>
#include <set>
#include <unordered_map>
#include <sstream>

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
	if (in != NO_STREAM) close_stream (in);
	if (out != NO_STREAM) close_stream (out);
	in = out = NO_STREAM;
}

std::shared_ptr<Child> Child::start (const std::vector<std::string>& arguments, Receive receive, std::function<void ()> gone) {
	auto child = std::make_shared<Child> ();
	child->process = Process::start (arguments, child->pipe.in, child->pipe.out);
	if (!child->process) return nullptr;
	std::thread ([child] { child->watch (); }).detach ();
	std::thread writer ([child] { child->write (); });
	std::thread ([child, receive, gone, writer = std::move (writer)] () mutable {
		Pipe::Type type;
		Bytes data;
		while (child->pipe.receive (type, data)) if (!child->stopped) {
			if (type != Pipe::TEXT || (data.size () >= 6 && !memcmp (data.data (), "{\"re\":", 6))) {
				std::lock_guard<std::mutex> guard (child->lock);
				if (!child->asked.empty ()) child->asked.pop_front ();
				++child->answers;
				child->progress.notify_one ();
			}
			receive (type, data);
		}
		if (!child->stopped) gone ();
		child->finish ();
		writer.join ();
	}).detach ();
	return child;
}

bool Child::send (Pipe::Type type, Bytes data) {
	std::lock_guard<std::mutex> guard (lock);
	if (stopping || waiting.size () >= 32) return false;
	Limit limit {60};
	if (type == Pipe::BINARY) {
		Head head {};
		if (data.size () >= sizeof head) memcpy (&head, data.data (), sizeof head);
		limit = head.kind == AUDIO || head.kind == SIDE_AUDIO || head.kind == PAIR_AUDIO ? Limit (8) : PATIENT;
	} else {
		std::istringstream words (std::string (data.begin (), data.end ()));
		std::string re, word;
		words >> re >> word;
		if (word == "show") limit = PATIENT;
	}
	asked.push_back (limit);
	waiting.push_back ({type, std::move (data)});
	progress.notify_one ();
	more.notify_one ();
	return true;
}

// Neither waiting for a blocked pipe nor a steady stream of meter events can hide a request that hangs. A crash can look like that
// too: Windows may hide a fault in work that came as a message, and then nobody answers. Ending the process tells the page.
void Child::watch () {
	std::unique_lock<std::mutex> guard (lock);
	for (;;) {
		progress.wait (guard, [this] { return stopping || !asked.empty (); });
		if (stopping) return;
		auto before = answers;
		auto limit = asked.front ();
		if (!progress.wait_for (guard, limit, [this, before] { return stopping || answers != before; })) {
			process->kill ();
			return;
		}
	}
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
	progress.notify_one ();
}

void Child::stop () {
	if (stopped.exchange (true)) return;
	finish ();
	std::thread ([self = shared_from_this ()] {
		// A plugin that hangs leaves the pipe full, so this may wait until the process has been ended.
		std::thread ask ([self] { self->pipe.send ("0 close"); });
		if (!self->process->wait (3000)) self->process->kill ();
		ask.join ();
	}).detach ();
}

// ---- The list of plugins

static std::vector<std::string> split (const std::string& line, char at) {
	std::vector<std::string> parts;
	std::stringstream stream (line);
	for (std::string part; std::getline (stream, part, at);) parts.push_back (part);
	return parts;
}

/** One line for each plugin: id, name, vendor, version, instrument, kinds. */
static std::vector<Found> read_plugins (const std::string& text, const std::string& path) {
	std::vector<Found> plugins;
	for (auto& line : split (text, '\n')) {
		auto part = split (line, '\t');
		if (part.size () == 5 || part.size () == 6) plugins.push_back ({part[0], part[1], part[2], part[3], part[4] == "1", path, part.size () == 6 ? part[5] : ""});
	}
	return plugins;
}
static std::string write_plugins (const std::vector<Found>& plugins) {
	std::string text;
	for (auto& p : plugins) text += p.id + "\t" + p.name + "\t" + p.vendor + "\t" + p.version + "\t" + (p.instrument ? "1" : "0") + "\t" + p.kind + "\n";
	return text;
}

static constexpr auto TIMEOUT = "It did not answer within 30 seconds";

/** Adds the CLAP plugins in a folder and those below. On a Mac each of them is a folder itself. */
static void find_claps (const std::filesystem::path& folder, std::vector<std::string>& paths, int depth = 0) {
	std::error_code wrong;
	for (std::filesystem::directory_iterator at (folder, std::filesystem::directory_options::skip_permission_denied, wrong), end; !wrong && at != end; at.increment (wrong)) {
		std::string path;
		// Windows allows names that are no text.
		try { path = at->path ().u8string (); } catch (const std::exception&) { continue; }
		std::error_code unknown;
		if (is_clap (path)) paths.push_back (path);
		else if (depth < 8 && at->is_directory (unknown)) find_claps (at->path (), paths, depth + 1);
	}
}

static std::vector<std::string> all_plugins () {
	std::vector<std::string> claps;
	// Two names may lead to one folder.
	std::set<std::filesystem::path> seen;
	for (auto& folder : clap_folders ()) {
		std::error_code missing;
		auto real = std::filesystem::canonical (std::filesystem::u8path (folder), missing);
		if (!missing && seen.insert (real).second) find_claps (std::filesystem::u8path (folder), claps);
	}
	std::sort (claps.begin (), claps.end ());
	claps.erase (std::unique (claps.begin (), claps.end ()), claps.end ());
	auto paths = plugin_paths ();
	paths.insert (paths.end (), claps.begin (), claps.end ());
	return paths;
}

// A maker can change the description without replacing the plugin, or remove it altogether.
static uint64_t scan_stamp (const std::string& path) {
	auto stamp = changed_at (path);
	auto info = std::filesystem::u8path (description_path (path));
	std::error_code error;
	if (!std::filesystem::is_regular_file (info, error)) return stamp;
	auto size = std::filesystem::file_size (info, error);
	if (error) return stamp;
	auto time = std::filesystem::last_write_time (info, error);
	if (error) return stamp;
	return (stamp * 1099511628211ull + size) * 1099511628211ull + static_cast<uint64_t> (time.time_since_epoch ().count ());
}

/** Looks at a file in its own process, and opens it if there is no description or `failed`. Returns why that failed, or nothing. */
static std::string look_inside (const std::string& path, bool failed, std::vector<Found>& plugins) {
	Pipe pipe;
	auto process = Process::start ({failed ? "try" : "scan", path}, pipe.in, pipe.out);
	if (!process) return std::string (SYSTEM) + " could not start a process for it";
	std::string text, why = "It crashed";
	std::thread reader ([&] {
		Pipe::Type type;
		Bytes data;
		if (!pipe.receive (type, data)) return;
		text.assign (data.begin (), data.end ());
		why = type == Pipe::TEXT ? "" : text;
	});
	bool late = !process->wait (30000);
	if (late) process->kill ();
	reader.join ();
	pipe.close ();
	if (late) why = TIMEOUT;
	else if (why.empty ()) plugins = read_plugins (text, path);
	else if (text.empty ()) why += " (code " + std::to_string (process->exit_code ()) + ")";
	return why;
}

void Scanner::start (const std::string& folder, std::function<void ()> on_done) {
	cache = folder + "/plugins-kinds.txt";
	done = std::move (on_done);
	load ();
	scan (false);
}

void Scanner::scan (bool failed) {
	if (scanning.exchange (true)) return;
	std::thread ([this, failed] { run (failed); scanning = false; done (); }).detach ();
}

void Scanner::run (bool failed) {
	// The old list stays available while the system looks for bundles. Drop removed and
	// changed files together, before waiting for any of the new helpers.
	std::unordered_map<std::string, File> before;
	{
		std::lock_guard<std::mutex> guard (lock);
		for (auto& file : files) before.emplace (file.path, file);
	}
	struct Job { size_t slot; File file; bool late, failed; };
	std::vector<Job> jobs;
	std::vector<File> now;
	for (auto& path : all_plugins ()) {
		auto changed = scan_stamp (path);
		auto old = before.find (path);
		if (old != before.end () && old->second.changed == changed && !(failed && !old->second.why.empty ())) {
			now.push_back (std::move (old->second));
			continue;
		}
		jobs.push_back ({now.size (), {path, changed, "", {}}, old != before.end () && old->second.why == TIMEOUT,
			old != before.end () && old->second.changed == changed});
		// Keep discovery order and the names of known failures until their retries finish.
		if (old != before.end () && old->second.changed == changed) now.push_back (std::move (old->second));
		else now.emplace_back ();
	}
	{
		std::lock_guard<std::mutex> guard (lock);
		files = std::move (now);
	}
	std::stable_partition (jobs.begin (), jobs.end (), [] (const Job& job) { return !job.late; });

	std::atomic<size_t> next {0};
	std::condition_variable ready;
	size_t finished = 0;
	auto work = [&] {
		for (;;) {
			auto i = next.fetch_add (1);
			if (i >= jobs.size ()) return;
			auto& job = jobs[i];
			job.file.why = look_inside (job.file.path, job.failed, job.file.plugins);
			{
				std::lock_guard<std::mutex> guard (lock);
				files[job.slot] = std::move (job.file);
				++finished;
			}
			ready.notify_one ();
		}
	};
	std::vector<std::thread> workers;
	for (size_t i = 0; i < std::min<size_t> (4, jobs.size ()); ++i) workers.emplace_back (work);
	// Checkpoint and notify in batches. A final slow file must not hide results already found.
	std::unique_lock<std::mutex> guard (lock);
	size_t published = 0;
	while (finished < jobs.size ()) {
		ready.wait_for (guard, std::chrono::milliseconds (200), [&] { return finished == jobs.size (); });
		if (finished == jobs.size () || finished == published) continue;
		published = finished;
		guard.unlock ();
		save ();
		done ();
		guard.lock ();
	}
	guard.unlock ();
	for (auto& thread : workers) thread.join ();
	save ();
}

// A block for each file: its path, when it changed, and "ok" or why it failed. Then its plugins, then an empty line.
void Scanner::load () {
	FILE* from = open_file (cache, "rb");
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
		File file {head[0], strtoull (head[1].c_str (), nullptr, 10), head[2] == "ok" ? "" : head[2], {}};
		file.plugins = read_plugins (block.substr (first + 1), file.path);
		files.push_back (std::move (file));
	}
}
void Scanner::failed (const std::string& path, const std::string& why) {
	{
		std::lock_guard<std::mutex> guard (lock);
		auto file = std::find_if (files.begin (), files.end (), [&] (const File& f) { return f.path == path; });
		if (file == files.end ()) return;
		file->why = why;
		file->plugins.clear ();
	}
	save ();
	done ();
}
void Scanner::save () {
	std::lock_guard<std::mutex> only (saving);
	std::string text;
	{
		std::lock_guard<std::mutex> guard (lock);
		for (auto& f : files) {
			if (f.path.empty ()) continue; // A helper is still working on this one.
			text += f.path + "\t" + std::to_string (f.changed) + "\t" + (f.why.empty () ? "ok" : f.why) + "\n" + write_plugins (f.plugins) + "\n";
		}
	}
	// Stopping the companion halfway through a write must leave the last checkpoint intact.
	auto part = cache + ".part";
	FILE* to = open_file (part, "wb");
	if (!to) return;
	bool written = fwrite (text.data (), 1, text.size (), to) == text.size ();
	if (fclose (to) || !written) return;
	std::error_code error;
	std::filesystem::rename (std::filesystem::u8path (part), std::filesystem::u8path (cache), error);
}

std::string Scanner::list () {
	std::string plugins, failed;
	std::lock_guard<std::mutex> guard (lock);
	for (auto& file : files) {
		if (!file.why.empty ())
			failed += (failed.empty () ? "" : ",") + ("{\"file\":" + ::quoted (last_name (file.path))) + ",\"why\":" + ::quoted (file.why) + "}";
		for (auto& p : file.plugins)
			plugins += (plugins.empty () ? "" : ",") + ("{\"id\":" + ::quoted (p.id)) + ",\"name\":" + ::quoted (p.name) + ",\"vendor\":" + ::quoted (p.vendor) +
				",\"version\":" + ::quoted (p.version) + ",\"kind\":" + ::quoted (p.kind) + ",\"instrument\":" + (p.instrument ? "true}" : "false}");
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
