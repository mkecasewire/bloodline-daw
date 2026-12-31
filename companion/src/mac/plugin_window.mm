// The window around a plugin's view on macOS. A Mac counts in points on every screen, and so does the plugin, so nobody is told a scale.
// Started by the installed Bloodline, these windows follow it: before its window while it or a plugin is used, and hidden when it is.
#include "system.h"
#include "../platform.h"
#include "pluginterfaces/gui/iplugview.h"
#include <cstdlib>
#include <unistd.h>

const char* const VIEW_TYPE = Steinberg::kPlatformTypeNSView;
void* frame_interface (const char*) { return nullptr; }

namespace {

class Window;

/** The installed Bloodline, which hands over its number to the companion, and so to each helper. 0 for the separate companion. */
pid_t bloodline () {
	static const pid_t number = [] {
		const char* text = getenv ("BLOODLINE_APP");
		return text ? atoi (text) : 0;
	} ();
	return number;
}

/** Whether Bloodline is in front, or one of its plugins, each of which runs in a program of its own. */
bool bloodline_is_used () {
	NSRunningApplication* front = NSWorkspace.sharedWorkspace.frontmostApplication;
	if (!front) return false;
	NSString* ours = NSBundle.mainBundle.bundleIdentifier;
	return front.processIdentifier == bloodline () || front.processIdentifier == getpid () || (ours && [front.bundleIdentifier isEqualToString:ours]);
}

/** The number of Bloodline's window on the screen that is seen now, or 0. macOS tells this without asking the user. */
NSInteger bloodline_window () {
	NSArray* all = CFBridgingRelease (CGWindowListCopyWindowInfo (kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
	for (NSDictionary* one in all) {
		if ([one[(__bridge NSString*) kCGWindowOwnerPID] intValue] == bloodline () && [one[(__bridge NSString*) kCGWindowLayer] intValue] == 0) {
			return [one[(__bridge NSString*) kCGWindowNumber] integerValue];
		}
	}
	return 0;
}

} // namespace

@interface PluginWindowWatcher : NSObject <NSWindowDelegate>
@property (nonatomic) Window* owner;
- (void)follow;
@end

void make_menu () {
	if (NSApp.mainMenu) return;
	NSMenu* bar = [NSMenu new];
	auto add = [bar] (NSString* title) {
		NSMenu* menu = [[NSMenu alloc] initWithTitle:title];
		[bar addItemWithTitle:title action:nil keyEquivalent:@""].submenu = menu;
		return menu;
	};
	NSMenu* first = add (@"Bloodline Companion");
	[first addItemWithTitle:@"Close Window" action:@selector (performClose:) keyEquivalent:@"w"];
	NSMenu* edit = add (@"Edit");
	[edit addItemWithTitle:@"Undo" action:@selector (undo:) keyEquivalent:@"z"];
	[edit addItemWithTitle:@"Redo" action:@selector (redo:) keyEquivalent:@"Z"];
	[edit addItem:NSMenuItem.separatorItem];
	[edit addItemWithTitle:@"Cut" action:@selector (cut:) keyEquivalent:@"x"];
	[edit addItemWithTitle:@"Copy" action:@selector (copy:) keyEquivalent:@"c"];
	[edit addItemWithTitle:@"Paste" action:@selector (paste:) keyEquivalent:@"v"];
	[edit addItemWithTitle:@"Select All" action:@selector (selectAll:) keyEquivalent:@"a"];
	NSApp.mainMenu = bar;
}

namespace {

class Window : public PluginWindow {
public:
	Window (const std::string& title, bool resizable, PluginWindowEvents given) : events (std::move (given)) {
		make_menu ();
		// It cannot be put into the Dock, where each plugin would be an icon.
		auto style = NSWindowStyleMaskTitled | NSWindowStyleMaskClosable | (resizable ? NSWindowStyleMaskResizable : 0);
		window = [[NSWindow alloc] initWithContentRect:NSMakeRect (0, 0, 800, 600) styleMask:style backing:NSBackingStoreBuffered defer:NO];
		window.releasedWhenClosed = NO;
		// With the installed Bloodline it may come onto the screen that Bloodline fills. A browser that does so stays alone.
		window.collectionBehavior = bloodline () ? NSWindowCollectionBehaviorMoveToActiveSpace | NSWindowCollectionBehaviorFullScreenAuxiliary : NSWindowCollectionBehaviorFullScreenNone;
		window.title = @(title.c_str ());
		watcher = [PluginWindowWatcher new];
		watcher.owner = this;
		window.delegate = watcher;
		if (bloodline ()) [watcher follow];
	}
	~Window () override {
		watcher.owner = nullptr;
		[NSWorkspace.sharedWorkspace.notificationCenter removeObserver:watcher];
		window.delegate = nil;
		[window close];
	}
	void* parent () override { return (__bridge void*) window.contentView; }
	float scale () override { return 0; }
	void resize (int width, int height) override {
		NSRect old = window.frame, now = [window frameRectForContentRect:NSMakeRect (0, 0, width, height)];
		// The upper left corner stays, though a Mac counts from the lower one.
		now.origin = NSMakePoint (old.origin.x, NSMaxY (old) - now.size.height);
		bool before = sizing;
		sizing = true;
		[window setFrame:now display:YES];
		sizing = before;
	}
	void show () override {
		if (!placed) {
			// The windows of several plugins do not know of each other, and should not hide each other.
			[window center];
			CGFloat step = getpid () % 8 * 24;
			[window setFrameOrigin:NSMakePoint (window.frame.origin.x + step, window.frame.origin.y - step)];
			placed = true;
		}
		wanted = true;
		bring ();
		// macOS takes a moment to hide a program, and would still do it to this window.
		if (NSProcessInfo.processInfo.systemUptime - left > 0.5) return;
		__weak PluginWindowWatcher* still = watcher;
		dispatch_after (dispatch_time (DISPATCH_TIME_NOW, 200 * NSEC_PER_MSEC), dispatch_get_main_queue (), ^{
			if (still.owner && still.owner->wanted) still.owner->bring ();
		});
	}
	void hide () override {
		wanted = false;
		[window orderOut:nil];
		if (!NSApp.active) return;
		if (bloodline ()) {
			// Gives the keyboard back. The windows of other plugins stay.
			NSRunningApplication* app = [NSRunningApplication runningApplicationWithProcessIdentifier:bloodline ()];
			[app activateWithOptions:NSApplicationActivateIgnoringOtherApps];
			return;
		}
		// Gives the keyboard back to the browser.
		[NSApp hide:nil];
		left = NSProcessInfo.processInfo.systemUptime;
	}

	NSSize allowed (NSSize frame) {
		NSSize inside = [window contentRectForFrameRect:NSMakeRect (0, 0, frame.width, frame.height)].size;
		int width = static_cast<int> (inside.width), height = static_cast<int> (inside.height);
		if (!events.resizing (width, height)) return frame;
		return [window frameRectForContentRect:NSMakeRect (0, 0, width, height)].size;
	}
	void resized () {
		if (sizing) return;
		NSSize inside = window.contentView.frame.size;
		int width = static_cast<int> (inside.width), height = static_cast<int> (inside.height);
		// Buttons and keys of macOS change the size without asking first.
		if (events.resizing (width, height) && (width != static_cast<int> (inside.width) || height != static_cast<int> (inside.height))) resize (width, height);
		events.resized (width, height);
	}
	void close () {
		hide ();
		events.closed ();
	}

	/** Another program came to the front, or Bloodline was hidden or shown, or another screen is seen. */
	void follow () {
		if (!wanted) return;
		NSRunningApplication* app = [NSRunningApplication runningApplicationWithProcessIdentifier:bloodline ()];
		if (!app || app.hidden) {
			[window orderOut:nil];
			return;
		}
		NSInteger below = bloodline_window ();
		if (bloodline_is_used ()) {
			window.level = NSFloatingWindowLevel;
			// Follows Bloodline to where it fills the screen, but not to a desktop that Bloodline is not on.
			if (!window.visible || (below && !window.onActiveSpace)) [window orderFrontRegardless];
			return;
		}
		// Under the other program, but still over Bloodline. A window that changes its level comes before all others there.
		if (window.level == NSNormalWindowLevel || !window.visible) return;
		window.level = NSNormalWindowLevel;
		if (below) [window orderWindow:NSWindowAbove relativeTo:below];
		else [window orderBack:nil];
	}

private:
	NSWindow* window;
	PluginWindowWatcher* watcher;
	PluginWindowEvents events;
	bool sizing {false}, placed {false}, wanted {false};
	/** When this program was last hidden. */
	NSTimeInterval left {-1};

	void bring () {
		if (bloodline ()) window.level = NSFloatingWindowLevel;
		[NSApp unhideWithoutActivation];
		[window makeKeyAndOrderFront:nil];
		// macOS may refuse to take the keyboard away from the browser. This puts the window above it in any case.
		[window orderFrontRegardless];
		[NSApp activateIgnoringOtherApps:YES];
	}
};

} // namespace

@implementation PluginWindowWatcher
- (void)follow {
	NSNotificationCenter* center = NSWorkspace.sharedWorkspace.notificationCenter;
	for (NSNotificationName name in @[NSWorkspaceDidActivateApplicationNotification, NSWorkspaceDidHideApplicationNotification,
			NSWorkspaceDidUnhideApplicationNotification, NSWorkspaceActiveSpaceDidChangeNotification]) {
		[center addObserver:self selector:@selector (changed:) name:name object:nil];
	}
}
- (void)changed:(NSNotification*)note {
	(void) note;
	if (self.owner) self.owner->follow ();
}
- (NSSize)windowWillResize:(NSWindow*)window toSize:(NSSize)wanted {
	(void) window;
	return self.owner ? self.owner->allowed (wanted) : wanted;
}
- (void)windowDidResize:(NSNotification*)note {
	(void) note;
	if (self.owner) self.owner->resized ();
}
- (BOOL)windowShouldClose:(NSWindow*)window {
	(void) window;
	if (self.owner) self.owner->close ();
	return NO;
}
@end

std::unique_ptr<PluginWindow> PluginWindow::make (const std::string& title, bool resizable, PluginWindowEvents events) {
	return std::make_unique<Window> (title, resizable, std::move (events));
}
