#include "driver_page.h"
#include <algorithm>
#include <sstream>

static const char* const NO_INPUTS = "The Bloodline Companion may not give pages the inputs. Allow it in the companion's window, or play without them";

/** Who has the driver, and whether that page is on its way out. */
static std::mutex holder_lock;
static std::condition_variable holder_left;
static const DriverPage* holder;

void DriverPage::leave () {
	std::lock_guard<std::mutex> guard (lock);
	close ();
}

/** `lock` is held. */
void DriverPage::close () {
	hears = false;
	if (!waiting.empty ()) text (failure (waiting, "The driver was closed"));
	waiting.clear ();
	// This waits for the end of its process. Until then nobody else could open the same interface.
	driver = nullptr;
	release ();
}

/** Also called from the reader on refusal or unexpected EOF. Never take the page lock here:
 *  close joins that reader before this page can reserve a driver again. */
void DriverPage::release () {
	{
		std::lock_guard<std::mutex> guard (holder_lock);
		if (holder != this) return;
		holder = nullptr;
	}
	holder_left.notify_all ();
}

void DriverPage::list (const std::string& re) {
	std::string all;
	for (auto& one : list_drivers ()) all += (all.empty () ? "" : ",") + ("{\"id\":" + quoted (one.id)) + ",\"name\":" + quoted (one.name) + "}";
	text ("{\"re\":" + re + ",\"drivers\":[" + all + "]}");
}

void DriverPage::open (const std::string& re, const std::string& id) {
	if (id.size () != 32 || id.find_first_not_of ("0123456789abcdef") != std::string::npos) return text (failure (re, "This driver is not on this computer"));
	close ();
	{
		// A page that was loaded again comes before the end of the one before it.
		std::unique_lock<std::mutex> guard (holder_lock);
		if (!holder_left.wait_for (guard, std::chrono::seconds (4), [] { return !holder; })) return text (failure (re, "Another page of Bloodline uses a driver. Close it there first"));
		holder = this;
	}
	prepare_sound_thread ();
	driver = DriverProcess::open (id, re, page.inputs () != REFUSED, page.give, [this] { release (); });
	if (driver) return;
	close ();
	text (failure (re, std::string (SYSTEM) + " could not start a process for the driver"));
}

void DriverPage::request (const std::string& re, const std::string& words) {
	std::lock_guard<std::mutex> guard (lock);
	std::istringstream stream (words);
	std::string word, first, skipped, inputs;
	stream >> word >> first >> skipped >> skipped >> inputs;
	if (words.size () > 4096) return text (failure (re, "Unknown request"));
	if (word == "open") return open (re, first);
	if (word == "close") {
		close ();
		return text ("{\"re\":" + re + "}");
	}
	if (!driver || driver->over ()) return text (failure (re, "The driver is not open"));
	if (word == "start" || word == "stop") {
		if (!waiting.empty ()) text (failure (waiting, "The driver was stopped"));
		waiting.clear ();
		hears = word == "start" && !inputs.empty () && inputs != "-";
	}
	if (hears && word == "start") {
		auto may = page.inputs ();
		if (may == REFUSED) { hears = false; return text (failure (re, NO_INPUTS)); }
		if (may == UNKNOWN) {
			waiting = re;
			start = words;
			return page.ask ();
		}
	}
	driver->ask (re, words);
}

void DriverPage::play (const Bytes& sound) {
	std::lock_guard<std::mutex> guard (lock);
	if (driver) driver->play (sound);
}

void DriverPage::inputs_answered () {
	std::lock_guard<std::mutex> guard (lock);
	auto may = page.inputs ();
	if (!driver || !hears || may == UNKNOWN) return;
	if (!waiting.empty ()) {
		auto re = std::move (waiting);
		waiting.clear ();
		if (may == ALLOWED) return driver->ask (re, start);
		hears = false;
		return text (failure (re, NO_INPUTS));
	}
	if (may == ALLOWED) return;
	close ();
	text (std::string ("{\"event\":\"driver\",\"gone\":true,\"why\":") + quoted (NO_INPUTS) + "}");
}
