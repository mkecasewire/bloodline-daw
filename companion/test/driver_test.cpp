// Opens the made-up driver the way the companion does, in a process of its own. Usage: DriverTest.exe, with MadeUpDriver.dll beside it.
// The driver is registered with Windows meanwhile, which only an administrator may do.
#include "../src/driver.h"
#include "../src/windows/system.h"
#include <cmath>
#include <cstdlib>

static const char* const NAME = "Bloodline test only";
static const char* const ID = "{b100d11e-7e57-4a5e-9f00-0123456789ab}";
static const char* const DIGITS = "b100d11e7e574a5e9f000123456789ab";

/** Has the driver put itself into the registry, or take itself out. */
static bool registered (bool yes) {
	// The file reads them when it is loaded.
	SetEnvironmentVariableA ("CWASIO_INSTALL_NAME", NAME);
	SetEnvironmentVariableA ("CWASIO_INSTALL_CLSID", ID);
	_putenv ((std::string ("CWASIO_INSTALL_NAME=") + NAME).c_str ());
	_putenv ((std::string ("CWASIO_INSTALL_CLSID=") + ID).c_str ());
	HMODULE file = LoadLibraryW (L"MadeUpDriver.dll");
	if (!file) return false;
	auto call = reinterpret_cast<HRESULT (__stdcall*) ()> (reinterpret_cast<void*> (GetProcAddress (file, yes ? "DllRegisterServer" : "DllUnregisterServer")));
	bool done = call && SUCCEEDED (call ());
	FreeLibrary (file);
	return done;
}
static void must (bool right, const std::string& what) {
	if (right) return;
	printf ("FAILED  %s\n", what.c_str ());
	fflush (stdout);
	registered (false);
	TerminateProcess (GetCurrentProcess (), 1);
}
static void step (const char* text) { printf ("ok  %s\n", text); fflush (stdout); }

/** What is played: another tone in each channel, exact in 16 bits. */
static float tone (int channel, int64_t at) { return static_cast<float> (std::round (std::sin (static_cast<double> (at) * (0.01 + 0.003 * channel)) * 30000) / 32768); }

/** Plays the part of the page: answers each block at once and keeps what it heard. */
struct Listener {
	std::mutex lock;
	std::condition_variable change;
	std::vector<std::string> texts;
	std::vector<std::vector<float>> heard;
	int outputs {0};
	bool answers {true};
	std::unique_ptr<DriverProcess> driver;

	explicit Listener (const char* fault, const std::string& id = DIGITS) {
		SetEnvironmentVariableA ("MADE_UP_DRIVER", fault);
		std::unique_lock<std::mutex> guard (lock);
		driver = DriverProcess::open (id, "1", true, [this] (Pipe::Type type, const Bytes& data) { take (type, data); });
		must (driver != nullptr, "a process for the driver");
	}
	void take (Pipe::Type type, const Bytes& data) {
		std::lock_guard<std::mutex> guard (lock);
		if (type == Pipe::TEXT) { texts.emplace_back (data.begin (), data.end ()); change.notify_all (); return; }
		Head head;
		memcpy (&head, data.data (), sizeof head);
		must (head.kind == 7 && head.frames >= 128 && data.size () == sizeof head + head.count * head.frames * 4, "the form of the sound");
		heard.resize (head.count);
		for (uint32_t c = 0; c < head.count; c++) {
			must (heard[c].size () == static_cast<size_t> (head.at), "no part of the inputs is missing");
			heard[c].resize (heard[c].size () + head.frames);
			memcpy (&heard[c][static_cast<size_t> (head.at)], &data[sizeof head + c * head.frames * 4], head.frames * 4);
		}
		change.notify_all ();
		if (!answers) return;
		Bytes answer (sizeof head + static_cast<size_t> (outputs) * head.frames * 4);
		head.kind = 8;
		head.count = static_cast<uint32_t> (outputs);
		memcpy (answer.data (), &head, sizeof head);
		for (int c = 0; c < outputs; c++) for (uint32_t i = 0; i < head.frames; i++) {
			float value = tone (c, static_cast<int64_t> (head.at) + i);
			memcpy (&answer[sizeof head + (static_cast<uint32_t> (c) * head.frames + i) * 4], &value, 4);
		}
		driver->play (answer);
	}
	/** The first text with this in it. */
	std::string wait (const std::string& part, int seconds = 12) {
		std::unique_lock<std::mutex> guard (lock);
		std::string found;
		bool there = change.wait_for (guard, std::chrono::seconds (seconds), [&] {
			for (auto& text : texts) if (text.find (part) != std::string::npos) { found = text; return true; }
			return false;
		});
		if (!there) for (auto& text : texts) printf ("    it said %s\n", text.c_str ());
		must (there, "nothing said " + part);
		return found;
	}
	std::string ask (const std::string& re, const std::string& words) {
		driver->ask (re, words);
		return wait ("{\"re\":" + re);
	}
	void listen (size_t frames) {
		std::unique_lock<std::mutex> guard (lock);
		must (change.wait_for (guard, std::chrono::seconds (10), [&] { return !heard.empty () && heard[0].size () >= frames; }), "sound from the driver");
	}
};

static int number (const std::string& text, const char* name) {
	auto at = text.find (std::string ("\"") + name + "\":");
	must (at != std::string::npos, std::string (name) + " in " + text);
	return atoi (&text[at + strlen (name) + 3]);
}
static void has (const std::string& text, const std::string& part) { must (text.find (part) != std::string::npos, part + " in " + text); }

/** Every sample form out and in again, at the place that the delays name. */
static void loop (int buffer, int margin) {
	Listener page ("");
	auto offer = page.wait ("{\"re\":1");
	has (offer, "\"name\":\"Made-up interface with a name 32\"");
	has (offer, "\"inputs\":[\"Mic 1\",\"Mic 2\"");
	has (offer, "\"Input 32\"]");
	has (offer, "\"rates\":[44100,48000,96000],\"rate\":48000,\"buffers\":[32,64,128,256,512,1024,2048],\"buffer\":128");
	page.outputs = 9;
	auto start = page.ask ("2", "start 48000 " + std::to_string (buffer) + " " + std::to_string (margin) + " 0,1,2,3,4,5,6,7,8 0,1,2,3,4,5,6,7,8");
	auto way = static_cast<size_t> (margin + number (start, "in") + number (start, "out"));
	page.listen (48000);
	std::lock_guard<std::mutex> guard (page.lock);
	for (auto& text : page.texts) must (text.find ("late") == std::string::npos, "a block came late: " + text);
	for (int c = 0; c < 9; c++) {
		auto& heard = page.heard[static_cast<size_t> (c)];
		for (size_t i = 0; i < way; i++) must (heard[i] == 0, "silence before the first sound");
		for (size_t i = way + 64; i < 48000; i++)
			must (heard[i] == tone (c, static_cast<int64_t> (i - way)), "channel " + std::to_string (c) + " at frame " + std::to_string (i) + ": " + std::to_string (heard[i]));
	}
}

static void ring () {
	// Without a driver, so that the place of each frame is known.
	DriverRing ring (0, 1, 128, 256);
	Bytes block;
	std::vector<float> all;
	int64_t next = 0;
	auto turn = [&] {
		std::vector<float> out (128);
		float* to[] {out.data ()};
		ring.turn (nullptr, to);
		all.insert (all.end (), out.begin (), out.end ());
	};
	auto put = [&] (int64_t at) {
		Head head {8, 0, 0, 128, static_cast<double> (at), 0, 0, 1, 0};
		Bytes sound (sizeof head + 128 * 4);
		memcpy (sound.data (), &head, sizeof head);
		float half = 0.5f;
		for (size_t i = 0; i < 128; i++) memcpy (&sound[sizeof head + i * 4], &half, 4);
		return ring.put (head, sound);
	};
	for (int i = 0; i < 30; i++) {
		turn ();
		must (ring.take (block) && !ring.take (block), "one message for each buffer");
		if (i == 10) ring.move (512);
		if (i == 20) ring.move (256);
		// One block never comes, and one comes too late.
		if (i == 5) { next = 640; continue; }
		if (i == 8) { must (put (next) && ring.late () == 1 && ring.late () == 0, "a late block is counted once"); }
		must (put (i * 128), "a block that fits");
	}
	must (!put (30 * 128) && !put (-128), "an answer to nothing is refused");
	int gaps = 0;
	for (size_t i = 1; i < all.size (); i++) {
		must (std::fabs (all[i] - all[i - 1]) <= 0.5f / 64 + 1e-6f, "a click at frame " + std::to_string (i));
		if (all[i] == 0 && all[i - 1] != 0) gaps++;
	}
	must (all[7 * 128 + 127] == 0 && all[8 * 128 + 127] == 0.5f && gaps == 2, "a gap where a block is missing, and one where the margin grew");
}

/** A driver that is far too fast for its reader: whatever still arrives has the frames that it names. */
static void overrun () {
	DriverRing ring (1, 0, 128, 0);
	std::atomic<bool> over {false};
	std::thread driver ([&] {
		std::vector<float> in (128);
		const float* from[] {in.data ()};
		for (int64_t at = 0; !over; at += 128) {
			for (int i = 0; i < 128; i++) in[static_cast<size_t> (i)] = static_cast<float> ((at + i) % 1000003);
			ring.turn (from, nullptr);
		}
	});
	Bytes block;
	int jumps = 0;
	double next = 0;
	for (auto end = GetTickCount64 () + 1000; GetTickCount64 () < end;) {
		if (!ring.take (block)) continue;
		Head head;
		memcpy (&head, block.data (), sizeof head);
		jumps += head.at != next;
		must (static_cast<double> (ring.missing) == head.at - next, "it knows how many frames were lost before a block");
		next = head.at + 128;
		for (int i = 0; i < 128; i++) {
			float value;
			memcpy (&value, &block[sizeof head + static_cast<size_t> (i) * 4], 4);
			must (value == static_cast<float> ((static_cast<int64_t> (head.at) + i) % 1000003), "frames of another block");
		}
		if (jumps < 20) Sleep (1);
	}
	over = true;
	driver.join ();
	must (jumps > 0, "a reader that is too slow");
}

int main (int count, char** words) {
	if (count >= 5 && !strcmp (words[1], "--helper")) {
		SetErrorMode (SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX);
		SetUnhandledExceptionFilter ([] (EXCEPTION_POINTERS*) -> LONG { TerminateProcess (GetCurrentProcess (), 3); return 0; });
		Pipe pipe;
		pipe.in = static_cast<Stream> (_strtoui64 (words[2], nullptr, 10));
		pipe.out = static_cast<Stream> (_strtoui64 (words[3], nullptr, 10));
		start_main ();
		int result = run_driver (pipe, std::vector<std::string> (words + 4, words + count));
		TerminateProcess (GetCurrentProcess (), static_cast<UINT> (result));
	}
	ring ();
	step ("a gap and a new margin make no click, and what comes late is counted");

	overrun ();
	step ("a reader that is too slow loses whole blocks, knows which, and mixes none");

	registered (false);
	must (registered (true), "Windows did not take the driver. Run this as an administrator");
	bool listed = false;
	for (auto& one : list_drivers ()) listed = listed || (one.id == DIGITS && one.name == NAME);
	must (listed, "the driver is in the list");
	step ("the driver is listed by its name");

	loop (128, 2048);
	loop (32, 2048);
	loop (1024, 4096);
	step ("every sample form comes back exactly, at the delay that the driver reports");

	{
		Listener page ("");
		page.wait ("{\"re\":1");
		has (page.ask ("2", "start 96000 128 384 0 0"), "stays at 48000 Hz");
		for (auto* wrong : {"start 11025 128 384 0 0", "start 48000 100 384 0 0", "start 48000 128 99999 0 0", "start 48000 128 384 32 0", "start 48000 128 384 0,0 0",
			"start 48000 128 384 0, 0", "start 48000 128 384 - -", "start 48000 128 -1 0 0", "start 48000 128 384 0", "start", "margin 100", "dance"}) {
			has (page.ask (std::to_string (100 + page.texts.size ()), wrong), "\"error\":");
		}
		page.outputs = 1;
		has (page.ask ("3", "start 44100 64 384 - 5"), "\"rate\":44100,\"buffer\":64");
		has (page.ask ("4", "margin 512"), "{\"re\":4}");
		has (page.ask ("5", "panel"), "{\"re\":5}");
		has (page.ask ("6", "stop"), "{\"re\":6}");
		has (page.ask ("7", "start 48000 128 384 3 -"), "\"rate\":48000");
	}
	step ("starting again, and settings that do not fit");

	has (Listener ("", std::string (32, '0')).wait ("{\"re\":1"), "not on this computer");
	has (Listener ("absent").wait ("{\"re\":1"), "Check that it is connected and that no other program uses it: no cable");
	auto told = [] (const char* fault, const char* answer, const char* event) {
		Listener page (fault);
		page.wait ("{\"re\":1");
		page.outputs = 2;
		has (page.ask ("2", "start 48000 128 384 0,1 0,1"), answer);
		if (*event) page.wait (event);
		bool gone = std::string (event).find ("gone") != std::string::npos;
		must (page.driver->over () == gone, "whether the process has ended");
		has (page.ask ("9", "stop"), gone ? "is not open" : "{\"re\":9}");
	};
	told ("refuse", "The driver did not start", "");
	told ("strange", "24 bits, big-endian", "");
	told ("reset", "\"buffer\":128", "\"reset\":true");
	told ("change", "\"buffer\":128", "\"reset\":true");
	told ("crash", "\"buffer\":128", "\"gone\":true,\"why\":\"The driver crashed\"");
	step ("what the driver asks for or refuses, and a crash, are told");
	std::thread hang ([&] { told ("hang", "did not answer for five seconds", "\"gone\":true"); });
	Sleep (1000);
	std::thread unplugged ([&] { told ("unplugged", "\"buffer\":128", "\"gone\":true,\"why\":\"The driver sends no more sound"); });
	Sleep (1000);
	std::thread stopped ([] {
		// The stop is on its way before the start has its answer.
		Listener page ("");
		page.wait ("{\"re\":1");
		page.driver->ask ("2", "start 48000 128 384 0 -");
		page.driver->ask ("3", "stop");
		page.wait ("{\"re\":3}");
		Sleep (6500);
		must (!page.driver->over (), "a driver that was stopped is not taken for one that is gone");
	});
	hang.join ();
	stopped.join ();
	unplugged.join ();
	step ("a driver that hangs or goes silent is ended after five seconds, and one that was stopped is not");
	must (registered (false), "the driver is taken out of Windows again");
	return 0;
}
