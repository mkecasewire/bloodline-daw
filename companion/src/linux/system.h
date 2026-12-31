// What the parts of the companion on Linux share.
#pragma once

/** The companion with its window, until the user closes it. What the program ends with. */
int run_companion (bool log, const char* app_folder, int port);

/** `run_main` without the waiting, for the loop of a window toolkit: does what is left for the main thread and returns how many
 *  milliseconds there is nothing more to do, -1 for ever. */
int do_work ();
/** Can be read when there is new work. */
int work_waits ();
