/**
 * The book's pages drawn as the game draws them (loc_0B039), in BOOK.HSQ's
 * colours: the paper (picture 3 tiled), who says it and what, in the tall
 * font with a painted first letter, set straight on both sides and centred
 * up and down; an ornament under it, the topic at the foot, the page's
 * number, the strip of film.
 */
import { drawGameText, type GameFont, gameCodes } from "../codecs/font";
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { LINE_STEP, layoutText } from "./bubble";
import { blitSprite } from "./roomRender";

export const PAGE_W = 320;
export const PAGE_H = 152;
/** DS:0x2265, margins @0x8D22 */
const MARGIN = { left: 0x3c, right: 0x32, top: 10, bottom: 10 } as const;
const INK = 0x64;
const EDGE = 0x53;
/** @0xD0D1: the letters painted in BOOK.HSQ (pictures 5–0x0D) and how far each pushes the text */
const PAINTED = "ADELOPSTU";
const PAINTED_W = [0x23, 0x1e, 0x1c, 0x21, 0x19, 0x18, 0x18, 0x17, 0x1f];
/** the page's back is this much lighter (DN386 @0x2B34): colours 0x60, 0x61 → 0x62, 0x63 */
export const PAPER = [0x60, 0x61] as const;
export const PAPER_BACK = 2;

export class BookArt {
  private cache = new Map<number, Sprite | null>();
  readonly palette: Map<number, RGB>;
  constructor(readonly file: SpriteFile) {
    this.palette = file.palette;
  }
  sprite(i: number): Sprite | null {
    let s = this.cache.get(i);
    if (s === undefined) {
      try {
        s = i < this.file.count ? decodeSprite(this.file.data, i) : null;
      } catch {
        s = null;
      }
      this.cache.set(i, s);
    }
    return s;
  }
  /** Draw picture `i` at (x, y) as the game does (see-through where it's colour 0). */
  put(fb: Uint8Array, i: number, x: number, y: number): void {
    const s = this.sprite(i);
    if (s) blitSprite(s, x, y, 0, 0, (px, py, c) => px >= 0 && py >= 0 && px < PAGE_W && py < PAGE_H && (fb[py * PAGE_W + px] = c));
  }
}

export function drawCover(art: BookArt): Uint8Array {
  const fb = new Uint8Array(PAGE_W * PAGE_H);
  art.put(fb, 0, 0, 0);
  return fb;
}

export interface PageText {
  /** "And the Duke said to Paul:" (COMMAND 0xF3 + who; " " for the narrator: nothing) */
  heading: number[];
  text: string;
  /** what it's about, at the foot (not on the first page: @0xB0B6) */
  topic: number[] | null;
  /** its number, from 1 */
  number: number;
  /** its film (engine/book.ts `pageFilm`), or null */
  film: number | null;
}

export function drawPage(art: BookArt, tall: GameFont, small: GameFont | null, p: PageText): Uint8Array {
  const fb = new Uint8Array(PAGE_W * PAGE_H);
  const paper = art.sprite(3);
  if (paper) for (let y = 0; y < PAGE_H; y++) for (let x = 0; x < PAGE_W; x++) fb[y * PAGE_W + x] = paper.pixels[(y % paper.height) * paper.width + (x % paper.width)];
  const ink = (x: number, y: number, on: boolean, c = INK) => {
    if (on && x >= 0 && y >= 0 && x < PAGE_W && y < PAGE_H) fb[y * PAGE_W + x] = c;
  };
  // the words: a heading that starts with a space is none (@0xB135)
  const words = gameCodes(p.text);
  let codes: number[] = p.heading.length && p.heading[0] !== 0x20 ? [...p.heading, 0x20, ...words] : words;
  while (codes[0] === 0x20 || codes[0] === 0x0d) codes = codes.slice(1);
  // the first letter painted (loc_0D0FF), if BOOK.HSQ has it: as wide as the game counts it
  const first = PAINTED.indexOf(String.fromCharCode(codes[0] ?? 0));
  const CAP = 0x02;
  const font: GameFont = first < 0 ? tall : { ...tall, widths: tall.widths.map((w, i) => (i === CAP ? PAINTED_W[first] : w)) };
  if (first >= 0) codes = [CAP, ...codes.slice(1)];
  const lines = layoutText(font, codes, PAGE_W - MARGIN.left - MARGIN.right);
  const room = PAGE_H - MARGIN.top - MARGIN.bottom;
  const y0 = MARGIN.top + (Math.max(0, room - lines.length * LINE_STEP) >> 1);
  lines.forEach((l, i) => {
    let x: number = MARGIN.left;
    const y = y0 + i * LINE_STEP;
    l.words.forEach((w, k) => {
      let from = w;
      if (!i && !k && first >= 0) {
        art.put(fb, 5 + first, x, Math.max(0, y - 0x13));
        x += PAINTED_W[first];
        from = w.slice(1);
      }
      x = drawGameText(tall, from, x, y, ink);
      x += l.space + (k < l.extra ? 1 : 0);
    });
  });
  for (let x = 0; x < PAGE_W; x++) for (const y of [0, PAGE_H - 1]) fb[y * PAGE_W + x] = EDGE;
  for (let y = 0; y < PAGE_H; y++) for (const x of [0, PAGE_W - 1]) fb[y * PAGE_W + x] = EDGE;
  // the ornament half way from the words to the foot (@0xB094)
  const after = y0 + lines.length * LINE_STEP;
  const at = after + Math.floor((0x8c - after) / 2);
  if (at < 0x8a) art.put(fb, 4, 0x93, at);
  if (p.topic) drawGameText(tall, p.topic, 0xfa, 0x8b, ink);
  if (small) drawGameText(small, gameCodes(String(p.number).padStart(2, " ").slice(-2)), 0x132, 3, (x, y, on) => ink(x, y, on, EDGE));
  // the strip: three frames of it, one under the other (DS:0x2412)
  if (p.film !== null) for (const y of [5, 0x11, 0x1d]) art.put(fb, 0x0e + p.film, 6, y);
  return fb;
}

export function pageRgba(fb: Uint8Array, palette: ReadonlyMap<number, RGB>): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(fb.length * 4);
  for (let i = 0; i < fb.length; i++) {
    const c = palette.get(fb[i]) ?? [0, 0, 0];
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  }
  return out;
}
