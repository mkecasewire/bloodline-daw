// The window around a plugin's view on Windows.
#include "system.h"
#include "../platform.h"
#include "pluginterfaces/gui/iplugview.h"

const char* const VIEW_TYPE = Steinberg::kPlatformTypeHWND;
void* frame_interface (const char*) { return nullptr; }

namespace {

/** What the frame adds to the size of what is inside. */
RECT frame_of (HWND window, LONG width, LONG height) {
	RECT size {0, 0, width, height};
	AdjustWindowRectExForDpi (&size, static_cast<DWORD> (GetWindowLongPtrW (window, GWL_STYLE)), FALSE, 0, GetDpiForWindow (window));
	return size;
}

class Window : public PluginWindow {
public:
	Window (const std::string& title, bool resizable, PluginWindowEvents given) : events (std::move (given)) {
		WNDCLASSW kind {};
		kind.lpfnWndProc = message;
		kind.hInstance = GetModuleHandleW (nullptr);
		kind.lpszClassName = L"BloodlinePlugin";
		kind.hCursor = LoadCursorW (nullptr, MAKEINTRESOURCEW (32512));
		RegisterClassW (&kind);
		DWORD style = resizable ? WS_OVERLAPPEDWINDOW : WS_OVERLAPPEDWINDOW & ~(WS_THICKFRAME | WS_MAXIMIZEBOX);
		window = CreateWindowExW (0, kind.lpszClassName, widen (title).c_str (), style | WS_CLIPCHILDREN, CW_USEDEFAULT, CW_USEDEFAULT, 800, 600, nullptr, nullptr, kind.hInstance, nullptr);
		SetWindowLongPtrW (window, GWLP_USERDATA, reinterpret_cast<LONG_PTR> (this));
	}
	~Window () override { DestroyWindow (window); }
	void* parent () override { return window; }
	float scale () override { return static_cast<float> (GetDpiForWindow (window)) / 96; }
	void resize (int width, int height) override {
		auto size = frame_of (window, width, height);
		sizing = true;
		SetWindowPos (window, nullptr, 0, 0, size.right - size.left, size.bottom - size.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
		sizing = false;
	}
	void show () override {
		ShowWindow (window, IsIconic (window) ? SW_RESTORE : SW_SHOW);
		// Windows does not let a background program take the front. Being topmost for a moment puts it above the browser.
		for (auto place : {HWND_TOPMOST, HWND_NOTOPMOST}) SetWindowPos (window, place, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE);
		SetForegroundWindow (window);
	}
	void hide () override { ShowWindow (window, SW_HIDE); }

private:
	HWND window;
	PluginWindowEvents events;
	bool sizing {false};

	static LRESULT CALLBACK message (HWND hwnd, UINT kind, WPARAM first, LPARAM second) {
		auto* self = reinterpret_cast<Window*> (GetWindowLongPtrW (hwnd, GWLP_USERDATA));
		if (self) switch (kind) {
			case WM_CLOSE:
				self->hide ();
				self->events.closed ();
				return 0;
			case WM_SIZE:
				if (!self->sizing && first != SIZE_MINIMIZED) self->events.resized (LOWORD (second), HIWORD (second));
				return 0;
			case WM_SIZING: {
				// The plugin may allow only some sizes or shapes.
				auto* edge = reinterpret_cast<RECT*> (second);
				auto frame = frame_of (hwnd, 0, 0);
				LONG wide = frame.right - frame.left, high = frame.bottom - frame.top;
				int width = edge->right - edge->left - wide, height = edge->bottom - edge->top - high;
				if (self->events.resizing (width, height)) {
					if (first == WMSZ_LEFT || first == WMSZ_TOPLEFT || first == WMSZ_BOTTOMLEFT) edge->left = edge->right - width - wide;
					else edge->right = edge->left + width + wide;
					if (first == WMSZ_TOP || first == WMSZ_TOPLEFT || first == WMSZ_TOPRIGHT) edge->top = edge->bottom - height - high;
					else edge->bottom = edge->top + height + high;
				}
				return TRUE;
			}
			case WM_DPICHANGED:
				self->events.rescaled (static_cast<float> (LOWORD (first)) / 96);
				return 0;
		}
		return DefWindowProcW (hwnd, kind, first, second);
	}
};

} // namespace

std::unique_ptr<PluginWindow> PluginWindow::make (const std::string& title, bool resizable, PluginWindowEvents events) {
	return std::make_unique<Window> (title, resizable, std::move (events));
}
