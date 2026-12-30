// Plugins for trying the trial, all from this file. MOOD says which one it is:
// "sized" halves the sound, and its window takes only steps of 20 points from 300 x 200 on and asks for 500 x 300 by itself after half a second;
// "fixed" has a window of one size, "bare" has none, and "keys" is an instrument. "crash" and "hang" do that at their first audio,
// "crash-loading" and "hang-loading" as soon as the file is loaded.
#import <Cocoa/Cocoa.h>
#include <algorithm>
#include <unistd.h>
#include <string>
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "public.sdk/source/common/pluginview.h"
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

static const std::string mood = MOOD;

static void misbehave (const std::string& when) {
	if (mood == "crash" + when) *static_cast<volatile int*> (nullptr) = 1;
	while (mood == "hang" + when) pause ();
}
static const bool loaded = (misbehave ("-loading"), true);

struct Window : CPluginView {
	NSView* inside {nil};
	NSTimer* timer {nil};
	const bool free = mood != "fixed";
	Window () { rect = ViewRect (0, 0, 400, 240); }
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) override { return strcmp (type, kPlatformTypeNSView) ? kResultFalse : kResultTrue; }
	tresult PLUGIN_API attached (void* parent, FIDString type) override {
		auto field = [NSTextField labelWithString:@"Trial"];
		field.drawsBackground = YES;
		field.backgroundColor = NSColor.systemTealColor;
		field.frame = NSMakeRect (0, 0, rect.getWidth (), rect.getHeight ());
		inside = field;
		[(__bridge NSView*) parent addSubview:inside];
		if (free) timer = [NSTimer scheduledTimerWithTimeInterval:0.5 repeats:NO block:^(NSTimer*) {
			ViewRect wanted (0, 0, 500, 300);
			if (plugFrame) plugFrame->resizeView (this, &wanted);
		}];
		return CPluginView::attached (parent, type);
	}
	tresult PLUGIN_API removed () override {
		[timer invalidate];
		[inside removeFromSuperview];
		return CPluginView::removed ();
	}
	tresult PLUGIN_API canResize () override { return free ? kResultTrue : kResultFalse; }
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

class TrialPlugin : public SingleComponentEffect {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new TrialPlugin); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		if (mood == "keys") addEventInput (STR16 ("Keys"), 1);
		else addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		parameters.addParameter (STR16 ("Knob"), nullptr, 0, 0.5, ParameterInfo::kCanAutomate, 1);
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		misbehave ("");
		int32 next = 0, count = data.inputEvents ? data.inputEvents->getEventCount () : 0;
		for (int32 i = 0; i < data.numSamples; i++) {
			for (Event e; next < count && data.inputEvents->getEvent (next, e) == kResultOk && e.sampleOffset == i; next++) {
				if (e.type == Event::kNoteOnEvent) level = e.noteOn.velocity;
				if (e.type == Event::kNoteOffEvent) level = 0;
			}
			for (int32 c = 0; c < 2; c++) data.outputs[0].channelBuffers32[c][i] = data.numInputs ? data.inputs[0].channelBuffers32[c][i] / 2 : level;
		}
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream* from) override { int32 kept = 0; return from->read (&kept, sizeof kept, nullptr); }
	tresult PLUGIN_API getState (IBStream* to) override { int32 kept = 7; return to->write (&kept, sizeof kept, nullptr); }
	IPlugView* PLUGIN_API createView (FIDString) override { return mood == "bare" ? nullptr : new Window; }

private:
	float level {0};
};

BEGIN_FACTORY_DEF ("Bloodline", "", "")
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05BA0), PClassInfo::kManyInstances, kVstAudioEffectClass, "Trial", 0, "Fx", "1.0.0", kVstVersionString, TrialPlugin::create)
END_FACTORY
