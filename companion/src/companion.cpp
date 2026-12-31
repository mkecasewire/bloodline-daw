#include "companion.h"
#include <cstdlib>

static bool log_codes, installed;

void refresh () {
	static std::string known;
	auto now = status ();
	std::string text = now.pages ? "Bloodline is connected." : "Waiting for Bloodline. Open it in your browser.";
	if (now.plugins) text += "\nPlugins open: " + std::to_string (now.plugins);
	if (now.scanning) text += "\nLooking for plugins\xE2\x80\xA6";
	if (!now.code.empty ()) text = "Bloodline asks to use your plugins. If you just asked for this, type this code there:";
	if (!installed) show_status ({text, now.code, now.sets, now.folders > 0, now.inputs});
	if (now.code != known) {
		if (log_codes && !now.code.empty ()) { printf ("code %s\n", now.code.c_str ()); fflush (stdout); }
		known = now.code;
	}
	static bool asking;
	if (now.asks_for_sets && !asking) {
		// Work goes on while the question is open, so this function runs again.
		asking = true;
		answer_sets (ask_user ("Bloodline wants to look for Ableton Live sets on all drives of this computer.\n\n"
			"The page in your browser can then see the names of all your sets and read them. Nothing is changed. "
			"You can switch this off again in the companion's window.\n\nAllow this?"));
		asking = false;
		refresh ();
	} else if (now.asks_for_inputs && !asking) {
		asking = true;
		answer_inputs (ask_user ("Bloodline wants to hear the inputs of your sound interface.\n\n"
			"The page in your browser can then record a microphone or whatever else is connected there, while it uses the driver. "
			"You can switch this off again in the companion's window.\n\nAllow this?"));
		asking = false;
		refresh ();
	} else if (now.asks_for_folder && !asking) {
		asking = true;
		if (!answer_folder (choose_folder ("Choose a folder of sounds that Bloodline may list and play")))
			tell_user ("Bloodline can only use folders on the drives of this computer, not on a network.");
		asking = false;
		refresh ();
	}
}

bool start_companion (bool log, const std::string& app_folder, int port) {
	static Scanner scanner;
	log_codes = log;
	installed = !app_folder.empty ();
	auto folder = installed ? app_folder : data_folder ();
	std::string key;
	if (installed) {
		// The parent keeps the input open for our lifetime. No secret in arguments, files or environment.
		char line[66] {};
		if (!fgets (line, sizeof line, stdin) || strlen (line) != 65 || line[64] != '\n') return false;
		key.assign (line, 64);
		if (key.find_first_not_of ("0123456789abcdef") != std::string::npos || port < 0 || port > 65535 || port == PORT) return false;
		std::thread ([] { while (getchar () != EOF) {} std::_Exit (0); }).detach ();
	} else port = PORT;
	auto changed = [] { post_to_main (refresh); };
	if (!start_server (scanner, folder, changed, key, port)) return false;
	if (installed) { printf ("{\"port\":%d}\n", port); fflush (stdout); }
	scanner.start (folder, [changed] { tell_pages ("{\"event\":\"scanned\"}"); changed (); });
	refresh ();
	return true;
}
