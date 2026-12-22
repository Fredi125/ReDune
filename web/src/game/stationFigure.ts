/**
 * The old testing station's own figure on the map screens (ours; its record
 * is a sietch's, so the game draws a sietch there: ONMAP 0x7A, 0x7F out of
 * Paul's reach, loc_05DCE). Drawn pixel by pixel in the map's own colours
 * (ONMAP.HSQ's palette), after the Remaster pack's picture of it: the wall
 * with its buttresses, the round tower, the gateway on the right.
 *
 * The Play tab draws it instead of the sietch (engine/globe.ts
 * `placeMarkers`, sheet "STATION"). In the Game tab the original has drawn
 * its sietch into the frame already: `putStationFigure` finds that sietch
 * where the station is, by its shape (so a fade or a fallen light doesn't
 * matter), and puts ours over the pixels of it that are really showing.
 */
import type { RGB, Sprite } from "../codecs/sprite";
import { ONMAP_SIETCH, ONMAP_SIETCH_FAR } from "../engine/globe";
import { STATION_FIGURE } from "../engine/stationLayout";

const ROWS = [
  "......LlLmnd...............",
  "......xLxmDd...............",
  "......LLlmnd...............",
  ".......LlmnD............LLL",
  ".......LlmnD.........LLLlll",
  ".......LlmnD......LLLlllmnn",
  ".......LlmnDDLLLLLlllmnnnnn",
  "...LLLLLlmnDDlllllmnnnndnnn",
  "LLLlllnLlmnDdmnnnnnndnnnnnn",
  "nllnndnnnnnDdLnndnnDDDnndnL",
  "ndnLlnndnndLdLlmdnDKKKDnnLl",
  "nnLllmDnnnLlnLlmmdDKKKDdLll",
  "nnLllmDDnnLlLllmmDDKKKDLlll",
  "nLlllmmDdLllLllmmmDKKKDLllm",
  "dLlllmmDDLlLlllmmmDKKKLlllm",
  "sLllllmmsLlLllllmmtKKtLlllm",
  ".tssu.tst..ttssu.uttsst.sst",
];
/** ONMAP's rust and sand, from light to dark; out of Paul's reach each is a few steps down (as the game's own figures are). */
const NEAR: Record<string, number> = { L: 0xae, l: 0xad, m: 0xac, n: 0xab, d: 0xaa, D: 0xa9, x: 0xa8, K: 0xe1, s: 0xd3, t: 0xd4, u: 0xd5 };
const FAR: Record<string, number> = { L: 0xac, l: 0xab, m: 0xaa, n: 0xaa, d: 0xa9, D: 0xa8, x: 0xe1, K: 0xe1, s: 0x9b, t: 0x9c, u: 0x9d };

const figure = (colours: Record<string, number>): Sprite => {
  const pixels = new Uint8Array(STATION_FIGURE.w * STATION_FIGURE.h);
  ROWS.forEach((r, y) => [...r].forEach((c, x) => (pixels[y * STATION_FIGURE.w + x] = colours[c] ?? 0)));
  return { width: STATION_FIGURE.w, height: STATION_FIGURE.h, paletteOffset: 0xff, compressed: false, pixels, depth: 8 };
};
/** [in Paul's reach, out of it] */
export const STATION_FIGURES: readonly [Sprite, Sprite] = [figure(NEAR), figure(FAR)];

/** Where the figure's top left goes for a place at (x, y): it stands on the line the sietch stands on. */
export const figureAt = (x: number, y: number) => ({ x: x - STATION_FIGURE.dx, y: y - STATION_FIGURE.dy });

/** What the figure needs of the game's own art. */
export interface FigureArt {
  /** ONMAP.HSQ's pictures */
  sprite: (i: number) => Sprite | null;
  /** the map screen's colours (globeScreen.ts `globePalette`) */
  pal: ReadonlyMap<number, RGB>;
}
export interface FigureClip {
  x0: number;
  y0: number;
  /** exclusive */
  x1: number;
  y1: number;
}

const W = 320;
const BLACK: RGB = [0, 0, 0];
/** How much of the sietch has to show for it to be one (figures, the pointer or a box may cover the rest). */
const ENOUGH = 0.45;
/** How far off a colour may be from the palette's under the light there is. */
const NEARLY = 18;
/** How far the map may have moved since its place was read. */
const DRIFT = [20, 10] as const;

/** A few pixels of a figure that share a colour, four of each of four colours: a quick look before the long one. */
const samples = new WeakMap<Sprite, [number, number][][]>();
function sampled(s: Sprite): [number, number][][] {
  let out = samples.get(s);
  if (!out) {
    const by = new Map<number, [number, number][]>();
    s.pixels.forEach((v, i) => {
      if (v === s.paletteOffset) return;
      const l = by.get(v);
      if (l) l.push([i % s.width, Math.floor(i / s.width)]);
      else by.set(v, [[i % s.width, Math.floor(i / s.width)]]);
    });
    out = [...by.values()]
      .sort((a, b) => b.length - a.length)
      .slice(0, 4)
      .map((l) => [0, 1, 2, 3].map((k) => l[Math.floor(((k + 0.5) * l.length) / 4)]));
    samples.set(s, out);
  }
  return out;
}
/** It can't be there: pixels that share a colour don't, or everything has the same one. */
function hopeless(frame: Uint8Array, stride: number, s: Sprite, x0: number, y0: number, clip: FigureClip): boolean {
  let bad = 0;
  const seen = new Set<number>();
  for (const group of sampled(s)) {
    const c = group.map(([x, y]) => {
      const [sx, sy] = [x0 + x, y0 + y];
      if (sx < clip.x0 || sx >= clip.x1 || sy < clip.y0 || sy >= clip.y1) return -1;
      const o = (sy * W + sx) * stride;
      return (frame[o] << 16) | (frame[o + 1] << 8) | frame[o + 2];
    });
    const most = Math.max(...c.map((v) => c.filter((q) => q === v).length));
    if (most < 3) bad++;
    seen.add(c[0]);
  }
  return bad > 1 || seen.size < 2;
}

/** The sietch at top left (x0, y0) of a frame: which of its pixels show, and the light the screen has, or null when it isn't there. */
function sietchAt(frame: Uint8Array, stride: number, art: FigureArt, s: Sprite, x0: number, y0: number, clip: FigureClip): { shows: Uint8Array; n: number; light: number[] } | null {
  const shows = new Uint8Array(s.width * s.height);
  // each colour of the sietch is one colour on the screen too: the one most of its pixels have tells the light
  const votes = new Map<number, Map<number, number>>();
  let all = 0;
  const px = (x: number, y: number) => {
    const o = (y * W + x) * stride;
    return (frame[o] << 16) | (frame[o + 1] << 8) | frame[o + 2];
  };
  const each = (f: (x: number, y: number, i: number, v: number) => void) => {
    for (let y = 0; y < s.height; y++)
      for (let x = 0; x < s.width; x++) {
        const v = s.pixels[y * s.width + x];
        const [sx, sy] = [x0 + x, y0 + y];
        if (v === s.paletteOffset || sx < clip.x0 || sx >= clip.x1 || sy < clip.y0 || sy >= clip.y1) continue;
        f(sx, sy, y * s.width + x, v);
      }
  };
  each((x, y, _i, v) => {
    all++;
    let m = votes.get(v);
    if (!m) votes.set(v, (m = new Map()));
    const c = px(x, y);
    m.set(c, (m.get(c) ?? 0) + 1);
  });
  if (all < 40) return null;
  const now = new Map<number, number>();
  for (const [v, m] of votes) now.set(v, [...m].reduce((a, b) => (b[1] > a[1] ? b : a))[0]);
  // the light: how bright its colours are now, against its palette (a fade); and they have to be its colours
  // (the middle one of them: something in front may have most of a colour's pixels)
  const ratios = [...now].flatMap(([v, c]) => {
    const p = art.pal.get(v) ?? BLACK;
    const want = p[0] + p[1] + p[2];
    return want < 90 ? [] : [((c >> 16) + ((c >> 8) & 0xff) + (c & 0xff)) / want];
  });
  const k = Math.min(1, ratios.sort((a, b) => a - b)[ratios.length >> 1] ?? 0);
  if (k < 0.06) return null;
  let n = 0;
  const near = (c: number, p: readonly number[]) => Math.abs((c >> 16) - p[0] * k) < NEARLY && Math.abs(((c >> 8) & 0xff) - p[1] * k) < NEARLY && Math.abs((c & 0xff) - p[2] * k) < NEARLY;
  each((x, y, i, v) => {
    if (near(px(x, y), art.pal.get(v) ?? BLACK)) (shows[i] = 1), n++;
  });
  return n >= all * ENOUGH ? { shows, n: n / all, light: [k, k, k] } : null;
}

/**
 * Put the station's figure into `out` (a copy of `frame`: 320 wide, RGB or
 * RGBA) where the original drew its sietch: at (x, y), or a little off it
 * while the map scrolls. `others`: where the other places are, whose sietches
 * it mustn't take. Returns where, or null when that sietch isn't showing.
 */
export function putStationFigure(
  out: Uint8Array,
  frame: Uint8Array,
  stride: number,
  art: FigureArt,
  at: { x: number; y: number },
  clip: FigureClip,
  others: readonly { x: number; y: number }[] = [],
): { x: number; y: number; far: boolean } | null {
  const tryAt = (dx: number, dy: number) => {
    let best: { m: NonNullable<ReturnType<typeof sietchAt>>; s: Sprite; far: boolean; x: number; y: number } | null = null;
    for (const [i, far] of [
      [ONMAP_SIETCH, false],
      [ONMAP_SIETCH_FAR, true],
    ] as const) {
      const s = art.sprite(i);
      if (!s || ((dx || dy) && hopeless(frame, stride, s, at.x + dx - (s.width >> 1), at.y + dy - (s.height >> 1), clip))) continue;
      const m = sietchAt(frame, stride, art, s, at.x + dx - (s.width >> 1), at.y + dy - (s.height >> 1), clip);
      if (m && (!best || m.n > best.m.n)) best = { m, s, far, x: at.x + dx, y: at.y + dy };
    }
    return best;
  };
  let hit = tryAt(0, 0);
  if (!hit) {
    // the map moved since: the closest sietch that isn't another place's
    const near: [number, number][] = [];
    for (let dy = -DRIFT[1]; dy <= DRIFT[1]; dy++) for (let dx = -DRIFT[0]; dx <= DRIFT[0]; dx++) if (dx || dy) near.push([dx, dy]);
    near.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
    for (const [dx, dy] of near) {
      if (others.some((o) => Math.abs(o.x - at.x - dx) <= DRIFT[0] && Math.abs(o.y - at.y - dy) <= DRIFT[1])) continue;
      const h = tryAt(dx, dy);
      // (moved, it has to be all there: half a match could be anything)
      if (h && h.m.n > 0.9) {
        hit = h;
        break;
      }
    }
  }
  if (!hit) return null;
  const { m, s, far } = hit;
  const sx0 = hit.x - (s.width >> 1);
  const sy0 = hit.y - (s.height >> 1);
  /** 1: the sietch shows there; 0: something is over it; −1: not the sietch */
  const state = (x: number, y: number) => {
    const [a, b] = [x - sx0, y - sy0];
    if (a < 0 || b < 0 || a >= s.width || b >= s.height || s.pixels[b * s.width + a] === s.paletteOffset) return -1;
    return m.shows[b * s.width + a];
  };
  const f = STATION_FIGURES[far ? 1 : 0];
  const { x: fx, y: fy } = figureAt(hit.x, hit.y);
  const ours = (x: number, y: number) => (x < fx || y < fy || x >= fx + f.width || y >= fy + f.height ? 0 : f.pixels[(y - fy) * f.width + (x - fx)]);
  const seen = (x: number, y: number) => x >= clip.x0 && x < clip.x1 && y >= clip.y0 && y < clip.y1;
  const covered = m.n < 0.985;
  /** The closest pixels of the sietch show. */
  const clear = (x: number, y: number): boolean => {
    for (let r = 1; r < 24; r++) {
      let [yes, no] = [0, 0];
      for (let b = y - r; b <= y + r; b++)
        for (let a = x - r; a <= x + r; a += b === y - r || b === y + r ? 1 : 2 * r) {
          const st = state(a, b);
          if (st === 1) yes++;
          else if (st === 0) no++;
        }
      if (yes || no) return yes > no;
    }
    return false;
  };
  for (let y = Math.min(fy, sy0); y < Math.max(fy + f.height, sy0 + s.height); y++)
    for (let x = Math.min(fx, sx0); x < Math.max(fx + f.width, sx0 + s.width); x++) {
      if (!seen(x, y)) continue;
      const st = state(x, y);
      const c = ours(x, y);
      const o = (y * W + x) * stride;
      if (c) {
        if (st === 0) continue;
        // where there was no sietch: only if nothing seems to be over it
        if (st < 0 && covered && !clear(x, y)) continue;
        const p = art.pal.get(c) ?? BLACK;
        for (let k = 0; k < 3; k++) out[o + k] = Math.round(p[k] * m.light[k]);
      } else if (st === 1) {
        // the sietch sticks out: the sand next to it goes on there
        for (let d = 1; d < 30; d++) {
          const from = [x - d, x + d].find((q) => seen(q, y) && state(q, y) < 0 && !ours(q, y));
          if (from === undefined) continue;
          const g = (y * W + from) * stride;
          for (let k = 0; k < 3; k++) out[o + k] = frame[g + k];
          break;
        }
      }
    }
  return { x: hit.x, y: hit.y, far };
}
