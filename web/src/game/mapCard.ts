/**
 * The info layer's labels and place card (ours), drawn like the game's own
 * map boxes: its fonts (DNCHAR.BIN), its UI colours (POR.HSQ, 0xF0–0xFE)
 * and its ONMAP.HSQ icons (spice 0x70, water 0x75, the equipment, the
 * spice / army / ecology men 0x82–0x84), in the game's 320×200 pixels.
 *
 * The card goes where the game puts a place's box (loc_05F25, engine/
 * mapInfo.ts `gameBox`): 15 to the right of the place (or to its left near
 * the right edge), centred on it. When the game's box is up for that place
 * (the Game tab reads it, DS:0x46F8 / DS:0x1668) the card docks under it,
 * else over it, else beside it; never over another box or the cursor.
 */
import { drawGameText, type GameFont, gameCodes, textWidth } from "../codecs/font";
import type { RGB } from "../codecs/sprite";
import { GAME_BOX_W, gameBox, inHours, type MapInfo, type MovingTroop, type PlaceFacts, type TroopFacts } from "../engine/mapInfo";
import { SPOT_NAMES, type SpotKind } from "../engine/footMap";
import type { SheetArt } from "./globeScreen";
import { blitSprite } from "./roomRender";

export interface CardArt {
  onmap: SheetArt;
  small: GameFont;
  tall: GameFont;
  /** the map screen's colours (globePalette with POR and ONMAP) */
  pal: Map<number, RGB>;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Colours (indices into the map screen's palette). */
export const CARD_COLOURS = {
  fill: 0xf0,
  edge: 0xf8,
  edgeIn: 0xf5,
  text: 0xfb,
  bright: 0xfe,
  muted: 0xf8,
  /** the game's box: the type in yellow, the name in grey (loc_0600E) */
  title: 0x9a,
  name: 0x96,
  warn: 0x0c,
  quest: 0x99,
  water: 0x90,
  barBack: 0xf2,
} as const;
const C = CARD_COLOURS;

/** ONMAP.HSQ sprites. */
export const ICON = {
  spice: 0x70,
  water: 0x75,
  camp: 0x78,
  /** + 0 spice jobs, + 1 army, + 2 ecology */
  man: 0x82,
} as const;
/** The equipment's icons, in the places' order (+0x14..0x1A): harvesters, ornithopters, krysknives, laser guns, weirding, atomics, bulbs. */
export const EQUIPMENT_ICONS = [0x63, 0x68, 0x71, 0x72, 0x73, 0x74, 0x77] as const;

/** The density's shade on SEE SPICE DENSITY's legend (0x50 dark … 0x5F bright). */
export const densityShade = (d: number) => 0x50 + Math.min(15, d >> 4);
/** The man for a job: spice work (0–3), the army (4–7), ecology (8–11). */
export const manIcon = (t: TroopFacts) => ICON.man + (t.harkonnen ? 1 : Math.min(2, t.jobCode >> 2));

const inDays = (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`);

/** A colour of our own in a Layer, not the game's palette: DIRECT | 0xRRGGBB. */
export const DIRECT = 0x1000000;
const rgbCode = ([r, g, b]: RGB) => DIRECT | (r << 16) | (g << 8) | b;

/** The permanent spots' marks: the camp green, the Reverend Mothers violet, a spice blow orange, a cistern blue (the foot map's colours). */
export const SPOT_RGB: Record<SpotKind, RGB> = {
  botanists: [0x5f, 0xd3, 0x6b],
  reverendMothers: [0xb4, 0x8c, 0xff],
  spiceBlow: [0xff, 0x7a, 0x1a],
  cistern: [0x4f, 0xb6, 0xff],
};
/** The order the marks go in over a sietch. */
const SPOT_ORDER: SpotKind[] = ["botanists", "reverendMothers", "spiceBlow", "cistern"];
/** A mark: 4 × 4 of the colour in a one-pixel dark frame; they share their frames side by side. */
export const SPOT_MARK = 6;

/** An indexed picture the size of the game's screen (−1 = nothing drawn). */
export class Layer {
  /** palette indices; −1 = nothing drawn; RGB | DIRECT = a colour of our own (the spots' marks) */
  readonly px: Int32Array;
  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Int32Array(w * h).fill(-1);
  }
  put(x: number, y: number, c: number): void {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = c;
  }
  fill(r: Rect, c: number): void {
    for (let y = Math.max(0, r.y0); y < Math.min(this.h, r.y1); y++) this.px.fill(c, y * this.w + Math.max(0, r.x0), y * this.w + Math.min(this.w, r.x1));
  }
  /** The game's box look: a light edge, a darker one inside it, the navy fill. */
  box(r: Rect): void {
    this.fill(r, C.edge);
    this.fill({ x0: r.x0 + 1, y0: r.y0 + 1, x1: r.x1 - 1, y1: r.y1 - 1 }, C.edgeIn);
    this.fill({ x0: r.x0 + 2, y0: r.y0 + 2, x1: r.x1 - 2, y1: r.y1 - 2 }, C.fill);
  }
  /** A plate for a label: a one-pixel edge round the fill. */
  plate(r: Rect): void {
    this.fill(r, C.edgeIn);
    this.fill({ x0: r.x0 + 1, y0: r.y0 + 1, x1: r.x1 - 1, y1: r.y1 - 1 }, C.fill);
  }
  text(f: GameFont, s: string, x: number, y: number, c: number): number {
    return drawGameText(f, gameCodes(s), x, y, (px, py, on) => {
      if (on) this.put(px, py, c);
    });
  }
  icon(art: CardArt, i: number, x: number, y: number): void {
    const s = art.onmap.sprite(i);
    if (s) blitSprite(s, x, y, 0, 0, (px, py, c) => this.put(px, py, c));
  }
  bar(x: number, y: number, w: number, h: number, v: number, c: number): void {
    this.fill({ x0: x, y0: y, x1: x + w, y1: y + h }, C.barBack);
    const n = Math.round(Math.max(0, Math.min(1, v)) * w);
    if (n) this.fill({ x0: x, y0: y, x1: x + n, y1: y + h }, c);
  }
  /** As RGBA for an ImageData (nothing drawn = transparent). */
  rgba(pal: Map<number, RGB>): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(this.w * this.h * 4);
    for (let i = 0; i < this.px.length; i++) {
      const c = this.px[i];
      if (c < 0) continue;
      const [r, g, b] = c >= DIRECT ? [(c >> 16) & 0xff, (c >> 8) & 0xff, c & 0xff] : (pal.get(c) ?? [255, 0, 255]);
      out.set([r, g, b, 255], i * 4);
    }
    return out;
  }
}

// ---------------------------------------------------------------- the card

/** A piece of a card line. */
export type Seg = { t: "text"; s: string; c: number } | { t: "icon"; i: number } | { t: "bar"; v: number; c: number; w: number } | { t: "gap"; w: number } | { t: "swatch"; rgb: RGB };
export type Line = Seg[];

const txt = (s: string, c: number = C.text): Seg => ({ t: "text", s, c });
const icon = (i: number): Seg => ({ t: "icon", i });
const gap = (w: number): Seg => ({ t: "gap", w });

const JOB_SHORT: Record<number, string> = {
  0: "Mining",
  1: "Prospecting",
  2: "Waiting",
  3: "Searching",
  4: "Training",
  5: "Spying",
  6: "Attacking",
  7: "Searching",
  8: "Irrigating",
  9: "Wind-traps",
  10: "Bulbs",
  11: "Searching",
};
const EQUIPMENT_SHORT: Record<string, string> = {
  Harvesters: "harvester",
  Ornithopters: "ornithopter",
  Krysknives: "krys",
  LaserGuns: "lasers",
  Weirding: "weirding",
  Atomics: "atomics",
  Bulbs: "bulbs",
};

/** A Harkonnen troop's men as far as you know them: exact, "200?" (to 50), or "?". */
export function menText(t: TroopFacts): string {
  if (t.known >= 2) return String(t.men);
  if (t.known === 1) return `${Math.max(50, Math.round(t.men / 50) * 50)}?`;
  return "?";
}

function troopLine(t: TroopFacts): Line {
  if (t.harkonnen) return [icon(manIcon(t)), gap(2), txt(menText(t), C.bright), txt(" Harkonnens", C.warn)];
  const job = t.moving ? "on the move" : (JOB_SHORT[t.jobCode] ?? t.job);
  return [icon(manIcon(t)), gap(2), txt(String(t.men), C.bright), txt(` ${job}`), ...(t.yours ? [] : [txt(", not yours yet", C.muted)])];
}

/** "3 N, 2 W of it". */
function squareText(s: { x: number; y: number }): string {
  const parts: string[] = [];
  if (s.y) parts.push(`${Math.abs(s.y)} ${s.y < 0 ? "N" : "S"}`);
  if (s.x) parts.push(`${Math.abs(s.x)} ${s.x > 0 ? "W" : "E"}`);
  return parts.length ? `${parts.join(", ")} of it` : "at the sietch";
}

const INTEL_TEXT = ["Spy on it or attack it to learn more.", "Spied on: their men roughly.", "Spied on: their men, not its stock yet."];

/**
 * What the card says of a place, line by line. `docked`: under the game's
 * own box, which already shows the equipment (boxes 0 and 1, loc_060AC)
 * and the water (box 0).
 */
export function cardLines(p: PlaceFacts, info: MapInfo, docked = false): Line[] {
  const out: Line[] = [];
  if (p.kind === "sietch") {
    out.push(p.prospected ? [icon(ICON.spice), gap(3), { t: "bar", v: p.density / 250, c: densityShade(p.density), w: 52 }, gap(3), txt(String(p.density), C.bright)] : [icon(ICON.spice), gap(3), txt("not prospected", C.muted)]);
    if (!(docked && p.box === 0 && p.windtrap)) out.push(p.windtrap || p.water ? [icon(ICON.water), gap(3), { t: "bar", v: p.water / 250, c: C.water, w: 52 }, gap(3), txt(String(p.water), C.bright)] : [icon(ICON.water), gap(3), txt("no wind-trap", C.muted)]);
    out.push([txt("spice kept "), txt(String(p.spice), C.bright)]);
  }
  if (p.equipment.length && (p.intel == null || p.intel >= 3) && !(docked && p.box < 2)) {
    const row: Line = [];
    p.equipment.forEach((e) => {
      const k = Object.keys(EQUIPMENT_SHORT).indexOf(e.name);
      if (row.length) row.push(gap(3));
      row.push(icon(EQUIPMENT_ICONS[k] ?? ICON.spice));
      if (e.n > 1) row.push(txt(String(e.n), C.bright));
    });
    out.push(row);
  }
  if (p.troops.length)
    for (const t of p.troops) {
      out.push(troopLine(t));
      if (t.harkonnen && t.known >= 2 && t.equipment.length) out.push([gap(7), txt(t.equipment.map((e) => EQUIPMENT_SHORT[e] ?? e).join(", "), C.muted)]);
    }
  else out.push([txt(p.intel != null ? "no troop seen" : "no troop", C.muted)]);
  for (const m of info.moving.filter((x) => x.to?.ds === p.place.ds)) out.push(incomingLine(m));
  if (p.intel != null && p.intel < 3) out.push([txt(INTEL_TEXT[p.intel], C.muted)]);
  if (p.inReach != null) out.push([txt(p.inReach ? "In Paul's reach" : `Out of Paul's reach: ${p.distance}, he reaches ${info.reach}`, p.inReach ? C.text : C.muted)]);
  if (p.quest) {
    const q = p.quest;
    const when = q.daysLeft != null ? (q.daysLeft <= 1 ? ", gone tomorrow" : `, gone in ${q.daysLeft} days`) : ", waits for you";
    out.push([txt(`! A quest${when}. B ${q.start ? squareText(q.start) : `within ${q.near} squares`}.`, C.quest)]);
  }
  for (const c of info.spots.filter((x) => x.homeDs === p.place.ds)) {
    const n = SPOT_NAMES[c.kind];
    const later = c.state.next != null ? inDays(c.state.next - info.day) : "";
    out.push([{ t: "swatch", rgb: SPOT_RGB[c.kind] }, gap(3), txt(`${n.name[0].toUpperCase()}${n.name.slice(1)}: ${c.state.ready ? n.ready : `${n.busy} ${later}`}`, c.state.ready ? C.text : C.muted)]);
  }
  // the old testing station (ours): what's ready, one thing a line
  if (p.station) for (const s of p.station.split(", ")) out.push([txt(`${s[0].toUpperCase()}${s.slice(1)}.`)]);
  if (p.underAttack) out.push([txt("Under attack!", C.warn)]);
  if (p.raidTarget && info.raid) out.push([txt(`The next raid would likely hit here, ${inHours(info.raid.hours)} (1 in 2).`, C.warn)]);
  if (p.raidFrom) out.push([txt("The next raid would likely come from here.", C.warn)]);
  return out;
}

function incomingLine(m: MovingTroop): Line {
  const who = m.harkonnen ? `${menText(m)} Harkonnens` : `troop ${m.id}, ${m.men} men,`;
  return [txt(`> ${who} come ${m.hours != null ? inHours(m.hours, true) : "later"}`, m.harkonnen ? C.warn : C.text)];
}

/** The game's word for a place's kind (lower case, as in its box). */
export function kindText(p: PlaceFacts): string {
  return p.station != null ? "station" : p.kind === "other" ? "palace" : p.kind;
}

interface Placed {
  x: number;
  y: number;
  seg: Seg;
  /** for text: the words' part */
  s?: string;
}

/** Lines laid out in a column `w` wide from (0, 0): text wraps at word ends under where the line's text starts. */
export function layoutLines(lines: Line[], art: CardArt, w: number): { items: Placed[]; h: number } {
  const items: Placed[] = [];
  const f = art.small;
  let y = 0;
  for (const line of lines) {
    let lh = f.height + 1;
    for (const s of line) if (s.t === "icon") lh = Math.max(lh, (art.onmap.size(s.i)?.h ?? 0) + 1);
    let x = 0;
    let indent = -1;
    const rowItems: Placed[] = [];
    const rows: Placed[][] = [rowItems];
    let cur = rowItems;
    for (const s of line) {
      if (s.t === "gap") {
        x += s.w;
        continue;
      }
      if (s.t === "icon") {
        const sz = art.onmap.size(s.i) ?? { w: 0, h: 0 };
        if (x && x + sz.w > w) {
          cur = [];
          rows.push(cur);
          x = 0;
        }
        cur.push({ x, y: 0, seg: s });
        x += sz.w;
        continue;
      }
      if (s.t === "bar") {
        cur.push({ x, y: 0, seg: s });
        x += s.w;
        continue;
      }
      if (s.t === "swatch") {
        cur.push({ x, y: 0, seg: s });
        x += SPOT_MARK;
        continue;
      }
      if (indent < 0) indent = x;
      // words, wrapping
      const words = s.s.split(/(?<= )/);
      let run = "";
      let runX = x;
      for (const word of words) {
        const ww = textWidth(f, gameCodes(word));
        if (x + ww > w && x > indent && word.trim()) {
          if (run) cur.push({ x: runX, y: 0, seg: s, s: run });
          cur = [];
          rows.push(cur);
          x = indent;
          runX = x;
          run = "";
        }
        run += word;
        x += ww;
      }
      if (run) cur.push({ x: runX, y: 0, seg: s, s: run });
    }
    rows.forEach((r, k) => {
      const rh = k === 0 ? lh : f.height + 1;
      for (const it of r) {
        const ih = it.seg.t === "icon" ? (art.onmap.size(it.seg.i)?.h ?? 0) : it.seg.t === "bar" ? 3 : f.height;
        items.push({ ...it, y: y + Math.max(0, (rh - 1 - ih) >> 1) });
      }
      y += rh;
    });
  }
  return { items, h: y };
}

/** Where to draw a card `w` × `h` for the place at `at` (its point on the screen), the game's box for it `box` when it's up. */
export function placeCard(at: { x: number; y: number }, kind: 0 | 1 | 2, w: number, h: number, opts: { view: Rect; shown?: Rect | null; avoid?: Rect[] }): Rect {
  const { view } = opts;
  const clampY = (y: number) => Math.max(view.y0, Math.min(view.y1 - h, y));
  const cands: { x: number; y: number }[] = [];
  const b = opts.shown;
  if (b) {
    // under it, over it, beside it (level with it, under or over the place,
    // at the view's bottom or top; a pixel apart, else touching), or on the
    // place's other side
    const clampX = (x: number) => Math.max(view.x0, Math.min(view.x1 - w, x));
    cands.push({ x: clampX(b.x0), y: b.y1 + 1 }, { x: clampX(b.x0), y: b.y0 - 1 - h });
    const ys = [clampY(b.y0), clampY(at.y + 11), clampY(at.y - 11 - h), view.y1 - h, view.y0];
    for (const gap of [1, 0]) for (const x of [b.x1 + gap, b.x0 - gap - w]) for (const y of ys) cands.push({ x, y });
    const side = b.x0 > at.x ? at.x - 13 - w : at.x + 13;
    cands.push({ x: side, y: clampY(at.y - (h >> 1)) });
  } else {
    // the game's own spot (loc_05F25: centred on the place, within rows 4..0x94), then the other side
    const g = gameBox(at.x, at.y, kind);
    const y = Math.max(4, Math.min(0x94 - h, at.y - (h >> 1)));
    cands.push({ x: g.x0, y: clampY(y) });
    cands.push({ x: g.x0 > at.x ? at.x - 15 - w : at.x + 15, y: clampY(y) });
    cands.push({ x: g.x0, y: at.y + 10 }, { x: g.x0, y: at.y - 10 - h });
  }
  const hit = (r: Rect, o: Rect) => r.x0 < o.x1 && o.x0 < r.x1 && r.y0 < o.y1 && o.y0 < r.y1;
  const rects = cands.map((c) => ({ x0: c.x, y0: c.y, x1: c.x + w, y1: c.y + h }));
  const fits = (r: Rect) => r.x0 >= view.x0 && r.y0 >= view.y0 && r.x1 <= view.x1 && r.y1 <= view.y1;
  const free = (r: Rect) => !(opts.avoid ?? []).some((o) => hit(r, o));
  const pick = rects.find((r) => fits(r) && free(r)) ?? rects.find(fits) ?? rects[0];
  // keep it on the screen at least
  const dx = Math.max(view.x0 - pick.x0, Math.min(0, view.x1 - pick.x1));
  const dy = Math.max(view.y0 - pick.y0, Math.min(0, view.y1 - pick.y1));
  return { x0: pick.x0 + dx, y0: pick.y0 + dy, x1: pick.x1 + dx, y1: pick.y1 + dy };
}

/** The card's width: the game's box's. */
export const CARD_W = GAME_BOX_W;
const PAD = 4;
/** The header like the game's box (its type and name, loc_0600E) takes this much. */
export const HEADER_H = 23;

/**
 * Draw the card for `p` and return where it went. `header`: draw the
 * place's type and name like the game's box (when the game's own box
 * isn't up for it).
 */
export function drawCard(layer: Layer, art: CardArt, p: PlaceFacts, info: MapInfo, at: { x: number; y: number }, opts: { view: Rect; shown?: Rect | null; avoid?: Rect[] }): Rect {
  const header = !opts.shown;
  const lay = layoutLines(cardLines(p, info, !header), art, CARD_W - 2 * PAD);
  const h = (header ? HEADER_H : PAD) + lay.h + PAD - 1;
  // never over the place itself, the game's box or the cursor
  const avoid = [{ x0: at.x - 12, y0: at.y - 10, x1: at.x + 12, y1: at.y + 10 }, ...(opts.shown ? [opts.shown] : []), ...(opts.avoid ?? [])];
  const r = placeCard(at, p.box, CARD_W, h, { ...opts, avoid });
  layer.box(r);
  let y = r.y0 + PAD;
  if (header) {
    // loc_0600E: the type at (12, 4), the name at (4, 13), tall font
    layer.text(art.tall, kindText(p), r.x0 + 12, r.y0 + 4, C.title);
    layer.text(art.tall, p.place.name, r.x0 + 4, r.y0 + 13, C.name);
    y = r.y0 + HEADER_H;
  }
  const x = r.x0 + PAD;
  for (const it of lay.items) {
    const s = it.seg;
    if (s.t === "icon") layer.icon(art, s.i, x + it.x, y + it.y);
    else if (s.t === "bar") layer.bar(x + it.x, y + it.y, s.w, 3, s.v, s.c);
    else if (s.t === "swatch") {
      layer.fill({ x0: x + it.x, y0: y + it.y, x1: x + it.x + SPOT_MARK, y1: y + it.y + SPOT_MARK }, rgbCode([0x10, 0x0c, 0x08]));
      layer.fill({ x0: x + it.x + 1, y0: y + it.y + 1, x1: x + it.x + SPOT_MARK - 1, y1: y + it.y + SPOT_MARK - 1 }, rgbCode(s.rgb));
    } else if (s.t === "text") layer.text(art.small, it.s ?? s.s, x + it.x, y + it.y, s.c);
  }
  return r;
}

// ---------------------------------------------------------------- the labels

export interface TagShow {
  spice: boolean;
  troops: boolean;
}

/** A place's label: [density bar over water bar] then the troops' men, badges; laid out from (0, 0). */
function tagItems(p: PlaceFacts, show: TagShow, art: CardArt): { items: (Placed | { x: number; y: number; bar: [number, number, number] })[]; w: number; h: number } | null {
  const f = art.small;
  const items: (Placed | { x: number; y: number; bar: [number, number, number] })[] = [];
  let x = 0;
  const rowH = f.height;
  if (show.spice && p.kind === "sietch") {
    if (p.prospected) items.push({ x, y: 0, bar: [p.density / 250, densityShade(p.density), 0] });
    else {
      items.push({ x, y: 0, seg: txt("?", C.muted) });
    }
    if (p.windtrap || p.water) items.push({ x, y: 3, bar: [p.water / 250, C.water, 1] });
    x += p.prospected || p.windtrap || p.water ? 13 : textWidth(f, gameCodes("?")) + 1;
  }
  if (show.troops) {
    const list = p.troops.filter((t) => t.yours || t.harkonnen);
    list.slice(0, 2).forEach((t) => {
      if (x) x += 2;
      items.push({ x, y: 0, seg: icon(manIcon(t)) });
      x += (art.onmap.size(manIcon(t))?.w ?? 5) + 1;
      const s = t.harkonnen ? menText(t) : String(t.men);
      items.push({ x, y: 0, seg: txt(s, t.harkonnen ? C.warn : C.bright) });
      x += textWidth(f, gameCodes(s));
    });
    if (list.length > 2) {
      const s = `+${list.length - 2}`;
      items.push({ x: x + 2, y: 0, seg: txt(s, C.text) });
      x += 2 + textWidth(f, gameCodes(s));
    }
    if (p.incoming.length) {
      items.push({ x: x + 2, y: 0, seg: txt(">", C.text) });
      x += 2 + textWidth(f, gameCodes(">"));
    }
  }
  const badge = (c: number) => {
    items.push({ x: x + 2, y: 0, seg: txt("!", c) });
    x += 2 + textWidth(f, gameCodes("!"));
  };
  if (p.quest) badge(C.quest);
  if (p.underAttack || p.raidTarget) badge(C.warn);
  if (!items.length) return null;
  return { items, w: x, h: rowH };
}

/** Draw a place's label next to its point (right of it, centred on it); returns where, or null for nothing to show. */
export function drawTag(layer: Layer, art: CardArt, p: PlaceFacts, at: { x: number; y: number }, show: TagShow, avoid: Rect[] = []): Rect | null {
  const t = tagItems(p, show, art);
  if (!t) return null;
  const r: Rect = { x0: at.x + 7, y0: at.y - (t.h >> 1) - 2, x1: at.x + 7 + t.w + 4, y1: at.y - (t.h >> 1) - 2 + t.h + 3 };
  if (avoid.some((o) => r.x0 < o.x1 && o.x0 < r.x1 && r.y0 < o.y1 && o.y0 < r.y1)) return null;
  layer.plate(r);
  const x = r.x0 + 2;
  const y = r.y0 + 2;
  for (const it of t.items) {
    if ("bar" in it) layer.bar(x + it.x, y + it.y + 1, 12, 2, it.bar[0], it.bar[1]);
    else if (it.seg.t === "icon") layer.icon(art, it.seg.i, x + it.x, y + it.y);
    else if (it.seg.t === "text") layer.text(art.small, it.seg.s, x + it.x, y + it.y, it.seg.c);
  }
  return r;
}

/** The botanists' camp: the green shoot on a plate. */
export function drawCamp(layer: Layer, art: CardArt, at: { x: number; y: number }): Rect {
  const sz = art.onmap.size(ICON.camp) ?? { w: 7, h: 7 };
  const r: Rect = { x0: at.x - (sz.w >> 1) - 2, y0: at.y - (sz.h >> 1) - 2, x1: at.x - (sz.w >> 1) + sz.w + 2, y1: at.y - (sz.h >> 1) + sz.h + 2 };
  layer.plate(r);
  layer.icon(art, ICON.camp, r.x0 + 2, r.y0 + 2);
  return r;
}

/** Where a sietch's marks go: in a row above it, from its right side (`at` = the place's point). */
export function spotMarksRect(at: { x: number; y: number }, n: number): Rect {
  const w = n * (SPOT_MARK - 1) + 1;
  return { x0: at.x + 2, y0: at.y - 3 - SPOT_MARK, x1: at.x + 2 + w, y1: at.y - 3 };
}

/**
 * The permanent spots found from a sietch, as small marks over it: one
 * square of each kind's colour (SPOT_RGB) in a dark frame, side by side;
 * one that's busy for now is drawn darker. Returns where, or null for none.
 */
export function drawSpotMarks(layer: Layer, at: { x: number; y: number }, spots: readonly { kind: SpotKind; ready: boolean }[]): Rect | null {
  const kinds = SPOT_ORDER.filter((k) => spots.some((c) => c.kind === k));
  if (!kinds.length) return null;
  const r = spotMarksRect(at, kinds.length);
  layer.fill(r, rgbCode([0x10, 0x0c, 0x08]));
  kinds.forEach((k, i) => {
    const x = r.x0 + 1 + i * (SPOT_MARK - 1);
    const ready = spots.some((c) => c.kind === k && c.ready);
    const [cr, cg, cb] = SPOT_RGB[k];
    const rgb: RGB = ready ? [cr, cg, cb] : [cr >> 1, cg >> 1, cb >> 1];
    layer.fill({ x0: x, y0: r.y0 + 1, x1: x + SPOT_MARK - 2, y1: r.y1 - 1 }, rgbCode(rgb));
  });
  return r;
}
