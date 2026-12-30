// SHA-1 and SHA-256 hashes (FIPS 180-4 / RFC 3174). MIT licence.
#pragma once
#include "../platform.h"

namespace linux_hash {

Bytes sha1_bytes (const void* data, size_t size);
Bytes sha256_bytes (const void* data, size_t size);

}
