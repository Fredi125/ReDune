/**
 * The vehicles the game shows in its views from outside (the pictures and
 * where they go: game/hdVehicles.ts).
 *
 * - Parked ornithopters (loc_03A24 @0x3A24): in a place's first room, one per
 *   ornithopter its troops don't use (DS:0x46FF, from loc_07F27).
 * - The spice harvester (loc_04E12 @0x4E12 → loc_04D06 @0x4D06): in the
 *   desert on the longitude and row of the place you left (DS:0x1150), k
 *   steps away (DS:7), while k ≤ its harvesters (+0x14); working (a dust
 *   plume, VOC 5) while k ≤ the troops there mining with one (+3 = 0, a
 *   harvester in +0x19's bit 7: loc_04E04).
 */
import type { GameMemory } from "./memory";
import { currentRecord, freeEquipment } from "./travel";
import { place } from "./world";
import type { DesertView } from "./desert";

/** The ornithopters parked outside, in the first room of a place (null: none shown). */
export function parkedOrnithopters(mem: GameMemory): { count: number; sietch: boolean } | null {
  const p = place(mem);
  if (!p.inside || p.room !== 1) return null;
  const count = freeEquipment(mem, currentRecord(mem))[1];
  return count > 0 ? { count, sietch: p.kind < 0x20 } : null;
}

/** loc_04E04 over the place's troops: those mining spice (+3 = 0) with a harvester (+0x19 bit 7). */
export function miningWithHarvester(mem: GameMemory, di: number): number {
  let n = 0;
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < 68; guard++) {
    const si = 0x8aa + 27 * (id - 1);
    if (!mem.has(si, 27)) break;
    if (mem.u8(si + 3) === 0 && mem.u8(si + 0x19) & 0x80) n++;
    id = mem.u8(si + 1);
  }
  return n;
}

/** The harvester in a desert view, k steps from the place (null: none). `sameRow`: the original's check that you're on the place's row. */
export function harvesterShown(mem: GameMemory, view: DesertView, sameRow = true): { k: number; working: boolean } | null {
  if (!view.place || view.distance === null) return null;
  const di = view.place.ds;
  if (mem.u16(4) !== mem.u16(di + 2)) return null;
  if (sameRow && (mem.u16(6) & 0xff) !== mem.u8(di + 4)) return null;
  const k = view.distance;
  const harvesters = mem.u8(di + 0x14);
  if (!harvesters || k > harvesters) return null;
  return { k, working: k <= miningWithHarvester(mem, di) };
}
