// A plugin for testing the companion. It halves the sound, and misbehaves when its settings hold one of these words:
// "crash" and "hang" at the next audio, "edit" at once.
#include <windows.h>
#include <cstring>
#include "pluginterfaces/base/ibstream.h"
#include "public.sdk/source/main/pluginfactory.h"
#include "public.sdk/source/common/pluginview.h"
#include "public.sdk/source/vst/vstsinglecomponenteffect.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

struct Window : CPluginView {
	HWND inside {nullptr};
	Window () { rect = ViewRect (0, 0, 420, 240); }
	tresult PLUGIN_API isPlatformTypeSupported (FIDString type) override { return strcmp (type, kPlatformTypeHWND) ? kResultFalse : kResultTrue; }
	tresult PLUGIN_API attached (void* parent, FIDString) override {
		inside = CreateWindowW (L"STATIC", L"Rude", WS_CHILD | WS_VISIBLE, 0, 0, 420, 240, static_cast<HWND> (parent), nullptr, nullptr, nullptr);
		return inside ? kResultOk : kResultFalse;
	}
	tresult PLUGIN_API removed () override { DestroyWindow (inside); return kResultOk; }
};

class Rude : public SingleComponentEffect {
public:
	static FUnknown* create (void*) { return static_cast<IAudioProcessor*> (new Rude); }
	tresult PLUGIN_API initialize (FUnknown* context) override {
		tresult result = SingleComponentEffect::initialize (context);
		addAudioInput (STR16 ("In"), SpeakerArr::kStereo);
		addAudioOutput (STR16 ("Out"), SpeakerArr::kStereo);
		parameters.addParameter (STR16 ("Knob"), nullptr, 0, 0.5, ParameterInfo::kCanAutomate, 1);
		return result;
	}
	tresult PLUGIN_API process (ProcessData& data) override {
		if (!strcmp (word, "crash")) *static_cast<volatile int*> (nullptr) = 1;
		if (!strcmp (word, "hang")) Sleep (INFINITE);
		for (int32 c = 0; data.numSamples && c < 2; c++)
			for (int32 i = 0; i < data.numSamples; i++) data.outputs[0].channelBuffers32[c][i] = data.inputs[0].channelBuffers32[c][i] / 2;
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream* from) override {
		memset (word, 0, sizeof word);
		from->read (word, sizeof word - 1, nullptr);
		if (!strcmp (word, "edit")) { beginEdit (1); performEdit (1, 0.7); endEdit (1); }
		return kResultOk;
	}
	tresult PLUGIN_API getState (IBStream* to) override { return to->write (word, sizeof word, nullptr); }
	IPlugView* PLUGIN_API createView (FIDString) override { return new Window; }

private:
	char word[8] {"polite"};
};

BEGIN_FACTORY_DEF ("Bloodline", "", "")
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B93), PClassInfo::kManyInstances, kVstAudioEffectClass, "Rude", 0, "Fx", "1.0.0", kVstVersionString, Rude::create)
END_FACTORY
