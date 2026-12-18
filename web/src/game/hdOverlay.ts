/**
 * HD room pictures in the Game tab.
 *
 * A picture replaces one room's backdrop, walls, floors and furniture; whatever
 * the game draws on top (characters, the cursor, the menu panel, highlights)
 * keeps being drawn by the game, upscaled.
 *
 * - **ID**: `room/<SAL>/<section byte>` (docs/hd_asset_overrides.md §1), the
 *   byte from the room table (DS:0x1225) that picks both the SAL section
 *   `(b-1)&0xF` and the furniture sheet `0x13+((b-1)>>4)`. The throne room is
 *   `room/PALACE/0x61` (section 0, POR.HSQ).
 * - **Storage**: a profile file `HD/ROOM/<SAL>/<0xNN>.<PNG|JPG|WEBP>`. Files
 *   under `HD/` are never copied onto the game's DOS drive.
 * - **Matching**: the emulator only hands us finished 320×200 frames, so each
 *   frame's room area (320×152) is compared with our own render of the empty
 *   room, which matches the game exactly at the VGA DAC's 6-bit levels
 *   (DOSBox expands them as `v<<2 | v>>4`, so `>>2` gives them back). A frame
 *   that agrees on most sample points is that room; one that agrees up to a
 *   brightness factor is that room fading in or out.
 * - **Mask**: room pixels that differ from the empty room (Leto, the cursor,
 *   the menu panel's ornament) stay original; the rest shows the picture.
 */
import type { RGB, Sprite } from "../codecs/sprite";
import type { SalSection } from "../codecs/sal";
import { keyOf } from "./files";
import { renderRoomIndexed } from "./roomRender";

export const HD_DIR = "HD/";
export const ROOM_W = 320;
export const ROOM_H = 152;
export const SCREEN_H = 200;
const HD_EXT = /\.(PNG|JPE?G|WEBP)$/;

export interface HdRoomRef {
  /** SAL file name without extension, upper case (PALACE). */
  sal: string;
  /** The room table's section byte (0x61 = throne room). */
  sectionByte: number;
}

/** Is this profile file an HD picture (kept off the DOS drive)? */
export const isHdPath = (path: string) => keyOf(path).startsWith(HD_DIR);

const salStem = (sal: string) => sal.replace(/\.SAL$/i, "").toUpperCase();

/** `room/PALACE/0x61` */
export function hdRoomId(sal: string, sectionByte: number): string {
  return `room/${salStem(sal)}/0x${sectionByte.toString(16).toUpperCase().padStart(2, "0")}`;
}

/** `HD/ROOM/PALACE/0X61.PNG` (the extension follows the picture's type). */
export function hdRoomPath(sal: string, sectionByte: number, ext = "PNG"): string {
  const e = ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
  return keyOf(`${HD_DIR}ROOM/${salStem(sal)}/0x${sectionByte.toString(16).padStart(2, "0")}.${e}`);
}

export function parseHdRoomPath(path: string): HdRoomRef | null {
  const k = keyOf(path);
  const m = /^HD\/ROOM\/([A-Z0-9_]+)\/0X([0-9A-F]{1,2})\.[A-Z]+$/.exec(k);
  if (!m || !HD_EXT.test(k)) return null;
  return { sal: m[1], sectionByte: parseInt(m[2], 16) };
}

/** The MIME type for a picture path (for Blob → image decoding). */
export function hdMime(path: string): string {
  const k = keyOf(path);
  return k.endsWith(".PNG") ? "image/png" : k.endsWith(".WEBP") ? "image/webp" : "image/jpeg";
}

/** The empty room, as the game shows it, at 6-bit DAC levels. */
export interface Plate {
  id: string;
  /** r,g,b per room pixel (0–63). */
  rgb6: Uint8Array;
  /** 1 where the empty room's colour is known (drawn, and in the palette). */
  valid: Uint8Array;
  /** Room pixel indices used for the quick per-frame check. */
  samples: Int32Array;
}

const to6 = (v: number) => Math.max(0, Math.min(63, Math.round((v * 63) / 255)));

/**
 * Build the plate for a room: its section drawn with its furniture sheet (and
 * backdrop), coloured with the palette the game has loaded in that room.
 */
export function buildPlate(
  id: string,
  section: SalSection,
  sprites: (Sprite | null)[] | null,
  palette: Map<number, RGB>,
  backdrop?: Sprite | null,
): Plate {
  const r = renderRoomIndexed(section, sprites, undefined, backdrop);
  const n = ROOM_W * ROOM_H;
  const rgb6 = new Uint8Array(n * 3);
  const valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    if (!r.drawn[i]) continue;
    const c = palette.get(r.index[i]);
    if (!c) continue;
    valid[i] = 1;
    rgb6[i * 3] = to6(c[0]);
    rgb6[i * 3 + 1] = to6(c[1]);
    rgb6[i * 3 + 2] = to6(c[2]);
  }
  const s: number[] = [];
  for (let y = 2; y < ROOM_H; y += 5)
    for (let x = 3; x < ROOM_W; x += 7) if (valid[y * ROOM_W + x]) s.push(y * ROOM_W + x);
  return { id, rgb6, valid, samples: Int32Array.from(s) };
}

export interface FrameMatch {
  /** Share of sample points that agree (0–1). */
  score: number;
  /** Brightness of the frame relative to the room (1 = fully shown, <1 = fading). */
  gain: number;
}

/** Gains this close to 1 count as "not fading": colours must then match exactly. */
const FULL = 0.97;
/** Share of exactly matching samples that rules out a fade. */
const EXACT_ENOUGH = 0.5;
const ratioBuf: number[] = [];

/**
 * How well a 320×200 frame (RGB or RGBA, `stride` 3 or 4) shows this room.
 * A score of about 0.8 or more means it's the room (characters, the cursor and
 * open menus cover the rest).
 *
 * The room shown as-is must match exactly. Only when it doesn't is the frame
 * tried as a fade: its brightness relative to the room is the median ratio
 * over the sample points (a median, so a bright character or menu doesn't
 * skew it), and colours may then be one DAC level off.
 */
export function matchFrame(frame: Uint8Array, stride: number, width: number, height: number, plate: Plate): FrameMatch {
  if (width !== ROOM_W || height < ROOM_H || plate.samples.length === 0) return { score: 0, gain: 0 };
  const { samples, rgb6 } = plate;
  const n = samples.length;
  let exact = 0;
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const o = i * stride;
    const p = i * 3;
    if (frame[o] >> 2 === rgb6[p] && frame[o + 1] >> 2 === rgb6[p + 1] && frame[o + 2] >> 2 === rgb6[p + 2]) exact++;
  }
  if (exact >= n * EXACT_ENOUGH) return { score: exact / n, gain: 1 };

  ratioBuf.length = 0;
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const p = i * 3;
    const ps = rgb6[p] + rgb6[p + 1] + rgb6[p + 2];
    if (ps < 12) continue; // too dark to say
    const o = i * stride;
    ratioBuf.push(((frame[o] >> 2) + (frame[o + 1] >> 2) + (frame[o + 2] >> 2)) / ps);
  }
  if (ratioBuf.length < n / 4) return { score: exact / n, gain: 1 };
  ratioBuf.sort((a, b) => a - b);
  const gain = ratioBuf[ratioBuf.length >> 1];
  if (gain < 0.08 || (gain > FULL && gain < 1 / FULL)) return { score: exact / n, gain: gain < 0.08 ? gain : 1 };
  let ok = 0;
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const o = i * stride;
    const p = i * 3;
    if (
      Math.abs((frame[o] >> 2) - Math.round(rgb6[p] * gain)) <= 1 &&
      Math.abs((frame[o + 1] >> 2) - Math.round(rgb6[p + 1] * gain)) <= 1 &&
      Math.abs((frame[o + 2] >> 2) - Math.round(rgb6[p + 2] * gain)) <= 1
    )
      ok++;
  }
  return { score: ok / n, gain };
}

/**
 * Where the game draws something over the empty room: 255 = show the game's own
 * pixel, 0 = show the HD picture. Rows below the room (the menu panel) are
 * always 255. Gaps of up to two pixels inside a character are closed, so the
 * picture never peeks through it, and its outline stays exact.
 */
export function buildMask(frame: Uint8Array, stride: number, plate: Plate, gain: number, out: Uint8Array = new Uint8Array(ROOM_W * SCREEN_H)): Uint8Array {
  const n = ROOM_W * ROOM_H;
  const fg = scratch(n, 0);
  const { rgb6, valid } = plate;
  if (gain === 1) {
    for (let i = 0, o = 0, p = 0; i < n; i++, o += stride, p += 3)
      fg[i] = valid[i] && frame[o] >> 2 === rgb6[p] && frame[o + 1] >> 2 === rgb6[p + 1] && frame[o + 2] >> 2 === rgb6[p + 2] ? 0 : 1;
  } else {
    for (let i = 0, o = 0, p = 0; i < n; i++, o += stride, p += 3)
      fg[i] =
        valid[i] &&
        Math.abs((frame[o] >> 2) - Math.round(rgb6[p] * gain)) <= 1 &&
        Math.abs((frame[o + 1] >> 2) - Math.round(rgb6[p + 1] * gain)) <= 1 &&
        Math.abs((frame[o + 2] >> 2) - Math.round(rgb6[p + 2] * gain)) <= 1
          ? 0
          : 1;
  }
  // Close small gaps (a 3×3 dilation, then a 3×3 erosion): a character's
  // pixels that happen to match the room behind them stay the game's, but the
  // outline doesn't grow, so no ring of old room colour shows around it.
  // Outside the room counts as foreground, so the edges don't erode.
  const d = scratch(n, 1);
  const t = scratch(n, 2);
  pass3(fg, t, 1, 0); // rows: max
  pass3(t, d, ROOM_W, 0); // columns: max
  pass3(d, t, 1, 1); // rows: min
  pass3(t, fg, ROOM_W, 1); // columns: min
  for (let i = 0; i < n; i++) out[i] = fg[i] ? 255 : 0;
  out.fill(255, n);
  return out;
}

/**
 * One 3-wide pass along rows (step 1) or columns (step ROOM_W): max (dilate)
 * when `erode` is 0, min (erode) when 1. Off-room neighbours count as 1.
 */
function pass3(src: Uint8Array, dst: Uint8Array, step: number, erode: number) {
  const W = ROOM_W;
  const n = W * ROOM_H;
  if (step === 1) {
    for (let r = 0; r < n; r += W) {
      const last = r + W - 1;
      if (erode) {
        dst[r] = src[r] & src[r + 1];
        for (let i = r + 1; i < last; i++) dst[i] = src[i - 1] & src[i] & src[i + 1];
        dst[last] = src[last - 1] & src[last];
      } else {
        dst[r] = src[r] | src[r + 1];
        for (let i = r + 1; i < last; i++) dst[i] = src[i - 1] | src[i] | src[i + 1];
        dst[last] = src[last - 1] | src[last];
      }
    }
  } else {
    const end = n - W;
    if (erode) {
      for (let i = 0; i < W; i++) dst[i] = src[i] & src[i + W];
      for (let i = W; i < end; i++) dst[i] = src[i - W] & src[i] & src[i + W];
      for (let i = end; i < n; i++) dst[i] = src[i - W] & src[i];
    } else {
      for (let i = 0; i < W; i++) dst[i] = src[i] | src[i + W];
      for (let i = W; i < end; i++) dst[i] = src[i - W] | src[i] | src[i + W];
      for (let i = end; i < n; i++) dst[i] = src[i - W] | src[i];
    }
  }
}

const scratchBufs: Uint8Array[] = [];
function scratch(n: number, k: number): Uint8Array {
  if (!scratchBufs[k] || scratchBufs[k].length !== n) scratchBufs[k] = new Uint8Array(n);
  return scratchBufs[k];
}

/** Pick the room a frame shows, trying `last` first (frames rarely change room). */
export function findRoom(
  frame: Uint8Array,
  stride: number,
  width: number,
  height: number,
  plates: Plate[],
  last: Plate | null,
  threshold = 0.8,
): { plate: Plate; match: FrameMatch } | null {
  if (last) {
    const m = matchFrame(frame, stride, width, height, last);
    if (m.score >= threshold) return { plate: last, match: m };
  }
  let best: { plate: Plate; match: FrameMatch } | null = null;
  for (const p of plates) {
    if (p === last) continue;
    const m = matchFrame(frame, stride, width, height, p);
    if (m.score >= threshold && (!best || m.score > best.match.score)) best = { plate: p, match: m };
  }
  return best;
}
