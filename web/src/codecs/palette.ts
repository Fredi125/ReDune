/**
 * ReDune codecs — VGA palette colour-cycling.
 *
 * Cryo's Dune animates scenes by *colour cycling*: rotating a contiguous range
 * of palette (VGA DAC) entries each frame instead of storing extra frames.
 *
 * GROUND TRUTH (disassembly of the HSQ overlays `DNVGA`/`DN386`, not the main
 * `DNCDPRG.EXE`): the engine has exactly one hardcoded cycle band — DAC indices
 * **0x80–0xBF (64 colours)** — rotated by one slot per frame. The rotate-and-
 * upload routine is at DNVGA 0x0ADC / DN386 0x0AC4; the range immediates
 * (`mov bx,0x80; mov cx,0x40`) at DNVGA 0x0AF7 / DN386 0x0ADF, called from the
 * per-frame screen routine (DNVGA 0x3400 / DN386 0x3405). See
 * `docs/adlib_driver.md`'s companion note and `ENGINE_CYCLE_RANGE` below.
 *
 * `detectCycleRanges` additionally recovers *candidate* ramps heuristically
 * (smooth contiguous colour runs) for authoring/preview; only the 0x80–0xBF
 * band is the one this code path actually animates in-game.
 */
import type { RGB } from "./sprite";

export interface CycleRange {
  /** first palette index in the ramp (inclusive) */
  start: number;
  /** last palette index in the ramp (inclusive) */
  end: number;
}

/**
 * The engine's single hardcoded colour-cycle band, verified from the DNVGA /
 * DN386 overlay disassembly: VGA DAC indices 0x80–0xBF (128–191), 64 entries,
 * rotated one slot per frame. This is authoritative (not a heuristic).
 */
export const ENGINE_CYCLE_RANGE: CycleRange = { start: 0x80, end: 0xbf };

/**
 * The verified engine cycle band, clamped to the indices actually present in
 * `palette`. Returns null if the palette has no entries in 0x80–0xBF.
 */
export function engineCycleRange(palette: Map<number, RGB>): CycleRange | null {
  let lo = -1;
  let hi = -1;
  for (let i = ENGINE_CYCLE_RANGE.start; i <= ENGINE_CYCLE_RANGE.end; i++) {
    if (palette.has(i)) {
      if (lo < 0) lo = i;
      hi = i;
    }
  }
  return lo >= 0 && hi - lo + 1 >= 2 ? { start: lo, end: hi } : null;
}

function dist2(a: RGB, b: RGB): number {
  const dr = a[0] - b[0];
  const dg = a[1] - b[1];
  const db = a[2] - b[2];
  return dr * dr + dg * dg + db * db;
}

/**
 * Find candidate colour-cycle ranges: maximal runs of consecutive palette
 * indices whose neighbouring colours are *related but distinct* (a smooth ramp),
 * at least `minLen` entries long. These are the runs Cryo-style engines rotate
 * for shimmer effects.
 */
export function detectCycleRanges(palette: Map<number, RGB>, minLen = 4): CycleRange[] {
  const idxs = [...palette.keys()].sort((a, b) => a - b);
  const ranges: CycleRange[] = [];
  const NEAR = 130 * 130; // related colours (euclidean²) — ramp continues
  const SAME = 4; // identical colours don't form a visible ramp

  let runStart = -1;
  let prev = -1;
  const flush = (end: number) => {
    if (runStart >= 0 && end - runStart + 1 >= minLen) ranges.push({ start: runStart, end });
    runStart = -1;
  };

  for (const i of idxs) {
    const c = palette.get(i)!;
    if (prev >= 0 && prev === i - 1) {
      const pc = palette.get(prev)!;
      const d = dist2(pc, c);
      if (d <= NEAR && d > SAME) {
        if (runStart < 0) runStart = prev;
      } else {
        flush(prev);
      }
    } else {
      flush(prev);
    }
    prev = i;
  }
  flush(prev);
  return ranges;
}

/**
 * Return a new palette with each active range rotated by `step` entries
 * (wrapping within the range). The base palette is left unmodified.
 */
export function rotatePalette(base: Map<number, RGB>, ranges: CycleRange[], step: number): Map<number, RGB> {
  if (ranges.length === 0 || step === 0) return base;
  const out = new Map(base);
  for (const r of ranges) {
    const len = r.end - r.start + 1;
    if (len < 2) continue;
    const colors: RGB[] = [];
    for (let i = r.start; i <= r.end; i++) {
      const c = base.get(i);
      if (!c) {
        colors.length = 0;
        break;
      }
      colors.push(c);
    }
    if (colors.length !== len) continue;
    const s = ((step % len) + len) % len;
    for (let i = 0; i < len; i++) out.set(r.start + i, colors[(i + s) % len]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Colour editing
//
// Sprite-sheet palettes are VGA DAC chunks `[start, count, r,g,b × count]`
// with 6-bit components (0–63), ended by 0xFFFF (see sprite.ts decodePalette,
// which expands them to 0–255 as floor(v·255/63)). The game uploads them to the
// DAC when the sheet is opened, so changing a colour here changes it wherever
// that palette index shows on screen while the sheet is loaded: its sprites,
// and the room's walls and floors (polygon gradients are raw palette indices).
// ---------------------------------------------------------------------------

/** 0–255 → the nearest VGA 6-bit level (0–63). */
export function to6bit(v: number): number {
  return Math.max(0, Math.min(63, Math.round((v * 63) / 255)));
}

/** 6-bit level → 0–255, the same way decodePalette expands it. */
export function from6bit(v: number): number {
  return Math.floor(((v & 0x3f) * 255) / 63);
}

/** The colour the VGA card can actually show (snapped to 6 bits per channel). */
export function snapToVga(c: RGB): RGB {
  return [from6bit(to6bit(c[0])), from6bit(to6bit(c[1])), from6bit(to6bit(c[2]))];
}

/**
 * Patch colours into a raw palette-chunk region (`SpriteFile.paletteBytes`).
 * Returns a copy of the same length: only the 3 bytes of each edited index are
 * rewritten (every chunk that defines it), so the rest of the file stays
 * byte-identical. Indices the palette doesn't define are ignored (adding one
 * would need a new chunk and changes the file layout); see `definedIndices`.
 */
export function setPaletteColors(paletteBytes: Uint8Array, edits: Map<number, RGB>): Uint8Array {
  const out = paletteBytes.slice();
  if (edits.size === 0) return out;
  let pos = 0;
  while (pos + 1 < out.length) {
    const start = out[pos];
    const count = out[pos + 1];
    pos += 2;
    if (start === 0xff && count === 0xff) break;
    for (let i = 0; i < count && pos + 2 < out.length; i++, pos += 3) {
      const c = edits.get(start + i);
      if (!c) continue;
      out[pos] = to6bit(c[0]);
      out[pos + 1] = to6bit(c[1]);
      out[pos + 2] = to6bit(c[2]);
    }
  }
  return out;
}

/** The palette with edits laid over it (only indices it defines). */
export function applyPaletteEdits(palette: Map<number, RGB>, edits: Map<number, RGB> | null | undefined): Map<number, RGB> {
  if (!edits || edits.size === 0) return palette;
  const m = new Map(palette);
  for (const [k, v] of edits) if (m.has(k)) m.set(k, snapToVga(v));
  return m;
}

/**
 * Rebuild a decompressed sprite file with its palette recoloured. The palette
 * region keeps its size, so the sprite offsets and bodies are untouched.
 */
export function recolorSpriteData(data: Uint8Array, palEnd: number, edits: Map<number, RGB>): Uint8Array {
  const out = data.slice();
  out.set(setPaletteColors(data.subarray(2, palEnd), edits), 2);
  return out;
}

function rgbToHsl([r, g, b]: RGB): [number, number, number] {
  const R = r / 255;
  const G = g / 255;
  const B = b / 255;
  const max = Math.max(R, G, B);
  const min = Math.min(R, G, B);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = max === R ? (G - B) / d + (G < B ? 6 : 0) : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  h *= 60;
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/**
 * Shift a colour: hue by `hue` degrees, saturation and lightness by factors
 * (1 = unchanged; above 1 moves toward full saturation / white, below toward
 * grey / black), so a group of colours keeps its shading when recoloured.
 */
export function adjustColor(c: RGB, hue: number, sat: number, light: number): RGB {
  const [h, s, l] = rgbToHsl(c);
  const s2 = sat <= 1 ? s * sat : s + (1 - s) * (sat - 1);
  const l2 = light <= 1 ? l * light : l + (1 - l) * (light - 1);
  return hslToRgb((((h + hue) % 360) + 360) % 360, Math.max(0, Math.min(1, s2)), Math.max(0, Math.min(1, l2)));
}

/** "#rrggbb" for a colour. */
export function rgbHex(c: RGB): string {
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** A "#rrggbb" string → colour, or null. */
export function parseHex(s: string): RGB | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/**
 * Which palette indices a sprite draws with (transparent pixels left out):
 * a 4-bit sprite uses `offset + 1..15` (nibble 0 is see-through), where
 * `offset` is a SAL placement's palette byte if non-zero, else the sprite's
 * own; an 8-bit one uses its pixel values except 0.
 */
export function spriteColorIndices(sp: { depth?: number; paletteOffset: number; pixels: Uint8Array }, palOverride = 0): Set<number> {
  const out = new Set<number>();
  if (sp.depth === 8) {
    for (const v of sp.pixels) if (v) out.add(v);
    return out;
  }
  const base = sp.paletteOffset;
  const off = palOverride || base;
  for (const v of sp.pixels) {
    const nib = (v - base) & 0xff;
    if (nib !== 0 && nib < 16) out.add((off + nib) & 0xff);
  }
  return out;
}
