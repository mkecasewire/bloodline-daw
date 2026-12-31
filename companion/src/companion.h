// The companion itself, without its window: what it says, and the questions of pages, one at a time.
#pragma once
#include "server.h"

/** Reads what was kept, starts listening and looks for plugins. With an app folder, reads the key from standard input. `log` prints the
 *  pairing codes. False if another program has the port. */
bool start_companion (bool log, const std::string& app_folder = {}, int port = 0);
/** Shows what is true now and asks what pages want to know. The main thread calls this after a button in the window was used. */
void refresh ();
