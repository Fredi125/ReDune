/**
 * HD pictures lit by the sky: the views from outside (the 27 backdrops
 * DS0–4, DP0–3, VIL1–6, DV1–4, DF1–4, DH0–3) and the palace balcony.
 *
 * The game has one picture per view and recolours it with the time of day:
 * SKYDN.HSQ holds a palette per light (`skyPaletteId(hour, day)`, colours
 * 73–223 and 240–255, see codecs/sky.ts). Palette 9 is daytime and the same
 * on all 8 days; the others are 8 mornings, 8 sunsets and 8 nights.
 *
 * So an HD view is painted for one light (its file says which:
 * `HD/VIEW/DS1@09.PNG`) and recoloured to whatever the game shows now:
 *
 * 1. `currentColours`: the colour each palette index shows in this frame
 *    (majority over the whole view, so people and the cursor don't count).
 * 2. `colourTransfer`: around each original pixel, the affine colour map
 *    from the view's colours at the picture's light to its colours now (see
 *    below). Worked out on the CPU when the colours change (~8 ms).
 * 3. Each HD pixel goes through the map of where it is (TINT_GLSL in the
 *    Game tab's output shader; `tintPicture`, its CPU twin, for the Rooms
 *    tab's preview and the tests).
 *
 * At the picture's own light the map is the identity and it shows as
 * painted. More pictures of the same view, painted for other lights (a
 * sunset version, `@0A`), are keyframes: the one closest to the current
 * colours is used, and recoloured the rest of the way.
 */
import type { RGB, SpriteFile } from "../codecs/sprite";
import { skyPalette, type SkyFile } from "../codecs/sky";
import { findRoom, ROOM_H, ROOM_W, SCREEN_H, type Plate } from "./hdOverlay";

export { REF_SKY } from "./hdOverlay";

/** The sky palettes the views use: 4 per day (morning, day, sunset, night) × 8 days. */
export const SKY_IDS = Array.from({ length: 32 }, (_, i) => i + 8);

/**
 * One id per distinct light: daytime is palette 9 on every day (9, 13, 17, …
 * are the same colours), mornings, sunsets and nights differ from day to day.
 */
export const canonicalLight = (id: number) => (((id - 8) & 3) === 1 ? 9 : id);

/** The game hour and day (0–7) that show a light (for the Rooms tab's pickers). */
export function lightTime(id: number): { hour: number; day: number } {
  return { hour: [0, 4, 11, 13][(id - 8) & 3], day: (id - 8) >> 2 };
}

/** A readable name for a sky palette. */
export function skyName(id: number): string {
  const part = ["morning", "day", "sunset", "night"][(id - 8) & 3];
  if (((id - 8) & 3) === 1) return "day";
  return `${part} of day ${((id - 8) >> 2) + 1}`;
}

/**
 * The palette the game has loaded in a sky-lit view at light `id`: what stays
 * in the DAC (`base`: colour 0 and the character sheet PERS.HSQ), the sky
 * palette over it, then the room's own sheet (none for the views; the
 * balcony's BALCON.HSQ has none either).
 */
export function skyLitPalette(sky: SpriteFile, id: number, base: Map<number, RGB>, sheet?: Map<number, RGB> | null, file: SkyFile = "SKYDN.HSQ"): Map<number, RGB> {
  const m = new Map(base);
  skyPalette(sky, id, file)?.forEach((v, k) => m.set(k, v));
  sheet?.forEach((v, k) => m.set(k, v));
  if (!m.has(0)) m.set(0, [0, 0, 0]);
  return m;
}

const N = ROOM_W * ROOM_H;
const expand6 = (v: number) => (v << 2) | (v >> 4);
const to6 = (v: number) => Math.max(0, Math.min(63, Math.round((v * 63) / 255)));

/** One picture of a sky-lit view, painted for one light. */
export interface SkyKey {
  sky: number;
  /** The renderer's picture key (`view/DS1@09`). */
  key: string;
  path: string;
  image: ImageBitmap;
  /** The empty view at this light, RGBA 320×152 as the game shows it (alpha 0 = unknown). */
  ref: Uint8Array;
  /** The palette at this light, 6-bit packed `r<<12|g<<6|b` per index (-1 = unknown). */
  pal: Int32Array;
  /** What the colour transfer needs from `ref` (see colourTransfer). */
  stats: RefStats;
  /** Not painted over the view pixel for pixel: recoloured by height only (bandTransfer). */
  band?: boolean;
}

/** A palette as 6-bit packed colours per index (-1 where it has none). */
export function packPalette(palette: Map<number, RGB>): Int32Array {
  const out = new Int32Array(256).fill(-1);
  palette.forEach((c, i) => {
    if (i >= 0 && i < 256) out[i] = (to6(c[0]) << 12) | (to6(c[1]) << 6) | to6(c[2]);
  });
  out[0] = out[0] < 0 ? 0 : out[0];
  return out;
}

/** The empty view under a palette, RGBA 320×152, at the levels the game shows. */
export function refImage(plate: Plate, pal: Int32Array): Uint8Array {
  const out = new Uint8Array(N * 4);
  for (let i = 0; i < N; i++) {
    const c = plate.valid[i] ? pal[plate.index[i]] : -1;
    if (c < 0) continue;
    out[i * 4] = expand6(c >> 12);
    out[i * 4 + 1] = expand6((c >> 6) & 63);
    out[i * 4 + 2] = expand6(c & 63);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** How many view pixels use each palette index (for picking a keyframe). */
export function indexHistogram(plate: Plate): Uint32Array {
  const h = new Uint32Array(256);
  for (let i = 0; i < N; i++) if (plate.valid[i]) h[plate.index[i]]++;
  return h;
}

const vCol = new Int32Array(256);
const vCnt = new Int32Array(256);

/**
 * The colour each of the view's palette indices shows in this frame (6-bit
 * packed, -1 if none), by majority over the view, so whatever covers part of
 * it (people, the cursor) doesn't count.
 */
export function frameVotes(frame: Uint8Array, stride: number, plate: Plate, votes: Int32Array = new Int32Array(256)): Int32Array {
  const { valid, index } = plate;
  vCnt.fill(0);
  for (let i = 0, o = 0; i < N; i++, o += stride) {
    if (!valid[i]) continue;
    const ix = index[i];
    const c = ((frame[o] >> 2) << 12) | ((frame[o + 1] >> 2) << 6) | (frame[o + 2] >> 2);
    if (vCnt[ix] === 0) {
      vCol[ix] = c;
      vCnt[ix] = 1;
    } else vCnt[ix] += vCol[ix] === c ? 1 : -1;
  }
  for (let ix = 0; ix < 256; ix++) votes[ix] = vCnt[ix] > 0 ? vCol[ix] : -1;
  return votes;
}

/** The frame's votes and its colours per view pixel (see coloursImage). */
export function currentColours(frame: Uint8Array, stride: number, plate: Plate, cur: Uint8Array, votes: Int32Array = new Int32Array(256)): Int32Array {
  frameVotes(frame, stride, plate, votes);
  coloursImage(plate, votes, cur);
  return votes;
}

/**
 * The view in a set of colours (6-bit packed per index, as frameVotes or
 * packPalette give), RGBA 320×152 into `cur`: the colour of each pixel's
 * index, so the tint follows the palette and not what covers the view.
 * Alpha 0 where unknown.
 */
export function coloursImage(plate: Plate, votes: Int32Array, cur: Uint8Array): Uint8Array {
  const { valid, index } = plate;
  for (let i = 0; i < N; i++) {
    const c = valid[i] ? votes[index[i]] : -1;
    const o = i * 4;
    if (c < 0) {
      cur[o] = cur[o + 1] = cur[o + 2] = cur[o + 3] = 0;
      continue;
    }
    cur[o] = expand6(c >> 12);
    cur[o + 1] = expand6((c >> 6) & 63);
    cur[o + 2] = expand6(c & 63);
    cur[o + 3] = 255;
  }
  return cur;
}

/**
 * Which light the frame shows, if it shows one exactly: the palette indices
 * the view uses have that light's colours (a fade between two lights, or from
 * black, shows none). `pals` are the lights (packPalette of skyLitPalette).
 * Things the game draws over the view (parked ornithopters, a harvester,
 * people) can win an index's vote where they cover most of its pixels, so
 * the light whose colours agree on the most view pixels is taken when they
 * are at least `minShare` of them; a light agreeing everywhere wins at once.
 */
export function lightOf(votes: Int32Array, hist: Uint32Array, pals: ReadonlyMap<number, Int32Array>, minShare = 0.85): number | null {
  let total = 0;
  for (let ix = 0; ix < 256; ix++) if (hist[ix] && votes[ix] >= 0) total += hist[ix];
  if (!total) return null;
  let best: number | null = null;
  let bestW = -1;
  for (const [id, pal] of pals) {
    let w = 0;
    for (let ix = 0; ix < 256; ix++) if (hist[ix] && votes[ix] >= 0 && pal[ix] === votes[ix]) w += hist[ix];
    if (w === total) return id;
    if (w > bestW) {
      bestW = w;
      best = id;
    }
  }
  return bestW >= minShare * total ? best : null;
}

/**
 * Colour a sky-lit plate for another light (in place): the game shows the
 * view in that light now, so its exact match and its transitions (the
 * dissolve in) work again. Recognising a view doesn't depend on its colours
 * (the mapped match), but following a dissolve does.
 */
export function relightPlate(plate: Plate, pal: Int32Array): void {
  const { valid, index, rgb6, samples } = plate;
  for (let i = 0; i < N; i++) {
    if (!valid[i]) continue;
    const c = pal[index[i]];
    if (c < 0) continue;
    rgb6[i * 3] = c >> 12;
    rgb6[i * 3 + 1] = (c >> 6) & 63;
    rgb6[i * 3 + 2] = c & 63;
  }
  const colours = new Set<number>();
  for (let k = 0; k < samples.length; k++) {
    const i = samples[k];
    colours.add((rgb6[i * 3] << 12) | (rgb6[i * 3 + 1] << 6) | rgb6[i * 3 + 2]);
  }
  plate.sampleColours = colours.size;
}

const rVotes = new Int32Array(256);

/**
 * The light a view is being dissolved in with, from the pixels drawn so far.
 * The game changes the hour's light while you're indoors, and going out (or
 * into the balcony, the garden, the desert) dissolves the room (DN386 effect
 * 0x10: the old picture cleared to colour 0 in 16 passes, the new palette
 * set, the view drawn in 16 passes; loc_02DFB does it when the palette kind
 * changes). The plates are still coloured for the light last seen, so the
 * dissolve can't be followed until the view shows whole. Here the colours of
 * the drawn pixels are voted per palette index over the view's samples,
 * black (not drawn yet) left out, and the light whose colours they are is
 * returned (lightOf's rule; null if none fits, or too little is drawn).
 */
export function revealedLight(frame: Uint8Array, stride: number, plate: Plate, hist: Uint32Array, pals: ReadonlyMap<number, Int32Array>, minShare = 0.9): number | null {
  const { samples, valid, index } = plate;
  vCnt.fill(0);
  let drawn = 0;
  for (let k = 0; k < samples.length; k++) {
    const i = samples[k];
    if (!valid[i]) continue;
    const o = i * stride;
    const c = ((frame[o] >> 2) << 12) | ((frame[o + 1] >> 2) << 6) | (frame[o + 2] >> 2);
    if (c === 0) continue;
    drawn++;
    const ix = index[i];
    if (vCnt[ix] === 0) {
      vCol[ix] = c;
      vCnt[ix] = 1;
    } else vCnt[ix] += vCol[ix] === c ? 1 : -1;
  }
  if (drawn < 16) return null;
  for (let ix = 0; ix < 256; ix++) rVotes[ix] = vCnt[ix] > 0 ? vCol[ix] : -1;
  return lightOf(rVotes, hist, pals, minShare);
}

/** A sky-lit room as the Game tab keeps it (hdRooms.ts HdRoom). */
interface LitRoom {
  plate: Plate;
  sky?: { hist: Uint32Array; pals: ReadonlyMap<number, Int32Array> };
}

/** Colour every sky-lit plate for a light. */
export function relightAll(rooms: readonly LitRoom[], light: number): void {
  for (const r of rooms) if (r.sky) relightPlate(r.plate, r.sky.pals.get(light)!);
}

/**
 * A frame no plate matches, part black: if a sky-lit view is being dissolved
 * in, in another light than `current` (see revealedLight), relight every
 * sky-lit plate for it and return it; null otherwise (nothing changed). The
 * caller matches the frame again, and relights back if that fails.
 */
export function relightForDissolve(frame: Uint8Array, stride: number, rooms: readonly LitRoom[], current: number): number | null {
  const first = rooms.find((r) => r.sky);
  if (!first) return null;
  // Part of the room still black (colour 0): a dissolve under way.
  const { samples } = first.plate;
  let black = 0;
  for (let k = 0; k < samples.length; k++) {
    const o = samples[k] * stride;
    if (frame[o] < 4 && frame[o + 1] < 4 && frame[o + 2] < 4) black++;
  }
  if (black < samples.length * 0.03 || black > samples.length * 0.97) return null;
  for (const r of rooms) {
    if (!r.sky) continue;
    const light = revealedLight(frame, stride, r.plate, r.sky.hist, r.sky.pals);
    if (light === null) continue;
    if (r.sky.pals.get(light) === r.sky.pals.get(current)) return null; // the plates are right already
    relightAll(rooms, light);
    return light;
  }
  return null;
}

/**
 * findRoom for the Game tab: if nothing matches, a sky-lit view may be
 * dissolving in under another light than the plates are coloured for
 * (relightForDissolve): then they're relit and the frame matched again, and
 * relit back if it still isn't a sky-lit view. Returns the match and the
 * light the sky-lit plates are coloured for now.
 */
export function findRoomLit(
  frame: Uint8Array,
  stride: number,
  rooms: readonly LitRoom[],
  plates: Plate[],
  last: Plate | null,
  light: number,
  prev: Uint8Array | null,
): { found: ReturnType<typeof findRoom>; light: number } {
  const found = findRoom(frame, stride, ROOM_W, SCREEN_H, plates, last, { prev });
  if (found) return { found, light };
  const next = relightForDissolve(frame, stride, rooms, light);
  if (next === null) return { found, light };
  const again = findRoom(frame, stride, ROOM_W, SCREEN_H, plates, null, { prev });
  if (again && rooms.find((r) => r.plate === again.plate)?.sky) return { found: again, light: next };
  relightAll(rooms, light);
  return { found: null, light };
}

/** The keyframe whose light is closest to the colours the frame shows. */
export function pickKey<K extends { pal: Int32Array }>(keys: readonly K[], votes: Int32Array, hist: Uint32Array): K {
  let best = keys[0];
  let bestD = Infinity;
  for (const k of keys) {
    let d = 0;
    for (let ix = 0; ix < 256; ix++) {
      const a = votes[ix];
      const b = k.pal[ix];
      if (a < 0 || b < 0 || !hist[ix]) continue;
      const dr = (a >> 12) - (b >> 12);
      const dg = ((a >> 6) & 63) - ((b >> 6) & 63);
      const db = (a & 63) - (b & 63);
      d += hist[ix] * (dr * dr + dg * dg + db * db);
    }
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// The recolouring: a local colour transfer.
//
// Around each original pixel (a 9×9 window), fit the affine colour map that
// takes the view's colours at the painted light (`ref`) to its colours now
// (`cur`): cur ≈ A·ref + b, by least squares, pulled towards "the same change
// in brightness" (A = k·I, k = the window's brightness ratio) so a window
// with few colours (a sky gradient) keeps the picture's own detail. An HD
// pixel's new colour is A·hd + b with the map interpolated between original
// pixels.
//
// The map is a function of colour, not of position: in a window holding sky
// and rock, sky colours take the sky's change and rock colours the rock's, so
// a repaint that isn't exactly on the original's pixels (an image generator's
// spire a pixel or two off) doesn't take its neighbour's change, and nothing
// is divided by a near-black channel. At the picture's own light A = I, b = 0:
// it shows exactly as painted.

/** The window: (2·R+1)² original pixels. */
const R = 4;
/** Pull towards a plain brightness change (per unit of colour variance, 0–1 scale). */
const LAMBDA = 0.0005;
/** Keeps the brightness ratio finite in near-black windows. */
const LUM_EPS = 0.02;

/** What the transfer needs from a picture's light, worked out once per picture. */
export interface RefStats {
  /** Per original pixel: the window's pixel count, mean colour (3) and (covariance + λI)⁻¹ (9). */
  n: Float32Array;
  mean: Float32Array;
  inv: Float32Array;
}

const SW = ROOM_W + 1;
const SN = SW * (ROOM_H + 1);
/** Per-pixel values and their summed-area tables (interleaved, `count` per pixel), reused between calls. */
const bufs = new Map<number, { vals: Float64Array; sat: Float64Array }>();
function satBufs(count: number) {
  let b = bufs.get(count);
  if (!b) bufs.set(count, (b = { vals: new Float64Array(N * count), sat: new Float64Array(SN * count) }));
  return b;
}

/** Summed-area tables of `vals` (`count` values per pixel, row-major) into `sat`. */
function buildSat(count: number, vals: Float64Array, sat: Float64Array) {
  const row = new Float64Array(count);
  const line = SW * count;
  sat.fill(0, 0, line);
  for (let y = 0; y < ROOM_H; y++) {
    row.fill(0);
    const o0 = (y + 1) * line;
    for (let k = 0; k < count; k++) sat[o0 + k] = 0;
    let v = y * ROOM_W * count;
    for (let x = 0; x < ROOM_W; x++) {
      const o = o0 + (x + 1) * count;
      for (let k = 0; k < count; k++, v++) {
        row[k] += vals[v];
        sat[o + k] = sat[o - line + k] + row[k];
      }
    }
  }
}

/** Each original pixel's window sums (`count` values) into `win` (N·count). */
function windowSums(count: number, sat: Float64Array, win: Float64Array) {
  for (let y = 0; y < ROOM_H; y++) {
    const y0 = Math.max(0, y - R) * SW;
    const y1 = Math.min(ROOM_H, y + R + 1) * SW;
    for (let x = 0; x < ROOM_W; x++) {
      const x0 = Math.max(0, x - R);
      const x1 = Math.min(ROOM_W, x + R + 1);
      const a = (y1 + x1) * count;
      const b = (y0 + x1) * count;
      const c = (y1 + x0) * count;
      const d = (y0 + x0) * count;
      const o = (y * ROOM_W + x) * count;
      for (let k = 0; k < count; k++) win[o + k] = sat[a + k] - sat[b + k] - sat[c + k] + sat[d + k];
    }
  }
}

/** Window sums of per-pixel values: fills the values with `fill(vals)`, returns N·count sums (reused buffer). */
function boxSums(count: number, fill: (vals: Float64Array) => void): Float64Array {
  const { vals, sat } = satBufs(count);
  fill(vals);
  buildSat(count, vals, sat);
  windowSums(count, sat, vals); // the values are no longer needed: reuse their buffer
  return vals;
}

/** The view at a picture's light (RGBA 320×152, alpha 0 = unknown) → its RefStats. */
export function refStats(ref: Uint8Array): RefStats {
  const w = boxSums(10, (v) => {
    for (let i = 0, o = 0, q = 0; i < N; i++, o += 4, q += 10) {
      if (ref[o + 3] < 128) {
        v.fill(0, q, q + 10);
        continue;
      }
      const r = ref[o] / 255;
      const g = ref[o + 1] / 255;
      const b = ref[o + 2] / 255;
      v[q] = 1;
      v[q + 1] = r;
      v[q + 2] = g;
      v[q + 3] = b;
      v[q + 4] = r * r;
      v[q + 5] = r * g;
      v[q + 6] = r * b;
      v[q + 7] = g * g;
      v[q + 8] = g * b;
      v[q + 9] = b * b;
    }
  });
  const n = new Float32Array(N);
  const mean = new Float32Array(N * 3);
  const inv = new Float32Array(N * 9);
  for (let i = 0, s = 0; i < N; i++, s += 10) {
    const cnt = w[s];
    n[i] = cnt;
    if (cnt < 1) continue;
    const m0 = w[s + 1] / cnt;
    const m1 = w[s + 2] / cnt;
    const m2 = w[s + 3] / cnt;
    mean[i * 3] = m0;
    mean[i * 3 + 1] = m1;
    mean[i * 3 + 2] = m2;
    // M = covariance + λI (symmetric), then its inverse.
    const a00 = w[s + 4] / cnt - m0 * m0 + LAMBDA;
    const a01 = w[s + 5] / cnt - m0 * m1;
    const a02 = w[s + 6] / cnt - m0 * m2;
    const a11 = w[s + 7] / cnt - m1 * m1 + LAMBDA;
    const a12 = w[s + 8] / cnt - m1 * m2;
    const a22 = w[s + 9] / cnt - m2 * m2 + LAMBDA;
    const c00 = a11 * a22 - a12 * a12;
    const c01 = a02 * a12 - a01 * a22;
    const c02 = a01 * a12 - a02 * a11;
    const c12 = a01 * a02 - a00 * a12;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    const q = i * 9;
    inv[q] = c00 / det;
    inv[q + 1] = c01 / det;
    inv[q + 2] = c02 / det;
    inv[q + 3] = c01 / det;
    inv[q + 4] = (a00 * a22 - a02 * a02) / det;
    inv[q + 5] = c12 / det;
    inv[q + 6] = c02 / det;
    inv[q + 7] = c12 / det;
    inv[q + 8] = (a00 * a11 - a01 * a01) / det;
  }
  return { n, mean, inv };
}

/**
 * The colour map per original pixel from the picture's light to the frame's
 * colours (`cur`, RGBA 320×152 as coloursImage gives): 3 planes of RGBA
 * floats, plane i = output channel i: (A_i0, A_i1, A_i2, b_i) per pixel (the
 * layout the renderer uploads as three textures).
 */
export function colourTransfer(stats: RefStats, ref: Uint8Array, cur: Uint8Array, out: Float32Array = new Float32Array(N * 12)): Float32Array {
  const w = boxSums(12, (v) => {
    for (let i = 0, o = 0, q = 0; i < N; i++, o += 4, q += 12) {
      if (ref[o + 3] < 128 || cur[o + 3] < 128) {
        v.fill(0, q, q + 12);
        continue;
      }
      const r = ref[o] / 255;
      const g = ref[o + 1] / 255;
      const b = ref[o + 2] / 255;
      for (let c = 0; c < 3; c++) {
        const u = cur[o + c] / 255;
        const k = q + c * 4;
        v[k] = u;
        v[k + 1] = u * r;
        v[k + 2] = u * g;
        v[k + 3] = u * b;
      }
    }
  });
  const { n, mean, inv } = stats;
  const plane = N * 4;
  for (let i = 0, s = 0; i < N; i++, s += 12) {
    const cnt = n[i];
    const o = i * 4;
    if (cnt < 1) {
      for (let ch = 0; ch < 3; ch++) {
        const q = ch * plane + o;
        out[q] = out[q + 1] = out[q + 2] = out[q + 3] = 0;
        out[q + ch] = 1;
      }
      continue;
    }
    const m0 = mean[i * 3];
    const m1 = mean[i * 3 + 1];
    const m2 = mean[i * 3 + 2];
    const u0 = w[s] / cnt;
    const u1 = w[s + 4] / cnt;
    const u2 = w[s + 8] / cnt;
    const k = LAMBDA * (((u0 + u1 + u2) / 3 + LUM_EPS) / ((m0 + m1 + m2) / 3 + LUM_EPS));
    const q9 = i * 9;
    const i0 = inv[q9], i1 = inv[q9 + 1], i2 = inv[q9 + 2];
    const i3 = inv[q9 + 3], i4 = inv[q9 + 4], i5 = inv[q9 + 5];
    const i6 = inv[q9 + 6], i7 = inv[q9 + 7], i8 = inv[q9 + 8];
    for (let ch = 0; ch < 3; ch++) {
      const t = s + ch * 4;
      const mc = ch === 0 ? u0 : ch === 1 ? u1 : u2;
      // P = cov(cur, ref) + λ·k·I, row ch; A_ch = P_ch · M⁻¹
      const p0 = w[t + 1] / cnt - mc * m0 + (ch === 0 ? k : 0);
      const p1 = w[t + 2] / cnt - mc * m1 + (ch === 1 ? k : 0);
      const p2 = w[t + 3] / cnt - mc * m2 + (ch === 2 ? k : 0);
      const A0 = p0 * i0 + p1 * i3 + p2 * i6;
      const A1 = p0 * i1 + p1 * i4 + p2 * i7;
      const A2 = p0 * i2 + p1 * i5 + p2 * i8;
      const q = ch * plane + o;
      out[q] = A0;
      out[q + 1] = A1;
      out[q + 2] = A2;
      out[q + 3] = mc - A0 * m0 - A1 * m1 - A2 * m2;
    }
  }
  return out;
}

/**
 * A colour map that follows only the height in the picture: one affine map
 * per band of rows (`bands`, fitted over the whole width like colourTransfer
 * over a window, the same pull towards a plain brightness change), blended
 * between the bands' middles. For pictures that don't lie over the original
 * pixel for pixel (a new place's own view, painted freely from a borrowed
 * one): the sky's change at the top, the ground's at the bottom, none of the
 * original's shapes. Same layout as colourTransfer.
 */
export function bandTransfer(ref: Uint8Array, cur: Uint8Array, bands = 8, out: Float32Array = new Float32Array(N * 12)): Float32Array {
  const coef: Float64Array[] = [];
  for (let b = 0; b < bands; b++) {
    const y0 = Math.floor((b * ROOM_H) / bands);
    const y1 = Math.floor(((b + 1) * ROOM_H) / bands);
    const S = new Float64Array(22); // n, Σx(3), Σxxᵀ(6), Σu(3), Σu·x (9)
    for (let y = y0; y < y1; y++)
      for (let x = 0; x < ROOM_W; x++) {
        const o = (y * ROOM_W + x) * 4;
        if (ref[o + 3] < 128 || cur[o + 3] < 128) continue;
        const r = ref[o] / 255, g = ref[o + 1] / 255, bl = ref[o + 2] / 255;
        S[0]++;
        S[1] += r; S[2] += g; S[3] += bl;
        S[4] += r * r; S[5] += r * g; S[6] += r * bl; S[7] += g * g; S[8] += g * bl; S[9] += bl * bl;
        for (let c = 0; c < 3; c++) {
          const u = cur[o + c] / 255;
          S[10 + c] += u;
          S[13 + c * 3] += u * r;
          S[14 + c * 3] += u * g;
          S[15 + c * 3] += u * bl;
        }
      }
    const k12 = new Float64Array(12);
    const n = S[0];
    if (n < 1) {
      k12[0] = k12[5] = k12[10] = 1;
      coef.push(k12);
      continue;
    }
    const m0 = S[1] / n, m1 = S[2] / n, m2 = S[3] / n;
    const a00 = S[4] / n - m0 * m0 + LAMBDA, a01 = S[5] / n - m0 * m1, a02 = S[6] / n - m0 * m2;
    const a11 = S[7] / n - m1 * m1 + LAMBDA, a12 = S[8] / n - m1 * m2, a22 = S[9] / n - m2 * m2 + LAMBDA;
    const c00 = a11 * a22 - a12 * a12, c01 = a02 * a12 - a01 * a22, c02 = a01 * a12 - a02 * a11;
    const c12 = a01 * a02 - a00 * a12;
    const det = a00 * c00 + a01 * c01 + a02 * c02;
    const inv = [c00, c01, c02, c01, a00 * a22 - a02 * a02, c12, c02, c12, a00 * a11 - a01 * a01].map((v) => v / det);
    const u = [S[10] / n, S[11] / n, S[12] / n];
    const kk = LAMBDA * (((u[0] + u[1] + u[2]) / 3 + LUM_EPS) / ((m0 + m1 + m2) / 3 + LUM_EPS));
    for (let ch = 0; ch < 3; ch++) {
      const p0 = S[13 + ch * 3] / n - u[ch] * m0 + (ch === 0 ? kk : 0);
      const p1 = S[14 + ch * 3] / n - u[ch] * m1 + (ch === 1 ? kk : 0);
      const p2 = S[15 + ch * 3] / n - u[ch] * m2 + (ch === 2 ? kk : 0);
      const A0 = p0 * inv[0] + p1 * inv[3] + p2 * inv[6];
      const A1 = p0 * inv[1] + p1 * inv[4] + p2 * inv[7];
      const A2 = p0 * inv[2] + p1 * inv[5] + p2 * inv[8];
      k12.set([A0, A1, A2, u[ch] - A0 * m0 - A1 * m1 - A2 * m2], ch * 4);
    }
    coef.push(k12);
  }
  const plane = N * 4;
  const row = new Float64Array(12);
  for (let y = 0; y < ROOM_H; y++) {
    // Between the middles of the two nearest bands.
    const t = Math.max(0, Math.min(bands - 1, ((y + 0.5) * bands) / ROOM_H - 0.5));
    const b0 = Math.floor(t);
    const b1 = Math.min(bands - 1, b0 + 1);
    const f = t - b0;
    for (let k = 0; k < 12; k++) row[k] = coef[b0][k] * (1 - f) + coef[b1][k] * f;
    for (let x = 0; x < ROOM_W; x++) {
      const o = (y * ROOM_W + x) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const q = ch * plane + o;
        out[q] = row[ch * 4];
        out[q + 1] = row[ch * 4 + 1];
        out[q + 2] = row[ch * 4 + 2];
        out[q + 3] = row[ch * 4 + 3];
      }
    }
  }
  return out;
}

/** The colour map that leaves a picture as it is (for tests, and before the first frame). */
export function identityTransfer(out: Float32Array = new Float32Array(N * 12)): Float32Array {
  out.fill(0);
  for (let i = 0; i < N; i++) for (let ch = 0; ch < 3; ch++) out[ch * N * 4 + i * 4 + ch] = 1;
  return out;
}

/**
 * Recolour an HD picture (RGBA, `w`×`h`) with a colour map from
 * colourTransfer, into `out`: the CPU twin of the renderer's TINT_GLSL (the
 * same bilinear interpolation between original pixels).
 */
export function tintPicture(hd: Uint8Array | Uint8ClampedArray, w: number, h: number, coeffs: Float32Array, out: Uint8Array | Uint8ClampedArray = new Uint8ClampedArray(w * h * 4)) {
  const P = N * 4;
  for (let y = 0; y < h; y++) {
    const sy = Math.min(ROOM_H - 1, Math.max(0, ((y + 0.5) / h) * ROOM_H - 0.5));
    const y0 = Math.floor(sy);
    const y1 = Math.min(ROOM_H - 1, y0 + 1);
    const fy = sy - y0;
    for (let x = 0; x < w; x++) {
      const sx = Math.min(ROOM_W - 1, Math.max(0, ((x + 0.5) / w) * ROOM_W - 0.5));
      const x0 = Math.floor(sx);
      const x1 = Math.min(ROOM_W - 1, x0 + 1);
      const fx = sx - x0;
      const o = (y * w + x) * 4;
      const r = hd[o] / 255;
      const g = hd[o + 1] / 255;
      const b = hd[o + 2] / 255;
      const w00 = (1 - fx) * (1 - fy);
      const w10 = fx * (1 - fy);
      const w01 = (1 - fx) * fy;
      const w11 = fx * fy;
      const q00 = (y0 * ROOM_W + x0) * 4;
      const q10 = (y0 * ROOM_W + x1) * 4;
      const q01 = (y1 * ROOM_W + x0) * 4;
      const q11 = (y1 * ROOM_W + x1) * 4;
      for (let ch = 0; ch < 3; ch++) {
        const base = ch * P;
        const at = (q: number) => coeffs[base + q] * r + coeffs[base + q + 1] * g + coeffs[base + q + 2] * b + coeffs[base + q + 3];
        const v = at(q00) * w00 + at(q10) * w10 + at(q01) * w01 + at(q11) * w11;
        out[o + ch] = Math.round(Math.max(0, Math.min(1, v)) * 255);
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * The GPU twin of tintPicture, for the renderer's output shader: `tintHd(c,
 * r)` recolours the HD colour `c` at room position `r` (0–1) with the colour
 * map in uT0–uT2 (RGBA32F, 320×152, read texel by texel).
 */
export const TINT_GLSL = `
uniform sampler2D uT0;
uniform sampler2D uT1;
uniform sampler2D uT2;
vec3 tintAt(ivec2 p, vec3 c) {
  vec4 a = texelFetch(uT0, p, 0);
  vec4 b = texelFetch(uT1, p, 0);
  vec4 d = texelFetch(uT2, p, 0);
  return vec3(dot(a.xyz, c) + a.w, dot(b.xyz, c) + b.w, dot(d.xyz, c) + d.w);
}
vec3 tintHd(vec3 c, vec2 r) {
  const vec2 SRC = vec2(${ROOM_W}.0, ${ROOM_H}.0);
  vec2 s = clamp(r * SRC - 0.5, vec2(0.0), SRC - 1.0);
  vec2 i0 = floor(s);
  vec2 f = s - i0;
  ivec2 p0 = ivec2(i0);
  ivec2 p1 = min(p0 + 1, ivec2(SRC) - 1);
  vec3 top = mix(tintAt(p0, c), tintAt(ivec2(p1.x, p0.y), c), f.x);
  vec3 bot = mix(tintAt(ivec2(p0.x, p1.y), c), tintAt(p1, c), f.x);
  return clamp(mix(top, bot, f.y), 0.0, 1.0);
}`;
