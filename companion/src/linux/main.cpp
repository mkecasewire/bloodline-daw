// The start of the companion on Linux. PR #374 adds its window; --log prints pairing codes meanwhile.
#include "../companion.h"
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <poll.h>
#include <thread>
#include <unistd.h>
#include "plugin_window.h"

/** Each helper watches its pipe, so that none is left when the companion ends, however that happens and even if the plugin hangs.
 * PR_SET_PDEATHSIG would do it too early: it counts the thread that started the helper, which ends when its page leaves. */
static void end_with_companion (Stream in) {
	std::thread ([in] {
		pollfd pipe {static_cast<int> (in), 0, 0};
		while (!(pipe.revents & (POLLHUP | POLLERR | POLLNVAL))) ::poll (&pipe, 1, 1000);
		::_exit (1);
	}).detach ();
}

int main (int argc, char** argv) {
	::signal (SIGPIPE, SIG_IGN);
	auto is = [&] (int at, const char* word) { return argc > at && !strcmp (argv[at], word); };
	int result;
	if (is (1, "--helper") && argc >= 6) {
		Pipe pipe;
		pipe.in = static_cast<Stream> (strtoll (argv[2], nullptr, 10));
		pipe.out = static_cast<Stream> (strtoll (argv[3], nullptr, 10));
		end_with_companion (pipe.in);
		prepare_windows ();
		std::vector<std::string> arguments;
		for (int i = 4; i < argc; i++) arguments.emplace_back (argv[i]);
		result = run_helper (pipe, arguments);
	} else {
		start_main ();
		if (!start_companion (is (1, "--log"))) {
			fputs ("Another program is using the connection that Bloodline needs (port 47813).\n", stderr);
			return 1;
		}
		run_main ();
		result = 0;
	}
	fflush (stdout);
	// Some plugins crash while Linux unloads them. Everything is saved by now, so skip destructors.
	::_exit (result);
}
