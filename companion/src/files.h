// Reading the audio files that a song names, and finding Live sets.
#pragma once
#include "common.h"
#include <functional>

/** Live sound shares the connection, so a file comes in parts that hold it up for a moment only. */
constexpr size_t PART = 256u << 10;

/** Both are false alike for a file that is missing, is not audio or must not be read, so that nobody can look for files. */
bool audio_size (const std::string& path, uint64_t& size);
/** Up to `PART` bytes from `at` on, none after the end. */
bool audio_part (const std::string& path, uint64_t at, Bytes& part);
/** Whether sets may be read. Off until this is called with true. */
void allow_sets (bool on);
/** Looks for `.als` files on the drives of this computer, in the music, documents and desktop folders first. `give` gets them as JSON objects with commas between, often none, and
 *  ends the search by returning false. */
void find_sets (const std::function<bool (const std::string&)>& give);
