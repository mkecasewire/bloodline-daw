// Loads CLAP plugins on Windows. A plugin has timers of its own there, so the host offers none.
#include "system.h"
#include "../clap_system.h"
#include "../platform.h"

const clap_plugin_entry_t* load_clap (const std::string& path, std::string& why) {
	// The plugin may bring libraries, which lie beside it and not beside this program.
	HMODULE file = LoadLibraryExW (widen (path).c_str (), nullptr, LOAD_WITH_ALTERED_SEARCH_PATH);
	if (!file) {
		wchar_t text[512] {};
		FormatMessageW (FORMAT_MESSAGE_FROM_SYSTEM | FORMAT_MESSAGE_IGNORE_INSERTS, nullptr, GetLastError (), 0, text, 512, nullptr);
		why = narrow (text);
		// Windows leaves this place for the name of the file.
		if (auto at = why.find ("%1"); at != std::string::npos) why.replace (at, 2, last_name (path));
		return nullptr;
	}
	auto* entry = reinterpret_cast<const clap_plugin_entry_t*> (reinterpret_cast<void*> (GetProcAddress (file, "clap_entry")));
	if (!entry) why = "It holds no CLAP plugin";
	return entry;
}

const char* const CLAP_WINDOW = CLAP_WINDOW_API_WIN32;
clap_window_t clap_parent (void* parent) {
	clap_window_t window {};
	window.api = CLAP_WINDOW;
	window.win32 = parent;
	return window;
}

const void* clap_system_extension (const char*) { return nullptr; }
void use_clap_system (const clap_plugin_t*) {}
