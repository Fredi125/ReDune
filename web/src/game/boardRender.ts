/**
 * The old station's status board, drawn like the game's own command menu: its
 * small font (DNCHAR.BIN) and the panel's colours (0xF3 paper, 0xFA ink), in
 * whole pixels. What's on it: engine/stationBoard.ts. On screen:
 * ui/StationBoard.tsx.
 *
 * Two pictures: the **strip** (the station's lines, and the instruments of
 * the room you're in) and the whole **board** (every instrument you've seen,
 * in three columns, one for each part of the station; under the middle one
 * what comes next on each way through it, with a small sign for what that wants:
 * gateIcons.ts). A lamp says how each
 * one is doing, by its colour and by its shape: ○ something is missing,
 * ◐ it needs days, ● ready, ● on, × gone for good.
 */
import { drawGameText, type GameFont, gameCodes, textWidth } from "../codecs/font";
import type { BoardItem, BoardLamp, StationBoard } from "../engine/stationBoard";
import type { Trail } from "../engine/stationGates";
import { ROOM_NAMES } from "../engine/station";
import { SIGN_SIZE, signColour, type SignKind, signName, signPixels } from "./gateIcons";
import { DIRECT } from "./mapCard";

/** A palette index, or a colour of our own (`DIRECT` | RGB). */
export type BoardPut = (x: number, y: number, c: number) => void;

const PAPER = 0xf3;
const EDGE = 0xf8;
const EDGE_IN = 0xf1;
const INK = 0xfa;
const BRIGHT = 0xfe;
const DIM = 0xf8;
const BAND = 0xf1;

const rgb = (n: number) => DIRECT | n;
const LAMP: Record<BoardLamp, { rim: number; fill: number }> = {
  off: { rim: rgb(0x9a5a2c), fill: rgb(0x1a0c06) },
  wait: { rim: rgb(0xf0a030), fill: rgb(0xf0a030) },
  ready: { rim: rgb(0x2f9a46), fill: rgb(0x6df07e) },
  on: { rim: rgb(0xd8a428), fill: rgb(0xffe98a) },
  gone: { rim: rgb(0x8a8078), fill: rgb(0x8a8078) },
};
export const LAMP_WORDS: Record<BoardLamp, string> = { off: "missing something", wait: "needs days", ready: "ready", on: "on", gone: "gone for good" };
const LAMPS: BoardLamp[] = ["ready", "on", "wait", "off", "gone"];

/** 5 × 5, its middle at (x, y). */
export function drawLamp(l: BoardLamp, x: number, y: number, put: BoardPut): void {
  const { rim, fill } = LAMP[l];
  for (let j = -2; j <= 2; j++)
    for (let i = -2; i <= 2; i++) {
      const d = Math.abs(i) + Math.abs(j);
      if (l === "gone") {
        if (Math.abs(i) === Math.abs(j)) put(x + i, y + j, rim);
      } else if (d <= 3) put(x + i, y + j, Math.max(Math.abs(i), Math.abs(j)) === 2 ? rim : l === "wait" && j < 0 ? LAMP.off.fill : fill);
    }
}

/** Room for a sign before its words. */
export const SIGN_W = SIGN_SIZE + 3;
const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** A sign, its upper left corner at (x, y). */
export function drawSign(k: SignKind, x: number, y: number, put: BoardPut): void {
  for (const [i, j] of signPixels(k)) put(x + i, y + j, rgb(signColour(k)));
}

/** Somebody lives in that room: a head and shoulders. */
const MAN = ["..#..", ".###.", "..#..", "#####", "#####"];
export const MAN_W = MAN[0].length;
const MAN_COLOUR = rgb(0xe0b080);
export function drawMan(x: number, y: number, put: BoardPut): void {
  MAN.forEach((r, j) => [...r].forEach((c, i) => c === "#" && put(x + i, y + j, MAN_COLOUR)));
}

export interface BoardLine {
  /** somebody lives there for good */
  crew?: boolean;
  kind: "part" | "room" | "item" | "next";
  /** what comes next on a way through the station, after its sign */
  trail?: Trail;
  x: number;
  y: number;
  w: number;
  text: string;
  state: string;
  lamp?: BoardLamp;
  /** the room's lamps burn (null: it has none) */
  lit?: boolean | null;
  here?: boolean;
  /** what's said of it at the foot of the board */
  about: string;
  id: string;
}
export interface BoardPicture {
  w: number;
  h: number;
  lines: BoardLine[];
  /** where the foot's words go */
  foot: { x: number; y: number; w: number; rows: number } | null;
}

export const BOARD_W = 440;
const PAD = 6;
const GAP = 8;
export const boardStep = (f: GameFont) => f.height + 2;

/** A trail in words, for the foot of the board. */
const trailAbout = (t: Trail) => `${t.name}, ${t.done} of ${t.of} steps: ${t.next.replace(/[.?]$/, "")} (${ROOM_NAMES[t.room]}). ${signName(t.kind).replace(/^./, (c) => c.toUpperCase())}${t.ready && t.kind !== "go" ? ", and it can be done now" : ""}.`;
const about = (i: BoardItem) => `${i.name}, ${i.state}${i.about ? `: ${i.about.replace(/^./, (c) => c.toLowerCase())}` : ""}.`;

/** Where everything goes on the whole board. */
export function layoutBoard(b: StationBoard, f: GameFont): BoardPicture {
  const step = boardStep(f);
  const colW = Math.floor((BOARD_W - 2 * PAD - 2 * GAP) / 3);
  const lines: BoardLine[] = [];
  const top = PAD + step + 4;
  let most = 0;
  let deep = top;
  b.parts.forEach(({ part, name, rooms }) => {
    const col = part === "upper" ? 0 : part === "deep" ? 1 : 2;
    const x = PAD + col * (colW + GAP);
    let y = top;
    lines.push({ kind: "part", x, y, w: colW, text: name, state: "", about: "", id: part });
    y += step + 2;
    for (const r of rooms) {
      const here = r.room === b.here;
      const at = { x, w: colW, lit: r.lit, here, crew: !!r.crew };
      const light = `${r.lit === null ? "" : r.lit ? " The lamps are on." : " No lamp burns in it."}${r.crew ? ` ${r.crew} live here.` : ""}`;
      if (r.items.length === 1) {
        // (one thing in it: the room and the thing on one line, the thing's name at the foot)
        const i = r.items[0];
        lines.push({ ...at, kind: "item", y, text: r.name, state: i.state, lamp: i.lamp, about: about(i) + light, id: `${r.room}-${i.id}` });
        y += step;
        continue;
      }
      lines.push({ ...at, kind: "room", y, text: r.name, state: "", about: `${r.name}.${light}`, id: `${r.room}` });
      y += step;
      for (const i of r.items) {
        lines.push({ ...at, x: x + 8, w: colW - 8, kind: "item", y, text: i.name, state: i.state, lamp: i.lamp, here: false, crew: false, about: about(i), id: `${r.room}-${i.id}` });
        y += step;
      }
    }
    most = Math.max(most, y);
    if (part === "deep") deep = y + step;
  });
  // what comes next, under what's below: there's the most room
  if (b.trails.length) {
    const x = PAD + colW + GAP;
    let y = deep;
    lines.push({ kind: "part", x, y, w: colW, text: "What comes next", state: "", about: "", id: "next" });
    y += step + 2;
    for (const t of b.trails) {
      lines.push({ kind: "next", x, y, w: colW, text: capital(t.next), state: "", trail: t, about: trailAbout(t), id: `next-${t.id}` });
      y += step;
    }
    most = Math.max(most, y);
  }
  most = Math.max(most, top + 6 * step);
  const rows = 2;
  return { w: BOARD_W, h: most + 4 + rows * step + PAD - 2, lines, foot: { x: PAD, y: most + 4, w: BOARD_W - 2 * PAD, rows } };
}

/** The line under a point (board pixels), or null. */
export const boardLineAt = (p: BoardPicture, f: GameFont, x: number, y: number): BoardLine | null =>
  p.lines.find((l) => l.kind !== "part" && y >= l.y - 1 && y < l.y - 1 + boardStep(f) && x >= l.x - 2 && x < l.x + l.w + 2) ?? null;

const text = (f: GameFont, s: string, x: number, y: number, c: number, put: BoardPut) => drawGameText(f, gameCodes(s), x, y, (px, py, on) => on && put(px, py, c));
const width = (f: GameFont, s: string) => textWidth(f, gameCodes(s));
/** As much of it as fits. */
function fit(f: GameFont, s: string, w: number): string {
  if (width(f, s) <= w) return s;
  let t = s;
  while (t && width(f, `${t}.`) > w) t = t.slice(0, -1);
  return `${t.trimEnd()}.`;
}
/** Set in lines of at most `w`. */
export function wrap(f: GameFont, s: string, w: number): string[] {
  const out = [""];
  for (const word of s.split(" ")) {
    const l = out[out.length - 1];
    if (l && width(f, `${l} ${word}`) > w) out.push(word);
    else out[out.length - 1] = l ? `${l} ${word}` : word;
  }
  return out;
}

function frame(w: number, h: number, put: BoardPut): void {
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const d = Math.min(x, y, w - 1 - x, h - 1 - y);
      put(x, y, d === 0 ? EDGE : d === 1 ? EDGE_IN : PAPER);
    }
}
function line(f: GameFont, l: BoardLine, lit: boolean, put: BoardPut): void {
  if (lit || l.here) for (let y = l.y - 1; y < l.y - 1 + boardStep(f); y++) for (let x = l.x - 2; x < l.x + l.w + 1; x++) put(x, y, BAND);
  const mid = l.y + (f.height >> 1);
  let x = l.x;
  if (l.trail) {
    // its sign, and what's next (bright when it can be done now)
    drawSign(l.trail.kind, x, mid - (SIGN_SIZE >> 1), put);
    text(f, fit(f, l.text, l.w - SIGN_W), x + SIGN_W, l.y, l.trail.ready ? BRIGHT : INK, put);
    return;
  }
  if (l.lamp) {
    drawLamp(l.lamp, x + 2, mid, put);
    x += 8;
  }
  const sw = l.state ? width(f, l.state) + 6 : 0;
  const ink = l.kind === "part" ? BRIGHT : l.kind === "room" ? BRIGHT : l.lamp === "gone" ? DIM : INK;
  const end = text(f, fit(f, l.text, l.x + l.w - x - sw - (l.crew ? MAN_W + 10 : 0)), x, l.y, l.here ? BRIGHT : ink, put);
  // who lives there
  if (l.crew) drawMan(end + 3, mid - 3, put);
  if (l.state) text(f, l.state, l.x + l.w - width(f, l.state), l.y, l.lamp === "ready" ? BRIGHT : l.lamp === "gone" ? DIM : INK, put);
  // a room's lamps, after its name
  if (l.kind === "room" && l.lit !== null && l.lit !== undefined) drawLamp(l.lit ? "on" : "off", l.x + l.w - 3, mid, put);
  if (l.kind === "part") for (let i = l.x; i < l.x + l.w; i++) put(i, l.y + f.height + 1, EDGE);
}

/** The whole board. `hover`: the line the pointer is on. */
export function drawBoard(b: StationBoard, p: BoardPicture, f: GameFont, hover: BoardLine | null, put: BoardPut): void {
  frame(p.w, p.h, put);
  text(f, "THE OLD STATION", PAD, PAD - 1, BRIGHT, put);
  let x = PAD + width(f, "THE OLD STATION") + 12;
  for (const i of b.power) {
    drawLamp(i.lamp, x + 2, PAD - 1 + (f.height >> 1), put);
    x = text(f, i.name, x + 8, PAD - 1, INK, put) + 10;
  }
  const right = `${b.known} of ${b.rooms} rooms seen`;
  text(f, right, p.w - PAD - width(f, right), PAD - 1, DIM, put);
  for (const l of p.lines) line(f, l, hover?.id === l.id, put);
  if (!p.foot) return;
  const { x: fx, y: fy, w, rows } = p.foot;
  for (let i = PAD; i < p.w - PAD; i++) put(i, fy - 3, EDGE);
  if (hover) wrap(f, hover.about, w).slice(0, rows).forEach((t, i) => text(f, t, fx, fy + i * boardStep(f), INK, put));
  else {
    let lx = fx;
    for (const l of LAMPS) {
      drawLamp(l, lx + 2, fy + (f.height >> 1), put);
      lx = text(f, LAMP_WORDS[l], lx + 8, fy, DIM, put) + 12;
    }
    if (b.living) {
      drawMan(lx, fy + (f.height >> 1) - 3, put);
      text(f, "a crew", lx + 8, fy, DIM, put);
    }
    text(f, "Point at a line to read about it.", fx, fy + boardStep(f), DIM, put);
    // your people there, and what the best trained of them know
    const who = menHere(b);
    text(f, who, p.w - PAD - width(f, who), fy + boardStep(f), b.men || b.living ? INK : DIM, put);
  }
}

/** "22 live here, 120 men here: army 20, ecology 12" */
export const menHere = (b: StationBoard) => [b.living ? `${b.living} live here` : "", b.men ? `${b.men} men here: army ${b.army}, ecology ${b.ecology}` : b.living ? "" : "None of your men here"].filter(Boolean).join(", ");

export const STRIP_W = 172;
/** The strip: the station's lines, the instruments of the room you're in, and how many others are ready. `short`: the first line only. */
export function layoutStrip(b: StationBoard, f: GameFont, short: boolean): BoardPicture {
  const step = boardStep(f);
  const room = b.parts.flatMap((p) => p.rooms).find((r) => r.room === b.here);
  const items = short ? [] : (room?.items ?? []);
  const lines: BoardLine[] = items.map((i, n) => ({ kind: "item", x: PAD, y: PAD - 1 + step * (n + 1) + 2, w: STRIP_W - 2 * PAD, text: i.name, state: i.state, lamp: i.lamp, about: about(i), id: `${b.here}-${i.id}` }));
  // under them what comes next: here, or on the way in or down
  const t = short ? null : b.next;
  if (t) lines.push({ kind: "next", x: PAD, y: PAD - 1 + step * (items.length + 1) + 2 + (items.length ? 2 : 0), w: STRIP_W - 2 * PAD, text: capital(t.next), state: "", trail: t, about: trailAbout(t), id: "next" });
  const rows = items.length + (t ? 1 : 0);
  return { w: STRIP_W, h: PAD - 1 + step * (rows + 1) + (rows ? 2 : 0) + (t && items.length ? 2 : 0) + PAD - 3, lines, foot: null };
}
export function drawStrip(b: StationBoard, p: BoardPicture, f: GameFont, put: BoardPut): void {
  frame(p.w, p.h, put);
  const y = PAD - 1;
  const mid = y + (f.height >> 1);
  let x = PAD;
  // (three lines' names don't fit: the first says what the row is, the others are lamps with a short name)
  const names: Record<string, string> = { power: "Power", main: "Main", west: "West" };
  for (const i of b.power) {
    drawLamp(i.lamp, x + 2, mid, put);
    x = text(f, names[i.id] ?? i.name, x + 8, y, INK, put) + 5;
  }
  const here = p.lines.filter((l) => l.lamp === "ready").length;
  const more = b.ready - here;
  const right = more > 0 ? `${more} ready` : "";
  if (right && x + width(f, right) + PAD < p.w) {
    const rx = p.w - PAD - width(f, right);
    text(f, right, rx, y, BRIGHT, put);
  }
  if (p.lines.length) for (let i = PAD; i < p.w - PAD; i++) put(i, y + boardStep(f) - 1, EDGE);
  for (const l of p.lines) line(f, { ...l, here: false }, false, put);
}
