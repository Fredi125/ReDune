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
 * `hasStillsuits`). What the map shows of them depends on Paul's powers
 * (`telepathy`: he can reach sietches with his mind): before, only the
 * squares you stand on, so B is found by walking round the place and the
 * path by trying each way; from then on, B as soon as you're out and the
 * path's squares when you're next to them.
 *
 * Quests: some sietches have them (`quests.sietches` of them, the same ones
 * all game), and each of those gets a new one every few days (`every`, its
 * own pace). A quest stays until you've been to its Q; the next one comes
 * when its time is up. Its path starts at most `near` squares from the
 * sietch, in any direction, and runs `length` steps away from it, never
 * back (seeded by the sietch and the quest's number, so it's the same each
 * time you walk out). What you've walked is kept per place and day, and the
 * quests you've done, until the page closes.
 */
import { cellsTo, hasStillsuits, onFoot, telepathy } from "./desert";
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
}
export const DEFAULT_QUESTS: QuestRules = { sietches: 0.5, every: [2, 4], near: 4, length: [6, 12] };
export const MAX_PATH_LENGTH = 40;
export const MAX_NEAR = 12;
export const MAX_EVERY = 60;

/** Only sietches have quests (appearance below 0x20: SIET.SAL rooms). */
export const isSietch = (l: { kind: number }) => l.kind < 0x20;

/** Which of a sietch's quests is up on a day: its number, and the day the next one comes. */
export interface QuestTime {
  k: number;
  next: number;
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
  return { k, next: (k + 1) * period - phase };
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
 * of `kinds`, picked apart so the squares don't depend on which are on.
 */
export function layPath<K extends string>(place: number, k: number, kinds: readonly K[], rules: QuestRules): FootPath<K> | null {
  if (!kinds.length) return null;
  const seed = Math.imul(place + 1, 0x9e3779b1) ^ Math.imul(k + 7, 0x85ebca6b);
  const rnd = seeded(seed);
  const kind = kinds[Math.floor(seeded(seed ^ 0x6a09e667)() * kinds.length)];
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
  /** the path's squares you've seen (by index): with `sense`, B from the start and those you've been next to; else those you've stood on */
  shown: Set<number>;
  /** Paul senses what's near (his powers): the squares next to you show */
  sense: boolean;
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
}

export function newFootMap<K extends string>(
  place: LocationRec,
  lon: number,
  lat: number,
  day: number,
  path: FootPath<K> | null,
  quest: QuestTime | null = path ? { k: 0, next: day + 1 } : null,
  sense = true,
): FootMap<K> {
  return { place, lon, lat, day, walked: new Set(), quest, path, shown: new Set(path && sense ? [0] : []), sense, waiting: false, near: DEFAULT_QUESTS.near, met: false, you: { x: 0, y: 0 }, kinds: "", nearest: null };
}

/** The path's squares on a square show, and with Paul's powers those next to it. */
function showAround<K extends string>(fm: FootMap<K>, at: Square): void {
  const reach = fm.sense ? 1 : 0;
  fm.path?.squares.forEach((q, i) => {
    if (Math.abs(q.x - at.x) + Math.abs(q.y - at.y) <= reach) fm.shown.add(i);
  });
}

/** What shows of the path again from scratch: B (with the powers), and around every square you've walked. */
function reshow<K extends string>(fm: FootMap<K>): void {
  fm.shown = new Set(fm.path && fm.sense ? [0] : []);
  for (const key of fm.walked) {
    const [x, y] = key.split(",").map(Number);
    showAround(fm, { x, y });
  }
}

/** The game day of DS:2 (as the save editor shows it). */
export const gameDay = (mem: GameMemory) => (mem.u16(2) + 3) >> 4;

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
 * After a reading of where you are: the square you're on is walked, and the
 * path's squares on and next to it show. True when you've just come to Q.
 */
export function footStepTo<K extends string>(fm: FootMap<K>, dx: number, bx: number): boolean {
  const you = stepSquare(dx, bx, fm.lon, fm.lat);
  const moved = you.x !== fm.you.x || you.y !== fm.you.y || !fm.walked.size;
  fm.you = you;
  fm.walked.add(squareKey(you));
  const p = fm.path;
  if (!p || !moved) return false;
  showAround(fm, you);
  const q = p.squares[p.squares.length - 1];
  return q.x === you.x && q.y === you.y && !fm.met;
}

export type SquareKind = "S" | "X" | "B" | "-" | "Q";

/** What a square shows: S, a path square you've seen, a square you've walked, or nothing yet. */
export function squareAt(fm: FootMap, s: Square): SquareKind | null {
  if (s.x === 0 && s.y === 0) return "S";
  const p = fm.path;
  if (p) {
    const i = p.squares.findIndex((q) => q.x === s.x && q.y === s.y);
    if (i >= 0 && fm.shown.has(i)) return i === 0 ? "B" : i === p.squares.length - 1 ? "Q" : "-";
  }
  return fm.walked.has(squareKey(s)) ? "X" : null;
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
  fm.path?.squares.forEach((q, i) => fm.shown.has(i) && add(q));
  for (const key of fm.walked) {
    const [x, y] = key.split(",").map(Number);
    add({ x, y });
  }
  return out;
}

const days = (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`);

/** The line under the map: what you know, and where to go. */
export function footHint(fm: FootMap, meetingsOn: boolean): string {
  if (fm.waiting) return "No quests yet: the desert's meetings come once you have stillsuits.";
  const p = fm.path;
  if (p) {
    if (fm.met) return `You've done ${fm.place.name}'s quest: the next one comes ${days((fm.quest?.next ?? fm.day + 1) - fm.day)}.`;
    if (fm.shown.has(p.squares.length - 1)) return "The end of the path (Q) is in sight.";
    if (!fm.sense) {
      if (fm.shown.size) return "Follow the path: Paul can't sense it yet, so each square shows only once you're on it. Try each way.";
      return `A quest is up here: its path starts (B) within ${fm.near} squares of ${fm.place.name}. Paul can't sense it yet: walk round until you find it.`;
    }
    if (fm.shown.size > 1) return "Follow the path: its squares show as you come next to them.";
    return "A quest: its path starts at B. Walk onto B and follow it.";
  }
  if (!meetingsOn) return "No meetings are on: tick them under Meetings for quests.";
  if (fm.quest) return "None of the meetings that are on can come now (tracks need a place to lead to, a patrol troops of yours).";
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
export function questsUp(mem: GameMemory, rules: QuestRules, done: QuestsDone = new Set<string>(), map?: WorldMap): { place: LocationRec; cells: number | null }[] {
  if (!hasStillsuits(mem)) return [];
  const day = gameDay(mem);
  const lon = mem.u16(4);
  const lat = s8(mem.u16(6));
  const inside = (mem.u16(6) & 0xff) === 0x80;
  const out: { place: LocationRec; cells: number | null }[] = [];
  for (const l of locations(mem)) {
    if (l.status & 0x80) continue;
    const q = questTime(l, day, rules);
    if (!q || done.has(questKey(l, q), day)) continue;
    out.push({ place: l, cells: map && !inside ? cellsTo(mem, map, l, lon, lat) : null });
  }
  if (out.every((o) => o.cells !== null)) out.sort((a, b) => a.cells! - b.cells!);
  return out;
}

const questKey = (l: { n: number }, q: QuestTime) => `${l.n}:${q.k}`;

/** Is the quest "place:k" done on game day `day`? */
export interface QuestsDone {
  has(key: string, day: number): boolean;
}

/** Where the quests you've done are kept between visits (the browser's storage, in the UI). */
export interface QuestStore {
  load(): [string, number][];
  save(entries: [string, number][]): void;
}

/** How many done quests are remembered (the latest). */
export const MAX_QUESTS_DONE = 1000;

/**
 * The quests you've been to the end of: "place:k" → the game day you did
 * it. A quest counts as done from that day on, so a save from before it
 * brings it back. Kept in `store` when there is one.
 */
export class QuestLog implements QuestsDone {
  private days = new Map<string, number>();
  constructor(private store?: QuestStore) {
    try {
      for (const [k, d] of store?.load() ?? []) if (typeof k === "string" && Number.isFinite(d)) this.days.set(k, d);
    } catch {
      /* nothing kept */
    }
  }
  has(key: string, day: number): boolean {
    const d = this.days.get(key);
    return d !== undefined && d <= day;
  }
  add(key: string, day: number): void {
    const d = this.days.get(key);
    if (d !== undefined && d <= day) return;
    this.days.delete(key);
    this.days.set(key, day);
    while (this.days.size > MAX_QUESTS_DONE) this.days.delete(this.days.keys().next().value!);
    this.store?.save([...this.days]);
  }
  get size(): number {
    return this.days.size;
  }
  clear(): void {
    if (!this.days.size) return;
    this.days.clear();
    this.store?.save([]);
  }
}

/**
 * The maps you've drawn, per place and day, and the quests you've done
 * (kept in `store`, else only while the page is open). `at` gives the map
 * for where you are now (a new one when you've walked out of another place
 * or a day has passed), or null when you're not on foot or don't know where
 * you came from.
 */
export class FootMaps<K extends string = string> {
  private maps = new Map<string, FootMap<K>>();
  /** the quests you've been to the end of */
  readonly done: QuestLog;
  constructor(store?: QuestStore) {
    this.done = new QuestLog(store);
  }
  /**
   * `kinds` are the meetings a quest can lead to now (none: no path); its
   * path is laid again when they change. `map` finds the nearest sietch
   * with a quest when this place has none. No quests before the stillsuits;
   * what shows of a path follows Paul's powers (both read from `mem` each time).
   */
  at(mem: GameMemory, kinds: readonly K[], rules: QuestRules, map?: WorldMap): FootMap<K> | null {
    const l = onFoot(mem) ? leftPlace(mem) : null;
    if (!l) return null;
    const day = gameDay(mem);
    const suits = hasStillsuits(mem);
    const sense = telepathy(mem);
    const key = `${l.n}:${day}:${suits ? 1 : 0}`;
    const k = kinds.join(",");
    let fm = this.maps.get(key);
    if (!fm) {
      const q = suits ? questTime(l, day, rules) : null;
      fm = newFootMap(l, mem.u16(l.ds + 2), s8(mem.u16(l.ds + 4)), day, q ? layPath(l.n, q.k, kinds, rules) : null, q, sense);
      fm.waiting = !suits;
      fm.near = rules.near;
      fm.kinds = k;
      fm.met = !!q && this.done.has(questKey(l, q), day);
      if (!q) fm.nearest = questsUp(mem, rules, this.done, map).find((o) => o.place.n !== l.n)?.place.name ?? null;
      this.maps.set(key, fm);
      if (this.maps.size > 64) this.maps.delete(this.maps.keys().next().value!);
    } else if (fm.kinds !== k && fm.quest) {
      fm.path = layPath(l.n, fm.quest.k, kinds, rules);
      fm.kinds = k;
      fm.sense = sense;
      reshow(fm);
    } else if (fm.sense !== sense) {
      fm.sense = sense;
      reshow(fm);
    }
    if (fm.met && fm.quest) this.done.add(questKey(l, fm.quest), day);
    return fm;
  }
  /** Forget the maps and the quests done. */
  clear(): void {
    this.maps.clear();
    this.done.clear();
  }
}
