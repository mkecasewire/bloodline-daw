// An open driver has a process of its own. This is both ends of it, and the ring for its sound.
#include "driver.h"
#include <algorithm>
#include <cmath>
#include <sstream>

/** The kinds of sound in docs/design/sound-driver.md. */
static constexpr uint32_t FROM_DRIVER = 7, TO_DRIVER = 8;
static constexpr int LEAST = 128;
static constexpr int MAX_MARGIN = 16384;

// ---- The ring

DriverRing::DriverRing (int inputs, int outputs, int buffer, int margin)
	: bell (Bell::make ()), step (buffer * ((LEAST + buffer - 1) / buffer)), inputs (inputs), outputs (outputs), buffer (buffer), margin (margin),
	  heard (static_cast<size_t> (inputs * ROOM)), frames (static_cast<size_t> (ROOM)), played (static_cast<size_t> (outputs * ROOM)),
	  last (static_cast<size_t> (outputs)), rest (last), frame (last) {}

void DriverRing::turn (const float* const* in, float* const* out) {
	auto from = now.load (std::memory_order_relaxed);
	// Who reads what is written from here on also sees `now` as it is, and `take` then knows that it was too slow.
	std::atomic_thread_fence (std::memory_order_release);
	for (int c = 0; c < inputs; c++)
		for (int i = 0; i < buffer; i++) heard[static_cast<size_t> (c * ROOM + (from + i) % ROOM)].store (in[c][i], std::memory_order_relaxed);
	for (int i = 0; i < buffer; i++) {
		auto at = from + i;
		auto slot = static_cast<size_t> (at % ROOM);
		bool there = frames[slot].at.load (std::memory_order_acquire) == at;
		int moved = frames[slot].moves.load (std::memory_order_relaxed);
		for (int c = 0; there && c < outputs; c++) frame[static_cast<size_t> (c)] = played[static_cast<size_t> (c) * ROOM + slot].load (std::memory_order_relaxed);
		// The page may have replaced it meanwhile.
		std::atomic_thread_fence (std::memory_order_acquire);
		there = there && frames[slot].at.load (std::memory_order_relaxed) == at;
		// After the last frame before a gap, or before the margin moved, that one fades away, and what comes next fades in.
		if (in_gain > 0 && (!there || moved != last_moves)) {
			rest = last;
			out_gain = 1;
			in_gain = 0;
		}
		if (there) { last_moves = moved; in_gain = std::min (1.f, in_gain + 1 / FADE); }
		out_gain = std::max (0.f, out_gain - 1 / FADE);
		for (size_t c = 0; c < last.size (); c++) out[c][i] = last[c] = (there ? frame[c] * in_gain : 0) + rest[c] * out_gain;
	}
	now.store (from + buffer, std::memory_order_release);
	bell->ring ();
}

bool DriverRing::take (Bytes& message) {
	auto expected = sent;
	for (;;) {
		auto ready = now.load (std::memory_order_acquire);
		if (ready - sent < step) return false;
		// The companion stood still for so long that the oldest are gone, or will be in a moment.
		if (ready - sent > ROOM / 2) sent += (ready - sent - step) / step * step;
		Head head {FROM_DRIVER, 0, 0, static_cast<uint32_t> (step), static_cast<double> (sent), 0, 0, static_cast<uint32_t> (inputs), 0};
		message.resize (sizeof head + static_cast<size_t> (inputs * step) * sizeof (float));
		memcpy (message.data (), &head, sizeof head);
		auto* to = message.data () + sizeof head;
		for (int c = 0; c < inputs; c++)
			for (int i = 0; i < step; i++, to += sizeof (float)) {
				float value = heard[static_cast<size_t> (c * ROOM + (sent + i) % ROOM)].load (std::memory_order_relaxed);
				memcpy (to, &value, sizeof value);
			}
		std::atomic_thread_fence (std::memory_order_acquire);
		// The driver may have written over them meanwhile, with the buffer that it fills now at the furthest.
		if (now.load (std::memory_order_relaxed) + buffer - sent > ROOM) continue;
		missing = sent - expected;
		sent += step;
		return true;
	}
}

bool DriverRing::put (const Head& head, const Bytes& message) {
	if (head.kind != TO_DRIVER || head.frames != static_cast<uint32_t> (step) || head.count != static_cast<uint32_t> (outputs) ||
		message.size () != sizeof head + static_cast<size_t> (outputs * step) * sizeof (float)) return false;
	auto next = now.load (std::memory_order_acquire);
	// It can only answer what it was sent.
	if (!(head.at >= 0 && head.at + step <= static_cast<double> (next)) || head.at != std::floor (head.at)) return false;
	auto first = static_cast<int64_t> (head.at) + margin;
	if (first < next) { ++dropped; return true; }
	for (int i = 0; i < step; i++) {
		auto slot = static_cast<size_t> ((first + i) % ROOM);
		frames[slot].at.store (-1, std::memory_order_relaxed);
		std::atomic_thread_fence (std::memory_order_release);
		for (int c = 0; c < outputs; c++) {
			float value;
			memcpy (&value, &message[sizeof head + static_cast<size_t> (c * step + i) * sizeof value], sizeof value);
			played[static_cast<size_t> (c) * ROOM + slot].store (std::isfinite (value) ? value : 0, std::memory_order_relaxed);
		}
		frames[slot].moves.store (moves, std::memory_order_relaxed);
		frames[slot].at.store (first + i, std::memory_order_release);
	}
	return true;
}

void DriverRing::move (int to) {
	if (to != margin) ++moves;
	margin = to;
}

// ---- In the process that holds the driver

/** "0,1" as numbers, or "-" for none. False if a channel is not there or stands there twice. */
static bool read_channels (const std::string& text, size_t there, std::vector<int>& channels) {
	if (text == "-") return true;
	std::stringstream list (text);
	for (std::string one; std::getline (list, one, ',');) {
		if (one.empty () || one.size () > 4 || one.find_first_not_of ("0123456789") != std::string::npos) return false;
		int channel = std::stoi (one);
		if (static_cast<size_t> (channel) >= there || std::count (channels.begin (), channels.end (), channel)) return false;
		channels.push_back (channel);
	}
	return !channels.empty () && text.back () != ',';
}
static bool read_number (const std::string& text, int most, int& number) {
	if (text.empty () || text.size () > 6 || text.find_first_not_of ("0123456789") != std::string::npos) return false;
	number = std::stoi (text);
	return number <= most;
}
static std::string joined (const std::vector<std::string>& texts) {
	std::string result;
	for (auto& text : texts) result += (result.empty () ? "" : ",") + quoted (text);
	return "[" + result + "]";
}
static std::string joined (const std::vector<int>& numbers) {
	std::string result;
	for (auto number : numbers) result += (result.empty () ? "" : ",") + std::to_string (number);
	return "[" + result + "]";
}

namespace {
/** Everything here happens on the main thread, except `play` and what `run` does. */
class Held {
public:
	Held (Pipe& pipe, std::unique_ptr<Driver> driver) : pipe (pipe), driver (std::move (driver)) {}
	~Held () { stop (); }
	void request (const std::string& message);
	/** The thread that reads the pipe. */
	void play (const Bytes& message) {
		std::lock_guard<std::mutex> guard (lock);
		Head head;
		if (!ring || message.size () < sizeof head) return;
		memcpy (&head, message.data (), sizeof head);
		if (!ring->put (head, message)) pipe.send (failure (std::to_string (head.re), "This sound does not fit the driver"));
	}

private:
	Pipe& pipe;
	std::unique_ptr<Driver> driver;
	std::mutex lock;
	std::shared_ptr<DriverRing> ring;
	std::thread sender;
	std::atomic<bool> stopping {false};
	bool in_panel {false};

	std::string start (const std::string& re, std::istringstream& words);
	void stop ();
	/** Sends the inputs, and says what came late. */
	void run (DriverRing& from);
};
}

void Held::request (const std::string& message) {
	std::istringstream words (message);
	std::string re, word;
	words >> re >> word;
	auto ok = "{\"re\":" + re + "}";
	if (word == "start") pipe.send (start (re, words));
	else if (word == "margin") {
		std::string text;
		int margin;
		words >> text;
		bool right = read_number (text, MAX_MARGIN, margin);
		{
			std::lock_guard<std::mutex> guard (lock);
			if (right && ring) ring->move (margin);
			else ok = failure (re, right ? "The driver is not started" : "This margin is not possible");
		}
		pipe.send (ok);
	} else if (word == "stop") {
		stop ();
		pipe.send (ok);
	} else if (word == "panel") {
		// The answer does not wait for the user.
		pipe.send (ok);
		if (in_panel) return;
		in_panel = true;
		driver->panel ();
		in_panel = false;
	} else pipe.send (failure (re, "Unknown request"));
}

std::string Held::start (const std::string& re, std::istringstream& words) {
	stop ();
	auto offer = driver->offer ();
	std::string rate, buffer, margin, inputs, outputs;
	words >> rate >> buffer >> margin >> inputs >> outputs;
	DriverStart wanted {};
	int frames;
	auto has = [] (const std::vector<int>& all, int one) { return std::count (all.begin (), all.end (), one) > 0; };
	if (!read_number (rate, 999999, wanted.rate) || !has (offer.rates, wanted.rate)) return failure (re, "The driver does not have this sample rate");
	if (!read_number (buffer, MAX_BUFFER, wanted.buffer) || !has (offer.buffers, wanted.buffer)) return failure (re, "The driver does not have this buffer size");
	if (!read_number (margin, MAX_MARGIN, frames)) return failure (re, "This margin is not possible");
	if (!read_channels (inputs, offer.inputs.size (), wanted.inputs) || !read_channels (outputs, offer.outputs.size (), wanted.outputs))
		return failure (re, "The driver does not have these channels");
	if (wanted.inputs.empty () && wanted.outputs.empty ()) return failure (re, "Choose an input or an output");
	auto made = std::make_shared<DriverRing> (static_cast<int> (wanted.inputs.size ()), static_cast<int> (wanted.outputs.size ()), wanted.buffer, frames);
	{
		std::lock_guard<std::mutex> guard (lock);
		ring = made;
	}
	int in = 0, out = 0;
	auto why = driver->start (wanted, [to = made.get ()] (const float* const* from, float* const* outputs) { to->turn (from, outputs); }, in, out);
	if (!why.empty ()) {
		stop ();
		return failure (re, why);
	}
	stopping = false;
	sender = std::thread ([this, made] { run (*made); });
	return "{\"re\":" + re + ",\"rate\":" + std::to_string (wanted.rate) + ",\"buffer\":" + std::to_string (wanted.buffer) + ",\"in\":" + std::to_string (in) +
		",\"out\":" + std::to_string (out) + ",\"gaps\":true}";
}

void Held::stop () {
	driver->stop ();
	stopping = true;
	if (sender.joinable ()) sender.join ();
	std::lock_guard<std::mutex> guard (lock);
	ring = nullptr;
}

void Held::run (DriverRing& from) {
	using Clock = std::chrono::steady_clock;
	prepare_sound_thread ();
	Bytes message;
	int late = 0;
	auto told = Clock::now () - std::chrono::seconds (1);
	while (!stopping) {
		from.bell->wait (100);
		while (!stopping && from.take (message)) {
			Head head;
			memcpy (&head, message.data (), sizeof head);
			// Before the sound that follows the gap, so that the page expects it.
			if (from.missing) pipe.send ("{\"event\":\"driver\",\"at\":" + std::to_string (static_cast<int64_t> (head.at) - from.missing) + ",\"lost\":" + std::to_string (from.missing) + "}");
			if (!pipe.send (Pipe::BINARY, message.data (), message.size ())) return;
		}
		late += from.late ();
		if (!late || Clock::now () - told < std::chrono::seconds (1)) continue;
		pipe.send ("{\"event\":\"driver\",\"late\":" + std::to_string (late) + "}");
		late = 0;
		told = Clock::now ();
	}
}

int run_driver (Pipe& pipe, const std::vector<std::string>& arguments) {
	auto& re = arguments[2];
	std::string why;
	// The driver may ask for a restart on the thread of its sound, and several times for one change. So another thread tells the page.
	std::atomic<bool> reset {false}, over {false};
	auto bell = Bell::make ();
	std::thread teller ([&] {
		while (!over) {
			bell->wait (1000);
			if (reset.exchange (false)) pipe.send ("{\"event\":\"driver\",\"reset\":true}");
		}
	});
	auto end = [&] {
		over = true;
		bell->ring ();
		teller.join ();
		return 0;
	};
	auto driver = open_driver (arguments[1], [&] { reset = true; bell->ring (); }, why);
	if (driver) {
		auto offer = driver->offer ();
		if (offer.buffers.empty ()) why = "The driver only has buffers that are too large";
		else if (offer.rates.empty ()) why = "The driver has no sample rate that Bloodline knows";
		else pipe.send ("{\"re\":" + re + ",\"name\":" + quoted (offer.name) + ",\"inputs\":" + joined (offer.inputs) + ",\"outputs\":" + joined (offer.outputs) +
			",\"rates\":" + joined (offer.rates) + ",\"rate\":" + std::to_string (offer.rate) + ",\"buffers\":" + joined (offer.buffers) +
			",\"buffer\":" + std::to_string (offer.buffer) + ",\"panel\":true,\"listening\":" + (arguments[3] == "1" ? "true}" : "false}"));
	}
	if (!why.empty ()) {
		auto text = failure (re, why);
		pipe.send (Pipe::REFUSED, text.data (), text.size ());
		driver = nullptr;
		return end ();
	}
	auto held = std::make_unique<Held> (pipe, std::move (driver));
	std::thread ([&] {
		prepare_sound_thread ();
		Pipe::Type type;
		Bytes data;
		while (pipe.receive (type, data)) {
			if (type == Pipe::BINARY) { held->play (data); continue; }
			std::string message (data.begin (), data.end ());
			if (message == "0 close") break;
			post_to_main ([&held, message] { held->request (message); });
		}
		stop_main ();
	}).detach ();
	run_main ();
	held = nullptr;
	return end ();
}

// ---- In the companion

std::unique_ptr<DriverProcess> DriverProcess::open (const std::string& id, const std::string& re, bool listening, Receive receive, std::function<void ()> lost) {
	std::unique_ptr<DriverProcess> made (new DriverProcess);
	made->receive = std::move (receive);
	made->asked.push_back ({re, "open"});
	made->since = Clock::now ();
	made->process = Process::start ({"driver", id, re, listening ? "1" : "0"}, made->pipe.in, made->pipe.out);
	if (!made->process) return nullptr;
	auto* self = made.get ();
	made->reader = std::thread ([self, lost] { self->read (lost); });
	made->watcher = std::thread ([self] { self->watch (); });
	return made;
}

DriverProcess::~DriverProcess () {
	if (reader.joinable ()) {
		{
			std::lock_guard<std::mutex> guard (lock);
			closing = true;
			closed = Clock::now ();
		}
		change.notify_one ();
		pipe.send ("0 close");
		reader.join ();
		watcher.join ();
		// Its pipes are closed, so only the last of its end is left.
		if (!process->wait (3000)) process->kill ();
	}
	pipe.close ();
}

void DriverProcess::ask (const std::string& re, const std::string& words) {
	bool gone;
	{
		std::lock_guard<std::mutex> guard (lock);
		gone = ended;
		if (!gone) {
			if (asked.empty ()) since = Clock::now ();
			asked.push_back ({re, words.substr (0, words.find (' '))});
		}
	}
	if (gone) return text (failure (re, "The driver is not open"));
	change.notify_one ();
	pipe.send (re + " " + words);
}

void DriverProcess::play (const Bytes& message) { pipe.send (Pipe::BINARY, message.data (), message.size ()); }

void DriverProcess::read (const std::function<void ()>& lost) {
	prepare_sound_thread ();
	Pipe::Type type;
	Bytes data;
	bool refused = false;
	while (pipe.receive (type, data)) {
		{
			std::lock_guard<std::mutex> guard (lock);
			if (closing) continue;
			if (type == Pipe::BINARY) sounded = Clock::now ();
			else if (!asked.empty ()) {
				std::string message (data.begin (), data.end ());
				auto head = "{\"re\":" + asked.front ().re;
				if (!message.compare (0, head.size (), head)) {
					opened = opened || type == Pipe::TEXT;
					refused = type == Pipe::REFUSED;
					// Answers come in order, and a later request may be waiting already.
					if (asked.front ().word == "start") { sounding = message.find ("\"error\":") == std::string::npos; sounded = Clock::now (); }
					if (asked.front ().word == "stop") sounding = false;
					asked.pop_front ();
					since = Clock::now ();
				}
			}
			if (refused) { asked.clear (); ended = true; }
		}
		change.notify_one ();
		receive (type == Pipe::REFUSED ? Pipe::TEXT : type, data);
	}
	std::deque<Asked> left;
	bool unexpected;
	{
		std::lock_guard<std::mutex> guard (lock);
		ended = true;
		left.swap (asked);
		unexpected = !closing;
	}
	change.notify_one ();
	if (!unexpected) return;
	if (lost) lost ();
	if (refused) return;
	for (auto& one : left) text (failure (one.re, why));
	if (opened) text ("{\"event\":\"driver\",\"gone\":true,\"why\":" + quoted (why) + "}");
}

void DriverProcess::watch () {
	std::unique_lock<std::mutex> guard (lock);
	while (!ended) {
		change.wait_for (guard, std::chrono::milliseconds (200));
		auto now = Clock::now ();
		auto over = [&] (Clock::time_point from, int seconds) { return now - from > std::chrono::seconds (seconds); };
		if (killed || ended) continue;
		if (closing ? !over (closed, 3) : asked.empty () || !over (since, 5)) {
			if (closing || !sounding || !over (sounded, 5)) continue;
			why = "The driver sends no more sound. Check that the interface is connected and switched on";
		} else why = "The driver did not answer for five seconds, so it was closed";
		killed = true;
		process->kill ();
	}
}
