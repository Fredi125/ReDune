/**
 * Draws the game's command panel (rows 152–199, Paul's head reaching up to
 * row 137) the way the game does, from ICONES.HSQ and the small font in
 * DNCHAR.BIN, into a 320×200 palette-index buffer. engine/panel.ts says
 * what is on it; this says where (the UI element tables DS:0x1AE4…,
 * loc_0D48A for the menu text, @0x1A34 for the dial).
 *
 * ICONES has no palette of its own: its pictures use the screen's colours
 * 0xE0–0xFF, set by the room's furniture sheet (POR, SIET1…) or the sky
 * (SKY.HSQ in the sietch garden), so the panel's colours follow the scene
 * like the game's do (`panelPalette`).
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { drawGameText, gameCodes, type GameFont } from "../codecs/font";
import { blitSprite } from "./roomRender";
import { type Compass, DIAL_CLIP, HEAD_UP } from "../engine/panel";
import type { PanelControl } from "../engine/globe";

export const PANEL_TOP = 152;
/** Paul's head rises above the panel to row 137. */
export const PANEL_HEAD_TOP = 137;
export const SCREEN_W = 320;
export const SCREEN_H = 200;

/** The menu's five lines (DS:0x1B48: x 92–227, y 159 + 8·i, 9 rows each, sprite 0x1B). */
export const MENU_X0 = 92;
export const MENU_X1 = 228;
export const MENU_Y0 = 159;
export const MENU_STEP = 8;
/** loc_0D48A: the text starts at x = 93, one row down, after a 4-pixel space; the cell is filled to x = 227. */
const TEXT_X = 93;
const TEXT_END = 227;
const INK = 0xfa;
const PAPER = 0xf3;
const DIM_INK = 0xf5;

/** The compass (DS:0x1C76 copied to 0x1B8E): background, up, right, down, left, centre. */
const COMPASS = {
  back: [255, 162] as const,
  arrows: [
    [269, 162, 0x1d],
    [284, 172, 0x1e],
    [269, 181, 0x1f],
    [255, 172, 0x20],
  ] as const,
  centre: [269, 173, 0x24] as const,
};
const COMPASS_GROUND = { x0: 254, y0: 162, x1: 296, y1: 193 } as const;
/** The followers' boxes (DS:0x1C0C): frame 0x40, then face 0x41 + id (0xFF: the frame again). */
const FACES = [
  [35, 182],
  [58, 182],
] as const;

/** The frieze sets DS:0x1C36 (closed book), 0x1C56 (open), 0x1C66 (map), 0x1C46 (globe). */
export type Frieze = "closed" | "open" | "map" | "globe";
const FRIEZE_LEFT: Record<Frieze, number> = { closed: 0, open: 9, map: 6, globe: 6 };
/** Element 0 (DS:0x1AE6, x 22–67, y 161–195): the globe button, cleared to 0 first (flag 0x40) on the map and the globe. */
const GLOBE_BUTTON = { x0: 22, y0: 161, x1: 68, y1: 196 } as const;

export interface PanelLine {
  /** the game's character codes (a COMMAND string's bytes) */
  codes: number[];
  disabled?: boolean;
  /** the pointer is on it (fg and bg swap) */
  lit?: boolean;
}

export interface PanelView {
  lines: PanelLine[];
  compass: Compass;
  /** litArrow: an arrow under the pointer (drawn as is: the game only changes the cursor) */
  sun: [number, number] | null;
  moon: [number, number] | null;
  day: { text: string; x: number; y: number };
  faces: (number | null)[];
  /** 0 (down) … 10 (up) */
  head: number;
  frieze?: Frieze;
  /** the map's or the globe's buttons (DS:0x1CCA, 0x1DC6) in place of the walking compass */
  controls?: readonly PanelControl[];
}

/** Where a click lands on the panel. */
export type PanelHit =
  | { kind: "line"; n: number }
  | { kind: "arrow"; dir: 0 | 1 | 2 | 3 }
  | { kind: "centre" }
  | { kind: "book" }
  | { kind: "globe" }
  | { kind: "face"; n: number }
  | { kind: "head" }
  | { kind: "control"; id: string; hold: boolean };

export class PanelArt {
  private cache = new Map<number, Sprite | null>();
  constructor(
    readonly icones: SpriteFile,
    readonly small: GameFont | null,
  ) {}

  sprite(i: number): Sprite | null {
    let s = this.cache.get(i);
    if (s === undefined) {
      try {
        s = i >= 0 && i < this.icones.count ? decodeSprite(this.icones.data, i) : null;
      } catch {
        s = null;
      }
      this.cache.set(i, s);
    }
    return s;
  }
}

/**
 * Draw the panel into `index` (320×200; rows 137–151 only where the head
 * is). `drawn` marks the pixels it set (for the room rows: the head).
 */
export function drawPanel(art: PanelArt, v: PanelView, index: Uint8Array, drawn: Uint8Array): void {
  const put = (x: number, y: number, c: number) => {
    if (x < 0 || y < 0 || x >= SCREEN_W || y >= SCREEN_H) return;
    const o = y * SCREEN_W + x;
    index[o] = c;
    drawn[o] = 1;
  };
  const blit = (i: number, x: number, y: number, clip?: { x0: number; y0: number; x1: number; y1: number }) => {
    const s = art.sprite(i);
    if (!s) return;
    blitSprite(s, x, y, 0, 0, clip ? (px, py, c) => px >= clip.x0 && py >= clip.y0 && px < clip.x1 && py < clip.y1 && put(px, py, c) : put);
  };
  // the friezes (ui_set_and_draw_frieze_sides: elements 0, 1, 2 in turn),
  // the menu's top border and the little lights on the edges; on the map
  // and the globe element 0 is the globe button, its rectangle cleared to
  // colour 0 before it's drawn, under the left frieze
  const frieze = v.frieze ?? "closed";
  if (frieze === "map" || frieze === "globe") {
    for (let y = GLOBE_BUTTON.y0; y < GLOBE_BUTTON.y1; y++) for (let x = GLOBE_BUTTON.x0; x < GLOBE_BUTTON.x1; x++) put(x, y, 0);
    blit(0x0d, GLOBE_BUTTON.x0, GLOBE_BUTTON.y0);
  }
  blit(FRIEZE_LEFT[frieze], 0, 152);
  blit(3, 228, 152);
  blit(0x0e, 92, 152);
  blit(0x0c, 2, 154);
  blit(0x0c, 317, 154);
  // the menu lines (their backgrounds first, then the text)
  drawMenuLines(art, v.lines, put);
  // the compass, on its dark ground (loc_0D741: the rect DS:0x2458 filled
  // with 0xF0 while the right frieze is sprite 3–5, which it always is here)
  for (let y = COMPASS_GROUND.y0; y < COMPASS_GROUND.y1; y++)
    for (let x = COMPASS_GROUND.x0; x < COMPASS_GROUND.x1; x++) put(x, y, 0xf0);
  if (v.controls) for (const c of v.controls) blit(c.sprite, c.x0, c.y0);
  else {
    blit(v.compass.sprite, COMPASS.back[0], COMPASS.back[1]);
    COMPASS.arrows.forEach(([x, y, s], i) => v.compass.arrows[i] && blit(s, x, y));
    if (v.compass.centre) blit(COMPASS.centre[2], COMPASS.centre[0], COMPASS.centre[1]);
  }
  // with the closed book only (ui_set_and_draw_frieze_sides_closed_book
  // @0xD75A): the dial, sun and moon inside its window, the day under it…
  if (frieze === "closed") {
    const clip = { x0: DIAL_CLIP.x0, y0: DIAL_CLIP.y0, x1: DIAL_CLIP.x1, y1: DIAL_CLIP.y1 };
    if (v.sun) blit(0x4a, v.sun[0], v.sun[1], clip);
    if (v.moon) blit(0x4b, v.moon[0], v.moon[1], clip);
    if (art.small) drawGameText(art.small, gameCodes(v.day.text), v.day.x, v.day.y, (x, y, on) => put(x, y, on ? 0xfa : 0xf1));
    // …and the followers' faces (loc_0D763)
    v.faces.forEach((id, i) => {
      blit(0x40, FACES[i][0], FACES[i][1]);
      blit(0x41 + (id ?? -1), FACES[i][0], FACES[i][1]);
    });
  }
  // Paul's head and shoulders over the menu (ui_draw_head_and_shoulders @0x1797: 0x0F, then 0x10 + DS:0xE8)
  blit(0x0f, 126, 148);
  blit(0x10 + Math.max(0, Math.min(HEAD_UP, v.head)), 150, 137);
}

/** What's at (x, y) of the screen (panel rows). */
export function panelHit(v: PanelView, x: number, y: number): PanelHit | null {
  if (y >= MENU_Y0 && y < MENU_Y0 + 5 * MENU_STEP && x >= MENU_X0 && x < MENU_X1) {
    const n = Math.floor((y - MENU_Y0) / MENU_STEP);
    return n < v.lines.length ? { kind: "line", n } : null;
  }
  const inBox = (x0: number, y0: number, w: number, h: number) => x >= x0 && y >= y0 && x < x0 + w && y < y0 + h;
  if (v.controls) {
    // the click loop @0xE00A: of the buttons under the pointer, the one
    // whose middle is nearest (ours: the game weighs them its own way)
    let best: PanelControl | null = null;
    let bestD = Infinity;
    for (const c of v.controls) {
      if (!c.id || x < c.x0 || y < c.y0 || x >= c.x1 || y >= c.y1) continue;
      const d = Math.abs(2 * x - c.x0 - c.x1) + Math.abs(2 * y - c.y0 - c.y1);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    if (best) return { kind: "control", id: best.id!, hold: !!best.hold };
  }
  for (let i = 0; i < 4 && !v.controls; i++) {
    const [ax, ay] = COMPASS.arrows[i];
    if (v.compass.arrows[i] && inBox(ax, ay, 11, 11)) return { kind: "arrow", dir: i as 0 | 1 | 2 | 3 };
  }
  if (!v.controls && v.compass.centre && inBox(COMPASS.centre[0], COMPASS.centre[1], 9, 7)) return { kind: "centre" };
  // the elements DS:0x1AE6… take a click only with flag 0x80 (the loop
  // @0xE00A): the faces always, the book (element 3) with the closed-book
  // set, the globe button (element 0) with the map's (flags 0xC0)
  const frieze = v.frieze ?? "closed";
  for (let i = 0; i < 2; i++) if (frieze === "closed" && v.faces[i] !== null && inBox(FACES[i][0], FACES[i][1], 20, 15)) return { kind: "face", n: i };
  if (frieze === "map") return inBox(22, 161, 46, 35) ? { kind: "globe" } : inBox(150, 137, 20, 15) ? { kind: "head" } : null;
  if (frieze === "globe") return inBox(150, 137, 20, 15) ? { kind: "head" } : null;
  // (the open book closes on a click there too: ours, the game's book has its own clicks)
  if (inBox(24, 155, 46, 22)) return { kind: "book" };
  if (inBox(150, 137, 20, 15)) return { kind: "head" };
  return null;
}

/**
 * The colours the panel is drawn in: the scene's, and where the scene has
 * none, the throne room's (POR.HSQ, the panel's own band 0xE0–0xFF).
 */
export function panelPalette(scene: Map<number, RGB>, fallback: Map<number, RGB> | null): Map<number, RGB> {
  const out = new Map(scene);
  if (fallback) for (const [k, c] of fallback) if (k >= 0xdf && !out.has(k)) out.set(k, c);
  return out;
}

/**
 * The panel's colours as the running game has them now, read off a 320×200
 * frame of it: each colour number by what most of its pixels in the panel's
 * fixed parts (the friezes) show. Numbers that aren't there, or don't agree,
 * come from `fallback`; all of them do when words couldn't be read in what was
 * found (the screen is black, or fading, or the panel isn't on it).
 */
export function panelPaletteOf(art: PanelArt, frame: (x: number, y: number) => RGB, fallback: Map<number, RGB>): Map<number, RGB> {
  const index = new Uint8Array(SCREEN_W * SCREEN_H);
  const drawn = new Uint8Array(SCREEN_W * SCREEN_H);
  drawPanel(art, { lines: [], compass: { sprite: 0x1c, arrows: [false, false, false, false], centre: false } as unknown as Compass, sun: null, moon: null, day: { text: "", x: 0, y: 0 }, faces: [null, null], head: HEAD_UP }, index, drawn);
  const votes = new Map<number, Map<number, number>>();
  for (let y = PANEL_TOP; y < SCREEN_H; y++)
    for (let x = 0; x < SCREEN_W; x++) {
      const i = y * SCREEN_W + x;
      // (not where it changes: the compass, the dial and the faces, Paul's shoulders)
      if (!drawn[i] || (x >= COMPASS_GROUND.x0 && x < COMPASS_GROUND.x1) || (x < 80 && y >= 178)) continue;
      const [r, g, b] = frame(x, y);
      const v = votes.get(index[i]) ?? new Map<number, number>();
      if (!votes.has(index[i])) votes.set(index[i], v);
      const k = (r << 16) | (g << 8) | b;
      v.set(k, (v.get(k) ?? 0) + 1);
    }
  const out = new Map(fallback);
  for (const [c, v] of votes) {
    let all = 0;
    let best = 0;
    let most = 0;
    for (const [k, n] of v) {
      all += n;
      if (n > most) [best, most] = [k, n];
    }
    if (all >= 4 && most * 2 > all) out.set(c, [best >> 16, (best >> 8) & 0xff, best & 0xff]);
  }
  // the bubble's words on its ground, the menu's on theirs
  const light = (c: number) => {
    const [r, g, b] = out.get(c) ?? [0, 0, 0];
    return 0.3 * r + 0.59 * g + 0.11 * b;
  };
  return light(0xfb) - light(0xf0) > 20 && light(INK) - light(PAPER) > 20 ? out : new Map(fallback);
}

/** The menu's five lines alone (x 92–227, rows 159–199), for a menu of ours over the running game's. */
export function drawMenuLines(art: PanelArt, lines: readonly PanelLine[], put: (x: number, y: number, c: number) => void): void {
  const s = art.sprite(0x1b);
  if (s) for (let i = 0; i < 5; i++) blitSprite(s, MENU_X0, MENU_Y0 + MENU_STEP * i, 0, 0, put);
  if (!art.small) return;
  lines.slice(0, 5).forEach((l, i) => {
    const y = MENU_Y0 + MENU_STEP * i + 1;
    const ink = l.disabled ? DIM_INK : INK;
    const [fg, bg] = l.lit ? [PAPER, ink] : [ink, PAPER];
    const end = drawGameText(art.small!, [0x20, ...l.codes], TEXT_X, y, (x, yy, on) => x < TEXT_END && put(x, yy, on ? fg : bg));
    for (let x = end; x < TEXT_END; x++) for (let r = 0; r < art.small!.height; r++) put(x, y + r, bg);
  });
}

/** RGBA of rows y0…199 of the screen: the panel, transparent above row 152 where it drew nothing. */
export function panelRgba(index: Uint8Array, drawn: Uint8Array, palette: Map<number, RGB>, y0 = PANEL_HEAD_TOP): Uint8ClampedArray<ArrayBuffer> {
  const rows = SCREEN_H - y0;
  const out = new Uint8ClampedArray(new ArrayBuffer(SCREEN_W * rows * 4));
  for (let y = y0; y < SCREEN_H; y++)
    for (let x = 0; x < SCREEN_W; x++) {
      const i = y * SCREEN_W + x;
      const o = ((y - y0) * SCREEN_W + x) * 4;
      if (!drawn[i]) {
        if (y >= PANEL_TOP) out[o + 3] = 255; // black where nothing is drawn
        continue;
      }
      const c = palette.get(index[i]) ?? [0, 0, 0];
      out[o] = c[0];
      out[o + 1] = c[1];
      out[o + 2] = c[2];
      out[o + 3] = 255;
    }
  return out;
}
