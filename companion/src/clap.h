// CLAP plugins. The process that holds one speaks as plugin.cpp does for VST3, so nothing else needs to know the difference.
#pragma once
#include "common.h"

/** Whether a file is a CLAP plugin, by its name. */
inline bool is_clap (const std::string& path) { return path.size () > 5 && !path.compare (path.size () - 5, 5, ".clap"); }
/** What `run_helper` does for such a file, which is the last of the arguments. */
int run_clap (Pipe& pipe, const std::vector<std::string>& arguments);
