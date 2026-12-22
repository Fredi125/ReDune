/**
 * The way to somewhere by ornithopter or worm (loc_04F0C @0x4F0C): the
 * video of the land under you in the hour's colours, the worm's back over it
 * (wormDraw.ts), and at the top right the small map (loc_049A0: the view of
 * SEE DUNE MAP round you, from (204, 4) to (316, 60)): the places you know,
 * where you're going (ICONES 0x2E), the way you came (0x2F) and you (0x30).
 */
import type { RGB, Sprite } from "../codecs/sprite";
import { clampMapView, type MapView, mapMarkers, mapViewAt, viewPos } from "../engine/globe";
import type { GameMemory } from "../engine/memory";
import { type Flight, flightDestination, mapPosition, step, type WorldMap } from "../engine/travel";
import type { GameTablat } from "./globeRender";
import { drawMapScreen, GAME_TICK_HZ, type MapArt, SheetArt } from "./globeScreen";
import { blitSprite } from "./roomRender";
import { PIC_H, PIC_W, type Pic } from "./storyArt";

/** A step every 0x300 ticks (@0x4F2E). */
export const RIDE_STEP_MS = (0x300 / GAME_TICK_HZ) * 1000;
/** The small map's rectangle (DS:0x148A). */
export const SMALL_MAP = { x0: 204, y0: 4, x1: 316, y1: 60 } as const;
/** How many steps of the way you came it shows (the ring CS:0xE40C). */
const TRAIL = 276;

/**
 * loc_04E8E: how high the land is where you'll be in 6 and 7 steps, for the
 * next video; the steering's own state (DS:0x11C7, 0x11CC) is left alone.
 */
export function heightAhead(mem: GameMemory, map: WorldMap): number {
  const heading = mem.u8(0x11c7);
  const fraction = mem.u16(0x11cc);
  let p = mapPosition(mem);
  for (let i = 0; i < 6; i++) p = step(mem, map, p.lon, p.lat);
  const a = map.at(p.lon, p.lat);
  p = step(mem, map, p.lon, p.lat);
  const b = map.at(p.lon, p.lat);
  mem.set8(0x11c7, heading);
  mem.set16(0x11cc, fraction);
  return (((a & 0x0f) + (b & 0x0f)) >> 1) & 0x0f;
}

/** The small map drawn over an RGBA picture. */
export function drawSmallMap(pic: Pic, o: { mem: GameMemory; map: WorldMap; tab: GameTablat; art: MapArt; palette: Map<number, RGB>; flight: Flight | null }): void {
  const view = clampMapView(mapViewAt(o.mem));
  const fb = new Uint8Array(PIC_W * PIC_H);
  drawMapScreen(fb, o.art, o.map.cells, o.tab, view, mapMarkers(o.mem, o.map, view).filter((m) => m.sheet !== "ICONES"));
  const w = SMALL_MAP.x1 - SMALL_MAP.x0;
  const h = SMALL_MAP.y1 - SMALL_MAP.y0;
  const cx = 160 - (w >> 1);
  const cy = 76 - (h >> 1);
  const put = (s: Sprite | null, x: number, y: number) => {
    if (!s) return;
    blitSprite(s, x - 1, y - 1, 0, 0, (px, py, c) => {
      if (px > cx && py > cy && px < cx + w - 1 && py < cy + h - 1) fb[py * PIC_W + px] = c;
    });
  };
  const at = (lon: number, lat: number) => screenOf(o.map, view, lon, lat);
  for (const p of (o.flight?.path ?? []).slice(-TRAIL)) {
    const q = at(p.lon, p.lat);
    put(o.art.icones.sprite(0x2f), q.x, q.y);
  }
  const dest = flightDestination(o.mem);
  if (dest) {
    const q = at(o.mem.u16(dest.ds + 2), o.mem.u16(dest.ds + 4));
    put(o.art.icones.sprite(0x2e), q.x, q.y);
  }
  const me = mapPosition(o.mem);
  const q = at(me.lon, me.lat);
  put(o.art.icones.sprite(0x30), q.x, q.y);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const edge = !x || !y || x === w - 1 || y === h - 1;
      const c = o.palette.get(edge ? 0xf5 : fb[(cy + y) * PIC_W + cx + x]) ?? [0, 0, 0];
      pic.set([c[0], c[1], c[2], 255], ((SMALL_MAP.y0 + y) * PIC_W + SMALL_MAP.x0 + x) * 4);
    }
}
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
function screenOf(map: WorldMap, view: MapView, lon: number, lat: number): { x: number; y: number } {
  const p = viewPos(map, view, lon, s16(lat), 2, 160, 76);
  return { x: s16(p.x), y: s16(p.y) };
}

/**
 * loc_0A28E: the window with the map round a place someone talks about:
 * PALPLAN.HSQ 7 at (168, 23), the map in (176, 32)–(288, 88). The game shows
 * it where the words would be, and only when they aren't written (DS:0x28E7
 * ≠ 1); with the words too it goes `down` rows lower, under their bubble.
 */
export const PLACE_WINDOW = { x: 0xa8, y: 0x17, w: 130, h: 74 } as const;
export function drawPlaceWindow(pic: Pic, frame: SheetArt, o: { mem: GameMemory; map: WorldMap; tab: GameTablat; art: MapArt; palette: Map<number, RGB>; place: number; down?: number }): void {
  const down = o.down ?? 0;
  const s = frame.sprite(7);
  if (s)
    blitSprite(s, PLACE_WINDOW.x, PLACE_WINDOW.y + down, 0, 0, (x, y, v) => {
      const c = frame.file.palette.get(v) ?? o.palette.get(v);
      if (c && x < PIC_W && y < PIC_H) pic.set([c[0], c[1], c[2], 255], (y * PIC_W + x) * 4);
    });
  const lon = o.mem.u16(o.place + 2);
  const lat = s16(o.mem.u16(o.place + 4));
  const view = clampMapView({ lon, lat });
  const fb = new Uint8Array(PIC_W * PIC_H);
  drawMapScreen(fb, o.art, o.map.cells, o.tab, view, mapMarkers(o.mem, o.map, view).filter((m) => m.sheet !== "ICONES"));
  const p = screenOf(o.map, view, lon, lat);
  for (let y = 0; y < 56; y++)
    for (let x = 0; x < 112; x++) {
      const X = 160 - 56 + x;
      const Y = 76 - 28 + y;
      // a ring round the place
      const d = Math.max(Math.abs(X - p.x - 2), Math.abs(Y - p.y + 3));
      const c = o.palette.get(d === 9 ? 0xf5 : fb[Y * PIC_W + X]) ?? [0, 0, 0];
      if (32 + down + y < PIC_H) pic.set([c[0], c[1], c[2], 255], ((32 + down + y) * PIC_W + 176 + x) * 4);
    }
}
export { SheetArt };
