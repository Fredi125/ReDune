/**
 * A place's box on the map screen (SEE DUNE MAP): a click near a place you
 * know opens it (loc_05C76 → loc_05FB0), with what you know of the place
 * and, when you can go there from here, a menu.
 *
 * * loc_05E6D: the place clicked is the nearest of the places drawn
 *   (DS:0xA5C0's list: their marker's centre) by |dx| + |dy|, the first of
 *   equals, if under 0x14; the place whose box is up again closes it.
 * * loc_06252: how much the box tells (DS:0x46F7 − 1): 1 when there's a
 *   battle (loc_0627E: +0x0A bit 2, or your troops attacking a Harkonnen
 *   fortress, loc_05098); 2 (the name only) for a Harkonnen fortress, a
 *   place you haven't looked round (+0x0A bit 0x10) or a palace; a village
 *   1; a sietch or a fortress you hold 0.
 * * loc_05EE4 / loc_05F25: the box DS:0x1668 is 106 wide and DS:0x11D0's
 *   height for that (88 / 60 / 30), 15 to the right of the marker (130
 *   further left past x 0xD2), its middle on the marker's row within y 4 …
 *   0x94; filled 0x10, edged 0xF8 (loc_07B1B).
 * * loc_0600E: its type (COMMAND 0x44 + type, tall font, 0x9A) at
 *   (+0x0C, +4), the name (draw_location_name, 0x96) at (+4, +13); then,
 *   for 0 once the ecology is open (DS:0x0A bit 0x20), the water (loc_0605C,
 *   small font, 0x90): "water: " and the place's water (+0x1B, three
 *   digits, loc_0E295) at (+4, +23), that many drops (ONMAP 0x75, loc_0617A:
 *   width + 2 apart, closer when they don't fit) at (+4, +30); without a
 *   wind-trap (+0x0A bit 0x20) "No wind-trap" at (+10, +30). Then
 *   (loc_060AC) 12 lower "Battle:" and its balance (ONMAP 0x8E + (b +
 *   15) >> 5, at +0x2F / +6) or "Equipment:" and the place's equipment
 *   (+0x14…+0x1A, loc_07E3D, from 10 lower down to the box's bottom, "none"
 *   when there's nothing).
 * * loc_05FB0: the menu: none at the place you're at; on the way
 *   (DS:8 = 0xFF) GO THERE RIDING A WORM (DS:0x20E6) once worms can be
 *   ridden (DS:0x0A bit 0x40); at a place GO THERE FLYING AN ORNI
 *   (DS:0x20DA, @0x50DB), dim without an ornithopter free here (loc_07F27),
 *   but not from past the second room of a palace, village or fortress.
 *   Its Cancel (0xD2E2) closes the box (loc_05F91).
 *
 * Not here: the box growing out of the marker (loc_0C0E8 → driver entry
 * 0x392D).
 */
import type { GameMemory } from "./memory";
import type { MenuEntry } from "./panel";
import { freeEquipment } from "./travel";
import { equipmentLayout, troopsAt } from "./troopTalk";
import { battleCount, sietchOrHeld } from "./troopWork";
import type { LocationRec } from "./world";

/** loc_05E6D: a click this close (|dx| + |dy|) to a place's marker picks it. */
export const PLACE_CLICK_RANGE = 0x14;
/** DS:0x11D0: the box's height for each level. */
export const PLACE_BOX_HEIGHTS = [0x58, 0x3c, 0x1e] as const;
export const PLACE_BOX_WIDTH = 0x6a;
/** DS:0x1668 +8 / +9 */
export const PLACE_BOX_EDGE = 0xf8;
export const PLACE_BOX_FILL = 0x10;
/** COMMAND strings */
export const STR_BATTLE = 0x4c;
export const STR_WATER = 0x6c;
export const STR_NO_WINDTRAP = 0x6d;
export const STR_EQUIPMENT = 0x6e;
/** ONMAP pictures: a drop of water, the battle's balance (9, Harkonnens' side first) */
export const WATER_DROP = 0x75;
export const BALANCE_SPRITE = 0x8e;

/** A place marker on the screen (x, y = its centre, the game's pixels). */
export interface PlaceSpot {
  place: LocationRec;
  x: number;
  y: number;
}

/** loc_05E6D: the nearest place to (x, y), and how far (|dx| + |dy|). */
export function nearestSpot(spots: readonly PlaceSpot[], x: number, y: number): { spot: PlaceSpot; dist: number } | null {
  let best: PlaceSpot | null = null;
  let d = 0xffff;
  for (const s of spots) {
    if (s.place.kind >= 0x31) continue;
    const n = Math.abs(s.x - x) + Math.abs(s.y - y);
    if (n < d) {
      d = n;
      best = s;
    }
  }
  return best ? { spot: best, dist: d } : null;
}

/** get_location_type_string_offset: 0 sietch, 1 palace, 2 village, 3 fortress (0x30 and up: 1). */
export function placeType(kind: number): number {
  if (kind < 0x20) return 0;
  if (kind < 0x21) return 1;
  if (kind < 0x28) return 2;
  if (kind < 0x30) return 3;
  return 1;
}

/** loc_0627E: a battle at the place (+0x0A bit 2, or yours attacking a Harkonnen fortress). */
export function battleAt(mem: GameMemory, di: number): boolean {
  if (mem.u8(di + 0x0a) & 2) return true;
  if (sietchOrHeld(mem, di)) return false;
  return battleCount(mem, di).dx !== 0;
}

/** loc_06252: 0 the whole box, 1 its equipment or battle, 2 its name only. */
export function placeLevel(mem: GameMemory, di: number): 0 | 1 | 2 {
  if (battleAt(mem, di)) return 1;
  if (!sietchOrHeld(mem, di)) return 2;
  if (!(mem.u8(di + 0x0a) & 0x10)) return 2;
  const t = placeType(mem.u8(di + 8));
  if (t === 0 || t === 3) return 0;
  return t === 2 ? 1 : 2;
}

/**
 * loc_060F8 (callback loc_06155): the battle's balance, 0–255 round 0x80.
 * Your attacking troops' people (job 6) against them and their dead (+0x0E),
 * the Harkonnens' against theirs and the Harkonnens yours killed (+0x0C);
 * (yours − theirs) / the bigger, halved. The game's own wrap is kept: a
 * side at 256 (none lost) over one at 0 gives 0, not 0x100.
 */
export function battleBalance(mem: GameMemory, di: number): number {
  let bx = 0;
  let cx = 0;
  let dx = 0;
  let hark = 0;
  for (const t of troopsAt(mem, di)) {
    const pop = mem.u8(t + 0x1a);
    if (mem.u8(t + 0x10) & 0x80) {
      hark = (hark + pop) & 0xffff;
      continue;
    }
    if (mem.u8(t + 3) !== 6) continue;
    dx = (dx + pop) & 0xffff;
    cx = (cx + mem.u16(t + 0x0c)) & 0xffff;
    bx = (bx + mem.u16(t + 0x0e)) & 0xffff;
  }
  bx = (bx + dx) & 0xffff;
  const yours = bx ? Math.floor((dx * 256) / bx) & 0xffff : 0;
  cx = (cx + hark) & 0xffff;
  const theirs = cx ? Math.floor((hark * 256) / cx) & 0xffff : 0;
  const si = Math.max(yours, theirs);
  let ax = (yours - theirs) << 16 >> 16;
  if (si) ax = Math.trunc((ax * 256 + (ax < 0 ? 0xff : 0)) / si);
  return ((ax >> 1) + 0x80) & 0xff;
}

/** The balance's picture (ONMAP 0x8E–0x96). */
export const balanceSprite = (b: number) => BALANCE_SPRITE + ((b + 0x0f) >> 5);

/** loc_05F25: the box's rectangle by the marker at (x, y), for a box `height` high. */
export function placeBoxRect(x: number, y: number, height: number): { x0: number; y0: number; x1: number; y1: number } {
  let y0 = y - (height >> 1);
  if (y0 < 4) y0 = 4;
  if (y0 >= 0x94 - height) y0 = 0x94 - height;
  let x0 = x + 0x0f;
  if (x0 >= 0xd2) x0 -= 0x82;
  return { x0, y0, x1: x0 + PLACE_BOX_WIDTH, y1: y0 + height };
}

/** loc_05FB0: the box's menu (DS:0x20DA / 0x20E6), null when it has none. */
export function placeMenu(mem: GameMemory, di: number): MenuEntry[] | null {
  if (di === mem.u16(0x114e)) return null;
  const cancel: MenuEntry = { str: 0xa3, cmd: "cancelPlace" };
  if (mem.u8(8) === 0xff) return mem.u8(0x0a) & 0x40 ? [{ str: 0x5a, cmd: "wormThere", place: di }, cancel] : null;
  if (mem.u8(0x0b) > 2 && mem.u8(8) >= 0x20) return null;
  const here = mem.u16(0x114e);
  const free = here && mem.has(here, 0x1c) ? freeEquipment(mem, here)[1] : 0;
  return [{ str: 0x59, cmd: "flyThere", place: di, disabled: free <= 0 }, cancel];
}

/** What's drawn in the box, where (the game's pixels). */
export interface PlaceBoxView {
  place: LocationRec;
  level: 0 | 1 | 2;
  rect: { x0: number; y0: number; x1: number; y1: number };
  type: { str: number; x: number; y: number };
  name: { x: number; y: number };
  /** level 0 with the ecology open */
  water: { x: number; y: number; amount: number | null; drops: { x: number; y: number }[]; noWindtrap: { x: number; y: number } | null } | null;
  /** "Battle:" and the balance's picture */
  battle: { x: number; y: number; sprite: number; at: { x: number; y: number } } | null;
  /** "Equipment:" and the place's row (null: "none" at `none`) */
  equipment: { x: number; y: number; counts: number[]; items: { sprite: number; x: number; y: number }[] | null; none: { x: number; y: number } } | null;
}

/** loc_0617A: `count` copies of a picture `w` wide in a row from x to `right`. */
export function rowOfCopies(count: number, w: number, x: number, right: number): number[] {
  let cx = count & 0xff;
  if (!cx) return [];
  let room = (right - x) & 0xffff;
  let step = (w & 0x0fff) + 2;
  if (Math.floor(room / cx) < step) {
    room = (room - step) & 0xffff;
    step = Math.floor(room / cx);
    if (step < 2) {
      step = 2;
      cx = room >> 1;
    }
  }
  return Array.from({ length: cx }, (_, k) => x + k * step);
}

/** loc_05EE4 + loc_0600E: the box of the place `spot`, laid out. */
export function placeBoxView(mem: GameMemory, spot: PlaceSpot, sizeOf: (sprite: number) => { w: number; h: number } | null): PlaceBoxView {
  const di = spot.place.ds;
  const level = placeLevel(mem, di);
  const rect = placeBoxRect(spot.x, spot.y, PLACE_BOX_HEIGHTS[level]);
  const { x0, y0 } = rect;
  const view: PlaceBoxView = {
    place: spot.place,
    level,
    rect,
    type: { str: 0x44 + placeType(mem.u8(di + 8)), x: x0 + 0x0c, y: y0 + 4 },
    name: { x: x0 + 4, y: y0 + 13 },
    water: null,
    battle: null,
    equipment: null,
  };
  if (level === 2) return view;
  let y = y0 + 13;
  if (mem.u8(0x0a) & 0x20 && level === 0) {
    y += 0x0a;
    const windtrap = !!(mem.u8(di + 0x0a) & 0x20);
    const amount = mem.u8(di + 0x1b);
    const drop = sizeOf(WATER_DROP)?.w ?? 0;
    view.water = {
      x: x0 + 4,
      y,
      amount: windtrap ? amount : null,
      drops: windtrap ? rowOfCopies(amount, drop, x0 + 4, rect.x1).map((x) => ({ x, y: y + 7 })) : [],
      noWindtrap: windtrap ? null : { x: x0 + 0x0a, y: y + 7 },
    };
    y += 7;
  }
  y += 0x0c;
  if (battleAt(mem, di)) {
    view.battle = { x: x0 + 4, y, sprite: balanceSprite(battleBalance(mem, di)), at: { x: x0 + 4 + 0x2f, y: y + 6 } };
    return view;
  }
  const counts = Array.from({ length: 7 }, (_, i) => mem.u8(di + 0x14 + i));
  view.equipment = { x: x0 + 4, y, counts, items: equipmentLayout(counts, sizeOf, x0 + 4, y + 0x0a, rect.y1), none: { x: x0 + 4 + 0x0c, y: y + 0x0a + 5 } };
  return view;
}

/** loc_0E295: a byte as three characters, leading zeros as spaces (the last digit always). */
export function threeDigits(n: number): number[] {
  const v = n & 0xff;
  const h = Math.floor(v / 100);
  const t = Math.floor((v % 100) / 10);
  const u = v % 10;
  return [h ? 0x30 + h : 0x20, !h && !t ? 0x20 : 0x30 + t, 0x30 + u];
}
