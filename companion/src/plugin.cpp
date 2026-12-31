// The process of one plugin. The main thread owns the plugin and its window, as VST3 asks; audio has its own thread.
#include "common.h"
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cctype>
#include <cmath>
#include <filesystem>
#include <functional>
#include <map>
#include <set>
#include <sstream>
#include <thread>
#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstmidicontrollers.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "public.sdk/source/common/memorystream.h"
#include "public.sdk/source/common/threadchecker.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/plugprovider.h"
#include "public.sdk/source/vst/hosting/processdata.h"
#include "public.sdk/source/vst/moduleinfo/moduleinfoparser.h"
#include "public.sdk/source/vst/utility/stringconvert.h"
#include "public.sdk/source/vst/utility/vst2persistence.h"

using namespace Steinberg;
using namespace Steinberg::Vst;

namespace {

constexpr int BLOCK = 512;
// Some plugins draw their analyser only when told such a value. Windows rounds this up to its next tick, each 15.6 ms.
constexpr int METERS_MS = 15;

struct Host : HostApplication {
	tresult PLUGIN_API getName (String128 name) override {
		return StringConvert::convert (std::string ("Bloodline"), name) ? kResultOk : kInternalError;
	}
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		// Some plugins ask here instead of asking the frame of their view.
		if ((*object = frame_interface (iid))) return kResultOk;
		return HostApplication::queryInterface (iid, object);
	}
};

std::string one_setting (const std::pair<const ParamID, ParamValue>& of) {
	char value[32];
	snprintf (value, sizeof value, "%.9g", of.second >= 0 && of.second <= 1 ? of.second : 0.0);
	return ",\"setting\":" + std::to_string (of.first) + ",\"value\":" + value;
}

/** The course of one setting through an audio message. */
struct Line {
	const Move* points;
	uint32_t count;
	ParamID setting;
	uint32_t next {0};
	double at (uint32_t frame);
};

/** Where the song is at a frame of an audio message. It goes on from there at this tempo until the next one. */
struct Place {
	uint32_t at;
	double tempo, beat, bar, beats_per_bar;
};

/** One plugin with its window. Members are used on the main thread unless they say otherwise. */
class Plugin : public IComponentHandler, public IComponentHandler2, public IPlugFrame {
public:
	Plugin (Pipe& pipe, uint32_t number) : pipe (pipe), number (number) {}

	std::string open (const std::string& path, const std::string& id, double rate);
	/** False if its file could not even be opened. */
	bool loaded () const { return module != nullptr; }
	std::string about ();
	void close ();
	/** Another thread: answers messages until the companion closes the pipe. */
	void serve ();

private:
	Pipe& pipe;
	const uint32_t number;
	VST3::Hosting::Module::Ptr module;
	VST3::Hosting::ClassInfo info;
	std::unique_ptr<PlugProvider> provider;
	IPtr<IComponent> component;
	IPtr<IEditController> controller;
	IPtr<IAudioProcessor> processor;
	IPtr<IPlugView> view;
	std::unique_ptr<PluginWindow> window;
	uint32_t latency {0};
	// Channels of the second input, 0 for none that can be used. The audio thread reads `listens` while it holds `audio`.
	int32 side {0};
	std::vector<std::string> outputs;
	bool listens {false};

	// The audio thread uses these while it holds `audio`.
	std::mutex audio;
	HostProcessData data;
	ParameterChanges in, out;
	EventList events_in, events_out;
	ProcessContext context {};

	std::mutex edits_lock;
	std::map<ParamID, ParamValue> edits, meters;
	uint32_t edit_count {0};
	// Whether the window will soon be told what is in `meters`.
	bool telling {false};
	int meters_ms {METERS_MS};
	// The knobs that the user holds in the window.
	std::set<ParamID> held;
	// The knobs that have moved in the window since the last audio. In some plugins that is heard, so their lanes speak again.
	std::set<ParamID> shown;
	// The main thread is showing a value in the window, which some plugins report as an edit.
	std::atomic<bool> showing {false};
	// The audio thread uses these while it holds `audio`: the settings that a lane may move, and where lanes have them.
	std::set<ParamID> movable;
	std::map<ParamID, ParamValue> led;
	// The plugin has moved its settings by itself, so its lanes speak again.
	std::atomic<bool> relead {false};
	// What `restartComponent` said since the main thread last looked.
	std::atomic<int32> restarts {0};
	// Which setting each MIDI controller moves, for plugins that have keys. The audio thread uses this too while it holds `audio`.
	std::map<uint32_t, ParamID> wheels;

	void process (Bytes& message);
	void find_wheels ();
	void lead (Line& line, uint32_t first, uint32_t last);
	bool switch_on (bool on);
	void request (const std::string& text);
	std::string load (const Head& head, Bytes& bytes);
	bool show ();
	void edited (const std::map<ParamID, ParamValue>& values);
	void hold (ParamID id, bool on);
	void follow (std::stringstream& words);
	std::string settings ();
	std::string texts (std::stringstream& words);
	void restart (int32 flags);
	void tell_window (const std::map<ParamID, ParamValue>& values);
	void tell_latency ();
	void listen (bool on);
	void send_event (const std::string& name, const std::string& more = "") {
		pipe.send ("{\"event\":\"" + name + "\",\"plugin\":" + std::to_string (number) + more + "}");
	}
	void fit ();
	/** Shows where lanes and the plugin itself have the settings. */
	void show_meters ();

	// The plugin tells the host. These may arrive on any thread if a plugin is careless.
	tresult PLUGIN_API beginEdit (ParamID id) override { hold (id, true); return kResultOk; }
	tresult PLUGIN_API performEdit (ParamID id, ParamValue value) override { if (!showing) edited ({{id, value}}); return kResultOk; }
	tresult PLUGIN_API endEdit (ParamID id) override { hold (id, false); return kResultOk; }
	tresult PLUGIN_API restartComponent (int32 flags) override {
		if (flags & kParamValuesChanged) { relead = true; edited ({}); }
		// Being switched off and on interrupts the sound, and a plugin may say every moment that a value has changed.
		flags &= kReloadComponent | kIoChanged | kLatencyChanged | kMidiCCAssignmentChanged;
		if (flags && !restarts.fetch_or (flags)) post_to_main ([this] { restart (restarts.exchange (0)); });
		return kResultOk;
	}
	tresult PLUGIN_API setDirty (TBool state) override { if (state) edited ({}); return kResultOk; }
	tresult PLUGIN_API requestOpenEditor (FIDString) override { return kNotImplemented; }
	tresult PLUGIN_API startGroupEdit () override { return kResultOk; }
	tresult PLUGIN_API finishGroupEdit () override { return kResultOk; }
	tresult PLUGIN_API resizeView (IPlugView* shown, ViewRect* size) override {
		if (!size || shown != view) return kInvalidArgument;
		if (window) window->resize (size->getWidth (), size->getHeight ());
		return shown->onSize (size);
	}
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		if (FUnknownPrivate::iidEqual (iid, IComponentHandler::iid) || FUnknownPrivate::iidEqual (iid, FUnknown::iid)) *object = static_cast<IComponentHandler*> (this);
		else if (FUnknownPrivate::iidEqual (iid, IComponentHandler2::iid)) *object = static_cast<IComponentHandler2*> (this);
		else if (FUnknownPrivate::iidEqual (iid, IPlugFrame::iid)) *object = static_cast<IPlugFrame*> (this);
		else *object = frame_interface (iid);
		return *object ? kResultOk : kNoInterface;
	}
	// It lives as long as the process.
	uint32 PLUGIN_API addRef () override { return 1000; }
	uint32 PLUGIN_API release () override { return 1000; }
};

/** Only the first line, and never where the file is, which pages do not learn. */
static std::string without_path (std::string why) {
	why = why.substr (0, why.find (" for path "));
	for (auto& c : why) if (static_cast<unsigned char> (c) < 32) c = ' ';
	return why.empty () ? "It could not be opened" : why;
}

std::string Plugin::open (const std::string& path, const std::string& id, double rate) {
	std::string why;
	module = VST3::Hosting::Module::create (path, why);
	if (!module) return without_path (why);
	static Host host;
	PluginContextFactory::instance ().setPluginContext (&host);
	auto factory = module->getFactory ();
	factory.setHostContext (&host);
	bool found = false;
	for (auto& c : factory.classInfos ())
		if (c.category () == kVstAudioEffectClass && c.ID ().toString () == id) { info = c; found = true; }
	if (!found) return "The file no longer holds this plugin. Look for plugins again";

	provider.reset (new PlugProvider (factory, info, true));
	if (!provider->initialize ()) return "The plugin did not start";
	component = provider->getComponentPtr ();
	controller = provider->getControllerPtr ();
	processor = U::cast<IAudioProcessor> (component);
	if (!processor || !controller) return "The plugin has no audio or no controls";
	controller->setComponentHandler (this);

	SpeakerArrangement stereo = SpeakerArr::kStereo;
	int32 inputs = component->getBusCount (kAudio, kInput) ? 1 : 0;
	bool keys = component->getBusCount (kEvent, kInput) > 0;
	if ((!inputs && !keys) || !component->getBusCount (kAudio, kOutput)) return "This plugin is neither an audio effect nor an instrument";
	int32 all = component->getBusCount (kAudio, kInput);
	std::vector<SpeakerArrangement> ways (std::max<int32> (all, 1), stereo);
	for (int32 bus = 2; bus < all; bus++) processor->getBusArrangement (kInput, bus, ways[bus]);
	// Try the instrument's stereo pairs together before falling back to the original stereo setup.
	int32 pairs = keys ? std::min<int32> (8, component->getBusCount (kAudio, kOutput)) : 1;
	std::vector<SpeakerArrangement> outs (pairs, stereo);
	if (pairs < 2 || processor->setBusArrangements (ways.data (), all, outs.data (), pairs) != kResultTrue) {
		pairs = 1;
		if (all < 2 || processor->setBusArrangements (ways.data (), all, &stereo, 1) != kResultTrue) processor->setBusArrangements (&stereo, inputs, &stereo, 1);
	}
	if (keys) component->activateBus (kEvent, kInput, 0, true);
	for (BusDirection way : {kInput, kOutput}) {
		if (way == kInput && !inputs) continue;
		BusInfo bus {};
		if (component->getBusInfo (kAudio, way, 0, bus) != kResultOk || bus.channelCount != 2) return "This plugin does not work in stereo";
		component->activateBus (kAudio, way, 0, true);
	}
	for (int32 i = 0; i < pairs; i++) {
		BusInfo bus {};
		if (component->getBusInfo (kAudio, kOutput, i, bus) != kResultOk || bus.channelCount != 2) break;
		if (i && component->activateBus (kAudio, kOutput, i, true) != kResultOk) break;
		bus.name[127] = 0;
		outputs.push_back (StringConvert::convert (bus.name));
	}
	BusInfo second {};
	if (all > 1 && component->getBusInfo (kAudio, kInput, 1, second) == kResultOk && (second.channelCount == 1 || second.channelCount == 2)) side = second.channelCount;
	ProcessSetup setup {kRealtime, kSample32, BLOCK, rate};
	if (processor->setupProcessing (setup) != kResultOk) return "The plugin refused this sample rate";
	if (!switch_on (true)) return "The plugin could not be switched on";

	data.prepare (*component, BLOCK, kSample32);
	for (int32 bus = 0; bus < data.numInputs; bus++)
		for (int32 c = 0; c < data.inputs[bus].numChannels; c++) memset (data.inputs[bus].channelBuffers32[c], 0, BLOCK * sizeof (float));
	int32 controls = controller->getParameterCount ();
	in.setMaxParameters (controls);
	out.setMaxParameters (controls);
	for (int32 i = 0; i < controls; i++) {
		ParameterInfo control {};
		if (controller->getParameterInfo (i, control) == kResultOk && control.flags & ParameterInfo::kCanAutomate && !(control.flags & ParameterInfo::kIsReadOnly)) movable.insert (control.id);
	}
	if (keys) find_wheels ();
	data.inputParameterChanges = &in;
	data.outputParameterChanges = &out;
	data.inputEvents = &events_in;
	data.outputEvents = &events_out;
	data.processContext = &context;
	context.sampleRate = rate;
	latency = processor->getLatencySamples ();
	return "";
}

/** VST3 has no messages for controllers: a plugin names the setting that each one moves. */
void Plugin::find_wheels () {
	wheels.clear ();
	auto map = U::cast<IMidiMapping> (controller);
	for (uint32_t number = 0; map && number < kCountCtrlNumber; number++) {
		ParamID id = kNoParamId;
		if (map->getMidiControllerAssignment (0, 0, static_cast<CtrlNumber> (number), id) == kResultTrue && id != kNoParamId) wheels[number] = id;
	}
}

bool Plugin::switch_on (bool on) {
	if (!on) processor->setProcessing (false);
	bool ok = component->setActive (on) == kResultOk;
	// Many plugins answer that they do not implement this, which is fine.
	if (on) processor->setProcessing (true);
	return ok;
}

std::string Plugin::about () {
	auto shown = owned (controller->createView (ViewType::kEditor));
	bool has_window = shown && shown->isPlatformTypeSupported (VIEW_TYPE) == kResultTrue;
	view = has_window ? shown : nullptr;
	std::string names;
	for (const auto& name : outputs) names += (names.empty () ? "" : ",") + quoted (name);
	return "\"plugin\":" + std::to_string (number) + ",\"name\":" + quoted (info.name ()) + ",\"vendor\":" + quoted (info.vendor ()) + ",\"version\":" + quoted (info.version ()) +
		",\"outputs\":[" + names + "],\"latency\":" + std::to_string (latency) + ",\"side\":" + (side ? "true" : "false") + ",\"parameters\":" + std::to_string (controller->getParameterCount ()) + ",\"window\":" + (has_window ? "true}" : "false}");
}

void Plugin::close () {
	if (view) {
		if (window) view->removed ();
		view->setFrame (nullptr);
		view = nullptr;
	}
	window = nullptr;
	if (component && processor) switch_on (false);
	if (controller) controller->setComponentHandler (nullptr);
	data.unprepare ();
	processor = nullptr;
	component = nullptr;
	controller = nullptr;
	provider.reset ();
}

void Plugin::edited (const std::map<ParamID, ParamValue>& values) {
	uint32_t count;
	{
		std::lock_guard<std::mutex> guard (edits_lock);
		for (auto& v : values) edits[v.first] = v.second;
		count = ++edit_count;
	}
	send_event ("edit", ",\"count\":" + std::to_string (count) + (values.size () == 1 ? one_setting (*values.begin ()) : ""));
}

void Plugin::hold (ParamID id, bool on) {
	if (on && showing) return;
	{
		std::lock_guard<std::mutex> guard (edits_lock);
		if (on ? !held.insert (id).second : !held.erase (id)) return;
	}
	send_event (on ? "touch" : "release", one_setting ({id, controller->getParamNormalized (id)}));
}

/** Shows where lanes have their settings, soon and without holding up the audio. */
void Plugin::follow (std::stringstream& words) {
	std::map<ParamID, ParamValue> values;
	ParamID id;
	for (double value; words >> id >> value;) if (value >= 0 && value <= 1) values[id] = value;
	tell_window (values);
}

/** Any thread. Values come with every piece of audio, and showing them all would leave the window no time to draw, so they are collected. */
void Plugin::tell_window (const std::map<ParamID, ParamValue>& values) {
	std::lock_guard<std::mutex> guard (edits_lock);
	for (auto& v : values) meters[v.first] = v.second;
	if (telling || meters.empty ()) return;
	telling = true;
	post_to_main_after_drawing (meters_ms, [this] { show_meters (); });
}

void Plugin::restart (int32 flags) {
	if (flags == kMidiCCAssignmentChanged) {
		std::lock_guard<std::mutex> guard (audio);
		find_wheels ();
		return;
	}
	{
		std::lock_guard<std::mutex> guard (audio);
		switch_on (false);
		switch_on (true);
		led.clear ();
		if (component->getBusCount (kEvent, kInput) > 0) find_wheels ();
	}
	tell_latency ();
}

/** Some plugins follow a second input as soon as it is on, so it is only on while the page has something for it. */
void Plugin::listen (bool on) {
	if (!side || on == listens) return;
	{
		std::lock_guard<std::mutex> guard (audio);
		switch_on (false);
		listens = component->activateBus (kAudio, kInput, 1, on) == kResultOk && on;
		switch_on (true);
		led.clear ();
	}
	tell_latency ();
}

void Plugin::tell_latency () {
	uint32_t now = processor->getLatencySamples ();
	if (now != latency) send_event ("changed", ",\"latency\":" + std::to_string (now));
	latency = now;
}

// ---- Audio

/** The value at a frame. Calls come in order of frame. */
double Line::at (uint32_t frame) {
	while (next < count && points[next].at <= frame) next++;
	if (!next) return points[0].value;
	auto& a = points[next - 1];
	if (next == count) return a.value;
	auto& b = points[next];
	return a.value + (b.value - a.value) * (frame - a.at) / (b.at - a.at);
}

/** Gives the plugin the course of one setting from frame `first` to `last` of the message. */
void Plugin::lead (Line& line, uint32_t first, uint32_t last) {
	auto id = line.setting;
	double begin = line.at (first);
	auto from = line.next, inner = from;
	bool still = true;
	while (inner < line.count && line.points[inner].at < last) still = line.points[inner++].value == begin && still;
	double end = line.at (last);
	auto known = led.find (id);
	if (still && end == begin && known != led.end () && known->second == begin) return;
	int32 index;
	auto* queue = in.addParameterData (id, index);
	if (!queue) return;
	queue->addPoint (0, begin, index);
	for (auto i = from; i < inner; i++) queue->addPoint (static_cast<int32> (line.points[i].at - first), line.points[i].value, index);
	if (last > first) queue->addPoint (static_cast<int32> (last - first), end, index);
	led[id] = end;
}

/** Takes the rows of the clock out of the lines. False if they do not fit together. */
bool read_places (std::vector<Line>& lines, std::vector<Place>& places) {
	auto first = std::find_if (lines.begin (), lines.end (), [] (Line& l) { return l.setting >= CLOCK; });
	if (first == lines.end ()) return true;
	if (lines.end () - first != 4) return false;
	for (uint32_t row = 0; row < 4; row++) if (first[row].setting != CLOCK + row || first[row].count != first->count) return false;
	for (uint32_t i = 0; i < first->count; i++) {
		for (int row = 1; row < 4; row++) if (first[row].points[i].at != first->points[i].at) return false;
		Place p {first->points[i].at, first[0].points[i].value, first[1].points[i].value, first[2].points[i].value, first[3].points[i].value};
		if (p.tempo < 1 || p.tempo > 1000 || p.beats_per_bar < 1 || p.beats_per_bar > 64) return false;
		places.push_back (p);
	}
	lines.erase (first, lines.end ());
	return places.front ().at == 0;
}

void Plugin::process (Bytes& message) {
	Head head;
	memcpy (&head, message.data (), sizeof head);
	auto refuse = [&] (const char* why) { pipe.send (failure (std::to_string (head.re), why)); };
	bool sound = std::isfinite (head.at) && std::fabs (head.at) < 1e12 && head.bpm >= 1 && head.bpm <= 1000 && head.beats_per_bar >= 1 && head.beats_per_bar <= 64;
	uint32_t inputs = head.kind == SIDE_AUDIO ? 4 : 2;
	if (!sound || !head.frames || head.frames > MAX_FRAMES || head.extra > MAX_NOTES || head.count > MAX_MOVES ||
		message.size () != sizeof head + head.frames * inputs * sizeof (float) + head.extra * sizeof (Note) + head.count * sizeof (Move)) return refuse ("The audio message is not right");

	auto* samples = reinterpret_cast<float*> (message.data () + sizeof head);
	std::vector<float> second (samples + head.frames * 2, samples + head.frames * inputs);
	std::vector<Note> notes (head.extra);
	if (head.extra) memcpy (notes.data (), samples + head.frames * inputs, head.extra * sizeof (Note));
	uint32_t latest = 0;
	for (auto& n : notes) {
		if (n.at < latest || n.at >= head.frames || n.key > 127 || !(n.velocity >= 0 && n.velocity <= 1)) return refuse ("The notes are not right");
		latest = n.at;
	}
	std::vector<Move> moves (head.count);
	if (head.count) memcpy (moves.data (), message.data () + sizeof head + head.frames * inputs * sizeof (float) + head.extra * sizeof (Note), head.count * sizeof (Move));
	std::vector<Line> lines;
	for (auto& m : moves) {
		bool more = !lines.empty () && lines.back ().points->setting == m.setting;
		if (m.at >= head.frames || !(m.value >= 0 && m.value <= (m.setting < CLOCK ? 1 : 1e9)) || (more && m.at <= (&m - 1)->at)) return refuse ("The moves are not right");
		if (more) lines.back ().count++; else lines.push_back ({&m, 1, m.setting});
	}
	std::vector<Place> places;
	if (!read_places (lines, places)) return refuse ("The tempo is not right");
	// The answer holds only the audio.
	const uint32_t pairs = head.kind == PAIR_AUDIO ? static_cast<uint32_t> (outputs.size ()) : 1;
	if (!pairs || pairs > static_cast<uint32_t> (data.numOutputs)) return refuse ("No such audio output");
	message.resize (sizeof head + head.frames * 2 * pairs * sizeof (float));
	// Growing the answer can move the input. Its first two channels are still in place.
	samples = reinterpret_cast<float*> (message.data () + sizeof head);
	float* channels[2] {samples, samples + head.frames};
	head.count = 0;
	head.extra = head.kind == PAIR_AUDIO ? pairs : 0;
	auto next = notes.begin ();
	auto place = places.begin ();
	std::map<ParamID, ParamValue> moved;
	{
		std::lock_guard<std::mutex> guard (audio);
		if (relead.exchange (false)) led.clear ();
		// A setting that the plugin no longer has does nothing.
		lines.erase (std::remove_if (lines.begin (), lines.end (), [&] (Line& l) {
			if (l.setting < CONTROLLER) return !movable.count (l.setting);
			auto wheel = wheels.find (l.setting - CONTROLLER);
			if (wheel == wheels.end ()) return true;
			l.setting = wheel->second;
			// A lane for the same setting has the say.
			return std::any_of (moves.begin (), moves.end (), [&] (Move& m) { return m.setting == l.setting; });
		}), lines.end ());
		events_in.setMaxSize (std::max<int32> (1, static_cast<int32> (notes.size ())));
		for (uint32_t from = 0, count; from < head.frames; from += count) {
			while (places.end () - place > 1 && place[1].at <= from) place++;
			count = std::min<uint32_t> (BLOCK, head.frames - from);
			if (places.end () - place > 1) count = std::min (count, place[1].at - from);
			in.clearQueue ();
			out.clearQueue ();
			events_out.clear ();
			{
				std::lock_guard<std::mutex> edits_guard (edits_lock);
				int32 index;
				for (auto& e : edits) {
					// The lane has the say over its knob, and has to say it again.
					led.erase (e.first);
					if (std::any_of (lines.begin (), lines.end (), [&] (Line& l) { return l.setting == e.first; })) continue;
					if (auto* queue = in.addParameterData (e.first, index)) queue->addPoint (0, e.second, index);
				}
				edits.clear ();
				for (auto id : shown) led.erase (id);
				shown.clear ();
				if (!from) head.count = edit_count;
			}
			for (auto& l : lines) lead (l, from, from + count - 1);
			double at = head.at + from, tempo = head.bpm, beats = head.beats_per_bar, bar = 0, beat = at / context.sampleRate * tempo / 60;
			if (place != places.end ()) {
				tempo = place->tempo, beats = place->beats_per_bar, bar = place->bar;
				beat = place->beat + (from - place->at) / context.sampleRate * tempo / 60;
			}
			context.state = ProcessContext::kPlaying | ProcessContext::kTempoValid | ProcessContext::kTimeSigValid | ProcessContext::kProjectTimeMusicValid | ProcessContext::kBarPositionValid;
			context.projectTimeSamples = static_cast<TSamples> (at);
			context.projectTimeMusic = beat;
			context.barPositionMusic = bar + std::floor ((beat - bar) / beats) * beats;
			context.tempo = tempo;
			// A bar can end in half or a quarter of a beat, as in 7/8 and 5/16.
			context.timeSigDenominator = 4;
			for (; beats != std::floor (beats) && context.timeSigDenominator < 16; beats *= 2) context.timeSigDenominator *= 2;
			context.timeSigNumerator = static_cast<int32> (beats);
			if (data.numInputs) {
				for (int c = 0; c < 2; c++) memcpy (data.inputs[0].channelBuffers32[c], channels[c] + from, count * sizeof (float));
				data.inputs[0].silenceFlags = 0;
			}
			if (listens) {
				auto& bus = data.inputs[1];
				bool heard = !second.empty ();
				for (int32 c = 0; c < bus.numChannels; c++) {
					if (!heard) { memset (bus.channelBuffers32[c], 0, count * sizeof (float)); continue; }
					auto* from_here = second.data () + c * head.frames + from;
					memcpy (bus.channelBuffers32[c], from_here, count * sizeof (float));
					// One channel gets both sides.
					if (bus.numChannels == 1) for (uint32_t i = 0; i < count; i++) bus.channelBuffers32[0][i] = (from_here[i] + from_here[head.frames + i]) / 2;
				}
				bus.silenceFlags = heard ? 0 : (uint64 (1) << bus.numChannels) - 1;
			}
			for (; next != notes.end () && next->at < from + count; next++) {
				Event e {};
				e.sampleOffset = static_cast<int32> (next->at - from);
				e.ppqPosition = beat + e.sampleOffset / context.sampleRate * tempo / 60;
				e.type = next->velocity > 0 ? Event::kNoteOnEvent : Event::kNoteOffEvent;
				auto key = static_cast<int16> (next->key);
				if (next->velocity > 0) e.noteOn = {0, key, 0, next->velocity, 0, -1};
				else e.noteOff = {0, key, 0, -1, 0};
				events_in.addEvent (e);
			}
			for (uint32_t bus = 0; bus < outputs.size (); bus++) data.outputs[bus].silenceFlags = 0;
			data.numSamples = static_cast<int32> (count);
			bool done = processor->process (data) == kResultOk;
			events_in.clear ();
			if (!done) return refuse ("The plugin did not process the audio");
			for (uint32_t bus = 0; bus < pairs; bus++) {
				auto& output = data.outputs[bus];
				for (int c = 0; c < 2; c++) {
					auto* to = samples + (2 * bus + c) * head.frames + from;
					if (output.silenceFlags & (1u << c)) std::fill_n (to, count, 0.0f);
					else memcpy (to, output.channelBuffers32[c], count * sizeof (float));
				}
			}
			for (int32 i = 0; i < out.getParameterCount (); i++) {
				auto* queue = out.getParameterData (i);
				int32 offset;
				ParamValue value;
				if (queue && queue->getPointCount () && queue->getPoint (queue->getPointCount () - 1, offset, value) == kResultOk) moved[queue->getParameterId ()] = value;
			}
		}
	}
	// One broken sample would stay in the song for good.
	for (uint32_t i = 0; i < head.frames * 2 * pairs; i++) if (!std::isfinite (samples[i])) samples[i] = 0;
	memcpy (message.data (), &head, sizeof head);
	pipe.send (Pipe::BINARY, message.data (), message.size ());
	if (!moved.empty ()) tell_window (moved);
}

void Plugin::serve () {
	// Tails that fade towards nothing would otherwise become very slow to compute.
	prepare_sound_thread ();
	Pipe::Type type;
	Bytes message;
	while (pipe.receive (type, message)) {
		if (type == Pipe::TEXT) {
			std::string text (message.begin (), message.end ());
			if (text == "0 close") break;
			std::stringstream words (text);
			std::string re, word;
			if (words >> re >> word && word == "follow") {
				follow (words);
				pipe.send ("{\"re\":" + re + "}");
				continue;
			}
			do_on_main ([&] { request (text); });
			continue;
		}
		Head head;
		if (message.size () < sizeof head) break;
		memcpy (&head, message.data (), sizeof head);
		if (head.kind == AUDIO || head.kind == SIDE_AUDIO || head.kind == PAIR_AUDIO) { process (message); continue; }
		std::string why;
		do_on_main ([&] { why = load (head, message); });
		auto re = std::to_string (head.re);
		pipe.send (why.empty () ? "{\"re\":" + re + "}" : failure (re, why));
	}
	stop_main ();
}

// ---- Settings

std::string Plugin::load (const Head& head, Bytes& bytes) {
	size_t size = bytes.size () - sizeof head;
	if ((head.kind != STATE && head.kind != VST2_STATE) || !size || size > MAX_STATE) return "The settings are not right";
	MemoryStream stream;
	if (head.kind == VST2_STATE) {
		VST3::Vst2xState old;
		old.chunk.assign (bytes.begin () + sizeof head, bytes.end ());
		old.fxUniqueID = static_cast<int32> (head.extra);
		old.fxVersion = 1;
		if (!VST3::writeVst2State (old, stream)) return "The settings are not right";
	} else {
		stream.write (bytes.data () + sizeof head, static_cast<int32> (size), nullptr);
	}
	std::lock_guard<std::mutex> guard (audio);
	stream.seek (0, IBStream::kIBSeekSet, nullptr);
	if (component->setState (&stream) != kResultOk) return "The plugin did not accept these settings";
	stream.seek (0, IBStream::kIBSeekSet, nullptr);
	controller->setComponentState (&stream);
	// Older edits belong to the settings that were just replaced.
	std::lock_guard<std::mutex> edits_guard (edits_lock);
	edits.clear ();
	led.clear ();
	return "";
}

/** What a lane may move, as JSON without its first brace. */
std::string Plugin::settings () {
	std::string list;
	for (int32 i = 0; i < controller->getParameterCount (); i++) {
		ParameterInfo control {};
		if (controller->getParameterInfo (i, control) != kResultOk || !movable.count (control.id) || control.flags & ParameterInfo::kIsHidden) continue;
		auto value = controller->getParamNormalized (control.id);
		char number[32];
		snprintf (number, sizeof number, "%.9g", value >= 0 && value <= 1 ? value : 0.0);
		control.title[127] = 0;
		list += (list.empty () ? "" : ",") + ("{\"id\":" + std::to_string (control.id)) + ",\"name\":" + quoted (StringConvert::convert (control.title)) + ",\"value\":" + number + "}";
	}
	return "\"settings\":[" + list + "]}";
}

/** How the plugin writes some values of a setting. */
std::string Plugin::texts (std::stringstream& words) {
	uint32_t id = 0;
	std::string list;
	words >> id;
	int count = 0;
	for (double value; count < 1024 && words >> value; count++) {
		String128 text {};
		bool known = value >= 0 && value <= 1 && controller->getParamStringByValue (id, value, text) == kResultOk;
		text[127] = 0;
		list += (list.empty () ? "" : ",") + quoted (known ? StringConvert::convert (text) : "");
	}
	return "\"texts\":[" + list + "]}";
}

void Plugin::request (const std::string& text) {
	std::stringstream stream (text);
	std::string re, word;
	stream >> re >> word;
	auto ok = "{\"re\":" + re + "}";
	if (word == "show") {
		pipe.send (show () ? ok : failure (re, "This plugin has no window"));
	} else if (word == "hide") {
		if (window) window->hide ();
		pipe.send (ok);
	} else if (word == "settings") {
		pipe.send ("{\"re\":" + re + "," + settings ());
	} else if (word == "text") {
		pipe.send ("{\"re\":" + re + "," + texts (stream));
	} else if (word == "listen") {
		std::string on;
		stream >> on;
		listen (on == "1");
		pipe.send (side || on != "1" ? ok : failure (re, "This plugin has no second input"));
	} else if (word == "reset") {
		{
			std::lock_guard<std::mutex> guard (audio);
			switch_on (false);
			switch_on (true);
			led.clear ();
		}
		pipe.send (ok);
	} else if (word == "state") {
		// An edit that no audio has carried to the plugin yet would be missing from its settings.
		Head head {STATE, static_cast<uint32_t> (strtoul (re.c_str (), nullptr, 10)), number, 0, 0, 0, 0, 0, 0};
		MemoryStream saved;
		{
			std::lock_guard<std::mutex> guard (audio);
			bool pending;
			{ std::lock_guard<std::mutex> edits_guard (edits_lock); pending = !edits.empty (); }
			if (pending) {
				in.clearQueue ();
				out.clearQueue ();
				std::lock_guard<std::mutex> edits_guard (edits_lock);
				int32 index;
				for (auto& e : edits)
					if (auto* queue = in.addParameterData (e.first, index)) queue->addPoint (0, e.second, index);
				edits.clear ();
				data.numSamples = 0;
			}
			if (pending) processor->process (data);
			if (component->getState (&saved) != kResultOk || !saved.getSize () || static_cast<size_t> (saved.getSize ()) > MAX_STATE)
				{ pipe.send (failure (re, "The plugin did not give its settings")); return; }
		}
		Bytes answer (sizeof head + static_cast<size_t> (saved.getSize ()));
		memcpy (answer.data (), &head, sizeof head);
		memcpy (answer.data () + sizeof head, saved.getData (), static_cast<size_t> (saved.getSize ()));
		pipe.send (Pipe::BINARY, answer.data (), answer.size ());
	}
}

// ---- The window

void Plugin::fit () {
	ViewRect size {};
	if (view->getSize (&size) == kResultOk) window->resize (size.getWidth (), size.getHeight ());
}

bool Plugin::show () {
	if (!view) return false;
	if (!window) {
		auto rescale = [this] (float scale) { if (auto to = U::cast<IPlugViewContentScaleSupport> (view)) to->setContentScaleFactor (scale); };
		window = PluginWindow::make (info.name () + " - Bloodline", view->canResize () == kResultTrue, {
			[this] { send_event ("hidden"); },
			[this] (int width, int height) {
				ViewRect size (0, 0, width, height);
				if (view) view->onSize (&size);
			},
			[this] (int& width, int& height) {
				ViewRect size (0, 0, width, height);
				if (!view || view->checkSizeConstraint (&size) != kResultTrue) return false;
				width = size.getWidth ();
				height = size.getHeight ();
				return true;
			},
			rescale,
			[this] (bool shift) { send_event ("space", shift ? ",\"shift\":true" : ""); }
		});
		if (!window) return false;
		view->setFrame (this);
		if (float scale = window->scale ()) rescale (scale);
		fit ();
		if (view->attached (window->parent (), VIEW_TYPE) != kResultOk) {
			window = nullptr;
			return false;
		}
		fit ();
	}
	window->show ();
	return true;
}

void Plugin::show_meters () {
	std::map<ParamID, ParamValue> now;
	{
		std::lock_guard<std::mutex> guard (edits_lock);
		now.swap (meters);
		telling = false;
		for (auto id : held) now.erase (id);
	}
	auto begun = std::chrono::steady_clock::now ();
	showing = true;
	for (auto& m : now) controller->setParamNormalized (m.first, m.second);
	showing = false;
	auto took = std::chrono::duration_cast<std::chrono::milliseconds> (std::chrono::steady_clock::now () - begun).count ();
	std::lock_guard<std::mutex> guard (edits_lock);
	// At least half of the time stays for the rest of its window.
	meters_ms = std::max (METERS_MS, static_cast<int> (std::min<long long> (took, 1000)));
	for (auto& m : now) shown.insert (m.first);
}

} // namespace

/** The kit's own one has `PlugProvider` throw away what the sound of a plugin tells its window from another thread, such as
 *  what its analyser draws. Other hosts pass it on at once, so plugins are ready for it. */
struct AnyThread : ThreadChecker {
	bool test (const char*, bool) override { return true; }
};
std::unique_ptr<ThreadChecker> ThreadChecker::create () { return std::make_unique<AnyThread> (); }

static int run_plugin (Pipe& pipe, uint32_t number, const std::string& re, const std::string& id, double rate, const std::string& path) {
	static Plugin plugin (pipe, number);
	auto why = plugin.open (path, id, rate);
	if (!why.empty ()) {
		if (!plugin.loaded ()) {
			pipe.send (Pipe::BROKEN, why.data (), why.size ());
			return 1;
		}
		auto text = failure (re, why);
		pipe.send (Pipe::REFUSED, text.data (), text.size ());
		return 1;
	}
	pipe.send ("{\"re\":" + re + "," + plugin.about ());
	std::thread audio ([&] { plugin.serve (); });
	run_main ();
	plugin.close ();
	audio.join ();
	return 0;
}

std::string description_path (const std::string& path) {
	// The kit may report either the bundle or its inner executable of the same name.
	auto bundle = std::filesystem::u8path (path);
	auto contents = bundle.parent_path ().parent_path ();
	if (contents.filename () == "Contents" && contents.parent_path ().filename () == bundle.filename ())
		bundle = contents.parent_path ();
	return (bundle / "Contents" / "Resources" / "moduleinfo.json").u8string ();
}

// Keep the maker's JSON in the isolated scanner too. An incomplete description falls back
// to asking the factory, just as for an older bundle without a description.
static std::optional<ModuleInfo> description (const std::string& path) {
	auto name = description_path (path);
	auto file = std::filesystem::u8path (name);
	std::error_code error;
	if (!std::filesystem::is_regular_file (file, error)) return {};
	auto size = std::filesystem::file_size (file, error);
	std::string why;
	if (error || !size || size > (1u << 20) || !VST3::Hosting::Module::validateBundleStructure (path, why)) return {};
	std::string json (size, ' ');
	auto from = open_file (name, "rb");
	if (!from) return {};
	auto read = fread (json.data (), 1, size, from);
	fclose (from);
	if (read != size) return {};
	auto info = ModuleInfoLib::parseJson (json, nullptr);
	if (!info) return {};
	std::set<std::string> ids;
	for (auto& c : info->classes) {
		if (c.category != kVstAudioEffectClass) continue;
		if (c.name.empty () || c.cid.size () != 32 || c.cid.find_first_not_of ("0123456789ABCDEFabcdef") != std::string::npos) return {};
		for (auto& ch : c.cid) ch = static_cast<char> (std::toupper (ch));
		if (!ids.insert (c.cid).second) return {};
	}
	if (ids.empty ()) return {};
	return info;
}

/** `described` takes the word of the maker's description, if there is one. */
static int run_scan (Pipe& pipe, const std::string& path, bool described) {
	std::string why, text;
	auto clean = [] (std::string part) {
		for (auto& c : part) if (static_cast<unsigned char> (c) < 32) c = ' ';
		return part.empty () ? std::string (" ") : part;
	};
	auto add = [&] (const std::string& id, const std::string& name, const std::string& vendor, const std::string& version, const auto& kinds) {
		bool instrument = false;
		std::string others;
		for (auto& kind : kinds) {
			if (kind == "Instrument") instrument = true;
			else if (kind != "Fx") others += (others.empty () ? "" : ", ") + clean (kind);
		}
		text += id + "\t" + clean (name) + "\t" + clean (vendor) + "\t" + clean (version) + "\t" + (instrument ? "1" : "0") + "\t" + others + "\n";
	};
	if (auto info = described ? description (path) : std::nullopt) {
		for (auto& c : info->classes)
			if (c.category == kVstAudioEffectClass)
				add (c.cid, c.name, c.vendor.empty () ? info->factoryInfo.vendor : c.vendor, c.version, c.subCategories);
		pipe.send (text);
		return 0;
	}
	auto module = VST3::Hosting::Module::create (path, why);
	if (!module) {
		text = without_path (why);
		pipe.send (Pipe::REFUSED, text.data (), text.size ());
		return 1;
	}
	static Host host;
	auto factory = module->getFactory ();
	factory.setHostContext (&host);
	for (auto& c : factory.classInfos ()) {
		if (c.category () != kVstAudioEffectClass) continue;
		auto vendor = c.vendor ().empty () ? factory.info ().vendor () : c.vendor ();
		add (c.ID ().toString (), c.name (), vendor, c.version (), c.subCategories ());
	}
	pipe.send (text);
	return 0;
}

int run_helper (Pipe& pipe, const std::vector<std::string>& arguments) {
	auto is = [&] (const char* word, size_t count) { return arguments.size () == count && arguments[0] == word; };
	if (!is ("scan", 2) && !is ("try", 2) && !is ("plugin", 6)) return 2;
	start_main ();
	if (!is ("plugin", 6)) return run_scan (pipe, arguments[1], is ("scan", 2));
	auto number = static_cast<uint32_t> (strtoul (arguments[1].c_str (), nullptr, 10));
	return run_plugin (pipe, number, arguments[2], arguments[3], strtod (arguments[4].c_str (), nullptr), arguments[5]);
}
