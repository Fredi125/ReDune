/**
 * New places from packs: a profile's WORLD/PLACES.JSON adds locations to
 * Dune for the rebuilt game (the Play tab). The original keeps exactly 70
 * locations in a fixed table, so these get records past the saved data
 * (location 160 on, memory.ts EXTRA_FIRST) and aren't written to a save.
 *
 *   {
 *     "places": [
 *       {
 *         "name": "Oasis of the Lost",
 *         "lon": 30000, "lat": 22,        // map position (lon: a full turn = 65536; lat: −98..98, south +)
 *         "like": "Tuono-Tabr",           // rooms and outside view of this location (or "kind": 0x00..0x30)
 *         "found": "start",               // on the map from the start; or a GameStage: spotted
 *                                         // when you fly near with someone from that chapter on (default 0)
 *         "onFoot": true,                 // only found by following tracks in the desert, not from
 *                                         // the air (WORLD/EVENTS.JSON "tracks" must be on)
 *         "ornithopters": 1,              // equipment there (also harvesters, knives, guns,
 *                                         // weirdingModules, atomics, bulbs)
 *         "gameName": "Arrakeen-Pyort"    // its name in the original game, where the ones with a
 *                                         // sietch's rooms come one at a time in Celimyn-Tuek's record
 *                                         // (engine/spareSlot.ts; default: a name free in its region)
 *       }
 *     ]
 *   }
 */
import { EXTRA_DS, EXTRA_FIRST, type GameMemory } from "./memory";
import type { WorldMap } from "./travel";
import { LOCATION_BASE, locations, LOCATION_SIZE } from "./world";

export const PLACES_PATH = "WORLD/PLACES.JSON";
export const MAX_PLACES = 256 - EXTRA_FIRST;

const EQUIPMENT = ["harvesters", "ornithopters", "knives", "guns", "weirdingModules", "atomics", "bulbs"] as const;

export interface PackPlace {
  name: string;
  lon: number;
  lat: number;
  like?: string;
  kind?: number;
  region?: number;
  found?: "start" | number;
  /** found only by following tracks on foot (encounters.ts), never spotted from the air */
  onFoot?: boolean;
  /** Its pictures' folder, HD/PLACE/<art>/ (default: from its name; set it to keep them when renaming). */
  art?: string;
  /** Its name in the original game, one of the game's own pairs ("Arrakeen-Pyort"): the moving sietch (engine/spareSlot.ts) gives it one free in its region otherwise. */
  gameName?: string;
  /** Its spice density (0–250, default: the place it's like): the original game only. */
  density?: number;
  harvesters?: number;
  ornithopters?: number;
  knives?: number;
  guns?: number;
  weirdingModules?: number;
  atomics?: number;
  bulbs?: number;
}

/** A folder name for a place's pictures: HD/PLACE/<this>/ (letters, digits and _, upper case). */
export function artFolder(name: string): string {
  const f = name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 32);
  return f || "PLACE";
}

/** The picture folder a place uses. */
export const placeFolder = (p: PackPlace) => artFolder(typeof p.art === "string" && p.art.trim() ? p.art : p.name);

/** Read WORLD/PLACES.JSON; problems are reported, not thrown. */
export function parsePlaces(text: string): { places: PackPlace[]; problems: string[] } {
  const problems: string[] = [];
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { places: [], problems: [`${PLACES_PATH} isn't valid JSON: ${(e as Error).message}`] };
  }
  const list = Array.isArray(json) ? json : (json as { places?: unknown })?.places;
  if (!Array.isArray(list)) return { places: [], problems: [`${PLACES_PATH} needs a "places" list`] };
  const places: PackPlace[] = [];
  list.forEach((p, i) => {
    const o = p as Record<string, unknown>;
    const name = typeof o?.name === "string" && o.name.trim() ? o.name.trim() : `place ${i + 1}`;
    if (typeof o?.lon !== "number" || typeof o?.lat !== "number") {
      problems.push(`${name}: needs "lon" and "lat" numbers`);
      return;
    }
    if (Math.abs(o.lat) > 96) {
      problems.push(`${name}: "lat" must be between −96 and 96`);
      return;
    }
    places.push({ ...(o as object), name, lon: Math.round(o.lon) & 0xffff, lat: Math.round(o.lat) } as PackPlace);
  });
  if (places.length > MAX_PLACES) {
    problems.push(`only the first ${MAX_PLACES} places are used`);
    places.length = MAX_PLACES;
  }
  return { places, problems };
}

/**
 * Put the places into the game's memory and on the map: a 28-byte record
 * each, like the game's (+0/+1 name parts, +2/+4 position snapped to its
 * cell, +6 the cell, +8 kind, +0x0A status 0x80 until found, +0x0B the
 * chapter it can be found from, +0x14.. equipment), and bit 0x40 on its cell.
 */
export function installPlaces(mem: GameMemory, map: WorldMap, places: PackPlace[]): string[] {
  const problems: string[] = [];
  mem.extra.fill(0);
  mem.extraNames = [];
  mem.extraOnFoot = new Set();
  mem.extraArt = [];
  const taken = new Map<number, string>();
  for (const l of locations(mem)) taken.set(mem.u16(l.ds + 6), l.name);
  // a save from the original with the moving sietch there: Celimyn-Tuek's record is this place already (engine/spareSlot.ts)
  const slotCell = mem.u16(LOCATION_BASE + LOCATION_SIZE * 69 + 6);
  const byName = new Map(locations(mem).map((l) => [l.name.toLowerCase(), l]));
  for (const p of places) {
    const like = p.like ? byName.get(p.like.toLowerCase()) : undefined;
    if (p.like && !like) problems.push(`${p.name}: no location called “${p.like}” (rooms of the palace used)`);
    const kind = typeof p.kind === "number" ? p.kind & 0xff : like ? like.kind : 0x20;
    if (kind > 0x30) {
      problems.push(`${p.name}: kind ${kind} is past the game's rooms (0x00–0x30)`);
      continue;
    }
    const lon = map.snap(p.lon, p.lat);
    const cell = map.cell(lon, p.lat);
    const clash = taken.get(cell);
    if (clash && cell === slotCell && mem.u16(LOCATION_BASE + LOCATION_SIZE * 69 + 2) === lon) {
      problems.push(`${p.name}: in this save it's in Celimyn-Tuek's record (the moving sietch brought it there in the original), as ${clash}`);
      continue;
    }
    if (clash) {
      problems.push(`${p.name}: on the same map cell as ${clash}; move it a little`);
      continue;
    }
    const n = mem.extraNames.length;
    const ds = EXTRA_DS + LOCATION_SIZE * n;
    mem.set8(ds, typeof p.region === "number" ? p.region : like ? like.region : 1);
    mem.set8(ds + 1, 0xff);
    mem.set16(ds + 2, lon);
    mem.set16(ds + 4, p.lat & 0xffff);
    mem.set16(ds + 6, cell);
    mem.set8(ds + 8, kind);
    const start = p.found === "start";
    mem.set8(ds + 0x0a, start ? 0 : 0x80);
    mem.set8(ds + 0x0b, start ? 0 : Math.max(0, Math.min(0xff, typeof p.found === "number" ? p.found : 0)));
    EQUIPMENT.forEach((k, i) => mem.set8(ds + 0x14 + i, Math.max(0, Math.min(0xff, Number(p[k] ?? 0) || 0))));
    if (p.onFoot === true && !start) mem.extraOnFoot.add(EXTRA_FIRST + n);
    else if (p.onFoot !== undefined && typeof p.onFoot !== "boolean") problems.push(`${p.name}: "onFoot" should be true or false`);
    if (p.art !== undefined && typeof p.art !== "string") problems.push(`${p.name}: "art" should be a folder name`);
    mem.extraNames.push(p.name);
    mem.extraArt.push(placeFolder(p));
    taken.set(cell, p.name);
    map.cells[cell] |= 0x40;
  }
  return problems;
}
