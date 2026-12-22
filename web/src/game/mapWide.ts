/**
 * Ours, not the game's: the SEE DUNE MAP screen at three times the game's
 * resolution and, zoomed out, more of Dune at once (the Play tab's map).
 *
 * The game draws 36 map rows of 89 cells, 4 pixels a cell, the ground's
 * height shaded from one cell to the next (DN386 entry 29, `drawMapView`).
 * Here the same view is drawn on a 960 × 456 canvas (3 pixels for each of
 * the game's), `k` times as many cells each way: the height is blended
 * between the four cells round each pixel and each pixel takes the nearest
 * of the palette's shades (0x10 + height), so the game's bands and rings
 * keep their look with smooth edges; rows keep their own length (a row near
 * a pole is shorter: the map's sinusoidal shape, black past it), and the
 * game's own pieces go over it:
 * - the green cells' ONMAP 0x78 / 0x79 at each green cell (loc_0633B's
 *   jitter), shrunk with the cells;
 * - the places and you (loc_05DCE, loc_06314) and the troops' figures
 *   (loc_06715) at `marker` times their size, in "units" of `marker`
 *   canvas pixels so the game's offsets (slots round a place, the walk
 *   cycles) keep their look;
 * - the boxes (the frame, the leader's box, SEE SPICE DENSITY's window, the
 *   equipment panels, the rallied-troops box) drawn by the game's routines
 *   in the 320 × 152 picture and blown up: each is drawn twice, over the
 *   frame with the view cleared to 0 and to 0x80, and the pixels that come
 *   out the same in both are the box's (`composeOverlay`).
 */
import { figureAt, STATION_FIGURES } from "./stationFigure";
import type { RGB, Sprite } from "../codecs/sprite";
import { type MapMarker, type MapView, placeMarkers, youMarker } from "../engine/globe";
import type { MapProjection } from "../engine/mapTroops";
import type { GameMemory } from "../engine/memory";
import { MAX_LAT, type WorldMap } from "../engine/travel";
import { EQUATOR, MAP_VIEW, MAP_VIEW_MAX_LAT } from "./globeRender";
import { drawMapFrame, type MapFigures, type SheetArt, VIEW_H, VIEW_W } from "./globeScreen";
import { blitSprite } from "./roomRender";

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

/** Canvas pixels per pixel of the game's screen. */
export const WIDE_S = 3;
export const WIDE_W = VIEW_W * WIDE_S;
export const WIDE_H = VIEW_H * WIDE_S;

export interface WideZoom {
  /** how many times as many cells each way as the game shows */
  k: number;
  /** canvas pixels a pixel of the places', your and the troops' sprites */
  marker: number;
  label: string;
}

/** The zooms offered: 1× is the game's area at 3× the resolution; "All" fits the whole of Dune. */
export const WIDE_ZOOMS: readonly WideZoom[] = [
  { k: 1, marker: 3, label: "1×" },
  { k: 1.5, marker: 2, label: "1.5×" },
  { k: 2, marker: 2, label: "2×" },
  { k: 3, marker: 1.5, label: "3×" },
  { k: 6, marker: 1, label: "All" },
];

/**
 * How far north or south the view's centre may go at a zoom: the game keeps
 * it within ±75 (map_draw_zoomed_globe @0xB6C3), its 17 rows below then
 * reaching row 92; a wider view stops where its bottom row does.
 */
export function wideMaxLat(k: number): number {
  return Math.max(0, Math.min(MAP_VIEW_MAX_LAT, Math.floor(MAP_VIEW_MAX_LAT + 18 - 18 * k)));
}

export function wideClamp(v: MapView, k: number): MapView {
  const m = wideMaxLat(k);
  const lat = s16(v.lat);
  return { lon: v.lon & 0xffff, lat: Math.max(-m, Math.min(m, lat)) };
}

/** ui_click_map_buttons' steps (DS:0x145E…), `k` times as far, from the view as it's shown. */
export function wideScroll(v: MapView, dir: 0 | 1 | 2 | 3, k: number): MapView {
  const steps: readonly (readonly [number, number])[] = [
    [0, -12],
    [4098, 0],
    [0, 12],
    [-4098, 0],
  ];
  const [dl, dt] = steps[dir];
  const from = wideClamp(v, k);
  return wideClamp({ lon: Math.round(from.lon + dl * k), lat: from.lat + Math.round(dt * k) }, k);
}

/** A row's first cell in MAP (map_func @0xB58B). */
function rowStart(map: WorldMap, lat: number): number {
  const i = Math.min(MAX_LAT, Math.abs(lat));
  return EQUATOR + (lat < 0 ? -map.rowOffset[i] : map.rowOffset[i]);
}

/**
 * The height at a longitude along a row, blended between two cells. Entry
 * 29 ramps each cell's 4 pixels in from the cell before (loc 0x1EF4: the
 * first pixel is the last cell's shade), so a cell's own shade shows a
 * cell's width east of its longitude; the same here, so the ground sits
 * under the places as in the game.
 */
function rowHeight(cells: Uint8Array, start: number, len: number, lon: number): number {
  let col = (lon * len) / 0x10000 - 1;
  col -= Math.floor(col / len) * len;
  const c0 = Math.floor(col);
  const s = col - c0;
  const c1 = c0 + 1 >= len ? 0 : c0 + 1;
  const h0 = (cells[start + c0] ?? 0) & 0x0f;
  const h1 = (cells[start + c1] ?? 0) & 0x0f;
  return h0 + (h1 - h0) * s;
}

/** A sprite as palette indices, −1 where it's see-through (cached). */
const masks = new WeakMap<Sprite, Int16Array>();
function spriteMask(sp: Sprite): Int16Array {
  let a = masks.get(sp);
  if (!a) {
    const m = new Int16Array(sp.width * sp.height).fill(-1);
    blitSprite(sp, 0, 0, 0, 0, (x, y, c) => {
      if (x >= 0 && y >= 0 && x < sp.width && y < sp.height) m[y * sp.width + x] = c;
    });
    masks.set(sp, m);
    a = m;
  }
  return a;
}

export interface Clip {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A sprite `scale` times its size (nearest pixel) with its top left at (x, y), clipped. */
export function blitScaled(rgba: Uint8ClampedArray, stride: number, sp: Sprite | null, x: number, y: number, scale: number, pal: Map<number, RGB>, clip: Clip): void {
  if (!sp) return;
  const mask = spriteMask(sp);
  const x0 = Math.round(x);
  const y0 = Math.round(y);
  const dw = Math.max(1, Math.round(sp.width * scale));
  const dh = Math.max(1, Math.round(sp.height * scale));
  for (let dy = 0; dy < dh; dy++) {
    const py = y0 + dy;
    if (py < clip.y0 || py >= clip.y1) continue;
    const sy = Math.min(sp.height - 1, Math.floor(dy / scale));
    for (let dx = 0; dx < dw; dx++) {
      const px = x0 + dx;
      if (px < clip.x0 || px >= clip.x1) continue;
      const c = mask[sy * sp.width + Math.min(sp.width - 1, Math.floor(dx / scale))];
      if (c < 0) continue;
      const rgb = pal.get(c) ?? [0, 0, 0];
      const o = (py * stride + px) * 4;
      rgba[o] = rgb[0];
      rgba[o + 1] = rgb[1];
      rgba[o + 2] = rgb[2];
      rgba[o + 3] = 255;
    }
  }
}

/** The map screen's view at a zoom: where things go, and the drawing. */
export class WideMap {
  /** the centre shown (kept further from the poles the wider it is) */
  readonly view: MapView;
  /** canvas pixels a cell (and a row) */
  readonly cell: number;
  /** canvas pixels a unit (a pixel of the sprites over the map) */
  readonly m: number;
  readonly k: number;
  readonly clip: Clip = { x0: MAP_VIEW.x0 * WIDE_S, y0: MAP_VIEW.y0 * WIDE_S, x1: MAP_VIEW.x1 * WIDE_S, y1: MAP_VIEW.y1 * WIDE_S };
  /** for the troops' figures (engine/mapTroops.ts), in units */
  readonly proj: MapProjection;
  constructor(
    readonly map: WorldMap,
    view: MapView,
    readonly zoom: WideZoom,
  ) {
    this.k = zoom.k;
    this.view = wideClamp(view, zoom.k);
    this.cell = (4 * WIDE_S) / zoom.k;
    this.m = zoom.marker;
    this.proj = {
      pos: (lon, lat) => this.unitPos(lon, lat),
      // loc_06715's −16 < x < 328, −16 < y < 160, round the bigger picture
      near: (x, y) => x > -16 && y > -16 && x * this.m < WIDE_W + 8 * this.m && y * this.m < WIDE_H + 8 * this.m,
    };
  }

  /** Where a position is on the canvas (loc_0B647's rule: a cell's width at its own row). */
  pos(lon: number, lat: number): { x: number; y: number } {
    const len = this.map.rowLength(lat);
    const d = s16(lon - this.view.lon);
    return { x: MAP_VIEW.cx * WIDE_S + (d * len * this.cell) / 0x10000, y: MAP_VIEW.cy * WIDE_S + s16(lat - this.view.lat) * this.cell };
  }
  /** Where a position is on the game's screen (320 × 152, fractions kept): for layers laid over the canvas. */
  gamePos(lon: number, lat: number): { x: number; y: number } {
    const p = this.pos(lon, lat);
    return { x: p.x / WIDE_S, y: p.y / WIDE_S };
  }
  unitPos(lon: number, lat: number): { x: number; y: number } {
    const p = this.pos(lon, lat);
    return { x: Math.round(p.x / this.m), y: Math.round(p.y / this.m) };
  }
  insideUnits(x: number, y: number): boolean {
    const X = x * this.m;
    const Y = y * this.m;
    return X >= this.clip.x0 && X < this.clip.x1 && Y >= this.clip.y0 && Y < this.clip.y1;
  }
  /** A pixel of the game's screen (a click) in units. */
  unitsAt(x: number, y: number): { x: number; y: number } {
    return { x: ((x + 0.5) * WIDE_S) / this.m, y: ((y + 0.5) * WIDE_S) / this.m };
  }
  /** A unit's row on the game's screen (where the leader's box goes, loc_07A2B). */
  gameY(y: number): number {
    return Math.floor((y * this.m) / WIDE_S);
  }

  /** loc_05DCE + loc_06314: the places you know and you, in units (the troops' spots round them). */
  markers(mem: GameMemory): MapMarker[] {
    const pos = (lon: number, lat: number) => this.unitPos(lon, lat);
    const inside = (x: number, y: number) => this.insideUnits(s16(x), s16(y));
    const out = placeMarkers(mem, this.map, pos, inside);
    const me = youMarker(mem, pos, inside);
    if (me) out.push(me);
    return out;
  }

  /**
   * The ground along a canvas row: the height (0–15, blended) at a canvas
   * column, or null past the pole or round the back of the planet. A canvas
   * pixel's centre is taken on the game's grid, so at 1× the middle of each
   * 3 × 3 block falls on a pixel of the game's own view.
   */
  rowHeights(Y: number, cells: Uint8Array = this.map.cells): ((X: number) => number | null) | null {
    const S = WIDE_S;
    const k = this.k;
    const phi = this.view.lat + (((Y + 0.5) / S - 0.5 - MAP_VIEW.cy) * k) / 4;
    if (phi < -MAX_LAT || phi > MAX_LAT) return null;
    const r0 = Math.min(MAX_LAT, Math.floor(phi));
    const r1 = Math.min(MAX_LAT, r0 + 1);
    const t = phi - r0;
    const len0 = this.map.rowLength(r0);
    const len1 = this.map.rowLength(r1);
    const len = len0 + (len1 - len0) * t;
    const st0 = rowStart(this.map, r0);
    const st1 = rowStart(this.map, r1);
    const lon0 = this.view.lon;
    return (X: number) => {
      const u = (((X + 0.5) / S - 0.5 - MAP_VIEW.cx) * k) / 4;
      const dl = (u * 0x10000) / len;
      if (dl < -0x8000 || dl >= 0x8000) return null;
      const lon = lon0 + dl;
      const h0 = rowHeight(cells, st0, len0, lon);
      return t ? h0 + (rowHeight(cells, st1, len1, lon) - h0) * t : h0;
    };
  }

  /**
   * The ground: the view's area of the canvas (RGBA; the rest left clear for
   * the frame). Each pixel takes its nearest shade, as the game's do (index
   * 0x10 + (16h + 8) / 16), so the game's bands and rings stay, with smooth
   * edges.
   */
  terrain(pal: Map<number, RGB>, cells: Uint8Array = this.map.cells): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(new ArrayBuffer(WIDE_W * WIDE_H * 4));
    const black = pal.get(0) ?? [0, 0, 0];
    const shades = Array.from({ length: 16 }, (_, h) => pal.get(0x10 + h) ?? black);
    const { x0, y0, x1, y1 } = this.clip;
    for (let Y = y0; Y < y1; Y++) {
      const at = this.rowHeights(Y, cells);
      for (let X = x0, o = (Y * WIDE_W + x0) * 4; X < x1; X++, o += 4) {
        const h = at ? at(X) : null;
        if (h === null) {
          out[o] = black[0];
          out[o + 1] = black[1];
          out[o + 2] = black[2];
        } else {
          const c = shades[Math.round(h)];
          out[o] = c[0];
          out[o + 1] = c[1];
          out[o + 2] = c[2];
        }
        out[o + 3] = 255;
      }
    }
    return out;
  }

  /** loc_0633B: ONMAP 0x78 on each green cell (0x79 when the next one is green too), shrunk with the cells. */
  green(rgba: Uint8ClampedArray, onmap: SheetArt, pal: Map<number, RGB>, cells: Uint8Array = this.map.cells): void {
    const g = this.cell / 4;
    const a = onmap.sprite(0x78);
    const b = onmap.sprite(0x79);
    const margin = 8 * WIDE_S;
    for (let lat = -MAX_LAT; lat <= MAX_LAT; lat++) {
      const y = MAP_VIEW.cy * WIDE_S + (lat - this.view.lat) * this.cell;
      if (y < this.clip.y0 - margin || y >= this.clip.y1 + margin) continue;
      const len = this.map.rowLength(lat);
      const start = rowStart(this.map, lat);
      const col0 = this.map.locate(this.view.lon, lat).column;
      for (let c = 0; c < len; c++) {
        const di = start + c;
        if (((cells[di] ?? 0) & 0x30) !== 0x10) continue;
        // 4 pixels a cell from the centre column (map_func's, rounded) at x 160
        let d = c - col0;
        d -= Math.floor((d + len / 2) / len) * len;
        const x = MAP_VIEW.cx * WIDE_S + d * this.cell;
        if (x < this.clip.x0 - margin || x >= this.clip.x1 + margin) continue;
        const sp = ((cells[di + 1] ?? 0) & 0x30) === 0x10 ? b : a;
        if (!sp) continue;
        const jx = ((len + di) >> 2) & 3;
        const jy = di & 3;
        blitScaled(rgba, WIDE_W, sp, x + (jx - (sp.width >> 1)) * g, y + (jy - (sp.height >> 1)) * g, g, pal, this.clip);
      }
    }
  }

  /** The places and you (`markers`), `marker` times their size. */
  drawMarkers(rgba: Uint8ClampedArray, markers: MapMarker[], art: { onmap: SheetArt; icones: SheetArt }, pal: Map<number, RGB>): void {
    for (const mk of markers) {
      if (mk.sheet === "STATION") {
        const f = figureAt(s16(mk.x), s16(mk.y));
        blitScaled(rgba, WIDE_W, STATION_FIGURES[mk.sprite & 1], f.x * this.m, f.y * this.m, this.m, pal, this.clip);
        continue;
      }
      const sp = (mk.sheet === "ONMAP" ? art.onmap : art.icones).sprite(mk.sprite);
      if (!sp) continue;
      const x = s16(mk.x);
      const y = s16(mk.y);
      if (mk.centred) blitScaled(rgba, WIDE_W, sp, (x - (sp.width >> 1)) * this.m, (y - (sp.height >> 1)) * this.m, this.m, pal, this.clip);
      else blitScaled(rgba, WIDE_W, sp, x * this.m, (y - sp.height) * this.m, this.m, pal, this.clip);
    }
  }

  /** The troops' figures (positions in units), nearest last. */
  drawFigures(rgba: Uint8ClampedArray, figures: MapFigures, onmap: SheetArt, pal: Map<number, RGB>): void {
    for (const f of figures.order()) blitScaled(rgba, WIDE_W, onmap.sprite(f.sprite), f.x * this.m, f.y * this.m, this.m, pal, this.clip);
  }
}

let bases: [Uint8Array, Uint8Array] | null = null;
/** The two pictures the boxes are drawn over: the frame round the view, the view cleared to 0 / 0x80. */
export function overlayBases(): [Uint8Array, Uint8Array] {
  if (!bases) {
    const a = new Uint8Array(VIEW_W * VIEW_H);
    drawMapFrame(a);
    const b = a.slice();
    for (let y = MAP_VIEW.y0; y < MAP_VIEW.y1; y++) b.fill(0x80, y * VIEW_W + MAP_VIEW.x0, y * VIEW_W + MAP_VIEW.x1);
    bases = [a, b];
  }
  return [bases[0].slice(), bases[1].slice()];
}

/** The pixels that came out the same over both bases (the frame and the boxes), blown up over the map. */
export function composeOverlay(rgba: Uint8ClampedArray, a: Uint8Array, b: Uint8Array, pal: Map<number, RGB>): void {
  const S = WIDE_S;
  for (let y = 0; y < VIEW_H; y++)
    for (let x = 0; x < VIEW_W; x++) {
      const i = y * VIEW_W + x;
      if (a[i] !== b[i]) continue;
      const c = pal.get(a[i]) ?? [0, 0, 0];
      for (let dy = 0; dy < S; dy++) {
        let o = ((y * S + dy) * WIDE_W + x * S) * 4;
        for (let dx = 0; dx < S; dx++, o += 4) {
          rgba[o] = c[0];
          rgba[o + 1] = c[1];
          rgba[o + 2] = c[2];
          rgba[o + 3] = 255;
        }
      }
    }
}

/**
 * The window's outline while it's dragged (loc_05978 XORs 0x0F into the
 * screen): over the map the canvas's colours are turned round instead.
 * `outline` is the outline XORed into a picture of zeros.
 */
export function invertOutline(rgba: Uint8ClampedArray, outline: Uint8Array, a: Uint8Array, b: Uint8Array): void {
  const S = WIDE_S;
  for (let i = 0; i < outline.length; i++) {
    if (!outline[i] || a[i] === b[i]) continue;
    const x = i % VIEW_W;
    const y = (i - x) / VIEW_W;
    for (let dy = 0; dy < S; dy++) {
      let o = ((y * S + dy) * WIDE_W + x * S) * 4;
      for (let dx = 0; dx < S; dx++, o += 4) {
        rgba[o] = 255 - rgba[o];
        rgba[o + 1] = 255 - rgba[o + 1];
        rgba[o + 2] = 255 - rgba[o + 2];
      }
    }
  }
}
