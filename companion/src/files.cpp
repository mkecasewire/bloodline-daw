// Hands a page the audio files that a song names, and the Live sets that it finds. It lists nothing else and never writes.
#include "files.h"
#include <algorithm>
#include <atomic>
#include <deque>
#include <iterator>
#include <shlobj.h>

static std::atomic<bool> sets_allowed {false};
void allow_sets (bool on) { sets_allowed = on; }

/** The kind of audio in the first twelve bytes, by the endings such files have; empty for anything else. */
static std::string endings (const unsigned char* b) {
	auto is = [b] (int at, const char* word) { return !memcmp (b + at, word, 4); };
	if ((is (0, "RIFF") || is (0, "RF64")) && is (8, "WAVE")) return ".wav.wave.bwf.";
	if (is (0, "FORM") && (is (8, "AIFF") || is (8, "AIFC"))) return ".aif.aiff.aifc.";
	if (is (0, "fLaC")) return ".flac.";
	if (is (0, "OggS")) return ".ogg.oga.opus.";
	if (b[0] == 0x1F && b[1] == 0x8B && sets_allowed) return ".als.";
	if (is (4, "ftyp")) return ".m4a.m4b.mp4.";
	if (!memcmp (b, "ID3", 3) || (b[0] == 0xFF && (b[1] & 0xE6) == 0xE2)) return ".mp3.";
	return "";
}

/** `D:\folder\name.wav`, or empty for a path of any other form: a network share would be told who the user is. */
static std::wstring plain (const std::string& path) {
	auto wide = widen (path);
	std::replace (wide.begin (), wide.end (), L'/', L'\\');
	if (wide.size () < 4 || wide.size () > 4096 || wide.compare (1, 2, L":\\")) return L"";
	if (!((wide[0] >= L'A' && wide[0] <= L'Z') || (wide[0] >= L'a' && wide[0] <= L'z'))) return L"";
	for (size_t i = 2; i < wide.size (); i++) if (wide[i] < 32 || wcschr (L":*?\"<>|", wide[i])) return L"";
	for (size_t at = 2; at < wide.size ();) {
		auto end = std::min (wide.find (L'\\', at + 1), wide.size ());
		auto part = wide.substr (at + 1, end - at - 1);
		if (part.empty () || part == L"." || part == L"..") return L"";
		at = end;
	}
	return wide;
}

static bool is_local (wchar_t letter) {
	const wchar_t root[] {letter, L':', L'\\', 0};
	auto kind = GetDriveTypeW (root);
	return kind == DRIVE_FIXED || kind == DRIVE_REMOVABLE || kind == DRIVE_CDROM || kind == DRIVE_RAMDISK;
}

static HANDLE open_at (const std::wstring& path, uint64_t& size) {
	if (!is_local (path[0])) return INVALID_HANDLE_VALUE;
	// After \\?\ Windows gives no name such as CON a meaning of its own.
	HANDLE file = CreateFileW ((L"\\\\?\\" + path).c_str (), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
	if (file == INVALID_HANDLE_VALUE) return file;
	wchar_t real[8];
	std::vector<wchar_t> whole (33000);
	unsigned char start[12];
	DWORD done = 0;
	LARGE_INTEGER length;
	auto dot = path.rfind (L'.');
	auto ending = dot == std::wstring::npos ? "?" : narrow (path.substr (dot)) + ".";
	std::transform (ending.begin (), ending.end (), ending.begin (), [] (unsigned char c) { return static_cast<char> (tolower (c)); });
	auto count = GetFileType (file) == FILE_TYPE_DISK ? GetFinalPathNameByHandleW (file, whole.data (), static_cast<DWORD> (whole.size ()), 0) : 0;
	std::copy_n (whole.begin (), std::size (real), real);
	// A link may have led to another place, such as a share.
	bool right = count > 7 && count < whole.size () && !wcsncmp (real, L"\\\\?\\", 4) && real[5] == L':' && is_local (real[4]) &&
		GetFileSizeEx (file, &length) && ReadFile (file, start, sizeof start, &done, nullptr) && done == sizeof start &&
		endings (start).find (ending) != std::string::npos;
	if (!right) { CloseHandle (file); return INVALID_HANDLE_VALUE; }
	size = static_cast<uint64_t> (length.QuadPart);
	return file;
}

/** Drives come back with other letters, so the others are tried after the one that is named. */
static HANDLE open_audio (const std::string& path, uint64_t& size) {
	auto at = plain (path);
	if (at.empty ()) return INVALID_HANDLE_VALUE;
	// No window that asks for a disk.
	SetThreadErrorMode (SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, nullptr);
	HANDLE file = open_at (at, size);
	auto drives = GetLogicalDrives ();
	for (int i = 0; i < 26 && file == INVALID_HANDLE_VALUE; i++) {
		if (!(drives >> i & 1) || towupper (at[0]) == L'A' + i) continue;
		at[0] = static_cast<wchar_t> (L'A' + i);
		file = open_at (at, size);
	}
	return file;
}

bool audio_size (const std::string& path, uint64_t& size) {
	HANDLE file = open_audio (path, size);
	if (file == INVALID_HANDLE_VALUE) return false;
	CloseHandle (file);
	return true;
}

bool audio_part (const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size;
	HANDLE file = open_audio (path, size);
	if (file == INVALID_HANDLE_VALUE) return false;
	LARGE_INTEGER to;
	to.QuadPart = static_cast<LONGLONG> (std::min (at, size));
	part.resize (static_cast<size_t> (std::min<uint64_t> (PART, size - std::min (at, size))));
	DWORD done = 0;
	bool read = SetFilePointerEx (file, to, nullptr, FILE_BEGIN) && ReadFile (file, part.data (), static_cast<DWORD> (part.size ()), &done, nullptr) && done == part.size ();
	CloseHandle (file);
	return read;
}

/** Folders that belong to Windows or to programs. Songs are never there, and looking through them takes minutes. */
static bool is_foreign (const std::wstring& parent, const WIN32_FIND_DATAW& entry) {
	const DWORD hidden = FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM;
	// A link could lead round in a circle or to another computer.
	if (entry.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT || (entry.dwFileAttributes & hidden) == hidden) return true;
	auto among = [&] (std::initializer_list<const wchar_t*> names) {
		return std::any_of (names.begin (), names.end (), [&] (const wchar_t* name) { return !_wcsicmp (name, entry.cFileName); });
	};
	return among ({L"AppData", L"node_modules", L".git"}) ||
		(parent.size () == 2 && among ({L"Windows", L"Windows.old", L"Program Files", L"Program Files (x86)", L"ProgramData", L"$Recycle.Bin", L"System Volume Information"}));
}

/** The person's own folder `id` as the search would come to it, or nothing if it never would. */
static std::wstring own_folder (const KNOWNFOLDERID& id, const std::vector<std::wstring>& drives) {
	PWSTR known = nullptr;
	std::wstring path = SHGetKnownFolderPath (id, KF_FLAG_DONT_VERIFY, nullptr, &known) == S_OK ? known : L"";
	CoTaskMemFree (known);
	if (path.size () < 4 || path[2] != L'\\') return L"";
	auto drive = std::find_if (drives.begin (), drives.end (), [&] (const std::wstring& one) { return !_wcsnicmp (one.c_str (), path.c_str (), 2); });
	if (drive == drives.end ()) return L"";
	// The names as they are on the drive, so that the search knows the folder again.
	auto real = *drive;
	for (size_t at = 3; at < path.size ();) {
		auto end = std::min (path.find (L'\\', at), path.size ());
		WIN32_FIND_DATAW entry;
		HANDLE list = FindFirstFileW ((L"\\\\?\\" + real + L"\\" + path.substr (at, end - at)).c_str (), &entry);
		if (list == INVALID_HANDLE_VALUE) return L"";
		FindClose (list);
		if (!(entry.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) || is_foreign (real, entry)) return L"";
		real += std::wstring (L"\\") + entry.cFileName;
		at = end + 1;
	}
	return real;
}

void find_sets (const std::function<bool (const std::string&)>& give) {
	SetThreadErrorMode (SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, nullptr);
	std::vector<std::wstring> drives, own;
	wchar_t windows[MAX_PATH] {};
	GetWindowsDirectoryW (windows, MAX_PATH);
	auto there = GetLogicalDrives ();
	for (int i = 0; i < 26; i++) {
		const wchar_t letter = static_cast<wchar_t> (L'A' + i), root[] {letter, L':', L'\\', 0};
		auto kind = there >> i & 1 ? GetDriveTypeW (root) : 0;
		// The drive of Windows comes last.
		if (kind == DRIVE_FIXED || kind == DRIVE_REMOVABLE) drives.insert (letter == windows[0] ? drives.end () : drives.begin (), std::wstring (root, 2));
	}
	for (auto id : {FOLDERID_Music, FOLDERID_Documents, FOLDERID_Desktop})
		if (auto path = own_folder (id, drives); !path.empty () && std::find (own.begin (), own.end (), path) == own.end ()) own.push_back (path);
	// The person's own folders are looked through first, with all that is in them. Then come the drives, one level after the other:
	// a set is seldom deep, and one full folder must not hold up all others. From `DEEP` on, a folder is finished before the next
	// one, so that the list of open folders stays short.
	constexpr auto DEEP = 4;
	struct Open { std::wstring path; bool whole; };
	std::deque<Open> open;
	for (auto& path : own) open.push_back ({path, true});
	for (auto& path : drives) open.push_back ({path, false});
	std::string found;
	auto last = GetTickCount64 ();
	while (!open.empty ()) {
		auto [folder, whole] = open.front ();
		open.pop_front ();
		whole = whole || std::count (folder.begin (), folder.end (), L'\\') >= DEEP;
		WIN32_FIND_DATAW entry;
		HANDLE list = FindFirstFileExW ((L"\\\\?\\" + folder + L"\\*").c_str (), FindExInfoBasic, &entry, FindExSearchNameMatch, nullptr, FIND_FIRST_EX_LARGE_FETCH);
		if (list == INVALID_HANDLE_VALUE) continue;
		do {
			std::wstring name = entry.cFileName;
			if (name == L"." || name == L"..") continue;
			auto path = folder + L"\\" + name;
			if (entry.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
				// One of `own` has its own place in the list.
				if (path.size () >= 4000 || is_foreign (folder, entry) || std::find (own.begin (), own.end (), path) != own.end ()) continue;
				if (whole) open.push_front ({path, true});
				else open.push_back ({path, false});
				continue;
			}
			if (name.size () < 5 || _wcsicmp (name.c_str () + name.size () - 4, L".als")) continue;
			std::replace (path.begin (), path.end (), L'\\', L'/');
			auto size = static_cast<uint64_t> (entry.nFileSizeHigh) << 32 | entry.nFileSizeLow;
			// Windows counts from 1601, in steps of 100 ns.
			auto time = static_cast<int64_t> (static_cast<uint64_t> (entry.ftLastWriteTime.dwHighDateTime) << 32 | entry.ftLastWriteTime.dwLowDateTime) / 10000 - 11644473600000;
			found += (found.empty () ? "" : ",") + ("{\"path\":" + quoted (narrow (path))) + ",\"size\":" + std::to_string (size) + ",\"time\":" + std::to_string (time) + "}";
		} while (FindNextFileW (list, &entry));
		FindClose (list);
		bool now = found.size () > 65536 || (!found.empty () && GetTickCount64 () - last > 250);
		if (!give (now ? found : "")) return;
		if (now) { found.clear (); last = GetTickCount64 (); }
	}
	give (found);
}
