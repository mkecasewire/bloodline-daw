// Reading the audio files that a song names, finding Live sets, and the folders of sounds that the user chose.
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

/** Whether a folder is on a drive of this computer, as `D:\Packs`, or `D:` for a whole drive. */
bool is_folder (const std::wstring& folder);
/** Lists the audio files in a folder and below by their names alone. `give` gets their paths from the folder on as JSON strings with
 *  commas between, often none, and ends this by returning false. False if the folder is not there. */
bool list_samples (const std::wstring& folder, const std::function<bool (const std::string&)>& give);
/** Like `audio_size` and `audio_part` for a path from the folder on. After links are followed the file must still be in the folder. */
bool sample_size (const std::wstring& folder, const std::string& path, uint64_t& size);
bool sample_part (const std::wstring& folder, const std::string& path, uint64_t at, Bytes& part);
