import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

const BASE_SIZE = 256;

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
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

function blendPixel(pixels, size, x, y, r, g, b, a) {
  if (x < 0 || x >= size || y < 0 || y >= size || a <= 0) return;
  const idx = (y * size + x) * 4;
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
    const x =
      mt * mt * mt * p0[0] +
      3 * mt * mt * t * p1[0] +
      3 * mt * t * t * p2[0] +
      t * t * t * p3[0];
    const y =
      mt * mt * mt * p0[1] +
      3 * mt * mt * t * p1[1] +
      3 * mt * t * t * p2[1] +
      t * t * t * p3[1];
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

function renderIconPng(size) {
  const pixels = Buffer.alloc(size * size * 4);
  const s = size / BASE_SIZE;
  const feather = Math.max(0.75, 1.5 / s);

  for (let y = 0; y < size; y++) {
    const uy = (y + 0.5) / s;
    for (let x = 0; x < size; x++) {
      const ux = (x + 0.5) / s;
      if (!insideRoundedRect(ux, uy, 10, 10, 236, 236, 48)) continue;

      const t = (ux + uy) / (BASE_SIZE * 2);
      // SQLGod blue-to-emerald gradient
      const r = Math.round(35 * (1 - t) + 16 * t);
      const g = Math.round(115 * (1 - t) + 185 * t);
      const b = Math.round(220 * (1 - t) + 135 * t);
      blendPixel(pixels, size, x, y, r, g, b, 255);

      // Subtle database cylinder highlight rings at bottom-right
      const dy = (uy - 188) / 14;
      const dx = (ux - 178) / 42;
      const ring = Math.abs(dx * dx + dy * dy - 1);
      if (ring < 0.16 && ux > 130 && uy > 165) {
        blendPixel(pixels, size, x, y, 255, 255, 255, 45);
      }

      // Crisp white 'S' monogram
      if (ux >= 64 && ux <= 192 && uy >= 48 && uy <= 208) {
        const dMin = distToPolyline(ux, uy, sCurvePoints);
        if (dMin <= 14.5) {
          const aa =
            dMin <= 14.5 - feather
              ? 255
              : Math.round(255 * Math.max(0, 1 - (dMin - (14.5 - feather)) / feather));
          blendPixel(pixels, size, x, y, 255, 255, 255, aa);
        }
      }
    }
  }

  const rawRows = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    rawRows[rowStart] = 0; // filter None
    pixels.copy(rawRows, rowStart + 1, y * size * 4, (y + 1) * size * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(rawRows, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function buildIcns(entries) {
  const chunks = entries.map(([osType, pngBuf]) => {
    const header = Buffer.alloc(8);
    header.write(osType, 0, 4, 'ascii');
    header.writeUInt32BE(8 + pngBuf.length, 4);
    return Buffer.concat([header, pngBuf]);
  });
  const totalPayload = chunks.reduce((sum, c) => sum + c.length, 0);
  const fileHeader = Buffer.alloc(8);
  fileHeader.write('icns', 0, 4, 'ascii');
  fileHeader.writeUInt32BE(8 + totalPayload, 4);
  return Buffer.concat([fileHeader, ...chunks]);
}

const png128 = renderIconPng(128);
const png256 = renderIconPng(256);
const png512 = renderIconPng(512);
const png1024 = renderIconPng(1024);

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
dirEntry.writeUInt32LE(png256.length, 8);
dirEntry.writeUInt32LE(22, 12); // offset = 6 + 16

const icoBuf = Buffer.concat([icoHeader, dirEntry, png256]);
const icnsBuf = buildIcns([
  ['ic07', png128],
  ['ic08', png256],
  ['ic09', png512],
  ['ic10', png1024],
]);

const outDir = path.resolve('build');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), png1024);
fs.writeFileSync(path.join(outDir, 'icon.ico'), icoBuf);
fs.writeFileSync(path.join(outDir, 'icon.icns'), icnsBuf);
console.log('Generated build/icon.png (1024x1024), build/icon.ico, and build/icon.icns successfully');
