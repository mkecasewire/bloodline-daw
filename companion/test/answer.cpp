// Answers the questions of the companion for check.mjs, as a person would with the mouse. It waits for up to 20 seconds.
// Usage: Answer yes | no | tick | cancel | take | <path>     `tick` presses the box in the window, the last three answer the
// question for a folder with nothing, take all folders back, and choose the one at this path.
#include <windows.h>
#include <cstdio>

static const wchar_t* const CHOOSE = L"Choose a folder of sounds that Bloodline may list and play";

/** The field for the name in the window that asks for a folder: the one with this number on Windows, else the first there is. */
static BOOL CALLBACK find_field (HWND child, LPARAM result) {
	wchar_t kind[16] {};
	GetClassNameW (child, kind, 16);
	if (wcscmp (kind, L"Edit") || !IsWindowVisible (child)) return TRUE;
	*reinterpret_cast<HWND*> (result) = child;
	return GetDlgCtrlID (child) != 1152;
}

static BOOL CALLBACK tell (HWND child, LPARAM) {
	wchar_t kind[64] {}, text[200] {};
	GetClassNameW (child, kind, 64);
	SendMessageTimeoutW (child, WM_GETTEXT, 200, reinterpret_cast<LPARAM> (text), SMTO_ABORTIFHUNG, 500, nullptr);
	printf ("    %ls %d %s \"%ls\"\n", kind, GetDlgCtrlID (child), IsWindowVisible (child) ? "seen" : "hidden", text);
	return TRUE;
}

int WINAPI wWinMain (HINSTANCE, HINSTANCE, wchar_t* what, int) {
	const wchar_t* const name = L"Bloodline Companion";
	for (int i = 0; i < 200; i++, Sleep (100)) {
		if (!wcscmp (what, L"tick")) {
			HWND box = FindWindowExW (FindWindowW (name, nullptr), nullptr, L"BUTTON", L"Let Bloodline find Ableton Live sets on all drives");
			if (box) { SendMessageW (box, BM_CLICK, 0, 0); return 0; }
		} else if (!wcscmp (what, L"take")) {
			HWND button = FindWindowExW (FindWindowW (name, nullptr), nullptr, L"BUTTON", L"Forget sound folders\u2026");
			if (button) { PostMessageW (button, BM_CLICK, 0, 0); what = const_cast<wchar_t*> (L"yes"); }
		} else if (HWND dialog = FindWindowW (nullptr, CHOOSE)) {
			// It is still filling itself, and may miss the first answer. The next question comes only once it has gone.
			for (int again = 0; again < 10 && IsWindow (dialog); again++) {
				Sleep (1000);
				HWND field = nullptr;
				EnumChildWindows (dialog, find_field, reinterpret_cast<LPARAM> (&field));
				bool cancel = !wcscmp (what, L"cancel");
				// Windows only goes to the folder at first, and then takes the one it shows if no name stands there.
				if (!cancel && field) SendMessageW (field, WM_SETTEXT, 0, reinterpret_cast<LPARAM> (again % 2 ? L"" : what));
				if (cancel || field) PostMessageW (dialog, WM_COMMAND, cancel ? IDCANCEL : IDOK, 0);
				for (int wait = 0; wait < 10 && IsWindow (dialog); wait++) Sleep (100);
				printf ("    %ls: %d %s\n", what, again, IsWindow (dialog) ? "still open" : "closed");
				if (again == 2 && IsWindow (dialog)) EnumChildWindows (dialog, tell, 0);
			}
			return IsWindow (dialog) ? 3 : 0;
		} else if (HWND question = FindWindowW (L"#32770", name)) {
			PostMessageW (question, WM_COMMAND, wcscmp (what, L"yes") ? IDNO : GetDlgItem (question, IDYES) ? IDYES : IDOK, 0);
			return 0;
		}
	}
	return 1;
}
