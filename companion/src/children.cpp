#include "children.h"
#include <algorithm>
#include <cstdio>
#include <chrono>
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
				if (child->pending) --child->pending;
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
	waiting.push_back ({type, std::move (data)});
	if (!pending++) progress.notify_one ();
	more.notify_one ();
	return true;
}

// Neither waiting for a blocked pipe nor a steady stream of meter events can hide a hung request.
void Child::watch () {
	std::unique_lock<std::mutex> guard (lock);
	while (!stopping) {
		progress.wait (guard, [this] { return stopping || pending; });
		if (stopping) return;
		auto before = answers;
		// Opening may involve a licence dialog. Once open, a plugin should answer in milliseconds.
		auto limit = std::chrono::seconds (answers ? 8 : 30);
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

/** One line for each plugin: id, name, vendor, version, instrument. */
static std::vector<Found> read_plugins (const std::string& text, const std::string& path) {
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
static std::string look_inside (const std::string& path, std::vector<Found>& plugins) {
	Pipe pipe;
	auto process = Process::start ({"scan", path}, pipe.in, pipe.out);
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
	if (why.empty ()) plugins = read_plugins (text, path);
	else if (late) why = "It did not answer within 30 seconds";
	else if (text.empty ()) why += " (code " + std::to_string (process->exit_code ()) + ")";
	return why;
}

void Scanner::start (const std::string& folder, std::function<void ()> on_done) {
	cache = folder + "/plugins.txt";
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
	for (auto& path : plugin_paths ()) {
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
void Scanner::save () {
	FILE* to = open_file (cache, "wb");
	if (!to) return;
	for (auto& f : files) {
		auto text = f.path + "\t" + std::to_string (f.changed) + "\t" + (f.why.empty () ? "ok" : f.why) + "\n" + write_plugins (f.plugins) + "\n";
		fwrite (text.data (), 1, text.size (), to);
	}
	fclose (to);
}

std::string Scanner::list () {
	std::string plugins, failed;
	std::lock_guard<std::mutex> guard (lock);
	for (auto& file : files) {
		if (!file.why.empty ())
			failed += (failed.empty () ? "" : ",") + ("{\"file\":" + quoted (last_name (file.path))) + ",\"why\":" + quoted (file.why) + "}";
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
