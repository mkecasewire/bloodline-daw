// What clap.cpp needs from the system beside platform.h.
#pragma once
#include <clap/clap.h>
#include <string>

/** Loads the file and returns its entry point, before `init`. Null, and `why`, if it is none. It stays loaded. */
const clap_plugin_entry_t* load_clap (const std::string& path, std::string& why);
/** The kind of window that plugins are shown in here, and one of `PluginWindow::parent` in that form. */
extern const char* const CLAP_WINDOW;
clap_window_t clap_parent (void* parent);
/** An extension of the host that only this system has, such as timers, or null. */
const void* clap_system_extension (const char* id);
/** Whose timers these are: the one plugin of this process, before its `init`. Null forgets all that it has left there. */
void use_clap_system (const clap_plugin_t* plugin);
