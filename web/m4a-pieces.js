// ISO BMFF (14496-12). One non-fragmented AAC-LC track. Unlike readMovie, keep neither the
// movie header (which can include artwork) nor an expanded index of every sample in memory.
import { boxes, readTags } from './tags.js'

const need = (ok) => { if (!ok) throw Error('Damaged or incomplete M4A file') }
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

// MPEG-4 descriptor lengths use one to four bytes, including leading zero groups in some files.
function descriptor(bytes, type) {
  if (bytes[0] !== type) return null
  let size = 0
  for (let i = 1; i <= 4 && i < bytes.length; i++) {
    size = size * 128 + (bytes[i] & 127)
    if (bytes[i] < 128) {
      need(i + 1 + size <= bytes.length)
      return bytes.subarray(i + 1, i + 1 + size)
    }
  }
  return null
}

function decoderConfig(esds) {
  const stream = descriptor(esds.subarray(4), 3)
  if (!stream || stream[2] & 0xe0) return null // Optional stream dependency, URL or clock.
  const decoder = descriptor(stream.subarray(3), 4)
  if (decoder?.[0] !== 0x40) return null
  const description = descriptor(decoder.subarray(13), 5)
  if (!description || description.length < 2) return null
  const asc = view(description).getUint16(0)
  const sampleRate = rates[(asc >> 7) & 15]
  const numberOfChannels = (asc >> 3) & 15
  if (asc >> 11 !== 2 || !sampleRate || ![1, 2].includes(numberOfChannels) || (asc & 7)) return null
  // Allow FFmpeg's explicit "no SBR" extension. HE-AAC would double the rate and frame count.
  if (description.length > 2 && !(description.length === 5 && description[2] === 0x56 && description[3] === 0xe5 && !description[4])) return null
  return { codec: 'mp4a.40.2', description, sampleRate, numberOfChannels }
}

// Each table advances independently. A single chunk may point to the entire recording.
async function table(read, box, width, sizeTable = false) {
  const header = sizeTable ? 12 : 8
  const head = view(await read(box.start, header, box.end))
  const count = head.getUint32(header - 4)
  const fixed = sizeTable && head.getUint32(4)
  let at = box.start + header
  need(count && (fixed || count * width <= box.end - at))
  let page, pos = 0, left = count
  return {
    count,
    async next() {
      need(left-- > 0)
      if (fixed) return fixed
      if (!page || pos === page.byteLength) {
        const size = Math.min(4096, left + 1) * width
        page = view(await read(at, size, box.end))
        at += size
        pos = 0
      }
      const start = pos
      pos += width
      if (width === 4) return page.getUint32(start)
      return new DataView(page.buffer, page.byteOffset + start, width)
    },
  }
}

export async function m4aSource(blob) {
  async function read(at, size, end) {
    need(size <= 256 * 1024 && at + size <= end)
    const bytes = new Uint8Array(await blob.slice(at, at + size).arrayBuffer())
    need(bytes.length === size)
    return bytes
  }
  let budget = 1024
  async function children(parent, offset = 0) {
    const list = Object.create(null)
    if (parent) for await (const box of boxes(read, parent.start + offset, parent.end)) {
      need(--budget >= 0)
      if (list[box.kind] && ['trak', 'mp4a', 'mdat', 'moov'].includes(box.kind)) list.multiple = true
      list[box.kind] = box
    }
    return list
  }
  if (blob.size < 12 || String.fromCharCode(...await read(4, 4, blob.size)) !== 'ftyp') return null
  const file = await children({ start: 0, end: blob.size })
  if (!file.moov || !file.mdat || file.moof || file.multiple) return null
  const movie = await children(file.moov)
  if (!movie.trak || movie.mvex || movie.multiple) return null
  const track = await children(movie.trak)
  const media = await children(track.mdia)
  const { stbl } = await children(media.minf)
  const list = await children(stbl)
  const entry = await children(list.stsd, 8)
  if (!entry.mp4a || entry.multiple || list.ctts || !list.stsz || !list.stsc || !list.stts || !(list.stco || list.co64)) return null
  if (view(await read(list.stsd.start, 8, list.stsd.end)).getUint32(4) !== 1) return null
  const audio = view(await read(entry.mp4a.start, 28, entry.mp4a.end))
  if (audio.getUint16(8) !== 0 || audio.getUint16(6) !== 1) return null
  const { esds } = await children(entry.mp4a, 28)
  if (!esds || esds.end - esds.start > 4096) return null
  const config = decoderConfig(await read(esds.start, esds.end - esds.start, esds.end))
  if (!config || !media.mdhd) return null
  const time = view(await read(media.mdhd.start, 24, media.mdhd.end))
  if (time.getUint32(time.getUint8(0) === 1 ? 20 : 12) !== config.sampleRate) return null

  const samples = view(await read(list.stsz.start, 12, list.stsz.end)).getUint32(8)
  const times = await table(read, list.stts, 8)
  let total = 0, seen = 0
  for (let i = 0; i < times.count; i++) {
    const row = await times.next()
    const count = row.getUint32(0), frames = row.getUint32(4)
    // The last packet can have a shorter duration than its decoded PCM.
    if (frames !== 1024 && !(count === 1 && i === times.count - 1 && frames > 0 && frames < 1024)) return null
    seen += count
    total += count * frames
  }
  need(seen === samples && seen > 0 && seen <= file.mdat.end - file.mdat.start)
  // readTags understands iTunSMPB and simple, unit-speed edit lists in either time base.
  const tags = await readTags(blob)
  if (track.edts && !tags.frames) return null
  const skip = tags.lead ?? 0
  const frames = tags.frames ?? total
  need(frames > 0 && frames + skip <= seen * 1024)

  async function* packets() {
    const sizes = await table(read, list.stsz, 4, true)
    const offsets = await table(read, list.co64 ?? list.stco, list.co64 ? 8 : 4)
    const runs = await table(read, list.stsc, 12)
    let next = await runs.next(), perChunk = 0, used = 0, sent = 0
    let block = new Uint8Array(), from = 0, end = file.mdat.start
    for (let chunk = 1; chunk <= offsets.count; chunk++) {
      if (next?.getUint32(0) === chunk) {
        perChunk = next.getUint32(4)
        need(perChunk > 0 && next.getUint32(8) === 1)
        next = ++used < runs.count ? await runs.next() : null
      }
      const offset = await offsets.next()
      let at = list.co64 ? Number(offset.getBigUint64(0)) : offset
      need(at >= end && perChunk > 0 && sent + perChunk <= sizes.count)
      for (let i = 0; i < perChunk; i++) {
        const size = await sizes.next()
        need(size > 0 && size <= 65536 && at + size <= file.mdat.end)
        if (at + size > from + block.length) {
          from = at
          block = await read(at, Math.min(256 * 1024, file.mdat.end - at), file.mdat.end)
        }
        yield block.subarray(at - from, at - from + size)
        at += size
        sent++
      }
      end = at
    }
    need(!next && sent === sizes.count)
  }
  return { config, frames, skip, packets }
}
