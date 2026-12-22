/**
 * What the old testing station's rooms work with (station.ts, stationWest.ts):
 * the places round it, the people and equipment there, the clock, and how
 * things are counted out in its texts.
 */
import { trainable } from "./council";
import { CHANI, companions, HARAH, STILGAR } from "./deeds";
import { refreshPopulations, WATER, WATER_MAX } from "./encounters";
import { harkonnenHeld, type IntelLog, intelOf } from "./mapInfo";
import type { GameMemory } from "./memory";
import { robotHome } from "./robot";
import { SLOT, SLOT_DS } from "./spareSlot";
import { at } from "./stationLayout";
import { living } from "./stationCrews";
import type { StationRules } from "./stationRules";
import { freeEquipment, isPackPlace } from "./travel";
import { MAX_POPULATION, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { locations, type LocationRec } from "./world";

export const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
export const pick = ([lo, hi]: [number, number], rng: { rand(): number }) => lo + (rng.rand() % (hi - lo + 1));
/** Where a place's store begins (+0x14: harvester, ornithopter, krys, laser gun, weirding, atomic, bulb), a byte each. */
export const STORE = 0x14;
export const STORE_SIZE = 7;

/** Days (rounded up) until the hour kept at `off` (0: it has come). */
export function wait(mem: GameMemory, off: number): number {
  const t = mem.u16(at(off));
  const left = t ? s16(t - mem.u16(2)) : 0;
  return left > 0 ? Math.ceil(left / 16) : 0;
}
export const later = (mem: GameMemory, off: number, days: number) => mem.set16(at(off), days ? (mem.u16(2) + days * 16) & 0xffff || 1 : 0);
export const again = (days: number) => (days <= 1 ? "again tomorrow" : `again in ${days} days`);

/** Equipment slots in a place's record (DS +0x14…). */
export const HARVESTERS = 0x14;
export const ORNIS = 0x15;
export const KRYS = 0x16;
export const LASERS = 0x17;
export const WEIRDING = 0x18;
export const ATOMICS = 0x19;
export const BULBS = 0x1a;

export const kg = (n: number) => `${n.toLocaleString("en")} kg of spice`;
export const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const range = ([a, b]: [number, number]) => (a === b ? String(a) : `${a}–${b}`);
export const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The Harkonnens at a place (their troops' records). */
export function garrison(mem: GameMemory, l: LocationRec): number[] {
  const out: number[] = [];
  let id = mem.u8(l.ds + 9);
  for (let guard = 0; id && guard < TROOP_COUNT; guard++) {
    const t = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== id) break;
    if (mem.u8(t + 0x10) & 0x80 && mem.u8(t + 0x1a) > 1) out.push(t);
    id = mem.u8(t + 1);
  }
  return out;
}

/** How far a place is from the station, squared (rows and cells of the row between). */
export function apart(mem: GameMemory, l: LocationRec): number {
  const la = s16(mem.u16(l.ds + 4));
  const lb = s16(mem.u16(SLOT_DS + 4));
  const cells = 398 * Math.cos(((la + lb) / 2 / 99) * (Math.PI / 2));
  const dx = (s16(mem.u16(l.ds + 2) - mem.u16(SLOT_DS + 2)) / 0x10000) * cells;
  return dx * dx + (la - lb) * (la - lb);
}
export const byDistance = (mem: GameMemory, ls: LocationRec[]) => ls.map((l) => ({ l, d: apart(mem, l) })).sort((a, b) => a.d - b.d || a.l.n - b.l.n).map((x) => x.l);

/** A sietch on your map (not the station itself, nor a place only the rebuilt game has). */
export const mySietch = (l: LocationRec) => l.kind < 0x20 && !(l.status & 0x80) && !isPackPlace(l) && l.n !== SLOT;

/** The closest sietch on your map. */
export const closest = (mem: GameMemory, ok: (l: LocationRec) => boolean = () => true): LocationRec | null =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && ok(l)))[0] ?? null;
export const NOWHERE = "no sietch on your map to send them to";

/** The two closest wind-traps (+0x0A bit 0x20) with room for water. */
export const windtraps = (mem: GameMemory) =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && (l.status & 0x20) !== 0 && mem.u8(l.ds + WATER) < WATER_MAX)).slice(0, 2);

/** The closest place the Harkonnens hold on your map, with men in it. */
export const stormTarget = (mem: GameMemory): LocationRec | null =>
  byDistance(mem, locations(mem).filter((l) => !(l.status & 0x80) && !isPackPlace(l) && harkonnenHeld(mem, l) && garrison(mem, l).length > 0))[0] ?? null;

/** The closest sietches on your map nobody has prospected (+0x0A bit 0x40), at most three. */
export const unprospected = (mem: GameMemory): LocationRec[] =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && !(l.status & 0x40))).slice(0, 3);

export const withPaul = (mem: GameMemory, id: number) => companions(mem).has(id);
/** The Fremen with you, by name: they won't go in to the machine. */
export const fremenWith = (mem: GameMemory) => [STILGAR, CHANI, HARAH].map((id) => companions(mem).get(id)).filter((n): n is string => !!n);

// ---- the station's work: a troop of yours there, and what it brought -------

export const SELF = { ds: SLOT_DS } as LocationRec;
/** The men of yours at the station who can work (not on the move). */
export const crew = (mem: GameMemory) => trainable(mem, SELF);
export const crewMen = (mem: GameMemory) => crew(mem).reduce((n, t) => n + mem.u8(t + 0x1a), 0);
/** …and those who live there for good (stationCrews.ts): what the station's own work can count on. */
export const workers = (mem: GameMemory, rules: StationRules) => crewMen(mem) + living(mem, rules);
/** Too few of them, and the robot does it. */
export const byRobotNow = (mem: GameMemory, rules: StationRules) => workers(mem, rules) < rules.crew && robotHome(mem);
/** Item i (0 harvester … 6 bulb) is at the station: free in its store, or with a troop of yours there (+0x19). */
export const there = (mem: GameMemory, i: number) => freeEquipment(mem, SLOT_DS)[i] + crew(mem).filter((t) => mem.u8(t + 0x19) & (0x80 >> i)).length;
/** Use up one: out of the store, and out of a troop's hands when none was free (as a worm does with a harvester, loc_0714C). */
export function takeThere(mem: GameMemory, i: number): void {
  if (!freeEquipment(mem, SLOT_DS)[i]) {
    const t = crew(mem).find((x) => mem.u8(x + 0x19) & (0x80 >> i));
    if (t !== undefined) mem.set8(t + 0x19, mem.u8(t + 0x19) & ~(0x80 >> i));
  }
  mem.set8(SLOT_DS + STORE + i, Math.max(0, mem.u8(SLOT_DS + STORE + i) - 1));
}
/** Why the station's work can't be done: not enough of your people there (and the robot isn't home to do it for them). */
export function hands(mem: GameMemory, rules: StationRules): string | null {
  const men = workers(mem, rules);
  if (men >= rules.crew || robotHome(mem)) return null;
  const live = living(mem, rules);
  if (live) return `it takes ${rules.crew} men: ${live} live here, and ${crewMen(mem) ? `you have ${crewMen(mem)} more` : "no troop of yours is with them"}`;
  return men ? `it takes ${rules.crew} men, and you have ${men} here` : `it takes ${rules.crew} men, and no troop of yours is here: send one from the map`;
}

/** Equipment into a place's store (at most 255): how many went in. */
export function give(mem: GameMemory, l: LocationRec, off: number, n: number): number {
  const was = mem.u8(l.ds + off);
  mem.set8(l.ds + off, Math.min(255, was + n));
  return mem.u8(l.ds + off) - was;
}
/** What's said when the robot did the work: your people there don't like it (their motivation goes down). */
export function robotWorked(mem: GameMemory, rules: StationRules): string {
  if (!byRobotNow(mem, rules)) return "";
  const troops = crew(mem);
  for (const t of troops) mem.set8(t + 0x15, Math.max(0, mem.u8(t + 0x15) - rules.robot.grudge));
  return ` The robot did the work of ${rules.crew} men, in the dark, without a word.${troops.length && rules.robot.grudge ? ` Your people here won't stand next to it (motivation down by ${rules.robot.grudge}).` : ""}`;
}

/** Men for a troop of yours (up to the most it can have): one at the station, else in the closest sietch that has room for some. Null: there's none. */
export function addMenNear(mem: GameMemory, n: number): { name: string; before: number; after: number } | null {
  const room = (t: number) => mem.u8(t + 0x1a) < MAX_POPULATION;
  const here = crew(mem).find(room);
  const l = here === undefined ? closest(mem, (x) => trainable(mem, x).some(room)) : null;
  const t = here ?? (l ? trainable(mem, l).find(room) : undefined);
  if (t === undefined) return null;
  const before = mem.u8(t + 0x1a);
  const after = Math.min(MAX_POPULATION, before + n);
  mem.set8(t + 0x1a, after);
  refreshPopulations(mem);
  return { name: l?.name ?? "the station", before, after };
}

/** You know everything there is to know of a Harkonnen place (the log: what you learnt before). */
export const knowsAll = (mem: GameMemory, l: LocationRec, log?: IntelLog | null) => (intelOf(mem, l, log) ?? 0) >= 3;
