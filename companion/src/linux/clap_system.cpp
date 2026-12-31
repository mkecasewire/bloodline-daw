// Loads CLAP plugins on Linux, and gives them timers and descriptors in the loop that plugin_window.cpp has for VST3 plugins.
#include "../clap_system.h"
#include "../platform.h"
#include "pluginterfaces/gui/iplugview.h"
#include <algorithm>
#include <cstring>
#include <dlfcn.h>
#include <memory>
#include <vector>

using namespace Steinberg;

const clap_plugin_entry_t* load_clap (const std::string& path, std::string& why) {
	void* file = dlopen (path.c_str (), RTLD_NOW | RTLD_LOCAL);
	if (!file) {
		const char* said = dlerror ();
		why = said ? said : "";
		// Pages do not learn where a file is.
		for (size_t at; (at = why.find (path + ": ")) != std::string::npos;) why.erase (at, path.size () + 2);
		for (size_t at; (at = why.find (path)) != std::string::npos;) why.erase (at, path.size ());
		return nullptr;
	}
	auto* entry = static_cast<const clap_plugin_entry_t*> (dlsym (file, "clap_entry"));
	if (!entry) why = "It holds no CLAP plugin";
	return entry;
}

const char* const CLAP_WINDOW = CLAP_WINDOW_API_X11;
clap_window_t clap_parent (void* parent) {
	clap_window_t window {};
	window.api = CLAP_WINDOW;
	window.x11 = reinterpret_cast<clap_xwnd> (parent);
	return window;
}

namespace {

const clap_plugin_t* plugin;

/** What the loop calls when a timer or a descriptor of the plugin is due. It lives as long as the process. */
struct Waiting : Linux::ITimerHandler, Linux::IEventHandler {
	clap_id timer {CLAP_INVALID_ID};
	int fd {-1};

	void PLUGIN_API onTimer () override {
		auto* to = static_cast<const clap_plugin_timer_support_t*> (plugin->get_extension (plugin, CLAP_EXT_TIMER_SUPPORT));
		if (to && to->on_timer) to->on_timer (plugin, timer);
	}
	void PLUGIN_API onFDIsSet (Linux::FileDescriptor ready) override {
		auto* to = static_cast<const clap_plugin_posix_fd_support_t*> (plugin->get_extension (plugin, CLAP_EXT_POSIX_FD_SUPPORT));
		if (to && to->on_fd) to->on_fd (plugin, ready, CLAP_POSIX_FD_READ);
	}
	tresult PLUGIN_API queryInterface (const TUID, void** object) override { *object = nullptr; return kNoInterface; }
	uint32 PLUGIN_API addRef () override { return 1000; }
	uint32 PLUGIN_API release () override { return 1000; }
};
std::vector<std::unique_ptr<Waiting>> waiting;
/** One may end itself while it is being called, and the loop may still look at it. */
std::vector<std::unique_ptr<Waiting>> ended;
clap_id last_timer;

Linux::IRunLoop* loop () { return static_cast<Linux::IRunLoop*> (frame_interface (Linux::IRunLoop::iid)); }

template <typename Which> bool end (Which which) {
	auto found = std::find_if (waiting.begin (), waiting.end (), [&] (auto& one) { return which (*one); });
	if (found == waiting.end ()) return false;
	if ((*found)->fd < 0) loop ()->unregisterTimer (found->get ());
	else loop ()->unregisterEventHandler (found->get ());
	ended.push_back (std::move (*found));
	waiting.erase (found);
	return true;
}

bool CLAP_ABI register_timer (const clap_host_t*, uint32_t milliseconds, clap_id* id) {
	auto one = std::make_unique<Waiting> ();
	*id = one->timer = ++last_timer;
	loop ()->registerTimer (one.get (), milliseconds);
	waiting.push_back (std::move (one));
	return true;
}
bool CLAP_ABI unregister_timer (const clap_host_t*, clap_id id) { return end ([&] (Waiting& one) { return one.fd < 0 && one.timer == id; }); }

bool CLAP_ABI register_fd (const clap_host_t*, int fd, clap_posix_fd_flags_t flags) {
	// The loop only waits until there is something to read.
	if (fd < 0 || !(flags & CLAP_POSIX_FD_READ)) return false;
	auto one = std::make_unique<Waiting> ();
	one->fd = fd;
	loop ()->registerEventHandler (one.get (), fd);
	waiting.push_back (std::move (one));
	return true;
}
bool CLAP_ABI modify_fd (const clap_host_t*, int, clap_posix_fd_flags_t flags) { return flags & CLAP_POSIX_FD_READ; }
bool CLAP_ABI unregister_fd (const clap_host_t*, int fd) { return end ([&] (Waiting& one) { return one.fd == fd; }); }

} // namespace

const void* clap_system_extension (const char* id) {
	static const clap_host_timer_support_t timers {register_timer, unregister_timer};
	static const clap_host_posix_fd_support_t descriptors {register_fd, modify_fd, unregister_fd};
	if (!strcmp (id, CLAP_EXT_TIMER_SUPPORT)) return &timers;
	return strcmp (id, CLAP_EXT_POSIX_FD_SUPPORT) ? nullptr : &descriptors;
}
void use_clap_system (const clap_plugin_t* now) {
	while (end ([] (Waiting&) { return true; })) {}
	plugin = now;
}
