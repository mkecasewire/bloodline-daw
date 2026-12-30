// What the files of this folder share.
#pragma once
#include <winsock2.h>
#include <windows.h>
#include <string>

/** Windows wants text as UTF-16. */
std::string narrow (const std::wstring& text);
std::wstring widen (const std::string& text);
/** The window whose buttons Tab and Enter reach. A helper has none. */
extern HWND own_window;
/** Whether a message was a press of the space bar in the window of a plugin that is meant for the song. */
bool took_space (const MSG& next);
