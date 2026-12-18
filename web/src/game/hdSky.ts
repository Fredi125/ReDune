/**
 * HD pictures lit by the sky: the views from outside (the 22 backdrops
 * DS0–4, DP0–3, VIL6, DV1–4, DF1–4, DH0–3) and the palace balcony.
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
 * 2. Per HD pixel, the ratio between the game's colours now and at the
 *    picture's light, from the 3×3 original pixels around it, each weighted
 *    by distance and by how close its colour at the picture's light is to the
 *    HD pixel's colour: a sky pixel takes the sky's change, a rock pixel next
 *    to it the rock's, so edges don't halo (a joint bilateral upsample).
 * 3. HD pixel × ratio.
 *
 * At the picture's own light every ratio is 1 and it shows as painted. More
 * pictures of the same view, painted for other lights (a sunset version,
 * `@0A`), are keyframes: the one closest to the current colours is used, and
 * recoloured the rest of the way. The same code runs on the GPU (TINT_FS, in
 * the Game tab, only when the colours change) and on the CPU (`tintPicture`,
 * the Rooms tab's preview and the tests).
 */
import type { RGB, SpriteFile } from "../codecs/sprite";
import { skyPalette } from "../codecs/sky";
import { ROOM_H, ROOM_W, type Plate } from "./hdOverlay";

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
export function skyLitPalette(sky: SpriteFile, id: number, base: Map<number, RGB>, sheet?: Map<number, RGB> | null): Map<number, RGB> {
  const m = new Map(base);
  skyPalette(sky, id)?.forEach((v, k) => m.set(k, v));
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
 * Which light the frame shows, if it shows one exactly: every palette index
 * the view uses has that light's colour (a fade between two lights, or from
 * black, shows none). `pals` are the lights (packPalette of skyLitPalette).
 */
export function lightOf(votes: Int32Array, hist: Uint32Array, pals: ReadonlyMap<number, Int32Array>): number | null {
  for (const [id, pal] of pals) {
    let ok = true;
    let seen = 0;
    for (let ix = 0; ix < 256 && ok; ix++) {
      if (!hist[ix] || votes[ix] < 0) continue;
      seen++;
      if (pal[ix] !== votes[ix]) ok = false;
    }
    if (ok && seen) return id;
  }
  return null;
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

// The recolouring's constants, shared by tintPicture and TINT_FS.
/** How fast a neighbour's weight falls as its colour differs from the HD pixel's (per unit of squared RGB distance, 0–1 scale). */
const GUIDE = 20;
/** A neighbour's least weight, so a repainted pixel unlike all of them still gets their average change. */
const FLOOR = 0.002;
/** Added to both sides of the ratio (× total weight), so near-black pixels don't blow up. */
const EPS = 0.03;
/** The largest ratio (a dark-painted pixel under a bright light). */
const MAX_RATIO = 8;

/**
 * Recolour an HD picture (RGBA, `w`×`h`) from the empty view at its light
 * (`ref`) to the frame's colours (`cur`), into `out` (RGBA, same size). The
 * CPU twin of TINT_FS.
 */
export function tintPicture(hd: Uint8Array | Uint8ClampedArray, w: number, h: number, ref: Uint8Array, cur: Uint8Array, out: Uint8Array | Uint8ClampedArray = new Uint8ClampedArray(w * h * 4)) {
  for (let y = 0; y < h; y++) {
    const sy = ((y + 0.5) / h) * ROOM_H - 0.5;
    const cy = Math.floor(sy + 0.5);
    for (let x = 0; x < w; x++) {
      const sx = ((x + 0.5) / w) * ROOM_W - 0.5;
      const cx = Math.floor(sx + 0.5);
      const o = (y * w + x) * 4;
      const hr = hd[o] / 255;
      const hg = hd[o + 1] / 255;
      const hb = hd[o + 2] / 255;
      let nr = 0,
        ng = 0,
        nb = 0,
        dr = 0,
        dg = 0,
        db = 0,
        wt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const ty = cy + dy;
        const wy = Math.max(0, 1.5 - Math.abs(ty - sy));
        const ry = Math.min(ROOM_H - 1, Math.max(0, ty));
        for (let dx = -1; dx <= 1; dx++) {
          const tx = cx + dx;
          const rx = Math.min(ROOM_W - 1, Math.max(0, tx));
          const t = (ry * ROOM_W + rx) * 4;
          if (ref[t + 3] < 128) continue;
          const ws = wy * Math.max(0, 1.5 - Math.abs(tx - sx));
          const rr = ref[t] / 255;
          const rg = ref[t + 1] / 255;
          const rb = ref[t + 2] / 255;
          const er = hr - rr;
          const eg = hg - rg;
          const eb = hb - rb;
          const wgt = ws * (Math.exp(-(er * er + eg * eg + eb * eb) * GUIDE) + FLOOR);
          nr += wgt * (cur[t] / 255);
          ng += wgt * (cur[t + 1] / 255);
          nb += wgt * (cur[t + 2] / 255);
          dr += wgt * rr;
          dg += wgt * rg;
          db += wgt * rb;
          wt += wgt;
        }
      }
      if (wt > 0) {
        const e = EPS * wt;
        out[o] = Math.round(Math.min(1, hr * Math.min(MAX_RATIO, (nr + e) / (dr + e))) * 255);
        out[o + 1] = Math.round(Math.min(1, hg * Math.min(MAX_RATIO, (ng + e) / (dg + e))) * 255);
        out[o + 2] = Math.round(Math.min(1, hb * Math.min(MAX_RATIO, (nb + e) / (db + e))) * 255);
      } else {
        out[o] = hd[o];
        out[o + 1] = hd[o + 1];
        out[o + 2] = hd[o + 2];
      }
      out[o + 3] = 255;
    }
  }
  return out;
}

/**
 * The GPU twin of tintPicture: drawn into a texture the size of the picture
 * (uOut), from the picture (uHd), the empty view at its light (uRef) and the
 * frame's colours (uCur), both 320×152.
 */
export const TINT_FS = `#version 300 es
precision highp float;
uniform sampler2D uHd;
uniform sampler2D uRef;
uniform sampler2D uCur;
uniform vec2 uOut;
out vec4 o;
const vec2 SRC = vec2(${ROOM_W}.0, ${ROOM_H}.0);
void main() {
  vec2 uv = gl_FragCoord.xy / uOut;
  vec3 h = textureLod(uHd, uv, 0.0).rgb;
  vec2 s = uv * SRC - 0.5;
  vec2 c = floor(s + 0.5);
  vec3 num = vec3(0.0);
  vec3 den = vec3(0.0);
  float wt = 0.0;
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      vec2 t = c + vec2(float(dx), float(dy));
      ivec2 ti = ivec2(clamp(t, vec2(0.0), SRC - 1.0));
      vec4 r = texelFetch(uRef, ti, 0);
      if (r.a < 0.5) continue;
      vec2 d = abs(t - s);
      float ws = max(0.0, 1.5 - d.x) * max(0.0, 1.5 - d.y);
      vec3 e = h - r.rgb;
      float w = ws * (exp(-dot(e, e) * ${GUIDE.toFixed(1)}) + ${FLOOR});
      num += w * texelFetch(uCur, ti, 0).rgb;
      den += w * r.rgb;
      wt += w;
    }
  }
  vec3 ratio = wt > 0.0 ? min((num + ${EPS} * wt) / (den + ${EPS} * wt), vec3(${MAX_RATIO.toFixed(1)})) : vec3(1.0);
  o = vec4(clamp(h * ratio, 0.0, 1.0), 1.0);
}`;
