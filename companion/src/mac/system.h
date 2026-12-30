// What the files of this folder share.
#pragma once
#import <Cocoa/Cocoa.h>

/** Copying, pasting and undoing by keys goes through a menu on a Mac, even where nobody opens it. */
void make_menu ();
/** macOS slows down programs without a visible window, and the sound with them. Until `endActivity:`. */
id keep_awake ();

/** Makes the window of the companion, not shown yet. From then on macOS and a second start can have it shown. */
void make_window ();
void show_window ();
/** Has the companion that runs already show its window. */
void show_other_window ();
