// The connection to the page, and who may use it.
#pragma once
#include "children.h"

/** What the window shows. */
struct Status { int pages, plugins; bool scanning; std::string code; bool sets, asks_for_sets; };

/** Starts listening. `changed` is called on any thread whenever `status` would answer something new. */
bool start_server (Scanner& scanner, const std::wstring& folder, std::function<void ()> changed);
Status status ();
/** Every page has to pair again. */
void forget_pages ();
/** The user's answer whether pages may find and read Live sets. It is kept until it changes or every page is forgotten. */
void answer_sets (bool yes);
/** Something every paired page should know. */
void tell_pages (const std::string& text);
