/**
 * The desert on foot, ported from DNCDPRG.EXE (CD v3.7; addresses in the
 * Cryogenic listing doc/DNCDPRG.lst).
 *
 * Out of a place. An exit 0xFC–0xFF of a location's first room
 * (ui_click_move_room @0x3F27 → loc_03FD2) takes you out on foot:
 * DS:0xE7 = 0, DS:0x114E = 0, DS:8 = DS:9 = 0xFF, and from the place's
 * position one step in direction −exit (1 north, 2 east, 3 south, 4 west).
 *
 * A step (loc_03FF5, loc_0B5CF) adds the word DS:[0x1454 + 2·dir] (0xFF00,
 * 0x0001, 0x0100, 0x00FF). Its high byte goes into DS:7, a fraction of a map
 * row that carries into the latitude DS:6 (kept within ±0x61); its low byte,
 * sign-extended, onto the longitude DS:4 (a map cell is about 165 of those
 * at the equator). So on foot you hardly move: you get back in by walking
 * back the way you came. With the fraction at 0, on a place's cell at its
 * exact longitude, you walk into its first room (loc_04002, as on landing).
 *
 * Walking (@0x3F49): each step outside counts in DS:0x4735 (not saved, back
 * to 0 when you get in somewhere) and in DS:0xF4 (saved, up to 0x14; the
 * hourly update takes one off, and from 0x10 Paul's face looks sunburnt,
 * loc_0917A). Once the step is drawn (loc_03723): from step 20, every 16
 * steps, the sun (QSUN.HSQ), a little longer each time; at step 68 you
 * collapse (DEAD3.HNM to the WORMSUIT music), five hours pass, and you wake
 * up in the last place you were in (DS:0x1150): a sietch's room 2, the
 * palace's room 10, elsewhere the first room. DS:0xE7 + 1 then, which the
 * people there may talk about (the first to speak sets it back to 0).
 *
 * The view (loc_0380C): on the last place's longitude, with the fraction
 * below its number of views, the place seen from that far (DS0..DS4,
 * DP1/DP0/DP2/DP3, VIL1..6 then DV1..4, DF1..4, DH0..3); anywhere else the
 * dunes DN20..DN38, or green ones (VG01..VG10) when the last place is green
 * (+0x0A bit 0) or a cell around you is (bits 0x30 = 0x10), picked by
 * ((latitude << 8 | fraction) ^ longitude) + 1 (loc_0384A).
 *
 * The menu (loc_02FAA): SEE DUNE MAP, CALL A WORM (from GameStage 0x4F),
 * WAIT FOR EVENING before hour 11 and WAIT FOR MORNING from then (@0x0F48,
 * @0x0F67: to hour 12, or to hour 0 of the next day).
 *
 * Longer walks (rebuilt game only). A profile's WORLD/DESERT.JSON can make a
 * step go whole map cells and change when you collapse; then you can walk
 * to another place. With the original's numbers nothing changes.
 */
import { passHours as hourly, reportText, worldOf, type HourReport } from "./hourly";
import { shipmentsCanStart, startShipments } from "./emperor";
import type { Dir } from "../codecs/roomGraph";
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { currentRecord, enterAt, enterPlace, headingTo, locationAtCell, MAX_LAT, moveTo, type TravelNote, type WorldMap } from "./travel";
import { LOCATION_BASE, LOCATION_SIZE, location, locations, type LocationRec, markPresent } from "./world";

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const s8 = (v: number) => ((v & 0xff) << 24) >> 24;

export const DESERT_PATH = "WORLD/DESERT.JSON";

/** How walking in the desert goes. */
export interface DesertRules {
  /** map cells a step goes; 0 = the original's steps (a fraction of a cell) */
  cellsPerStep: number;
  /** steps before you collapse (the sun comes 48, 32 and 16 steps before); null = never */
  collapseAfter: number | null;
}

export const ORIGINAL_DESERT: DesertRules = { cellsPerStep: 0, collapseAfter: 68 };
export const isOriginalDesert = (r: DesertRules) => r.cellsPerStep === 0 && r.collapseAfter === 68;
export const MAX_CELLS_PER_STEP = 8;
export const MAX_COLLAPSE = 10000;

/** WORLD/DESERT.JSON: `{"cellsPerStep": 1, "collapseAfter": 400}` (null = never). */
export function parseDesertRules(text: string): { rules: DesertRules; problems: string[] } {
  const problems: string[] = [];
  const rules = { ...ORIGINAL_DESERT };
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch (e) {
    return { rules, problems: [`${DESERT_PATH}: ${(e as Error).message}`] };
  }
  if (!j || typeof j !== "object" || Array.isArray(j)) return { rules, problems: [`${DESERT_PATH}: not an object`] };
  const o = j as Record<string, unknown>;
  if ("cellsPerStep" in o) {
    const v = o.cellsPerStep;
    if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_CELLS_PER_STEP) rules.cellsPerStep = v;
    else problems.push(`${DESERT_PATH}: cellsPerStep must be a whole number from 0 to ${MAX_CELLS_PER_STEP}`);
  }
  if ("collapseAfter" in o) {
    const v = o.collapseAfter;
    if (v === null) rules.collapseAfter = null;
    else if (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= MAX_COLLAPSE) rules.collapseAfter = v;
    else problems.push(`${DESERT_PATH}: collapseAfter must be a whole number from 1 to ${MAX_COLLAPSE}, or null`);
  }
  return { rules, problems };
}

export const desertRulesJson = (r: DesertRules) => JSON.stringify({ cellsPerStep: r.cellsPerStep, collapseAfter: r.collapseAfter }, null, 2) + "\n";

/** What the game keeps outside the save while you walk: DS:0x4735's count of steps. */
export interface DesertWalk {
  steps: number;
  /**
   * Where you've been since you left (rebuilt game only, for the mini-map):
   * DS:4 / DS:6 after each step, the place you left first.
   */
  trail: { dx: number; bx: number }[];
}
export const newDesertWalk = (): DesertWalk => ({ steps: 0, trail: [] });
export const MAX_TRAIL = 4096;

/** Outside and not flying: standing in the desert. */
export function onFoot(mem: GameMemory): boolean {
  return (mem.u16(6) & 0xff) !== 0x80 && !(mem.u8(0x11c9) & 3);
}

/**
 * The chapter from which you have stillsuits: the stillsuit maker's line
 * after "Here's some stillsuits for both of you" (DIALOGUE entry 113, record
 * 3) has action 12, the next chapter (GameStage 2–3 → 0x04), and Leto's
 * "We've got the stillsuits. Good work Paul!" is said from 0x04 on.
 */
export const STILLSUITS_STAGE = 0x04;

/** You have stillsuits (the meetings on foot, ours, only come from then on). */
export const hasStillsuits = (mem: GameMemory) => mem.u8(0x2a) >= STILLSUITS_STAGE;

/**
 * Paul reaches sietches with his mind: DS:0x1176 (how far, 1 at the start;
 * Jessica's lines raise it, loc_0A186, and the Water of Life makes it the
 * whole planet) is 2 or more. That's the game's own test before a troop
 * that isn't where you are answers you (@0x8731, @0x86D6, @0x87DF; the
 * distance is compared with it @0x7810). Our maps only hint at what's near
 * from then on.
 */
export const telepathy = (mem: GameMemory) => mem.u16(0x1176) >= 2;

/**
 * Paul has drunk the Water of Life and lived: DS:0x0A bit 1 (loc_02CCF
 * @0x2CCF sets it after Stilgar's offer when charisma is 100 or more; bit 3
 * = offered). From then on our foot map shows where quests start from afar.
 */
export const drankWaterOfLife = (mem: GameMemory) => (mem.u8(0x0a) & 2) !== 0;

/** bp = 1..4 as the four arrows give it (ui_click_room_up @0x3F15 …). */
export const DIR_NUMBER: Record<Dir, 1 | 2 | 3 | 4> = { up: 1, right: 2, down: 3, left: 4 };

/** DS:0x1454: a step's word by direction 1..4. */
export const FOOT_STEPS = [0, 0xff00, 0x0001, 0x0100, 0x00ff] as const;

/** loc_0B5CF: one step; dx = longitude, bx = fraction << 8 | latitude byte. */
export function footStep(dx: number, bx: number, ax: number): { dx: number; bx: number } {
  let bl = bx & 0xff;
  let bh = (bx >> 8) & 0xff;
  const ah = (ax >> 8) & 0xff;
  if (ah) {
    const sum = bh + ah;
    bh = sum & 0xff;
    const carry = sum > 0xff;
    if (ah < 0x80) {
      if (carry) {
        bl = (bl + 1) & 0xff;
        if (s8(bl) >= 0x62) {
          bl = (bl - 1) & 0xff;
          bh = (bh - ah) & 0xff;
        }
      }
    } else if (!carry) {
      bl = (bl - 1) & 0xff;
      if (s8(bl) <= -0x62) {
        bl = (bl + 1) & 0xff;
        bh = (bh - ah) & 0xff;
      }
    }
  }
  return { dx: (dx + s8(ax)) & 0xffff, bx: (bh << 8) | bl };
}

/** A longer step (rebuilt game only): whole cells, the longitude at a cell's start. */
function cellStep(map: WorldMap, dx: number, bx: number, dir: number, cells: number): { dx: number; bx: number } {
  let lat = s8(bx);
  let lon = dx;
  if (dir === 1 || dir === 3) lat = Math.max(-0x61, Math.min(0x61, lat + (dir === 1 ? -cells : cells)));
  else lon = (lon + Math.round(((dir === 2 ? cells : -cells) * 0x10000) / map.rowLength(lat))) & 0xffff;
  return { dx: map.snap(lon, lat), bx: lat & 0xff };
}

export interface DesertStep {
  /** the place you walked into */
  entered: LocationRec | null;
  /** the sun (QSUN.HSQ) this step: 1..4, how long it's shown; 0 = not now */
  sun: number;
  /** you collapsed: where you woke up, in which room, how long it took */
  rescued: { at: LocationRec; room: number; hours: number } | null;
  /** steps since you left (DS:0x4735) */
  steps: number;
  notes: TravelNote[];
}

/** loc_03FD2: out of a place's first room through an exit 0xFC–0xFF. */
export function stepOut(ctx: Ctx, map: WorldMap, exit: number, walk: DesertWalk, rules: DesertRules = ORIGINAL_DESERT): DesertStep | null {
  const { mem } = ctx;
  if ((mem.u16(6) & 0xff) !== 0x80 || exit < 0xfc || exit > 0xff) return null;
  const si = currentRecord(mem);
  if (!mem.has(si, LOCATION_SIZE)) return null;
  mem.set8(0x26, 0);
  mem.set8(0xe7, 0);
  const dir = -exit & 0xff;
  mem.set16(0x114e, 0);
  const dx = mem.u16(si + 2);
  const bx = mem.u16(si + 4) & 0xff;
  mem.set8(8, 0xff);
  mem.set8(9, 0xff);
  walk.trail = [{ dx, bx }];
  return move(ctx, map, dx, bx, dir, walk, rules, false);
}

/** @0x3F49: a step in the desert (direction 1 north, 2 east, 3 south, 4 west). */
export function walkDesert(ctx: Ctx, map: WorldMap, dir: 1 | 2 | 3 | 4, walk: DesertWalk, rules: DesertRules = ORIGINAL_DESERT): DesertStep | null {
  const { mem } = ctx;
  if (!onFoot(mem)) return null;
  mem.set8(0x26, 0);
  walk.steps = rules.collapseAfter === null || rules.collapseAfter <= 0x7f ? Math.min(walk.steps + 1, 0x7f) : walk.steps + 1;
  if (mem.u8(0xf4) < 0x14) mem.set8(0xf4, mem.u8(0xf4) + 1);
  return move(ctx, map, mem.u16(4), mem.u16(6), dir, walk, rules, true);
}

function move(ctx: Ctx, map: WorldMap, dx0: number, bx0: number, dir: number, walk: DesertWalk, rules: DesertRules, counted: boolean): DesertStep {
  const { mem } = ctx;
  const notes: TravelNote[] = [];
  let entered: LocationRec | null = null;
  if (rules.cellsPerStep > 0) {
    const { dx, bx } = cellStep(map, dx0, bx0, dir, rules.cellsPerStep);
    const l = map.cells[map.cell(dx, s8(bx))] & 0x40 ? locationAtCell(mem, map.cell(dx, s8(bx))) : null;
    if (l) {
      enterPlace(ctx, l, notes);
      entered = l;
    } else moveTo(mem, dx, bx);
  } else {
    const { dx, bx } = footStep(dx0, bx0, FOOT_STEPS[dir]);
    if (bx >> 8) moveTo(mem, dx, bx);
    else entered = enterAt(ctx, map, dx, s8(bx), notes);
  }
  if (entered) {
    walk.steps = 0;
    return { entered, sun: 0, rescued: null, steps: 0, notes };
  }
  walk.trail.push({ dx: mem.u16(4), bx: mem.u16(6) });
  if (walk.trail.length > MAX_TRAIL) walk.trail.splice(1, walk.trail.length - MAX_TRAIL);
  let sun = 0;
  let rescued: DesertStep["rescued"] = null;
  const steps = walk.steps;
  const end = rules.collapseAfter;
  if (counted && end !== null) {
    const k = (end - walk.steps) / 16;
    if (Number.isInteger(k) && k >= 0 && k <= 3) sun = 4 - k;
    if (sun === 4) rescued = collapse(ctx, map, walk, notes);
  }
  return { entered: null, sun, rescued, steps, notes };
}

/**
 * @0x3757: you collapse. DEAD3.HNM to the WORMSUIT music, five hours
 * (loc_00FD9), then you're back in the last place you were in (@0x401F) and
 * in its room 2 (a sietch), 10 (the palace) or 1; DS:0xE7 + 1.
 */
function collapse(ctx: Ctx, map: WorldMap, walk: DesertWalk, notes: TravelNote[]): NonNullable<DesertStep["rescued"]> | null {
  const { mem } = ctx;
  notes.push({ text: "you collapse: DEAD3.HNM to the WORMSUIT music (the music isn't played)", rebuilt: true });
  passHours(ctx, 5, notes, map);
  let at = recordAt(mem, mem.u16(0x1150));
  if (!at) {
    at = nearestPlaces(mem, map, 1)[0]?.place ?? location(mem, 1);
    if (!at) return null;
    notes.push({ text: `DS:0x1150 doesn't name a place, so you wake up at the nearest one on the map, ${at.name}`, rebuilt: false });
  }
  walk.steps = 0;
  enterPlace(ctx, at, notes);
  const kind = mem.u8(at.ds + 8);
  const room = kind === 0x20 ? 10 : kind < 0x21 ? 2 : 1;
  if (room !== 1) {
    moveTo(mem, (kind << 8) | room, mem.u16(6));
    markPresent(mem);
  }
  mem.set8(0xe7, mem.u8(0xe7) + 1);
  mem.set8(0x1a, 1);
  return { at, room, hours: 5 };
}

/** loc_00FD9: `n` hours pass, each with the hourly update (engine/hourly.ts); what happened goes to the notes. */
export function passHours(ctx: Ctx, n: number, notes: TravelNote[], map?: WorldMap | null): HourReport | null {
  if (n <= 0) return null;
  const r = hourly(ctx, n, map ?? worldOf(ctx.mem));
  notes.push(...hourNotes(r));
  return r;
}

/** An hour report as travel notes: what happened, then what isn't rebuilt. */
export function hourNotes(r: HourReport): TravelNote[] {
  const out: TravelNote[] = [{ text: reportText(r), rebuilt: true }];
  for (const t of r.notRebuilt) out.push({ text: t, rebuilt: false });
  return out;
}

/** The location whose record is at DS:`di`. */
function recordAt(mem: GameMemory, di: number): LocationRec | null {
  const n = (di - LOCATION_BASE) / LOCATION_SIZE;
  return di && Number.isInteger(n) ? location(mem, n) : null;
}

/** The desert menu's waiting command: WAIT FOR EVENING (COMMAND 164) before hour 11, WAIT FOR MORNING (165) from then. */
export function waitCommand(mem: GameMemory): { cmd: 164 | 165; to: "evening" | "morning" } {
  return (mem.u16(2) & 15) < 11 ? { cmd: 164, to: "evening" } : { cmd: 165, to: "morning" };
}

/**
 * @0x0F48 / @0x0F67: wait until hour 12, or hour 0 of the next day. In
 * chapter 0x14 waiting also moves the idle clock on (loc_00F84: DS:0xDC5A −
 * 1000), so if Paul is alone the Emperor's shipments start at once
 * (loc_02BA1 → loc_01071, engine/emperor.ts).
 */
export function waitFor(ctx: Ctx, to: "evening" | "morning"): { hours: number; notes: TravelNote[]; report: HourReport | null; started?: boolean } {
  const { mem } = ctx;
  const notes: TravelNote[] = [];
  const t = mem.u16(2);
  const hour = t & 15;
  if (to === "evening" ? hour >= 12 : hour < 11) return { hours: 0, notes, report: null };
  const target = to === "evening" ? (t & 0xfff0) | 0x0c : (t & 0xfff0) + 0x10;
  const chapter14 = mem.u8(0x2a) === 0x14;
  const hours = (target - t) & 0xffff;
  const report = passHours(ctx, hours, notes);
  if (chapter14 && shipmentsCanStart(mem)) {
    for (const text of startShipments(ctx)) notes.push({ text, rebuilt: true });
    return { hours, notes, report, started: true };
  }
  if (chapter14 && mem.u16(0x10)) notes.push({ text: "Paul must be alone out here for the story to go on (nobody following you, DS:0x10)", rebuilt: true });
  return { hours, notes, report };
}

/** CALL A WORM: offered from GameStage 0x4F (@0x2FBA). Riding a worm isn't rebuilt. */
export const canCallWorm = (mem: GameMemory) => mem.u8(0x2a) >= 0x4f;

/** Resource names the desert uses (the table at DS:0x31FF). */
const RESOURCE: Record<number, string> = { 0x22: "QSUN.HSQ" };
["DS0", "DS1", "DS2", "DS3", "DS4"].forEach((n, i) => (RESOURCE[0x3c + i] = n + ".HSQ"));
for (let i = 0; i < 19; i++) RESOURCE[0x42 + i] = `DN${20 + i}.HSQ`;
["DP1", "DP0", "DP2", "DP3", "DF1", "DF2", "DF3", "DF4", "VIL1", "VIL2", "VIL3", "VIL4", "VIL5", "VIL6", "DV1", "DV2", "DV3", "DV4", "DH0", "DH1", "DH2", "DH3"].forEach(
  (n, i) => (RESOURCE[0x72 + i] = n + ".HSQ"),
);
for (let i = 0; i < 10; i++) RESOURCE[0x88 + i] = `VG${String(i + 1).padStart(2, "0")}.HSQ`;
export const resourceName = (n: number) => RESOURCE[n] ?? null;
export const SUN_PICTURE = "QSUN.HSQ";
export const COLLAPSE_VIDEO = "DEAD3.HNM";

/** DS:0x1972 (+ calc_SAL_index @0x5E4F): a place's first view, and DS:0x1977 how many. */
const VIEWS = [
  { first: 0x3c, count: 5 },
  { first: 0x72, count: 4 },
  { first: 0x7f, count: 5 },
  { first: 0x76, count: 4 },
  { first: 0x84, count: 4 },
];
const viewsOf = (kind: number) => VIEWS[kind < 0x20 ? 0 : kind < 0x21 ? 1 : kind < 0x28 ? 2 : kind < 0x30 ? 3 : 4];

export interface DesertView {
  /** the picture (a 320 × 152 backdrop, coloured by the sky) */
  file: string;
  /** the place in view, and how far (0 = right in front) */
  place: LocationRec | null;
  distance: number | null;
  /** green dunes */
  green: boolean;
}

/** loc_0380C: what you see in the desert. */
export function desertView(mem: GameMemory, map: WorldMap, rules: DesertRules = ORIGINAL_DESERT): DesertView {
  const si = mem.u16(0x1150);
  const last = recordAt(mem, si);
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  if (last) {
    const v = viewsOf(mem.u8(si + 8));
    let al = -1;
    if ((bx & 0xff) === 0x80) al = 0;
    else if (dx === mem.u16(si + 2)) al = rules.cellsPerStep > 0 ? s8(bx) - s16(mem.u16(si + 4)) : bx >> 8;
    if (al >= 0 && al < v.count) {
      let res = v.first + al;
      if (res === 0x7f) res = 0x7f + (mem.u8(si) >> 1) - 5;
      const file = resourceName(res);
      if (file) return { file, place: last, distance: al, green: false };
    }
  }
  const lat = s8(bx);
  const cell = map.cell(dx, lat);
  let green = !!last && !!(mem.u8(si + 0x0a) & 1);
  for (let c = cell - 1; c <= cell + 2 && !green; c++) if (((map.cells[c] ?? 0) & 0x30) === 0x10) green = true;
  const key = ((((bx & 0xff) << 8) | ((bx >> 8) & 0xff)) ^ dx) + 1;
  const res = green ? 0x88 + ((key & 0xffff) % 10) : 0x42 + ((key & 0xffff) % 19);
  return { file: resourceName(res)!, place: null, distance: null, green };
}

/** Where you are on the map: the longitude, and the latitude row (a place's own when inside). */
export function position(mem: GameMemory): { lon: number; lat: number } {
  const lon = mem.u16(4);
  const lat = (mem.u16(6) & 0xff) === 0x80 ? s16(mem.u16(currentRecord(mem) + 4)) : s8(mem.u16(6));
  return { lon, lat };
}

/** How far a place is from (lon, lat), in map cells (rebuilt game only, to find your way). */
export function cellsTo(mem: GameMemory, map: WorldMap, l: LocationRec, lon: number, lat: number): number {
  const plon = mem.u16(l.ds + 2);
  const plat = s16(mem.u16(l.ds + 4));
  const rowLen = map.rowLength(Math.round((plat + lat) / 2));
  const dxCells = (s16(plon - lon) * rowLen) / 0x10000;
  return Math.round(Math.hypot(dxCells, plat - lat));
}

/** For finding your way (rebuilt game only): the places on the map nearest to you, in map cells. */
export function nearestPlaces(mem: GameMemory, map: WorldMap, n = 3): { place: LocationRec; cells: number; heading: number | null }[] {
  const { lon, lat } = position(mem);
  const out: { place: LocationRec; cells: number; heading: number | null }[] = [];
  for (const l of locations(mem)) {
    if (l.status & 0x80) continue;
    out.push({ place: l, cells: cellsTo(mem, map, l, lon, lat), heading: headingTo(lon, lat, mem.u16(l.ds + 2), s16(mem.u16(l.ds + 4))) });
  }
  return out.sort((a, b) => a.cells - b.cells).slice(0, n);
}

/** A heading byte (0 = north, 0x40 = east) as a compass word. */
export function compass(heading: number | null): string {
  if (heading === null) return "here";
  return ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"][Math.round((heading & 0xff) / 32) & 7];
}

export { MAX_LAT };
