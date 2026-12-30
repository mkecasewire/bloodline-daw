// The connection to the page, and who may use it.
#pragma once
#include "children.h"

/** What the window shows. */
struct Status { int pages, plugins; bool scanning; std::string code; };

/** Starts listening. `changed` is called on any thread whenever `status` would answer something new. */
bool start_server (Scanner& scanner, const std::wstring& folder, std::function<void ()> changed);
Status status ();
/** Every page has to pair again. */
void forget_pages ();
/** Something every paired page should know. */
void tell_pages (const std::string& text);
