// Takes the place of the system's drivers in a build with -DTIMER_DRIVER=ON: an interface that is only a timer, on every system. What it plays comes back
// at its inputs, as with a cable. For check.mjs, and never part of a release.
#include "../src/driver.h"
#include <vector>

const bool HAS_DRIVERS = true;
static const char* const ID = "00000000000000000000000000071e12";
static constexpr int IN = 180, OUT = 196, CHANNELS = 4;

namespace {
struct TimerDriver : Driver {
	std::function<void ()> reset;
	std::thread thread;
	std::atomic<bool> running {false};

	~TimerDriver () override { stop (); }
	DriverOffer offer () override {
		DriverOffer all {"Timer", {}, {}, {44100, 48000, 96000}, {64, 128, 256, 512}, 48000, 128};
		for (int c = 1; c <= CHANNELS; c++) { all.inputs.push_back ("In " + std::to_string (c)); all.outputs.push_back ("Out " + std::to_string (c)); }
		return all;
	}
	std::string start (const DriverStart& wanted, DriverSound sound, int& in, int& out) override {
		stop ();
		in = IN;
		out = OUT;
		running = true;
		thread = std::thread ([this, wanted, sound] { run (wanted, sound); });
		return "";
	}
	void stop () override {
		running = false;
		if (thread.joinable ()) thread.join ();
	}
	/** As if something had been changed in it. */
	void panel () override { reset (); }

	void run (const DriverStart& wanted, const DriverSound& sound) {
		using Clock = std::chrono::steady_clock;
		prepare_sound_thread ();
		auto size = static_cast<size_t> (wanted.buffer);
		// What each output played, long enough for its way round.
		std::vector<std::vector<float>> past (CHANNELS, std::vector<float> (4096)), now (wanted.inputs.size () + wanted.outputs.size (), std::vector<float> (size));
		std::vector<const float*> in;
		std::vector<float*> out;
		for (size_t i = 0; i < now.size (); i++) i < wanted.inputs.size () ? in.push_back (now[i].data ()) : out.push_back (now[i].data ());
		auto from = Clock::now ();
		for (size_t at = 0; running; at += size) {
			// Windows sleeps for 15 ms at least, and an interface is never late.
			auto next = from + std::chrono::duration_cast<Clock::duration> (std::chrono::duration<double> (static_cast<double> (at) / wanted.rate));
			while (Clock::now () < next) std::this_thread::yield ();
			for (size_t c = 0; c < in.size (); c++) for (size_t i = 0; i < size; i++) now[c][i] = past[static_cast<size_t> (wanted.inputs[c])][(at + i + 4096 - IN - OUT) % 4096];
			sound (in.data (), out.data ());
			for (size_t c = 0; c < out.size (); c++) for (size_t i = 0; i < size; i++) past[static_cast<size_t> (wanted.outputs[c])][(at + i) % 4096] = out[c][i];
		}
	}
};
}

std::vector<DriverName> list_drivers () { return {{ID, "Timer"}}; }
std::unique_ptr<Driver> open_driver (const std::string& id, std::function<void ()> reset, std::string& why) {
	if (id != ID) { why = "This driver is not on this computer"; return nullptr; }
	auto made = std::make_unique<TimerDriver> ();
	made->reset = std::move (reset);
	return made;
}
