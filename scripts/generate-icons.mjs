import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZES = [16, 32, 48, 128];
const OUTPUT_DIR = path.resolve(process.cwd(), 'public/icons');

/**
 * Compute CRC32 checksum for PNG chunk encoding.
 * @param {Uint8Array} buf
 * @returns {number}
 */
function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Create a PNG chunk buffer.
 * @param {string} type
 * @param {Buffer} data
 * @returns {Buffer}
 */
function makeChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([length, combined, crcBuf]);
}

/**
 * Encode RGBA pixel buffer into a valid PNG buffer.
 * @param {number} width
 * @param {number} height
 * @param {Uint8Array} rgba
 * @returns {Buffer}
 */
function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    Buffer.from(rgba.buffer, y * stride, stride).copy(raw, rowStart + 1);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

/**
 * Alpha-blend a foreground color onto an RGBA buffer at (x, y).
 * @param {Uint8Array} rgba
 * @param {number} size
 * @param {number} x
 * @param {number} y
 * @param {[number, number, number, number]} color
 */
function blendPixel(rgba, size, x, y, [fr, fg, fb, fa]) {
  if (x < 0 || y < 0 || x >= size || y >= size || fa <= 0) return;
  const idx = (y * size + x) * 4;
  const a = fa / 255;
  const inv = 1 - a;
  rgba[idx] = Math.round(fr * a + rgba[idx] * inv);
  rgba[idx + 1] = Math.round(fg * a + rgba[idx + 1] * inv);
  rgba[idx + 2] = Math.round(fb * a + rgba[idx + 2] * inv);
  rgba[idx + 3] = Math.min(255, Math.round(fa + rgba[idx + 3] * inv));
}

/**
 * Signed distance to a rounded box centered at (cx, cy).
 */
function sdRoundedBox(px, py, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(px - cx) - halfW + radius;
  const dy = Math.abs(py - cy) - halfH + radius;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - radius;
}

/**
 * Render the WebSift icon (rounded slate-indigo badge with clean funnel/sift bars).
 * @param {number} size
 * @returns {Uint8Array}
 */
function renderIcon(size) {
  const rgba = new Uint8Array(size * size * 4);
  const center = size / 2;
  const margin = size * 0.06;
  const half = size / 2 - margin;
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dist = sdRoundedBox(px, py, center, center, half, half, radius);
      if (dist < 0.75) {
        const cov = Math.max(0, Math.min(1, 0.75 - dist));
        const t = (px + py) / (2 * size);
        // Deep slate-indigo to crisp cyan-teal gradient
        const r = Math.round(15 + t * 14);
        const g = Math.round(23 + t * 142);
        const b = Math.round(42 + t * 165);
        blendPixel(rgba, size, x, y, [r, g, b, Math.round(cov * 255)]);
      }
    }
  }

  // Three horizontal "sift" bars narrowing downward + bottom signal dot
  const bars = [
    { y: 0.30, halfW: 0.28, halfH: 0.052, color: [248, 250, 252, 245] },
    { y: 0.48, halfW: 0.20, halfH: 0.052, color: [224, 242, 254, 240] },
    { y: 0.66, halfW: 0.11, halfH: 0.052, color: [94, 234, 212, 255] }
  ];

  for (const bar of bars) {
    const cy = size * bar.y;
    const hw = size * bar.halfW;
    const hh = Math.max(0.8, size * bar.halfH);
    const r = hh;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const dist = sdRoundedBox(x + 0.5, y + 0.5, center, cy, hw, hh, r);
        if (dist < 0.75) {
          const cov = Math.max(0, Math.min(1, 0.75 - dist));
          const [cr, cg, cb, ca] = bar.color;
          blendPixel(rgba, size, x, y, [cr, cg, cb, Math.round(ca * cov)]);
        }
      }
    }
  }

  return rgba;
}

fs.mkdirSync(OUTPUT_DIR, { recursive: true });
for (const size of SIZES) {
  const png = encodePng(size, size, renderIcon(size));
  const outPath = path.join(OUTPUT_DIR, `icon${size}.png`);
  fs.writeFileSync(outPath, png);
}
console.log(`Generated ${SIZES.length} icons in ${OUTPUT_DIR}`);
