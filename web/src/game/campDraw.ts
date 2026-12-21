/**
 * The botanists' camp (engine/encounters.ts, not in the original) drawn
 * over the desert view where it stands: two tents and a shaded bed of
 * seedlings at first, then, a trade at a time, rows of plants and a dew
 * collector, a third tent and young palms, a wall against the wind, and at
 * last stone houses and a small wind-trap among palms and gardens
 * (CAMP_LOOKS, five looks).
 *
 * Like the trail clues (trailClues.ts) it's simple shapes in the view's
 * 320×152 coordinates, coloured from the sand under them so they follow
 * the hour; sharp on the game's pixels, smooth over an HD picture. The
 * camp keeps its layout from one look to the next (one seed, CAMP_SEED,
 * every element rolled whether it shows yet or not), so it grows in place,
 * and the Rooms tab's templates show it as the game draws it.
 * The botanists themselves are the view's figures, drawn on top.
 */
import { seeded } from "../engine/footMap";
import { ROOM_H, ROOM_W } from "./hdOverlay";
import { lit, makeCanvas, type Pixels, sandUnder } from "./trailClues";

type RGB = [number, number, number];
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Which camp and how far it has grown (1..5). */
export interface CampLook {
  stage: number;
  /** the camp's own layout (campSeed) */
  seed: number;
}

/** A layout seed from a name. */
export function campSeed(key: string): number {
  let h = 0x811c9dc5;
  for (const ch of key) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return h;
}
/** The botanists' camp's layout: the same in the game and in the Rooms tab's templates, so a template shows what the game draws. */
export const CAMP_SEED = campSeed("botanists");
/** The camp at a look (1..5), as drawn everywhere. */
export const campLook = (stage: number): CampLook => ({ stage, seed: CAMP_SEED });

type Kind = "tent" | "house" | "bed" | "shade" | "palm" | "dewtrap" | "wall" | "windtrap";
interface Piece {
  kind: Kind;
  x: number;
  /** its foot on the sand (pieces further back are drawn first) */
  y: number;
  /** size */
  w: number;
  h: number;
  from: number;
  /** gone from this look on (tents become houses) */
  until?: number;
  /** its own little rolls */
  v: number;
}

/** The camp's pieces at every look (only those from ≤ stage < until are drawn). */
export function campPieces(seed: number): Piece[] {
  const r = seeded(seed ^ 0x6c8e9cf5);
  const j = (n: number) => (r() - 0.5) * 2 * n;
  const out: Piece[] = [];
  const add = (kind: Kind, x: number, y: number, w: number, h: number, from: number, until?: number) =>
    out.push({ kind, x: x + j(4), y: y + j(1.5), w: w * (1 + j(0.08)), h: h * (1 + j(0.08)), from, until, v: r() });
  // the camp stands left of the middle, the botanists (encounters.ts botanistFigures) to its right
  // 1: two low tents, a bed of seedlings under a stretched cloth
  add("tent", 70, 118, 30, 12, 1, 5);
  add("tent", 152, 113, 24, 10, 1, 5);
  add("bed", 112, 124, 34, 6, 1);
  add("shade", 112, 124, 38, 13, 1, 4);
  // 2: rows of young plants, a dew collector
  add("bed", 58, 132, 36, 7, 2);
  add("bed", 182, 121, 30, 6, 2);
  add("dewtrap", 204, 128, 8, 8, 2);
  // 3: a third tent, more beds, young palms
  add("tent", 198, 110, 22, 9, 3, 5);
  add("bed", 140, 134, 36, 7, 3);
  add("palm", 42, 115, 5, 24, 3);
  add("palm", 170, 108, 4, 20, 3);
  add("palm", 96, 110, 4, 18, 3);
  // 4: a wall against the wind, palms grown, more dew collectors
  add("wall", 122, 106, 196, 6, 4);
  add("palm", 222, 113, 5, 26, 4);
  add("palm", 128, 109, 4, 22, 4);
  add("dewtrap", 30, 131, 8, 8, 4);
  add("dewtrap", 162, 121, 7, 7, 4);
  add("bed", 92, 140, 32, 6, 4);
  // 5: stone houses where the tents stood, a small wind-trap, gardens
  add("house", 70, 118, 32, 16, 5);
  add("house", 152, 113, 27, 14, 5);
  add("house", 198, 110, 24, 13, 5);
  add("windtrap", 118, 106, 10, 34, 5);
  add("bed", 112, 124, 40, 7, 5);
  add("palm", 18, 112, 5, 23, 5);
  add("palm", 186, 105, 4, 24, 5);
  return out;
}

/** The camp's size in the view (its pieces are given at the far end of the middle ground). */
const SCALE = 1.3;

const shade = (sand: RGB, f: number): RGB => sand.map((c) => Math.min(255, c * f)) as RGB;
const css = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

function drawPieces(ctx: Ctx2D, look: CampLook, sand: RGB, crisp: boolean): void {
  const stage = Math.max(1, Math.min(5, look.stage));
  const L = (c: RGB) => css(lit(c, sand));
  const S = (f: number) => css(shade(sand, f));
  const lw = (w: number) => (crisp ? Math.max(1.1, w) : w);
  const ell = (x: number, y: number, rx: number, ry: number, fill: string, rot = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.3, rx), Math.max(0.3, ry), rot, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const poly = (pts: [number, number][], fill: string) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  };
  const line = (x0: number, y0: number, x1: number, y1: number, stroke: string, w: number) => {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lw(w);
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const pieces = campPieces(look.seed)
    .filter((p) => p.from <= stage && (p.until === undefined || stage < p.until))
    .sort((a, b) => a.y - b.y);
  for (const p of pieces) {
    const { x, y, w, h, v } = p;
    // further back is smaller
    const k = (0.8 + (y - 104) / 60) * SCALE;
    const W = w * k;
    const H = h * k;
    if (p.kind === "tent") {
      // a low Fremen tent: a sagging ridge, cloth pegged to the sand, a dark way in
      ell(x + W * 0.1, y + 0.8, W * 0.62, 1.8 * k, S(0.58));
      const cloth: RGB = v < 0.5 ? [176, 140, 104] : [150, 120, 98];
      poly(
        [
          [x - W / 2, y],
          [x - W * 0.28, y - H * 0.8],
          [x, y - H],
          [x + W * 0.3, y - H * 0.85],
          [x + W / 2, y],
        ],
        L(cloth),
      );
      poly(
        [
          [x, y - H],
          [x + W * 0.3, y - H * 0.85],
          [x + W / 2, y],
          [x + W * 0.05, y],
        ],
        L(cloth.map((c) => c * 0.72) as RGB),
      );
      poly(
        [
          [x - W * 0.16, y],
          [x - W * 0.08, y - H * 0.5],
          [x + W * 0.02, y],
        ],
        L([46, 34, 30]),
      );
      line(x, y - H, x, y - H - 2.5 * k, L([84, 60, 40]), 0.8 * k);
    } else if (p.kind === "house") {
      // a stone house, flat-roofed and rounded by the wind, a door and a window slit
      ell(x + W * 0.12, y + 0.8, W * 0.62, 1.9 * k, S(0.56));
      const stone: RGB = [196, 162, 124];
      ctx.fillStyle = L(stone);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x - W / 2, y - H, W, H, [H * 0.35, H * 0.35, 1, 1]);
      else ctx.rect(x - W / 2, y - H, W, H);
      ctx.fill();
      ctx.fillStyle = L(stone.map((c) => c * 0.74) as RGB);
      ctx.fillRect(x + W * 0.22, y - H * 0.92, W * 0.28, H * 0.92);
      ctx.fillStyle = L([60, 44, 36]);
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x - W * 0.14, y - H * 0.58, W * 0.16, H * 0.58, [W * 0.08, W * 0.08, 0, 0]);
      else ctx.rect(x - W * 0.14, y - H * 0.58, W * 0.16, H * 0.58);
      ctx.fill();
      ctx.fillRect(x - W * 0.38, y - H * 0.66, W * 0.12, lw(1.2 * k));
      ctx.fillStyle = L([224, 196, 160]);
      ctx.fillRect(x - W / 2 + 1, y - H + lw(0.6), W * 0.6, lw(0.8 * k));
    } else if (p.kind === "bed") {
      // damp dark soil in a shallow bed, rows of green
      ell(x, y, W / 2, H / 2, L([92, 62, 48]));
      ell(x, y - H * 0.12, W / 2 - 1, H / 2 - 1, L([118, 82, 60]));
      const rows = Math.max(2, Math.round(H / 2));
      const green: RGB = stage >= 3 ? [62, 128, 50] : [84, 134, 56];
      for (let row = 0; row < rows; row++) {
        const ry = y - H / 2 + (row + 0.5) * (H / rows);
        const half = (W / 2) * Math.sqrt(Math.max(0, 1 - Math.pow((ry - y) / (H / 2), 2))) - 1.5;
        const step = 2.6 * k;
        for (let px = x - half; px <= x + half; px += step) {
          const t = Math.sin(px * 1.7 + row * 2.3 + v * 9) * 0.5 + 0.5;
          const size = (0.7 + 0.5 * t) * k * (stage >= 2 ? 1.25 : 1);
          ell(px, ry - size * 0.6, size, size * 0.85, L(green));
        }
      }
    } else if (p.kind === "shade") {
      // a cloth stretched on four poles over the seedlings
      const top = y - H;
      const cloth: RGB = v < 0.5 ? [88, 104, 150] : [170, 150, 118];
      for (const [dx, dy] of [
        [-W / 2, -1],
        [W / 2, -1],
        [-W / 2 + 3, 2],
        [W / 2 - 3, 2],
      ] as const)
        line(x + dx, y + dy, x + dx, top + 2 + dy * 0.5, L([84, 62, 42]), 0.8 * k);
      poly(
        [
          [x - W / 2 - 1, top + 1],
          [x + W / 2 + 1, top],
          [x + W / 2 - 2, top + 3.4 * k],
          [x - W / 2 + 2, top + 4 * k],
        ],
        L(cloth),
      );
      ell(x, y + 0.5, W * 0.45, 1.5 * k, S(0.62));
    } else if (p.kind === "palm") {
      // a young palm: a leaning trunk and a crown of fronds
      const lean = (v - 0.5) * 6 * k;
      const top: [number, number] = [x + lean, y - H];
      ell(x + 4 * k, y + 0.6, 6 * k, 1.3 * k, S(0.6));
      ctx.strokeStyle = L([108, 78, 54]);
      ctx.lineWidth = lw(W * 0.45);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(x + lean * 0.2, y - H * 0.5, top[0], top[1]);
      ctx.stroke();
      const frond: RGB = [58, 116, 46];
      for (let f = 0; f < 7; f++) {
        const a = -Math.PI / 2 + (f - 3) * 0.55 + (v - 0.5) * 0.3;
        const len = H * 0.42 + (f % 2) * 2 * k;
        const ex = top[0] + Math.cos(a) * len;
        const ey = top[1] + Math.sin(a) * len * 0.55 + len * 0.35;
        ctx.strokeStyle = L(f % 2 ? frond : (frond.map((c) => c * 0.8) as RGB));
        ctx.lineWidth = lw(1.6 * k);
        ctx.beginPath();
        ctx.moveTo(top[0], top[1]);
        ctx.quadraticCurveTo((top[0] + ex) / 2, top[1] - len * 0.25, ex, ey);
        ctx.stroke();
      }
    } else if (p.kind === "dewtrap") {
      ell(x + 3 * k, y + 0.6, W * 0.9, 1.4 * k, S(0.58));
      ctx.fillStyle = L([150, 152, 160]);
      ctx.beginPath();
      ctx.ellipse(x, y, W / 2, H, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ell(x - W * 0.15, y - H * 0.6, W * 0.16, H * 0.18, L([206, 210, 216]), -0.4);
    } else if (p.kind === "wall") {
      // low stones stacked against the wind, behind the camp
      const n = Math.round(W / 6);
      for (let s = 0; s < n; s++) {
        const sx = x - W / 2 + (s + 0.5) * (W / n);
        const sh = H * (0.75 + 0.5 * Math.abs(Math.sin(s * 2.1 + v * 7)));
        ell(sx, y - sh / 2, W / n / 2 + 0.6, sh / 2, L(s % 3 ? [150, 128, 104] : [128, 108, 88]));
        ell(sx - 1, y - sh * 0.75, W / n / 4, sh / 5, L([186, 164, 136]));
      }
    } else if (p.kind === "windtrap") {
      // a small wind-trap: a tapering tower with vents, a dome on top
      const base = W / 2;
      const top = y - H;
      ell(x + 5 * k, y + 0.8, base * 1.6, 1.8 * k, S(0.55));
      poly(
        [
          [x - base, y],
          [x - base * 0.62, top + 4 * k],
          [x + base * 0.62, top + 4 * k],
          [x + base, y],
        ],
        L([120, 104, 92]),
      );
      poly(
        [
          [x + base * 0.1, y],
          [x + base * 0.1, top + 4 * k],
          [x + base * 0.62, top + 4 * k],
          [x + base, y],
        ],
        L([92, 80, 72]),
      );
      for (let s = 1; s <= 4; s++) {
        const vy = top + 4 * k + s * ((y - top - 4 * k) / 5);
        const half = base * (0.62 + 0.38 * (s / 5));
        ctx.fillStyle = L([46, 40, 38]);
        ctx.fillRect(x - half + 1, vy, half * 2 - 2, lw(0.8 * k));
      }
      ctx.fillStyle = L([150, 136, 120]);
      ctx.beginPath();
      ctx.ellipse(x, top + 4 * k, base * 0.72, 4 * k, 0, Math.PI, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** The sand the camp stands on (its colour sets the camp's). */
export function campSand(under: Pixels): RGB {
  return sandUnder(under, 50, 104, 290, 132).rgb;
}

/**
 * Draw the camp over a view already on `ctx` (`w`×`h`, the 320×152 view
 * scaled), coloured from `under` (that view's pixels, without the
 * figures). At 320×152 sharp, the game's way; bigger, smooth.
 */
export function drawCamp(ctx: Ctx2D, w: number, h: number, look: CampLook, under: Pixels): void {
  const sand = campSand(under);
  if (w === ROOM_W && h === ROOM_H) {
    const c = makeCanvas(ROOM_W, ROOM_H);
    const g = c.getContext("2d") as Ctx2D;
    drawPieces(g, look, sand, true);
    const img = g.getImageData(0, 0, ROOM_W, ROOM_H);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 110 ? 255 : 0;
    g.putImageData(img, 0, 0);
    ctx.drawImage(c as CanvasImageSource, 0, 0);
  } else {
    ctx.save();
    ctx.scale(w / ROOM_W, h / ROOM_H);
    drawPieces(ctx, look, sand, false);
    ctx.restore();
  }
}

/**
 * On the game's pixels: the view without its figures (`empty`), the camp,
 * then the figures' own pixels (`full` where `isFigure`) back on top.
 */
export function drawCampScene(ctx: Ctx2D, look: CampLook, empty: Uint8ClampedArray, full: Uint8ClampedArray, isFigure: (i: number) => boolean): void {
  ctx.putImageData(new ImageData(new Uint8ClampedArray(empty), ROOM_W, ROOM_H), 0, 0);
  drawCamp(ctx, ROOM_W, ROOM_H, look, { data: empty, width: ROOM_W, height: ROOM_H });
  const img = ctx.getImageData(0, 0, ROOM_W, ROOM_H);
  for (let i = 0; i < ROOM_W * ROOM_H; i++) if (isFigure(i)) img.data.set(full.subarray(i * 4, i * 4 + 4), i * 4);
  ctx.putImageData(img, 0, 0);
}
