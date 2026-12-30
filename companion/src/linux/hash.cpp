// Standalone SHA-1 and SHA-256 (FIPS 180-4 / RFC 3174). No external dependencies.
#include "hash.h"
#include <array>
#include <cstring>

namespace linux_hash {
namespace {

inline uint32_t rotl32 (uint32_t x, unsigned n) { return (x << n) | (x >> (32 - n)); }
inline uint32_t rotr32 (uint32_t x, unsigned n) { return (x >> n) | (x << (32 - n)); }

inline uint32_t load_be32 (const unsigned char* p) {
	return (uint32_t (p[0]) << 24) | (uint32_t (p[1]) << 16) | (uint32_t (p[2]) << 8) | uint32_t (p[3]);
}
inline void store_be32 (unsigned char* p, uint32_t v) {
	p[0] = static_cast<unsigned char> (v >> 24);
	p[1] = static_cast<unsigned char> (v >> 16);
	p[2] = static_cast<unsigned char> (v >> 8);
	p[3] = static_cast<unsigned char> (v);
}
inline void store_be64 (unsigned char* p, uint64_t v) {
	for (int i = 7; i >= 0; i--) {
		p[i] = static_cast<unsigned char> (v & 0xff);
		v >>= 8;
	}
}

Bytes pad_message (const void* data, size_t size) {
	Bytes padded (size);
	if (size) memcpy (padded.data (), data, size);
	padded.push_back (0x80);
	while ((padded.size () % 64) != 56) padded.push_back (0);
	size_t tail = padded.size ();
	padded.resize (tail + 8);
	store_be64 (padded.data () + tail, uint64_t (size) * 8);
	return padded;
}

} // namespace

Bytes sha1_bytes (const void* data, size_t size) {
	uint32_t h[5] {0x67452301u, 0xefcdab89u, 0x98badcfeu, 0x10325476u, 0xc3d2e1f0u};
	Bytes msg = pad_message (data, size);
	uint32_t w[80];
	for (size_t offset = 0; offset < msg.size (); offset += 64) {
		for (int i = 0; i < 16; i++) w[i] = load_be32 (msg.data () + offset + size_t (i) * 4);
		for (int i = 16; i < 80; i++) w[i] = rotl32 (w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
		uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4];
		for (int i = 0; i < 80; i++) {
			uint32_t f, k;
			if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5a827999u; }
			else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1u; }
			else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdcu; }
			else { f = b ^ c ^ d; k = 0xca62c1d6u; }
			uint32_t next = rotl32 (a, 5) + f + e + k + w[i];
			e = d; d = c; c = rotl32 (b, 30); b = a; a = next;
		}
		h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e;
	}
	Bytes out (20);
	for (int i = 0; i < 5; i++) store_be32 (out.data () + size_t (i) * 4, h[i]);
	return out;
}

Bytes sha256_bytes (const void* data, size_t size) {
	static const uint32_t k[64] {
		0x428a2f98u, 0x71374491u, 0xb5c0fbcfu, 0xe9b5dba5u, 0x3956c25bu, 0x59f111f1u, 0x923f82a4u, 0xab1c5ed5u,
		0xd807aa98u, 0x12835b01u, 0x243185beu, 0x550c7dc3u, 0x72be5d74u, 0x80deb1feu, 0x9bdc06a7u, 0xc19bf174u,
		0xe49b69c1u, 0xefbe4786u, 0x0fc19dc6u, 0x240ca1ccu, 0x2de92c6fu, 0x4a7484aau, 0x5cb0a9dcu, 0x76f988dau,
		0x983e5152u, 0xa831c66du, 0xb00327c8u, 0xbf597fc7u, 0xc6e00bf3u, 0xd5a79147u, 0x06ca6351u, 0x14292967u,
		0x27b70a85u, 0x2e1b2138u, 0x4d2c6dfcu, 0x53380d13u, 0x650a7354u, 0x766a0abbu, 0x81c2c92eu, 0x92722c85u,
		0xa2bfe8a1u, 0xa81a664bu, 0xc24b8b70u, 0xc76c51a3u, 0xd192e819u, 0xd6990624u, 0xf40e3585u, 0x106aa070u,
		0x19a4c116u, 0x1e376c08u, 0x2748774cu, 0x34b0bcb5u, 0x391c0cb3u, 0x4ed8aa4au, 0x5b9cca4fu, 0x682e6ff3u,
		0x748f82eeu, 0x78a5636fu, 0x84c87814u, 0x8cc70208u, 0x90befffau, 0xa4506cebu, 0xbef9a3f7u, 0xc67178f2u
	};
	uint32_t h[8] {
		0x6a09e667u, 0xbb67ae85u, 0x3c6ef372u, 0xa54ff53au,
		0x510e527fu, 0x9b05688cu, 0x1f83d9abu, 0x5be0cd19u
	};
	Bytes msg = pad_message (data, size);
	uint32_t w[64];
	for (size_t offset = 0; offset < msg.size (); offset += 64) {
		for (int i = 0; i < 16; i++) w[i] = load_be32 (msg.data () + offset + size_t (i) * 4);
		for (int i = 16; i < 64; i++) {
			uint32_t s0 = rotr32 (w[i - 15], 7) ^ rotr32 (w[i - 15], 18) ^ (w[i - 15] >> 3);
			uint32_t s1 = rotr32 (w[i - 2], 17) ^ rotr32 (w[i - 2], 19) ^ (w[i - 2] >> 10);
			w[i] = w[i - 16] + s0 + w[i - 7] + s1;
		}
		uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
		for (int i = 0; i < 64; i++) {
			uint32_t s1 = rotr32 (e, 6) ^ rotr32 (e, 11) ^ rotr32 (e, 25);
			uint32_t ch = (e & f) ^ ((~e) & g);
			uint32_t t1 = hh + s1 + ch + k[i] + w[i];
			uint32_t s0 = rotr32 (a, 2) ^ rotr32 (a, 13) ^ rotr32 (a, 22);
			uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
			uint32_t t2 = s0 + maj;
			hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
		}
		h[0] += a; h[1] += b; h[2] += c; h[3] += d;
		h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
	}
	Bytes out (32);
	for (int i = 0; i < 8; i++) store_be32 (out.data () + size_t (i) * 4, h[i]);
	return out;
}

} // namespace linux_hash
