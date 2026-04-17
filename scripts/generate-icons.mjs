/**
 * Generates minimal PNG icons for the Chrome extension using only Node.js built-ins.
 * No external dependencies required.
 *
 * Icon color: #0369a1 (medical blue, matching the tailwind theme primary)
 */

import { deflateRawSync } from 'zlib'
import { writeFileSync, mkdirSync, statSync } from 'fs'

// --- CRC32 implementation ---
const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  crcTable[n] = c
}

function crc32(buf) {
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function makeChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.allocUnsafe(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBytes, data])
  const crcBuf = Buffer.allocUnsafe(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf])
}

/**
 * Creates a solid-color PNG of the given size.
 * @param {number} size - Width and height in pixels
 * @param {number} r - Red channel (0-255)
 * @param {number} g - Green channel (0-255)
 * @param {number} b - Blue channel (0-255)
 */
function createSolidPNG(size, r, g, b) {
  // PNG signature
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

  // IHDR: width, height, bit-depth=8, color-type=2 (RGB), compression=0, filter=0, interlace=0
  const ihdr = Buffer.allocUnsafe(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8  // bit depth
  ihdr[9] = 2  // RGB
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  // Raw pixel data: one filter byte (0 = None) followed by RGB values per row
  const rowBytes = 1 + size * 3
  const raw = Buffer.allocUnsafe(rowBytes * size)
  for (let y = 0; y < size; y++) {
    const rowStart = y * rowBytes
    raw[rowStart] = 0 // filter type: None
    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 3
      raw[px] = r
      raw[px + 1] = g
      raw[px + 2] = b
    }
  }

  const compressed = deflateRawSync(raw)

  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ])
}

// Output directory
mkdirSync('public/icons', { recursive: true })

// Primary blue: #0369a1 → rgb(3, 105, 161)
const [r, g, b] = [3, 105, 161]

for (const size of [16, 48, 128]) {
  const path = `public/icons/icon-${size}.png`
  try {
    const stat = statSync(path)
    if (stat.size > 100) {
      console.log(`  skipping ${path} (real icon already present, ${stat.size} bytes)`)
      continue
    }
  } catch (_) { /* file doesn't exist — generate placeholder */ }
  const png = createSolidPNG(size, r, g, b)
  writeFileSync(path, png)
  console.log(`  created ${path}`)
}

console.log('Icons generated.')
