/**
 * Contacting a troop from the map screen: FIND PROSPECTORS (loc_05B1E),
 * CONTACT FREMEN TROOPS / GIVE ORDERS TO TROOP (loc_086CC, one menu slot),
 * NEXT TROOP (loc_086FA). Picking a troop (loc_08685) puts a marker on its
 * figure, gives the troop's menu (loc_0780A) and lets its leader speak
 * (loc_07C02): character 15, from DIALOGUE entry 122 (DS:0xAB6A), with the
 * talk's variables filled in from the troop (loc_031F6) and its place
 * (loc_0331E, which every talk at a place uses).
 *
 * The game keeps the picked troop in DS:0x1954 and the last one in DS:0x1955;
 * both are past the saved data, so they're kept here per memory image.
 */
import type { GameMemory } from "./memory";
import { entryPtr, sayLine, scanLines, type Ctx, type Line } from "./lines";
import { setGamePhase } from "./story";
import { freeEquipment, headingTo, mapPosition, type WorldMap } from "./travel";
import type { MenuEntry } from "./panel";
import { TROOP_BASE, TROOP_SIZE } from "./troops";
import { rewrittenStrings } from "./text";

/** The Fremen troop leader (character 15, DS:0x10C8). */
export const TROOP_LEADER = 0x0f;
/** His lines: DIALOGUE entry 122 = 15·8 + 2 (the word at DS:0xAB6A). */
export const TROOP_ENTRY = 122;
/** loc_05B1E: the prospectors are troop 3 (DS:0x8E0). */
export const PROSPECTORS = 3;
/** The last troop id the game picks (loc_08685: `cmp al, 43h; ja`). */
export const LAST_TROOP_ID = 0x43;

export const troopDs = (id: number) => TROOP_BASE + TROOP_SIZE * (id - 1);
const s16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;
const s8 = (v: number) => ((v & 0xff) ^ 0x80) - 0x80;

// ---------------------------------------------------------------------------
// DS:0x1954 / DS:0x1955.

const picked = new WeakMap<GameMemory, { now: number; last: number }>();
function sel(mem: GameMemory) {
  let s = picked.get(mem);
  if (!s) picked.set(mem, (s = { now: 0, last: 0 }));
  return s;
}
/** DS:0x1954: the troop picked on the map (0 = none). */
export const pickedTroop = (mem: GameMemory) => sel(mem).now;
/** DS:0x1955: the last troop picked (FIND PROSPECTORS sets it to 3). */
export const lastTroop = (mem: GameMemory) => sel(mem).last;
export function setLastTroop(mem: GameMemory, id: number): void {
  sel(mem).last = id & 0xff;
}

// ---------------------------------------------------------------------------
// The talk's variables (loc_031F6, loc_0331E and theirs).

/** loc_06EFD: a troop's motivation as the game counts it. */
export function motivation(mem: GameMemory, t: number): number {
  const job = mem.u8(t + 3) & 0x0f;
  let al = mem.u8(t + 0x15);
  if (mem.u8(0xfa)) al = (al + 0x14) & 0xff;
  let clamp = true;
  if (job === 6) {
    if (mem.u16(t + 4) === mem.u16(0x114e)) al = (al + 0x1e) & 0xff;
    else clamp = false;
  } else if ((job & 0xfe) === 8) al = 0x64;
  if (clamp && al >= 0x64) al = 0x64;
  const st = mem.u8(0x2a);
  if (st >= 0x64 && st < 0x68) {
    al = (al - 0x28) & 0xff;
    if (s8(al) < 0x0a) al = 0x0a;
  }
  return al;
}

/** loc_0708A: what a troop mines now (+0x0C), and whether it went up (+0x10 bit 3) or down (bit 2). */
export function production(mem: GameMemory, t: number, di: number): number {
  let al = (motivation(mem, t) + (mem.u8(t + 0x16) & 0xf0)) & 0xff;
  let ax = al * mem.u8(t + 0x1a);
  if (!(mem.u8(t + 0x19) & 0x80)) ax >>= 2;
  // mov al, [di+12h]; and al, 0F0h; inc ax: the density in the low byte, the product's high byte kept
  ax = (((ax >> 8) & 0xff) << 8) | (mem.u8(di + 0x12) & 0xf0);
  ax = (ax + 1) & 0xffff;
  al = ax & 0xff;
  const ah = (ax >> 8) & 0xff;
  ax = al * ah;
  ax = ((ax & 0xff) << 8) | (ax >> 8); // xchg al, ah
  ax = ((ax << 1) | (ax >> 15)) & 0xffff; // rol ax, 1
  ax &= 0x1ff; // and ah, 1
  const old = mem.u16(t + 0x0c);
  mem.set16(t + 0x0c, ax);
  if (old !== ax) {
    const bl = old < ax ? 8 : 4;
    mem.set8(t + 0x10, (mem.u8(t + 0x10) & 0xf3) | bl);
  }
  return ax;
}

/** loc_0342D: a troop's strength in a fight (motivation ×2 + army skill, ×people, ×equipment). */
export function troopForce(mem: GameMemory, t: number): number {
  let al = (motivation(mem, t) * 2) & 0xff;
  al += mem.u8(t + 0x17);
  if (al > 0xff) al = 0xff;
  const base = (al * mem.u8(t + 0x1a)) >> 4;
  let ax = base;
  let dx = base;
  let bl = (mem.u8(t + 0x19) << 2) & 0xff;
  let over = false;
  for (let k = 0; k < 4 && !over; k++) {
    dx = (dx << 1) & 0xffff;
    const bit = bl & 0x80;
    bl = (bl << 1) & 0xff;
    if (bit) {
      ax += dx;
      if (ax > 0xffff) over = true;
    }
  }
  if (over) ax = 0xffff;
  ax = (ax >> 8) & 0xff;
  if (!ax) ax = mem.u8(t + 0x1a) >= 1 ? 1 : 0;
  return ax;
}

/** The troops at a location (its +9, then each one's +1: loc_06603). */
export function* troopsAt(mem: GameMemory, di: number): Generator<number> {
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < 68; guard++) {
    const t = troopDs(id);
    if (!mem.has(t, TROOP_SIZE)) return;
    yield t;
    id = mem.u8(t + 1);
  }
}

/** loc_06639: those, then every troop on the move going there ((+3 & 3) == 3: to +0x0C, else +4). */
function* troopsAtOrComing(mem: GameMemory, di: number): Generator<number> {
  yield* troopsAt(mem, di);
  for (let t = TROOP_BASE; t < 0xfbb; t += TROOP_SIZE) {
    const occ = mem.u8(t + 3);
    if (!(occ & 0x40)) continue;
    const to = (occ & 3) === 3 ? mem.u16(t + 0x0c) : mem.u16(t + 4);
    if (to === di) yield t;
  }
}

/** loc_033BE: the Fremen's and the Harkonnens' strength at a place (DS:0x96 / 0x94), their flags (0x5C / 0x5E), the balance (0x9C). */
export function forces(mem: GameMemory, di: number): void {
  let fremen = 0;
  let hark = 0;
  let f10 = 0;
  let f12 = 0;
  for (const t of troopsAt(mem, di)) {
    if (mem.u8(t + 3) & 0x20) continue;
    const ax = troopForce(mem, t);
    if (mem.u8(t + 0x10) & 0x80) hark = (hark + ax) & 0xffff;
    else {
      fremen = (fremen + ax) & 0xffff;
      f10 |= mem.u16(t + 0x10);
      f12 |= mem.u16(t + 0x12);
    }
  }
  mem.set16(0x94, hark);
  mem.set16(0x96, fremen);
  mem.set16(0x5c, f10);
  mem.set16(0x5e, f12);
  // loc_033D9: the bigger over the smaller, ×128, at most 0xFC; negative when the Harkonnens are stronger
  const below = fremen < hark;
  const big = below ? hark : fremen;
  const small = below ? fremen : hark;
  let al = 0xfc;
  if (small && big >> 8 < small) {
    const q = Math.floor(((big & 0xffff) << 8) / small) >> 1;
    if (q < 0xfc) al = q & 0xff;
  }
  if (below) al = -al & 0xff;
  mem.set8(0x9c, al);
}

/** loc_034A5: the troops at and coming to a place, by side, job and skill (DS:0x60…0x92). */
function counts(mem: GameMemory, di: number): void {
  for (let a = 0x60; a < 0x93; a++) mem.set8(a, 0);
  const inc = (a: number) => mem.set8(a, mem.u8(a) + 1);
  for (const t of troopsAtOrComing(mem, di)) {
    const occ = mem.u8(t + 3);
    if (occ & 0x20) continue;
    const dx = occ & 0x40 ? 0x7f : 0x61;
    let bx = dx;
    if (!(mem.u8(t + 0x10) & 0x80)) {
      bx--;
      if (occ === 0x80) {
        inc(0x90);
        continue;
      }
    }
    inc(bx);
    let job = occ & 0x0f;
    if ((occ & 3) === 3) job &= 0xfc;
    bx = dx + job;
    inc(bx + 1);
    if (bx < 0x7f) inc(0x71 + (mem.u16(t + 0x12) & 0x0f));
  }
  mem.set8(0x91, mem.u8(0x60) + mem.u8(0x7e));
  mem.set8(0x92, mem.u8(0x61) + mem.u8(0x7f));
}

/** loc_03385: who of Gurney (0x10), Stilgar (0x20) and Chani (0x80) is at the place (DS:0xF7), unless it's the one you're at. */
function whoIsThere(mem: GameMemory, di: number): void {
  mem.set8(0xf7, 0);
  if (di === mem.u16(0x1150)) return;
  const n = (Math.floor((di - 0x100) / 0x1c) + 1) & 0xff;
  const bx = (n << 8) | 0x80;
  let f = 0;
  for (const si of [0x1018, 0x1028, 0x1048]) if (mem.u16(si + 2) === bx) f |= 1 << (mem.u8(si + 0x0e) & 7);
  mem.set8(0xf7, f);
}

/**
 * loc_05274: the nearest place of each kind (DS:0xCA any, 0xD0 a sietch
 * found, 0xD6 one not found whose chapter has come, 0xDC a fortress, 0xE2
 * one not found): [distance, record, heading 0–7]; DS:0x11FD = string
 * 0xDA + the heading of the nearest sietch not found.
 */
function nearest(mem: GameMemory, di: number): void {
  const dx = mem.u16(di + 2);
  const bx = mem.u16(di + 4);
  for (const a of [0xca, 0xd0, 0xd6, 0xdc, 0xe2]) mem.set16(a, 0xffff);
  for (let si = 0x100; mem.has(si, 0x1c) && mem.u16(si) !== 0xffff; si += 0x1c) {
    if (si === di) continue;
    const dLon = Math.abs(s16(mem.u16(si + 2) - dx));
    const dLat = Math.abs(s16(mem.u16(si + 4) - bx));
    let cx = (dLon >> 8) & 0xff;
    if (cx < dLat) cx = dLat & 0xffff;
    let bp: number;
    if (mem.u8(si + 8) >= 0x28) bp = mem.u8(si + 0x0a) & 0x80 ? 0xe2 : 0xdc;
    else {
      bp = 0xd0;
      if (mem.u8(si + 0x0a) & 0x80) {
        if (mem.u8(0x2a) < mem.u8(si + 0x0b)) continue;
        bp = 0xd6;
      }
    }
    if (cx < mem.u16(bp)) {
      mem.set16(bp, cx);
      mem.set16(bp + 2, si);
    }
    if (cx < mem.u16(0xca)) {
      mem.set16(0xca, cx);
      mem.set16(0xcc, si);
    }
  }
  // loc_05323: the heading from the place to each, in eighths
  const heading = (bp: number) => {
    const to = mem.u16(bp);
    const ok = mem.has(to + 2, 4);
    const h = ok ? (headingTo(dx, bx, mem.u16(to + 2), mem.u16(to + 4)) ?? 0) : 0;
    const dir = (((h + 0x10) & 0xff) >> 5) & 7;
    mem.set8(bp + 2, dir);
    return dir;
  };
  heading(0xde);
  heading(0xe4);
  mem.set16(0x11fd, heading(0xd8) + 0xda);
  heading(0xcc);
  heading(0xd2);
}

/**
 * loc_0331E: a place's variables for the talk (DS:0x4D…0x5B, 0x5C…0x9C,
 * 0xCA…0xE6, 0xF7, 0x11CE, 0x11FD): its name, kind, status, density,
 * stocks, the troops there, the equipment left, who's there, the nearest
 * places.
 */
export function placeVars(mem: GameMemory, di: number): void {
  mem.set16(0x11ce, di);
  mem.set8(0x4e, mem.u8(di + 1));
  mem.set8(0x4f, mem.u8(di));
  mem.set8(0x50, mem.u8(0x1141 + mem.u8(di + 1)));
  mem.set8(0x51, mem.u8(di + 0x0a));
  mem.set8(0x52, mem.u8(di + 0x12));
  mem.set8(0x54, mem.u8(di + 0x1b));
  mem.set8(0x4d, mem.u8(di + 8));
  for (let i = 0; i < 7; i++) mem.set8(0x55 + i, mem.u8(di + 0x14 + i));
  forces(mem, di);
  counts(mem, di);
  // DS:0x53: which of the 7 kinds of equipment are left, from bit 7 down to bit 1
  const free = freeEquipment(mem, di);
  let al = 0;
  for (let i = 0; i < 7; i++) if (free[i]) al |= 0x80 >> i;
  mem.set8(0x53, al);
  whoIsThere(mem, di);
  nearest(mem, di);
}

/** A COMMAND string whose last number the game rewrote (string_replace_number_ending_at_es_si): "for 12 days". */
export interface StringNumber {
  str: number;
  value: number;
}

/**
 * loc_031F6: a troop's variables for the talk (DS:0x2C…0x4A and the text
 * codes 0x83…0x8A at DS:0x11F1…0x11FF), then its place's (loc_0331E). It
 * also updates the troop's production (+0x0C) when it mines. Returns the
 * string whose number was rewritten (COMMAND 0x73 gets the days), if any.
 */
export function troopVars(mem: GameMemory, t: number): StringNumber | null {
  const di = mem.u16(t + 4);
  mem.set16(0x2c, di);
  mem.set8(0x2e, mem.u8(t));
  const occ = mem.u8(t + 3);
  mem.set8(0x30, occ);
  mem.set8(0x2f, occ & 0x0f);
  mem.set16(0x11f3, (occ & 0x0f) + 0x18);
  // loc_032C7: how long it's had the job
  const since = (mem.u16(2) - mem.u16(t + 0x0a)) & 0xffff;
  mem.set16(0x42, since);
  mem.set8(0x41, (since >> 4) & 0xff);
  let str = 0x74;
  let patched: StringNumber | null = null;
  if (!(occ & 0x10)) {
    str = since < 3 ? 0x70 : since < 0x10 ? 0x71 : since < 0x20 ? 0x72 : 0x73;
    if (str === 0x73) {
      patched = { str, value: since >> 4 };
      rewrittenStrings(mem).set(str, patched.value);
    }
  }
  mem.set16(0x11f5, str);
  // loc_0329D: the average (DS:0x4A, kg an hour since it started) and what it mines now (DS:0x48)
  let now = 0;
  if (occ !== 0) mem.set16(t + 0x10, mem.u16(t + 0x10) & 0xfff3);
  else {
    let avg = 0;
    const hours = mem.u16(0x42);
    if (hours) {
      const v = mem.u16(t + 0x0e);
      avg = Math.floor(v / hours);
      if (2 * (v % hours) > hours) avg++;
      avg &= 0xffff;
    }
    mem.set16(0x4a, avg);
    now = production(mem, t, di);
  }
  mem.set16(0x48, now);
  mem.set16(0x32, mem.u16(t + 0x10));
  const f12 = mem.u16(t + 0x12);
  mem.set16(0x34, f12);
  mem.set8(0x31, f12 & 0x0f);
  mem.set16(0x11ff, f12 & 0x0f);
  mem.set8(0x36, motivation(mem, t));
  // the three skills and their levels (strings 0xD1 + skill / 16: On trial, Novice, Average…)
  for (let k = 0; k < 3; k++) {
    const v = mem.u8(t + 0x16 + k);
    mem.set8(0x38 + k, v);
    mem.set16(0x11f7 + 2 * k, (v >> 4) + 0xd1);
  }
  mem.set16(0x44, mem.u16(t + 0x0c));
  const e = mem.u16(t + 0x0e);
  mem.set16(0x46, e);
  mem.set16(0x11f1, (e & 0xff) + 0xe8);
  // loc_0693B: the skill of its line of work
  mem.set8(0x37, mem.u8(t + 0x16 + ((occ & 0x0f) >> 2)));
  mem.set8(0x3b, mem.u8(t + 0x19));
  mem.set8(0x3c, mem.u8(t + 0x1a));
  mem.set8(0x40, ((mem.u16(2) >> 4) - mem.u8(t + 0x14)) & 0xff);
  placeVars(mem, di);
  return patched;
}

/** loc_02E98: the place a line talks about (text codes 0x81 / 0x82: its two name parts). */
export function placeNameCodes(mem: GameMemory, di: number): void {
  mem.set16(0x11ed, mem.u8(di));
  mem.set16(0x11ef, mem.u8(di + 1) + 0x0c);
}

/** loc_02A51: a character's news dropped from the list at DS:0x1190 (for the troop leader, the troop's place's only). */
export function dropNewsOf(mem: GameMemory, id: number, di: number): void {
  const n = mem.u8(0x1190);
  const keep: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = mem.u16(0x1191 + 4 * i);
    const b = mem.u16(0x1193 + 4 * i);
    if (a >> 8 === id && (id !== TROOP_LEADER || b === di)) continue;
    keep.push([a, b]);
  }
  keep.forEach(([a, b], i) => {
    mem.set16(0x1191 + 4 * i, a);
    mem.set16(0x1193 + 4 * i, b);
  });
  mem.set8(0x1190, keep.length);
  if (keep.length !== n) {
    mem.set16(0x1191 + 4 * keep.length, 0);
    mem.set16(0x1193 + 4 * keep.length, 0);
  }
}

// ---------------------------------------------------------------------------
// Reach, menus.

/** loc_07C63: how far a troop is from you for Paul's powers (as loc_07C8F for places, from the troop's +6 / +8). */
export function troopDistance(mem: GameMemory, map: WorldMap, t: number): number {
  const you = mapPosition(mem);
  const step = map.stepTable[Math.min(map.stepTable.length - 1, Math.abs(s16(you.lat)))] || 1;
  const dLon = Math.floor(Math.abs(s16(mem.u16(t + 6) - you.lon)) / step);
  const dLat = Math.abs(s16(you.lat - mem.u16(t + 8)));
  return Math.max(dLon, dLat);
}

/** DS:0x1176: how far Paul reaches (less than 2: only troops where you are). */
export const powers = (mem: GameMemory) => mem.u16(0x1176);

/**
 * loc_0780A: the menu for a picked troop. Out of reach, or captured
 * (+3 & 0x20 but not 0x22): NEXT TROOP / NO MORE ORDERS (DS:0x2122). On the
 * move: CHANGE DESTINATION / NEXT TROOP / Cancel (DS:0x214A). Otherwise the
 * orders (DS:0x210A, loc_07847 dims what it can't do yet).
 */
export function troopMenu(mem: GameMemory, map: WorldMap, t: number, fromTalk = false): MenuEntry[] {
  const occ = mem.u8(t + 3);
  if (troopDistance(mem, map, t) > powers(mem) || (occ & 0x20 && occ !== 0x22))
    return [
      { str: 0x51, cmd: "nextTroop" },
      { str: 0x52, cmd: "noMoreOrders" },
    ];
  if (occ & 0x40)
    return [
      { str: 0x58, cmd: "changeDestination" },
      { str: 0x51, cmd: "nextTroop" },
      { str: 0xa3, cmd: "cancelTroop" },
    ];
  // loc_07847
  let occStr = 0x4f;
  let occOff = true;
  let equipOff = true;
  let moveOff = true;
  if (!(mem.u16(t + 0x12) & 0x400)) {
    const job = occ & 0x0f;
    if (job !== 1) occOff = false;
    if (job === 2) occStr = 0x56;
    else {
      if (mem.u8(0x2a) >= 5) moveOff = false;
      const di = mem.u16(t + 4);
      if (mem.u8(0x2a) >= 4 && !(mem.u16(t + 0x10) & 0x200) && (mem.u8(di + 0x0a) & 8 || mem.u8(di + 8) < 0x28)) {
        const left = freeEquipment(mem, di).reduce((a, b) => a | b, 0);
        if (left | mem.u8(t + 0x19)) equipOff = false;
      }
    }
  }
  return [
    { str: 0x4d, cmd: "askInfo" },
    { str: occStr, cmd: occStr === 0x56 ? "selectOccupation" : "occupation", disabled: occOff },
    { str: 0x4e, cmd: "equipment", disabled: equipOff },
    { str: 0x50, cmd: "moveTroop", disabled: moveOff },
    // [46F3h]: came from a talk's GIVE ORDERS TO TROOP (back to the room) or from the map (CUT CONTACT)
    { str: fromTalk ? 0x52 : 0x53, cmd: "noMoreOrders" },
  ];
}

// ---------------------------------------------------------------------------
// Which troop (loc_05B1E, loc_086CC, loc_086FA).

/** A troop figure on the map (the particle list at DS:0x3CC0, hidden ones left out). */
export interface FigureRef {
  troop: number;
}

/** loc_06917: the troop has a figure on the map. */
const hasFigure = (figures: readonly FigureRef[], t: number) => figures.some((f) => f.troop === t);

/** What the menu line does: centre the map somewhere, then pick a troop (or not). */
export interface Pick {
  /** loc_05B5D: the map centred on you first */
  centreOnYou: boolean;
  /** the troop to pick, its id (0: none) */
  id: number;
}

/**
 * loc_086FA (NEXT TROOP): the next figure's troop after the picked one by
 * id (one of yours), then, without Paul's powers, only at the place you're
 * at. The same id again talks to it again.
 */
export function nextTroop(mem: GameMemory, figures: readonly FigureRef[], current = pickedTroop(mem)): number {
  let best = 0xff;
  let bp = 0;
  for (const f of figures) {
    if (mem.u8(f.troop + 3) >= 0x80) continue;
    const d = (mem.u8(f.troop) - current) & 0xff;
    if (!d || d > best) continue;
    best = d;
    bp = f.troop;
  }
  if (!bp) return 0;
  if (powers(mem) < 2 && mem.u16(bp + 4) !== mem.u16(0x114e)) return 0;
  return mem.u8(bp);
}

/** loc_086CC: CONTACT FREMEN TROOPS / GIVE ORDERS TO TROOP. */
export function contactPick(mem: GameMemory, figures: readonly FigureRef[]): Pick {
  if (!mem.u8(0x28)) return { centreOnYou: false, id: 0 };
  if (powers(mem) < 2) {
    // loc_086B9: the first troop of the place you're at, the map on you
    const di = mem.u16(0x114e);
    return { centreOnYou: true, id: di ? mem.u8(di + 9) : 0 };
  }
  const s = sel(mem);
  let current = s.now;
  if (!current && s.last) {
    // the last one, if it's yours and on the map
    const t = troopDs(s.last);
    if (mem.has(t, TROOP_SIZE) && mem.u8(t + 3) < 0x80 && hasFigure(figures, t)) return { centreOnYou: false, id: s.last };
    current = 0;
  }
  return { centreOnYou: false, id: nextTroop(mem, figures, current) };
}

/**
 * loc_05B1E: FIND PROSPECTORS. The map centres on troop 3 (+6 / +8) and
 * DS:0x1955 = 3; then, if Paul reaches it (powers ≥ 2, or it's at your
 * place and not on the move) and SEE SPICE DENSITY's window isn't open,
 * it goes on as CONTACT FREMEN TROOPS.
 */
export function findProspectors(mem: GameMemory, densityOpen: boolean): { centre: { lon: number; lat: number }; contact: boolean } {
  setLastTroop(mem, PROSPECTORS);
  const t = troopDs(PROSPECTORS);
  const centre = { lon: mem.u16(t + 6), lat: mem.u16(t + 8) };
  let contact = true;
  if (powers(mem) < 2) {
    if (mem.u8(t + 3) & 0x40) contact = false;
    else if (mem.u16(t + 4) !== mem.u16(0x114e)) contact = false;
  }
  if (densityOpen) contact = false;
  return { centre, contact };
}

// ---------------------------------------------------------------------------
// The talk with the troop's leader.

export interface TroopContact {
  /** the troop's record */
  troop: number;
  id: number;
  /** beyond Paul's reach (DS:0x4C = 0xFF): "TOO FAR TO BE CONTACTED" */
  far: boolean;
  /** what the leader said last */
  line: Line | null;
  /** a COMMAND string's number the game rewrote for this line */
  numbers: StringNumber[];
  /** where the next ASK FOR MORE INFORMATION goes on from ([47BAh]; 0 = the entry's start) */
  next: number;
  /** the troop's equipment row (DS:0x4705…0x470B) when the line is a report (action 7), else null */
  equipment: number[] | null;
}

/** loc_07B58: the talk with a troop ends (it was in reach: its report flags cleared, today noted). */
export function endContact(ctx: Ctx, c: TroopContact | null): void {
  const { mem } = ctx;
  if (c && !c.far) {
    const t = c.troop;
    // loc_01EBE: a troop that told of Chani's disappearance moves the story on
    if (mem.u16(t + 0x12) & 0x800 && ((mem.u8(0x2a) - 0x60) & 0xff) < 4) setGamePhase(ctx, 0x64);
    mem.set16(t + 0x10, mem.u16(t + 0x10) & 0x3f0);
    mem.set16(t + 0x12, mem.u16(t + 0x12) & 0xe5ff);
    mem.set8(t + 0x14, (mem.u16(2) >> 4) & 0xff);
  }
  mem.set8(0x4c, 0);
  sel(mem).now = 0;
}

/** loc_07EFB: the troop's equipment byte as a row of 7 (bit 7 first). */
export const equipmentRow = (byte: number) => Array.from({ length: 7 }, (_, i) => (byte >> (7 - i)) & 1);

/**
 * loc_09719: the leader's next line from `from` (0: the entry's start), or,
 * when there's none left, from the start again. Returns the line, its rewritten
 * strings and where the next one goes on from.
 */
function sayNext(ctx: Ctx, c: TroopContact, numbers?: Map<number, number>): void {
  const { mem } = ctx;
  const start = entryPtr(mem, TROOP_ENTRY);
  for (let pass = 0; pass < 2; pass++) {
    if (!c.far) dropNewsOf(mem, TROOP_LEADER, mem.u16(c.troop + 4));
    const patched = troopVars(mem, c.troop);
    // the string the game rewrote, for the line's text (made in sayLine)
    numbers?.clear();
    if (patched) numbers?.set(patched.str, patched.value);
    placeNameCodes(mem, mem.u16(c.troop + 4));
    if (c.far) mem.set8(0x4c, 0xff);
    ctx.state.answer = 0xff; // loc_0A1C4
    const si = c.next && c.next !== 0xffff ? c.next : start;
    // loc_09F9E with mask 0x20 (said lines with 0x20 are skipped, 0x40 ones always looked at)
    const found = scanLines(ctx, TROOP_LEADER, si, 0x20).found;
    if (found === null) {
      c.next = 0;
      continue;
    }
    const line = sayLine(ctx, TROOP_LEADER, TROOP_ENTRY, start, found, false);
    c.line = line;
    c.numbers = patched ? [patched] : [];
    // a line that ends the talk (action 6, [47A8h]) sends the next one back to the start
    c.next = ctx.state.end ? 0xffff : found + 4;
    ctx.state.end = false;
    c.equipment = ctx.state.answer === 0x80 ? equipmentRow(mem.u8(c.troop + 0x19)) : null;
    return;
  }
  c.line = null;
  c.numbers = [];
  c.equipment = null;
}

/**
 * loc_08685 + loc_07C02: pick troop `id` (one of yours) and let its leader
 * speak. The talk before it ends first (loc_07B58). Null when it isn't one
 * the game picks.
 */
export function contactTroop(ctx: Ctx, map: WorldMap, id: number, before: TroopContact | null, numbers?: Map<number, number>): TroopContact | null {
  const { mem } = ctx;
  if (before && before.id !== id) endContact(ctx, before);
  if (!id || id > LAST_TROOP_ID) return null;
  const t = troopDs(id);
  if (!mem.has(t, TROOP_SIZE) || mem.u8(t + 3) >= 0x80) return null;
  const s = sel(mem);
  s.now = id;
  s.last = id;
  const c: TroopContact = before && before.id === id ? { ...before } : { troop: t, id, far: false, line: null, numbers: [], next: 0, equipment: null };
  c.far = troopDistance(mem, map, t) > powers(mem);
  sayNext(ctx, c, numbers);
  return c;
}

/** ASK FOR MORE INFORMATION (0x7BED → loc_07C02): the leader's next line. */
export function askMore(ctx: Ctx, map: WorldMap, c: TroopContact, numbers?: Map<number, number>): TroopContact {
  const next = { ...c };
  next.far = troopDistance(ctx.mem, map, c.troop) > powers(ctx.mem);
  sayNext(ctx, next, numbers);
  return next;
}

// ---------------------------------------------------------------------------
// On the map screen.

/** loc_0697C: the marker over the picked troop's figure (ONMAP 0x85…0x8C; 0x1916, slower, when it's out of reach). */
export const MARKER_NEAR: readonly (readonly [number, number, number])[] = [0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x8b, 0x8c].map((s) => [s, 0, 0] as const);
export const MARKER_FAR: readonly (readonly [number, number, number])[] = [0x85, 0x85, 0x86, 0x86, 0x87, 0x87, 0x88, 0x88].map((s) => [s, 0, 0] as const);

/**
 * loc_079EE: the leader's box (DS:0x18E9, 227 × 67): at the top when the
 * figure is low on the screen (y ≥ 0x4C), else lower down; the face in the
 * square DS:0x18F3 (x0 + 4, y0 + 3, 61 × 61), the words from DS:0x2244
 * (x0 + 0x49, y0 + 3, 0x99 wide), the equipment from (x0 + 0x80, y0 + 0x2D).
 */
export function talkBox(figureY: number | null, last: { y0: number } = { y0: 5 }) {
  const y0 = figureY === null ? last.y0 : figureY >= 0x4c ? 5 : 0x50;
  const x0 = 5;
  return {
    x0,
    y0,
    x1: 0xe8,
    y1: y0 + 0x43,
    fill: 0xfb,
    edge: 0xf5,
    face: { x0: x0 + 4, y0: y0 + 3, x1: x0 + 4 + 0x3d, y1: y0 + 3 + 0x3d, fill: 0xe4, edge: 0xf5 },
    text: { x: x0 + 0x49, y: y0 + 3, width: 0x99, height: 0x3f, ink: 0xf0 },
    equipment: { x: x0 + 0x80, y: y0 + 0x2d, bottom: y0 + 0x43 },
  };
}
export type TalkBox = ReturnType<typeof talkBox>;

/** DS:0x192F: the equipment's ONMAP pictures (harvester, ornithopter, knife, gun, weirding module, atomics, bulb). */
export const EQUIPMENT_SPRITES = [0x63, 0x68, 0x71, 0x72, 0x73, 0x74, 0x77] as const;
/** COMMAND 0x69 "none" (no equipment). */
export const NO_EQUIPMENT = 0x69;

/**
 * loc_061D3 / loc_07E3D: the equipment row's pictures, each kind a column
 * of its count (h + 2 apart, closer when they don't fit above `bottom`),
 * the next kind one pixel past its width.
 */
export function equipmentLayout(row: number[], size: (sprite: number) => { w: number; h: number } | null, x0: number, y0: number, bottom: number): { sprite: number; x: number; y: number }[] | null {
  if (!row.some((n) => n)) return null;
  const out: { sprite: number; x: number; y: number }[] = [];
  let x = x0;
  row.forEach((count, i) => {
    let cx = count & 0xff;
    if (!cx) return;
    const sprite = EQUIPMENT_SPRITES[i];
    const s = size(sprite) ?? { w: 0, h: 0 };
    let room = (bottom - y0) & 0xffff;
    let step = (s.h & 0xff) + 2;
    if (Math.floor(room / cx) < step) {
      room = (room - step) & 0xffff;
      step = Math.floor(room / cx);
      if (step < 2) {
        step = 2;
        cx = room >> 1;
      }
    }
    for (let k = 0; k < cx; k++) out.push({ sprite, x, y: y0 + k * step });
    x += (s.w & 0x0fff) + 1;
  });
  return out;
}
