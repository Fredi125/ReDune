/**
 * The sky palettes the game uses for the views from outside (and the palace
 * balcony). Source: DNCDPRG.EXE CD v3.7.
 *
 * set_sky_palette (@0x388D) → get_sky_palette_id_from_game_time_in_bl (@0x395C):
 *   al = low byte of the game time word (bits 0-3 hour 0..15, bits 4-6 day & 7)
 *   bl = table[hour] + 4 * (day & 7)          ; table at DS:0x2280
 * open_sky_or_skydn_palette_al_sub_bl (@0x3971) opens SKYDN.HSQ (resource
 * 0x29) for outside views and takes sub-resource bl; its colours start at +6.
 * loc_039B9 then writes 0x1C5 bytes to DAC index 73 (colours 73..223) and
 * 0x30 bytes to index 240 (colours 240..255). The room's own sheet palette,
 * opened afterwards by draw_SAL, goes on top.
 */
import type { RGB, SpriteFile } from "./sprite";

export const SKY_HOUR_TABLE = [8, 8, 9, 9, 9, 9, 9, 9, 9, 9, 9, 10, 10, 11, 11, 11];

export function skyPaletteId(hour: number, day: number): number {
  return SKY_HOUR_TABLE[hour & 15] + 4 * (day & 7);
}

const vga = (v: number) => Math.floor(((v & 0x3f) * 255) / 63);

/** The sky palette `id` of SKYDN.HSQ as colour index → RGB (null if it isn't there). */
export function skyPalette(sf: SpriteFile, id: number): Map<number, RGB> | null {
  const d = sf.data;
  const base = sf.palEnd;
  if (id < 0 || id >= sf.count) return null;
  const off = base + (d[base + 2 * id] | (d[base + 2 * id + 1] << 8));
  const runs: [number, number][] = [
    [73, 0x1c5 / 3],
    [240, 0x30 / 3],
  ];
  let p = off + 6;
  if (p + 0x1c5 + 0x30 > d.length) return null;
  const out = new Map<number, RGB>();
  for (const [start, n] of runs)
    for (let i = 0; i < n; i++, p += 3) out.set(start + i, [vga(d[p]), vga(d[p + 1]), vga(d[p + 2])]);
  return out;
}
