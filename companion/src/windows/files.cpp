// Hands a page the audio files that a song names, the Live sets that it finds, and the audio files in the folders that the user
// chose. It lists nothing else and never writes.
#include "system.h"
#include "../files.h"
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

/** Where an open file or folder really is, without the last `\`; empty if Windows does not say. */
static std::wstring real_path (HANDLE file) {
	std::vector<wchar_t> whole (33000);
	auto count = GetFinalPathNameByHandleW (file, whole.data (), static_cast<DWORD> (whole.size ()), 0);
	if (!count || count >= whole.size ()) return L"";
	if (whole[count - 1] == L'\\') count--;
	return std::wstring (whole.data (), count);
}

/** With `inside`, a file that is not below that real path is refused. */
static HANDLE open_at (const std::wstring& path, uint64_t& size, const std::wstring& inside = L"") {
	if (!is_local (path[0])) return INVALID_HANDLE_VALUE;
	// After \\?\ Windows gives no name such as CON a meaning of its own.
	HANDLE file = CreateFileW ((L"\\\\?\\" + path).c_str (), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, 0, nullptr);
	if (file == INVALID_HANDLE_VALUE) return file;
	unsigned char start[12];
	DWORD done = 0;
	LARGE_INTEGER length;
	auto dot = path.rfind (L'.');
	auto ending = dot == std::wstring::npos ? "?" : narrow (path.substr (dot)) + ".";
	std::transform (ending.begin (), ending.end (), ending.begin (), [] (unsigned char c) { return static_cast<char> (tolower (c)); });
	auto real = GetFileType (file) == FILE_TYPE_DISK ? real_path (file) : L"";
	// A link may have led to another place, such as a share.
	bool right = real.size () > 7 && !real.compare (0, 4, L"\\\\?\\") && real[5] == L':' && is_local (real[4]) &&
		!real.compare (0, inside.size (), inside) && (inside.empty () || real[inside.size ()] == L'\\') &&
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

/** Reads a part and closes the file. */
static bool read_part (HANDLE file, uint64_t size, uint64_t at, Bytes& part) {
	if (file == INVALID_HANDLE_VALUE) return false;
	LARGE_INTEGER to;
	to.QuadPart = static_cast<LONGLONG> (std::min (at, size));
	part.resize (static_cast<size_t> (std::min<uint64_t> (PART, size - std::min (at, size))));
	DWORD done = 0;
	bool read = SetFilePointerEx (file, to, nullptr, FILE_BEGIN) && ReadFile (file, part.data (), static_cast<DWORD> (part.size ()), &done, nullptr) && done == part.size ();
	CloseHandle (file);
	return read;
}

bool audio_part (const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	HANDLE file = open_audio (path, size);
	return read_part (file, size, at, part);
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

// ---- Folders of sounds that the user chose

static bool is_folder (const std::wstring& folder) {
	bool drive = folder.size () == 2 && folder[1] == L':';
	if (!drive && plain (narrow (folder)).empty ()) return false;
	auto kind = is_local (folder[0]) ? GetFileAttributesW ((L"\\\\?\\" + folder + L"\\").c_str ()) : INVALID_FILE_ATTRIBUTES;
	return kind != INVALID_FILE_ATTRIBUTES && kind & FILE_ATTRIBUTE_DIRECTORY;
}

bool is_folder (const std::string& folder) { return is_folder (widen (folder)); }

static bool is_audio_name (const std::wstring& name) {
	auto dot = name.rfind (L'.');
	if (dot == std::wstring::npos) return false;
	for (auto ending : {L".wav", L".wave", L".bwf", L".aif", L".aiff", L".aifc", L".flac", L".ogg", L".oga", L".opus", L".m4a", L".m4b", L".mp3"})
		if (!_wcsicmp (name.c_str () + dot, ending)) return true;
	return false;
}

bool list_samples (const std::string& chosen, const std::function<bool (const std::string&)>& give) {
	auto folder = widen (chosen);
	SetThreadErrorMode (SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, nullptr);
	if (!is_folder (folder)) return false;
	// Paths from the folder on, each with its last `\\`.
	std::vector<std::wstring> open {L""};
	std::string found;
	while (!open.empty ()) {
		auto inside = open.back ();
		open.pop_back ();
		WIN32_FIND_DATAW entry;
		HANDLE list = FindFirstFileExW ((L"\\\\?\\" + folder + L"\\" + inside + L"*").c_str (), FindExInfoBasic, &entry, FindExSearchNameMatch, nullptr, FIND_FIRST_EX_LARGE_FETCH);
		if (list == INVALID_HANDLE_VALUE) continue;
		do {
			std::wstring name = entry.cFileName;
			if (name == L"." || name == L"..") continue;
			auto path = inside + name;
			if (entry.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
				if (path.size () < 4000 && !is_foreign (inside.empty () ? folder : inside, entry)) open.push_back (path + L"\\");
				continue;
			}
			if (!is_audio_name (name)) continue;
			std::replace (path.begin (), path.end (), L'\\', L'/');
			found += (found.empty () ? "" : ",") + quoted (narrow (path));
			if (found.size () > 65536) {
				if (!give (found)) { FindClose (list); return true; }
				found.clear ();
			}
		} while (FindNextFileW (list, &entry));
		FindClose (list);
		if (!give ("")) return true;
	}
	give (found);
	return true;
}

static HANDLE open_sample (const std::string& folder, const std::string& path, uint64_t& size) {
	auto at = plain (folder + "/" + path);
	if (at.empty () || !is_local (at[0])) return INVALID_HANDLE_VALUE;
	SetThreadErrorMode (SEM_FAILCRITICALERRORS | SEM_NOOPENFILEERRORBOX, nullptr);
	HANDLE top = CreateFileW ((L"\\\\?\\" + widen (folder) + L"\\").c_str (), 0, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_FLAG_BACKUP_SEMANTICS, nullptr);
	if (top == INVALID_HANDLE_VALUE) return top;
	auto inside = real_path (top);
	CloseHandle (top);
	return inside.empty () ? INVALID_HANDLE_VALUE : open_at (at, size, inside);
}

bool sample_size (const std::string& folder, const std::string& path, uint64_t& size) {
	HANDLE file = open_sample (folder, path, size);
	if (file == INVALID_HANDLE_VALUE) return false;
	CloseHandle (file);
	return true;
}

bool sample_part (const std::string& folder, const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	HANDLE file = open_sample (folder, path, size);
	return read_part (file, size, at, part);
}
