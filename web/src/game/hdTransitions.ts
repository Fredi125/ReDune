/**
 * The game's screen effects as geometry: which pixel of which picture each
 * screen pixel shows. Read off DN386 and checked against the driver itself
 * (docs/vga_overlays.md, "Screen transitions"); hdFrames.ts uses it to show
 * the HD pictures the same way.
 *
 * - **the flip** (effect 0x04 @0x3025, Paul's mirror): the old picture is
 *   squeezed towards its middle row in 8 steps until it's edge-on (one step
 *   of black), then the new one opens the same way.
 * - **the rings** (second table, 0x0C @0x2646, a sietch's pool: room 4):
 *   a flattened ring of 4×4 blocks, each in the colour of its corner pixel,
 *   running out from (176, 91), 8 pixels wider and 1 higher every 12 ticks.
 */
import { ROOM_H, ROOM_W } from "./hdOverlay";

/** The flip's steps from open to edge-on: rows copied, then rows left out (the table @0x2FE5, low and high byte). */
const FLIP_TABLE: readonly (readonly [number, number])[] = [
  [0x11, 1],
  [7, 1],
  [4, 1],
  [2, 1],
  [3, 2],
  [4, 5],
  [1, 2],
  [1, 5],
];
export const FLIP_STEPS = FLIP_TABLE.length;

/** The room row each screen row shows at a step of the flip (0 = almost open … 7 = almost edge-on), -1 = black (@0x3062). */
export function flipRows(step: number): Int16Array {
  const [run, skip] = FLIP_TABLE[step];
  const out = new Int16Array(ROOM_H).fill(-1);
  let [dstUp, srcUp, dstDown, srcDown] = [75, 75, 76, 76];
  let left = 76;
  let n = run;
  while (--left >= 0) {
    out[dstUp--] = srcUp--;
    out[dstDown++] = srcDown++;
    if (--n === 0) {
      left -= skip;
      if (left <= 0) break;
      srcUp -= skip;
      srcDown += skip;
      n = run;
    }
  }
  return out;
}
const FLIPS = FLIP_TABLE.map((_, k) => flipRows(k));
/** How high the picture is at each step (1 = open). */
export const FLIP_HEIGHT: readonly number[] = FLIPS.map((r) => r.reduce((n, v) => n + (v >= 0 ? 1 : 0), 0) / ROOM_H);

/** Is a room's worth of pixels black (colour 0)? Per row, of every 7th pixel. */
function blackRows(px: Int32Array, out: Uint8Array): Uint8Array {
  for (let y = 0; y < ROOM_H; y++) {
    let b = 1;
    for (let x = 3, i = y * ROOM_W + 3; x < ROOM_W; x += 7, i += 7)
      if (px[i] !== 0) {
        b = 0;
        break;
      }
    out[y] = b;
  }
  return out;
}
const rowsBuf = new Uint8Array(ROOM_H);

/** The step of the flip whose black borders the frame has (the step's own, or a frame caught between two), or -1: no black above and below. */
export function flipBorders(px: Int32Array): number {
  const b = blackRows(px, rowsBuf);
  let top = 0;
  while (top < ROOM_H && b[top]) top++;
  if (top === ROOM_H) return -1; // all black: edge-on, or nothing
  let bottom = 0;
  while (bottom < ROOM_H && b[ROOM_H - 1 - bottom]) bottom++;
  return Math.min(top, bottom) >= 3 ? Math.min(top, bottom) : -1;
}

/**
 * The step of the flip at which the frame shows a picture (`at(i)`: its colour
 * at room pixel i, -1 = not known), and how well, or null. A frame can catch
 * the driver between two steps: the better one is taken.
 */
export function flipMatch(px: Int32Array, at: (i: number) => number): { step: number; score: number } | null {
  let best: { step: number; score: number } | null = null;
  for (let step = 0; step < FLIP_STEPS; step++) {
    const rows = FLIPS[step];
    let n = 0;
    let ok = 0;
    for (let y = 0; y < ROOM_H; y++) {
      const sy = rows[y];
      if (sy < 0) continue;
      // (rows that didn't move say nothing about the step)
      for (let x = 2 + ((y * 3) % 7); x < ROOM_W; x += 7) {
        const c = at(sy * ROOM_W + x);
        if (c < 0) continue;
        n++;
        if (px[y * ROOM_W + x] === c) ok++;
      }
    }
    if (n < 100) continue;
    const score = ok / n;
    if (!best || score > best.score) best = { step, score };
  }
  return best;
}
/** The rows of the flip's step (flipRows, kept). */
export const flipStepRows = (step: number): Int16Array => FLIPS[step];

/** A ring's block: its corner (the pixel whose colour it takes). */
export type RingBlock = readonly [x: number, y: number];
export const RING_COUNT = 65;
const RING_X = 0xb0;
const RING_Y = 0x5b;
/** Rows a ring's blocks can start at (the pool's part of the picture, @0x270E). */
const RING_TOP = 0x47;
const RING_ROWS = 0x4e;

/**
 * Ring k (1–65): the corners of its 4×4 blocks, in the order they're drawn
 * (@0x27CE: a midpoint ellipse with half axes 8k and k, each point put into
 * the next of the four quarters; above the middle it's half as high). The
 * driver leaves out a block over colours below 0x80 or taking one from 0xF0 up.
 */
export function ringBlocks(k: number): RingBlock[] {
  const rx = 8 * k;
  const out: RingBlock[] = [];
  const M = 0x100000000;
  let count = 0;
  let x0 = RING_X - rx;
  let x1 = RING_X + rx;
  let y0 = RING_Y;
  let y1 = RING_Y;
  const a = rx * 256;
  let q = (2 * a - 0x200 + M) % M;
  let p = (2 * a + 0x200) % M;
  const s = Math.floor(a / k) & 0xffff;
  let r = Math.floor((s * s) / 256) >>> 0;
  const r2 = (r * 2) % M;
  const plot = () => {
    const c = ++count & 3;
    const x = c === 1 || c === 3 ? x1 : x0;
    let y = c === 2 || c === 3 ? y1 : y0;
    if (y <= RING_Y) y = RING_Y - ((RING_Y - y) >> 1);
    if (y - RING_TOP >= 0 && y - RING_TOP < RING_ROWS && x >= 0 && x < ROOM_W) out.push([x, y]);
  };
  /** p += q; true when it carries */
  const add = () => {
    p += q;
    const c = p >= M;
    p %= M;
    return c;
  };
  const sub = () => {
    p -= r;
    const b = p < 0;
    if (b) p += M;
    return b;
  };
  // the steep part: up and down
  for (let guard = 0; guard < 4000; guard++) {
    plot();
    if (!sub()) {
      r = (r + r2) % M;
      y0++;
      y1--;
      continue;
    }
    x0++;
    x1--;
    if (add()) {
      q = (q - 0x200 + M) % M;
      r = (r + r2) % M;
      y0++;
      y1--;
      continue;
    }
    break;
  }
  // the flat part: sideways
  q = (q - 0x200 + M) % M;
  r = (r + r2) % M;
  for (let guard = 0; guard < 4000; guard++) {
    plot();
    x0++;
    x1--;
    if (add()) {
      y0++;
      y1--;
      sub();
      r = (r + r2) % M;
    }
    q -= 0x200;
    if (q < 0) q += M;
    if (q >= M / 2) break; // jns: negative as a signed number
  }
  plot();
  return out;
}
const RINGS: RingBlock[][] = [[]];
export const ring = (k: number): RingBlock[] => (RINGS[k] ??= ringBlocks(k));
