/**
 * Time passing (loc_00FD9): each hour DS:2 + 1 and the hourly update
 * loc_01B23:
 *
 *   DS:0xF4  tiredness − 1 (under 0x10 it's gone, and Jessica's remark DS:0xF5)
 *   a new day (DS:0x1174's day ≠ DS:2's, [46DEh]): loc_01C46 — the
 *            chapter's day count (DS:0xFE / 0xFF), people in a room their
 *            place no longer has (loc_01D66), DS:0xD5, the day's spice
 *            (DS:0xA6, 0xAE, 0xB0, 0xB2), the fortresses' spice (loc_01CDA),
 *            who holds Dune (loc_0C02E), the smugglers' stock
 *   until the end (DS:0xC2 < 7):
 *            the troops' hour (loc_06C6F, engine/troopWork.ts)
 *            a new day: wind-traps fill (+0x1B, by the green next to them),
 *            then green drifts back to sand (map_func_qq, loc_065B6)
 *            the hour's own task (CS:0x1DB3): hour 3 the Emperor's
 *            shipment (loc_020A4), hour 4 the Harkonnens' raids
 *            (loc_01F64), hour 8 the news that Paul's troops wait
 *            (string 0x30B), hour 15 the Harkonnen troops grow
 *            (loc_01D10)
 *            then the talk variables of the place you were at (loc_0331E)
 *
 * Hour 3 is engine/emperor.ts, hour 4 engine/raids.ts. Not rebuilt: the battle where you are (DS:0x2B,
 * loc_0503C), the chapter-0x5C / 0x5D scenes (loc_01E43, loc_01D9F) and
 * what's only drawn (the map's figures redrawn, loc_01C18).
 *
 * The Game tab runs the original game, which does all this itself: live
 * memory is left alone.
 */
import type { GameMemory } from "./memory";
import type { Ctx } from "./lines";
import { bindWorld, setHourRunner, worldFor, type WorldMap } from "./travel";
import { addNews } from "./story";
import { placeVars } from "./troopTalk";
import { countHolders } from "./globe";
import { fortressesLeft, greenDrift, newLog, troopsHour, type WorkEvent, type WorkLog } from "./troopWork";
import { random } from "./random";
import { emperorHour } from "./emperor";
import { raidHour } from "./raids";
import { gameEnd } from "./ending";
import { battleCheck } from "./battle";
import { chaniCaresHour, epidemicStarts } from "./epidemic";
import { LOCATION_BASE, LOCATION_SIZE } from "./world";

export interface HourReport {
  hours: number;
  /** new days begun */
  days: number;
  /** spice mined (DS:0xA0, tens of kilograms) */
  spice: number;
  events: WorkEvent[];
  notRebuilt: string[];
  /** true when the hours only moved the clock (live memory, the original runs them) */
  clockOnly: boolean;
  /** the game ended in these hours (DS:0x46D9's reason, engine/ending.ts), else 0 */
  ended: number;
}

export { bindWorld };
export const worldOf = worldFor;

/** CS:0x1D35: the last room of each place kind (+8: sietch layouts 0x00–0x1F, palace 0x20, villages, fortresses). */
const LAST_ROOM = [
  2, 2, 2, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 5, 2, 2, 2, 2, 2, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 0x0c, 1, 1, 1, 1, 1, 1, 1, 3, 3, 3, 3, 3, 3, 3, 3, 2,
];

/** loc_01D66: the twelve characters at a place (+2 = 0x80 | n << 8) in a room their place's layout no longer has go to its first room. */
export function roomsStillThere(mem: GameMemory): void {
  for (let si = 0xfd8, k = 0; k < 12; k++, si += 0x10) {
    const where = mem.u16(si + 2);
    if ((where & 0xff) !== 0x80 || where >> 8 === 0xff) continue;
    const di = (where >> 8) * LOCATION_SIZE + LOCATION_BASE;
    if (!mem.has(di, LOCATION_SIZE)) continue;
    const ax = mem.u16(si);
    const bl = mem.u8(di + 8);
    if (ax >> 8 === bl && (ax & 0xff) <= (LAST_ROOM[bl] ?? 0)) continue;
    mem.set16(si, (bl << 8) | 1);
  }
}

/** loc_01C46: a new day. */
function newDay(ctx: Ctx, map: WorldMap | null, log: WorkLog): void {
  const { mem } = ctx;
  const stage = mem.u8(0x2a);
  const was = mem.u8(0xfe);
  mem.set8(0xfe, stage);
  if (was !== stage) mem.set8(0xff, 0);
  mem.set8(0xff, mem.u8(0xff) + 1);
  roomsStillThere(mem);
  epidemicStarts(ctx, log);
  const d5 = (mem.u8(0xd5) + 1) & 0xff;
  if (d5 >= 2) mem.set8(0xd5, d5);
  // the day's spice: what you hold + what went out today − what you held yesterday
  const out = mem.u16(0x1172);
  mem.set16(0x1172, 0);
  const now = mem.u16(0xa0);
  const before = mem.u16(0x1170);
  mem.set16(0x1170, now);
  let ax = out + now - before;
  if (ax < 0) ax = 0;
  ax &= 0xffff;
  mem.set16(0xa6, ax);
  const last = mem.u16(0xae);
  mem.set16(0xae, ax);
  if (last >= ax) {
    mem.set16(0xb2, last - ax);
    mem.set16(0xb0, 0);
  } else {
    mem.set16(0xb2, 0);
    mem.set16(0xb0, ax - last);
  }
  fortressesLeft(mem);
  if (map) countHolders(mem, map.cells);
  // the smugglers' stock: an item sold out whose price has its top bit comes back (0–3)
  let bx = random.rand();
  for (let si = 0x10d8; mem.has(si, 17) && mem.u8(si) < 0x14; si += 17) {
    if (!(mem.u8(si + 2) & 8)) continue;
    for (let bp = 4; bp >= 0; bp--) {
      if (mem.u8(si + 4 + bp) || !(mem.u8(si + 9 + bp) & 0x80)) continue;
      bx = ((bx << 2) | (bx >>> 14)) & 0xffff;
      mem.set8(si + 4 + bp, bx & 3);
    }
  }
}

/** The places (DS:0x100, until the byte 0xFF). */
function* placeRecords(mem: GameMemory): Generator<number> {
  for (let di = 0x100; mem.has(di, LOCATION_SIZE) && mem.u8(di) !== 0xff; di += LOCATION_SIZE) yield di;
}

/** map_func_qq @0x63F0 (a new day): a wind-trap's water + (green cells among its own and the 5 round it) / 2 + 1, up to 250; then the drift. */
function windtrapsAndDrift(mem: GameMemory, map: WorldMap | null): void {
  if (!map) return;
  for (const di of placeRecords(mem)) {
    if (!(mem.u8(di + 0x0a) & 0x20)) continue;
    let bl = mem.u8(di + 0x1b);
    if (bl >= 0xfa) continue;
    const c = mem.u16(di + 6);
    let dx = 0;
    for (let k = -1; k < 5; k++) if (((map.cells[c + k] ?? 0) & 0x30) === 0x10) dx++;
    bl += (dx >> 1) + 1;
    if (bl > 0xfa) bl = 0xfa;
    mem.set8(di + 0x1b, bl);
  }
  greenDrift(mem, map);
}

/** loc_01D10 (hour 15): on a coin (rol DS:0) every Harkonnen troop of 1–199 grows by one. */
export function harkonnensGrow(mem: GameMemory): boolean {
  const v = mem.u16(0);
  mem.set16(0, ((v << 1) | (v >> 15)) & 0xffff);
  if (!(v & 0x8000)) return false;
  for (let si = 0x8aa; si < 0xfa0; si += 27) {
    if (!(mem.u8(si + 0x10) & 0x80)) continue;
    const p = mem.u8(si + 0x1a);
    if (((p - 1) & 0xff) < 0xc7) mem.set8(si + 0x1a, p + 1);
  }
  return true;
}

/** loc_01B23: one hour, DS:2 already moved on. */
function hour(ctx: Ctx, map: WorldMap | null, log: WorkLog): boolean {
  const { mem } = ctx;
  let al = (mem.u8(0xf4) - 1) & 0xff;
  if (((al ^ 0x80) - 0x80) < 0x10) {
    al = 0;
    mem.set8(0xf5, 0);
  }
  mem.set8(0xf4, al);
  const t = mem.u16(2);
  const old = mem.u16(0x1174);
  mem.set16(0x1174, t);
  const isNewDay = ((old & 0xf0) - (t & 0xf0)) & 0xff ? true : false;
  if (isNewDay) newDay(ctx, map, log);
  if (mem.u8(0xc2) >= 7) {
    return isNewDay;
  }
  chaniCaresHour(ctx, log);
  const place = mem.u16(0x11ce);
  const saved = mem.u16(0x11f7);
  troopsHour(ctx, map, isNewDay, log);
  if (isNewDay) windtrapsAndDrift(mem, map);
  switch (t & 15) {
    case 3: {
      const e = emperorHour(ctx);
      if (e) log.events.push({ kind: "emperor", troop: 0, place: 0, text: e.text });
      break;
    }
    case 4:
      raidHour(ctx, map, log);
      break;
    case 8:
      // loc_01DDA: the Emperor's demand waits (DS:0xBF bit 0x10), Duncan isn't with you (DS:0x10 bit 3), you're not
      // in the communication room (DS:0x0B = 8): Duncan's news "don't forget the spice shipments" (kind 0x0B, id 3)
      if (mem.u8(0xbf) & 0x10 && !(mem.u16(0x10) & 8) && mem.u8(0x0b) !== 8 && !mem.u8(0xc2)) addNews(ctx, 0x30b, 0);
      break;
    case 15:
      harkonnensGrow(mem);
      break;
  }
  if (place && mem.has(place, LOCATION_SIZE)) placeVars(mem, place);
  mem.set16(0x11f7, saved);
  // loc_01BEC: a battle round you, decided or not
  if (mem.u8(0x2b)) battleCheck(mem);
  return isNewDay;
}

/**
 * loc_00FD9: `n` hours. With live memory (the Game tab) only the clock
 * moves: the original game runs its own update there.
 */
export function passHours(ctx: Ctx, n: number, map: WorldMap | null = worldOf(ctx.mem)): HourReport {
  const { mem } = ctx;
  const log = newLog();
  let days = 0;
  if (n <= 0) return { hours: 0, days, spice: 0, events: [], notRebuilt: [], clockOnly: false, ended: gameEnd(mem) };
  if (mem.live) {
    mem.set16(2, (mem.u16(2) + n) & 0xffff);
    return { hours: n, days, spice: 0, events: [], notRebuilt: [], clockOnly: true, ended: 0 };
  }
  if (!map) log.notRebuilt.add("the map's cells (no map loaded): green, troops on the move");
  let k = 0;
  // once the game is over (DS:0x46D9) the main loop shows the end next: the rest of the hours don't matter
  while (k < n && !gameEnd(mem)) {
    mem.set16(2, (mem.u16(2) + 1) & 0xffff);
    k++;
    if (hour(ctx, map, log)) days++;
  }
  return { hours: k, days, spice: log.spice, events: log.events, notRebuilt: [...log.notRebuilt], clockOnly: false, ended: gameEnd(mem) };
}

/** FIGHT FOR A WHOLE DAY (loc_00FC5): up to 16 hours, while the battle round you goes on. */
export function fightAllDay(ctx: Ctx, map: WorldMap | null = worldOf(ctx.mem)): HourReport {
  const total: HourReport = { hours: 0, days: 0, spice: 0, events: [], notRebuilt: [], clockOnly: false, ended: 0 };
  for (let k = 0; k < 16 && ctx.mem.u8(0x2b) && !gameEnd(ctx.mem); k++) {
    const r = passHours(ctx, 1, map);
    total.hours += r.hours;
    total.days += r.days;
    total.spice += r.spice;
    total.events.push(...r.events);
    for (const t of r.notRebuilt) if (!total.notRebuilt.includes(t)) total.notRebuilt.push(t);
  }
  total.ended = gameEnd(ctx.mem);
  return total;
}

/** One line for a report ("3 hours pass: 41 kg of spice mined, troop 7 arrives at Tabr"). */
export function reportText(r: HourReport, max = 4): string {
  const head = r.hours === 1 ? "an hour passes" : `${r.hours} hours pass`;
  const bits: string[] = [];
  if (r.days) bits.push(r.days === 1 ? "a new day" : `${r.days} new days`);
  if (r.spice) bits.push(`${r.spice * 10} kg of spice mined`);
  const ev = r.events.filter((e) => e.kind !== "settled" && e.kind !== "spice");
  for (const e of ev.slice(0, max)) bits.push(e.text);
  if (ev.length > max) bits.push(`${ev.length - max} more`);
  return bits.length ? `${head}: ${bits.join("; ")}` : head;
}

// flying passes the hours through here (travel.ts can't import this module: it's below it)
setHourRunner((ctx, n, map) => passHours(ctx, n, map ?? undefined));
