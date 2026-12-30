// The start of the companion on macOS. It has no window of its own yet, so `--log` is the only way to see the pairing code.
#import <Cocoa/Cocoa.h>
#include "../companion.h"
#include <csignal>
#include <poll.h>
#include <fcntl.h>
#include <sys/resource.h>
#include <unistd.h>

/** macOS slows down programs without a visible window, and the sound with them. */
static id keep_awake () {
	return [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep | NSActivityLatencyCritical reason:@"Bloodline is connected"];
}

void show_status (const Shown&) {
	static id awake;
	bool connected = status ().pages > 0;
	if (connected && !awake) awake = keep_awake ();
	if (!connected && awake) {
		[NSProcessInfo.processInfo endActivity:awake];
		awake = nil;
	}
}
// Without a window nobody can be asked.
bool ask_user (const std::string&) { return false; }
void tell_user (const std::string&) {}
std::string choose_folder (const std::string&) { return ""; }

/** Nothing on a Mac ends helpers when the companion ends, so each one watches its pipe. This works even if the plugin hangs. */
static void end_with_companion (Stream in) {
	std::thread ([in] {
		// macOS does not wake `poll` when the other side goes while a message still waits, but says so when asked again.
		pollfd pipe {static_cast<int> (in), POLLHUP, 0};
		do poll (&pipe, 1, 1000); while (!(pipe.revents & (POLLHUP | POLLERR | POLLNVAL)));
		_exit (1);
	}).detach ();
}

/** A program can only load plugins for its own kind of processor. Says so if this one is for Intel only; macOS says it less clearly. */
static bool only_for_intel (const std::string& plugin) {
#if defined(__arm64__)
	auto url = [NSURL fileURLWithPath:@(plugin.c_str ())];
	NSArray* kinds = CFBridgingRelease (CFBundleCopyExecutableArchitecturesForURL ((__bridge CFURLRef) url));
	return [kinds count] && ![kinds containsObject:@(NSBundleExecutableArchitectureARM64)] && [kinds containsObject:@(NSBundleExecutableArchitectureX86_64)];
#else
	(void) plugin;
	return false;
#endif
}

static int run_as_helper (Pipe& pipe, const std::vector<std::string>& arguments) {
	// Programs that a plugin starts must not hold the pipes open.
	for (auto end : {pipe.in, pipe.out}) fcntl (static_cast<int> (end), F_SETFD, FD_CLOEXEC);
	end_with_companion (pipe.in);
	id awake = keep_awake ();
	if (arguments.size () == 2 && arguments[0] == "scan" && only_for_intel (arguments[1])) {
		const std::string why = "It is made for Macs with an Intel processor only";
		pipe.send (Pipe::REFUSED, why.data (), why.size ());
		return 1;
	}
	int result = run_helper (pipe, arguments);
	[NSProcessInfo.processInfo endActivity:awake];
	return result;
}

static int run_companion (bool log) {
	// Each open plugin needs two, and macOS allows only 256 at first.
	rlimit files {};
	getrlimit (RLIMIT_NOFILE, &files);
	files.rlim_cur = std::min<rlim_t> (4096, files.rlim_max);
	setrlimit (RLIMIT_NOFILE, &files);

	start_main ();
	if (!start_companion (log)) {
		fputs ("Another program is using the connection that Bloodline needs (port 47813).\n", stderr);
		return 1;
	}
	run_main ();
	return 0;
}

int main (int count, char** words) {
	// Writing to a page or a helper that is gone fails instead of ending this program.
	signal (SIGPIPE, SIG_IGN);
	int result;
	@autoreleasepool {
		std::vector<std::string> arguments (words + 1, words + count);
		if (arguments.size () >= 4 && arguments[0] == "--helper") {
			Pipe pipe;
			pipe.in = atoi (words[2]);
			pipe.out = atoi (words[3]);
			result = run_as_helper (pipe, {arguments.begin () + 3, arguments.end ()});
		} else {
			result = run_companion (!arguments.empty () && arguments[0] == "--log");
		}
	}
	fflush (stdout);
	// Some plugins crash while they are unloaded. Everything is saved by now, so skip that.
	_exit (result);
}
