// What the shared code needs from the system. Each folder `windows`, `linux` and `mac` implements it, with `files.h` and its own `main`.
// All text is UTF-8. A path is written as the system writes it.
#pragma once
#include <cstdint>
#include <cstdio>
#include <functional>
#include <memory>
#include <string>
#include <vector>

using Bytes = std::vector<unsigned char>;

/** The name of the system in sentences such as "Windows could not start the plugin". */
extern const char* const SYSTEM;

// ---- Processes

/** One end of a pipe. */
using Stream = intptr_t;
constexpr Stream NO_STREAM = -1;
/** Both go on until all is done. False once the other side is gone, which must not end this program. */
bool write_all (Stream to, const void* data, size_t size);
bool read_all (Stream from, void* data, size_t size);
void close_stream (Stream stream);

/** This program, started again as a helper. */
struct Process {
	/** `main` of the helper passes the arguments on to `run_helper`. `in` and `out` receive our ends of its pipes. It gets no other
	 *  handles of ours, or a dead helper would not be noticed, and it ends when this program does, however that happens. Null if it did not start. */
	static std::unique_ptr<Process> start (const std::vector<std::string>& arguments, Stream& in, Stream& out);
	virtual ~Process () = default;
	/** False if it still runs after this time. */
	virtual bool wait (int milliseconds) = 0;
	virtual void kill () = 0;
	/** Once it has ended. */
	virtual int exit_code () = 0;
};

// ---- Random numbers and hashes

Bytes random_bytes (size_t count);
Bytes sha1 (const std::string& text);
Bytes sha256 (const std::string& text);

// ---- Files

/** The folder for what the companion keeps, for this user alone. It is made if it is not there. */
std::string data_folder ();
/** Like `fopen` and `remove`. The path may use `/`. */
FILE* open_file (const std::string& path, const char* mode);
void remove_file (const std::string& path);
/** What a path ends with. */
std::string last_name (const std::string& path);
/** All VST3 plugins on this computer. */
std::vector<std::string> plugin_paths ();
/** The folders for CLAP plugins, and those that `CLAP_PATH` names, as CLAP asks hosts to look at. Some may not be there. */
std::vector<std::string> clap_folders ();
/** A number that is another one when the plugin has changed. */
uint64_t changed_at (const std::string& plugin);

// ---- Sockets

using Socket = intptr_t;
constexpr Socket NO_SOCKET = -1;
/** Listens on 127.0.0.1 only. Replaces port zero with the assigned port. `NO_SOCKET` if the port is taken. */
Socket listen_at (int& port);
/** Waits for the next connection. It sends small messages at once. `NO_SOCKET` if that failed. */
Socket accept_from (Socket door);
/** False once the other side is gone, which must not end this program. */
bool send_all (Socket socket, const void* data, size_t size);
bool receive_all (Socket socket, void* data, size_t size);
/** How long `receive_all` waits for something to arrive. 0 is for ever. */
void set_patience (Socket socket, int milliseconds);
/** Ends the connection. Whoever waits in `receive_all` goes on. */
void end_socket (Socket socket);
void close_socket (Socket socket);

// ---- The main thread

/** Called first, on the main thread. From then on work can be left for it. */
void start_main ();
/** Any thread: leaves work for the main thread, which does it in `run_main`, in order. */
void post_to_main (std::function<void ()> work);
/** Any thread: the same, but later, and only once the main thread has nothing else to do, such as drawing windows. */
void post_to_main_after_drawing (int milliseconds, std::function<void ()> work);
/** Another thread: like `post_to_main`, but waits until it is done. */
void do_on_main (const std::function<void ()>& work);
/** The loop of the main thread, for windows and for work. It returns after `stop_main`. */
void run_main ();
/** Any thread. */
void stop_main ();

/** Wakes one other thread without locking anything, as the thread of a sound driver has to. A ring before `wait` is not lost. */
struct Bell {
	static std::unique_ptr<Bell> make ();
	virtual ~Bell () = default;
	virtual void ring () = 0;
	/** Until it rings, or for this time. */
	virtual void wait (int milliseconds) = 0;
};

/** Gives this thread some priority, and has it take very small numbers as 0. */
void prepare_sound_thread ();

// ---- The window of a plugin. Everything here happens on the main thread

/** What the VST3 kit calls the parent of a plugin's view here. */
extern const char* const VIEW_TYPE;

/** What the system tells the plugin. Sizes are those of its view, without the frame around it. */
struct PluginWindowEvents {
	/** The user closed the window. It is hidden by now. */
	std::function<void ()> closed;
	/** The user changed the size. */
	std::function<void (int width, int height)> resized;
	/** The user is about to. The plugin may put another size there; false if it does not say. */
	std::function<bool (int& width, int& height)> resizing;
	/** The window is on a screen with another scale. */
	std::function<void (float scale)> rescaled;
	/** The user pressed the space bar, and not to write in the plugin. Only Windows tells this so far. */
	std::function<void (bool shift)> space;
};
struct PluginWindow {
	/** Hidden at first. Null if there can be no windows. */
	static std::unique_ptr<PluginWindow> make (const std::string& title, bool resizable, PluginWindowEvents events);
	virtual ~PluginWindow () = default;
	/** What the view is attached to. */
	virtual void* parent () = 0;
	/** 1 is 96 dots per inch. 0 if plugins are not told a scale here. */
	virtual float scale () = 0;
	/** Does not call `resized`. */
	virtual void resize (int width, int height) = 0;
	/** Also brings it to the front. */
	virtual void show () = 0;
	virtual void hide () = 0;
};
/** Another interface that plugins may ask the host or the frame of their view for on this system only, by its 16 bytes, or null. */
void* frame_interface (const char* iid);

// ---- The window of the companion. Everything here happens on the main thread

struct Shown {
	std::string message;
	/** Six digits, or empty. The window comes to the front with them. */
	std::string code;
	/** Whether pages may find Live sets, and whether there are folders of sounds to forget. */
	bool sets, folders;
	/** Whether pages may hear the inputs of sound drivers. The box for it is only there where there are drivers. */
	bool inputs;
};
void show_status (const Shown& shown);
/** Asks above all other windows. No is the default. */
bool ask_user (const std::string& question);
void tell_user (const std::string& text);
/** Has the user choose a folder. Empty if they do not. */
std::string choose_folder (const std::string& title);
