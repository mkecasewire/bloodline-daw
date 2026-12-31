// CLAP plugins for testing the companion. On a Mac nobody presses its window, so that turns its knob by itself once it is drawn. "Rude CLAP" multiplies the sound by its first setting, which goes from 0 to 2.
// It misbehaves when its settings hold one of these words: "crash" and "hang" at the next audio, "edit" soon after it reads them, "save" on
// writing settings, "fault" and "stall" are a wrong address and no end there, "refuse" on reading them, "late" gives it a delay of 64 frames, and "turned" makes it list its settings backwards.
// Its setting Mode makes it take its second input away (1), or say the tempo and the beat within the bar (2).
// "Keys CLAP" plays a steady level for its keys on two stereo outputs. A third plugin only makes notes, so it is not listed.
// A copy of this file named Crash.clap crashes when it is opened.
#include <clap/clap.h>
#ifdef _WIN32
#include <windows.h>
#elif defined(__APPLE__)
#import <Cocoa/Cocoa.h>
#else
#include <X11/Xlib.h>
#endif
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>
#include <thread>

namespace {

constexpr clap_id KNOB = 1, MODE = 7, LARGE = 0x80000001, NEXT = 0x80000002, METER = 9;

const char* const effect_is[] {CLAP_PLUGIN_FEATURE_AUDIO_EFFECT, CLAP_PLUGIN_FEATURE_EQUALIZER, "bloodline:own", nullptr};
const char* const keys_are[] {CLAP_PLUGIN_FEATURE_INSTRUMENT, CLAP_PLUGIN_FEATURE_SYNTHESIZER, nullptr};
const char* const notes_are[] {CLAP_PLUGIN_FEATURE_NOTE_EFFECT, nullptr};
const clap_plugin_descriptor_t about[] {
	{CLAP_VERSION, "bloodline.test.rude", "Rude CLAP", "Bloodline", "", "", "", "1.0", "", effect_is},
	{CLAP_VERSION, "bloodline.test.keys", "Keys CLAP", "Bloodline", "", "", "", "1.0", "", keys_are},
	{CLAP_VERSION, "bloodline.test.notes", "Notes CLAP", "Bloodline", "", "", "", "1.0", "", notes_are}};

struct Rude {
	clap_plugin_t plugin {};
	const clap_host_t* host {nullptr};
	bool keys {false};
	double knob {1}, large {0}, next {0}, mode {0};
	std::string word;
	bool active {false}, late {false}, backwards {false};
	/** What the plugin has to tell the host. `grip` is 1 when a hand takes the knob, 2 when it lets go. */
	bool turned {false};
	int grip {0};
	// Of the keys.
	double level {0}, bend {0.5}, modulation {0};

#ifdef _WIN32
	HWND inside {nullptr};
#elif defined(__APPLE__)
	NSView* inside {nil};
#else
	Display* display {nullptr};
	::Window inside {0};
	clap_id timer {CLAP_INVALID_ID};
	int ticks {0};
#endif

	template <typename T> const T* of_host (const char* id) { return static_cast<const T*> (host->get_extension (host, id)); }
	/** Everything that the plugin is told on the wrong thread ends it. */
	void on_main () { if (!of_host<clap_host_thread_check_t> (CLAP_EXT_THREAD_CHECK)->is_main_thread (host)) abort (); }
	void on_audio () { if (!of_host<clap_host_thread_check_t> (CLAP_EXT_THREAD_CHECK)->is_audio_thread (host)) abort (); }

	void take (const clap_event_header_t& event) {
		if (event.space_id != CLAP_CORE_EVENT_SPACE_ID) return;
		if (event.type == CLAP_EVENT_PARAM_VALUE) {
			auto& v = reinterpret_cast<const clap_event_param_value_t&> (event);
			(v.param_id == KNOB ? knob : v.param_id == MODE ? mode : v.param_id == LARGE ? large : next) = v.value;
		} else if (event.type == CLAP_EVENT_NOTE_ON || event.type == CLAP_EVENT_NOTE_OFF) {
			auto& note = reinterpret_cast<const clap_event_note_t&> (event);
			// The host has no other way to say which note ends, so only the last level is kept for each key.
			auto& now = down[note.key & 127];
			level -= now;
			now = event.type == CLAP_EVENT_NOTE_ON ? note.velocity * note.key / 128 : 0;
			level += now;
		} else if (event.type == CLAP_EVENT_MIDI) {
			auto* data = reinterpret_cast<const clap_event_midi_t&> (event).data;
			if (data[0] == 0xE0) bend = (data[1] | data[2] << 7) / 16384.0;
			if (data[0] == 0xB0 && data[1] == 1) modulation = data[2] / 127.0;
		}
	}
	double down[128] {};

	void tell (const clap_output_events_t* out) {
		auto gesture = [&] (uint16_t type) {
			clap_event_param_gesture_t event {{sizeof event, 0, CLAP_CORE_EVENT_SPACE_ID, type, 0}, KNOB};
			out->try_push (out, &event.header);
		};
		if (grip == 1) gesture (CLAP_EVENT_PARAM_GESTURE_BEGIN);
		if (turned) {
			clap_event_param_value_t event {};
			event.header = {sizeof event, 0, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_PARAM_VALUE, 0};
			event.param_id = KNOB;
			event.value = knob;
			out->try_push (out, &event.header);
			// A meter is nobody's edit.
			event.param_id = METER;
			out->try_push (out, &event.header);
		}
		if (grip == 2) gesture (CLAP_EVENT_PARAM_GESTURE_END);
		turned = false;
		grip = 0;
	}

	void press (int x) { knob = 2 * x / 420.0; turned = true; grip = 1; of_host<clap_host_params_t> (CLAP_EXT_PARAMS)->request_flush (host); }
	void let_go () { grip = 2; of_host<clap_host_params_t> (CLAP_EXT_PARAMS)->request_flush (host); }
#if !defined(_WIN32) && !defined(__APPLE__)
	void read () {
		while (display && XPending (display)) {
			XEvent event;
			XNextEvent (display, &event);
			if (event.type == ButtonPress) press (event.xbutton.x);
			if (event.type == ButtonRelease) let_go ();
		}
	}
#endif
};
Rude& of (const clap_plugin_t* plugin) { return *static_cast<Rude*> (plugin->plugin_data); }

const clap_plugin_audio_ports_t audio_ports {
	[] (const clap_plugin_t* p, bool input) -> uint32_t { return of (p).keys && input ? 0 : of (p).keys || input ? 2 : 1; },
	[] (const clap_plugin_t*, uint32_t i, bool input, clap_audio_port_info_t* info) {
		*info = {};
		info->id = i;
		snprintf (info->name, sizeof info->name, "%s", i ? input ? "Side" : "Second" : "Main");
		info->flags = i ? 0 : CLAP_AUDIO_PORT_IS_MAIN;
		info->channel_count = 2;
		info->port_type = CLAP_PORT_STEREO;
		info->in_place_pair = CLAP_INVALID_ID;
		return true;
	}};
const clap_plugin_note_ports_t note_ports {
	[] (const clap_plugin_t*, bool input) -> uint32_t { return input; },
	[] (const clap_plugin_t*, uint32_t, bool, clap_note_port_info_t* info) {
		*info = {0, CLAP_NOTE_DIALECT_CLAP | CLAP_NOTE_DIALECT_MIDI, CLAP_NOTE_DIALECT_CLAP, "Notes"};
		return true;
	}};
const clap_plugin_latency_t latency {[] (const clap_plugin_t* p) -> uint32_t { of (p).on_main (); return of (p).late ? 64 : 0; }};

const clap_plugin_params_t params {
	[] (const clap_plugin_t*) -> uint32_t { return 5; },
	[] (const clap_plugin_t* p, uint32_t i, clap_param_info_t* info) {
		if (of (p).backwards) i = 4 - i;
		*info = {};
		constexpr clap_id ids[] {KNOB, MODE, LARGE, METER, NEXT};
		constexpr const char* names[] {"Knob", "Mode", "Knob", "Meter", "Next"};
		constexpr double most[] {2, 2, 1, 2, 1};
		info->id = ids[i];
		info->flags = i == 3 ? CLAP_PARAM_IS_READONLY : CLAP_PARAM_IS_AUTOMATABLE | (i == 1 ? CLAP_PARAM_IS_STEPPED : 0);
		strcpy (info->name, names[i]);
		strcpy (info->module, i == 2 ? "More" : "");
		info->max_value = most[i];
		info->default_value = i ? 0 : 1;
		return true;
	},
	[] (const clap_plugin_t* p, clap_id id, double* value) {
		of (p).on_main ();
		*value = id == KNOB ? of (p).knob : id == MODE ? of (p).mode : id == LARGE ? of (p).large : of (p).next;
		return true;
	},
	[] (const clap_plugin_t*, clap_id, double value, char* text, uint32_t size) { snprintf (text, size, "%.2f times", value); return true; },
	[] (const clap_plugin_t*, clap_id, const char*, double*) { return false; },
	[] (const clap_plugin_t* p, const clap_input_events_t* in, const clap_output_events_t* out) {
		if (of (p).active) of (p).on_audio (); else of (p).on_main ();
		for (uint32_t i = 0; i < in->size (in); i++) of (p).take (*in->get (in, i));
		of (p).tell (out);
	}};

const clap_plugin_state_t state {
	[] (const clap_plugin_t* p, const clap_ostream_t* to) {
		if (of (p).word == "save") abort ();
		int* volatile nowhere = nullptr;
		if (of (p).word == "fault") *nowhere = 1;
		while (of (p).word == "stall") std::this_thread::sleep_for (std::chrono::seconds (1));
		char text[100];
		int size = snprintf (text, sizeof text, "%.17g %.17g %.17g ", of (p).knob, of (p).mode, of (p).large);
		return to->write (to, text, size) == size;
	},
	[] (const clap_plugin_t* p, const clap_istream_t* from) {
		auto& it = of (p);
		it.on_main ();
		std::string text;
		char part[7];
		for (int64_t n; (n = from->read (from, part, sizeof part)) > 0;) text.append (part, n);
		char word[20] {};
		if (sscanf (text.c_str (), "%lf %lf %lf %19s", &it.knob, &it.mode, &it.large, word) < 3) return false;
		it.word = word;
		it.of_host<clap_host_state_t> (CLAP_EXT_STATE)->mark_dirty (it.host);
		if (it.word == "edit") it.host->request_callback (it.host);
		if (it.word == "turned") { it.backwards = true; it.host->request_restart (it.host); }
		if (it.word == "late") { it.late = true; it.host->request_restart (it.host); }
		return it.word != "refuse";
	}};

#ifdef __APPLE__
} // namespace
@interface RudeClapView : NSView
@property (nonatomic) Rude* owner;
@property (nonatomic) bool pressed;
@end
@implementation RudeClapView
- (void)drawRect:(NSRect)dirty {
	[NSColor.systemTealColor setFill];
	NSRectFill (NSMakeRect (0, 0, 420, 100));
	dispatch_async (dispatch_get_main_queue (), ^{
		if (!self.owner || self.pressed) return;
		self.pressed = true;
		self.owner->press (105);
		dispatch_after (dispatch_time (DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC), dispatch_get_main_queue (), ^{
			if (self.owner) self.owner->let_go ();
		});
	});
}
@end
namespace {
#endif

#ifdef _WIN32
LRESULT CALLBACK message (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
	auto* it = reinterpret_cast<Rude*> (GetWindowLongPtrW (hwnd, GWLP_USERDATA));
	if (it && kind == WM_LBUTTONDOWN) { SetCapture (hwnd); it->press (static_cast<short> (LOWORD (second))); return 0; }
	if (it && kind == WM_LBUTTONUP) { ReleaseCapture (); it->let_go (); return 0; }
	if (kind == WM_PAINT) {
		PAINTSTRUCT paint;
		HDC to = BeginPaint (hwnd, &paint);
		RECT bar {0, 100, 420, 200};
		HBRUSH brush = CreateSolidBrush (RGB (0x30, 0xb0, 0xc7));
		FillRect (to, &bar, brush);
		DeleteObject (brush);
		EndPaint (hwnd, &paint);
		return 0;
	}
	return DefWindowProcW (hwnd, kind, first, second);
}
const char* const WINDOW = CLAP_WINDOW_API_WIN32;
bool begin (Rude&) { return true; }
void end (Rude& it) { DestroyWindow (it.inside); it.inside = nullptr; }
bool attach (Rude& it, const clap_window_t* parent) {
	WNDCLASSW kind {};
	kind.lpfnWndProc = message;
	kind.lpszClassName = L"RudeClap";
	kind.hbrBackground = static_cast<HBRUSH> (GetStockObject (WHITE_BRUSH));
	RegisterClassW (&kind);
	it.inside = CreateWindowW (L"RudeClap", L"", WS_CHILD | WS_VISIBLE, 0, 0, 420, 200, static_cast<HWND> (parent->win32), nullptr, nullptr, nullptr);
	SetWindowLongPtrW (it.inside, GWLP_USERDATA, reinterpret_cast<LONG_PTR> (&it));
	return it.inside != nullptr;
}
#elif defined(__APPLE__)
const char* const WINDOW = CLAP_WINDOW_API_COCOA;
bool begin (Rude&) { return true; }
void end (Rude& it) {
	((RudeClapView*) it.inside).owner = nullptr;
	[it.inside removeFromSuperview];
	it.inside = nil;
}
bool attach (Rude& it, const clap_window_t* parent) {
	auto* view = [[RudeClapView alloc] initWithFrame:NSMakeRect (0, 0, 420, 200)];
	view.owner = &it;
	it.inside = view;
	[(__bridge NSView*) parent->cocoa addSubview:view];
	return true;
}
#else
const char* const WINDOW = CLAP_WINDOW_API_X11;
const clap_plugin_timer_support_t timers {[] (const clap_plugin_t* p, clap_id) {
	auto& it = of (p);
	it.on_main ();
	it.ticks++;
	it.read ();
	if (it.ticks > 3) return;
	auto pen = DefaultGC (it.display, DefaultScreen (it.display));
	XSetForeground (it.display, pen, 0x30b0c7);
	XFillRectangle (it.display, it.inside, pen, 0, 100, 420, 100);
	XFlush (it.display);
}};
const clap_plugin_posix_fd_support_t descriptors {[] (const clap_plugin_t* p, int, clap_posix_fd_flags_t) { of (p).on_main (); of (p).read (); }};
bool begin (Rude& it) { return (it.display = XOpenDisplay (nullptr)) != nullptr; }
void end (Rude& it) {
	it.of_host<clap_host_timer_support_t> (CLAP_EXT_TIMER_SUPPORT)->unregister_timer (it.host, it.timer);
	it.of_host<clap_host_posix_fd_support_t> (CLAP_EXT_POSIX_FD_SUPPORT)->unregister_fd (it.host, ConnectionNumber (it.display));
	XCloseDisplay (it.display);
	it.display = nullptr;
}
bool attach (Rude& it, const clap_window_t* parent) {
	it.inside = XCreateSimpleWindow (it.display, parent->x11, 0, 0, 420, 200, 0, 0, 0xffffff);
	XSelectInput (it.display, it.inside, ExposureMask | ButtonPressMask | ButtonReleaseMask);
	XMapWindow (it.display, it.inside);
	XFlush (it.display);
	return it.of_host<clap_host_timer_support_t> (CLAP_EXT_TIMER_SUPPORT)->register_timer (it.host, 30, &it.timer) &&
		it.of_host<clap_host_posix_fd_support_t> (CLAP_EXT_POSIX_FD_SUPPORT)->register_fd (it.host, ConnectionNumber (it.display), CLAP_POSIX_FD_READ);
}
#endif

const clap_plugin_gui_t gui {
	[] (const clap_plugin_t*, const char* api, bool floating) { return !strcmp (api, WINDOW) && !floating; },
	[] (const clap_plugin_t*, const char**, bool*) { return false; },
	[] (const clap_plugin_t* p, const char*, bool) { return begin (of (p)); },
	[] (const clap_plugin_t* p) { end (of (p)); },
	[] (const clap_plugin_t*, double) { return false; },
	[] (const clap_plugin_t*, uint32_t* width, uint32_t* height) { *width = 420; *height = 200; return true; },
	[] (const clap_plugin_t*) { return false; },
	[] (const clap_plugin_t*, clap_gui_resize_hints_t*) { return false; },
	[] (const clap_plugin_t*, uint32_t*, uint32_t*) { return false; },
	[] (const clap_plugin_t*, uint32_t, uint32_t) { return false; },
	[] (const clap_plugin_t* p, const clap_window_t* parent) { return attach (of (p), parent); },
	[] (const clap_plugin_t*, const clap_window_t*) { return false; },
	[] (const clap_plugin_t*, const char*) {},
	[] (const clap_plugin_t*) { return true; },
	[] (const clap_plugin_t*) { return true; }};

clap_process_status process (const clap_plugin_t* p, const clap_process_t* work) {
	auto& it = of (p);
	it.on_audio ();
	if (it.word == "crash") abort ();
	while (it.word == "hang") std::this_thread::sleep_for (std::chrono::seconds (1));
	uint32_t next = 0, events = work->in_events->size (work->in_events);
	auto* place = work->transport;
	for (uint32_t i = 0; i < work->frames_count; i++) {
		for (; next < events && work->in_events->get (work->in_events, next)->time <= i; next++) it.take (*work->in_events->get (work->in_events, next));
		for (int c = 0; c < 2; c++) {
			if (it.keys) {
				auto level = it.level * it.bend * 2 + it.modulation;
				for (uint32_t port = 0; port < 2; port++) work->audio_outputs[port].data32[c][i] = static_cast<float> (level / (port + 1));
				continue;
			}
			double x = work->audio_inputs[0].data32[c][i] * it.knob;
			if (it.mode == 1) x -= work->audio_inputs[1].data32[c][i];
			if (it.mode == 2) x = c ? (place->song_pos_beats - place->bar_start) / static_cast<double> (CLAP_BEATTIME_FACTOR) / 100 : place->tempo / 1000;
			work->audio_outputs[0].data32[c][i] = static_cast<float> (x);
		}
	}
	it.tell (work->out_events);
	return CLAP_PROCESS_CONTINUE;
}

const void* extension (const clap_plugin_t* p, const char* id) {
	if (!strcmp (id, CLAP_EXT_NOTE_PORTS)) return of (p).keys ? &note_ports : nullptr;
	const std::pair<const char*, const void*> all[] {{CLAP_EXT_AUDIO_PORTS, &audio_ports}, {CLAP_EXT_LATENCY, &latency}, {CLAP_EXT_PARAMS, &params},
#if !defined(_WIN32) && !defined(__APPLE__)
		{CLAP_EXT_TIMER_SUPPORT, &timers}, {CLAP_EXT_POSIX_FD_SUPPORT, &descriptors},
#endif
		{CLAP_EXT_STATE, &state}, {CLAP_EXT_GUI, &gui}};
	for (auto& one : all) if (!strcmp (id, one.first)) return one.second;
	return nullptr;
}

const clap_plugin_factory_t factory {
	[] (const clap_plugin_factory_t*) -> uint32_t { return 3; },
	[] (const clap_plugin_factory_t*, uint32_t i) { return about + i; },
	[] (const clap_plugin_factory_t*, const clap_host_t* host, const char* id) -> const clap_plugin_t* {
		auto* made = new Rude;
		made->host = host;
		made->keys = !strcmp (id, about[1].id);
		made->plugin = {about + made->keys, made,
			[] (const clap_plugin_t*) { return true; },
			[] (const clap_plugin_t* p) { delete &of (p); },
			[] (const clap_plugin_t* p, double, uint32_t, uint32_t) { of (p).on_main (); return of (p).active = true; },
			[] (const clap_plugin_t* p) { of (p).on_main (); of (p).active = false; },
			[] (const clap_plugin_t* p) { of (p).on_audio (); return true; },
			[] (const clap_plugin_t* p) { of (p).on_audio (); },
			[] (const clap_plugin_t* p) { of (p).on_audio (); of (p).level = 0; std::fill_n (of (p).down, 128, 0.0); },
			process, extension,
			[] (const clap_plugin_t* p) { of (p).on_main (); of (p).knob = 0.5; of (p).turned = true; of (p).of_host<clap_host_params_t> (CLAP_EXT_PARAMS)->request_flush (of (p).host); }};
		return &made->plugin;
	}};

} // namespace

extern "C" CLAP_EXPORT const clap_plugin_entry_t clap_entry {CLAP_VERSION,
	[] (const char* path) { if (strstr (path, "Crash.clap")) abort (); return true; },
	[] {},
	[] (const char* id) -> const void* { return strcmp (id, CLAP_PLUGIN_FACTORY_ID) ? nullptr : &factory; }};
