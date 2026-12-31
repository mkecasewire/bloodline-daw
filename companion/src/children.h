// The processes that hold plugins, and the list of plugins on this computer.
#pragma once
#include "common.h"
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <functional>
#include <memory>
#include <thread>

/** One open plugin. Its process may crash or hang without holding up anything else. */
class Child : public std::enable_shared_from_this<Child> {
public:
	~Child () { pipe.close (); }
	using Receive = std::function<void (Pipe::Type, const Bytes&)>;
	/** `receive` and `gone` are called on another thread. `gone` is not called after `stop`. */
	static std::shared_ptr<Child> start (const std::vector<std::string>& arguments, Receive receive, std::function<void ()> gone);
	/** False if too much is waiting already. */
	bool send (Pipe::Type type, Bytes data);
	/** Asks it to end and makes it end after three seconds. Returns at once. */
	void stop ();
	std::atomic<bool> opened {false};
	/** The number of the request that opens it. */
	std::string request;

private:
	using Limit = std::chrono::seconds;
	/** Opening and showing a plugin can ask for a licence, and settings can load a whole library. */
	static constexpr Limit PATIENT {600};
	struct Item { Pipe::Type type; Bytes data; };
	Pipe pipe;
	std::unique_ptr<Process> process;
	std::mutex lock;
	std::condition_variable more, progress;
	// How long each request without an answer may take, in order. The first opens the plugin. Events never count as answers.
	std::deque<Limit> asked {PATIENT};
	uint64_t answers {0};
	void watch ();
	std::deque<Item> waiting;
	bool stopping {false};
	std::atomic<bool> stopped {false};
	void write ();
	void finish ();
};

struct Found { std::string id, name, vendor, version; bool instrument; std::string path, kind; };

/** Inspect each new or changed bundle in isolation. Notify listeners as results arrive and once at the end. */
class Scanner {
public:
	void start (const std::string& folder, std::function<void ()> done);
	/** Looks again. `failed` also tries files that failed before. */
	void scan (bool failed);
	/** The answer to `list`, without its start. */
	std::string list ();
	bool find (const std::string& id, Found& found);
	/** A file could not be opened after all, though its description looked right. */
	void failed (const std::string& path, const std::string& why);
	bool busy () const { return scanning; }

private:
	/** `why` is empty if the file could be opened. */
	struct File { std::string path; uint64_t changed; std::string why; std::vector<Found> plugins; };
	std::mutex lock, saving;
	std::vector<File> files;
	std::string cache;
	std::function<void ()> done;
	std::atomic<bool> scanning {false};
	void load ();
	void save ();
	void run (bool failed);
};
