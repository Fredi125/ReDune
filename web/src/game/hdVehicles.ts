/**
 * HD pictures of the vehicles the game draws over its views from outside:
 *
 * - **the ornithopter** (`HD/VEHICLE/ORNY.PNG`): the ones parked outside a
 *   place, in its first room (loc_03A24 @0x3A24, after draw_SAL). One per
 *   ornithopter its troops don't use (DS:0x46FF, loc_07F27), from ORNY.HSQ
 *   (resource 0x33). draw_orni @0x3AA9 puts four sprites together: the body
 *   (0) at (dx, bx), the cockpit (1) at +6,+30, the legs (2) at +4,+50 and
 *   the wings (8) at −81,−3; get_orni_position @0x3A95 starts at (149, 57) at
 *   a sietch (DS:5 < 0x20) and (202, 73) elsewhere, each next one +70,+10
 *   (in front of the one before). Taking off and landing (ORNYTK.HSQ,
 *   @0x4821) it opens its wings and folds its legs: ornyFlight.ts makes
 *   those poses from the same painting.
 * - **the spice harvester** (`HD/VEHICLE/HARVESTER.PNG`): near the place you
 *   left (DS:0x1150), on its longitude and row (loc_04D06 @0x4D06): MOIS.HSQ
 *   (resource 0x31) animation 1 (parked: pieces group 1 | group 3) at
 *   (5 + 4·k, 41), k = DS:7 (how far you've walked from the place: the k-th
 *   of its views, desert.ts), shown while k ≤ the harvesters there
 *   (+0x14). While k ≤ the troops mining with a harvester (+3 = 0, +0x19
 *   bit 7) it works: animation 0 adds a dust plume (groups 0, 2, 4–10 at
 *   39,8) and its sound (VOC 5). The plume stays the game's own pixels.
 *
 * Both are 4-bit sprites in the view's own colours, which the sky relights
 * (indices 76–110): a picture is painted in daylight (sky palette 9) and
 * recoloured to the hour with one colour map fitted on the vehicle's own
 * colours (vehicleColourMap).
 *
 * The Game tab finds them in a frame like the characters (hdChars.ts):
 * the vehicle's pixels in the light shown, at every place the game can draw
 * it in that view, the last-drawn first (an ornithopter in front hides
 * part of the one behind).
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { parsePortrait } from "../codecs/portrait";
import { keyOf } from "./files";
import { blitSprite } from "./roomRender";
import { CHAR_TEMPLATE_X, CHAR_TEMPLATE_Y, opaqueBox, showsColour, type AtlasRect, type CharFit, type CharLayer, type Outline, type Rgba } from "./hdChars";
import { ROOM_H, ROOM_W } from "./hdOverlay";
import { type FlightPiece, LAST_POSE, poseKeys, posePieces, poseShift } from "./ornyFlight";

export type VehicleKind = "ORNY" | "HARVESTER";

export interface VehicleInfo {
  kind: VehicleKind;
  name: string;
  /** The sheet the game draws it from. */
  sheet: string;
  /** Its key in the characters' atlas (the looks are 0x00–0x12). */
  key: number;
  /** Where it shows up, for the Rooms tab. */
  where: string;
  /** Its look, for the prompt. */
  looks: string;
}

export const VEHICLES: VehicleInfo[] = [
  {
    kind: "ORNY",
    name: "Ornithopter",
    sheet: "ORNY.HSQ",
    key: 0x100,
    where: "parked outside a place (its first room), one per ornithopter its troops don't use, side by side",
    looks:
      "an ornithopter, a dragonfly-like flying machine, seen from the front-left and slightly above: a boxy, armoured, rust-brown body with its nose and cockpit pointing to the left, angled glass panels on the cockpit, one long flat ribbed wing swept back to the right behind it like a dragonfly's at rest, a short antenna on top, and four thin jointed legs standing on small round feet",
  },
  {
    kind: "HARVESTER",
    name: "Spice harvester",
    sheet: "MOIS.HSQ",
    key: 0x101,
    where: "in the desert next to a place with harvesters, on its row (the place's own views as you walk away from it)",
    looks:
      "a huge spice harvester, a long armoured crawler seen from the front-left and slightly above, its front pointing to the bottom left: a squat sand-coloured cab with violet windows and a big scoop at the front, a long body of big rounded ribbed tanks behind it (sand-coloured and violet), wide caterpillar tracks under it, small antennas and vents on top",
  },
];

export const vehicleInfo = (kind: VehicleKind) => VEHICLES.find((v) => v.kind === kind)!;
export const vehicleOfKey = (key: number) => VEHICLES.find((v) => v.key === key) ?? null;

const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
export const hdVehiclePath = (kind: VehicleKind, ext = "PNG") => `HD/VEHICLE/${kind}.${extOf(ext)}`;

export function parseVehiclePath(path: string): VehicleKind | null {
  const m = /^HD\/VEHICLE\/(ORNY|HARVESTER)\.(PNG|JPE?G|WEBP)$/.exec(keyOf(path).replace(/^\/+/, ""));
  return m ? (m[1] as VehicleKind) : null;
}

/** A profile's vehicle pictures, by kind (the first file of each). */
export function vehicleFiles<F extends { path: string }>(files: readonly F[]): Map<VehicleKind, F> {
  const out = new Map<VehicleKind, F>();
  for (const f of files) {
    const k = parseVehiclePath(f.path);
    if (k && !out.has(k)) out.set(k, f);
  }
  return out;
}

// ---- the art ---------------------------------------------------------------

/** draw_orni @0x3AA9 with [4731h] = 0 (parked): body, cockpit, legs, wings, from (dx, bx). */
export const ORNY_PIECES: readonly { sprite: number; x: number; y: number }[] = [
  { sprite: 0, x: 0, y: 0 },
  { sprite: 1, x: 6, y: 30 },
  { sprite: 2, x: 4, y: 50 },
  { sprite: 8, x: -81, y: -3 },
];

/** MOIS.HSQ's parked animation (1): its two frames, as piece groups (from its animation block, else these). */
export const HARVESTER_FRAMES: readonly number[][] = [[1], [3]];

/**
 * A vehicle as the game draws it: the palette index of every pixel of its
 * box (-1 = nothing), one array per frame, the box relative to where the
 * game puts it (dx, bx).
 */
export interface VehicleArt {
  kind: VehicleKind;
  box: { x: number; y: number; w: number; h: number };
  frames: Int16Array[];
}

function decoded(file: SpriteFile, i: number, cache: Map<number, Sprite | null>): Sprite | null {
  let s = cache.get(i);
  if (s === undefined) {
    try {
      s = i >= 0 && i < file.count ? decodeSprite(file.data, i) : null;
      if (s && (!s.width || !s.height)) s = null;
    } catch {
      s = null;
    }
    cache.set(i, s);
  }
  return s;
}

/** The pieces of each frame of a vehicle, from its sheet. */
function framePieces(kind: VehicleKind, file: SpriteFile): { sprite: number; x: number; y: number }[][] {
  if (kind === "ORNY") return [ORNY_PIECES.slice()];
  const p = parsePortrait(file);
  const frames = p?.anims[1]?.length ? p.anims[1] : HARVESTER_FRAMES;
  return frames.map((groups) => groups.flatMap((g) => p?.groups[g] ?? []));
}

const arts = new WeakMap<SpriteFile, Map<VehicleKind, VehicleArt | null>>();
/** vehicleArt, kept per sheet. */
export function vehicleArtOf(kind: VehicleKind, file: SpriteFile): VehicleArt | null {
  let m = arts.get(file);
  if (!m) arts.set(file, (m = new Map()));
  if (!m.has(kind)) m.set(kind, vehicleArt(kind, file));
  return m.get(kind)!;
}

/** The atlas key of the harvester's dust plume: never a picture, the game's own pixels. */
export const PLUME_KEY = 0x102;

/**
 * The working harvester's first plume (animation 0, frame 0, its groups
 * that aren't the body's) as a VehicleArt-like pixel box at the same anchor.
 */
export function harvesterPlume(file: SpriteFile): VehicleArt | null {
  const p = parsePortrait(file);
  const fr = p?.anims[0]?.[0];
  if (!p || !fr) return null;
  const body = new Set(p.anims[1]?.flat() ?? HARVESTER_FRAMES.flat());
  const pieces = fr.filter((g) => !body.has(g)).flatMap((g) => p.groups[g] ?? []);
  return artOf("HARVESTER", file, [pieces]);
}

/** The vehicle's pixels from its sheet (null: the sheet doesn't have them). */
export function vehicleArt(kind: VehicleKind, file: SpriteFile): VehicleArt | null {
  const pieces = framePieces(kind, file);
  if (kind === "HARVESTER" && pieces.every((f) => !f.length)) return null;
  return artOf(kind, file, pieces);
}

function artOf(kind: VehicleKind, file: SpriteFile, pieces: { sprite: number; x: number; y: number }[][]): VehicleArt | null {
  const cache = new Map<number, Sprite | null>();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const drawn: { x: number; y: number; v: number }[][] = pieces.map((f) => {
    const px: { x: number; y: number; v: number }[] = [];
    for (const pc of f) {
      const s = decoded(file, pc.sprite, cache);
      if (!s) continue;
      blitSprite(s, pc.x, pc.y, 0, 0, (x, y, v) => {
        px.push({ x, y, v: v & 0xff });
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      });
    }
    return px;
  });
  if (x1 < x0) return null;
  const box = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  const frames = drawn.map((px) => {
    const a = new Int16Array(box.w * box.h).fill(-1);
    for (const p of px) a[(p.y - y0) * box.w + (p.x - x0)] = p.v;
    return a;
  });
  return { kind, box, frames };
}

/** One frame in colours (transparent where nothing is drawn). */
export function vehicleRgba(art: VehicleArt, palette: Map<number, RGB>, frame = 0): Rgba {
  const { w, h } = art.box;
  const data = new Uint8ClampedArray(w * h * 4);
  const f = art.frames[frame] ?? art.frames[0];
  for (let i = 0; i < w * h; i++) {
    const v = f[i];
    if (v < 0) continue;
    const c = palette.get(v);
    if (!c) continue;
    data[i * 4] = c[0];
    data[i * 4 + 1] = c[1];
    data[i * 4 + 2] = c[2];
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

/** The vehicle's outline in its box (every frame). */
export function vehicleOutline(art: VehicleArt): Outline {
  return { x: 0, y: 0, w: art.box.w, h: art.box.h, boxW: art.box.w, boxH: art.box.h };
}

/** The size to paint it at: its box at 6 × 7.2, like the characters (the ornithopter 171×91 → 1026×655). */
export const vehicleTemplateSize = (art: VehicleArt) => ({ width: Math.round(art.box.w * CHAR_TEMPLATE_X), height: Math.round(art.box.h * CHAR_TEMPLATE_Y) });

/** Its template: frame 0 blown up to vehicleTemplateSize, pixels kept sharp, background transparent. */
export function vehicleTemplate(art: VehicleArt, palette: Map<number, RGB>): Rgba {
  const src = vehicleRgba(art, palette, 0);
  const { width, height } = vehicleTemplateSize(art);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.floor(y / CHAR_TEMPLATE_Y));
    for (let x = 0; x < width; x++) {
      const so = (sy * src.width + Math.min(src.width - 1, Math.floor(x / CHAR_TEMPLATE_X))) * 4;
      data.set(src.data.subarray(so, so + 4), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/**
 * Image generators paint at their own sizes: a picture whose shape isn't
 * the box's (within 4 %) is fitted into it whole (its visible part as big as
 * fits, centred, standing on the box's bottom), not stretched. A picture in
 * the box's shape is used as it is (null).
 */
export function fitVehiclePicture(img: Rgba, outline: Outline, maxH = 1024): CharFit | null {
  const tall = CHAR_TEMPLATE_Y / CHAR_TEMPLATE_X;
  const ratio = img.width / img.height / (outline.boxW / (outline.boxH * tall));
  if (Math.abs(ratio - 1) <= 0.04) return null;
  const pic = opaqueBox(img) ?? { x: 0, y: 0, w: img.width, h: img.height };
  // picture pixels per box column, so the whole picture fits the outline
  const u = Math.max(pic.w / outline.w, pic.h / (outline.h * tall));
  const f = Math.min(1, maxH / (outline.boxH * tall * u));
  const width = Math.max(1, Math.round(outline.boxW * u * f));
  const height = Math.max(1, Math.round(outline.boxH * tall * u * f));
  const dw = pic.w * f;
  const dh = pic.h * f;
  const dx = (outline.x + outline.w / 2) * u * f - dw / 2;
  const dy = (outline.y + outline.h) * tall * u * f - dh;
  return { width, height, sx: pic.x, sy: pic.y, sw: pic.w, sh: pic.h, dx, dy, dw, dh, clipped: 0 };
}

// ---- where the game draws them ---------------------------------------------

/** get_orni_position @0x3A95: the first parked ornithopter at a sietch, or elsewhere. */
export const ORNY_START = { sietch: { x: 0x95, y: 0x39 }, other: { x: 0xca, y: 0x49 } };
export const ORNY_STEP = { x: 0x46, y: 0x0a };

/** Where the parked ornithopters go (draw order: each one in front of the one before), up to `count`, while any of one shows. */
export function ornyAnchors(sietch: boolean, count = Infinity): { x: number; y: number }[] {
  const s = sietch ? ORNY_START.sietch : ORNY_START.other;
  const out: { x: number; y: number }[] = [];
  for (let k = 0; k < count && k < 16; k++) {
    const x = s.x + k * ORNY_STEP.x;
    const y = s.y + k * ORNY_STEP.y;
    if (x - 81 >= ROOM_W || y - 3 >= ROOM_H) break;
    out.push({ x, y });
  }
  return out;
}

/** loc_04D57: the harvester k steps from the place. */
export const harvesterAnchor = (k: number) => ({ x: 5 + 4 * k, y: 0x29 });

/** The places' views, in the order the desert shows them as you walk away (desert.ts VIEWS: index = how far). */
const PLACE_VIEWS: readonly string[][] = [
  ["DS0", "DS1", "DS2", "DS3", "DS4"],
  ["DP1", "DP0", "DP2", "DP3"],
  ["DF1", "DF2", "DF3", "DF4"],
  ["DH0", "DH1", "DH2", "DH3"],
  ["VIL", "DV1", "DV2", "DV3", "DV4"],
];
/** The first rooms' views (scene.ts outsideBackdrop): where ornithopters park. */
const FIRST_ROOM = /^(DS0|DP1|DF1|DH0|VIL[1-6])$/;

/**
 * What can show in a view (by its picture, e.g. "DS0.HSQ"): parked
 * ornithopters (a place's first room) and the harvester (k = how far from
 * the place this view is).
 */
export function viewVehicles(view: string): { orny: "sietch" | "other" | null; harvester: number | null } {
  const n = view.toUpperCase().replace(/\.HSQ$/, "");
  const orny = FIRST_ROOM.test(n) ? (n === "DS0" ? "sietch" : "other") : null;
  let harvester: number | null = null;
  for (const list of PLACE_VIEWS) {
    const k = list.findIndex((v) => v === n || (v === "VIL" && /^VIL[1-6]$/.test(n)));
    if (k >= 0) harvester = k;
  }
  return { orny, harvester };
}

// ---- colours ---------------------------------------------------------------

type Pal = Map<number, RGB> | Int32Array;
const ex6 = (v: number) => (v << 2) | (v >> 4);
function colourOf(p: Pal, i: number): RGB | null {
  if (p instanceof Map) return p.get(i) ?? null;
  const c = p[i];
  return c === undefined || c < 0 ? null : [ex6(c >> 12), ex6((c >> 6) & 63), ex6(c & 63)];
}

/** How many pixels of each palette index a vehicle's frames use. */
export function vehicleHistogram(art: VehicleArt): Uint32Array {
  const h = new Uint32Array(256);
  for (const f of art.frames) for (const v of f) if (v >= 0) h[v]++;
  return h;
}

/**
 * The colour map from the light a picture was painted for (`day`) to the
 * light shown (`now`), fitted on the vehicle's own colours (`hist`: pixels
 * per palette index): 3 rows of [r, g, b, offset], 0–1 units, so
 * now ≈ M·day + b. A little ridge towards a plain brightness change keeps it
 * steady when its colours are few. null: the same light (nothing to do).
 */
export function vehicleColourMap(hist: Uint32Array, day: Pal, now: Pal): Float32Array | null {
  const xs: number[][] = [];
  const ys: number[][] = [];
  const ws: number[] = [];
  let same = true;
  for (let i = 0; i < 256; i++) {
    if (!hist[i]) continue;
    const a = colourOf(day, i);
    const b = colourOf(now, i);
    if (!a || !b) continue;
    if (a[0] !== b[0] || a[1] !== b[1] || a[2] !== b[2]) same = false;
    xs.push([a[0] / 255, a[1] / 255, a[2] / 255, 1]);
    ys.push([b[0] / 255, b[1] / 255, b[2] / 255]);
    ws.push(Math.sqrt(hist[i]));
  }
  if (same || !xs.length) return null;
  // the plain brightness change: now ≈ g·day
  let sxy = 0, sxx = 0;
  xs.forEach((x, k) => {
    for (let c = 0; c < 3; c++) {
      sxy += ws[k] * x[c] * ys[k][c];
      sxx += ws[k] * x[c] * x[c];
    }
  });
  const g = sxx > 1e-9 ? sxy / sxx : 1;
  let wsum = 0;
  for (const w of ws) wsum += w;
  const lambda = 0.02 * wsum;
  // normal equations (XᵀWX + λI)·β = XᵀWY + λ·β₀, per output channel
  const A = Array.from({ length: 4 }, () => new Float64Array(4));
  const B = Array.from({ length: 3 }, () => new Float64Array(4));
  xs.forEach((x, k) => {
    const w = ws[k];
    for (let r = 0; r < 4; r++) {
      for (let c = 0; c < 4; c++) A[r][c] += w * x[r] * x[c];
      for (let o = 0; o < 3; o++) B[o][r] += w * x[r] * ys[k][o];
    }
  });
  for (let r = 0; r < 4; r++) A[r][r] += lambda;
  const out = new Float32Array(12);
  for (let o = 0; o < 3; o++) {
    const rhs = Float64Array.from(B[o]);
    rhs[o] += lambda * g;
    const beta = solve4(A, rhs);
    if (!beta) {
      out.set([o === 0 ? g : 0, o === 1 ? g : 0, o === 2 ? g : 0, 0], o * 4);
      continue;
    }
    out.set(Array.from(beta), o * 4);
  }
  return out;
}

function solve4(A: Float64Array[], b: Float64Array): Float64Array | null {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 4; c++) {
    let p = c;
    for (let r = c + 1; r < 4; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-12) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < 4; r++) {
      if (r === c) continue;
      const f = m[r][c] / m[c][c];
      for (let k = c; k < 5; k++) m[r][k] -= f * m[c][k];
    }
  }
  return Float64Array.from(m.map((r, i) => r[4] / r[i]));
}

/** Recolour RGBA pixels in place with a colour map (vehicleColourMap). */
export function applyColourMap(data: Uint8ClampedArray, map: Float32Array | null): void {
  if (!map) return;
  for (let o = 0; o < data.length; o += 4) {
    if (!data[o + 3]) continue;
    const r = data[o] / 255, g = data[o + 1] / 255, b = data[o + 2] / 255;
    data[o] = Math.round(255 * (map[0] * r + map[1] * g + map[2] * b + map[3]));
    data[o + 1] = Math.round(255 * (map[4] * r + map[5] * g + map[6] * b + map[7]));
    data[o + 2] = Math.round(255 * (map[8] * r + map[9] * g + map[10] * b + map[11]));
  }
}

// ---- finding them in the original game's frames ----------------------------

/** One vehicle frame at one place the game can draw it. */
export interface VehicleStamp {
  kind: VehicleKind;
  key: number;
  /** Its place in the view's drawing order (later ones in front). */
  order: number;
  frame: number;
  /** Its box in room pixels. */
  rect: { x: number; y: number; w: number; h: number };
  /** Room pixel index and palette index of each pixel it draws on screen. */
  pix: Int32Array;
  idx: Uint8Array;
  /** Their colours in the light shown (6-bit packed, see colourStamps). */
  col: Int32Array;
  probe: Int32Array;
  /** Drawn from several painted pieces (a flying ornithopter), back to front: their atlas keys and boxes in room pixels. */
  pieces?: { key: number; rect: { x: number; y: number; w: number; h: number } }[];
}

/** The stamps of a vehicle at each of `anchors` (in drawing order), every frame. */
export function vehicleStamps(art: VehicleArt, key: number, anchors: readonly { x: number; y: number }[], firstOrder = 0): VehicleStamp[] {
  const out: VehicleStamp[] = [];
  anchors.forEach((a, n) =>
    art.frames.forEach((f, frame) => {
      const pix: number[] = [];
      const idx: number[] = [];
      for (let y = 0; y < art.box.h; y++)
        for (let x = 0; x < art.box.w; x++) {
          const v = f[y * art.box.w + x];
          if (v < 0) continue;
          const rx = a.x + art.box.x + x;
          const ry = a.y + art.box.y + y;
          if (rx < 0 || ry < 0 || rx >= ROOM_W || ry >= ROOM_H) continue;
          pix.push(ry * ROOM_W + rx);
          idx.push(v);
        }
      if (pix.length < 48) return;
      const probe = new Int32Array(Math.min(24, pix.length));
      for (let k = 0; k < probe.length; k++) probe[k] = Math.floor(((k + 0.5) * pix.length) / probe.length);
      out.push({
        kind: art.kind,
        key,
        order: firstOrder + n,
        frame,
        rect: { x: a.x + art.box.x, y: a.y + art.box.y, w: art.box.w, h: art.box.h },
        pix: Int32Array.from(pix),
        idx: Uint8Array.from(idx),
        col: new Int32Array(pix.length),
        probe,
      });
    }),
  );
  return out;
}

/** Where a flying ornithopter's painted pieces go, from (dx, bx) (ornyFlight.ts). */
export type FlightBoxes = ReadonlyMap<number, FlightPiece["box"]>;

/**
 * The stamps of the ornithopter taking off (and landing) from `anchors[0]`,
 * drawn from ORNYTK.HSQ, every pose; the ones parked behind it are drawn
 * from that sheet too meanwhile, in pose 0. The orders are those of
 * vehicleStamps for the same anchors.
 */
export function flightStamps(sheet: SpriteFile, key: number, anchors: readonly { x: number; y: number }[], boxes: FlightBoxes): VehicleStamp[] {
  const out: VehicleStamp[] = [];
  if (!anchors.length) return out;
  const poses = new Map<number, VehicleArt | null>();
  const poseArt = (p: number) => {
    // (from pose 20 on only its place changes)
    const k = Math.min(p, 20);
    if (!poses.has(k)) poses.set(k, artOf("ORNY", sheet, [posePieces(k)]));
    return poses.get(k)!;
  };
  const parked = poseArt(0);
  if (!parked) return out;
  out.push(...vehicleStamps(parked, key, anchors));
  for (const landing of [false, true])
    for (let p = landing ? 15 : 1; p <= LAST_POSE; p++) {
      const art = poseArt(p);
      if (!art) continue;
      const d = poseShift(p, landing);
      const at = { x: anchors[0].x + d.x, y: anchors[0].y + d.y };
      for (const st of vehicleStamps(art, key, [at])) {
        const pieces = poseKeys(p).flatMap((k) => {
          const b = boxes.get(k);
          return b ? [{ key: k, rect: { x: at.x + b.x, y: at.y + b.y, w: b.w, h: b.h } }] : [];
        });
        out.push({ ...st, frame: p, pieces });
      }
    }
  return out;
}

/** Colour the stamps for a light (a 6-bit packed palette, hdSky.ts packPalette). */
export function colourStamps(stamps: readonly VehicleStamp[], pal: Int32Array): void {
  for (const st of stamps) for (let j = 0; j < st.idx.length; j++) st.col[j] = pal[st.idx[j]];
}

export interface VehicleHit {
  stamp: VehicleStamp;
  score: number;
  /** 1 per stamp pixel the frame shows (and no vehicle in front covers). */
  seen: Uint8Array;
}

/** A vehicle shows if the frame has this share of its pixels that nothing in front of it covers. */
export const VEHICLE_SHOWN = 0.6;

/**
 * The vehicles a frame shows, from the stamps of its view: at most one frame
 * per place, the last drawn checked first so the ones behind are judged on
 * what's left of them. Returned in drawing order. `seenLast` (per place, kept
 * by the caller) is what the frame before showed: looked for first, so the
 * other poses are given up on early.
 */
export function findVehicles(frame: Uint8Array, stride: number, stamps: readonly VehicleStamp[], gain = 1, drawn?: (i: number) => boolean, seenLast?: Map<number, VehicleStamp>): VehicleHit[] {
  const byOrder = new Map<number, VehicleStamp[]>();
  for (const st of stamps) {
    const l = byOrder.get(st.order);
    if (l) l.push(st);
    else byOrder.set(st.order, [st]);
  }
  const claimed = new Set<number>();
  const hits: VehicleHit[] = [];
  for (const order of [...byOrder.keys()].sort((a, b) => b - a)) {
    let best: VehicleHit | null = null;
    const list = byOrder.get(order)!;
    const last = seenLast?.get(order);
    for (let n0 = last ? -1 : 0; n0 < list.length; n0++) {
      const st = n0 < 0 ? last! : list[n0];
      if (n0 >= 0 && st === last) continue;
      if (best && best.score > 0.9995) break;
      let p = 0;
      let open = 0;
      for (let k = 0; k < st.probe.length; k++) {
        const j = st.probe[k];
        if (claimed.has(st.pix[j]) || (drawn && !drawn(st.pix[j]))) continue;
        open++;
        if (st.col[j] >= 0 && showsColour(frame, st.pix[j] * stride, st.col[j], gain)) p++;
      }
      if (open >= 4 && p < open * 0.4) continue;
      const seen = new Uint8Array(st.pix.length);
      let n = 0;
      let free = 0;
      // it can't be better than the best so far once this many are missing
      const spare = (1 - (best ? best.score : VEHICLE_SHOWN)) * st.pix.length;
      for (let j = 0; j < st.pix.length && free - n <= spare; j++) {
        if (claimed.has(st.pix[j]) || (drawn && !drawn(st.pix[j]))) continue;
        free++;
        if (st.col[j] >= 0 && showsColour(frame, st.pix[j] * stride, st.col[j], gain)) {
          seen[j] = 1;
          n++;
        }
      }
      // mid-dissolve (drawn) a pass draws one pixel in 16 of it
      if (free < (drawn ? 12 : 48) || free - n > spare) continue;
      const score = n / free;
      if (score >= VEHICLE_SHOWN && (!best || score > best.score)) best = { stamp: st, score, seen };
    }
    if (!best) {
      seenLast?.delete(order);
      continue;
    }
    seenLast?.set(order, best.stamp);
    for (let j = 0; j < best.seen.length; j++) if (best.seen[j]) claimed.add(best.stamp.pix[j]);
    hits.push(best);
  }
  return hits.reverse();
}

/** The slot vehicles use in the renderer's cover texture: rooms have at most 16 slots, so nothing ever covers it. */
export const VEHICLE_SLOT = 31;

/**
 * Hand the found vehicles to the renderer (after the characters, in
 * `layer`): their pixels show the picture (`mask` 0), and so does their
 * box where the game shows the empty view (`raw` 0, see placeCharacters);
 * the plume, the cursor and anything else stay the game's. Only vehicles
 * with a picture are taken; `maps` recolours each kind for the light.
 */
export function placeVehicles(
  mask: Uint8Array,
  raw: Uint8Array,
  hits: readonly VehicleHit[],
  layer: CharLayer,
  pics: ReadonlyMap<number, AtlasRect> | null | undefined,
  maps: ReadonlyMap<number, Float32Array | null>,
  max = 16,
): number {
  let placed = 0;
  for (const h of hits) {
    const parts = h.stamp.pieces ?? [{ key: h.stamp.key, rect: h.stamp.rect }];
    const shown = parts.flatMap((p) => {
      const pic = pics?.get(p.key);
      return pic ? [{ pic, rect: p.rect }] : [];
    });
    // (a machine without its hull isn't drawn: the game's own stays)
    if (!shown.length || (h.stamp.pieces && shown.length < 2) || layer.list.length + shown.length > max) continue;
    const k = layer.list.length + 1;
    for (let j = 0; j < h.seen.length; j++)
      if (h.seen[j]) {
        layer.idx[h.stamp.pix[j]] = k;
        mask[h.stamp.pix[j]] = 0;
      }
    for (const { pic, rect: r } of shown) {
      for (let yy = Math.max(0, r.y); yy < Math.min(ROOM_H, r.y + r.h); yy++)
        for (let xx = Math.max(0, r.x); xx < Math.min(ROOM_W, r.x + r.w); xx++) {
          const i = yy * ROOM_W + xx;
          if (!raw[i]) mask[i] = 0;
        }
      layer.list.push({
        src: { ...r },
        dst: { ...r },
        cut: Infinity,
        tilt: 0,
        pic,
        order: 1000 + h.stamp.order,
        slot: VEHICLE_SLOT,
        mirror: false,
        flipY: false,
        tint: maps.get(h.stamp.key) ?? null,
      });
    }
    placed++;
  }
  return placed;
}

// ---- prompts ---------------------------------------------------------------

/** A prompt for an image generator (attach the template with it). */
export function vehiclePrompt(kind: VehicleKind, size: { width: number; height: number }): string {
  const v = vehicleInfo(kind);
  const orny = kind === "ORNY";
  return `Repaint the attached picture (${orny ? "an ornithopter" : "a spice harvester"} from the 1992 Dune video game by Cryo, blown up) as a high-resolution painting of the same machine, for a remastered version of the game: ${v.looks}.

Keep its shape, its size, its pose and the camera angle exactly as in the attachment: the game draws this painting exactly where it draws its ${orny ? "ornithopter, parked in front of a sietch, the palace, a village or a fortress, sometimes two or three in a row, each one partly in front of the one before" : "harvester, at the bottom left of the desert views next to a place, partly cut by the game's menu bar at the bottom"}, so ${orny ? "the body, the wing and the feet" : "the cab, the tracks and the tanks"} must stay where they are. Keep the quirks of the game's own art, they are what makes it: ${orny ? "the insect look, the long swept-back wing, the spindly legs" : "the long segmented body of rounded tanks, the heavy tracks, the scoop at the front"}. It is the game's machine, not the one from any film.${orny ? "" : " Don't paint any dust or sand spray: the game draws its own dust cloud rising from it while it works."}

Style: the same as the remastered views of the game: detailed painted concept art in the spirit of the original, worn painted metal with fine sand dust in the joints. Paint it in full daylight with even light from above: the game recolours it for mornings, sunsets and nights. Show the whole machine, nothing cropped, on nothing (no ground, no shadow on the sand, no sky), with sharp edges around it.

Background: transparent. If that isn't possible, one flat plain colour (pure green #00FF00) that appears nowhere in the machine, with no gradient, texture or vignette. No text, frame, border or logo.

Landscape format, the same shape as the attachment (${size.width}×${size.height}), the machine filling it.`;
}
