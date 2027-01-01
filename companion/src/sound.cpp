#include "sound.h"
#include <algorithm>
#include <cmath>

double Line::at (uint32_t frame) {
	while (next < count && points[next].at <= frame) next++;
	if (!next) return points[0].value;
	auto& a = points[next - 1];
	if (next == count) return a.value;
	auto& b = points[next];
	return a.value + (b.value - a.value) * (frame - a.at) / (b.at - a.at);
}

/** Whether a bar may last so many beats: from one sixteenth to 64 beats. Not a number is never right. */
static bool is_bar (double beats) {
	return beats >= 0.25 && beats <= 64;
}

/** Takes the rows of the clock out of the lines. False if they do not fit together. */
bool Sound::read_places () {
	auto first = std::find_if (lines.begin (), lines.end (), [] (Line& l) { return l.setting >= CLOCK; });
	if (first == lines.end ()) return true;
	if (lines.end () - first != 4) return false;
	for (uint32_t row = 0; row < 4; row++) if (first[row].setting != CLOCK + row || first[row].count != first->count) return false;
	for (uint32_t i = 0; i < first->count; i++) {
		for (int row = 1; row < 4; row++) if (first[row].points[i].at != first->points[i].at) return false;
		Place p {first->points[i].at, first[0].points[i].value, first[1].points[i].value, first[2].points[i].value, first[3].points[i].value};
		if (p.tempo < 1 || p.tempo > 1000 || !is_bar (p.beats_per_bar)) return false;
		places.push_back (p);
	}
	lines.erase (first, lines.end ());
	return places.front ().at == 0;
}

const char* Sound::read (const Bytes& message) {
	memcpy (&head, message.data (), sizeof head);
	bool sound = std::isfinite (head.at) && std::fabs (head.at) < 1e12 && head.bpm >= 1 && head.bpm <= 1000 && is_bar (head.beats_per_bar);
	uint32_t inputs = head.kind == SIDE_AUDIO ? 4 : 2;
	if (!sound || !head.frames || head.frames > MAX_FRAMES || head.extra > MAX_NOTES || head.count > MAX_MOVES ||
		message.size () != sizeof head + head.frames * inputs * sizeof (float) + head.extra * sizeof (Note) + head.count * sizeof (Move)) return "The audio message is not right";

	auto* samples = reinterpret_cast<const float*> (message.data () + sizeof head);
	second.assign (samples + head.frames * 2, samples + head.frames * inputs);
	notes.resize (head.extra);
	if (head.extra) memcpy (notes.data (), samples + head.frames * inputs, head.extra * sizeof (Note));
	uint32_t latest = 0;
	for (auto& n : notes) {
		if (n.at < latest || n.at >= head.frames || n.key > 127 || !(n.velocity >= 0 && n.velocity <= 1)) return "The notes are not right";
		latest = n.at;
	}
	moves.resize (head.count);
	if (head.count) memcpy (moves.data (), message.data () + sizeof head + head.frames * inputs * sizeof (float) + head.extra * sizeof (Note), head.count * sizeof (Move));
	for (auto& m : moves) {
		bool more = !lines.empty () && lines.back ().points->setting == m.setting;
		if (m.at >= head.frames || !(m.value >= 0 && m.value <= (m.setting < CLOCK ? 1 : 1e9)) || (more && m.at <= (&m - 1)->at)) return "The moves are not right";
		if (more) lines.back ().count++; else lines.push_back ({&m, 1, m.setting});
	}
	return read_places () ? nullptr : "The tempo is not right";
}

const Place* Sound::place (uint32_t frame) const {
	auto next = std::upper_bound (places.begin (), places.end (), frame, [] (uint32_t at, const Place& p) { return at < p.at; });
	return next == places.begin () ? nullptr : &*(next - 1);
}

uint32_t Sound::piece (uint32_t from) const {
	uint32_t count = std::min<uint32_t> (BLOCK, head.frames - from);
	auto* now = place (from);
	return now && now != &places.back () ? std::min (count, now[1].at - from) : count;
}

Moment Sound::moment (uint32_t frame, double rate) const {
	double tempo = head.bpm, beats = head.beats_per_bar, bar = 0, beat = (head.at + frame) / rate * tempo / 60;
	if (auto* now = place (frame)) {
		tempo = now->tempo, beats = now->beats_per_bar, bar = now->bar;
		beat = now->beat + (frame - now->at) / rate * tempo / 60;
	}
	bar += std::floor ((beat - bar) / beats) * beats;
	// A bar can end in half or a quarter of a beat, as in 7/8 and 5/16.
	int denominator = 4;
	for (; beats != std::floor (beats) && denominator < 16; beats *= 2) denominator *= 2;
	return {tempo, beat, bar, static_cast<int> (beats), denominator};
}
