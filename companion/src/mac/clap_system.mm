// Loads CLAP plugins on macOS, where each is a bundle. A plugin has timers of its own there, so the host offers none.
#import <Cocoa/Cocoa.h>
#include "../clap_system.h"

const clap_plugin_entry_t* load_clap (const std::string& path, std::string& why) {
	@autoreleasepool {
		NSURL* place = [NSURL fileURLWithFileSystemRepresentation:path.c_str () isDirectory:YES relativeToURL:nil];
		// It is never released, as the plugin stays loaded.
		CFBundleRef bundle = CFBundleCreate (nullptr, (__bridge CFURLRef) place);
		if (!bundle) return nullptr;
		CFErrorRef wrong = nullptr;
		if (!CFBundleLoadExecutableAndReturnError (bundle, &wrong)) {
			// It names the plugin, but not the folder it is in.
			if (NSError* error = CFBridgingRelease (wrong)) why = error.localizedDescription.UTF8String;
			return nullptr;
		}
		auto* entry = static_cast<const clap_plugin_entry_t*> (CFBundleGetDataPointerForName (bundle, CFSTR ("clap_entry")));
		if (!entry) why = "It holds no CLAP plugin";
		return entry;
	}
}

const char* const CLAP_WINDOW = CLAP_WINDOW_API_COCOA;
clap_window_t clap_parent (void* parent) {
	clap_window_t window {};
	window.api = CLAP_WINDOW;
	window.cocoa = parent;
	return window;
}

const void* clap_system_extension (const char*) { return nullptr; }
void use_clap_system (const clap_plugin_t*) {}
