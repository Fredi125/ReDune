/**
 * Meetings in the desert (the rebuilt game only, not in the original).
 *
 * A profile's `WORLD/EVENTS.JSON` turns them on and tunes them:
 *
 * - **stray Fremen**: walking in the desert you may come upon a band of
 *   Fremen in need; you give them water (it isn't counted, nothing is
 *   needed), and they offer to join the troop at the nearest sietch: ACCEPT
 *   adds 25–75 people to the nearest Fremen troop (+0x1A, up to 255), which
 *   the game's own save keeps, so the original plays on with the bigger troop.
 * - **tracks**: fresh tracks in the sand lead to a place that isn't on your
 *   map yet (one whose chapter has come, the rule your companions use when
 *   they spot places from the air: loc_04101), within `range` map cells.
 *   FOLLOW THE TRACKS: `hoursPerCell` hours a cell pass and you walk into
 *   it; it's on the map from then on (a game location: in the save too).
 *   The defaults: places a chapter opens lie 10–59 cells (median ~25) from
 *   the places known by then, so 40 cells; an ornithopter flies 16–20 cells
 *   an hour, following tracks a quarter of that (40 cells = 10 hours).
 *   A pack place can be found only this way (WORLD/PLACES.JSON "onFoot").
 *   The mini-map shows the tracks you've seen, and senses the places they
 *   could lead to within `sense` cells (0 = never): `questMarks`.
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
 * the Game tab) the meetings wait at the end of paths instead (footMap.ts):
 * `"paths": { "chance": 0.75, "length": [6, 12] }` is the chance a place you
 * walk out of has one that day, and how many steps it runs from the square
 * next to the place (B) to the meeting (Q). `chance` and `after` are then
 * not used; `everyHours` still is. `text` can replace
 * any of the lines (`{place}`, `{n}`, `{before}`, `{after}`, `{direction}`,
 * `{hours}` are filled in).
 */
import type { DesertStep, DesertWalk } from "./desert";
import { cellsTo, compass, passHours, position } from "./desert";
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { random } from "./random";
import type { ViewFigure } from "./scene";
import { addPopulation, allTroops, isFremen, MAX_POPULATION, type Troop, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { currentRecord, enterPlace, headingTo, isPackPlace, type TravelNote, type WorldMap } from "./travel";
import { locations, type LocationRec } from "./world";
import { DEFAULT_PATHS, MAX_PATH_LENGTH, type PathRules } from "./footMap";

export const EVENTS_PATH = "WORLD/EVENTS.JSON";

export type EventKind = "strayFremen" | "tracks";
export const EVENT_KINDS: EventKind[] = ["strayFremen", "tracks"];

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

export interface EventRules {
  strayFremen: StrayFremenRules;
  tracks: TracksRules;
  /** where the meetings wait with the original's steps */
  paths: PathRules;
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
  strayFremen: { on: false, chance: 0.05, after: 10, troops: [25, 75], everyHours: 16, text: STRAY_FREMEN_TEXT },
  tracks: { on: false, chance: 0.05, after: 5, everyHours: 16, range: 40, hoursPerCell: 0.25, sense: 3, text: TRACKS_TEXT },
  paths: DEFAULT_PATHS,
};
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
    paths: { ...DEFAULT_PATHS, length: [...DEFAULT_PATHS.length] },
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
  for (const k of Object.keys(top)) if (k !== "paths" && !(EVENT_KINDS as string[]).includes(k)) problems.push(`${EVENTS_PATH}: unknown event "${k}" (known: ${EVENT_KINDS.join(", ")}, and "paths")`);
  if (top.paths !== undefined) {
    const o = top.paths as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) problems.push(`${EVENTS_PATH}: paths should be an object like { "chance": 0.75, "length": [6, 12] }`);
    else {
      for (const k of Object.keys(o)) if (k !== "chance" && k !== "length") problems.push(`paths: unknown setting "${k}"`);
      if (o.chance !== undefined) {
        if (typeof o.chance === "number" && o.chance >= 0 && o.chance <= 1) out.paths.chance = o.chance;
        else problems.push("paths.chance should be a number from 0 to 1");
      }
      if (o.length !== undefined) {
        const l = o.length;
        if (Array.isArray(l) && l.length === 2 && l.every((v) => Number.isInteger(v) && v >= 1 && v <= MAX_PATH_LENGTH) && (l[0] as number) <= (l[1] as number))
          out.paths.length = [l[0] as number, l[1] as number];
        else problems.push(`paths.length should be [from, to], whole numbers of steps from 1 to ${MAX_PATH_LENGTH}`);
      }
    }
  }
  const settings: Record<EventKind, string[]> = {
    strayFremen: ["on", "chance", "after", "everyHours", "troops", "text"],
    tracks: ["on", "chance", "after", "everyHours", "range", "hoursPerCell", "sense", "text"],
  };
  for (const kind of EVENT_KINDS) {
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
    if (o.text !== undefined) {
      const lines = r.text as unknown as Record<string, string>;
      const known = kind === "strayFremen" ? STRAY_FREMEN_TEXT : TRACKS_TEXT;
      if (!o.text || typeof o.text !== "object" || Array.isArray(o.text)) problems.push(`${kind}.text should be an object of lines`);
      else
        for (const [k, v] of Object.entries(o.text as Record<string, unknown>)) {
          if (!(k in known)) problems.push(`${kind}.text: unknown line "${k}" (known: ${Object.keys(known).join(", ")})`);
          else if (typeof v !== "string" || !v.trim()) problems.push(`${kind}.text.${k} should be some text`);
          else lines[k] = v;
        }
    }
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
  return JSON.stringify({ strayFremen: stray, tracks, paths: { chance: r.paths.chance, length: r.paths.length } }, null, 2) + "\n";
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

export type Encounter = StrayEncounter | TracksEncounter;

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
const hoursText = (n: number) => (n === 1 ? "an hour" : `${n} hours`);

/** A meeting's first line, what you see. */
export function meetText(e: Encounter, rules: EventRules): string {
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
  if (step.entered || step.rescued || step.sun) return null;
  const now = mem.u16(2);
  const ready = (kind: EventKind) => {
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

const isReady = (mem: GameMemory, rules: EventRules, state: EventState, kind: EventKind) => {
  const r = rules[kind];
  if (!r.on) return false;
  const now = mem.u16(2);
  const last = state.lastMet[kind];
  return last === undefined || now - last >= r.everyHours || now < last;
};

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
 * The meetings a path can lead to now (footMap.ts layPath): the ones that
 * are on and haven't come within their `everyHours`; tracks only when
 * there's a place for them to lead to.
 */
export function pathKinds(mem: GameMemory, rules: EventRules, state: EventState, map?: WorldMap, skip?: (l: LocationRec) => boolean): EventKind[] {
  return EVENT_KINDS.filter((k) => isReady(mem, rules, state, k) && (k !== "tracks" || (!!map && !!tracksTarget(mem, map, rules.tracks.range, skip))));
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
): Encounter | null {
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

/** Two to four Fremen (troop leader look 0x0F), the more the more will join; some mirrored, the far ones smaller. */
export function strayFigures(bonus: number): ViewFigure[] {
  const all: ViewFigure[] = [
    { look: 0x0f, x: 120, feet: 130, flags: 0x03 },
    { look: 0x0f, x: 216, feet: 128, flags: 0x14 },
    { look: 0x0f, x: 185, feet: 135, flags: 0x11 },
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
    const sensed = r.sense > 0 && cells <= r.sense && mem.u8(l.ds + 0x0b) <= stage;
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
  return e.kind === "strayFremen" ? rules.strayFremen.text.left : rules.tracks.text.left;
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
