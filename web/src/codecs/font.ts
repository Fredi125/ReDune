/**
 * ReDune codecs — DNCHAR.BIN font decoder.
 * Port of the font logic in tools/bin_decoder.py.
 *
 * DNCHAR.BIN (2304 bytes, uncompressed):
 *   bytes 0..255   : per-character display width table
 *   bytes 256..    : 9 bytes per character = 9 rows of 8 pixels (MSB = leftmost)
 *   Height is always 9; 227 complete glyphs.
 */

export interface Glyph {
  width: number;
  rows: number[]; // 9 bytes, MSB = leftmost pixel
}

export const FONT_HEIGHT = 9;

export function decodeDnchar(data: Uint8Array): Glyph[] {
  const glyphs: Glyph[] = [];
  for (let i = 0; i < 256; i++) {
    const width = data[i] ?? 0;
    const base = 256 + i * FONT_HEIGHT;
    const rows = base + FONT_HEIGHT <= data.length ? Array.from(data.subarray(base, base + FONT_HEIGHT)) : new Array(FONT_HEIGHT).fill(0);
    glyphs.push({ width, rows });
  }
  return glyphs;
}

/** Pixel test: is (x,y) set in this glyph? x in 0..7 (MSB left), y in 0..8. */
export function glyphPixel(g: Glyph, x: number, y: number): boolean {
  if (y < 0 || y >= FONT_HEIGHT || x < 0 || x > 7) return false;
  return (g.rows[y] & (0x80 >> x)) !== 0;
}

/** Set/clear a glyph pixel in place. */
export function setGlyphPixel(g: Glyph, x: number, y: number, on: boolean): void {
  if (y < 0 || y >= FONT_HEIGHT || x < 0 || x > 7) return;
  if (on) g.rows[y] |= 0x80 >> x;
  else g.rows[y] &= ~(0x80 >> x) & 0xff;
}

/**
 * Encode glyphs back to a DNCHAR.BIN. Pass the `original` buffer to preserve its
 * exact length and any trailing partial-glyph bytes the decoder doesn't model —
 * only the width table and *complete* glyphs are overwritten, so an unedited
 * round-trip is byte-identical. Without `original`, writes a full 256-glyph file.
 */
export function encodeDnchar(glyphs: Glyph[], original?: Uint8Array): Uint8Array {
  const out = original ? original.slice() : new Uint8Array(256 + 256 * FONT_HEIGHT);
  for (let i = 0; i < 256; i++) {
    const g = glyphs[i];
    if (!g) continue;
    if (i < out.length) out[i] = g.width & 0xff;
    const base = 256 + i * FONT_HEIGHT;
    if (base + FONT_HEIGHT <= out.length) {
      for (let y = 0; y < FONT_HEIGHT; y++) out[base + y] = (g.rows[y] ?? 0) & 0xff;
    }
  }
  return out;
}

/**
 * DNCHAR.BIN as the game reads it: two fonts of 128 characters each,
 * indexed by the game's own character codes (text bytes below 0x80):
 *
 *   0..127      widths of the tall font (9 rows, dialogue and titles)
 *   128..255    widths of the small font (7 rows, the menu and the day)
 *   256..1407   the tall glyphs, 9 bytes each (MSB = leftmost)
 *   1408..2303  the small glyphs, 7 bytes each
 *
 * (The Font tab's `decodeDnchar` reads the file as one 256-glyph font; the
 * small font was checked pixel for pixel against an in-game frame: "SEE
 * DUNE MAP", "Mixer Panel", "DUKE LETO ATREIDES" in the throne room.)
 */
export interface GameFont {
  height: number;
  widths: number[];
  /** `height` bytes per character */
  rows: Uint8Array[];
}

export function dncharFonts(data: Uint8Array): { tall: GameFont; small: GameFont } {
  const font = (wAt: number, gAt: number, h: number): GameFont => ({
    height: h,
    widths: Array.from({ length: 128 }, (_, i) => data[wAt + i] ?? 0),
    rows: Array.from({ length: 128 }, (_, i) => {
      const o = gAt + i * h;
      return o + h <= data.length ? data.slice(o, o + h) : new Uint8Array(h);
    }),
  });
  return { tall: font(0, 256, 9), small: font(128, 256 + 128 * 9, 7) };
}

/** The game's character codes of a string (bytes below 0x80; 0xFF and other control bytes end it). */
export function gameCodes(s: string | Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = typeof s === "string" ? s.charCodeAt(i) : s[i];
    if (c >= 0x80) {
      if (typeof s === "string" && c < 0x100) continue;
      break;
    }
    out.push(c);
  }
  return out;
}

export function textWidth(f: GameFont, codes: number[]): number {
  let w = 0;
  for (const c of codes) w += f.widths[c & 0x7f] ?? 0;
  return w;
}

/**
 * Draw text at (x, y): `put(x, y, on)` for every pixel of each character's
 * cell (its width × the font's height; `on` = ink). Returns the x after it.
 */
export function drawGameText(f: GameFont, codes: number[], x: number, y: number, put: (x: number, y: number, on: boolean) => void): number {
  for (const c of codes) {
    const w = f.widths[c & 0x7f] ?? 0;
    const rows = f.rows[c & 0x7f];
    for (let r = 0; r < f.height; r++)
      for (let k = 0; k < w; k++) put(x + k, y + r, k < 8 && !!(rows[r] & (0x80 >> k)));
    x += w;
  }
  return x;
}
