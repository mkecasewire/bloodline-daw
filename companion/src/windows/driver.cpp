// Opens the drivers for sound that are installed on Windows, by way of cwASIO. One at a time in a process.
#include "../driver.h"
#include "system.h"
extern "C" {
#include "cwASIO.h"
}
#include <algorithm>
#include <array>
#include <cmath>

const bool HAS_DRIVERS = true;

// ---- Text

/** Drivers fill 32 bytes, sometimes without a zero at the end, in UTF-8 or in the letters of this computer. */
static std::string text_of (const char* text, size_t room) {
	auto size = static_cast<int> (strnlen (text, room));
	if (!size) return "";
	for (auto from : {static_cast<UINT> (CP_UTF8), static_cast<UINT> (CP_ACP)}) {
		std::wstring wide (static_cast<size_t> (size), 0);
		int length = MultiByteToWideChar (from, from == CP_UTF8 ? MB_ERR_INVALID_CHARS : 0, text, size, &wide[0], size);
		if (!length) continue;
		wide.resize (static_cast<size_t> (length));
		return narrow (wide);
	}
	return "";
}

/** The 32 digits of a class id such as {01234567-89AB-...}, or nothing. */
static std::string digits (const char* id) {
	cwASIOGUID known;
	if (!id || !cwASIOtoGUID (id, &known)) return "";
	std::string result;
	for (; *id; ++id) if (isxdigit (static_cast<unsigned char> (*id))) result += static_cast<char> (tolower (static_cast<unsigned char> (*id)));
	return result.size () == 32 ? result : "";
}

std::vector<DriverName> list_drivers () {
	std::vector<DriverName> found;
	cwASIOenumerate ([] (void* to, char const* name, char const* id, char const* description) {
		auto& all = *static_cast<std::vector<DriverName>*> (to);
		auto known = digits (id);
		if (known.empty () || std::any_of (all.begin (), all.end (), [&] (const DriverName& one) { return one.id == known; })) return true;
		all.push_back ({known, description && *description ? description : name ? name : "Driver without a name"});
		return true;
	}, &found);
	return found;
}

// ---- Sample forms

/** How a driver keeps a sample: whole numbers of `bits` at the low end of `bytes`, or floats. All little-endian. */
struct Form { long type; int bytes, bits; bool real; };
static constexpr Form FORMS[] {{ASIOSTInt16LSB, 2, 16, false}, {ASIOSTInt24LSB, 3, 24, false}, {ASIOSTInt32LSB, 4, 32, false}, {ASIOSTFloat32LSB, 4, 32, true},
	{ASIOSTFloat64LSB, 8, 64, true}, {ASIOSTInt32LSB16, 4, 16, false}, {ASIOSTInt32LSB18, 4, 18, false}, {ASIOSTInt32LSB20, 4, 20, false}, {ASIOSTInt32LSB24, 4, 24, false}};

static const Form* form_of (long type) {
	for (auto& form : FORMS) if (form.type == type) return &form;
	return nullptr;
}
static std::string form_name (long type) {
	switch (type) {
		case ASIOSTInt16MSB: return "16 bits, big-endian";
		case ASIOSTInt24MSB: return "24 bits, big-endian";
		case ASIOSTInt32MSB: case ASIOSTInt32MSB16: case ASIOSTInt32MSB18: case ASIOSTInt32MSB20: case ASIOSTInt32MSB24: return "32 bits, big-endian";
		case ASIOSTFloat32MSB: case ASIOSTFloat64MSB: return "floats, big-endian";
		case ASIOSTDSDInt8LSB1: case ASIOSTDSDInt8MSB1: case ASIOSTDSDInt8NER8: return "DSD";
		default: return "form " + std::to_string (type);
	}
}

static void from_driver (const Form& form, const void* from, float* to, int frames) {
	auto* at = static_cast<const unsigned char*> (from);
	double scale = std::ldexp (1.0, 1 - form.bits);
	for (int i = 0; i < frames; i++, at += form.bytes) {
		if (form.real && form.bytes == 4) memcpy (&to[i], at, 4);
		else if (form.real) { double value; memcpy (&value, at, 8); to[i] = static_cast<float> (value); }
		else {
			uint32_t value = 0;
			memcpy (&value, at, static_cast<size_t> (form.bytes));
			// The bits above are not always those of the sign.
			to[i] = static_cast<float> (static_cast<int32_t> (value << (32 - form.bits)) / static_cast<double> (1u << (32 - form.bits)) * scale);
		}
	}
}
static void to_driver (const Form& form, const float* from, void* to, int frames) {
	auto* at = static_cast<unsigned char*> (to);
	double scale = std::ldexp (1.0, form.bits - 1);
	for (int i = 0; i < frames; i++, at += form.bytes) {
		double sample = std::min (1.0, std::max (-1.0, static_cast<double> (from[i])));
		if (form.real && form.bytes == 4) { auto value = static_cast<float> (sample); memcpy (at, &value, 4); }
		else if (form.real) memcpy (at, &sample, 8);
		else {
			auto value = static_cast<int32_t> (std::min (scale - 1, std::floor (sample * scale + 0.5)));
			memcpy (at, &value, static_cast<size_t> (form.bytes));
		}
	}
}

// ---- The driver

namespace {
class WindowsDriver : public Driver {
public:
	WindowsDriver (std::string id, std::function<void ()> reset) : id (std::move (id)), reset (std::move (reset)) {
		// Drivers want a window for their own. It is never shown.
		window = CreateWindowW (L"STATIC", L"Bloodline Companion", WS_POPUP, 0, 0, 0, 0, nullptr, nullptr, GetModuleHandleW (nullptr), nullptr);
	}
	~WindowsDriver () override { unload (); DestroyWindow (window); }
	std::string load ();
	DriverOffer offer () override;
	std::string start (const DriverStart& wanted, DriverSound sound, int& in, int& out) override;
	void stop () override;
	void panel () override { if (driver) driver->lpVtbl->controlPanel (driver); }

private:
	/** One channel that is in use, with both halves of its memory. */
	struct Channel { const Form* form; void* halves[2]; std::vector<float> samples; };
	std::string id;
	std::function<void ()> reset;
	HWND window;
	cwASIODriver* driver {nullptr};
	DriverSound sound;
	std::vector<Channel> inputs, outputs;
	std::vector<const float*> from;
	std::vector<float*> to;
	int frames {0};
	bool buffers {false}, ready_helps {false};
	std::atomic<int> rate {0};
	/** The driver wants to be started again, which means loaded again. */
	std::atomic<bool> stale {false};
	/** Whether buffers count, and whether one is being filled. */
	std::atomic<bool> running {false}, busy {false};

	void unload ();
	std::string wrong (const std::string& what);
	void turn (long half);
	void ask_for_reset () { stale = true; reset (); }

	// The driver's calls do not say which driver they are of.
	static WindowsDriver* only;
	static const cwASIOCallbacks calls;
	static void on_buffer (long half, cwASIOBool) { only->turn (half); }
	static cwASIOTime* on_buffer_and_time (cwASIOTime* time, long half, cwASIOBool) { only->turn (half); return time; }
	static void on_rate (cwASIOSampleRate now) {
		// 0 is a clock from outside that is gone for the moment.
		if (only->running && now > 0 && std::lround (now) != only->rate) only->ask_for_reset ();
	}
	static long on_message (long kind, long value, void*, double*) {
		switch (kind) {
			case kAsioSelectorSupported: return value == kAsioEngineVersion || value == kAsioResetRequest || value == kAsioResyncRequest || value == kAsioLatenciesChanged;
			case kAsioEngineVersion: return 2;
			case kAsioResetRequest: only->ask_for_reset (); return 1;
			case kAsioResyncRequest: return 1;
			// Before the start is done nobody has read them.
			case kAsioLatenciesChanged: if (only->running) only->ask_for_reset (); return 1;
			default: return 0;
		}
	}
};
}
WindowsDriver* WindowsDriver::only = nullptr;
const cwASIOCallbacks WindowsDriver::calls {on_buffer, on_rate, on_message, on_buffer_and_time};

/** A sentence, with what the driver says itself. */
std::string WindowsDriver::wrong (const std::string& what) {
	char own[124] {};
	driver->lpVtbl->getErrorMessage (driver, own);
	auto text = text_of (own, sizeof own);
	return text.empty () ? what : what + ": " + text;
}

std::string WindowsDriver::load () {
	unload ();
	std::string name = "{" + id + "}";
	for (size_t at : {9, 14, 19, 24}) name.insert (at, "-");
	only = this;
	stale = false;
	if (cwASIOload (name.c_str (), &driver) || !driver) {
		driver = nullptr;
		return "Windows could not load the driver";
	}
	if (driver->lpVtbl->init (driver, window) != ASIOTrue) {
		auto why = wrong ("The driver does not find its interface. Check that it is connected and that no other program uses it");
		unload ();
		return why;
	}
	return "";
}

void WindowsDriver::unload () {
	if (!driver) return;
	stop ();
	cwASIOunload (driver);
	driver = nullptr;
}

DriverOffer WindowsDriver::offer () {
	DriverOffer now {};
	if (stale || !driver) load ();
	if (!driver) return now;
	auto* call = driver->lpVtbl;
	char name[32] {};
	call->getDriverName (driver, name);
	now.name = text_of (name, sizeof name);
	long counts[2] {};
	call->getChannels (driver, &counts[0], &counts[1]);
	for (int side : {0, 1}) {
		auto& names = side ? now.outputs : now.inputs;
		for (long c = 0; c < std::min (counts[side], 256L); c++) {
			cwASIOChannelInfo about {};
			about.channel = c;
			about.isInput = side ? ASIOFalse : ASIOTrue;
			auto text = call->getChannelInfo (driver, &about) == ASE_OK ? text_of (about.name, sizeof about.name) : "";
			names.push_back (text.empty () ? (side ? "Output " : "Input ") + std::to_string (c + 1) : text);
		}
	}
	for (int one : {44100, 48000, 88200, 96000, 176400, 192000}) if (call->canSampleRate (driver, one) == ASE_OK) now.rates.push_back (one);
	double rate_now = 0;
	call->getSampleRate (driver, &rate_now);
	auto has = [] (const std::vector<int>& all, long one) { return std::find (all.begin (), all.end (), static_cast<int> (one)) != all.end (); };
	now.rate = has (now.rates, std::lround (rate_now)) ? static_cast<int> (std::lround (rate_now)) : has (now.rates, 48000) ? 48000 : now.rates.empty () ? 0 : now.rates[0];

	long least = 0, most = 0, liked = 0, step = 0;
	if (call->getBufferSize (driver, &least, &most, &liked, &step) != ASE_OK || least <= 0) return now;
	auto add = [&] (long size) { if (size >= least && size <= most && size <= MAX_BUFFER && !has (now.buffers, size)) now.buffers.push_back (static_cast<int> (size)); };
	add (least);
	add (liked);
	if (step < 0) for (long size = least; size <= std::min<long> (most, MAX_BUFFER); size *= 2) add (size);
	else if (step > 0) {
		// A driver that takes every size would make a list of thousands.
		bool few = (std::min<long> (most, MAX_BUFFER) - least) / step < 32;
		if (few) for (long size = least; size <= std::min<long> (most, MAX_BUFFER); size += step) add (size);
		else for (long size : {16, 32, 48, 64, 96, 128, 144, 192, 256, 288, 384, 480, 512, 576, 768, 960, 1024, 1536, 2048}) if ((size - least) % step == 0) add (size);
	}
	std::sort (now.buffers.begin (), now.buffers.end ());
	now.buffer = has (now.buffers, liked) ? static_cast<int> (liked) : now.buffers.empty () ? 0 : now.buffers.back ();
	return now;
}

std::string WindowsDriver::start (const DriverStart& wanted, DriverSound next, int& in, int& out) {
	stop ();
	if (stale || !driver) {
		auto why = load ();
		if (!why.empty ()) return why;
	}
	auto* call = driver->lpVtbl;
	double now = 0;
	rate = wanted.rate;
	auto is_right = [&] { return call->getSampleRate (driver, &now) == ASE_OK && std::lround (now) == wanted.rate; };
	if (!is_right () && (call->setSampleRate (driver, wanted.rate) != ASE_OK || !is_right ()))
		return wrong ("The driver does not change to " + std::to_string (wanted.rate) + " Hz" + (now > 0 ? " and stays at " + std::to_string (std::lround (now)) + " Hz" : ""));

	std::vector<cwASIOBufferInfo> wishes;
	inputs.clear ();
	outputs.clear ();
	for (bool input : {true, false}) for (int number : input ? wanted.inputs : wanted.outputs) {
		cwASIOChannelInfo about {};
		about.channel = number;
		about.isInput = input ? ASIOTrue : ASIOFalse;
		if (call->getChannelInfo (driver, &about) != ASE_OK) return wrong ("The driver does not have these channels");
		auto* form = form_of (about.type);
		if (!form) return "Bloodline cannot use the sample form of this driver (" + form_name (about.type) + ")";
		(input ? inputs : outputs).push_back ({form, {}, std::vector<float> (static_cast<size_t> (wanted.buffer))});
		wishes.push_back ({about.isInput, number, {}});
	}
	if (call->createBuffers (driver, wishes.data (), static_cast<long> (wishes.size ()), wanted.buffer, &calls) != ASE_OK) return wrong ("The driver refused these settings");
	buffers = true;
	from.clear ();
	to.clear ();
	size_t at = 0;
	for (auto* side : {&inputs, &outputs}) for (auto& channel : *side) {
		for (int half : {0, 1}) channel.halves[half] = wishes[at].buffers[half];
		if (!channel.halves[0] || !channel.halves[1]) { stop (); return "The driver gave no memory for its sound"; }
		if (side == &inputs) from.push_back (channel.samples.data ());
		else {
			to.push_back (channel.samples.data ());
			for (auto* half : channel.halves) memset (half, 0, static_cast<size_t> (wanted.buffer * channel.form->bytes));
		}
		++at;
	}
	frames = wanted.buffer;
	sound = std::move (next);
	ready_helps = call->outputReady (driver) == ASE_OK;
	long delays[2] {};
	call->getLatencies (driver, &delays[0], &delays[1]);
	in = static_cast<int> (std::min (std::max (delays[0], 0L), 1000000L));
	out = static_cast<int> (std::min (std::max (delays[1], 0L), 1000000L));
	running = true;
	if (call->start (driver) != ASE_OK) {
		auto why = wrong ("The driver did not start");
		stop ();
		return why;
	}
	return "";
}

void WindowsDriver::stop () {
	running = false;
	if (!buffers) return;
	driver->lpVtbl->stop (driver);
	// Some come back once more.
	while (busy) Sleep (1);
	driver->lpVtbl->disposeBuffers (driver);
	buffers = false;
}

void WindowsDriver::turn (long half) {
	busy = true;
	if (running && (half == 0 || half == 1)) {
		for (auto& input : inputs) from_driver (*input.form, input.halves[half], input.samples.data (), frames);
		for (auto& output : outputs) std::fill (output.samples.begin (), output.samples.end (), 0.f);
		sound (from.data (), to.data ());
		for (auto& output : outputs) to_driver (*output.form, output.samples.data (), output.halves[half], frames);
		if (ready_helps) driver->lpVtbl->outputReady (driver);
	}
	busy = false;
}

std::unique_ptr<Driver> open_driver (const std::string& id, std::function<void ()> reset, std::string& why) {
	auto all = list_drivers ();
	if (std::none_of (all.begin (), all.end (), [&] (const DriverName& one) { return one.id == id; })) {
		why = "This driver is not on this computer";
		return nullptr;
	}
	auto driver = std::make_unique<WindowsDriver> (id, std::move (reset));
	why = driver->load ();
	return why.empty () ? std::move (driver) : nullptr;
}
