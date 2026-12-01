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
// Music note in unit space (0..1)
function inNote(x, y) {
  const a = -0.35, cx = 0.43, cy = 0.68;
  const dx = x - cx, dy = y - cy;
  const rx = dx * Math.cos(a) - dy * Math.sin(a);
  const ry = dx * Math.sin(a) + dy * Math.cos(a);
  if ((rx * rx) / (0.135 * 0.135) + (ry * ry) / (0.1 * 0.1) <= 1) return true;
  if (x >= 0.51 && x <= 0.565 && y >= 0.22 && y <= 0.67) return true;
  return inPoly(x, y, [[0.51, 0.22], [0.565, 0.22], [0.75, 0.33], [0.75, 0.45], [0.565, 0.34]]);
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
          // diagonal gradient: pink -> violet
          const t = (x + y) / 2;
          let cr = 255 * (1 - t) + 120 * t, cg = 45 * (1 - t) + 50 * t, cb = 85 * (1 - t) + 230 * t;
          const nx = (x - 0.5) / noteScale + 0.5, ny = (y - 0.5) / noteScale + 0.5;
          if (inNote(nx, ny)) { cr = 255; cg = 255; cb = 255; }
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
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff2d55"/><stop offset="1" stop-color="#7832e6"/></linearGradient></defs><rect width="100" height="100" rx="22" fill="url(#g)"/><ellipse cx="43" cy="68" rx="13.5" ry="10" transform="rotate(-20 43 68)" fill="#fff"/><path d="M51 22h5.5v45H51zM51 22h5.5L75 33v12L56.5 34z" fill="#fff"/></svg>`,
);
console.log("icons written");
