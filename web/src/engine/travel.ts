/**
 * Going out, the map and flying between locations, ported from DNCDPRG.EXE
 * (CD v3.7, addresses in the Cryogenic listing doc/DNCDPRG.lst).
 *
 * Positions. A position on Dune is a longitude word (a full turn = 0x10000)
 * and a latitude (−98..98, one map row each). Inside a location DS:6 holds
 * 0x80 | number << 8 and the position is the location record's +2/+4;
 * outside (flying, in the desert) DS:4 = longitude and DS:6 = latitude
 * (get_map_position @0x407E).
 *
 * The map. MAP.HSQ (resource 0xBF) is one byte per cell, rows of different
 * lengths, the equator row at 0x62FC. TABLAT.BIN (0xBA, words byte-swapped
 * on loading @0x00D1) gives per |latitude| the row's offset from the equator
 * row and half its length (map_func @0xB58B). At start-up every location's
 * cell gets bit 0x40 and the record's +6 its cell (@0x0169).
 *
 * Flying. DS:0x11C5 = the destination record, 0x11C7 = the heading (a byte:
 * 0 = north, 0x40 = east, 0x80 = south, 0xC0 = west), 0x11C9 = how
 * (4 ornithopter, 8 worm; bits 0–1 = 1 or 2 once under way), 0x11CC = the
 * latitude fraction, 0x11C8/0x11CB = a route to a point rather than a
 * location. Each step (loc_04B3B) passes an hour every 16 steps, steers
 * towards the destination (loc_051CB), moves (loc_05206) and takes the
 * characters following you along. You arrive when the map cell under you is
 * the destination's (+6).
 */
import { CHARACTERS, CHARACTER_COUNT, CHARACTER_SIZE, LOCATION_BASE, LOCATION_SIZE, location, locations, type LocationRec, markPresent } from "./world";
import { EXTRA_FIRST, type GameMemory } from "./memory";
import type { Ctx } from "./lines";
import { discover, setGamePhase } from "./story";
import { endGame } from "./ending";
import { random } from "./random";
import type { WorkEvent } from "./troopWork";

const EQUATOR = 0x62fc;
export const MAX_LAT = 98;

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
/** x86 idiv: truncated toward zero. */
const idiv = (a: number, b: number) => Math.trunc(a / b);

/** MAP.HSQ with TABLAT.BIN: which cell a position is in. */
export class WorldMap {
  /** the cells, with bit 0x40 on every location's cell once `mark` ran */
  readonly cells: Uint8Array;
  /** per |latitude|: the row's offset from the equator row, and its half length */
  readonly rowOffset: number[] = [];
  readonly halfLength: number[] = [];
  /** DS:0x4880 (built @0x00E7): how far a step goes at each |latitude| */
  readonly stepTable: number[] = [];

  constructor(map: Uint8Array, tablat: Uint8Array) {
    if (tablat.length < 99 * 8) throw new Error("TABLAT.BIN is too short");
    this.cells = map.slice();
    for (let i = 0; i < 99; i++) {
      this.rowOffset.push((tablat[i * 8] << 8) | tablat[i * 8 + 1]);
      this.halfLength.push((tablat[i * 8 + 2] << 8) | tablat[i * 8 + 3]);
    }
    for (let i = 0; i < 99; i++) {
      const w = this.halfLength[i];
      const q = Math.floor(0x10000 / (2 * w));
      const r = 0x10000 % (2 * w);
      this.stepTable.push(q + (w < r ? 1 : 0));
    }
  }

  /** The row's length at `lat`. */
  rowLength(lat: number): number {
    return 2 * this.halfLength[Math.min(MAX_LAT, Math.abs(s16(lat)))];
  }

  /** map_func @0xB58B: the cell (an index into MAP) and the column in its row. */
  locate(lon: number, lat: number): { cell: number; column: number } {
    const l = s16(lat);
    const i = Math.min(MAX_LAT, Math.abs(l));
    const off = l < 0 ? -this.rowOffset[i] : this.rowOffset[i];
    const p = 2 * this.halfLength[i] * (lon & 0xffff);
    const column = Math.floor(p / 0x10000) + (p & 0x8000 ? 1 : 0);
    return { cell: EQUATOR + off + column, column };
  }

  cell(lon: number, lat: number): number {
    return this.locate(lon, lat).cell;
  }

  /** loc_0B532: the cell's byte. */
  at(lon: number, lat: number): number {
    return this.cells[this.cell(lon, lat)] ?? 0;
  }

  /** loc_0B5C5: the longitude of the start of the cell a position is in. */
  snap(lon: number, lat: number): number {
    const { column } = this.locate(lon, lat);
    return Math.floor((column * 0x10000) / this.rowLength(lat)) & 0xffff;
  }

  /**
   * restore_from_save_memory @0xB473: the save's bits 0x30 over every cell
   * (0x10 green, 0x20 held by the Fremen, 0x30 by the Harkonnens), four
   * cells a byte, the first in the top two bits.
   */
  applySaved(bits: Uint8Array): void {
    const n = Math.min(this.cells.length, bits.length * 4);
    for (let i = 0; i < n; i++) {
      const v = (bits[i >> 2] >> (6 - 2 * (i & 3))) & 3;
      this.cells[i] = (this.cells[i] & 0xcf) | (v << 4);
    }
  }

  /** @0x0169: every location's cell gets bit 0x40, and its record +6 the cell. */
  mark(mem: GameMemory): void {
    for (const l of locations(mem)) {
      const c = this.cell(mem.u16(l.ds + 2), mem.u16(l.ds + 4));
      mem.set16(l.ds + 6, c);
      this.cells[c] |= 0x40;
    }
  }

  /**
   * loc_0B56C: the cells of the `rows` × `cols` area around a position
   * (rows from lat − rows/2, at least −98; columns wrap around the row).
   */
  area(lon: number, lat: number, rows: number, cols: number): { value: number; cell: number }[] {
    const out: { value: number; cell: number }[] = [];
    let row = s16(lat) - (rows >> 1);
    if (row < -MAX_LAT) row = -MAX_LAT;
    for (let r = 0; r < rows; r++, row++) {
      if (row > MAX_LAT) break;
      const len = this.rowLength(row);
      let { cell, column } = this.locate(lon, row);
      cell -= cols >> 1;
      column -= cols >> 1;
      if (column < 0) {
        column += len;
        cell += len;
      }
      for (let c = 0; c < cols; c++) {
        out.push({ value: this.cells[cell] ?? 0, cell });
        cell++;
        column++;
        if (column >= len) {
          column -= len;
          cell -= len;
        }
      }
    }
    return out;
  }
}

/** get_map_position @0x407E. */
export function mapPosition(mem: GameMemory): { lon: number; lat: number } {
  const bx = mem.u16(6);
  if ((bx & 0xff) === 0x80) {
    const si = currentRecord(mem);
    return { lon: mem.u16(si + 2), lat: s16(mem.u16(si + 4)) };
  }
  return { lon: mem.u16(4), lat: s8(bx) };
}

/** DS:0x114E, the record of the location you're in (0 outside); from DS:6 if it doesn't point at it. */
export function currentRecord(mem: GameMemory): number {
  const n = mem.u16(6) >> 8;
  const fromDs6 = LOCATION_BASE + LOCATION_SIZE * n;
  const si = mem.u16(0x114e);
  return si === fromDs6 ? si : fromDs6;
}

/** loc_0409A: the location whose cell is `cell`. */
export function locationAtCell(mem: GameMemory, cell: number): LocationRec | null {
  return locations(mem).find((l) => mem.u16(l.ds + 6) === cell) ?? null;
}

/**
 * loc_05133: the heading from one position to another, or null when there's
 * nowhere to go (the carry flag). Latitudes count 256 times longitudes; a
 * latitude difference beyond a byte halves both first.
 */
export function headingTo(lon: number, lat: number, toLon: number, toLat: number): number | null {
  let bx = s16(toLat - lat);
  let dx = s16(toLon - lon);
  if (bx < -0x80 || bx >= 0x80) {
    bx >>= 1;
    dx >>= 1;
  }
  bx = s16((bx & 0xff) << 8);
  const ax = Math.abs(bx);
  const cx = Math.abs(dx);
  if (cx < ax) {
    let al = idiv(0x20 * dx, bx) & 0xff;
    if (bx >= 0) al = (al - 0x80) & 0xff;
    return -al & 0xff;
  }
  if (cx < 1) return null;
  const al = idiv(0x20 * bx, dx) & 0xff;
  return (al + (dx < 0 ? 0xc0 : 0x40)) & 0xff;
}

/** loc_05198: a heading's direction, one part ±0x20 and the other within it (dx east, bx south). */
export function headingVector(angle: number): { dx: number; bx: number } {
  const al = angle & 0xff;
  const bl = (al + 0x20) & 0xff;
  if ((bl & 0x7f) >= 0x40) {
    let a = (al - 0x40) & 0xff;
    let dx = 0x20;
    if (bl & 0x80) {
      dx = -0x20;
      a = -((a - 0x80) & 0xff) & 0xff;
    }
    return { dx, bx: s8(a) };
  }
  let a = al;
  let bx = -0x20;
  if (bl & 0x80) {
    a = -((a - 0x80) & 0xff) & 0xff;
    bx = 0x20;
  }
  return { dx: s8(a), bx };
}

/**
 * loc_051CB: on a route to a point near a pole (beyond ±0x4D), a heading
 * towards the pole turns east or west; otherwise steer for the destination.
 */
function steer(mem: GameMemory, lon: number, lat: number): void {
  if (mem.u8(0x11cb) || mem.u8(0x11c8)) {
    if (lat >= -0x4d && lat <= 0x4d) return;
    const al = mem.u8(0x11c7);
    const ah = (al - 0x40) & 0xff;
    const bh = lat < 0 ? 0xff : 0;
    if ((ah ^ bh) & 0x80) return;
    mem.set8(0x11c7, (al & 0x80) | 0x40);
    return;
  }
  const di = mem.u16(0x11c5);
  if (!di) return;
  const a = headingTo(lon, lat, mem.u16(di + 2), s16(mem.u16(di + 4)));
  if (a !== null) mem.set8(0x11c7, a);
}

/**
 * loc_05206: one step from (lon, lat). The step's length comes from the
 * row's width (shorter rows, longer steps in longitude); latitude moves a
 * whole row only when the fraction in DS:0x11CC overflows, and never more
 * than one row a step. Past ±0x60 you've crossed a pole: heading and
 * longitude turn round.
 */
export function step(mem: GameMemory, map: WorldMap, lon: number, lat: number): { lon: number; lat: number } {
  steer(mem, lon, lat);
  const angle = mem.u8(0x11c7);
  const bp = map.stepTable[Math.min(MAX_LAT, Math.abs(lat))];
  const v = headingVector(angle);
  let lonStep = idiv(bp * v.dx, 0x20);
  const latStep = idiv(v.bx * bp, 0x20);
  let acc = Math.abs(latStep) + (mem.u16(0x11cc) & 0xffff);
  if (((acc >> 8) & 0xff) > 1) {
    lonStep = idiv(lonStep * 256, s16(acc));
    acc = 0x100;
  }
  mem.set8(0x11cc, acc);
  let d = s8(acc >> 8);
  if (latStep < 0) d = -d;
  let nLat = s16(lat + d);
  let nLon = (lon + lonStep) & 0xffff;
  if (((nLat + 0x60) & 0xffff) >= 0xc0) {
    mem.set8(0x11c7, mem.u8(0x11c7) + 0x80);
    nLon = (nLon + 0x8000) & 0xffff;
  }
  return { lon: nLon, lat: nLat };
}

/** What a flight does on the way and on arriving, for the Play tab. */
export interface TravelNote {
  text: string;
  /** false: the original does more here than the rebuilt game */
  rebuilt: boolean;
}

/** The flight's state the game keeps outside the save (DS:0x472B, the step counter). */
/**
 * The hourly update (engine/hourly.ts) registers itself here when it loads,
 * so flying runs it without travel importing it (hourly needs travel).
 */
export type HourRunner = (ctx: Ctx, n: number, map: WorldMap | null) => { events: WorkEvent[]; notRebuilt: string[]; spice: number; days: number };
let hourRunner: HourRunner | null = null;
export function setHourRunner(f: HourRunner): void {
  hourRunner = f;
}
/** engine/battle.ts registers how a place receives you (loc_0503C), for the same reason. */
let arrivalRunner: ((mem: GameMemory, di: number) => "peace" | "battle" | "shot") | null = null;
export function setArrivalRunner(f: (mem: GameMemory, di: number) => "peace" | "battle" | "shot"): void {
  arrivalRunner = f;
}
/** loc_00FD9 for what lies below the hourly update: `n` hours pass (only the clock when it isn't loaded). */
export function runHours(ctx: Ctx, n: number): void {
  if (hourRunner) hourRunner(ctx, n, worldFor(ctx.mem));
  else ctx.mem.set16(2, (ctx.mem.u16(2) + n) & 0xffff);
}

// The map the troops' hour paints on (the Play tab's), one per memory.
const worlds = new WeakMap<GameMemory, WorldMap>();
/** The map whose cells (green, the Fremen's, the Harkonnens') the hours change. */
export function bindWorld(mem: GameMemory, map: WorldMap): void {
  worlds.set(mem, map);
}
export const worldFor = (mem: GameMemory): WorldMap | null => worlds.get(mem) ?? null;

export interface Flight {
  steps: number;
  /** positions passed, for drawing the route */
  path: { lon: number; lat: number }[];
  notes: TravelNote[];
  arrived: boolean;
  /** DS:0x1150 at take-off: the location left */
  from: number;
  /** places your companions spotted on the way (the last one is where you're going) */
  spotted: LocationRec[];
  /** how: an ornithopter or a worm */
  how?: "orni" | "worm";
  /** the Harkonnen zone (loc_04182): "warn" the moment you fly into it, "shot" when they've brought you down */
  zone?: "" | "warn" | "in" | "shot";
  /** DS:0x4726: 0, then down by 0x20 a step in the zone, shot down at 0 */
  danger?: number;
  /** hours flown (one every 16 steps) and what the hourly update did meanwhile */
  hours?: number;
  events?: WorkEvent[];
  /** spice mined meanwhile (DS:0xA0, tens of kilograms), new days begun */
  spice?: number;
  days?: number;
}

/** loc_07F27: a location's equipment (harvesters, ornithopters, knives, guns, weirding modules, atomics, bulbs) not used by its troops. */
export function freeEquipment(mem: GameMemory, di: number): number[] {
  const free = Array.from({ length: 7 }, (_, i) => mem.u8(di + 0x14 + i));
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < 68; guard++) {
    const si = 0x8aa + 27 * (id - 1);
    if (!mem.has(si, 27)) break;
    let al = mem.u8(si + 0x19);
    for (let k = 0; al & 0xff; k++, al = (al << 1) & 0xff) if (al & 0x80 && free[k] > 0) free[k]--;
    id = mem.u8(si + 1);
  }
  return free;
}

export type CanFly = { ok: true; free: number } | { ok: false; why: string };

/**
 * The outside menu's TAKE AN ORNITHOPTER (@0x2F2B, menu 0x20F2): at a
 * location (DS:8 ≠ 0xFF), in a sietch or the first two rooms elsewhere,
 * with an ornithopter its troops don't use.
 */
export function canTakeOrnithopter(mem: GameMemory): CanFly {
  if (mem.u8(8) === 0xff || (mem.u16(6) & 0xff) !== 0x80) return { ok: false, why: "you're not at a location" };
  const kind = mem.u16(4) >> 8;
  if (kind >= 0x20 && mem.u8(0x0b) >= 3) return { ok: false, why: "only from the first two rooms here" };
  const di = currentRecord(mem);
  const free = freeEquipment(mem, di)[1];
  if (free <= 0) return { ok: false, why: mem.u8(di + 0x15) ? "the troops here use every ornithopter" : "there's no ornithopter here" };
  return { ok: true, free };
}

/** Where you can fly: every location on the map (status 0x80 clear) but the one you're at. */
export function destinations(mem: GameMemory): LocationRec[] {
  const here = (mem.u16(6) & 0xff) === 0x80 ? currentRecord(mem) : -1;
  return locations(mem).filter((l) => !(l.status & 0x80) && l.ds !== here);
}

/** The characters following you (flag 0x40) go where you go (loc_040C3). */
function followersTo(mem: GameMemory, dx: number, bx: number): void {
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const si = CHARACTERS + CHARACTER_SIZE * i;
    if (mem.u8(si + 0x0f) & 0x40) {
      mem.set16(si, dx);
      mem.set16(si + 2, bx);
    }
  }
}

/** loc_04057: you (and your followers) are at dx/bx; DS:0x0B/0x0D = this room and the last. */
export function moveTo(mem: GameMemory, dx: number, bx: number): void {
  followersTo(mem, dx, bx);
  mem.set16(4, dx);
  mem.set8(0x0d, mem.u8(0x0b));
  mem.set8(0x0b, dx & 0xff);
  mem.set16(6, bx);
}

/**
 * Take off from where you are (TAKE AN ORNITHOPTER @0x42D9, then GO THERE
 * FLYING AN ORNI @0x50DB and the departure loc_04703): out to the first
 * room, the route set (loc_04944), the first step, and one ornithopter less
 * at the location you leave (DS:0x1150).
 */
export function takeOff(ctx: Ctx, map: WorldMap, dest: Bound): Flight {
  const { mem } = ctx;
  moveTo(mem, (mem.u16(4) & 0xff00) | 1, mem.u16(6));
  const flight = depart(ctx, map, dest, 4);
  const left = mem.u16(0x1150);
  if (left && mem.has(left + 0x15)) mem.set8(left + 0x15, Math.max(0, mem.u8(left + 0x15) - 1));
  return flight;
}

/** loc_04703: on your way to `dest`, how = 4 an ornithopter, 8 a worm. */
function depart(ctx: Ctx, map: WorldMap, dest: Bound, how: 4 | 8): Flight {
  const { mem } = ctx;
  const flight: Flight = { steps: 0, path: [], notes: [], arrived: false, from: mem.u16(0x1150), spotted: [], how: how === 8 ? "worm" : "orni", zone: "", danger: 0 };
  mem.set8(0x11c9, how);
  setCourse(mem, dest);
  mem.set8(0x11c9, how | (how >> 2));
  // loc_04718: you leave the battle behind
  if (mem.u8(0x2b)) {
    mem.set8(0x2b, 0);
    flight.notes.push({ text: "you leave the battle behind", rebuilt: true });
  }
  flight.path.push(mapPosition(mem));
  mem.set8(8, 0xff);
  travelStep(ctx, map, flight);
  mem.set16(0x114e, 0);
  return flight;
}

/** CALL A WORM (0x42D1): from GameStage 0x4F, in front of a place (in a battle too) or out in the desert (loc_02EFB). */
export function canCallWorm(mem: GameMemory): { ok: boolean; why?: string } {
  if (mem.u8(0x2a) < 0x4f) return { ok: false, why: "nobody has shown you how to ride a worm yet" };
  const inside = (mem.u16(6) & 0xff) === 0x80;
  if (inside && !(mem.u8(0x2b) && mem.u8(4) === 1)) return { ok: false, why: "worms are called out in the desert" };
  if (!inside && mem.u8(0x11c9) & 3) return { ok: false, why: "you're on your way" };
  return { ok: true };
}

/**
 * Ride a worm to `dest` (0x42D1 / GO THERE RIDING A WORM @0x50EA, then
 * loc_04703): from where you stand, at the same pace as a flight, and the
 * Harkonnens don't see you coming (loc_04182 is for ornithopters only). The
 * first ride is a chapter of its own (@0x47A8: GameStage 0x50).
 */
export function rideWorm(ctx: Ctx, map: WorldMap, dest: Bound): Flight {
  const flight = depart(ctx, map, dest, 8);
  const outer = ctx.effects;
  ctx.effects = [];
  setGamePhase(ctx, 0x50);
  for (const e of ctx.effects) flight.notes.push({ text: e.text, rebuilt: e.rebuilt });
  ctx.effects = outer;
  return flight;
}

/** How many steps you last in the Harkonnen zone (DS:0x4726 down from 0x100 by 0x20). */
export const ZONE_STEPS = 8;

/**
 * loc_04182 @0x4182, after each step of a flight (not on a worm): over the
 * Harkonnens' cells, on your way to one of their fortresses or to no place
 * in particular, they shoot: a warning first, and at the eighth step you're
 * down (DS:0x46D9 = 2). On your way to a sietch or a village they let you
 * pass.
 */
export function zoneCheck(mem: GameMemory, map: WorldMap, flight: Flight): "" | "warn" | "in" | "shot" {
  const clear = (): "" => {
    flight.danger = 0;
    flight.zone = "";
    return "";
  };
  if ((mem.u8(0x11c9) & 3) !== 1) return clear();
  if (!mem.u8(0x11cb)) {
    const di = mem.u16(0x11c5);
    if (!di || mem.u8(di + 8) < 0x28 || mem.u8(di + 0x0a) & 8) return clear();
  }
  const p = mapPosition(mem);
  if ((map.cells[map.cell(p.lon, p.lat)] & 0x30) !== 0x30) return clear();
  const first = !flight.danger;
  flight.danger = ((flight.danger ?? 0) - 0x20) & 0xff;
  if (!flight.danger) {
    endGame(mem, 2);
    flight.zone = "shot";
    return "shot";
  }
  const z = first ? "warn" : "in";
  flight.zone = z;
  return z;
}

/** loc_04944 for a location: aim at it (DS:0x11C5/0x11C7), fraction back to half (loc_05119). */
export function setRoute(mem: GameMemory, di: number): void {
  mem.set8(0x11cb, 0);
  const p = mapPosition(mem);
  const a = headingTo(p.lon, p.lat, mem.u16(di + 2), s16(mem.u16(di + 4))) ?? 0;
  mem.set16(0x11c5, di);
  mem.set8(0x11c8, 0);
  mem.set8(0x11c7, a);
  mem.set16(0x11cc, 0x80);
}

/** Where to: a place, or a point in the desert to head for. */
export type Bound = LocationRec | { lon: number; lat: number };
/**
 * loc_04944 whole: a place on the map is steered for; anywhere else on it
 * (di ≥ 0xFFF0, a click on the desert) only gives the heading: you go on
 * that way (DS:0x11CB = 0xFF, 0x11C8 = 1) until you say otherwise (BACK TO
 * STARTING POINT, TOWARDS NEAREST PLACE, CHANGE DESTINATION) or whoever is
 * with you spots a place. That's how places not on the map are found.
 */
export function setCourse(mem: GameMemory, to: Bound): void {
  if ("ds" in to) return setRoute(mem, to.ds);
  const p = mapPosition(mem);
  const a = headingTo(p.lon, p.lat, to.lon & 0xffff, s16(to.lat)) ?? 0;
  mem.set8(0x11cb, 0xff);
  mem.set16(0x11c5, mem.u16(0x1150));
  mem.set8(0x11c8, 1);
  mem.set8(0x11c7, a);
  mem.set16(0x11cc, 0x80);
}
/** Only heading somewhere (DS:0x11CB). */
export const headingOnly = (mem: GameMemory): boolean => !!mem.u8(0x11cb);

/** loc_04B3B: one step on the way, an hour every 16 (loc_00FD9: DS:2 + 1). */
export function travelStep(ctx: Ctx, map: WorldMap, flight: Flight): void {
  const { mem } = ctx;
  flight.steps++;
  if ((flight.steps & 15) === 0) {
    // loc_00FD9: an hour every 16 steps, with the hourly update
    flight.hours = (flight.hours ?? 0) + 1;
    if (hourRunner) {
      const r = hourRunner(ctx, 1, map);
      flight.events = [...(flight.events ?? []), ...r.events];
      flight.spice = (flight.spice ?? 0) + r.spice;
      flight.days = (flight.days ?? 0) + r.days;
      for (const t of r.notRebuilt)
        if (!flight.notes.some((n) => n.text === t)) flight.notes.push({ text: t, rebuilt: false });
    } else {
      mem.set16(2, (mem.u16(2) + 1) & 0xffff);
      if (!flight.notes.some((n) => n.text.startsWith("an hour passes")))
        flight.notes.push({ text: "an hour passes every 16 steps; the hourly update (engine/hourly.ts) isn't loaded", rebuilt: false });
    }
  }
  const p = mapPosition(mem);
  const n = step(mem, map, p.lon, p.lat);
  followersTo(mem, n.lon, n.lat & 0xffff);
  mem.set16(4, n.lon);
  mem.set16(6, n.lat & 0xffff);
  flight.path.push(n);
  spotPlaces(ctx, map, flight);
  zoneCheck(mem, map, flight);
}

/**
 * loc_04101: flying with someone (DS:0x10 ≠ 0), every location in the 9 × 9
 * cells around you that isn't on the map yet and whose chapter has come
 * (+0x0B ≤ GameStage) is spotted if it's ahead (within ±0x60 of the
 * heading): it appears on the map and you fly there.
 */
function spotPlaces(ctx: Ctx, map: WorldMap, flight: Flight): void {
  const { mem } = ctx;
  if (!(mem.u8(0x11c9) & 3) || !mem.u16(0x10)) return;
  const p = mapPosition(mem);
  for (const c of map.area(p.lon, p.lat, 9, 9)) {
    if (!(c.value & 0x40)) continue;
    const l = locationAtCell(mem, c.cell);
    if (!l || !(mem.u8(l.ds + 0x0a) & 0x80) || mem.u8(0x2a) < mem.u8(l.ds + 0x0b) || mem.extraOnFoot.has(l.n)) continue;
    const a = headingTo(p.lon, p.lat, mem.u16(l.ds + 2), s16(mem.u16(l.ds + 4)));
    if (a === null) continue;
    const rel = (a - mem.u8(0x11c7) + 0x60) & 0xff;
    if (rel >= 0xc0) continue;
    const side = rel >= 0x60 ? 1 : 0;
    mem.set16(0x11f5, side ? 0xd0 : 0xce);
    // "a sietch" … "a fortress" (get_location_type_string_offset @0x6231 + 0x48)
    mem.set16(0x11f3, 0x48 + (l.kind < 0x20 ? 0 : l.kind === 0x20 ? 1 : l.kind < 0x28 ? 2 : l.kind < 0x30 ? 3 : 1));
    mem.set8(0xe1, side);
    mem.set8(0x23, 3);
    discover(ctx, l.ds);
    setRoute(mem, l.ds);
    flight.spotted.push(l);
    flight.notes.push({ text: `your companions spot ${l.name} ahead (${side ? "right" : "left"}): you fly there`, rebuilt: true });
  }
}

/** The location you're flying to. */
export function flightDestination(mem: GameMemory): LocationRec | null {
  const di = mem.u16(0x11c5);
  if (!di) return null;
  const n = (di - LOCATION_BASE) / LOCATION_SIZE;
  return Number.isInteger(n) ? location(mem, n) : null;
}

/** Whether the cell under you is the destination's (loc_04F0C @0x4F46). */
export function overDestination(mem: GameMemory, map: WorldMap): boolean {
  const di = mem.u16(0x11c5);
  if (!di) return false;
  const p = mapPosition(mem);
  return map.cell(p.lon, p.lat) === mem.u16(di + 6);
}

/**
 * SKIP TO DESTINATION (loc_04FFB): fly until you're over the destination, at
 * most `limit` steps (the game does 200 at a time), then land (loc_04FC3).
 * It stops at the Harkonnen zone's warning, and when you're shot down.
 */
export function fly(ctx: Ctx, map: WorldMap, flight: Flight, limit = 200): boolean {
  for (let i = 0; i < limit; i++) {
    if (overDestination(ctx.mem, map)) {
      land(ctx, map, flight);
      return true;
    }
    travelStep(ctx, map, flight);
    if (flight.zone === "warn" || flight.zone === "shot") return false;
  }
  if (overDestination(ctx.mem, map)) {
    land(ctx, map, flight);
    return true;
  }
  return false;
}

/**
 * loc_04FC3: landing. A new random byte for where people stand (DS:0xC5),
 * the ornithopter is left at the destination (+0x15 + 1), then you walk in
 * (loc_04002).
 */
export function land(ctx: Ctx, map: WorldMap, flight: Flight): void {
  const { mem } = ctx;
  mem.set8(0xc5, random.rand());
  const mode = mem.u8(0x11c9);
  mem.set8(0x11c9, 0);
  const di = mem.u16(0x11c5);
  if ((mode & 3) === 1 && di) mem.set8(di + 0x15, mem.u8(di + 0x15) + 1);
  const lon = di ? mem.u16(di + 2) : mapPosition(mem).lon;
  const lat = di ? mem.u16(di + 4) : mapPosition(mem).lat;
  mem.set16(0x11c5, 0);
  enterAt(ctx, map, lon, lat, flight.notes);
  flight.arrived = true;
}

/**
 * loc_04002: arriving at a position. On a location's cell (bit 0x40, the
 * record's +6, the same longitude) you walk into its first room
 * (enterPlace). Anywhere else you're in the desert there, DS:6 = the
 * latitude with a fraction of 0 (`xor bh, bh` @0x400A).
 */
export function enterAt(ctx: Ctx, map: WorldMap, lon: number, lat: number, notes: TravelNote[] = []): LocationRec | null {
  const bx = s8(lat);
  const { cell } = map.locate(lon, bx);
  const dx = lon & 0xffff;
  if (map.cells[cell] & 0x40) {
    const l = locationAtCell(ctx.mem, cell);
    if (l && ctx.mem.u16(l.ds + 2) === dx) {
      enterPlace(ctx, l, notes);
      return l;
    }
  }
  moveTo(ctx.mem, dx, bx & 0xff);
  return null;
}

/**
 * @0x401F: walking into a location's first room. It's yours to enter
 * (DS:0x114E/0x1150), it appears on the map (loc_0425B), DS:8/9 = its kind
 * and number, a fortress or village is marked visited, then loc_04057.
 */
export function enterPlace(ctx: Ctx, l: LocationRec, notes: TravelNote[] = []): void {
  const { mem } = ctx;
  mem.set16(0x114e, l.ds);
  mem.set16(0x1150, l.ds);
  arrivalState(mem, l, notes);
  mem.set16(0x9a, 0);
  mem.set16(0x98, 0);
  discover(ctx, l.ds);
  const n = (l.ds - LOCATION_BASE) / LOCATION_SIZE;
  const dx = (mem.u8(l.ds + 8) << 8) | 1;
  mem.set8(8, dx >> 8);
  mem.set8(9, n);
  if (dx >> 8 >= 0x20) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) | 0x10);
  peopleMove(mem);
  moveTo(mem, dx, (n << 8) | 0x80);
  markPresent(mem);
}

/** loc_0503C: a location's state on arriving (engine/battle.ts): peace, a battle round you, or they shoot you. */
function arrivalState(mem: GameMemory, l: LocationRec, notes: TravelNote[]): void {
  mem.set8(0xfd, 0);
  mem.set8(0x2b, 0);
  const s = arrivalRunner?.(mem, l.ds) ?? "peace";
  if (s === "battle") notes.push({ text: `you're in the middle of the battle for ${l.name}`, rebuilt: true });
  if (s === "shot") notes.push({ text: `the Harkonnens hold ${l.name}: they shoot as soon as they see you`, rebuilt: true });
}

/** DS:0x144D: the palace room each of the first nine characters goes to. */
const PALACE_ROOM = [0x0a, 9, 8, 4, 6, 5, 5, 9, 2] as const;

/**
 * loc_02170 @0x2170: while you travel the first nine characters who aren't
 * with you move. Duncan goes back to room 4 of the palace; someone out in
 * the desert goes to the first room of the nearest place on your map (flag
 * 4 if it's where you arrive); someone waiting at a place's entrance goes
 * in, at the palace to their own room; Stilgar and those after him walk
 * about the palace.
 */
export function peopleMove(mem: GameMemory): void {
  const here = mem.u8(9);
  const stage = mem.u8(0x2a);
  for (let k = 0; k < 9; k++) {
    const si = CHARACTERS + CHARACTER_SIZE * k;
    if (mem.u8(si + 0x0f) & 0x40) continue;
    const bx = mem.u16(si + 2);
    if (k === 3 && bx === 0x180) mem.set8(si, 4);
    const room = mem.u8(si);
    const kind = mem.u8(si + 1);
    if ((bx & 0xff) !== 0x80) {
      const di = nearestKnown(mem, mem.u16(si), bx);
      if (!di) continue;
      const n = (di - LOCATION_BASE) / LOCATION_SIZE;
      mem.set16(si, (mem.u8(di + 8) << 8) | 1);
      mem.set16(si + 2, (n << 8) | 0x80);
      if (n === here) mem.set8(si + 0x0f, mem.u8(si + 0x0f) | 4);
      continue;
    }
    const at = bx >> 8;
    if (room !== 1) {
      if (k >= 5 && at === 1) mem.set8(si, palaceRoom(stage));
      continue;
    }
    if (kind >= 0x21 || at === here) continue;
    const di = at * LOCATION_SIZE + LOCATION_BASE;
    if (mem.has(di, LOCATION_SIZE) && mem.u8(di + 0x0a) & 2) continue;
    mem.set8(si, 2);
    if (at !== 1) continue;
    const own = PALACE_ROOM[mem.u8(si + 0x0e)] ?? 2;
    mem.set8(si, own === 6 && stage < 0x24 ? 0x0a : own);
    mem.set8(si + 0x0f, mem.u8(si + 0x0f) & 0xfb);
  }
}
/** loc_021FA: a palace room (2–12) open by now. */
function palaceRoom(stage: number): number {
  for (;;) {
    const al = random.upTo(10) + 2;
    if (stage >= 0x54) return al;
    if (al === 3) continue;
    if (stage >= 0x24 || (al !== 0x0b && al !== 6)) return al;
  }
}
/** loc_05344: the place on your map nearest to a position (the bigger of its distances, longitudes in 256ths). */
export function nearestKnown(mem: GameMemory, lon: number, lat: number): number {
  let best = 0xffff;
  let at = 0;
  for (const l of locations(mem)) {
    if (mem.u8(l.ds + 0x0a) & 0x80 || l.n >= EXTRA_FIRST) continue;
    const dx = Math.abs(s16(mem.u16(l.ds + 2) - lon)) >> 8;
    const dy = Math.abs(s16(mem.u16(l.ds + 4)) - s8(lat));
    const d = Math.max(dx, dy);
    if (d < best) {
      best = d;
      at = l.ds;
    }
  }
  return at;
}

/** For the map: a position as a fraction of the flat map (x 0..1 east, y 0..1 south). */
export function mapXY(lon: number, lat: number): { x: number; y: number } {
  return { x: (lon & 0xffff) / 0x10000, y: (s16(lat) + MAX_LAT + 0.5) / (2 * MAX_LAT + 1) };
}

export const isPackPlace = (l: LocationRec) => l.n >= EXTRA_FIRST;
