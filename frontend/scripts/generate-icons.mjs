// Generates the PWA icons (a white "D" on the brand colour) with no image dependencies.
// Run: node frontend/scripts/generate-icons.mjs   (the PNGs are committed, so you rarely need to)
import { deflateSync, crc32 } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const BRAND = [0x0f, 0x76, 0x6e];
const WHITE = [255, 255, 255];
const outDir = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "icons");

/** Is the point (x, y), each 0..1, inside the letter D? */
function insideD(x, y) {
  const bar = x >= 0.3 && x <= 0.4 && y >= 0.25 && y <= 0.75;
  const top = x >= 0.3 && x <= 0.46 && y >= 0.25 && y <= 0.35;
  const bottom = x >= 0.3 && x <= 0.46 && y >= 0.65 && y <= 0.75;
  const dx = x - 0.46;
  const dy = y - 0.5;
  const r = Math.hypot(dx, dy);
  const bowl = dx >= 0 && r <= 0.25 && r >= 0.15;
  return bar || top || bottom || bowl;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body) >>> 0, body.length + 4);
  return out;
}

function png(size) {
  const SS = 3; // supersampling for smooth edges
  const raw = Buffer.alloc(size * (size * 3 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0; // filter: none
    for (let x = 0; x < size; x++) {
      let white = 0;
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) if (insideD((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size)) white++;
      const t = white / (SS * SS);
      for (let c = 0; c < 3; c++) raw[y * (size * 3 + 1) + 1 + x * 3 + c] = Math.round(BRAND[c] * (1 - t) + WHITE[c] * t);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

mkdirSync(outDir, { recursive: true });
// The letter sits inside the central 50%, so the same artwork is safe for maskable icons.
for (const [name, size] of [["icon-192.png", 192], ["icon-512.png", 512], ["icon-maskable-512.png", 512], ["apple-touch-icon.png", 180]]) {
  writeFileSync(join(outDir, name), png(size));
  console.log("wrote", name);
}
