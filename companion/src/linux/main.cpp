// The start of the companion on Linux. PR #374 adds its window; --log prints pairing codes meanwhile.
#include "../companion.h"
#include <csignal>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <unistd.h>

int main (int argc, char** argv) {
	::signal (SIGPIPE, SIG_IGN);
	auto is = [&] (int at, const char* word) { return argc > at && !strcmp (argv[at], word); };
	int result;
	if (is (1, "--helper") && argc >= 6) {
		Pipe pipe;
		pipe.in = static_cast<Stream> (strtoll (argv[2], nullptr, 10));
		pipe.out = static_cast<Stream> (strtoll (argv[3], nullptr, 10));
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
