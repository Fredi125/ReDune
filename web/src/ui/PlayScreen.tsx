/**
 * The Play tab's game screen: the command panel under the picture, drawn
 * the way the game draws it (game/panelRender.ts) and clickable like the
 * game's, and what goes over the picture while someone talks (their
 * close-up, codecs/portrait.ts, and the line they say).
 *
 * The panel matches a 320×200 frame of the original pixel for pixel. The
 * speech box is not the game's: its bubble (draw_speech_bubble @0x8F28) is
 * drawn from runtime tables we haven't read yet, so the line is shown in a
 * plain box in the panel's colours, in the game's tall font.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { RGB, SpriteFile } from "../codecs/sprite";
import { drawGameText, gameCodes, textWidth, type GameFont } from "../codecs/font";
import { parsePortrait, portraitImage, type Portrait } from "../codecs/portrait";
import { drawPanel, PanelArt, panelHit, panelRgba, PANEL_HEAD_TOP, PANEL_TOP, SCREEN_H, SCREEN_W, type PanelHit, type PanelView } from "../game/panelRender";

export interface MenuItem {
  /** what the line says (for tests and tooltips) */
  text: string;
  /** the game's character codes */
  codes: number[];
  disabled?: boolean;
  /** drawn lit whatever the pointer does (the globe's SEE MAP OF THIS AREA) */
  lit?: boolean;
  run: () => void;
}

/** How often a held button repeats (the map's arrows, the globe's tilt and turn: flag 0x4000). */
export const HOLD_MS = 80;

/** A menu line from plain text (our own lines: the desert meetings). */
export function textItem(text: string, run: () => void, disabled = false): MenuItem {
  return { text, codes: gameCodes(text), run, disabled };
}


export interface PlayPanelProps {
  art: PanelArt;
  palette: Map<number, RGB>;
  view: Omit<PanelView, "lines">;
  items: MenuItem[];
  /** a click on the compass, the faces, the book… */
  onHit: (h: PanelHit) => void;
  /** where the head rows are see-through: the room under them */
  room?: { move: (x: number, y: number) => void; leave: () => void; click: (x: number, y: number) => void };
  /** the pointer is over the panel (true) or left it (false) */
  onOver?: (over: boolean) => void;
  disabled?: boolean;
  /** the first row shown: 137 with Paul's head rising over the picture, 152 for the panel alone */
  top?: number;
}

/**
 * The panel canvas, rows 137–199 of the screen, laid over the bottom of the
 * picture so Paul's head rises into it as in the game.
 */
export function PlayPanel(props: PlayPanelProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [lit, setLit] = useState<number | null>(null);
  const top = props.top ?? PANEL_HEAD_TOP;
  const rows = SCREEN_H - top;
  const items = props.items.slice(0, 5);
  const view: PanelView = { ...props.view, lines: items.map((it, i) => ({ codes: it.codes, disabled: it.disabled, lit: it.lit || (lit === i && !it.disabled && !props.disabled) })) };
  const key = JSON.stringify(view);
  const drawn = useMemo(() => {
    const index = new Uint8Array(SCREEN_W * SCREEN_H);
    const d = new Uint8Array(SCREEN_W * SCREEN_H);
    drawPanel(props.art, view, index, d);
    return { index, drawn: d };
  }, [props.art, key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.getContext("2d")!.putImageData(new ImageData(panelRgba(drawn.index, drawn.drawn, props.palette, top), SCREEN_W, rows), 0, 0);
  }, [drawn, props.palette, top, rows]);

  const pos = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(SCREEN_W - 1, Math.floor(((e.clientX - r.left) / r.width) * SCREEN_W)));
    const y = Math.max(top, Math.min(SCREEN_H - 1, top + Math.floor(((e.clientY - r.top) / r.height) * rows)));
    return { x, y, see: y < PANEL_TOP && !drawn.drawn[y * SCREEN_W + x] };
  };
  const [cursor, setCursor] = useState("default");
  // a held button repeats (the latest handler, so it sees what the last repeat did)
  const onHit = useRef(props.onHit);
  onHit.current = props.onHit;
  const hold = useRef<{ timer: number; skipClick: boolean } | null>(null);
  const release = () => {
    if (hold.current?.timer) window.clearInterval(hold.current.timer);
    if (hold.current) hold.current.timer = 0;
  };
  useEffect(() => release, []);
  return (
    <canvas
      ref={ref}
      width={SCREEN_W}
      height={rows}
      data-testid="play-panel"
      data-menu={items.map((i) => (i.disabled ? `(${i.text})` : i.text)).join("|")}
      style={{ width: "100%", display: "block", imageRendering: "pixelated", marginTop: top < PANEL_TOP ? `${(-(PANEL_TOP - top) / SCREEN_W) * 100}%` : 0, position: "relative", cursor }}
      onMouseMove={(e) => {
        const p = pos(e);
        if (p.see) {
          setLit(null);
          props.onOver?.(false);
          props.room?.move(p.x, p.y);
          setCursor("default");
          return;
        }
        props.room?.leave();
        props.onOver?.(true);
        const h = panelHit(view, p.x, p.y);
        setLit(h?.kind === "line" ? h.n : null);
        const usable = h && !props.disabled && (h.kind !== "line" || !items[h.n]?.disabled);
        setCursor(usable ? "pointer" : "default");
      }}
      onMouseLeave={() => {
        release();
        hold.current = null;
        setLit(null);
        props.onOver?.(false);
        props.room?.leave();
      }}
      onMouseDown={(e) => {
        if (e.button !== 0 || props.disabled) return;
        const p = pos(e);
        if (p.see) return;
        const h = panelHit(view, p.x, p.y);
        if (h?.kind !== "control" || !h.hold) return;
        release();
        onHit.current(h);
        hold.current = { timer: window.setInterval(() => onHit.current(h), HOLD_MS), skipClick: true };
      }}
      onMouseUp={release}
      onClick={(e) => {
        if (hold.current?.skipClick) {
          release();
          hold.current = null;
          return;
        }
        const p = pos(e);
        if (p.see) {
          props.room?.click(p.x, p.y);
          return;
        }
        if (props.disabled) return;
        const h = panelHit(view, p.x, p.y);
        if (!h) return;
        if (h.kind === "line") {
          const it = items[h.n];
          if (it && !it.disabled) it.run();
        } else props.onHit(h);
      }}
    />
  );
}

/** The talking heads: each file's animation block, read once. */
export class CloseUps {
  private cache = new Map<string, Promise<{ file: SpriteFile; portrait: Portrait } | null>>();
  constructor(private sheet: (name: string) => Promise<SpriteFile | null>) {}
  get(name: string): Promise<{ file: SpriteFile; portrait: Portrait } | null> {
    let p = this.cache.get(name);
    if (!p) {
      p = this.sheet(name).then((file) => {
        if (!file) return null;
        const portrait = parsePortrait(file);
        return portrait ? { file, portrait } : null;
      });
      this.cache.set(name, p);
    }
    return p;
  }
}

/**
 * The frames a close-up runs through while a line is said: its animations
 * one after the other (each frame is the whole head: shoulders, face and a
 * mouth or eyes group). Which one the game picks for a line isn't read yet.
 */
export function talkingFrames(p: Portrait): number[][] {
  const out = p.anims.flat();
  return out.length ? out : [[0]];
}

export interface CloseUpImage {
  x: number;
  y: number;
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** One frame of a close-up (`frame` = its groups; null: at rest). */
export function closeUpImage(c: { file: SpriteFile; portrait: Portrait }, frame: number[] | null): CloseUpImage {
  const img = portraitImage(c.file, c.portrait, frame ?? undefined);
  return { x: c.portrait.x, y: c.portrait.y, ...img };
}

/** Lay a close-up over a 320-wide RGBA picture (its own colours: the close-up's palette is its own). */
export function drawCloseUp(rgba: Uint8ClampedArray, rows: number, img: CloseUpImage): void {
  for (let y = 0; y < img.height; y++) {
    const sy = img.y + y;
    if (sy < 0 || sy >= rows) continue;
    for (let x = 0; x < img.width; x++) {
      const sx = img.x + x;
      if (sx < 0 || sx >= SCREEN_W) continue;
      const i = (y * img.width + x) * 4;
      if (!img.data[i + 3]) continue;
      const o = (sy * SCREEN_W + sx) * 4;
      rgba[o] = img.data[i];
      rgba[o + 1] = img.data[i + 1];
      rgba[o + 2] = img.data[i + 2];
      rgba[o + 3] = 255;
    }
  }
}

/** Break text into lines no wider than `width` pixels in the game font. */
export function wrapText(font: GameFont, codes: number[], width: number): number[][] {
  const lines: number[][] = [];
  let line: number[] = [];
  let word: number[] = [];
  const flush = () => {
    if (!word.length) return;
    const trial = line.length ? [...line, 0x20, ...word] : word;
    if (line.length && textWidth(font, trial) > width) {
      lines.push(line);
      line = word;
    } else line = trial;
    word = [];
  };
  for (const c of codes) {
    if (c === 0x20) flush();
    else if (c === 0x0d || c === 0x0a) {
      flush();
      lines.push(line);
      line = [];
    } else word.push(c);
  }
  flush();
  if (line.length) lines.push(line);
  return lines;
}

export interface SpeechColours {
  ground: RGB;
  ink: RGB;
  edge: RGB;
}

/**
 * The line being said, in a box right of the close-up (from `x0`), in the
 * game's tall font. Not the game's bubble (see the file's note).
 */
export function drawSpeech(rgba: Uint8ClampedArray, rows: number, font: GameFont, codes: number[], x0: number, colours: SpeechColours): void {
  const pad = 5;
  const x1 = SCREEN_W - 6;
  const left = Math.min(Math.max(6, x0), x1 - 90);
  const width = x1 - left - 2 * pad;
  const step = font.height + 1;
  let lines = wrapText(font, codes, width);
  const most = Math.floor((rows - 12 - 2 * pad) / step);
  if (lines.length > most) {
    lines = lines.slice(0, most);
    lines[most - 1] = [...lines[most - 1], 0x2e, 0x2e, 0x2e];
  }
  if (!lines.length) return;
  const w = Math.min(x1 - left, Math.max(...lines.map((l) => textWidth(font, l))) + 2 * pad);
  const h = lines.length * step + 2 * pad - 1;
  const top = 6;
  const set = (x: number, y: number, c: RGB) => {
    if (x < 0 || y < 0 || x >= SCREEN_W || y >= rows) return;
    const o = (y * SCREEN_W + x) * 4;
    rgba[o] = c[0];
    rgba[o + 1] = c[1];
    rgba[o + 2] = c[2];
    rgba[o + 3] = 255;
  };
  for (let y = top; y < top + h; y++)
    for (let x = left; x < left + w; x++) {
      const edge = y === top || y === top + h - 1 || x === left || x === left + w - 1;
      const corner = (y === top || y === top + h - 1) && (x === left || x === left + w - 1);
      if (!corner) set(x, y, edge ? colours.edge : colours.ground);
    }
  lines.forEach((l, i) => drawGameText(font, l, left + pad, top + pad + i * step, (x, y, on) => on && set(x, y, colours.ink)));
}

/** How long a line stays animated: a little per letter, as a reader would take it. */
export function speakingMs(text: string): number {
  return Math.max(1800, Math.min(7000, text.length * 55));
}
