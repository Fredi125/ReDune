/**
 * What a quest's path looks like where you stand on it (not in the original).
 *
 * A path square (B and the "-" squares of footMap.ts) shows the plain
 * desert view with one clue that someone passed this way: footprints, a
 * cairn, half-buried debris, a cloth on a stick, a half-buried water
 * flask, drag marks, a spent thumper on the dunes; footprints, a cairn, a
 * broken dew collector, staked seedlings, a stone-edged water channel, a
 * dropped seed pouch, trodden plants where the desert has turned green
 * (`TRAIL_CLUES`, `trailClue`). The later ones are the quieter: something
 * a little out of place rather than a marker.
 *
 * Without a picture the clue is drawn over the view (`drawTrailClue`):
 * simple shapes in the view's 320×152 coordinates, coloured from the sand
 * under them, so they follow the hour (the sand at night is dark purple,
 * and so is the cairn). On the game's own pixels it's drawn sharp (no
 * blended edges); over an HD picture, smooth at its size. A profile can
 * have a painted picture per clue instead, `HD/TRAIL/<PHASE>_<KIND>.PNG`
 * (DUNES_FOOTPRINTS.PNG …): the whole view, painted in daylight and
 * recoloured by height like the meetings' pictures (hdEvents.ts), used on
 * every square with that clue out in the open desert. Close to a place,
 * where the desert shows the place's own view, the clue is drawn over it.
 */
import { seeded, TRAIL_CLUES, type TrailClue, type TrailClueKind, type TrailPhase } from "../engine/footMap";
import { keyOf } from "./files";
import { ROOM_H, ROOM_W } from "./hdOverlay";

type RGB = [number, number, number];
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** The open desert's sand in daylight (the views' foreground, rows 110–152 of DN20–38 at hour 6). */
export const SAND_DAY: RGB = [210, 112, 104];

/** A picture to sample: RGBA (4 channels) or RGB (3), `width` × `height`. */
export interface Pixels {
  data: ArrayLike<number>;
  width: number;
  height: number;
  channels?: 3 | 4;
}

/** The mean colour and its spread over a box given in 320×152 coordinates (scaled to the picture). */
export function sandUnder(px: Pixels, x0: number, y0: number, x1: number, y1: number): { rgb: RGB; spread: number; greenish: boolean } {
  const ch = px.channels ?? 4;
  const sx = px.width / ROOM_W;
  const sy = px.height / ROOM_H;
  const xa = Math.max(0, Math.floor(x0 * sx));
  const xb = Math.min(px.width, Math.ceil(x1 * sx));
  const ya = Math.max(0, Math.floor(y0 * sy));
  const yb = Math.min(px.height, Math.ceil(y1 * sy));
  // every pixel at 320 wide, a grid of about 40×16 samples on bigger pictures
  const stepX = Math.max(1, Math.floor((xb - xa) / 40));
  const stepY = Math.max(1, Math.floor((yb - ya) / 16));
  const t = [0, 0, 0];
  const t2 = [0, 0, 0];
  let n = 0;
  let green = 0;
  for (let y = ya; y < yb; y += stepY)
    for (let x = xa; x < xb; x += stepX) {
      const i = (y * px.width + x) * ch;
      const r = px.data[i];
      const g = px.data[i + 1];
      const b = px.data[i + 2];
      t[0] += r;
      t[1] += g;
      t[2] += b;
      t2[0] += r * r;
      t2[1] += g * g;
      t2[2] += b * b;
      if (g > r) green++;
      n++;
    }
  if (!n) return { rgb: [...SAND_DAY], spread: 0, greenish: false };
  const rgb = t.map((v) => v / n) as RGB;
  const spread = Math.sqrt(t2.reduce((a, v, k) => a + Math.max(0, v / n - rgb[k] * rgb[k]), 0) / 3);
  return { rgb, spread, greenish: green > n * 0.15 };
}

/** A colour painted in daylight, lit like the sand now (channel by channel). */
export function lit(base: RGB, sand: RGB): RGB {
  return base.map((c, k) => Math.min(255, c * Math.max(0.05, Math.min(1.35, sand[k] / SAND_DAY[k])))) as RGB;
}
const shade = (sand: RGB, f: number): RGB => sand.map((c) => Math.min(255, c * f)) as RGB;
const css = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

/** Where a clue sits: an anchor on the sand in the foreground, facing left or right. */
export interface CluePlace {
  x: number;
  y: number;
  flip: boolean;
  /** smaller further away */
  scale: number;
  sand: RGB;
}

/**
 * The clue's spot: from its seed, the evenest sand-coloured patch among a
 * few tries (green views have plants in the foreground), in rows 118–142.
 */
export function cluePlace(clue: TrailClue, under: Pixels): CluePlace {
  const r = seeded(clue.seed ^ 0x5bd1e995);
  let best: (CluePlace & { score: number }) | null = null;
  for (let t = 0; t < 10; t++) {
    const x = 64 + Math.floor(r() * 192);
    const y = 118 + Math.floor(r() * 24);
    const flip = r() < 0.5;
    const s = sandUnder(under, x - 22, y - 14, x + 22, y + 8);
    const score = s.spread + (s.greenish ? 1000 : 0) + t * 0.5;
    if (!best || score < best.score) best = { x, y, flip, scale: 0.75 + (y - 118) / 48, sand: s.rgb, score };
  }
  const { score: _s, ...p } = best!;
  return p;
}

/** The clue's shapes in 320×152 coordinates, around its anchor; `crisp` keeps lines a pixel wide. */
function drawShapes(ctx: Ctx2D, kind: TrailClueKind, p: CluePlace, seed: number, crisp: boolean): void {
  const r = seeded(seed ^ 0x2545f491);
  const sand = p.sand;
  const L = (c: RGB) => css(lit(c, sand));
  const S = (f: number) => css(shade(sand, f));
  const lw = (w: number) => (crisp ? Math.max(1.1, w) : w);
  const ell = (x: number, y: number, rx: number, ry: number, fill: string, rot = 0) => {
    ctx.beginPath();
    ctx.ellipse(x, y, Math.max(0.3, rx), Math.max(0.3, ry), rot, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
  };
  ctx.save();
  ctx.translate(p.x, p.y);
  if (p.flip) ctx.scale(-1, 1);
  const k = p.scale;

  if (kind === "footprints") {
    // From near the bottom of the screen into the distance: pairs of prints, smaller and closer together further away.
    ctx.restore();
    ctx.save();
    const dir = p.flip ? -1 : 1;
    const drift = (18 + r() * 30) * dir;
    const wave = r() * Math.PI * 2;
    for (let j = 0; j < 11; j++) {
      const d = Math.pow(0.85, j);
      const y = 97 + (149 - 97) * d;
      if (y < 106) break;
      const x = p.x + drift * (1 - d) + 5 * Math.sin(j * 0.8 + wave) * d + (j % 2 ? 2.6 : -2.6) * d;
      const rx = 1.3 + 1.8 * d;
      const ry = 0.6 + 1.0 * d;
      ell(x, y, rx, ry, S(0.6), (j % 2 ? 0.25 : -0.25) * dir);
      ell(x, y - ry * 0.85, rx * 0.85, Math.max(0.35, ry * 0.4), S(1.18));
    }
  } else if (kind === "cairn") {
    ell(7 * k, 1.2 * k, 10 * k, 1.9 * k, S(0.58));
    const stones: [number, number, number][] = [
      [6.6, 2.5, 0],
      [5.3, 2.2, -3.7],
      [4.1, 2.0, -6.9],
      [2.9, 1.7, -9.7],
      [1.9, 1.4, -11.9],
    ];
    for (const [w, h, dy] of stones) {
      const jx = (r() - 0.5) * 1.6 * k;
      ell(jx, dy * k + 0.7 * k, w * k, h * k, L([66, 58, 52]));
      ell(jx, dy * k, w * k, h * k, L([126, 112, 98]));
      ell(jx - w * k * 0.3, dy * k - h * k * 0.35, w * k * 0.45, h * k * 0.38, L([172, 158, 138]));
    }
  } else if (kind === "debris") {
    ell(6 * k, 1.8 * k, 12 * k, 2.1 * k, S(0.58));
    ctx.save();
    ctx.rotate(-0.32);
    const w = 17 * k;
    const h = 6.5 * k;
    ctx.fillStyle = L([88, 90, 99]);
    ctx.beginPath();
    ctx.roundRect?.(-w / 2, -h, w, h, h * 0.45);
    if (!ctx.roundRect) ctx.rect(-w / 2, -h, w, h);
    ctx.fill();
    ctx.fillStyle = L([150, 64, 44]);
    ctx.fillRect(-w * 0.12, -h, w * 0.14, h);
    ctx.fillStyle = L([176, 178, 186]);
    ctx.fillRect(-w / 2 + h * 0.4, -h + lw(0.8), w - h * 0.8, lw(0.9));
    ell(w / 2 - 0.5, -h / 2, 1.4 * k, h / 2, L([62, 64, 72]));
    // a bent fin
    ctx.fillStyle = L([78, 80, 90]);
    ctx.beginPath();
    ctx.moveTo(-w * 0.32, -h);
    ctx.lineTo(-w * 0.2, -h - 5 * k);
    ctx.lineTo(-w * 0.1, -h);
    ctx.fill();
    ctx.restore();
    // the sand drifted over half of it
    ell(4 * k, 0.6 * k, 10 * k, 3.4 * k, S(1.03));
    ell(5 * k, -0.4 * k, 7 * k, 1.1 * k, S(1.16));
  } else if (kind === "cloth") {
    const top: [number, number] = [3 * k, -24 * k];
    ctx.strokeStyle = S(0.6);
    ctx.lineWidth = lw(1.2 * k);
    ctx.beginPath();
    ctx.moveTo(0, 0.5);
    ctx.lineTo(15 * k, 2.4 * k);
    ctx.stroke();
    ctx.strokeStyle = L([80, 58, 40]);
    ctx.lineWidth = lw(1.3 * k);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(top[0], top[1]);
    ctx.stroke();
    const blue = r() < 0.6;
    const wave = 1.5 + r() * 2;
    ctx.fillStyle = L(blue ? [72, 98, 152] : [178, 122, 66]);
    ctx.beginPath();
    ctx.moveTo(top[0], top[1]);
    ctx.bezierCurveTo(top[0] + 4 * k, top[1] - wave * k, top[0] + 8 * k, top[1] + wave * k, top[0] + 13 * k, top[1] + 0.5 * k);
    ctx.lineTo(top[0] + 12 * k, top[1] + 2.6 * k);
    ctx.bezierCurveTo(top[0] + 8 * k, top[1] + (2.6 + wave) * k, top[0] + 4 * k, top[1] + (3.4 - wave) * k, top[0] + 0.4 * k, top[1] + 3.6 * k);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = L(blue ? [52, 72, 116] : [138, 90, 46]);
    ctx.fillRect(top[0] + 5 * k, top[1] + 0.6 * k, lw(0.9 * k), 2.4 * k);
  } else if (kind === "dewtrap") {
    ell(6 * k, 1 * k, 11 * k, 1.9 * k, S(0.58));
    ell(0, 0.4 * k, 7.5 * k, 2.2 * k, L([60, 62, 68]));
    ctx.fillStyle = L([150, 152, 160]);
    ctx.beginPath();
    ctx.ellipse(0, 0, 6.6 * k, 7.2 * k, 0, Math.PI, Math.PI * 2);
    ctx.fill();
    ell(-2.2 * k, -4.6 * k, 2.2 * k, 1.5 * k, L([206, 210, 216]), -0.4);
    ctx.strokeStyle = L([46, 48, 54]);
    ctx.lineWidth = lw(0.8 * k);
    ctx.beginPath();
    ctx.moveTo(1.5 * k, -6.8 * k);
    ctx.lineTo(0.4 * k, -4.4 * k);
    ctx.lineTo(2.2 * k, -2.6 * k);
    ctx.lineTo(1 * k, -0.2 * k);
    ctx.stroke();
    // the sand round its foot
    ell(-1 * k, 0.9 * k, 8.6 * k, 1.6 * k, S(1.05));
  } else if (kind === "flask") {
    // a literjon's neck and shoulder out of the sand, tipped over
    ell(5 * k, 1.2 * k, 9 * k, 1.7 * k, S(0.6));
    ctx.save();
    ctx.rotate(-0.22);
    const w = 11 * k;
    const h = 4.6 * k;
    ctx.fillStyle = L([104, 80, 56]);
    ctx.beginPath();
    ctx.roundRect?.(-w / 2, -h, w, h, h * 0.5);
    if (!ctx.roundRect) ctx.rect(-w / 2, -h, w, h);
    ctx.fill();
    ctx.fillStyle = L([140, 110, 80]);
    ctx.fillRect(-w / 2 + h * 0.4, -h + lw(0.7), w * 0.55, lw(0.8 * k));
    // the stoppered neck
    ctx.fillStyle = L([74, 62, 50]);
    ctx.fillRect(w / 2 - 0.6 * k, -h * 0.72, 3 * k, h * 0.44);
    ctx.fillStyle = L([150, 140, 116]);
    ctx.fillRect(w / 2 + 2.2 * k, -h * 0.78, lw(1.2 * k), h * 0.56);
    ctx.restore();
    // half under the sand
    ell(-1.5 * k, 0.4 * k, 8 * k, 2.6 * k, S(1.03));
    ell(-1 * k, -0.5 * k, 5.5 * k, 0.9 * k, S(1.14));
  } else if (kind === "furrow") {
    // two shallow lines dragged through the sand, from near you into the distance
    ctx.restore();
    ctx.save();
    const dir = p.flip ? -1 : 1;
    const drift = (14 + r() * 26) * dir;
    const wave = r() * Math.PI * 2;
    const at = (j: number, side: number) => {
      const d = Math.pow(0.86, j);
      const y = 97 + (149 - 97) * d;
      const x = p.x + drift * (1 - d) + 4 * Math.sin(j * 0.6 + wave) * d + side * 3.4 * d;
      return { x, y, d };
    };
    for (const side of [-1, 1]) {
      for (let j = 0; j < 12; j++) {
        const a = at(j, side);
        const b = at(j + 1, side);
        if (b.y < 106) break;
        ctx.strokeStyle = S(0.7);
        ctx.lineWidth = lw(0.5 + 1.1 * a.d);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.strokeStyle = S(1.13);
        ctx.lineWidth = lw(0.3 + 0.6 * a.d);
        ctx.beginPath();
        ctx.moveTo(a.x + side * 1.2 * a.d, a.y - 0.6 * a.d);
        ctx.lineTo(b.x + side * 1.2 * b.d, b.y - 0.6 * b.d);
        ctx.stroke();
      }
    }
  } else if (kind === "thumper") {
    // a spent thumper: a short stake leaning in a ring of churned sand
    ell(4 * k, 1 * k, 8 * k, 1.5 * k, S(0.62));
    ell(0, 0.4 * k, 6 * k, 1.6 * k, S(0.82));
    ell(0, -0.2 * k, 4.2 * k, 0.8 * k, S(1.12));
    ctx.save();
    ctx.rotate(0.3);
    ctx.fillStyle = L([86, 88, 96]);
    ctx.fillRect(-1 * k, -11 * k, lw(2 * k), 11 * k);
    ctx.fillStyle = L([150, 152, 160]);
    ctx.fillRect(-1 * k, -11 * k, lw(0.7 * k), 11 * k);
    // its spring housing on top
    ctx.fillStyle = L([66, 64, 70]);
    ctx.fillRect(-1.9 * k, -14 * k, 3.8 * k, 3.2 * k);
    ctx.fillStyle = L([120, 84, 52]);
    ctx.fillRect(-1.9 * k, -12.4 * k, 3.8 * k, lw(0.7 * k));
    ctx.restore();
  } else if (kind === "channel") {
    // a narrow line of damp sand edged with small stones: someone led a seep to the plants
    const len = 30 * k;
    const bend = (r() - 0.5) * 8 * k;
    const path = () => {
      ctx.beginPath();
      ctx.moveTo(-len / 2, 2 * k);
      ctx.quadraticCurveTo(0, -2 * k + bend, len / 2, -4 * k);
    };
    ctx.strokeStyle = S(0.66);
    ctx.lineWidth = lw(3.2 * k);
    path();
    ctx.stroke();
    ctx.strokeStyle = L([96, 120, 128]);
    ctx.lineWidth = lw(0.9 * k);
    path();
    ctx.stroke();
    for (let j = 0; j <= 6; j++) {
      const t = j / 6;
      const x = -len / 2 + len * t;
      const y = (1 - t) * (1 - t) * 2 * k + 2 * (1 - t) * t * (-2 * k + bend) + t * t * -4 * k;
      for (const side of [-1, 1]) {
        if (r() < 0.25) continue;
        const sy = y + side * 2.4 * k;
        ell(x + (r() - 0.5) * 1.5 * k, sy + 0.4 * k, 1.5 * k, 0.8 * k, L([70, 62, 56]));
        ell(x + (r() - 0.5) * 1.5 * k, sy, 1.3 * k, 0.7 * k, L([140, 126, 110]));
      }
    }
  } else if (kind === "pouch") {
    // a small leather pouch on its side, a few seeds spilt from its mouth
    ell(3 * k, 1 * k, 7 * k, 1.4 * k, S(0.6));
    ell(0, -1.6 * k, 4.6 * k, 2.8 * k, L([112, 80, 50]), -0.15);
    ell(-1.2 * k, -2.6 * k, 2 * k, 1 * k, L([150, 112, 72]), -0.15);
    ctx.strokeStyle = L([70, 50, 34]);
    ctx.lineWidth = lw(0.6 * k);
    ctx.beginPath();
    ctx.moveTo(4 * k, -2.6 * k);
    ctx.quadraticCurveTo(6.5 * k, -4.5 * k, 8 * k, -2 * k);
    ctx.stroke();
    for (let j = 0; j < 7; j++) {
      const x = 5 * k + r() * 7 * k;
      const y = -0.4 * k + (r() - 0.5) * 2.2 * k;
      ell(x, y, 0.55 * k, 0.4 * k, L([66, 50, 30]));
    }
  } else if (kind === "trodden") {
    // a few stalks pressed flat the same way, one snapped, a print between them
    const dir = r() < 0.5 ? 1 : -1;
    ell(0, 0.6 * k, 11 * k, 1.6 * k, S(0.72));
    for (let j = 0; j < 5; j++) {
      const x = (j - 2) * 4 * k + (r() - 0.5) * 1.5 * k;
      const y = (r() - 0.5) * 2 * k;
      ctx.fillStyle = L(j % 2 ? [58, 98, 40] : [74, 118, 50]);
      ctx.beginPath();
      ctx.ellipse(x + dir * 2.5 * k, y, 3.6 * k, 0.8 * k, dir * 0.12, 0, Math.PI * 2);
      ctx.fill();
    }
    // the snapped one still half up
    ctx.strokeStyle = L([60, 96, 40]);
    ctx.lineWidth = lw(0.9 * k);
    ctx.beginPath();
    ctx.moveTo(-9 * k, 0.3 * k);
    ctx.lineTo(-9 * k, -4 * k);
    ctx.lineTo(-9 * k + dir * 3.6 * k, -2.2 * k);
    ctx.stroke();
    ell(1 * k, 1.4 * k, 2.4 * k, 0.9 * k, S(0.6), 0.2);
  } else if (kind === "seedlings") {
    // a short row of staked seedlings going away from you
    for (let j = 0; j < 4; j++) {
      const d = 1 - j * 0.2;
      const x = j * 7 * k * d;
      const y = -j * 3.2 * k;
      const s = k * d;
      ell(x + 2 * s, y + 0.8 * s, 3.2 * s, 0.9 * s, S(0.62));
      ctx.strokeStyle = L([84, 62, 42]);
      ctx.lineWidth = lw(0.9 * s);
      ctx.beginPath();
      ctx.moveTo(x - 1.6 * s, y + 0.4 * s);
      ctx.lineTo(x - 1.6 * s, y - 7 * s);
      ctx.stroke();
      ctx.fillStyle = L([70, 120, 48]);
      for (const a of [-0.9, 0, 0.9]) {
        ctx.beginPath();
        ctx.ellipse(x + Math.sin(a) * 2 * s, y - 2.4 * s - Math.cos(a) * 1.6 * s, 1.5 * s, 0.75 * s, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = L([50, 90, 36]);
      ctx.beginPath();
      ctx.moveTo(x, y + 0.3 * s);
      ctx.lineTo(x, y - 2.4 * s);
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Draw the clue over a view already on `ctx` (`w`×`h`, the 320×152 view
 * scaled), coloured from `under` (that view's pixels). At 320×152 it's
 * drawn sharp, the game's way (every pixel the clue's or the view's);
 * bigger, smooth.
 */
export function drawTrailClue(ctx: Ctx2D, w: number, h: number, clue: TrailClue, under: Pixels): CluePlace {
  const p = cluePlace(clue, under);
  if (w === ROOM_W && h === ROOM_H) {
    const c = makeCanvas(ROOM_W, ROOM_H);
    const g = c.getContext("2d") as Ctx2D;
    drawShapes(g, clue.kind, p, clue.seed, true);
    const img = g.getImageData(0, 0, ROOM_W, ROOM_H);
    const d = img.data;
    for (let i = 3; i < d.length; i += 4) d[i] = d[i] >= 110 ? 255 : 0;
    g.putImageData(img, 0, 0);
    ctx.drawImage(c as CanvasImageSource, 0, 0);
  } else {
    ctx.save();
    ctx.scale(w / ROOM_W, h / ROOM_H);
    drawShapes(ctx, clue.kind, p, clue.seed, false);
    ctx.restore();
  }
  return p;
}

/** The painted pictures a profile can have for the clues: what each shows, and the view its template is drawn from. */
export interface TrailPictureInfo {
  phase: TrailPhase;
  kind: TrailClueKind;
  name: string;
  /** the game's desert view the template is drawn from */
  view: string;
  /** what to paint */
  scene: string;
}

export const TRAIL_PICTURES: TrailPictureInfo[] = [
  {
    phase: "dunes",
    kind: "footprints",
    name: "Footprints",
    view: "DN24.HSQ",
    scene: "a line of old footprints crossing the sand in the foreground, one person's, half filled by the wind and fading towards the dunes: soft shallow hollows, days old, much fainter than fresh tracks",
  },
  {
    phase: "dunes",
    kind: "cairn",
    name: "A stone cairn",
    view: "DN31.HSQ",
    scene: "a small cairn of four or five flat, wind-polished stones stacked in the foreground, a Fremen trail marker, its shadow on the sand",
  },
  {
    phase: "dunes",
    kind: "debris",
    name: "Half-buried debris",
    view: "DN27.HSQ",
    scene: "a dented metal canister with a rust-red band and a bent fin, half buried in the sand in the foreground: a scrap of some old machine that the wind has uncovered",
  },
  {
    phase: "dunes",
    kind: "cloth",
    name: "A cloth on a stick",
    view: "DN36.HSQ",
    scene: "a thin stick planted in the sand in the foreground, a torn strip of faded blue cloth tied to its top and stirring in the wind, its shadow long on the sand",
  },
  {
    phase: "green",
    kind: "footprints",
    name: "Footprints in the green",
    view: "VG09.HSQ",
    scene: "a line of old footprints in the sand between the plants in the foreground, one person's, half filled by the wind: soft shallow hollows, days old, much fainter than fresh tracks",
  },
  {
    phase: "green",
    kind: "cairn",
    name: "A cairn among the plants",
    view: "VG06.HSQ",
    scene: "a small cairn of flat stones stacked on the sand in the foreground near the plants, a Fremen trail marker, its shadow on the sand",
  },
  {
    phase: "green",
    kind: "dewtrap",
    name: "A broken dew collector",
    view: "VG03.HSQ",
    scene: "a small egg-shaped metal dew collector, cracked and half sunk in the sand in the foreground, left behind by Fremen planters",
  },
  {
    phase: "green",
    kind: "seedlings",
    name: "Staked seedlings",
    view: "VG07.HSQ",
    scene: "a short row of young seedlings in the sand in the foreground, each tied to a thin wooden stake, freshly planted by Fremen",
  },
  {
    phase: "dunes",
    kind: "flask",
    name: "A half-buried flask",
    view: "DN22.HSQ",
    scene: "the neck and shoulder of a worn leather water flask (a Fremen literjon) tipped over and mostly buried in the sand in the foreground, its stopper still in: easy to walk past, odd once you see it",
  },
  {
    phase: "dunes",
    kind: "furrow",
    name: "Drag marks",
    view: "DN29.HSQ",
    scene: "two faint parallel furrows dragged through the sand, running from the foreground towards the dunes, as if someone pulled a load behind them: shallow, softened by the wind, only noticeable because they're too straight",
  },
  {
    phase: "dunes",
    kind: "thumper",
    name: "A spent thumper",
    view: "DN33.HSQ",
    scene: "a short spent Fremen thumper (a metal stake with a small spring housing on top, the kind planted to call a sandworm) left leaning in a ring of churned sand in the foreground: small, dull, mostly the colour of the sand",
  },
  {
    phase: "green",
    kind: "channel",
    name: "A stone-edged channel",
    view: "VG02.HSQ",
    scene: "a narrow line of darker, damp sand running between the plants in the foreground, edged with small flat stones on both sides, a thread of water glinting in it: someone has led a seep to the plants",
  },
  {
    phase: "green",
    kind: "pouch",
    name: "A dropped seed pouch",
    view: "VG05.HSQ",
    scene: "a small leather pouch lying on its side on the sand near the plants in the foreground, its drawstring loose and a few dark seeds spilt from its mouth: small, easy to miss",
  },
  {
    phase: "green",
    kind: "trodden",
    name: "Trodden plants",
    view: "VG08.HSQ",
    scene: "a few low plants in the foreground pressed flat all the same way and one stalk snapped, a faint print between them, as if someone walked through in a hurry: the only sign is that they lean wrong",
  },
];

export const trailKey = (phase: TrailPhase, kind: TrailClueKind) => `${phase}/${kind}`;
export const trailInfo = (phase: TrailPhase, kind: TrailClueKind) => TRAIL_PICTURES.find((t) => t.phase === phase && t.kind === kind)!;

/** `HD/TRAIL/DUNES_FOOTPRINTS.PNG` */
export const hdTrailPath = (phase: TrailPhase, kind: TrailClueKind, ext = "PNG") =>
  `HD/TRAIL/${phase.toUpperCase()}_${kind.toUpperCase()}.${ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG")}`;

/** The clue a profile file is the picture of. */
export function parseTrailPath(path: string): { phase: TrailPhase; kind: TrailClueKind } | null {
  const m = /^HD\/TRAIL\/([A-Z]+)_([A-Z]+)\.(PNG|JPG|JPEG|WEBP)$/.exec(keyOf(path));
  if (!m) return null;
  const phase = (["dunes", "green"] as const).find((p) => p.toUpperCase() === m[1]);
  if (!phase) return null;
  const kind = (TRAIL_CLUES[phase] as readonly TrailClueKind[]).find((k) => k.toUpperCase() === m[2]);
  return kind ? { phase, kind } : null;
}

/** The clues' pictures in a profile, by `trailKey` (the first file per clue). */
export function trailFiles<F extends { path: string }>(files: readonly F[]): Map<string, F> {
  const out = new Map<string, F>();
  for (const f of files) {
    const t = parseTrailPath(f.path);
    if (t && !out.has(trailKey(t.phase, t.kind))) out.set(trailKey(t.phase, t.kind), f);
  }
  return out;
}

/** A prompt for an image generator (attach the template with it). */
export function trailPrompt(phase: TrailPhase, kind: TrailClueKind, size = { w: 1920, h: 1094 }): string {
  const t = trailInfo(phase, kind);
  const land =
    phase === "green"
      ? "a stretch of Arrakis's desert that has started to turn green (the game's big twisted plants and broad leaves here and there, open sand between them)"
      : "Arrakis's open desert, an ordinary stretch of dunes";
  return `Paint a high-resolution picture of ${land}, for a remastered version of the 1992 Dune video game by Cryo, with one small clue that someone passed this way: ${t.scene}. It's something to notice and follow, not a landmark: keep it small and natural, lit like the sand around it, in the lower half of the picture where the sand is close. Nobody in sight.

The attached picture is the game's own view there, with the clue roughly drawn in, as a guide: keep its camera, its horizon line and its wide view, so the picture sits in the game like the game's other desert views. The dunes${phase === "green" ? ", the plants" : ""} and the details can change. If a second picture is attached, it's a desert already painted for this remaster: match its sky, its sand colours, its light and its brushwork, but not its layout.

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, soft haze toward the horizon, warm rose and ochre sand under a deep blue sky${phase === "green" ? ", deep green leaves" : ""}. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (${size.w}×${size.h}, about 1.75:1), with nothing cropped.`;
}
