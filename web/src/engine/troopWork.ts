/**
 * The troops' hour (loc_06C6F, called by the hourly update loc_01B23), with
 * what it needs: the jobs (the table @0x6C26), troops on the move
 * (loc_08308) and arriving (loc_08357), the battles at a place (loc_05098,
 * the attack job @0x739E), places taken (loc_07429 / loc_07443) and taken
 * back (loc_074B6), vegetation (loc_06515), and the job and move primitives
 * the troop orders use (loc_06ACB, loc_06C15, loc_084A6, loc_08604).
 *
 * Every troop 1–67 (DS:0x8AA, 27 bytes) that works for you (+3 < 0x80, not
 * +3 bit 0x20) does, each hour:
 *
 *   +0x12 & 0x430   resting: only moves; once DS:0xFA (an ecology troop
 *                   worked last hour) its +0x12 bits 0x30 clear and it works
 *   +0x1A < 0x14    a troop this small joins the smallest of yours at its
 *                   place that has room (loc_06D19)
 *   +3 bit 0x40     on the move: 4 steps (8 with an ornithopter), arriving
 *                   within 7 cells (not the troop you're talking to, DS:0x1954)
 *   else            its job (+3 & 0x0F): 0 mining, 1 prospecting, 4 army
 *                   training, 5 espionage, 6 attack, 8 ecology, 9 a
 *                   wind-trap, 0x0A bulbs; then every 64 hours the skills of
 *                   the lines it left behind wear (loc_06D7B)
 *
 * and on a new day (DS:0x1174's day ≠ DS:2's) the day's part (loc_06E20).
 * DS:0xFA then = 0xFF when an ecology troop worked.
 *
 * Place record bits (+0x0A): 0x01 green started, 0x02 the Harkonnens are
 * attacking it, 0x04 Harkonnen agents found, 0x08 a fortress taken (a sietch
 * two days later), 0x20 a wind-trap, 0x40 prospected, 0x80 not found.
 * loc_05D36 (the carry) = a sietch, or a fortress you hold.
 *
 * Not rebuilt here: the Harkonnens' own moves (hours 3 and 4: loc_020A4,
 * loc_01F64), the battle where you are (loc_0503C, [46D9h]) and the final
 * scenes once the palace falls (DS:0xC2 counts them).
 */
import type { GameMemory } from "./memory";
import type { Ctx } from "./lines";
import { freeEquipment, type WorldMap } from "./travel";
import { forces, motivation, pickedTroop, placeVars, production, PROSPECTORS, troopDs, troopForce } from "./troopTalk";
import { addNews, increaseCharisma, setGamePhase } from "./story";
import { random } from "./random";
import { endGame } from "./ending";
import { location, LOCATION_BASE, LOCATION_SIZE } from "./world";

const s8 = (v: number) => ((v & 0xff) ^ 0x80) - 0x80;
const s16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

/** The troops the hour goes through (`cmp si, 0FBBh`): ids 1–67. */
export const TROOPS_FIRST = 0x8aa;
export const TROOPS_END = 0xfbb;
const TROOP_SIZE = 27;
/** loc_066B1: where a troop that's gone points (+4). */
export const GONE = 0xfbc;
/** The prospectors' record (si = 0x8E0). */
export const PROSPECTORS_DS = troopDs(PROSPECTORS);
/** DS:0x11D3: the prospectors' next three places. */
export const PROSPECTOR_ROUTE = 0x11d3;
/** loc_084A6: the steps a troop makes the moment it's sent. */
export const FIRST_STEPS = 7;
/** The Harkonnens' palace (place 2, DS:0x11C). */
export const HARKONNEN_PALACE = 0x11c;
/** Bit of item i (0 harvester … 6 bulb) in a troop's +0x19. */
export const ITEM_BIT = (i: number) => 0x80 >> i;

// ---------------------------------------------------------------------------
// What happened.

export type WorkKind =
  | "spice"
  | "prospected"
  | "skill"
  | "arrived"
  | "settled"
  | "found"
  | "news"
  | "taken"
  | "lost"
  | "battle"
  | "retaken"
  | "windtrap"
  | "green"
  | "merged"
  | "worm"
  | "item"
  | "stopped"
  | "sietch"
  | "spied"
  | "emperor"
  | "raid";

export interface WorkEvent {
  kind: WorkKind;
  /** the troop's id (0 for a place's event) */
  troop: number;
  /** the place's record (DS address), 0 when none */
  place: number;
  text: string;
}

export interface WorkLog {
  /** DS:0xA0 added (tens of kilograms) */
  spice: number;
  events: WorkEvent[];
  /** what the hour would do that isn't rebuilt */
  notRebuilt: Set<string>;
}

export const newLog = (): WorkLog => ({ spice: 0, events: [], notRebuilt: new Set() });

/** A place's name ("Tabr-Timin"), or its record. */
export function placeName(mem: GameMemory, di: number): string {
  const n = (di - LOCATION_BASE) / LOCATION_SIZE;
  const l = Number.isInteger(n) && n > 0 ? location(mem, n) : null;
  return l?.name ?? `the place at DS:0x${di.toString(16).toUpperCase()}`;
}

const idOf = (t: number) => Math.floor((t - TROOPS_FIRST) / TROOP_SIZE) + 1;

function note(log: WorkLog | undefined, _mem: GameMemory, kind: WorkKind, t: number, di: number, what: string): void {
  if (!log) return;
  const who = t ? `troop ${idOf(t)}` : "";
  log.events.push({ kind, troop: t ? idOf(t) : 0, place: di, text: who ? `${who} ${what}` : what });
}

// ---------------------------------------------------------------------------
// Runtime values the game keeps past the saved data.

interface Runtime {
  /** [46E1h]: what was left of the spice under 10 */
  spiceLeft: number;
  /** CS:0x65B4: the green cells' drift (loc_065B6), starting at 1 */
  drift: number;
}
const runtimes = new WeakMap<GameMemory, Runtime>();
function rt(mem: GameMemory): Runtime {
  let r = runtimes.get(mem);
  if (!r) runtimes.set(mem, (r = { spiceLeft: 0, drift: 1 }));
  return r;
}

// ---------------------------------------------------------------------------
// The places' troops.

const yours = (mem: GameMemory, t: number) => mem.u8(t + 3) < 0x80;

/** loc_06603: every troop at the place (its +9, then each one's +1, read after the callback). */
export function eachAt(mem: GameMemory, di: number, cb: (t: number) => void): void {
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < 80; guard++) {
    const t = troopDs(id);
    if (!mem.has(t, TROOP_SIZE)) return;
    cb(t);
    id = mem.u8(t + 1);
  }
}

/** loc_0661D: those working for you. */
export function eachYoursAt(mem: GameMemory, di: number, cb: (t: number) => void): void {
  eachAt(mem, di, (t) => {
    if (yours(mem, t)) cb(t);
  });
}

/** The original's place records (DS:0x100, until the byte 0xFF). */
function* placeRecords(mem: GameMemory): Generator<number> {
  for (let di = 0x100; mem.has(di, LOCATION_SIZE) && mem.u8(di) !== 0xff; di += LOCATION_SIZE) yield di;
}

/** loc_05D36's carry: a sietch, or a fortress you hold (+0x0A bit 8). */
export const sietchOrHeld = (mem: GameMemory, di: number) => mem.u8(di + 8) < 0x28 || !!(mem.u8(di + 0x0a) & 8);

/** loc_040AE: the place's number as DS:6 holds it (0x80 | n << 8). */
const placeWord = (di: number) => ((((di - 0x100) / LOCATION_SIZE + 1) & 0xff) << 8) | 0x80;

/** loc_0858C: the troop leaves its place's list (+9 the first, +1 the next). */
export function leavePlace(mem: GameMemory, t: number): void {
  const id = mem.u8(t);
  const di = mem.u16(t + 4);
  if (!(mem.u8(t + 3) & 0x40)) {
    if (mem.u8(di + 9) === id) {
      mem.set8(di + 9, mem.u8(t + 1));
      mem.set8(t + 1, 0);
      return;
    }
    let cur = mem.u8(di + 9);
    for (let guard = 0; cur && guard < 80; guard++) {
      const si = troopDs(cur);
      const next = mem.u8(si + 1);
      if (next === id) {
        mem.set8(si + 1, mem.u8(t + 1));
        break;
      }
      cur = next;
    }
  }
  mem.set8(t + 1, 0);
}

/**
 * loc_0851F: the troop joins the end of its place's list and takes the first
 * free slot round it (+2: 1–8 for the Fremen, 9 on for the Harkonnens, as
 * the figures on the map stand). Returns the slot.
 */
export function joinPlace(mem: GameMemory, t: number): number {
  const id = mem.u8(t);
  const di = mem.u16(t + 4);
  const hark = !!(mem.u16(t + 0x10) & 0x80);
  if (!mem.u8(di + 9)) {
    mem.set8(di + 9, id);
    const slot = hark ? 9 : 1;
    mem.set8(t + 2, slot);
    return slot;
  }
  const used = new Uint8Array(30);
  let last = 0;
  let cur = mem.u8(di + 9);
  for (let guard = 0; cur && guard < 80; guard++) {
    const si = troopDs(cur);
    const s = mem.u8(si + 2);
    if (s >= 1 && s <= 30) used[s - 1] = 0xff;
    last = si;
    cur = mem.u8(si + 1);
  }
  if (last) mem.set8(last + 1, id);
  let slot = 0;
  for (let k = hark ? 8 : 0; k < 30; k++) {
    slot = k + 1;
    if (!used[k]) break;
  }
  mem.set8(t + 2, slot);
  return slot;
}

/**
 * loc_066CE (@0x9620, the Fremen chief's "come with me"): a Fremen troop
 * that doesn't work for you yet (+3 bit 0x80) joins you. One more troop
 * (DS:0x28; at DS:0x1178 the story moves to 0x4C, which needs the talk's
 * context: the caller's, told by the result), charisma + 1, its job
 * "waiting for orders" (+3 = (+3 & 0x20) | 2), its time restarted
 * (loc_06B25), +0x14 = today (get_ingame_day_q); the first troop at its
 * place claims the area round it for the Fremen (+0x0B 0 → 2, loc_0644E).
 * Returns false when the troop isn't one that can join, else whether
 * DS:0x28 reached DS:0x1178.
 */
export function recruitTroop(mem: GameMemory, map: WorldMap | null, t: number): { joined: boolean; story: boolean } {
  if (!(mem.u8(t + 3) & 0x80) || mem.u8(t + 0x10) & 0x80) return { joined: false, story: false };
  const n = (mem.u8(0x28) + 1) & 0xff;
  mem.set8(0x28, n);
  const story = n >= mem.u8(0x1178);
  charismaUp(mem, 1);
  mem.set8(t + 3, (mem.u8(t + 3) & 0x20) | 2);
  restartJob(mem, t);
  mem.set8(t + 0x14, (mem.u16(2) >> 4) & 0xff);
  const di = mem.u16(t + 4);
  if (mem.has(di, 0x1c) && !mem.u8(di + 0x0b)) {
    mem.set8(di + 0x0b, 2);
    claimArea(mem, map, di, 0x20, 2);
  }
  return { joined: true, story };
}

/** loc_066B1: the troop is gone (out of its list, +4 = 0xFBC, +3 = 0xA0, no one left). */
export function removeTroop(mem: GameMemory, t: number): void {
  leavePlace(mem, t);
  mem.set16(t + 4, GONE);
  mem.set8(t + 3, 0xa0);
  mem.set8(t + 0x1a, 0);
}

/** loc_07F75: its equipment no longer counted at the place it leaves. */
export function takeEquipment(mem: GameMemory, t: number, di: number): void {
  const e = mem.u8(t + 0x19);
  for (let i = 0; i < 7; i++) if (e & ITEM_BIT(i)) mem.set8(di + 0x14 + i, Math.max(0, mem.u8(di + 0x14 + i) - 1));
}

/** loc_07F5F: its equipment counted at the place it comes to. */
function bringEquipment(mem: GameMemory, t: number, di: number): void {
  const e = mem.u8(t + 0x19);
  for (let i = 0; i < 7; i++) if (e & ITEM_BIT(i)) mem.set8(di + 0x14 + i, mem.u8(di + 0x14 + i) + 1);
}

// ---------------------------------------------------------------------------
// Skills, motivation, charisma.

/** loc_06EDD: skill bx (0 spice, 1 army, 2 ecology) + al, at most 0x5F; +0x10's low bits note which one rose a level. */
export function skillUp(mem: GameMemory, t: number, bx: number, al: number): boolean {
  const dl = mem.u8(t + 0x16 + bx);
  let v = (al + dl) & 0xff;
  if (v > 0x5f) v = 0x5f;
  mem.set8(t + 0x16 + bx, v);
  if (!((v ^ dl) & 0xf0)) return false;
  mem.set8(t + 0x10, (mem.u8(t + 0x10) & 0xfc) | (bx + 1));
  return true;
}

/** loc_06F48: motivation + al, at most 100. */
export function motivationUp(mem: GameMemory, t: number, al: number): void {
  let v = (mem.u8(t + 0x15) + al) & 0xff;
  if (v > 0x64) v = 0x64;
  mem.set8(t + 0x15, v);
}

/** loc_07085: it can't work (+3 bit 0x10). */
const stop = (mem: GameMemory, t: number) => mem.set8(t + 3, mem.u8(t + 3) | 0x10);

/** decrease_troop_motivation @0x6F93: − al (not under 0); under 5 it's 4 and the troop stops (+0x12 bit 0x20). */
export function motivationDown(mem: GameMemory, t: number, al: number): void {
  let v = mem.u8(t + 0x15) - al;
  if (v < 0) v = 0;
  mem.set8(t + 0x15, v);
  if (v < 5) {
    mem.set8(t + 0x15, 4);
    stop(mem, t);
    mem.set16(t + 0x12, mem.u16(t + 0x12) | 0x20);
  }
}

/** loc_06F56: every troop working for you + al motivation. */
export function allMotivationUp(mem: GameMemory, al: number): void {
  for (let t = TROOPS_FIRST; t < TROOPS_END; t += TROOP_SIZE) if (!(mem.u8(t + 3) & 0xa0)) motivationUp(mem, t, al);
}

/** increase_charisma_by_al @0x6F78 on memory alone (story.ts increaseCharisma notes it too): up to 0xC8; every 4 points raise your troops' motivation. */
export function charismaUp(mem: GameMemory, by: number): void {
  const ah = mem.u8(0x29);
  let al = (by + ah) & 0xff;
  if (al > 0xc8) al = 0xc8;
  mem.set8(0x29, al);
  const step = (((al & 0xfc) - (ah & 0xfc)) & 0xff) >> 2;
  if (step) allMotivationUp(mem, step);
}

/** loc_06FB0: charisma − al (at least 1); every 4 points lost lower your troops' motivation. */
export function charismaDown(mem: GameMemory, by: number): void {
  const old = mem.u8(0x29);
  let al = old - by;
  if (al <= 0) al = 1;
  mem.set8(0x29, al);
  const step = (((old & 0xfc) - (al & 0xfc)) & 0xff) >> 2;
  if (!step) return;
  for (let t = TROOPS_FIRST; t < TROOPS_END; t += TROOP_SIZE) if (!(mem.u8(t + 3) & 0xa0)) motivationDown(mem, t, step);
}

/** loc_0668F: the troop is lost (not counted, its equipment gone, the time noted), charisma − 4. */
function lose(ctx: Ctx, t: number, log?: WorkLog): void {
  const { mem } = ctx;
  if (mem.u8(t + 3) & 0x20 || mem.u8(t + 0x10) & 0x80) return;
  mem.set8(t + 3, mem.u8(t + 3) | 0x20);
  mem.set8(t + 0x19, 0);
  mem.set16(t + 0x0a, mem.u16(2));
  charismaDown(mem, 4);
  note(log, mem, "lost", t, mem.u16(t + 4), `is lost at ${placeName(mem, mem.u16(t + 4))}`);
}

// ---------------------------------------------------------------------------
// The job (loc_06A89, loc_06ACB, loc_06C15).

/** loc_0693B: the troop's line of work (0 spice, 1 army, 2 ecology). */
export const lineOfWork = (mem: GameMemory, t: number) => (mem.u8(t + 3) & 0x0f) >> 2;

/** loc_06B25: the job starts now (its time, production and search reset). */
export function restartJob(mem: GameMemory, t: number): void {
  mem.set16(t + 0x0a, mem.u16(2));
  mem.set16(t + 0x0c, 0);
  mem.set16(t + 0x0e, 0);
}

/** loc_06BB6: +3 bit 0x10 = the carry; the job restarts when it can again. */
function canWork(mem: GameMemory, t: number, carry: boolean): boolean {
  const was = mem.u8(t + 3) & 0x10;
  if ((carry ? 0x10 : 0) !== was) {
    mem.set8(t + 3, mem.u8(t + 3) ^ 0x10);
    if (was) restartJob(mem, t);
  }
  return carry;
}

/** loc_06B96: mining needs no +0x10 0x200 / +0x12 0x30, spice, and the place prospected, not green. */
const miningCheck = (mem: GameMemory, t: number, di: number) =>
  canWork(mem, t, !!(mem.u16(t + 0x10) & 0x200) || !!(mem.u16(t + 0x12) & 0x30) || mem.u8(di + 0x12) < 1 || ((mem.u8(di + 0x0a) ^ 0x40) & 0x41) !== 0);
/** loc_06B8A: prospecting a place neither prospected nor green. */
const prospectCheck = (mem: GameMemory, t: number, di: number) => canWork(mem, t, (mem.u8(di + 0x0a) & 0x41) !== 0);
/** loc_06BD7: ecology needs no +0x12 0x30, water, a wind-trap and a bulb. */
const ecologyCheck = (mem: GameMemory, t: number, di: number) =>
  canWork(mem, t, !!(mem.u16(t + 0x12) & 0x30) || mem.u8(di + 0x1b) < 1 || !(mem.u8(di + 0x0a) & 0x20) || !(mem.u8(t + 0x19) & 2));

/**
 * loc_06C15: whether the job can't be done (the carry), by the table @0x6BF5:
 * mining (loc_06B96), prospecting (loc_06B8A), ecology (loc_06BD7). Others can.
 */
export function workCheck(mem: GameMemory, t: number): boolean {
  const di = mem.u16(t + 4);
  const job = mem.u8(t + 3) & 0x0f;
  if (job === 0) return miningCheck(mem, t, di);
  if (job === 1) return prospectCheck(mem, t, di);
  if (job === 8) return ecologyCheck(mem, t, di);
  return false;
}

/**
 * loc_06ACB: the troop takes job `cl` (a whole +3 byte when putting one
 * back): ecology at DS:0x7C8 without bulbs is bulb growing (0x0A); its
 * flags reset, +0x10 bit 0x100 = it can work, the job's time restarts and
 * +0x12 notes the line of work (0x2000 << line) unless it's waiting.
 */
export function applyJob(mem: GameMemory, t: number, cl: number): void {
  if ((mem.u8(t + 3) & 0x0f) === cl) return;
  forceJob(mem, t, cl);
}

/** loc_06AD4: applyJob without the compare (a job taken again). */
export function forceJob(mem: GameMemory, t: number, cl: number): void {
  const di = mem.u16(t + 4);
  let job = cl & 0xff;
  if (job === 8 && di === 0x7c8 && mem.u8(di + 0x1a) === 0) job = 0x0a;
  mem.set8(t + 3, job);
  mem.set8(t + 0x12, mem.u8(t + 0x12) & 0xcf);
  mem.set16(t + 0x10, mem.u16(t + 0x10) & 0xfeff);
  if (!workCheck(mem, t)) mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x100);
  restartJob(mem, t);
  if (mem.u8(t + 3) !== 2) mem.set16(t + 0x12, mem.u16(t + 0x12) | ((0x2000 << lineOfWork(mem, t)) & 0xffff));
}

/** loc_06AC5: back to its line's first job (0 / 4 / 8). */
export const backToLine = (mem: GameMemory, t: number) => applyJob(mem, t, mem.u8(t + 3) & 0xfc);

// ---------------------------------------------------------------------------
// The map's cells (bits 0x30: 0x10 green, 0x20 the Fremen's, 0x30 the Harkonnens'; 0x40 a place).

/** A cell's byte written to the map and to the save's packed bits. */
function setCell(mem: GameMemory, map: WorldMap, i: number, v: number): void {
  if (i < 0 || i >= map.cells.length) return;
  map.cells[i] = v & 0xff;
  const bits = mem.mapBits();
  if (bits && i >> 2 < bits.length) {
    const shift = 6 - 2 * (i & 3);
    bits[i >> 2] = (bits[i >> 2] & ~(3 << shift)) | (((v >> 4) & 3) << shift);
  }
}

/**
 * loc_064B2: the game's disc of radius r, as spans (row, first column, count)
 * relative to the centre, each given for a row and its mirror (loc_064EF).
 */
export function disc(r: number, span: (row: number, x: number, n: number) => void): void {
  let cx = r & 0xffff;
  let bx = -cx & 0xffff;
  let dx = 0;
  let di = 0;
  let si = (cx - 1) & 0xffff;
  let ax = cx;
  let bp = 0;
  const call = () => {
    const n = (dx - di + 1) & 0xffff;
    span(s16(bx), s16(di), n);
    span(s16(si), s16(di), n);
    bx = (bx + 1) & 0xffff;
    si = (si - 1) & 0xffff;
  };
  // The routine's labels, its jumps as the next label.
  let at = 0x64c6;
  for (let guard = 0; guard < 4096; guard++) {
    if (at === 0x64c3) {
      bp = (bp + 1) & 0xffff;
      dx = (dx + 1) & 0xffff;
      di = (di - 1) & 0xffff;
      at = 0x64c6;
    } else if (at === 0x64c6) {
      ax = (ax - bp) & 0xffff;
      if (!(ax & 0x8000)) {
        at = 0x64c3;
        continue;
      }
      call();
      ax = (ax + cx) & 0xffff;
      if (ax & 0x8000) {
        at = 0x64d5;
        continue;
      }
      cx = (cx - 1) & 0xffff;
      at = cx ? 0x64c3 : 0x64d5;
    } else if (at === 0x64d5) {
      bp = (bp + 1) & 0xffff;
      cx = (cx - 1) & 0xffff;
      at = 0x64de;
    } else if (at === 0x64d9) {
      dx = (dx + 1) & 0xffff;
      di = (di - 1) & 0xffff;
      ax = (ax - bp) & 0xffff;
      bp = (bp + 1) & 0xffff;
      at = 0x64de;
    } else if (at === 0x64de) {
      call();
      const sum = ax + cx;
      ax = sum & 0xffff;
      if (sum > 0xffff) {
        at = 0x64e9;
        continue;
      }
      cx = (cx - 1) & 0xffff;
      at = cx ? 0x64de : 0x64e9;
    } else {
      // 0x64E9
      cx = (cx - 1) & 0xffff;
      if (cx & 0x8000) return;
      at = 0x64d9;
    }
  }
}

/** The cells of a span (loc_0646F / loc_0653A): its row through map_func, the columns wrapping round. */
function spanCells(map: WorldMap, lon: number, lat: number, row: number, x: number, n: number, limit: number, fn: (cell: number) => void): void {
  const r = row + lat;
  if (r > limit || r < -limit) return;
  const { cell, column } = map.locate(lon, r);
  const len = map.rowLength(r);
  if (!len) return;
  let di = cell + x;
  let dx = column + x;
  while (dx < 0) {
    di += len;
    dx += len;
  }
  for (let k = 0; k < n; k++) {
    fn(di);
    di++;
    dx++;
    if (dx >= len) {
      dx -= len;
      di -= len;
    }
  }
}

/**
 * loc_0644E (0x20, radius +0x0B) / loc_06447 (0x30, radius cx): the area
 * round a place becomes the Fremen's or the Harkonnens' (green stays green).
 */
export function claimArea(mem: GameMemory, map: WorldMap | null, di: number, side: 0x20 | 0x30, r: number): void {
  if (!map) return;
  const lon = mem.u16(di + 2);
  const lat = s16(mem.u16(di + 4));
  disc(r, (row, x, n) =>
    spanCells(map, lon, lat, row, x, n, 0x5d, (c) => {
      const al = map.cells[c] ?? 0;
      if ((al & 0x30) === 0x10) return;
      setCell(mem, map, c, (al & 0xcf) | side);
    }),
  );
}

/** loc_0409A: the place whose cell (+6) this is. */
function placeOnCell(mem: GameMemory, cell: number): number {
  for (const di of placeRecords(mem)) if (mem.u16(di + 6) === cell) return di;
  return 0;
}

/**
 * loc_06515: green round a place (centre +0x0C lon, +0x0E lat, radius
 * +0x0B): every cell not green becomes the Fremen's, one in four of the
 * lower kinds ((cell & 0x0E) < 8, the pattern 0x44 rotated) green. A place
 * the green reaches loses its spice (+0x12 = 0), and a Harkonnen fortress
 * there is taken (loc_07443).
 */
export function spreadGreen(ctx: Ctx, map: WorldMap | null, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  if (!map) {
    log?.notRebuilt.add("the green spreading on the map (no map loaded)");
    return;
  }
  let pattern = 0x44;
  const lon = mem.u16(di + 0x0c);
  const lat = s8(mem.u8(di + 0x0e));
  const fortresses: number[] = [];
  disc(mem.u8(di + 0x0b), (row, x, n) =>
    spanCells(map, lon, lat, row, x, n, 0x56, (c) => {
      let al = map.cells[c] ?? 0;
      if ((al & 0x30) === 0x10) return;
      if (al & 0x40) {
        const p = placeOnCell(mem, c);
        if (p) {
          mem.set8(p + 0x12, 0);
          if (!sietchOrHeld(mem, p) && p >= 0x138) {
            mem.set8(p + 0x0a, mem.u8(p + 0x0a) & 0x7f);
            fortresses.push(p);
          }
        }
      }
      const ah = al & 0x0e;
      al = (al & 0xcf) | 0x20;
      if (ah < 8) {
        const carry = pattern & 0x80;
        pattern = ((pattern << 1) | (carry ? 1 : 0)) & 0xff;
        if (carry) al = (al & 0xcf) | 0x10;
      }
      setCell(mem, map, c, al);
    }),
  );
  for (const p of fortresses) {
    note(log, mem, "taken", 0, p, `the green reaches ${placeName(mem, p)}: the fortress is yours`);
    takeFortress(ctx, map, p);
  }
}

/**
 * loc_065B6 (each day, after the wind-traps): 0x46 times the drift (a
 * shift register, tap 0x402, kept in CS:0x65B4) picks a column of cells
 * 0x7FF apart; the green ones there go back to the Fremen's sand.
 */
export function greenDrift(mem: GameMemory, map: WorldMap | null): number {
  if (!map) return 0;
  const r = rt(mem);
  let si = r.drift;
  let n = 0;
  for (let k = 0; k < 0x46; k++) {
    const c = si & 1;
    si >>= 1;
    if (c) si ^= 0x402;
    for (let di = si; di < 0xc5f9 && di < map.cells.length; di += 0x7ff) {
      const al = map.cells[di];
      if ((al & 0x30) === 0x10) {
        setCell(mem, map, di, (al & 0xcf) | 0x20);
        n++;
      }
    }
  }
  r.drift = si;
  return n;
}

// ---------------------------------------------------------------------------
// Moving (loc_08604, loc_08308, loc_084A6).

/** rol word [DS:0], 1: the bit that decides a diagonal step (and a few chances). */
export function coin(mem: GameMemory): boolean {
  const v = mem.u16(0);
  const c = (v >> 15) & 1;
  mem.set16(0, ((v << 1) | c) & 0xffff);
  return !!c;
}

/**
 * loc_08604: a step towards +4 (lon, lat units of a cell: the row's
 * width DS:0x4880 and 1), null once within 7 cells both ways (there). The
 * longer way always moves a step, the other on a coin (rol DS:0), and a
 * longitude left under one step is closed at once.
 */
export function troopStep(mem: GameMemory, map: WorldMap, t: number): { dLon: number; dLat: number } | null {
  const di = mem.u16(t + 4);
  const lat = s16(mem.u16(t + 8));
  let bp = map.stepTable[Math.min(map.stepTable.length - 1, Math.abs(2 * lat) >> 1)] || 1;
  let bx = s16(mem.u16(di + 4) - mem.u16(t + 8));
  let sy = 1;
  if (bx < 0) {
    sy = -1;
    bx = -bx;
  }
  const dx = s16(mem.u16(di + 2) - mem.u16(t + 6));
  const lonSteps = Math.floor(Math.abs(dx) / bp);
  const latSteps = bx;
  if (lonSteps < latSteps) {
    if (latSteps < 7) return null;
    if (lonSteps === 0) return { dLon: dx, dLat: sy };
    if (dx < 0) bp = -bp;
    return coin(mem) ? { dLon: bp, dLat: sy } : { dLon: 0, dLat: sy };
  }
  if (lonSteps < 7) return null;
  let dLat = latSteps === 0 ? 0 : sy;
  if (dx < 0) bp = -bp;
  if (!coin(mem)) dLat = 0;
  return { dLon: bp, dLat };
}

/** loc_0686E…: where the troop's figure is while it goes (+6 lon, +8 lat). */
function stepTroop(mem: GameMemory, t: number, s: { dLon: number; dLat: number }): void {
  mem.set16(t + 6, (mem.u16(t + 6) + s.dLon) & 0xffff);
  mem.set16(t + 8, (mem.u16(t + 8) + s.dLat) & 0xffff);
}

/** loc_08313: up to `n` steps; there within them → loc_08357. Returns the steps made, or -1 when it arrived. */
function walk(ctx: Ctx, map: WorldMap, t: number, n: number, log?: WorkLog): number {
  for (let k = 0; k < n; k++) {
    const s = troopStep(ctx.mem, map, t);
    if (!s) {
      arrive(ctx, map, t, log);
      return -1;
    }
    stepTroop(ctx.mem, t, s);
  }
  return n;
}

/** loc_08308: an hour on the way: 4 steps, 8 with an ornithopter. */
export function moveTroop(ctx: Ctx, map: WorldMap, t: number, log?: WorkLog): number {
  return walk(ctx, map, t, ctx.mem.u8(t + 0x19) & 0x40 ? 8 : 4, log);
}

/** loc_08347: the prospectors' route moves up (DS:0x11D3 ← 0x11D5 ← 0x11D7 ← 0x11D9). */
function nextOnRoute(mem: GameMemory): void {
  mem.set16(PROSPECTOR_ROUTE, mem.u16(PROSPECTOR_ROUTE + 2));
  mem.set16(PROSPECTOR_ROUTE + 2, mem.u16(PROSPECTOR_ROUTE + 4));
  mem.set16(PROSPECTOR_ROUTE + 4, mem.u16(PROSPECTOR_ROUTE + 6));
}

/** loc_05098: the troops fighting at a place: cx the Harkonnens', dx yours attacking (job 6), not the lost. */
export function battleCount(mem: GameMemory, di: number): { cx: number; dx: number } {
  let cx = 0;
  let dx = 0;
  eachAt(mem, di, (s) => {
    if (mem.u8(s + 3) & 0x20) return;
    if (mem.u8(s + 0x10) & 0x80) cx++;
    else if (mem.u8(s + 3) === 6) dx++;
  });
  return { cx, dx };
}

export interface MoveResult {
  to: number;
  steps: number;
  /** it got there (and arrived: loc_08357) */
  there: boolean;
  /** what isn't rebuilt */
  notes: string[];
  events: WorkEvent[];
}

/**
 * loc_084A6: send the troop to `di`. The prospectors skip places of their
 * route they're at. On the move already: just the new +4 (a search turns
 * back to its line's job). Else: the troops at its place that were
 * waiting on it start again (loc_06EBF), it leaves the place's list; an
 * attacking troop leaving a place under attack may leave it to the
 * Harkonnens (loc_074B6), and one going to a sietch loses 3 motivation (or
 * stays, out of the list, when that sietch is under attack); then +3 bit
 * 0x40, +2 = 0, its equipment off the place, and 7 steps at once (unless
 * +0x10 bit 0x10), arriving if it gets there.
 */
export function sendTroop(ctx: Ctx, map: WorldMap, t: number, to: number, log: WorkLog = newLog()): MoveResult | null {
  const { mem } = ctx;
  let di = to;
  const result = (r: Omit<MoveResult, "notes" | "events">): MoveResult => ({ ...r, notes: [...log.notRebuilt], events: log.events });
  if (t === PROSPECTORS_DS) {
    for (let guard = 0; guard < 4; guard++) {
      const d = mem.u16(PROSPECTOR_ROUTE);
      if (d && mem.u16(t + 4) === d && !(mem.u8(t + 3) & 0x40)) nextOnRoute(mem);
      else break;
    }
    di = mem.u16(PROSPECTOR_ROUTE);
    if (!di) return null;
  }
  if (mem.u8(t + 3) & 0x40) {
    mem.set16(t + 4, di);
    if ((mem.u8(t + 3) & 3) === 3) mem.set8(t + 3, mem.u8(t + 3) & 0xfc);
    return result({ to: di, steps: 0, there: false });
  }
  const here = mem.u16(t + 4);
  // loc_06EBF: troops here whose work waited on this one (+0x12 bit 0x10) take their job again
  eachYoursAt(mem, here, (s) => {
    if (mem.u8(s + 0x12) & 0x10) forceJob(mem, s, mem.u8(s + 3) & 0x0f);
  });
  leavePlace(mem, t);
  if (mem.u8(t + 3) === 6) {
    if (mem.u8(here + 0x0a) & 2) {
      const b = battleCount(mem, here);
      if (b.cx && b.dx - 1 <= 0) retaken(ctx, map, here, log);
    }
    if (mem.u8(di + 8) < 0x28) {
      if (mem.u8(di + 0x0a) & 2) return result({ to: here, steps: 0, there: false });
      motivationDown(mem, t, 3);
    }
  }
  mem.set16(t + 4, di);
  mem.set8(t + 3, mem.u8(t + 3) | 0x40);
  mem.set8(t + 2, 0);
  takeEquipment(mem, t, here);
  let steps = 0;
  let there = false;
  if (!(mem.u8(t + 0x10) & 0x10)) {
    const n = walk(ctx, map, t, FIRST_STEPS, log);
    there = n < 0;
    steps = there ? 0 : n;
  }
  return result({ to: di, steps, there });
}

// ---------------------------------------------------------------------------
// Arriving (loc_08357).

/**
 * loc_083BC: the troop settles at its place (+4): in its list with a slot,
 * not moving, a ninth Fremen troop pushing a lost one out (loc_085CC), its
 * equipment counted there, its job taken again (loc_06AD4) unless it's
 * not yours.
 */
function settle(mem: GameMemory, t: number, log?: WorkLog): void {
  const di = mem.u16(t + 4);
  const slot = joinPlace(mem, t);
  mem.set8(t + 3, mem.u8(t + 3) & 0xbf);
  // loc_085CC
  if (!(mem.u16(t + 0x10) & 0x80) && slot > 8) {
    leavePlace(mem, t);
    let id = mem.u8(di + 9);
    for (let guard = 0; id && guard < 80; guard++) {
      const s = troopDs(id);
      id = mem.u8(s + 1);
      if (mem.u8(s + 0x10) & 0x80 || !(mem.u8(s + 3) & 0x20)) continue;
      removeTroop(mem, s);
      break;
    }
    joinPlace(mem, t);
  }
  bringEquipment(mem, t, di);
  const cl = mem.u8(t + 3);
  if (!(cl & 0x80)) forceJob(mem, t, cl & 0x0f);
  note(log, mem, "settled", t, di, `settles at ${placeName(mem, di)}`);
}

/** loc_083FD: your troops at the place go to battle (job 6); prospectors stop. */
export function allAttack(mem: GameMemory, di: number): void {
  eachYoursAt(mem, di, (s) => {
    if (mem.u8(s + 3) & 0x20) return;
    const job = mem.u8(s + 3) & 0x0f;
    if (job === 1) stop(mem, s);
    else if (job !== 6) applyJob(mem, s, 6);
  });
}

/**
 * loc_0841F: a search arrives. Back home (+0x0C): its line's first job and
 * it settles. At the place with the item: one left free there is taken
 * (+0x0E's high byte = the item's bit, cleared once it has it), and it
 * heads home, still on the move.
 */
function searchArrived(mem: GameMemory, t: number, log?: WorkLog): void {
  const di = mem.u16(t + 4);
  if (di === mem.u16(t + 0x0c)) {
    mem.set8(t + 3, mem.u8(t + 3) & 0xfc);
    settle(mem, t, log);
    return;
  }
  const free = freeEquipment(mem, di);
  let cx = mem.u16(t + 0x0e);
  const item = cx & 0xff;
  if (item < 7 && free[item]) {
    mem.set8(di + 0x14 + item, mem.u8(di + 0x14 + item) - 1);
    mem.set8(t + 0x19, mem.u8(t + 0x19) | (cx >> 8));
    cx &= 0xff;
    note(log, mem, "item", t, di, `takes ${ITEM_NAMES[item] ?? "an item"} at ${placeName(mem, di)} and heads home`);
  } else note(log, mem, "item", t, di, `finds no free ${ITEM_PLAIN[item] ?? "item"} at ${placeName(mem, di)} and heads home`);
  mem.set16(t + 0x0e, cx);
  mem.set16(t + 4, mem.u16(t + 0x0c));
}

const ITEM_NAMES = ["a harvester", "an ornithopter", "a krys knife", "a laser gun", "a weirding module", "atomics", "a bulb"];
const ITEM_PLAIN = ["harvester", "ornithopter", "krys knife", "laser gun", "weirding module", "atomics", "bulb"];

/**
 * loc_08357: the troop is there (+6/+8 = the place's position; the
 * prospectors' route moves up). A sietch or a fortress you hold, not under
 * attack: spies and attackers go back to their line, a search arrives
 * (loc_0841F), the others settle. Else it settles, and a spy finds the
 * fortress (+0x0A bit 0x80) or, found already, joins a battle (loc_083FD);
 * another troop takes the place when no one's there (loc_07429) or your
 * troops there go to battle.
 */
export function arrive(ctx: Ctx, map: WorldMap | null, t: number, log?: WorkLog): void {
  const { mem } = ctx;
  if (t === PROSPECTORS_DS && mem.u16(PROSPECTOR_ROUTE) === mem.u16(t + 4)) nextOnRoute(mem);
  let al = mem.u8(t + 3) & 0x0f;
  const di = mem.u16(t + 4);
  mem.set16(t + 6, mem.u16(di + 2));
  mem.set16(t + 8, mem.u16(di + 4));
  note(log, mem, "arrived", t, di, `arrives at ${placeName(mem, di)}`);
  if (!(mem.u8(di + 0x0a) & 2) && sietchOrHeld(mem, di)) {
    if (al === 5 || al === 6) {
      backToLine(mem, t);
      al = 0;
    }
    if ((al & 3) === 3) searchArrived(mem, t, log);
    else settle(mem, t, log);
    return;
  }
  settle(mem, t, log);
  if (al === 5) {
    if (mem.u8(di + 0x0a) & 0x80) {
      mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0x7f);
      note(log, mem, "found", t, di, `finds ${placeName(mem, di)}`);
    } else allAttack(mem, di);
    return;
  }
  if (mem.u8(t) !== mem.u8(di + 9)) {
    allAttack(mem, di);
    note(log, mem, "battle", t, di, `joins the battle at ${placeName(mem, di)}`);
  } else take(ctx, map, di, log);
}

// ---------------------------------------------------------------------------
// Places taken and taken back.

/** loc_01CDA: the Harkonnen fortresses left (dx) and DS:0xA8 = their spice (+0x12 / 8 each) plus up to a sixteenth more. */
export function fortressesLeft(mem: GameMemory): number {
  let cx = 0;
  let dx = 0;
  for (const di of placeRecords(mem)) {
    if (sietchOrHeld(mem, di)) continue;
    dx++;
    cx += mem.u8(di + 0x12) >> 3;
  }
  cx += random.upTo(cx >> 4);
  mem.set16(0xa8, cx & 0xffff);
  return dx;
}

/**
 * loc_07429: the place is yours (message 7 unless you're there). A sietch:
 * no longer under attack. A fortress (loc_07443): the area round it (radius
 * 5) yours, +0x0B = the day + 2 (a sietch then), charisma + 4, every troop's
 * motivation + 1, +0x0A bit 8, DS:0x115A = its region's bit, and the first
 * Harkonnen troop there joins the place's people (+3 0xA0) unless the place
 * is full. Your troops there train as an army (+3 army, + 4 motivation);
 * the Harkonnens left are gone, one hiding (0xAC) a time in four. With one
 * fortress left the end begins (DS:0xC2 = 1, loc_0765E).
 */
export function take(ctx: Ctx, map: WorldMap | null, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  if (di !== mem.u16(0x114e)) addNews(ctx, 0x0f07, di);
  if (mem.u8(di + 8) < 0x28) {
    mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0xfd);
    note(log, mem, "taken", 0, di, `${placeName(mem, di)} is free of the Harkonnens`);
    eachAt(mem, di, (s) => yours(mem, s) && conquered(mem, s, di));
    sweep(ctx, map, di);
    return;
  }
  note(log, mem, "taken", 0, di, `${placeName(mem, di)} is taken`);
  takeFortress(ctx, map, di);
}

/** loc_07443: a fortress taken. */
function takeFortress(ctx: Ctx, map: WorldMap | null, di: number): void {
  const { mem } = ctx;
  claimArea(mem, map, di, 0x20, 5);
  mem.set8(di + 0x0b, ((mem.u16(2) >> 4) + 2) & 0xff);
  increaseCharisma(ctx, 4);
  allMotivationUp(mem, 1);
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 8);
  mem.set16(0x115a, rol16(0x8000, mem.u8(di)));
  eachAt(mem, di, (s) => yours(mem, s) && conquered(mem, s, di));
  eachAt(mem, di, (s) => {
    if (yours(mem, s) || !(mem.u8(s + 0x10) & 0x80)) return;
    // loc_075EA: the first Harkonnen troop changes sides
    leavePlace(mem, s);
    mem.set8(s + 0x10, mem.u8(s + 0x10) & 0x7f);
    if (joinPlace(mem, s) >= 8) {
      removeTroop(mem, s);
      return;
    }
    mem.set8(s + 3, 0xa0);
    const r = (random.masked(0x0f7f) + 0x1464) & 0xffff;
    mem.set8(s + 0x1a, r & 0xff);
    mem.set8(s + 0x15, r >> 8);
    const q = (random.masked(0x1f1f) + 0x0a0a) & 0xffff;
    mem.set8(s + 0x16, q & 0xff);
    mem.set8(s + 0x17, q >> 8);
    mem.set8(s + 0x19, 0);
    mem.set8(s + 0x10, mem.u8(s + 0x10) & 0xef);
  });
  sweep(ctx, map, di);
}

const rol16 = (v: number, n: number) => {
  n &= 15;
  return ((v << n) | (v >>> (16 - n))) & 0xffff;
};

/** loc_075AF: one of your troops where the place was taken. */
function conquered(mem: GameMemory, s: number, di: number): void {
  if (s === PROSPECTORS_DS) {
    mem.set8(s + 3, mem.u8(s + 3) & 0xdf);
    prospectCheck(mem, s, di);
    return;
  }
  if (mem.u8(s + 3) & 0x20) {
    mem.set8(s + 3, 0x22);
    return;
  }
  mem.set16(s + 0x10, mem.u16(s + 0x10) | 0x400);
  if (mem.u8(di + 8) >= 0x28) mem.set16(s + 0x10, mem.u16(s + 0x10) | 0x20);
  motivationUp(mem, s, 4);
  skillUp(mem, s, 1, 3);
  applyJob(mem, s, 4);
}

/** @0x747C: the Harkonnens left at the place are gone (one hides, 0xAC, when DS:0 & 3 is 0), then loc_01CDA and the end's start. */
function sweep(ctx: Ctx, map: WorldMap | null, di: number): void {
  const { mem } = ctx;
  const dx = mem.u16(0) & 3 ? 0 : 1;
  for (let guard = 0; guard < 80; guard++) {
    let cx = 0;
    eachAt(mem, di, (s) => {
      if (yours(mem, s) || !(mem.u8(s + 0x10) & 0x80)) return;
      if (cx >= dx) removeTroop(mem, s);
      else {
        mem.set8(s + 3, 0xac);
        mem.set8(s + 0x10, mem.u8(s + 0x10) | 0x10);
        mem.set8(s + 0x1a, 0);
        mem.set16(s + 0x0c, 0);
        mem.set8(s + 0x19, 0);
      }
      cx++;
    });
    if (cx <= dx) break;
  }
  if (fortressesLeft(mem) <= 1) {
    mem.set8(0xc2, 1);
    mem.set8(0xff7, mem.u8(0xff7) & 0xfd);
    mem.set8(0x1007, mem.u8(0x1007) & 0xfd);
    // loc_0765E: the atomics everywhere, less 10, to this place
    let cl = 0;
    for (const p of placeRecords(mem)) cl = (cl + mem.u8(p + 0x19)) & 0xff;
    if (cl >= 0x0a) mem.set8(di + 0x19, mem.u8(di + 0x19) + cl - 0x0a);
  }
  void map;
}

/**
 * loc_074B6: the Harkonnens take the place back. Where you are it's the
 * end: you're captured (DS:0x46D9 = 6). A sietch becomes a fortress
 * (+8 = 0x28 + its layout, DS:0x27 − 1, the people there moved), their
 * troops there hide again, yours are lost; the area round it (radius 5) is
 * theirs; +0x0A loses bits 8 and 1.
 */
export function retaken(ctx: Ctx, map: WorldMap | null, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0xfd);
  if (di === mem.u16(0x114e)) {
    // loc_07500: you're there: captured
    endGame(mem, 6);
    note(log, mem, "retaken", 0, di, `the Harkonnens win the battle at ${placeName(mem, di)}`);
    return;
  }
  if (mem.u8(di + 8) < 0x28) {
    const kind = ((mem.u8(di + 8) & 7) + 0x28) & 0xff;
    mem.set8(di + 8, kind);
    mem.set8(0x27, mem.u8(0x27) - 1);
    const bx = placeWord(di);
    for (let c = 0xfd8, k = 0; k < 9; k++, c += 0x10) if (mem.u16(c + 2) === bx) mem.set16(c, (kind << 8) | 3);
  }
  eachAt(mem, di, (s) => {
    if (mem.u8(s + 0x10) & 0x80) mem.set8(s + 0x10, mem.u8(s + 0x10) | 0x10);
    else mem.set8(s + 3, mem.u8(s + 3) | 0x20);
  });
  claimArea(mem, map, di, 0x30, 5);
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0xf6);
  note(log, mem, "retaken", 0, di, `the Harkonnens take ${placeName(mem, di)}`);
}

/** loc_06E02: every Harkonnen troop at the place is gone. */
function removeHarkonnens(mem: GameMemory, di: number): void {
  for (let guard = 0; guard < 80; guard++) {
    let cx = 0;
    eachAt(mem, di, (s) => {
      if (yours(mem, s) || !(mem.u8(s + 0x10) & 0x80)) return;
      removeTroop(mem, s);
      cx++;
    });
    if (!cx) break;
  }
}

/**
 * loc_06DBB: a fortress you took is a sietch now: the people there (and you,
 * if you're there) see its new layout, troops waiting on it (+0x10 bit
 * 0x20) get +0x12 bit 0x1000, the Harkonnens there are gone.
 */
function becameSietch(mem: GameMemory, di: number): void {
  const bx = placeWord(di);
  const dh = mem.u8(di + 8);
  for (let c = 0xfd8, k = 0; k < 12; k++, c += 0x10) {
    if (mem.u16(c + 2) !== bx) continue;
    const al = mem.u8(c) === 1 ? 1 : 2;
    mem.set16(c, (dh << 8) | al);
  }
  if (bx === mem.u16(6)) {
    const al = mem.u8(4) === 1 ? 1 : 2;
    mem.set16(4, (dh << 8) | al);
    mem.set8(0x0b, al);
    mem.set8(8, dh);
  }
  eachAt(mem, di, (s) => {
    if (!(mem.u16(s + 0x10) & 0x20)) return;
    mem.set16(s + 0x10, mem.u16(s + 0x10) & 0xffdf);
    mem.set16(s + 0x12, mem.u16(s + 0x12) | 0x1000);
  });
  removeHarkonnens(mem, di);
}

// ---------------------------------------------------------------------------
// The day's part (loc_06E20).

/**
 * loc_06E20, a new day only: a fortress taken two days ago is a sietch
 * (+8 & 7, DS:0x27 + 1, +0x0B = 5); a sietch's area grows (loc_06CFC: +0x0B
 * up to 12, not once green); a troop not visited for over 8 days (+0x14)
 * loses 1 motivation; and the first troop at a sietch notes when its
 * troops there are both content and restless (+0x12 bit 0x80): those under
 * 40 motivation stop (message 0x302).
 */
function troopDay(ctx: Ctx, map: WorldMap | null, t: number, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  const day = (mem.u16(2) >> 4) & 0xff;
  if (mem.u8(di + 0x0a) & 8) {
    if (((day - mem.u8(di + 0x0b)) & 0xff) >= 0xfe) return;
    mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0xf7);
    mem.set8(di + 8, mem.u8(di + 8) & 7);
    mem.set8(0x27, mem.u8(0x27) + 1);
    becameSietch(mem, di);
    mem.set8(di + 0x0b, 5);
    note(log, mem, "sietch", 0, di, `${placeName(mem, di)} is a sietch now`);
  }
  if (mem.u8(di + 8) < 0x20 && mem.u8(di + 0x0b) < 0x0c && !(mem.u8(di + 0x0a) & 1)) {
    mem.set8(di + 0x0b, mem.u8(di + 0x0b) + 1);
    claimArea(mem, map, di, 0x20, mem.u8(di + 0x0b));
  }
  if (((day - mem.u8(t + 0x14)) & 0xff) > 8) motivationDown(mem, t, 1);
  if (mem.u8(t) !== mem.u8(di + 9)) return;
  let dl = 0;
  eachYoursAt(mem, di, (s) => {
    if (di === mem.u16(0x114e) || mem.u8(di + 8) >= 0x21 || mem.u8(s + 0x15) >= 0x28 || mem.u8(s + 3) & 0x2f) return;
    dl |= mem.u8(s + 0x12) & 0x80 ? 2 : 1;
  });
  if (dl !== 3) return;
  eachYoursAt(mem, di, (s) => {
    if (mem.u8(s + 0x15) >= 0x28 || mem.u8(s + 3) & 0x2f & 0xfb) return;
    stop(mem, s);
    mem.set8(s + 0x12, mem.u8(s + 0x12) | 0x10);
  });
  addNews(ctx, 0x302, di);
  note(log, mem, "stopped", 0, di, `the troops at ${placeName(mem, di)} quarrel and stop working`);
}

// ---------------------------------------------------------------------------
// The jobs (table @0x6C26).

interface Hour {
  ctx: Ctx;
  map: WorldMap | null;
  newDay: boolean;
  log: WorkLog;
  /** [473Ch]: the sietch the character at DS:0x1018 (Gurney) is in */
  gurney: number;
  /** [4737h]: an ecology troop worked */
  green: boolean;
}

/**
 * Job 0 (loc_06FE5), mining: stopped by a worm (+0x10 bit 0x200) until its
 * hour (DS:2 & 15 = its id & 15) comes round; else it mines what
 * loc_0708A gives (+0x0C): +0x0E counts it (spice skill + 1 each 128), a
 * tenth goes to DS:0xA0 (the rest kept in [46E1h]), and the place's density
 * (+0x12) falls by (production + +0x13) / +0x11, the remainder in +0x13.
 */
function mining(h: Hour, t: number, di: number): void {
  const { mem } = h.ctx;
  troopDay(h.ctx, h.map, t, di, h.log);
  if (mem.u16(t + 0x10) & 0x200) {
    if ((mem.u16(2) & 0x0f) !== (mem.u8(t) & 0x0f)) {
      mem.set16(t + 0x0c, 0);
      stop(mem, t);
      return;
    }
    mem.set16(t + 0x10, mem.u16(t + 0x10) & 0xfdff);
    if (miningCheck(mem, t, di)) return;
  } else {
    if (miningCheck(mem, t, di)) {
      mem.set16(t + 0x0c, 0);
      mem.set16(t + 0x0e, 0);
      stop(mem, t);
      return;
    }
    if (miningEvents(h, t, di)) return;
  }
  mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x100);
  const ax = production(mem, t, di);
  const dx = mem.u16(t + 0x0e);
  const sum = (ax + dx) & 0xffff;
  mem.set16(t + 0x0e, sum);
  if ((sum ^ dx) & 0xff80 && skillUp(mem, t, 0, 1)) note(h.log, mem, "skill", t, di, "gets better at mining");
  const r = rt(mem);
  const all = ax + r.spiceLeft;
  const q = Math.floor(all / 10);
  r.spiceLeft = all % 10;
  mem.set16(0xa0, (mem.u16(0xa0) + q) & 0xffff);
  h.log.spice += q;
  const cl = mem.u8(di + 0x11);
  if (!cl) return;
  const v = ax + mem.u8(di + 0x13);
  const quot = Math.min(0xff, Math.floor(v / cl));
  mem.set8(di + 0x13, v % cl);
  mem.set8(di + 0x12, Math.max(0, mem.u8(di + 0x12) - quot));
}

/**
 * loc_0714C: once a day (its hour), with a harvester, after the stillsuits'
 * chapter (DS:0x0A bit 0): from GameStage 0x35 a troop with +0x12 bit 0x40
 * may be raided (loc_071BC: one time in eight, the place's bit 4, message 3);
 * then the place's region's worm risk (the table DS:0x1141) against a
 * random byte: a worm comes (+0x10 bit 0x4000) and, unless an ornithopter
 * warns them, kills 2 (bit 0x2000), stops the work (0x200) or eats the
 * harvester (0x1000, message 6). Returns whether the troop stopped.
 */
function miningEvents(h: Hour, t: number, di: number): boolean {
  const { ctx } = h;
  const { mem } = ctx;
  if (!(mem.u8(0x0a) & 1) || !(mem.u8(t + 0x19) & 0x80)) return false;
  if ((mem.u16(2) & 0x0f) !== (mem.u8(t) & 0x0f)) return false;
  if (mem.u8(0x2a) >= 0x35 && mem.u16(t + 0x12) & 0x40) {
    coin(mem);
    coin(mem);
    coin(mem);
    if (!(mem.u16(0) & 7)) {
      mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x200);
      stop(mem, t);
      mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x8000);
      mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 4);
      addNews(ctx, 0x0f03, di);
      note(h.log, mem, "worm", t, di, `is raided at ${placeName(mem, di)}`);
    }
  }
  const ax = random.rand();
  let ah = ax >> 8;
  const risk = mem.has(0x1141 + mem.u8(di), 1) ? mem.u8(0x1141 + mem.u8(di)) : 0;
  if (risk < ah) return false;
  mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x4000);
  if (mem.u8(t + 0x19) & 0x40) return false;
  ah &= 3;
  if (!ah) return false;
  if (ah === 1) {
    mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x2000);
    const p = mem.u8(t + 0x1a);
    if (p > 2) {
      mem.set8(t + 0x1a, p - 2);
      note(h.log, mem, "worm", t, di, `loses two men to a worm at ${placeName(mem, di)}`);
    }
    return false;
  }
  if (ah === 2) {
    mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x200);
    stop(mem, t);
    note(h.log, mem, "worm", t, di, `stops mining: a worm at ${placeName(mem, di)}`);
    return true;
  }
  mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x1000);
  mem.set8(t + 0x19, mem.u8(t + 0x19) & 0x7f);
  mem.set8(di + 0x14, mem.u8(di + 0x14) - 1);
  addNews(ctx, 0x0f06, di);
  note(h.log, mem, "worm", t, di, `loses its harvester to a worm at ${placeName(mem, di)}`);
  return false;
}

/**
 * Job 1 (loc_070CC), prospecting: not where the Harkonnens attack; it takes
 * (+0x11 · 16) / (motivation + spice skill) hours (+0x0C, +0x0E the
 * percentage), then the place is prospected (+0x0A bit 0x40, spice skill
 * + 2); the prospectors go on along their route (DS:0x11D3), others say so
 * (message 0x0E).
 */
function prospecting(h: Hour, t: number, di: number): void {
  const { ctx } = h;
  const { mem } = ctx;
  const st = mem.u8(di + 0x0a);
  if (st & 2) return;
  if (!(st & 0x40)) {
    if (prospectCheck(mem, t, di)) return;
    let ax = mem.u16(t + 0x0c);
    if (!ax) {
      const cl = (mem.u8(t + 0x15) + mem.u8(t + 0x16)) & 0xff;
      ax = cl ? Math.min(0xff, Math.floor((mem.u8(di + 0x11) << 4) / cl)) : 0xff;
      mem.set16(t + 0x0c, ax);
    }
    const cx = (mem.u16(2) - mem.u16(t + 0x0a)) & 0xffff;
    if (ax > cx) {
      if (cx) mem.set16(t + 0x0e, Math.floor((cx * 100) / ax) & 0xffff);
      return;
    }
    skillUp(mem, t, 0, 2);
    mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 0x40);
    note(h.log, mem, "prospected", t, di, `finishes prospecting ${placeName(mem, di)}`);
  }
  const al = mem.u8(t + 3);
  prospectCheck(mem, t, di);
  mem.set16(t + 0x0e, 100);
  // [46EFh] = the troop whose box the map shows on hovering (loc_078BC, not rebuilt: none)
  if (mem.u16(PROSPECTOR_ROUTE)) {
    if (h.map) {
      const r = sendTroop(ctx, h.map, t, di, h.log);
      if (r && r.to !== di) note(h.log, mem, "arrived", t, di, `leaves for ${placeName(mem, r.to)}`);
    } else h.log.notRebuilt.add("the prospectors going on (no map loaded)");
  } else if (!(al & 0x10)) addNews(ctx, 0x0f0e, di);
}

/**
 * Job 4 (loc_071EF), army training: every +0x0C hours army skill + 1, the
 * wait 200 / 250 / 300 / 400 (weirding or atomics / laser gun / krys / none)
 * over 2 · (the target − its skill) + its motivation (at least 30); the
 * target is 0xA0 where Gurney is, else the army troops' mean there. Where
 * agents were found (+0x0A bit 4) it roots them out instead (0x40 − skill
 * hours, +0x12 bit 0x40 cleared on yours there).
 */
function army(h: Hour, t: number, di: number): void {
  const { mem } = h.ctx;
  troopDay(h.ctx, h.map, t, di, h.log);
  mem.set16(t + 0x10, mem.u16(t + 0x10) & 0xfdff);
  if (mem.u8(di + 0x0a) & 4) {
    let ax = mem.u16(t + 0x0e);
    if (ax >> 8 !== 0xff) ax = 0xff00 | ((0x40 - mem.u8(t + 0x17)) & 0xff);
    const al = ((ax & 0xff) - 1) & 0xff;
    ax = (ax & 0xff00) | al;
    if (!(al & 0x80)) {
      mem.set16(t + 0x0e, ax);
      return;
    }
    mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0xfb);
    let cx = 0;
    eachYoursAt(mem, di, (s) => {
      if (!(mem.u16(s + 0x12) & 0x40)) return;
      mem.set16(s + 0x12, mem.u16(s + 0x12) & 0xffbf);
      cx = 0x100;
    });
    mem.set16(t + 0x12, mem.u16(t + 0x12) | cx);
    mem.set16(t + 0x0e, 0);
    note(h.log, mem, "spied", t, di, `roots out the Harkonnen agents at ${placeName(mem, di)}`);
    return;
  }
  const wait = (mem.u16(t + 0x0c) - 1) & 0xffff;
  mem.set16(t + 0x0c, wait);
  if (!(wait & 0x8000)) return;
  let al: number;
  if (di === h.gurney) {
    mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x800);
    al = 0xa0;
  } else {
    let cx = 0;
    let dx = 0;
    eachYoursAt(mem, di, (s) => {
      if (mem.u8(s + 3) !== 4) return;
      cx++;
      dx += mem.u8(s + 0x17);
    });
    al = cx ? Math.floor(dx / cx) & 0xff : 0;
  }
  al -= mem.u8(t + 0x17);
  if (al < 0) al = 0;
  let cx = al * 2;
  let m = motivation(mem, t);
  if (m < 0x1e) m = 0x1e;
  cx += m;
  const bl = mem.u8(t + 0x19);
  const base = bl & 0x0c ? 200 : bl & 0x10 ? 250 : bl & 0x20 ? 300 : 400;
  mem.set16(t + 0x0c, Math.floor(base / cx));
  if (skillUp(mem, t, 1, 1)) note(h.log, mem, "skill", t, di, "fights better");
}

/**
 * Job 5 (loc_072B0), espionage: after (0x50 − army skill) / 4 hours it has
 * found the hidden troops there (+0x10 bit 0x10 cleared, +0x0C their
 * number), after twice that the Harkonnens' strength (+0x0E per troop),
 * then +0x10 bit 0x40. In a place with others, from skill / 2 hours on, a
 * random 6 bits over its skill gets it caught (loc_0668F).
 */
function espionage(h: Hour, t: number, di: number): void {
  const { ctx } = h;
  const { mem } = ctx;
  const bx = s16(mem.u16(2) - mem.u16(t + 0x0a));
  if (!(mem.u8(t + 0x10) & 0x40)) {
    const al = (0x50 - mem.u8(t + 0x17)) & 0xff;
    const bp = s8(al) >> 1;
    const ax = bp >> 1;
    if (ax < bx) {
      let done = false;
      if (!mem.u16(t + 0x0c)) {
        let cx = 0;
        eachAt(mem, di, (s) => {
          if (!(mem.u8(s + 0x10) & 0x10)) return;
          mem.set8(s + 0x10, mem.u8(s + 0x10) & 0xef);
          cx++;
        });
        if (cx) {
          mem.set16(t + 0x0c, cx);
          note(h.log, mem, "spied", t, di, `finds ${cx} hidden troop${cx === 1 ? "" : "s"} at ${placeName(mem, di)}`);
        } else done = true;
      }
      if (!done && bp < bx) {
        forces(mem, di);
        const n = mem.u16(t + 0x0c);
        mem.set16(t + 0x0e, n ? Math.floor(mem.u16(0x94) / n) & 0xffff : 0);
        done = true;
        note(h.log, mem, "spied", t, di, `has measured the Harkonnens at ${placeName(mem, di)}`);
      }
      if (done) mem.set8(t + 0x10, mem.u8(t + 0x10) | 0x40);
    }
  }
  if (mem.u8(t) === mem.u8(di + 9)) return;
  if (mem.u8(t + 0x17) >> 1 >= (bx & 0xffff)) return;
  if ((random.rand() & 0x3f) < mem.u8(t + 0x17)) return;
  lose(ctx, t, h.log);
}

/** loc_0758D: what `dx` does to troop s: dx · (0xFF − 2 · army skill) / 256, at most 0xFF and its population. */
function damage(mem: GameMemory, s: number, dx: number): number {
  const m = (0xff - mem.u8(s + 0x17) - mem.u8(s + 0x17)) & 0xff;
  const p = (dx & 0xffff) * m;
  let al = (p >> 8) & 0xff;
  if (p > 0xffff) al = 0xff;
  if (al > mem.u8(s + 0x1a)) al = mem.u8(s + 0x1a);
  return al;
}

/**
 * Job 6 (@0x739E), attack: DS:0x11BC bit 0. At the Harkonnens' palace the
 * war is won (DS:0xC2 + 1, your troops there an army, the Harkonnens gone,
 * every cell of theirs yours, message 0x0A). Else the strengths there
 * (loc_033BE): none left, the place is taken (loc_07429); a random byte
 * under the balance (DS:0x9C) and it strikes: its strength over their
 * troops, against each (loc_0758D; a dead troop's equipment left for the
 * taking three times in four), all dead and the place is taken; else they
 * strike back: their strength over DS:0x60, and when it has no one left
 * 30–157 are taken prisoner (loc_0668F) and, with no one else attacking,
 * the place is theirs again (loc_074B6).
 */
function attack(h: Hour, t: number, di: number): void {
  const { ctx, map } = h;
  const { mem } = ctx;
  mem.set8(0x11bc, mem.u8(0x11bc) | 1);
  if (di === HARKONNEN_PALACE) {
    mem.set8(0xc2, mem.u8(0xc2) + 1);
    eachYoursAt(mem, di, (s) => mem.set8(s + 3, 4));
    removeHarkonnens(mem, di);
    if (map) for (let c = 0; c < map.cells.length && c < 0xc5f9; c++) if ((map.cells[c] & 0x30) === 0x30) setCell(mem, map, c, map.cells[c] & 0xef);
    addNews(ctx, 0x0f0a, di);
    note(h.log, mem, "taken", t, di, "takes the Harkonnens' palace");
    return;
  }
  forces(mem, di);
  if (!mem.u16(0x94)) take(ctx, map, di, h.log);
  else if ((random.rand() & 0xff) < mem.u8(0x9c)) strike(ctx, map, t, di, h.log);
  else struck(ctx, map, t, di, h.log);
}

/**
 * loc_073EF: troop `t` strikes: its strength over their troops, against each
 * (loc_0758D; a dead troop's equipment left for the taking three times in
 * four); all dead and the place is taken.
 */
export function strike(ctx: Ctx, map: WorldMap | null, t: number, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  const { cx: theirs } = battleCount(mem, di);
  let ax = troopForce(mem, t);
  if (theirs) ax = Math.floor(ax / theirs);
  let dl = ((ax & 0xff) + 1) & 0xff;
  if (!dl) dl = 0xff;
  let cx = 0;
  let bx = 0;
  eachAt(mem, di, (s) => {
    if (!(mem.u8(s + 0x10) & 0x80)) return;
    bx++;
    const a = damage(mem, s, dl);
    cx += a;
    const left = mem.u8(s + 0x1a) - a;
    mem.set8(s + 0x1a, left);
    if (left > 0) return;
    mem.set8(s + 3, mem.u8(s + 3) | 0x20);
    mem.set8(s + 0x10, mem.u8(s + 0x10) | 0x10);
    bx--;
    if (!random.masked(3)) {
      mem.set8(s + 0x19, mem.u8(s + 0x19) & 0xfb);
      takeEquipment(mem, s, mem.u16(s + 4));
    }
  });
  mem.set16(t + 0x0c, (mem.u16(t + 0x0c) + cx) & 0xffff);
  note(log, mem, "battle", t, di, `strikes at ${placeName(mem, di)} (${cx} of theirs fall)`);
  if (!bx) take(ctx, map, di, log);
}

/**
 * loc_0751D: they strike back at troop `t`: their strength over DS:0x60, and
 * when it has no one left 30–157 are taken prisoner (loc_0668F) and, with no
 * one else attacking, the place is theirs again (loc_074B6).
 */
export function struck(ctx: Ctx, map: WorldMap | null, t: number, di: number, log?: WorkLog): void {
  const { mem } = ctx;
  let ax = mem.u16(0x94);
  const n = mem.u8(0x60);
  if (n) ax = Math.floor(ax / n);
  const a = damage(mem, t, ax);
  mem.set16(t + 0x0e, (mem.u16(t + 0x0e) + a) & 0xffff);
  const left = mem.u8(t + 0x1a) - a;
  mem.set8(t + 0x1a, left);
  note(log, mem, "battle", t, di, `is struck at ${placeName(mem, di)} (${a} fall)`);
  if (left > 0) return;
  mem.set8(t + 0x1a, (random.masked(0x7f) + 0x1e) & 0xff);
  lose(ctx, t, log);
  if (!battleCount(mem, di).dx) retaken(ctx, map, di, log);
}

/**
 * Job 8 (loc_07693), ecology: the first time the place starts green
 * (+0x0A bit 0, its spice gone, the centre +0x0C / +0x0E, radius 4); then
 * each hour + ecology skill / 4 (at least 1) in +0x0F, and when it runs
 * over: ecology skill + 1, 12 water used (+0x1B; none left, it stops),
 * the radius + 1 up to 12, the centre 2 rows on (not past −82), and the
 * green spreads (loc_06515). DS:0xFA notes the work.
 */
function ecology(h: Hour, t: number, di: number): void {
  const { ctx, map } = h;
  const { mem } = ctx;
  if (mem.u8(t + 3) & 0x10) return;
  if (ecologyCheck(mem, t, di)) return;
  h.green = true;
  mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x100);
  if (!(mem.u8(di + 0x0a) & 1)) {
    mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 1);
    mem.set8(di + 0x12, 0);
    mem.set16(di + 0x0c, mem.u16(di + 2));
    mem.set16(di + 0x0e, mem.u16(di + 4) & 0xff);
    mem.set8(di + 0x0b, 4);
    note(h.log, mem, "green", t, di, `starts planting at ${placeName(mem, di)}`);
    spreadGreen(ctx, map, di, h.log);
    return;
  }
  troopDay(ctx, map, t, di, h.log);
  let al = mem.u8(t + 0x18) >> 2;
  if (!al) al = 1;
  const v = mem.u8(di + 0x0f) + al;
  mem.set8(di + 0x0f, v);
  if (v <= 0xff) return;
  skillUp(mem, t, 2, 1);
  const w = mem.u8(di + 0x1b) - 0x0c;
  if (w < 0) {
    mem.set8(di + 0x1b, 0);
    stop(mem, t);
    note(h.log, mem, "stopped", t, di, `runs out of water at ${placeName(mem, di)}`);
    return;
  }
  mem.set8(di + 0x1b, w);
  if (mem.u8(di + 0x0b) < 0x0c) mem.set8(di + 0x0b, mem.u8(di + 0x0b) + 1);
  const lat = s8(mem.u8(di + 0x0e)) - 2;
  if (lat >= -0x52) mem.set8(di + 0x0e, lat & 0xff);
  note(h.log, mem, "green", t, di, `spreads the green round ${placeName(mem, di)}`);
  spreadGreen(ctx, map, di, h.log);
}

/**
 * Job 9 (loc_07711), a wind-trap: motivation + 1, +0x1B + loc_0348A's work;
 * when it runs over the wind-trap stands (+0x0A bit 0x20, +8 bit 8, 5
 * water) and the troop goes back to ecology.
 */
function windtrap(h: Hour, t: number, di: number): void {
  const { mem } = h.ctx;
  if (mem.u8(di + 0x0a) & 0x20) {
    backToLine(mem, t);
    return;
  }
  motivationUp(mem, t, 1);
  // loc_0348A: (motivation · 2 + spice skill, at most 0xFF) · people / 4096, at least 1 with anyone
  let al = (motivation(mem, t) * 2) & 0xff;
  al += mem.u8(t + 0x16);
  if (al > 0xff) al = 0xff;
  let w = ((al * mem.u8(t + 0x1a)) >> 4) >> 8;
  if (!w && mem.u8(t + 0x1a) >= 1) w = 1;
  const v = mem.u8(di + 0x1b) + w;
  mem.set8(di + 0x1b, v);
  if (v <= 0xff) return;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 0x20);
  mem.set8(di + 8, mem.u8(di + 8) | 8);
  mem.set8(di + 0x1b, 5);
  note(h.log, mem, "windtrap", t, di, `builds a wind-trap at ${placeName(mem, di)}`);
  backToLine(mem, t);
}

/** Job 0x0A (loc_0767D), bulbs at DS:0x7C8: the place has none: DS:0xEC counts 256 hours to 16 bulbs, then ecology. */
function bulbs(h: Hour, t: number, di: number): void {
  const { mem } = h.ctx;
  if (!mem.u8(di + 0x1a)) {
    const n = (mem.u8(0xec) + 1) & 0xff;
    mem.set8(0xec, n);
    if (n) return;
    mem.set8(di + 0x1a, 0x10);
    note(h.log, mem, "item", t, di, `has grown 16 bulbs at ${placeName(mem, di)}`);
  }
  applyJob(mem, t, 8);
}

const JOBS: Partial<Record<number, (h: Hour, t: number, di: number) => void>> = {
  0: mining,
  1: prospecting,
  4: army,
  5: espionage,
  6: attack,
  8: ecology,
  9: windtrap,
  0x0a: bulbs,
};

// ---------------------------------------------------------------------------
// The hour (loc_06C6F).

/**
 * loc_06D19: a troop under 20 joins the smallest of your others at its
 * place that it fits into (not the prospectors, nor moving, waiting or
 * lost ones): people, equipment, +0x12 bit 0x200; it's gone.
 */
function merge(mem: GameMemory, t: number, log?: WorkLog): boolean {
  if (mem.u8(t + 3) & 0xe3 || mem.u8(t + 0x10) & 0x80 || t === PROSPECTORS_DS) return false;
  const di = mem.u16(t + 4);
  let bx = 0;
  let cl = ~mem.u8(t + 0x1a) & 0xff;
  eachYoursAt(mem, di, (s) => {
    if (mem.u8(s + 3) & 0xa0 || s === PROSPECTORS_DS || s === t) return;
    const al = mem.u8(s + 0x1a);
    if (cl < al) return;
    bx = s;
    cl = al;
  });
  if (!bx) return false;
  mem.set8(bx + 0x1a, mem.u8(bx + 0x1a) + mem.u8(t + 0x1a));
  const e = mem.u8(t + 0x19);
  mem.set8(t + 0x19, e & mem.u8(bx + 0x19));
  mem.set8(bx + 0x19, mem.u8(bx + 0x19) | e);
  mem.set16(bx + 0x12, mem.u16(bx + 0x12) | 0x200);
  note(log, mem, "merged", t, di, `joins troop ${idOf(bx)} at ${placeName(mem, di)}`);
  removeTroop(mem, t);
  return true;
}

/** loc_06D7B: every 64 hours the skills of the lines of work it did before (+0x12 bits 0x2000 << line) wear by 1. */
function wear(mem: GameMemory, t: number): void {
  if (mem.u16(2) & 0x3f) return;
  let ax = rol16(0xc000, lineOfWork(mem, t)) & mem.u16(t + 0x12);
  for (const off of [0x18, 0x17, 0x16]) {
    const bit = ax & 0x8000;
    ax = (ax << 1) & 0xffff;
    if (bit && mem.u8(t + off)) mem.set8(t + off, mem.u8(t + off) - 1);
  }
}

/**
 * loc_06C6F: every troop's hour (see the header). `newDay` = [46DEh] (the
 * day changed this hour). Before it (loc_06C46): in the chapters 0x2D–0x2F,
 * with an army troop where Gurney is and Paul not riding with anyone
 * (DS:0x10 bit 0x10), the next chapter (0x30).
 */
export function troopsHour(ctx: Ctx, map: WorldMap | null, newDay: boolean, log: WorkLog = newLog()): WorkLog {
  const { mem } = ctx;
  const where = mem.u16(0x101a);
  const gurney = (where & 0xff) === 0x80 && where >> 8 ? ((where >> 8) - 1) * LOCATION_SIZE + 0x100 : 0;
  const st = mem.u8(0x2a);
  if (((st - 0x2d) & 0xff) < 3 && !(mem.u16(0x10) & 0x10) && gurney) {
    placeVars(mem, gurney);
    if (mem.u8(0x66)) {
      setGamePhase(ctx, 0x30);
      note(log, mem, "skill", 0, gurney, "Gurney trains the troops: the next chapter (0x30)");
    }
  }
  const h: Hour = { ctx, map, newDay, log, gurney, green: false };
  const talking = pickedTroop(mem);
  for (let t = TROOPS_FIRST; t < TROOPS_END; t += TROOP_SIZE) {
    if (mem.u8(t) !== idOf(t)) continue;
    let resting = false;
    for (let guard = 0; guard < 2; guard++) {
      if (!(mem.u16(t + 0x12) & 0x430)) break;
      if (mem.u8(t + 3) & 0x40) break;
      if (!mem.u8(0xfa)) {
        resting = true;
        break;
      }
      mem.set8(t + 0x12, mem.u8(t + 0x12) & 0xcf);
      if (mem.u16(t + 0x12) & 0x400) {
        resting = true;
        break;
      }
    }
    const occ = mem.u8(t + 3);
    if (resting && !(occ & 0x40)) continue;
    if (!resting && !(mem.u16(t + 0x12) & 0x430) && mem.u8(t + 0x1a) < 0x14 && merge(mem, t, log)) continue;
    if (!(occ & 0x40) && occ & 0xa0) continue;
    if (occ & 0x40) {
      if (mem.u8(t) === talking) continue;
      if (!map) {
        log.notRebuilt.add("troops on the move (no map loaded)");
        continue;
      }
      moveTroop(ctx, map, t, log);
      continue;
    }
    const di = mem.u16(t + 4);
    JOBS[occ & 0x0f]?.(h, t, di);
    wear(mem, t);
  }
  mem.set8(0xfa, h.green ? 0xff : 0);
  return log;
}
