// Answers the questions of the companion for check.mjs, as a person would with the mouse. No other program may press buttons
// without a permission of macOS, so the check loads this into the companion when it starts it. It waits for a file that holds
// one of the words of answer.cpp, and removes it once that is done.
#import <Cocoa/Cocoa.h>
#include <objc/runtime.h>

static NSButton* button_in (NSView* view, NSString* title) {
	if ([view isKindOfClass:NSButton.class] && [((NSButton*) view).title hasPrefix:title]) return (NSButton*) view;
	for (NSView* inside in view.subviews) if (NSButton* found = button_in (inside, title)) return found;
	return nil;
}
static bool press (NSWindow* window, NSString* title) {
	NSButton* button = button_in (window.contentView, title);
	// A question that a button asks must not hold this up.
	if (button) CFRunLoopPerformBlock (CFRunLoopGetMain (), kCFRunLoopCommonModes, ^{ [button performClick:nil]; });
	return button != nil;
}

static NSURL* chosen;
/** False if there is nothing to press yet. */
static bool answer (NSString* what) {
	NSWindow* question = NSApp.modalWindow;
	NSWindow* own = nil;
	for (NSWindow* one in NSApp.windows) if ([one.title isEqual:@"Bloodline Companion"]) own = one;
	if ([what isEqual:@"tick"]) return press (own, @"Let Bloodline find");
	if ([what isEqual:@"inputs"]) return press (own, @"Let Bloodline hear");
	if ([what isEqual:@"take"]) return question ? press (question, @"Take Back") : (press (own, @"Forget sound folders"), false);
	if ([what isEqual:@"yes"]) return press (question, @"Yes");
	if ([what isEqual:@"no"]) return press (question, @"No");
	if (![question isKindOfClass:NSOpenPanel.class]) return false;
	if ([what isEqual:@"cancel"]) { [(NSOpenPanel*) question cancel:nil]; return true; }
	// Its window belongs to macOS, which lets no program press "Choose". So this ends the question and puts the folder in its place.
	chosen = [NSURL fileURLWithPath:what];
	[NSApp stopModalWithCode:NSModalResponseOK];
	return true;
}

__attribute__ ((constructor)) static void start () {
	auto* file = getenv ("BLOODLINE_ANSWER");
	if (!file || [NSProcessInfo.processInfo.arguments containsObject:@"--helper"]) return;
	auto real = class_getInstanceMethod (NSOpenPanel.class, @selector (URL));
	auto before = reinterpret_cast<NSURL* (*) (id, SEL)> (method_getImplementation (real));
	class_replaceMethod (NSOpenPanel.class, @selector (URL), imp_implementationWithBlock (^NSURL* (id panel) { return chosen ?: before (panel, @selector (URL)); }), method_getTypeEncoding (real));
	NSString* path = @(file);
	auto timer = CFRunLoopTimerCreateWithHandler (nullptr, CFAbsoluteTimeGetCurrent (), 0.05, 0, 0, ^(CFRunLoopTimerRef) {
		NSString* what = [NSString stringWithContentsOfFile:path encoding:NSUTF8StringEncoding error:nil];
		if (what.length && answer (what)) unlink (path.fileSystemRepresentation);
	});
	CFRunLoopAddTimer (CFRunLoopGetMain (), timer, kCFRunLoopCommonModes);
}
