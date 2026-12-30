// What every part of the companion shares. The protocol is described in docs/design/companion.md.
#pragma once
#include <winsock2.h>
#include <windows.h>
#include <cstdint>
#include <cstring>
#include <mutex>
#include <string>
#include <vector>

using Bytes = std::vector<unsigned char>;

constexpr int PORT = 47813;
constexpr size_t MAX_STATE = 16u << 20;
constexpr uint32_t MAX_FRAMES = 65536;
constexpr uint32_t MAX_NOTES = 16384;
constexpr uint32_t MAX_MOVES = 65536;
constexpr size_t MAX_MESSAGE = MAX_STATE + 1024;

/** The start of every binary message. */
struct Head {
	uint32_t kind, re, plugin, frames;
	double at, bpm, beats_per_bar;
	uint32_t count, extra;
};
static_assert (sizeof (Head) == 48, "the page expects 48 bytes");
/** In an audio message, `Head::extra` of these follow the audio, two channels or four with a second input, in order of `at`. */
struct Note {
	uint32_t at, key;
	float velocity; // 0 lets the key go
	uint32_t zero;
};
static_assert (sizeof (Note) == 16, "the page sends 16 bytes");
/** `Head::count` of these follow the notes: points of straight lines, for one setting after the other and in order of `at`. */
struct Move {
	uint32_t at, setting;
	double value;
};
static_assert (sizeof (Move) == 16, "the page sends 16 bytes");
/** A `Move::setting` from here on is a MIDI controller: 1 modulation, 64 pedal, 128 pressure, 129 bend. VST3 keeps these numbers for hosts. */
constexpr uint32_t CONTROLLER = 0x80000000;
/** From here on there are four rows that say where the song is: tempo, beat, the beat its bar began on, and beats in a bar. */
constexpr uint32_t CLOCK = CONTROLLER + 0x10000;
enum Kind : uint32_t { AUDIO = 1, STATE = 2, VST2_STATE = 3, /* 4 is part of a file */ SIDE_AUDIO = 5 };

std::string narrow (const std::wstring& text);
std::wstring widen (const std::string& text);
/** Text as a JSON string, with its quotes. */
std::string quoted (const std::string& text);
std::string failure (const std::string& re, const std::string& why);

/** Messages through a pair of pipes between the companion and one of its processes. */
struct Pipe {
	enum Type : uint32_t { TEXT = 1, BINARY = 2, REFUSED = 3 /* text, and the process is about to end */ };
	HANDLE in {nullptr}, out {nullptr};
	std::mutex lock;

	bool send (Type type, const void* data, size_t size);
	bool send (const std::string& text) { return send (TEXT, text.data (), text.size ()); }
	/** Waits for a message. False once the other side is gone. */
	bool receive (Type& type, Bytes& data);
	void close ();
};

/** Runs as the process of one plugin, or of one file while scanning. */
int run_plugin (Pipe& pipe, uint32_t number, const std::string& re, const std::wstring& path, const std::string& id, double rate);
int run_scan (Pipe& pipe, const std::wstring& path);
