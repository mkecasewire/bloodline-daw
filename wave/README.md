# Reading a sample

This pure Blood package reads WAV (including extensible WAV, RF64 and BW64), AIFF and AIFF-C.
It leaves channels separate and preserves the file's sample rate.

## With the whole file available

Call `wave.open(bytes)` once. On success, keep the returned `Info` and reuse a small output buffer per channel.

```blood
let .Ok(info) = wave.open(bytes) else { return }
let left = [0.0f32; 4096]
let first = 0u64
while first < info.frames {
    let n = wave.read(info, bytes, 0, first, mut left)
    if n == 0 { break }
    // Use left[0..n.to_u64()] here.
    first += n.to_u64()
}
```

Frame and channel indices start at zero. Both read functions return the number of complete frames
written and leave the rest of the buffer alone. Float samples retain headroom above unity. Nonfinite
values and doubles outside the finite f32 range become silence.

## With a large file

Pass the beginning of the file and its actual byte length to `wave.open_prefix(header, file_size)`.
Include the format chunk and the audio header, including the offset and block size for AIFF.
On `.Truncated`, the host can supply a longer prefix if available. A prefix stops at the audio
and can miss later metadata. Use `open` to inspect chunks after the audio or a format stored after it.

Start at byte `info.offset`. Each frame takes `info.channels * (info.bits / 8)` bytes.
Use 64-bit offsets and read at most `info.frames` frames in total. For each block call
`wave.decode(info, block, channel, mut out)` once per channel with the same frame-aligned bytes.
Keep any incomplete frame for the next block. The block must contain only audio, without headers,
padding or later chunks. Neither path retains the input or allocates a decoded copy of the file.

## Import decisions

- The app currently accepts mono or stereo at the engine rate. Choose a channel mapping for
  larger files, resample when needed and check the resulting frame count fits the app's u32 limit.
  Pass the result through the existing import and sample-pool calls in order.
- `info.metadata` uses source frames for cue positions and half-open loops. Convert these positions
  when resampling. The broadcast time reference is in samples since midnight. Names are decoded
  as UTF-8 with replacement. A sampler root key takes precedence over instrument and ACID keys.
- `info.recovered` reports inconsistent lengths, incomplete frames or truncation. A full read uses
  complete frames from the first audio chunk. For a stale short size it looks for a following chunk
  at the padded boundary before extending audio to EOF. This is a best effort when samples resemble
  a header or the true boundary is lost. A prefix trusts nonzero sizes up to the actual file length.
- `info.ignored` lists up to 64 unrecognized or partly ignored chunk IDs, in big-endian FourCC order.
  For example, 0x736d706c is `smpl`. The reader limits cues, labels and loops to 16,384 each and
  source name bytes to 1 MiB. A damaged tag can still supply usable fields.
