// The start of the companion on Windows, and its own window.
#include "system.h"
#include "../companion.h"
#include <shellapi.h>
#include <shobjidl.h>

static const wchar_t* const NAME = L"Bloodline Companion";
static HWND window, message, code, sets, inputs, forget, folders;
static HFONT plain, large;

static void place () {
	UINT dpi = GetDpiForWindow (window);
	auto s = [dpi] (int size) { return MulDiv (size, static_cast<int> (dpi), 96); };
	for (auto font : {&plain, &large}) {
		if (*font) DeleteObject (*font);
		*font = CreateFontW (-s (font == &plain ? 15 : 40), 0, 0, 0, FW_NORMAL, 0, 0, 0, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
	}
	SendMessageW (message, WM_SETFONT, reinterpret_cast<WPARAM> (plain), TRUE);
	SendMessageW (forget, WM_SETFONT, reinterpret_cast<WPARAM> (plain), TRUE);
	SendMessageW (folders, WM_SETFONT, reinterpret_cast<WPARAM> (plain), TRUE);
	SendMessageW (sets, WM_SETFONT, reinterpret_cast<WPARAM> (plain), TRUE);
	SendMessageW (inputs, WM_SETFONT, reinterpret_cast<WPARAM> (plain), TRUE);
	SendMessageW (code, WM_SETFONT, reinterpret_cast<WPARAM> (large), TRUE);
	MoveWindow (message, s (20), s (16), s (340), s (64), TRUE);
	MoveWindow (code, s (20), s (84), s (340), s (52), TRUE);
	MoveWindow (sets, s (20), s (142), s (340), s (24), TRUE);
	MoveWindow (inputs, s (20), s (166), s (340), s (24), TRUE);
	MoveWindow (forget, s (20), s (202), s (165), s (32), TRUE);
	MoveWindow (folders, s (195), s (202), s (165), s (32), TRUE);
	RECT size {0, 0, s (380), s (250)};
	AdjustWindowRectExForDpi (&size, static_cast<DWORD> (GetWindowLongPtrW (window, GWL_STYLE)), FALSE, 0, dpi);
	SetWindowPos (window, nullptr, 0, 0, size.right - size.left, size.bottom - size.top, SWP_NOMOVE | SWP_NOZORDER);
}

std::string choose_folder (const std::string& title) {
	std::string result;
	IFileOpenDialog* dialog = nullptr;
	if (FAILED (CoCreateInstance (CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS (&dialog)))) return result;
	FILEOPENDIALOGOPTIONS options = 0;
	dialog->GetOptions (&options);
	dialog->SetOptions (options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
	dialog->SetTitle (widen (title).c_str ());
	// The browser is in front, and a window behind it would not be seen.
	if (window) SetWindowPos (window, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
	auto owner = window ? window : GetForegroundWindow ();
	if (window) SetForegroundWindow (window);
	IShellItem* item = nullptr;
	wchar_t* path = nullptr;
	if (SUCCEEDED (dialog->Show (owner)) && SUCCEEDED (dialog->GetResult (&item)) && SUCCEEDED (item->GetDisplayName (SIGDN_FILESYSPATH, &path))) result = narrow (path);
	CoTaskMemFree (path);
	if (item) item->Release ();
	dialog->Release ();
	if (window) SetWindowPos (window, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
	// A whole drive is `D:`.
	if (result.size () == 3 && result[2] == '\\') result.pop_back ();
	return result;
}

void show_status (const Shown& now) {
	static std::string code_before;
	SetWindowTextW (message, widen (now.message).c_str ());
	SetWindowTextW (code, widen (now.code).c_str ());
	if (now.code != code_before) {
		// The code has to be seen, so the window stays above the browser while there is one.
		if (!now.code.empty ()) ShowWindow (window, SW_SHOWNOACTIVATE);
		SetWindowPos (window, now.code.empty () ? HWND_NOTOPMOST : HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
		code_before = now.code;
	}
	SendMessageW (sets, BM_SETCHECK, now.sets ? BST_CHECKED : BST_UNCHECKED, 0);
	SendMessageW (inputs, BM_SETCHECK, now.inputs ? BST_CHECKED : BST_UNCHECKED, 0);
	EnableWindow (folders, now.folders);
}
bool ask_user (const std::string& question) {
	return MessageBoxW (window, widen (question).c_str (), NAME, MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND) == IDYES;
}
void tell_user (const std::string& text) { MessageBoxW (window, widen (text).c_str (), NAME, MB_OK | MB_ICONINFORMATION); }

static LRESULT CALLBACK on_message (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
	switch (kind) {
		case WM_COMMAND:
			if (reinterpret_cast<HWND> (second) == sets) { answer_sets (SendMessageW (sets, BM_GETCHECK, 0, 0) == BST_CHECKED); refresh (); }
			if (reinterpret_cast<HWND> (second) == inputs) { answer_inputs (SendMessageW (inputs, BM_GETCHECK, 0, 0) == BST_CHECKED); refresh (); }
			if (reinterpret_cast<HWND> (second) == forget &&
				MessageBoxW (hwnd, L"Disconnect every browser page? Each one then needs a new code to use your plugins.", NAME, MB_OKCANCEL | MB_ICONQUESTION) == IDOK) forget_pages ();
			if (reinterpret_cast<HWND> (second) == folders &&
				MessageBoxW (hwnd, L"Take all folders of sounds back? Bloodline then has to ask for them again.", NAME, MB_OKCANCEL | MB_ICONQUESTION) == IDOK) { forget_folders (); refresh (); }
			return 0;
		case WM_DPICHANGED: place (); return 0;
		case WM_CTLCOLORSTATIC: SetBkMode (reinterpret_cast<HDC> (first), TRANSPARENT); return reinterpret_cast<LRESULT> (GetSysColorBrush (COLOR_WINDOW));
		case WM_CLOSE:
			if (status ().plugins && MessageBoxW (hwnd, L"Plugins are open in Bloodline. Close them and quit?", NAME, MB_OKCANCEL | MB_ICONQUESTION) != IDOK) return 0;
			DestroyWindow (hwnd);
			return 0;
		case WM_DESTROY: PostQuitMessage (0); return 0;
	}
	return DefWindowProcW (hwnd, kind, first, second);
}

/**
 * Lets the page start this program by the address `bloodline-companion:`, for this user alone. The browser asks first. It
 * is written at every start, so it follows the program when it is moved. What stands after the colon is never read.
 */
static void register_address () {
	wchar_t path[MAX_PATH];
	DWORD length = GetModuleFileNameW (nullptr, path, MAX_PATH);
	if (!length || length == MAX_PATH) return;
	const std::wstring root = L"Software\\Classes\\bloodline-companion";
	auto put = [] (const std::wstring& key, const wchar_t* name, const std::wstring& value) {
		RegSetKeyValueW (HKEY_CURRENT_USER, key.c_str (), name, REG_SZ, value.c_str (), static_cast<DWORD> ((value.size () + 1) * sizeof (wchar_t)));
	};
	put (root, nullptr, L"URL:Bloodline Companion");
	put (root, L"URL Protocol", L"");
	put (root + L"\\shell\\open\\command", nullptr, L"\"" + std::wstring (path) + L"\" \"%1\"");
}

static int run_companion (bool log) {
	CreateMutexW (nullptr, FALSE, L"BloodlineCompanion");
	if (GetLastError () == ERROR_ALREADY_EXISTS) {
		if (HWND other = FindWindowW (NAME, nullptr)) { ShowWindow (other, SW_RESTORE); SetForegroundWindow (other); }
		return 0;
	}
	start_main ();
	WNDCLASSW kind {};
	kind.lpfnWndProc = on_message;
	kind.hInstance = GetModuleHandleW (nullptr);
	kind.lpszClassName = NAME;
	kind.hbrBackground = GetSysColorBrush (COLOR_WINDOW);
	kind.hCursor = LoadCursorW (nullptr, MAKEINTRESOURCEW (32512));
	kind.hIcon = LoadIconW (kind.hInstance, MAKEINTRESOURCEW (1));
	RegisterClassW (&kind);
	window = CreateWindowW (NAME, NAME, WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX, CW_USEDEFAULT, CW_USEDEFAULT, 400, 240, nullptr, nullptr, kind.hInstance, nullptr);
	message = CreateWindowW (L"STATIC", L"", WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	code = CreateWindowW (L"STATIC", L"", WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	sets = CreateWindowW (L"BUTTON", L"Let Bloodline find Ableton Live sets on all drives", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_AUTOCHECKBOX, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	inputs = CreateWindowW (L"BUTTON", L"Let Bloodline hear the inputs of sound drivers", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_AUTOCHECKBOX, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	forget = CreateWindowW (L"BUTTON", L"Disconnect all pages\u2026", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	folders = CreateWindowW (L"BUTTON", L"Forget sound folders\u2026", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	place ();

	own_window = window;

	if (!start_companion (log)) {
		MessageBoxW (nullptr, L"Another program is using the connection that Bloodline needs (port 47813).", NAME, MB_ICONERROR);
		return 1;
	}
	// Windows can offer to reopen the companion after a crash. A normal quit must stay a quit.
	RegisterApplicationRestart (L"", RESTART_NO_HANG | RESTART_NO_PATCH | RESTART_NO_REBOOT);
	register_address ();
	ShowWindow (window, SW_SHOW);
	run_main ();
	return 0;
}

int WINAPI wWinMain (HINSTANCE, HINSTANCE, wchar_t*, int) {
	SetProcessDpiAwarenessContext (DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
	int count;
	wchar_t** words = CommandLineToArgvW (GetCommandLineW (), &count);
	auto is = [&] (int at, const wchar_t* word) { return count > at && !wcscmp (words[at], word); };
	int result;
	if (is (1, L"--helper") && count >= 6) {
		// A crash must end the process at once, not wait behind a message from Windows.
		SetErrorMode (SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX | SEM_NOOPENFILEERRORBOX);
		SetUnhandledExceptionFilter ([] (EXCEPTION_POINTERS*) -> LONG { TerminateProcess (GetCurrentProcess (), 3); return 0; });
		Pipe pipe;
		pipe.in = static_cast<Stream> (_wcstoui64 (words[2], nullptr, 10));
		pipe.out = static_cast<Stream> (_wcstoui64 (words[3], nullptr, 10));
		std::vector<std::string> arguments;
		for (int i = 4; i < count; i++) arguments.push_back (narrow (words[i]));
		result = run_helper (pipe, arguments);
	} else if (is (1, L"--app")) {
		if (count < 3 || !*words[2]) return 1;
		start_main ();
		if (!start_companion (false, narrow (words[2]), count > 3 ? _wtoi (words[3]) : 0)) return 1;
		run_main ();
		result = 0;
	} else {
		result = run_companion (is (1, L"--log"));
	}
	fflush (stdout);
	// Some plugins crash while Windows unloads them. Everything is saved by now, so skip that.
	TerminateProcess (GetCurrentProcess (), static_cast<UINT> (result));
	return result;
}
