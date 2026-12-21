/**
 * The troops on the map screen (loc_06715, called by ui_main_view_map_interface
 * @0x5ABC after the map is drawn), CD v3.7: an animated ONMAP figure for
 * every troop at a place in view (DS:0xA5C0's list, the troops chained
 * from the place's +9) and every troop on the move (+3 & 0x40, drawn
 * where it is, +6 / +8). The game keeps them in its particle list
 * (DS:0x3CBE, 17 bytes each) and steps their animations from the map's
 * frame task (loc_06B34, every 15 ticks; the figures every fourth run).
 *
 * Which figure (loc_06770): none for a troop with +0x10 & 0x10; a Fremen
 * troop not working for you yet (+3 & 0x80) only a mark (ONMAP 0x60) at a
 * place you've visited; one on the move walks towards where it's going
 * (loc_06827: its kind, spice / army / ecology / the rest, and the way,
 * north / east / south / west, DS:0x18BF); one resting (+3 & 0x30) stands
 * (DS:0x16B6, or a parked harvester / ornithopter for a spice troop that has
 * them, +0x19 bits 0x80 / 0x40); one at work works (DS:0x179C: miners
 * dig, harvesters and ornithopters move, an attack sways by where it
 * stands). A troop at a place stands at its slot (+2 − 1, the other set
 * when the place's +0x0A & 2) round the place's marker (DS:0x1672).
 *
 * The animations are the game's tables (3 bytes a frame: ONMAP sprite,
 * then a step x, y applied as the frame shows; a 0 sprite ends the list),
 * transcribed from its data segment.
 */
import type { GameMemory } from "./memory";
import type { LocationRec } from "./world";
import { TROOP_BASE, TROOP_SIZE } from "./troops";
import type { WorldMap } from "./travel";
import { mapScreenPos, type MapView } from "./globe";
import { random, type GameRandom } from "./random";

export type Frame = readonly [sprite: number, dx: number, dy: number];

/** The animations by their address in the data segment. */
export const ANIMS: Readonly<Record<number, readonly Frame[]>> = {
  0x16a2: [[0x00, 0, 0]],
  0x16a6: [[0x1a, 0, 0]],
  0x16aa: [[0x01, 0, 0]],
  0x16ae: [[0x02, 0, 0]],
  0x16b2: [[0x4f, 0, 0]],
  0x16d6: [[0x13, 0, 0], [0x14, 0, 0], [0x15, 0, 0], [0x16, 0, 0]],
  0x16e3: [[0x17, 0, 0], [0x18, 0, 0], [0x19, 0, 0], [0x1a, 0, 0]],
  0x16f0: [[0x00, 0, 0]],
  0x16f4: [[0x2b, 0, 0], [0x2c, 0, 0], [0x2d, 0, 0], [0x2e, 0, 0], [0x2f, 0, 0], [0x30, 0, 0], [0x31, 0, 0], [0x32, 0, 0], [0x33, 0, 0], [0x34, 0, 0], [0x35, 0, 0], [0x36, 0, 0]],
  0x1719: [[0x31, 0, 0], [0x31, 0, 0], [0x30, 0, 0], [0x31, 0, 0], [0x31, 0, 0], [0x31, 0, 0], [0x30, 0, 0], [0x30, 0, 0]],
  0x1732: [[0x1b, 0, 0], [0x1b, 0, -1], [0x1b, 0, 1]],
  0x173c: [[0x27, 0, 0], [0x27, -1, -1], [0x27, 1, 1]],
  0x1746: [[0x1f, 0, 0], [0x1f, -1, -1], [0x1f, 1, 1]],
  0x1750: [[0x23, 0, 0], [0x23, 0, -1], [0x23, 0, 1]],
  0x175a: [[0x47, 0, 0], [0x48, 0, 0], [0x49, 0, 0], [0x4a, 0, 0]],
  0x1767: [[0x4b, 0, 0], [0x4c, 0, 0], [0x4d, 0, 0], [0x4e, 0, 0]],
  0x1774: [[0x50, 0, 0], [0x50, 0, -1], [0x50, 0, 1]],
  0x177e: [[0x5c, 0, 0], [0x5c, -1, -1], [0x5c, 1, 1]],
  0x1788: [[0x54, 0, 0], [0x54, -1, -1], [0x54, 1, 1]],
  0x1792: [[0x58, 0, 0], [0x58, 0, -1], [0x58, 0, 1]],
  0x17bc: [[0x64, 0, 0], [0x65, 0, 0], [0x66, 0, 0], [0x67, 0, 0]],
  0x17c9: [
    [0x69, 0, 0], [0x68, 0, 0], [0x69, 0, 0], [0x6a, 0, 0], [0x69, 0, 0], [0x68, 0, 0], [0x69, 0, 0], [0x6a, 0, 0], [0x69, 0, 1], [0x68, 0, 1],
    [0x69, 0, 0], [0x6a, 0, 0], [0x69, 0, 0], [0x68, -1, -1], [0x69, 0, 0], [0x6a, 0, 0], [0x69, 0, 0], [0x68, 1, 0], [0x69, 0, 0], [0x6a, 0, -1],
  ],
  0x1806: [[0x6c, 0, 0], [0x6d, 0, 0], [0x6e, 0, 0], [0x6f, 0, 0]],
  0x1813: [[0x63, 0, 0]],
  0x1817: [[0x68, 0, 0]],
  0x181b: [[0x6b, 0, 0]],
  0x181f: [[0x60, 0, 0]],
  0x1823: [[0x03, 0, 0], [0x04, 0, 0], [0x05, 0, 0], [0x06, 0, 0]],
  0x1830: [[0x1b, 0, 0], [0x1c, 0, 0], [0x1d, 0, 0], [0x1e, 0, 0]],
  0x183d: [[0x37, 0, 0], [0x38, 0, 0], [0x39, 0, 0], [0x3a, 0, 0]],
  0x184a: [[0x07, 0, 0], [0x08, 0, 0], [0x09, 0, 0], [0x0a, 0, 0]],
  0x1857: [[0x1f, 0, 0], [0x20, 0, 0], [0x21, 0, 0], [0x22, 0, 0]],
  0x1864: [[0x3b, 0, 0], [0x3c, 0, 0], [0x3d, 0, 0], [0x3e, 0, 0]],
  0x1871: [[0x0b, 0, 0], [0x0c, 0, 0], [0x0d, 0, 0], [0x0e, 0, 0]],
  0x187e: [[0x23, 0, 0], [0x24, 0, 0], [0x25, 0, 0], [0x26, 0, 0]],
  0x188b: [[0x3f, 0, 0], [0x40, 0, 0], [0x41, 0, 0], [0x42, 0, 0]],
  0x1898: [[0x0f, 0, 0], [0x10, 0, 0], [0x11, 0, 0], [0x12, 0, 0]],
  0x18a5: [[0x27, 0, 0], [0x28, 0, 0], [0x29, 0, 0], [0x2a, 0, 0]],
  0x18b2: [[0x43, 0, 0], [0x44, 0, 0], [0x45, 0, 0], [0x46, 0, 0]],
};

/** DS:0x16B6: resting, by job (+3 & 0x0F). */
const RESTING = [0x16a2, 0x16a6, 0x16a2, 0x16a2, 0x16aa, 0x16aa, 0x16aa, 0x16aa, 0x16ae, 0x16ae, 0x16ae, 0x16ae, 0x16b2, 0x16b2, 0x16b2, 0x16b2];
/** DS:0x179C: at work, by job. */
const WORKING = [0x16d6, 0x16e3, 0x16f0, 0x16d6, 0x16f4, 0x1719, 0x1732, 0x1719, 0x175a, 0x1767, 0x1767, 0x1767, 0x16b2, 0x1774, 0x16b2, 0x16b2];
/** DS:0x18BF: on the move, by kind (job / 4) × 4 + way (0 north, 1 east, 2 south, 3 west). */
const MOVING = [0x1823, 0x184a, 0x1871, 0x1898, 0x1830, 0x1857, 0x187e, 0x18a5, 0x183d, 0x1864, 0x188b, 0x18b2, 0x1830, 0x1857, 0x187e, 0x18a5];
/** DS:0x1672: where a troop stands round its place's marker, by slot (x, y). */
export const SLOTS: readonly (readonly [number, number])[] = [
  [0, 13], [22, 13], [-22, 13], [22, 0], [-22, 0], [22, -14], [-22, -14], [0, -14],
  [-6, -8], [0, -8], [-12, -8], [6, -8], [-18, -8], [-9, -10], [3, -10], [-15, -10],
];

const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

/** loc_06770 (with loc_06827 for one on the move): the troop's animation, or null for none. */
export function troopAnim(mem: GameMemory, t: number): number | null {
  const flags = mem.u8(t + 0x10);
  if (flags & 0x10) return null;
  const occ = mem.u8(t + 3);
  const loc = mem.u16(t + 4);
  if (!(flags & 0x80) && occ & 0x80) return mem.has(loc, 0x1c) && mem.u8(loc + 0x0a) & 0x10 ? 0x181f : null;
  if (occ & 0x40) return MOVING[((occ & 0x0f) >> 2) * 4 + wayOf(mem, t)];
  const job = occ & 0x0f;
  const equipment = mem.u8(t + 0x19) & 0xc0;
  if (occ & 0x30) {
    if (job === 0 && equipment) return equipment === 0x80 ? 0x1813 : equipment === 0x40 ? 0x1817 : 0x181b;
    return RESTING[job];
  }
  if (job === 0 && equipment) return equipment === 0x80 ? 0x17bc : equipment === 0x40 ? 0x17c9 : 0x1806;
  const a = WORKING[job];
  if (a !== 0x1774 && a !== 0x1732) return a;
  if (a === 0x1732 && mem.has(loc, 0x1c) && mem.u8(loc + 0x0a) & 2) return 0x16aa;
  // loc_067ED: by its slot
  const s = (mem.u8(t + 2) - 1) & 7;
  return a + (s < 3 ? 0 : s === 3 ? 0x0a : s === 4 ? 0x14 : 0x1e);
}

/** loc_06827: which way a troop on the move goes, the bigger of the longitude (its high byte) and latitude gaps. */
function wayOf(mem: GameMemory, t: number): number {
  const to = mem.u16(t + 4);
  const dLon = s8((u16(mem.u16(to + 2) - mem.u16(t + 6)) >> 8) & 0xff);
  const dLat = s16(mem.u16(to + 4) - mem.u16(t + 8));
  let way = 2;
  let d = dLat;
  if (Math.abs(dLon) >= Math.abs(dLat)) {
    way = 1;
    d = dLon;
  }
  return d < 0 ? way ^ 2 : way;
}
const u16 = (v: number) => v & 0xffff;

/** A figure to put on the map: its animation, where its centre goes, and the frame its animation starts from. */
export interface TroopMarker {
  /** the troop's record */
  troop: number;
  anim: number;
  frames: readonly Frame[];
  x: number;
  y: number;
  /** loc_0C5CF: animated ones start at a random frame (loc_0E3DF) */
  start: number;
}

/** Ours: a map screen other than the game's (signed positions, no 16-bit wrap). */
export interface MapProjection {
  pos(lon: number, lat: number): { x: number; y: number };
  near(x: number, y: number): boolean;
}

/** A place on the map screen and where its marker is (DS:0xA5C0). */
export interface PlaceSpot {
  place: LocationRec;
  x: number;
  y: number;
}

/**
 * loc_06715: the figures for the troops at `places` (the places in view, in
 * the list's order) and every troop on the move whose spot is near the view
 * (−16 < x < 328, −16 < y < 160).
 */
export function troopMarkers(
  mem: GameMemory,
  map: WorldMap,
  view: MapView,
  places: PlaceSpot[],
  rng: GameRandom = random,
  /** ours: another projection (game/mapWide.ts): where a position goes, and the area round the view a walking troop is put up in */
  proj?: MapProjection,
): TroopMarker[] {
  const out: TroopMarker[] = [];
  const add = (t: number, x: number, y: number) => {
    const anim = troopAnim(mem, t);
    if (anim === null) return;
    const frames = ANIMS[anim];
    if (!frames) return;
    out.push({ troop: t, anim, frames, x, y, start: frames.length > 1 ? rng.upTo(frames.length - 1) : 0 });
  };
  const moving = (t: number) => {
    if (proj) {
      const p = proj.pos(mem.u16(t + 6), mem.u16(t + 8));
      if (proj.near(p.x, p.y)) add(t, p.x, p.y);
      return;
    }
    const p = mapScreenPos(map, view, mem.u16(t + 6), mem.u16(t + 8));
    const x = s16(p.x);
    const y = s16(p.y);
    if (x > -16 && y > -16 && x < 0x148 && y < 0xa0) add(t, x, y);
  };
  for (const p of places) {
    let id = mem.u8(p.place.ds + 9);
    for (let guard = 0; id && guard < 68; guard++) {
      const t = TROOP_BASE + TROOP_SIZE * (id - 1);
      if (!mem.has(t, TROOP_SIZE)) break;
      // loc_0686E
      if (mem.u8(t + 3) & 0x40) moving(t);
      else {
        let slot = mem.u8(t + 2) - 1;
        if (mem.u8(p.place.ds + 0x0a) & 2) slot ^= 8;
        const [dx, dy] = SLOTS[slot & 0x0f];
        add(t, p.x + dx, (proj ? p.y : p.y & 0xff) + dy);
      }
      id = mem.u8(t + 1);
    }
  }
  // then every troop on the move (DS:0x8AA…0xFBB)
  for (let t = TROOP_BASE; t < 0xfbb; t += TROOP_SIZE) if (!(mem.u8(t + 0x10) & 0x10) && mem.u8(t + 3) & 0x40) moving(t);
  return out;
}

/** The map's frame task (loc_06B34) runs every 15 ticks; the figures step on every fourth run. */
export const MAP_TASK_TICKS = 15;
export const FIGURE_RUNS = 4;
