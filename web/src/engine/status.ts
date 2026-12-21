/**
 * Paul's standing at a glance (not in the original: our status panel over
 * the map, Play and Game tabs). Everything is read from the game's memory,
 * the same numbers the game keeps:
 *
 * - spice DS:0xA0 (tens of kg), the day's mining DS:0xA6 (each new day,
 *   hourly.ts), what the Emperor asks DS:0xBC (loc_022B1);
 * - charisma DS:0x29, shown halved like SEE RESULTS does
 *   (ui_stats_draw_ingame_day_and_charisma @0xBDFA: "CHARISMA = n"); the
 *   Water of Life needs 100 (shown 50, @0x2CEE);
 * - Paul's reach DS:0x1176 once his powers have woken (2 and up: troops
 *   and sietches reached from afar, @0x8731; 0xFFE2 after the Water of Life);
 * - the troops (DS:0x8AA) yours and the Harkonnens', by job;
 * - the places found, who follows you (character flag 0x40).
 */

import { emperorStatus } from "./emperor";
import { TROOP_JOBS } from "../codecs/constants";
import { contactDistance } from "./globe";
import { EXTRA_FIRST, type GameMemory } from "./memory";
import type { WorldMap } from "./travel";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { characters, gameTime, locations } from "./world";

/** charisma's top (increase_charisma_by_al @0x6F78 stops at 0xC8) */
export const CHARISMA_MAX = 0xc8;
/** the Water of Life needs this much charisma (raw, @0x2CEE) */
export const WATER_OF_LIFE_CHARISMA = 0x64;
/** Paul's powers have woken (desert.ts telepathy) */
export const POWER_WOKEN = 2;

export interface StatusCount {
  troops: number;
  men: number;
}

export interface GameStatus {
  day: number;
  hour: number;
  /** GameStage DS:0x2A */
  stage: number;
  /** DS:0xA0 in tens of kg */
  spice: number;
  /** DS:0xA6: the spice of the last day (tens of kg) */
  mined: number;
  /** DS:0xBC: what the Emperor asks (tens of kg), 0 = nothing yet */
  emperor: number;
  /** the shipments in a few words (engine/emperor.ts), null before they start */
  shipments: string | null;
  /** DS:0x29 raw (the game shows half) */
  charisma: number;
  /** Paul has drunk the Water of Life (DS:0x0A bit 1) */
  waterOfLife: boolean;
  /** DS:0x1176 (steps, contactDistance), null until his powers wake */
  reach: number | null;
  /** the sietches found that Paul reaches from where you are (with the map) */
  inReach: number | null;
  yours: StatusCount & { jobs: { job: string; troops: number; men: number }[] };
  harkonnen: StatusCount;
  sietches: { found: number; all: number };
  fortresses: { harkonnen: number; all: number };
  /** characters following you (flag 0x40) */
  followers: string[];
}

export function gameStatus(mem: GameMemory, map?: WorldMap | null): GameStatus {
  const t = gameTime(mem);
  const yours = { troops: 0, men: 0 };
  const harkonnen = { troops: 0, men: 0 };
  const jobs = new Map<string, { troops: number; men: number }>();
  for (let i = 0; i < TROOP_COUNT; i++) {
    const si = TROOP_BASE + TROOP_SIZE * i;
    if (!mem.has(si, TROOP_SIZE) || mem.u8(si) !== i + 1) break;
    const job = mem.u8(si + 3);
    const pop = mem.u8(si + 0x1a);
    // countHolders @0xC02E: not counted with +3 bit 5; Harkonnen +0x10 bit 7; yours +3 bit 7 clear
    if (job & 0x20) continue;
    if (mem.u8(si + 0x10) & 0x80) {
      harkonnen.troops++;
      harkonnen.men += pop;
    } else if (!(job & 0x80)) {
      yours.troops++;
      yours.men += pop;
      const name = job & 0x40 ? "On the move" : (TROOP_JOBS[job & 0x0f] ?? `job ${job & 0x0f}`);
      const j = jobs.get(name) ?? { troops: 0, men: 0 };
      j.troops++;
      j.men += pop;
      jobs.set(name, j);
    }
  }
  const places = locations(mem).filter((l) => l.n < EXTRA_FIRST);
  const sietches = places.filter((l) => l.kind < 0x20);
  const forts = places.filter((l) => l.kind >= 0x28 && l.kind < 0x30);
  const fortHeld = forts.filter((l) => {
    let id = mem.u8(l.ds + 9);
    for (let g = 0; id && g < TROOP_COUNT; g++) {
      const si = TROOP_BASE + TROOP_SIZE * (id - 1);
      if (!mem.has(si, TROOP_SIZE)) return false;
      if (mem.u8(si + 0x10) & 0x80 && !(mem.u8(si + 3) & 0x20)) return true;
      id = mem.u8(si + 1);
    }
    return false;
  });
  const power = mem.u16(0x1176);
  const found = sietches.filter((l) => !(l.status & 0x80));
  return {
    day: t.day,
    hour: t.hour,
    stage: mem.u8(0x2a),
    spice: mem.u16(0xa0),
    mined: mem.u16(0xa6),
    emperor: mem.u16(0xbc),
    shipments: emperorStatus(mem),
    charisma: mem.u8(0x29),
    waterOfLife: !!(mem.u8(0x0a) & 2),
    reach: power >= POWER_WOKEN ? power : null,
    inReach: power >= POWER_WOKEN && map ? found.filter((l) => contactDistance(mem, map, l) <= power).length : null,
    yours: { ...yours, jobs: [...jobs].map(([job, v]) => ({ job, ...v })).sort((a, b) => b.men - a.men) },
    harkonnen,
    sietches: { found: found.length, all: sietches.length },
    fortresses: { harkonnen: fortHeld.length, all: forts.length },
    followers: characters(mem)
      .filter((c) => c.flags & 0x40)
      .map((c) => c.name),
  };
}

/** Charisma as the game shows it (SEE RESULTS: DS:0x29 / 2). */
export const shownCharisma = (raw: number) => raw >> 1;

/** Paul's reach in words: after the Water of Life it covers all of Dune. */
export function reachText(s: GameStatus): string {
  if (s.reach == null) return "not woken yet";
  if (s.waterOfLife || s.reach >= 0x8000) return "all of Dune";
  return `${s.reach} steps`;
}
