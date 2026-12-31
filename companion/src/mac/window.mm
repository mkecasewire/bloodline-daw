// The window of the companion on macOS, its questions, and what macOS asks of the program.
#include "system.h"
#include "../companion.h"
#include "../driver.h"
#include <unistd.h>

static NSString* const NAME = @"Bloodline Companion";
/** Between two starts of the companion. Any program of this user can send it, so it says nothing but "show the window". */
static NSNotificationName const SHOW = @"bloodline.companion.show";

@interface Companion : NSObject <NSApplicationDelegate, NSWindowDelegate>
@end

static Companion* companion;
static NSWindow* window;
static NSTextField *message, *code;
static NSButton *sets, *inputs, *forget, *folders;

// ---- Questions

/**
 * While a question is open, a key that was meant for another window must not answer it. The question does not take the keyboard
 * from the browser, and keys do nothing in its first second and in the first after macOS gives the keyboard to this program.
 */
class Guard {
public:
	/** Escape presses `no`, if there is one. */
	explicit Guard (NSButton* no) {
		__block NSTimeInterval since = NSProcessInfo.processInfo.systemUptime;
		active = [NSNotificationCenter.defaultCenter addObserverForName:NSApplicationDidBecomeActiveNotification object:nil queue:nil usingBlock:^(NSNotification*) {
			since = NSProcessInfo.processInfo.systemUptime;
		}];
		keys = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent* (NSEvent* event) {
			if (event.ARepeat || NSProcessInfo.processInfo.systemUptime - since < 1) return nil;
			if (!no || event.keyCode != 53) return event;
			[no performClick:nil];
			return nil;
		}];
		// Where the browser hides everything else, the icon in the Dock still shows that there is a question.
		[NSApp requestUserAttention:NSInformationalRequest];
	}
	~Guard () {
		[NSEvent removeMonitor:keys];
		[NSNotificationCenter.defaultCenter removeObserver:active];
	}

private:
	id active, keys;
};

/** Above all other windows, on every desktop. By itself macOS leaves a question behind the browser. */
static void put_above (NSWindow* question) {
	question.level = NSModalPanelWindowLevel;
	question.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
}

/** Without `yes` there is nothing to choose. */
static bool ask (NSString* text, NSString* no, NSString* yes) {
	NSAlert* alert = [NSAlert new];
	auto end = [text rangeOfString:@"\n\n"];
	alert.messageText = end.length ? [text substringToIndex:end.location] : text;
	if (end.length) alert.informativeText = [text substringFromIndex:NSMaxRange (end)];
	// The first one is the default, but macOS gives one called Cancel only Escape.
	NSButton* first = [alert addButtonWithTitle:no];
	first.keyEquivalent = @"\r";
	if (yes) [alert addButtonWithTitle:yes];
	put_above (alert.window);
	Guard guard (first);
	return [alert runModal] == NSAlertSecondButtonReturn;
}
bool ask_user (const std::string& question) { return ask (@(question.c_str ()), @"No", @"Yes"); }
void tell_user (const std::string& text) { ask (@(text.c_str ()), @"OK", nil); }

/** Any folder but `/`, which has no name and holds all drives. Refused here, the user can go on choosing. */
@interface FolderJudge : NSObject <NSOpenSavePanelDelegate>
@end
@implementation FolderJudge
- (BOOL)panel:(id)panel shouldEnableURL:(NSURL*)address {
	(void) panel;
	return ![address.path isEqual:@"/"];
}
- (BOOL)panel:(id)panel validateURL:(NSURL*)address error:(NSError**)error {
	if ([self panel:panel shouldEnableURL:address]) return YES;
	if (error) *error = [NSError errorWithDomain:NAME code:1 userInfo:@{NSLocalizedDescriptionKey: @"Choose a folder on this drive, not the whole drive of your Mac."}];
	return NO;
}
@end

std::string choose_folder (const std::string& title) {
	NSOpenPanel* panel = [NSOpenPanel openPanel];
	panel.canChooseFiles = NO;
	panel.canChooseDirectories = YES;
	panel.message = @(title.c_str ());
	panel.prompt = @"Choose";
	FolderJudge* judge = [FolderJudge new];
	panel.delegate = judge;
	put_above (panel);
	Guard guard (nil);
	return [panel runModal] == NSModalResponseOK ? panel.URL.path.UTF8String : "";
}

// ---- The window

void show_status (const Shown& now) {
	static std::string code_before;
	message.stringValue = @(now.message.c_str ());
	code.stringValue = @(now.code.c_str ());
	if (now.code != code_before) {
		// The code has to be seen, so the window stays above the browser while there is one. The keyboard stays where it is.
		bool some = !now.code.empty ();
		window.level = some ? NSFloatingWindowLevel : NSNormalWindowLevel;
		window.collectionBehavior = some ? NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary : NSWindowCollectionBehaviorDefault;
		if (some) {
			[NSApp unhideWithoutActivation];
			if (window.miniaturized) [window deminiaturize:nil];
			[window orderFrontRegardless];
			[NSApp requestUserAttention:NSInformationalRequest];
		}
		code_before = now.code;
	}
	sets.state = now.sets ? NSControlStateValueOn : NSControlStateValueOff;
	inputs.state = now.inputs ? NSControlStateValueOn : NSControlStateValueOff;
	folders.enabled = now.folders;

	static id awake;
	bool connected = status ().pages > 0;
	if (connected && !awake) awake = keep_awake ();
	if (!connected && awake) {
		[NSProcessInfo.processInfo endActivity:awake];
		awake = nil;
	}
}

void show_window () {
	[NSApp unhide:nil];
	// A question that is open stays in front.
	if (NSApp.modalWindow) [NSApp.modalWindow orderFrontRegardless];
	else {
		if (window.miniaturized) [window deminiaturize:nil];
		[window makeKeyAndOrderFront:nil];
		[window orderFrontRegardless];
	}
	[NSApp activateIgnoringOtherApps:YES];
}

void show_other_window () {
	[NSDistributedNotificationCenter.defaultCenter postNotificationName:SHOW object:nil userInfo:nil deliverImmediately:YES];
}

@implementation Companion
- (void)show:(NSNotification*)note {
	(void) note;
	show_window ();
}
- (void)answerSets:(id)sender {
	(void) sender;
	answer_sets (sets.state == NSControlStateValueOn);
	refresh ();
}
- (void)answerInputs:(id)sender {
	(void) sender;
	answer_inputs (inputs.state == NSControlStateValueOn);
	refresh ();
}
- (void)forgetPages:(id)sender {
	(void) sender;
	if (ask (@"Disconnect every browser page?\n\nEach one then needs a new code to use your plugins.", @"Cancel", @"Disconnect")) forget_pages ();
	refresh ();
}
- (void)forgetFolders:(id)sender {
	(void) sender;
	if (ask (@"Take all folders of sounds back?\n\nBloodline then has to ask for them again.", @"Cancel", @"Take Back")) forget_folders ();
	refresh ();
}
- (BOOL)windowShouldClose:(NSWindow*)sender {
	(void) sender;
	[NSApp terminate:nil];
	return NO;
}
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication*)app {
	(void) app;
	bool stay = status ().plugins && !ask (@"Plugins are open in Bloodline.\n\nClose them and quit?", @"Cancel", @"Quit");
	return stay ? NSTerminateCancel : NSTerminateNow;
}
- (void)applicationWillTerminate:(NSNotification*)note {
	(void) note;
	// Other threads still work, and everything is saved by now.
	fflush (stdout);
	_exit (0);
}
/** By its address. Any website can use that, so what stands in it is not even looked at. */
- (void)application:(NSApplication*)app openURLs:(NSArray<NSURL*>*)addresses {
	(void) app;
	(void) addresses;
	show_window ();
}
/** Started again, or its icon was clicked. */
- (BOOL)applicationShouldHandleReopen:(NSApplication*)app hasVisibleWindows:(BOOL)some {
	(void) app;
	(void) some;
	show_window ();
	return NO;
}
@end

void make_window () {
	companion = [Companion new];
	NSApp.delegate = companion;
	// The helpers are this program too, and must not be seen in the Dock. This one can be found there when it is behind the browser.
	NSApp.activationPolicy = NSApplicationActivationPolicyRegular;
	make_menu ();
	NSMenu* menu = [NSApp.mainMenu itemAtIndex:0].submenu;
	[menu addItemWithTitle:@"Minimize" action:@selector (performMiniaturize:) keyEquivalent:@"m"];
	[menu addItemWithTitle:@"Hide Bloodline Companion" action:@selector (hide:) keyEquivalent:@"h"];
	[menu addItem:NSMenuItem.separatorItem];
	[menu addItemWithTitle:@"Quit Bloodline Companion" action:@selector (terminate:) keyEquivalent:@"q"];

	const CGFloat more = HAS_DRIVERS ? 24 : 0;
	window = [[NSWindow alloc] initWithContentRect:NSMakeRect (0, 0, 380, 226 + more)
		styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | NSWindowStyleMaskMiniaturizable backing:NSBackingStoreBuffered defer:NO];
	window.releasedWhenClosed = NO;
	window.title = NAME;
	window.delegate = companion;
	message = [NSTextField wrappingLabelWithString:@""];
	message.selectable = NO;
	code = [NSTextField labelWithString:@""];
	code.font = [NSFont monospacedDigitSystemFontOfSize:40 weight:NSFontWeightRegular];
	sets = [NSButton checkboxWithTitle:@"Let Bloodline find Ableton Live sets on all drives" target:companion action:@selector (answerSets:)];
	inputs = [NSButton checkboxWithTitle:@"Let Bloodline hear the inputs of sound drivers" target:companion action:@selector (answerInputs:)];
	inputs.hidden = !HAS_DRIVERS;
	forget = [NSButton buttonWithTitle:@"Disconnect all pages\u2026" target:companion action:@selector (forgetPages:)];
	folders = [NSButton buttonWithTitle:@"Forget sound folders\u2026" target:companion action:@selector (forgetFolders:)];
	message.frame = NSMakeRect (20, 146 + more, 340, 64);
	code.frame = NSMakeRect (20, 90 + more, 340, 52);
	sets.frame = NSMakeRect (20, 60 + more, 340, 24);
	inputs.frame = NSMakeRect (20, 60, 340, 24);
	forget.frame = NSMakeRect (20, 16, 165, 32);
	folders.frame = NSMakeRect (195, 16, 165, 32);
	for (NSView* part in @[message, code, sets, inputs, forget, folders]) [window.contentView addSubview:part];
	[window center];
	[NSDistributedNotificationCenter.defaultCenter addObserver:companion selector:@selector (show:) name:SHOW object:nil suspensionBehavior:NSNotificationSuspensionBehaviorDeliverImmediately];
}
