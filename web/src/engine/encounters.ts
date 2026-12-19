/**
 * Meetings in the desert (not in the original: the Play tab, and the Game
 * tab through the running game's memory).
 *
 * They come only once you have stillsuits (GameStage 0x04, desert.ts
 * `hasStillsuits`). A profile's `WORLD/EVENTS.JSON` tunes them (all on
 * unless it turns them off):
 *
 * - **stray Fremen**: walking in the desert you may come upon a band of
 *   Fremen in need; you give them water (it isn't counted, nothing is
 *   needed), and they offer to join the troop at the nearest sietch: ACCEPT
 *   adds 25–75 people to the nearest Fremen troop (+0x1A, up to 255), which
 *   the game's own save keeps, so the original plays on with the bigger troop.
 * - **finds**, only at a quest's end: a spice cache (spice for your stock),
 *   a wrecked Harkonnen ornithopter (a laser gun or two, or krys knives, for
 *   the sietch you left: `loot`, 2 guns only now and then), a
 *   Harkonnen patrol (your Fremen ambush it): FIND_INFO / takeFind.
 * - **tracks**: fresh tracks in the sand lead to a place that isn't on your
 *   map yet (one whose chapter has come, the rule your companions use when
 *   they spot places from the air: loc_04101), within `range` map cells.
 *   FOLLOW THE TRACKS: `hoursPerCell` hours a cell pass and you walk into
 *   it; it's on the map from then on (a game location: in the save too).
 *   The defaults: places a chapter opens lie 10–59 cells (median ~25) from
 *   the places known by then, so 40 cells; an ornithopter flies 16–20 cells
 *   an hour, following tracks a quarter of that (40 cells = 10 hours).
 *   A pack place can be found only this way (WORLD/PLACES.JSON "onFoot").
 *   The mini-map shows the tracks you've seen, and once Paul has his
 *   powers (desert.ts `telepathy`) senses the places they could lead to
 *   within `sense` cells (0 = never): `questMarks`.
 *
 * ```json
 * {
 *   "strayFremen": { "on": true, "chance": 0.05, "after": 10, "troops": [25, 75], "everyHours": 16 },
 *   "tracks": { "on": true, "chance": 0.05, "after": 5, "range": 40, "hoursPerCell": 0.25, "sense": 3, "everyHours": 16 }
 * }
 * ```
 *
 * `chance` is per step out there, from the `after`-th step since you left a
 * place; each meeting comes at most once every `everyHours` hours of game
 * time (16 = a day), and there's one meeting at a time.
 *
 * With the original's steps (a step is a fraction of a map cell: always in
 * the Game tab) the meetings are quests instead, waiting at the end of a
 * path (footMap.ts): `"quests": { "sietches": 0.5, "every": [2, 4],
 * "near": 4, "length": [6, 12] }` = half the sietches have quests, each gets
 * a new one every 2–4 days (it stays until you've done it), its path starts
 * (B) at most 4 squares from the sietch and runs 6–12 steps to the meeting
 * (Q). `chance`, `after` and `everyHours` are then not used. Both meetings
 * are on unless the file turns them off. `text` can replace
 * any of the lines (`{place}`, `{n}`, `{before}`, `{after}`, `{direction}`,
 * `{hours}` are filled in).
 */
import type { DesertStep, DesertWalk } from "./desert";
import { cellsTo, compass, hasStillsuits, passHours, position, telepathy } from "./desert";
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { random } from "./random";
import type { ViewFigure } from "./scene";
import { addPopulation, allTroops, isFremen, MAX_POPULATION, type Troop, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { currentRecord, enterPlace, headingTo, isPackPlace, type TravelNote, type WorldMap } from "./travel";
import { locations, type LocationRec } from "./world";
import { kg } from "./smuggler";
import { DEFAULT_QUESTS, MAX_EVERY, MAX_NEAR, MAX_PATH_LENGTH, type QuestRules } from "./footMap";

export const EVENTS_PATH = "WORLD/EVENTS.JSON";

/** Meetings that come by chance on longer walks (the Play tab), and at quests. */
type RolledKind = "strayFremen" | "tracks";
/** Meetings only at a quest's end (Q): something found, one choice. */
export type FindKind = "spiceCache" | "wreck" | "scouts";
export type EventKind = RolledKind | FindKind;
export const FIND_KINDS: FindKind[] = ["spiceCache", "wreck", "scouts"];
export const EVENT_KINDS: EventKind[] = ["strayFremen", "tracks", ...FIND_KINDS];

export interface StrayFremenText {
  /** what you see */
  meet: string;
  /** their thanks, naming the sietch whose troop they'd join */
  thanks: string;
  /** their thanks when there's no Fremen troop to join */
  thanksAlone: string;
  /** after ACCEPT */
  joined: string;
  /** after REFUSE */
  refused: string;
  /** walking on without giving water */
  left: string;
}

export interface TracksText {
  /** Fremen tracks (to a sietch, or a pack place) */
  meet: string;
  /** a vehicle's ruts (to the palace, a village or a Harkonnen place) */
  meetRuts: string;
  /** after FOLLOW THE TRACKS */
  followed: string;
  /** at a path's end in the original game: the place is now on your map */
  seen: string;
  /** walking on */
  left: string;
}

/** What every meeting has. */
interface Common {
  on: boolean;
  /** the chance a step brings it, 0..1 */
  chance: number;
  /** not before this many steps since you left a place */
  after: number;
  /** at most once every this many hours of game time */
  everyHours: number;
}

export interface StrayFremenRules extends Common {
  /** how many join: from, to */
  troops: [number, number];
  text: StrayFremenText;
}

export interface TracksRules extends Common {
  /** how far the place they lead to may be, in map cells */
  range: number;
  /** hours following them takes, per map cell (at least one hour) */
  hoursPerCell: number;
  /** the mini-map senses a place they could lead to this many cells away (0 = never) */
  sense: number;
  text: TracksText;
}

/** The lines of a find: what you see, after the choice, when there's nothing to take, walking on. */
export interface FindText {
  meet: string;
  done: string;
  nothing: string;
  left: string;
}

/** A find at a quest's end: how much, from..to (kg of spice, Harkonnen men; the wreck has `loot`). */
export interface FindRules {
  on: boolean;
  amount: [number, number];
  text: FindText;
}

/** What a wreck can hold (items 3 and 2 of smuggler.ts ITEMS, at the sietch's +0x17 and +0x16) and how often, in percent. */
export interface WreckLoot {
  lasers: number;
  krys: number;
  percent: number;
}

/** Mostly a single laser gun, two only now and then (10%), else krys knives. */
export const DEFAULT_WRECK_LOOT: WreckLoot[] = [
  { lasers: 2, krys: 0, percent: 10 },
  { lasers: 1, krys: 0, percent: 40 },
  { lasers: 0, krys: 2, percent: 30 },
  { lasers: 1, krys: 1, percent: 20 },
];
export const MAX_LOOT = 50;

export interface WreckRules extends FindRules {
  loot: WreckLoot[];
}

/** "2 laser guns", "a krys knife and a laser gun" */
export function lootText(l: { lasers: number; krys: number }): string {
  const one = (n: number, a: string, many: string) => (n === 1 ? a : `${n} ${many}`);
  const parts = [l.krys ? one(l.krys, "a krys knife", "krys knives") : "", l.lasers ? one(l.lasers, "a laser gun", "laser guns") : ""].filter(Boolean);
  return parts.join(" and ") || "nothing";
}

/** Each find: its setting's name in the file and its limits, the button, the switch's line. */
export const FIND_INFO: Record<FindKind, { key: string; lo: number; hi: number; action: string; label: (r: FindRules) => string }> = {
  spiceCache: {
    key: "kg",
    lo: 10,
    hi: 10000,
    action: "TAKE THE SPICE",
    label: (r) => `a spice cache: ${r.amount[0]}–${r.amount[1]} kg of spice for your stock (DS:0xA0)`,
  },
  wreck: {
    key: "guns",
    lo: 1,
    hi: 50,
    action: "SALVAGE THE WRECK",
    label: (r) =>
      `a wrecked Harkonnen ornithopter: weapons for the sietch you left (${((r as WreckRules).loot ?? DEFAULT_WRECK_LOOT).map((l) => `${lootText(l)} ${l.percent}%`).join(", ")})`,
  },
  scouts: {
    key: "men",
    lo: 1,
    hi: 200,
    action: "SEND YOUR FREMEN",
    label: (r) => `a Harkonnen patrol: your Fremen ambush it, the nearest Harkonnen troop loses ${r.amount[0]}–${r.amount[1]} men`,
  },
};

export const FIND_TEXT: Record<FindKind, FindText> = {
  spiceCache: {
    meet: "Where a dune has slid, the wind has bared a cache: sealed jars with a smuggler's mark scratched on the lids. They're full of spice.",
    done: "You carry the jars back: {kg} of spice for your stock ({before} → {after}).",
    nothing: "Your stores can't hold any more spice: you leave the jars where they are.",
    left: "You leave the jars to the sand.",
  },
  wreck: {
    meet: "The wreck of a Harkonnen ornithopter lies half buried in the sand. Nobody lived through the crash, but its weapons rack is whole.",
    done: "You salvage {what} for your troops at {place}.",
    nothing: "There's no room for more weapons at {place}: you leave the wreck as it is.",
    left: "You leave the wreck to the sand.",
  },
  scouts: {
    meet: "From the crest of a dune you see a Harkonnen patrol camped below, around their ornithopter. They haven't seen you.",
    done: "You send word to your Fremen, and they fall on the camp at dusk: {n} Harkonnen won't fight again (the troop at {place}: {before} → {after}).",
    nothing: "You have no troops to send against them, and slip away before they see you.",
    left: "You slip away before they see you.",
  },
};

export interface EventRules {
  strayFremen: StrayFremenRules;
  tracks: TracksRules;
  spiceCache: FindRules;
  wreck: WreckRules;
  scouts: FindRules;
  /** where the meetings wait with the original's steps: quests at some sietches */
  quests: QuestRules;
}

export const STRAY_FREMEN_TEXT: StrayFremenText = {
  meet: "Among the dunes you come upon a band of Fremen, lost and close to death: their stillsuits are torn and their water is gone.",
  thanks: "Water is life, and you have shared yours. We owe you a water debt. Let us go to {place} and join the troop there: we will work and fight at your side.",
  thanksAlone: "Water is life, and you have shared yours. We owe you a water debt, and our sietch will hear of it.",
  joined: "{n} Fremen join the troop at {place}: {before} → {after}.",
  refused: "They thank you again and walk off into the dunes, towards their sietch.",
  left: "You walk on and leave them to the desert.",
};

export const TRACKS_TEXT: TracksText = {
  meet: "In the sand you find fresh tracks, in the broken rhythm of Fremen feet that doesn't call the worm. They lead {direction}.",
  meetRuts: "In the sand you find the ruts of a heavy vehicle, not yet filled in by the wind. They lead {direction}.",
  followed: "You follow the tracks for {hours} and come to {place}.",
  seen: "From the top of a dune you see where they lead: {place}, {direction} of here. It's on your map now.",
  left: "You leave the tracks to the wind.",
};

export const DEFAULT_EVENTS: EventRules = {
  strayFremen: { on: true, chance: 0.05, after: 10, troops: [25, 75], everyHours: 16, text: STRAY_FREMEN_TEXT },
  tracks: { on: true, chance: 0.05, after: 5, everyHours: 16, range: 40, hoursPerCell: 0.25, sense: 3, text: TRACKS_TEXT },
  spiceCache: { on: true, amount: [250, 750], text: FIND_TEXT.spiceCache },
  wreck: { on: true, amount: [0, 2], loot: DEFAULT_WRECK_LOOT, text: FIND_TEXT.wreck },
  scouts: { on: true, amount: [10, 30], text: FIND_TEXT.scouts },
  quests: DEFAULT_QUESTS,
};

/** Any meeting is on (else there are no quests). */
export const anyMeetingOn = (r: EventRules) => EVENT_KINDS.some((k) => r[k].on);
export const MAX_TRACKS_RANGE = 64;
export const MAX_SENSE = 20;

/** The rules the Play tab's switches write: one meeting on or off, everything else kept. */
export const withEvent = (r: EventRules, kind: EventKind, on: boolean): EventRules => ({ ...r, [kind]: { ...r[kind], on } });
export const withStrayFremen = (r: EventRules, on: boolean): EventRules => withEvent(r, "strayFremen", on);

/** Read WORLD/EVENTS.JSON; what's wrong in it is reported and left at the default. */
export function parseEventRules(text: string): { rules: EventRules; problems: string[] } {
  const problems: string[] = [];
  const fresh = (): EventRules => ({
    strayFremen: { ...DEFAULT_EVENTS.strayFremen, troops: [...DEFAULT_EVENTS.strayFremen.troops], text: { ...STRAY_FREMEN_TEXT } },
    tracks: { ...DEFAULT_EVENTS.tracks, text: { ...TRACKS_TEXT } },
    spiceCache: { ...DEFAULT_EVENTS.spiceCache, amount: [...DEFAULT_EVENTS.spiceCache.amount], text: { ...FIND_TEXT.spiceCache } },
    wreck: { ...DEFAULT_EVENTS.wreck, amount: [...DEFAULT_EVENTS.wreck.amount], loot: DEFAULT_WRECK_LOOT.map((l) => ({ ...l })), text: { ...FIND_TEXT.wreck } },
    scouts: { ...DEFAULT_EVENTS.scouts, amount: [...DEFAULT_EVENTS.scouts.amount], text: { ...FIND_TEXT.scouts } },
    quests: { ...DEFAULT_QUESTS, every: [...DEFAULT_QUESTS.every], length: [...DEFAULT_QUESTS.length] },
  });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { rules: fresh(), problems: [`${EVENTS_PATH} isn't valid JSON: ${(e as Error).message}`] };
  }
  const top = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  if (!top) return { rules: fresh(), problems: [`${EVENTS_PATH} should be an object like { "strayFremen": { "on": true } }`] };
  const out = fresh();
  for (const k of Object.keys(top))
    if (k !== "quests" && k !== "paths" && !(EVENT_KINDS as string[]).includes(k)) problems.push(`${EVENTS_PATH}: unknown event "${k}" (known: ${EVENT_KINDS.join(", ")}, and "quests")`);
  const range = (o: Record<string, unknown>, k: string, lo: number, hi: number, what: string): [number, number] | null => {
    const l = o[k];
    if (l === undefined) return null;
    if (Array.isArray(l) && l.length === 2 && l.every((v) => Number.isInteger(v) && v >= lo && v <= hi) && (l[0] as number) <= (l[1] as number)) return [l[0] as number, l[1] as number];
    problems.push(`quests.${k} should be [from, to], whole numbers of ${what} from ${lo} to ${hi}`);
    return null;
  };
  // "paths" (Dec 2026, before quests): its length is still read, its chance a day no longer means anything
  const legacy = top.paths as Record<string, unknown> | undefined;
  if (legacy && typeof legacy === "object" && !Array.isArray(legacy) && top.quests === undefined) out.quests.length = range(legacy, "length", 1, MAX_PATH_LENGTH, "steps") ?? out.quests.length;
  if (top.quests !== undefined) {
    const o = top.quests as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) problems.push(`${EVENTS_PATH}: quests should be an object like { "sietches": 0.5, "every": [2, 4], "near": 4, "length": [6, 12] }`);
    else {
      for (const k of Object.keys(o)) if (!["sietches", "every", "near", "length"].includes(k)) problems.push(`quests: unknown setting "${k}" (known: sietches, every, near, length)`);
      if (o.sietches !== undefined) {
        if (typeof o.sietches === "number" && o.sietches >= 0 && o.sietches <= 1) out.quests.sietches = o.sietches;
        else problems.push("quests.sietches should be a number from 0 to 1 (the share of sietches with quests)");
      }
      if (o.near !== undefined) {
        if (Number.isInteger(o.near) && (o.near as number) >= 1 && (o.near as number) <= MAX_NEAR) out.quests.near = o.near as number;
        else problems.push(`quests.near should be a whole number of squares from 1 to ${MAX_NEAR}`);
      }
      out.quests.every = range(o, "every", 1, MAX_EVERY, "days") ?? out.quests.every;
      out.quests.length = range(o, "length", 1, MAX_PATH_LENGTH, "steps") ?? out.quests.length;
    }
  }
  const settings: Record<RolledKind, string[]> = {
    strayFremen: ["on", "chance", "after", "everyHours", "troops", "text"],
    tracks: ["on", "chance", "after", "everyHours", "range", "hoursPerCell", "sense", "text"],
  };
  const readText = (kind: EventKind, o: Record<string, unknown>, lines: Record<string, string>, known: object) => {
    if (o.text === undefined) return;
    if (!o.text || typeof o.text !== "object" || Array.isArray(o.text)) problems.push(`${kind}.text should be an object of lines`);
    else
      for (const [k, v] of Object.entries(o.text as Record<string, unknown>)) {
        if (!(k in known)) problems.push(`${kind}.text: unknown line "${k}" (known: ${Object.keys(known).join(", ")})`);
        else if (typeof v !== "string" || !v.trim()) problems.push(`${kind}.text.${k} should be some text`);
        else lines[k] = v;
      }
  };
  for (const kind of FIND_KINDS) {
    const s = top[kind];
    if (s === undefined) continue;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      problems.push(`${EVENTS_PATH}: ${kind} should be an object`);
      continue;
    }
    const o = s as Record<string, unknown>;
    const r = out[kind];
    const info = FIND_INFO[kind];
    if (o.on !== undefined) {
      if (typeof o.on === "boolean") r.on = o.on;
      else problems.push(`${kind}.on should be true or false`);
    }
    const a = o[info.key];
    let amountRead = false;
    if (a !== undefined) {
      if (Array.isArray(a) && a.length === 2 && a.every((v) => Number.isInteger(v) && v >= info.lo && v <= info.hi) && (a[0] as number) <= (a[1] as number)) {
        r.amount = [a[0] as number, a[1] as number];
        amountRead = true;
      } else problems.push(`${kind}.${info.key} should be [from, to], whole numbers from ${info.lo} to ${info.hi}`);
    }
    const known = kind === "wreck" ? ["on", "loot", info.key, "text"] : ["on", info.key, "text"];
    if (kind === "wreck") {
      const w = r as WreckRules;
      // an older file's "guns": [from, to] laser guns, each as likely
      if (amountRead && o.loot === undefined) {
        const n = w.amount[1] - w.amount[0] + 1;
        w.loot = Array.from({ length: n }, (_, i) => ({ lasers: w.amount[0] + i, krys: 0, percent: Math.round((100 / n) * 100) / 100 }));
      }
      if (o.loot !== undefined) {
        const rows = Array.isArray(o.loot) ? o.loot : null;
        const read: WreckLoot[] = [];
        const count = (v: unknown) => (v === undefined ? 0 : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_LOOT ? (v as number) : NaN);
        for (const row of rows ?? []) {
          const x = row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>) : null;
          const l = x ? { lasers: count(x.lasers), krys: count(x.krys), percent: typeof x.percent === "number" && x.percent > 0 && x.percent <= 100 ? x.percent : NaN } : null;
          const extra = x ? Object.keys(x).filter((k) => !["lasers", "krys", "percent"].includes(k)) : [];
          if (!l || Number.isNaN(l.lasers) || Number.isNaN(l.krys) || Number.isNaN(l.percent) || l.lasers + l.krys === 0 || extra.length) {
            read.length = 0;
            break;
          }
          read.push(l);
        }
        if (read.length) w.loot = read;
        else
          problems.push(
            `wreck.loot should be a list like [{"lasers": 1, "percent": 40}, {"krys": 2, "percent": 30}]: laser guns and krys knives 0 to ${MAX_LOOT} (not both 0), percent above 0 up to 100`,
          );
      }
      // (amount: the fewest and most laser guns it can hold, for show)
      w.amount = [Math.min(...w.loot.map((l) => l.lasers)), Math.max(...w.loot.map((l) => l.lasers))];
    }
    readText(kind, o, r.text as unknown as Record<string, string>, FIND_TEXT[kind]);
    for (const k of Object.keys(o)) if (!known.includes(k)) problems.push(`${kind}: unknown setting "${k}" (known: ${known.join(", ")})`);
  }
  for (const kind of ["strayFremen", "tracks"] as RolledKind[]) {
    const s = top[kind];
    if (s === undefined) continue;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      problems.push(`${EVENTS_PATH}: ${kind} should be an object`);
      continue;
    }
    const o = s as Record<string, unknown>;
    const r = out[kind];
    const num = (k: string, lo: number, hi: number, int: boolean): number | null => {
      if (o[k] === undefined) return null;
      const v = o[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) {
        problems.push(`${kind}.${k} should be ${int ? "a whole number" : "a number"} from ${lo} to ${hi}`);
        return null;
      }
      return v;
    };
    if (o.on !== undefined) {
      if (typeof o.on === "boolean") r.on = o.on;
      else problems.push(`${kind}.on should be true or false`);
    }
    r.chance = num("chance", 0, 1, false) ?? r.chance;
    r.after = num("after", 0, 10000, true) ?? r.after;
    r.everyHours = num("everyHours", 0, 100000, true) ?? r.everyHours;
    if (kind === "strayFremen" && o.troops !== undefined) {
      const t = o.troops;
      if (Array.isArray(t) && t.length === 2 && t.every((v) => Number.isInteger(v) && v >= 1 && v <= MAX_POPULATION) && (t[0] as number) <= (t[1] as number))
        out.strayFremen.troops = [t[0] as number, t[1] as number];
      else problems.push(`strayFremen.troops should be [from, to], whole numbers from 1 to ${MAX_POPULATION}`);
    }
    if (kind === "tracks") {
      out.tracks.range = num("range", 1, MAX_TRACKS_RANGE, true) ?? out.tracks.range;
      out.tracks.hoursPerCell = num("hoursPerCell", 0, 16, false) ?? out.tracks.hoursPerCell;
      out.tracks.sense = num("sense", 0, MAX_SENSE, true) ?? out.tracks.sense;
    }
    readText(kind, o, r.text as unknown as Record<string, string>, kind === "strayFremen" ? STRAY_FREMEN_TEXT : TRACKS_TEXT);
    for (const k of Object.keys(o)) if (!settings[kind].includes(k)) problems.push(`${kind}: unknown setting "${k}"`);
  }
  return { rules: out, problems };
}

/** WORLD/EVENTS.JSON for these rules (only the text lines that differ from the default). */
export function eventRulesJson(r: EventRules): string {
  const changed = <T extends object>(now: T, def: T) => {
    const o: Partial<T> = {};
    for (const k of Object.keys(def) as (keyof T)[]) if (now[k] !== def[k]) o[k] = now[k];
    return o;
  };
  const s = r.strayFremen;
  const t = r.tracks;
  const stray: Record<string, unknown> = { on: s.on, chance: s.chance, after: s.after, troops: s.troops, everyHours: s.everyHours };
  const tracks: Record<string, unknown> = { on: t.on, chance: t.chance, after: t.after, range: t.range, hoursPerCell: t.hoursPerCell, sense: t.sense, everyHours: t.everyHours };
  const st = changed(s.text, STRAY_FREMEN_TEXT);
  const tt = changed(t.text, TRACKS_TEXT);
  if (Object.keys(st).length) stray.text = st;
  if (Object.keys(tt).length) tracks.text = tt;
  const finds: Record<string, unknown> = {};
  for (const k of FIND_KINDS) {
    const f: Record<string, unknown> =
      k === "wreck"
        ? { on: r.wreck.on, loot: r.wreck.loot.map((l) => ({ ...(l.lasers ? { lasers: l.lasers } : {}), ...(l.krys ? { krys: l.krys } : {}), percent: l.percent })) }
        : { on: r[k].on, [FIND_INFO[k].key]: r[k].amount };
    const ft = changed(r[k].text, FIND_TEXT[k]);
    if (Object.keys(ft).length) f.text = ft;
    finds[k] = f;
  }
  const q = r.quests;
  return JSON.stringify({ strayFremen: stray, tracks, ...finds, quests: { sietches: q.sietches, every: q.every, near: q.near, length: q.length } }, null, 2) + "\n";
}

/** What the meetings remember (not saved: reopening a save starts afresh). */
export interface EventState {
  /** the game time (DS:2) each meeting last came */
  lastMet: Partial<Record<EventKind, number>>;
  /** tracks you've seen: where (DS:4 / DS:6) and the location they lead to, until it's found */
  seen: { place: number; dx: number; bx: number }[];
}
export const newEventState = (): EventState => ({ lastMet: {}, seen: [] });

export interface StrayEncounter {
  kind: "strayFremen";
  /** met: give water or walk on · offer: ACCEPT or REFUSE · done */
  stage: "met" | "offer" | "done";
  /** how many will join */
  bonus: number;
  /** who stands in the view */
  figures: ViewFigure[];
  /** the troop they'd join (once you've given water) */
  troop: Troop | null;
  /** its place is on your map (else they don't name it) */
  named: boolean;
}

export interface TracksEncounter {
  kind: "tracks";
  /** met: follow them or walk on · done */
  stage: "met" | "done";
  /** where they lead (not named until you get there) */
  place: LocationRec;
  /** how far, in map cells, and which way (a heading byte) */
  cells: number;
  heading: number | null;
  /** how long following them takes */
  hours: number;
  /** a vehicle's ruts, not Fremen feet */
  ruts: boolean;
  /** nobody stands in the view */
  figures: ViewFigure[];
}

/** A find at a quest's end: one choice (FIND_INFO action) or walking on. */
export interface FindEncounter {
  kind: FindKind;
  stage: "met" | "done";
  /** kg of spice, laser guns (the wreck), Harkonnen men */
  amount: number;
  /** the wreck's krys knives */
  krys?: number;
  /** the sietch you left (a wreck's guns go there) */
  place: LocationRec | null;
  /** nobody stands in the view */
  figures: ViewFigure[];
}

export type Encounter = StrayEncounter | TracksEncounter | FindEncounter;
export const isFind = (e: Encounter): e is FindEncounter => (FIND_KINDS as string[]).includes(e.kind);

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
const hoursText = (n: number) => (n === 1 ? "an hour" : `${n} hours`);

/** A meeting's first line, what you see. */
export function meetText(e: Encounter, rules: EventRules): string {
  if (isFind(e)) return rules[e.kind].text.meet;
  if (e.kind === "strayFremen") return rules.strayFremen.text.meet;
  return fill(e.ruts ? rules.tracks.text.meetRuts : rules.tracks.text.meet, { direction: compass(e.heading) });
}

/**
 * After a step out there: do you meet anyone? Not on a step that took you
 * in, showed the sun, or ended in a collapse; the meetings are tried in
 * turn (stray Fremen, then tracks), each with its own chance and wait.
 */
export function rollEncounter(
  mem: GameMemory,
  step: DesertStep,
  rules: EventRules,
  state: EventState,
  /** the world map, for the tracks (without it they never come) */
  map?: WorldMap,
  rng: { rand(): number } = random,
): Encounter | null {
  if (step.entered || step.rescued || step.sun || !hasStillsuits(mem)) return null;
  const now = mem.u16(2);
  const ready = (kind: RolledKind) => {
    const r = rules[kind];
    if (!r.on || r.chance <= 0 || step.steps < r.after) return false;
    const last = state.lastMet[kind];
    return last === undefined || now - last >= r.everyHours || now < last;
  };
  const roll = (chance: number) => rng.rand() % 10000 < Math.round(chance * 10000);
  if (ready("strayFremen") && roll(rules.strayFremen.chance)) return strayMeeting(mem, rules, state, rng);
  if (map && ready("tracks")) {
    const target = tracksTarget(mem, map, rules.tracks.range);
    if (target && roll(rules.tracks.chance)) return tracksMeeting(mem, target, rules, state);
  }
  return null;
}

function strayMeeting(mem: GameMemory, rules: EventRules, state: EventState, rng: { rand(): number }): StrayEncounter {
  state.lastMet.strayFremen = mem.u16(2);
  const [lo, hi] = rules.strayFremen.troops;
  const bonus = lo + (rng.rand() % (hi - lo + 1));
  return { kind: "strayFremen", stage: "met", bonus, figures: strayFigures(bonus), troop: null, named: false };
}

function tracksMeeting(mem: GameMemory, target: { place: LocationRec; cells: number; heading: number | null }, rules: EventRules, state: EventState): TracksEncounter {
  state.lastMet.tracks = mem.u16(2);
  state.seen = state.seen.filter((s) => s.place !== target.place.n);
  state.seen.push({ place: target.place.n, dx: mem.u16(4), bx: mem.u16(6) });
  const hours = Math.max(1, Math.round(target.cells * rules.tracks.hoursPerCell));
  return { kind: "tracks", stage: "met", place: target.place, cells: target.cells, heading: target.heading, hours, ruts: target.place.kind >= 0x20 && !isPackPlace(target.place), figures: [] };
}

/** Places tracks can't lead to in the Game tab: finding this sietch moves the story on (story.ts discover), which only the game itself can do. */
export const storyPlace = (mem: GameMemory, l: LocationRec) => mem.u16(l.ds) === 0x0603;

/**
 * The meetings a quest can lead to now (footMap.ts layPath): the ones that
 * are on; tracks only when there's a place for them to lead to, a patrol
 * only when you've troops to send and there's a Harkonnen troop to hit.
 * (A quest keeps its own pace: `everyHours` isn't used.)
 */
export function pathKinds(mem: GameMemory, rules: EventRules, map?: WorldMap, skip?: (l: LocationRec) => boolean): EventKind[] {
  return EVENT_KINDS.filter((k) => {
    if (!rules[k].on) return false;
    if (k === "tracks") return !!map && !!tracksTarget(mem, map, rules.tracks.range, skip);
    if (k === "scouts") return !!map && allTroops(mem).some((t) => t.yours) && !!nearestHarkonnenTroop(mem, map);
    return true;
  });
}

/** The Harkonnen troop a patrol comes from: the nearest with more than 20 men. */
export function nearestHarkonnenTroop(mem: GameMemory, map: WorldMap): { troop: Troop; cells: number } | null {
  const { lon, lat } = position(mem);
  let best: { troop: Troop; cells: number } | null = null;
  for (const t of allTroops(mem)) {
    if (!t.harkonnen || t.population <= 20 || !t.location) continue;
    const cells = cellsTo(mem, map, t.location, lon, lat);
    if (!best || cells < best.cells || (cells === best.cells && t.id < best.troop.id)) best = { troop: t, cells };
  }
  return best;
}

/** One row of the wreck's loot, by its percent. */
export function rollLoot(loot: readonly WreckLoot[], rng: { rand(): number }): WreckLoot {
  const total = loot.reduce((a, l) => a + l.percent, 0);
  // in hundredths of a percent, so 12.5% works; two draws (32 bits) so the odds come out even
  const x = rng.rand() * 0x10000 + rng.rand();
  let r = (x % Math.max(1, Math.round(total * 100))) / 100;
  for (const l of loot) {
    if (r < l.percent) return l;
    r -= l.percent;
  }
  return loot[loot.length - 1];
}

function findMeeting(kind: FindKind, rules: EventRules, rng: { rand(): number }, from?: LocationRec | null): FindEncounter {
  if (kind === "wreck") {
    const l = rollLoot(rules.wreck.loot.length ? rules.wreck.loot : DEFAULT_WRECK_LOOT, rng);
    return { kind, stage: "met", amount: l.lasers, krys: l.krys, place: from ?? null, figures: [] };
  }
  const [lo, hi] = rules[kind].amount;
  let amount = lo + (rng.rand() % (hi - lo + 1));
  if (kind === "spiceCache") amount = Math.max(10, Math.round(amount / 10) * 10);
  return { kind, stage: "met", amount, place: from ?? null, figures: kind === "scouts" ? scoutFigures() : [] };
}

/** The patrol seen from the crest of a dune: Harkonnen soldiers (the captain's look) small in the hollow below. */
export function scoutFigures(): ViewFigure[] {
  return [
    { look: 0x0c, x: 134, feet: 118, flags: 0x05 },
    { look: 0x0c, x: 170, feet: 116, flags: 0x15 },
    { look: 0x0c, x: 196, feet: 121, flags: 0x04 },
  ];
}

/** The find's action (FIND_INFO): spice to your stock, guns to the sietch you left, an ambush on the patrol's troop. */
export function takeFind(mem: GameMemory, map: WorldMap | undefined, e: FindEncounter, rules: EventRules): string {
  if (e.stage !== "met") return "";
  e.stage = "done";
  const t = rules[e.kind].text;
  if (e.kind === "spiceCache") {
    const before = mem.u16(0xa0);
    const after = Math.min(0xffff, before + e.amount / 10);
    if (after === before) return t.nothing;
    mem.set16(0xa0, after);
    return fill(t.done, { kg: kg(after - before), before: kg(before), after: kg(after) });
  }
  if (e.kind === "wreck") {
    const l = e.place;
    if (!l || !mem.has(l.ds + 0x17)) return fill(t.nothing, { place: "the sietch" });
    // krys knives and laser guns: items 2 and 3, counted at +0x14 + item (smuggler.ts)
    const add = (off: number, n: number) => {
      const before = mem.u8(l.ds + off);
      const after = Math.min(255, before + n);
      mem.set8(l.ds + off, after);
      return after - before;
    };
    const krys = add(0x16, e.krys ?? 0);
    const lasers = add(0x17, e.amount);
    if (!krys && !lasers) return fill(t.nothing, { place: l.name });
    return fill(t.done, { what: lootText({ lasers, krys }), place: l.name, n: krys + lasers });
  }
  const target = map && allTroops(mem).some((x) => x.yours) ? nearestHarkonnenTroop(mem, map) : null;
  if (!target) return t.nothing;
  const tr = target.troop;
  const r = addPopulation(mem, tr, -Math.min(e.amount, tr.population - 10));
  refreshPopulations(mem);
  const place = tr.location && !(tr.location.status & 0x80) ? tr.location.name : "a Harkonnen fortress";
  return fill(t.done, { n: r.before - r.after, place, before: r.before, after: r.after });
}

/** At a path's end (Q): its meeting, or null if it can't come now (tracks with nowhere left to lead). */
export function pathEncounter(
  mem: GameMemory,
  kind: EventKind,
  rules: EventRules,
  state: EventState,
  map?: WorldMap,
  rng: { rand(): number } = random,
  skip?: (l: LocationRec) => boolean,
  /** the sietch you walked out of */
  from?: LocationRec | null,
): Encounter | null {
  if ((FIND_KINDS as string[]).includes(kind)) return findMeeting(kind as FindKind, rules, rng, from);
  if (kind === "strayFremen") return strayMeeting(mem, rules, state, rng);
  const target = map ? tracksTarget(mem, map, rules.tracks.range, skip) : null;
  return target ? tracksMeeting(mem, target, rules, state) : null;
}

/**
 * The tracks' place goes on your map, as loc_0425B writes it (story.ts
 * discover: +0x0A bit 0x80 off, +0x0B = 0, one more sietch found in DS:0x27),
 * for the Game tab to write into the running game. Not for the place that
 * moves the story on (storyPlace).
 */
export function revealPlace(mem: GameMemory, l: LocationRec): boolean {
  const di = l.ds;
  if (!(mem.u8(di + 0x0a) & 0x80) || storyPlace(mem, l)) return false;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0x7f);
  mem.set8(di + 0x0b, 0);
  if (mem.u8(di + 8) < 0x20) mem.set8(0x27, (mem.u8(0x27) + 1) & 0xff);
  return true;
}

/** The line after revealPlace. */
export const seenText = (e: TracksEncounter, rules: EventRules) => fill(rules.tracks.text.seen, { place: e.place.name, direction: compass(e.heading) });

/**
 * Two to four Fremen, the more the more will join: the chief's look (0x0E)
 * and the troop leader's (0x0F) in turn, so even two show both; some
 * mirrored, the far ones smaller.
 */
export function strayFigures(bonus: number): ViewFigure[] {
  const all: ViewFigure[] = [
    { look: 0x0e, x: 120, feet: 130, flags: 0x03 },
    { look: 0x0f, x: 216, feet: 128, flags: 0x14 },
    { look: 0x0e, x: 185, feet: 135, flags: 0x11 },
    { look: 0x0f, x: 150, feet: 140, flags: 0 },
  ];
  const n = bonus >= 60 ? 4 : bonus >= 40 ? 3 : 2;
  return all.slice(all.length - n);
}

/**
 * Where tracks can lead: the nearest place within `range` cells that isn't
 * on your map yet and whose chapter has come (+0x0B ≤ GameStage, as for
 * the places your companions spot from the air), but the one you left.
 */
export function tracksTarget(mem: GameMemory, map: WorldMap, range: number, skip?: (l: LocationRec) => boolean): { place: LocationRec; cells: number; heading: number | null } | null {
  const { lon, lat } = position(mem);
  const stage = mem.u8(0x2a);
  const left = mem.u16(0x1150);
  const here = (mem.u16(6) & 0xff) === 0x80 ? currentRecord(mem) : -1;
  let best: { place: LocationRec; cells: number; heading: number | null } | null = null;
  for (const l of locations(mem)) {
    if (!(l.status & 0x80) || mem.u8(l.ds + 0x0b) > stage || l.ds === here || l.ds === left || skip?.(l)) continue;
    const cells = cellsTo(mem, map, l, lon, lat);
    if (cells > range || (best && (cells > best.cells || (cells === best.cells && l.n > best.place.n)))) continue;
    best = { place: l, cells, heading: headingTo(lon, lat, mem.u16(l.ds + 2), (mem.u16(l.ds + 4) << 16) >> 16) };
  }
  return best;
}

export interface QuestMark {
  /** where it is: a place not found yet that tracks can lead to */
  place: LocationRec;
  cells: number;
  heading: number | null;
  /** you've seen tracks leading there: from where (DS:4 / DS:6) */
  tracks: { dx: number; bx: number } | null;
  /** close enough to sense it (`sense` cells) */
  sensed: boolean;
}

/**
 * For the desert mini-map (rebuilt game only): the places tracks lead to
 * that you've seen and that aren't found yet, and the ones you're close
 * enough to sense (within `sense` cells, chapter come, as tracksTarget).
 * Nothing while the tracks meeting is off.
 */
export function questMarks(mem: GameMemory, map: WorldMap, rules: EventRules, state: EventState): QuestMark[] {
  const r = rules.tracks;
  if (!r.on) return [];
  const { lon, lat } = position(mem);
  const stage = mem.u8(0x2a);
  state.seen = state.seen.filter((s) => {
    const l = locations(mem).find((x) => x.n === s.place);
    return !!l && !!(l.status & 0x80);
  });
  const out: QuestMark[] = [];
  for (const l of locations(mem)) {
    if (!(l.status & 0x80)) continue;
    const seen = state.seen.find((s) => s.place === l.n) ?? null;
    const cells = cellsTo(mem, map, l, lon, lat);
    // only with Paul's powers: he senses the place, as he reaches sietches with his mind
    const sensed = r.sense > 0 && telepathy(mem) && cells <= r.sense && mem.u8(l.ds + 0x0b) <= stage;
    if (!seen && !sensed) continue;
    out.push({
      place: l,
      cells,
      heading: headingTo(lon, lat, mem.u16(l.ds + 2), (mem.u16(l.ds + 4) << 16) >> 16),
      tracks: seen ? { dx: seen.dx, bx: seen.bx } : null,
      sensed,
    });
  }
  return out.sort((a, b) => a.cells - b.cells);
}

/** 👣 FOLLOW THE TRACKS: the hours pass and you walk into the place, which is on your map from then on. */
export function followTracks(ctx: Ctx, e: TracksEncounter, rules: EventRules, walk: DesertWalk): { text: string; notes: TravelNote[] } | null {
  if (e.stage !== "met") return null;
  e.stage = "done";
  const notes: TravelNote[] = [];
  passHours(ctx.mem, e.hours, notes);
  enterPlace(ctx, e.place, notes);
  walk.steps = 0;
  return { text: fill(rules.tracks.text.followed, { hours: hoursText(e.hours), place: e.place.name }), notes };
}

/**
 * The nearest Fremen troop that can grow, at a sietch: the ones on your map
 * first, else the nearest of the others (then the place isn't named).
 */
export function nearestFremenTroop(mem: GameMemory, map: WorldMap): { troop: Troop; cells: number; named: boolean } | null {
  const { lon, lat } = position(mem);
  const found: { troop: Troop; cells: number; named: boolean }[] = [];
  for (const t of allTroops(mem)) {
    const l = t.location;
    if (!l || !isFremen(t) || t.population >= MAX_POPULATION || l.kind >= 0x20 || isPackPlace(l)) continue;
    found.push({ troop: t, cells: cellsTo(mem, map, l, lon, lat), named: !(l.status & 0x80) });
  }
  found.sort((a, b) => Number(b.named) - Number(a.named) || a.cells - b.cells || a.troop.id - b.troop.id);
  return found[0] ?? null;
}

/** 💧 GIVE THEM WATER: they thank you and offer to join the nearest troop. */
export function giveWater(mem: GameMemory, map: WorldMap, e: StrayEncounter, rules: EventRules): string {
  const t = rules.strayFremen.text;
  const pick = nearestFremenTroop(mem, map);
  e.troop = pick?.troop ?? null;
  e.named = pick?.named ?? false;
  e.stage = pick ? "offer" : "done";
  return pick ? fill(t.thanks, { place: e.named ? pick.troop.location!.name : "our sietch" }) : t.thanksAlone;
}

/** ACCEPT: they join the troop. */
export function acceptJoin(mem: GameMemory, e: StrayEncounter, rules: EventRules): { text: string; before: number; after: number; added: number } | null {
  if (e.stage !== "offer" || !e.troop) return null;
  e.stage = "done";
  const r = addPopulation(mem, e.troop, e.bonus);
  refreshPopulations(mem);
  const place = e.named ? e.troop.location!.name : "a sietch you haven't found yet";
  return { ...r, text: fill(rules.strayFremen.text.joined, { n: r.added, place, before: r.before, after: r.after }) };
}

/** REFUSE: they go their way. */
export function refuseJoin(e: StrayEncounter, rules: EventRules): string {
  e.stage = "done";
  return rules.strayFremen.text.refused;
}

/** Walking on: without giving them water, or leaving the tracks. */
export function walkOn(e: Encounter, rules: EventRules): string {
  e.stage = "done";
  return rules[e.kind].text.left;
}

/**
 * DS:0xAA / DS:0xAC, the populations of your troops and the Harkonnen's, as
 * the game adds them up (refreshResultsPopulations in swift-dune: skip
 * occupation bit 0x20; flags bit 0x80 = Harkonnen; else yours when
 * occupation bit 0x80 is clear). Two of the three sample saves hold exactly
 * this; Stilgar.SAV is 201 short, a troop that joined since the game last
 * added them up.
 */
export function refreshPopulations(mem: GameMemory): { yours: number; harkonnen: number } {
  let yours = 0;
  let harkonnen = 0;
  for (let id = 1; id <= TROOP_COUNT; id++) {
    const ds = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(ds, TROOP_SIZE) || mem.u8(ds) === 0) break;
    const occ = mem.u8(ds + 3);
    if (occ & 0x20) continue;
    const pop = mem.u8(ds + 0x1a);
    if (mem.u16(ds + 0x10) & 0x80) harkonnen += pop;
    else if (!(occ & 0x80)) yours += pop;
  }
  mem.set16(0xaa, yours & 0xffff);
  mem.set16(0xac, harkonnen & 0xffff);
  return { yours, harkonnen };
}
