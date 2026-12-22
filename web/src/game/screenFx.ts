/**
 * The game's screen effects (DNCDPRG `transition` @0xC108 → DN386 entry 27,
 * table @0x2468), for the Play tab: a step of an effect says, for every
 * pixel of the 320×200 screen, which pixel of the picture before or of the
 * picture after it shows. So the same effect runs over the game's pixels
 * and over HD pictures (`paintFx`).
 *
 * Each one is a port of the driver's routine; the maps are checked against
 * the real driver, run in an x86 emulator (test/screenPlay.test.ts keeps their
 * checksums). Times are ticks of the game's clock (200.299 Hz).
 */
import { FLIP_STEPS, flipStepRows } from "./hdTransitions";

export const FX_W = 320;
export const FX_H = 200;
export const FX_N = FX_W * FX_H;
/** the rows of the room; the panel is under them */
export const ROOM_ROWS_FX = 152;

/** In a map: a pixel of the picture before is its place, one of the picture after `AFTER` + its place. */
export const AFTER = FX_N;
/** …the back of a page being turned: `FOLD` + either of them (its paper a little lighter) */
export const FOLD = 2 * FX_N;
export const BLACK = -1;
/** colour 7, the band ahead of the globe */
export const BAND = -2;
/** what's really there, as it is now */
export const LIVE = -3;

export type FxName =
  | "room" // 0x10: a dissolve through black, the room's rows
  | "screen" // 0x34: the same over the whole screen
  | "map" // 0x02: blocks from the middle outwards
  | "globe" // 0x00: the picture slides up, the next one is under it
  | "flip" // 0x04: Paul's mirror
  | "page" // 0x0E: a page of the book turned
  | "pageBack" // …and back
  | "collapse" // 0x3C: pixel by pixel, slowly
  | "message" // 0x08: pixel by pixel
  | "pulse" // 0x28: Paul's visions, the first pulse
  | "pulseMore" // 0x26: the second
  | "vision"; // 0x06: into the vision and back

/** One effect running: `next()` makes the map of its next step. */
export interface FxRun {
  /** how long this step stays, in ticks (0: it's over, the map is the picture after) */
  readonly wait: number;
  readonly map: Int32Array;
  next(): boolean;
}

/** @0x2EC8: the order a dissolve takes the pixels of every 4×4 square in (y·320 + x). */
export const DISSOLVE_ORDER = [321, 960, 643, 2, 320, 962, 0, 641, 3, 961, 322, 963, 642, 1, 323, 640] as const;
/** @0x2EA8 / @0x2F00: which pixel of a 2×2 / 8×8 square a mosaic's block shows, pass after pass. */
const MOSAIC_2 = [0, 0x141, 1, 0x140];
const MOSAIC_8 = [0x3c3, 0x640, 0x505, 0x284, 0x3c0, 0x644, 0x280, 0x503, 0x285, 0x643, 0x3c4, 0x645, 0x504, 0x283, 0x3c5, 0x502];
/** @0x2F7D: a mosaic stage lasts 36 ticks; ours changes its pixels every 3. */
const MOSAIC_TICKS = 36;
const MOSAIC_PASS = 3;
/** @0x2431, as the dissolves and the page wait */
const STEP_TICKS = 3;
/** @0x23FC: …and as the globe and the mirror do */
const SLIDE_TICKS = 6;

const start = (): Int32Array => Int32Array.from({ length: FX_N }, (_, i) => i);
const done = (map: Int32Array) => {
  for (let i = 0; i < FX_N; i++) map[i] = AFTER + i;
};

/** An effect from a generator of the ticks each step stays. */
function running(map: Int32Array, steps: Generator<number>): FxRun {
  let wait = 0;
  let over = false;
  return {
    get wait() {
      return wait;
    },
    map,
    next() {
      if (over) return false;
      const s = steps.next();
      if (s.done) {
        over = true;
        wait = 0;
        done(map);
        return false;
      }
      wait = s.value;
      return true;
    },
  };
}

/** @0x2CB1 / @0x2CB4: 16 passes to colour 0, 16 passes to the next picture. */
function* dissolve(map: Int32Array, rows: number): Generator<number> {
  for (let i = rows * FX_W; i < FX_N; i++) map[i] = rows < FX_H ? LIVE : i;
  for (let pass = 0; pass < 32; pass++) {
    const at = DISSOLVE_ORDER[pass & 15];
    for (let o = at; o < rows * FX_W; o += 4 * FX_W) {
      const row = o - (o % FX_W);
      for (let x = o % FX_W; x < FX_W; x += 4) map[row + x] = pass < 16 ? BLACK : AFTER + row + x;
    }
    yield STEP_TICKS;
  }
}

/** @0x294A: 8×4 blocks in a square spiral from the middle, a side of it a tick. */
function* blocks(map: Int32Array): Generator<number> {
  let di = 0x4a * FX_W + 0x9c;
  const run = (n: number, add: number) => {
    for (; n > 0; n--) {
      for (let r = 0; r < 4; r++, di += FX_W) for (let x = 0; x < 8; x++) if (di + x >= 0 && di + x < FX_N) map[di + x] = AFTER + di + x;
      di += add;
    }
  };
  run(1, -0x4f8);
  yield 1;
  run(2, 0);
  yield 1;
  for (let n = 2; n < 0x26; ) {
    di -= 0x508;
    run(n, -0x508);
    yield 1;
    di -= 0x4f8;
    run(n, -0xa00);
    yield 1;
    di += 0x508;
    n++;
    run(n, -0x4f8);
    yield 1;
    di += 0x4f8;
    run(n, 0);
    yield 1;
    n++;
  }
}

/** @0x2BE6: the picture before moves up 8 rows a step, a band of colour 7 behind it, the next one under it. */
function* slide(map: Int32Array, rows: number): Generator<number> {
  const end = rows * FX_W;
  for (let i = end; i < FX_N; i++) map[i] = LIVE;
  for (let si = 0xa00; si <= end; si += 0xa00) {
    let di = 0;
    for (let i = si; i < end; i++) map[di++] = i;
    for (let k = 0; k < 0xa00 && di < FX_N; k++, di++) if (di < end) map[di] = BAND;
    if (di < end) for (let k = 0; k < 0xa00; k++, di++) if (di < end) map[di] = AFTER + di;
    yield SLIDE_TICKS;
  }
}

/** @0x3025: squeezed to its middle in 8 steps, the next one opened in 8. */
function* flip(map: Int32Array): Generator<number> {
  for (let i = ROOM_ROWS_FX * FX_W; i < FX_N; i++) map[i] = LIVE;
  for (let s = 0; s < FLIP_STEPS * 2; s++) {
    const closing = s < FLIP_STEPS;
    const from = flipStepRows(closing ? s : FLIP_STEPS * 2 - 1 - s);
    for (let y = 0; y < ROOM_ROWS_FX; y++) for (let x = 0, r = from[y]; x < FX_W; x++) map[y * FX_W + x] = r < 0 ? BLACK : (closing ? 0 : AFTER) + r * FX_W + x;
    yield SLIDE_TICKS;
  }
}

/** @0x28F2 / @0x28F7: pixels in the order of a shift register, `n` turns of it a tick. */
function* fizzle(map: Int32Array, n: number): Generator<number> {
  const end = ROOM_ROWS_FX * FX_W;
  for (let i = end; i < FX_N; i++) map[i] = LIVE;
  let cx = 1;
  for (;;) {
    for (let k = 0; k < n; k++) {
      map[cx] = AFTER + cx;
      // (+ 0x7FFE @0x2917, after movsb has moved on by one)
      const far = cx + 0x7fff;
      if (far < end) map[far] = AFTER + far;
      const carry = cx & 1;
      cx >>= 1;
      if (carry) cx ^= 0x4400;
      if (cx === 1) {
        map[0] = AFTER;
        yield 1;
        return;
      }
    }
    yield 1;
  }
}

/**
 * The mosaics @0x2E44…0x2E90: blocks of N×N pixels in the colour of one of
 * them. The driver blurs what comes next in the palette of what was there
 * and changes the palette in the middle; with full colours that's the
 * picture before for the first half.
 */
function* mosaic(map: Int32Array, stages: readonly number[], half: number): Generator<number> {
  for (let i = ROOM_ROWS_FX * FX_W; i < FX_N; i++) map[i] = LIVE;
  for (let s = 0; s < stages.length; s++) {
    const n = stages[s];
    const table: readonly number[] = n === 2 ? MOSAIC_2 : n === 4 ? DISSOLVE_ORDER : MOSAIC_8;
    const base = s < half ? 0 : AFTER;
    for (let pass = 0; pass * MOSAIC_PASS < MOSAIC_TICKS; pass++) {
      const off = table[pass % table.length];
      for (let y = 0; y < ROOM_ROWS_FX; y++) {
        const by = (y - (y % n)) * FX_W + off;
        for (let x = 0; x < FX_W; x++) map[y * FX_W + x] = base + by + x - (x % n);
      }
      yield MOSAIC_PASS;
    }
  }
}

/** @0x2B34: the picture as the back of the page shows it: its columns from the right as rows, bottom to top, 200 long. */
function pageBack(of: number): Int32Array {
  const t = new Int32Array(200 * FX_W);
  for (let r = 0; r < FX_W; r++) for (let c = 0; c < 200; c++) t[r * 200 + c] = FOLD + of + (199 - c) * FX_W + (319 - r);
  // (@0x2B91: where Paul's head would be, the paper from further along)
  for (let k = 0; k < 0x44; k++) for (let i = 0; i < 8; i++) t[0x62a0 + k * 200 + i] = t[0x62a0 + k * 200 + i - 0x2a30];
  return t;
}

/** @0x29B3: the page curls from its lower right corner over to the left (or back): the edge runs 45° across. */
function* turn(map: Int32Array, back: boolean): Generator<number> {
  const rows = ROOM_ROWS_FX;
  for (let i = rows * FX_W; i < FX_N; i++) map[i] = LIVE;
  const fold = pageBack(back ? AFTER : 0);
  const put = (di: number) => {
    if (di >= 0 && di < rows * FX_W) map[di] = AFTER + di;
  };
  /** @0x2A8E: what the edge has just left shows the next page */
  const uncover = (di: number, x: number, y: number) => {
    let n = rows - y;
    const short = x - n;
    if (short < 0) n += short;
    if (x > 0x138) {
      for (let k = 0; k < 8; k++, di += FX_W - 1) for (let i = 0; i < k; i++) put(di + i);
      n -= 8;
      if (n <= 0) return;
    }
    for (; n > 0; n--, di += FX_W - 1) for (let i = 0; i < 8; i++) put(di + i);
    if (short < 0) for (let k = 8; k > 0; k--, di += FX_W) for (let i = 0; i < k; i++) put(di + i);
  };
  /** @0x2AE4: …and coming back, what the curl was over */
  const cover = (di: number, y: number) => {
    let n = rows;
    if (di < n + 8) return;
    if (y > 0) {
      n = rows + 8 - y;
      di -= n + 0xa00;
      for (let k = 0; k < 8; k++, di += FX_W) for (let i = 0; i < n; i++) put(di + i);
      n -= 8;
    } else di -= n + 8;
    for (; n > 0; n--, di += FX_W) for (let i = 0; i < 8; i++) put(di + i);
  };
  /** @0x2A38: the curl itself, a triangle of the page's back */
  const curl = (di: number, x: number, y: number) => {
    let si = 200 * (321 - x) - rows + (x < rows ? rows - x : 0);
    let n = Math.min(rows - y, x);
    di -= n;
    for (; n > 0; n--, di += FX_W, si += 200) for (let i = 0; i < n; i++) if (di + i >= 0 && di + i < rows * FX_W) map[di + i] = fold[si + i];
  };
  const step = (at: number) => {
    const x = at < 0 ? FX_W + at : FX_W;
    const y = Math.max(0, at);
    const di = y * FX_W + x;
    if (back) cover(di, y);
    else uncover(di, x, y);
    curl(di, x, y);
  };
  if (back)
    for (let at = -312; at < rows; at += 8) {
      step(at);
      yield STEP_TICKS;
    }
  else
    for (let at = rows - 8; ; at -= 8) {
      step(at);
      yield STEP_TICKS;
      if (at <= -312) return;
    }
}

export function startFx(name: FxName): FxRun {
  const map = start();
  const steps = {
    room: () => dissolve(map, ROOM_ROWS_FX),
    screen: () => dissolve(map, FX_H),
    map: () => blocks(map),
    globe: () => slide(map, ROOM_ROWS_FX),
    flip: () => flip(map),
    page: () => turn(map, false),
    pageBack: () => turn(map, true),
    collapse: () => fizzle(map, 0x50),
    message: () => fizzle(map, 0x96),
    pulse: () => mosaic(map, [2, 2, 2, 2], 3),
    pulseMore: () => mosaic(map, [2, 4, 4, 2], 2),
    vision: () => mosaic(map, [2, 4, 8, 8, 4, 2], 3),
  }[name]();
  return running(map, steps);
}

/** How long an effect takes, in ticks. */
export function fxTicks(name: FxName): number {
  const r = startFx(name);
  let n = 0;
  while (r.next()) n += r.wait;
  return n;
}

export interface FxPictures {
  /** the pictures before and after, `scale` × 320 wide and 200 high, as little-endian RGBA words */
  before: Uint32Array;
  after: Uint32Array;
  scale: number;
  /** the colour of the band ahead of the globe (RGBA word) */
  band?: number;
  /** the paper's colours → those of its back (RGBA words) */
  fold?: ReadonlyMap<number, number>;
  /** a mosaic's blocks are one flat colour (else a pixel of the game keeps its HD detail) */
  flat?: boolean;
}
const SOLID = 0xff000000;

/** Paint a step at the pictures' size. */
export function paintFx(map: Int32Array, p: FxPictures, out: Uint32Array): void {
  const s = p.scale;
  const W = FX_W * s;
  const half = s >> 1;
  for (let y = 0, i = 0; y < FX_H; y++) {
    for (let x = 0; x < FX_W; x++, i++) {
      const to = (y * W + x) * s;
      let v = map[i];
      if (v < 0) {
        const c = v === BLACK ? SOLID : v === BAND ? (p.band ?? 0xffaaaaaa) : 0;
        for (let r = 0, o = to; r < s; r++, o += W) for (let k = 0; k < s; k++) out[o + k] = c;
        continue;
      }
      const fold = v >= FOLD;
      if (fold) v -= FOLD;
      const pic = v >= AFTER ? p.after : p.before;
      if (v >= AFTER) v -= AFTER;
      const sx = v % FX_W;
      const from = (((v - sx) / FX_W) * W + sx) * s;
      if (p.flat || fold) {
        let c = pic[from + half * W + half];
        if (fold) c = p.fold?.get(c) ?? c;
        for (let r = 0, o = to; r < s; r++, o += W) for (let k = 0; k < s; k++) out[o + k] = c;
      } else for (let r = 0, o = to, f = from; r < s; r++, o += W, f += W) for (let k = 0; k < s; k++) out[o + k] = pic[f + k];
    }
  }
}
