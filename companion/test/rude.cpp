// A plugin for testing the companion. Its knob, at half, multiplies the sound, and it has 2,000 settings. It misbehaves when its settings hold one of these words:
// "crash" and "hang" at the next audio, "edit" at once, and "touch" a little later, until its settings are something else.
// "hang10", "silent" and "nan" affect the next audio. "load", "window" and "save" crash on reading settings,
// on the window thread a moment later, or on writing settings. "fault" and "stall" are a wrong address and no end on writing them. "load10" takes ten seconds to read them.
// With "meters", it says something new with every piece of audio, takes long to show that, turns its third setting every 30 ms,
// and its fourth goes up when the host switches it off.
// With "shared", its knob is heard as soon as the host moves it in the window. A second one is an instrument that plays a steady level for its keys,
// a third has a second input, a fourth says where the song is, a fifth tells its controls how loud it is, and a sixth is
// an instrument with eight outputs.
#ifdef _WIN32
#include <windows.h>
#else
#ifdef __APPLE__
#import <Cocoa/Cocoa.h>
#endif
#include <unistd.h>
#endif
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <cstdlib>
#include <limits>
#include <string>
#include <thread>
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "public.sdk/source/common/pluginview.h"
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"
#if !defined(_WIN32) && !defined(__APPLE__)
#include "pluginterfaces/base/funknownimpl.h"
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <X11/keysym.h>
#endif

using namespace Steinberg;
using namespace Steinberg::Vst;

/** Does something on the main thread a little later. */
static void soon (void (*work) ()) {
#ifdef _WIN32
	static void (*waiting) ();
	waiting = work;
	SetTimer (nullptr, 0, 300, [] (HWND, UINT, UINT_PTR timer, DWORD) { KillTimer (nullptr, timer); waiting (); });
#elif defined(__APPLE__)
	dispatch_after_f (dispatch_time (DISPATCH_TIME_NOW, 300 * NSEC_PER_MSEC), dispatch_get_main_queue (), reinterpret_cast<void*> (work), [] (void* work) { reinterpret_cast<void (*) ()> (work) (); });
#else
	// Not the main thread, but plugins on Linux do this too.
	std::thread ([work] { std::this_thread::sleep_for (std::chrono::milliseconds (300)); work (); }).detach ();
#endif
}
#if !defined(_WIN32) && !defined(__APPLE__)
static bool (*repeated) ();
#endif
/** Does something on the main thread every 30 ms, until it says false. */
static void often (bool (*work) ()) {
#ifdef _WIN32
	static bool (*repeated) ();
	repeated = work;
	SetTimer (nullptr, 0, 30, [] (HWND, UINT, UINT_PTR timer, DWORD) { if (!repeated ()) KillTimer (nullptr, timer); });
#elif defined(__APPLE__)
	CFRunLoopTimerContext with {0, reinterpret_cast<void*> (work), nullptr, nullptr, nullptr};
	auto timer = CFRunLoopTimerCreate (nullptr, CFAbsoluteTimeGetCurrent () + 0.03, 0.03, 0, 0, [] (CFRunLoopTimerRef timer, void* work) {
		if (!reinterpret_cast<bool (*) ()> (work) ()) CFRunLoopTimerInvalidate (timer);
	}, &with);
	CFRunLoopAddTimer (CFRunLoopGetMain (), timer, kCFRunLoopCommonModes);
	CFRelease (timer);
#else
	// Only the window has timers here, from the loop of the host.
	repeated = work;
#endif
}
static void sleep_for_ever () {
#ifdef _WIN32
	Sleep (INFINITE);
#else
	for (;;) pause ();
#endif
}

#ifdef _WIN32
/** Dragging across it turns the knob from 0 to 1. It says where the knob is. */
struct Window : CPluginView {
	HWND inside {nullptr};
	SingleComponentEffect& of;
	WNDPROC plain {nullptr};
	explicit Window (SingleComponentEffect& of) : of (of) { rect = ViewRect (0, 0, 420, 240); }
	static LRESULT CALLBACK message (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
		auto* self = reinterpret_cast<Window*> (GetWindowLongPtrW (hwnd, GWLP_USERDATA));
		auto turn = [&] {
			auto value = std::clamp (static_cast<short> (LOWORD (second)) / 420.0, 0.0, 1.0);
			self->of.setParamNormalized (1, value);
			self->of.performEdit (1, value);
		};
		switch (kind) {
			case WM_NCHITTEST: return HTCLIENT;
			case WM_LBUTTONDOWN: SetCapture (hwnd); self->of.beginEdit (1); turn (); return 0;
			case WM_MOUSEMOVE: if (GetCapture () == hwnd) turn (); return 0;
			case WM_LBUTTONUP: if (GetCapture () == hwnd) { ReleaseCapture (); self->of.endEdit (1); } return 0;
			case WM_TIMER: SetWindowTextW (hwnd, (L"Knob " + std::to_wstring (self->of.getParamNormalized (1))).c_str ()); return 0;
		}
		return CallWindowProcW (self->plain, hwnd, kind, first, second);
	}
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) override { return strcmp (type, kPlatformTypeHWND) ? kResultFalse : kResultTrue; }
	tresult PLUGIN_API attached (void* parent, FIDString) override {
		inside = CreateWindowW (L"STATIC", L"Rude", WS_CHILD | WS_VISIBLE, 0, 0, 420, 240, static_cast<HWND> (parent), nullptr, nullptr, nullptr);
		SetWindowLongPtrW (inside, GWLP_USERDATA, reinterpret_cast<LONG_PTR> (this));
		plain = reinterpret_cast<WNDPROC> (SetWindowLongPtrW (inside, GWLP_WNDPROC, reinterpret_cast<LONG_PTR> (message)));
		SetTimer (inside, 1, 30, nullptr);
		return inside ? kResultOk : kResultFalse;
	}
	tresult PLUGIN_API removed () override { DestroyWindow (inside); return kResultOk; }
};
#elif defined(__APPLE__)
/** The same on a Mac. It can also be resized, in steps of 20 points. */
@interface RudeView : NSView
@property (nonatomic) SingleComponentEffect* of;
@end
@implementation RudeView
- (void)turn:(NSEvent*)event {
	auto value = std::clamp ([self convertPoint:event.locationInWindow fromView:nil].x / self.bounds.size.width, 0.0, 1.0);
	self.of->setParamNormalized (1, value);
	self.of->performEdit (1, value);
	self.needsDisplay = YES;
}
- (void)mouseDown:(NSEvent*)event { self.of->beginEdit (1); [self turn:event]; }
- (void)mouseDragged:(NSEvent*)event { [self turn:event]; }
- (void)mouseUp:(NSEvent*)event { (void) event; self.of->endEdit (1); }
- (void)look:(NSTimer*)timer { (void) timer; self.needsDisplay = YES; }
- (void)drawRect:(NSRect)part {
	(void) part;
	auto value = self.of->getParamNormalized (1);
	auto size = self.bounds.size;
	[NSColor.whiteColor setFill];
	NSRectFill (self.bounds);
	[NSColor.systemTealColor setFill];
	NSRectFill (NSMakeRect (0, 0, size.width * value, size.height / 2));
	[[NSString stringWithFormat:@"Knob %.3f", value] drawAtPoint:NSMakePoint (16, size.height - 40) withAttributes:@{NSFontAttributeName: [NSFont systemFontOfSize:20], NSForegroundColorAttributeName: NSColor.blackColor}];
}
@end
struct Window : CPluginView {
	SingleComponentEffect& of;
	RudeView* inside {nil};
	NSTimer* timer {nil};
	explicit Window (SingleComponentEffect& of) : of (of) { rect = ViewRect (0, 0, 420, 240); }
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) override { return strcmp (type, kPlatformTypeNSView) ? kResultFalse : kResultTrue; }
	tresult PLUGIN_API attached (void* parent, FIDString) override {
		inside = [[RudeView alloc] initWithFrame:NSMakeRect (0, 0, rect.getWidth (), rect.getHeight ())];
		inside.of = &of;
		[(__bridge NSView*) parent addSubview:inside];
		timer = [NSTimer scheduledTimerWithTimeInterval:0.03 target:inside selector:@selector (look:) userInfo:nil repeats:YES];
		return kResultOk;
	}
	tresult PLUGIN_API removed () override {
		[timer invalidate];
		[inside removeFromSuperview];
		return kResultOk;
	}
	tresult PLUGIN_API canResize () override { return kResultTrue; }
	tresult PLUGIN_API checkSizeConstraint (ViewRect* size) override {
		size->right = size->left + std::max<int32> (300, size->getWidth () / 20 * 20);
		size->bottom = size->top + std::max<int32> (200, size->getHeight () / 20 * 20);
		return kResultTrue;
	}
	tresult PLUGIN_API onSize (ViewRect* size) override {
		inside.frame = NSMakeRect (0, 0, size->getWidth (), size->getHeight ());
		return CPluginView::onSize (size);
	}
};
#else
/** The same on Linux, with its own connection to the screen as real plugins have, and in steps of 20 points as on a Mac. A right click
 * asks for 600 x 300, the keys 0 to 9 turn the knob, and once its last setting is at 1, the window hangs. It treats the loop
 * of the host badly: it asks for a size while it is made, takes a timer away while that is called, closes a descriptor without a word, and makes a mistake in Xlib. */
struct RudeWindow : CPluginView {
	template <typename Handler> struct Heard : U::ImplementsNonDestroyable<U::Directly<Handler>> {
		RudeWindow& by;
		explicit Heard (RudeWindow& by) : by (by) {}
	};
	struct Events : Heard<Linux::IEventHandler> {
		using Heard::Heard;
		void PLUGIN_API onFDIsSet (Linux::FileDescriptor) override { by.read (); }
	} events {*this}, lost {*this};
	struct Ticks : Heard<Linux::ITimerHandler> {
		using Heard::Heard;
		void PLUGIN_API onTimer () override { by.tick (); }
	} ticks {*this};
	struct Start : Heard<Linux::ITimerHandler> {
		using Heard::Heard;
		void PLUGIN_API onTimer () override { auto loop = by.loop; loop->unregisterTimer (this); loop->registerTimer (&by.ticks, 30); }
	} start {*this};

	SingleComponentEffect& of;
	FUnknownPtr<Linux::IRunLoop> loop;
	Display* display {nullptr};
	::Window inside {0};
	double drawn {-1};
	explicit RudeWindow (SingleComponentEffect& of) : of (of) { rect = ViewRect (0, 0, 420, 240); }
	void turn (double value) {
		value = std::clamp (value, 0.0, 1.0);
		of.setParamNormalized (1, value);
		of.performEdit (1, value);
	}
	void read () {
		while (XPending (display)) {
			XEvent event;
			XNextEvent (display, &event);
			auto across = [&] { return event.xbutton.x / static_cast<double> (rect.getWidth ()); };
			if (event.type == ButtonPress && event.xbutton.button == 1) { of.beginEdit (1); turn (across ()); }
			if (event.type == MotionNotify) turn (across ());
			if (event.type == ButtonRelease && event.xbutton.button == 1) of.endEdit (1);
			if (event.type == ButtonPress && event.xbutton.button == 3) { ViewRect size (0, 0, 600, 300); plugFrame->resizeView (this, &size); }
			if (event.type == KeyPress) {
				auto key = XLookupKeysym (&event.xkey, 0);
				if (key >= XK_0 && key <= XK_9) { of.beginEdit (1); turn ((key - XK_0) / 10.0); of.endEdit (1); }
			}
			if (event.type == Expose) drawn = -1;
		}
	}
	void tick () {
		if (of.getParamNormalized (2000) == 1) sleep_for_ever ();
		if (repeated && !repeated ()) repeated = nullptr;
		// Some events are already here after other calls, so the descriptor says nothing about them.
		read ();
		auto value = of.getParamNormalized (1);
		if (value == drawn) return;
		drawn = value;
		auto text = "Knob " + std::to_string (value);
		auto pen = DefaultGC (display, DefaultScreen (display));
		XClearWindow (display, inside);
		XSetForeground (display, pen, 0x30b0c7);
		XFillRectangle (display, inside, pen, 0, rect.getHeight () / 2, static_cast<unsigned> (rect.getWidth () * value), rect.getHeight () / 2);
		XSetForeground (display, pen, 0);
		XDrawString (display, inside, pen, 16, 40, text.c_str (), static_cast<int> (text.size ()));
		XFlush (display);
	}
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) override { return strcmp (type, kPlatformTypeX11EmbedWindowID) ? kResultFalse : kResultTrue; }
	tresult PLUGIN_API attached (void* parent, FIDString) override {
		loop = plugFrame.get ();
		display = XOpenDisplay (nullptr);
		// Some toolkits ask the host itself for the loop.
		if (!loop || !FUnknownPtr<Linux::IRunLoop> (of.getHostContext ()) || !display) return kResultFalse;
		inside = XCreateSimpleWindow (display, reinterpret_cast<::Window> (parent), 0, 0, rect.getWidth (), rect.getHeight (), 0, 0, 0xffffff);
		XSelectInput (display, inside, ExposureMask | ButtonPressMask | ButtonReleaseMask | Button1MotionMask | KeyPressMask);
		XMapWindow (display, inside);
		// There is no such window.
		XClearWindow (display, 1);
		XFlush (display);
		loop->registerEventHandler (&events, ConnectionNumber (display));
		loop->registerTimer (&start, 30);
		int gone[2];
		if (!pipe (gone)) {
			loop->registerEventHandler (&lost, gone[0]);
			close (gone[0]);
			close (gone[1]);
		}
		ViewRect size (0, 0, 440, 240);
		plugFrame->resizeView (this, &size);
		return kResultOk;
	}
	tresult PLUGIN_API removed () override {
		loop->unregisterTimer (&start);
		loop->unregisterTimer (&ticks);
		loop->unregisterEventHandler (&events);
		XCloseDisplay (display);
		return kResultOk;
	}
	tresult PLUGIN_API canResize () override { return kResultTrue; }
	tresult PLUGIN_API checkSizeConstraint (ViewRect* size) override {
		size->right = size->left + std::max<int32> (300, size->getWidth () / 20 * 20);
		size->bottom = size->top + std::max<int32> (200, size->getHeight () / 20 * 20);
		return kResultTrue;
	}
	tresult PLUGIN_API onSize (ViewRect* size) override {
		if (inside) XResizeWindow (display, inside, size->getWidth (), size->getHeight ());
		drawn = -1;
		return CPluginView::onSize (size);
	}
};
#endif

/** A setting that runs straight between the points the host sends, as VST3 asks. */
class Course {
public:
	Course (int32 id, ParamValue value) : id (id), value (value) {}
	/** Before the samples of a block. */
	void begin (ProcessData& data) {
		queue = nullptr;
		next = before = 0;
		at = -1;
		start = goal = value;
		for (int32 i = 0; data.inputParameterChanges && i < data.inputParameterChanges->getParameterCount (); i++) {
			auto* one = data.inputParameterChanges->getParameterData (i);
			if (one && static_cast<int32> (one->getParameterId ()) == id) queue = one;
		}
		int32 last;
		if (queue && !data.numSamples && queue->getPointCount ()) queue->getPoint (queue->getPointCount () - 1, last, value);
	}
	/** For every sample in turn. */
	ParamValue step (int32 i) {
		while (queue && at < i && next < queue->getPointCount ()) {
			before = at < 0 ? 0 : at;
			start = goal;
			queue->getPoint (next++, at, goal);
		}
		return value = at <= i || at == before ? goal : start + (goal - start) * (i - before) / (at - before);
	}
	ParamValue value;

private:
	int32 id, next {0}, at {-1}, before {0};
	ParamValue start {0}, goal {0};
	IParamValueQueue* queue {nullptr};
};

class Rude : public SingleComponentEffect {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Rude); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		parameters.addParameter (STR16 ("Knob"), nullptr, 0, 0.5, ParameterInfo::kCanAutomate, 1);
		for (int32 i = 2; i <= 2000; i++) {
			auto name = u"More " + std::u16string (1, u'0' + i / 1000) + char16_t (u'0' + i / 100 % 10) + char16_t (u'0' + i / 10 % 10) + char16_t (u'0' + i % 10);
			parameters.addParameter (reinterpret_cast<const TChar*> (name.c_str ()), nullptr, 0, 0, ParameterInfo::kCanAutomate, i);
		}
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		if (!strcmp (word, "crash")) *static_cast<volatile int*> (nullptr) = 1;
		if (!strcmp (word, "hang")) sleep_for_ever ();
		if (!strcmp (word, "hang10")) std::this_thread::sleep_for (std::chrono::seconds (10));
		if (!strcmp (word, "meters") && data.outputParameterChanges) {
			int32 index;
			if (auto* queue = data.outputParameterChanges->addParameterData (2, index)) queue->addPoint (0, ++count % 100 / 100.0, index);
			componentHandler->restartComponent (kParamTitlesChanged);
		}
		knob.begin (data);
		for (int32 i = 0; i < data.numSamples; i++) {
			auto by = knob.step (i);
			if (!strcmp (word, "silent")) by = 0;
			if (!strcmp (word, "nan")) by = std::numeric_limits<double>::quiet_NaN ();
			for (int32 c = 0; c < 2; c++) data.outputs[0].channelBuffers32[c][i] = static_cast<float> (data.inputs[0].channelBuffers32[c][i] * by);
		}
		return kResultOk;
	}
	tresult PLUGIN_API setParamNormalized (ParamID id, ParamValue value) override {
		if (id == 1 && !strcmp (word, "shared")) knob.value = value;
		if (id == 2 && !strcmp (word, "meters")) {
			SingleComponentEffect::setParamNormalized (5, ++shown / 1000.0);
			std::this_thread::sleep_for (std::chrono::milliseconds (8));
		}
		return SingleComponentEffect::setParamNormalized (id, value);
	}
	tresult PLUGIN_API setActive (TBool on) override {
		if (!on && !strcmp (word, "meters")) SingleComponentEffect::setParamNormalized (4, 1);
		return SingleComponentEffect::setActive (on);
	}
	tresult PLUGIN_API setState (IBStream* from) override {
		memset (word, 0, sizeof word);
		from->read (word, sizeof word - 1, nullptr);
		if (!strcmp (word, "load")) std::abort ();
		if (!strcmp (word, "load10")) std::this_thread::sleep_for (std::chrono::seconds (10));
		if (!strcmp (word, "window")) soon ([] { std::abort (); });
		knob.value = 0.5;
		if (!strcmp (word, "edit")) { beginEdit (1); performEdit (1, 0.7); endEdit (1); }
		if (!strcmp (word, "meters")) {
			hand = this;
			often ([] {
				if (hand) hand->performEdit (3, ++hand->ticks % 100 / 100.0);
				return hand != nullptr;
			});
		} else if (!strcmp (word, "touch")) {
			hand = this;
			soon ([] {
				hand->beginEdit (1);
				hand->setParamNormalized (1, 0.9);
				hand->performEdit (1, 0.9);
			});
		} else if (hand == this) {
			hand = nullptr;
			endEdit (1);
		}
		return kResultOk;
	}
	tresult PLUGIN_API getState (IBStream* to) override {
		if (!strcmp (word, "save")) std::abort ();
		if (!strcmp (word, "fault")) *static_cast<volatile int*> (nullptr) = 1;
		if (!strcmp (word, "stall")) sleep_for_ever ();
		return to->write (word, sizeof word, nullptr);
	}
	IPlugView* PLUGIN_API createView (FIDString) override {
#if defined(_WIN32) || defined(__APPLE__)
		return new Window (*this);
#else
		return new RudeWindow (*this);
#endif
	}

private:
	char word[8] {"polite"};
	int count {0}, ticks {0}, shown {0};
	static inline Rude* hand {nullptr};
	Course knob {1, 0.5};
};

/** Every key held adds its number / 128 times its loudness, so a test can tell on which frame each begins and ends. The bend
 * wheel multiplies that, by 1 in its middle and by 2 at its top, and the modulation wheel adds its value, and the pressure of the keyboard takes its value away. */
class Keys : public SingleComponentEffect, public IMidiMapping {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Keys); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addEventInput (STR16 ("Keys"), 1);
		parameters.addParameter (STR16 ("Bend"), nullptr, 0, 0.5, ParameterInfo::kIsHidden, 7);
		parameters.addParameter (STR16 ("Modulation"), nullptr, 0, 0, ParameterInfo::kIsHidden, 8);
		parameters.addParameter (STR16 ("Pressure"), nullptr, 0, 0, ParameterInfo::kIsHidden, 9);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		return result;
	}
	tresult PLUGIN_API getMidiControllerAssignment (int32 bus, int16 channel, CtrlNumber number, ParamID& id) override {
		if (bus || channel || (number != kPitchBend && number != kCtrlModWheel && number != kAfterTouch)) return kResultFalse;
		id = number == kPitchBend ? 7 : number == kCtrlModWheel ? 8 : 9;
		return kResultTrue;
	}
	OBJ_METHODS (Keys, SingleComponentEffect)
	DEFINE_INTERFACES
		DEF_INTERFACE (IMidiMapping)
	END_DEFINE_INTERFACES (SingleComponentEffect)
	REFCOUNT_METHODS (SingleComponentEffect)
	tresult PLUGIN_API setActive (TBool on) override { memset (held, 0, sizeof held); return SingleComponentEffect::setActive (on); }
	tresult PLUGIN_API process (ProcessData& data) override {
		int32 next = 0, count = data.inputEvents ? data.inputEvents->getEventCount () : 0;
		bend.begin (data);
		modulation.begin (data);
		pressure.begin (data);
		for (int32 i = 0; i < data.numSamples; i++) {
			for (Event e; next < count && data.inputEvents->getEvent (next, e) == kResultOk && e.sampleOffset == i; next++) {
				if (e.type == Event::kNoteOnEvent) held[e.noteOn.pitch] = e.noteOn.velocity;
				if (e.type == Event::kNoteOffEvent) held[e.noteOff.pitch] = 0;
			}
			float level = 0;
			for (int key = 0; key < 128; key++) level += held[key] * key / 128;
			level = static_cast<float> (level * 2 * bend.step (i) + modulation.step (i) - pressure.step (i));
			for (int32 c = 0; c < 2; c++) data.outputs[0].channelBuffers32[c][i] = level;
		}
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream*) override { return kResultOk; }
	tresult PLUGIN_API getState (IBStream* to) override { char none = 0; return to->write (&none, 1, nullptr); }

private:
	float held[128] {};
	Course bend {7, 0.5}, modulation {8, 0}, pressure {9, 0};
};

/** The same with eight outputs, each as many times as loud as its number. */
class Drums : public Keys {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Drums); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = Keys::initialize (context);
		for (char16_t i = 2; i <= 8; i++) addAudioOutput (reinterpret_cast<const TChar*> ((u"Drum " + std::u16string (1, u'0' + i)).c_str ()), SpeakerArr::kStereo, kAux, 0);
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		tresult result = Keys::process (data);
		for (int32 bus = 1; bus < data.numOutputs; bus++) if (audioOutputs[bus]->isActive ()) for (int32 c = 0; c < 2; c++) for (int32 i = 0; i < data.numSamples; i++)
			data.outputs[bus].channelBuffers32[c][i] = data.outputs[0].channelBuffers32[c][i] * (bus + 1);
		return result;
	}
};

/** Takes away what comes in at its second input, and says -1 when that is off. The second input has one channel in "Mono". */
template <bool MONO> class Listener : public SingleComponentEffect {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Listener); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioInput (STR16 ("Side"), MONO ? SpeakerArr::kMono : SpeakerArr::kStereo, kAux, 0);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		return result;
	}
	tresult PLUGIN_API setBusArrangements (SpeakerArrangement* in, int32 ins, SpeakerArrangement* out, int32 outs) override {
		bool fits = ins == 2 && outs == 1 && in[0] == SpeakerArr::kStereo && in[1] == (MONO ? SpeakerArr::kMono : SpeakerArr::kStereo) && out[0] == SpeakerArr::kStereo;
		return fits ? kResultTrue : kResultFalse;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		bool on = audioInputs[1]->isActive ();
		for (int32 c = 0; c < 2; c++) for (int32 i = 0; i < data.numSamples; i++)
			data.outputs[0].channelBuffers32[c][i] = on ? data.inputs[0].channelBuffers32[c][i] - data.inputs[1].channelBuffers32[MONO ? 0 : c][i] : -1;
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream*) override { return kResultOk; }
	tresult PLUGIN_API getState (IBStream* to) override { char none = 0; return to->write (&none, 1, nullptr); }
};

/** Left is the tempo / 1000, right the beat within the bar / 100. */
class Clock : public SingleComponentEffect {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Clock); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		auto& song = *data.processContext;
		for (int32 i = 0; i < data.numSamples; i++) {
			data.outputs[0].channelBuffers32[0][i] = static_cast<float> (song.tempo / 1000);
			data.outputs[0].channelBuffers32[1][i] = static_cast<float> ((song.projectTimeMusic - song.barPositionMusic + i * song.tempo / 60 / song.sampleRate) / 100);
		}
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream*) override { return kResultOk; }
	tresult PLUGIN_API getState (IBStream* to) override { char none = 0; return to->write (&none, 1, nullptr); }
};

static DECLARE_UID (LEVELS, 0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B99)

/** One of two halves of a plugin, which the host connects. */
struct Half : SingleComponentEffect {
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		if (!FUnknownPrivate::iidEqual (iid, IConnectionPoint::iid)) return SingleComponentEffect::queryInterface (iid, object);
		*object = static_cast<IConnectionPoint*> (this);
		addRef ();
		return kResultOk;
	}
};

/** The controls of the next one. Its setting shows the last sample. */
class Levels : public Half {
public:
	static FUnknown* create (void*) { return static_cast<IEditController*> (new Levels); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		parameters.addParameter (STR16 ("Level"), nullptr, 0, 0, ParameterInfo::kCanAutomate, 1);
		return result;
	}
	tresult PLUGIN_API notify (IMessage* message) override {
		double level = 0;
		if (message->getAttributes ()->getFloat ("level", level) == kResultOk) setParamNormalized (1, level);
		return kResultOk;
	}
	tresult PLUGIN_API setComponentState (IBStream*) override { return kResultOk; }
};

/** Has its controls apart, and sends them messages from the thread of the sound, as some analysers do. */
class Teller : public Half {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Teller); }
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		if (!FUnknownPrivate::iidEqual (iid, IEditController::iid)) return Half::queryInterface (iid, object);
		*object = nullptr;
		return kNoInterface;
	}
	tresult PLUGIN_API getControllerClassId (TUID id) override { memcpy (id, LEVELS, sizeof (TUID)); return kResultTrue; }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		if (!data.numSamples) return kResultOk;
		for (int32 c = 0; c < 2; c++) memcpy (data.outputs[0].channelBuffers32[c], data.inputs[0].channelBuffers32[c], data.numSamples * sizeof (float));
		if (auto message = owned (allocateMessage ())) {
			message->setMessageID ("level");
			message->getAttributes ()->setFloat ("level", data.inputs[0].channelBuffers32[0][data.numSamples - 1]);
			sendMessage (message);
		}
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream*) override { return kResultOk; }
	tresult PLUGIN_API getState (IBStream* to) override { char none = 0; return to->write (&none, 1, nullptr); }
};

BEGIN_FACTORY_DEF ("Bloodline", "", "")
if (std::getenv ("BLOODLINE_TEST_SLOW_FACTORY")) std::this_thread::sleep_for (std::chrono::milliseconds (800));
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B93), PClassInfo::kManyInstances, kVstAudioEffectClass, "Rude", 0, "Fx", "1.0.0", kVstVersionString, Rude::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B94), PClassInfo::kManyInstances, kVstAudioEffectClass, "Keys", 0, "Instrument", "1.0.0", kVstVersionString, Keys::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B95), PClassInfo::kManyInstances, kVstAudioEffectClass, "Listener", 0, "Fx", "1.0.0", kVstVersionString, Listener<false>::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B96), PClassInfo::kManyInstances, kVstAudioEffectClass, "Mono Listener", 0, "Fx", "1.0.0", kVstVersionString, Listener<true>::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B97), PClassInfo::kManyInstances, kVstAudioEffectClass, "Clock", 0, "Fx", "1.0.0", kVstVersionString, Clock::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B98), PClassInfo::kManyInstances, kVstAudioEffectClass, "Teller", 0, "Fx", "1.0.0", kVstVersionString, Teller::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B99), PClassInfo::kManyInstances, kVstComponentControllerClass, "Levels", 0, "", "1.0.0", kVstVersionString, Levels::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B9A), PClassInfo::kManyInstances, kVstAudioEffectClass, "Drums", 0, "Instrument", "1.0.0", kVstVersionString, Drums::create)
END_FACTORY
