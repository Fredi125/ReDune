/**
 * The world map (MAP.HSQ) as the game lays it out, for the Map tab.
 *
 * MAP.HSQ is 50,681 bytes, one byte a cell, in 197 rows of different
 * lengths: latitude −98 (north) to 98 (south), the equator row (398 cells)
 * at 0x62FC, each row half as long as TABLAT.BIN says (6 cells at the
 * poles). Rows follow each other north to south (map_func @0xB58B; see
 * engine/travel.ts `WorldMap`). The 399 bytes outside the rows are never
 * read. A cell's byte: the low nibble is the ground's height, bits 0x30
 * its zone (0x10 green, 0x20 held by the Fremen, 0x30 by the Harkonnens;
 * a save's map bits replace them, restore_from_save_memory @0xB473), bit
 * 0x40 marks a location's cell (set at start-up, @0x0169: never in the
 * file). MAP2.HSQ has the same layout: the spice field (1–76) of each cell.
 *
 * Two flat views of it:
 * - "world": every row stretched to the equator's 398 columns (an
 *   equirectangular map: up is north, a column is a longitude);
 * - "stored": every row at its own length, centred (a sinusoidal shape),
 *   exactly one pixel a cell, in the file's order.
 */
import { MAX_LAT, type WorldMap } from "../engine/travel";
import { globeColour, resultsColour } from "./globeRender";

export type RGB = [number, number, number];

/** The equator row's length: the width of both flat views. */
export const WORLD_W = 398;
/** Latitude −98 … 98. */
export const WORLD_ROWS = 2 * MAX_LAT + 1;
export const NOT_IN_A_ROW = 0x7fff;

export type FlatView = "world" | "stored";

/** Per byte of MAP.HSQ: its row (latitude) and column, or NOT_IN_A_ROW for the bytes no row covers. */
export interface RowIndex {
  lat: Int16Array;
  column: Int16Array;
  /** how many bytes are in a row */
  inRows: number;
}

export function indexRows(map: WorldMap): RowIndex {
  const n = map.cells.length;
  const lat = new Int16Array(n).fill(NOT_IN_A_ROW);
  const column = new Int16Array(n).fill(NOT_IN_A_ROW);
  let inRows = 0;
  for (let l = -MAX_LAT; l <= MAX_LAT; l++) {
    const start = rowStart(map, l);
    const len = map.rowLength(l);
    for (let c = 0; c < len; c++) {
      const i = start + c;
      if (i < 0 || i >= n) continue;
      if (lat[i] === NOT_IN_A_ROW) inRows++;
      lat[i] = l;
      column[i] = c;
    }
  }
  return { lat, column, inRows };
}

/** The first cell of the row at `lat`. */
export function rowStart(map: WorldMap, lat: number): number {
  return map.locate(0, lat).cell;
}

/** The longitude word at the middle of a row's column. */
export function columnLon(map: WorldMap, lat: number, column: number): number {
  // map_func rounds to the nearest column, so column c is centred on c·0x10000/length (loc_0B5C5)
  return Math.floor((column * 0x10000) / map.rowLength(lat)) & 0xffff;
}

/** The cell at (x, y) of a flat view (y = latitude + 98), or null outside the rows. */
export function viewCell(map: WorldMap, view: FlatView, x: number, y: number): number | null {
  if (y < 0 || y >= WORLD_ROWS || x < 0 || x >= WORLD_W) return null;
  const lat = y - MAX_LAT;
  const len = map.rowLength(lat);
  let column: number;
  if (view === "world") column = Math.floor((x * len) / WORLD_W);
  else {
    column = x - ((WORLD_W - len) >> 1);
    if (column < 0 || column >= len) return null;
  }
  return rowStart(map, lat) + column;
}

/** Where a cell is drawn in a flat view: its left edge and width in pixels. */
export function cellRect(map: WorldMap, index: RowIndex, view: FlatView, cell: number): { x: number; y: number; w: number } | null {
  const lat = index.lat[cell];
  if (lat === undefined || lat === NOT_IN_A_ROW) return null;
  const column = index.column[cell];
  const len = map.rowLength(lat);
  const y = lat + MAX_LAT;
  if (view === "stored") return { x: ((WORLD_W - len) >> 1) + column, y, w: 1 };
  const x0 = Math.ceil((column * WORLD_W) / len);
  const x1 = Math.ceil(((column + 1) * WORLD_W) / len);
  return { x: x0, y, w: Math.max(1, x1 - x0) };
}

/** Where a position (longitude word, latitude) falls in a flat view. */
export function positionXY(map: WorldMap, view: FlatView, lon: number, lat: number): { x: number; y: number } {
  const l = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const y = l + MAX_LAT;
  // a cell's column is the nearest one (map_func rounds): column c spans c ± ½
  const len = map.rowLength(l);
  const col = ((((lon & 0xffff) * len) / 0x10000 + 0.5) % len + len) % len;
  if (view === "world") return { x: (col * WORLD_W) / len, y };
  return { x: ((WORLD_W - len) >> 1) + col, y };
}

// ---------------------------------------------------------------------------
// What a cell holds.

export const ZONE_NAMES = ["desert", "green", "held by the Fremen", "held by the Harkonnens"] as const;

export interface CellInfo {
  cell: number;
  lat: number;
  column: number;
  length: number;
  /** the longitude word at the column's middle */
  lon: number;
  byte: number;
  height: number;
  zone: number;
  /** bit 0x40 (a location's cell; the game sets it on loading) */
  location: boolean;
  /** MAP2.HSQ: the spice field, 0 = none (null without MAP2) */
  field: number | null;
}

export function cellInfo(map: WorldMap, index: RowIndex, cells: Uint8Array, map2: Uint8Array | null, cell: number): CellInfo | null {
  const lat = index.lat[cell];
  if (lat === undefined || lat === NOT_IN_A_ROW) return null;
  const column = index.column[cell];
  const byte = cells[cell] ?? 0;
  return {
    cell,
    lat,
    column,
    length: map.rowLength(lat),
    lon: columnLon(map, lat, column),
    byte,
    height: byte & 0x0f,
    zone: (byte >> 4) & 3,
    location: (byte & 0x40) !== 0,
    field: map2 ? (map2[cell] ?? 0) : null,
  };
}

/** A latitude row and longitude word in degrees, for people (north and east positive). */
export function degrees(lon: number, lat: number): string {
  const e = ((lon & 0xffff) * 360) / 0x10000;
  const n = (-lat * 90) / MAX_LAT;
  return `${Math.abs(n).toFixed(1)}° ${n >= 0 ? "N" : "S"}, ${e.toFixed(1)}° E`;
}

// ---------------------------------------------------------------------------
// Colours.

export type Layer = "game" | "results" | "height" | "zones" | "fields";

export const LAYER_NAMES: Record<Layer, string> = {
  game: "the game's colours",
  results: "SEE RESULTS colours",
  height: "height",
  zones: "zones",
  fields: "spice fields (MAP2)",
};

/** The heights 0–15, low sand to high rock (ours, for the height layer). */
export const HEIGHT_RAMP: readonly RGB[] = (() => {
  const stops: [number, RGB][] = [
    [0, [8, 8, 12]],
    [4, [92, 52, 24]],
    [7, [176, 112, 56]],
    [10, [222, 170, 104]],
    [13, [236, 214, 176]],
    [15, [250, 246, 236]],
  ];
  const out: RGB[] = [];
  for (let h = 0; h < 16; h++) {
    let i = 0;
    while (i < stops.length - 2 && stops[i + 1][0] < h) i++;
    const [a, ca] = stops[i];
    const [b, cb] = stops[i + 1];
    const t = h <= a ? 0 : h >= b ? 1 : (h - a) / (b - a);
    out.push([0, 1, 2].map((k) => Math.round(ca[k] + (cb[k] - ca[k]) * t)) as RGB);
  }
  return out;
})();

export const ZONE_COLOURS: readonly (RGB | null)[] = [null, [64, 178, 64], [70, 130, 230], [214, 52, 40]];

/** A colour of its own for each spice field. */
export function fieldColour(field: number): RGB {
  const h = (field * 137.508) % 360;
  return hsl(h, 0.7, 0.55);
}

function hsl(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((k) => Math.round(a[k] + (b[k] - a[k]) * t)) as RGB;

export interface LayerInput {
  /** the cells drawn (MAP.HSQ, or with a save's zones) */
  cells: Uint8Array;
  map2?: Uint8Array | null;
  /** palette for "game" (ONMAP.HSQ over the VGA defaults) and "results" (with FRESK.HSQ) */
  gamePal?: Map<number, RGB> | null;
  resultsPal?: Map<number, RGB> | null;
  /** the field drawn bright (others dimmed), for "fields" */
  pickedField?: number | null;
  /** spice density per field (a save's places +0x12), lightens "fields" */
  density?: Map<number, number> | null;
}

export function cellColour(layer: Layer, cell: number, inp: LayerInput): RGB {
  const b = inp.cells[cell] ?? 0;
  const ground = HEIGHT_RAMP[b & 0x0f];
  switch (layer) {
    case "game":
    case "results": {
      const pal = layer === "game" ? inp.gamePal : (inp.resultsPal ?? inp.gamePal);
      const idx = layer === "game" ? globeColour(b) : resultsColour(b);
      return pal?.get(idx) ?? ground;
    }
    case "height":
      return ground;
    case "zones": {
      const z = ZONE_COLOURS[(b >> 4) & 3];
      const grey = mix(ground, [128, 120, 110], 0.55);
      return z ? mix(grey, z, 0.7) : grey;
    }
    case "fields": {
      const f = inp.map2?.[cell] ?? 0;
      const dim = mix(ground, [20, 18, 16], 0.75);
      if (!f) return dim;
      if (inp.pickedField != null && inp.pickedField !== f) return mix(ground, [40, 36, 30], 0.6);
      const c = fieldColour(f);
      const d = inp.density?.get(f);
      return d === undefined ? c : mix([30, 20, 10], c, 0.35 + 0.65 * Math.min(1, d / 250));
    }
  }
}

/** A flat view as RGBA (WORLD_W × WORLD_ROWS); outside the rows stays transparent. */
export function renderFlat(map: WorldMap, view: FlatView, layer: Layer, inp: LayerInput): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(WORLD_W * WORLD_ROWS * 4));
  for (let y = 0; y < WORLD_ROWS; y++) {
    const lat = y - MAX_LAT;
    const len = map.rowLength(lat);
    const start = rowStart(map, lat);
    const x0 = view === "stored" ? (WORLD_W - len) >> 1 : 0;
    const x1 = view === "stored" ? x0 + len : WORLD_W;
    for (let x = x0; x < x1; x++) {
      const column = view === "world" ? Math.floor((x * len) / WORLD_W) : x - x0;
      const c = cellColour(layer, start + column, inp);
      const o = (y * WORLD_W + x) * 4;
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = 255;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Painting.

export type Tool = "height" | "zone" | "field";

export interface Edit {
  /** MAP.HSQ's cells, MAP2.HSQ's, or an opened save's zones (`zonesFromBits`) */
  target: "map" | "map2" | "save";
  cells: number[];
  before: number[];
  /** what was painted (for redo) */
  after: number[];
}

/** The cells under a round brush of `radius` view pixels at (x, y). */
export function brushCells(map: WorldMap, view: FlatView, x: number, y: number, radius: number): number[] {
  const out = new Set<number>();
  const r = Math.max(0, Math.floor(radius));
  for (let dy = -r; dy <= r; dy++)
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > r * r + r) continue;
      let px = x + dx;
      if (view === "world") px = ((px % WORLD_W) + WORLD_W) % WORLD_W;
      const c = viewCell(map, view, px, y + dy);
      if (c !== null) out.add(c);
    }
  return [...out];
}

/** Paint `value` with `tool` over `cells` (MAP bytes, or MAP2 for fields); what changed, to undo. */
export function paint(mapCells: Uint8Array, map2: Uint8Array | null, cells: number[], tool: Tool, value: number): Edit | null {
  const target = tool === "field" ? "map2" : "map";
  const arr = target === "map2" ? map2 : mapCells;
  if (!arr) return null;
  const edit: Edit = { target, cells: [], before: [], after: [] };
  for (const c of cells) {
    const old = arr[c];
    const next = tool === "height" ? (old & 0xf0) | (value & 0x0f) : tool === "zone" ? (old & 0xcf) | ((value & 3) << 4) : value & 0xff;
    if (next === old) continue;
    edit.cells.push(c);
    edit.before.push(old);
    edit.after.push(next);
    arr[c] = next;
  }
  return edit.cells.length ? edit : null;
}

export function undoEdit(mapCells: Uint8Array, map2: Uint8Array | null, e: Edit, save: Uint8Array | null = null): void {
  const arr = e.target === "map2" ? map2 : e.target === "save" ? save : mapCells;
  if (!arr) return;
  for (let i = e.cells.length - 1; i >= 0; i--) arr[e.cells[i]] = e.before[i];
}

export function redoEdit(mapCells: Uint8Array, map2: Uint8Array | null, e: Edit, save: Uint8Array | null = null): void {
  const arr = e.target === "map2" ? map2 : e.target === "save" ? save : mapCells;
  if (!arr) return;
  for (let i = 0; i < e.cells.length; i++) arr[e.cells[i]] = e.after[i];
}

// ---------------------------------------------------------------------------
// A save's zones: the map bits it keeps (DS-relative 0x317F bytes before DS:0).

/**
 * restore_from_save_memory @0xB473: a save's packed bits → each cell's
 * bits 0x30 (0x00, 0x10 green, 0x20 Fremen, 0x30 Harkonnen), four cells a
 * byte, the first cell in the top two bits.
 */
export function zonesFromBits(bits: Uint8Array, cells: number): Uint8Array {
  const out = new Uint8Array(cells);
  for (let i = 0; i < cells && i >> 2 < bits.length; i++) out[i] = ((bits[i >> 2] >> (6 - 2 * (i & 3))) & 3) << 4;
  return out;
}

/**
 * create_save_in_memory @0xB427: each cell's bits 0x30 back into the packed
 * bits (the game packs 0xC5FC / 4 bytes; the last 3 cells past the map keep
 * what they had).
 */
export function zonesToBits(zones: Uint8Array, bits: Uint8Array): void {
  const n = Math.min(zones.length, bits.length * 4);
  for (let i = 0; i < n; i++) {
    const sh = 6 - 2 * (i & 3);
    bits[i >> 2] = (bits[i >> 2] & ~(3 << sh)) | (((zones[i] >> 4) & 3) << sh);
  }
}

/** The cells with a save's zones over MAP.HSQ's (what the game holds after loading it). */
export function withZones(cells: Uint8Array, zones: Uint8Array): Uint8Array {
  const out = cells.slice();
  const n = Math.min(cells.length, zones.length);
  for (let i = 0; i < n; i++) out[i] = (cells[i] & 0xcf) | (zones[i] & 0x30);
  return out;
}

// ---------------------------------------------------------------------------
// Counts.

export interface MapStats {
  /** cells per height 0–15 */
  heights: number[];
  /** cells per zone 0–3 */
  zones: number[];
  /** cells per spice field (MAP2), field 0 = none */
  fields: Map<number, number>;
  inRows: number;
  /** bytes outside the rows that aren't 0 */
  strayBytes: number;
}

export function mapStats(index: RowIndex, cells: Uint8Array, map2: Uint8Array | null): MapStats {
  const heights = new Array(16).fill(0);
  const zones = [0, 0, 0, 0];
  const fields = new Map<number, number>();
  let strayBytes = 0;
  for (let i = 0; i < cells.length; i++) {
    if (index.lat[i] === NOT_IN_A_ROW) {
      if (cells[i]) strayBytes++;
      continue;
    }
    heights[cells[i] & 0x0f]++;
    zones[(cells[i] >> 4) & 3]++;
    if (map2) fields.set(map2[i], (fields.get(map2[i]) ?? 0) + 1);
  }
  return { heights, zones, fields, inRows: index.inRows, strayBytes };
}
