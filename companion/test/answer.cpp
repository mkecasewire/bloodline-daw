// Answers the questions of the companion for check.mjs, as a person would with the mouse. It waits for up to 20 seconds.
// Usage: Answer space | letter | enter     presses that key in the window of a plugin.
//        Answer yes | no | tick | inputs | cancel | take | <path>     `tick` and `inputs` press a box in the window, the last three answer the
// question for a folder with nothing, take all folders back, and choose the one at this path.
#include <windows.h>

static const wchar_t* const CHOOSE = L"Choose a folder of sounds that Bloodline may list and play";

/** The field for the name in the window that asks for a folder: the one with this number on Windows, else the first there is. */
static BOOL CALLBACK find_field (HWND child, LPARAM result) {
	wchar_t kind[16] {};
	GetClassNameW (child, kind, 16);
	if (wcscmp (kind, L"Edit") || !IsWindowVisible (child)) return TRUE;
	*reinterpret_cast<HWND*> (result) = child;
	return GetDlgCtrlID (child) != 1152;
}

int WINAPI wWinMain (HINSTANCE, HINSTANCE, wchar_t* what, int) {
	const wchar_t* const name = L"Bloodline Companion";
	for (int i = 0; i < 200; i++, Sleep (100)) {
		WPARAM key = !wcscmp (what, L"space") ? VK_SPACE : !wcscmp (what, L"letter") ? 'A' : !wcscmp (what, L"enter") ? VK_RETURN : 0;
		if (key) {
			HWND inside = FindWindowExW (FindWindowW (L"BloodlinePlugin", nullptr), nullptr, L"STATIC", nullptr);
			if (inside) { PostMessageW (inside, WM_KEYDOWN, key, 1); PostMessageW (inside, WM_KEYUP, key, 0xc0000001); return 0; }
		} else if (!wcscmp (what, L"tick")) {
			HWND box = FindWindowExW (FindWindowW (name, nullptr), nullptr, L"BUTTON", L"Let Bloodline find Ableton Live sets on all drives");
			if (box) { SendMessageW (box, BM_CLICK, 0, 0); return 0; }
		} else if (!wcscmp (what, L"inputs")) {
			HWND box = FindWindowExW (FindWindowW (name, nullptr), nullptr, L"BUTTON", L"Let Bloodline hear the inputs of sound drivers");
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
			}
			return IsWindow (dialog) ? 3 : 0;
		} else if (HWND question = FindWindowW (L"#32770", name)) {
			PostMessageW (question, WM_COMMAND, wcscmp (what, L"yes") ? IDNO : GetDlgItem (question, IDYES) ? IDYES : IDOK, 0);
			return 0;
		}
	}
	return 1;
}
