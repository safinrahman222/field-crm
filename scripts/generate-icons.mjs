/**
 * Generates the PWA icons as valid RGBA PNG files with zero dependencies.
 *
 * Why a script instead of committing binaries blindly: the icons need to be
 * deterministic and installable (a valid manifest + real PNGs is a hard PWA
 * requirement). Running `npm run generate-icons` recreates all four files.
 *
 * Design: a white "location pin" (circle head + tapered tail) on a brand-blue
 * background — a simple, legible mark for attendance + client visits.
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'icons');

// --- CRC32 (PNG chunk checksum) -------------------------------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let value = n;
    for (let k = 0; k < 8; k += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[n] = value >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Build one PNG chunk: [length][type][data][crc]. */
function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeAndData = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([length, typeAndData, crc]);
}

/** Point-in-triangle test (barycentric sign check) for the pin tail. */
function insideTriangle(px, py, a, b, c) {
  const sign = (p1, p2, p3) =>
    (p1.x - p3.x) * (p2.y - p3.y) - (p2.x - p3.x) * (p1.y - p3.y);
  const p = { x: px, y: py };
  const d1 = sign(p, a, b);
  const d2 = sign(p, b, c);
  const d3 = sign(p, c, a);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/** Decide the RGBA colour of a single pixel for the given icon size/variant. */
function pixelColour(x, y, size, maskable) {
  const blue = [29, 78, 216, 255];
  const white = [255, 255, 255, 255];
  const cx = size / 2;
  // Maskable icons must keep the mark inside the central 80% safe zone.
  const scale = maskable ? 0.78 : 1;
  const radius = size * 0.19 * scale;
  const headCy = size * (maskable ? 0.46 : 0.42);

  const distHead = Math.hypot(x - cx, y - headCy);
  if (distHead <= radius) {
    // Inner hole of the pin: brand blue.
    if (distHead <= radius * 0.34) return blue;
    return white;
  }

  const tailA = { x: cx - radius * 0.44, y: headCy + radius * 0.62 };
  const tailB = { x: cx + radius * 0.44, y: headCy + radius * 0.62 };
  const tailC = { x: cx, y: headCy + radius * 1.85 };
  if (insideTriangle(x, y, tailA, tailB, tailC)) return white;

  return blue;
}

/** Generate the full PNG buffer for one icon. */
function makePng(size, maskable) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  let offset = 0;
  for (let y = 0; y < size; y += 1) {
    raw[offset] = 0; // PNG filter type: None
    offset += 1;
    for (let x = 0; x < size; x += 1) {
      const [r, g, b, a] = pixelColour(x, y, size, maskable);
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
      offset += 4;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); // width
  ihdr.writeUInt32BE(size, 4); // height
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync(OUT_DIR, { recursive: true });
const icons = [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['maskable-192.png', 192, true],
  ['maskable-512.png', 512, true],
];
for (const [name, size, maskable] of icons) {
  const target = join(OUT_DIR, name);
  writeFileSync(target, makePng(size, maskable));
  console.log(`Generated ${name} (${size}x${size})`);
}
