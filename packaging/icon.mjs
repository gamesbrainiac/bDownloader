#!/usr/bin/env node
// Draws our icon (the shapes of icon.svg) and writes it for macOS or Windows.
// Usage: node icon.mjs <ico|icns> <file>. No dependencies, and the same bytes on every run.
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';

// icon.svg is the website's icon (site/icon.svg). Change both, and the squares below, together.
const BACKGROUND = [0x11, 0x15, 0x1c, 255];
const SQUARES = [
  [[255, 255, 255, 255], [[16, 8], [16, 18], [16, 28], [16, 38], [16, 48]]],
  [[0x16, 0xb4, 0xea, 255], [[26, 28], [36, 28]]],
  [[0xff, 0x3d, 0x9e, 255], [[36, 38], [36, 48]]],
  [[0xff, 0xd5, 0x2e, 255], [[26, 48]]],
];

function colourAt(x, y) {
  for (const [colour, corners] of SQUARES) {
    if (corners.some(([l, t]) => x >= l && x < l + 9 && y >= t && y < t + 9)) return colour;
  }
  const dx = Math.max(12 - x, 0, x - 52);
  const dy = Math.max(12 - y, 0, y - 52);
  return dx * dx + dy * dy <= 144 ? BACKGROUND : [0, 0, 0, 0];
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
}

export function png(size) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  const samples = 4;
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const sum = [0, 0, 0, 0];
      for (let s = 0; s < samples * samples; s += 1) {
        const x = ((px + ((s % samples) + 0.5) / samples) * 64) / size;
        const y = ((py + (Math.floor(s / samples) + 0.5) / samples) * 64) / size;
        const c = colourAt(x, y);
        for (let i = 0; i < 3; i += 1) sum[i] += c[i] * (c[3] / 255);
        sum[3] += c[3];
      }
      const at = py * (size * 4 + 1) + 1 + px * 4;
      const alpha = sum[3] / (samples * samples);
      for (let i = 0; i < 3; i += 1) rows[at + i] = sum[3] ? Math.round((sum[i] * 255) / sum[3]) : 0;
      rows[at + 3] = Math.round(alpha);
    }
  }
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export function ico(sizes = [16, 32, 48, 256]) {
  const images = sizes.map(png);
  const head = Buffer.alloc(6 + 16 * sizes.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(sizes.length, 4);
  let offset = head.length;
  images.forEach((image, i) => {
    const at = 6 + 16 * i;
    head[at] = sizes[i] % 256; // 0 means 256
    head[at + 1] = sizes[i] % 256;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(image.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += image.length;
  });
  return Buffer.concat([head, ...images]);
}

export function icns() {
  const entry = (type, data) => {
    const head = Buffer.alloc(8);
    head.write(type, 0);
    head.writeUInt32BE(data.length + 8, 4);
    return Buffer.concat([head, data]);
  };
  const types = { icp4: 16, icp5: 32, ic07: 128, ic08: 256, ic09: 512, ic10: 1024 };
  return entry('icns', Buffer.concat(Object.entries(types).map(([t, s]) => entry(t, png(s)))));
}

const [kind, file] = process.argv.slice(2);
const kinds = { ico, icns };
if (!kinds[kind] || !file) {
  console.error('usage: node icon.mjs <ico|icns> <file>');
  process.exit(2);
}
writeFileSync(file, kinds[kind]());
