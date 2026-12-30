// The start of the companion on macOS. It is not ready: nothing listens yet, so it only says that.
#include "../companion.h"

int main () {
	start_main ();
	if (start_companion (false)) run_main ();
	fputs ("The Bloodline Companion does not run on macOS yet.\n", stderr);
	return 1;
}
