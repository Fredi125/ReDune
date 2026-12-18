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
 * The real DNCDPRG `SAL_polygon` fill (ground-truthed from the disasm): a planar
 * 8.8 fixed-point gradient — colour = `(polySubtype<<8 + Δx·xOffset + Δy·yOffset) >> 8`
 * where xOffset/yOffset are the already-×16 slopes (per pixel / per scanline),
 * seeded at each scanline's left edge — plus a 2-bit Galois-LFSR dither
 * `(lfsr & 3) − 1` that the driver's span loop (DN386 @0x38FD) adds to EVERY
 * pixel. The register is seeded 1 when `polyType & 0x3E` (a stipple over
 * colour−1..+2), else 0 (SAL_polygon @0x3C91), where it stays 0, so a flat
 * polygon draws its colour − 1: the throne room's upper wall, subtype 0x82,
 * is index 0x81 on screen (checked against an in-game 320×200 frame).
 * Colours are raw palette indices (the room scene palette, mostly the
 * 0x80–0xBF cycling band), NOT a GLOBDATA gradient table (that's the globe).
 */
export function fillPolygon(cmd: PolyCmd, put: PixelSink) {
  const pts: [number, number][] = [[cmd.initX, cmd.initY], ...cmd.verticesPass1, ...[...cmd.verticesPass2].reverse()];
  if (pts.length < 3) return;
  let top = Infinity;
  let bot = -Infinity;
  for (const p of pts) {
    if (p[1] < top) top = p[1];
    if (p[1] > bot) bot = p[1];
  }
  const yTop = Math.floor(top);
  const tap = ((cmd.polyType & 0x3e) << 8) | 2;
  let lfsr = cmd.polyType & 0x3e ? 1 : 0; // the LFSR runs on across scanlines
  const base = (cmd.polySubtype & 0xff) << 8;
  const yStart = Math.max(0, yTop);
  const yEnd = Math.min(199, Math.ceil(bot));
  for (let y = yStart; y <= yEnd; y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const ya = a[1];
      const yb = b[1];
      if ((ya <= y && yb > y) || (yb <= y && ya > y)) {
        xs.push(a[0] + ((y - ya) / (yb - ya)) * (b[0] - a[0]));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((p, q) => p - q);
    const scanPhase = base + (y - yTop) * cmd.yOffset; // phase reseeds at each scanline's left edge
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const lx = Math.max(0, Math.ceil(xs[k]));
      const rx = Math.min(319, Math.floor(xs[k + 1]));
      let phase = scanPhase;
      for (let x = lx; x <= rx; x++) {
        const carry = lfsr & 1;
        lfsr >>= 1;
        if (carry) lfsr ^= tap;
        put(x, y, (((phase >> 8) & 0xff) + (lfsr & 3) - 1) & 0xff);
        phase += cmd.xOffset;
      }
    }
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
 * VIL6, DV1-4, DF1-4, DH0-3: one 320×152 8-bit image each), drawn opaque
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
