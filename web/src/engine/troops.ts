/**
 * The troops (DS:0x8AA, 68 records of 27 bytes, CD v3.7). The layout as the
 * Swift rebuild documents it (swift-dune `Troop.swift`), checked against the
 * sample saves (every location's chain points back at it):
 *
 *   +0     id (1..68; 0 ends the table)
 *   +1     the next troop at the same location (0 = none); the location's +9 is the first
 *   +2     position
 *   +3     occupation: bit 0x80 = not working for you yet, bit 0x20 = not counted
 *   +4     the location (the DS address of its record)
 *   +0x10  flags (word): bit 0x80 = Harkonnen
 *   +0x15  motivation, +0x16..0x18 spice / army / ecology skill, +0x19 equipment
 *   +0x1A  population (a byte)
 *
 * The game adds the populations up for the results screen (DS:0xAA yours,
 * DS:0xAC the Harkonnen's: refreshResultsPopulations in swift-dune), when
 * it's shown, so changing a troop needs nothing else.
 */
import type { GameMemory } from "./memory";
import { locations, type LocationRec } from "./world";

export const TROOP_BASE = 0x8aa;
export const TROOP_SIZE = 27;
export const TROOP_COUNT = 68;
export const MAX_POPULATION = 0xff;

export interface Troop {
  id: number;
  /** its record's DS address */
  ds: number;
  location: LocationRec | null;
  occupation: number;
  flags: number;
  population: number;
  harkonnen: boolean;
  /** working for you (a Fremen troop with occupation bit 0x80 clear) */
  yours: boolean;
}

export const troopRecord = (id: number) => TROOP_BASE + TROOP_SIZE * (id - 1);

function read(mem: GameMemory, id: number, at: LocationRec | null): Troop | null {
  if (id < 1 || id > TROOP_COUNT) return null;
  const ds = troopRecord(id);
  if (!mem.has(ds, TROOP_SIZE) || mem.u8(ds) !== id) return null;
  const occupation = mem.u8(ds + 3);
  const flags = mem.u16(ds + 0x10);
  const harkonnen = !!(flags & 0x80);
  return { id, ds, location: at, occupation, flags, population: mem.u8(ds + 0x1a), harkonnen, yours: !harkonnen && !(occupation & 0x80) };
}

/** The troops at a location: its +9, then each one's +1. */
export function troopsAt(mem: GameMemory, l: LocationRec): Troop[] {
  const out: Troop[] = [];
  let id = mem.has(l.ds, 10) ? mem.u8(l.ds + 9) : 0;
  for (let guard = 0; id && guard < TROOP_COUNT; guard++) {
    const t = read(mem, id, l);
    if (!t) break;
    out.push(t);
    id = mem.u8(t.ds + 1);
  }
  return out;
}

/** Every troop at a location, with it. */
export function allTroops(mem: GameMemory): Troop[] {
  return locations(mem).flatMap((l) => troopsAt(mem, l));
}

/** A Fremen troop: not the Harkonnen's, and counted (occupation bit 0x20 clear). */
export const isFremen = (t: Troop) => !t.harkonnen && !(t.occupation & 0x20);

/** Add people to a troop (up to 255, the byte's limit). */
export function addPopulation(mem: GameMemory, t: Troop, n: number): { before: number; after: number; added: number } {
  const before = mem.u8(t.ds + 0x1a);
  const after = Math.max(0, Math.min(MAX_POPULATION, before + Math.round(n)));
  mem.set8(t.ds + 0x1a, after);
  t.population = after;
  return { before, after, added: after - before };
}
