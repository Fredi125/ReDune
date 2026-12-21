/**
 * The moving sietch: the original game's one spare location record hosts a
 * profile's new places (WORLD/PLACES.JSON), one at a time.
 *
 * Location 69, Celimyn-Tuek (DS:0x870), is a complete sietch the game never
 * finds (stage gate 0xFF, in no chapter's list, no code names it: see
 * test/hiddenPlaces.test.ts). The original's table can't grow (DS:0x8A8 ends
 * it, the troops follow at DS:0x8AA), so this record is the only room for
 * new places there. The Game tab's live link moves it: it writes a new
 * place's record (name, position, cell, look, spice field, equipment) and
 * marks its map cell, and keeps the place it moves away from in the browser
 * until it comes back (`SpareStash`).
 *
 * What the game needs to see a place at its new spot:
 *  - the record: +0/+1 the name (draw_location_name @0x62A6: COMMAND string
 *    +0 then, after "-", string +1 + 0x0C, so only the game's own
 *    first × second names: 12 × 9 sietch pairs), +2/+4 the position snapped
 *    to its cell (loc_0B5C5), +6 the cell (map_func @0xB58B: the offset in
 *    the map's segment), +8 a sietch look (< 0x20), +0x10 the spice field
 *    under it in MAP2 and +0x11 that field's cells / 16 (both set at
 *    start-up @0x0192 for every location);
 *  - bit 0x40 on the cell (set at start-up @0x01A1 only, never from a save:
 *    restore_from_save_memory @0xB473 keeps the bits outside 0x30): landing
 *    and walking in (loc_04002 @0x400C), spotting from the air (loc_04101
 *    @0x4118) and the outside views (loc_04E12 @0x4E29) look for it first,
 *    then for the record whose +6 is the cell (loc_0409A).
 *
 * The record can't move while something holds it there (`slotPins`): you're
 * in it (DS:6, DS:0x114E) or based at it (DS:0x1150, unless flying), you're
 * flying to it (DS:0x11C5), a troop is there or on its way (+4), a character
 * is there, a battle (+0x0A bit 2), or the game's box for it is open
 * (DS:0x46F8). So a troop stationed at a new place keeps the record there,
 * and from a new place you fly to a real one before another new place can
 * come.
 */
import { LOCATION_FIRST_NAMES, LOCATION_SECOND_NAMES, locationName } from "../codecs/constants";
import type { GameMemory } from "./memory";
import type { PackPlace } from "./places";
import { placeFolder } from "./places";
import { currentRecord, type WorldMap } from "./travel";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { CHARACTER_COUNT, CHARACTER_SIZE, CHARACTERS, characterName, LOCATION_BASE, LOCATION_SIZE, locations } from "./world";

/** Celimyn-Tuek, the record nobody finds. */
export const SLOT = 69;
export const SLOT_DS = LOCATION_BASE + LOCATION_SIZE * SLOT;
/** The map's far pointer (offset, segment): its equator row, set at start-up @0x0111. */
export const MAP_POINTER_DS = 0xdcfe;
/** Where the equator row is in MAP.HSQ (the pointer's offset minus this = where the map starts in its segment). */
export const MAP_EQUATOR = 0x62fc;
/** The game's box on its map screen: the place it shows (loc_05FB0). */
export const BOX_PLACE_DS = 0x46f8;

/** Celimyn-Tuek's record as the game starts it (the same in every sample save: nothing ever changes it). */
export const HOME_RECORD = Uint8Array.from([
  0x0c, 0x05, 0xf6, 0x41, 0x27, 0x00, 0x68, 0x9c, 0x03, 0x00, 0x80, 0xff, 0, 0, 0, 0, 0x35, 0x26, 0x8c, 0, 0x01, 0x01, 0x03, 0, 0, 0, 0, 0,
]);
export const HOME_KEY = "home";

const EQUIPMENT = ["harvesters", "ornithopters", "knives", "guns", "weirdingModules", "atomics", "bulbs"] as const;
const s16 = (v: number) => (v << 16) >> 16;

/** A place the spare record can hold. */
export interface SlotPlace {
  /** the stash's key: "home" for Celimyn-Tuek, else the place's picture folder */
  key: string;
  /** its name in the pack (the Play tab's) */
  name: string;
  /** the name the original shows: its record's first × second name */
  gameName: string;
  region: number;
  subregion: number;
  /** position snapped to its cell, and the cell (an index into MAP.HSQ) */
  lon: number;
  lat: number;
  cell: number;
  /** found only by walking onto it on foot: never spotted from the air */
  onFoot: boolean;
  /** the record the first time it's hosted */
  initial: Uint8Array;
  /** changes a kept record as it comes back (Celimyn-Tuek as the old testing station: station.ts) */
  adapt?: (rec: Uint8Array) => Uint8Array;
}

/** How far apart two positions are, in map cells (rows; columns at their mean latitude). */
export function cellDistance(map: WorldMap, a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const dy = s16(a.lat) - s16(b.lat);
  const len = map.rowLength(Math.round((s16(a.lat) + s16(b.lat)) / 2));
  const dx = (s16((a.lon - b.lon) & 0xffff) * len) / 0x10000;
  return Math.hypot(dx, dy);
}

/** "Region-Sub" (or "Region Sub") as the game's two name parts, if both are the game's own. */
export function parseGameName(text: string): { region: number; subregion: number } | null {
  const m = /^\s*([A-Za-z']+)[\s-]+([A-Za-z']+)\s*$/.exec(text);
  if (!m) return null;
  const find = (names: Record<number, string>, w: string, from: number) =>
    Number(Object.entries(names).find(([k, v]) => Number(k) >= from && v.toLowerCase() === w.toLowerCase())?.[0] ?? 0);
  const region = find(LOCATION_FIRST_NAMES, m[1], 1);
  const subregion = find(LOCATION_SECOND_NAMES, m[2], 3);
  return region && subregion ? { region, subregion } : null;
}

/** How many MAP2 cells each spice field has, plus 7 (the table DS:0x4C60 starts at 7 each @0x0175, then counts the first 0xC5F9 bytes @0x0185): +0x11 = this / 16. */
export function fieldSizes(map2: Uint8Array): Uint16Array {
  const out = new Uint16Array(256).fill(7);
  const n = Math.min(map2.length, 0xc5f9);
  for (let i = 0; i < n; i++) out[map2[i]]++;
  return out;
}

/**
 * The places the spare record can hold: Celimyn-Tuek first, then each pack
 * place with a sietch look that the original can show (its own cell, a
 * name pair: `gameName` in the pack, else a free second name in the region
 * of the location nearest to it).
 */
export function slotPlaces(
  mem: GameMemory,
  map: WorldMap,
  map2: Uint8Array | null,
  places: PackPlace[],
  adaptHome: (rec: Uint8Array) => Uint8Array = (r) => r,
): { list: SlotPlace[]; problems: string[] } {
  const problems: string[] = [];
  const real = locations(mem).filter((l) => l.n !== SLOT && l.n < 160);
  const taken = new Map<number, string>();
  for (const l of real) taken.set(mem.u16(l.ds + 6), l.name);
  const used = new Set(real.map((l) => `${l.region}:${l.subregion}`));
  used.add("12:5");
  const home: SlotPlace = {
    key: HOME_KEY,
    name: "Celimyn-Tuek",
    gameName: "Celimyn-Tuek",
    region: 12,
    subregion: 5,
    lon: HOME_RECORD[2] | (HOME_RECORD[3] << 8),
    lat: s16(HOME_RECORD[4] | (HOME_RECORD[5] << 8)),
    cell: HOME_RECORD[6] | (HOME_RECORD[7] << 8),
    onFoot: false,
    initial: adaptHome(HOME_RECORD.slice()),
    adapt: adaptHome,
  };
  taken.set(home.cell, home.name);
  const list: SlotPlace[] = [home];
  const sizes = map2 ? fieldSizes(map2) : null;
  const byName = new Map(real.map((l) => [l.name.toLowerCase(), l]));
  const keys = new Set([HOME_KEY]);
  for (const p of places) {
    const like = p.like ? byName.get(p.like.toLowerCase()) : undefined;
    const kind = typeof p.kind === "number" ? p.kind & 0xff : like ? like.kind : 0x20;
    if (kind >= 0x20) {
      problems.push(`${p.name}: only places with a sietch's rooms can be in the original (like a sietch, or "kind" below 0x20)`);
      continue;
    }
    const lon = map.snap(p.lon, p.lat);
    const cell = map.cell(lon, p.lat);
    const clash = taken.get(cell);
    if (clash) {
      problems.push(`${p.name}: on the same map cell as ${clash}`);
      continue;
    }
    let key = placeFolder(p);
    for (let i = 2; keys.has(key); i++) key = `${placeFolder(p)}_${i}`;
    keys.add(key);
    // its name in the original
    let pair = typeof p.gameName === "string" ? parseGameName(p.gameName) : null;
    if (typeof p.gameName === "string" && !pair) problems.push(`${p.name}: "gameName" must be one of the game's first names and a second name from Tabr to Pyort (e.g. "Arrakeen-Pyort")`);
    if (!pair) {
      const near = [...real].sort((a, b) => cellDistance(map, p, pos(mem, a.ds)) - cellDistance(map, p, pos(mem, b.ds)));
      const regions = [...new Set(near.map((l) => l.region).filter((r) => r >= 1 && r <= 12))];
      for (const r of regions) {
        for (let s = 3; s <= 11 && !pair; s++) if (!used.has(`${r}:${s}`)) pair = { region: r, subregion: s };
        if (pair) break;
      }
      pair ??= { region: regions[0] ?? 12, subregion: 3 };
    }
    used.add(`${pair.region}:${pair.subregion}`);
    taken.set(cell, p.name);
    const rec = new Uint8Array(LOCATION_SIZE);
    const dv = new DataView(rec.buffer);
    rec[0] = pair.region;
    rec[1] = pair.subregion;
    dv.setUint16(2, lon, true);
    dv.setUint16(4, p.lat & 0xffff, true);
    dv.setUint16(6, cell, true);
    rec[8] = kind;
    const start = p.found === "start";
    rec[0x0a] = start ? 0 : 0x80;
    rec[0x0b] = start ? 0 : p.onFoot === true ? 0xff : Math.max(0, Math.min(0xc8, typeof p.found === "number" ? p.found : 0));
    // the spice field under it and its size, as at start-up (@0x01A5)
    const field = map2 ? map2[cell] ?? 0 : like ? mem.u8(like.ds + 0x10) : 0;
    rec[0x10] = field;
    rec[0x11] = sizes ? (sizes[field] >> 4) & 0xff : like ? mem.u8(like.ds + 0x11) : 0;
    rec[0x12] = Math.max(0, Math.min(250, typeof p.density === "number" ? p.density : like ? mem.u8(like.ds + 0x12) : 100));
    EQUIPMENT.forEach((k, i) => (rec[0x14 + i] = Math.max(0, Math.min(0xff, Number(p[k] ?? 0) || 0))));
    list.push({
      key,
      name: p.name,
      gameName: locationName(pair.region, pair.subregion),
      region: pair.region,
      subregion: pair.subregion,
      lon,
      lat: p.lat,
      cell,
      onFoot: p.onFoot === true && !start,
      initial: rec,
    });
  }
  return { list, problems };
}

/** The spare record's 28 bytes as they are now. */
export const recordNow = (mem: GameMemory) => Uint8Array.from({ length: LOCATION_SIZE }, (_, i) => mem.u8(SLOT_DS + i));

const pos = (mem: GameMemory, ds: number) => ({ lon: mem.u16(ds + 2), lat: s16(mem.u16(ds + 4)) });

/** The place the record holds now: the one at its position (null: none of them, e.g. a pack place since taken out). */
export function hostedOf(mem: GameMemory, list: SlotPlace[]): SlotPlace | null {
  const here = pos(mem, SLOT_DS);
  return list.find((p) => p.lon === here.lon && p.lat === here.lat) ?? null;
}

/** Whether DS:0x11C9 says you're flying (bits 0–1 once under way). */
const flying = (mem: GameMemory) => (mem.u8(0x11c9) & 3) !== 0;

/** What holds the record where it is (empty: it can move). */
export function slotPins(mem: GameMemory, boxPlace = 0): string[] {
  const out: string[] = [];
  const here = mem.u16(6);
  const inside = (here & 0xff) === 0x80;
  if ((inside && currentRecord(mem) === SLOT_DS) || mem.u16(0x114e) === SLOT_DS) out.push("you're there");
  else if (mem.u16(0x1150) === SLOT_DS && !flying(mem)) out.push("you're based there");
  if (flying(mem) && mem.u16(0x11c5) === SLOT_DS) out.push("you're flying there");
  for (let id = 1; id <= TROOP_COUNT; id++) {
    const t = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== id) continue;
    if (mem.u16(t + 4) === SLOT_DS) out.push(`troop ${id} is there or on its way`);
  }
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const c = CHARACTERS + CHARACTER_SIZE * i;
    if (!mem.has(c, CHARACTER_SIZE)) break;
    const w = mem.u16(c + 2);
    if ((w & 0xff) === 0x80 && w >> 8 === SLOT && mem.u8(c + 0x0e) !== 0xff) out.push(`${characterName(mem.u8(c + 0x0e))} is there`);
  }
  if (mem.u8(SLOT_DS + 0x0a) & 2) out.push("a battle there");
  if (boxPlace === SLOT_DS) out.push("its box is open on the map");
  return out;
}

/** Kept states of the places the record held before, by the game's hour when they were left. */
export interface SpareStash {
  /** the latest state kept at or before hour `t` (DS:2), if any */
  get(key: string, t: number): Uint8Array | null;
  put(key: string, t: number, rec: Uint8Array): void;
}

/** A stash in memory (tests), or over a JSON store (the browser's: `browserStash`). */
export function memoryStash(load?: () => string | null, save?: (s: string) => void): SpareStash {
  type Row = { t: number; rec: string };
  let rows: Record<string, Row[]> = {};
  try {
    const s = load?.();
    if (s) rows = JSON.parse(s);
  } catch {
    rows = {};
  }
  const hex = (b: Uint8Array) => [...b].map((v) => v.toString(16).padStart(2, "0")).join("");
  const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));
  return {
    get(key, t) {
      const best = (rows[key] ?? []).filter((r) => r.t <= t).sort((a, b) => b.t - a.t)[0];
      return best && best.rec.length === LOCATION_SIZE * 2 ? unhex(best.rec) : null;
    },
    put(key, t, rec) {
      const list = (rows[key] ?? []).filter((r) => r.t !== t);
      list.push({ t, rec: hex(rec) });
      list.sort((a, b) => a.t - b.t);
      rows[key] = list.slice(-32);
      save?.(JSON.stringify(rows));
    },
  };
}

/** The place's record as it stands now: its kept state, else its first one; name and position always its own. */
export function recordOf(p: SlotPlace, stash: SpareStash, t: number): Uint8Array {
  const rec = (stash.get(p.key, t) ?? p.initial).slice();
  rec.set(p.initial.subarray(0, 8), 0);
  return p.adapt ? p.adapt(rec) : rec;
}

/** Whether the place is on your map (found). */
export const isFound = (rec: Uint8Array) => !(rec[0x0a] & 0x80);

/** Whether a place can be hosted now: found, or the game could spot it (its chapter has come, not on foot only). */
export function available(mem: GameMemory, p: SlotPlace, rec: Uint8Array): boolean {
  if (isFound(rec)) return true;
  // (Celimyn-Tuek's own gate is 0xFF: never, unless it's the old testing station)
  if (p.onFoot || rec[0x0b] === 0xff) return false;
  return rec[0x0b] <= mem.u8(0x2a);
}

/** How much nearer another place must be before the record moves to it (map cells), so it doesn't flap between two. */
export const SWITCH_MARGIN = 3;

/**
 * The place the record should hold for someone at `at`: the nearest one
 * available, unless the one it holds is nearly as near. `prefer` (a place
 * picked by pointing at it) wins when it's available.
 */
export function choosePlace(
  mem: GameMemory,
  map: WorldMap,
  list: SlotPlace[],
  hosted: SlotPlace | null,
  at: { lon: number; lat: number },
  stash: SpareStash,
  prefer: SlotPlace | null = null,
): SlotPlace | null {
  const t = mem.u16(2);
  const ok = (p: SlotPlace) => (p === hosted ? available(mem, p, recordNow(mem)) : available(mem, p, recordOf(p, stash, t)));
  if (prefer && ok(prefer)) return prefer;
  let best: SlotPlace | null = null;
  let bestD = Infinity;
  for (const p of list) {
    if (!ok(p)) continue;
    const d = cellDistance(map, at, p);
    if (d < bestD) (best = p), (bestD = d);
  }
  if (!best) return hosted;
  if (hosted && hosted !== best && ok(hosted) && cellDistance(map, at, hosted) <= bestD + SWITCH_MARGIN) return hosted;
  return best;
}

/** A change to one map cell's bit 0x40 (cells index MAP.HSQ, as WorldMap's). */
export interface CellBit {
  cell: number;
  on: boolean;
}

/**
 * Move the record from the place it holds to `to`: what to write (the
 * record, and the bits of the cells it leaves and comes to). The place it
 * leaves is kept in `stash` at the game's hour (DS:2), under its key, or
 * "@lon,lat" when it isn't one of `list`.
 */
export function moveSlot(mem: GameMemory, list: SlotPlace[], to: SlotPlace, stash: SpareStash): { record: Uint8Array; bits: CellBit[] } {
  const t = mem.u16(2);
  const now = recordNow(mem);
  const from = hostedOf(mem, list);
  const at = pos(mem, SLOT_DS);
  stash.put(from?.key ?? `@${at.lon},${at.lat}`, t, now);
  const record = recordOf(to, stash, t);
  const old = mem.u16(SLOT_DS + 6);
  const others = new Set(locations(mem).filter((l) => l.n !== SLOT).map((l) => mem.u16(l.ds + 6)));
  const bits: CellBit[] = [{ cell: to.cell, on: true }];
  if (old !== to.cell && !others.has(old)) bits.push({ cell: old, on: false });
  return { record, bits };
}

/** The bits the map should have for where the record is now: its cell on, Celimyn-Tuek's own cell off when it's away. */
export function slotBits(mem: GameMemory, list: SlotPlace[]): CellBit[] {
  const cell = mem.u16(SLOT_DS + 6);
  const others = new Set(locations(mem).filter((l) => l.n !== SLOT).map((l) => mem.u16(l.ds + 6)));
  const out: CellBit[] = [{ cell, on: true }];
  for (const p of list) if (p.cell !== cell && !others.has(p.cell)) out.push({ cell: p.cell, on: false });
  return out;
}
