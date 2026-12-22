/**
 * Pictures of the story's scenes (engine/scenes.ts), drawn the way
 * DNCDPRG.EXE does (addresses in the Cryogenic listing):
 *
 * - the night with Chani: the two of them in the room (@0x1422, CHANKISS.HSQ 0 at
 *   (78, 33)); the kiss (@0x1442): the room 1½ times as big from row 50 on
 *   (the driver's entry 37, mode 3), CHANKISS.HSQ 1 at (26, 4);
 * - the sunset (loc_014AC): FINAL.HSQ 0–2 one over the other, then Chani's
 *   and Paul's close-ups (loc_00F13: hers 15 lower, his 45 to the right);
 * - THE END (loc_014C9): the hawk (FINAL 3 at (52, 0)) on colour 0x8F, the
 *   words (4) at (90, 64);
 * - the cast (loc_0167C): a card for each (table @0x165A), their name (string
 *   0x120 + card) under the picture at (10, 157); the credits, the sunset;
 * - the mirror (loc_00ED0): MIRROR.HSQ 1 and 2 with Paul between them;
 * - the flying machine's cabin with a warning (loc_0439F) or a companion
 *   (@0x36AE, ORNYCAB.HSQ).
 *
 * Everything is 320×152 RGBA.
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { Portrait } from "../codecs/portrait";
import { portraitImage, talkAnimation } from "../codecs/portrait";
import type { Scene } from "../engine/scene";
import type { GameMemory } from "../engine/memory";

export const PIC_W = 320;
export const PIC_H = 152;
export type Pic = Uint8ClampedArray<ArrayBuffer>;
export interface Head {
  file: SpriteFile;
  portrait: Portrait;
}

export const blankPic = (c: RGB = [0, 0, 0]): Pic => {
  const p = new Uint8ClampedArray(PIC_W * PIC_H * 4);
  for (let i = 0; i < p.length; i += 4) p.set([c[0], c[1], c[2], 255], i);
  return p;
};

const sprites = new WeakMap<SpriteFile, Map<number, Sprite | null>>();
function spriteOf(f: SpriteFile, i: number): Sprite | null {
  let m = sprites.get(f);
  if (!m) sprites.set(f, (m = new Map()));
  if (!m.has(i)) {
    try {
      m.set(i, i < f.count ? decodeSprite(f.data, i) : null);
    } catch {
      m.set(i, null);
    }
  }
  return m.get(i)!;
}

/** A sheet's sprite over a picture, in the sheet's colours (`more`: the others'). */
export function putSprite(pic: Pic, f: SpriteFile, i: number, x0: number, y0: number, more?: ReadonlyMap<number, RGB> | null, mirror = false): void {
  const s = spriteOf(f, i);
  if (!s) return;
  for (let y = 0; y < s.height; y++) {
    const Y = y0 + y;
    if (Y < 0 || Y >= PIC_H) continue;
    for (let x = 0; x < s.width; x++) {
      const X = x0 + x;
      const v = s.pixels[y * s.width + (mirror ? s.width - 1 - x : x)];
      if (X < 0 || X >= PIC_W || (s.depth === 8 ? s.paletteOffset === 0xff && !v : v === s.paletteOffset)) continue;
      const c = f.palette.get(v) ?? more?.get(v);
      if (c) pic.set([c[0], c[1], c[2], 255], (Y * PIC_W + X) * 4);
    }
  }
}

/** A close-up over a picture, moved by (dx, dy). */
export function putHead(pic: Pic, h: Head, frame: number[], dx = 0, dy = 0): void {
  const img = portraitImage(h.file, h.portrait, frame);
  for (let y = 0; y < img.height; y++) {
    const Y = h.portrait.y + dy + y;
    if (Y < 0 || Y >= PIC_H) continue;
    for (let x = 0; x < img.width; x++) {
      const X = h.portrait.x + dx + x;
      if (X < 0 || X >= PIC_W) continue;
      const i = (y * img.width + x) * 4;
      if (img.data[i + 3]) pic.set(img.data.subarray(i, i + 4), (Y * PIC_W + X) * 4);
    }
  }
}

/** Nothing drawn, all see-through: for what stands before a room. */
export const clearPic = (): Pic => new Uint8ClampedArray(PIC_W * PIC_H * 4);

/** The empty room's pixels in its colours, the sheet `f`'s laid over them. */
export function roomPic(scene: Scene, f: SpriteFile | null = null): Pic {
  const pic = blankPic();
  for (let i = 0; i < PIC_W * PIC_H; i++) {
    if (!scene.roomDrawn[i]) continue;
    const c = f?.palette.get(scene.room[i]) ?? scene.palette.get(scene.room[i]);
    if (c) pic.set([c[0], c[1], c[2], 255], i * 4);
  }
  return pic;
}
/** The two of them in the room, at night (@0x1422). */
export function loversPic(chankiss: SpriteFile, more: ReadonlyMap<number, RGB>): Pic {
  const pic = clearPic();
  putSprite(pic, chankiss, 0, 0x4e, 0x21, more);
  return pic;
}
/** The kiss (@0x1442), before the part of the room it's zoomed on (KISS_ROOM). */
export function kissPic(chankiss: SpriteFile, more: ReadonlyMap<number, RGB>): Pic {
  const pic = clearPic();
  putSprite(pic, chankiss, 1, 0x1a, 4, more);
  return pic;
}
/** The part of the room behind the kiss, 1½ times as big: 213⅓ × 101⅓ from row 50. */
export const KISS_ROOM = { x: 0, y: 50, w: PIC_W / 1.5, h: PIC_H / 1.5 } as const;
/** Chani's and Paul's close-ups before the hall (loc_00F13: hers 15 lower, his 45 to the right). */
export function pairPic(chani: Head | null, paul: Head | null, face: number, pic: Pic = clearPic()): Pic {
  if (chani) putHead(pic, chani, talkAnimation(chani.portrait)[0], 0, 0x0f);
  if (paul) putHead(pic, paul, talkAnimation(paul.portrait, face)[0], 0x2d, 0);
  return pic;
}

/** Paul's face (loc_0917A, DS:0x47D0): he changes with the days (every 4) and the sun (DS:0xF4 ≥ 0x10). */
export function paulFace(mem: GameMemory): number {
  return 2 * Math.min(8, mem.u16(2) >> 6) + (mem.u8(0xf4) >= 0x10 ? 1 : 0) + 1;
}

export function sunsetPic(final: SpriteFile, chani: Head | null, paul: Head | null, face: number): Pic {
  const pic = blankPic();
  for (const i of [0, 1, 2]) putSprite(pic, final, i, 0, 0);
  return pairPic(chani, paul, face, pic);
}
/** The hawk, and the words once `words`. */
export function theEndPic(final: SpriteFile, words: boolean): Pic {
  const pic = blankPic(final.palette.get(0x8f) ?? [0, 0, 0]);
  putSprite(pic, final, 3, 0x34, 0);
  if (words) putSprite(pic, final, 4, 0x5a, 0x40);
  return pic;
}
export function castTitlePic(final: SpriteFile): Pic {
  const pic = blankPic();
  putSprite(pic, final, 5, 0x40, 0x34);
  return pic;
}
/** The Baron's room (@0x09AD: BACK.HSQ by the list DS:0x153A: a curtain, the same mirrored, the light between). */
export function baronPic(back: SpriteFile): Pic {
  const pic = blankPic();
  putSprite(pic, back, 4, 0, 0, null, true);
  putSprite(pic, back, 4, 236, 0);
  putSprite(pic, back, 3, 83, 0);
  return pic;
}

/** Paul's card (loc_0094A): the sky, the desert (INTDS.HSQ at row 60), his close-up. */
export function paulCardPic(sky: Sprite | null, skyColours: ReadonlyMap<number, RGB> | null, intds: SpriteFile): Pic {
  const pic = blankPic();
  putSky(pic, sky, skyColours);
  putSprite(pic, intds, 0, 0, 0x3c, skyColours);
  return pic;
}
function putSky(pic: Pic, sky: Sprite | null, colours: ReadonlyMap<number, RGB> | null): void {
  if (!sky || !colours) return;
  for (let y = 0; y < Math.min(PIC_H, sky.height); y++)
    for (let x = 0; x < PIC_W; x++) {
      const c = colours.get(sky.pixels[y * sky.width + x]);
      if (c) pic.set([c[0], c[1], c[2], 255], (y * PIC_W + x) * 4);
    }
}

/** The cast's cards (table @0x165A): who, their room, how far their close-up is moved to the right. */
export interface CastCard {
  kind: "title" | "paul" | "room" | "baron" | "credits" | "sunset";
  who?: number;
  /** DS:4 / DS:6 of the room behind them */
  room?: number;
  at?: number;
  dx?: number;
}
export const CAST: readonly CastCard[] = [
  { kind: "title" },
  { kind: "paul" },
  { kind: "room", who: 0, room: 0x200a, at: 0x180 },
  { kind: "room", who: 1, room: 0x2003, at: 0x180 },
  { kind: "room", who: 4, room: 0x2006, at: 0x180 },
  { kind: "room", who: 3, room: 0x2004, at: 0x180 },
  { kind: "room", who: 0x0b, room: 0x3002, at: 0x280 },
  { kind: "room", who: 8, room: 0x0703, at: 0x1180 },
  { kind: "room", who: 2, room: 0x2008, at: 0x180 },
  { kind: "room", who: 5, room: 0x0802, at: 0x1080 },
  { kind: "baron", who: 9, dx: 0x52 },
  { kind: "room", who: 0x0a, room: 0x3002, at: 0x280, dx: 0x3a },
  { kind: "room", who: 7, room: 0x0803, at: 0x1080 },
  { kind: "room", who: 6, room: 0x1005, at: 0x3f80 },
  { kind: "credits" },
  { kind: "sunset" },
];
/** The card's name: COMMAND string 0x121 + n (@0x16A4, @0x16CC). */
export const castString = (card: number) => 0x121 + card;
/** A card stays 600 ticks (@0x16E1). */
export const CARD_TICKS = 0x258;

/** The ornithopter's instrument panel over the sky with the warning's screen (loc_0439F: the list DS:0x14B4). */
export function cockpitPic(pan: SpriteFile, sky: Sprite | null, skyColours: ReadonlyMap<number, RGB> | null): Pic {
  const pic = blankPic();
  putSky(pic, sky, skyColours);
  putSprite(pic, pan, 0, 0, 0x13);
  putSprite(pic, pan, 1, 0x0a, 0x2b);
  putSprite(pic, pan, 2, 0x4f, 0x2d);
  return pic;
}
/** Inside the machine, what's outside (`out`) through its windows. */
export function cabinPic(cab: SpriteFile, out: Pic | null = null): Pic {
  const pic = out ? (out.slice() as Pic) : blankPic();
  putSprite(pic, cab, 0, 0, 0);
  return pic;
}
export function mirrorPic(mirror: SpriteFile, paul: Head | null, face: number, chani: Head | null = null): Pic {
  const pic = blankPic();
  putSprite(pic, mirror, 1, 0, 0);
  if (chani) pairPic(chani, paul, face, pic);
  else if (paul) putHead(pic, paul, talkAnimation(paul.portrait, face)[0]);
  putSprite(pic, mirror, 2, 0, 0);
  return pic;
}

/** a → b by t (0–1), in place of the game's palette fades. */
export function mixPics(a: Pic, b: Pic, t: number): Pic {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = new Uint8ClampedArray(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + (b[i] - a[i]) * t;
  return out;
}

const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
/** The game's dissolve (effect 0x10, docs/vga_overlays.md): to black in 16 passes, then in, 4×4 pixels at a time. */
export function dissolvePics(a: Pic, b: Pic, t: number): Pic {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const pass = Math.floor(t * 32);
  const out = blankPic();
  for (let y = 0; y < PIC_H; y++)
    for (let x = 0; x < PIC_W; x++) {
      const n = ORDER[(y & 3) * 4 + (x & 3)];
      const src = pass < 16 ? (n >= pass ? a : null) : n < pass - 16 ? b : null;
      if (src) {
        const i = (y * PIC_W + x) * 4;
        out.set(src.subarray(i, i + 4), i);
      }
    }
  return out;
}
