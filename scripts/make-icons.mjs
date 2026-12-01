// Generates the app icons (PNG) with no dependencies: a tiny rasterizer + PNG encoder.
// Run: npm run icons
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const out = new URL("../public/icons/", import.meta.url);
mkdirSync(out, { recursive: true });

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

function inPoly(x, y, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// Two beamed eighth notes in unit space (0..1).
function inEllipse(x, y, cx, cy, rx, ry, a) {
  const dx = x - cx, dy = y - cy;
  const u = dx * Math.cos(a) + dy * Math.sin(a);
  const v = -dx * Math.sin(a) + dy * Math.cos(a);
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1;
}
const TILT = -0.42; // note heads lean like handwritten notation
function inNote(x, y) {
  // heads
  if (inEllipse(x, y, 0.315, 0.685, 0.105, 0.078, TILT)) return true;
  if (inEllipse(x, y, 0.625, 0.625, 0.105, 0.078, TILT)) return true;
  // stems (on the right side of each head)
  if (x >= 0.362 && x <= 0.412 && y >= 0.30 && y <= 0.68) return true;
  if (x >= 0.672 && x <= 0.722 && y >= 0.235 && y <= 0.62) return true;
  // slanted beam joining the stem tops
  return inPoly(x, y, [[0.362, 0.27], [0.722, 0.195], [0.722, 0.295], [0.362, 0.37]]);
}

function render(size, { noteScale = 1, rounded = false }) {
  const buf = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = (px + (sx + 0.5) / SS) / size;
          const y = (py + (sy + 0.5) / SS) / size;
          if (rounded) {
            const rr = 0.22, qx = Math.max(Math.abs(x - 0.5) - (0.5 - rr), 0), qy = Math.max(Math.abs(y - 0.5) - (0.5 - rr), 0);
            if (qx * qx + qy * qy > rr * rr) continue;
          }
          // black background with a barely-there lift at the top
          const lift = Math.max(0, 1 - y * 1.6) * 22;
          let cr = 8 + lift, cg = 8 + lift, cb = 10 + lift;
          const nx = (x - 0.5) / noteScale + 0.5, ny = (y - 0.5) / noteScale + 0.5;
          if (inNote(nx, ny)) {
            // soft white note: bright at the top, a touch grey at the bottom
            const t = Math.min(1, Math.max(0, (ny - 0.2) / 0.55));
            const c = 255 - t * 34;
            cr = c; cg = c; cb = c + Math.min(255 - c, 3);
          }
          r += cr; g += cg; b += cb; a += 255;
        }
      }
      const n = SS * SS, i = (py * size + px) * 4;
      const cov = a / 255 || 1;
      buf[i] = r / cov; buf[i + 1] = g / cov; buf[i + 2] = b / cov; buf[i + 3] = a / n;
    }
  }
  return png(size, buf);
}

writeFileSync(new URL("apple-touch-icon.png", out), render(180, {}));
writeFileSync(new URL("icon-192.png", out), render(192, { rounded: true }));
writeFileSync(new URL("icon-512.png", out), render(512, { rounded: true }));
writeFileSync(new URL("icon-maskable-512.png", out), render(512, { noteScale: 0.72 }));
writeFileSync(
  new URL("icon.svg", out),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="n" x1="0" y1="0" x2="0" y2="1"><stop offset="0.2" stop-color="#fff"/><stop offset="0.75" stop-color="#ddd"/></linearGradient></defs><rect width="100" height="100" rx="22" fill="#08080a"/><g fill="url(#n)"><ellipse cx="31.5" cy="68.5" rx="10.5" ry="7.8" transform="rotate(-24 31.5 68.5)"/><ellipse cx="62.5" cy="62.5" rx="10.5" ry="7.8" transform="rotate(-24 62.5 62.5)"/><path d="M36.2 30v38h5V30zM67.2 23.5v38.5h5V23.5zM36.2 27l36-7.5v10l-36 7.5z"/></g></svg>`,
);
console.log("icons written");
