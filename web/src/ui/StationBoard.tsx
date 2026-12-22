/**
 * The old station's status board over the game's picture, in both tabs (ours,
 * not in the original): a strip on the floor of the room, in its right
 * corner, with the station's lines and the instruments of the room you're in;
 * a click opens the whole board. Drawn in the game's own font and colours
 * (game/boardRender.ts), from the game's memory (engine/stationBoard.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameFont } from "../codecs/font";
import type { RGB } from "../codecs/sprite";
import type { GameMemory } from "../engine/memory";
import { stationBoard } from "../engine/stationBoard";
import type { StationRules } from "../engine/stationRules";
import { BOARD_W, type BoardLine, boardLineAt, type BoardPicture, type BoardPut, drawBoard, drawStrip, layoutBoard, layoutStrip, STRIP_W } from "../game/boardRender";
import { DIRECT } from "../game/mapCard";

/** Where the game's picture is in the box the board goes into: its 320 columns, and its rows down to the command panel. */
export interface BoardView {
  x: number;
  y: number;
  w: number;
  h: number;
}

function paint(c: HTMLCanvasElement, pal: Map<number, RGB>, draw: (put: BoardPut) => void): void {
  const { width: w, height: h } = c;
  const img = new ImageData(w, h);
  draw((x, y, n) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const [r, g, b] = n >= DIRECT ? [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff] : (pal.get(n) ?? [0, 0, 0]);
    img.data.set([r, g, b, 255], (y * w + x) * 4);
  });
  c.getContext("2d")!.putImageData(img, 0, 0);
}

/** The size of something on the page, kept up to date. */
export function useBox(el: HTMLElement | null): BoardView {
  const [box, setBox] = useState<BoardView>({ x: 0, y: 0, w: 0, h: 0 });
  useEffect(() => {
    if (!el) return;
    const read = () => setBox((b) => (b.w === el.clientWidth && b.h === el.clientHeight ? b : { x: 0, y: 0, w: el.clientWidth, h: el.clientHeight }));
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, [el]);
  return box;
}

/** Whole pixels, as large as leaves the picture its room. */
const boardScale = (v: BoardView, w: number, share: number) => Math.max(1, Math.floor((v.w * share) / w));

export function StationBoard(props: {
  mem: GameMemory;
  rev: unknown;
  rules: StationRules;
  font: GameFont | null;
  palette: Map<number, RGB> | null;
  view: BoardView;
  open: boolean;
  onOpen: (v: boolean) => void;
}) {
  const { mem, rules, font, palette, view, open, onOpen } = props;
  const board = useMemo(() => stationBoard(mem, rules), [mem, props.rev, rules]); // eslint-disable-line react-hooks/exhaustive-deps
  const [short, setShort] = useState(stripShort);
  const [hover, setHover] = useState<BoardLine | null>(null);
  const strip = useRef<HTMLCanvasElement>(null);
  const whole = useRef<HTMLCanvasElement>(null);
  const small = useMemo<BoardPicture | null>(() => (board && font ? layoutStrip(board, font, short) : null), [board, font, short]);
  const large = useMemo<BoardPicture | null>(() => (board && font && open ? layoutBoard(board, font) : null), [board, font, open]);
  useEffect(() => {
    if (strip.current && board && small && font && palette) paint(strip.current, palette, (put) => drawStrip(board, small, font, put));
  }, [board, small, font, palette, open]);
  useEffect(() => {
    if (whole.current && board && large && font && palette) paint(whole.current, palette, (put) => drawBoard(board, large, font, hover, put));
  }, [board, large, font, palette, hover]);
  useEffect(() => {
    if (!open) return setHover(null);
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onOpen(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [open, onOpen]);
  if (!board || !small || !font || !palette || !view.w) return null;
  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
  };
  if (open && large) {
    const s = Math.min(boardScale(view, BOARD_W, 1), Math.max(1, Math.floor(view.h / large.h)));
    const [w, h] = [Math.min(large.w * s, view.w), large.h * s];
    const at = (e: React.PointerEvent) => {
      const r = e.currentTarget.getBoundingClientRect();
      return boardLineAt(large, font, ((e.clientX - r.left) * large.w) / r.width, ((e.clientY - r.top) * large.h) / r.height);
    };
    return (
      <canvas
        ref={whole}
        width={large.w}
        height={large.h}
        className="station-board"
        data-testid="station-board"
        data-lines={large.lines.map((l) => `${l.text}|${l.lamp ?? ""}|${l.state}`).join("\n")}
        data-hover={hover?.about ?? ""}
        role="button"
        aria-label="The station's status board: click to put it away"
        style={{ left: Math.round(view.x + (view.w - w) / 2), top: Math.round(view.y + Math.max(0, (view.h - h) / 2)), width: w, height: "auto", imageRendering: "pixelated" }}
        {...stop}
        onPointerMove={(e) => {
          const l = at(e);
          if (l?.id !== hover?.id) setHover(l);
        }}
        onPointerLeave={() => setHover(null)}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(false);
        }}
      />
    );
  }
  const s = boardScale(view, STRIP_W, 0.36);
  return (
    <div className="station-strip" style={{ left: Math.round(view.x + view.w - small.w * s - 8), top: Math.round(view.y + view.h - small.h * s - 8), width: small.w * s }} {...stop} onClick={(e) => e.stopPropagation()}>
      <canvas
        ref={strip}
        width={small.w}
        height={small.h}
        data-testid="station-strip"
        data-lines={[...board.power, ...small.lines.map((l) => ({ name: l.text, lamp: l.lamp, state: l.state }))].map((l) => `${l.name}|${l.lamp ?? ""}|${l.state}`).join("\n")}
        data-ready={board.ready}
        role="button"
        aria-label="Open the station's status board"
        title="The station's status board: every instrument you've seen (not in the original)"
        style={{ width: small.w * s, height: small.h * s, imageRendering: "pixelated", display: "block", cursor: "pointer" }}
        onClick={() => onOpen(true)}
      />
      <button
        className="station-strip-fold"
        data-testid="station-strip-fold"
        title={short ? "Show this room's instruments" : "Show the station's lines only"}
        onClick={() => {
          setShort(!short);
          keepStripShort(!short);
        }}
      >
        {short ? "▴" : "▾"}
      </button>
    </div>
  );
}

const KEY = "redune.station.strip";
/** Whether the strip shows its first line only, kept in this browser. */
const stripShort = (): boolean => {
  try {
    return localStorage.getItem(KEY) === "short";
  } catch {
    return false;
  }
};
const keepStripShort = (v: boolean): void => {
  try {
    localStorage.setItem(KEY, v ? "short" : "");
  } catch {
    /* private window */
  }
};
