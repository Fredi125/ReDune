/**
 * The map's info layer (ours, not in the original): what the game knows of
 * each place you've found, the quests up, how far Paul reaches, the troops
 * on their way and what the next hours will likely bring, read from memory
 * (a save in the Play tab, the running game in the Game tab). Nothing here
 * changes `mem`: the forecasts run on a copy.
 *
 *   place (DS:0x100 + 28 · (n − 1)):  +2 lon, +4 lat, +8 kind (appearance),
 *     +9 first troop, +0x0A status (0x02 under attack, 0x20 wind-trap,
 *     0x40 prospected, 0x80 not found), +0x11 spice kept, +0x12 density,
 *     +0x14..0x1A equipment (harvesters, ornithopters, krysknives, laser
 *     guns, weirding modules, atomics, bulbs), +0x1B water
 *   troop (DS:0x8AA + 27 · (id − 1)):  +3 occupation (0x80 not yours yet,
 *     0x40 on the move, 0x20 not counted, & 0x0F the job), +4 where it is
 *     or goes, +6 / +8 its position on the way, +0x10 flags (0x80
 *     Harkonnen), +0x19 equipment (0x40 an ornithopter: 8 steps an hour),
 *     +0x1A population
 *
 * What a Harkonnen-held place holds is ours to know only as far as you've
 * spied on it or fought there (`intelNow`, kept by `noteIntel`): its troops'
 * men roughly after an hour of espionage, exactly after INTEL_HOURS[1] (or
 * the game's own find, loc_072B0), their equipment and the place's stock
 * after INTEL_HOURS[2] (or the game's measure); a fight there shows all.
 * Troops the game hides (+0x10 bit 0x10: no figure on its map either) are
 * never listed.
 *
 * Paul's reach is DS:0x1176 (loc_07C8F's distance: the longitude gap in
 * steps of your row or the rows between, whichever is more); the Emperor's
 * next demand comes at hour 3 of day DS:0x118D (loc_020A4), a raid can come
 * at hour 4 of an even day (loc_01F64, the target from ui_comm @0x2017).
 */
import { EQUIPMENT_FLAGS, TROOP_JOBS } from "../codecs/constants";
import { drankWaterOfLife, hasStillsuits } from "./desert";
import { gameDay as emperorDay, moodLevel } from "./emperor";
import { layPath, type Spot, type SpotState, spotState, type QuestLog as SpotLog, type SpotKind, questTime, type QuestRules, type QuestsDone, type Square } from "./footMap";
import { contactDistance } from "./globe";
import type { GameMemory } from "./memory";
import { raidTarget } from "./raids";
import { mapPosition, type WorldMap } from "./travel";
import { STATION_KIND } from "./stationLayout";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { troopStep } from "./troopWork";
import { gameTime, locations, place, type LocationRec } from "./world";

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

export type PlaceKind = "sietch" | "palace" | "village" | "fortress" | "other";

/** calc_SAL_index @0x5E4F's classes, by name. */
export function placeKind(kind: number): PlaceKind {
  if (kind < 0x20) return "sietch";
  if (kind === 0x20) return "palace";
  if (kind < 0x28) return "village";
  if (kind < 0x30) return "fortress";
  return "other";
}

/** A place's equipment counts (+0x14..0x1A), in the game's order. */
export const PLACE_EQUIPMENT = EQUIPMENT_FLAGS.map(([, name]) => name);

export interface TroopFacts {
  id: number;
  /** the job's name (TROOP_JOBS), "On the move" while it goes */
  job: string;
  /** & 0x0F of +3 */
  jobCode: number;
  men: number;
  yours: boolean;
  harkonnen: boolean;
  moving: boolean;
  /** what it carries (+0x19), by name */
  equipment: string[];
  /** what you know of it (a Harkonnen troop): 0 that it's there, 1 its men roughly, 2 its men and equipment; 3 for every other troop */
  known: number;
}

export interface QuestFacts {
  /** the quest's number at the place (footMap questTime) */
  k: number;
  /** days until it's gone (null: it waits until the next one) */
  daysLeft: number | null;
  /** where its path starts (B) from the place, in squares (only after the Water of Life: else Paul only senses B next to it) */
  start: Square | null;
  /** how far from the place B can be (the rules' `near`) */
  near: number;
}

export interface PlaceFacts {
  place: LocationRec;
  kind: PlaceKind;
  lon: number;
  lat: number;
  /** +0x11 */
  spice: number;
  /** +0x12, 0–250 */
  density: number;
  prospected: boolean;
  windtrap: boolean;
  /** +0x1B */
  water: number;
  underAttack: boolean;
  /** the counts of +0x14..0x1A that aren't 0 */
  equipment: { name: string; n: number }[];
  /** the troops there (the ones the game hides left out) */
  troops: TroopFacts[];
  /** a Harkonnen-held place: what you know of it (0–3, intelOf); null for the others (all of it) */
  intel: number | null;
  /** loc_06252: the game's box for it (0 tall with water and equipment, 1 a battle or a village, 2 the name only) */
  box: 0 | 1 | 2;
  /** the men of your troops there, and of the Harkonnens' */
  fremenMen: number;
  harkonnenMen: number;
  /** a sietch Paul reaches from where you are (null: his powers haven't woken, or not a sietch) */
  inReach: boolean | null;
  /** loc_07C8F's distance from you */
  distance: number;
  quest: QuestFacts | null;
  /** the old testing station (engine/station.ts): what's ready there; null for every other place */
  station: string | null;
  /** the next raid would likely hit this sietch (forecast) */
  raidTarget: boolean;
  /** the next raid would likely come from this fortress */
  raidFrom: boolean;
  /** troops on their way here */
  incoming: number[];
}

export interface MovingTroop extends TroopFacts {
  /** where it goes (+4), null when that isn't a place */
  to: LocationRec | null;
  lon: number;
  lat: number;
  /** hours until it gets there (about: the steps on the slant go by coin), null when it won't within FORECAST_HOURS */
  hours: number | null;
  /** its way, an hour a point, from where it is to where it arrives */
  path: { lon: number; lat: number }[];
}

export interface EmperorForecast {
  /** "demand": the next one; "pending": one waits to be sent; "countdown": the last chapters only count the days down */
  kind: "demand" | "pending" | "countdown";
  /** days until the demand (demand, countdown), or days late (pending) */
  days: number;
  /** what he asks, tens of kg: a range for the next demand, the amount for one that waits */
  amount: [number, number];
  /** pending: the days left before he sends his Sardaukar (0: today) */
  daysToEnd: number | null;
  /** he won't be fooled again (DS:0x11BB): the next demand day ends the game */
  lastWarning: boolean;
  /** Duncan's shipment waiting, tens of kg (DS:0xC0 when DS:0x1158 is set) */
  duncan: number;
}

export interface RaidForecast {
  /** hours until the next hour a raid can come (hour 4 of an even day, after the rest the game gives you) */
  hours: number;
  /** the chance then (the game tosses a coin) */
  chance: number;
  sietch: LocationRec | null;
  fortress: LocationRec | null;
}

export interface MapInfo {
  places: PlaceFacts[];
  moving: MovingTroop[];
  /** DS:0x1176, null until Paul's powers wake */
  reach: number | null;
  /** after the Water of Life Paul reaches all of Dune */
  everywhere: boolean;
  you: { lon: number; lat: number };
  /** the game's day now */
  day: number;
  emperor: EmperorForecast | null;
  raid: RaidForecast | null;
  /** quests up that you hear of: at the sietches Paul reaches (all of Dune after the Water of Life) and the place you're at */
  quests: number;
  /** the permanent spots found (the botanists' camps, the Reverend Mothers' cave, spice blows' fields, cisterns) */
  spots: { kind: SpotKind; home: string; homeDs: number | null; lon: number; lat: number; state: SpotState }[];
  /** Paul's reach round you as an outline (reachOutline), null without the map or when it's all of Dune */
  reachOutline: { lon: number; lat: number }[] | null;
}

/** How far ahead the troops' arrival is worked out. */
export const FORECAST_HOURS = 96;
/** How far ahead a raid hour is looked for. */
const RAID_LOOKAHEAD = 16 * 40;

/** What the quests need to be shown (the UI's rules and done quests); without it no quests. */
export interface QuestView {
  rules: QuestRules;
  done: QuestsDone;
  /** the meetings a path can lead to now (encounters.ts pathKinds): with them B is placed after the Water of Life */
  kinds?: readonly string[];
}

function troopFacts(mem: GameMemory, t: number, intel: number | null = null): TroopFacts {
  const occ = mem.u8(t + 3);
  const flags = mem.u16(t + 0x10);
  const harkonnen = !!(flags & 0x80);
  const moving = !!(occ & 0x40);
  const eq = mem.u8(t + 0x19);
  return {
    id: mem.u8(t),
    jobCode: occ & 0x0f,
    job: harkonnen ? "Harkonnen" : moving ? "On the move" : (TROOP_JOBS[occ & 0x0f] ?? `job ${occ & 0x0f}`),
    men: mem.u8(t + 0x1a),
    yours: !harkonnen && !(occ & 0x80),
    harkonnen,
    moving,
    equipment: EQUIPMENT_FLAGS.filter(([bit]) => eq & bit).map(([, n]) => n),
    known: harkonnen && intel != null ? Math.min(2, intel) : 3,
  };
}

/** A Harkonnen troop the game keeps hidden until a spy finds it (+0x10 bit 0x10, loc_072B0; loc_06770 draws no figure for it). */
const hiddenTroop = (mem: GameMemory, t: number) => (mem.u8(t + 0x10) & 0x90) === 0x90;

/** loc_05D36 (carry clear): a fortress (+8 ≥ 0x28) still the Harkonnens' (+0x0A bit 3 clear). */
export function harkonnenHeld(mem: GameMemory, l: LocationRec): boolean {
  return mem.u8(l.ds + 8) >= 0x28 && !(mem.u8(l.ds + 0x0a) & 8);
}

/** Your troops attacking there (loc_05098's count: job 6 with +3 bit 5 clear). */
function attackers(mem: GameMemory, l: LocationRec): number {
  let n = 0;
  for (const t of chainAt(mem, l.ds)) {
    const occ = mem.u8(t + 3);
    if (!(mem.u8(t + 0x10) & 0x80) && !(occ & 0x80) && (occ & 0x2f) === 6) n++;
  }
  return n;
}

/**
 * loc_06252, the game's box for a place: 1 for a battle (loc_0627E: +0x0A
 * bit 1, or your troops attacking a Harkonnen-held place), 2 for a
 * Harkonnen-held place or one you haven't been to (+0x0A bit 4), else by its
 * type (get_location_type_string_offset @0x6231): a sietch or a fortress
 * of yours 0, a village 1, the palace 2.
 */
export function gameBoxKind(mem: GameMemory, l: LocationRec): 0 | 1 | 2 {
  const st = mem.u8(l.ds + 0x0a);
  const held = harkonnenHeld(mem, l);
  if (st & 2 || (held && attackers(mem, l))) return 1;
  if (held || !(st & 0x10)) return 2;
  const k = mem.u8(l.ds + 8);
  if (k < 0x20 || (k >= 0x28 && k < 0x30)) return 0;
  return k > 0x20 && k < 0x28 ? 1 : 2;
}

/** DS:0x11D0: the box's height by kind. */
export const GAME_BOX_HEIGHT = [0x58, 0x3c, 0x1e] as const;
/** The box's width (loc_05F25). */
export const GAME_BOX_W = 0x6a;

/**
 * loc_05F25: where the game puts a place's box (DS:0x1668) on its map
 * screen, from the place's point (px, py): 15 to its right, or 0x82 back
 * to the left from x 0xD2 on; centred on it up and down, kept within rows
 * 4..0x94.
 */
export function gameBox(px: number, py: number, kind: 0 | 1 | 2): { x0: number; y0: number; x1: number; y1: number } {
  const h = GAME_BOX_HEIGHT[kind];
  let y = py - (h >> 1);
  if (y < 4) y = 4;
  if (y >= 0x94 - h) y = 0x94 - h;
  let x = px + 15;
  if (x >= 0xd2) x -= 0x82;
  return { x0: x, y0: y, x1: x + GAME_BOX_W, y1: y + h };
}

/** The hours of espionage after which you know a Harkonnen place's troops roughly (1), their men and equipment (2), the place's stock (3). */
export const INTEL_HOURS = [1, 3, 6] as const;

/**
 * What you know of a Harkonnen-held place from memory alone (0–3): a fight
 * there (+0x0A bit 1, your troops attacking) shows all; a troop of yours
 * spying there (job 5) gets to INTEL_HOURS or the game's own steps
 * (loc_072B0: the hidden troops found after (0x50 − skill) / 4 hours, the
 * strength after twice that, +0x10 bit 6 when done), whichever comes
 * first; any other troop of yours there sees who's there (1). null for a
 * place that isn't Harkonnen-held.
 */
export function intelNow(mem: GameMemory, l: LocationRec): number | null {
  if (!harkonnenHeld(mem, l)) return null;
  if (mem.u8(l.ds + 0x0a) & 2 || attackers(mem, l)) return 3;
  let best = 0;
  for (const t of chainAt(mem, l.ds)) {
    const occ = mem.u8(t + 3);
    if (mem.u8(t + 0x10) & 0x80 || occ & 0x80 || occ & 0x40) continue;
    if ((occ & 0x0f) !== 5) {
      best = Math.max(best, 1);
      continue;
    }
    const bx = s16(mem.u16(2) - mem.u16(t + 0x0a));
    const al = (0x50 - mem.u8(t + 0x17)) & 0xff;
    const bp = ((al << 24) >> 24) >> 1;
    const ax = bp >> 1;
    const s = mem.u8(t + 0x10) & 0x40 || bp < bx || bx >= INTEL_HOURS[2] ? 3 : ax < bx || bx >= INTEL_HOURS[1] ? 2 : bx >= INTEL_HOURS[0] ? 1 : 0;
    best = Math.max(best, s);
  }
  return best;
}

/** What's been learnt, kept from one look to the next (the quest log: `intel|<place>|<stage>` → when, on the game's clock DS:2; footMap.ts QuestLog). */
export interface IntelLog {
  hasBy(key: string, time: number): boolean;
  addAt?(key: string, time: number): void;
}
const intelKey = (n: number, stage: number) => `intel|${n}|${stage}`;

/** Keep what you know now of every Harkonnen-held place (from today on: an older save doesn't know it yet). */
export function noteIntel(mem: GameMemory, log: IntelLog): void {
  if (!log.addAt) return;
  const now = mem.u16(2);
  for (const l of locations(mem)) {
    if (l.status & 0x80) continue;
    const s = intelNow(mem, l);
    for (let k = 1; s != null && k <= s; k++) if (!log.hasBy(intelKey(l.n, k), now)) log.addAt(intelKey(l.n, k), now);
  }
}

/** Everything of a place (its number) learnt at once, at `time`: the Reverend Mothers' sight (council.ts). */
export function learnIntel(log: IntelLog, n: number, time: number): void {
  for (let k = 1; k <= 3; k++) if (!log.hasBy(intelKey(n, k), time)) log.addAt?.(intelKey(n, k), time);
}

/** What you know of a place: now, or learnt before (the log). null: not Harkonnen-held. */
export function intelOf(mem: GameMemory, l: LocationRec, log?: IntelLog | null): number | null {
  const now = intelNow(mem, l);
  if (now == null || !log) return now;
  const time = mem.u16(2);
  let s = now;
  for (let k = 3; k > s; k--)
    if (log.hasBy(intelKey(l.n, k), time)) {
      s = k;
      break;
    }
  return s;
}

/** The troop records in use (id at +0 matches). */
function troopRecords(mem: GameMemory): number[] {
  const out: number[] = [];
  for (let i = 0; i < TROOP_COUNT; i++) {
    const t = TROOP_BASE + TROOP_SIZE * i;
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== i + 1) break;
    out.push(t);
  }
  return out;
}

/** The troops in a place's list (+9, then each one's +1). */
function chainAt(mem: GameMemory, di: number): number[] {
  const out: number[] = [];
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < TROOP_COUNT; guard++) {
    const t = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== id) break;
    out.push(t);
    id = mem.u8(t + 1);
  }
  return out;
}

/**
 * A troop on its way, an hour at a time (loc_08308: 4 steps, 8 with an
 * ornithopter, each loc_08604 on a copy of memory, its coin and all) until
 * it's within 7 cells both ways. An estimate past the next hour: the coin
 * (DS:0, rotated a bit a call) is also used by the other troops and the
 * rest of the hourly update, so the real route can drift a row and arrive
 * an hour or so either way (the update itself can't be run ahead here: the
 * game's random numbers live outside memory and it changes the map).
 */
export function troopArrival(mem: GameMemory, map: WorldMap, t: number, maxHours = FORECAST_HOURS): { hours: number | null; path: { lon: number; lat: number }[] } {
  const m = mem.clone();
  const n = m.u8(t + 0x19) & 0x40 ? 8 : 4;
  const path = [{ lon: m.u16(t + 6), lat: s16(m.u16(t + 8)) }];
  for (let h = 1; h <= maxHours; h++) {
    for (let k = 0; k < n; k++) {
      const s = troopStep(m, map, t);
      if (!s) {
        const di = m.u16(t + 4);
        path.push({ lon: m.u16(di + 2), lat: s16(m.u16(di + 4)) });
        return { hours: h, path };
      }
      m.set16(t + 6, (m.u16(t + 6) + s.dLon) & 0xffff);
      m.set16(t + 8, (m.u16(t + 8) + s.dLat) & 0xffff);
    }
    path.push({ lon: m.u16(t + 6), lat: s16(m.u16(t + 8)) });
  }
  return { hours: null, path };
}

/** CS:0x2161's reminders (emperor.ts REMINDERS): 0 = the end. */
const REMINDERS: Record<number, number> = {
  4: 4,
  5: 5,
  6: 6,
  7: 0,
  8: 5,
  9: 6,
  10: 0,
  11: 0,
  12: 6,
  13: 0,
  14: 0,
};

/** The Emperor's next demand or the one that waits (loc_020A4, loc_020D2's amount: (rand 0..63 + 224) · (150 · n + 100) / 256, × (511 − 2 · mood) / 256 when he's unhappy). */
export function emperorForecast(mem: GameMemory): EmperorForecast | null {
  const bf = mem.u8(0xbf);
  if (!(bf & 0x80)) return null;
  const day = emperorDay(mem);
  const due = mem.u16(0x118d);
  const duncan = mem.u16(0xc0) && mem.u16(0x1158) ? mem.u16(0xc0) : 0;
  const lastWarning = !!mem.u8(0x11bb);
  if (mem.u8(0xc2))
    return {
      kind: "countdown",
      days: s16(due - day),
      amount: [0, 0],
      daysToEnd: null,
      lastWarning,
      duncan,
    };
  if (bf & 0x10) {
    const late = (day - due) & 0xffff;
    let end = 4;
    for (let l = 1; l < 4; l++) {
      if (!(REMINDERS[4 * l + Math.min(moodLevel(mem), 2)] ?? 0)) {
        end = l;
        break;
      }
    }
    const a = mem.u16(0xbc);
    return {
      kind: "pending",
      days: late,
      amount: [a, a],
      daysToEnd: Math.max(0, end - late),
      lastWarning,
      duncan,
    };
  }
  const ax = mem.u8(0xc3) * 150;
  let lo = 0xffff;
  let hi = 0xffff;
  if (ax + 100 <= 0xffff) {
    lo = (0xe0 * (ax + 100)) >>> 8;
    hi = Math.min(0xffff, ((0xe0 + 0x3f) * (ax + 100)) >>> 8);
    const be = mem.u8(0xbe);
    if (!(be & 0x80)) {
      lo = Math.min(0xffff, (lo * (0x1ff - 2 * be)) >>> 8);
      hi = Math.min(0xffff, (hi * (0x1ff - 2 * be)) >>> 8);
    }
  }
  return {
    kind: "demand",
    days: s16(due - day),
    amount: [lo, hi],
    daysToEnd: null,
    lastWarning,
    duncan,
  };
}

/**
 * The next hour a raid can come (loc_01F64): hour 4 of an even day (DS:2 &
 * 0x10 clear), before chapter 0x3C only 0x70 hours after DS:0x1154; the
 * first such hour is skipped when DS:0x11BC is set; then a coin. The target
 * is ui_comm's (worked out on a copy: it writes the place's variables).
 */
export function raidForecast(mem: GameMemory): RaidForecast | null {
  const now = mem.u16(2);
  let skip = !!mem.u8(0x11bc);
  for (let h = 1; h <= RAID_LOOKAHEAD; h++) {
    const t = (now + h) & 0xffff;
    if ((t & 15) !== 4 || t & 0x10) continue;
    if (mem.u8(0x2a) < 0x3c && t - mem.u16(0x1154) < 0x70) continue;
    if (skip) {
      skip = false;
      continue;
    }
    const target = raidTarget(mem.clone());
    const byDs = (ds: number) => locations(mem).find((l) => l.ds === ds) ?? null;
    return {
      hours: h,
      chance: 0.5,
      sietch: target ? byDs(target.sietch) : null,
      fortress: target ? byDs(target.fortress) : null,
    };
  }
  return null;
}

/** What the info layer shows besides memory: the quests (none without), the permanent spots (shown once found). */
export interface MapInfoOptions {
  quests?: QuestView | null;
  spots?: { spots: readonly Spot[]; done: SpotLog } | null;
  /** what's been learnt of the Harkonnens' places (noteIntel's log); without it only what memory shows now */
  intel?: IntelLog | null;
  /** what the old testing station has ready (station.ts stationStatus), for its own card */
  station?: string | null;
}

/** Everything the info layer shows. `map` places the troops on their way and Paul's reach. */
export function mapInfo(mem: GameMemory, map: WorldMap | null, opts: MapInfoOptions = {}): MapInfo {
  const power = mem.u16(0x1176);
  const woken = power >= 2;
  const everywhere = drankWaterOfLife(mem) || power >= 0x8000;
  const raid = raidForecast(mem);
  const records = troopRecords(mem);
  const moving: MovingTroop[] = [];
  const incoming = new Map<number, number[]>();
  const all = locations(mem);
  const byDs = new Map(all.map((l) => [l.ds, l]));
  const intel = new Map<number, number | null>(all.map((l) => [l.ds, intelOf(mem, l, opts.intel)]));
  for (const t of records) {
    const occ = mem.u8(t + 3);
    if (!(occ & 0x40) || hiddenTroop(mem, t)) continue;
    const di = mem.u16(t + 4);
    const to = byDs.get(di) ?? null;
    // Harkonnens on their way to one of theirs: only once you know that place well
    const known = to ? (intel.get(to.ds) ?? null) : null;
    if (mem.u8(t + 0x10) & 0x80 && known != null && known < 2) continue;
    const f = troopFacts(mem, t, known);
    const a =
      map && to
        ? troopArrival(mem, map, t)
        : {
            hours: null,
            path: [{ lon: mem.u16(t + 6), lat: s16(mem.u16(t + 8)) }],
          };
    moving.push({
      ...f,
      to,
      lon: mem.u16(t + 6),
      lat: s16(mem.u16(t + 8)),
      hours: a.hours,
      path: a.path,
    });
    if (to) incoming.set(to.ds, [...(incoming.get(to.ds) ?? []), f.id]);
  }
  const day = (mem.u16(2) + 3) >> 4;
  const water = drankWaterOfLife(mem);
  const places: PlaceFacts[] = [];
  let quests = 0;
  // the quests you hear of: the sietches Paul reaches (all of Dune after the Water of Life), and the place you're at
  const hereN = place(mem).location;
  for (const l of all) {
    if (l.status & 0x80) continue;
    const kind = placeKind(l.kind);
    const known = intel.get(l.ds) ?? null;
    const troops = chainAt(mem, l.ds)
      .filter((t) => !hiddenTroop(mem, t))
      .map((t) => troopFacts(mem, t, known));
    const equipment: { name: string; n: number }[] = [];
    PLACE_EQUIPMENT.forEach((name, i) => {
      const n = mem.u8(l.ds + 0x14 + i);
      if (n) equipment.push({ name, n });
    });
    const distance = map ? contactDistance(mem, map, l) : 0;
    const heard = everywhere || l.n === hereN || (woken && !!map && distance <= power);
    let quest: QuestFacts | null = null;
    const qv = opts.quests;
    if (qv && (!qv.kinds || qv.kinds.length) && kind === "sietch" && heard && hasStillsuits(mem)) {
      const q = questTime(l, day, qv.rules);
      if (q && !qv.done.hasBy(`${l.n}:${q.k}`, mem.u16(2)) && !(q.ends != null && day >= q.ends)) {
        const path = water && qv.kinds?.length ? layPath(l.n, q.k, qv.kinds, qv.rules) : null;
        quest = {
          k: q.k,
          daysLeft: q.ends != null ? q.ends - day : null,
          start: path?.squares[0] ?? null,
          near: qv.rules.near,
        };
        quests++;
      }
    }
    places.push({
      place: l,
      kind,
      lon: mem.u16(l.ds + 2),
      lat: s16(mem.u16(l.ds + 4)),
      spice: mem.u8(l.ds + 0x11),
      density: mem.u8(l.ds + 0x12),
      prospected: !!(l.status & 0x40),
      windtrap: !!(l.status & 0x20),
      water: mem.has(l.ds + 0x1b) ? mem.u8(l.ds + 0x1b) : 0,
      underAttack: !!(l.status & 0x02),
      equipment,
      troops,
      intel: known,
      box: gameBoxKind(mem, l),
      fremenMen: troops.filter((t) => t.yours).reduce((n, t) => n + t.men, 0),
      harkonnenMen: troops.filter((t) => t.harkonnen).reduce((n, t) => n + t.men, 0),
      inReach: kind === "sietch" && woken && map ? everywhere || distance <= power : null,
      distance,
      quest,
      station: l.kind === STATION_KIND ? (opts.station ?? "") : null,
      raidTarget: !!raid?.sietch && raid.sietch.ds === l.ds,
      raidFrom: !!raid?.fortress && raid.fortress.ds === l.ds,
      incoming: incoming.get(l.ds) ?? [],
    });
  }
  const homes = new Map(locations(mem).map((l) => [l.n, l.ds]));
  const found = (opts.spots?.spots ?? [])
    .map((c) => ({ c, state: spotState(opts.spots!.done, c.key, mem.u16(2), c.every) }))
    .filter((x) => x.state.found)
    .map(({ c, state }) => ({ kind: c.kind, home: c.home, homeDs: homes.get(c.homeN) ?? null, lon: c.lon, lat: Math.floor(c.latF / 256), state }));
  const info: MapInfo = {
    places,
    moving,
    reach: woken ? power : null,
    everywhere,
    you: mapPosition(mem),
    emperor: emperorForecast(mem),
    raid,
    quests,
    spots: found,
    day,
    reachOutline: null,
  };
  info.reachOutline = map ? reachOutline(info, map) : null;
  return info;
}

/**
 * Paul's reach round you (contactDistance, the test @0x8731): every point
 * whose longitude is under `reach` + 1 of your row's steps away (the
 * distance is rounded down) and whose latitude is within `reach` rows, as
 * an outline (lon, lat) going round it; null when his powers haven't woken
 * or reach all of Dune.
 */
export function reachOutline(info: Pick<MapInfo, "reach" | "everywhere" | "you">, map: WorldMap): { lon: number; lat: number }[] | null {
  if (info.reach == null || info.everywhere) return null;
  const r = info.reach;
  const { lon, lat } = info.you;
  const ys = s16(lat);
  const step = map.stepTable[Math.min(map.stepTable.length - 1, Math.abs(ys))] || 1;
  const w = Math.min(0x7fff, (r + 1) * step - 1);
  const top = Math.max(-98, ys - r);
  const bottom = Math.min(98, ys + r);
  const out: { lon: number; lat: number }[] = [];
  for (let y = top; y <= bottom; y++) out.push({ lon: (lon - w) & 0xffff, lat: y });
  for (let y = bottom; y >= top; y--) out.push({ lon: (lon + w) & 0xffff, lat: y });
  return out;
}

/** "in 3 hours", "in 2 days and 5 hours" (16 hours a day); `about` for estimates past the next hour. */
export function inHours(h: number, about = false): string {
  if (h <= 0) return "now";
  if (about && h > 1) return inHours(h).replace(/^in /, "in about ");
  const d = Math.floor(h / 16);
  const r = h % 16;
  const hs = (n: number) => `${n} hour${n > 1 ? "s" : ""}`;
  if (!d) return `in ${hs(r)}`;
  return `in ${d} day${d > 1 ? "s" : ""}${r ? ` and ${hs(r)}` : ""}`;
}

/** The game's hour at `h` hours from now: its day and hour (world.ts gameTime). */
export function hoursFromNow(mem: GameMemory, h: number): { day: number; hour: number } {
  const t = gameTime(mem);
  const raw = t.raw + h;
  return { day: (raw + 3) >> 4, hour: raw & 15 };
}
