// An audio message of the page, taken apart and checked, for both kinds of plugins.
#pragma once
#include "common.h"

/** The most frames that a plugin gets at once. */
constexpr int BLOCK = 512;

/** The course of one setting through an audio message. */
struct Line {
	const Move* points;
	uint32_t count;
	uint32_t setting;
	uint32_t next {0};
	/** The value at a frame. Calls come in order of frame. */
	double at (uint32_t frame);
};

/** Where the song is at a frame of an audio message. It goes on from there at this tempo until the next one. */
struct Place {
	uint32_t at;
	double tempo, beat, bar, beats_per_bar;
};

/** What a plugin wants to know about a frame: `bar` is the beat its bar began on. */
struct Moment {
	double tempo, beat, bar;
	int numerator, denominator;
};

/** Everything but the first two channels, which stay in the message. `lines` point into `moves`. */
struct Sound {
	Head head;
	std::vector<float> second;
	std::vector<Note> notes;
	std::vector<Move> moves;
	std::vector<Line> lines;
	std::vector<Place> places;

	Sound () = default;
	Sound (const Sound&) = delete;
	/** Null, or what is wrong with the message. It holds a whole `Head`. */
	const char* read (const Bytes& message);
	/** How many frames from here on a plugin can get at once. */
	uint32_t piece (uint32_t from) const;
	Moment moment (uint32_t frame, double rate) const;

private:
	bool read_places ();
	const Place* place (uint32_t frame) const;
};
