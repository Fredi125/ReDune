/**
 * Where things go on the desert mini-map (PlayDesert.tsx) at each zoom:
 *
 * - 0 "close": the 41 × 21 cells around you, as the game's own area routine
 *   reads them (loc_0B56C: real cells, so a row near a pole is as wide as one
 *   at the equator), 8 px a cell.
 * - 1 "region": the flat map (every row stretched to 398, as on the Play
 *   tab's map) 164 × 84 around you, 2 px a unit: about a sixth of Dune.
 * - 2 "Dune": the whole flat map, 398 × 197, fitted to the same width and
 *   turned so your longitude is in the middle.
 *
 * Pure geometry (no canvas), so the tests can check it.
 */
import type { GameMemory } from "../engine/memory";
import { MAX_LAT, type WorldMap } from "../engine/travel";
import type { LocationRec } from "../engine/world";

export type Zoom = 0 | 1 | 2;
export const ZOOMS: { label: string; title: string }[] = [
  { label: "close", title: "the 41 × 21 cells around you" },
  { label: "region", title: "about a sixth of Dune around you" },
  { label: "Dune", title: "all of Dune" },
];

export const COLS = 41;
export const ROWS = 21;
export const PX = 8;
/** the mini-map's width at every zoom */
export const MAP_W = COLS * PX;
/** the flat map: every row stretched to this many units, one per latitude row */
export const FLAT_W = 398;
export const FLAT_H = 2 * MAX_LAT + 1;
const REGION = { w: 164, h: 84, k: 2 };

const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

export type Pt = [number, number];

export interface MiniView {
  zoom: Zoom;
  width: number;
  height: number;
  /** a position (a DS:4 longitude, a DS:6 latitude row | fraction << 8) on the map, also off it */
  at(lon: number, b: number): Pt;
  /** a location's mark */
  placeAt(l: LocationRec): Pt;
  /** close: the cells shown, row by row (their byte and their index in MAP) */
  cells: { value: number; cell: number }[] | null;
  /** region / Dune: where the flat map's left and top edges are, in flat units, and its scale */
  flat: { left: number; top: number; k: number } | null;
  /** how big marks are drawn at this zoom */
  size: { place: number; ring: number; you: number; trail: number; quest: number };
}

export function miniView(zoom: Zoom, mem: GameMemory, map: WorldMap): MiniView {
  const lon = mem.u16(4);
  const bx = mem.u16(6);
  const lat = s8(bx);
  if (zoom === 0) {
    const cells = map.area(lon, lat, ROWS, COLS);
    const top = Math.max(-MAX_LAT, lat - (ROWS >> 1));
    const where = new Map<number, number>();
    cells.forEach((q, i) => where.set(q.cell, i));
    const at = (dx: number, b: number): Pt => {
      const row = s8(b);
      const len = map.rowLength(row);
      let d = (dx * len) / 0x10000 - map.locate(lon, row).column;
      d = ((((d + len / 2) % len) + len) % len) - len / 2;
      return [((COLS >> 1) + 0.5 + d) * PX, (row - top + 0.5 + ((b >> 8) & 0xff) / 256) * PX];
    };
    return {
      zoom,
      width: MAP_W,
      height: ROWS * PX,
      at,
      placeAt: (l) => {
        const i = where.get(mem.u16(l.ds + 6));
        return i === undefined ? at(mem.u16(l.ds + 2), mem.u16(l.ds + 4) & 0xff) : [(i % COLS) * PX + PX / 2, Math.floor(i / COLS) * PX + PX / 2];
      },
      cells,
      flat: null,
      size: { place: PX / 2 + 1, ring: PX / 2 + 4, you: 3.5, trail: 2, quest: PX / 2 + 1 },
    };
  }
  const k = zoom === 1 ? REGION.k : MAP_W / FLAT_W;
  const vw = MAP_W / k;
  const vh = zoom === 1 ? REGION.h : FLAT_H;
  const cx = (lon / 0x10000) * FLAT_W;
  const fy = (row: number, frac: number) => row + MAX_LAT + 0.5 + frac;
  const top = zoom === 1 ? Math.min(FLAT_H - vh, Math.max(0, fy(lat, 0) - vh / 2)) : 0;
  const left = cx - vw / 2;
  const screen = (x: number, y: number): Pt => {
    let d = x - cx;
    d = ((((d + FLAT_W / 2) % FLAT_W) + FLAT_W) % FLAT_W) - FLAT_W / 2;
    return [(vw / 2 + d) * k, (y - top) * k];
  };
  return {
    zoom,
    width: MAP_W,
    height: Math.round(vh * k),
    at: (dx, b) => screen((dx / 0x10000) * FLAT_W, fy(s8(b), ((b >> 8) & 0xff) / 256)),
    placeAt: (l) => screen((mem.u16(l.ds + 2) / 0x10000) * FLAT_W, fy(s16(mem.u16(l.ds + 4)), 0)),
    cells: null,
    flat: { left, top, k },
    size: zoom === 1 ? { place: 3.5, ring: 6.5, you: 3, trail: 2, quest: 5 } : { place: 2.5, ring: 5, you: 2.5, trail: 1.5, quest: 4 },
  };
}

/** Within the map (with a margin). */
export function insideView(v: MiniView, [x, y]: Pt, margin = 0): boolean {
  return x >= -margin && y >= -margin && x < v.width + margin && y < v.height + margin;
}

/** The mark under the pointer: the nearest within its size and a few pixels. */
export function markAt<T extends { p: Pt; r: number }>(marks: T[], x: number, y: number): T | null {
  let best: T | null = null;
  let bd = Infinity;
  for (const m of marks) {
    const d = Math.hypot(m.p[0] - x, m.p[1] - y);
    if (d <= Math.max(m.r + 3, 6) && d < bd) {
      best = m;
      bd = d;
    }
  }
  return best;
}
