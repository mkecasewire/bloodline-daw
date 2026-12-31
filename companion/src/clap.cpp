// The process of one CLAP plugin. The main thread owns the plugin and its window; whoever holds `audio` is what CLAP calls the audio thread.
#include "clap.h"
#include "clap_system.h"
#include "sound.h"
#include <algorithm>
#include <atomic>
#include <cmath>
#include <map>
#include <set>
#include <sstream>
#include <thread>

namespace {

/** A setting that moves gets a new value this often, because CLAP has no straight lines. */
constexpr uint32_t STEP = 32;
/** How far the pitch wheel bends notes that know nothing of MIDI, in semitones. */
constexpr double BEND = 2;

std::thread::id main_thread;
thread_local bool audio_thread;

std::string number_text (double value) {
	char text[32];
	snprintf (text, sizeof text, "%.9g", value >= 0 && value <= 1 ? value : 0.0);
	return text;
}
std::string clean (const char* text) {
	std::string part = text ? text : "";
	for (auto& c : part) if (static_cast<unsigned char> (c) < 32) c = ' ';
	return part.empty () ? " " : part;
}

/** What pages and songs call a plugin: the letters CLAP and the start of a hash of its own id, together as long as the id of a VST3 class. */
std::string page_id (const char* id) {
	auto hash = sha256 (id);
	std::string text = "434C4150";
	char two[3];
	for (size_t i = 0; i < 12; i++) { snprintf (two, sizeof two, "%02X", hash[i]); text += two; }
	return text;
}

/** An opened file. Null, and `why`, if that failed. */
const clap_plugin_factory_t* open_file_of (const std::string& path, std::string& why) {
	auto* entry = load_clap (path, why);
	if (!entry) { why = why.empty () ? "It could not be opened" : clean (why.c_str ()); return nullptr; }
	why = "It is for another version of CLAP";
	if (!clap_version_is_compatible (entry->clap_version)) return nullptr;
	why = "It did not start";
	if (!entry->init (path.c_str ())) return nullptr;
	why = "It holds no plugins";
	return static_cast<const clap_plugin_factory_t*> (entry->get_factory (CLAP_PLUGIN_FACTORY_ID));
}

/** All plugins of a file that the companion can speak to. */
template <typename Use> void each_plugin (const clap_plugin_factory_t* factory, Use use) {
	for (uint32_t i = 0; i < factory->get_plugin_count (factory); i++) {
		auto* about = factory->get_plugin_descriptor (factory, i);
		if (about && about->id && about->name && clap_version_is_compatible (about->clap_version)) use (*about);
	}
}

// ---- What a plugin does

struct Control {
	clap_param_info_t info;
	/** What the page calls it. Numbers from 2^31 on mean something else there. */
	uint32_t setting;
	std::string name;
	/** Where it is as far as the audio thread knows, from 0 to 1, because only the main thread may ask. */
	double value;

	bool writable () const { return !(info.flags & CLAP_PARAM_IS_READONLY); }
	bool movable () const { return writable () && info.flags & CLAP_PARAM_IS_AUTOMATABLE; }
	double plain (double value) const {
		value = info.min_value + (info.max_value - info.min_value) * value;
		return info.flags & CLAP_PARAM_IS_STEPPED ? std::round (value) : value;
	}
	double normal (double value) const {
		return info.max_value > info.min_value ? std::clamp ((value - info.min_value) / (info.max_value - info.min_value), 0.0, 1.0) : 0;
	}
};

/** The inputs or the outputs of a plugin, with room for one piece. */
struct Ports {
	std::vector<clap_audio_port_info_t> infos;
	std::vector<clap_audio_buffer_t> buffers;

	void read (const clap_plugin_t* plugin, bool inputs) {
		auto* ports = static_cast<const clap_plugin_audio_ports_t*> (plugin->get_extension (plugin, CLAP_EXT_AUDIO_PORTS));
		infos.assign (ports ? ports->count (plugin, inputs) : 0, {});
		size_t all = 0;
		for (uint32_t i = 0; i < infos.size (); i++) {
			if (!ports->get (plugin, i, inputs, &infos[i])) infos[i] = {};
			infos[i].name[CLAP_NAME_SIZE - 1] = 0;
			all += infos[i].channel_count;
		}
		samples.assign (all * BLOCK, 0);
		channels.clear ();
		for (size_t i = 0; i < all; i++) channels.push_back (samples.data () + i * BLOCK);
		buffers.assign (infos.size (), {});
		size_t at = 0;
		for (size_t i = 0; i < infos.size (); i++) {
			buffers[i].data32 = channels.data () + at;
			buffers[i].channel_count = infos[i].channel_count;
			at += infos[i].channel_count;
		}
	}
	bool stereo (size_t port) const { return port < infos.size () && infos[port].channel_count == 2; }

private:
	std::vector<float> samples;
	std::vector<float*> channels;
};

union Event {
	clap_event_header_t header;
	clap_event_note_t note;
	clap_event_note_expression_t expression;
	clap_event_param_value_t value;
	clap_event_midi_t midi;
};

class Clap {
public:
	Clap (Pipe& pipe, uint32_t number) : pipe (pipe), number (number) {}
	std::string open (const clap_plugin_factory_t* factory, const std::string& id, double rate);
	std::string about ();
	void close ();
	/** Another thread: answers messages until the companion closes the pipe. */
	void serve ();

private:
	/** Whoever has one may call what CLAP keeps for the audio thread. */
	struct Role {
		std::lock_guard<std::recursive_mutex> guard;
		bool before {audio_thread};
		explicit Role (Clap& of) : guard (of.audio) { audio_thread = true; }
		~Role () { audio_thread = before; }
	};

	Pipe& pipe;
	const uint32_t number;
	const clap_plugin_t* plugin {nullptr};
	const clap_plugin_params_t* params {nullptr};
	const clap_plugin_state_t* state {nullptr};
	const clap_plugin_gui_t* gui {nullptr};
	std::unique_ptr<PluginWindow> window;
	uint32_t latency {0};
	/** The plugin changes its settings because it was told to, so nobody has to hear of it. */
	bool quiet {false};
	std::atomic<bool> restarting {false}, calling {false}, flushing {false};
	std::atomic<uint32_t> edits {0};

	// These are used with `audio`.
	std::recursive_mutex audio;
	double rate {48000};
	bool active {false}, processing {false}, listens {false}, clap_notes {false}, midi_notes {false};
	/** Why it cannot be used since it last started again. */
	std::string fault;
	Ports ins, outs;
	/** Names of the stereo pairs that come back. The first is the main one. */
	std::vector<std::string> outputs;
	std::vector<Control> controls;
	std::map<uint32_t, size_t> by_setting;
	std::map<clap_id, size_t> by_id;
	std::vector<Event> events;
	int64_t steady {0};
	std::set<uint32_t> held;
	/** Settings with a lane in the audio that is being made, and what the plugin says it changed. */
	std::set<uint32_t> led;
	std::map<uint32_t, double> changed;

	bool keys () const { return clap_notes || midi_notes; }
	/** How many channels its second input has, 0 for none that can be used. */
	uint32_t side () const { return ins.infos.size () > 1 && ins.infos[1].channel_count <= 2 ? ins.infos[1].channel_count : 0; }
	template <typename T> const T* extension (const char* id) { return static_cast<const T*> (plugin->get_extension (plugin, id)); }
	std::string start ();
	void stop ();
	void restart ();
	void read_controls ();
	void read_values ();
	void flush ();
	void hear (const clap_event_header_t& event);
	void tell_changes ();
	void edited (const std::string& more = "") { send_event ("edit", ",\"count\":" + std::to_string (++edits) + more); }
	void lead (Line& line, uint32_t from, uint32_t count);
	void wheel (uint32_t controller, double value, uint32_t at);
	void process (Bytes& message);
	void request (const std::string& text);
	std::string load (const Head& head, const Bytes& bytes);
	bool save (Bytes& into);
	std::string settings ();
	std::string texts (std::stringstream& words);
	void fit ();
	bool show ();
	void send_event (const std::string& name, const std::string& more = "") {
		pipe.send ("{\"event\":\"" + name + "\",\"plugin\":" + std::to_string (number) + more + "}");
	}
	std::string one_setting (uint32_t setting, double value) { return ",\"setting\":" + std::to_string (setting) + ",\"value\":" + number_text (value); }

	/** Any thread: has the main thread do something soon, once however often it is asked for until then. */
	void soon (std::atomic<bool>& asked, void (Clap::*work) ()) {
		if (!asked.exchange (true)) post_to_main ([this, &asked, work] { asked = false; if (plugin) (this->*work) (); });
	}
	void call () { plugin->on_main_thread (plugin); }

	// ---- What the plugin may ask of the host
	static Clap& of (const clap_host_t* host) { return *static_cast<Clap*> (host->host_data); }
	static const void* CLAP_ABI host_extension (const clap_host_t* host, const char* id);
	const clap_host_t host {CLAP_VERSION, this, "Bloodline", "Bloodline", "https://github.com/mkecasewire/bloodline-daw", "1.0", host_extension,
		[] (const clap_host_t* h) { of (h).soon (of (h).restarting, &Clap::restart); },
		// It is always processed when there is something to play.
		[] (const clap_host_t*) {},
		[] (const clap_host_t* h) { of (h).soon (of (h).calling, &Clap::call); }};
};

const void* Clap::host_extension (const clap_host_t*, const char* id) {
	static const clap_host_thread_check_t threads {
		[] (const clap_host_t*) { return std::this_thread::get_id () == main_thread; },
		[] (const clap_host_t*) { return audio_thread; }};
	static const clap_host_params_t params {
		[] (const clap_host_t* h, clap_param_rescan_flags flags) {
			auto& it = of (h);
			if (!it.active) return;
			if (flags & (CLAP_PARAM_RESCAN_INFO | CLAP_PARAM_RESCAN_ALL)) it.read_controls ();
			else if (flags & CLAP_PARAM_RESCAN_VALUES) it.read_values ();
			if (flags & CLAP_PARAM_RESCAN_VALUES && !it.quiet) it.edited ();
		},
		[] (const clap_host_t*, clap_id, clap_param_clear_flags) {},
		[] (const clap_host_t* h) { of (h).soon (of (h).flushing, &Clap::flush); }};
	static const clap_host_state_t state {[] (const clap_host_t* h) { if (of (h).active && !of (h).quiet) of (h).edited (); }};
	// It only changes while the plugin starts, and `restart` looks at it after that.
	static const clap_host_latency_t latency {[] (const clap_host_t*) {}};
	static const clap_host_audio_ports_t ports {
		[] (const clap_host_t*, uint32_t) { return false; },
		[] (const clap_host_t* h, uint32_t flags) { if (of (h).active && flags & ~uint32_t (CLAP_AUDIO_PORTS_RESCAN_NAMES)) h->request_restart (h); }};
	static const clap_host_note_ports_t notes {
		[] (const clap_host_t*) -> uint32_t { return CLAP_NOTE_DIALECT_CLAP | CLAP_NOTE_DIALECT_MIDI; },
		[] (const clap_host_t* h, uint32_t flags) { if (of (h).active && flags & CLAP_NOTE_PORTS_RESCAN_ALL) h->request_restart (h); }};
	static const clap_host_gui_t window {
		[] (const clap_host_t*) {},
		[] (const clap_host_t* h, uint32_t width, uint32_t height) {
			auto resize = [&it = of (h), width, height] { if (it.window) it.window->resize (static_cast<int> (width), static_cast<int> (height)); };
			if (std::this_thread::get_id () == main_thread) resize (); else post_to_main (resize);
			return width < 1u << 15 && height < 1u << 15;
		},
		[] (const clap_host_t*) { return false; },
		[] (const clap_host_t*) { return false; },
		// Only windows of the plugin's own are closed without the host.
		[] (const clap_host_t*, bool) {}};
	const std::pair<const char*, const void*> all[] {{CLAP_EXT_THREAD_CHECK, &threads}, {CLAP_EXT_PARAMS, &params}, {CLAP_EXT_STATE, &state},
		{CLAP_EXT_LATENCY, &latency}, {CLAP_EXT_AUDIO_PORTS, &ports}, {CLAP_EXT_NOTE_PORTS, &notes}, {CLAP_EXT_GUI, &window}};
	for (auto& one : all) if (!strcmp (id, one.first)) return one.second;
	return clap_system_extension (id);
}

std::string Clap::open (const clap_plugin_factory_t* factory, const std::string& id, double at_rate) {
	std::string own;
	each_plugin (factory, [&] (const clap_plugin_descriptor_t& about) { if (own.empty () && page_id (about.id) == id) own = about.id; });
	if (own.empty ()) return "The file no longer holds this plugin. Look for plugins again";
	plugin = factory->create_plugin (factory, &host, own.c_str ());
	if (!plugin) return "The plugin did not start";
	use_clap_system (plugin);
	if (!plugin->init (plugin)) {
		plugin->destroy (plugin);
		plugin = nullptr;
		return "The plugin did not start";
	}
	params = extension<clap_plugin_params_t> (CLAP_EXT_PARAMS);
	state = extension<clap_plugin_state_t> (CLAP_EXT_STATE);
	gui = extension<clap_plugin_gui_t> (CLAP_EXT_GUI);
	rate = at_rate;
	Role role (*this);
	return start ();
}

/** Looks at what the plugin has, and switches it on. Returns why that failed, or nothing. */
std::string Clap::start () {
	ins.read (plugin, true);
	outs.read (plugin, false);
	clap_notes = midi_notes = false;
	auto* ports = extension<clap_plugin_note_ports_t> (CLAP_EXT_NOTE_PORTS);
	clap_note_port_info_t port {};
	if (ports && ports->count (plugin, true) && ports->get (plugin, 0, true, &port)) {
		clap_notes = port.supported_dialects & CLAP_NOTE_DIALECT_CLAP;
		midi_notes = port.supported_dialects & CLAP_NOTE_DIALECT_MIDI;
	}
	if ((ins.infos.empty () && !keys ()) || outs.infos.empty ()) return "This plugin is neither an audio effect nor an instrument";
	if ((!ins.infos.empty () && !ins.stereo (0)) || !outs.stereo (0)) return "This plugin does not work in stereo";
	outputs.clear ();
	for (size_t i = 0; i < (keys () ? 8 : 1) && outs.stereo (i); i++) outputs.push_back (outs.infos[i].name);
	read_controls ();
	if (!plugin->activate (plugin, rate, 1, BLOCK)) return "The plugin refused this sample rate";
	active = true;
	auto* delay = extension<clap_plugin_latency_t> (CLAP_EXT_LATENCY);
	latency = delay ? delay->get (plugin) : 0;
	return "";
}

void Clap::stop () {
	if (processing) plugin->stop_processing (plugin);
	if (active) plugin->deactivate (plugin);
	processing = active = false;
}

void Clap::restart () {
	auto before = latency;
	{
		Role role (*this);
		stop ();
		fault = start ();
	}
	if (latency != before) send_event ("changed", ",\"latency\":" + std::to_string (latency));
}

void Clap::read_controls () {
	std::lock_guard<std::recursive_mutex> guard (audio);
	controls.clear ();
	by_setting.clear ();
	by_id.clear ();
	std::map<std::string, int> names;
	for (uint32_t i = 0, count = params ? params->count (plugin) : 0; i < count; i++) {
		Control one {};
		if (!params->get_info (plugin, i, &one.info)) continue;
		one.info.name[CLAP_NAME_SIZE - 1] = one.info.module[CLAP_PATH_SIZE - 1] = 0;
		one.name = one.info.name;
		names[one.name]++;
		by_id[one.info.id] = controls.size ();
		controls.push_back (one);
	}
	for (auto& c : controls) if (names[c.name] > 1 && c.info.module[0]) c.name += " (" + std::string (c.info.module) + ")";
	// Large numbers lose their highest bit. If another setting has that number already, they take the next free one. This goes from the
	// lowest id to the highest, because songs keep the result and the plugin may list its settings in another order next time.
	std::vector<size_t> order;
	for (size_t i = 0; i < controls.size (); i++) order.push_back (i);
	std::stable_sort (order.begin (), order.end (), [&] (size_t a, size_t b) { return controls[a].info.id < controls[b].info.id; });
	for (auto i : order) {
		auto& c = controls[i];
		c.setting = c.info.id % CONTROLLER;
		while (by_setting.count (c.setting)) c.setting = (c.setting + 1) % CONTROLLER;
		by_setting[c.setting] = i;
	}
	read_values ();
}

void Clap::read_values () {
	std::lock_guard<std::recursive_mutex> guard (audio);
	for (auto& c : controls) {
		double value = c.info.default_value;
		params->get_value (plugin, c.info.id, &value);
		c.value = c.normal (value);
	}
}

std::string Clap::about () {
	std::string names;
	for (auto& name : outputs) names += (names.empty () ? "" : ",") + quoted (name);
	bool shows = gui && *VIEW_TYPE && gui->is_api_supported (plugin, CLAP_WINDOW, false);
	if (!shows) gui = nullptr;
	return "\"plugin\":" + std::to_string (number) + ",\"name\":" + quoted (clean (plugin->desc->name)) + ",\"vendor\":" + quoted (clean (plugin->desc->vendor)) +
		",\"version\":" + quoted (clean (plugin->desc->version)) + ",\"outputs\":[" + names + "],\"latency\":" + std::to_string (latency) +
		",\"side\":" + (side () ? "true" : "false") + ",\"parameters\":" + std::to_string (controls.size ()) + ",\"window\":" + (shows ? "true}" : "false}");
}

void Clap::close () {
	if (!plugin) return;
	if (window) gui->destroy (plugin);
	window = nullptr;
	{
		Role role (*this);
		stop ();
	}
	auto* gone = plugin;
	use_clap_system (nullptr);
	plugin = nullptr;
	gone->destroy (gone);
}

// ---- What the plugin says about its settings

/** One event that comes out of the plugin, with `audio`. */
void Clap::hear (const clap_event_header_t& event) {
	if (event.space_id != CLAP_CORE_EVENT_SPACE_ID) return;
	bool value = event.type == CLAP_EVENT_PARAM_VALUE, begins = event.type == CLAP_EVENT_PARAM_GESTURE_BEGIN;
	if (!value && !begins && event.type != CLAP_EVENT_PARAM_GESTURE_END) return;
	auto id = value ? reinterpret_cast<const clap_event_param_value_t&> (event).param_id : reinterpret_cast<const clap_event_param_gesture_t&> (event).param_id;
	auto found = by_id.find (id);
	if (found == by_id.end () || !controls[found->second].writable ()) return;
	auto& control = controls[found->second];
	if (value) {
		// Some plugins repeat what a lane has just told them.
		if (led.count (control.setting) && !held.count (control.setting)) return;
		changed[control.setting] = control.value = control.normal (reinterpret_cast<const clap_event_param_value_t&> (event).value);
		return;
	}
	if (begins ? !held.insert (control.setting).second : !held.count (control.setting)) return;
	tell_changes ();
	if (!begins) held.erase (control.setting);
	send_event (begins ? "touch" : "release", one_setting (control.setting, control.value));
}
/** Tells the page the last value of each, as a knob that is turned says many within one piece of audio. */
void Clap::tell_changes () {
	for (auto& [setting, value] : changed) edited (one_setting (setting, value));
	changed.clear ();
}

/** A knob has moved in the window, and there may be no audio for a while. */
void Clap::flush () {
	if (!params) return;
	Role role (*this);
	led.clear ();
	const clap_input_events_t nothing {nullptr, [] (const clap_input_events_t*) -> uint32_t { return 0; },
		[] (const clap_input_events_t*, uint32_t) -> const clap_event_header_t* { return nullptr; }};
	clap_output_events_t out {this, [] (const clap_output_events_t* to, const clap_event_header_t* event) { static_cast<Clap*> (to->ctx)->hear (*event); return true; }};
	params->flush (plugin, &nothing, &out);
	tell_changes ();
}

// ---- Audio

template <typename T> T made (uint16_t type, uint32_t at) {
	T event {};
	event.header = {sizeof (T), at, CLAP_CORE_EVENT_SPACE_ID, type, 0};
	return event;
}

/** Turns a MIDI controller into what this plugin understands. */
void Clap::wheel (uint32_t controller, double value, uint32_t at) {
	Event event {};
	if (midi_notes) {
		auto midi = made<clap_event_midi_t> (CLAP_EVENT_MIDI, at);
		auto seven = static_cast<uint8_t> (std::lround (value * 127));
		if (controller == 129) {
			auto bend = std::min (16383L, std::lround (value * 16384));
			midi.data[0] = 0xE0, midi.data[1] = bend & 127, midi.data[2] = static_cast<uint8_t> (bend >> 7);
		} else if (controller == 128) midi.data[0] = 0xD0, midi.data[1] = seven;
		else if (controller < 128) midi.data[0] = 0xB0, midi.data[1] = static_cast<uint8_t> (controller), midi.data[2] = seven;
		else return;
		event.midi = midi;
	} else if (clap_notes && (controller == 128 || controller == 129)) {
		auto all = made<clap_event_note_expression_t> (CLAP_EVENT_NOTE_EXPRESSION, at);
		all.expression_id = controller == 129 ? CLAP_NOTE_EXPRESSION_TUNING : CLAP_NOTE_EXPRESSION_PRESSURE;
		all.note_id = all.port_index = all.channel = all.key = -1;
		all.value = controller == 129 ? (value * 2 - 1) * BEND : value;
		event.expression = all;
	} else return;
	events.push_back (event);
}

/** Gives the plugin the course of one line in `count` frames. The first value is always said, as the plugin may have been told another one. */
void Clap::lead (Line& line, uint32_t from, uint32_t count) {
	double last = -1;
	auto known = by_setting.find (line.setting);
	for (uint32_t at = from; at < from + count;) {
		double value = line.at (at);
		if (value != last) {
			if (line.setting >= CONTROLLER) wheel (line.setting - CONTROLLER, value, at - from);
			else {
				auto& control = controls[known->second];
				Event event {};
				event.value = made<clap_event_param_value_t> (CLAP_EVENT_PARAM_VALUE, at - from);
				event.value.param_id = control.info.id;
				event.value.cookie = control.info.cookie;
				event.value.note_id = event.value.port_index = event.value.channel = event.value.key = -1;
				event.value.value = control.plain (value);
				control.value = value;
				events.push_back (event);
			}
		}
		last = value;
		at = (at / STEP + 1) * STEP;
		if (line.next < line.count) at = std::min (at, line.points[line.next].at);
	}
}

void Clap::process (Bytes& message) {
	Sound sound;
	auto* wrong = sound.read (message);
	auto& head = sound.head;
	auto refuse = [&] (const std::string& why) { pipe.send (failure (std::to_string (head.re), why)); };
	if (wrong) return refuse (wrong);
	Role role (*this);
	if (!fault.empty ()) return refuse (fault);
	const auto pairs = head.kind == PAIR_AUDIO ? static_cast<uint32_t> (outputs.size ()) : 1;
	const uint32_t frames = head.frames;
	// The answer holds only the audio. The first two channels are still in place.
	message.resize (sizeof head + frames * 2 * pairs * sizeof (float));
	auto* samples = reinterpret_cast<float*> (message.data () + sizeof head);
	head.count = edits;
	head.extra = head.kind == PAIR_AUDIO ? pairs : 0;
	// A setting that the plugin no longer has does nothing.
	auto& lines = sound.lines;
	lines.erase (std::remove_if (lines.begin (), lines.end (), [&] (Line& l) {
		if (l.setting >= CONTROLLER) return !keys ();
		auto known = by_setting.find (l.setting);
		return known == by_setting.end () || !controls[known->second].movable ();
	}), lines.end ());
	led.clear ();
	for (auto& l : lines) if (l.setting < CONTROLLER) led.insert (l.setting);
	if (!processing && !(processing = plugin->start_processing (plugin))) return refuse ("The plugin could not be switched on");

	auto next = sound.notes.begin ();
	for (uint32_t from = 0, count; from < frames; from += count) {
		count = sound.piece (from);
		events.clear ();
		for (auto& l : lines) lead (l, from, count);
		for (; keys () && next != sound.notes.end () && next->at < from + count; next++) {
			Event event {};
			bool down = next->velocity > 0;
			if (clap_notes) {
				event.note = made<clap_event_note_t> (down ? CLAP_EVENT_NOTE_ON : CLAP_EVENT_NOTE_OFF, next->at - from);
				event.note.note_id = -1;
				event.note.key = static_cast<int16_t> (next->key);
				event.note.velocity = next->velocity;
			} else {
				event.midi = made<clap_event_midi_t> (CLAP_EVENT_MIDI, next->at - from);
				event.midi.data[0] = down ? 0x90 : 0x80;
				event.midi.data[1] = static_cast<uint8_t> (next->key);
				// 0 would let the key go.
				event.midi.data[2] = down ? static_cast<uint8_t> (std::max (1L, std::lround (next->velocity * 127))) : 0;
			}
			events.push_back (event);
		}
		std::stable_sort (events.begin (), events.end (), [] (const Event& a, const Event& b) { return a.header.time < b.header.time; });

		auto now = sound.moment (from, rate);
		auto beats = [] (double x) { return static_cast<clap_beattime> (std::llround (x * CLAP_BEATTIME_FACTOR)); };
		auto place = made<clap_event_transport_t> (CLAP_EVENT_TRANSPORT, 0);
		place.flags = CLAP_TRANSPORT_HAS_TEMPO | CLAP_TRANSPORT_HAS_BEATS_TIMELINE | CLAP_TRANSPORT_HAS_SECONDS_TIMELINE | CLAP_TRANSPORT_HAS_TIME_SIGNATURE | CLAP_TRANSPORT_IS_PLAYING;
		place.tempo = now.tempo;
		// 2^31 parts of a beat fit into 64 bits for four thousand million beats.
		double most = 1e9;
		place.song_pos_beats = beats (std::clamp (now.beat, -most, most));
		place.song_pos_seconds = static_cast<clap_sectime> (std::llround (std::clamp ((head.at + from) / rate, -most, most) * CLAP_SECTIME_FACTOR));
		place.bar_start = beats (std::clamp (now.bar, -most, most));
		place.bar_number = static_cast<int32_t> (std::clamp (now.bar * now.denominator / (4.0 * now.numerator), -most, most));
		place.tsig_num = static_cast<uint16_t> (now.numerator);
		place.tsig_denom = static_cast<uint16_t> (now.denominator);

		if (!ins.infos.empty ()) for (int c = 0; c < 2; c++) memcpy (ins.buffers[0].data32[c], samples + c * frames + from, count * sizeof (float));
		if (uint32_t channels = side ()) {
			bool heard = listens && !sound.second.empty ();
			for (uint32_t c = 0; c < channels; c++) {
				auto* to = ins.buffers[1].data32[c];
				for (uint32_t i = 0; i < count; i++) {
					if (!heard) { to[i] = 0; continue; }
					float left = sound.second[from + i], right = sound.second[frames + from + i];
					// One channel gets both sides.
					to[i] = channels == 1 ? (left + right) / 2 : c ? right : left;
				}
			}
			ins.buffers[1].constant_mask = heard ? 0 : (uint64_t (1) << channels) - 1;
		}
		for (auto& b : outs.buffers) b.constant_mask = 0;

		const clap_input_events_t in {&events, [] (const clap_input_events_t* of) { return static_cast<uint32_t> (static_cast<std::vector<Event>*> (of->ctx)->size ()); },
			[] (const clap_input_events_t* of, uint32_t i) -> const clap_event_header_t* { return &(*static_cast<std::vector<Event>*> (of->ctx))[i].header; }};
		clap_output_events_t out {this, [] (const clap_output_events_t* to, const clap_event_header_t* event) { static_cast<Clap*> (to->ctx)->hear (*event); return true; }};
		clap_process_t work {steady, count, &place, ins.buffers.data (), outs.buffers.data (), static_cast<uint32_t> (ins.buffers.size ()), static_cast<uint32_t> (outs.buffers.size ()), &in, &out};
		bool done = plugin->process (plugin, &work) != CLAP_PROCESS_ERROR;
		steady += count;
		tell_changes ();
		if (!done) return refuse ("The plugin did not process the audio");
		for (uint32_t c = 0; c < pairs * 2; c++) memcpy (samples + c * frames + from, outs.buffers[c / 2].data32[c % 2], count * sizeof (float));
	}
	// One broken sample would stay in the song for good.
	for (uint32_t i = 0; i < frames * 2 * pairs; i++) if (!std::isfinite (samples[i])) samples[i] = 0;
	memcpy (message.data (), &head, sizeof head);
	pipe.send (Pipe::BINARY, message.data (), message.size ());
}

void Clap::serve () {
	// Tails that fade towards nothing would otherwise become very slow to compute.
	prepare_sound_thread ();
	Pipe::Type type;
	Bytes message;
	while (pipe.receive (type, message)) {
		if (type == Pipe::TEXT) {
			std::string text (message.begin (), message.end ());
			if (text == "0 close") break;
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

std::string Clap::load (const Head& head, const Bytes& bytes) {
	size_t size = bytes.size () - sizeof head;
	if (head.kind != STATE || !size || size > MAX_STATE) return "The settings are not right";
	struct Rest { const unsigned char* at; size_t left; } rest {bytes.data () + sizeof head, size};
	const clap_istream_t stream {&rest, [] (const clap_istream_t* from, void* to, uint64_t most) -> int64_t {
		auto& rest = *static_cast<Rest*> (from->ctx);
		auto count = static_cast<size_t> (std::min<uint64_t> (most, rest.left));
		memcpy (to, rest.at, count);
		rest.at += count;
		rest.left -= count;
		return static_cast<int64_t> (count);
	}};
	std::lock_guard<std::recursive_mutex> guard (audio);
	quiet = true;
	bool done = state && state->load (plugin, &stream);
	quiet = false;
	read_values ();
	return done ? "" : "The plugin did not accept these settings";
}

bool Clap::save (Bytes& into) {
	const clap_ostream_t stream {&into, [] (const clap_ostream_t* to, const void* data, uint64_t size) -> int64_t {
		auto& into = *static_cast<Bytes*> (to->ctx);
		if (size > MAX_STATE + sizeof (Head) - into.size ()) return -1;
		auto* from = static_cast<const unsigned char*> (data);
		into.insert (into.end (), from, from + size);
		return static_cast<int64_t> (size);
	}};
	std::lock_guard<std::recursive_mutex> guard (audio);
	return state && state->save (plugin, &stream) && into.size () > sizeof (Head);
}

/** What a lane may move, as JSON without its first brace. */
std::string Clap::settings () {
	std::string list;
	read_values ();
	for (auto& c : controls) {
		if (!c.movable () || c.info.flags & CLAP_PARAM_IS_HIDDEN) continue;
		list += (list.empty () ? "" : ",") + ("{\"id\":" + std::to_string (c.setting)) + ",\"name\":" + quoted (c.name) + ",\"value\":" + number_text (c.value) + "}";
	}
	return "\"settings\":[" + list + "]}";
}

/** How the plugin writes some values of a setting. */
std::string Clap::texts (std::stringstream& words) {
	uint32_t setting = 0;
	std::string list;
	words >> setting;
	auto known = by_setting.find (setting);
	int count = 0;
	for (double value; count < 1024 && words >> value; count++) {
		char text[256] {};
		if (known != by_setting.end () && value >= 0 && value <= 1) {
			auto& c = controls[known->second];
			if (!params->value_to_text (plugin, c.info.id, c.plain (value), text, sizeof text)) text[0] = 0;
		}
		text[sizeof text - 1] = 0;
		list += (list.empty () ? "" : ",") + quoted (text);
	}
	return "\"texts\":[" + list + "]}";
}

void Clap::request (const std::string& text) {
	std::stringstream stream (text);
	std::string re, word;
	stream >> re >> word;
	auto ok = "{\"re\":" + re + "}";
	if (word == "show") {
		pipe.send (show () ? ok : failure (re, "This plugin has no window"));
	} else if (word == "hide") {
		if (window) { gui->hide (plugin); window->hide (); }
		pipe.send (ok);
	} else if (word == "settings") {
		pipe.send ("{\"re\":" + re + "," + settings ());
	} else if (word == "text") {
		pipe.send ("{\"re\":" + re + "," + texts (stream));
	} else if (word == "follow") {
		// The window and the sound of a CLAP plugin have the same settings, so the window cannot show others without a change of the sound.
		pipe.send (ok);
	} else if (word == "listen") {
		std::string on;
		stream >> on;
		{
			Role role (*this);
			if (side () && listens != (on == "1")) { listens = on == "1"; plugin->reset (plugin); }
		}
		pipe.send (side () || on != "1" ? ok : failure (re, "This plugin has no second input"));
	} else if (word == "reset") {
		{
			Role role (*this);
			if (active) plugin->reset (plugin);
		}
		pipe.send (ok);
	} else if (word == "state") {
		Head head {STATE, static_cast<uint32_t> (strtoul (re.c_str (), nullptr, 10)), number, 0, 0, 0, 0, 0, 0};
		Bytes answer (sizeof head);
		memcpy (answer.data (), &head, sizeof head);
		if (save (answer)) pipe.send (Pipe::BINARY, answer.data (), answer.size ());
		else pipe.send (failure (re, "The plugin did not give its settings"));
	}
}

// ---- The window

/** Gives the window the size that the plugin has. */
void Clap::fit () {
	uint32_t width = 0, height = 0;
	if (gui->get_size (plugin, &width, &height)) window->resize (static_cast<int> (width), static_cast<int> (height));
}

bool Clap::show () {
	if (!gui) return false;
	if (!window) {
		if (!gui->create (plugin, CLAP_WINDOW, false)) return false;
		window = PluginWindow::make (std::string (plugin->desc->name) + " - Bloodline", gui->can_resize (plugin), {
			[this] { gui->hide (plugin); send_event ("hidden"); },
			[this] (int width, int height) { gui->set_size (plugin, static_cast<uint32_t> (width), static_cast<uint32_t> (height)); },
			[this] (int& width, int& height) {
				auto wide = static_cast<uint32_t> (width), high = static_cast<uint32_t> (height);
				if (!gui->adjust_size (plugin, &wide, &high)) return false;
				width = static_cast<int> (wide), height = static_cast<int> (high);
				return true;
			},
			[this] (float scale) { gui->set_scale (plugin, scale); fit (); },
			[this] (bool shift) { send_event ("space", shift ? ",\"shift\":true" : ""); }
		});
		bool shown = window != nullptr;
		if (shown) {
			if (float scale = window->scale ()) gui->set_scale (plugin, scale);
			fit ();
			auto parent = clap_parent (window->parent ());
			shown = gui->set_parent (plugin, &parent);
		}
		if (!shown) {
			gui->destroy (plugin);
			window = nullptr;
			return false;
		}
	}
	gui->show (plugin);
	window->show ();
	return true;
}

/** One line for each plugin of a file, as `run_scan` writes them for VST3. */
std::string list_plugins (const clap_plugin_factory_t* factory) {
	std::string text;
	each_plugin (factory, [&] (const clap_plugin_descriptor_t& about) {
		bool instrument = false, effect = false, notes = false;
		std::string kinds;
		for (auto* f = about.features; f && *f; f++) {
			std::string feature = clean (*f);
			if (feature == CLAP_PLUGIN_FEATURE_INSTRUMENT) { instrument = true; continue; }
			if (feature == CLAP_PLUGIN_FEATURE_AUDIO_EFFECT) { effect = true; continue; }
			if (feature == CLAP_PLUGIN_FEATURE_NOTE_EFFECT || feature == CLAP_PLUGIN_FEATURE_NOTE_DETECTOR) notes = true;
			// Names with a colon are a maker's own.
			if (feature.find (':') != std::string::npos) continue;
			// The words that VST3 has for these, so that both kinds of plugins stand together.
			if (feature == CLAP_PLUGIN_FEATURE_SYNTHESIZER) feature = "Synth";
			if (feature == CLAP_PLUGIN_FEATURE_EQUALIZER) feature = "EQ";
			if (feature[0] >= 'a' && feature[0] <= 'z') feature[0] = static_cast<char> (feature[0] - 'a' + 'A');
			kinds += (kinds.empty () ? "" : ", ") + feature;
		}
		// These only send notes on, and a track has nowhere to put them.
		if (notes && !instrument && !effect) return;
		text += page_id (about.id) + "\t" + clean (about.name) + "\t" + clean (about.vendor) + "\t" + clean (about.version) + "\t" + (instrument ? "1" : "0") + "\t" + kinds + "\n";
	});
	return text;
}

} // namespace

int run_clap (Pipe& pipe, const std::vector<std::string>& arguments) {
	main_thread = std::this_thread::get_id ();
	std::string why;
	auto* factory = open_file_of (arguments.back (), why);
	bool opens = arguments[0] == "plugin";
	if (!factory) {
		pipe.send (opens ? Pipe::BROKEN : Pipe::REFUSED, why.data (), why.size ());
		return 1;
	}
	if (!opens) {
		pipe.send (list_plugins (factory));
		return 0;
	}
	auto& re = arguments[2];
	static Clap clap (pipe, static_cast<uint32_t> (strtoul (arguments[1].c_str (), nullptr, 10)));
	why = clap.open (factory, arguments[3], strtod (arguments[4].c_str (), nullptr));
	if (!why.empty ()) {
		auto text = failure (re, why);
		pipe.send (Pipe::REFUSED, text.data (), text.size ());
		return 1;
	}
	pipe.send ("{\"re\":" + re + "," + clap.about ());
	std::thread audio ([&] { clap.serve (); });
	run_main ();
	clap.close ();
	audio.join ();
	return 0;
}
