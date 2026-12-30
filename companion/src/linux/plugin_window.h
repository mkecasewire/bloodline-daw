// What the process of a plugin needs from plugin_window.cpp beside platform.h. Everything here happens on the main thread.
#pragma once
#include <poll.h>
#include <vector>

/** Connects to the screen. Called before any plugin is loaded, because plugins use Xlib too. */
void prepare_windows ();
/** Adds the descriptors that the window and the plugin wait for. Returns how many milliseconds they can wait at most, -1 for ever. */
int windows_wait (std::vector<pollfd>& waiting);
/** After `poll`: gives the window, and each descriptor and timer of the plugin that is due, one turn. */
void windows_turn (const std::vector<pollfd>& waiting);
