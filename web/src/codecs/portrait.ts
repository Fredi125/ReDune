/**
 * ReDune codecs — the talking heads (LETO.HSQ, JESS.HSQ, … FRM3.HSQ,
 * PAUL.HSQ): the close-up a character is shown in while you talk.
 *
 * Each file is an ordinary sprite sheet (codecs/sprite.ts) of pieces (the
 * shoulders, the head, mouths, eyes…), followed right after the last sprite
 * by an animation block that puts them together:
 *
 *   +0   u16  the block's size from +2 to the end of the file
 *   +2   u16  x, +4 u16 y   where the picture goes in the room area
 *   +6   u16  width, +8 u16 height   its box (height 152: the room area)
 *   +10  u16  where the animation table starts, from +12, + 2
 *   +12  the group table: u16 offsets (from +12) of the groups; the first
 *        offset is also the table's size (every entry is a group: the last
 *        one too, MOIS.HSQ's ninth dust cloud). A group is a list of 3-byte
 *        pieces [sprite + 1, x, y] (bytes, from the box's corner) ended by 0.
 *        Sprite byte 0xFF (index 254 here) draws nothing.
 *   then the animation table: u16 offsets (from the table; the first is
 *        the table's size) of the animations, each a list of frames: bytes =
 *        group + 2, 0 ends a frame, 0xFF ends the animation.
 *
 * Which animation (loc_09A7B @0x9A7B): most heads have six, 0–3 gestures, 4
 * = talking (64 frames, entered at a random multiple of 8), 5 = holding
 * something up (action 10 of a line, loc_09AB4). The Fremen, the smugglers
 * and Paul have several faces in one file, face v talking in animation
 * v − 1 (`talkAnimation`). The captain in chains uses the animations 5 on.
 *
 * Frame 0 of animation 0 is the character at rest (mouth closed). The
 * layout was found with swift-dune's reading of it (SpriteAnimation.swift)
 * and checked on all 18 heads: the size word always matches the file.
 */

import { decodeSprite, spriteEnd, type RGB, type Sprite, type SpriteFile } from "./sprite";

export interface PortraitPiece {
  sprite: number;
  x: number;
  y: number;
}

export interface Portrait {
  x: number;
  y: number;
  width: number;
  height: number;
  /** groups of pieces (drawn in order) */
  groups: PortraitPiece[][];
  /** animations: frames, each a list of group indices */
  anims: number[][][];
}

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);

/** The animation block of a talking head, or null when the sheet has none. */
export function parsePortrait(file: SpriteFile): Portrait | null {
  const d = file.data;
  let end = 0;
  for (let i = 0; i < file.count; i++) end = Math.max(end, spriteEnd(d, i));
  // The size word sits 2 bytes before the stream's end (the row padding of
  // the last sprite can differ by a byte or two: look round it).
  let b = -1;
  for (let p = Math.max(2, end - 8); p <= end + 8 && p + 12 <= d.length; p++) {
    if (u16(d, p) === d.length - (p + 2) && u16(d, p + 6) > 0 && u16(d, p + 6) <= 320 && u16(d, p + 8) > 0 && u16(d, p + 8) <= 200) {
      b = p;
      break;
    }
  }
  if (b < 0) return null;
  const width = u16(d, b + 6);
  const height = u16(d, b + 8);
  const t = b + 12;
  const tableBytes = u16(d, t);
  if (tableBytes < 4 || tableBytes & 1 || t + tableBytes > d.length) return null;
  const groups: PortraitPiece[][] = [];
  for (let g = 0; g < tableBytes / 2; g++) {
    let p = t + u16(d, t + g * 2);
    const pieces: PortraitPiece[] = [];
    while (p + 2 < d.length && d[p] !== 0) {
      pieces.push({ sprite: d[p] - 1, x: d[p + 1], y: d[p + 2] });
      p += 3;
    }
    groups.push(pieces);
  }
  const at = t + u16(d, b + 10) - 2;
  const offs: number[] = [];
  // (the first offset is the table's size, as in the group table; they always go up)
  for (let k = 0; at + k * 2 + 1 < d.length; k++) {
    if (offs.length && k * 2 >= offs[0]) break;
    const v = u16(d, at + k * 2);
    if (offs.length && v <= offs[offs.length - 1]) break;
    offs.push(v);
  }
  const anims = offs.map((o) => {
    const frames: number[][] = [];
    let fr: number[] = [];
    for (let p = at + o; p < d.length && d[p] !== 0xff; p++) {
      if (d[p] === 0) {
        frames.push(fr);
        fr = [];
      } else fr.push(d[p] - 2);
    }
    if (fr.length) frames.push(fr);
    return frames;
  });
  return { x: u16(d, b + 2), y: u16(d, b + 4), width, height, groups, anims };
}

/**
 * The animation a head talks with: `face` = DS:0x47D0 (0: a file with one
 * face, else its face number, from 1), `shift` = DS:0xF0 / 2 (5: the captain
 * in chains).
 */
export function talkAnimation(p: Portrait, face = 0, shift = 0): number[][] {
  const a = p.anims[(face ? face - 1 : 4) + shift] ?? p.anims[face ? face - 1 : 4] ?? p.anims[0];
  return a?.length ? a : [[0]];
}
/** …and the one it holds something up with (loc_0A25B: 5, the next face's two further). */
export function showAnimation(p: Portrait, face = 0): number[][] | null {
  return p.anims[face ? 5 + 2 * (face - 1) + 1 : 5] ?? null;
}

/** One frame (default: the character at rest) as RGBA in the portrait's box, transparent where nothing is drawn. */
export function portraitImage(file: SpriteFile, portrait: Portrait, frame?: number[], palette: Map<number, RGB> = file.palette): { width: number; height: number; data: Uint8ClampedArray } {
  const { width, height } = portrait;
  const data = new Uint8ClampedArray(width * height * 4);
  const groups = frame ?? portrait.anims[0]?.[0] ?? [0];
  const cache = new Map<number, Sprite | null>();
  for (const g of groups)
    for (const piece of portrait.groups[g] ?? []) {
      if (piece.sprite < 0 || piece.sprite >= file.count) continue;
      let s = cache.get(piece.sprite);
      if (s === undefined) {
        try {
          s = decodeSprite(file.data, piece.sprite);
        } catch {
          s = null;
        }
        cache.set(piece.sprite, s);
      }
      if (!s) continue;
      const transparent = s.paletteOffset; // nibble 0 of a 4-bit sprite
      for (let y = 0; y < s.height; y++)
        for (let x = 0; x < s.width; x++) {
          const v = s.pixels[y * s.width + x];
          if (s.depth !== 8 && v === transparent) continue;
          const px = piece.x + x;
          const py = piece.y + y;
          if (px < 0 || py < 0 || px >= width || py >= height) continue;
          const c = palette.get(v);
          if (!c) continue;
          const o = (py * width + px) * 4;
          data[o] = c[0];
          data[o + 1] = c[1];
          data[o + 2] = c[2];
          data[o + 3] = 255;
        }
    }
  return { width, height, data };
}
