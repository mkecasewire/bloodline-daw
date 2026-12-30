// A plugin for testing the companion. Its knob, at half, multiplies the sound, and it has 2,000 settings. It misbehaves when its settings hold one of these words:
// "crash" and "hang" at the next audio, "edit" at once. A second one is an instrument that plays a steady level for its keys.
#include <windows.h>
#include <cstring>
#include <string>
#include "pluginterfaces/base/ibstream.h"
#include "pluginterfaces/vst/ivstevents.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstparameterchanges.h"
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
		if (!strcmp (word, "hang")) Sleep (INFINITE);
		knob.begin (data);
		for (int32 i = 0; i < data.numSamples; i++) {
			auto by = knob.step (i);
			for (int32 c = 0; c < 2; c++) data.outputs[0].channelBuffers32[c][i] = static_cast<float> (data.inputs[0].channelBuffers32[c][i] * by);
		}
		return kResultOk;
	}
	tresult PLUGIN_API setState (IBStream* from) override {
		memset (word, 0, sizeof word);
		from->read (word, sizeof word - 1, nullptr);
		knob.value = 0.5;
		if (!strcmp (word, "edit")) { beginEdit (1); performEdit (1, 0.7); endEdit (1); }
		return kResultOk;
	}
	tresult PLUGIN_API getState (IBStream* to) override { return to->write (word, sizeof word, nullptr); }
	IPlugView* PLUGIN_API createView (FIDString) override { return new Window; }

private:
	char word[8] {"polite"};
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

BEGIN_FACTORY_DEF ("Bloodline", "", "")
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B93), PClassInfo::kManyInstances, kVstAudioEffectClass, "Rude", 0, "Fx", "1.0.0", kVstVersionString, Rude::create)
DEF_CLASS2 (INLINE_UID (0x5A1D0C11, 0x3B7E4F02, 0x9C6A2D84, 0x71E05B94), PClassInfo::kManyInstances, kVstAudioEffectClass, "Keys", 0, "Instrument", "1.0.0", kVstVersionString, Keys::create)
END_FACTORY
