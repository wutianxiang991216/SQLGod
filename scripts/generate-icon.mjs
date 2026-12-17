import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const SIZE = 256;
const pixels = Buffer.alloc(SIZE * SIZE * 4);

function blendPixel(x, y, r, g, b, a) {
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE || a <= 0) return;
  const idx = (y * SIZE + x) * 4;
  const alpha = Math.min(1, a / 255);
  const inv = 1 - alpha;
  pixels[idx] = Math.round(r * alpha + pixels[idx] * inv);
  pixels[idx + 1] = Math.round(g * alpha + pixels[idx + 1] * inv);
  pixels[idx + 2] = Math.round(b * alpha + pixels[idx + 2] * inv);
  pixels[idx + 3] = Math.min(255, Math.round(a + pixels[idx + 3] * inv));
}

function insideRoundedRect(px, py, x, y, w, h, rad) {
  const cx = Math.max(x + rad, Math.min(x + w - rad, px));
  const cy = Math.max(y + rad, Math.min(y + h - rad, py));
  const dx = px - cx;
  const dy = py - cy;
  return dx * dx + dy * dy <= rad * rad;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const wx = px - x1;
  const wy = py - y1;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - x1, py - y1);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - x2, py - y2);
  const t = c1 / c2;
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function sampleCubicBezier(p0, p1, p2, p3, steps) {
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * mt * p0[0] + 3 * mt * mt * t * p1[0] + 3 * mt * t * t * p2[0] + t * t * t * p3[0];
    const y = mt * mt * mt * p0[1] + 3 * mt * mt * t * p1[1] + 3 * mt * t * t * p2[1] + t * t * t * p3[1];
    pts.push([x, y]);
  }
  return pts;
}

const sCurvePoints = [
  ...sampleCubicBezier([166, 90], [156, 66], [86, 66], [86, 98], 72),
  ...sampleCubicBezier([86, 98], [86, 124], [170, 132], [170, 158], 72).slice(1),
  ...sampleCubicBezier([170, 158], [170, 190], [100, 190], [90, 166], 72).slice(1),
];

function distToPolyline(px, py, pts) {
  let min = Infinity;
  for (let i = 0; i < pts.length - 1; i++) {
    const d = distToSegment(px, py, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
    if (d < min) min = d;
  }
  return min;
}

for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    if (!insideRoundedRect(x, y, 10, 10, 236, 236, 48)) continue;
    const t = (x + y) / (SIZE * 2);
    // SQLGod blue-to-emerald gradient
    const r = Math.round(35 * (1 - t) + 16 * t);
    const g = Math.round(115 * (1 - t) + 185 * t);
    const b = Math.round(220 * (1 - t) + 135 * t);
    blendPixel(x, y, r, g, b, 255);

    // Subtle database cylinder highlight rings at bottom-right
    const dy = (y - 188) / 14;
    const dx = (x - 178) / 42;
    const ring = Math.abs(dx * dx + dy * dy - 1);
    if (ring < 0.16 && x > 130 && y > 165) {
      blendPixel(x, y, 255, 255, 255, 45);
    }

    // Crisp white 'S' monogram
    const dMin = distToPolyline(x, y, sCurvePoints);
    if (dMin <= 14.5) {
      const aa = dMin <= 13 ? 255 : Math.round(255 * Math.max(0, 1 - (dMin - 13) / 1.5));
      blendPixel(x, y, 255, 255, 255, aa);
    }
  }
}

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

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const rawRows = Buffer.alloc(SIZE * (1 + SIZE * 4));
for (let y = 0; y < SIZE; y++) {
  const rowStart = y * (1 + SIZE * 4);
  rawRows[rowStart] = 0; // filter None
  pixels.copy(rawRows, rowStart + 1, y * SIZE * 4, (y + 1) * SIZE * 4);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(rawRows, { level: 9 });
const pngBuf = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  makeChunk('IHDR', ihdr),
  makeChunk('IDAT', idat),
  makeChunk('IEND', Buffer.alloc(0)),
]);

// Build standard ICO wrapping the 256x256 PNG (Windows Vista/7/10/11 standard)
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // icon type
icoHeader.writeUInt16LE(1, 4); // 1 image

const dirEntry = Buffer.alloc(16);
dirEntry[0] = 0; // 0 means 256px
dirEntry[1] = 0; // 0 means 256px
dirEntry[2] = 0;
dirEntry[3] = 0;
dirEntry.writeUInt16LE(1, 4); // planes
dirEntry.writeUInt16LE(32, 6); // bpp
dirEntry.writeUInt32LE(pngBuf.length, 8);
dirEntry.writeUInt32LE(22, 12); // offset = 6 + 16

const icoBuf = Buffer.concat([icoHeader, dirEntry, pngBuf]);

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), pngBuf);
fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuf);
console.log('Generated build/icon.png and build/icon.ico successfully');
