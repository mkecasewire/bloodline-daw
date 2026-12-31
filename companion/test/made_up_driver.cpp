// A sound driver without an interface, for driver_test.cpp only. What it plays comes back at its inputs, in another sample form and after the delays
// that it reports. MADE_UP_DRIVER names the fault that it should have. It must never be part of a release.
extern "C" {
#include "cwASIOdriver.h"
}
#include <windows.h>
#include <atomic>
#include <chrono>
#include <cmath>
#include <cstring>
#include <string>
#include <thread>
#include <vector>

static constexpr long CHANNELS = 32;
static constexpr int HISTORY = 65536;
static const long FORMS[] {ASIOSTInt16LSB, ASIOSTInt24LSB, ASIOSTInt32LSB, ASIOSTFloat32LSB, ASIOSTFloat64LSB, ASIOSTInt32LSB16, ASIOSTInt32LSB18,
	ASIOSTInt32LSB20, ASIOSTInt32LSB24};

static bool fault (const char* name) {
	char now[32] {};
	GetEnvironmentVariableA ("MADE_UP_DRIVER", now, sizeof now);
	return !strcmp (now, name);
}

static int bytes (long type) { return type == ASIOSTInt16LSB ? 2 : type == ASIOSTInt24LSB ? 3 : type == ASIOSTFloat64LSB ? 8 : 4; }
static int bits (long type) {
	switch (type) {
		case ASIOSTInt16LSB: case ASIOSTInt32LSB16: return 16;
		case ASIOSTInt32LSB18: return 18;
		case ASIOSTInt32LSB20: return 20;
		case ASIOSTInt24LSB: case ASIOSTInt32LSB24: return 24;
		default: return 32;
	}
}
// Written byte by byte, unlike in the companion, so that the same mistake is not made on both sides.
static double read (long type, const unsigned char* at) {
	if (type == ASIOSTFloat32LSB) { float value; memcpy (&value, at, 4); return value; }
	if (type == ASIOSTFloat64LSB) { double value; memcpy (&value, at, 8); return value; }
	long long value = 0;
	for (int i = 0; i < bits (type); i++) if (at[i / 8] >> (i % 8) & 1) value += i == bits (type) - 1 ? -(1LL << i) : 1LL << i;
	return static_cast<double> (value) / static_cast<double> (1LL << (bits (type) - 1));
}
static void write (long type, double sample, unsigned char* at) {
	if (type == ASIOSTFloat32LSB) { auto value = static_cast<float> (sample); memcpy (at, &value, 4); return; }
	if (type == ASIOSTFloat64LSB) { memcpy (at, &sample, 8); return; }
	double most = static_cast<double> (1LL << (bits (type) - 1));
	auto value = static_cast<long long> (std::fmin (most - 1, std::round (sample * most)));
	// The bits above are left as they are not meant to be read.
	for (int i = 0; i < bytes (type) * 8; i++) {
		bool on = i < bits (type) ? value >> i & 1 : true;
		at[i / 8] = static_cast<unsigned char> ((at[i / 8] & ~(1 << i % 8)) | (on ? 1 << i % 8 : 0));
	}
}

struct MadeUp : cwASIODriver {
	std::atomic<unsigned long> owners {1};
	double rate {48000};
	long size {0};
	const cwASIOCallbacks* calls {nullptr};
	struct Channel { long number, type; std::vector<unsigned char> halves[2]; std::vector<double> past; };
	std::vector<Channel> inputs, outputs;
	std::thread thread;
	std::atomic<bool> running {false};
	long long at {0};

	static long form (bool input, long channel) {
		if (fault ("strange") && !channel) return ASIOSTInt24MSB;
		return FORMS[(channel + (input ? 1 : 0)) % 9];
	}
	long in () const { return size + 52; }
	long out () const { return size + 68; }

	void turn () {
		long half = static_cast<long> (at / size % 2);
		for (auto& input : inputs) for (long i = 0; i < size; i++) {
			double sample = 0;
			auto from = at + i - in () - out ();
			for (auto& output : outputs) if (output.number == input.number && from >= 0) sample = output.past[static_cast<size_t> (from % HISTORY)];
			write (input.type, sample, &input.halves[half][static_cast<size_t> (i * bytes (input.type))]);
		}
		calls->bufferSwitch (half, ASIOFalse);
		for (auto& output : outputs) for (long i = 0; i < size; i++)
			output.past[static_cast<size_t> ((at + i) % HISTORY)] = read (output.type, &output.halves[half][static_cast<size_t> (i * bytes (output.type))]);
		at += size;
	}
	void run () {
		using Clock = std::chrono::steady_clock;
		auto from = Clock::now ();
		long long first = at;
		for (long long turns = 0; running; turns++) {
			if (turns == 40) {
				if (fault ("crash")) *reinterpret_cast<volatile int*> (8) = 1;
				if (fault ("unplugged")) return;
				if (fault ("reset") && calls->asioMessage (kAsioSelectorSupported, kAsioResetRequest, nullptr, nullptr))
					for (int i = 0; i < 3; i++) calls->asioMessage (kAsioResetRequest, 0, nullptr, nullptr);
				if (fault ("change")) calls->sampleRateDidChange (rate = 44100);
			}
			turn ();
			std::this_thread::sleep_until (from + std::chrono::duration_cast<Clock::duration> (std::chrono::duration<double> (static_cast<double> (at - first) / rate)));
		}
	}
	void halt () {
		running = false;
		if (thread.joinable ()) thread.join ();
	}
};
static MadeUp& me (cwASIODriver* driver) { return *static_cast<MadeUp*> (driver); }

static const cwASIODriverVtbl CALLS {
	// It has one name only, so any id that finds this file is right.
	[] (cwASIODriver* d, cwASIOGUID const*, void** to) -> long { *to = d; d->lpVtbl->addRef (d); return 0; },
	[] (cwASIODriver* d) -> unsigned long { return ++me (d).owners; },
	[] (cwASIODriver* d) -> unsigned long {
		auto left = --me (d).owners;
		if (!left) { me (d).halt (); delete &me (d); }
		return left;
	},
	[] (cwASIODriver*, void* window) -> cwASIOBool { return IsWindow (static_cast<HWND> (window)) && !fault ("absent"); },
	// 32 letters, and no zero after them.
	[] (cwASIODriver*, char to[32]) { memcpy (to, "Made-up interface with a name 32", 32); },
	[] (cwASIODriver*) -> long { return 1; },
	[] (cwASIODriver*, char to[124]) { strcpy (to, fault ("absent") ? "no cable" : ""); },
	[] (cwASIODriver* d) -> cwASIOError {
		if (fault ("hang")) Sleep (INFINITE);
		if (fault ("refuse")) return ASE_HWMalfunction;
		me (d).running = true;
		// Some drivers want the first buffers before `start` has returned.
		me (d).turn ();
		me (d).turn ();
		me (d).thread = std::thread ([d] { me (d).run (); });
		return ASE_OK;
	},
	[] (cwASIODriver* d) -> cwASIOError { me (d).halt (); return ASE_OK; },
	[] (cwASIODriver*, long* in, long* out) -> cwASIOError { *in = *out = CHANNELS; return ASE_OK; },
	[] (cwASIODriver* d, long* in, long* out) -> cwASIOError { *in = me (d).in (); *out = me (d).out (); return ASE_OK; },
	[] (cwASIODriver*, long* least, long* most, long* liked, long* step) -> cwASIOError { *least = 32; *most = 4096; *liked = 128; *step = -1; return ASE_OK; },
	[] (cwASIODriver*, double rate) -> cwASIOError { return rate == 44100 || rate == 48000 || rate == 96000 ? ASE_OK : ASE_NoClock; },
	[] (cwASIODriver* d, double* rate) -> cwASIOError { *rate = me (d).rate; return ASE_OK; },
	// It says that it can do 96,000 Hz, and then does not.
	[] (cwASIODriver* d, double rate) -> cwASIOError { if (rate != 96000) me (d).rate = rate; return ASE_OK; },
	[] (cwASIODriver*, cwASIOClockSource*, long* count) -> cwASIOError { *count = 0; return ASE_OK; },
	[] (cwASIODriver*, long) -> cwASIOError { return ASE_NotPresent; },
	[] (cwASIODriver*, cwASIOSamples*, cwASIOTimeStamp*) -> cwASIOError { return ASE_SPNotAdvancing; },
	[] (cwASIODriver*, cwASIOChannelInfo* about) -> cwASIOError {
		if (about->channel < 0 || about->channel >= CHANNELS) return ASE_InvalidParameter;
		about->type = MadeUp::form (about->isInput, about->channel);
		about->isActive = ASIOFalse;
		about->channelGroup = 0;
		// Without a name for the last one.
		if (about->channel == CHANNELS - 1) about->name[0] = 0;
		else wsprintfA (about->name, "%s %ld", about->isInput ? "Mic" : "Line", about->channel + 1);
		return ASE_OK;
	},
	[] (cwASIODriver* d, cwASIOBufferInfo* infos, long count, long size, cwASIOCallbacks const* calls) -> cwASIOError {
		auto& it = me (d);
		it.size = size;
		it.at = 0;
		it.calls = calls;
		for (long i = 0; i < count; i++) (infos[i].isInput ? it.inputs : it.outputs).push_back ({infos[i].channelNum, 0, {}, {}});
		long next[2] {};
		for (long i = 0; i < count; i++) {
			bool input = infos[i].isInput;
			auto& channel = (input ? it.inputs : it.outputs)[static_cast<size_t> (next[input]++)];
			channel.type = MadeUp::form (input, channel.number);
			channel.past.resize (HISTORY);
			for (int half : {0, 1}) {
				channel.halves[half].resize (static_cast<size_t> (size * bytes (channel.type)));
				infos[i].buffers[half] = channel.halves[half].data ();
			}
		}
		return ASE_OK;
	},
	[] (cwASIODriver* d) -> cwASIOError { me (d).halt (); me (d).inputs.clear (); me (d).outputs.clear (); return ASE_OK; },
	[] (cwASIODriver*) -> cwASIOError { return ASE_NotPresent; },
	[] (cwASIODriver*, long, void*) -> cwASIOError { return ASE_InvalidParameter; },
	[] (cwASIODriver*) -> cwASIOError { return ASE_NotPresent; },
};

extern "C" cwASIODriver* makeAsioDriver () {
	auto* made = new MadeUp;
	made->lpVtbl = &CALLS;
	return made;
}
