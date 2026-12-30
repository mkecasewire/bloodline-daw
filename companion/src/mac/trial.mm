// Finds out what is true for VST3 plugins on a Mac: opens one, plays ten seconds through it on a second thread, saves and
// loads its settings, and shows its window. The sound goes nowhere but into the numbers it prints.
// Usage: trial <path of a .vst3> [--window [--stay]]
// With --window the ten seconds take ten seconds, and the window is resized, hidden and shown meanwhile. With --stay it then
// stays open until it is closed by hand. The end is 0 if all went well, 1 if not, and a signal if the plugin crashed.
#import <Cocoa/Cocoa.h>
#include <fenv.h>
#include <pthread/qos.h>
#include <chrono>
#include <cmath>
#include <mutex>
#include <thread>
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "public.sdk/source/common/memorystream.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/plugprovider.h"
#include "public.sdk/source/vst/hosting/processdata.h"
#include "public.sdk/source/vst/utility/stringconvert.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace {

constexpr int BLOCK = 512, RATE = 48000, SECONDS = 10;

struct Host : HostApplication {
	tresult PLUGIN_API getName (String128 name) override {
		return StringConvert::convert (std::string ("Bloodline"), name) ? kResultOk : kInternalError;
	}
};

const char* yes (bool is) { return is ? "yes" : "no"; }

/** One plugin with its window. All but `play` is for the main thread. */
class Trial : public IComponentHandler, public IPlugFrame {
public:
	bool good {true};

	std::string open (const char* path);
	/** The second thread: ten seconds of sound, at the speed of a clock or as fast as it goes. */
	void play (bool by_the_clock);
	void settings ();
	bool show (id<NSWindowDelegate> delegate);
	void close ();

	NSWindow* window {nil};
	bool free {false}; // The plugin's window takes other sizes.
	/** The size that the plugin makes of a wanted one. */
	NSSize allowed (NSSize wanted);
	void resized ();
	void compare (const char* when);
	/** As if a hand had pulled the lower right corner. */
	void pull (CGFloat wider, CGFloat higher);

private:
	VST3::Hosting::Module::Ptr module;
	std::unique_ptr<PlugProvider> provider;
	IPtr<IComponent> component;
	IPtr<IEditController> controller;
	IPtr<IAudioProcessor> processor;
	IPtr<IPlugView> view;
	bool sizing {false}, keys {false};
	std::mutex audio;
	HostProcessData data;
	ParameterChanges in, out;
	EventList events_in, events_out;
	ProcessContext context {};

	void fit (int32 width, int32 height);
	void bad (const std::string& what) { good = false; printf ("BAD: %s\n", what.c_str ()); }

	tresult PLUGIN_API beginEdit (ParamID) override { return kResultOk; }
	tresult PLUGIN_API performEdit (ParamID, ParamValue) override { return kResultOk; }
	tresult PLUGIN_API endEdit (ParamID) override { return kResultOk; }
	tresult PLUGIN_API restartComponent (int32) override { return kResultOk; }
	tresult PLUGIN_API resizeView (IPlugView* shown, ViewRect* size) override {
		if (!size || shown != view) return kInvalidArgument;
		printf ("the plugin asks for %d x %d, on the main thread: %s\n", size->getWidth (), size->getHeight (), yes (NSThread.isMainThread));
		fit (size->getWidth (), size->getHeight ());
		return shown->onSize (size);
	}
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		if (FUnknownPrivate::iidEqual (iid, IComponentHandler::iid) || FUnknownPrivate::iidEqual (iid, FUnknown::iid)) *object = static_cast<IComponentHandler*> (this);
		else if (FUnknownPrivate::iidEqual (iid, IPlugFrame::iid)) *object = static_cast<IPlugFrame*> (this);
		else { *object = nullptr; return kNoInterface; }
		return kResultOk;
	}
	// It lives as long as the process.
	uint32 PLUGIN_API addRef () override { return 1000; }
	uint32 PLUGIN_API release () override { return 1000; }
};

std::string Trial::open (const char* path) {
	std::string why;
	module = VST3::Hosting::Module::create (path, why);
	if (!module) return "The file could not be opened: " + why;
	static Host host;
	PluginContextFactory::instance ().setPluginContext (&host);
	auto factory = module->getFactory ();
	factory.setHostContext (&host);
	VST3::Hosting::ClassInfo info;
	int found = 0;
	for (auto& c : factory.classInfos ()) if (c.category () == kVstAudioEffectClass && !found++) info = c;
	if (!found) return "The file holds no plugin";
	printf ("plugins in the file: %d, the first one is tried\n", found);

	provider.reset (new PlugProvider (factory, info, true));
	if (!provider->initialize ()) return "The plugin did not start";
	component = provider->getComponentPtr ();
	controller = provider->getControllerPtr ();
	processor = U::cast<IAudioProcessor> (component);
	if (!processor || !controller) return "The plugin has no audio or no controls";
	controller->setComponentHandler (this);

	SpeakerArrangement stereo = SpeakerArr::kStereo;
	int32 inputs = component->getBusCount (kAudio, kInput) ? 1 : 0;
	keys = component->getBusCount (kEvent, kInput) > 0;
	if ((!inputs && !keys) || !component->getBusCount (kAudio, kOutput)) return "The plugin is neither an effect nor an instrument";
	processor->setBusArrangements (&stereo, inputs, &stereo, 1);
	if (keys) component->activateBus (kEvent, kInput, 0, true);
	for (BusDirection way : {kInput, kOutput}) {
		if (way == kInput && !inputs) continue;
		BusInfo bus {};
		if (component->getBusInfo (kAudio, way, 0, bus) != kResultOk || bus.channelCount != 2) return "The plugin does not work in stereo";
		component->activateBus (kAudio, way, 0, true);
	}
	ProcessSetup setup {kRealtime, kSample32, BLOCK, RATE};
	if (processor->setupProcessing (setup) != kResultOk) return "The plugin refused the sample rate";
	if (component->setActive (true) != kResultOk) return "The plugin could not be switched on";
	processor->setProcessing (true);
	data.prepare (*component, BLOCK, kSample32);
	for (int32 bus = 0; bus < data.numInputs; bus++)
		for (int32 c = 0; c < data.inputs[bus].numChannels; c++) memset (data.inputs[bus].channelBuffers32[c], 0, BLOCK * sizeof (float));
	data.inputParameterChanges = &in;
	data.outputParameterChanges = &out;
	data.inputEvents = &events_in;
	data.outputEvents = &events_out;
	data.processContext = &context;
	data.numSamples = BLOCK;
	context.sampleRate = RATE;
	context.tempo = 120;
	context.timeSigNumerator = context.timeSigDenominator = 4;
	context.state = ProcessContext::kPlaying | ProcessContext::kTempoValid | ProcessContext::kTimeSigValid | ProcessContext::kProjectTimeMusicValid;
	printf ("kind: %s, settings: %d, delay: %u frames\n", inputs ? "effect" : "instrument", controller->getParameterCount (), processor->getLatencySamples ());
	return "";
}

void Trial::play (bool by_the_clock) {
	// Tails that fade towards nothing would otherwise become very slow to compute.
#if defined(__arm64__)
	fesetenv (FE_DFL_DISABLE_DENORMS_ENV);
#else
	fesetenv (FE_DFL_DISABLE_SSE_DENORMS_ENV);
#endif
	pthread_set_qos_class_self_np (QOS_CLASS_USER_INITIATED, 0);
	using Clock = std::chrono::steady_clock;
	auto begin = Clock::now ();
	Clock::duration busy {}, worst {};
	double peak = 0;
	size_t broken = 0;
	bool refused = false;
	int32 blocks = RATE * SECONDS / BLOCK;
	for (int32 b = 0; b < blocks && !refused; b++) {
		if (by_the_clock) std::this_thread::sleep_until (begin + std::chrono::microseconds (int64_t (b) * BLOCK * 1000000 / RATE));
		std::lock_guard<std::mutex> guard (audio);
		// A tone of 220 Hz, and for instruments a key that is held for the first half of every second.
		int64_t at = int64_t (b) * BLOCK;
		if (data.numInputs) for (int32 i = 0; i < BLOCK; i++) {
			auto value = static_cast<float> (std::sin (2 * M_PI * 220 * double (at + i) / RATE) / 4);
			for (int c = 0; c < 2; c++) data.inputs[0].channelBuffers32[c][i] = value;
		}
		events_in.clear ();
		events_out.clear ();
		in.clearQueue ();
		out.clearQueue ();
		for (int32 edge = 0; keys && edge < 2; edge++) {
			int64_t half = RATE / 2, next = (at + half - 1) / half * half;
			if (next >= at + BLOCK || (next / half) % 2 != edge) continue;
			Event e {};
			e.sampleOffset = static_cast<int32> (next - at);
			e.type = edge ? Event::kNoteOffEvent : Event::kNoteOnEvent;
			if (edge) e.noteOff = {0, 60, 0, -1, 0};
			else e.noteOn = {0, 60, 0, 0.8f, 0, -1};
			events_in.addEvent (e);
		}
		context.projectTimeSamples = at;
		context.projectTimeMusic = double (at) / RATE * 2;
		for (int32 bus = 0; bus < data.numInputs; bus++) data.inputs[bus].silenceFlags = 0;
		for (int32 bus = 0; bus < data.numOutputs; bus++) data.outputs[bus].silenceFlags = 0;
		auto start = Clock::now ();
		refused = processor->process (data) != kResultOk;
		auto took = Clock::now () - start;
		busy += took;
		worst = std::max (worst, took);
		for (int c = 0; c < 2; c++) for (int32 i = 0; i < BLOCK; i++) {
			double value = data.outputs[0].channelBuffers32[c][i];
			if (std::isfinite (value)) peak = std::max (peak, std::fabs (value)); else broken++;
		}
	}
	auto ms = [] (Clock::duration d) { return std::chrono::duration<double, std::milli> (d).count (); };
	printf ("sound: %d s, peak %.4f, samples that are not finite: %zu, computed in %.1f ms, the slowest %d frames in %.2f ms\n", SECONDS, peak, broken, ms (busy), BLOCK, ms (worst));
	if (refused) bad ("the plugin did not process the audio");
	if (broken) bad ("the sound is not finite");
	if (peak < 0.0001) bad ("the sound is silent");
}

void Trial::settings () {
	std::lock_guard<std::mutex> guard (audio);
	MemoryStream first, second;
	if (component->getState (&first) != kResultOk || !first.getSize ()) return bad ("the plugin did not give its settings");
	first.seek (0, IBStream::kIBSeekSet, nullptr);
	if (component->setState (&first) != kResultOk) return bad ("the plugin did not accept its own settings");
	first.seek (0, IBStream::kIBSeekSet, nullptr);
	controller->setComponentState (&first);
	if (component->getState (&second) != kResultOk) return bad ("the plugin gave its settings only once");
	bool same = first.getSize () == second.getSize () && !memcmp (first.getData (), second.getData (), static_cast<size_t> (first.getSize ()));
	printf ("settings: %lld bytes saved and loaded, the same when saved again: %s\n", static_cast<long long> (first.getSize ()), yes (same));
}

// ---- The window. A Mac counts in points on every screen, and so does the plugin.

void Trial::fit (int32 width, int32 height) {
	auto old = window.frame;
	auto now = [window frameRectForContentRect:NSMakeRect (0, 0, width, height)];
	// The upper left corner stays, though a Mac counts from the lower one.
	now.origin = NSMakePoint (old.origin.x, NSMaxY (old) - now.size.height);
	sizing = true;
	[window setFrame:now display:YES];
	sizing = false;
}

NSSize Trial::allowed (NSSize wanted) {
	auto inside = [window contentRectForFrameRect:NSMakeRect (0, 0, wanted.width, wanted.height)].size;
	ViewRect size (0, 0, static_cast<int32> (inside.width), static_cast<int32> (inside.height));
	if (view->checkSizeConstraint (&size) != kResultTrue) return wanted;
	return [window frameRectForContentRect:NSMakeRect (0, 0, size.getWidth (), size.getHeight ())].size;
}

void Trial::resized () {
	if (!view || sizing) return;
	auto inside = window.contentView.frame.size;
	ViewRect size (0, 0, static_cast<int32> (inside.width), static_cast<int32> (inside.height));
	view->onSize (&size);
}

/** Whether the plugin, the view it put into the window, and the window agree on the size. */
void Trial::compare (const char* when) {
	ViewRect size {};
	view->getSize (&size);
	auto inside = window.contentView.frame.size, drawn = window.contentView.subviews.firstObject.frame.size;
	printf ("window %s: %.0f x %.0f, the plugin says %d x %d, its view is %.0f x %.0f, pixels per point %.0f\n", when, inside.width, inside.height, size.getWidth (), size.getHeight (), drawn.width, drawn.height, window.backingScaleFactor);
	if (size.getWidth () != inside.width || size.getHeight () != inside.height) bad ("the window and the plugin have different sizes");
}

void Trial::pull (CGFloat wider, CGFloat higher) {
	auto frame = window.frame;
	auto size = [window.delegate windowWillResize:window toSize:NSMakeSize (frame.size.width + wider, frame.size.height + higher)];
	[window setFrame:NSMakeRect (frame.origin.x, NSMaxY (frame) - size.height, size.width, size.height) display:YES];
}

bool Trial::show (id<NSWindowDelegate> delegate) {
	view = owned (controller->createView (ViewType::kEditor));
	if (!view || view->isPlatformTypeSupported (kPlatformTypeNSView) != kResultTrue) { view = nullptr; return false; }
	free = view->canResize () == kResultTrue;
	auto style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable | (free ? NSWindowStyleMaskResizable : 0);
	window = [[NSWindow alloc] initWithContentRect:NSMakeRect (0, 0, 800, 600) styleMask:style backing:NSBackingStoreBuffered defer:NO];
	window.releasedWhenClosed = NO;
	window.title = @"Bloodline trial";
	[window center];
	view->setFrame (this);
	ViewRect size {};
	if (view->getSize (&size) == kResultOk) fit (size.getWidth (), size.getHeight ());
	if (view->attached ((__bridge void*) window.contentView, kPlatformTypeNSView) != kResultOk) {
		bad ("the plugin did not go into the window");
		view = nullptr;
		return false;
	}
	if (view->getSize (&size) == kResultOk) fit (size.getWidth (), size.getHeight ());
	window.delegate = delegate;
	[window orderFrontRegardless];
	printf ("window: can be resized: %s, wants a scale factor: %s\n", yes (free), yes (U::cast<IPlugViewContentScaleSupport> (view)));
	return true;
}

void Trial::close () {
	if (view) {
		view->removed ();
		view->setFrame (nullptr);
		view = nullptr;
	}
	window.delegate = nil;
	[window close];
	if (processor) processor->setProcessing (false);
	if (component) component->setActive (false);
	if (controller) controller->setComponentHandler (nullptr);
	data.unprepare ();
	processor = nullptr;
	component = nullptr;
	controller = nullptr;
	provider.reset ();
	module.reset ();
	printf ("closed\n");
}

Trial trial;

} // namespace

@interface Watcher : NSObject <NSWindowDelegate>
@end
@implementation Watcher
- (NSSize)windowWillResize:(NSWindow*)window toSize:(NSSize)wanted {
	return trial.allowed (wanted);
}
- (void)windowDidResize:(NSNotification*)note {
	trial.resized ();
}
- (void)windowDidChangeBackingProperties:(NSNotification*)note {
	printf ("window now has %.0f pixels per point\n", trial.window.backingScaleFactor);
}
- (BOOL)windowShouldClose:(NSWindow*)window {
	// As in the companion, the button only hides it.
	[window orderOut:nil];
	return NO;
}
@end

namespace {

void after (double seconds, void (^work) (void)) {
	dispatch_after (dispatch_time (DISPATCH_TIME_NOW, static_cast<int64_t> (seconds * NSEC_PER_SEC)), dispatch_get_main_queue (), work);
}

/** What a hand does to a window, one after the other while the sound plays. */
void handle_window () {
	after (1, ^{ trial.compare ("as opened"); });
	if (trial.free) {
		after (2, ^{ trial.pull (130, 90); });
		after (3, ^{ trial.compare ("after it was made larger"); trial.pull (-300, -240); });
		after (4, ^{ trial.compare ("after it was made smaller"); });
	}
	after (5, ^{ [trial.window performClose:nil]; });
	after (6, ^{ printf ("window hidden: %s\n", yes (!trial.window.visible)); [trial.window orderFrontRegardless]; });
	after (7, ^{ trial.compare ("shown again"); });
	after (8, ^{
		if (NSScreen.screens.count < 2) { printf ("window: there is no second screen\n"); return; }
		for (NSScreen* screen in NSScreen.screens) if (screen != trial.window.screen) {
			[trial.window setFrameOrigin:NSMakePoint (NSMidX (screen.visibleFrame) - trial.window.frame.size.width / 2, NSMidY (screen.visibleFrame) - trial.window.frame.size.height / 2)];
			break;
		}
	});
	after (9, ^{ trial.compare ("at the end"); });
}

void stop () {
	[NSApp stop:nil];
	// The loop looks whether to stop only after an event.
	[NSApp postEvent:[NSEvent otherEventWithType:NSEventTypeApplicationDefined location:NSZeroPoint modifierFlags:0 timestamp:0 windowNumber:0 context:nil subtype:0 data1:0 data2:0] atStart:YES];
}

void stop_when_closed () {
	if (!trial.window.visible) return stop ();
	after (0.2, ^{ stop_when_closed (); });
}

} // namespace

int main (int count, char** words) {
	setvbuf (stdout, nullptr, _IOLBF, 0);
	bool with_window = false, stay = false;
	const char* path = nullptr;
	for (int i = 1; i < count; i++) {
		if (!strcmp (words[i], "--window")) with_window = true;
		else if (!strcmp (words[i], "--stay")) stay = true;
		else path = words[i];
	}
	if (!path) { fprintf (stderr, "Usage: trial <path of a .vst3> [--window [--stay]]\n"); return 1; }
	@autoreleasepool {
		[NSApplication sharedApplication];
		// No icon in the Dock and no menus, but windows.
		[NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
		auto why = trial.open (path);
		if (!why.empty ()) { printf ("REFUSED: %s\n", why.c_str ()); return 1; }
		auto watcher = [Watcher new];
		if (with_window) {
			if (trial.show (watcher)) handle_window ();
			else { printf ("window: none\n"); stay = false; }
		}
		std::thread audio ([&] {
			trial.play (with_window);
			dispatch_sync (dispatch_get_main_queue (), ^{ trial.settings (); });
			dispatch_async (dispatch_get_main_queue (), ^{ if (stay) stop_when_closed (); else stop (); });
		});
		[NSApp run];
		audio.join ();
		trial.close ();
	}
	return trial.good ? 0 : 1;
}
