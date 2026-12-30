// Hands a page the audio files that a song names, the Live sets that it finds, and the audio files in the folders that the user
// chose. It lists nothing else and never writes.
#include "../files.h"

#include <algorithm>
#include <atomic>
#include <cctype>
#include <cerrno>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <dirent.h>
#include <fcntl.h>
#include <fstream>
#include <linux/magic.h>
#include <sstream>
#include <sys/stat.h>
#include <sys/statfs.h>
#include <sys/syscall.h>
#include <sys/sysmacros.h>
#include <time.h>
#include <unistd.h>
#include <unordered_set>

#if __has_include(<linux/openat2.h>)
#include <linux/openat2.h>
#define BLOODLINE_HAVE_OPENAT2_HEADER 1
#endif

#ifndef O_CLOEXEC
#define O_CLOEXEC 0
#endif
#ifndef O_NOFOLLOW
#define O_NOFOLLOW 0
#endif
#ifndef RESOLVE_BENEATH
#define RESOLVE_BENEATH 0x08
#endif
#ifndef RESOLVE_NO_MAGICLINKS
#define RESOLVE_NO_MAGICLINKS 0x02
#endif
#ifndef SYS_openat2
#define SYS_openat2 437
#endif

namespace {

std::atomic<bool> sets_allowed {false};

#ifdef BLOODLINE_FILES_TESTING
std::vector<std::string> test_mount_roots;
bool use_test_mount_roots = false;
#endif

/** RAII wrapper for a POSIX file descriptor. */
struct Fd {
	int fd {-1};
	explicit Fd (int f = -1) : fd (f) {}
	~Fd () { if (fd >= 0) ::close (fd); }
	Fd (const Fd&) = delete;
	Fd& operator= (const Fd&) = delete;
	Fd (Fd&& other) noexcept : fd (other.fd) { other.fd = -1; }
	Fd& operator= (Fd&& other) noexcept {
		if (this != &other) {
			if (fd >= 0) ::close (fd);
			fd = other.fd;
			other.fd = -1;
		}
		return *this;
	}
	int get () const { return fd; }
	int release () { int f = fd; fd = -1; return f; }
	explicit operator bool () const { return fd >= 0; }
};

/** The kind of audio in the first twelve bytes, by the endings such files have; empty for anything else. */
std::string endings (const unsigned char* b) {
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

std::string lower_ascii (std::string s) {
	std::transform (s.begin (), s.end (), s.begin (), [] (unsigned char c) { return static_cast<char> (std::tolower (c)); });
	return s;
}

std::string file_ending (const std::string& path) {
	auto slash = path.rfind ('/');
	auto base = slash == std::string::npos ? path : path.substr (slash + 1);
	auto dot = base.rfind ('.');
	if (dot == std::string::npos) return "?";
	return lower_ascii (base.substr (dot)) + ".";
}

bool is_audio_name (const std::string& name) {
	auto dot = name.rfind ('.');
	if (dot == std::string::npos) return false;
	auto ext = lower_ascii (name.substr (dot));
	for (const char* ending : {".wav", ".wave", ".bwf", ".aif", ".aiff", ".aifc", ".flac", ".ogg", ".oga", ".opus", ".m4a", ".m4b", ".mp3"})
		if (ext == ending) return true;
	return false;
}

bool is_als_name (const std::string& name) {
	if (name.size () < 5) return false;
	return lower_ascii (name.substr (name.size () - 4)) == ".als";
}

/** Validates UTF-8 strictly (no overlongs, surrogates, > U+10FFFF, or truncated sequences). */
bool valid_utf8 (const std::string& text) {
	size_t at = 0;
	while (at < text.size ()) {
		auto* b = reinterpret_cast<const unsigned char*> (text.data () + at);
		size_t left = text.size () - at;
		if (b[0] < 0x80) { at += 1; continue; }
		size_t size = b[0] >= 0xC2 && b[0] < 0xE0 ? 2 : (b[0] & 0xF0) == 0xE0 ? 3 : b[0] >= 0xF0 && b[0] < 0xF5 ? 4 : 0;
		if (!size || size > left) return false;
		for (size_t i = 1; i < size; i++) if ((b[i] & 0xC0) != 0x80) return false;
		bool wrong = (b[0] == 0xE0 && b[1] < 0xA0) || (b[0] == 0xED && b[1] > 0x9F) || (b[0] == 0xF0 && b[1] < 0x90) || (b[0] == 0xF4 && b[1] > 0x8F);
		if (wrong) return false;
		at += size;
	}
	return true;
}

bool has_control_byte (const std::string& s) {
	for (unsigned char c : s) if (c < 32) return true;
	return false;
}

/** Validates a relative path beneath a chosen folder: no leading/trailing slash, no empty, `.` or `..` segments. */
bool plain_rel (const std::string& path) {
	if (path.empty () || path.size () > 4096) return false;
	if (path.front () == '/' || path.back () == '/') return false;
	if (has_control_byte (path) || !valid_utf8 (path)) return false;
	for (size_t at = 0; at < path.size ();) {
		auto end = std::min (path.find ('/', at), path.size ());
		auto part = path.substr (at, end - at);
		if (part.empty () || part == "." || part == "..") return false;
		at = end + 1;
	}
	return true;
}

/** Validates an absolute Linux path: single leading `/`, no trailing `/`, no empty, `.` or `..` segments. */
bool plain_abs (const std::string& path, bool allow_root = false) {
	if (path.empty () || path.size () > 4096) return false;
	if (path[0] != '/') return false;
	if (path.size () == 1) return allow_root;
	if (path[1] == '/') return false; // Refuse `//...` network-style paths
	if (path.back () == '/') return false;
	if (has_control_byte (path) || !valid_utf8 (path)) return false;
	return plain_rel (path.substr (1));
}

bool is_under_prefix (const std::string& path, const char* prefix) {
	size_t n = strlen (prefix);
	return path.size () >= n && path.compare (0, n, prefix) == 0 && (path.size () == n || path[n] == '/');
}

bool is_forbidden_real_path (const std::string& path) {
	if (path.empty () || path[0] != '/') return true;
	return is_under_prefix (path, "/proc") || is_under_prefix (path, "/sys") || is_under_prefix (path, "/dev");
}

bool is_forbidden_fs_type (unsigned long f_type) {
	switch (f_type) {
	// Virtual/system filesystems
#ifdef PROC_SUPER_MAGIC
	case PROC_SUPER_MAGIC:
#endif
#ifdef SYSFS_MAGIC
	case SYSFS_MAGIC:
#endif
#ifdef DEVPTS_SUPER_MAGIC
	case DEVPTS_SUPER_MAGIC:
#endif
#ifdef DEBUGFS_MAGIC
	case DEBUGFS_MAGIC:
#endif
#ifdef TRACEFS_MAGIC
	case TRACEFS_MAGIC:
#endif
#ifdef SECURITYFS_MAGIC
	case SECURITYFS_MAGIC:
#endif
#ifdef CGROUP_SUPER_MAGIC
	case CGROUP_SUPER_MAGIC:
#endif
#ifdef CGROUP2_SUPER_MAGIC
	case CGROUP2_SUPER_MAGIC:
#endif
#ifdef CONFIGFS_MAGIC
	case CONFIGFS_MAGIC:
#endif
#ifdef EFIVARFS_MAGIC
	case EFIVARFS_MAGIC:
#endif
#ifdef BINFMTFS_MAGIC
	case BINFMTFS_MAGIC:
#endif
#ifdef PSTOREFS_MAGIC
	case PSTOREFS_MAGIC:
#endif
#ifdef MQUEUE_MAGIC
	case MQUEUE_MAGIC:
#endif
#ifdef HUGETLBFS_MAGIC
	case HUGETLBFS_MAGIC:
#endif
#ifdef AUTOFS_SUPER_MAGIC
	case AUTOFS_SUPER_MAGIC:
#endif
	// Network / distributed filesystems
	case 0x6969:     // NFS_SUPER_MAGIC
	case 0x517b:     // SMB_SUPER_MAGIC
	case 0xfe534d42: // SMB2_MAGIC_NUMBER
	case 0xff534d42: // CIFS_MAGIC_NUMBER
	case 0x564c:     // NCP_SUPER_MAGIC
	case 0x73757245: // CODA_SUPER_MAGIC
	case 0x5346414f: // AFS_SUPER_MAGIC
	case 0x01021997: // V9FS_MAGIC (9p)
	case 0x00c36400: // CEPH_SUPER_MAGIC
	case 0x7461636f: // OCFS2_SUPER_MAGIC
	case 0x01161970: // GFS2_MAGIC
		return true;
	default:
		return false;
	}
}

bool is_forbidden_fstype_name (const std::string& fstype) {
	auto t = lower_ascii (fstype);
	static const char* const forbidden[] = {
		// Network filesystems
		"nfs", "nfs4", "cifs", "smb3", "smbfs", "9p", "afs", "ceph",
		"lustre", "glusterfs", "ncpfs", "ocfs2", "gfs2", "davfs", "davfs2",
		"sshfs", "coda", "beegfs", "panfs",
		// Virtual / kernel filesystems
		"proc", "sysfs", "devtmpfs", "devpts", "debugfs", "tracefs",
		"securityfs", "cgroup", "cgroup2", "configfs", "efivarfs",
		"pstore", "mqueue", "hugetlbfs", "autofs", "nsfs", "rpc_pipefs",
		"nfsd", "bpf", "ramfs"
	};
	for (const char* name : forbidden)
		if (t == name) return true;
	if (t.compare (0, 5, "fuse.") == 0) {
		auto sub = t.substr (5);
		static const char* const net_fuse[] = {
			"sshfs", "sftp", "ftp", "curlftpfs", "gvfs", "kio", "rclone",
			"s3", "gcs", "azure", "cloud", "dav", "webdav", "smb", "cifs",
			"nfs", "gluster", "ceph", "portal", "mtp", "ifuse"
		};
		for (const char* key : net_fuse)
			if (sub.find (key) != std::string::npos) return true;
	}
	return false;
}

std::string unescape_mountinfo (const std::string& s) {
	std::string out;
	out.reserve (s.size ());
	for (size_t i = 0; i < s.size (); i++) {
		if (s[i] == '\\' && i + 3 < s.size () &&
			s[i + 1] >= '0' && s[i + 1] <= '7' &&
			s[i + 2] >= '0' && s[i + 2] <= '7' &&
			s[i + 3] >= '0' && s[i + 3] <= '7') {
			char c = static_cast<char> ((s[i + 1] - '0') * 64 + (s[i + 2] - '0') * 8 + (s[i + 3] - '0'));
			out.push_back (c);
			i += 3;
		} else {
			out.push_back (s[i]);
		}
	}
	return out;
}

struct MountEntry {
	unsigned int major {0};
	unsigned int minor {0};
	std::string mountpoint;
	std::string fstype;
};

std::vector<MountEntry> read_mountinfo () {
	std::vector<MountEntry> entries;
	std::ifstream file ("/proc/self/mountinfo");
	std::string line;
	while (std::getline (file, line)) {
		std::istringstream iss (line);
		std::string id, parent_id, dev, root, mp;
		if (!(iss >> id >> parent_id >> dev >> root >> mp)) continue;
		auto colon = dev.find (':');
		if (colon == std::string::npos) continue;
		MountEntry e;
		e.major = static_cast<unsigned int> (std::strtoul (dev.substr (0, colon).c_str (), nullptr, 10));
		e.minor = static_cast<unsigned int> (std::strtoul (dev.substr (colon + 1).c_str (), nullptr, 10));
		e.mountpoint = unescape_mountinfo (mp);
		std::string tok;
		while (iss >> tok && tok != "-") {}
		if (tok == "-" && (iss >> e.fstype))
			entries.push_back (std::move (e));
	}
	return entries;
}

bool is_dev_on_forbidden_mount (dev_t dev, const std::string& real_path, const std::vector<MountEntry>* preloaded = nullptr) {
	unsigned int maj = major (dev);
	unsigned int min = minor (dev);
	std::vector<MountEntry> fresh;
	const std::vector<MountEntry>& mounts = preloaded ? *preloaded : (fresh = read_mountinfo ());
	for (const auto& m : mounts) {
		if (m.major == maj && m.minor == min) {
			if (is_forbidden_fstype_name (m.fstype)) return true;
		}
	}
	// Extra check by longest matching mountpoint of real_path
	size_t best_len = 0;
	std::string best_fstype;
	for (const auto& m : mounts) {
		if (m.mountpoint.empty ()) continue;
		bool matches = (m.mountpoint == "/") ||
			(real_path.size () >= m.mountpoint.size () &&
			 real_path.compare (0, m.mountpoint.size (), m.mountpoint) == 0 &&
			 (real_path.size () == m.mountpoint.size () || real_path[m.mountpoint.size ()] == '/'));
		if (matches && m.mountpoint.size () > best_len) {
			best_len = m.mountpoint.size ();
			best_fstype = m.fstype;
		}
	}
	if (!best_fstype.empty () && is_forbidden_fstype_name (best_fstype)) return true;
	return false;
}

/** Where an open file or folder really is according to the kernel; empty on error. */
std::string fd_real_path (int fd) {
	std::string link = "/proc/self/fd/" + std::to_string (fd);
	std::string buf (4096, '\0');
	for (int attempt = 0; attempt < 4; attempt++) {
		ssize_t n = ::readlink (link.c_str (), buf.data (), buf.size ());
		if (n < 0) return "";
		if (static_cast<size_t> (n) < buf.size ()) {
			buf.resize (static_cast<size_t> (n));
			return buf;
		}
		buf.resize (buf.size () * 2);
	}
	return "";
}

bool validate_dir_fd (int fd, std::string& real_out, struct stat& st_out, const std::vector<MountEntry>* preloaded = nullptr) {
	if (fd < 0) return false;
	if (::fstat (fd, &st_out) != 0 || !S_ISDIR (st_out.st_mode)) return false;
	struct statfs fs {};
	if (::fstatfs (fd, &fs) != 0 || is_forbidden_fs_type (static_cast<unsigned long> (fs.f_type))) return false;
	real_out = fd_real_path (fd);
	if (is_forbidden_real_path (real_out)) return false;
	if (is_dev_on_forbidden_mount (st_out.st_dev, real_out, preloaded)) return false;
	return true;
}

bool pread_exact (int fd, unsigned char* dst, size_t count, uint64_t offset) {
	size_t done = 0;
	while (done < count) {
		ssize_t n = ::pread (fd, dst + done, count - done, static_cast<off_t> (offset + done));
		if (n < 0) {
			if (errno == EINTR) continue;
			return false;
		}
		if (n == 0) return false;
		done += static_cast<size_t> (n);
	}
	return true;
}

bool validate_audio_fd (int fd, const std::string& name_for_ext, uint64_t& size_out, const std::string& inside_dir = "") {
	if (fd < 0) return false;
	struct stat st {};
	if (::fstat (fd, &st) != 0 || !S_ISREG (st.st_mode)) return false;
	if (st.st_size < 12) return false;
	struct statfs fs {};
	if (::fstatfs (fd, &fs) != 0 || is_forbidden_fs_type (static_cast<unsigned long> (fs.f_type))) return false;
	std::string real = fd_real_path (fd);
	if (is_forbidden_real_path (real)) return false;
	if (!inside_dir.empty ()) {
		if (inside_dir == "/") {
			if (real.size () <= 1 || real[0] != '/') return false;
		} else {
			if (real.size () <= inside_dir.size () ||
				real.compare (0, inside_dir.size (), inside_dir) != 0 ||
				real[inside_dir.size ()] != '/')
				return false;
		}
	}
	if (is_dev_on_forbidden_mount (st.st_dev, real)) return false;
	unsigned char start[12] {};
	if (!pread_exact (fd, start, sizeof (start), 0)) return false;
	auto ending = file_ending (name_for_ext);
	if (endings (start).find (ending) == std::string::npos) return false;
	size_out = static_cast<uint64_t> (st.st_size);
	return true;
}

/** Opens a regular file at `abs_path` and validates every rule on the opened fd (TOCTOU-safe). */
Fd open_audio_at (const std::string& abs_path, uint64_t& size_out) {
	if (!plain_abs (abs_path)) return Fd {};
	Fd fd (::open (abs_path.c_str (), O_RDONLY | O_NONBLOCK | O_CLOEXEC));
	if (!fd) return Fd {};
	if (!validate_audio_fd (fd.get (), abs_path, size_out)) return Fd {};
	return fd;
}

/** Opens a relative path strictly beneath `dir_fd`, preferring `openat2` with `RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS`. */
Fd open_beneath (int dir_fd, const std::string& rel, bool directory = false) {
	if (!plain_rel (rel)) return Fd {};
	int leaf_flags = O_RDONLY | O_CLOEXEC | (directory ? O_DIRECTORY : O_NONBLOCK);
#ifdef BLOODLINE_HAVE_OPENAT2_HEADER
	struct open_how how {};
	how.flags = static_cast<uint64_t> (leaf_flags);
	how.mode = 0;
	how.resolve = RESOLVE_BENEATH | RESOLVE_NO_MAGICLINKS;
	long raw = ::syscall (SYS_openat2, dir_fd, rel.c_str (), &how, sizeof (how));
	if (raw >= 0) return Fd (static_cast<int> (raw));
	if (errno != ENOSYS && errno != EPERM) return Fd {};
#endif
	// Fallback when openat2 is unavailable or blocked: step-by-step openat with O_NOFOLLOW.
	Fd cur (::dup (dir_fd));
	if (!cur) return Fd {};
	size_t at = 0;
	while (at < rel.size ()) {
		auto slash = rel.find ('/', at);
		if (slash == std::string::npos) {
			auto name = rel.substr (at);
			Fd file (::openat (cur.get (), name.c_str (), leaf_flags | O_NOFOLLOW));
			return file;
		}
		auto seg = rel.substr (at, slash - at);
		Fd next (::openat (cur.get (), seg.c_str (), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
		if (!next) return Fd {};
		cur = std::move (next);
		at = slash + 1;
	}
	return Fd {};
}

bool read_part (Fd& file, uint64_t size, uint64_t at, Bytes& part) {
	if (!file) return false;
	uint64_t start = std::min (at, size);
	size_t count = static_cast<size_t> (std::min<uint64_t> (PART, size - start));
	part.resize (count);
	return pread_exact (file.get (), part.data (), count, start);
}

/** Collects candidate mount roots under `/media`, `/run/media`, and `/mnt` for resolving Windows/macOS paths. */
std::vector<std::string> candidate_mount_roots () {
#ifdef BLOODLINE_FILES_TESTING
	if (use_test_mount_roots) return test_mount_roots;
#endif
	std::vector<std::string> roots;
	auto add_children = [&] (const std::string& parent, bool recurse_once) {
		Fd dir_fd (::open (parent.c_str (), O_RDONLY | O_DIRECTORY | O_CLOEXEC));
		if (!dir_fd) return;
		std::string real;
		struct stat st {};
		if (!validate_dir_fd (dir_fd.get (), real, st)) return;
		DIR* d = ::fdopendir (dir_fd.release ());
		if (!d) return;
		while (struct dirent* e = ::readdir (d)) {
			std::string name = e->d_name;
			if (name == "." || name == ".." || name.empty () || name[0] == '.') continue;
			if (!valid_utf8 (name)) continue;
			std::string child = parent + "/" + name;
			Fd child_fd (::open (child.c_str (), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
			if (!child_fd) continue;
			std::string child_real;
			struct stat child_st {};
			if (!validate_dir_fd (child_fd.get (), child_real, child_st)) continue;
			if (std::find (roots.begin (), roots.end (), child_real) == roots.end ())
				roots.push_back (child_real);
			if (recurse_once) {
				DIR* sub = ::fdopendir (child_fd.release ());
				if (!sub) continue;
				while (struct dirent* se = ::readdir (sub)) {
					std::string sname = se->d_name;
					if (sname == "." || sname == ".." || sname.empty () || sname[0] == '.') continue;
					if (!valid_utf8 (sname)) continue;
					std::string grand = child_real + "/" + sname;
					Fd grand_fd (::open (grand.c_str (), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
					if (!grand_fd) continue;
					std::string grand_real;
					struct stat grand_st {};
					if (validate_dir_fd (grand_fd.get (), grand_real, grand_st) &&
						std::find (roots.begin (), roots.end (), grand_real) == roots.end ())
						roots.push_back (grand_real);
				}
				::closedir (sub);
			}
		}
		::closedir (d);
	};
	add_children ("/media", true);
	add_children ("/run/media", true);
	add_children ("/mnt", false);
	return roots;
}

/** Extracts the relative tail of a Windows (`C:\...`) or macOS (`/Volumes/Name/...`) path, or empty if not one. */
std::string foreign_relative (const std::string& path) {
	// Windows drive path: X:\... or X:/...
	if (path.size () >= 4 &&
		((path[0] >= 'A' && path[0] <= 'Z') || (path[0] >= 'a' && path[0] <= 'z')) &&
		path[1] == ':' && (path[2] == '\\' || path[2] == '/')) {
		std::string rest = path.substr (3);
		std::replace (rest.begin (), rest.end (), '\\', '/');
		return plain_rel (rest) ? rest : "";
	}
	// macOS volume path: /Volumes/<volume>/<rest>
	static const char prefix[] = "/Volumes/";
	if (path.size () > sizeof (prefix) - 1 && path.compare (0, sizeof (prefix) - 1, prefix) == 0) {
		auto after_vol = path.find ('/', sizeof (prefix) - 1);
		if (after_vol == std::string::npos || after_vol == sizeof (prefix) - 1) return "";
		std::string rest = path.substr (after_vol + 1);
		return plain_rel (rest) ? rest : "";
	}
	return "";
}

Fd open_audio (const std::string& path, uint64_t& size_out) {
	if (path.empty () || path.size () > 4096 || has_control_byte (path) || !valid_utf8 (path)) return Fd {};
	// 1. Try direct absolute Linux path (skip /Volumes/... fallback if not present)
	if (path[0] == '/' && path.compare (0, 9, "/Volumes/") != 0) {
		return open_audio_at (path, size_out);
	}
	// 2. If it's a macOS /Volumes/... path that actually exists on Linux, try direct first
	if (path.compare (0, 9, "/Volumes/") == 0) {
		if (Fd direct = open_audio_at (path, size_out)) return direct;
	}
	// 3. Cross-platform fallback for Windows C:\... or macOS /Volumes/... under mounted drives
	std::string rel = foreign_relative (path);
	if (rel.empty ()) return Fd {};
	for (const auto& root : candidate_mount_roots ()) {
		std::string candidate = root + "/" + rel;
		if (Fd f = open_audio_at (candidate, size_out)) return f;
	}
	return Fd {};
}

uint64_t now_ms () {
	struct timespec ts {};
	::clock_gettime (CLOCK_MONOTONIC, &ts);
	return static_cast<uint64_t> (ts.tv_sec) * 1000u + static_cast<uint64_t> (ts.tv_nsec) / 1000000u;
}

std::string env_var (const char* name) {
	const char* v = std::getenv (name);
	return v ? std::string (v) : std::string {};
}

std::vector<std::string> xdg_user_dirs (const std::string& home) {
	std::vector<std::string> result;
	if (home.empty ()) return result;
	std::string music, docs, desktop;
	std::string cfg = env_var ("XDG_CONFIG_HOME");
	if (cfg.empty ()) cfg = home + "/.config";
	std::ifstream file (cfg + "/user-dirs.dirs");
	std::string line;
	while (std::getline (file, line)) {
		auto parse = [&] (const std::string& key, std::string& out) {
			std::string prefix = key + "=";
			if (line.compare (0, prefix.size (), prefix) != 0) return;
			std::string val = line.substr (prefix.size ());
			if (val.size () >= 2 && val.front () == '"' && val.back () == '"')
				val = val.substr (1, val.size () - 2);
			if (val.compare (0, 6, "$HOME/") == 0)
				val = home + val.substr (5);
			else if (val == "$HOME")
				val = home;
			if (plain_abs (val) && !is_forbidden_real_path (val))
				out = val;
		};
		parse ("XDG_MUSIC_DIR", music);
		parse ("XDG_DOCUMENTS_DIR", docs);
		parse ("XDG_DESKTOP_DIR", desktop);
	}
	if (music.empty ()) music = home + "/Music";
	if (docs.empty ()) docs = home + "/Documents";
	if (desktop.empty ()) desktop = home + "/Desktop";
	for (const auto& p : {music, docs, desktop}) {
		if (plain_abs (p) && std::find (result.begin (), result.end (), p) == result.end ())
			result.push_back (p);
	}
	return result;
}

std::vector<std::string> local_drive_mounts () {
	std::vector<std::string> roots;
	for (const auto& m : read_mountinfo ()) {
		if (is_forbidden_fstype_name (m.fstype)) continue;
		const auto& mp = m.mountpoint;
		if (mp.empty () || mp == "/") continue;
		if (is_under_prefix (mp, "/proc") || is_under_prefix (mp, "/sys") ||
			is_under_prefix (mp, "/dev") || is_under_prefix (mp, "/run") ||
			is_under_prefix (mp, "/boot") || is_under_prefix (mp, "/snap") ||
			is_under_prefix (mp, "/var/lib/docker"))
			continue;
		if (std::find (roots.begin (), roots.end (), mp) == roots.end ())
			roots.push_back (mp);
	}
	return roots;
}

uint64_t dev_ino_key (dev_t dev, ino_t ino) {
	// Combine 64-bit dev and ino with a quick hash mix to track visited directories compactly.
	uint64_t h = static_cast<uint64_t> (ino);
	uint64_t d = static_cast<uint64_t> (dev);
	h ^= d + 0x9e3779b97f4a7c15ULL + (h << 6) + (h >> 2);
	return h;
}

struct DevIno {
	dev_t dev;
	ino_t ino;
	bool operator== (const DevIno& o) const { return dev == o.dev && ino == o.ino; }
};
struct DevInoHash {
	size_t operator() (const DevIno& x) const { return static_cast<size_t> (dev_ino_key (x.dev, x.ino)); }
};

bool is_skipped_dir_name (const std::string& name) {
	if (name.empty () || name == "." || name == ".." || name[0] == '.') return true;
	// A drive with Windows on it has the first one.
	return name == "AppData" || name == "node_modules";
}

Fd open_sample_fd (const std::string& folder, const std::string& path, uint64_t& size_out) {
	if (!plain_abs (folder, true) || is_forbidden_real_path (folder)) return Fd {};
	if (!plain_rel (path)) return Fd {};
	Fd top (::open (folder.c_str (), O_RDONLY | O_DIRECTORY | O_CLOEXEC));
	if (!top) return Fd {};
	std::string inside;
	struct stat top_st {};
	if (!validate_dir_fd (top.get (), inside, top_st)) return Fd {};
	Fd file = open_beneath (top.get (), path);
	if (!file) return Fd {};
	if (!validate_audio_fd (file.get (), path, size_out, inside)) return Fd {};
	return file;
}

} // namespace

#ifdef BLOODLINE_FILES_TESTING
void set_test_mount_roots (const std::vector<std::string>& roots) {
	test_mount_roots = roots;
	use_test_mount_roots = true;
}
void clear_test_mount_roots () {
	test_mount_roots.clear ();
	use_test_mount_roots = false;
}
#endif

bool audio_size (const std::string& path, uint64_t& size) {
	Fd file = open_audio (path, size);
	return static_cast<bool> (file);
}

bool audio_part (const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	Fd file = open_audio (path, size);
	return read_part (file, size, at, part);
}

void allow_sets (bool on) { sets_allowed = on; }

void find_sets (const std::function<bool (const std::string&)>& give) {
	if (!sets_allowed) return;
	auto mounts = read_mountinfo ();
	std::string home = env_var ("HOME");
	std::vector<std::vector<std::string>> phases;
	phases.push_back (xdg_user_dirs (home));
	if (!home.empty () && plain_abs (home) && !is_forbidden_real_path (home))
		phases.push_back ({home});
	phases.push_back (local_drive_mounts ());

	std::unordered_set<DevIno, DevInoHash> visited;
	std::string found;
	uint64_t last = now_ms ();
	for (const auto& roots : phases) {
		std::deque<std::string> queue (roots.begin (), roots.end ());
		while (!queue.empty ()) {
			if (!sets_allowed) return;
			std::string folder = std::move (queue.front ());
			queue.pop_front ();
			if (folder.size () > 4096 || is_forbidden_real_path (folder)) continue;
			Fd dir_fd (::open (folder.c_str (), O_RDONLY | O_DIRECTORY | O_NOFOLLOW | O_CLOEXEC));
			if (!dir_fd) continue;
			std::string real;
			struct stat dir_st {};
			if (!validate_dir_fd (dir_fd.get (), real, dir_st, &mounts)) continue;
			if (!visited.insert ({dir_st.st_dev, dir_st.st_ino}).second) continue;

			DIR* d = ::fdopendir (dir_fd.release ());
			if (!d) continue;
			int raw_df = ::dirfd (d);
			int seen = 0;
			bool stop = false;
			while (struct dirent* e = ::readdir (d)) {
				if ((++seen & 255) == 0) {
					if (!sets_allowed || !give ("")) { stop = true; break; }
				}
				std::string name = e->d_name;
				if (name == "." || name == ".." || name.empty () || name[0] == '.') continue;
				if (!valid_utf8 (name)) continue;
				if (e->d_type == DT_LNK) continue;
				bool is_dir = (e->d_type == DT_DIR);
				bool is_reg = (e->d_type == DT_REG);
				struct stat st {};
				bool have_stat = false;
				if (e->d_type == DT_UNKNOWN) {
					if (::fstatat (raw_df, e->d_name, &st, AT_SYMLINK_NOFOLLOW) != 0) continue;
					have_stat = true;
					if (S_ISLNK (st.st_mode)) continue;
					is_dir = S_ISDIR (st.st_mode);
					is_reg = S_ISREG (st.st_mode);
				}
				if (is_dir) {
					if (is_skipped_dir_name (name)) continue;
					std::string sub = (real == "/" ? "" : real) + "/" + name;
					if (sub.size () <= 4096 && !is_forbidden_real_path (sub))
						queue.push_back (std::move (sub));
					continue;
				}
				if (!is_reg || !is_als_name (name)) continue;
				if (!have_stat && ::fstatat (raw_df, e->d_name, &st, AT_SYMLINK_NOFOLLOW) != 0) continue;
				if (!S_ISREG (st.st_mode)) continue;
				std::string full = (real == "/" ? "" : real) + "/" + name;
				uint64_t size = static_cast<uint64_t> (st.st_size);
				int64_t time = static_cast<int64_t> (st.st_mtim.tv_sec) * 1000LL + static_cast<int64_t> (st.st_mtim.tv_nsec) / 1000000LL;
				found += (found.empty () ? "" : ",") + ("{\"path\":" + quoted (full) + ",\"size\":" + std::to_string (size) + ",\"time\":" + std::to_string (time) + "}");
				if (found.size () > 65536 || now_ms () - last > 250) {
					if (!sets_allowed || !give (found)) { stop = true; break; }
					found.clear ();
					last = now_ms ();
				}
			}
			::closedir (d);
			if (stop) return;
			bool flush = found.size () > 65536 || (!found.empty () && now_ms () - last > 250);
			if (!sets_allowed || !give (flush ? found : "")) return;
			if (flush) { found.clear (); last = now_ms (); }
		}
	}
	if (sets_allowed) give (found);
}

bool is_folder (const std::string& folder) {
	if (!plain_abs (folder, true) || is_forbidden_real_path (folder)) return false;
	Fd fd (::open (folder.c_str (), O_RDONLY | O_DIRECTORY | O_CLOEXEC));
	if (!fd) return false;
	std::string real;
	struct stat st {};
	return validate_dir_fd (fd.get (), real, st);
}

bool list_samples (const std::string& folder, const std::function<bool (const std::string&)>& give) {
	if (!plain_abs (folder, true) || is_forbidden_real_path (folder)) return false;
	auto mounts = read_mountinfo ();
	Fd top (::open (folder.c_str (), O_RDONLY | O_DIRECTORY | O_CLOEXEC));
	if (!top) return false;
	std::string root_real;
	struct stat root_st {};
	if (!validate_dir_fd (top.get (), root_real, root_st, &mounts)) return false;

	std::deque<std::string> queue;
	queue.push_back ("");
	std::unordered_set<DevIno, DevInoHash> visited;
	std::string found;
	while (!queue.empty ()) {
		std::string inside = std::move (queue.front ());
		queue.pop_front ();
		Fd dir_fd;
		if (inside.empty ()) {
			dir_fd = Fd (::dup (top.get ()));
		} else {
			dir_fd = open_beneath (top.get (), inside, true);
		}
		if (!dir_fd) continue;
		std::string dir_real;
		struct stat dir_st {};
		if (!validate_dir_fd (dir_fd.get (), dir_real, dir_st, &mounts)) continue;
		if (!inside.empty () && root_real != "/" &&
			(dir_real.size () <= root_real.size () ||
			 dir_real.compare (0, root_real.size (), root_real) != 0 ||
			 dir_real[root_real.size ()] != '/'))
			continue;
		if (!visited.insert ({dir_st.st_dev, dir_st.st_ino}).second) continue;

		DIR* d = ::fdopendir (dir_fd.release ());
		if (!d) continue;
		int raw_df = ::dirfd (d);
		int seen = 0;
		bool stop = false;
		while (struct dirent* e = ::readdir (d)) {
			if ((++seen & 255) == 0) {
				if (!give ("")) { stop = true; break; }
			}
			std::string name = e->d_name;
			if (name == "." || name == ".." || name.empty () || name[0] == '.') continue;
			if (!valid_utf8 (name)) continue;
			if (e->d_type == DT_LNK) continue;
			bool is_dir = (e->d_type == DT_DIR);
			bool is_reg = (e->d_type == DT_REG);
			if (e->d_type == DT_UNKNOWN) {
				struct stat st {};
				if (::fstatat (raw_df, e->d_name, &st, AT_SYMLINK_NOFOLLOW) != 0) continue;
				if (S_ISLNK (st.st_mode)) continue;
				is_dir = S_ISDIR (st.st_mode);
				is_reg = S_ISREG (st.st_mode);
			}
			std::string rel = inside.empty () ? name : (inside + "/" + name);
			if (is_dir) {
				if (rel.size () <= 4096 && !is_skipped_dir_name (name))
					queue.push_back (std::move (rel));
				continue;
			}
			if (!is_reg || !is_audio_name (name)) continue;
			found += (found.empty () ? "" : ",") + quoted (rel);
			if (found.size () > 65536) {
				if (!give (found)) { stop = true; break; }
				found.clear ();
			}
		}
		::closedir (d);
		if (stop) return true;
		if (!give ("")) return true;
	}
	give (found);
	return true;
}

bool sample_size (const std::string& folder, const std::string& path, uint64_t& size) {
	Fd file = open_sample_fd (folder, path, size);
	return static_cast<bool> (file);
}

bool sample_part (const std::string& folder, const std::string& path, uint64_t at, Bytes& part) {
	uint64_t size = 0;
	Fd file = open_sample_fd (folder, path, size);
	return read_part (file, size, at, part);
}
