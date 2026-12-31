#include "common.h"

/** The bytes of the UTF-8 letter at the start of `text`, or 0 if there is none. */
static size_t letter (const char* text, size_t left) {
	auto* b = reinterpret_cast<const unsigned char*> (text);
	if (b[0] < 0x80) return 1;
	size_t size = b[0] >= 0xC2 && b[0] < 0xE0 ? 2 : (b[0] & 0xF0) == 0xE0 ? 3 : b[0] >= 0xF0 && b[0] < 0xF5 ? 4 : 0;
	if (!size || size > left) return 0;
	for (size_t i = 1; i < size; i++) if ((b[i] & 0xC0) != 0x80) return 0;
	// Longer than it has to be, half of a pair, or past the last letter there is.
	bool wrong = (b[0] == 0xE0 && b[1] < 0xA0) || (b[0] == 0xED && b[1] > 0x9F) || (b[0] == 0xF0 && b[1] < 0x90) || (b[0] == 0xF4 && b[1] > 0x8F);
	return wrong ? 0 : size;
}

std::string quoted (const std::string& text) {
	std::string result = "\"";
	for (size_t at = 0, size; at < text.size (); at += size) {
		size = letter (&text[at], text.size () - at);
		char c = text[at];
		// Plugins may give names that are not valid UTF-8. The page would close the connection over one.
		if (!size) { result += "\xEF\xBF\xBD"; size = 1; continue; }
		if (c == '"' || c == '\\') result += '\\';
		if (static_cast<unsigned char> (c) < 32) result += ' ';
		else result.append (text, at, size);
	}
	return result + "\"";
}
std::string failure (const std::string& re, const std::string& why) { return "{\"re\":" + re + ",\"error\":" + quoted (why) + "}"; }

bool Pipe::send (Type type, const void* data, size_t size) {
	std::lock_guard<std::mutex> guard (lock);
	uint32_t head[2] {type, static_cast<uint32_t> (size)};
	return write_all (out, head, sizeof head) && write_all (out, data, size);
}
bool Pipe::receive (Type& type, Bytes& data) {
	uint32_t head[2];
	if (!read_all (in, head, sizeof head) || head[1] > MAX_MESSAGE) return false;
	type = static_cast<Type> (head[0]);
	data.resize (head[1]);
	return data.empty () || read_all (in, data.data (), data.size ());
}
void Pipe::close () {
	if (in != NO_STREAM) close_stream (in);
	if (out != NO_STREAM) close_stream (out);
	in = out = NO_STREAM;
}
