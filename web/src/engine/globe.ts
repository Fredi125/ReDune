/**
 * The map screen (SEE DUNE MAP) and the globe, the game's side: what they
 * show and what the clicks do, ported from DNCDPRG.EXE (CD v3.7, the
 * Cryogenic listing doc/DNCDPRG.lst). The pictures themselves are drawn by
 * the VGA driver's entries 23, 24 and 29 (game/globeRender.ts) and put
 * together in game/globeScreen.ts.
 *
 * The map screen (0x186B → loc_05A1A, redrawn by ui_main_view_map_interface
 * @0x5A9A): a view of Dune centred on DS:0x197C / 0x197E (longitude, latitude,
 * |latitude| ≤ 75), the green cells marked (loc_0633B), the places you know
 * (loc_05DCE: ONMAP 0x7A + the kind of place, sietches out of reach dimmed),
 * you (loc_06314, ICONES 0x4C) and the menu DS:0x20F2 (loc_0878C). The
 * compass (DS:0x1CCA) scrolls it, its centre brings it back to you.
 *
 * The globe (loc_0B8C6, drawn by @0xB827): the planet turns by one of 398
 * columns each time it has been drawn again, a row a tick (frame task
 * loc_0B9AE); the buttons round it (DS:0x1DC6) tilt and turn it, the centre
 * one turns it back to you (loc_0BA9E). A click on it opens the map there
 * (loc_0BC64 → loc_0BD25); EXIT GLOBE opens the map where you are. SEE
 * RESULTS (loc_0B96B) shows who holds Dune (loc_0BED7, loc_0C02E).
 */
import { isStationPlace } from "./stationLayout";
import type { GameMemory } from "./memory";
import { canTakeOrnithopter, currentRecord, mapPosition, MAX_LAT, type WorldMap } from "./travel";
import { locations, type LocationRec } from "./world";
import { TROOP_BASE, TROOP_SIZE } from "./troops";
import type { MenuEntry } from "./panel";
import { GLOBE_TURN, type GlobeView, MAP_VIEW, MAP_VIEW_MAX_LAT, RAMP_CENTRE } from "../game/globeRender";

const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const u16 = (v: number) => v & 0xffff;

// ---------------------------------------------------------------------------
// The map screen.

/** DS:0x197C / 0x197E: the longitude and latitude the map screen is centred on (not saved). */
export interface MapView {
  lon: number;
  lat: number;
}

/** loc_05B5D: the view centred where you are. */
export function mapViewAt(mem: GameMemory): MapView {
  const p = mapPosition(mem);
  return { lon: u16(p.lon), lat: s16(p.lat) };
}

/** map_draw_zoomed_globe @0xB6C3: the latitude is kept within ±75 (and written back). */
export function clampMapView(v: MapView): MapView {
  const lat = s16(v.lat);
  return { lon: u16(v.lon), lat: Math.abs(lat) >= MAP_VIEW_MAX_LAT ? Math.sign(lat) * MAP_VIEW_MAX_LAT : lat };
}

/** The 36 map rows entry 29 draws start this far above the view's latitude (cx = 0x12). */
export const MAP_VIEW_ROWS_ABOVE = 18;

/** ui_click_map_buttons @0x8831: up, right, down, left (DS:0x145E…0x146A). */
export const MAP_SCROLL: readonly (readonly [number, number])[] = [
  [0, -12],
  [4098, 0],
  [0, 12],
  [-4098, 0],
];

export function scrollMapView(v: MapView, dir: 0 | 1 | 2 | 3): MapView {
  const [dl, dt] = MAP_SCROLL[dir];
  return clampMapView({ lon: u16(v.lon + dl), lat: s16(v.lat + dt) });
}

/** TABLAT's half row length at |latitude| (DS:0x494A + 8k), from the map. */
const halfAt = (map: WorldMap, lat: number) => map.halfLength[Math.min(MAX_LAT, Math.abs(s16(lat)))] ?? 0;

/**
 * loc_0B647 (the map screen's scale, cl = 2): where a position is on the
 * screen, 4 pixels a cell and 4 a row, the view's centre at (160, 76).
 */
export function mapScreenPos(map: WorldMap, view: MapView, lon: number, lat: number): { x: number; y: number } {
  return viewPos(map, view, lon, lat, 2, MAP_VIEW.cx, MAP_VIEW.cy);
}

/**
 * loc_0B647 itself: `shift` 2 on the map screen (DS:0x46EB & 0x80), 0 in
 * SEE SPICE DENSITY's window (a cell a pixel), round the centre (cx, cy)
 * (DS:0xDCF6 / 0xDCF8).
 */
export function viewPos(map: WorldMap, view: MapView, lon: number, lat: number, shift: number, cx: number, cy: number): { x: number; y: number } {
  const y = u16((s16(lat - view.lat) << shift) + cy);
  const rowLen = 2 * halfAt(map, lat);
  const p = s16(lon - view.lon) * rowLen * (1 << shift);
  const x = u16(Math.floor(p / 0x10000) + cx);
  return { x, y };
}

/** loc_062D6: inside the map's picture (unsigned compares, so off the left edge is outside too). */
export function inMapView(x: number, y: number): boolean {
  return x >= MAP_VIEW.x0 && x < MAP_VIEW.x1 && y >= MAP_VIEW.y0 && y < MAP_VIEW.y1;
}

/**
 * loc_07C8F: how far a place is from you for Paul's powers, in steps: the
 * longitude gap in steps of your row (DS:0x4880) or the rows between,
 * whichever is more.
 */
export function contactDistance(mem: GameMemory, map: WorldMap, l: LocationRec): number {
  const you = mapPosition(mem);
  const step = map.stepTable[Math.min(MAX_LAT, Math.abs(s16(you.lat)))] || 1;
  const dLon = Math.floor(Math.abs(s16(mem.u16(l.ds + 2) - you.lon)) / step);
  const dLat = Math.abs(s16(you.lat - mem.u16(l.ds + 4)));
  return Math.max(dLon, dLat);
}

/** ONMAP's sietch, in Paul's reach and out of it. */
export const ONMAP_SIETCH = 0x7a;
export const ONMAP_SIETCH_FAR = 0x7f;

/** calc_SAL_index @0x5E4F: 0 sietch, 1 palace, 2 village, 3 fortress, 4 the rest. */
export function placeClass(kind: number): number {
  if (kind < 0x20) return 0;
  if (kind === 0x20) return 1;
  if (kind < 0x28) return 2;
  if (kind < 0x30) return 3;
  return 4;
}

export interface MapMarker {
  /** ONMAP.HSQ (green cells, places), ICONES.HSQ (you) or ours (the old testing station: game/stationFigure.ts, 0 in reach, 1 out of it) */
  sheet: "ONMAP" | "ICONES" | "STATION";
  sprite: number;
  x: number;
  y: number;
  /** drawn centred on (x, y) (loc_0C343) or from its top left */
  centred: boolean;
  /** the place it marks (DS:0xA5C0's list, for clicks) */
  place?: LocationRec;
  /** a sietch too far away to reach (DS:0x1176) */
  outOfReach?: boolean;
}

/**
 * The markers over the map view, in the order the game draws them:
 * loc_0633B's green cells (ONMAP 0x78, 0x79 when the next cell is green too),
 * loc_05DCE's places (0x7A + calc_SAL_index, +5 for a sietch Paul can't
 * reach) and loc_06314's you (ICONES 0x4C, its left 13 pixels before the
 * point, its foot on it).
 */
export function mapMarkers(mem: GameMemory, map: WorldMap, view: MapView): MapMarker[] {
  const out: MapMarker[] = [];
  // loc_0633B: rows from 18 above the view's latitude while the centre column is inside
  const green = (x: number, y: number, di: number, rowLen: number) => {
    const next = (map.cells[di + 1] ?? 0) & 0x30;
    out.push({ sheet: "ONMAP", sprite: next === 0x10 ? 0x79 : 0x78, x: x + (((rowLen + di) >> 2) & 3), y: y + (di & 3), centred: true });
  };
  for (let lat = view.lat - MAP_VIEW_ROWS_ABOVE; ; lat++) {
    const { x: x0, y } = mapScreenPos(map, view, view.lon, lat);
    if (!inMapView(x0, y)) break;
    const rowLen = map.rowLength(lat);
    const start = map.locate(view.lon, lat);
    // to the right (loc_0636A), then to the left from the same cell (loc_0639A)
    let di = start.cell;
    let col = start.column;
    for (let x = x0; ; ) {
      if (((map.cells[di] ?? 0) & 0x30) === 0x10) green(x, y, di, rowLen);
      x += 4;
      if (x >= MAP_VIEW.x1) break;
      di++;
      col++;
      if (col >= rowLen) {
        col -= rowLen;
        di -= rowLen;
      }
    }
    di = start.cell;
    col = start.column;
    for (let x = x0; ; ) {
      if (((map.cells[di] ?? 0) & 0x30) === 0x10) green(x, y, di, rowLen);
      x -= 4;
      if (x < MAP_VIEW.x0) break;
      di--;
      col--;
      if (col < 0) {
        col += rowLen;
        di += rowLen;
      }
    }
  }
  const pos = (lon: number, lat: number) => mapScreenPos(map, view, lon, lat);
  out.push(...placeMarkers(mem, map, pos, inMapView));
  const me = youMarker(mem, pos, inMapView);
  if (me) out.push(me);
  return out;
}

/**
 * loc_05DCE: the places you know, where `pos` puts them and `inside`
 * keeps them (loc_062D6: the view's rectangle, DS:0x46E3), a sietch out
 * of reach of Paul's powers dimmed (+5).
 */
export function placeMarkers(
  mem: GameMemory,
  map: WorldMap,
  pos: (lon: number, lat: number) => { x: number; y: number },
  inside: (x: number, y: number) => boolean,
): MapMarker[] {
  const out: MapMarker[] = [];
  const reach = mem.u16(0x1176);
  for (const l of locations(mem)) {
    if (l.status & 0x80) continue;
    const { x, y } = pos(mem.u16(l.ds + 2), mem.u16(l.ds + 4));
    if (!inside(x, y)) continue;
    let sprite = ONMAP_SIETCH + placeClass(l.kind);
    const far = l.kind < 0x20 && contactDistance(mem, map, l) > reach;
    if (far) sprite += 5;
    if (isStationPlace(mem, l)) out.push({ sheet: "STATION", sprite: far ? 1 : 0, x, y, centred: true, place: l, outOfReach: far });
    else out.push({ sheet: "ONMAP", sprite, x, y, centred: true, place: l, outOfReach: far });
  }
  return out;
}

/** loc_06314: you (ICONES 0x4C, 13 to the left, standing on the point). */
export function youMarker(mem: GameMemory, pos: (lon: number, lat: number) => { x: number; y: number }, inside: (x: number, y: number) => boolean): MapMarker | null {
  const you = mapPosition(mem);
  const p = pos(you.lon, you.lat);
  return inside(p.x, p.y) ? { sheet: "ICONES", sprite: 0x4c, x: u16(p.x - 13), y: p.y, centred: false } : null;
}

/** The place marker under (x, y), the last drawn first (ours: the game's list DS:0xA5C0 goes to loc_05C76). */
export function markerAt(markers: MapMarker[], x: number, y: number, size: (m: MapMarker) => { w: number; h: number } | null): MapMarker | null {
  for (let i = markers.length - 1; i >= 0; i--) {
    const m = markers[i];
    if (!m.place) continue;
    const s = size(m);
    if (!s) continue;
    const x0 = m.x - (s.w >> 1);
    const y0 = m.y - (s.h >> 1);
    if (x >= x0 && y >= y0 && x < x0 + s.w && y < y0 + s.h) return m;
  }
  return null;
}

/** String 0xE2 (loc_05BB0): the box over the map, its number = DS:0x28 (rallied troops). */
export const MAP_INFO_STRING = 0xe2;
/** The box DS:0x194A = (10, 10)–(190, 64): filled 0xFB, edged 0xF5, the tall font at (20, 18) in 0xF0. */
export const MAP_INFO_BOX = { x0: 10, y0: 10, x1: 190, y1: 64, fill: 0xfb, edge: 0xf5, textX: 20, textY: 18, ink: 0xf0 } as const;
/** loc_05C03: the box goes after 1000 ticks of the 200.299 Hz timer (or on a scroll, loc_05BEB). */
export const MAP_INFO_TICKS = 1000;

export function mapInfoCodes(mem: GameMemory, raw: number[]): number[] {
  const codes = raw.slice();
  writeNumber3(codes, digitsEnd(codes), mem.u8(0x28));
  return codes;
}

/** loc_0878C: the map screen's menu (DS:0x20F2). */
export function mapMenu(mem: GameMemory): MenuEntry[] {
  const stage = mem.u8(0x2a);
  const out: MenuEntry[] = [{ str: 0x63, cmd: "exitMaps" }];
  if (mem.u16(0x1176) < 2) {
    // GIVE ORDERS TO TROOP for the troop of the place you're in, if it isn't a Harkonnen one (loc_06906: +3 < 0x80)
    const si = mem.u16(0x114e) ? currentRecord(mem) : 0;
    const troop = si && mem.has(si + 9) ? mem.u8(si + 9) : 0;
    const t = troop ? TROOP_BASE + TROOP_SIZE * (troop - 1) : 0;
    const ok = !!t && mem.has(t + 3) && mem.u8(t + 3) < 0x80;
    out.push({ str: 0x93, cmd: "orders", disabled: !ok });
  } else {
    // CONTACT FREMEN TROOPS, dim without troops to contact (DS:0x3CBE, not saved: taken as some)
    out.push({ str: 0x62, cmd: "contact" });
  }
  out.push({ str: 0x64, cmd: "density", disabled: stage < 5 });
  const can = canTakeOrnithopter(mem);
  out.push({ str: 0xa7, cmd: "orni", disabled: !can.ok });
  if (stage >= 5) out.push({ str: 0x67, cmd: "prospectors" });
  return out;
}

/**
 * The compass while the map is up (DS:0x1CCA): (x0, y0, x1, y1, ICONES
 * sprite, what it does); the four arrows repeat while held (flag 0x4000),
 * 0x35 is only drawn (over the centre).
 */
export interface PanelControl {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  sprite: number;
  /** what a click does; none = only drawn */
  id?: string;
  /** repeats while the button is held (flags 0x4080) */
  hold?: boolean;
}
export const MAP_CONTROLS: readonly PanelControl[] = [
  { x0: 266, y0: 171, x1: 285, y1: 184, sprite: 0x29, id: "centre" },
  { x0: 267, y0: 162, x1: 284, y1: 171, sprite: 0x25, id: "up", hold: true },
  { x0: 285, y0: 171, x1: 297, y1: 184, sprite: 0x26, id: "right", hold: true },
  { x0: 267, y0: 184, x1: 284, y1: 193, sprite: 0x27, id: "down", hold: true },
  { x0: 254, y0: 171, x1: 266, y1: 184, sprite: 0x28, id: "left", hold: true },
  { x0: 266, y0: 171, x1: 284, y1: 183, sprite: 0x35 },
];

// ---------------------------------------------------------------------------
// The globe.

/** The globe's controls (DS:0x1DC6): EXIT GLOBE on the right, round the globe button tilt / turn, its middle turns back to you. */
export const GLOBE_CONTROLS: readonly PanelControl[] = [
  { x0: 266, y0: 171, x1: 285, y1: 184, sprite: 0x29, id: "exit" },
  { x0: 38, y0: 159, x1: 54, y1: 172, sprite: 0x31, id: "tiltUp", hold: true },
  { x0: 54, y0: 168, x1: 72, y1: 185, sprite: 0x32, id: "turnRight", hold: true },
  { x0: 38, y0: 183, x1: 54, y1: 199, sprite: 0x33, id: "tiltDown", hold: true },
  { x0: 20, y0: 168, x1: 37, y1: 185, sprite: 0x34, id: "turnLeft", hold: true },
  { x0: 36, y0: 172, x1: 57, y1: 182, sprite: 0x35, id: "home" },
];

/** What the globe's buttons do (loc_0B9B9…0B9D3): tilt ±8, turn ∓32. */
export function globeButton(view: GlobeView, id: string): boolean {
  if (id === "tiltUp") view.tiltBy(8);
  else if (id === "tiltDown") view.tiltBy(-8);
  else if (id === "turnRight") view.rotate(-0x20);
  else if (id === "turnLeft") view.rotate(0x20);
  else return false;
  return true;
}

/** loc_0B941: the globe's menu (DS:0x204A), SEE RESULTS ⇄ STANDARD VISION. */
export function globeMenu(results: boolean): MenuEntry[] {
  return [
    { str: 0xb7, cmd: "exitGlobe" },
    results ? { str: 0xb2, cmd: "standard" } : { str: 0xb1, cmd: "results" },
    { str: 0xb4, cmd: "load" },
    { str: 0xb3, cmd: "save" },
    { str: 0xbb, cmd: "quit" },
  ];
}
/** loc_0BC1F: over the globe the menu is one lit line (DS:0x2062). */
export const GLOBE_HOVER_MENU: readonly MenuEntry[] = [{ str: 0xb6, cmd: "seeArea" }];

/** The globe's rectangles: D834 (copied to the screen after each turn) and the mouse's (DS:0x2440, 0x2448). */
export const GLOBE_RECT = { x0: 96, y0: 15, x1: 234, y1: 134 } as const;

/** loc_0BC4E: the pointer is over the globe (96 ≤ x < 224, 25 ≤ y < 134). */
export function onGlobe(x: number, y: number): boolean {
  return x >= 96 && x < 224 && y >= 25 && y < 134;
}

/**
 * loc_0BD25: the position under (x, y) on the globe, or null off the disc.
 * Like the game, the left half reads one column further out than it's
 * drawn, and the centre row (y = 79, drawn as the north's first) is read
 * the southern way.
 */
export function globePick(g: Uint8Array, view: GlobeView, x: number, y: number): MapView | null {
  if (!onGlobe(x, y)) return null;
  const bx = y - 79;
  // the row |y − 79|: each row is its length −(b + 1) and that many bytes
  let cx = Math.abs(bx) + 1;
  let si = 0;
  let ax = 0;
  for (;;) {
    si += ax;
    ax = -((g[si++] ?? 0xff) + 1) & 0xff;
    cx--;
    if (cx === 0 || ax === 0) break;
  }
  const end = si + ax;
  const off = x - 160;
  const col = Math.abs(off);
  si += col;
  if (si >= end) return null;
  const n = g[si];
  const w = view.ramp[RAMP_CENTRE + (bx < 0 ? n : -n)] ?? 0;
  const bp = Math.abs(s8(w));
  const rec = 0xcda + 200 * col;
  const b = g[rec + bp] ?? 0;
  let a = g[rec + bp + 100] ?? 0;
  const tab = view.tab.w;
  const half = tab[2 * b + 1] ?? 0;
  const lat2 = w & 0x8000 ? -b : b;
  if (w & 0x80) a = half - a;
  const len = u16(2 * half);
  if (!len) return null;
  if (off < 0) a = -a;
  let d = u16((tab[2 * b + 2] ?? 0) + a);
  if (d & 0x8000) d = u16(d + len);
  if (d >= len) d = u16(d - len);
  return { lon: Math.floor((d * 0x10000) / len) & 0xffff, lat: lat2 >> 1 };
}

/**
 * loc_0BAF2: where the cursor (ICONES 0x36) goes on the globe for a
 * position, or null when the game draws none (the far side, mostly). It
 * looks the position's column up in GLOBDATA's column records, its row in
 * the tilt ramp and the row lists, the way the globe was drawn.
 */
export function globeCursor(g: Uint8Array, view: GlobeView, lon: number, lat: number): { x: number; y: number } | null {
  const tab = view.tab.w;
  let flags0 = 0;
  let south = 0; // [bp+1]: north = 0xFF (the latitude is negative)
  let k = s16(lat);
  if (k < 0) {
    south = 0xff;
    k = -k;
  }
  if (k > MAX_LAT) return null;
  const half = tab[4 * k + 1];
  const p = 2 * half * u16(lon);
  let dx = u16(Math.floor(p / 0x10000) + ((p >>> 15) & 1));
  let side = 0;
  dx = u16(dx - tab[4 * k + 2]);
  if (dx & 0x8000) {
    dx = u16(-dx);
    side = 0xff;
  }
  if (dx >= half) {
    dx = u16(2 * half - dx);
    side ^= 0xff;
  }
  const quarter = half >> 1;
  if (dx >= quarter) {
    flags0 = 0x80;
    dx = u16(2 * quarter - dx);
  }
  // the column record whose range holds the distance (repnz scasb over 100 bytes, then on in the next records)
  const al = (2 * k) & 0xff;
  let di = 0xcda;
  let cx = 100;
  let column = 0;
  let saved = 0; // [bp+2] (the game leaves it as it was on the stack when the first record misses)
  for (;;) {
    let hit = -1;
    while (cx > 0) {
      cx--;
      if (g[di++] === al) {
        hit = di - 1;
        break;
      }
    }
    if (hit < 0) {
      cx = saved;
      break;
    }
    cx++;
    if ((dx & 0xff) <= (g[di + 0x63] ?? 0)) break;
    saved = cx;
    column++;
    di += 0xc7;
    if (di >= 0xcda + 0x3201) return null;
  }
  let a8 = (100 - cx) & 0xff;
  if (flags0 & 0x80) a8 = -a8 & 0xff;
  const want = (south << 8) | a8;
  // the ramp words 34…161 (DS:0x8BBB, 128 words)
  let r = -1;
  for (let i = 34; i < 34 + 128; i++)
    if (view.ramp[i] === want) {
      r = i;
      break;
    }
  if (r < 0) return null;
  const n = r - RAMP_CENTRE;
  const southRows = n < 0;
  const absN = Math.abs(n);
  // the row whose value at this column is |n| (or the nearest above it, within 2)
  let best = 0xff;
  let bestRow = 0;
  let si = 0;
  for (let bx = 54; bx > 0; bx--) {
    const b = g[si++] ?? 0xff;
    if (b === 0xff) break;
    const len = -(b + 1) & 0xff;
    if (len <= column) break;
    const v = ((g[si + column] ?? 0) - absN) & 0xff;
    si += len;
    if (v < best) {
      best = v;
      bestRow = bx;
      if (v === 0) break;
    }
  }
  if (best > 2) return null;
  let y = bestRow - 54;
  if (southRows) y = -y;
  y += 79;
  return { x: 160 + (side ? -column : column), y };
}

/**
 * One step of loc_0BA9E (the centre button, and EXIT GLOBE before the map
 * opens): turn the shorter way towards your longitude and tilt towards your
 * latitude, at most 32 columns and 24 rows at a time. True while there's
 * more to turn (the game loops while a step was cut short).
 */
export function turnTowards(view: GlobeView, lon: number, lat: number): boolean {
  const target = Math.floor((GLOBE_TURN * u16(lon)) / 0x10000);
  const full = 2 * view.tab.half(0);
  let d = s16(target - view.rotation);
  // loc_0B683: the shorter way round
  if (d >= 0) {
    const back = d - full;
    if (-back < d) d = back;
  } else {
    const fwd = full + d;
    if (-d >= fwd) d = fwd;
  }
  let more = false;
  if (d >= 0x20) {
    d = 0x20;
    more = true;
  }
  if (d <= -0x20) {
    d = -0x20;
    more = true;
  }
  let t = s16(lat) - view.tilt;
  if (t >= 0x18) {
    t = 0x18;
    more = true;
  }
  if (t <= -0x18) {
    t = -0x18;
    more = true;
  }
  view.rotate(d);
  view.tiltBy(t);
  return more;
}

// ---------------------------------------------------------------------------
// SEE RESULTS.

/** The cells counted (map_func @0xBFE3 loops over 0xC5F9 of them, divides by 0xC5F9 − 0x187). */
export const RESULTS_CELLS = 0xc5f9;
const RESULTS_DIVISOR = RESULTS_CELLS - 0x187;

/** @0xBFE3: (cell & 0x30) — 0x30 Harkonnen, 0x10 / 0x20 green or the Fremen's. Per cent, the Atreides' +1. */
export function controlledAreas(cells: Uint8Array): { harkonnen: number; atreides: number } {
  let any = 0;
  let ours = 0;
  const n = Math.min(RESULTS_CELLS, cells.length);
  for (let i = 0; i < n; i++) {
    const z = cells[i] & 0x30;
    if (!z) continue;
    any++;
    if (z !== 0x30) ours++;
  }
  const pct = (count: number) => {
    const q = Math.floor((Math.min(count, RESULTS_DIVISOR - 1) * 0x10000) / RESULTS_DIVISOR);
    const m = q * 100;
    return Math.floor(m / 0x10000) + ((m >>> 15) & 1);
  };
  return { harkonnen: pct(any - ours), atreides: pct(ours) + 1 };
}

/** The six figures in the order the game keeps them (DS:0xA4, 0xA2, 0xA8, 0xA6, 0xAC, 0xAA): Harkonnen, Atreides, … */
export const RESULT_VARS = [0xa4, 0xa2, 0xa8, 0xa6, 0xac, 0xaa] as const;
/** Their strings (written by loc_0BF26 into COMMAND 0xC4…0xCB): per cent with 3 digits, spice and men with 5 and a 0. */
export const RESULT_STRINGS = [0xc4, 0xc5, 0xc7, 0xc8, 0xca, 0xcb] as const;
/** DS:0x2494: the results' small-font lines (string, x, y, ink); their ground is 0xF0. */
export const RESULT_LINES: readonly (readonly [number, number, number, number])[] = [
  [0xc4, 20, 69, 0x3f],
  [0xc5, 48, 69, 0x25],
  [0xc6, 8, 80, 0xfb],
  [0xc7, 240, 60, 0x3f],
  [0xc8, 272, 60, 0x25],
  [0xc9, 236, 71, 0xfb],
  [0xca, 240, 131, 0x3f],
  [0xcb, 272, 131, 0x25],
  [0xcc, 236, 142, 0xfb],
  [0xaf, 35, 125, 0x25],
  [0xb0, 35, 139, 0x3f],
];
/** DS:0x2482: the day and Paul's charisma, in the tall font (ink 0xFD on 0xF0). */
export const RESULT_TITLES: readonly (readonly [number, number, number, number])[] = [
  [0xc2, 16, 6, 0xfd],
  [0xc3, 216, 6, 0xfd],
];
/** DS:0x2506: FRESK.HSQ's two little banners (Atreides, Harkonnen). */
export const RESULT_ICONS: readonly (readonly [number, number, number])[] = [
  [3, 11, 124],
  [4, 11, 136],
];
/** DS:0x24EE: the six bars' x and foot (Harkonnen bars even, in 0x3F; the Atreides' odd, in 0x25). */
export const RESULT_BARS: readonly (readonly [number, number])[] = [
  [26, 62],
  [54, 62],
  [252, 54],
  [280, 54],
  [252, 125],
  [280, 125],
];
/** The bars grow a step every 12 ticks (frame task @0xBE57), drawn at most 30 high. */
export const RESULT_BAR_TICKS = 12;
export const RESULT_BAR_MAX = 30;

export interface Results {
  /** DS:0xA4…: Harkonnen %, Atreides %, Harkonnen spice, Atreides spice, Harkonnen men, Atreides men */
  values: number[];
  /** DS:0x116A…: 1 up, 2 down, 3 the same (the small font's arrows) */
  trends: number[];
  /** DS:0xDD11…: how high each bar goes (a byte) */
  bars: number[];
}

/**
 * loc_0C02E (each new day too): who holds Dune (DS:0xA2 / 0xA4, @0xBFE3),
 * the day's spice at its best (DS:0xA6), the men on each side (DS:0xAA
 * yours, 0xAC the Harkonnens').
 */
export function countHolders(mem: GameMemory, cells: Uint8Array): void {
  const areas = controlledAreas(cells);
  mem.set16(0xa2, areas.atreides);
  mem.set16(0xa4, areas.harkonnen);
  // the spice you hold plus what's on its way, less what's owed (16-bit; 0 when it goes below)
  const held = u16(mem.u16(0xa0) + mem.u16(0x1172));
  const spice = held >= mem.u16(0x1170) ? held - mem.u16(0x1170) : 0;
  if (spice >= mem.u16(0xa6)) mem.set16(0xa6, spice);
  // the men: Harkonnen troops (+0x10 bit 7) and yours (+3 bit 7 clear), not those with +3 bit 5
  let ours = 0;
  let theirs = 0;
  let si = TROOP_BASE;
  do {
    const pop = mem.u8(si + 0x1a);
    const job = mem.u8(si + 3);
    if (!(job & 0x20)) {
      if (mem.u8(si + 0x10) & 0x80) theirs += pop;
      else if (!(job & 0x80)) ours += pop;
    }
    si += TROOP_SIZE;
  } while (mem.has(si, TROOP_SIZE) && mem.u8(si) !== 0);
  mem.set16(0xaa, ours & 0xffff);
  mem.set16(0xac, theirs & 0xffff);
}

/**
 * loc_0BED7: count who holds Dune (loc_0C02E), keep the figures and how
 * they went since last time (DS:0x115E, 0x116A). It writes them to memory
 * like the game, so a save made after shows them too.
 */
export function seeResults(mem: GameMemory, cells: Uint8Array): Results {
  mem.set16(0x115c, mem.u16(2) & 0xfff0);
  countHolders(mem, cells);
  // loc_0BF26 / loc_0BF7D: the trends
  const values = RESULT_VARS.map((a) => mem.u16(a));
  const trends = values.map((v, i) => {
    const prev = mem.u16(0x115e + 2 * i);
    mem.set16(0x115e + 2 * i, v);
    if (v !== prev) mem.set8(0x116a + i, v < prev ? 2 : 1);
    return mem.u8(0x116a + i);
  });
  const [hp, ap, hs, as, hm, am] = values;
  const bars = [(hp >> 1) + 1, (ap >> 1) + 1, (hs >> 4) + 1, (as >> 4) + 1, (hm >> 8) + 1, (am >> 8) + 1].map((b) => b & 0xff);
  return { values, trends, bars };
}

/** The results' strings with their numbers written in (COMMAND codes in, codes out). */
export function resultCodes(results: Results, raw: (str: number) => number[]): Map<number, number[]> {
  const out = new Map<number, number[]>();
  RESULT_STRINGS.forEach((str, i) => {
    const codes = raw(str).slice();
    const e = digitsEnd(codes);
    if (i < 2) writeNumber3(codes, e, results.values[i]);
    else {
      // loc_0BF61: the last digit becomes 0 and the number goes before it (shown ×10)
      if (e > 0) codes[e - 1] = 0x30;
      writeNumber5(codes, e - 1, results.values[i]);
    }
    out.set(str, codes);
  });
  return out;
}

/** DS:0x251A: the ordinal endings per language (th st nd rd; French e / er; German a dot). */
const ORDINALS: readonly number[][] = [
  [0x74, 0x68, 0x73, 0x74, 0x6e, 0x64, 0x72, 0x64],
  [0x7d, 0x20, 0x65, 0x72, 0x7d, 0x20, 0x7d, 0x20],
  [0x2e, 0x20, 0x2e, 0x20, 0x2e, 0x20, 0x2e, 0x20],
  [0x74, 0x68, 0x73, 0x74, 0x6e, 0x64, 0x72, 0x64],
  [0x14, 0x20, 0x14, 0x20, 0x14, 0x20, 0x14, 0x20],
  [0x14, 0x20, 0x14, 0x20, 0x14, 0x20, 0x14, 0x20],
  [0x14, 0x20, 0x14, 0x20, 0x14, 0x20, 0x14, 0x20],
];

/** ui_stats_draw_ingame_day_and_charisma @0xBDFA: "  2nd day on DUNE" (the day + 1) and "CHARISMA = 129" (DS:0x29 / 2). */
export function titleCodes(mem: GameMemory, raw: (str: number) => number[], lang: number): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const day = raw(0xc2).slice();
  const e = digitsEnd(day);
  // get_ingame_day_in_ax @0x1AD1: (DS:2 + 3) >> 4 in 16 bits, then + 1
  writeNumber3(day, e, (((mem.u16(2) + 3) & 0xffff) >> 4) + 1);
  // string_update_ordinal_suffix @0xBFA7
  const table = ORDINALS[Math.max(0, Math.min(ORDINALS.length - 1, lang - 1))];
  const tens = day[e - 2] ?? 0x20;
  const units = (day[e - 1] ?? 0) & 0x0f;
  let idx = 0;
  if (tens !== 0x31 && units < 4) {
    idx = units;
    if (units === 1 && lang - 1 === 1 && tens !== 0x20) idx = 0;
  }
  day[e] = table[2 * idx];
  day[e + 1] = table[2 * idx + 1];
  out.set(0xc2, day);
  const ch = raw(0xc3).slice();
  writeNumber3(ch, digitsEnd(ch), mem.u8(0x29) >> 1);
  out.set(0xc3, ch);
  return out;
}

// ---------------------------------------------------------------------------
// The game's number writers.

const isDigit = (c: number | undefined) => c !== undefined && c >= 0x30 && c <= 0x39;

/** find_last_numeric_digit_in_str_at_es_si @0xD03C: just past the first run of digits from `from`. */
export function digitsEnd(codes: number[], from = 0): number {
  let i = from;
  while (i < codes.length && !isDigit(codes[i])) i++;
  while (i < codes.length && isDigit(codes[i])) i++;
  return i;
}

const setAt = (codes: number[], i: number, c: number) => {
  if (i >= 0) {
    while (codes.length < i) codes.push(0x20);
    codes[i] = c;
  }
};

/** string_replace_number_ending_at_es_si @0xE2E3: 3 digits ending before `end` (999 at most), leading zeros as spaces. */
export function writeNumber3(codes: number[], end: number, v: number): void {
  if (v >= 1000) v = 999;
  writeTail3(codes, end, Math.floor(v / 100) + 0x30, v % 100, true);
}

/** The hundreds and the last two digits (loc_0E2F6 on): blanks while `blank` and the digit is 0. */
function writeTail3(codes: number[], end: number, hundreds: number, rest: number, blank: boolean): void {
  if (blank && hundreds === 0x30) hundreds = 0x20;
  else blank = false;
  setAt(codes, end - 3, hundreds);
  let tens = Math.floor(rest / 10) + 0x30;
  if (blank && tens === 0x30) tens = 0x20;
  setAt(codes, end - 2, tens);
  setAt(codes, end - 1, (rest % 10) + 0x30);
}

/** loc_0E31C: 5 digits ending before `end`, leading zeros as spaces. */
export function writeNumber5(codes: number[], end: number, v: number): void {
  v &= 0xffff;
  const th = Math.floor(v / 1000) & 0xff;
  const rem = v % 1000;
  let c0 = Math.floor(th / 10) + 0x30;
  let c1 = (th % 10) + 0x30;
  let blank = false;
  if (c0 === 0x30) {
    c0 = 0x20;
    if (c1 === 0x30) {
      c1 = 0x20;
      blank = true;
    }
  }
  setAt(codes, end - 5, c0);
  setAt(codes, end - 4, c1);
  writeTail3(codes, end, Math.floor(rem / 100) + 0x30, rem % 100, blank);
}
