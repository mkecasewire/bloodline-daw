// For systems without drivers that the companion could open.
#include "driver.h"

const bool HAS_DRIVERS = false;
std::vector<DriverName> list_drivers () { return {}; }
std::unique_ptr<Driver> open_driver (const std::string&, std::function<void ()>, std::string& why) {
	why = std::string ("There are no such drivers on ") + SYSTEM;
	return nullptr;
}
