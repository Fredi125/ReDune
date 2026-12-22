/**
 * Our quests on the game's own screen: what they say in the game's speech
 * bubble at the top of the picture, a page at a time (game/bubble.ts), and
 * their choices in the lines of its command menu (game/panelRender.ts).
 *
 * - `BubbleLayer`: the bubble alone, over the Play tab's picture (its panel
 *   draws the menu itself).
 * - `QuestScreen`: the Game tab's, over the paused game: bubble and menu.
 *   Everything around them is the game's own last frame, and the colours are
 *   read off it (`panelPaletteOf`), so they fit the room and the hour.
 * - `BubbleLabel`: a small strip of the bubble with a few words, for what is
 *   said while the game runs.
 *
 * A choice says what it takes, or why it can't be made, in the bubble while
 * the pointer is on it; by touch the first tap says it and the second does it.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { gameCodes, textWidth, type GameFont } from "../codecs/font";
import type { RGB, Sprite } from "../codecs/sprite";
import { bubbleCodes, drawBubble, drawBubbleText, drawLabel, drawMore, noteBubble, notePages } from "../game/bubble";
import { drawMenuLines, MENU_STEP, MENU_X0, MENU_X1, MENU_Y0, type PanelArt, SCREEN_H, SCREEN_W } from "../game/panelRender";

export interface QuestArt {
  panel: PanelArt;
  /** ICONES.HSQ 0x1C */
  tile: Sprite | null;
  tall: GameFont;
  small: GameFont;
}

export interface QuestItem {
  id: string;
  text: string;
  /** what it takes or gives */
  info?: string;
  /** why it can't be done */
  blocked?: string | null;
  run: () => void;
}
/** What the bubble says of a choice, or null. */
export const itemWords = (i: { text: string; info?: string; blocked?: string | null } | null | undefined): string | null =>
  !i ? null : i.blocked ? `Not now: ${i.blocked}.` : i.info ? `${i.info.replace(/^./, (c) => c.toUpperCase())}.` : null;

/** The pages of what's said so far; `next` turns the page, `skip` puts all of them away. */
export function usePages(font: GameFont | null, lines: readonly string[], most?: number) {
  const pages = useMemo(() => (font ? lines.flatMap((l) => notePages(font, l, most)) : []), [font, most, lines.join("\u0000")]); // eslint-disable-line react-hooks/exhaustive-deps
  const [at, setAt] = useState(0);
  return {
    page: at < pages.length ? pages[at] : null,
    more: at < pages.length - 1,
    last: at === pages.length - 1,
    count: pages.length,
    next: () => setAt((n) => Math.min(n + 1, pages.length)),
    skip: () => setAt(pages.length),
  };
}

const textOf = (codes: readonly number[] | null) => (codes ? String.fromCharCode(...codes) : "");

/** Draw into a canvas's 320-wide pixels, clear where nothing is. */
function paint(c: HTMLCanvasElement, pal: Map<number, RGB>, draw: (put: (x: number, y: number, n: number) => void) => void): void {
  const { width: w, height: h } = c;
  const img = new ImageData(w, h);
  draw((x, y, n) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const [r, g, b] = pal.get(n) ?? [0, 0, 0];
    img.data.set([r, g, b, 255], (y * w + x) * 4);
  });
  c.getContext("2d")!.putImageData(img, 0, 0);
}

/** A page (or a choice's words) in the bubble. */
function paintBubble(art: QuestArt, codes: readonly number[], more: boolean, put: (x: number, y: number, n: number) => void): void {
  const b = noteBubble(art.tall, codes);
  drawBubble(art.tile, b.rect, put);
  drawBubbleText(art.tall, b, put);
  if (more) drawMore(b, put);
}

/** The bubble over the Play tab's picture. Make a new one (`key`) for something new to say. */
export function BubbleLayer(props: { art: QuestArt; palette: Map<number, RGB>; lines: readonly string[]; /** lines a page at most (bubble.ts linesOver) */ most?: number; /** said instead for now: the choice under the pointer */ info?: string | null; rows: number; active: boolean; /** something is being said, or no more */ onShown?: (v: boolean) => void }) {
  const { art, palette, info, rows, active, onShown } = props;
  const p = usePages(art.tall, props.lines, props.most);
  const ref = useRef<HTMLCanvasElement>(null);
  const infoCodes = useMemo(() => (info ? bubbleCodes(info) : null), [info]);
  const shown = infoCodes ?? p.page;
  useEffect(() => {
    if (ref.current) paint(ref.current, palette, (put) => shown && paintBubble(art, shown, !infoCodes, put));
  }, [art, palette, shown, infoCodes]);
  const speaking = !!shown;
  useEffect(() => {
    onShown?.(speaking);
    return () => onShown?.(false);
  }, [speaking, onShown]);
  const next = useRef(p.next);
  next.current = p.next;
  const open = !!p.page && active;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test((e.target as HTMLElement)?.tagName ?? "")) return;
      if (e.key !== " " && e.key !== "Enter" && e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      next.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  return (
    <canvas
      ref={ref}
      width={SCREEN_W}
      height={rows}
      data-testid="quest-bubble"
      data-text={textOf(shown)}
      data-more={p.page ? (p.more ? "1" : "0") : ""}
      role="status"
      aria-label={textOf(shown)}
      onClick={(e) => (e.stopPropagation(), p.next())}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", cursor: "pointer", pointerEvents: p.page ? "auto" : "none", display: shown ? "block" : "none" }}
    />
  );
}

/** The game's five menu lines; more choices go to further pages behind a last line, as its own menus do. */
export function menuPageOf<T>(items: readonly T[], page: number): { items: T[]; more: boolean } {
  if (items.length <= 5) return { items: [...items], more: false };
  const p = page % Math.ceil(items.length / 4);
  return { items: items.slice(p * 4, p * 4 + 4), more: true };
}

export interface QuestSpot {
  id: string;
  name: string;
  at: (x: number, y: number) => boolean;
  run: () => void;
}

export function QuestScreen(props: {
  art: QuestArt;
  /** the game's colours now (panelPaletteOf) */
  palette: Map<number, RGB>;
  /** where the game's picture is in the host */
  view: () => { x: number; y: number; w: number; h: number; frameH: number } | null;
  lines: readonly string[];
  /** lines a page at most (bubble.ts linesOver: people of ours standing in the picture) */
  most?: number;
  items: QuestItem[];
  /** the word for “others…” in the game's language */
  others?: string;
  /** things in the picture to look at */
  spots?: readonly QuestSpot[];
  /** Esc, and what the last page read leads to when there's nothing to choose */
  onLeave?: () => void;
  onRead?: () => void;
  testid: string;
}) {
  const { art, palette, items, spots = [] } = props;
  const p = usePages(art.tall, props.lines, props.most);
  const [lit, setLit] = useState<number | null>(null);
  const [over, setOver] = useState<{ spot: QuestSpot; x: number; y: number } | null>(null);
  const [pageNo, setPageNo] = useState(0);
  const [, resized] = useState(0);
  const ref = useRef<HTMLCanvasElement>(null);
  const touch = useRef(false);
  useEffect(() => {
    const f = () => resized((n) => n + 1);
    window.addEventListener("resize", f);
    document.addEventListener("fullscreenchange", f);
    return () => {
      window.removeEventListener("resize", f);
      document.removeEventListener("fullscreenchange", f);
    };
  }, []);
  const menu = menuPageOf(items, pageNo);
  const others: QuestItem = { id: "others", text: props.others ?? "Others...", run: () => (setPageNo((n) => n + 1), setLit(null)) };
  const shownItems = menu.more ? [...menu.items, others] : menu.items;
  const litItem = lit !== null ? shownItems[lit] ?? null : null;
  const words = itemWords(litItem);
  const infoCodes = useMemo(() => (words ? bubbleCodes(words) : null), [words]);
  const shown = infoCodes ?? p.page;
  const menuKey = shownItems.map((i) => `${i.text}${i.blocked ? "-" : "+"}`).join("|");
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    paint(c, palette, (put) => {
      drawMenuLines(art.panel, shownItems.map((it, i) => ({ codes: gameCodes(it.text), disabled: !!it.blocked, lit: lit === i && !it.blocked })), put);
      if (shown) paintBubble(art, shown, !infoCodes && (p.more || !!props.onRead || items.length > 0), put);
      else if (over) drawLabel(art.tile, art.small, over.spot.name, over, 137, put);
    });
  }, [art, palette, menuKey, lit, shown, infoCodes, over, p.more]); // eslint-disable-line react-hooks/exhaustive-deps

  const advance = () => {
    const done = p.last || !p.page;
    p.next();
    if (done) props.onRead?.();
  };
  const run = (i: number) => {
    const it = shownItems[i];
    if (!it || it.blocked) return;
    p.skip();
    setLit(null);
    if (it.id !== "others") setPageNo(0);
    it.run();
  };
  // the keys go to the quest, not to the paused game
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (step && shownItems.length) setLit((n) => (n === null ? (step > 0 ? 0 : shownItems.length - 1) : (n + step + shownItems.length) % shownItems.length));
    else if (e.key === " " || e.key === "Enter") {
      if (lit !== null) run(lit);
      else if (p.page) advance();
    } else if (e.key === "Escape") props.onLeave?.();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", f, true);
    return () => window.removeEventListener("keydown", f, true);
  }, []);

  const v = props.view();
  if (!v) return null;
  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * SCREEN_W), y: Math.floor(((e.clientY - r.top) / r.height) * SCREEN_H) };
  };
  const lineAt = (x: number, y: number) => {
    if (x < MENU_X0 || x >= MENU_X1 || y < MENU_Y0) return null;
    const n = Math.floor((y - MENU_Y0) / MENU_STEP);
    return n < shownItems.length ? n : null;
  };
  const spotAt = (x: number, y: number) => (y < 152 ? spots.find((s) => s.at(x, y)) ?? null : null);
  return (
    <canvas
      ref={ref}
      width={SCREEN_W}
      height={SCREEN_H}
      data-testid={props.testid}
      data-menu={shownItems.map((i) => (i.blocked ? `(${i.text})` : i.text)).join("|")}
      data-text={textOf(shown)}
      data-more={p.page ? (p.more ? "1" : "0") : ""}
      role="dialog"
      aria-label={textOf(shown)}
      style={{ position: "absolute", left: v.x, top: v.y, width: v.w, height: (v.h * SCREEN_H) / (v.frameH || SCREEN_H), zIndex: 5, imageRendering: "pixelated", cursor: lit !== null || over || p.page ? "pointer" : "default", touchAction: "none" }}
      onPointerMove={(e) => {
        touch.current = e.pointerType === "touch";
        if (touch.current) return;
        const { x, y } = pos(e);
        setLit(lineAt(x, y));
        const s = p.page ? null : spotAt(x, y);
        setOver((o) => (s ? { spot: s, x, y } : o && null));
      }}
      onPointerLeave={() => {
        if (!touch.current) setLit(null);
        setOver(null);
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (e.button !== 0) return;
        const { x, y } = pos(e);
        const n = lineAt(x, y);
        if (n !== null) {
          // by touch: the first tap says what it takes
          if (e.pointerType === "touch" && lit !== n && itemWords(shownItems[n])) setLit(n);
          else run(n);
          return;
        }
        if (e.pointerType === "touch" && lit !== null) {
          setLit(null);
          return;
        }
        if (p.page) advance();
        else spotAt(x, y)?.run();
      }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

/** A few words in a strip of the bubble, `scale` screen pixels for one of the game's. With `onClick` a button. */
/** The lines of a label's words, and its size in the game's pixels. */
export function labelSize(font: GameFont, text: string, most = 300): { lines: number[][]; w: number; h: number } {
  const words = bubbleCodes(text).reduce<number[][]>((a, c) => (c === 0x20 ? a.push([]) : a[a.length - 1].push(c), a), [[]]);
  const out: number[][] = [];
  for (const word of words) {
    const l = out[out.length - 1];
    if (l && textWidth(font, [...l, 0x20, ...word]) <= most - 8) l.push(0x20, ...word);
    else out.push([...word]);
  }
  return { lines: out, w: Math.max(...out.map((l) => textWidth(font, l))) + 8, h: out.length * (font.height + 1) + 5 };
}

export function BubbleLabel(props: { art: QuestArt; palette: Map<number, RGB>; text: string; scale: number; width?: number; style?: React.CSSProperties; onClick?: () => void; testid?: string; title?: string }) {
  const { art, palette, text, scale } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const { lines, w, h } = useMemo(() => labelSize(art.small, text, props.width), [art, text, props.width]);
  useEffect(() => {
    if (!ref.current) return;
    paint(ref.current, palette, (put) => {
      drawBubble(art.tile, { x: 0, y: 0, w, h }, put);
      lines.forEach((l, i) => drawBubbleText(art.small, { rect: { x: 0, y: 0, w, h }, lines: [{ words: [l], space: 0, extra: 0 }], x: 4, y: 3 + i * (art.small.height + 1) }, put));
    });
  }, [art, palette, lines, w, h]);
  return (
    <canvas
      ref={ref}
      width={w}
      height={h}
      data-testid={props.testid}
      data-text={text}
      role={props.onClick ? "button" : "status"}
      aria-label={text}
      title={props.title}
      style={{ width: w * scale, height: h * scale, imageRendering: "pixelated", cursor: props.onClick ? "pointer" : "default", ...props.style }}
      onPointerDown={props.onClick ? (e) => e.stopPropagation() : undefined}
      onMouseDown={props.onClick ? (e) => e.preventDefault() : undefined}
      onClick={
        props.onClick
          ? (e) => {
              e.stopPropagation();
              props.onClick!();
            }
          : undefined
      }
    />
  );
}
