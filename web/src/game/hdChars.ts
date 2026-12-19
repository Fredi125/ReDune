/**
 * HD character pictures: the figures standing in the rooms, the ones you
 * click to talk to.
 *
 * The game draws each character as a pair of PERS.HSQ sprites, 2·look and
 * 2·look + 1, at one of the room's character slots: the SAL section's
 * sprite-0 placements, with the placement's shrink (flags & 7, by distance)
 * and mirror (0x10) flags (loc_03D12 @0x3D12, draw_sprite @0xC22F; see
 * engine/scene.ts). Look = the character's id (ids from 15 share 15), 0x11 is
 * Gurney lying down (stages 0x15–0x1F, 0x35 lower), 0x12 the Harkonnen
 * captain in chains.
 *
 * - **ID**: `char/0x05` (Stilgar), stored as `HD/CHAR/0X05.PNG`: one picture
 *   per look, painted at full size facing the way the sprite does, and used
 *   at every slot, shrunk and mirrored like the original.
 * - **Finding them**: once a frame is recognised as a room (hdOverlay.ts), each
 *   slot of that room is tried with each look that has a picture: the sprite
 *   as the game would draw it there, compared pixel by pixel with the frame
 *   (the characters' colours stay in the VGA DAC, so they match exactly, or up
 *   to the room's fade). A look that shows on most of its pixels is there;
 *   the pixels that match are its own (the cursor or someone in front keeps
 *   the rest). Views from outside are shared by several layouts, so every
 *   slot of their SAL file is tried.
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { SalFile, SalSection } from "../codecs/sal";
import { OUTSIDE_BACKDROPS, roomView } from "../codecs/roomGraph";
import { CHARACTER_NAMES } from "../codecs/constants";
import { blitSprite } from "./roomRender";
import { ROOM_H, ROOM_W } from "./hdOverlay";

/** The looks a character can be drawn with. */
export const CHAR_LOOKS: { look: number; name: string; dy: number }[] = [
  ...Array.from({ length: 16 }, (_, i) => ({ look: i, name: CHARACTER_NAMES[i] ?? `character ${i}`, dy: 0 })),
  { look: 0x11, name: "Gurney Halleck, lying down (stages 0x15–0x1F)", dy: 0x35 },
  { look: 0x12, name: "Harkonnen captain, in chains", dy: 0 },
];

const hex2 = (n: number) => n.toString(16).toUpperCase().padStart(2, "0");
/** `char/0x05` */
export const hdCharId = (look: number) => `char/0x${hex2(look)}`;
/** `HD/CHAR/0X05.PNG` */
export const hdCharPath = (look: number, ext = "PNG") => `HD/CHAR/0X${hex2(look)}.${ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG")}`;
/** `HD/CHAR/0X05.PNG` (or .JPG/.WEBP) → 5; anything else → null. */
export function parseCharPath(path: string): number | null {
  const m = /^HD\/CHAR\/0X([0-9A-F]{1,2})\.(PNG|JPE?G|WEBP)$/.exec(path.replace(/\\/g, "/").replace(/^\/+/, "").toUpperCase());
  if (!m) return null;
  const look = parseInt(m[1], 16);
  return CHAR_LOOKS.some((l) => l.look === look) ? look : null;
}
export const lookName = (look: number) => CHAR_LOOKS.find((l) => l.look === look)?.name ?? `look ${look}`;
const dyOf = (look: number) => CHAR_LOOKS.find((l) => l.look === look)?.dy ?? 0;

/** A look's sprites, decoded once. */
export function lookSprites(pers: SpriteFile, look: number): Sprite[] {
  const out: Sprite[] = [];
  for (const i of [2 * look, 2 * look + 1]) {
    if (i >= pers.count) continue;
    try {
      const s = decodeSprite(pers.data, i);
      if (s.width && s.height) out.push(s);
    } catch {
      /* not a sprite */
    }
  }
  return out;
}

/** A look's full-size box (both sprites drawn from the same corner). */
export function lookSize(sprites: Sprite[]): { w: number; h: number } {
  let w = 0;
  let h = 0;
  for (const s of sprites) {
    w = Math.max(w, s.width);
    h = Math.max(h, s.height & 0xff);
  }
  return { w, h };
}

/** A character slot: a sprite-0 placement. `order` = its place in the section's commands (later ones are drawn on top). */
export interface CharSlot {
  x: number;
  y: number;
  flags: number;
  order: number;
}

export function sectionSlots(sal: SalFile, section: number): CharSlot[] {
  const sec = sal.sections[section];
  return sec ? slotsOf(sec) : [];
}

/** A section's character slots. */
export function slotsOf(sec: SalSection): CharSlot[] {
  const out: CharSlot[] = [];
  sec.commands.forEach((c, order) => {
    if (c.type === "sprite" && c.spriteIndex === 0) out.push({ x: c.x, y: c.y, flags: c.flags, order });
  });
  return out;
}

/** Every slot of a SAL file (for views from outside, which several layouts share), once each. */
export function allSlots(sal: SalFile): CharSlot[] {
  const seen = new Set<string>();
  const out: CharSlot[] = [];
  sal.sections.forEach((_, i) => {
    for (const s of sectionSlots(sal, i)) {
      const k = `${s.x},${s.y},${s.flags}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push(s);
    }
  });
  return out;
}

/** The SAL file and section a room's HD id stands for, or the SAL file of a view ("all" its slots). */
export function slotSourceOf(id: string): { sal: string; section: number | "all" } | null {
  let m = /^room\/([A-Z0-9_]+)\/0x([0-9A-F]{1,2})$/.exec(id);
  if (m) {
    const v = roomView(parseInt(m[2], 16));
    return { sal: `${m[1]}.SAL`, section: v.sheet ? v.salSection : "all" };
  }
  m = /^view\/([A-Z0-9_]+)$/.exec(id);
  if (m) {
    const name = `${m[1]}.HSQ`;
    for (const [k, list] of Object.entries(OUTSIDE_BACKDROPS)) if (list.includes(name)) return { sal: k.replace(/#.*$/, ""), section: "all" };
  }
  return null;
}

/** One look as the game would draw it at one slot: its pixels and their colours. */
export interface CharStamp {
  look: number;
  slot: CharSlot;
  /** Where it goes (frame pixels), the full shrunk box. */
  rect: { x: number; y: number; w: number; h: number };
  mirror: boolean;
  flipY: boolean;
  /** Room pixel index (y·320 + x) of each drawn pixel, and its colour (6-bit r<<12 | g<<6 | b). */
  pix: Int32Array;
  col: Int32Array;
  /** A few evenly spread entries of pix, checked first. */
  probe: Int32Array;
}

const to6 = (v: number) => Math.max(0, Math.min(63, Math.round((v * 63) / 255)));
const pack6 = (c: RGB) => (to6(c[0]) << 12) | (to6(c[1]) << 6) | to6(c[2]);

const SCALE_DIV = [0x100, 0x120, 0x140, 0x160, 0x180, 0x1c0, 0x200, 0x280];

/**
 * `owner` (the empty room's render, roomRender.ts): pixels that furniture
 * drawn after the slot covers aren't part of the stamp, so a figure behind a
 * table is checked on what the game really shows of it.
 */
export function makeStamp(look: number, sprites: Sprite[], palette: Map<number, RGB>, slot: CharSlot, owner?: Int16Array | null): CharStamp | null {
  const dy = dyOf(look);
  const at = new Map<number, number>();
  for (const s of sprites)
    blitSprite(s, slot.x, slot.y + dy, slot.flags, 0, (x, y, v) => {
      if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
      const i = y * ROOM_W + x;
      if (owner && owner[i] > slot.order) return; // in front of the figure
      const c = palette.get(v);
      if (c) at.set(i, pack6(c));
    });
  if (at.size < 24) return null;
  const { w, h } = lookSize(sprites);
  const div = SCALE_DIV[slot.flags & 7];
  const rect = { x: slot.x, y: slot.y + dy, w: slot.flags & 7 ? Math.floor((w << 8) / div) : w, h: slot.flags & 7 ? Math.floor((h << 8) / div) : h };
  const pix = Int32Array.from(at.keys());
  const col = Int32Array.from(at.values());
  const probe = new Int32Array(Math.min(16, pix.length));
  for (let k = 0; k < probe.length; k++) probe[k] = Math.floor(((k + 0.5) * pix.length) / probe.length);
  return { look, slot, rect, mirror: (slot.flags & 0x10) !== 0, flipY: (slot.flags & 0x08) !== 0, pix, col, probe };
}

export function makeStamps(looks: { look: number; sprites: Sprite[] }[], palette: Map<number, RGB>, slots: CharSlot[], owner?: Int16Array | null): CharStamp[] {
  const out: CharStamp[] = [];
  for (const slot of slots)
    for (const l of looks) {
      const s = makeStamp(l.look, l.sprites, palette, slot, owner);
      if (s) out.push(s);
    }
  return out;
}

export interface CharHit {
  stamp: CharStamp;
  /** Share of its pixels the frame shows (0–1). */
  score: number;
  /** 1 per stamp pixel the frame shows. */
  seen: Uint8Array;
}

/** A look shows if the frame has at least this share of its pixels (others in front and the cursor cover the rest). */
export const CHAR_SHOWN = 0.6;

/** Does the frame pixel at `o` show the 6-bit colour `c` (dimmed by `gain` while the room fades)? */
function shows(frame: Uint8Array, o: number, c: number, gain: number): boolean {
  if (gain === 1) return frame[o] >> 2 === c >> 12 && frame[o + 1] >> 2 === ((c >> 6) & 63) && frame[o + 2] >> 2 === (c & 63);
  return (
    Math.abs((frame[o] >> 2) - Math.round((c >> 12) * gain)) <= 1 &&
    Math.abs((frame[o + 1] >> 2) - Math.round(((c >> 6) & 63) * gain)) <= 1 &&
    Math.abs((frame[o + 2] >> 2) - Math.round((c & 63) * gain)) <= 1
  );
}

/**
 * The characters a frame (RGB or RGBA, `stride` 3 or 4) shows, from the
 * stamps of its room: at most one per look and one per slot, best first,
 * returned in the game's drawing order (later slots on top).
 */
export function findCharacters(frame: Uint8Array, stride: number, stamps: CharStamp[], gain = 1): CharHit[] {
  const cands: { stamp: CharStamp; score: number }[] = [];
  for (const st of stamps) {
    let p = 0;
    for (let k = 0; k < st.probe.length; k++) {
      const j = st.probe[k];
      if (shows(frame, st.pix[j] * stride, st.col[j], gain)) p++;
    }
    if (p < st.probe.length * 0.4) continue;
    let n = 0;
    for (let j = 0; j < st.pix.length; j++) if (shows(frame, st.pix[j] * stride, st.col[j], gain)) n++;
    const score = n / st.pix.length;
    if (score >= CHAR_SHOWN) cands.push({ stamp: st, score });
  }
  cands.sort((a, b) => b.score - a.score || b.stamp.pix.length - a.stamp.pix.length);
  const looks = new Set<number>();
  const slots = new Set<string>();
  const hits: CharHit[] = [];
  for (const c of cands) {
    const sk = `${c.stamp.slot.x},${c.stamp.slot.y},${c.stamp.slot.flags}`;
    if (looks.has(c.stamp.look) || slots.has(sk)) continue;
    looks.add(c.stamp.look);
    slots.add(sk);
    const seen = new Uint8Array(c.stamp.pix.length);
    for (let j = 0; j < seen.length; j++) seen[j] = shows(frame, c.stamp.pix[j] * stride, c.stamp.col[j], gain) ? 1 : 0;
    hits.push({ stamp: c.stamp, score: c.score, seen });
  }
  // The game draws the slots in their order in the section; views mix
  // several sections, so there the lower figure is in front.
  hits.sort((a, b) => a.stamp.slot.order - b.stamp.slot.order || a.stamp.rect.y + a.stamp.rect.h - (b.stamp.rect.y + b.stamp.rect.h));
  return hits;
}

// ---- spots: where the figures stand in an HD picture ---------------------

/**
 * Where a figure stands in an HD picture, relative to where the game draws
 * it. A repaint rarely keeps every table edge and chair exactly where it was,
 * so each spot (slot) can be moved and resized, and cut by a line of the
 * picture's own furniture (a table edge in front of it).
 */
export interface SpotPlace {
  /** Moved by (room pixels; fractions are fine, the picture is HD). */
  dx: number;
  dy: number;
  /** Size, around the figure's feet (bottom centre of its box). */
  scale: number;
  /** Hidden below this room row (after moving), at the figure box's left edge… */
  cut?: number;
  /** …and this much lower at its right edge (room pixels). */
  tilt?: number;
}
export type Spots = Record<string, SpotPlace>;
export const NO_PLACE: SpotPlace = { dx: 0, dy: 0, scale: 1 };

/** A spot's key in a spots file: `94,57,3` (x, y and flags of its slot). */
export const spotKey = (s: { x: number; y: number; flags: number }) => `${s.x},${s.y},${s.flags}`;

/** `HD/ROOM/PALACE/0X26.JSON`: the spots of a room's HD picture. */
export const hdSpotsPath = (sal: string, sectionByte: number) =>
  `HD/ROOM/${sal.replace(/\.SAL$/i, "").toUpperCase()}/0X${hex2(sectionByte)}.JSON`;

/** The room (`room/PALACE/0x26`) a spots file is for, or null. */
export function parseSpotsPath(path: string): string | null {
  const m = /^HD\/ROOM\/([A-Z0-9_]+)\/0X([0-9A-F]{1,2})\.JSON$/.exec(path.replace(/\\/g, "/").replace(/^\/+/, "").toUpperCase());
  return m ? `room/${m[1]}/0x${hex2(parseInt(m[2], 16))}` : null;
}

const num = (v: unknown, lo: number, hi: number): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : undefined;

/** Read a spots file (anything unreadable is left out). */
export function parseSpots(text: string): Spots {
  let j: unknown;
  try {
    j = JSON.parse(text);
  } catch {
    return {};
  }
  const raw = (j && typeof j === "object" ? (j as { spots?: unknown }).spots : null) ?? {};
  const out: Spots = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d+,\d+,\d+$/.test(k) || !v || typeof v !== "object") continue;
    const o = v as Record<string, unknown>;
    const p: SpotPlace = { dx: num(o.dx, -320, 320) ?? 0, dy: num(o.dy, -152, 152) ?? 0, scale: num(o.scale, 0.25, 4) ?? 1 };
    const cut = num(o.cut, -152, 304);
    if (cut !== undefined) {
      p.cut = cut;
      p.tilt = num(o.tilt, -152, 152) ?? 0;
    }
    out[k] = p;
  }
  return out;
}

const round = (v: number) => Math.round(v * 100) / 100;

/** Write a spots file (spots left where the game puts them are left out). */
export function encodeSpots(id: string, spots: Spots): string {
  const out: Record<string, SpotPlace> = {};
  for (const k of Object.keys(spots).sort()) {
    const p = spots[k];
    if (isUnmoved(p)) continue;
    const q: SpotPlace = { dx: round(p.dx), dy: round(p.dy), scale: round(p.scale) };
    if (p.cut !== undefined) {
      q.cut = round(p.cut);
      q.tilt = round(p.tilt ?? 0);
    }
    out[k] = q;
  }
  return JSON.stringify({ redune: "character spots", version: 1, room: id, spots: out }, null, 1) + "\n";
}

export const isUnmoved = (p: SpotPlace | undefined) => !p || (!p.dx && !p.dy && p.scale === 1 && p.cut === undefined);

/** Where a figure's box goes (room pixels): moved, and resized around its feet. */
export function placeBox(r: { x: number; y: number; w: number; h: number }, p: SpotPlace): { x: number; y: number; w: number; h: number } {
  const w = r.w * p.scale;
  const h = r.h * p.scale;
  return { x: r.x + r.w / 2 - w / 2 + p.dx, y: r.y + r.h - h + p.dy, w, h };
}

/** Is room point (x, y) below a place's cut line (hidden)? `box` = the placed box. */
export function belowCut(p: SpotPlace, box: { x: number; w: number }, x: number, y: number): boolean {
  if (p.cut === undefined) return false;
  return y >= p.cut + ((p.tilt ?? 0) * (x - box.x)) / Math.max(1, box.w);
}

/** A figure the renderer draws itself: from where the game drew it to its spot in the picture. */
export interface PlacedChar {
  /** Its index + 1 in `CharLayer.idx`. */
  src: { x: number; y: number; w: number; h: number };
  dst: { x: number; y: number; w: number; h: number };
  /** The cut line in the placed box: hidden at y ≥ cut + tilt·(x − dst.x)/dst.w (no cut: Infinity). */
  cut: number;
  tilt: number;
}

export interface CharLayer {
  /** Per room pixel: which figure (index + 1 in `list`) the game drew there, 0 = none. */
  idx: Uint8Array;
  list: PlacedChar[];
}

/** The renderer draws at most this many figures (a room has up to 16 slots, one figure per look). */
export const MAX_PLACED = 16;

/**
 * Take the found figures off the game's layer and hand them to the renderer,
 * which draws each one at its spot: their own pixels go to `layer.idx`, and
 * their box shows the picture (`mask` 0) where the game shows the empty room
 * (`raw`, the mask before gap closing: 1 = differs from the empty room) or
 * the figure itself. The cursor and anything else stay the game's, on top.
 */
export function placeCharacters(mask: Uint8Array, raw: Uint8Array, hits: CharHit[], spots: Spots, layer: CharLayer): CharLayer {
  layer.idx.fill(0);
  layer.list.length = 0;
  for (const h of hits.slice(0, MAX_PLACED)) {
    const r = h.stamp.rect;
    const p = spots[spotKey(h.stamp.slot)] ?? NO_PLACE;
    const k = layer.list.length + 1;
    const { pix } = h.stamp;
    for (let j = 0; j < pix.length; j++)
      if (h.seen[j]) {
        layer.idx[pix[j]] = k;
        mask[pix[j]] = 0;
      }
    for (let yy = Math.max(0, r.y); yy < Math.min(ROOM_H, r.y + r.h); yy++)
      for (let xx = Math.max(0, r.x); xx < Math.min(ROOM_W, r.x + r.w); xx++) {
        const i = yy * ROOM_W + xx;
        if (!raw[i]) mask[i] = 0;
      }
    const dst = placeBox(r, p);
    layer.list.push({ src: { ...r }, dst, cut: p.cut ?? Infinity, tilt: p.cut === undefined ? 0 : p.tilt ?? 0 });
  }
  return layer;
}

/** A figure's pixels as the game draws it, cut by the furniture in front: RGBA over its box (for previews). */
export function stampImage(st: CharStamp): ImageData | null {
  const { x, y, w, h } = st.rect;
  if (w <= 0 || h <= 0 || typeof ImageData === "undefined") return null;
  const img = new ImageData(w, h);
  for (let j = 0; j < st.pix.length; j++) {
    const px = st.pix[j] % ROOM_W - x;
    const py = Math.floor(st.pix[j] / ROOM_W) - y;
    if (px < 0 || py < 0 || px >= w || py >= h) continue;
    const c = st.col[j];
    const o = (py * w + px) * 4;
    img.data[o] = expand6(c >> 12);
    img.data[o + 1] = expand6((c >> 6) & 63);
    img.data[o + 2] = expand6(c & 63);
    img.data[o + 3] = 255;
  }
  return img;
}
const expand6 = (v: number) => (v << 2) | (v >> 4);
