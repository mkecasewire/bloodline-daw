// The window of the companion on Linux, its questions, and its address.
//
// GTK 3 is opened here, when the companion starts, and is not linked. The helpers are this program too, and a plugin in one may bring
// a GTK of its own. This way none is there before it. Without GTK the program can also say what is missing.
#define G_DISABLE_CAST_CHECKS
#include "system.h"
#include "../companion.h"
#include "../driver.h"
#include <gdk/gdkx.h>
#include <gio/gdesktopappinfo.h>
#include <glib-unix.h>
#include <gtk/gtk.h>
#include <cerrno>
#include <clocale>
#include <csignal>
#include <cstring>
#include <cstdlib>
#include <dlfcn.h>
#include <fcntl.h>
#include <set>
#include <unistd.h>

static const char* const NAME = "Bloodline Companion";

#define EACH_FUNCTION(X) \
	X (g_app_info_get_default_for_type) X (g_app_info_get_id) X (g_app_info_set_as_default_for_type) X (g_desktop_app_info_new_from_filename) \
	X (g_file_get_contents) X (g_file_read_link) X (g_file_set_contents) X (g_free) X (g_get_home_dir) X (g_get_monotonic_time) X (g_get_user_data_dir) \
	X (g_mkdir_with_parents) X (g_object_unref) X (g_set_prgname) X (g_signal_connect_data) X (g_source_attach) X (g_source_set_callback) \
	X (g_source_set_can_recurse) X (g_timeout_add) X (g_unix_fd_source_new) X (g_unix_signal_add) \
	X (g_type_check_instance_is_a) X (gdk_display_get_default) X (gdk_set_allowed_backends) X (gdk_window_get_state) X (gdk_x11_display_get_type) \
	X (gdk_x11_display_get_xdisplay) X (gdk_x11_window_get_xid) X (gtk_box_new) X (gtk_box_pack_start) X (gtk_button_new_with_mnemonic) X (gtk_check_button_new_with_mnemonic) \
	X (gtk_container_add) X (gtk_container_set_border_width) X (gtk_dialog_add_button) X (gtk_dialog_run) X (gtk_dialog_set_default_response) \
	X (gtk_disable_setlocale) X (gtk_file_chooser_dialog_new) X (gtk_file_chooser_get_filename) X (gtk_file_chooser_set_current_folder) \
	X (gtk_init_check) X (gtk_label_new) \
	X (gtk_label_set_line_wrap) X (gtk_label_set_markup) X (gtk_label_set_max_width_chars) X (gtk_label_set_text) X (gtk_label_set_xalign) \
	X (gtk_label_set_yalign) X (gtk_main) X (gtk_main_quit) X (gtk_message_dialog_format_secondary_text) X (gtk_message_dialog_new) \
	X (gtk_toggle_button_get_active) X (gtk_toggle_button_set_active) X (gtk_widget_destroy) X (gtk_widget_get_visible) \
	X (gtk_widget_realize) X (gtk_widget_get_window) X (gtk_widget_hide) X (gtk_widget_show) \
	X (gtk_widget_set_sensitive) X (gtk_widget_set_size_request) X (gtk_widget_show_all) X (gtk_window_deiconify) X (gtk_window_new) \
	X (gtk_window_present) X (gtk_window_set_focus_on_map) X (gtk_window_set_keep_above) X (gtk_window_set_position) \
	X (gtk_window_set_resizable) X (gtk_window_set_title) X (gtk_window_set_transient_for) X (gtk_window_set_urgency_hint) \
	X (gtk_window_stick) X (gtk_window_unstick) \
	X (XSetTransientForHint) X (XDefaultRootWindow) X (XInternAtom) X (XSendEvent)

static struct Toolkit {
#define MEMBER(name) decltype (&::name) name;
	EACH_FUNCTION (MEMBER)
#undef MEMBER

	bool open () {
		void* library = dlopen ("libgtk-3.so.0", RTLD_NOW);
		if (!library) return false;
#define FIND(name) if (!(name = reinterpret_cast<decltype (name)> (dlsym (library, #name)))) return false;
		EACH_FUNCTION (FIND)
#undef FIND
		return true;
	}
} gtk;

static GtkWidget *window, *message, *code, *sets, *inputs, *folders;
/** The question that is open, or the window. */
static GtkWidget* front;
static bool code_shown;

static void connect (void* from, const char* signal, GCallback to, void* data = nullptr) {
	gtk.g_signal_connect_data (from, signal, to, data, nullptr, static_cast<GConnectFlags> (0));
}

// ---- Questions

/**
 * A key that was meant for another window must not answer a question. Keys do nothing in the first second after the desktop gives the
 * keyboard to this window, and one that is held down since then does nothing until it is let go.
 */
class Guard {
public:
	void watch (GtkWidget* one) {
		connect (one, "focus-in-event", G_CALLBACK (on_focus), this);
		connect (one, "key-press-event", G_CALLBACK (on_press), this);
		connect (one, "key-release-event", G_CALLBACK (on_release), this);
	}

private:
	gint64 since {gtk.g_get_monotonic_time ()};
	std::set<guint16> held;

	static gboolean on_focus (GtkWidget*, GdkEvent*, Guard* guard) {
		guard->since = gtk.g_get_monotonic_time ();
		guard->held.clear ();
		return FALSE;
	}
	static gboolean on_press (GtkWidget*, GdkEventKey* key, Guard* guard) {
		if (gtk.g_get_monotonic_time () - guard->since < 1000000) guard->held.insert (key->hardware_keycode);
		return guard->held.count (key->hardware_keycode) > 0;
	}
	static gboolean on_release (GtkWidget*, GdkEventKey* key, Guard* guard) {
		guard->held.erase (key->hardware_keycode);
		return FALSE;
	}
};

/** Has the window seen above the browser, on every desktop. The keyboard stays where it is. */
static void put_above (bool on) {
	auto* one = GTK_WINDOW (window);
	auto* its = gtk.gtk_widget_get_window (window);
	if (on && its && gtk.gdk_window_get_state (its) & GDK_WINDOW_STATE_ICONIFIED) {
		// Many desktops give the keyboard to a window that comes back from being minimized, but not to a new one that does not want it.
		gtk.gtk_widget_hide (window);
		gtk.gtk_window_deiconify (one);
		gtk.gtk_window_set_focus_on_map (one, FALSE);
		gtk.gtk_widget_show (window);
		gtk.gtk_window_set_focus_on_map (one, TRUE);
	}
	gtk.gtk_window_set_keep_above (one, on);
	gtk.gtk_window_set_urgency_hint (one, on);
	on ? gtk.gtk_window_stick (one) : gtk.gtk_window_unstick (one);
}

/** `page` is whether a page brought it up, and not the user, who then may be typing elsewhere. */
static int run_dialog (GtkWidget* dialog, bool page) {
	auto* one = GTK_WINDOW (dialog);
	Guard guard;
	guard.watch (dialog);
	if (gtk.gtk_widget_get_visible (window)) gtk.gtk_window_set_transient_for (one, GTK_WINDOW (front));
	else gtk.gtk_window_set_position (one, GTK_WIN_POS_CENTER);
	// In the installed program the real owner is Electron, not the hidden GTK window.
	auto* owner = std::getenv ("BLOODLINE_X11_PARENT");
	auto parent = owner ? std::strtoul (owner, nullptr, 10) : 0;
	if (parent) {
		gtk.gtk_widget_realize (dialog);
		auto* display = gtk.gdk_x11_display_get_xdisplay (gtk.gdk_display_get_default ());
		gtk.XSetTransientForHint (display, gtk.gdk_x11_window_get_xid (gtk.gtk_widget_get_window (dialog)), parent);
	} else if (page) {
		put_above (true);
		gtk.gtk_window_set_focus_on_map (one, FALSE);
		gtk.gtk_window_set_urgency_hint (one, TRUE);
	}
	if (!parent) gtk.gtk_window_set_keep_above (one, TRUE);
	auto* before = front;
	front = dialog;
	int answer = gtk.gtk_dialog_run (GTK_DIALOG (dialog));
	front = before;
	if (page && !parent) put_above (code_shown);
	return answer;
}

/** The part before an empty line is the heading. Without `yes` there is nothing to choose. */
static bool ask (const std::string& text, const char* no, const char* yes, bool page) {
	auto end = text.find ("\n\n");
	auto* dialog = gtk.gtk_message_dialog_new (nullptr, GTK_DIALOG_MODAL, yes ? GTK_MESSAGE_QUESTION : GTK_MESSAGE_INFO, GTK_BUTTONS_NONE,
		"%s", text.substr (0, end).c_str ());
	if (end != std::string::npos) gtk.gtk_message_dialog_format_secondary_text (GTK_MESSAGE_DIALOG (dialog), "%s", text.c_str () + end + 2);
	gtk.gtk_window_set_title (GTK_WINDOW (dialog), yes ? "Bloodline Companion asks" : NAME);
	gtk.gtk_dialog_add_button (GTK_DIALOG (dialog), no, GTK_RESPONSE_NO);
	if (yes) gtk.gtk_dialog_add_button (GTK_DIALOG (dialog), yes, GTK_RESPONSE_YES);
	gtk.gtk_dialog_set_default_response (GTK_DIALOG (dialog), GTK_RESPONSE_NO);
	bool agreed = run_dialog (dialog, page) == GTK_RESPONSE_YES;
	gtk.gtk_widget_destroy (dialog);
	return agreed;
}
bool ask_user (const std::string& question) { return ask (question, "_No", "_Yes", true); }
void tell_user (const std::string& text) { ask (text, "_OK", nullptr, gtk.gtk_widget_get_visible (window)); }

std::string choose_folder (const std::string& title) {
	auto* dialog = gtk.gtk_file_chooser_dialog_new (title.c_str (), nullptr, GTK_FILE_CHOOSER_ACTION_SELECT_FOLDER,
		"_Cancel", GTK_RESPONSE_CANCEL, "C_hoose", GTK_RESPONSE_ACCEPT, nullptr);
	gtk.gtk_dialog_set_default_response (GTK_DIALOG (dialog), GTK_RESPONSE_ACCEPT);
	// By itself it shows what was used last, and there it does not take a path that is typed.
	gtk.gtk_file_chooser_set_current_folder (GTK_FILE_CHOOSER (dialog), gtk.g_get_home_dir ());
	std::string result;
	while (run_dialog (dialog, true) == GTK_RESPONSE_ACCEPT) {
		char* path = gtk.gtk_file_chooser_get_filename (GTK_FILE_CHOOSER (dialog));
		result = path ? path : "";
		(gtk.g_free) (path);
		if (result != "/") break;
		// It has no name, and holds all drives.
		result.clear ();
		tell_user ("Choose a folder on this computer, not the whole computer.");
	}
	gtk.gtk_widget_destroy (dialog);
	return result;
}

// ---- The window

/** While `show_status` ticks the box, which looks like a click. */
static bool showing;

void show_status (const Shown& now) {
	static std::string code_before;
	gtk.gtk_label_set_text (GTK_LABEL (message), now.message.c_str ());
	gtk.gtk_label_set_markup (GTK_LABEL (code), ("<span size='30pt'>" + now.code + "</span>").c_str ());
	if (now.code != code_before) {
		code_shown = !now.code.empty ();
		put_above (code_shown);
		code_before = now.code;
	}
	showing = true;
	gtk.gtk_toggle_button_set_active (GTK_TOGGLE_BUTTON (sets), now.sets);
	gtk.gtk_toggle_button_set_active (GTK_TOGGLE_BUTTON (inputs), now.inputs);
	showing = false;
	gtk.gtk_widget_set_sensitive (folders, now.folders);
}

static void on_sets () {
	if (showing) return;
	answer_sets (gtk.gtk_toggle_button_get_active (GTK_TOGGLE_BUTTON (sets)));
	refresh ();
}
static void on_inputs () {
	if (showing) return;
	answer_inputs (gtk.gtk_toggle_button_get_active (GTK_TOGGLE_BUTTON (inputs)));
	refresh ();
}
static void on_forget () {
	if (ask ("Disconnect every browser page?\n\nEach one then needs a new code to use your plugins.", "_Cancel", "_Disconnect", false)) forget_pages ();
}
static void on_folders () {
	if (ask ("Take all folders of sounds back?\n\nBloodline then has to ask for them again.", "_Cancel", "_Take Back", false)) forget_folders ();
	refresh ();
}
static gboolean on_close () {
	if (!status ().plugins || ask ("Plugins are open in Bloodline.\n\nClose them and quit?", "_Cancel", "_Quit", false)) gtk.gtk_main_quit ();
	return TRUE;
}

static void make_window () {
	static Guard guard;
	front = window = gtk.gtk_window_new (GTK_WINDOW_TOPLEVEL);
	gtk.gtk_window_set_title (GTK_WINDOW (window), NAME);
	gtk.gtk_window_set_resizable (GTK_WINDOW (window), FALSE);
	guard.watch (window);
	connect (window, "delete-event", G_CALLBACK (on_close));

	message = gtk.gtk_label_new ("");
	gtk.gtk_label_set_line_wrap (GTK_LABEL (message), TRUE);
	// The size below decides where lines end.
	gtk.gtk_label_set_max_width_chars (GTK_LABEL (message), 1);
	code = gtk.gtk_label_new ("");
	gtk.gtk_widget_set_size_request (message, 340, 64);
	gtk.gtk_widget_set_size_request (code, 340, 52);
	for (auto* label : {message, code}) gtk.gtk_label_set_xalign (GTK_LABEL (label), 0);
	gtk.gtk_label_set_yalign (GTK_LABEL (message), 0);

	sets = gtk.gtk_check_button_new_with_mnemonic ("_Let Bloodline find Ableton Live sets on all drives");
	inputs = gtk.gtk_check_button_new_with_mnemonic ("Let Bloodline _hear the inputs of sound drivers");
	auto* forget = gtk.gtk_button_new_with_mnemonic ("_Disconnect all pages\u2026");
	folders = gtk.gtk_button_new_with_mnemonic ("_Forget sound folders\u2026");
	connect (sets, "clicked", G_CALLBACK (on_sets));
	connect (inputs, "clicked", G_CALLBACK (on_inputs));
	connect (forget, "clicked", G_CALLBACK (on_forget));
	connect (folders, "clicked", G_CALLBACK (on_folders));

	auto* row = gtk.gtk_box_new (GTK_ORIENTATION_HORIZONTAL, 10);
	for (auto* button : {forget, folders}) gtk.gtk_box_pack_start (GTK_BOX (row), button, TRUE, TRUE, 0);
	auto* all = gtk.gtk_box_new (GTK_ORIENTATION_VERTICAL, 10);
	gtk.gtk_container_set_border_width (GTK_CONTAINER (all), 20);
	for (auto* part : {message, code, sets, inputs, row}) if (part != inputs || HAS_DRIVERS) gtk.gtk_box_pack_start (GTK_BOX (all), part, FALSE, FALSE, 0);
	gtk.gtk_container_add (GTK_CONTAINER (window), all);
}

// ---- The start

/** The program was started again. What is open comes to the front and gets the keyboard. */
static gboolean on_started_again (gpointer) {
	gtk.gtk_window_present (GTK_WINDOW (front));
	auto* screen = gtk.gdk_display_get_default ();
	if (!gtk.g_type_check_instance_is_a (reinterpret_cast<GTypeInstance*> (screen), gtk.gdk_x11_display_get_type ())) return G_SOURCE_CONTINUE;
	// KDE refuses this to a program that asks for itself (1), as GTK does, but not to one that passes on what the user wants (2).
	auto* display = gtk.gdk_x11_display_get_xdisplay (screen);
	XEvent event {};
	event.xclient.type = ClientMessage;
	event.xclient.window = gtk.gdk_x11_window_get_xid (gtk.gtk_widget_get_window (front));
	event.xclient.message_type = gtk.XInternAtom (display, "_NET_ACTIVE_WINDOW", 0);
	event.xclient.format = 32;
	event.xclient.data.l[0] = 2;
	gtk.XSendEvent (display, gtk.XDefaultRootWindow (display), 0, SubstructureRedirectMask | SubstructureNotifyMask, &event);
	return G_SOURCE_CONTINUE;
}

static gboolean on_work (gint, GIOCondition, gpointer) {
	int wait = do_work ();
	if (wait >= 0) gtk.g_timeout_add (static_cast<guint> (wait), [] (gpointer) -> gboolean { on_work (0, G_IO_IN, nullptr); return G_SOURCE_REMOVE; }, nullptr);
	return G_SOURCE_CONTINUE;
}

/** Has GTK's loop do the work for the main thread, also while a question is open. */
static void work_in_loop () {
	auto* source = gtk.g_unix_fd_source_new (work_waits (), G_IO_IN);
	gtk.g_source_set_callback (source, reinterpret_cast<GSourceFunc> (reinterpret_cast<void (*) ()> (on_work)), nullptr, nullptr);
	gtk.g_source_set_can_recurse (source, TRUE);
	gtk.g_source_attach (source, nullptr);
}

/** False if this user runs the companion already, which then shows its window. Linux takes the lock back when this program ends, however that happens. */
static bool is_first () {
	// The first one hears this signal, and may get it as soon as it has the lock.
	gtk.g_unix_signal_add (SIGUSR1, on_started_again, nullptr);
	// It stays open. Closing it would give the lock back.
	int file = open ((data_folder () + "/running").c_str (), O_RDWR | O_CREAT | O_CLOEXEC, 0600);
	struct flock lock {};
	lock.l_type = F_WRLCK;
	if (file < 0 || !fcntl (file, F_SETLK, &lock) || (errno != EAGAIN && errno != EACCES)) return true;
	if (!fcntl (file, F_GETLK, &lock) && lock.l_type != F_UNLCK && lock.l_pid > 0) kill (lock.l_pid, SIGUSR1);
	return false;
}

/**
 * Lets the page start this program by the address `bloodline-companion:`, for this user alone. The browser asks first. It is put
 * right at every start, so it follows the program when it is moved. What stands after the colon is never read.
 */
static void register_address () {
	const char* const kind = "x-scheme-handler/bloodline-companion";
	const std::string id = "bloodline-companion.desktop";
	char* self = gtk.g_file_read_link ("/proc/self/exe", nullptr);
	if (!self) return;
	// The download has a picture beside the program. It becomes the icon of the address.
	std::string path, icon;
	const std::string picture = std::string (self).substr (0, std::string (self).rfind ('/')) + "/bloodline-companion.png";
	if (!access (picture.c_str (), R_OK)) for (char c : picture) icon += c == '\\' ? "\\\\" : std::string (1, c);
	for (const char* at = self; *at; at++) {
		// Such a name cannot stand in the file.
		if (static_cast<unsigned char> (*at) < 32) { (gtk.g_free) (self); return; }
		if (strchr ("\"`$", *at)) path += "\\\\";
		path += *at == '\\' ? "\\\\\\\\" : *at == '%' ? "%%" : std::string (1, *at);
	}
	(gtk.g_free) (self);
	// xdg-open does not understand quotes on desktops that it does not know.
	if (path.find_first_not_of ("/._-+0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ") != std::string::npos) path = "\"" + path + "\"";
	const std::string text = "[Desktop Entry]\nType=Application\nName=" + std::string (NAME) + "\nExec=" + path +
		" %u\n" + (icon.empty () ? "" : "Icon=" + icon + "\n") + "Terminal=false\nNoDisplay=true\nMimeType=" + kind + ";\n";

	const std::string folder = std::string (gtk.g_get_user_data_dir ()) + "/applications", file = folder + "/" + id;
	char* before = nullptr;
	bool same = gtk.g_file_get_contents (file.c_str (), &before, nullptr, nullptr) && text == before;
	(gtk.g_free) (before);
	gtk.g_mkdir_with_parents (folder.c_str (), 0700);
	if (!same && !gtk.g_file_set_contents (file.c_str (), text.c_str (), -1, nullptr)) return;

	auto* now = gtk.g_app_info_get_default_for_type (kind, FALSE);
	const char* its = now ? gtk.g_app_info_get_id (now) : nullptr;
	if (!its || id != its) {
		if (auto* ours = gtk.g_desktop_app_info_new_from_filename (file.c_str ())) {
			gtk.g_app_info_set_as_default_for_type (G_APP_INFO (ours), kind, nullptr);
			(gtk.g_object_unref) (ours);
		}
	}
	if (now) (gtk.g_object_unref) (now);
}

int run_companion (bool log, const char* app_folder, int port) {
	if (!gtk.open ()) {
		fputs ("Bloodline Companion needs GTK 3 (libgtk-3.so.0), which is not installed.\n", stderr);
		return 1;
	}
	// The letters are the user's, but numbers must go on having a point in what is sent to the page.
	setlocale (LC_CTYPE, "");
	gtk.gtk_disable_setlocale ();
	gtk.g_set_prgname ("bloodline-companion");
	// Wayland lets no window come to the front by itself. Its desktops run programs for X11 too, and there it can.
	if (!app_folder) unsetenv ("BLOODLINE_X11_PARENT");
	gtk.gdk_set_allowed_backends (app_folder ? "x11" : "x11,wayland");
	if (!gtk.gtk_init_check (nullptr, nullptr)) {
		fputs ("Bloodline Companion needs a screen for its window, and there is none here.\n", stderr);
		return 1;
	}
	if (!app_folder && !is_first ()) return 0;
	start_main ();
	make_window ();
	work_in_loop ();
	if (!start_companion (log, app_folder ? app_folder : "", port)) {
		if (app_folder) return 1;
		tell_user ("Another program is using the connection that Bloodline needs (port 47813).");
		return 1;
	}
	if (!app_folder) {
		register_address ();
		gtk.gtk_widget_show_all (window);
	}
	gtk.gtk_main ();
	return 0;
}
