/**
 * The game's speech bubble (draw_speech_bubble @0x8F28) and how it sets text
 * in it (loc_08B11, loc_08E16), for what the characters say and for our own
 * quests, so both look like the game's.
 *
 * The bubble is a rectangle tiled with ICONES.HSQ picture 0x1C (33×29, the
 * screen's colours 0xFA and 0xFB: blit_repeated_x @0xC370), no edge. The text
 * is the tall font in colour 0xF0, 10 rows a line, both sides straight: what's
 * left over in a line goes between its words, except in a paragraph's last
 * line, and nowhere when a line would get 30 pixels or more between two words
 * (loc_08DF0). It's centred up and down between the margins (@0x8B66).
 *
 * Someone talking has one of three sizes (DS:0x2224): the first the text fits
 * in, with room on the left for the head, which is drawn over the bubble; it
 * starts further right for some heads than for others (DS:0x22A8, @0x91CE).
 * (The game takes the next bigger one now and then, for no reason: we don't.)
 */
import { drawGameText, textWidth, type GameFont } from "../codecs/font";
import type { Sprite } from "../codecs/sprite";

export const BUBBLE_TILE = 0x1c;
export const BUBBLE_INK = 0xf0;
export const LINE_STEP = 10;
const SPACE = 6;

export interface BubbleRect {
  x: number;
  y: number;
  w: number;
  h: number;
}
interface Margins {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
/** DS:0x2224: where a talking character's words go. */
export const SPEECH_RECTS: readonly BubbleRect[] = [
  { x: 80, y: 14, w: 192, h: 72 },
  { x: 80, y: 16, w: 200, h: 86 },
  { x: 80, y: 8, w: 208, h: 97 },
];
/** DS:0x22A8: where the bubble starts, for each head (resources 2–0x13 in turn). */
export const HEAD_BUBBLE_X: Readonly<Record<string, number>> = {
  "LETO.HSQ": 96,
  "JESS.HSQ": 90,
  "HAWA.HSQ": 116,
  "IDAH.HSQ": 96,
  "GURN.HSQ": 100,
  "STIL.HSQ": 104,
  "KYNE.HSQ": 126,
  "CHAN.HSQ": 104,
  "HARA.HSQ": 106,
  "BARO.HSQ": 112,
  "FEYD.HSQ": 124,
  "EMPR.HSQ": 96,
  "HARK.HSQ": 80,
  "SMUG.HSQ": 80,
  "FRM1.HSQ": 114,
  "FRM2.HSQ": 116,
  "FRM3.HSQ": 90,
};
/** @0x9F6A */
const SPEECH_MARGINS: Margins = { left: 0x28, right: 0x10, top: 0x10, bottom: 0x10 };
/** Our quests: the width the game gives a voice without a face (DS:0x224C: x 16, 288 wide, margins 8 up and down), as tall as the text. */
const NOTE = { x: 16, y: 6, w: 288 } as const;
const NOTE_MARGINS: Margins = { left: 0x10, right: 0x10, top: 8, bottom: 8 };
/** The most lines a page of ours has. */
export const NOTE_LINES = 6;

/** With people of ours standing in the picture (a village's square): the bubble ends above their heads. */
export const PEOPLE_LINES = 4;
export const linesOver = (figures: readonly { quest?: string }[] | null | undefined): number => (figures?.some((f) => f.quest) ? PEOPLE_LINES : NOTE_LINES);

/** The characters the font hasn't got, as it can say them. */
const SAID: Record<string, string> = { "“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "…": "...", "×": "x", "→": "to", "\u00a0": " " };
/** A text of ours in the game's character codes. */
export const bubbleCodes = (s: string): number[] =>
  [...s.replace(/[“”‘’–—…×→\u00a0]/g, (c) => SAID[c])].map((c) => (c === "\n" ? 0x0d : c.charCodeAt(0))).filter((c) => c < 0x80);

export interface TextLine {
  words: number[][];
  /** between two words, and how many of the gaps get one more */
  space: number;
  extra: number;
}

/** Set text in lines of `width` pixels (loc_08E16), 0x0D ends a paragraph. */
export function layoutText(font: GameFont, codes: readonly number[], width: number): TextLine[] {
  const lines: TextLine[] = [];
  let words: number[][] = [];
  let left = width;
  const end = (last: boolean) => {
    const gaps = words.length - 1;
    const slack = Math.max(0, left);
    lines.push(last || gaps < 1 ? { words, space: SPACE, extra: 0 } : { words, space: SPACE + Math.floor(slack / gaps), extra: slack % gaps });
    words = [];
    left = width;
  };
  const word = (w: number[]) => {
    const need = textWidth(font, w);
    if (words.length && left < need) {
      // the space after the last word isn't needed
      left += SPACE;
      end(false);
    }
    words.push(w);
    left -= need + SPACE;
    if (left < 0) {
      left += SPACE;
      if (left >= 0) end(false);
    }
  };
  let w: number[] = [];
  const flush = () => {
    if (w.length) word(w);
    w = [];
  };
  for (const c of codes) {
    if (c === 0x20) flush();
    else if (c === 0x0d) {
      flush();
      if (words.length) end(true);
      else if (lines.length) Object.assign(lines[lines.length - 1], { space: SPACE, extra: 0 });
    } else w.push(c);
  }
  flush();
  if (words.length) end(true);
  else if (lines.length) Object.assign(lines[lines.length - 1], { space: SPACE, extra: 0 });
  // loc_08DF0: one line with a hole in it, and none of them is set straight
  if (lines.some((l) => l.space >= 30)) for (const l of lines) Object.assign(l, { space: SPACE, extra: 0 });
  return lines;
}

export interface Bubble {
  rect: BubbleRect;
  lines: TextLine[];
  /** where the first line starts */
  x: number;
  y: number;
}

const inRect = (rect: BubbleRect, m: Margins, lines: TextLine[]): Bubble => ({
  rect,
  lines,
  x: rect.x + m.left,
  y: rect.y + m.top + Math.max(0, (rect.h - m.top - m.bottom - lines.length * LINE_STEP) >> 1),
});

/** What a character says: the first of the game's three sizes it fits in, at the end without margins above and below (loc_08D8A). */
export function speechBubble(font: GameFont, codes: readonly number[], head = ""): Bubble {
  const m = SPEECH_MARGINS;
  const rects = SPEECH_RECTS.map((r) => ({ ...r, x: HEAD_BUBBLE_X[head] ?? r.x }));
  for (const r of rects) {
    const lines = layoutText(font, codes, r.w - m.left - m.right);
    if (lines.length * LINE_STEP + m.top + m.bottom < r.h) return inRect(r, m, lines);
  }
  const last = rects[rects.length - 1];
  const lines = layoutText(font, codes, last.w - m.left - m.right);
  const most = Math.floor(last.h / LINE_STEP);
  return inRect(last, { ...m, top: 0, bottom: 0 }, lines.slice(0, most));
}

/** A page of our own, at the top of the picture. */
export function noteBubble(font: GameFont, codes: readonly number[]): Bubble {
  const m = NOTE_MARGINS;
  const lines = layoutText(font, codes, NOTE.w - m.left - m.right).slice(0, NOTE_LINES);
  return inRect({ ...NOTE, h: lines.length * LINE_STEP + m.top + m.bottom }, m, lines);
}

/** A long text in pages a bubble can hold (`most` lines each): whole sentences while they fit, a sentence that doesn't fit alone by lines. */
export function notePages(font: GameFont, text: string, most = NOTE_LINES): number[][] {
  const width = NOTE.w - NOTE_MARGINS.left - NOTE_MARGINS.right;
  const fits = (codes: number[]) => layoutText(font, codes, width).length <= most;
  const pages: number[][] = [];
  let page: number[] = [];
  const close = () => {
    if (page.length) pages.push(page);
    page = [];
  };
  // (a closing quote or bracket belongs to its sentence)
  for (const s of text.match(/[^.!?]+(?:[.!?]+[”"’')]*|$)\s*|[.!?]+\s*/g) ?? []) {
    const codes = bubbleCodes(s.trim());
    if (!codes.length) continue;
    const joined = page.length ? [...page, 0x20, ...codes] : codes;
    if (fits(joined)) {
      page = joined;
      continue;
    }
    close();
    page = codes;
    while (!fits(page)) {
      const lines = layoutText(font, page, width);
      const cut = lines.slice(0, most).reduce((n, l) => n + l.words.length, 0);
      const words = lines.flatMap((l) => l.words);
      const join = (ws: number[][]) => ws.flatMap((w, i) => (i ? [0x20, ...w] : w));
      pages.push(join(words.slice(0, cut)));
      page = join(words.slice(cut));
    }
  }
  close();
  return pages;
}

type Put = (x: number, y: number, c: number) => void;

/** Tile the bubble's rectangle (cut at the screen's right edge, as @0x8F73). */
export function drawBubble(tile: Sprite | null, r: BubbleRect, put: Put): void {
  for (let y = 0; y < r.h; y++)
    for (let x = 0; x < r.w && r.x + x < 320; x++) put(r.x + x, r.y + y, tile ? tile.pixels[(y % tile.height) * tile.width + (x % tile.width)] : 0xfb);
}

/** Its words. */
export function drawBubbleText(font: GameFont, b: Bubble, put: Put): void {
  b.lines.forEach((l, i) => {
    let x = b.x;
    l.words.forEach((w, k) => {
      x = drawGameText(font, w, x, b.y + i * LINE_STEP, (px, py, on) => on && put(px, py, BUBBLE_INK));
      x += l.space + (k < l.extra ? 1 : 0);
    });
  });
}

/** Our mark for “there's more”: a small arrow down in the corner. */
export function drawMore(b: Bubble, put: Put): void {
  const x = b.rect.x + b.rect.w - 11;
  const y = b.rect.y + b.rect.h - 7;
  for (let r = 0; r < 4; r++) for (let c = r; c < 7 - r; c++) put(x + c, y + r, BUBBLE_INK);
}

/** A short label (a thing under the pointer) in a strip of the bubble, in the small font, near (x, y) and inside the picture. */
export function drawLabel(tile: Sprite | null, font: GameFont, text: string, at: { x: number; y: number }, rows: number, put: Put): void {
  const codes = bubbleCodes(text);
  const w = textWidth(font, codes) + 6;
  const h = font.height + 3;
  const x = Math.max(2, Math.min(318 - w, at.x - (w >> 1)));
  const y = at.y - h - 6 >= 2 ? at.y - h - 6 : Math.min(rows - h - 2, at.y + 10);
  drawBubble(tile, { x, y, w, h }, put);
  drawGameText(font, codes, x + 3, y + 2, (px, py, on) => on && put(px, py, BUBBLE_INK));
}
