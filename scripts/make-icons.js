'use strict';
// Draws the app icon (white tick + four store-colour dots on near-black) as PNGs.
// Run once: node scripts/make-icons.js

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BG = [17, 17, 17];
const WHITE = [255, 255, 255];
const DOTS = [[0x1e, 0x9e, 0x4a], [0x00, 0x50, 0xaa], [0xef, 0x7d, 0x00], [0xe3, 0x06, 0x13]];
const TICK = [[0.30, 0.46], [0.44, 0.60], [0.70, 0.32]]; // fractions of the size

function distToSegment(px, py, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function mix(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

function draw(size) {
  const tick = TICK.map(([x, y]) => [x * size, y * size]);
  const half = 0.035 * size;
  const dotR = 0.035 * size;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3); // filter byte 0 + RGB
    for (let x = 0; x < size; x++) {
      const px = x + 0.5, py = y + 0.5;
      let c = BG;
      const d = Math.min(distToSegment(px, py, tick[0], tick[1]), distToSegment(px, py, tick[1], tick[2]));
      c = mix(c, WHITE, Math.max(0, Math.min(1, half - d + 0.5)));
      DOTS.forEach((dot, i) => {
        const dd = Math.hypot(px - (0.35 + i * 0.10) * size, py - 0.76 * size);
        c = mix(c, dot, Math.max(0, Math.min(1, dotR - dd + 0.5)));
      });
      row.set(c, 1 + x * 3);
    }
    rows.push(row);
  }
  return png(size, Buffer.concat(rows));
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size, raw) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 2, 0, 0, 0], 8); // 8-bit RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = path.join(__dirname, '..', 'public');
for (const size of [180, 192, 512]) {
  fs.writeFileSync(path.join(out, `icon-${size}.png`), draw(size));
  console.log(`icon-${size}.png`);
}
