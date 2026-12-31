// The sound driver of an interface: what one system has to offer, the process that holds an open one, and the way of its sound.
// See docs/design/sound-driver.md. Nothing here names a system.
#pragma once
#include "common.h"
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <functional>
#include <memory>
#include <thread>

// ---- A driver, in the process that loads it. Each system with drivers implements this; `no_driver.cpp` is for the others

/** The largest buffer that a driver may have here. */
constexpr int MAX_BUFFER = 2048;

struct DriverName { std::string id, name; };
struct DriverOffer {
	std::string name;
	std::vector<std::string> inputs, outputs;
	std::vector<int> rates, buffers;
	/** What it is set to now. */
	int rate, buffer;
};
struct DriverStart {
	int rate, buffer;
	/** Numbers of channels, from 0. */
	std::vector<int> inputs, outputs;
};
/** Called on the driver's own thread for each buffer: one pointer for each chosen channel, with `DriverStart::buffer` frames of -1 to 1.
 *  It must not wait, lock or allocate. The outputs are silent before. */
using DriverSound = std::function<void (const float* const* inputs, float* const* outputs)>;

/** Everything but the sound happens on the main thread. */
struct Driver {
	/** It lets go of the interface. */
	virtual ~Driver () = default;
	virtual DriverOffer offer () = 0;
	/** Stops first if it runs. Returns why it did not start, or nothing. `in` and `out` get its delays in frames. The first buffer may
	 *  come before this returns. */
	virtual std::string start (const DriverStart& wanted, DriverSound sound, int& in, int& out) = 0;
	/** No sound is asked for after this. */
	virtual void stop () = 0;
	/** Its own window. This may return only once the user has closed it. */
	virtual void panel () = 0;
};
/** Whether this system has drivers at all. */
extern const bool HAS_DRIVERS;
/** What is installed. None of them is loaded. The ids have 32 hex digits. */
std::vector<DriverName> list_drivers ();
/** Null with a reason in `why`. The driver may call `reset` on any thread, also that of the sound, when it wants to be started again. */
std::unique_ptr<Driver> open_driver (const std::string& id, std::function<void ()> reset, std::string& why);

// ---- The way of the sound between the driver's thread and the pipe

/** What is played comes `margin` frames after the inputs that it answers. What is not there in time is silence, with a fade on either side. */
class DriverRing {
public:
	DriverRing (int inputs, int outputs, int buffer, int margin);
	/** The driver's thread. */
	void turn (const float* const* in, float* const* out);
	/** Another thread: the next inputs as a message for the page, or false if there are not enough yet. */
	bool take (Bytes& message);
	/** The same thread: how many frames of the inputs were lost right before the message that it took last. */
	int64_t missing {0};
	/** A third: an answer of the page, whose first frame is `at`. False if it has the wrong size. */
	bool put (const Head& head, const Bytes& message);
	/** The same thread as `put`. */
	void move (int frames);
	/** How many answers came too late since the last call. */
	int late () { return dropped.exchange (0); }
	/** Wakes who waits for `take`. */
	const std::unique_ptr<Bell> bell;
	/** Frames in each message: at least 128. */
	const int step;

private:
	static constexpr int64_t ROOM = 65536;
	static constexpr float FADE = 64;
	/** One frame of the outputs. `at` is its place in the song of the driver, or -1 while it is written. */
	struct Frame { std::atomic<int64_t> at {-1}; std::atomic<int> moves {0}; };
	const int inputs, outputs, buffer;
	int margin, moves {0};
	std::vector<std::atomic<float>> heard;
	std::vector<Frame> frames;
	std::vector<std::atomic<float>> played;
	/** Frames that the driver has had, and that went to the page. */
	std::atomic<int64_t> now {0};
	int64_t sent {0};
	std::atomic<int> dropped {0};
	// Of the driver's thread: how far the sound has come in, what is left of the last sound before a gap, and what was played last.
	float in_gain {0}, out_gain {0};
	int last_moves {0};
	std::vector<float> last, rest, frame;
};

// ---- The process that holds a driver

/** `run_helper` for {"driver", id, re, listening}. It answers the requests that begin with "driver" in the design, without that word. */
int run_driver (Pipe& pipe, const std::vector<std::string>& arguments);

/** An open driver, seen from the companion. Its process may crash or hang without holding up anything else. */
class DriverProcess {
public:
	/** Gets what the page has to see, as it is: answers, events and sound. Called on a thread that must not destroy this. */
	using Receive = std::function<void (Pipe::Type, const Bytes&)>;
	/** `re` is the request that opens it, and gets an answer in any case. `listening` is what that answer says. Null if no process started. */
	static std::unique_ptr<DriverProcess> open (const std::string& id, const std::string& re, bool listening, Receive receive, std::function<void ()> lost = {});
	/** Closes the driver and waits until its process has ended, up to three seconds, because a second one could not open the same interface. */
	~DriverProcess ();
	/** Such as "start 48000 128 384 0,1 0,1". Every request gets an answer: a driver without one for five seconds is ended. */
	void ask (const std::string& re, const std::string& words);
	/** Sound of the page. */
	void play (const Bytes& message);
	/** Whether the process has ended, or did not open the driver. */
	bool over () const { return ended; }

private:
	using Clock = std::chrono::steady_clock;
	struct Asked { std::string re, word; };
	Pipe pipe;
	std::unique_ptr<Process> process;
	Receive receive;
	std::thread reader, watcher;
	std::mutex lock;
	std::condition_variable change;
	std::deque<Asked> asked;
	/** Since when there should have been an answer, sound or the end. */
	Clock::time_point since, sounded, closed;
	bool opened {false}, sounding {false}, closing {false}, killed {false};
	std::string why {"The driver crashed"};
	std::atomic<bool> ended {false};
	void read (const std::function<void ()>& lost);
	void watch ();
	void text (const std::string& message) { receive (Pipe::TEXT, Bytes (message.begin (), message.end ())); }
};
