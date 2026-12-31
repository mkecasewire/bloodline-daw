// What one page may ask of a sound driver: the words of docs/design/sound-driver.md.
#pragma once
#include "driver.h"

/** One page at a time has the driver. */
class DriverPage {
public:
	/** Whether the user lets pages hear the inputs. `ask` has the companion ask, and `inputs_answered` is called once there is an answer. */
	enum Inputs { ALLOWED, REFUSED, UNKNOWN };
	struct Page {
		DriverProcess::Receive give;
		std::function<Inputs ()> inputs;
		std::function<void ()> ask;
	};
	explicit DriverPage (Page page) : page (std::move (page)) {}
	/** The page has gone, or is about to: closes the driver. */
	void leave ();
	/** Words after `drivers` or `driver`, on the thread of the page, as the next. */
	void list (const std::string& re);
	void request (const std::string& re, const std::string& words);
	void play (const Bytes& sound);
	/** Any thread: the user has answered, or changed the answer. */
	void inputs_answered ();

private:
	const Page page;
	std::mutex lock;
	std::unique_ptr<DriverProcess> driver;
	/** A start with inputs that waits for the user: its request and its words. */
	std::string waiting, start;
	/** Whether it was started with inputs. */
	bool hears {false};

	void open (const std::string& re, const std::string& id);
	void close ();
	void release ();
	void text (const std::string& message) { page.give (Pipe::TEXT, Bytes (message.begin (), message.end ())); }
};
