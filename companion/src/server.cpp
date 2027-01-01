#include "server.h"
#include "driver_page.h"
#include "files.h"
#include <algorithm>
#include <chrono>
#include <map>
#include <set>
#include <sstream>
#include <thread>

/** Published addresses of Bloodline. Pages on this computer are always allowed to ask. */
static const std::vector<std::string> ADDRESSES {"https://mkecasewire.github.io"};

// ---- Text

static std::string hex (const Bytes& bytes) {
	std::string text;
	for (auto b : bytes) { text += "0123456789abcdef"[b >> 4]; text += "0123456789abcdef"[b & 15]; }
	return text;
}
static std::string base64 (const Bytes& bytes) {
	static const char letters[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
	std::string text;
	for (size_t i = 0; i < bytes.size (); i += 3) {
		uint32_t v = 0;
		for (size_t k = 0; k < 3; k++) v = v << 8 | (i + k < bytes.size () ? bytes[i + k] : 0);
		for (size_t k = 0; k < 4; k++) text += i + k > bytes.size () ? '=' : letters[v >> (18 - 6 * k) & 63];
	}
	return text;
}

// ---- Pairing

/** Which pages may use the companion: the SHA-256 of each key, and the address it was given to. */
class Pairing {
	using Clock = std::chrono::steady_clock;
public:
	void start (const std::string& folder) {
		file = folder + "/paired.txt";
		if (FILE* from = open_file (file, "rb")) {
			char key[65], origin[256];
			while (fscanf (from, "%64s %255s", key, origin) == 2) known.insert ({key, origin});
			fclose (from);
		}
	}
	bool knows (const std::string& key, const std::string& origin) {
		std::lock_guard<std::mutex> guard (lock);
		return key.size () == 64 && known.count ({hex (sha256 (key)), origin});
	}
	/** A new code for one connection, or false while guessing is stopped. */
	bool ask (const void* page) {
		std::lock_guard<std::mutex> guard (lock);
		if (Clock::now () < closed_until) return false;
		uint32_t number;
		// Numbers past the last whole million would make some codes likelier than others.
		do memcpy (&number, random_bytes (4).data (), 4); while (number >= 4294000000u);
		char text[7];
		snprintf (text, sizeof text, "%06u", number % 1000000);
		code = text;
		asking = page;
		return true;
	}
	/** The key for the page, or nothing if the code is wrong. */
	std::string answer (const void* page, const std::string& typed, const std::string& origin) {
		std::lock_guard<std::mutex> guard (lock);
		if (asking != page || code.empty ()) return "";
		if (typed != code) {
			// Counted across codes, so that asking for a new one does not give new tries.
			if (++wrong >= 5) { wrong = 0; closed_until = Clock::now () + std::chrono::minutes (1); code.clear (); }
			return "";
		}
		code.clear ();
		wrong = 0;
		auto key = hex (random_bytes (32));
		known.insert ({hex (sha256 (key)), origin});
		save ();
		return key;
	}
	void leave (const void* page) {
		std::lock_guard<std::mutex> guard (lock);
		if (asking == page) { asking = nullptr; code.clear (); }
	}
	void forget () {
		std::lock_guard<std::mutex> guard (lock);
		known.clear ();
		save ();
	}
	std::string shown () {
		std::lock_guard<std::mutex> guard (lock);
		return code;
	}

private:
	std::mutex lock;
	std::set<std::pair<std::string, std::string>> known;
	std::string file;
	std::string code;
	const void* asking {nullptr};
	int wrong {0};
	Clock::time_point closed_until {};
	void save () {
		if (FILE* to = open_file (file, "wb")) {
			for (auto& k : known) fprintf (to, "%s %s\n", k.first.c_str (), k.second.c_str ());
			fclose (to);
		}
	}
};

// ---- Live sets, and the inputs of drivers

/** Whether pages may find and read Live sets or hear inputs, which is more than a page is paired for. Only the user decides, in the window. */
class Consent {
public:
	enum State { UNASKED, ASKING, YES, NO };
	/** `on_change` hears whether it is a yes now. */
	Consent (const char* name, void (*on_change) (bool)) : name (name), on_change (on_change) {}
	void start (const std::string& folder) {
		file = folder + "/" + name;
		if (FILE* from = open_file (file, "rb")) {
			char word[4] {};
			auto length = fread (word, 1, 3, from);
			fclose (from);
			set (std::string (word, length) == "yes" ? YES : NO);
		}
	}
	State get () const { return state; }
	/** Lets the window ask, but only the first time: a page must not be able to go on asking. */
	void ask () { auto from = UNASKED; state.compare_exchange_strong (from, ASKING); }
	void answer (bool yes) {
		set (yes ? YES : NO);
		if (FILE* to = open_file (file, "wb")) { fputs (yes ? "yes" : "no", to); fclose (to); }
	}
	void forget () {
		set (UNASKED);
		remove_file (file);
	}

private:
	const char* const name;
	void (*const on_change) (bool);
	std::atomic<State> state {UNASKED};
	std::string file;
	void set (State next) { on_change (next == YES); state = next; }
};

// ---- Folders of sounds

/** The folders that the user chose for pages, one a line. A page knows them by a number that does not tell where they are. */
class Folders {
public:
	void start (const std::string& folder) {
		file = folder + "/folders.txt";
		if (FILE* from = open_file (file, "rb")) {
			std::string text;
			for (int c; (c = fgetc (from)) != EOF;) {
				if (c != '\n') { text += static_cast<char> (c); continue; }
				known[number (text)] = text;
				text.clear ();
			}
			fclose (from);
		}
	}
	/** Its path, or nothing if the user did not choose it or took it back. */
	std::string find (const std::string& id) {
		std::lock_guard<std::mutex> guard (lock);
		auto found = known.find (id);
		return found == known.end () ? "" : found->second;
	}
	std::string add (const std::string& folder) {
		std::lock_guard<std::mutex> guard (lock);
		auto id = number (folder);
		known[id] = folder;
		save ();
		return id;
	}
	void remove (const std::string& id) {
		std::lock_guard<std::mutex> guard (lock);
		if (known.erase (id)) save ();
	}
	void clear () {
		std::lock_guard<std::mutex> guard (lock);
		known.clear ();
		save ();
	}
	int count () {
		std::lock_guard<std::mutex> guard (lock);
		return static_cast<int> (known.size ());
	}

private:
	std::mutex lock;
	std::map<std::string, std::string> known;
	std::string file;
	static std::string number (const std::string& path) { return hex (sha256 (path)).substr (0, 32); }
	void save () {
		if (FILE* to = open_file (file, "wb")) {
			for (auto& k : known) fprintf (to, "%s\n", k.second.c_str ());
			fclose (to);
		}
	}
};

// ---- One page

// Set once before the first connection. An ordinary companion never accepts the installed origin.
static std::string app_key;
static int listening_port;
static Scanner* scanner;
static Pairing pairing;
static Consent consent {"sets.txt", allow_sets};
static Consent inputs {"inputs.txt", [] (bool) {}};
static Folders folders;
static std::function<void ()> changed;
static std::atomic<uint32_t> last_plugin {0};

class Page {
public:
	explicit Page (Socket socket) : socket (socket) {}
	void run ();
	void text (const std::string& message) { frame (1, message.data (), message.size ()); }
	void end () { end_socket (socket); }
	std::atomic<bool> paired {false};
	/** Sound is always whole, so a page may have both on one connection, but plugins would hold up the sound. */
	DriverPage driver {{[this] (Pipe::Type type, const Bytes& data) { frame (type == Pipe::BINARY ? 2 : 1, data.data (), data.size ()); },
		[] { return inputs.get () == Consent::YES ? DriverPage::ALLOWED : inputs.get () == Consent::NO ? DriverPage::REFUSED : DriverPage::UNKNOWN; },
		[] { inputs.ask (); changed (); }}};
	int plugins () {
		std::lock_guard<std::mutex> guard (lock);
		return static_cast<int> (children.size ());
	}

private:
	Socket socket;
	std::string origin;
	std::mutex sending, lock;
	std::map<uint32_t, std::shared_ptr<Child>> children;
	/** True ends the search for Live sets that runs. */
	std::shared_ptr<std::atomic<bool>> search;
	/** Whether the names in a folder are on their way. */
	std::atomic<bool> listing {false};

	bool give (const void* data, size_t size) { return send_all (socket, data, size); }
	bool take (void* data, size_t size) { return receive_all (socket, data, size); }
	void frame (int kind, const void* data, size_t size);
	/** 1 text, 2 binary, 0 when the page has gone or breaks the rules. */
	int receive (Bytes& data);
	bool greet ();
	void request (const std::string& message);
	void open (const std::string& re, const std::string& id, const std::string& rate);
	bool cancel (const std::string& re);
	void look_for_sets (const std::string& re, bool stop);
	void choose_folder (const std::string& re);
	void list_folder (const std::string& re, const std::string& id);
	void send_part (const std::string& re, uint64_t at, const Bytes& part);
	std::weak_ptr<Page> self ();
	std::shared_ptr<Child> child (uint32_t number) {
		std::lock_guard<std::mutex> guard (lock);
		auto found = children.find (number);
		return found == children.end () ? nullptr : found->second;
	}
	std::shared_ptr<Child> remove (uint32_t number) {
		std::lock_guard<std::mutex> guard (lock);
		auto found = children.find (number);
		if (found == children.end ()) return nullptr;
		auto taken = found->second;
		children.erase (found);
		return taken;
	}
};

static std::mutex pages_lock;
static std::set<std::shared_ptr<Page>> pages;

/** The page that wants a folder, and its request. The window asks one question at a time. */
static std::mutex choice_lock;
static std::weak_ptr<Page> choice_page;
static std::string choice;

void Page::frame (int kind, const void* data, size_t size) {
	unsigned char head[10] {static_cast<unsigned char> (0x80 | kind)};
	size_t length = 2;
	if (size < 126) head[1] = static_cast<unsigned char> (size);
	else {
		int bytes = size < 65536 ? 2 : 8;
		head[1] = bytes == 2 ? 126 : 127;
		for (int i = 0; i < bytes; i++) head[2 + i] = static_cast<unsigned char> (static_cast<uint64_t> (size) >> (8 * (bytes - 1 - i)));
		length += static_cast<size_t> (bytes);
	}
	std::lock_guard<std::mutex> guard (sending);
	if (!give (head, length) || !give (data, size)) end ();
}

int Page::receive (Bytes& data) {
	data.clear ();
	int kind = 0;
	for (;;) {
		unsigned char head[2], more[8], mask[4];
		if (!take (head, 2) || !(head[1] & 0x80) || (head[0] & 0x70)) return 0;
		int code = head[0] & 15;
		uint64_t size = head[1] & 127;
		if (size > 125) {
			int bytes = size == 126 ? 2 : 8;
			if (!take (more, static_cast<size_t> (bytes))) return 0;
			size = 0;
			for (int i = 0; i < bytes; i++) size = size << 8 | more[i];
		}
		if (size > (paired ? MAX_MESSAGE : 1024) - data.size () || !take (mask, 4)) return 0;
		size_t from = data.size ();
		data.resize (from + static_cast<size_t> (size));
		if (size && !take (&data[from], static_cast<size_t> (size))) return 0;
		for (size_t i = 0; i < size; i++) data[from + i] ^= mask[i & 3];
		if (code >= 8) {
			if (code == 8) return 0;
			if (code == 9) frame (10, data.data () + from, static_cast<size_t> (size));
			data.resize (from);
			continue;
		}
		// The first part names the kind, the others say 0.
		if ((code == 0) != (kind != 0) || code > 2) return 0;
		if (code) kind = code;
		if (head[0] & 0x80) return kind;
	}
}

static std::string lower_case (std::string text) {
	std::transform (text.begin (), text.end (), text.begin (), [] (unsigned char c) { return static_cast<char> (tolower (c)); });
	return text;
}

static std::string header (const std::string& request, const std::string& name) {
	auto lower = lower_case (request);
	auto at = lower.find ("\r\n" + name + ":");
	// Two of the same header could be read in two ways.
	if (at == std::string::npos || lower.find ("\r\n" + name + ":", at + 1) != std::string::npos) return "";
	at += name.size () + 3;
	auto end = request.find ("\r\n", at);
	at = request.find_first_not_of (" \t", at);
	auto value = at < end ? request.substr (at, end - at) : "";
	return value.substr (0, value.find_last_not_of (" \t") + 1);
}

static bool allowed (const std::string& origin) {
	if (!app_key.empty ()) return origin == "bloodline://app";
	if (std::find (ADDRESSES.begin (), ADDRESSES.end (), origin) != ADDRESSES.end ()) return true;
	for (std::string local : {"http://localhost", "http://127.0.0.1"}) {
		if (origin == local) return true;
		if (origin.compare (0, local.size () + 1, local + ":")) continue;
		auto port = origin.substr (local.size () + 1);
		if (!port.empty () && port.size () <= 5 && port.find_first_not_of ("0123456789") == std::string::npos) return true;
	}
	return false;
}

bool Page::greet () {
	std::string request;
	while (request.size () < 8192 && request.find ("\r\n\r\n") == std::string::npos) {
		char c;
		if (!take (&c, 1)) return false;
		request += c;
	}
	origin = header (request, "origin");
	auto key = header (request, "sec-websocket-key");
	bool upgrade = lower_case (header (request, "upgrade")) == "websocket";
	bool right = request.compare (0, 6, "GET / ") == 0 && header (request, "host") == "127.0.0.1:" + std::to_string (listening_port) && allowed (origin);
	if (!right || !upgrade || key.empty ()) {
		std::string no = "HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n";
		give (no.data (), no.size ());
		return false;
	}
	auto accept = base64 (sha1 (key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
	std::string yes = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + accept + "\r\n\r\n";
	return give (yes.data (), yes.size ());
}

void Page::run () {
	set_patience (socket, 5000);
	if (greet ()) {
		set_patience (socket, 0);
		Bytes data;
		for (int kind; (kind = receive (data)) != 0;) {
			if (kind == 1) { request (std::string (data.begin (), data.end ())); continue; }
			Head head;
			if (!paired || data.size () < sizeof head) break;
			memcpy (&head, data.data (), sizeof head);
			if (head.kind == 8) { driver.play (data); continue; }
			auto to = child (head.plugin);
			if (!to) text (failure (std::to_string (head.re), "This plugin is not open"));
			else if (!to->send (Pipe::BINARY, data)) text (failure (std::to_string (head.re), "The plugin is busy"));
		}
	}
	pairing.leave (this);
	std::map<uint32_t, std::shared_ptr<Child>> left;
	{ std::lock_guard<std::mutex> guard (lock); left.swap (children); }
	for (auto& c : left) c.second->stop ();
	end ();
	driver.leave ();
}

std::weak_ptr<Page> Page::self () {
	std::lock_guard<std::mutex> guard (pages_lock);
	for (auto& p : pages) if (p.get () == this) return p;
	return {};
}

/** The search has a thread of its own, because sound shares the connection. Only the thread of the page calls this. */
void Page::look_for_sets (const std::string& re, bool stop) {
	if (search) *search = true;
	search = nullptr;
	text ("{\"re\":" + re + "}");
	if (stop) return;
	consent.ask ();
	auto ended = search = std::make_shared<std::atomic<bool>> (false);
	std::thread ([weak = self (), ended, re] {
		auto send = [&] (const std::string& files, bool done, const char* more = "") {
			auto page = weak.lock ();
			if (page) page->text ("{\"event\":\"sets\",\"search\":" + re + ",\"files\":[" + files + "]" + more + ",\"done\":" + (done ? "true}" : "false}"));
			return page != nullptr;
		};
		auto wanted = [&] { return !*ended && !weak.expired (); };
		if (consent.get () == Consent::ASKING) send ("", false, ",\"asks\":true");
		while (consent.get () == Consent::ASKING && wanted ()) std::this_thread::sleep_for (std::chrono::milliseconds (50));
		auto allowed = [] { return consent.get () == Consent::YES; };
		if (allowed ()) find_sets ([&] (const std::string& files) { return wanted () && allowed () && (files.empty () || send (files, false)); });
		send ("", true, allowed () || *ended ? "" : ",\"refused\":true");
	}).detach ();
}

/** The window asks. Its answer goes to the page in `answer_folder`. */
void Page::choose_folder (const std::string& re) {
	std::lock_guard<std::mutex> guard (choice_lock);
	if (!choice.empty ()) return text (failure (re, "The Bloodline Companion is already asking for a folder"));
	choice = re;
	choice_page = self ();
}

/** Has a thread of its own, like the search for sets. */
void Page::list_folder (const std::string& re, const std::string& id) {
	if (folders.find (id).empty ()) return text (failure (re, "Choose this folder again"));
	if (listing.exchange (true)) return text (failure (re, "Another folder is being read"));
	text ("{\"re\":" + re + "}");
	std::thread ([weak = self (), re, id] {
		auto send = [&] (const std::string& paths, bool done, const char* more = "") {
			auto page = weak.lock ();
			if (page) page->text ("{\"event\":\"samples\",\"list\":" + re + ",\"paths\":[" + paths + "]" + more + ",\"done\":" + (done ? "true}" : "false}"));
			return page != nullptr;
		};
		bool there = list_samples (folders.find (id), [&] (const std::string& paths) {
			return !weak.expired () && !folders.find (id).empty () && (paths.empty () || send (paths, false));
		});
		if (auto page = weak.lock ()) page->listing = false;
		send ("", true, there ? "" : ",\"gone\":true");
	}).detach ();
}

void Page::send_part (const std::string& re, uint64_t at, const Bytes& part) {
	Head head {4, static_cast<uint32_t> (strtoul (re.c_str (), nullptr, 10)), 0, 0, static_cast<double> (at), 0, 0, static_cast<uint32_t> (part.size ()), 0};
	Bytes answer (sizeof head + part.size ());
	memcpy (answer.data (), &head, sizeof head);
	std::copy (part.begin (), part.end (), answer.begin () + sizeof head);
	frame (2, answer.data (), answer.size ());
}

void Page::open (const std::string& re, const std::string& id, const std::string& rate_text) {
	Found found;
	char* end;
	double rate = strtod (rate_text.c_str (), &end);
	if (*end || !(rate >= 8000 && rate <= 192000)) return text (failure (re, "This sample rate is not supported"));
	if (!scanner->find (id, found)) return text (failure (re, "This plugin is not on this computer"));
	if (plugins () >= 64) return text (failure (re, "Too many plugins are open"));

	uint32_t number = ++last_plugin;
	std::vector<std::string> arguments {"plugin", std::to_string (number), re, id, std::to_string (rate), found.path};
	// The process may answer before this function returns, so it has to find itself in the list.
	auto weak = self ();
	std::lock_guard<std::mutex> guard (lock);
	auto child = Child::start (arguments,
		[weak, number, re, path = found.path] (Pipe::Type type, const Bytes& data) {
			auto page = weak.lock ();
			if (!page) return;
			if (type == Pipe::BROKEN) {
				if (auto c = page->remove (number)) c->stop ();
				std::string why (data.begin (), data.end ());
				page->text (failure (re, "The plugin's file could not be opened: " + why));
				// Pages then see it among those that failed.
				scanner->failed (path, why);
				return changed ();
			}
			if (type == Pipe::REFUSED) { if (auto c = page->remove (number)) c->stop (); }
			else if (auto c = page->child (number)) c->opened = true;
			page->frame (type == Pipe::BINARY ? 2 : 1, data.data (), data.size ());
			if (type == Pipe::REFUSED) changed ();
		},
		[weak, number, re] {
			auto page = weak.lock ();
			auto c = page ? page->remove (number) : nullptr;
			if (!c) return;
			page->text (c->opened ? "{\"event\":\"gone\",\"plugin\":" + std::to_string (number) + "}" : failure (re, "The plugin crashed while it opened"));
			changed ();
		});
	if (!child) return text (failure (re, std::string (SYSTEM) + " could not start the plugin"));
	child->request = re;
	children[number] = child;
}

/** Gives up a plugin that has not opened yet, by the number of the request for it. */
bool Page::cancel (const std::string& re) {
	uint32_t number = 0;
	{
		std::lock_guard<std::mutex> guard (lock);
		for (auto& c : children) if (c.second->request == re && !c.second->opened) number = c.first;
	}
	auto c = number ? remove (number) : nullptr;
	if (c) c->stop ();
	return c != nullptr;
}

static const char* const NO_FILE = "There is no such audio file on this computer";

/** What follows the first words of a message, with all its spaces. */
static std::string rest (const std::string& message, int words) {
	size_t at = 0;
	while (words-- && at != std::string::npos) at = message.find (' ', at + (at > 0));
	return at == std::string::npos ? "" : message.substr (at + 1);
}

void Page::request (const std::string& message) {
	std::stringstream stream (message);
	std::string re, word, first, second;
	stream >> re >> word >> first >> second;
	if (re.empty () || re.size () > 9 || re.find_first_not_of ("0123456789") != std::string::npos) return end ();
	auto ok = "{\"re\":" + re;

	if (!app_key.empty ()) {
		if (word == "pair" || word == "code" || (!paired && word != "hello")) return end ();
		if (word == "hello") {
			if (first != app_key) return end ();
			paired = true;
		}
	}
	if (word == "hello") {
		if (app_key.empty () && pairing.knows (first, origin)) paired = true;
		text (ok + ",\"version\":1,\"notes\":true,\"settings\":true,\"files\":true,\"sets\":true,\"folders\":true,\"wheels\":true,\"hands\":true,\"sides\":true,\"shortBars\":true," + (HAS_DRIVERS ? "\"drivers\":true," : "") + "\"paired\":" + (paired ? "true}" : "false}"));
	} else if (word == "pair") {
		text (pairing.ask (this) ? ok + "}" : failure (re, "Too many wrong codes. Try again in a minute"));
	} else if (word == "code") {
		auto key = pairing.answer (this, first, origin);
		if (!key.empty ()) paired = true;
		text (key.empty () ? failure (re, "That code is not right") : ok + ",\"key\":\"" + key + "\"}");
	} else if (!paired) {
		text (failure (re, "This page is not paired"));
	} else if (HAS_DRIVERS && word == "drivers") {
		driver.list (re);
	} else if (HAS_DRIVERS && word == "driver") {
		driver.request (re, rest (message, 2));
	} else if (word == "list") {
		text (ok + scanner->list ());
	} else if (word == "scan") {
		scanner->scan (true);
		text (ok + "}");
	} else if (word == "sets") {
		look_for_sets (re, first == "stop");
	} else if (word == "look") {
		uint64_t size;
		bool there = audio_size (rest (message, 2), size);
		text (there ? ok + ",\"size\":" + std::to_string (size) + "}" : failure (re, NO_FILE));
	} else if (word == "read") {
		Bytes part;
		uint64_t at = strtoull (first.c_str (), nullptr, 10);
		if (!audio_part (rest (message, 3), at, part)) text (failure (re, NO_FILE));
		else send_part (re, at, part);
	} else if (word == "folder") {
		if (first == "forget") { folders.remove (second); text (ok + "}"); }
		else choose_folder (re);
	} else if (word == "samples") {
		list_folder (re, first);
	} else if (word == "sample") {
		uint64_t size;
		auto folder = folders.find (first);
		bool there = !folder.empty () && sample_size (folder, rest (message, 3), size);
		text (there ? ok + ",\"size\":" + std::to_string (size) + "}" : failure (re, NO_FILE));
	} else if (word == "piece") {
		Bytes part;
		uint64_t at = strtoull (first.c_str (), nullptr, 10);
		auto folder = folders.find (second);
		if (folder.empty () || !sample_part (folder, rest (message, 4), at, part)) text (failure (re, NO_FILE));
		else send_part (re, at, part);
	} else if (word == "open") {
		open (re, first, second);
	} else if (word == "cancel") {
		text (cancel (first) ? ok + "}" : failure (re, "This plugin is not opening"));
	} else if (word == "close") {
		auto c = remove (strtoul (first.c_str (), nullptr, 10));
		if (c) c->stop ();
		text (c ? ok + "}" : failure (re, "This plugin is not open"));
	} else if (word == "show" || word == "hide" || word == "state" || word == "reset" || word == "listen" || word == "settings" || word == "text" || word == "follow") {
		auto c = child (strtoul (first.c_str (), nullptr, 10));
		auto pass = re + " " + word;
		if (word == "listen") pass += " " + second;
		if (word == "text" || word == "follow") {
			std::string values;
			std::getline (stream, values);
			pass += " " + second + values;
		}
		if (!c) text (failure (re, "This plugin is not open"));
		else if (!c->send (Pipe::TEXT, Bytes (pass.begin (), pass.end ()))) text (failure (re, "The plugin is busy"));
	} else {
		text (failure (re, "Unknown request"));
	}
	changed ();
}

// ---- All pages

bool start_server (Scanner& the_scanner, const std::string& folder, std::function<void ()> on_change, const std::string& key, int& port) {
	scanner = &the_scanner;
	changed = std::move (on_change);
	app_key = key;
	if (app_key.empty ()) pairing.start (folder);
	consent.start (folder);
	if (!app_key.empty ()) consent.answer (true);
	inputs.start (folder);
	folders.start (folder);
	Socket door = listen_at (port);
	if (door == NO_SOCKET) return false;
	listening_port = port;
	std::thread ([door] {
		for (;;) {
			Socket next = accept_from (door);
			if (next == NO_SOCKET) { std::this_thread::sleep_for (std::chrono::milliseconds (100)); continue; }
			auto page = std::make_shared<Page> (next);
			{
				std::lock_guard<std::mutex> guard (pages_lock);
				if (pages.size () >= 16) { close_socket (next); continue; }
				pages.insert (page);
			}
			std::thread ([page, next] {
				page->run ();
				{ std::lock_guard<std::mutex> guard (pages_lock); pages.erase (page); }
				close_socket (next);
				changed ();
			}).detach ();
		}
	}).detach ();
	return true;
}

Status status () {
	Status now {0, 0, scanner->busy (), pairing.shown (), consent.get () == Consent::YES, consent.get () == Consent::ASKING, folders.count (), false,
		inputs.get () == Consent::YES, inputs.get () == Consent::ASKING};
	{ std::lock_guard<std::mutex> guard (choice_lock); now.asks_for_folder = !choice.empty (); }
	std::lock_guard<std::mutex> guard (pages_lock);
	for (auto& p : pages) if (p->paired) { now.pages++; now.plugins += p->plugins (); }
	return now;
}

void answer_sets (bool yes) { consent.answer (yes); }

void answer_inputs (bool yes) {
	inputs.answer (yes);
	std::vector<std::shared_ptr<Page>> all;
	{ std::lock_guard<std::mutex> guard (pages_lock); all.assign (pages.begin (), pages.end ()); }
	for (auto& p : all) p->driver.inputs_answered ();
}

bool answer_folder (const std::string& folder) {
	std::shared_ptr<Page> page;
	std::string re;
	{
		std::lock_guard<std::mutex> guard (choice_lock);
		page = choice_page.lock ();
		re.swap (choice);
	}
	// Without a page nobody asked for it any more.
	if (!page || re.empty ()) return true;
	if (folder.empty ()) { page->text ("{\"re\":" + re + "}"); return true; }
	if (!is_folder (folder)) { page->text ("{\"re\":" + re + "}"); return false; }
	page->text ("{\"re\":" + re + ",\"folder\":{\"id\":\"" + folders.add (folder) + "\",\"name\":" + quoted (last_name (folder)) + "}}");
	return true;
}

void forget_folders () { folders.clear (); }

void forget_pages () {
	pairing.forget ();
	consent.forget ();
	inputs.forget ();
	folders.clear ();
	std::lock_guard<std::mutex> guard (pages_lock);
	for (auto& p : pages) p->end ();
}

void tell_pages (const std::string& text) {
	std::vector<std::shared_ptr<Page>> all;
	{ std::lock_guard<std::mutex> guard (pages_lock); all.assign (pages.begin (), pages.end ()); }
	for (auto& p : all) if (p->paired) p->text (text);
}
