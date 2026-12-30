// Bloodline's companion: a small window, the connection to the page, and one process for each plugin.
#include "server.h"
#include <ole2.h>
#include <shellapi.h>
#include <shlobj.h>
#include <shobjidl.h>
#include <cstdio>

std::string narrow (const std::wstring& text) {
	std::string result (static_cast<size_t> (WideCharToMultiByte (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), nullptr, 0, nullptr, nullptr)), 0);
	WideCharToMultiByte (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), &result[0], static_cast<int> (result.size ()), nullptr, nullptr);
	return result;
}
std::wstring widen (const std::string& text) {
	std::wstring result (static_cast<size_t> (MultiByteToWideChar (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), nullptr, 0)), 0);
	MultiByteToWideChar (CP_UTF8, 0, text.data (), static_cast<int> (text.size ()), &result[0], static_cast<int> (result.size ()));
	return result;
}
std::string quoted (const std::string& text) {
	// Plugins may give names that are not valid UTF-8. The page would close the connection over one.
	std::string result = "\"";
	for (char c : narrow (widen (text))) {
		if (c == '"' || c == '\\') result += '\\';
		if (static_cast<unsigned char> (c) < 32) result += ' ';
		else result += c;
	}
	return result + "\"";
}
std::string failure (const std::string& re, const std::string& why) { return "{\"re\":" + re + ",\"error\":" + quoted (why) + "}"; }

static const wchar_t* const NAME = L"Bloodline Companion";
static const UINT CHANGED = WM_APP + 1;
static HWND window, message, code, sets, forget, folders;
static HFONT plain, large;
static bool log_codes;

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
	SendMessageW (code, WM_SETFONT, reinterpret_cast<WPARAM> (large), TRUE);
	MoveWindow (message, s (20), s (16), s (340), s (64), TRUE);
	MoveWindow (code, s (20), s (84), s (340), s (52), TRUE);
	MoveWindow (sets, s (20), s (142), s (340), s (24), TRUE);
	MoveWindow (forget, s (20), s (178), s (165), s (32), TRUE);
	MoveWindow (folders, s (195), s (178), s (165), s (32), TRUE);
	RECT size {0, 0, s (380), s (226)};
	AdjustWindowRectExForDpi (&size, static_cast<DWORD> (GetWindowLongPtrW (window, GWL_STYLE)), FALSE, 0, dpi);
	SetWindowPos (window, nullptr, 0, 0, size.right - size.left, size.bottom - size.top, SWP_NOMOVE | SWP_NOZORDER);
}

/** Has the user choose a folder of sounds. Empty if they do not. */
static std::wstring choose_folder () {
	std::wstring result;
	IFileOpenDialog* dialog = nullptr;
	if (FAILED (CoCreateInstance (CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS (&dialog)))) return result;
	FILEOPENDIALOGOPTIONS options = 0;
	dialog->GetOptions (&options);
	dialog->SetOptions (options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
	dialog->SetTitle (L"Choose a folder of sounds that Bloodline may list and play");
	// The browser is in front, and a window behind it would not be seen.
	SetWindowPos (window, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW);
	SetForegroundWindow (window);
	IShellItem* item = nullptr;
	wchar_t* path = nullptr;
	if (SUCCEEDED (dialog->Show (window)) && SUCCEEDED (dialog->GetResult (&item)) && SUCCEEDED (item->GetDisplayName (SIGDN_FILESYSPATH, &path))) result = path;
	CoTaskMemFree (path);
	if (item) item->Release ();
	dialog->Release ();
	SetWindowPos (window, HWND_NOTOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
	return result;
}

static void refresh () {
	static std::string shown;
	auto now = status ();
	std::wstring text = now.pages ? L"Bloodline is connected." : L"Waiting for Bloodline. Open it in your browser.";
	if (now.plugins) text += L"\nPlugins open: " + std::to_wstring (now.plugins);
	if (now.scanning) text += L"\nLooking for plugins\u2026";
	if (!now.code.empty ()) text = L"Bloodline asks to use your plugins. If you just asked for this, type this code there:";
	SetWindowTextW (message, text.c_str ());
	SetWindowTextW (code, widen (now.code).c_str ());
	if (now.code != shown) {
		// The code has to be seen, so the window stays above the browser while there is one.
		if (!now.code.empty ()) ShowWindow (window, SW_SHOWNOACTIVATE);
		SetWindowPos (window, now.code.empty () ? HWND_NOTOPMOST : HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
		if (log_codes && !now.code.empty ()) { printf ("code %s\n", now.code.c_str ()); fflush (stdout); }
		shown = now.code;
	}
	SendMessageW (sets, BM_SETCHECK, now.sets ? BST_CHECKED : BST_UNCHECKED, 0);
	EnableWindow (folders, now.folders > 0);
	static bool asking;
	if (now.asks_for_sets && !asking) {
		// Messages go on while the question is open, so this function runs again.
		asking = true;
		answer_sets (MessageBoxW (window, L"Bloodline wants to look for Ableton Live sets on all drives of this computer.\n\n"
			L"The page in your browser can then see the names of all your sets and read them. Nothing is changed. "
			L"You can switch this off again in the companion's window.\n\nAllow this?", NAME, MB_YESNO | MB_ICONQUESTION | MB_DEFBUTTON2 | MB_TOPMOST | MB_SETFOREGROUND) == IDYES);
		asking = false;
		refresh ();
	} else if (now.asks_for_folder && !asking) {
		asking = true;
		if (!answer_folder (choose_folder ())) MessageBoxW (window, L"Bloodline can only use folders on the drives of this computer, not on a network.", NAME, MB_OK | MB_ICONINFORMATION);
		asking = false;
		refresh ();
	}
}

static LRESULT CALLBACK on_message (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
	switch (kind) {
		case CHANGED: refresh (); return 0;
		case WM_COMMAND:
			if (reinterpret_cast<HWND> (second) == sets) { answer_sets (SendMessageW (sets, BM_GETCHECK, 0, 0) == BST_CHECKED); refresh (); }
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

static int run_companion () {
	CreateMutexW (nullptr, FALSE, L"BloodlineCompanion");
	if (GetLastError () == ERROR_ALREADY_EXISTS) {
		if (HWND other = FindWindowW (NAME, nullptr)) { ShowWindow (other, SW_RESTORE); SetForegroundWindow (other); }
		return 0;
	}
	CoInitializeEx (nullptr, COINIT_APARTMENTTHREADED);
	wchar_t* local = nullptr;
	SHGetKnownFolderPath (FOLDERID_LocalAppData, 0, nullptr, &local);
	std::wstring folder = std::wstring (local ? local : L".") + L"\\" + NAME;
	CoTaskMemFree (local);
	CreateDirectoryW (folder.c_str (), nullptr);

	WNDCLASSW kind {};
	kind.lpfnWndProc = on_message;
	kind.hInstance = GetModuleHandleW (nullptr);
	kind.lpszClassName = NAME;
	kind.hbrBackground = GetSysColorBrush (COLOR_WINDOW);
	kind.hCursor = LoadCursorW (nullptr, MAKEINTRESOURCEW (32512));
	RegisterClassW (&kind);
	window = CreateWindowW (NAME, NAME, WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX, CW_USEDEFAULT, CW_USEDEFAULT, 400, 240, nullptr, nullptr, kind.hInstance, nullptr);
	message = CreateWindowW (L"STATIC", L"", WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	code = CreateWindowW (L"STATIC", L"", WS_CHILD | WS_VISIBLE, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	sets = CreateWindowW (L"BUTTON", L"Let Bloodline find Ableton Live sets on all drives", WS_CHILD | WS_VISIBLE | WS_TABSTOP | BS_AUTOCHECKBOX, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	forget = CreateWindowW (L"BUTTON", L"Disconnect all pages\u2026", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	folders = CreateWindowW (L"BUTTON", L"Forget sound folders\u2026", WS_CHILD | WS_VISIBLE | WS_TABSTOP, 0, 0, 0, 0, window, nullptr, kind.hInstance, nullptr);
	place ();

	static Scanner scanner;
	auto changed = [] { PostMessageW (window, CHANGED, 0, 0); };
	if (!start_server (scanner, folder, changed)) {
		MessageBoxW (nullptr, L"Another program is using the connection that Bloodline needs (port 47813).", NAME, MB_ICONERROR);
		return 1;
	}
	register_address ();
	scanner.start (folder, [changed] { tell_pages ("{\"event\":\"scanned\"}"); changed (); });
	refresh ();
	ShowWindow (window, SW_SHOW);
	MSG next;
	while (GetMessageW (&next, nullptr, 0, 0) > 0) {
		if (IsDialogMessageW (window, &next)) continue;
		TranslateMessage (&next);
		DispatchMessageW (&next);
	}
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
		pipe.in = reinterpret_cast<HANDLE> (static_cast<uintptr_t> (_wcstoui64 (words[2], nullptr, 10)));
		pipe.out = reinterpret_cast<HANDLE> (static_cast<uintptr_t> (_wcstoui64 (words[3], nullptr, 10)));
		if (is (4, L"scan")) result = run_scan (pipe, words[5]);
		else if (count == 10) result = run_plugin (pipe, wcstoul (words[5], nullptr, 10), narrow (words[6]), words[9], narrow (words[7]), wcstod (words[8], nullptr));
		else result = 2;
	} else {
		log_codes = is (1, L"--log");
		result = run_companion ();
	}
	fflush (stdout);
	// Some plugins crash while Windows unloads them. Everything is saved by now, so skip that.
	TerminateProcess (GetCurrentProcess (), static_cast<UINT> (result));
	return result;
}
