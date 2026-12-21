/**
 * SEE SPICE DENSITY (the map screen's menu, loc_053F1), CD v3.7: a window
 * over the map (ONMAP 0x8D, 170 × 108, at DS:0x11C1 / 0x11C3, first at
 * (75, 15)) with a view of Dune one cell a pixel, 160 × 89, drawn from
 * MAP2.HSQ instead of MAP.HSQ (resource 0x3A: every map cell's spice
 * field, 1–76, 0 = none). DN386 entry 42 colours each field through a
 * 256-entry table built here (loc_057E5):
 *
 *   SPICE DENSITY (DS:0x4722 = 0): a field you haven't found is 0x70 (grey,
 *     like the field edges and the cells without spice); a place you've
 *     found but not prospected (+0x0A & 0x40 clear) 0x75 (0x78 in the grey
 *     display mode, DS:0x2942 bit 1); a prospected one 0x50 + its density
 *     (+0x12) / 16, the ONMAP ramp from dark to bright yellow.
 *   TROOP OCCUPATION (DS:0x4722 = 0xFF, a click on the caption): per place
 *     your troops there or on their way (loc_06639, loc_05728) counted by
 *     what they do: spice (jobs 0, 1, 3), the army (4–7), ecology (8–11),
 *     "awaiting orders" (2) not at all; four 2-bit colours a row
 *     (loc_0586E), 0x71 none, 0x72 spice, 0x73 army, 0x74 ecology, so a
 *     field with two kinds is striped.
 *
 * Opening it first gives back to the Fremen the fields of a region whose
 * fortresses have all been taken (loc_05584, DS:0x115A).
 *
 * The record fields used: +0 region, +8 appearance, +9 its first troop,
 * +0x0A status (0x80 not found, 0x40 prospected, 0x10 visited, 0x08
 * taken), +0x10 the spice field, +0x11 the spice there, +0x12 density.
 */
import type { GameMemory } from "./memory";
import { locations, type LocationRec } from "./world";
import { TROOP_BASE, TROOP_SIZE } from "./troops";
import type { WorldMap } from "./travel";
import { type MapMarker, type MapView, placeClass, placeMarkers, viewPos, youMarker } from "./globe";

/** DS:0x4722: what the window shows. */
export type DensityMode = "spice" | "troops";

/** loc_057E5's colours. */
export const DENSITY_NONE = 0x70;
export const DENSITY_UNPROSPECTED = 0x75;
export const DENSITY_UNPROSPECTED_GREY = 0x78;
export const DENSITY_RAMP = 0x50;
/** entry 42 in TROOP OCCUPATION: (pattern & 3) + 0x71. */
export const OCCUPATION_BASE = 0x71;

/** Where your troops at a place work (loc_05728's bl, ch, cl). */
export interface TroopCounts {
  spice: number;
  army: number;
  ecology: number;
}

/** The last troop record loc_06639 looks at (DS:0xFBB, so troops 1–67). */
const TROOPS_END = 0xfbb;

/** loc_05728: count a troop that's yours (+3 < 0x80, the carry from loc_06906 / the cmp). */
function count(c: TroopCounts, occupation: number): void {
  if (occupation >= 0x80) return;
  const job = occupation & 0x0f;
  if (job === 2) return;
  const kind = job >> 2;
  if (kind === 0) c.spice = (c.spice + 1) & 0xff;
  else if (kind === 1) c.army = (c.army + 1) & 0xff;
  else c.ecology = (c.ecology + 1) & 0xff;
}

/**
 * loc_06639 with loc_05728: the troops at `l` (its +9, then each one's +1,
 * loc_06603) and every troop on its way there (+3 & 0x40; going to +4, or
 * to +0x0C when +3 & 3 = 3).
 */
export function troopCounts(mem: GameMemory, l: LocationRec): TroopCounts {
  const c: TroopCounts = { spice: 0, army: 0, ecology: 0 };
  let id = mem.u8(l.ds + 9);
  for (let guard = 0; id && guard < 68; guard++) {
    const t = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(t, TROOP_SIZE)) break;
    count(c, mem.u8(t + 3));
    id = mem.u8(t + 1);
  }
  for (let t = TROOP_BASE; t < TROOPS_END; t += TROOP_SIZE) {
    const occ = mem.u8(t + 3);
    if (!(occ & 0x40)) continue;
    const to = (occ & 3) === 3 ? mem.u16(t + 0x0c) : mem.u16(t + 4);
    if (to === l.ds) count(c, occ);
  }
  return c;
}

/**
 * loc_0586E: the 2-bit colours for a place's troops, one a row (entry 42
 * shows the low two bits, then turns the byte by two each row): 0 none,
 * 1 spice, 2 army, 3 ecology; when two kinds are there the stripes lean
 * to the one with more.
 */
export function occupationPattern(c: TroopCounts): number {
  const { spice: bl, army: ch, ecology: cl } = c;
  const k = (bl ? 1 : 0) + (ch ? 2 : 0) + (cl ? 4 : 0);
  switch (k) {
    case 0:
      return 0x00;
    case 1:
      return 0x55;
    case 2:
      return 0xaa;
    case 3:
      return bl === ch ? 0x66 : bl < ch ? 0x9a : 0x65;
    case 4:
      return 0xff;
    case 5:
      return bl === cl ? 0x77 : bl < cl ? 0xdf : 0x75;
    case 6:
      return ch === cl ? 0xbb : ch < cl ? 0xef : 0xba;
    default:
      if (bl < ch) return ch < cl ? 0xde : 0x9b;
      return bl < cl ? 0x7b : 0x67;
  }
}

/** loc_057E5: entry 42's table, a colour (or a pattern) per spice field. */
export function densityTable(mem: GameMemory, mode: DensityMode, grey = false): Uint8Array {
  const t = new Uint8Array(256).fill(DENSITY_NONE);
  for (const l of locations(mem)) {
    const status = mem.u8(l.ds + 0x0a);
    if (status & 0x80) continue;
    const field = mem.u8(l.ds + 0x10);
    if (mode === "troops") t[field] = occupationPattern(troopCounts(mem, l));
    else if (status & 0x40) t[field] = DENSITY_RAMP + (mem.u8(l.ds + 0x12) >> 4);
    else t[field] = grey ? DENSITY_UNPROSPECTED_GREY : DENSITY_UNPROSPECTED;
  }
  return t;
}

/** Arrakeen's region gets field 0x42 too when it changes hands (loc_055C0). */
const EXTRA_FIELD_REGION = 7;
const EXTRA_FIELD = 0x42;

/**
 * loc_05584, when the window opens: DS:0x115A holds a bit per region where
 * a fortress was just taken (loc_07443: bit region − 1). For each, if every
 * fortress of the region (appearance ≥ 0x28) has been taken (+0x0A & 8),
 * the Harkonnens' cells (bits 0x30) of the region's fields become the
 * Fremen's (0x20): on the map and in the save's map bits. Returns the
 * regions changed.
 */
export function regionsWon(mem: GameMemory, cells: Uint8Array, map2: Uint8Array): number[] {
  const pending = mem.u16(0x115a);
  if (!pending) return [];
  mem.set16(0x115a, 0);
  const done: number[] = [];
  const ls = locations(mem);
  for (let cl = 12; cl >= 1; cl--) {
    const region = 13 - cl;
    if (!(pending & (1 << (region - 1)))) continue;
    const here = ls.filter((l) => l.region === region);
    // loc_05D36: carry clear for a fortress not taken yet
    if (here.some((l) => mem.u8(l.ds + 8) >= 0x28 && !(mem.u8(l.ds + 0x0a) & 8))) continue;
    const fields = here.map((l) => mem.u8(l.ds + 0x10));
    if (region === EXTRA_FIELD_REGION) fields.push(EXTRA_FIELD);
    for (const f of fields) giveBack(mem, cells, map2, f);
    done.push(region);
  }
  return done;
}

/** "map_func" @0x55DD: every MAP2 cell of field `f` held by the Harkonnens (0x30) loses bit 0x10. */
function giveBack(mem: GameMemory, cells: Uint8Array, map2: Uint8Array, f: number): void {
  if (!f) return;
  const bits = mem.mapBits();
  const n = Math.min(cells.length, map2.length);
  for (let i = 0; i < n; i++) {
    if (map2[i] !== f || (cells[i] & 0x30) !== 0x30) continue;
    cells[i] &= 0xef;
    if (bits && i >> 2 < bits.length) {
      const shift = 6 - 2 * (i & 3);
      bits[i >> 2] = (bits[i >> 2] & ~(3 << shift)) | (((cells[i] >> 4) & 3) << shift);
    }
  }
}

// ---------------------------------------------------------------------------
// The window.

/** DS:0x11C1 / 0x11C3 as the game starts. */
export const DENSITY_START = { x: 75, y: 15 };
/** ONMAP 0x8D, the window's frame. */
export const DENSITY_FRAME = 0x8d;
export const DENSITY_SIZE = { w: 0xaa, h: 0x6c };
/** DS:0x46E3: the view inside, from the window's corner. */
export const DENSITY_VIEW = { dx: 5, dy: 7, w: 0xa0, h: 0x59 };
/** loc_05605: the caption strip (filled 0xF5), from the window's corner, right / bottom excluded. */
export const DENSITY_CAPTION = { x0: 6, y0: 0x62, x1: 0xaa - 6, y1: 0x6c - 2 };
/** The legend: '-' at x + 0x59, '+' 0x41 after it (font), ONMAP 0x80 (the 16 shades) and 0x81 (loc_0563E). */
export const DENSITY_LEGEND = { minus: 0x59, plusGap: 0x41, bar: { x: 0x5f, y: 0x63, sprite: 0x80 }, end: { x: 0x9b, y: 0x63, sprite: 0x81 } };
/** loc_0578B: the shade under the pointer, boxed (5 × 7, xor) on the legend from x + 0x5E, 4 a shade. */
export const DENSITY_LEGEND_BOX = { x: 0x5e, y: 0x62, step: 4, w: 5, h: 7 };
/** loc_05692: the troop icons in the caption (ONMAP 0x82 spice, 0x83 army, 0x84 ecology), 0x12 apart from x + 0x71. */
export const DENSITY_TROOP_ICONS = { x: 0x71, step: 0x12, sprite: 0x82 };
/** COMMAND strings (code = string + 1): SPICE DENSITY, TROOP OCCUPATION, no troops. */
export const DENSITY_TITLE = 0x65;
export const OCCUPATION_TITLE = 0x68;
export const NO_TROOPS = 0x66;
/** map_draw_zoomed_globe @0xB714: the view's latitude stays within ±(0x56 − 44). */
export const DENSITY_MAX_LAT = 0x56 - ((DENSITY_VIEW.h - 1) >> 1);
/** loc_054AD: the main view's area, 80 × 40 cells round its centre, dotted (DS:0x2772 = 0x5555) in 0xFB. */
export const MAIN_VIEW_BOX = { left: 0x28, right: 0x27, up: 0x14, down: 0x13, colour: 0xfb, pattern: 0x5555 };

/** The window: where it is (DS:0x11C1 / 0x11C3), what it shows (DS:0x4722) and its view's centre (DS:0x1980 / 0x1982). */
export interface DensityWindow {
  x: number;
  y: number;
  mode: DensityMode;
  view: MapView;
}

/** loc_05400 / loc_0541F: opened, the window shows what the map's centre is on. */
export function openDensity(main: MapView, at = DENSITY_START): DensityWindow {
  return { x: at.x, y: at.y, mode: "spice", view: clampDensityView(main) };
}

/** DS:0x46E3 for the window (right / bottom excluded). */
export function densityViewRect(w: { x: number; y: number }): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = w.x + DENSITY_VIEW.dx;
  const y0 = w.y + DENSITY_VIEW.dy;
  return { x0, y0, x1: x0 + DENSITY_VIEW.w, y1: y0 + DENSITY_VIEW.h };
}

/** map_draw_zoomed_globe @0xB714: the view's centre on the screen (DS:0xDCF6 / 0xDCF8). */
export function densityCentre(w: { x: number; y: number }): { cx: number; cy: number } {
  const r = densityViewRect(w);
  return { cx: r.x0 + (DENSITY_VIEW.w >> 1), cy: r.y0 + ((DENSITY_VIEW.h - 1) >> 1) };
}

/** @0xB74A: the latitude kept within ±42, written back to the view. */
export function clampDensityView(v: MapView): MapView {
  const lat = ((v.lat & 0xffff) << 16) >> 16;
  return { lon: v.lon & 0xffff, lat: Math.abs(lat) >= DENSITY_MAX_LAT ? Math.sign(lat) * DENSITY_MAX_LAT : lat };
}

/** ui_click_map_buttons → loc_08858: with the window open the compass scrolls its view (the map's steps). */
export function scrollDensity(w: DensityWindow, step: readonly [number, number]): DensityWindow {
  return { ...w, view: clampDensityView({ lon: (w.view.lon + step[0]) & 0xffff, lat: w.view.lat + step[1] }) };
}

/** A position in the window, a cell a pixel (loc_0B647 with DS:0x46EB = 0x40). */
export function densityPos(map: WorldMap, w: DensityWindow, lon: number, lat: number): { x: number; y: number } {
  const { cx, cy } = densityCentre(w);
  return viewPos(map, w.view, lon, lat, 0, cx, cy);
}

/**
 * loc_05DCE and loc_06314 in the window: the places you know and you,
 * inside its view. While a troop's destination is picked (`troop`, its
 * record) loc_062F2 marks it instead of you.
 */
export function densityMarkers(mem: GameMemory, map: WorldMap, w: DensityWindow, troop?: number): MapMarker[] {
  const r = densityViewRect(w);
  const inside = (x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
  const pos = (lon: number, lat: number) => densityPos(map, w, lon, lat);
  const out = placeMarkers(mem, map, pos, inside);
  const me = troop ? troopPickMarker(mem, map, w, troop) : youMarker(mem, pos, inside);
  if (me) out.push(me);
  return out;
}

/** loc_062F2: the troop's marker (ICONES 0x36, its foot on the point): at its place (+4), or where it is when it's on its way (+6 / +8). */
export function troopPickMarker(mem: GameMemory, map: WorldMap, w: DensityWindow, t: number): MapMarker | null {
  const r = densityViewRect(w);
  const moving = mem.u8(t + 3) & 0x40;
  const di = mem.u16(t + 4);
  const p = moving ? densityPos(map, w, mem.u16(t + 6), mem.u16(t + 8)) : densityPos(map, w, mem.u16(di + 2), mem.u16(di + 4));
  if (p.x < r.x0 || p.x >= r.x1 || p.y < r.y0 || p.y >= r.y1) return null;
  return { sheet: "ICONES", sprite: 0x36, x: p.x, y: p.y, centred: false };
}

/** loc_0813E: the route's dotted lines (DN386 entry 19, colour 0x0C, pattern 0x5555, clipped to the view). */
export const ROUTE_LINE = { colour: 0x0c, pattern: 0x5555 };

/**
 * loc_0813E: the troop's route in the window, from where it is (+6 / +8)
 * to where it's going (+4), the prospectors' through the places picked so
 * far (DS:0x4718). A segment whose screen x runs against its longitude by
 * 0x50 or more went round the planet: its start is moved 400 pixels (the
 * points swapped first when the start is inside the view).
 */
export function routeLines(mem: GameMemory, map: WorldMap, w: DensityWindow, t: number, picked: readonly number[] | null): { x1: number; y1: number; x2: number; y2: number }[] {
  const r = densityViewRect(w);
  const pts: { x: number; y: number; lon: number }[] = [];
  const add = (lon: number, lat: number) => {
    const p = densityPos(map, w, lon, lat);
    pts.push({ x: p.x, y: p.y, lon });
  };
  add(mem.u16(t + 6), mem.u16(t + 8));
  if (picked) {
    for (const di of picked) {
      if (!di) break;
      add(mem.u16(di + 2), mem.u16(di + 4));
    }
  } else {
    const di = mem.u16(t + 4);
    add(mem.u16(di + 2), mem.u16(di + 4));
  }
  const out: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    let x1 = s16w(pts[i].x);
    let y1 = s16w(pts[i].y);
    let x2 = s16w(pts[i + 1].x);
    let y2 = s16w(pts[i + 1].y);
    let si = s16w(x1 - x2);
    if (s16w((pts[i].lon - pts[i + 1].lon) ^ si) < 0 && Math.abs(si) >= 0x50) {
      if (x1 >= r.x0 && x1 < r.x1) {
        [x1, x2] = [x2, x1];
        [y1, y2] = [y2, y1];
        si = -si;
      }
      x1 += si < 0 ? 400 : -400;
    }
    out.push({ x1, y1, x2, y2 });
  }
  return out;
}
const s16w = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

/**
 * loc_054AD: the dotted box of what the map screen shows (80 × 40 cells
 * round its centre, `zoom` times that on our wider map), kept inside the
 * window's view; null when it's flat.
 */
export function mainViewBox(map: WorldMap, w: DensityWindow, main: MapView, zoom = 1): { x1: number; y1: number; x2: number; y2: number } | null {
  const p = densityPos(map, w, main.lon, main.lat);
  const sx = (v: number) => ((v & 0xffff) << 16) >> 16;
  const X = sx(p.x);
  const Y = sx(p.y);
  const b = MAIN_VIEW_BOX;
  // ours: a wider map screen (zoom > 1) shows that many times as much round its centre
  const z = (v: number) => Math.round(v * zoom);
  let x1 = X - z(b.left);
  let x2 = X + z(b.right);
  let y1 = Y - z(b.up);
  let y2 = Y + z(b.down);
  // signed against the left / top, unsigned against the right / bottom
  const lo = w.x + DENSITY_VIEW.dx;
  const hi = lo + DENSITY_VIEW.w - 1;
  const top = w.y + DENSITY_VIEW.dy;
  const bottom = top + DENSITY_VIEW.h - 1;
  const clampHi = (v: number, m: number) => ((v & 0xffff) > m ? m : v);
  x1 = clampHi(Math.max(x1, lo), hi);
  x2 = clampHi(Math.max(x2, lo), hi);
  y1 = clampHi(Math.max(y1, top), bottom);
  y2 = clampHi(Math.max(y2, top), bottom);
  if (y1 === y2 || x1 === x2) return null;
  return { x1, y1, x2, y2 };
}

/** draw_string_location_type (get_location_type_string_offset + 0x44): Sietch, Palace, Village, Fortress. */
export function placeTypeCode(kind: number): number {
  const c = placeClass(kind);
  return 0x44 + (c === 4 ? 1 : c);
}

/** draw_location_name: its first name (code = +0), a space (or '-' from the third second name), then the second (+1, code + 0x0C). */
export function placeNameCodes(mem: GameMemory, l: LocationRec, raw: (code: number) => number[]): number[] {
  const first = mem.u8(l.ds);
  const second = mem.u8(l.ds + 1);
  return [...raw(first), second < 3 ? 0x20 : 0x2d, ...raw(second + 0x0c)];
}

/** loc_059C1: dragged, the window's corner stays within x 5–145, y 5–29. */
export function clampDensityWindow(x: number, y: number): { x: number; y: number } {
  return { x: Math.max(5, Math.min(5 + 0x8c, x)), y: Math.max(5, Math.min(5 + 0x18, y)) };
}

/** What's under the pointer in the window (loc_05944, loc_05C32). */
export type DensityPart = "close" | "title" | "view" | "caption" | null;

export function densityPart(win: { x: number; y: number }, x: number, y: number): DensityPart {
  const rx = x - win.x;
  const ry = y - win.y;
  if (rx < 0 || ry < 0 || rx >= DENSITY_SIZE.w || ry >= DENSITY_SIZE.h) return null;
  if (ry < DENSITY_VIEW.dy) return rx < 10 ? "close" : "title";
  if (ry >= DENSITY_VIEW.dy + DENSITY_VIEW.h) return "caption";
  return "view";
}

/** loc_05E6D: the place nearest (x + y apart, under 9) among the window's places. */
export function nearestPlace<T extends { x: number; y: number }>(places: T[], x: number, y: number): T | null {
  let best: T | null = null;
  let d = 0xffff;
  for (const p of places) {
    const e = Math.abs(p.x - x) + Math.abs(p.y - y);
    if (e < d) {
      d = e;
      best = p;
    }
  }
  return best && d < 9 ? best : null;
}

/** The shade (0–15) of a screen colour, or null (loc_05746: colour − 0x50 below 16). */
export const densityShade = (colour: number): number | null => (colour >= DENSITY_RAMP && colour < DENSITY_RAMP + 16 ? colour - DENSITY_RAMP : null);

/**
 * loc_05692: the caption for a place: its kind and name, then (not for
 * the first two places, nor a village of the first kind, appearance 0x21)
 * your troops there by work, or "no troops".
 */
export function placeCaption(mem: GameMemory, l: LocationRec): { counts: TroopCounts | null } {
  if (l.ds < 0x138 || mem.u8(l.ds + 8) === 0x21) return { counts: null };
  return { counts: troopCounts(mem, l) };
}

// ---------------------------------------------------------------------------
// Ours: the figures behind the window, per place and per region.

export interface SpiceRow {
  place: LocationRec;
  field: number;
  prospected: boolean;
  /** +0x12, 0–250 */
  density: number;
  /** +0x11, the spice kept there */
  stock: number;
  harvesters: number;
  troops: TroopCounts;
  /** your miners there (jobs 0, 1, 3) and how many they are */
  miners: number;
}

/** Every place you've found, with its spice field and who works it. */
export function spiceRows(mem: GameMemory): SpiceRow[] {
  const out: SpiceRow[] = [];
  for (const l of locations(mem)) {
    const status = mem.u8(l.ds + 0x0a);
    if (status & 0x80) continue;
    const troops = troopCounts(mem, l);
    let miners = 0;
    let id = mem.u8(l.ds + 9);
    for (let guard = 0; id && guard < 68; guard++) {
      const t = TROOP_BASE + TROOP_SIZE * (id - 1);
      if (!mem.has(t, TROOP_SIZE)) break;
      const occ = mem.u8(t + 3);
      if (occ < 0x80 && [0, 1, 3].includes(occ & 0x0f)) miners += mem.u8(t + 0x1a);
      id = mem.u8(t + 1);
    }
    out.push({
      place: l,
      field: mem.u8(l.ds + 0x10),
      prospected: !!(status & 0x40),
      density: mem.u8(l.ds + 0x12),
      stock: mem.u8(l.ds + 0x11),
      harvesters: mem.u8(l.ds + 0x14),
      troops,
      miners,
    });
  }
  return out;
}
