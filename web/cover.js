// The picture for exported files. It lives in the page only: neither the song nor the settings grow by it.
const MOST_PIXELS = 1000

/** Any picture the browser can read as a JPEG of at most 1000 × 1000 pixels: { data, width, height }. */
export async function readCover(file) {
  let image
  try {
    image = await createImageBitmap(file)
  } catch {
    throw Error(`“${file.name}” is not a picture this browser can read.`)
  }
  const scale = Math.min(1, MOST_PIXELS / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.width * scale))
  canvas.height = Math.max(1, Math.round(image.height * scale))
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff' // JPEG has no transparency
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  image.close()
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88))
  if (!blob) throw Error('The picture could not be made smaller.')
  return { data: new Uint8Array(await blob.arrayBuffer()), width: canvas.width, height: canvas.height }
}
