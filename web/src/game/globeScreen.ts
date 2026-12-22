/**
 * The map screen (SEE DUNE MAP) and the globe screen put together the way
 * the game does it: what goes into which of its screen buffers, in which
 * order, and when it reaches the screen. engine/globe.ts says what's shown
 * and what a click does; game/globeRender.ts draws the planet (the VGA
 * driver's entries 23, 24 and 29).
 *
 * The game draws into three 320×200 buffers (DS:0xDBD6 fb1, 0xDBD8 the
 * screen, 0xDBDE fb2); only the picture's 320×152 rows are kept here, the
 * command panel under it is game/panelRender.ts's.
 *
 * - Map: the frame (loc_05B69), the view (entry 29), the green cells, the
 *   places and you (loc_0633B, loc_05DCE, loc_06314), and for a while the
 *   box with the number of rallied troops (loc_05BB0, on the screen only).
 * - Globe: the picture in fb1 (@0xB827: ground 0xF0, the ring FRESK 2, the
 *   planet, the two frescoes FRESK 0 / 1), redrawn a row a tick into fb1 and
 *   copied to the screen at the end of each pass with the cursor on where
 *   you are (loc_0B98E), then turned a column. SEE RESULTS (loc_0B96B):
 *   the figures written under the frescoes, which slide apart; the bars grow
 *   on the screen (frame task @0xBE57). Leaving for the map, a rectangle
 *   grows from the point (loc_0BC99).
 *
 * The scripted parts (slides, zoom, turning back) are generators yielding
 * how many ticks of the game's 200.299 Hz timer to wait before the next
 * picture, so the UI can run them at the game's pace.
 */
import { figureAt, STATION_FIGURES } from "./stationFigure";
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { GameFont } from "../codecs/font";
import { blitSprite } from "./roomRender";
import { densityRows, drawDensity, drawMapView, type GameTablat, GlobeDrawer, type GlobeView, MAP_VIEW, patternLine, ROWS_STRIDE, SCREEN_W } from "./globeRender";
import type { GameMemory } from "../engine/memory";
import type { WorldMap } from "../engine/travel";
import {
  DENSITY_CAPTION,
  DENSITY_FRAME,
  DENSITY_LEGEND,
  DENSITY_LEGEND_BOX,
  DENSITY_TROOP_ICONS,
  DENSITY_VIEW,
  densityMarkers,
  densityTable,
  type DensityWindow,
  MAIN_VIEW_BOX,
  mainViewBox,
  ROUTE_LINE,
  routeLines,
  type TroopCounts,
} from "../engine/density";
import type { Frame, TroopMarker } from "../engine/mapTroops";
import type { TalkBox } from "../engine/troopTalk";
import type { EquipmentPanels } from "../engine/troopOrders";
import { PLACE_BOX_EDGE, PLACE_BOX_FILL, type PlaceBoxView, threeDigits, WATER_DROP } from "../engine/placeBox";
import { TROOP_BOX_EDGE, TROOP_BOX_FILL, type TroopBoxView } from "../engine/troopBox";
import {
  GLOBE_RECT,
  globeCursor,
  MAP_INFO_BOX,
  MAP_VIEW_ROWS_ABOVE,
  type MapMarker,
  type MapView,
  RESULT_BAR_MAX,
  RESULT_BARS,
  RESULT_ICONS,
  RESULT_LINES,
  RESULT_TITLES,
  type Results,
  turnTowards,
} from "../engine/globe";

export const VIEW_W = SCREEN_W;
export const VIEW_H = 152;
/** The game's timer (the PIT at 1193182 / 5957 Hz), the clock of every wait here. */
export const GAME_TICK_HZ = 200.299;

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

interface Rect {
  x0: number;
  y0: number;
  /** exclusive */
  x1: number;
  y1: number;
}
const WHOLE: Rect = { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H };
/** D834 while the map is up: the view's rectangle (DS:0x1482). */
const MAP_CLIP: Rect = { x0: MAP_VIEW.x0, y0: MAP_VIEW.y0, x1: MAP_VIEW.x1, y1: MAP_VIEW.y1 };

/** A sheet's pictures, decoded once. */
export class SheetArt {
  private cache = new Map<number, Sprite | null>();
  constructor(readonly file: SpriteFile) {}
  sprite(i: number): Sprite | null {
    let s = this.cache.get(i);
    if (s === undefined) {
      try {
        s = i < this.file.count ? decodeSprite(this.file.data, i) : null;
      } catch {
        s = null;
      }
      this.cache.set(i, s);
    }
    return s;
  }
  size(i: number): { w: number; h: number } | null {
    const s = this.sprite(i);
    return s ? { w: s.width, h: s.height } : null;
  }
}

function blit(fb: Uint8Array, s: Sprite | null, x: number, y: number, clip: Rect = WHOLE): void {
  if (!s) return;
  blitSprite(s, x, y, 0, 0, (px, py, c) => {
    if (px >= clip.x0 && py >= clip.y0 && px < clip.x1 && py < clip.y1) fb[py * VIEW_W + px] = c;
  });
}

function fill(fb: Uint8Array, r: Rect, c: number): void {
  for (let y = Math.max(0, r.y0); y < Math.min(VIEW_H, r.y1); y++) fb.fill(c, y * VIEW_W + Math.max(0, r.x0), y * VIEW_W + Math.min(VIEW_W, r.x1));
}

/** loc_0C551: a rectangle's outline, corners included. */
function outline(fb: Uint8Array, x0: number, y0: number, x1: number, y1: number, c: number): void {
  const set = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < VIEW_W && y < VIEW_H) fb[y * VIEW_W + x] = c;
  };
  for (let x = x0; x <= x1; x++) {
    set(x, y0);
    set(x, y1);
  }
  for (let y = y0; y <= y1; y++) {
    set(x0, y);
    set(x1, y);
  }
}

function copyRect(from: Uint8Array, to: Uint8Array, r: Rect): void {
  for (let y = Math.max(0, r.y0); y < Math.min(VIEW_H, r.y1); y++) {
    const a = y * VIEW_W + Math.max(0, r.x0);
    to.set(from.subarray(a, y * VIEW_W + Math.min(VIEW_W, r.x1)), a);
  }
}

/** A COMMAND string's bytes as the game prints them: to 0xFF, codes from 0x80 shown as 0x40. */
export function printCodes(raw: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === 0xff) break;
    out.push(c >= 0x80 ? 0x40 : c);
  }
  return out;
}

/**
 * The game's string printer: 0x0D goes back to the line's start `step`
 * rows down (10 in the tall font, 7 in the small); the glyph's cell is
 * filled with `bg`, or left as it is with null (colour word bh = 0, DN386
 * entry 7 @0x1ABD).
 */
export function drawText(fb: Uint8Array, font: GameFont, codes: number[], x0: number, y0: number, fg: number, bg: number | null, step: number, clip: Rect = WHOLE): void {
  let x = x0;
  let y = y0;
  for (const c of codes) {
    if (c === 0x0d) {
      x = x0;
      y += step;
      continue;
    }
    const w = font.widths[c & 0x7f] ?? 0;
    const rows = font.rows[c & 0x7f];
    for (let r = 0; r < font.height; r++)
      for (let k = 0; k < w; k++) {
        const px = x + k;
        const py = y + r;
        if (px < clip.x0 || py < clip.y0 || px >= clip.x1 || py >= clip.y1) continue;
        const on = k < 8 && !!(rows[r] & (0x80 >> k));
        if (on) fb[py * VIEW_W + px] = fg;
        else if (bg !== null) fb[py * VIEW_W + px] = bg;
      }
    x += w;
  }
}
export const TALL_STEP = 10;
export const SMALL_STEP = 7;

// ---------------------------------------------------------------------------
// The map screen.

/** loc_05B69: the frame round the view, four outlines (inclusive corners) from the inside out. */
const MAP_FRAME: readonly (readonly [number, number, number, number, number])[] = [
  [3, 3, 316, 148, 0xfc],
  [2, 2, 317, 149, 0xfa],
  [1, 1, 318, 150, 0xf8],
  [0, 0, 319, 151, 0xf6],
];

export interface MapArt {
  onmap: SheetArt;
  icones: SheetArt;
}

/**
 * The map screen's picture (what fb1 holds, ui_main_view_map_interface
 * @0x5A9A): the frame, the view of `cells` (the world map with the save's
 * bits) round `view`, and the markers (engine/globe.ts `mapMarkers`).
 */
export function drawMapScreen(fb: Uint8Array, art: MapArt, cells: Uint8Array, tab: GameTablat, view: MapView, markers: MapMarker[]): void {
  drawMapFrame(fb);
  drawMapView(fb, cells, tab, view.lon, view.lat - MAP_VIEW_ROWS_ABOVE);
  drawMarkers(fb, art, markers, MAP_CLIP);
}

/** The screen cleared to colour 0 and the frame round the view (loc_05B69). */
export function drawMapFrame(fb: Uint8Array): void {
  fb.fill(0);
  for (const [x0, y0, x1, y1, c] of MAP_FRAME) outline(fb, x0, y0, x1, y1, c);
}

function drawMarkers(fb: Uint8Array, art: MapArt, markers: MapMarker[], clip: Rect): void {
  for (const m of markers) {
    if (m.sheet === "STATION") {
      const { x, y } = figureAt(s16(m.x), s16(m.y));
      blit(fb, STATION_FIGURES[m.sprite & 1], x, y, clip);
      continue;
    }
    const sheet = m.sheet === "ONMAP" ? art.onmap : art.icones;
    const s = sheet.sprite(m.sprite);
    if (!s) continue;
    if (m.centred) blit(fb, s, s16(m.x) - (s.width >> 1), s16(m.y) - (s.height >> 1), clip);
    // loc_06314: the sprite's foot on the point, the subtraction in the low byte only
    else blit(fb, s, s16(m.x), (m.y & 0xff00) | ((m.y - s.height) & 0xff), clip);
  }
}

// ---------------------------------------------------------------------------
// The troops on the map (loc_06715): ONMAP figures in the game's particle
// list (DS:0x3CBE), drawn over the map's picture on the screen.

interface Figure {
  troop: number;
  frames: readonly Frame[];
  animated: boolean;
  /** +0x0D: the frame shown next */
  next: number;
  sprite: number;
  x: number;
  y: number;
  /** the first sprite's far corner, moved with it (the drawing order) */
  x2: number;
  y2: number;
  /** loc_0697C: the marker over a picked troop, stepped on every run of the task */
  marker?: boolean;
}

/**
 * The figures: put up as loc_0C5CF does (centred on the point by the first
 * frame's size, a moving one starting from a random frame), stepped by the
 * map's frame task (`tick` every MAP_TASK_TICKS: every fourth run each
 * animated figure takes its next frame and moves by its step, back to the
 * first after the last) and drawn nearest last (DS:0x2786 = 0xC835: by
 * x2 + y2, a tie the later one first).
 */
export class MapFigures {
  readonly list: Figure[] = [];
  private runs = 0;
  private picked: Figure | null = null;
  constructor(
    private readonly onmap: SheetArt,
    private readonly markers: TroopMarker[],
  ) {
    for (const m of markers) this.list.push(this.figure(m.troop, m.frames, m.start, m.x, m.y));
  }
  private figure(troop: number, frames: readonly Frame[], start: number, cx: number, cy: number): Figure {
    const s0 = frames[0][0];
    const size = this.onmap.size(s0) ?? { w: 0, h: 0 };
    const x = cx - (size.w >> 1);
    const y = cy - (size.h >> 1);
    return { troop, frames, animated: frames.length > 1, next: start, sprite: s0, x, y, x2: x + size.w, y2: y + size.h };
  }
  /**
   * loc_0697C / loc_069A3: the marker on the picked troop's figure, where
   * the troop stands (its slot round its place, or where it walks: the same
   * spot as its figure, loc_0686E), or none. The same troop and frames again
   * keep it as it is. False when the troop has no figure on the map.
   */
  setMarker(troop: number | null, frames: readonly Frame[] | null): boolean {
    if (this.picked && (troop === null || this.picked.troop !== troop || this.picked.frames !== frames)) this.picked = null;
    if (troop === null || !frames) return false;
    if (this.picked) return true;
    const m = this.markers.find((k) => k.troop === troop);
    if (!m) return false;
    // spawned showing its first picture, the next step shows the second
    this.picked = { ...this.figure(troop, frames, frames.length > 1 ? 1 : 0, m.x, m.y), marker: true };
    return true;
  }
  /** The figure of a troop, the marker left out. */
  figureOf(troop: number): Figure | null {
    return this.list.find((f) => f.troop === troop) ?? null;
  }
  private all(): Figure[] {
    return this.picked ? [...this.list, this.picked] : this.list;
  }
  /** loc_06B34 (DS:0x46F6 counts the runs); true when a figure changed. */
  tick(): boolean {
    this.runs = (this.runs + 1) & 0xff;
    let changed = false;
    const step = (f: Figure) => {
      if (!f.animated) return;
      if (f.next >= f.frames.length) f.next = 0;
      const [sprite, dx, dy] = f.frames[f.next++];
      f.sprite = sprite;
      f.x += dx;
      f.y += dy;
      f.x2 += dx;
      f.y2 += dy;
      changed = true;
    };
    if (this.picked) step(this.picked);
    if (this.runs & 3) return changed;
    for (const f of this.list) step(f);
    return changed;
  }
  /** The drawing order (the list is drawn smallest x2 + y2 first). */
  order(): Figure[] {
    const left = this.all().map((f, i) => ({ f, i }));
    const out: Figure[] = [];
    while (left.length) {
      let best = 0;
      for (let k = 1; k < left.length; k++) {
        const a = left[k].f.x2 + left[k].f.y2;
        const b = left[best].f.x2 + left[best].f.y2;
        if (a <= b) best = k;
      }
      out.push(left[best].f);
      left.splice(best, 1);
    }
    return out;
  }
  draw(fb: Uint8Array): void {
    for (const f of this.order()) blit(fb, this.onmap.sprite(f.sprite), f.x, f.y, MAP_CLIP);
  }
  /** The figure under (x, y), the one drawn last first. */
  at(x: number, y: number): Figure | null {
    const o = this.order();
    for (let i = o.length - 1; i >= 0; i--) {
      const f = o[i];
      if (f.marker) continue;
      const s = this.onmap.size(f.sprite);
      if (s && x >= f.x && y >= f.y && x < f.x + s.w && y < f.y + s.h) return f;
    }
    return null;
  }
}

// ---------------------------------------------------------------------------
// SEE SPICE DENSITY's window (loc_0542F).

export interface DensityArt extends MapArt {
  small: GameFont | null;
  /** MAP2.HSQ, decompressed */
  map2: Uint8Array;
}

/** What goes in the caption strip (loc_05692, loc_057AD): the window's title, or the place under the pointer. */
export type DensityCaption =
  | { kind: "title"; codes: number[]; inverted: boolean }
  | { kind: "place"; type: number[]; name: number[]; counts: TroopCounts | null; noTroops: number[] };

/** The rows' buffer (DS:0x4C60), kept between draws as the game keeps it. */
const densityBuf = new Uint8Array(ROWS_STRIDE * (DENSITY_VIEW.h + 1));

/**
 * The window over the map: the frame (ONMAP 0x8D), the view (the MAP2
 * rows, entry 42 through loc_057E5's table), the places and you inside it,
 * the caption strip, and the dotted box of what the map screen shows.
 * With a troop picked (its leader's box up, loc_0553E) the window marks
 * the troop instead of you and draws its route (loc_062F2, loc_0813E;
 * `route`: the prospectors' places picked, else to its +4).
 * Returns the place markers it drew (loc_05E6D looks among them).
 */
export function drawDensityWindow(
  fb: Uint8Array,
  art: DensityArt,
  tab: GameTablat,
  mem: GameMemory,
  map: WorldMap,
  w: DensityWindow,
  main: MapView,
  caption: DensityCaption,
  troop?: { t: number; route: readonly number[] | null },
  /** ours: how many times more of Dune the map screen shows (the dotted box grows with it) */
  zoom = 1,
): MapMarker[] {
  blit(fb, art.onmap.sprite(DENSITY_FRAME), w.x, w.y);
  const vx = w.x + DENSITY_VIEW.dx;
  const vy = w.y + DENSITY_VIEW.dy;
  const rows = densityRows(densityBuf, art.map2, tab, w.view.lon, w.view.lat, DENSITY_VIEW.w, DENSITY_VIEW.h);
  drawDensity(fb, densityBuf, densityTable(mem, w.mode), w.mode === "troops", vx, vy, DENSITY_VIEW.w, DENSITY_VIEW.h, rows.top);
  const clip: Rect = { x0: vx, y0: vy, x1: vx + DENSITY_VIEW.w, y1: vy + DENSITY_VIEW.h };
  const markers = densityMarkers(mem, map, w, troop?.t);
  drawMarkers(fb, art, markers, clip);
  if (troop)
    for (const l of routeLines(mem, map, w, troop.t, troop.route)) patternLine(fb, VIEW_W, l.x1, l.y1, l.x2, l.y2, ROUTE_LINE.colour, ROUTE_LINE.pattern, clip);
  drawDensityCaption(fb, art, w, caption);
  const box = mainViewBox(map, w, main, zoom);
  if (box) {
    const c = MAIN_VIEW_BOX.colour;
    const p = MAIN_VIEW_BOX.pattern;
    const all = { x0: 0, y0: 0, x1: VIEW_W, y1: VIEW_H };
    patternLine(fb, VIEW_W, box.x1, box.y1, box.x2, box.y1, c, p, all);
    patternLine(fb, VIEW_W, box.x1, box.y2, box.x2, box.y2, c, p, all);
    patternLine(fb, VIEW_W, box.x1, box.y1, box.x1, box.y2, c, p, all);
    patternLine(fb, VIEW_W, box.x2, box.y1, box.x2, box.y2, c, p, all);
  }
  return markers.filter((m) => m.place);
}

/** loc_05605 + loc_0563E / loc_05692: the strip filled 0xF5, then its text (small font). */
export function drawDensityCaption(fb: Uint8Array, art: DensityArt, w: DensityWindow, caption: DensityCaption): void {
  const c = DENSITY_CAPTION;
  fill(fb, { x0: w.x + c.x0, y0: w.y + c.y0, x1: w.x + c.x1, y1: w.y + c.y1 }, 0xf5);
  const font = art.small;
  if (!font) return;
  const tx = w.x + c.x0;
  const ty = w.y + c.y0;
  const width = (codes: number[]) => codes.reduce((n, k) => n + (font.widths[k & 0x7f] ?? 0), 0);
  if (caption.kind === "title") {
    // loc_057AD: the pointer on the strip redraws the title 0xFEF5 (the legend stays)
    const [fg, bg] = caption.inverted ? [0xf5, 0xfe] : [0xfe, 0xf5];
    drawText(fb, font, caption.codes, tx, ty, fg, bg, SMALL_STEP);
    if (w.mode !== "spice") return;
    // the legend: '-', the 16 shades, '+'
    const L = DENSITY_LEGEND;
    drawText(fb, font, [0x2d], w.x + L.minus, ty, 0xfe, 0xf5, SMALL_STEP);
    drawText(fb, font, [0x2b], w.x + L.minus + width([0x2d]) + L.plusGap, ty, 0xfe, 0xf5, SMALL_STEP);
    blit(fb, art.onmap.sprite(L.bar.sprite), w.x + L.bar.x, w.y + L.bar.y);
    blit(fb, art.onmap.sprite(L.end.sprite), w.x + L.end.x, w.y + L.end.y);
    return;
  }
  drawText(fb, font, caption.type, tx, ty, 0xfe, 0xf5, SMALL_STEP);
  drawText(fb, font, caption.name, tx + width(caption.type), ty, 0xfe, 0xf5, SMALL_STEP);
  if (!caption.counts) return;
  const I = DENSITY_TROOP_ICONS;
  let x = w.x + I.x;
  const { spice, army, ecology } = caption.counts;
  if (!spice && !army && !ecology) {
    drawText(fb, font, caption.noTroops, x, ty, 0xfb, 0xf5, SMALL_STEP);
    return;
  }
  // [DBE4] − 3: the figures in 0xFB
  [spice, army, ecology].forEach((n, k) => {
    if (!n) return;
    blit(fb, art.onmap.sprite(I.sprite + k), x, ty);
    drawText(fb, font, [0x3a, (n + 0x30) & 0xff], x + 6, ty, 0xfb, 0xf5, SMALL_STEP);
    x += I.step;
  });
}

/** loc_0578B: the shade under the pointer boxed on the legend (DN386 entry 43: an outline xor 0x0F, kept within 4…316 × 4…148). */
export function xorLegendBox(fb: Uint8Array, w: { x: number; y: number }, shade: number): void {
  const B = DENSITY_LEGEND_BOX;
  xorOutline(fb, w.x + B.x + B.step * shade, w.y + B.y, B.w, B.h);
}

/** DN386 entry 43 (@0x3630): a w × h outline, every pixel xor 0x0F (the drag outline too). */
export function xorOutline(fb: Uint8Array, x: number, y: number, w: number, h: number): void {
  const cl = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  let x1 = x;
  let x2 = x + w - 1;
  let y1 = y;
  let y2 = y + h;
  x1 = cl(x1, 4, 0x13c);
  x2 = cl(x2, 4, 0x13c);
  y1 = cl(y1, 4, 0x94);
  y2 = cl(y2, 4, 0x94);
  const n = x2 - x1 + 1;
  const inner = y2 - y1 - 2;
  const at = (px: number, py: number) => {
    if (py >= 0 && py < VIEW_H && px >= 0 && px < VIEW_W) fb[py * VIEW_W + px] ^= 0x0f;
  };
  for (let i = 0; i < n; i++) at(x1 + i, y1);
  let row = y1;
  if (inner > 0) {
    for (let i = 0; i < inner; i++) at(x1 + n - 1, ++row);
    row++;
  }
  for (let i = 0; i < n; i++) at(x1 + n - 1 - i, row);
  if (inner > 0) for (let i = 0; i < inner; i++) at(x1, --row);
}

/** loc_05BB0: the box over the map (drawn on the screen, so it goes when fb1 is copied back). */
export function drawMapInfo(fb: Uint8Array, tall: GameFont, codes: number[]): void {
  const b = MAP_INFO_BOX;
  fill(fb, { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, b.fill);
  outline(fb, b.x0, b.y0, b.x1 - 1, b.y1 - 1, b.edge);
  drawText(fb, tall, codes, b.textX, b.textY, b.ink, null, TALL_STEP);
}

/** The strings a place's box draws (COMMAND codes). */
export interface PlaceBoxText {
  type: number[];
  name: number[];
  water: number[];
  noWindtrap: number[];
  battle: number[];
  equipment: number[];
  none: number[];
}

/**
 * loc_0600E: a place's box (engine/placeBox.ts `placeBoxView`): filled and
 * edged (loc_07B1B), its type and name in the tall font (0x9A, 0x96), the
 * water in the small one (0x90), "Battle:" / "Equipment:" (0x9A) and their
 * pictures from ONMAP; the strings on the box's colour (ch = DS:0x1671).
 */
/** DN386's second table, 6 (@0x37E4): a box opens in this many outlines, 3 ticks each. */
export const BOX_STEPS = 15;
export const BOX_STEP_TICKS = 3;
/** Outline `step` (1–15) of a box opening from (x, y) to `r`: a sixteenth more of the way and of its size each time. */
export function growingBox(x: number, y: number, r: { x0: number; y0: number; x1: number; y1: number }, step: number): { x: number; y: number; w: number; h: number } {
  const part = (d: number) => (d < 0 ? -(-d >> 4) : d >> 4) * step;
  return { x: x + part(r.x0 - x), y: y + part(r.y0 - y), w: part(r.x1 - r.x0), h: part(r.y1 - r.y0) };
}

export function drawPlaceBox(fb: Uint8Array, onmap: SheetArt, tall: GameFont, smallFont: GameFont | null, v: PlaceBoxView, t: PlaceBoxText): void {
  const small = smallFont ?? tall;
  const r = v.rect;
  fill(fb, r, PLACE_BOX_FILL);
  outline(fb, r.x0, r.y0, r.x1 - 1, r.y1 - 1, PLACE_BOX_EDGE);
  const bg = PLACE_BOX_FILL;
  drawText(fb, tall, t.type, v.type.x, v.type.y, 0x9a, bg, TALL_STEP);
  drawText(fb, tall, t.name, v.name.x, v.name.y, 0x96, bg, TALL_STEP);
  const w = v.water;
  if (w) {
    drawText(fb, small, w.amount === null ? t.water : [...t.water, ...threeDigits(w.amount)], w.x, w.y, 0x90, bg, SMALL_STEP);
    for (const d of w.drops) blit(fb, onmap.sprite(WATER_DROP), d.x, d.y);
    if (w.noWindtrap) drawText(fb, small, t.noWindtrap, w.noWindtrap.x, w.noWindtrap.y, 0x90, bg, SMALL_STEP);
  }
  if (v.battle) {
    drawText(fb, tall, t.battle, v.battle.x, v.battle.y, 0x9a, bg, TALL_STEP);
    blit(fb, onmap.sprite(v.battle.sprite), v.battle.at.x, v.battle.at.y);
  }
  const e = v.equipment;
  if (e) {
    drawText(fb, tall, t.equipment, e.x, e.y, 0x9a, bg, TALL_STEP);
    if (e.items) for (const p of e.items) blit(fb, onmap.sprite(p.sprite), p.x, p.y);
    else drawText(fb, tall, t.none, e.none.x, e.none.y, 0x9a, bg, TALL_STEP);
  }
}

/**
 * loc_078E9: a troop's box (engine/troopBox.ts): filled 0xF0, edged 0xFB,
 * its lines in the small font on 0xF0 (`texts`, one per line of the view),
 * its equipment's ONMAP pictures or "none".
 */
export function drawTroopBox(fb: Uint8Array, onmap: SheetArt, small: GameFont, v: TroopBoxView, texts: number[][], none: number[]): void {
  const r = v.rect;
  fill(fb, r, TROOP_BOX_FILL);
  outline(fb, r.x0, r.y0, r.x1 - 1, r.y1 - 1, TROOP_BOX_EDGE);
  v.lines.forEach((l, i) => drawText(fb, small, texts[i] ?? [], l.x, l.y, l.ink, TROOP_BOX_FILL, SMALL_STEP));
  const e = v.equipment;
  if (e.items) for (const p of e.items) blit(fb, onmap.sprite(p.sprite), p.x, p.y);
  else drawText(fb, small, none, e.none.x, e.none.y, 0x96, TROOP_BOX_FILL, SMALL_STEP);
}

/** What a troop leader's box shows (engine/troopTalk.ts `talkBox`). */
export interface TroopTalkView {
  box: TalkBox;
  /** the line, already cut to the text's width (codes) */
  lines: number[][];
  /** the equipment pictures (equipmentLayout), [] for "none", null when the line isn't a report */
  equipment: { sprite: number; x: number; y: number }[] | null;
  /** COMMAND 0x69 "none" */
  none: number[];
  /** loc_080DF: the words elsewhere in their place (the prompt while a destination is picked) */
  at?: { y: number; height: number };
}

/**
 * loc_079EE / loc_07C02: a troop leader's box over the map: filled 0xFB,
 * edged 0xF5, the face's square (0xE4 in a 0xF5 edge; the face itself goes
 * on the RGBA picture), the line in the tall font from DS:0x2244, and for a
 * report the troop's equipment (loc_07E1E: ONMAP pictures, or "none").
 */
export function drawTroopTalk(fb: Uint8Array, onmap: SheetArt, tall: GameFont, v: TroopTalkView): void {
  const b = v.box;
  fill(fb, { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 }, b.fill);
  outline(fb, b.x0, b.y0, b.x1 - 1, b.y1 - 1, b.edge);
  const f = b.face;
  fill(fb, { x0: f.x0, y0: f.y0, x1: f.x1, y1: f.y1 }, f.fill);
  outline(fb, f.x0, f.y0, f.x1 - 1, f.y1 - 1, f.edge);
  const t = b.text;
  const ty = v.at?.y ?? t.y;
  const clip = { x0: t.x, y0: ty, x1: t.x + t.width, y1: ty + (v.at?.height ?? t.height) };
  v.lines.forEach((line, i) => drawText(fb, tall, line, t.x, ty + i * TALL_STEP, t.ink, null, TALL_STEP, clip));
  if (!v.equipment) return;
  const e = b.equipment;
  if (!v.equipment.length) drawText(fb, tall, v.none, e.x + 0x0c, e.y + 5, t.ink, null, TALL_STEP);
  for (const p of v.equipment) blit(fb, onmap.sprite(p.sprite), p.x, p.y);
}

/** MODIFY EQUIPMENT's panels (engine/troopOrders.ts `equipmentPanels`) and what goes in them. */
export interface EquipmentView {
  panels: EquipmentPanels;
  /** the troop's row at the leader's box's equipment spot (null: "none") */
  troop: { sprite: number; x: number; y: number }[] | null;
  /** where the troop's row starts (its "none" goes 0x0C / 5 from it) */
  troopAt: { x: number; y: number };
  /** the place's unused row (null: "none") */
  place: { sprite: number; x: number; y: number }[] | null;
  /** COMMAND 0x6F "  Sietch:" / "(unused eqp.)" */
  label: number[];
  /** COMMAND 0x69 "none" */
  none: number[];
}

/**
 * loc_07D0C: the two panels (loc_07B1B: filled, edged) drawn on the
 * screen; the troop's row in 0xF0 (loc_07E1E), the place's from 0x50 in
 * with the label at 8 in (colour word 0x1E19), its y 5 lower when the
 * place has nothing (loc_07E3D moves bx for "none" and the label is drawn
 * after it).
 */
export function drawEquipmentPanels(fb: Uint8Array, onmap: SheetArt, tall: GameFont, v: EquipmentView): void {
  const { troop: tp, place: pp, row, label } = v.panels;
  fill(fb, tp, tp.fill);
  outline(fb, tp.x0, tp.y0, tp.x1 - 1, tp.y1 - 1, tp.edge);
  fill(fb, pp, pp.fill);
  outline(fb, pp.x0, pp.y0, pp.x1 - 1, pp.y1 - 1, pp.edge);
  if (v.troop) for (const p of v.troop) blit(fb, onmap.sprite(p.sprite), p.x, p.y);
  else drawText(fb, tall, v.none, v.troopAt.x + 0x0c, v.troopAt.y + 5, 0xf0, null, TALL_STEP);
  if (v.place) for (const p of v.place) blit(fb, onmap.sprite(p.sprite), p.x, p.y);
  else drawText(fb, tall, v.none, row.x + 0x0c, row.y + 5, pp.ink, pp.fill, TALL_STEP);
  drawText(fb, tall, v.label, label.x, v.place ? label.y : label.y + 5, pp.ink, pp.fill, TALL_STEP);
}

// ---------------------------------------------------------------------------
// The globe screen.

/** draw_globe_side_decorations: the frescoes 106 wide, the right one from 214. */
const FRESCO_RIGHT = 214;
/** loc_0B96B / loc_0B915: the frescoes move 16 pixels a picture. */
const FRESCO_STEP = 16;
/** …and stop once 96 pixels out (the compare's −106 is sign-extended). */
const FRESCO_OPEN = -106;
/** How long each of those pictures stays (ours: the game draws them as fast as the machine goes). */
export const SLIDE_TICKS = 6;
/** One step of turning back towards you (ours, the same reason). */
export const TURN_TICKS = 12;
/** loc_0BD00: each step of the growing rectangle waits 10 ticks (DN386 entry 30). */
export const ZOOM_TICKS = 10;
const ZOOM_STEPS = 8;
const ZOOM_COLOUR = 7;
/** The frame task @0xBE57: the bars move every 12 ticks (engine/globe.ts RESULT_BAR_TICKS). */
const BAR_STEP = 0x37;
const BAR_CAP = 0x39;
const CURSOR = 0x36;

export interface GlobeArt {
  fresk: SheetArt;
  icones: SheetArt;
  tall: GameFont | null;
  small: GameFont | null;
}

/** The results' strings (engine/globe.ts `resultCodes` + `titleCodes`), keyed by string number. */
export type ResultTexts = Map<number, number[]>;

export class GlobeScreen {
  /** fb1: where the globe is drawn, a row a tick */
  readonly fb1 = new Uint8Array(VIEW_W * VIEW_H);
  /** what's shown */
  readonly screen = new Uint8Array(VIEW_W * VIEW_H);
  /** fb2: the results' picture without the frescoes, for the slide */
  private fb2 = new Uint8Array(VIEW_W * VIEW_H);
  readonly drawer: GlobeDrawer;
  /** DS:0xDD02 ≠ 0: SEE RESULTS is on (the globe in its results colours) */
  results = false;
  /** DS:0xDD0F: how far the frescoes have slid (0 closed) */
  fresco = 0;
  /** the bars (DS:0xDD11… targets, DD17… now), only while the results are up */
  bars: { now: number[]; target: number[]; trends: number[] } | null = null;
  /** where the cursor was last drawn (null: none) */
  cursor: { x: number; y: number } | null = null;

  constructor(
    readonly art: GlobeArt,
    readonly globdata: Uint8Array,
    readonly cells: Uint8Array,
    readonly view: GlobeView,
    /** where you are (the cursor) */
    readonly you: () => MapView,
  ) {
    this.drawer = new GlobeDrawer(globdata);
  }

  private frescoes(fb: Uint8Array): void {
    blit(fb, this.art.fresk.sprite(0), this.fresco, 0);
    blit(fb, this.art.fresk.sprite(1), FRESCO_RIGHT - this.fresco, 0);
  }

  /** The ground, the ring and the planet (in its usual colours). */
  private ground(fb: Uint8Array): void {
    fb.fill(0xf0);
    blit(fb, this.art.fresk.sprite(2), 91, 20);
    this.drawer.drawAll(fb, this.cells, this.view, false);
  }

  /** @0xB827: the first picture (the game shows fb1 with transition 0). */
  open(): void {
    this.results = false;
    this.bars = null;
    this.ground(this.fb1);
    this.fresco = 0;
    this.frescoes(this.fb1);
    this.screen.set(this.fb1);
  }

  /** loc_0B98E: the globe so far onto the screen, the cursor on where you are, then on by a column. */
  show(): void {
    copyRect(this.fb1, this.screen, GLOBE_RECT);
    const you = this.you();
    const c = globeCursor(this.globdata, this.view, you.lon, you.lat);
    this.cursor = null;
    if (c && c.x !== 0) {
      const s = this.art.icones.sprite(CURSOR);
      if (s) blit(this.screen, s, c.x, (c.y - s.height) & 0xff);
      this.cursor = c;
    }
    this.view.rotate(1);
  }

  /** loc_0B98B: the whole globe again at once, shown (after a button or a turn). */
  redraw(): void {
    this.drawer.drawAll(this.fb1, this.cells, this.view, this.results);
    this.show();
  }

  /** The frame task loc_0B9AE (every tick): the next row; true when a pass ended and was shown. */
  tick(): boolean {
    if (!this.drawer.row(this.fb1, this.cells, this.view, this.results)) return false;
    this.show();
    return true;
  }

  /** loc_0BA9E: turn back towards where you are, a step at a time. */
  *turnHome(): Generator<number> {
    const you = this.you();
    for (;;) {
      const more = turnTowards(this.view, you.lon, you.lat);
      this.redraw();
      yield TURN_TICKS;
      if (!more) return;
    }
  }

  /** loc_0BC99: the rectangle growing from (x, y) to the globe's edges before the map opens. */
  *zoom(x: number, y: number): Generator<number> {
    let x0 = x;
    let y0 = y;
    let x1 = x + 2;
    let y1 = y + 1;
    for (let i = 0; i < ZOOM_STEPS; i++) {
      x0 = Math.max(x0 - 4, GLOBE_RECT.x0);
      y0 = Math.max(y0 - 2, GLOBE_RECT.y0);
      x1 = Math.min(x1 + 4, GLOBE_RECT.x1);
      y1 = Math.min(y1 + 2, GLOBE_RECT.y1);
      outline(this.screen, x0, y0, x1 - 1, y1 - 1, ZOOM_COLOUR);
      yield ZOOM_TICKS;
      copyRect(this.fb1, this.screen, { x0: x0 + 1, y0: y0 + 1, x1: x1 - 1, y1: y1 - 1 });
    }
  }

  /**
   * loc_0B96B, SEE RESULTS: the figures (results_draw_text_and_icones
   * @0xBE1D) under the frescoes, which slide apart; then the globe in the
   * results colours. The bars start once it's open (`barsTick`).
   */
  *openResults(r: Results, texts: ResultTexts): Generator<number> {
    this.ground(this.fb1);
    this.writeResults(this.fb1, texts);
    this.fb2.set(this.fb1);
    this.fresco = 0;
    do {
      this.fb1.set(this.fb2);
      this.frescoes(this.fb1);
      this.screen.set(this.fb1);
      yield SLIDE_TICKS;
      this.fresco -= FRESCO_STEP;
    } while (this.fresco > FRESCO_OPEN);
    this.results = true;
    this.bars = { now: [0, 0, 0, 0, 0, 0], target: r.bars.slice(), trends: r.trends.slice() };
    this.redraw();
  }

  /** loc_0B961 → loc_0B915, STANDARD VISION: the frescoes slide back over the figures. */
  *closeResults(): Generator<number> {
    this.bars = null;
    do {
      this.fresco += FRESCO_STEP;
      this.frescoes(this.screen);
      yield SLIDE_TICKS;
    } while (this.fresco < 0);
    this.fresco = 0;
    this.frescoes(this.fb1);
    this.results = false;
    this.redraw();
  }

  /** @0xBE1D's drawing: the two banners, the day and the charisma, the figures and their titles. */
  private writeResults(fb: Uint8Array, texts: ResultTexts): void {
    for (const [i, x, y] of RESULT_ICONS) blit(fb, this.art.fresk.sprite(i), x, y);
    const { tall, small } = this.art;
    if (tall)
      for (const [str, x, y, ink] of RESULT_TITLES) {
        const codes = texts.get(str);
        if (codes) drawText(fb, tall, codes, x, y, ink, 0xf0, TALL_STEP);
      }
    if (small)
      for (const [str, x, y, ink] of RESULT_LINES) {
        const codes = texts.get(str);
        if (codes) drawText(fb, small, codes, x, y, ink, 0xf0, SMALL_STEP);
      }
  }

  /**
   * The frame task @0xBE57 (every 12 ticks): each bar a pixel towards its
   * height, on the screen; once there, the arrow saying how it went.
   * Returns true when it drew something.
   */
  barsTick(): boolean {
    const b = this.bars;
    if (!b) return false;
    let drew = false;
    for (let i = 0; i < 6; i++) {
      if (b.now[i] === b.target[i]) continue;
      drew = true;
      b.now[i] += b.now[i] < b.target[i] ? 1 : -1;
      const v = Math.min(b.now[i], RESULT_BAR_MAX);
      const [x, foot] = RESULT_BARS[i];
      blit(this.screen, this.art.icones.sprite(BAR_STEP + (i & 1)), x, foot - v);
      blit(this.screen, this.art.icones.sprite(BAR_CAP), x, foot - v - 10);
      if (b.now[i] === b.target[i] && this.art.small) drawText(this.screen, this.art.small, [b.trends[i] & 0x7f], x + 4, foot - v - 10, i & 1 ? 0x25 : 0x3f, null, SMALL_STEP);
    }
    return drew;
  }
}

// ---------------------------------------------------------------------------
// Colours.

/** The VGA BIOS palette's first 32 entries (6-bit): the 16 EGA colours and the grey ramp. */
const VGA_DEFAULT: readonly (readonly [number, number, number])[] = [
  [0, 0, 0], [0, 0, 42], [0, 42, 0], [0, 42, 42], [42, 0, 0], [42, 0, 42], [42, 21, 0], [42, 42, 42],
  [21, 21, 21], [21, 21, 63], [21, 63, 21], [21, 63, 63], [63, 21, 21], [63, 21, 63], [63, 63, 21], [63, 63, 63],
  [0, 0, 0], [5, 5, 5], [8, 8, 8], [11, 11, 11], [14, 14, 14], [17, 17, 17], [20, 20, 20], [24, 24, 24],
  [28, 28, 28], [32, 32, 32], [36, 36, 36], [40, 40, 40], [45, 45, 45], [50, 50, 50], [56, 56, 56], [63, 63, 63],
];
const dac = (v: number) => Math.floor((v * 255) / 63);

/**
 * The colours while the map or the globe is up: the DAC keeps what the
 * last files set, so from the bottom: the VGA defaults (0x10–0x13, the
 * lowest ground, are set by no file), the throne room's POR.HSQ, PERS.HSQ's
 * 0xE0–0xEF (the cursor), the scene you came from, then ONMAP.HSQ (the map's
 * own) and, for the globe, FRESK.HSQ.
 */
export function globePalette(p: { por?: Pal; pers?: Pal; scene?: Pal; onmap?: Pal; fresk?: Pal }): Map<number, RGB> {
  const out = new Map<number, RGB>();
  VGA_DEFAULT.forEach(([r, g, b], i) => out.set(i, [dac(r), dac(g), dac(b)]));
  const lay = (m: Pal, keep: (k: number) => boolean = () => true) => {
    if (m) for (const [k, c] of m) if (keep(k)) out.set(k, c);
  };
  lay(p.por);
  lay(p.pers, (k) => k >= 0xe0 && k < 0xf0);
  lay(p.scene);
  lay(p.onmap);
  lay(p.fresk);
  return out;
}
type Pal = Map<number, RGB> | null | undefined;

/** A 320×152 picture of palette indices as RGBA. */
export function viewRgba(fb: Uint8Array, palette: Map<number, RGB>): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(VIEW_W * VIEW_H * 4));
  for (let i = 0; i < VIEW_W * VIEW_H; i++) {
    const c = palette.get(fb[i]) ?? [0, 0, 0];
    out[4 * i] = c[0];
    out[4 * i + 1] = c[1];
    out[4 * i + 2] = c[2];
    out[4 * i + 3] = 255;
  }
  return out;
}
