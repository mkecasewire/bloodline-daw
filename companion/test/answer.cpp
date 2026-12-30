// Answers the companion's question about Live sets for check.mjs, as a person would with the mouse. It waits for up to 20 seconds.
// Usage: Answer yes | no | tick     The last presses the box in the window.
#include <windows.h>

int WINAPI wWinMain (HINSTANCE, HINSTANCE, wchar_t* what, int) {
	const wchar_t* const name = L"Bloodline Companion";
	for (int i = 0; i < 200; i++, Sleep (100)) {
		if (!wcscmp (what, L"tick")) {
			HWND box = FindWindowExW (FindWindowW (name, nullptr), nullptr, L"BUTTON", L"Let Bloodline find Ableton Live sets on all drives");
			if (box) { SendMessageW (box, BM_CLICK, 0, 0); return 0; }
		} else if (HWND question = FindWindowW (L"#32770", name)) {
			PostMessageW (question, WM_COMMAND, wcscmp (what, L"yes") ? IDNO : IDYES, 0);
			return 0;
		}
	}
	return 1;
}
