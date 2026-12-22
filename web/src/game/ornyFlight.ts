/**
 * The ornithopter taking off and landing, in HD: every pose of the game's
 * animation, made from the one painting of it parked (`HD/VEHICLE/ORNY.PNG`).
 *
 * loc_047FB @0x47FB steps DS:0x4731 from 0 to 0x21, one step every 20 ticks
 * (a tenth of a second), up for a take-off (@0x47CE), down for a landing
 * (@0x48E5); loc_04821 draws the view, the machine from ORNYTK.HSQ
 * (`draw_orni` @0x3AA9) and the other parked ones in front of it (pose 0):
 *
 * - the body (0) and the cockpit (1) never change;
 * - the legs are sprite 2 + (pose − 15, 0…5): they fold once it's off;
 * - the wings are sprite 8 + (pose, up to 14): the right one tilts up, the
 *   left one opens out of nothing;
 * - from pose 15 on it moves: a = pose − 14 steps of 5 pixels (to the left
 *   taking off, from the right landing), a² / 2 pixels up.
 *
 * The painting is cut along the game's own pieces (`cutPainting`: which
 * piece a painted pixel belongs to spreads from the middle of each piece and
 * stops at the painted edges), then put together again per pose: the painted
 * wing laid over the outline of each wing sprite (mirrored for the left one),
 * the legs turned at their hips and knees (`LEGS`, measured on the sprites).
 */
import { decodeSprite, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { Rgba } from "./hdChars";

/** The last step of the animation (0x21), and the last one with the wings still opening. */
export const LAST_POSE = 0x21;
export const OPEN_POSE = 14;
/** The sheet of the flying machine. */
export const FLIGHT_SHEET = "ORNYTK.HSQ";

const WING_DX = -81;
const WING_DY = -3;
const LEGS_DX = 4;
const LEGS_DY = 50;

/** draw_orni's four sprites for a pose, from (dx, bx). */
export const posePieces = (pose: number): { sprite: number; x: number; y: number }[] => [
  { sprite: 0, x: 0, y: 0 },
  { sprite: 1, x: 6, y: 30 },
  { sprite: 2 + legPose(pose), x: LEGS_DX, y: LEGS_DY },
  { sprite: 8 + wingPose(pose), x: WING_DX, y: WING_DY },
];
/** Is a point of a box (0–1) within `r` game pixels of one the art leaves empty? (for clearWhiteGaps) */
export function nearGap(art: Int16Array, w: number, h: number, r = 2): (x: number, y: number) => boolean {
  const at = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let v = Math.max(0, y - r); v <= Math.min(h - 1, y + r) && !at[y * w + x]; v++)
        for (let u = Math.max(0, x - r); u <= Math.min(w - 1, x + r); u++)
          if (art[v * w + u] < 0) {
            at[y * w + x] = 1;
            break;
          }
  return (x, y) => at[Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))] === 1;
}
export const legPose = (pose: number) => Math.max(0, Math.min(5, pose - 15));
export const wingPose = (pose: number) => Math.min(OPEN_POSE, pose);
/** How far a pose is from where the machine parks (loc_04821). */
export function poseShift(pose: number, landing: boolean): { x: number; y: number } {
  const a = Math.max(0, pose - OPEN_POSE);
  return { x: (landing ? 5 : -5) * a || 0, y: -((a * a) >> 1) || 0 };
}

/** Keys of the painted pieces in the characters' atlas (hdRooms.ts). */
export const BODY_KEY = 0x110;
export const legsKey = (legs: number) => 0x118 + legs;
export const rightWingKey = (wing: number) => 0x120 + wing;
export const leftWingKey = (wing: number) => 0x130 + wing;
/** The painted pieces of a pose, back to front (some may be missing: nothing of the left wing shows at first). */
export const poseKeys = (pose: number): number[] => [legsKey(legPose(pose)), BODY_KEY, rightWingKey(wingPose(pose)), leftWingKey(wingPose(pose))];

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A painted piece: its box from (dx, bx) in the game's pixels, and its picture. */
export interface FlightPiece {
  key: number;
  box: Box;
  image: Rgba;
}

// ---- the game's pieces -------------------------------------------------------

const opaque = (s: Sprite, x: number, y: number) => x >= 0 && y >= 0 && x < s.width && y < s.height && s.pixels[y * s.width + x] !== s.paletteOffset;

/** Where the left wing ends and the right one begins in the wing sprites (between them: the bar they turn on). */
const LEFT_END = 137;
const RIGHT_START = 154;

/** A wing's outline: rows of its upper and lower edge per column, from its root to its tip (sprite pixels, any fraction). */
export interface WingShape {
  root: number;
  tip: number;
  top: (x: number) => number;
  bottom: (x: number) => number;
}
/** Per column, the wing's own run of pixels (4 or more: the struts and rods are thinner). */
function wingRuns(s: Sprite, x0: number, x1: number): { x: number; a: number; b: number }[] {
  const out: { x: number; a: number; b: number }[] = [];
  for (let x = Math.max(0, x0); x < Math.min(s.width, x1); x++)
    for (let y = 0; y < s.height; y++) {
      if (!opaque(s, x, y)) continue;
      let e = y;
      while (opaque(s, x, e)) e++;
      if (e - y >= 4) {
        out.push({ x, a: y, b: e });
        break;
      }
      y = e;
    }
  return out;
}
/** A polynomial through points, leaving out what sticks out (a strut under the wing, a rod over it). */
function smooth(pts: { x: number; y: number }[], degree: number): (x: number) => number {
  if (!pts.length) return () => 0;
  const x0 = pts[0].x;
  const span = Math.max(1, pts[pts.length - 1].x - x0);
  const d = Math.min(degree, pts.length - 1);
  let use = pts;
  let c: number[] = [];
  const at = (x: number) => {
    const t = (x - x0) / span;
    let v = 0;
    for (let k = c.length - 1; k >= 0; k--) v = v * t + c[k];
    return v;
  };
  for (let round = 0; round < 4; round++) {
    c = fit(use.map((p) => (p.x - x0) / span), use.map((p) => p.y), d);
    const next = pts.filter((p) => Math.abs(at(p.x) - p.y) < 1.2);
    if (next.length < Math.max(d + 2, pts.length * 0.5) || next.length === use.length) break;
    use = next;
  }
  return at;
}
/** Least squares: coefficients of a polynomial of degree d. */
function fit(xs: number[], ys: number[], d: number): number[] {
  const n = d + 1;
  const m = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  xs.forEach((x, i) => {
    const p = Array.from({ length: n }, (_, k) => x ** k);
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) m[r][c] += p[r] * p[c];
      m[r][n] += p[r] * ys[i];
    }
  });
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    if (Math.abs(m[c][c]) < 1e-9) return [ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length)];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k <= n; k++) m[r][k] -= f * m[c][k];
    }
  }
  return m.map((r, i) => r[n] / r[i]);
}

/** The right wing of a wing sprite. The sheet cuts it off at column 252 until it's open (282). */
export function rightWing(s: Sprite, wing: number): WingShape {
  const runs = wingRuns(s, RIGHT_START, s.width);
  const top = smooth(runs.map((r) => ({ x: r.x, y: r.a })), 2);
  const bottom = smooth(runs.map((r) => ({ x: r.x, y: r.b })), 3);
  return { root: RIGHT_START - 1, tip: 252 + (30 * wing) / OPEN_POSE, top, bottom };
}
/** The left wing (null: not out yet): straight edges, deepest where its struts hold it. */
export function leftWing(s: Sprite): WingShape | null {
  const runs = wingRuns(s, 0, LEFT_END);
  if (runs.length < 6) return null;
  let first = 0;
  while (first < s.width && ![...Array(s.height).keys()].some((y) => opaque(s, first, y))) first++;
  // the membrane's lowest point: where the lower edge turns back up to the root
  const top = smooth(runs.map((r) => ({ x: r.x, y: r.a })), 1);
  let deep = runs[0];
  for (const r of runs) if (r.b >= deep.b) deep = r;
  const out = smooth(runs.filter((r) => r.x <= deep.x).map((r) => ({ x: r.x, y: r.b })), 1);
  const back = runs.filter((r) => r.x >= deep.x);
  const last = back[back.length - 1];
  const neck = LEFT_END + 2;
  const low = out(deep.x);
  const end = Math.min(low, top(neck) + 3);
  const turn = Math.max(deep.x, last.x - 16);
  return { root: neck + 9, tip: first, top, bottom: (x) => (x <= turn ? out(x) : x >= neck ? end : low + ((end - low) * (x - turn)) / Math.max(1, neck - turn)) };
}

/** A leg: hip, knee and foot in the leg sprites' pixels, per leg sprite 2–7 (the hips don't move). */
interface Leg {
  hip: [number, number];
  knee: [number, number][];
  foot: [number, number][];
}
/** Back to front. */
export const LEGS: readonly Leg[] = [
  { hip: [66, 1], knee: [[87, 7], [86, 6], [85, 6], [86, 6], [87, 6], [86, 6]], foot: [[107, 27], [104, 26], [87, 28], [78, 29], [70, 22], [67, 22]] },
  { hip: [41, 8], knee: [[43, 17], [43, 16], [43, 15], [43, 14], [43, 14], [43, 14]], foot: [[44, 27], [43, 26], [43, 24], [43, 23], [43, 23], [43, 23]] },
  { hip: [57, 4], knee: [[75, 18], [74, 16], [69, 15], [68, 14], [66, 14], [67, 13]], foot: [[87, 38], [83, 38], [73, 38], [64, 36], [54, 31], [55, 29]] },
  { hip: [22, 10], knee: [[9, 28], [11, 27], [11, 26], [12, 26], [12, 26], [12, 25]], foot: [[5, 39], [7, 39], [11, 39], [17, 38], [22, 34], [22, 33]] },
];

// ---- cutting the painting -----------------------------------------------------

/** The painting's box (vehicleArt "ORNY"): the game's pixels the painting covers. */
interface Frame {
  box: Box;
  /** the painting at S × 1.2·S per game pixel, premultiplied 0–1 */
  w: number;
  h: number;
  px: Float32Array;
}
/** Painted pixels per game pixel while working (a game pixel is 1.2 times as high as wide). */
const S = 5;
const TALL = 1.2;
const SY = S * TALL;

/** Averaged down (or up) to w × h, premultiplied. */
function resample(img: Rgba, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 4);
  const fx = img.width / w;
  const fy = img.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.min(img.height - 1, Math.floor(y * fy));
    const y1 = Math.max(y0 + 1, Math.min(img.height, Math.round((y + 1) * fy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.min(img.width - 1, Math.floor(x * fx));
      const x1 = Math.max(x0 + 1, Math.min(img.width, Math.round((x + 1) * fx)));
      let r = 0, g = 0, b = 0, a = 0;
      for (let v = y0; v < y1; v++)
        for (let u = x0, o = (v * img.width + x0) * 4; u < x1; u++, o += 4) {
          const al = img.data[o + 3];
          r += img.data[o] * al;
          g += img.data[o + 1] * al;
          b += img.data[o + 2] * al;
          a += al;
        }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * w + x) * 4;
      out[o] = r / (n * 65025);
      out[o + 1] = g / (n * 65025);
      out[o + 2] = b / (n * 65025);
      out[o + 3] = a / (n * 255);
    }
  }
  return out;
}

const NONE = 0;
const BODY = 1;
const WING = 2;
const LEG = 3;

/**
 * Which piece every painted pixel belongs to (at half the working size):
 * each piece starts from the pixels well inside the game's own, and grows
 * outwards; crossing a painted edge costs more than following a surface, so
 * the pieces meet at the painted edges, a few pixels off the game's or not.
 */
function cutPainting(f: Frame, sheet: SpriteFile): { label: Uint8Array; w: number; h: number } {
  const { box } = f;
  const at = new Uint8Array(box.w * box.h);
  const put = (k: number, dx: number, dy: number, label: (x: number, y: number, s: Sprite) => number) => {
    const s = decodeSprite(sheet.data, k);
    for (let y = 0; y < s.height; y++)
      for (let x = 0; x < s.width; x++) {
        if (!opaque(s, x, y)) continue;
        const bx = x + dx - box.x;
        const by = y + dy - box.y;
        if (bx < 0 || by < 0 || bx >= box.w || by >= box.h) continue;
        const l = label(x, y, s);
        if (l) at[by * box.w + bx] = l;
      }
  };
  put(0, 0, 0, () => BODY);
  put(1, 6, 30, () => BODY);
  put(2, LEGS_DX, LEGS_DY, (x, y) => (y <= 8 && x >= 34 && x < 64 ? BODY : LEG));
  const wing = decodeSprite(sheet.data, 8);
  const shape = rightWing(wing, 0);
  // the wing's membrane; its struts belong to the body, the folded left wing's rods above it to nothing
  put(8, WING_DX, WING_DY, (x, y) => (x < RIGHT_START ? NONE : y >= shape.top(x) - 1 && y < shape.bottom(x) + 1 ? WING : NONE));

  const w = f.w >> 1;
  const h = f.h >> 1;
  const label = new Uint8Array(w * h);
  const dist = new Float32Array(w * h).fill(Infinity);
  const col = new Float32Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 4; c++) {
        const o = (2 * y * f.w + 2 * x) * 4 + c;
        col[(y * w + x) * 4 + c] = (f.px[o] + f.px[o + 4] + f.px[o + f.w * 4] + f.px[o + f.w * 4 + 4]) / 4;
      }
  const home = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) home[y * w + x] = at[Math.min(box.h - 1, Math.floor((2 * y) / SY)) * box.w + Math.min(box.w - 1, Math.floor((2 * x) / S))];
  // seeds: two game pixels from any other piece
  const buckets: number[][] = [];
  const push = (i: number, d: number) => (buckets[Math.floor(d * 4)] ??= []).push(i);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (col[i * 4 + 3] < 0.6) continue;
      const bx = Math.floor((2 * x) / S);
      const by = Math.floor((2 * y) / SY);
      const l = at[by * box.w + bx];
      if (!l) continue;
      let clear = true;
      for (let v = Math.max(0, by - 2); v <= Math.min(box.h - 1, by + 2) && clear; v++)
        for (let u = Math.max(0, bx - 2); u <= Math.min(box.w - 1, bx + 2); u++) {
          const m = at[v * box.w + u];
          if (m && m !== l) {
            clear = false;
            break;
          }
        }
      if (!clear) continue;
      label[i] = l;
      dist[i] = 0;
      push(i, 0);
    }
  const step = [1, -1, w, -w, w + 1, w - 1, -w + 1, -w - 1];
  for (let b = 0; b < buckets.length; b++) {
    const q = buckets[b];
    if (!q) continue;
    for (let n = 0; n < q.length; n++) {
      const i = q[n];
      if (Math.floor(dist[i] * 4) !== b) continue;
      const x = i % w;
      for (let k = 0; k < 8; k++) {
        const j = i + step[k];
        if (j < 0 || j >= w * h || Math.abs((j % w) - x) > 1) continue;
        let dc = 0;
        for (let c = 0; c < 4; c++) dc += Math.abs(col[i * 4 + c] - col[j * 4 + c]);
        // easier inside the game's own piece, harder into another's
        const own = home[j];
        const ease = !own ? 1 : own === label[i] ? 0.3 : 2;
        const d = dist[i] + (k < 4 ? 1 : 1.41) * ease * (0.15 + 9 * dc + (col[j * 4 + 3] < 0.1 ? 1.5 : 0));
        if (d < dist[j] - 1e-4) {
          dist[j] = d;
          label[j] = label[i];
          push(j, d);
        }
      }
    }
  }
  return { label, w, h };
}

/**
 * Take out the paper-white patches a paint tool leaves where the background
 * was closed in by the machine (between its struts, legs and tail). A white
 * patch counts as one when it's flat, and mostly within two pixels of where
 * the game's machine has nothing or ends: `near(x, y)` at this share of the
 * box. Returns the number of pixels cleared.
 */
export function clearWhiteGaps(img: Rgba, near: (x: number, y: number) => boolean): number {
  const { width: w, height: h, data } = img;
  const white = (o: number, min: number) => data[o + 3] > 0 && Math.min(data[o], data[o + 1], data[o + 2]) >= min && Math.max(data[o], data[o + 1], data[o + 2]) - Math.min(data[o], data[o + 1], data[o + 2]) <= 24;
  const seen = new Uint8Array(w * h);
  const least = (w * h) / 40000;
  let cleared = 0;
  for (let s = 0; s < w * h; s++) {
    if (seen[s] || !white(s * 4, 232)) continue;
    const patch = [s];
    seen[s] = 1;
    let gap = 0;
    for (let n = 0; n < patch.length; n++) {
      const i = patch[n];
      const x = i % w;
      const y = (i / w) | 0;
      if (near((x + 0.5) / w, (y + 0.5) / h)) gap++;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = x + dx;
        const v = y + dy;
        const j = v * w + u;
        if (u < 0 || v < 0 || u >= w || v >= h || seen[j] || !white(j * 4, 232)) continue;
        seen[j] = 1;
        patch.push(j);
      }
    }
    if (patch.length < least || gap < patch.length * 0.5) continue;
    // …with its soft rim
    let rim = patch;
    for (const i of patch) data[i * 4 + 3] = 0;
    cleared += patch.length;
    for (let ring = 0; ring < 3; ring++) {
      const next: number[] = [];
      for (const i of rim)
        for (const j of [i + 1, i - 1, i + w, i - w]) {
          if (j < 0 || j >= w * h || !data[j * 4 + 3] || !white(j * 4, 150 + ring * 20)) continue;
          data[j * 4 + 3] = 0;
          next.push(j);
        }
      rim = next;
      cleared += next.length;
    }
  }
  return cleared;
}

// ---- putting it together again -------------------------------------------------

/** Painted pixels per game pixel in a finished moving piece. */
const OUT = 3.6;

/**
 * Every painted piece the animation needs, from the parked painting (in the
 * shape of `box`, see fitVehiclePicture), the parked sheet (ORNY.HSQ) and
 * the flying one (ORNYTK.HSQ).
 */
export function ornyFlight(img: Rgba, box: Box, parked: SpriteFile, flying: SpriteFile): FlightPiece[] {
  const w = 2 * Math.round((box.w * S) / 2);
  const h = 2 * Math.round((box.h * SY) / 2);
  const f: Frame = { box, w, h, px: resample(img, w, h) };
  const cut = cutPainting(f, parked);

  /** How much of a pixel (working pixels, any fraction) belongs to a piece: the cut, softened over two pixels. */
  const share = (x: number, y: number, l: number): number => {
    const u = Math.max(0, Math.min(cut.w - 1.001, x / 2 - 0.5));
    const v = Math.max(0, Math.min(cut.h - 1.001, y / 2 - 0.5));
    const i = Math.floor(v) * cut.w + Math.floor(u);
    const a = u % 1;
    const b = v % 1;
    const s = (cut.label[i] === l ? (1 - a) * (1 - b) : 0) + (cut.label[i + 1] === l ? a * (1 - b) : 0) + (cut.label[i + cut.w] === l ? (1 - a) * b : 0) + (cut.label[i + cut.w + 1] === l ? a * b : 0);
    return Math.max(0, Math.min(1, (s - 0.5) * 2 + 0.5));
  };
  const from = rightWing(decodeSprite(parked.data, 8), 0);
  const sample = new Float32Array(4);
  /** The painting at a point of the box (game pixels from (dx, bx)), premultiplied, into `sample`; false = nothing there. */
  const look = (gx: number, gy: number, l: number): boolean => {
    const x = (gx - box.x) * S - 0.5;
    const y = (gy - box.y) * SY - 0.5;
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return false;
    const k = share(x + 0.5, y + 0.5, l);
    if (k <= 0) return false;
    const i = (Math.floor(y) * w + Math.floor(x)) * 4;
    const a = x % 1;
    const b = y % 1;
    for (let c = 0; c < 4; c++) sample[c] = k * ((f.px[i + c] * (1 - a) + f.px[i + 4 + c] * a) * (1 - b) + (f.px[i + w * 4 + c] * (1 - a) + f.px[i + w * 4 + 4 + c] * a) * b);
    return sample[3] > 0.004;
  };
  /** Paint a piece: `col(gx)`: what draws a column, `draw(gy)`, which leaves its colour in `sample`. */
  const paint = (key: number, b: Box, scale: number, col: (gx: number, add: () => void) => (gy: number) => void): FlightPiece => {
    const pw = Math.max(1, Math.round(b.w * scale));
    const ph = Math.max(1, Math.round(b.h * scale * TALL));
    const data = new Uint8ClampedArray(pw * ph * 4);
    const sum = new Float32Array(4);
    const add = () => {
      const k = 1 - sample[3];
      for (let c = 0; c < 4; c++) sum[c] = sum[c] * k + sample[c];
    };
    for (let x = 0; x < pw; x++) {
      const draw = col(b.x + ((x + 0.5) * b.w) / pw, add);
      for (let y = 0; y < ph; y++) {
        sum.fill(0);
        draw(b.y + ((y + 0.5) * b.h) / ph);
        if (sum[3] < 0.004) continue;
        const o = (y * pw + x) * 4;
        for (let c = 0; c < 3; c++) data[o + c] = (255 * sum[c]) / sum[3];
        data[o + 3] = 255 * sum[3];
      }
    }
    return { key, box: b, image: { width: pw, height: ph, data } };
  };

  const out: FlightPiece[] = [];
  out.push(paint(BODY_KEY, box, S, (x, add) => (y) => void (look(x, y, BODY) && add())));

  // the wings: the painted one over each sprite's outline
  for (let k = 1; k <= OPEN_POSE; k++) {
    const s = decodeSprite(flying.data, 8 + k);
    const lay = (key: number, to: WingShape, src: (x: number) => number) => {
      const [a, b] = [Math.min(to.root, to.tip) - 4, Math.max(to.root, to.tip) + 3];
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let x = a; x <= b; x += 2) {
        y0 = Math.min(y0, to.top(x));
        y1 = Math.max(y1, to.bottom(x));
      }
      const b0: Box = { x: Math.floor(a) + WING_DX, y: Math.floor(y0) - 5 + WING_DY, w: Math.ceil(b) - Math.floor(a), h: Math.ceil(y1) - Math.floor(y0) + 14 };
      out.push(
        paint(key, b0, OUT, (gx, add) => {
          const x = gx - WING_DX;
          const sx = src(x);
          const [t, e] = [to.top(x), to.bottom(x)];
          const [st, se] = [from.top(sx), from.bottom(sx)];
          const k = (se - st) / Math.max(1, e - t);
          return (gy) => {
            const y = gy - WING_DY;
            const v = y < t ? st + y - t : y > e ? se + y - e : st + (y - t) * k;
            if (look(sx + WING_DX, v + WING_DY, WING)) add();
          };
        }),
      );
    };
    // The right one is the painted wing itself, tilting up. By the hull it stays
    // where it is: at its hinge, and along the struts that hold its lower edge.
    const r = rightWing(s, k);
    const held = (a: number, b: number, x: number) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const mix = (a: number, b: number, t: number) => a + (b - a) * t;
    lay(
      rightWingKey(k),
      { ...r, top: (x) => mix(from.top(x), r.top(x), held(150, 180, x)), bottom: (x) => mix(from.bottom(x), r.bottom(x), held(180, 225, x)) },
      (x) => (x < 185 ? x : 185 + ((x - 185) * (252 - 185)) / (r.tip - 185)),
    );
    const left = leftWing(s);
    if (left) lay(leftWingKey(k), left, (x) => from.root + ((x - left.root) * (252 - from.root)) / (left.tip - left.root));
  }

  // the legs: turned at the hip and the knee, in square pixels
  type P = [number, number];
  const sq = (p: readonly [number, number]): P => [p[0] + LEGS_DX, (p[1] + LEGS_DY) * TALL];
  /** A joint of the painting: the middle of the painted leg near the game's joint. */
  const snap = (p: P, r: number): P => {
    let n = 0, sx = 0, sy = 0;
    for (let dy = -r; dy <= r; dy += 0.5)
      for (let dx = -r; dx <= r; dx += 0.5) {
        if (dx * dx + dy * dy > r * r || !look(p[0] + dx, (p[1] + dy) / TALL, LEG)) continue;
        n += sample[3];
        sx += sample[3] * dx;
        sy += sample[3] * dy;
      }
    return n > 4 ? [p[0] + sx / n, p[1] + sy / n] : p;
  };
  const bones = LEGS.map((l) => ({ hip: snap(sq(l.hip), 3), knee: snap(sq(l.knee[0]), 6), foot: snap(sq(l.foot[0]), 6), leg: l }));
  const segDist = (p: P, a: P, b: P): number => {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / Math.max(1e-6, dx * dx + dy * dy)));
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };
  /** Which bone a painted leg pixel hangs on: leg × 2 (+1 below the knee). */
  const boneOf = (p: P): number => {
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < bones.length * 2; i++) {
      const b = bones[i >> 1];
      const d = i & 1 ? segDist(p, b.knee, b.foot) : segDist(p, b.hip, b.knee);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  };
  const turn = (a: P, b: P, c: P, d: P) => {
    const s = Math.hypot(d[0] - c[0], d[1] - c[1]) / Math.max(1e-6, Math.hypot(b[0] - a[0], b[1] - a[1]));
    return { angle: Math.atan2(d[1] - c[1], d[0] - c[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]), len: Math.max(0.6, Math.min(1.15, s)) };
  };
  /** A bone moved from `pivot` (to `end`) to `moved`: gives the painted point that lands on q, in `spot`. */
  const spot: P = [0, 0];
  const mover = (pivot: P, moved: P, end: P, t: { angle: number; len: number }) => {
    const [c, s] = [Math.cos(-t.angle), Math.sin(-t.angle)];
    const L = Math.hypot(end[0] - pivot[0], end[1] - pivot[1]) || 1;
    const [ux, uy] = [(end[0] - pivot[0]) / L, (end[1] - pivot[1]) / L];
    const far = (L * 1.6 + 8) ** 2;
    return (x: number, y: number): boolean => {
      // undo the turn about the joint, then the shortening along the bone
      const dx = x - moved[0];
      const dy = y - moved[1];
      if (dx * dx + dy * dy > far) return false;
      const rx = dx * c - dy * s;
      const ry = dx * s + dy * c;
      const along = rx * ux + ry * uy;
      const k = along / t.len - along;
      spot[0] = pivot[0] + rx + k * ux;
      spot[1] = pivot[1] + ry + k * uy;
      return true;
    };
  };
  const legBox: Box = { x: -2, y: 44, w: 124, h: 50 };
  for (let j = 0; j < 6; j++) {
    const moves = bones.map((b) => {
      const l = b.leg;
      const up = turn(sq(l.hip), sq(l.knee[0]), sq(l.hip), sq(l.knee[j]));
      const low = turn(sq(l.knee[0]), sq(l.foot[0]), sq(l.knee[j]), sq(l.foot[j]));
      const [dx, dy] = [(b.knee[0] - b.hip[0]) * up.len, (b.knee[1] - b.hip[1]) * up.len];
      const [c, s] = [Math.cos(up.angle), Math.sin(up.angle)];
      const knee: P = [b.hip[0] + dx * c - dy * s, b.hip[1] + dx * s + dy * c];
      return [mover(b.hip, b.hip, b.knee, up), mover(b.knee, knee, b.foot, low)];
    });
    out.push(
      paint(legsKey(j), legBox, OUT, (gx, add) => (gy) => {
        for (let i = 0; i < moves.length; i++)
          for (let lower = 1; lower >= 0; lower--) if (moves[i][lower](gx, gy * TALL) && look(spot[0], spot[1] / TALL, LEG) && boneOf(spot) === i * 2 + lower) add();
      }),
    );
  }
  return out;
}
