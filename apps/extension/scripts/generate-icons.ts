import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { zlibSync } from "fflate";

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type: string, payload: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + payload.length);
  const view = new DataView(chunk.buffer);
  view.setUint32(0, payload.length, false);
  for (let i = 0; i < 4; i += 1) {
    chunk[4 + i] = type.charCodeAt(i);
  }
  chunk.set(payload, 8);
  const crcInput = chunk.subarray(4, 8 + payload.length);
  view.setUint32(8 + payload.length, crc32(crcInput), false);
  return chunk;
}

function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    raw.set(rgba.subarray(y * stride, (y + 1) * stride), rowStart + 1);
  }

  const compressed = zlibSync(raw, { level: 9 });
  const chunks = [
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", new Uint8Array(0)),
  ];

  const totalLength = chunks.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of chunks) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** Distance from point (px, py) to line segment (ax, ay)-(bx, by). */
function distToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const lenSq = vx * vx + vy * vy;
  const t = lenSq === 0 ? 0 : Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

/**
 * Storyloom geometric 3-layer diamond mark in normalized [0, 1] coordinates.
 * Returns foreground opacity in [0, 1].
 */
function sampleLogoGlyph(nx: number, ny: number): number {
  // Top filled diamond: center (0.5, 0.34), half-width 0.31, half-height 0.165
  const topNorm = Math.abs(nx - 0.5) / 0.31 + Math.abs(ny - 0.34) / 0.165;
  if (topNorm <= 1.0) return 1.0;

  // Middle V-chevron: (0.205, 0.525) -> (0.5, 0.68) -> (0.795, 0.525)
  const strokeHalf = 0.041;
  const midLeft = distToSegment(nx, ny, 0.205, 0.525, 0.5, 0.68);
  const midRight = distToSegment(nx, ny, 0.5, 0.68, 0.795, 0.525);
  if (Math.min(midLeft, midRight) <= strokeHalf) return 0.92;

  // Bottom V-chevron: (0.205, 0.68) -> (0.5, 0.835) -> (0.795, 0.68)
  const botLeft = distToSegment(nx, ny, 0.205, 0.68, 0.5, 0.835);
  const botRight = distToSegment(nx, ny, 0.5, 0.835, 0.795, 0.68);
  if (Math.min(botLeft, botRight) <= strokeHalf) return 0.76;

  return 0;
}

function renderIcon(size: number): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const samples = 4; // 4x4 supersampling for crisp anti-aliasing at 16px-128px
  const radius = 0.22;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumA = 0;

      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const nx = (x + (sx + 0.5) / samples) / size;
          const ny = (y + (sy + 0.5) / samples) / size;

          // Rounded square mask in normalized space
          const dx = Math.max(radius - nx, 0, nx - (1 - radius));
          const dy = Math.max(radius - ny, 0, ny - (1 - radius));
          if (Math.hypot(dx, dy) > radius) continue;

          // Deep indigo (#4338ca) -> violet (#7c3aed) diagonal gradient
          const t = Math.max(0, Math.min(1, nx * 0.55 + ny * 0.45));
          let r = 67 + t * (124 - 67);
          let g = 56 + t * (58 - 56);
          let b = 202 + t * (237 - 202);

          // Subtle top-left gloss
          const gloss = Math.max(0, 1 - (nx + ny) * 1.1) * 18;
          r = Math.min(255, r + gloss);
          g = Math.min(255, g + gloss);
          b = Math.min(255, b + gloss);

          const fg = sampleLogoGlyph(nx, ny);
          if (fg > 0) {
            r = r * (1 - fg) + 255 * fg;
            g = g * (1 - fg) + 255 * fg;
            b = b * (1 - fg) + 255 * fg;
          }

          sumR += r;
          sumG += g;
          sumB += b;
          sumA += 1;
        }
      }

      const total = samples * samples;
      const idx = (y * size + x) * 4;
      if (sumA > 0) {
        rgba[idx] = Math.round(sumR / sumA);
        rgba[idx + 1] = Math.round(sumG / sumA);
        rgba[idx + 2] = Math.round(sumB / sumA);
        rgba[idx + 3] = Math.round((sumA / total) * 255);
      }
    }
  }

  return encodePng(size, size, rgba);
}

const outDir = resolve(import.meta.dir, "../public/icons");
mkdirSync(outDir, { recursive: true });

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  writeFileSync(resolve(outDir, `icon-${size}.png`), png);
}

console.log(`Generated Storyloom PNG icons in ${outDir}`);
