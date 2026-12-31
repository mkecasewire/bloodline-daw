// The connection to the page, and who may use it.
#pragma once
#include "children.h"

/** What the window shows. */
struct Status { int pages, plugins; bool scanning; std::string code; bool sets, asks_for_sets; int folders; bool asks_for_folder, inputs, asks_for_inputs; };

/** Starts listening. `changed` is called on any thread whenever `status` would answer something new. */
bool start_server (Scanner& scanner, const std::string& folder, std::function<void ()> changed, const std::string& key, int& port);
Status status ();
/** Every page has to pair again. */
void forget_pages ();
/** The user's answer whether pages may find and read Live sets. It is kept until it changes or every page is forgotten. */
void answer_sets (bool yes);
/** The same for the inputs of sound drivers. A no also ends what is being heard. */
void answer_inputs (bool yes);
/** The folder of sounds that the user chose for the page that asked, or nothing. False if it cannot be used. */
bool answer_folder (const std::string& folder);
/** Takes all folders of sounds back. */
void forget_folders ();
/** Something every paired page should know. */
void tell_pages (const std::string& text);
