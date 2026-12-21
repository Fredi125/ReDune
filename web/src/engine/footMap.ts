/**
 * The map you draw as you walk in the desert (not in the original game).
 *
 * In the original a step on foot moves you one longitude unit east or west
 * (DS:4 ± 1) or a 256th of a map row north or south (DS:7, carrying into the
 * latitude DS:6: loc_0B5CF, see desert.ts). So a step is exactly one square
 * of a grid: x = longitude − the place's, y = (latitude·256 + fraction) −
 * the place's latitude·256, north = −y. The place you walked out of (DS:0x1150,
 * fraction 0 at its own longitude) is the square S at 0,0; walking back onto
 * it takes you in (loc_04002).
 *
 *     XXXXXXX     X  a square you've walked on
 *     XXBSXXX     S  the place you left
 *     X--XXXX     B  where a quest's path starts
 *     X----QX     -  the path
 *                 Q  a meeting at the path's end (WORLD/EVENTS.JSON)
 *
 * Quests come once you have stillsuits (GameStage 0x04, desert.ts
 * `hasStillsuits`). What the map shows of them depends on Paul's powers:
 * - before (`telepathy`: he can't reach sietches with his mind yet), only
 *   the squares you stand on, so B is found by walking round the place and
 *   the path by trying each way;
 * - with them, B when you're next to it and the path's next square when
 *   you're on the one before;
 * - once he's drunk the Water of Life (`drankWaterOfLife`), B from afar too,
 *   as soon as you're out.
 *
 * The path has a direction: it's followed square after square from B.
 * Stepping off it onto plain desert is fine (the trail waits where you left
 * it), but stepping onto a square further on than the next one (cutting
 * across a bend) loses the trail: from then on its squares are plain desert
 * (no clue, no meeting at Q) until you're back at B.
 *
 * Readings can be far apart (the Game tab reads the game's memory a few
 * times a second): the squares between two readings are filled in, the way
 * that keeps you on the trail if there is one.
 *
 * Quests: some sietches have them (`quests.sietches` of them, the same ones
 * all game), and each of those gets a new one every few days (`every`, its
 * own pace). A quest stays until you've been to its Q; the next one comes
 * when its time is up. Its path starts at most `near` squares from the
 * sietch, in any direction, and runs `length` steps away from it, never
 * back (seeded by the sietch and the quest's number, so it's the same each
 * time you walk out). What you've walked is kept per place and day, and the
 * quests you've done, until the page closes.
 *
 * Permanent spots (encounters.ts spotsNow): the botanists' camp (F), the
 * Reverend Mothers' cave (M), a spice blow's field (*) and a cistern (C)
 * stay where their quest ended once you've been there, one square of the
 * world each: on the map of any place they're close to, from the day they
 * were found ("spot|<kind>|<home>|<region>|<lon>|<latF>" → the game day,
 * kept with the quests done). When you step onto one, `atSpot` is set for
 * the caller's meeting; each use ("<key>:trade:<k>" → the day) keeps it
 * busy for its `every` days (the botanists' camp grows with each). A
 * botanists' camp a pack pins near a sietch ("camp:<place>") has to be
 * found first: standing on it (with Paul's powers it shows when you're
 * next to it, after the Water of Life from afar, as B).
 */
import { cellsTo, drankWaterOfLife, hasStillsuits, onFoot, telepathy } from "./desert";
import type { GameMemory } from "./memory";
import type { WorldMap } from "./travel";
import { location, locations, type LocationRec } from "./world";

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const s8 = (v: number) => ((v & 0xff) << 24) >> 24;

export interface Square {
  x: number;
  y: number;
}
export const squareKey = (s: Square) => `${s.x},${s.y}`;

/** North, east, south, west (the game's directions 1..4). */
export const SQUARE_DIRS: readonly Square[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

/** Where (DS:4, DS:6) is from a place at (lon0, lat0), in steps. */
export function stepSquare(dx: number, bx: number, lon0: number, lat0: number): Square {
  return { x: s16(dx - lon0), y: s8(bx & 0xff) * 256 + ((bx >> 8) & 0xff) - lat0 * 256 };
}

/** A small seeded generator (mulberry32), so a place's path is the same all day. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface QuestRules {
  /** the share of sietches that have quests, 0..1 */
  sietches: number;
  /** a sietch with quests gets a new one every this many days: from, to (each sietch its own) */
  every: [number, number];
  /** a quest's path starts at most this many squares from the sietch, in any direction */
  near: number;
  /** its length in steps, B to Q: from, to */
  length: [number, number];
  /** the share of quests that don't wait (0..1): gone `lasts` days after they come if you don't get there */
  timed: number;
  /** how many days such a quest waits: from, to (only when that's less than the time to the next one) */
  lasts: [number, number];
  /** how often each meeting comes up at a quest, against 1 for the ones not listed (0 = never; the spice cache is the rarer one) */
  weights?: Record<string, number>;
}
/** The meetings' weights at quests: the spice cache comes up less often than the others (it was a third of early quests). */
export const DEFAULT_WEIGHTS: Readonly<Record<string, number>> = { spiceCache: 0.4 };
export const MAX_WEIGHT = 10;
export const DEFAULT_QUESTS: QuestRules = { sietches: 0.5, every: [2, 4], near: 4, length: [6, 12], timed: 0.25, lasts: [1, 2], weights: { ...DEFAULT_WEIGHTS } };
export const MAX_LASTS = 30;
export const MAX_PATH_LENGTH = 40;
export const MAX_NEAR = 12;
export const MAX_EVERY = 60;

/** Only sietches have quests (appearance below 0x20: SIET.SAL rooms). */
export const isSietch = (l: { kind: number }) => l.kind < 0x20;

/** Which of a sietch's quests is up on a day: its number, and the day the next one comes; when it came, and the day it's gone if it doesn't wait (null: it waits until the next). */
export interface QuestTime {
  k: number;
  next: number;
  start?: number;
  ends?: number | null;
}

/** A sietch's quest on a day (null: no quests there). */
export function questTime(place: { n: number; kind: number }, day: number, rules: QuestRules): QuestTime | null {
  if (!isSietch(place)) return null;
  const rnd = seeded(Math.imul(place.n + 1, 0x2c1b3c6d) ^ 0x51ed270b);
  if (rnd() >= rules.sietches) return null;
  const [lo, hi] = rules.every;
  const period = Math.max(1, lo + Math.floor(rnd() * (hi - lo + 1)));
  const phase = Math.floor(rnd() * period);
  const k = Math.floor((day + phase) / period);
  const start = k * period - phase;
  // whether this one waits: its own draw, so the schedule above stays the same
  const t = seeded(Math.imul(place.n + 1, 0x5bd1e995) ^ Math.imul(k + 1, 0x1b873593));
  const timed = t() < rules.timed;
  const [a, b] = rules.lasts;
  const lasts = Math.max(1, a + Math.floor(t() * (b - a + 1)));
  return { k, next: (k + 1) * period - phase, start, ends: timed && lasts < period ? start + lasts : null };
}

/**
 * A meeting that comes back to a sietch at a later quest (the trader you
 * helped, a broken patrol's survivors): its kind, what it needs to know,
 * and in how many days it's due.
 */
export interface FollowUp {
  kind: string;
  data: string;
  days: number;
}
/** A follow-up on a map: its key in the quest log, its kind and data. */
export interface FollowMark {
  key: string;
  kind: string;
  data: string;
}

/** A quest's path: its squares from B to Q, and the meeting at Q. */
export interface FootPath<K extends string = string> {
  kind: K;
  squares: Square[];
}

/**
 * Lay quest `k`'s path from a place: B at most `near` squares from S, then
 * on away from S, forward or sideways (never straight back the way it just
 * went), so it never crosses itself or comes back to S. The meeting is one
 * of `kinds` (questKind: by their weights, never the one the place's quest
 * before had), picked apart so the squares don't depend on which are on.
 */
export function layPath<K extends string>(place: number, k: number, kinds: readonly K[], rules: QuestRules, avoid?: Square | readonly Square[] | null): FootPath<K> | null {
  if (!kinds.length) return null;
  const not = !avoid ? [] : Array.isArray(avoid) ? (avoid as readonly Square[]) : [avoid as Square];
  // a path never runs over a permanent spot: laid again (seeded the same way each time) until it doesn't
  for (let salt = 0; salt < 8; salt++) {
    const p = layOne(place, k, kinds, rules, salt);
    if (!not.length || salt === 7 || !p.squares.some((q) => not.some((a) => q.x === a.x && q.y === a.y))) return p;
  }
  return null;
}

const questSeed = (place: number, k: number, salt: number) => (Math.imul(place + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b)) + Math.imul(salt, 0x27d4eb2f);

/** Quests looked back over for "not the same as the last one" (a quest every 2 days: two years). */
const KIND_CHAIN = 400;

/**
 * The meeting at a place's quest `k`: drawn from `kinds` by their weights
 * (rules.weights, 1 when not listed), leaving out the kind its quest k − 1
 * had (worked out the same way from the place's first quest on, so it's
 * the same every time it's asked), unless that's the only one there is.
 */
export function questKind<K extends string>(place: number, k: number, kinds: readonly K[], rules: Pick<QuestRules, "weights">): K | null {
  const w = (x: K) => {
    const v = rules.weights?.[x];
    return typeof v === "number" && v >= 0 ? v : 1;
  };
  const on = kinds.filter((x) => w(x) > 0);
  const pool = on.length ? on : kinds.slice();
  if (!pool.length) return null;
  let prev: K | null = null;
  for (let j = Math.max(0, k - KIND_CHAIN); j <= k; j++) {
    const last: K | null = prev;
    const from: K[] = pool.length > 1 && last !== null ? pool.filter((x) => x !== last) : pool;
    const total = from.reduce((a: number, x: K) => a + (on.length ? w(x) : 1), 0);
    let r = seeded(questSeed(place, j, 0) ^ 0x6a09e667)() * total;
    let pick: K = from[from.length - 1];
    for (const x of from) {
      r -= on.length ? w(x) : 1;
      if (r < 0) {
        pick = x;
        break;
      }
    }
    prev = pick;
  }
  return prev;
}

function layOne<K extends string>(place: number, k: number, kinds: readonly K[], rules: QuestRules, salt: number): FootPath<K> {
  const seed = questSeed(place, k, salt);
  const rnd = seeded(seed);
  const kind = questKind(place, k, kinds, rules) ?? kinds[0];
  const [lo, hi] = rules.length;
  const len = Math.max(1, lo + Math.floor(rnd() * (hi - lo + 1)));
  const n = Math.max(1, rules.near);
  let b = { x: 0, y: 0 };
  while (!b.x && !b.y) b = { x: Math.floor(rnd() * (2 * n + 1)) - n, y: Math.floor(rnd() * (2 * n + 1)) - n };
  // forward = away from S along an axis B is off it, so that coordinate only grows and never gets back to 0
  const away: number[] = [];
  if (b.y < 0) away.push(0);
  if (b.x > 0) away.push(1);
  if (b.y > 0) away.push(2);
  if (b.x < 0) away.push(3);
  const fwd = away[Math.floor(rnd() * away.length)];
  const left = (fwd + 3) & 3;
  const right = (fwd + 1) & 3;
  let at = b;
  const squares: Square[] = [at];
  let last = fwd;
  for (let i = 1; i < len; i++) {
    const r = rnd();
    let d: number;
    if (r < 0.5) d = last;
    else if (r < 0.75) d = last === fwd ? left : fwd;
    else d = last === fwd ? right : fwd;
    at = { x: at.x + SQUARE_DIRS[d].x, y: at.y + SQUARE_DIRS[d].y };
    squares.push(at);
    last = d;
  }
  return { kind, squares };
}

/** The meetings that stay where they were found (encounters.ts spotsNow). */
export type SpotKind = "botanists" | "reverendMothers" | "spiceBlow" | "cistern";
export const SPOT_KINDS: SpotKind[] = ["botanists", "reverendMothers", "spiceBlow", "cistern"];
/** Each kind's square on your map on foot. */
export const SPOT_LETTER: Record<SpotKind, SquareKind> = { botanists: "F", reverendMothers: "M", spiceBlow: "*", cistern: "C" };
export const isSpotKind = (k: string): k is SpotKind => (SPOT_KINDS as string[]).includes(k);

/** A permanent spot in the world: its square in steps (longitude, latitude·256 + fraction), the sietch it was found from. */
export interface Spot {
  key: string;
  kind: SpotKind;
  home: string;
  homeN: number;
  /** the home sietch's region (its first name: +0x00) */
  region: number;
  lon: number;
  latF: number;
  /** days it's busy after a use */
  every: number;
}

/** What's been done at a spot by a game day. */
export interface SpotState {
  found: boolean;
  /** uses (trades at the camp) */
  trades: number;
  /** the camp's look, 1..CAMP_STAGES (one more each trade) */
  stage: number;
  /** it can be used now */
  ready: boolean;
  /** the day it can be used again (null: not used yet) */
  next: number | null;
}
/** The camp's looks (encounters.ts CAMP_LOOKS). */
export const CAMP_STAGE_COUNT = 5;

/** A spot on a map: where it is from S, and what's been done there. */
export interface SpotMark extends Spot {
  s: Square;
  state: SpotState;
  /** sensed on this map (Paul's powers, the Water of Life) though not found yet (a pinned camp) */
  seen: boolean;
}
/** A spot found at a quest's end: its key in the quest log (encounters.ts reads it back). */
export const spotKey = (kind: SpotKind, homeN: number, region: number, lon: number, latF: number) => `spot|${kind}|${homeN}|${region}|${lon & 0xffff}|${latF}`;
/** A spot's key read back (null: not a spot's). */
export function parseSpotKey(key: string): { kind: SpotKind; homeN: number; region: number; lon: number; latF: number } | null {
  const p = key.split("|");
  if (p.length !== 6 || p[0] !== "spot" || !isSpotKind(p[1])) return null;
  const [homeN, region, lon, latF] = p.slice(2).map(Number);
  if (![homeN, region, lon, latF].every(Number.isInteger)) return null;
  return { kind: p[1], homeN, region, lon, latF };
}

/**
 * The village square (V) by a village you walked out of, one step south:
 * where its people meet you (villages.ts villageNow, encounters.ts
 * villageMeeting).
 */
export interface VillageMark {
  s: Square;
  /** the village's close view, VIL1..VIL6 */
  view: number;
  /** what's up there now and its key in the quest log (null: a quiet day) */
  kind: string | null;
  key: string | null;
  /** as the map's line says it ("market day") */
  name: string | null;
  /** the next one coming when nothing's up (null: no meeting is on) */
  next: { name: string; days: number } | null;
}

/** What you know of the desert around a place you walked out of. */
export interface FootMap<K extends string = string> {
  /** the place (S) and where it is */
  place: LocationRec;
  lon: number;
  lat: number;
  day: number;
  /** squares you've stood on */
  walked: Set<string>;
  /** the place's quest now (null: it has none) */
  quest: QuestTime | null;
  /** its path (null: no quest, or no meeting is on) */
  path: FootPath<K> | null;
  /** the path's squares you've seen (by index): those you've followed, and with `sense` B and the next square when you're next to them; with `far`, B from the start */
  shown: Set<number>;
  /** Paul senses what's near (his powers): B and the path's next square show when you're next to them */
  sense: boolean;
  /** he's drunk the Water of Life: B shows from afar, as soon as you're out */
  far: boolean;
  /** the furthest square of the path followed in order from B (-1: not yet, or the trail is lost) */
  followed: number;
  /** the square of the path you're on, on the trail (-1: off the path, or off the trail) */
  on: number;
  /** you cut across the path: its squares are plain desert until you're back at B */
  lost: boolean;
  /** no quests yet: you don't have stillsuits */
  waiting: boolean;
  /** how far from S a path can start (B), for the hint */
  near: number;
  /** you've been to Q: this quest is done (or its meeting under way) */
  met: boolean;
  /** where you are now */
  you: Square;
  /** the meetings the path was laid for (FootMaps.at lays it again when they change) */
  kinds: string;
  /** when the place has no quest now: the nearest sietch on your map that has one */
  nearest: string | null;
  /** the permanent spots near enough to be on this map */
  spots: SpotMark[];
  /** the spot the last reading stepped onto (null: none) */
  atSpot: SpotMark | null;
  /** walked out of a village: its square (V), set by the caller each time (encounters.ts footMapNow) */
  village: VillageMark | null;
  /** the last reading stepped onto V */
  atVillage: boolean;
  /** a quest that doesn't wait: the day it's gone (null: it waits until the next) */
  ends: number | null;
  /** it didn't wait: gone before you came */
  gone: boolean;
  /** this quest is a follow-up of an earlier meeting (its meeting is `kind`) */
  follow: FollowMark | null;
}

export function newFootMap<K extends string>(
  place: LocationRec,
  lon: number,
  lat: number,
  day: number,
  path: FootPath<K> | null,
  quest: QuestTime | null = path ? { k: 0, next: day + 1 } : null,
  sense = true,
  far = false,
): FootMap<K> {
  const fm: FootMap<K> = {
    place,
    lon,
    lat,
    day,
    walked: new Set(),
    quest,
    path,
    shown: new Set(),
    sense,
    far,
    followed: -1,
    on: -1,
    lost: false,
    waiting: false,
    near: DEFAULT_QUESTS.near,
    met: false,
    you: { x: 0, y: 0 },
    kinds: "",
    nearest: null,
    spots: [],
    atSpot: null,
    village: null,
    atVillage: false,
    ends: null,
    gone: false,
    follow: null,
  };
  // where you are isn't known before the first reading: only what shows from afar
  if (path && far) fm.shown.add(0);
  return fm;
}

const dist = (a: Square, b: Square) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const pathIndex = (p: FootPath, s: Square) => p.squares.findIndex((q) => q.x === s.x && q.y === s.y);

/** Where you are on the trail after stepping onto `s` (no change to `fm`). */
function trailAfter(p: FootPath, t: { followed: number; lost: boolean }, s: Square): { followed: number; lost: boolean; on: number } {
  const j = pathIndex(p, s);
  // plain desert: the trail waits where you left it
  if (j < 0) return { followed: t.followed, lost: t.lost, on: -1 };
  // B: (back) on the trail
  if (j === 0) return { followed: Math.max(t.followed, 0), lost: false, on: 0 };
  // the next square, or back along the squares followed
  if (!t.lost && j <= t.followed + 1) return { followed: Math.max(t.followed, j), lost: false, on: j };
  // further on than the next one (a short cut), or the trail is lost: plain desert until B
  return { followed: -1, lost: true, on: -1 };
}

/** What shows of the path where you are now (it stays shown), and of a pinned camp not found yet. */
function reveal<K extends string>(fm: FootMap<K>): void {
  for (const c of fm.spots) if (fm.far || dist(fm.you, c.s) <= (fm.sense ? 1 : 0)) c.seen = true;
  const p = fm.path;
  if (!p) return;
  const b = p.squares[0];
  if (fm.far || dist(fm.you, b) <= (fm.sense ? 1 : 0)) fm.shown.add(0);
  if (fm.on < 0) return;
  fm.shown.add(fm.on);
  if (fm.sense && fm.on + 1 < p.squares.length) fm.shown.add(fm.on + 1);
}

/** One step onto `s`. True when it takes you to Q on the trail. */
function stepOne<K extends string>(fm: FootMap<K>, s: Square): boolean {
  fm.you = s;
  fm.walked.add(squareKey(s));
  const spot = fm.spots.find((c) => s.x === c.s.x && s.y === c.s.y);
  if (spot) {
    fm.atSpot = spot;
    spot.seen = true;
  }
  if (fm.village && s.x === fm.village.s.x && s.y === fm.village.s.y) fm.atVillage = true;
  const p = fm.path;
  if (!p) return false;
  const t = trailAfter(p, fm, s);
  fm.followed = t.followed;
  fm.lost = t.lost;
  fm.on = t.on;
  reveal(fm);
  return fm.on === p.squares.length - 1 && !fm.met;
}

/** Most steps there can be between two readings for the squares to be guessed (more: along x, then y). */
const MAX_GUESS = 10;

/**
 * The squares from `from` to `to` (both one step at a time, `to` last) when
 * readings missed some: of the shortest ways, the one that keeps you on the
 * trail the most, then over squares you've walked, then x first.
 */
function route(fm: FootMap, from: Square, to: Square): Square[] {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const n = Math.abs(dx) + Math.abs(dy);
  if (!n) return [];
  const sx = Math.sign(dx);
  const sy = Math.sign(dy);
  const walk = (xFirst: boolean[]) => {
    const out: Square[] = [];
    let at = from;
    for (const isX of xFirst) {
      at = isX ? { x: at.x + sx, y: at.y } : { x: at.x, y: at.y + sy };
      out.push(at);
    }
    return out;
  };
  const xs = Math.abs(dx);
  const straight = [...Array(xs).fill(true), ...Array(n - xs).fill(false)];
  if (n === 1 || !dx || !dy || n > MAX_GUESS || !fm.path) return walk(straight);
  const p = fm.path;
  let best: { sq: Square[]; score: number } | null = null;
  // every order of the x and y steps (at most C(10, 5) = 252)
  const order: boolean[] = [];
  const pick = (left: number, xLeft: number) => {
    if (!left) {
      const sq = walk(order);
      let t: { followed: number; lost: boolean } = fm;
      let score = 0;
      for (const s of sq) {
        const a = trailAfter(p, t, s);
        if (a.on >= 0) score += 1000;
        if (fm.walked.has(squareKey(s))) score += 1;
        t = a;
      }
      if (!t.lost) score += 500;
      if (!best || score > best.score) best = { sq, score };
      return;
    }
    if (xLeft) {
      order.push(true);
      pick(left - 1, xLeft - 1);
      order.pop();
    }
    if (left > xLeft) {
      order.push(false);
      pick(left - 1, xLeft);
      order.pop();
    }
  };
  pick(n, xs);
  return best!.sq;
}

/** The game day of DS:2 (as the save editor shows it). */
export const gameDay = (mem: GameMemory) => (mem.u16(2) + 3) >> 4;

/** The game's clock DS:2: one a game hour, 16 a day (the hour t & 15, the day (t + 3) >> 4). The quest log is stamped with it. */
export const gameTime = (mem: GameMemory) => mem.u16(2);
/** The day of a time on the game's clock. */
export const dayOfTime = (t: number) => (t + 3) >> 4;
/** The first hour of a day on the game's clock (dayOfTime(dayStart(d)) = d). */
export const dayStart = (day: number) => Math.max(0, day * 16 - 3);

/** The place you walked out of (DS:0x1150) while you're on foot, as its location. */
export function leftPlace(mem: GameMemory): LocationRec | null {
  const ds = mem.u16(0x1150);
  if (!ds) return null;
  for (let n = 1; n < 256; n++) {
    const l = location(mem, n);
    if (!l) break;
    if (l.ds === ds) return l;
  }
  return null;
}

/**
 * After a reading of where you are: the squares since the last reading are
 * walked (one step at a time, the ones missed guessed), the trail followed
 * and what you sense shows. `out`: you've just walked out of the place, so
 * the steps start from S. True when you've just come to Q on the trail.
 */
export function footStepTo<K extends string>(fm: FootMap<K>, dx: number, bx: number, out = false): boolean {
  const you = stepSquare(dx, bx, fm.lon, fm.lat);
  fm.atSpot = null;
  fm.atVillage = false;
  if (out) {
    // out of the place: you're on S, next to whatever is next to it
    fm.you = { x: 0, y: 0 };
    fm.on = -1;
    reveal(fm);
  }
  if (!fm.walked.size && !out) {
    // the first reading of this map: no steps to fill in
    return stepOne(fm, you);
  }
  // (passing over Q between two readings still counts: the meeting comes a step later)
  let atQ = false;
  for (const s of route(fm, fm.you, you)) atQ = stepOne(fm, s) || atQ;
  if (!fm.walked.size) stepOne(fm, you);
  return atQ;
}

/** The two looks of the open desert: dunes, and the green the Fremen's work brings (desert.ts desertView `green`). */
export type TrailPhase = "dunes" | "green";

/**
 * What you see on a path square (B and the "-" squares; Q has the meeting):
 * the plain desert view with one clue that someone passed this way.
 */
export const TRAIL_CLUES = {
  dunes: ["footprints", "cairn", "debris", "cloth"],
  green: ["footprints", "cairn", "dewtrap", "seedlings"],
} as const;
export type TrailClueKind = (typeof TRAIL_CLUES)[TrailPhase][number];

export interface TrailClue {
  phase: TrailPhase;
  kind: TrailClueKind;
  /** where on the path (0 = B) */
  index: number;
  /** for where and how it's drawn (the same each time you stand there) */
  seed: number;
}

/**
 * The clue on the square you're on, or null (not on the trail, or on Q).
 * `green`: the view there is the green desert's. Seeded by the place, the
 * quest and the square, so it's the same clue each time; the next square's
 * is never the same kind as this one.
 */
export function trailClue(fm: FootMap, green: boolean): TrailClue | null {
  const p = fm.path;
  if (!p || !fm.quest || fm.met) return null;
  // only on the trail: a square reached by cutting across is plain desert
  const i = fm.on;
  if (i < 0 || i >= p.squares.length - 1) return null;
  const phase: TrailPhase = green ? "green" : "dunes";
  const kinds = TRAIL_CLUES[phase];
  const pick = (j: number) => {
    const seed = (Math.imul(fm.place.n + 1, 0x27d4eb2d) ^ Math.imul(fm.quest!.k + 3, 0x165667b1) ^ Math.imul(j + 11, 0x9e3779b1)) >>> 0;
    return { seed, k: Math.floor(seeded(seed)() * kinds.length) };
  };
  // walk the path from B so neighbours differ (the same for every visit)
  let prev = -1;
  let at = pick(0);
  for (let j = 0; j <= i; j++) {
    at = pick(j);
    if (at.k === prev) at = { ...at, k: (at.k + 1 + (at.seed % (kinds.length - 1))) % kinds.length };
    prev = at.k;
  }
  return { phase, kind: kinds[at.k], index: i, seed: at.seed };
}

export type SquareKind = "S" | "X" | "B" | "-" | "Q" | "F" | "M" | "C" | "*" | "V";

/** A spot shows on the map: found, or sensed. */
export const spotShown = (c: SpotMark) => c.state.found || c.seen;
/** The spot you're standing on, when it shows (null: none). */
export const spotHere = (fm: FootMap): SpotMark | null => fm.spots.find((c) => fm.you.x === c.s.x && fm.you.y === c.s.y && spotShown(c)) ?? null;

/** What a square shows: S, a permanent spot, a path square you've seen, a square you've walked, or nothing yet. */
export function squareAt(fm: FootMap, s: Square): SquareKind | null {
  if (s.x === 0 && s.y === 0) return "S";
  if (fm.village && s.x === fm.village.s.x && s.y === fm.village.s.y) return "V";
  const spot = fm.spots.find((c) => spotShown(c) && s.x === c.s.x && s.y === c.s.y);
  if (spot) return SPOT_LETTER[spot.kind];
  const p = fm.path;
  if (p && !pathBecameSpot(fm)) {
    const i = p.squares.findIndex((q) => q.x === s.x && q.y === s.y);
    if (i >= 0 && fm.shown.has(i)) return i === 0 ? "B" : i === p.squares.length - 1 ? "Q" : "-";
  }
  return fm.walked.has(squareKey(s)) ? "X" : null;
}

/**
 * A quest done whose end is a permanent spot now: its path is over (the
 * squares walked show as walked), the spot stays on its own, met again
 * whenever it's ready, whatever the sietch's quests do.
 */
export function pathBecameSpot(fm: FootMap): boolean {
  const q = fm.met && fm.path ? fm.path.squares[fm.path.squares.length - 1] : null;
  return !!q && fm.spots.some((c) => c.s.x === q.x && c.s.y === q.y && spotShown(c));
}

/** Every square you know, for drawing. */
export function knownSquares(fm: FootMap): { s: Square; k: SquareKind }[] {
  const out: { s: Square; k: SquareKind }[] = [{ s: { x: 0, y: 0 }, k: "S" }];
  const done = new Set<string>(["0,0"]);
  const add = (s: Square) => {
    const key = squareKey(s);
    if (done.has(key)) return;
    done.add(key);
    const k = squareAt(fm, s);
    if (k) out.push({ s, k });
  };
  if (fm.village) add(fm.village.s);
  for (const c of fm.spots) if (spotShown(c)) add(c.s);
  if (!pathBecameSpot(fm)) fm.path?.squares.forEach((q, i) => fm.shown.has(i) && add(q));
  for (const key of fm.walked) {
    const [x, y] = key.split(",").map(Number);
    add({ x, y });
  }
  return out;
}

const days = (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`);

/** Each kind of spot as the map's line names it, ready and busy. */
export const SPOT_NAMES: Record<SpotKind, { name: string; ready: string; busy: string }> = {
  botanists: { name: "the botanists' camp", ready: "they'd trade now", busy: "more to trade" },
  reverendMothers: { name: "the Reverend Mothers' cave", ready: "they'd test Paul now", busy: "back" },
  spiceBlow: { name: "a spice blow's field", ready: "a harvester could renew it now", busy: "ready again" },
  cistern: { name: "the old cistern", ready: "it has water now", busy: "full again" },
};

/** What the map says of one spot ("" when there's nothing to say). */
function spotLine(fm: FootMap, c: SpotMark): string {
  const n = SPOT_NAMES[c.kind];
  const letter = SPOT_LETTER[c.kind];
  const later = c.state.next !== null ? days(c.state.next - fm.day) : "";
  const name = n.name[0].toUpperCase() + n.name.slice(1);
  if (fm.you.x === c.s.x && fm.you.y === c.s.y && spotShown(c)) return c.state.ready ? `${name} (${letter}).` : `${name} (${letter}): ${n.busy} ${later}.`;
  if (spotShown(c)) return c.state.ready ? `${letter}: ${n.name}, ${n.ready}.` : `${letter}: ${n.name}, ${n.busy} ${later}.`;
  return fm.place.n === c.homeN && c.kind === "botanists" ? `Fremen at ${c.home} speak of botanists camped in the dunes nearby.` : "";
}

/** What the map says of the permanent spots near ("" when none, or nothing to say). */
export function spotsHint(fm: FootMap): string {
  if (fm.waiting) return "";
  const here = spotHere(fm);
  if (here) return spotLine(fm, here);
  return fm.spots.map((c) => spotLine(fm, c)).filter(Boolean).join(" ");
}

/** What the map says of the village square ("" when there's none). */
export function villageHint(fm: FootMap): string {
  const v = fm.village;
  if (!v || fm.waiting) return "";
  const next = v.next ? `${v.next.name[0].toUpperCase()}${v.next.name.slice(1)} ${days(v.next.days)}.` : "";
  if (fm.you.x === v.s.x && fm.you.y === v.s.y) return v.kind ? `The village square (V): ${v.name} today.` : `The village square (V): a quiet day.${next ? ` ${next}` : ""}`;
  if (v.kind) return `V, south of ${fm.place.name}: the village square, ${v.name} today.`;
  return `V, south of ${fm.place.name}: the village square, a quiet day.${next ? ` ${next}` : ""}`;
}

/** The line under the map: what you know, and where to go (and the permanent spots). */
export function footHint(fm: FootMap, meetingsOn: boolean): string {
  const village = villageHint(fm);
  if (village) {
    const spots = spotsHint(fm);
    const near = fm.nearest ? ` The nearest sietch with a quest now: ${fm.nearest}.` : "";
    return `${village}${near}${spots ? ` ${spots}` : ""}`;
  }
  const main = questHint(fm, meetingsOn);
  const spots = spotsHint(fm);
  return spots ? `${main} ${spots}` : main;
}

/** "It won't wait: it's gone after today." ("" for a quest that waits, or one done) */
function hurry(fm: FootMap): string {
  if (fm.ends === null || fm.met) return "";
  const n = fm.ends - fm.day;
  return ` It won't wait: it's gone ${n <= 1 ? "after today" : `in ${n} days`}.`;
}

function questHint(fm: FootMap, meetingsOn: boolean): string {
  if (fm.waiting) return "No quests yet: the desert's meetings come once you have stillsuits.";
  if (fm.gone) return `${fm.place.name}'s quest didn't wait: it's gone. The next one comes ${days((fm.quest?.next ?? fm.day + 1) - fm.day)}.`;
  const p = fm.path;
  if (p) return questPathHint(fm, p) + hurry(fm);
  return noQuestHint(fm, meetingsOn);
}

function questPathHint(fm: FootMap, p: FootPath): string {
  {
    if (fm.met) return `You've done ${fm.place.name}'s quest: the next one comes ${days((fm.quest?.next ?? fm.day + 1) - fm.day)}.`;
    if (fm.lost) return "You cut across the path and lost the trail: go back to B and follow it from there, one square after the other.";
    const cut = "Don't cut across: the trail is lost until you're back at B.";
    if (fm.followed >= 0) {
      if (fm.shown.has(p.squares.length - 1)) return `The end of the path (Q) is in sight. ${cut}`;
      if (!fm.sense) return `Follow the path square after square: Paul can't sense it yet, so the next one shows only once you're on it. Try each way. ${cut}`;
      return `Follow the path: its next square shows when you're on the one before. ${cut}`;
    }
    if (fm.shown.has(0)) return "A quest: its path starts at B. Walk onto B and follow it, one square after the other.";
    if (!fm.sense) return `A quest is up here: its path starts (B) within ${fm.near} squares of ${fm.place.name}. Paul can't sense it yet: walk round until you're on it.`;
    return `A quest is up here: its path starts (B) within ${fm.near} squares of ${fm.place.name}. Paul senses B when he's next to it.`;
  }
}

function noQuestHint(fm: FootMap, meetingsOn: boolean): string {
  if (!meetingsOn) return "No meetings are on: tick them under Meetings for quests.";
  if (fm.quest) return "None of the meetings that are on can come now (tracks need a place to lead to, a patrol a Harkonnen troop to come from, the cistern green round the sietch, the trader a wind-trap with room, the crashed trader Paul riding worms, the Reverend Mothers Paul's powers).";
  const near = fm.nearest ? ` The nearest with a quest now: ${fm.nearest}.` : "";
  return `${fm.place.name} has no quests: only some sietches do.${near}`;
}

/** The way back to S from where you are: "3 west, 2 north". */
export function wayBack(fm: FootMap): string {
  const { x, y } = fm.you;
  if (!x && !y) return "here";
  const parts: string[] = [];
  if (y) parts.push(`${Math.abs(y)} ${y > 0 ? "north" : "south"}`);
  if (x) parts.push(`${Math.abs(x)} ${x > 0 ? "west" : "east"}`);
  return parts.join(", ");
}

/** The sietches on your map with a quest up now (not done), nearest to where you are first. */
export function questsUp(mem: GameMemory, rules: QuestRules, done: QuestsDone = NOTHING_DONE, map?: WorldMap): { place: LocationRec; cells: number | null; ends: number | null }[] {
  if (!hasStillsuits(mem)) return [];
  const day = gameDay(mem);
  const now = gameTime(mem);
  const lon = mem.u16(4);
  const lat = s8(mem.u16(6));
  const inside = (mem.u16(6) & 0xff) === 0x80;
  const out: { place: LocationRec; cells: number | null; ends: number | null }[] = [];
  for (const l of locations(mem)) {
    if (l.status & 0x80) continue;
    const q = questTime(l, day, rules);
    if (!q || done.hasBy(questKey(l, q), now) || (q.ends != null && day >= q.ends)) continue;
    out.push({ place: l, cells: map && !inside ? cellsTo(mem, map, l, lon, lat) : null, ends: q.ends ?? null });
  }
  if (out.every((o) => o.cells !== null)) out.sort((a, b) => a.cells! - b.cells!);
  return out;
}

const questKey = (l: { n: number }, q: QuestTime) => `${l.n}:${q.k}`;

/** Is the quest "place:k" done by `time` on the game's clock (DS:2)? */
export interface QuestsDone {
  hasBy(key: string, time: number): boolean;
}

/** No quest done. */
export const NOTHING_DONE: QuestsDone = { hasBy: () => false };

/** Where the quests you've done are kept between visits (the browser's storage, in the UI). */
export interface QuestStore {
  load(): [string, number][];
  save(entries: [string, number][]): void;
}

/** How many done quests are remembered (the latest). */
export const MAX_QUESTS_DONE = 1000;

/**
 * The quests you've been to the end of: "place:k" → the time on the game's
 * clock (DS:2, an hour a tick) you did it. A quest counts as done from that
 * hour on, so a save from before it, even earlier the same day, brings it
 * back. The schedules built on it (spots busy for days, follow-ups due on a
 * day) read the day of a stamp (`dayOf`). Kept in `store` when there is one.
 */
export class QuestLog implements QuestsDone {
  private times = new Map<string, number>();
  constructor(private store?: QuestStore) {
    try {
      for (const [k, t] of store?.load() ?? []) if (typeof k === "string" && Number.isFinite(t)) this.times.set(k, t);
    } catch {
      /* nothing kept */
    }
  }
  /** Done by `time` (DS:2)? */
  hasBy(key: string, time: number): boolean {
    const t = this.times.get(key);
    return t !== undefined && t <= time;
  }
  /** The time `key` was done (undefined: not done). */
  timeOf(key: string): number | undefined {
    return this.times.get(key);
  }
  /** The day `key` was done (undefined: not done). */
  dayOf(key: string): number | undefined {
    const t = this.times.get(key);
    return t === undefined ? undefined : dayOfTime(t);
  }
  /** Read the store again (another window wrote to it). */
  reload(): void {
    try {
      const got = this.store?.load();
      if (!got) return;
      this.times.clear();
      for (const [k, t] of got) if (typeof k === "string" && Number.isFinite(t)) this.times.set(k, t);
    } catch {
      /* keep what we have */
    }
  }
  /** Every key kept. */
  keys(): string[] {
    return [...this.times.keys()];
  }
  /** Done at `time` (DS:2); an earlier stamp stays. */
  addAt(key: string, time: number): void {
    const t = this.times.get(key);
    if (t !== undefined && t <= time) return;
    this.times.delete(key);
    this.times.set(key, time);
    while (this.times.size > MAX_QUESTS_DONE) this.times.delete(this.times.keys().next().value!);
    this.store?.save([...this.times]);
  }
  get size(): number {
    return this.times.size;
  }
  clear(): void {
    if (!this.times.size) return;
    this.times.clear();
    this.store?.save([]);
  }
}

/** What's been done at a spot by `time` (DS:2): found, the uses before it (an older save brings fewer back); busy by days. */
export function spotState(done: QuestLog, key: string, time: number, every: number): SpotState {
  const day = dayOfTime(time);
  let trades = 0;
  while (trades < 999 && done.hasBy(`${key}:trade:${trades + 1}`, time)) trades++;
  const last = trades ? done.dayOf(`${key}:trade:${trades}`)! : null;
  return {
    found: trades > 0 || done.hasBy(`${key}:found`, time) || done.hasBy(key, time),
    trades,
    stage: Math.min(CAMP_STAGE_COUNT, trades + 1),
    ready: last === null || day >= last + every,
    next: last === null ? null : last + every,
  };
}

/** How far from S a spot can be and still be on its map, in steps. */
export const SPOT_REACH = 64;

/**
 * The maps you've drawn, per place and day, and the quests you've done
 * (kept in `store`, else only while the page is open). `at` gives the map
 * for where you are now (a new one when you've walked out of another place
 * or a day has passed), or null when you're not on foot or don't know where
 * you came from.
 */
export class FootMaps<K extends string = string> {
  private maps = new Map<string, FootMap<K>>();
  /** the game's clock at the last `at` (what's done now is stamped with it) */
  private now = 0;
  /** the quests you've been to the end of */
  readonly done: QuestLog;
  /** `store`: where the log is kept, or the log itself (one shared by the Game and Play tabs). */
  constructor(store?: QuestStore | QuestLog) {
    this.done = store instanceof QuestLog ? store : new QuestLog(store);
  }
  /**
   * `kinds` are the meetings a quest can lead to now (none: no path); its
   * path is laid again when they change. `map` finds the nearest sietch
   * with a quest when this place has none. No quests before the stillsuits;
   * what shows of a path follows Paul's powers and the Water of Life (all
   * read from `mem` each time).
   */
  at(
    mem: GameMemory,
    kinds: readonly K[],
    rules: QuestRules,
    map?: WorldMap,
    /** the permanent spots (encounters.ts spotsNow): those near this place go on its map */
    spots: readonly Spot[] | Spot | null = [],
    /** the follow-ups' meetings that are on (a follow-up of another kind waits) */
    follows: readonly K[] = [],
  ): FootMap<K> | null {
    const l = onFoot(mem) ? leftPlace(mem) : null;
    if (!l) return null;
    const now = gameTime(mem);
    // the clock went back: a save was loaded, so the maps drawn since don't hold (the log says what's done by then)
    if (now < this.now) this.maps.clear();
    this.now = now;
    const day = gameDay(mem);
    const suits = hasStillsuits(mem);
    const sense = telepathy(mem);
    const far = drankWaterOfLife(mem);
    const key = `${l.n}:${day}:${suits ? 1 : 0}`;
    const k = kinds.join(",");
    const lon0 = mem.u16(l.ds + 2);
    const lat0 = s8(mem.u16(l.ds + 4));
    // the spots near this place (their states read again each time: a use changes them)
    const all = !spots ? [] : Array.isArray(spots) ? (spots as readonly Spot[]) : [spots as Spot];
    const near: { spot: Spot; s: Square }[] = [];
    if (suits)
      for (const c of all) {
        const rel = { x: s16(c.lon - lon0), y: c.latF - lat0 * 256 };
        if ((rel.x || rel.y) && Math.abs(rel.x) <= SPOT_REACH && Math.abs(rel.y) <= SPOT_REACH) near.push({ spot: c, s: rel });
      }
    const avoid = near.map((c) => c.s);
    let fm = this.maps.get(key);
    if (!fm) {
      const q = suits ? questTime(l, day, rules) : null;
      const done = !!q && this.done.hasBy(questKey(l, q), now);
      // a follow-up due here takes the quest over (and waits); else a quest that doesn't wait may be gone
      const follow = q && !done ? this.followAt(l.n, day, follows) : null;
      const gone = !!q && !done && !follow && q.ends != null && day >= q.ends;
      fm = newFootMap(l, lon0, lat0, day, q && !gone ? layPath(l.n, q.k, follow ? [follow.kind as K] : kinds, rules, avoid) : null, q, sense, far);
      fm.waiting = !suits;
      fm.near = rules.near;
      fm.kinds = k;
      fm.met = done;
      fm.follow = follow;
      fm.gone = gone;
      fm.ends = follow ? null : (q?.ends ?? null);
      if (!q) fm.nearest = questsUp(mem, rules, this.done, map).find((o) => o.place.n !== l.n)?.place.name ?? null;
      this.maps.set(key, fm);
      if (this.maps.size > 64) this.maps.delete(this.maps.keys().next().value!);
    } else if (fm.kinds !== k && fm.quest && !fm.met) {
      // the same squares (the meeting is picked apart): what you know of them stays, unless there was no path
      // (not once you've been to Q: its square may be a spot now, which a path laid again would go round)
      const had = !!fm.path;
      fm.path = fm.gone ? null : layPath(l.n, fm.quest.k, fm.follow ? [fm.follow.kind as K] : kinds, rules, avoid);
      fm.kinds = k;
      fm.sense = sense;
      fm.far = far;
      if (!had || !fm.path) {
        fm.shown = new Set();
        fm.followed = -1;
        fm.on = -1;
        fm.lost = false;
      }
      reveal(fm);
    } else if (fm.sense !== sense || fm.far !== far) {
      fm.sense = sense;
      fm.far = far;
      reveal(fm);
    }
    // done since this map was drawn (a later save loaded again after an earlier one): met
    if (!fm.met && fm.quest && this.done.hasBy(questKey(l, fm.quest), now)) fm.met = true;
    if (fm.met && fm.quest) this.done.addAt(questKey(l, fm.quest), now);
    if (fm.met && fm.follow) this.done.addAt(`${fm.follow.key}|met`, now);
    const before = fm.spots;
    fm.spots = near.map(({ spot, s }) => ({ ...spot, s, state: spotState(this.done, spot.key, now, spot.every), seen: !!before.find((c) => c.key === spot.key)?.seen || far }));
    if (fm.atSpot) fm.atSpot = fm.spots.find((c) => c.key === fm.atSpot!.key) ?? null;
    if (near.length && !fm.walked.size) reveal(fm);
    return fm;
  }
  /**
   * A meeting that comes back: due `f.days` from today at the place of
   * this map, it takes over the first quest there that isn't done from then
   * on (kept in the quest log: an older save doesn't have it yet).
   */
  followUp(fm: FootMap, f: FollowUp): void {
    this.done.addAt(`follow|${fm.place.n}|${f.kind}|${fm.day}|${f.data}`, dayStart(fm.day + Math.max(0, f.days)));
  }
  /** The earliest follow-up due at a place by `day` and not met yet, of the kinds that are on. */
  private followAt(place: number, day: number, allowed: readonly string[]): FollowMark | null {
    let best: FollowMark | null = null;
    let bestDay = Infinity;
    for (const key of this.done.keys()) {
      const part = key.split("|");
      if (part[0] !== "follow" || part[1] !== String(place) || part.length < 5 || key.endsWith("|met")) continue;
      const due = this.done.dayOf(key)!;
      if (due > day || this.done.hasBy(`${key}|met`, this.now) || !allowed.includes(part[2]) || due >= bestDay) continue;
      best = { key, kind: part[2], data: part.slice(4).join("|") };
      bestDay = due;
    }
    return best;
  }
  /** You've come to a spot (a pinned camp): it's found from today on. */
  spotArrived(fm: FootMap, c: SpotMark | null = fm.atSpot): void {
    if (!c || c.state.found) return;
    this.done.addAt(`${c.key}:found`, this.now);
    c.state = spotState(this.done, c.key, this.now, c.every);
  }
  /**
   * The quest's end (Q) becomes a permanent spot of `kind` today, found
   * from `home` (the place of this map), unless it's one already. It goes
   * on this map at once.
   */
  spotFound(fm: FootMap, kind: SpotKind, every: number): SpotMark | null {
    const q = fm.path?.squares[fm.path.squares.length - 1];
    if (!q) return null;
    const lon = (fm.lon + q.x) & 0xffff;
    const latF = fm.lat * 256 + q.y;
    const key = spotKey(kind, fm.place.n, fm.place.region, lon, latF);
    const had = fm.spots.find((c) => c.key === key);
    if (had) return had;
    this.done.addAt(key, this.now);
    const c: SpotMark = { key, kind, home: fm.place.name, homeN: fm.place.n, region: fm.place.region, lon, latF, every, s: { ...q }, state: spotState(this.done, key, this.now, every), seen: true };
    fm.spots.push(c);
    if (fm.you.x === q.x && fm.you.y === q.y) fm.atSpot = c;
    return c;
  }
  /** A use of a spot today (a trade at the camp: it grows): busy for its `every` days. */
  spotUsed(fm: FootMap, key: string): void {
    const c = fm.spots.find((x) => x.key === key);
    if (!c) return;
    this.done.addAt(`${c.key}:found`, this.now);
    this.done.addAt(`${c.key}:trade:${c.state.trades + 1}`, this.now);
    c.state = spotState(this.done, c.key, this.now, c.every);
  }
  /** Forget the maps and the quests done. */
  clear(): void {
    this.maps.clear();
    this.done.clear();
  }
}
