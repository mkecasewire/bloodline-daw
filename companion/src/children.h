// The processes that hold plugins, and the list of plugins on this computer.
#pragma once
#include "common.h"
#include <atomic>
#include <condition_variable>
#include <deque>
#include <functional>
#include <memory>
#include <thread>

/** Starts this program again as a helper. `pipe` receives our ends. */
HANDLE start_child (const std::wstring& arguments, Pipe& pipe);

/** One open plugin. Its process may crash or hang without holding up anything else. */
class Child : public std::enable_shared_from_this<Child> {
public:
	~Child ();
	using Receive = std::function<void (Pipe::Type, const Bytes&)>;
	/** `receive` and `gone` are called on another thread. `gone` is not called after `stop`. */
	static std::shared_ptr<Child> start (const std::wstring& arguments, Receive receive, std::function<void ()> gone);
	/** False if too much is waiting already. */
	bool send (Pipe::Type type, Bytes data);
	/** Asks it to end and makes it end after three seconds. Returns at once. */
	void stop ();
	std::atomic<bool> opened {false};

private:
	struct Item { Pipe::Type type; Bytes data; };
	Pipe pipe;
	HANDLE process {nullptr};
	std::mutex lock;
	std::condition_variable more;
	std::deque<Item> waiting;
	bool stopping {false};
	std::atomic<bool> stopped {false};
	void write ();
	void finish ();
};

struct Found { std::string id, name, vendor, version; bool instrument; std::wstring path; };

/** Every plugin file on this computer is opened once in a process of its own; the result is kept until the file changes. */
class Scanner {
public:
	void start (std::wstring folder, std::function<void ()> done);
	/** Looks again. `failed` also tries files that failed before. */
	void scan (bool failed);
	/** The answer to `list`, without its start. */
	std::string list ();
	bool find (const std::string& id, Found& found);
	bool busy () const { return scanning; }

private:
	/** `why` is empty if the file could be opened. */
	struct File { std::wstring path; uint64_t changed; std::string why; std::vector<Found> plugins; };
	std::mutex lock;
	std::vector<File> files;
	std::wstring cache;
	std::function<void ()> done;
	std::atomic<bool> scanning {false};
	void load ();
	void save ();
	void run (bool failed);
};
