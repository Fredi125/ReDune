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
 *     X--XXXX     B  where a path starts, next to S (shown once you're out)
 *     X----QX     -  the path (its squares show when you're next to them)
 *                 Q  a meeting at the path's end (WORLD/EVENTS.JSON)
 *
 * A place you step out of has a path on a given day with the chance in the
 * profile's `paths` rules, the same one for the whole day (seeded by the
 * place and the day), so going back in and out doesn't change it. The path
 * starts on one of the four squares next to S and goes away from it, never
 * back. What you've walked is kept per place and day until the page closes.
 */
import { onFoot } from "./desert";
import type { GameMemory } from "./memory";
import { location, type LocationRec } from "./world";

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

export interface PathRules {
  /** the chance a place has a path on a given day, 0..1 */
  chance: number;
  /** its length in steps, B to Q: from, to */
  length: [number, number];
}
export const DEFAULT_PATHS: PathRules = { chance: 0.75, length: [6, 12] };
export const MAX_PATH_LENGTH = 40;

/** A path: its squares from B (next to S) to Q, and the meeting at Q. */
export interface FootPath<K extends string = string> {
  kind: K;
  squares: Square[];
}

/**
 * Lay a path from a place on a day, if it has one: B on a side of S, then
 * forward, or sideways (never straight back the way it just went), so it
 * never crosses itself or comes back to S.
 */
export function layPath<K extends string>(place: number, day: number, kinds: readonly K[], rules: PathRules): FootPath<K> | null {
  if (!kinds.length) return null;
  const rnd = seeded(Math.imul(place + 1, 0x9e3779b1) ^ Math.imul(day + 7, 0x85ebca6b));
  if (rnd() >= rules.chance) return null;
  const kind = kinds[Math.floor(rnd() * kinds.length)];
  const [lo, hi] = rules.length;
  const len = Math.max(1, lo + Math.floor(rnd() * (hi - lo + 1)));
  const fwd = Math.floor(rnd() * 4);
  const left = (fwd + 3) & 3;
  const right = (fwd + 1) & 3;
  let at = { ...SQUARE_DIRS[fwd] };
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
  path: FootPath<K> | null;
  /** the path's squares you've seen (by index): B from the start, then those you've been next to */
  shown: Set<number>;
  /** the meeting at Q is over (or under way) */
  met: boolean;
  /** where you are now */
  you: Square;
  /** the meetings the path was laid for (FootMaps.at lays it again when they change and it found none) */
  kinds: string;
}

export function newFootMap<K extends string>(place: LocationRec, lon: number, lat: number, day: number, path: FootPath<K> | null): FootMap<K> {
  return { place, lon, lat, day, walked: new Set(), path, shown: new Set(path ? [0] : []), met: false, you: { x: 0, y: 0 }, kinds: "" };
}

/** The path's squares on or next to a square show. */
function showAround<K extends string>(fm: FootMap<K>, at: Square): void {
  fm.path?.squares.forEach((q, i) => {
    if (Math.abs(q.x - at.x) + Math.abs(q.y - at.y) <= 1) fm.shown.add(i);
  });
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

/** The line under the map: what you know, and where to go. */
export function footHint(fm: FootMap, meetingsOn: boolean): string {
  const p = fm.path;
  if (p) {
    if (fm.met) return "You've been to the end of this path (Q).";
    if (fm.shown.has(p.squares.length - 1)) return "The end of the path (Q) is in sight.";
    if (fm.shown.size > 1) return "Follow the path: its squares show as you come next to them.";
    return "A path starts at B: walk onto it and follow it.";
  }
  if (!meetingsOn) return "No meetings are on: tick them under Meetings to find paths.";
  return `No path leads from ${fm.place.name} today.`;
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

/**
 * The maps you've drawn, per place and day (not saved). `at` gives the one
 * for where you are now (a new one when you've walked out of another place
 * or a day has passed), or null when you're not on foot or don't know where
 * you came from.
 */
export class FootMaps<K extends string = string> {
  private maps = new Map<string, FootMap<K>>();
  /**
   * `kinds` are the meetings a path can lead to now; `lay` lays the path
   * for them (layPath). A map that found no path is laid again when they
   * change (you ticked a meeting while out there).
   */
  at(mem: GameMemory, kinds: readonly K[], lay: (place: LocationRec, day: number, kinds: readonly K[]) => FootPath<K> | null): FootMap<K> | null {
    const l = onFoot(mem) ? leftPlace(mem) : null;
    if (!l) return null;
    const day = gameDay(mem);
    const key = `${l.n}:${day}`;
    const k = kinds.join(",");
    let fm = this.maps.get(key);
    if (!fm) {
      fm = newFootMap(l, mem.u16(l.ds + 2), s8(mem.u16(l.ds + 4)), day, lay(l, day, kinds));
      fm.kinds = k;
      this.maps.set(key, fm);
      if (this.maps.size > 64) this.maps.delete(this.maps.keys().next().value!);
    } else if (!fm.path && fm.kinds !== k) {
      fm.path = lay(l, day, kinds);
      fm.kinds = k;
      // B, and what you've already been next to
      fm.shown = new Set(fm.path ? [0] : []);
      for (const key of fm.walked) {
        const [x, y] = key.split(",").map(Number);
        showAround(fm, { x, y });
      }
    }
    return fm;
  }
  clear(): void {
    this.maps.clear();
  }
}
