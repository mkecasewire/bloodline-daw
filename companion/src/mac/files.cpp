// Audio files, Live sets and folders of sounds: not yet, so there are none.
#include "../files.h"

bool audio_size (const std::string&, uint64_t&) { return false; }
bool audio_part (const std::string&, uint64_t, Bytes&) { return false; }
void allow_sets (bool) {}
void find_sets (const std::function<bool (const std::string&)>&) {}
bool is_folder (const std::string&) { return false; }
bool list_samples (const std::string&, const std::function<bool (const std::string&)>&) { return false; }
bool sample_size (const std::string&, const std::string&, uint64_t&) { return false; }
bool sample_part (const std::string&, const std::string&, uint64_t, Bytes&) { return false; }
