/**
 * Room rendering in palette indices (no DOM): the SAL polygons, line fills
 * and furniture sprites of one room section, drawn the way draw_SAL does.
 * Used by the Rooms tab's canvas and for comparing against the game's own
 * frames (the empty-room plate behind HD room overrides).
 */
import type { SalSection } from "../codecs/sal";
import type { Sprite } from "../codecs/sprite";

export type PixelSink = (x: number, y: number, idx: number) => void;
type PolyCmd = {
  polyType: number;
  polySubtype: number;
  xOffset: number;
  yOffset: number;
  initX: number;
  initY: number;
  verticesPass1: [number, number][];
  verticesPass2: [number, number][];
};

/**
 * The game's own polygon fill, step for step: `SAL_polygon` @0x3BE9 walks the
 * outline with `draw_gradient_section` @0x3E13 into an edge buffer (DS:0x4C60,
 * one x per row for each side: pass 1 into the first word, pass 2 and the
 * closing edge into the second), then fills each row from the smaller x to
 * the larger, both included, through the VGA driver's span routine (DN386
 * @0x38F5).
 *
 * - **Edges**: an edge going down writes one x per row (Bresenham, the x
 *   before each step down), a vertical edge one more than its height, a
 *   horizontal one a single entry (its left end), an edge going up nothing.
 *   Rows run from the start point's y to the y where pass 1 ends (excluded).
 * - **Colour**: a planar 8.8 gradient: the row starts at `polySubtype << 8`
 *   plus `yOffset` per row, and adds `xOffset` per pixel from where the span
 *   starts (both slopes are the file's bytes ×16).
 * - **Direction**: `polyType & 1` fills the rows right to left (`std`), so
 *   the gradient and the dither start at the right end.
 * - **Dither**: a Galois LFSR (tap `((polyType & 0x3E) << 8) | 2`) stepped
 *   before every pixel adds `(lfsr & 3) − 1`; it's seeded 1 when
 *   `polyType & 0x3E`, else 0 (@0x3C91), and runs on from row to row, so one
 *   pixel more or less in any row shifts the whole pattern after it. Seeded
 *   0 it stays 0: a flat polygon draws its colour − 1 (the throne room's
 *   upper wall, subtype 0x82, is index 0x81 on screen, as in an in-game
 *   320×200 frame).
 *
 * Colours are raw palette indices (mostly the 0x80–0xBF cycling band), not a
 * GLOBDATA gradient table (that's the globe).
 */
export function fillPolygon(cmd: PolyCmd, put: PixelSink) {
  const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
  // Edge buffer: [row·2] = pass 1's x, [row·2 + 1] = pass 2's x.
  const buf: number[] = [];
  let wp = 0;
  const write = (x: number) => {
    buf[wp] = s16(x);
    wp += 2;
  };
  // draw_gradient_section: from (x0, y0) to (x1, y1).
  const edge = (x0: number, y0: number, x1: number, y1: number) => {
    let dy = s16(y1 - y0);
    let dx = s16(x1 - x0);
    if (dy === 0) {
      write(dx < 0 ? x0 + dx : x0);
      return;
    }
    const ystep = dy < 0 ? -1 : 1;
    dy = Math.abs(dy);
    if (dx === 0) {
      for (let k = 0; k <= dy; k++) write(x0);
      return;
    }
    const xstep = dx < 0 ? -1 : 1;
    dx = Math.abs(dx);
    // Straight steps (no error overflow) move along the major axis only.
    const xMajor = dx > dy;
    const major = xMajor ? dx : dy;
    const minor = xMajor ? dy : dx;
    let err = major >> 1;
    let x = x0;
    for (let k = 0; k < major; k++) {
      err += minor;
      let mx: number;
      let my: number;
      if (err >= major) {
        err -= major;
        mx = xstep;
        my = ystep;
      } else {
        mx = xMajor ? xstep : 0;
        my = xMajor ? 0 : ystep;
      }
      if (my === 1) write(x);
      x += mx;
    }
  };
  let px = cmd.initX;
  let py = cmd.initY;
  wp = 0;
  for (const [x, y] of cmd.verticesPass1) {
    edge(px, py, x, y);
    px = x;
    py = y;
  }
  const endX = px;
  const endY = py;
  wp = 1;
  px = cmd.initX;
  py = cmd.initY;
  for (const [x, y] of cmd.verticesPass2) {
    edge(px, py, x, y);
    px = x;
    py = y;
  }
  edge(px, py, endX, endY);

  const rows = s16(endY - cmd.initY);
  const tap = ((cmd.polyType & 0x3e) << 8) | 2;
  let lfsr = cmd.polyType & 0x3e ? 1 : 0;
  const rtl = (cmd.polyType & 1) !== 0;
  let acc = (cmd.polySubtype & 0xff) << 8;
  for (let r = 0, y = cmd.initY; r < rows; r++, y++) {
    const a = buf[r * 2] ?? 0;
    const b = buf[r * 2 + 1] ?? 0;
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const step = rtl ? -1 : 1;
    let x = rtl ? hi : lo;
    let g = acc;
    for (let n = hi - lo + 1; n > 0; n--, x += step) {
      const carry = lfsr & 1;
      lfsr >>= 1;
      if (carry) lfsr ^= tap;
      put(x, y, ((g >> 8) + (lfsr & 3) - 1) & 0xff);
      g = (g + cmd.xOffset) & 0xffff;
    }
    acc = (acc + cmd.yOffset) & 0xffff;
  }
}

/** Bresenham line (the SAL "rect_fill" command is actually a solid line). */
export function drawLine(x0: number, y0: number, x1: number, y1: number, color: number, put: PixelSink) {
  x0 |= 0;
  y0 |= 0;
  x1 |= 0;
  y1 |= 0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    put(x0, y0, color);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
}


/**
 * Shrink divisors (8.8 fixed point) for the scale bits of a sprite placement,
 * from the table at DS:0x2774 used by draw_sprite (DNCDPRG @0xC26B).
 */
export const SPRITE_SCALE_DIV = [0x100, 0x120, 0x140, 0x160, 0x180, 0x1c0, 0x200, 0x280];

/**
 * Draw one sprite the way draw_sprite does for a SAL placement (@0xC22F):
 * - flag bits 0-2 (word bits 10-12): shrink by SPRITE_SCALE_DIV;
 * - flag bit 4 (word bit 14): mirrored left-right; bit 3 (word bit 13): upside down;
 * - a non-zero placement palette byte replaces the sprite's own palette offset;
 * - nibble 0 of a 4-bit sprite is transparent (decoded pixels are offset + nibble);
 * - an 8-bit picture with palette byte 0xFF skips colour 0, one with 0xFE is
 *   opaque: every byte is drawn, colour 0 too (DN386 @0x0E2D: 0xFF → @0xD07 /
 *   @0xF27 skip zero bytes, 0xFE → @0xDC5 / @0xEDA copy them).
 */
export function blitSprite(sp: Sprite, x0: number, y0: number, flags: number, palOverride: number, put: PixelSink) {
  const eight = sp.depth === 8;
  const opaque = eight && sp.paletteOffset === 0xfe;
  const div = SPRITE_SCALE_DIV[flags & 7];
  const w = flags & 7 ? Math.floor((sp.width << 8) / div) : sp.width;
  const h = flags & 7 ? Math.floor(((sp.height & 0xff) << 8) / div) : sp.height;
  const flipX = (flags & 0x10) !== 0;
  const flipY = (flags & 0x08) !== 0;
  const base = eight ? 0 : sp.paletteOffset;
  const offset = !eight && palOverride ? palOverride : base;
  // Shrunk sprites (DN386 entry 35 @0x0C5D): destination pixel i takes
  // source floor(i·div/256), counted from the far edge when mirrored or
  // flipped (the driver starts there and steps back), so a shrunk mirrored
  // sprite is not the mirror image of the shrunk one.
  for (let dy = 0; dy < h; dy++) {
    const ry = flipY ? h - 1 - dy : dy;
    const sy = flags & 7 ? (ry * div) >> 8 : ry;
    if (sy < 0 || sy >= sp.height) continue;
    for (let dx = 0; dx < w; dx++) {
      const rx = flipX ? w - 1 - dx : dx;
      const sx = flags & 7 ? (rx * div) >> 8 : rx;
      if (sx < 0 || sx >= sp.width) continue;
      const v = sp.pixels[sy * sp.width + sx];
      const nib = v - base;
      if (eight ? v === 0 && !opaque : nib === 0) continue;
      put(x0 + dx, y0 + dy, eight ? v : offset + nib);
    }
  }
}

export const ROOM_W = 320;
export const ROOM_H = 200;

/**
 * A full-screen backdrop under the room (the outside views DS0-4, DP0-3,
 * VIL1-6, DV1-4, DF1-4, DH0-3: one 320×152 8-bit image each), drawn opaque
 * from the top-left.
 */
export function drawBackdrop(sp: Sprite, put: PixelSink) {
  for (let y = 0; y < sp.height; y++) for (let x = 0; x < sp.width; x++) put(x, y, sp.pixels[y * sp.width + x]);
}

export interface RoomRender {
  /** Palette index per pixel (320×200). */
  index: Uint8Array;
  /** 1 where something was drawn. */
  drawn: Uint8Array;
  /**
   * What drew each pixel last: the index of its command in `section.commands`,
   * OWNER_BACKDROP for the outside picture, OWNER_NONE where nothing was drawn.
   */
  owner: Int16Array;
}

export const OWNER_NONE = -1;
export const OWNER_BACKDROP = -2;

/**
 * Draw one room section in palette indices. Sprite placements with index
 * < 1 are NPC slots (drawn from PERS by the engine) and are left out, so this
 * is the room without its characters.
 */
export function renderRoomIndexed(
  section: SalSection,
  sprites: (Sprite | null)[] | null,
  show: { sprites: boolean; polys: boolean; rects: boolean } = { sprites: true, polys: true, rects: true },
  backdrop?: Sprite | null,
): RoomRender {
  const index = new Uint8Array(ROOM_W * ROOM_H);
  const drawn = new Uint8Array(ROOM_W * ROOM_H);
  const owner = new Int16Array(ROOM_W * ROOM_H).fill(OWNER_NONE);
  let who = OWNER_BACKDROP;
  const put: PixelSink = (x, y, idx) => {
    if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
    index[y * ROOM_W + x] = idx & 0xff;
    drawn[y * ROOM_W + x] = 1;
    owner[y * ROOM_W + x] = who;
  };
  if (backdrop) drawBackdrop(backdrop, put);
  section.commands.forEach((cmd, ci) => {
    who = ci;
    if (cmd.type === "polygon" && show.polys) fillPolygon(cmd, put);
    else if (cmd.type === "rect_fill" && show.rects) drawLine(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.header & 0xff, put);
  });
  if (show.sprites && sprites) {
    section.commands.forEach((cmd, ci) => {
      if (cmd.type !== "sprite" || cmd.spriteIndex <= 0) return;
      const sp = sprites[cmd.spriteIndex];
      who = ci;
      if (sp) blitSprite(sp, cmd.x, cmd.y, cmd.flags, cmd.paletteOffset, put);
    });
  }
  return { index, drawn, owner };
}
