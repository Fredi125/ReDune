/**
 * The sky palettes the game uses for the views from outside, the palace
 * balcony and a sietch's garden. Source: DNCDPRG.EXE CD v3.7.
 *
 * set_sky_palette (@0x388D) → get_sky_palette_id_from_game_time_in_bl (@0x395C):
 *   al = low byte of the game time word (bits 0-3 hour 0..15, bits 4-6 day & 7)
 *   bl = table[hour] + 4 * (day & 7)          ; table at DS:0x2280
 * open_sky_or_skydn_palette_al_sub_bl (@0x3971) opens resource 0x28 + DS:0x22E3
 * and takes sub-resource bl; its colours start at +6:
 *   DS:0x22E3 = 1: SKYDN.HSQ (0x29), the views from outside and the balcony.
 *     loc_039B9 writes 0x1C5 bytes to DAC index 73 (colours 73..223) and
 *     0x30 bytes to index 240 (colours 240..255).
 *   DS:0x22E3 = 0: SKY.HSQ (0x28), the garden (loc_039EC @0x3A18). 0xF0 bytes
 *     to index 128 (colours 128..207) and 0x30 to index 240. Its entries are
 *     291 bytes, so colour 255 comes from the next entry's first bytes, as the
 *     game reads it.
 * The room's own sheet palette, opened afterwards by draw_SAL, goes on top.
 *
 * draw_sky (@0x38B4) draws the sky itself before those rooms: SKY.HSQ's
 * sprites 0..3 in rows 20 pixels apart, each tiled every 40 pixels across.
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "./sprite";

export const SKY_HOUR_TABLE = [8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 10, 10, 11, 11, 11];

export function skyPaletteId(hour: number, day: number): number {
  return SKY_HOUR_TABLE[hour & 15] + 4 * (day & 7);
}

/** Which file colours the sky. */
export type SkyFile = "SKYDN.HSQ" | "SKY.HSQ";

/** Where each file's colours go in the DAC: [first colour, how many]. */
export const SKY_RUNS: Record<SkyFile, readonly (readonly [number, number])[]> = {
  "SKYDN.HSQ": [
    [73, 0x1c5 / 3],
    [240, 0x30 / 3],
  ],
  "SKY.HSQ": [
    [128, 0xf0 / 3],
    [240, 0x30 / 3],
  ],
};

const vga = (v: number) => Math.floor(((v & 0x3f) * 255) / 63);

/** The sky palette `id` of SKYDN.HSQ (or SKY.HSQ) as colour index → RGB (null if it isn't there). */
export function skyPalette(sf: SpriteFile, id: number, file: SkyFile = "SKYDN.HSQ"): Map<number, RGB> | null {
  const d = sf.data;
  const base = sf.palEnd;
  if (id < 0 || id >= sf.count) return null;
  const off = base + (d[base + 2 * id] | (d[base + 2 * id + 1] << 8));
  const runs = SKY_RUNS[file];
  let p = off + 6;
  const first = runs[0][1] * 3;
  if (p + first > d.length) return null;
  const out = new Map<number, RGB>();
  for (const [start, n] of runs)
    for (let i = 0; i < n && p + 3 <= d.length; i++, p += 3) out.set(start + i, [vga(d[p]), vga(d[p + 1]), vga(d[p + 2])]);
  return out;
}

/**
 * loc_039EC @0x39EC: the rooms drawn over the sky (draw_sky), by DS:4 =
 * kind << 8 | room. 0x2005 is the palace balcony (DS:0x22E3 = 1, SKYDN.HSQ's
 * colours), 0x1005 a sietch's garden (layout 0x10's room 5, DS:0x22E3 = 0,
 * SKY.HSQ's). Rooms 1 (the views from outside) take SKYDN.HSQ's too, but
 * draw their own picture.
 */
export function roomSky(kind: number, room: number): SkyFile | null {
  const w = ((kind & 0xff) << 8) | (room & 0xff);
  return w === 0x2005 ? "SKYDN.HSQ" : w === 0x1005 ? "SKY.HSQ" : null;
}

/**
 * The same by SAL section byte, for HD pictures (named by section): only those
 * two rooms use PALACE 0x4B and SIET 0xDE.
 */
export function sectionSky(sal: string, sectionByte: number): SkyFile | null {
  const s = sal.toUpperCase().replace(/\.SAL$/, "");
  return s === "PALACE" && sectionByte === 0x4b ? "SKYDN.HSQ" : s === "SIET" && sectionByte === 0xde ? "SKY.HSQ" : null;
}

export const SKY_H = 78;

/** draw_sky @0x38B4: the sky behind those rooms, 320 × 78 (SKY.HSQ sprites 0..3, rows 0/20/40/60, every 40 px). */
export function skyTiles(sky: SpriteFile): Sprite | null {
  const px = new Uint8Array(320 * SKY_H);
  for (let r = 0; r < 4; r++) {
    let s: Sprite;
    try {
      s = decodeSprite(sky.data, r);
    } catch {
      return null;
    }
    if (!s.width || !s.height) return null;
    for (let x0 = 0; x0 < 320; x0 += 40)
      for (let y = 0; y < s.height && r * 20 + y < SKY_H; y++)
        for (let x = 0; x < s.width && x0 + x < 320; x++) px[(r * 20 + y) * 320 + x0 + x] = s.pixels[y * s.width + x];
  }
  return { width: 320, height: SKY_H, paletteOffset: 0, compressed: false, pixels: px, depth: 8 };
}
