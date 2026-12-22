/**
 * HD character pictures: the figures standing in the rooms, the ones you
 * click to talk to.
 *
 * The game draws each character as a pair of PERS.HSQ sprites, 2·look and
 * 2·look + 1, at one of the room's character slots: the SAL section's
 * sprite-0 placements, with the placement's shrink (flags & 7, by distance)
 * and mirror (0x10) flags (loc_03D12 @0x3D12, draw_sprite @0xC22F; see
 * engine/scene.ts). Look = the character's id, except the Fremen: the chief
 * (14) and the troop leaders (15, and 0x10… for the 2nd, 3rd seated) get
 * 0x0E + their troop's id % 3 (loc_09123): 0x0E blue, 0x0F brown, 0x10 green,
 * whose robe takes the sietch's own greens (SIET1.HSQ's 0xD8–0xDF, PERS has
 * none there). 0x11 is Gurney lying down (stages 0x15–0x1F, 0x35 lower),
 * 0x12 the Harkonnen captain in chains.
 *
 * - **ID**: `char/0x05` (Stilgar), stored as `HD/CHAR/0X05.PNG`: one picture
 *   per look, painted over the look's whole sprite box at full size, facing
 *   the way the sprite does (template: `charTemplate`, 6 × 7.2 per pixel), and
 *   used at every slot: shrunk, mirrored and hidden by the furniture in front
 *   like the original, then moved to the room's spot.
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
import { LAYOUTS, OUTSIDE_BACKDROPS } from "../codecs/roomGraph";
import { CHARACTER_NAMES } from "../codecs/constants";
import { blitSprite } from "./roomRender";
import { ROOM_H, ROOM_W } from "./hdOverlay";

/** The looks a character can be drawn with. */
export const CHAR_LOOKS: { look: number; name: string; dy: number }[] = [
  ...Array.from({ length: 14 }, (_, i) => ({ look: i, name: CHARACTER_NAMES[i] ?? `character ${i}`, dy: 0 })),
  { look: 0x0e, name: "Fremen chief or troop leader in blue, troops 3, 6, 9…", dy: 0 },
  { look: 0x0f, name: "Fremen chief or troop leader in brown, troops 1, 4, 7…", dy: 0 },
  { look: 0x10, name: "Fremen chief or troop leader in green, troops 2, 5, 8…", dy: 0 },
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
/**
 * A sheet whose colours a look needs besides PERS.HSQ's: the green Fremen's
 * robe is drawn in 0xD7–0xDF, which only the sietch caves' sheet sets.
 */
export const LOOK_SHEET: Partial<Record<number, string>> = { 0x10: "SIET1.HSQ" };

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
  /** Its place among its section's slots (a bit in slotCovers). */
  index: number;
}

export function sectionSlots(sal: SalFile, section: number): CharSlot[] {
  const sec = sal.sections[section];
  return sec ? slotsOf(sec) : [];
}

/** A section's character slots. */
export function slotsOf(sec: SalSection): CharSlot[] {
  const out: CharSlot[] = [];
  sec.commands.forEach((c, order) => {
    if (c.type === "sprite" && c.spriteIndex === 0) out.push({ x: c.x, y: c.y, flags: c.flags, order, index: out.length });
  });
  return out;
}

/**
 * Where a view from outside (VIL3, DS0, DF2 …) takes its characters' slots:
 * the SAL file, and the sections of every layout's room 1 (the room drawn on
 * the view, sheet nibble 0) that shows it. A village's smuggler stands at a
 * slot of VILG.SAL section 0, a fortress's men at sections 0–3 (by type),
 * a type 0x30 place's at section 4.
 */
export function viewSlotSource(view: string): { sal: string; sections: number[] } | null {
  const up = view.toUpperCase();
  const name = up.endsWith(".HSQ") ? up : `${up}.HSQ`;
  for (const [k, list] of Object.entries(OUTSIDE_BACKDROPS)) {
    if (!list.includes(name)) continue;
    const sal = k.replace(/#.*$/, "");
    const own30 = k.endsWith("#0x30");
    const sections = new Set<number>();
    for (const l of LAYOUTS)
      if (l.salFile === sal && l.types.includes(0x30) === own30) for (const r of l.rooms) if (!r.sheet) sections.add(r.salSection);
    return { sal, sections: [...sections].sort((a, b) => a - b) };
  }
  return null;
}

/** The slots of several sections (a view's), once each. */
export function viewSlots(sal: SalFile, sections: readonly number[]): CharSlot[] {
  const seen = new Set<string>();
  const out: CharSlot[] = [];
  for (const i of sections)
    for (const s of sectionSlots(sal, i)) {
      const k = `${s.x},${s.y},${s.flags}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ ...s, index: out.length });
    }
  return out;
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
/** A figure isn't another one's if more than this share of the pixels it shows are that one's. */
export const CHAR_OVERLAP = 0.3;
/** Mid-dissolve a figure is looked for once this many of its pixels are drawn (a pass draws one of every 16). */
export const MIN_DRAWN = 8;

/** Does the frame pixel at `o` show the 6-bit colour `c` (dimmed by `gain` while the room fades)? */
export function showsColour(frame: Uint8Array, o: number, c: number, gain: number): boolean {
  if (gain === 1) return frame[o] >> 2 === c >> 12 && frame[o + 1] >> 2 === ((c >> 6) & 63) && frame[o + 2] >> 2 === (c & 63);
  return (
    Math.abs((frame[o] >> 2) - Math.round((c >> 12) * gain)) <= 1 &&
    Math.abs((frame[o + 1] >> 2) - Math.round(((c >> 6) & 63) * gain)) <= 1 &&
    Math.abs((frame[o + 2] >> 2) - Math.round((c & 63) * gain)) <= 1
  );
}

/**
 * The characters a frame (RGB or RGBA, `stride` 3 or 4) shows, from the
 * stamps of its room: one per slot, best first, and none mostly on pixels a
 * better one already took (the same look can stand at several slots: the
 * troop leaders after the first, ids 0x10…, share the Fremen's three looks),
 * returned in the game's drawing order (later slots on top).
 */
export function findCharacters(frame: Uint8Array, stride: number, stamps: CharStamp[], gain = 1, drawn?: (i: number) => boolean): CharHit[] {
  const cands: { stamp: CharStamp; score: number }[] = [];
  for (const st of stamps) {
    // Mid-dissolve only the pixels drawn so far count (hdOverlay drawnTest).
    let p = 0;
    let probes = 0;
    for (let k = 0; k < st.probe.length; k++) {
      const j = st.probe[k];
      if (drawn && !drawn(st.pix[j])) continue;
      probes++;
      if (showsColour(frame, st.pix[j] * stride, st.col[j], gain)) p++;
    }
    if (probes >= 3 && p < probes * 0.4) continue;
    let n = 0;
    let total = 0;
    for (let j = 0; j < st.pix.length; j++) {
      if (drawn && !drawn(st.pix[j])) continue;
      total++;
      if (showsColour(frame, st.pix[j] * stride, st.col[j], gain)) n++;
    }
    if (total < (drawn ? MIN_DRAWN : 1)) continue;
    const score = n / total;
    if (score >= CHAR_SHOWN) cands.push({ stamp: st, score });
  }
  cands.sort((a, b) => b.score - a.score || b.stamp.pix.length - a.stamp.pix.length);
  const slots = new Set<string>();
  const taken = new Uint8Array(ROOM_W * ROOM_H);
  const hits: CharHit[] = [];
  for (const c of cands) {
    const sk = `${c.stamp.slot.x},${c.stamp.slot.y},${c.stamp.slot.flags}`;
    if (slots.has(sk)) continue;
    const seen = new Uint8Array(c.stamp.pix.length);
    let shown = 0;
    let over = 0;
    for (let j = 0; j < seen.length; j++) {
      const i = c.stamp.pix[j];
      if ((!drawn || drawn(i)) && showsColour(frame, i * stride, c.stamp.col[j], gain)) {
        seen[j] = 1;
        shown++;
        if (taken[i]) over++;
      }
    }
    // the same figure seen again from a slot next to its own
    if (over > shown * CHAR_OVERLAP) continue;
    slots.add(sk);
    for (let j = 0; j < seen.length; j++) if (seen[j]) taken[c.stamp.pix[j]] = 1;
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

/** A spot's key in a spots file: `94,57,3` (x, y and flags of its slot); on a village's square, the person's id (`MOTHER`). */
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
    // a slot (x,y,flags), or a village meeting's person by id (engine/villages.ts QUEST_CHARS)
    if (!/^(\d+,\d+,\d+|[A-Z][A-Z0-9_]*)$/.test(k) || !v || typeof v !== "object") continue;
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
  /** Its HD picture in the character atlas (0–1), or null: the game's own pixels. */
  pic: AtlasRect | null;
  /** The slot's place in the drawing order (furniture drawn later is in front), and among the section's slots (its bit in `CharLayer.cover`). */
  order: number;
  slot: number;
  mirror: boolean;
  flipY: boolean;
  /** Recolour its picture (a vehicle lit by the sky, hdVehicles.ts vehicleColourMap: 3 rows of r, g, b, offset); none for characters. */
  tint?: Float32Array | null;
}

export interface CharLayer {
  /** Per room pixel: which figure (index + 1 in `list`) the game drew there, 0 = none. */
  idx: Uint8Array;
  list: PlacedChar[];
  /**
   * Where the furniture hides each slot's figure (`slotCovers`, 32 bits per
   * pixel), for figures with an HD picture. Uploaded when `coverKey` changes.
   */
  cover?: Uint8Array | null;
  coverKey?: string;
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
export function placeCharacters(mask: Uint8Array, raw: Uint8Array, hits: CharHit[], spots: Spots, layer: CharLayer, pics?: ReadonlyMap<number, AtlasRect> | null): CharLayer {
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
    const st = h.stamp;
    layer.list.push({
      src: { ...r },
      dst,
      cut: p.cut ?? Infinity,
      tilt: p.cut === undefined ? 0 : p.tilt ?? 0,
      pic: pics?.get(st.look) ?? null,
      order: st.slot.order,
      slot: st.slot.index,
      mirror: st.mirror,
      flipY: st.flipY,
    });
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

// ---- HD pictures of the characters ---------------------------------------

/** An RGBA picture (ImageData's shape, so it also works outside a browser). */
export interface Rgba {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Patches of figure smaller than this (room pixels) left between furniture pieces are hidden too. */
export const COVER_MIN_PATCH = 32;

/**
 * Where the furniture in front hides each slot's figure, for HD pictures of
 * the characters: bit `k` of pixel `i` (byte `i·4 + (k >> 3)`, bit `k & 7`)
 * is set where slot `k`'s figure is hidden. That's the furniture drawn after
 * the slot (roomRender.ts owner > its order), with two clean-ups the game's
 * small pixels never needed: the one-pixel gaps between furniture pieces
 * are closed, and patches of figure smaller than COVER_MIN_PATCH left among
 * the furniture (a foot under a chair) are hidden, so a sharp HD figure
 * doesn't show through as thin lines and specks.
 */
export function slotCovers(owner: Int16Array, slots: CharSlot[]): Uint8Array {
  const N = ROOM_W * ROOM_H;
  const out = new Uint8Array(N * 4);
  const cov = new Uint8Array(N);
  const tmp = new Uint8Array(N);
  const big = maxLookBox();
  for (const sl of slots) {
    const k = sl.index;
    if (k >= 32) continue;
    for (let i = 0; i < N; i++) cov[i] = owner[i] > sl.order ? 1 : 0;
    // Closing (3×3): grow the furniture by a pixel, then shrink it back.
    morph(cov, tmp, 1);
    morph(tmp, cov, 0);
    // The small patches of figure left visible, within where a figure at this slot can be.
    const div = SCALE_DIV[sl.flags & 7];
    const x0 = Math.max(0, sl.x);
    const y0 = Math.max(0, sl.y);
    const x1 = Math.min(ROOM_W, sl.x + Math.ceil((big.w << 8) / div));
    const y1 = Math.min(ROOM_H, sl.y + Math.ceil((big.h << 8) / div));
    hideSmallPatches(cov, x0, y0, x1, y1, COVER_MIN_PATCH);
    const byte = k >> 3;
    const bit = 1 << (k & 7);
    for (let i = 0; i < N; i++) if (cov[i]) out[i * 4 + byte] |= bit;
  }
  return out;
}

/** Is slot `k`'s figure hidden at room pixel `i` (slotCovers)? */
export const coveredAt = (cover: Uint8Array, k: number, i: number) => (cover[i * 4 + (k >> 3)] & (1 << (k & 7))) !== 0;

/** The biggest box any look takes (the Baron is the widest, the Emperor the tallest, Gurney lies 0x35 lower). */
function maxLookBox(): { w: number; h: number } {
  return { w: 80, h: 0x35 + 30 };
}

/** 3×3 dilation (`grow` 1) or erosion (0) of a room mask, from `a` into `b`. */
function morph(a: Uint8Array, b: Uint8Array, grow: number) {
  for (let y = 0; y < ROOM_H; y++)
    for (let x = 0; x < ROOM_W; x++) {
      let v = grow ? 0 : 1;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= ROOM_H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= ROOM_W) continue;
          const c = a[yy * ROOM_W + xx];
          if (grow ? c : !c) {
            v = grow;
            dy = 2;
            break;
          }
        }
      }
      b[y * ROOM_W + x] = v;
    }
}

/** Mark as covered the uncovered patches (4-connected, inside the box) smaller than `min` pixels. */
function hideSmallPatches(cov: Uint8Array, x0: number, y0: number, x1: number, y1: number, min: number) {
  const seen = new Uint8Array(ROOM_W * ROOM_H);
  const stack: number[] = [];
  const patch: number[] = [];
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const s = y * ROOM_W + x;
      if (cov[s] || seen[s]) continue;
      seen[s] = 1;
      stack.push(s);
      patch.length = 0;
      while (stack.length) {
        const i = stack.pop()!;
        patch.push(i);
        const px = i % ROOM_W;
        const py = (i / ROOM_W) | 0;
        const next = [px > x0 ? i - 1 : -1, px < x1 - 1 ? i + 1 : -1, py > y0 ? i - ROOM_W : -1, py < y1 - 1 ? i + ROOM_W : -1];
        for (const j of next)
          if (j >= 0 && !cov[j] && !seen[j]) {
            seen[j] = 1;
            stack.push(j);
          }
      }
      if (patch.length < min) for (const i of patch) cov[i] = 1;
    }
}

/** A template pixel: 6 picture pixels across, 7.2 down (the game's pixels are 1.2 times taller than wide on a 4:3 screen). */
export const CHAR_TEMPLATE_X = 6;
export const CHAR_TEMPLATE_Y = 7.2;

/** The look as the game draws it unshrunk and unmirrored, over its whole sprite box (transparent elsewhere). */
export function lookImage(sprites: Sprite[], palette: Map<number, RGB>): Rgba | null {
  const { w, h } = lookSize(sprites);
  if (!w || !h) return null;
  const data = new Uint8ClampedArray(w * h * 4);
  for (const s of sprites)
    blitSprite(s, 0, 0, 0, 0, (x, y, v) => {
      if (x < 0 || y < 0 || x >= w || y >= h) return;
      const c = palette.get(v);
      if (!c) return;
      const o = (y * w + x) * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    });
  return { width: w, height: h, data };
}

/** The size to paint a look at: its box at 6 × 7.2 (Stilgar 42×76 → 252×547). */
export const charTemplateSize = (box: { w: number; h: number }) => ({ width: Math.round(box.w * CHAR_TEMPLATE_X), height: Math.round(box.h * CHAR_TEMPLATE_Y) });

/** A look's template: the original figure blown up to `charTemplateSize`, pixels kept sharp, background transparent. */
export function charTemplate(sprites: Sprite[], palette: Map<number, RGB>): Rgba | null {
  const src = lookImage(sprites, palette);
  if (!src) return null;
  const { width, height } = charTemplateSize({ w: src.width, h: src.height });
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const sy = Math.min(src.height - 1, Math.floor(y / CHAR_TEMPLATE_Y));
    for (let x = 0; x < width; x++) {
      const so = (sy * src.width + Math.min(src.width - 1, Math.floor(x / CHAR_TEMPLATE_X))) * 4;
      const o = (y * width + x) * 4;
      data[o] = src.data[so];
      data[o + 1] = src.data[so + 1];
      data[o + 2] = src.data[so + 2];
      data[o + 3] = src.data[so + 3];
    }
  }
  return { width, height, data };
}

/**
 * Image generators often paint a character on a plain background instead of
 * a transparent one. If the picture's edge is opaque, the background is taken
 * out: everything joined to the edge that is within `tol` of the edge's
 * median colour becomes transparent, with a soft one-pixel rim. Pictures that
 * already have transparency at the edge are left alone. Returns the share of
 * pixels made transparent (0 = untouched); changes `img` in place.
 */
export function keyBackground(img: Rgba, tol = 48): number {
  const { width: w, height: h, data } = img;
  if (w < 3 || h < 3) return 0;
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  let clear = 0;
  for (const i of edge) if (data[i * 4 + 3] < 250) clear++;
  if (clear > edge.length * 0.1) return 0;
  const med = [0, 1, 2].map((c) => {
    const v = edge.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
    return v[v.length >> 1];
  });
  const dist = (i: number) => Math.max(Math.abs(data[i * 4] - med[0]), Math.abs(data[i * 4 + 1] - med[1]), Math.abs(data[i * 4 + 2] - med[2]));
  const bg = new Uint8Array(w * h);
  const stack: number[] = [];
  for (const i of edge)
    if (!bg[i] && dist(i) <= tol) {
      bg[i] = 1;
      stack.push(i);
    }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % w;
    const y = (i / w) | 0;
    const next = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
    for (const j of next)
      if (j >= 0 && !bg[j] && dist(j) <= tol) {
        bg[j] = 1;
        stack.push(j);
      }
  }
  let n = 0;
  for (let i = 0; i < w * h; i++) n += bg[i];
  // Nearly everything is "background": a picture without one (or a failed guess).
  if (n === 0 || n > w * h * 0.97) return 0;
  for (let i = 0; i < w * h; i++) {
    if (bg[i]) {
      data[i * 4 + 3] = 0;
      continue;
    }
    const x = i % w;
    const y = (i / w) | 0;
    const rim = (x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) || (y > 0 && bg[i - w]) || (y < h - 1 && bg[i + w]);
    if (rim) data[i * 4 + 3] = Math.round(data[i * 4 + 3] * Math.min(1, Math.max(0.35, (dist(i) - tol) / tol)));
  }
  return n / (w * h);
}

/** Where the game's figure is inside its box (the pixels it draws), in box pixels. */
export interface Outline {
  x: number;
  y: number;
  w: number;
  h: number;
  boxW: number;
  boxH: number;
}

/** The figure's outline in its sprite box (null for an empty look). */
export function lookOutline(sprites: Sprite[]): Outline | null {
  const { w: boxW, h: boxH } = lookSize(sprites);
  let x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const s of sprites)
    blitSprite(s, 0, 0, 0, 0, (x, y) => {
      if (x < 0 || y < 0 || x >= boxW || y >= boxH) return;
      if (x < x0) x0 = x;
      if (y < y0) y0 = y;
      if (x > x1) x1 = x;
      if (y > y1) y1 = y;
    });
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, boxW, boxH };
}

/** The bounding box of a picture's visible pixels (alpha ≥ 128). */
export function opaqueBox(img: Rgba): { x: number; y: number; w: number; h: number } | null {
  const { width: w, height: h, data } = img;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] < 128) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      y1 = y;
    }
  if (x1 < 0) return null;
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/** How to redraw a picture so it lies over the figure's box (see fitCharPicture). */
export interface CharFit {
  /** Size of the redrawn picture (the box's shape). */
  width: number;
  height: number;
  /** The part of the picture taken (its figure)… */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** …and where it goes. */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** Share of the figure's width outside the box, cut off (0–1). */
  clipped: number;
}

/**
 * Image generators paint at their own sizes (1024×1536…), not the
 * template's narrow shape, so a picture whose shape differs from the
 * template's by more than 4 % is laid over the figure by its outline: its visible pixels'
 * top and bottom on the game figure's head and feet, centred on it, without
 * stretching. A picture with the box's shape (painted over the template) is
 * used as it is (null). The redrawn picture keeps the picture's detail, at
 * most `maxH` pixels tall.
 */
export function fitCharPicture(img: Rgba, outline: Outline, maxH = 1024): CharFit | null {
  if (!outline.h || !outline.boxW || !outline.boxH) return null;
  // On screen a game pixel is 1.2 times as tall as it is wide (320×200 shown
  // at 4:3), as in the template.
  const tall = CHAR_TEMPLATE_Y / CHAR_TEMPLATE_X;
  const ratio = img.width / img.height / (outline.boxW / (outline.boxH * tall));
  if (Math.abs(ratio - 1) <= 0.04) return null;
  const pic = opaqueBox(img) ?? { x: 0, y: 0, w: img.width, h: img.height };
  const k = pic.h / outline.h; // picture pixels per box row
  const kx = k / tall; // picture pixels per box column
  const f = Math.min(1, maxH / (outline.boxH * k));
  const width = Math.max(1, Math.round(outline.boxW * kx * f));
  const height = Math.max(1, Math.round(outline.boxH * k * f));
  const dw = pic.w * f;
  const dh = pic.h * f;
  const dx = ((outline.x + outline.w / 2) * kx - pic.w / 2) * f;
  const dy = outline.y * k * f;
  const clipped = (Math.max(0, -dx) + Math.max(0, dx + dw - width)) / dw;
  return { width, height, sx: pic.x, sy: pic.y, sw: pic.w, sh: pic.h, dx, dy, dw, dh, clipped: Math.min(1, clipped) };
}

/**
 * A village person's picture may reach this share of the figure's box past
 * each of its sides: they're people of our own (villages.ts QUEST_CHARS),
 * and the box is as narrow as the game's figure drawn in their place, so an
 * outstretched hand or a child in someone's arms would be cut off.
 */
export const WIDE = 0.5;
/** A box widened by WIDE on both sides. */
export const wideBox = <B extends { x: number; w: number }>(b: B): B => ({ ...b, x: b.x - b.w * WIDE, w: b.w * (1 + 2 * WIDE) });

/** fitCharPicture for a picture drawn over the widened box (always redrawn: one with the box's own shape lands in the middle). */
export function fitWidePicture(img: Rgba, outline: Outline, maxH = 1024): CharFit {
  const f = Math.min(1, maxH / Math.max(1, img.height));
  const inner = fitCharPicture(img, outline, maxH) ?? {
    width: Math.max(1, Math.round(img.width * f)),
    height: Math.max(1, Math.round(img.height * f)),
    sx: 0,
    sy: 0,
    sw: img.width,
    sh: img.height,
    dx: 0,
    dy: 0,
    dw: img.width * f,
    dh: img.height * f,
    clipped: 0,
  };
  const pad = inner.width * WIDE;
  const width = Math.round(inner.width + 2 * pad);
  const dx = inner.dx + pad;
  return { ...inner, width, dx, clipped: Math.min(1, (Math.max(0, -dx) + Math.max(0, dx + inner.dw - width)) / inner.dw) };
}

/** A picture's place in an atlas: pixels while packing, 0–1 once handed to the renderer. */
export interface AtlasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * What an atlas holds and where: its files and each picture's place. The
 * same files can be packed differently (once before the game's files are
 * loaded, unfitted, then again), so the places belong to the key: the
 * texture is only uploaded when it changes (renderer.ts setCharAtlas).
 */
export const atlasKey = (pics: readonly { look: number; path: string; size: number }[], rects: ReadonlyMap<number, AtlasRect>) =>
  pics
    .map((p) => {
      const r = rects.get(p.look);
      return `${p.look}:${p.path}:${p.size}:${r ? `${r.x},${r.y},${r.w},${r.h}` : ""}`;
    })
    .join("|");

/**
 * Shelf-pack the character pictures into one texture `width` wide, each
 * scaled down to at most `maxH` tall (a figure is rarely over 400 screen
 * pixels tall), `pad` pixels apart so mipmaps don't bleed.
 */
export function packAtlas(items: { key: number; w: number; h: number }[], width = 2048, maxH = 512, pad = 8): { width: number; height: number; rects: Map<number, AtlasRect> } {
  const sized = items
    .filter((it) => it.w > 0 && it.h > 0)
    .map((it) => {
      const s = Math.min(1, maxH / it.h, (width - 2 * pad) / it.w);
      return { key: it.key, w: Math.max(1, Math.round(it.w * s)), h: Math.max(1, Math.round(it.h * s)) };
    })
    .sort((a, b) => b.h - a.h || a.key - b.key);
  const rects = new Map<number, AtlasRect>();
  let x = pad;
  let y = pad;
  let shelf = 0;
  for (const it of sized) {
    if (x + it.w + pad > width) {
      x = pad;
      y += shelf + pad;
      shelf = 0;
    }
    rects.set(it.key, { x, y, w: it.w, h: it.h });
    x += it.w + pad;
    shelf = Math.max(shelf, it.h);
  }
  return { width, height: Math.max(1, y + shelf + pad), rects };
}
