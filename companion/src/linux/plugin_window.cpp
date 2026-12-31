// The X11 window around a plugin's view, and the loop that plugins on Linux ask their host for. On Wayland it runs through XWayland.
#include "plugin_window.h"
#include "../platform.h"
#include "pluginterfaces/gui/iplugview.h"
#include <X11/Xatom.h>
#include <X11/Xlib.h>
#include <X11/Xutil.h>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>

using namespace Steinberg;
using Clock = std::chrono::steady_clock;

/** Empty when there is no screen. Every plugin then says that it has no window for that. */
static char view_type[32];
const char* const VIEW_TYPE = view_type;

static Display* display;

void prepare_windows () {
	// Plugins may use Xlib on threads of their own.
	XInitThreads ();
	// Xlib would end the process at any mistake of a plugin, such as drawing in a window that is gone.
	XSetErrorHandler ([] (Display*, XErrorEvent*) { return 0; });
	display = XOpenDisplay (nullptr);
	if (display) strcpy (view_type, kPlatformTypeX11EmbedWindowID);
}

// ---- The loop for plugins

namespace {

struct Descriptor {
	uint64_t number;
	IPtr<Linux::IEventHandler> handler;
	int fd;
};
struct Timer {
	uint64_t number;
	IPtr<Linux::ITimerHandler> handler;
	Clock::duration every;
	Clock::time_point next;
};
std::vector<Descriptor> descriptors;
std::vector<Timer> timers;
uint64_t last_number;

template <typename List, typename Handler> tresult forget (List& list, Handler* handler) {
	auto end = std::remove_if (list.begin (), list.end (), [&] (auto& one) { return one.handler.get () == handler; });
	bool found = end != list.end ();
	list.erase (end, list.end ());
	return found ? kResultTrue : kResultFalse;
}

/** Calls `turn` for all that are in the list now and still are when it is their turn. Any call may add and remove some. */
template <typename List, typename Turn> void each (List& list, Turn turn) {
	for (auto& one : List (list)) {
		auto still = std::find_if (list.begin (), list.end (), [&] (auto& other) { return other.number == one.number; });
		if (still != list.end ()) turn (still);
	}
}

struct RunLoop : Linux::IRunLoop {
	tresult PLUGIN_API registerEventHandler (Linux::IEventHandler* handler, Linux::FileDescriptor fd) override {
		if (!handler || fd < 0) return kInvalidArgument;
		descriptors.push_back ({++last_number, handler, fd});
		return kResultTrue;
	}
	tresult PLUGIN_API unregisterEventHandler (Linux::IEventHandler* handler) override { return forget (descriptors, handler); }
	tresult PLUGIN_API registerTimer (Linux::ITimerHandler* handler, Linux::TimerInterval milliseconds) override {
		if (!handler) return kInvalidArgument;
		auto every = std::chrono::milliseconds (std::clamp<Linux::TimerInterval> (milliseconds, 1, 1u << 30));
		timers.push_back ({++last_number, handler, every, Clock::now () + every});
		return kResultTrue;
	}
	tresult PLUGIN_API unregisterTimer (Linux::ITimerHandler* handler) override { return forget (timers, handler); }
	tresult PLUGIN_API queryInterface (const TUID iid, void** object) override {
		*object = frame_interface (iid);
		return *object ? kResultOk : kNoInterface;
	}
	// It lives as long as the process.
	uint32 PLUGIN_API addRef () override { return 1000; }
	uint32 PLUGIN_API release () override { return 1000; }
};

} // namespace

void* frame_interface (const char* iid) {
	static RunLoop loop;
	return FUnknownPrivate::iidEqual (iid, Linux::IRunLoop::iid) ? static_cast<Linux::IRunLoop*> (&loop) : nullptr;
}

// ---- The window

namespace {

Atom atom (const char* name) { return XInternAtom (display, name, False); }

struct Size {
	int width, height;
	bool operator!= (const Size& other) const { return width != other.width || height != other.height; }
};

class Frame;
/** A process has one plugin, and that has one window. */
Frame* frame;

class Frame : public PluginWindow {
public:
	Frame (const std::string& title, bool resizable, PluginWindowEvents given) : resizable (resizable), events (std::move (given)) {
		window = XCreateSimpleWindow (display, DefaultRootWindow (display), 0, 0, view.width, view.height, 0, 0, BlackPixel (display, DefaultScreen (display)));
		XSelectInput (display, window, StructureNotifyMask | SubstructureNotifyMask | FocusChangeMask);
		char name[] = "bloodline-companion";
		XClassHint kind {name, name};
		XWMHints keyboard {};
		keyboard.flags = InputHint;
		keyboard.input = True;
		Xutf8SetWMProperties (display, window, title.c_str (), title.c_str (), nullptr, 0, nullptr, &keyboard, &kind);
		XChangeProperty (display, window, atom ("_NET_WM_NAME"), atom ("UTF8_STRING"), 8, PropModeReplace, reinterpret_cast<const unsigned char*> (title.data ()), static_cast<int> (title.size ()));
		XSetWMProtocols (display, window, &closing, 1);
		// The installed app owns these windows across the helper process boundary.
		if (auto* owner = std::getenv ("BLOODLINE_X11_PARENT")) {
			if (auto parent = std::strtoul (owner, nullptr, 10)) XSetTransientForHint (display, window, parent);
		}
		frame = this;
	}
	~Frame () override {
		frame = nullptr;
		XDestroyWindow (display, window);
		XSync (display, False);
	}
	void* parent () override {
		// The plugin has its own connection to the screen, which must know the window by now.
		XSync (display, False);
		return reinterpret_cast<void*> (window);
	}
	float scale () override {
		// Desktops tell programs for X11 this way how large they want text to be.
		const char* dots = XGetDefault (display, "Xft", "dpi");
		float scale = dots ? static_cast<float> (atof (dots)) / 96 : 1;
		return scale >= 0.5f && scale <= 8 ? scale : 1;
	}
	void resize (int width, int height) override {
		view = {std::max (width, 1), std::max (height, 1)};
		if (!resizable) {
			XSizeHints fixed {};
			fixed.flags = PMinSize | PMaxSize;
			fixed.min_width = fixed.max_width = view.width;
			fixed.min_height = fixed.max_height = view.height;
			XSetWMNormalHints (display, window, &fixed);
		}
		XResizeWindow (display, window, view.width, view.height);
	}
	void show () override {
		XMapRaised (display, window);
		// Desktops do not let a program take the front by itself. 2 says that the user asked for it, as they did in the page.
		send (DefaultRootWindow (display), window, atom ("_NET_ACTIVE_WINDOW"), SubstructureRedirectMask | SubstructureNotifyMask, {2, CurrentTime});
	}
	void hide () override { XWithdrawWindow (display, window, DefaultScreen (display)); }

	void receive (const XEvent& event) {
		switch (event.type) {
			case ClientMessage:
				if (event.xclient.window != window || static_cast<Atom> (event.xclient.data.l[0]) != closing) return;
				hide ();
				events.closed ();
				return;
			case ConfigureNotify: {
				if (event.xconfigure.window != window) return;
				Size now {event.xconfigure.width, event.xconfigure.height};
				resized = resized || now != real;
				real = now;
				return;
			}
			case CreateNotify: return embed (event.xcreatewindow.window);
			case ReparentNotify:
				if (event.xreparent.parent == window) embed (event.xreparent.window);
				else if (event.xreparent.window == inside) inside = 0;
				return;
			case DestroyNotify:
				if (event.xdestroywindow.window == inside) inside = 0;
				return;
			case FocusIn:
			case FocusOut:
				// The keyboard only went from this window to the plugin's, or back.
				if (event.xfocus.window != window || event.xfocus.detail == NotifyInferior || event.xfocus.detail >= NotifyPointer || !inside) return;
				if (event.type == FocusIn) {
					// The desktop gives the keyboard to this window, but the plugin needs it.
					if (event.xfocus.detail == NotifyAncestor || event.xfocus.detail == NotifyNonlinear) XSetInputFocus (display, inside, RevertToParent, CurrentTime);
					tell_inside (WINDOW_ACTIVATE);
					tell_inside (FOCUS_IN);
				} else {
					tell_inside (FOCUS_OUT);
					tell_inside (WINDOW_DEACTIVATE);
				}
		}
	}
	/** After all events that were there, because only the last size counts. */
	void follow_size () {
		if (!resized) return;
		resized = false;
		if (!resizable || !(real != view)) return;
		Size now = real;
		events.resizing (now.width, now.height);
		if (now != view) {
			view = now;
			events.resized (now.width, now.height);
		}
		// Desktops ask nobody before they change a size, and do not like to be contradicted while the user drags. So the window
		// takes the size that the plugin allows once the user pauses.
		if (view != real) post_to_main_after_drawing (200, [seen = real] {
			if (frame && !(frame->real != seen) && frame->view != seen) frame->resize (frame->view.width, frame->view.height);
		});
	}

private:
	/** Messages of the XEmbed protocol. */
	enum { EMBEDDED_NOTIFY = 0, WINDOW_ACTIVATE = 1, WINDOW_DEACTIVATE = 2, FOCUS_IN = 4, FOCUS_OUT = 5 };

	const bool resizable;
	PluginWindowEvents events;
	/** What the view has, and what the window has. They differ while the desktop makes up its mind. */
	Size view {800, 600}, real {800, 600};
	bool resized {false};
	/** The plugin's own window. */
	::Window window, inside {0};
	Atom closing {atom ("WM_DELETE_WINDOW")};

	static void send (::Window to, ::Window about, Atom kind, long mask, std::initializer_list<long> words) {
		XEvent event {};
		event.xclient.type = ClientMessage;
		event.xclient.window = about;
		event.xclient.message_type = kind;
		event.xclient.format = 32;
		std::copy (words.begin (), words.end (), event.xclient.data.l);
		XSendEvent (display, to, False, mask, &event);
	}
	void tell_inside (long what) { send (inside, inside, atom ("_XEMBED"), NoEventMask, {CurrentTime, what, 0, static_cast<long> (what ? 0 : window)}); }
	/** Some plugins show nothing until they are told that they are inside. */
	void embed (::Window child) {
		inside = child;
		tell_inside (EMBEDDED_NOTIFY);
	}
};

} // namespace

std::unique_ptr<PluginWindow> PluginWindow::make (const std::string& title, bool resizable, PluginWindowEvents events) {
	if (!display) return nullptr;
	return std::make_unique<Frame> (title, resizable, std::move (events));
}

// ---- What the main thread does for both

int windows_wait (std::vector<pollfd>& waiting) {
	for (auto& one : descriptors) waiting.push_back ({one.fd, POLLIN, 0});
	if (display) {
		waiting.push_back ({ConnectionNumber (display), POLLIN, 0});
		// This also sends what is left to send. Events may have come in while Xlib waited for something else.
		if (XPending (display)) return 0;
	}
	if (timers.empty ()) return -1;
	auto next = std::min_element (timers.begin (), timers.end (), [] (auto& a, auto& b) { return a.next < b.next; })->next;
	auto left = std::chrono::ceil<std::chrono::milliseconds> (next - Clock::now ()).count ();
	return static_cast<int> (std::max<long long> (left, 0));
}

void windows_turn (const std::vector<pollfd>& waiting) {
	while (display && XPending (display)) {
		XEvent event;
		XNextEvent (display, &event);
		if (frame) frame->receive (event);
	}
	if (frame) frame->follow_size ();
	each (descriptors, [&] (auto one) {
		auto ready = std::find_if (waiting.begin (), waiting.end (), [&] (auto& w) { return w.fd == one->fd && w.revents; });
		if (ready == waiting.end ()) return;
		// The plugin has closed it without a word. It would never let this thread wait again.
		if (ready->revents & POLLNVAL) descriptors.erase (one);
		else one->handler->onFDIsSet (one->fd);
	});
	auto now = Clock::now ();
	each (timers, [&] (auto one) {
		if (one->next > now) return;
		// Turns that were missed are not made up for.
		one->next = std::max (one->next + one->every, now);
		one->handler->onTimer ();
	});
}
