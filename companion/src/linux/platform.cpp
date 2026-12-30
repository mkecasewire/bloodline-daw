// What `platform.h` asks for on Linux: not yet, so everything fails.
#include "../platform.h"
#include "pluginterfaces/gui/iplugview.h"

const char* const SYSTEM = "Linux";

bool write_all (Stream, const void*, size_t) { return false; }
bool read_all (Stream, void*, size_t) { return false; }
void close_stream (Stream) {}
std::unique_ptr<Process> Process::start (const std::vector<std::string>&, Stream&, Stream&) { return nullptr; }

// Pages must never be let in with keys made of these.
Bytes random_bytes (size_t) { abort (); }
Bytes sha1 (const std::string&) { abort (); }
Bytes sha256 (const std::string&) { abort (); }

std::string data_folder () { return ""; }
FILE* open_file (const std::string&, const char*) { return nullptr; }
void remove_file (const std::string&) {}
std::string last_name (const std::string& path) { return path.substr (path.rfind ('/') + 1); }
std::vector<std::string> plugin_paths () { return {}; }
uint64_t changed_at (const std::string&) { return 0; }

Socket listen_at (int) { return NO_SOCKET; }
Socket accept_from (Socket) { return NO_SOCKET; }
bool send_all (Socket, const void*, size_t) { return false; }
bool receive_all (Socket, void*, size_t) { return false; }
void set_patience (Socket, int) {}
void end_socket (Socket) {}
void close_socket (Socket) {}

void start_main () {}
void post_to_main (std::function<void ()>) {}
void post_to_main_after_drawing (int, std::function<void ()>) {}
void do_on_main (const std::function<void ()>&) {}
void run_main () {}
void stop_main () {}
void prepare_sound_thread () {}

const char* const VIEW_TYPE = Steinberg::kPlatformTypeX11EmbedWindowID;
std::unique_ptr<PluginWindow> PluginWindow::make (const std::string&, bool, PluginWindowEvents) { return nullptr; }
void* frame_interface (const char*) { return nullptr; }

void show_status (const Shown&) {}
bool ask_user (const std::string&) { return false; }
void tell_user (const std::string&) {}
std::string choose_folder (const std::string&) { return ""; }
