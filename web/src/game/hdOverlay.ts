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
 *   under `HD/` are never copied onto the game's DOS drive. Views from
 *   outside are `view/<backdrop>`, stored as `HD/VIEW/<backdrop>@<sky>.PNG`;
 *   their colours follow the time of day (hdSky.ts).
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
import { sectionSky, type SkyFile } from "../codecs/sky";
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

const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
const skyTag = (sky: number | null | undefined) => (sky === null || sky === undefined ? "" : `@${sky.toString(16).toUpperCase().padStart(2, "0")}`);

/**
 * `HD/ROOM/PALACE/0X61.PNG` (the extension follows the picture's type). Rooms
 * lit by the sky (the palace balcony) say which sky palette the picture was
 * painted for: `HD/ROOM/PALACE/0X4B@09.PNG` (see hdSky.ts).
 */
export function hdRoomPath(sal: string, sectionByte: number, ext = "PNG", sky: number | null = null): string {
  return keyOf(`${HD_DIR}ROOM/${salStem(sal)}/0x${sectionByte.toString(16).padStart(2, "0")}${skyTag(sky)}.${extOf(ext)}`);
}

/** `view/DS1`: a view from outside, named after its backdrop (DS0–4, DP0–3, VIL1–6, DV1–4, DF1–4, DH0–3). */
export function hdViewId(backdrop: string): string {
  return `view/${backdrop.toUpperCase().replace(/\.HSQ$/, "")}`;
}

/** `HD/VIEW/DS1@09.PNG`: the picture of a view from outside, painted for sky palette 9. */
export function hdViewPath(backdrop: string, sky: number, ext = "PNG"): string {
  return keyOf(`${HD_DIR}VIEW/${backdrop.toUpperCase().replace(/\.HSQ$/, "")}${skyTag(sky)}.${extOf(ext)}`);
}

/** Any HD picture path: which room or view it replaces, and the sky palette it was painted for (if it says). */
export interface HdRef {
  id: string;
  sky: number | null;
  room?: HdRoomRef;
  /** The backdrop file stem of a view (DS1). */
  view?: string;
}

export function parseHdPath(path: string): HdRef | null {
  const k = keyOf(path);
  if (!HD_EXT.test(k)) return null;
  const sky = (t: string | undefined) => (t === undefined ? null : parseInt(t, 16));
  let m = /^HD\/ROOM\/([A-Z0-9_]+)\/0X([0-9A-F]{1,2})(?:@([0-9A-F]{1,2}))?\.[A-Z]+$/.exec(k);
  if (m) {
    const room = { sal: m[1], sectionByte: parseInt(m[2], 16) };
    return { id: hdRoomId(room.sal, room.sectionByte), sky: sky(m[3]), room };
  }
  m = /^HD\/VIEW\/([A-Z0-9_]+)(?:@([0-9A-F]{1,2}))?\.[A-Z]+$/.exec(k);
  if (m) return { id: hdViewId(m[1]), sky: sky(m[2]), view: m[1] };
  return null;
}

/** The light sky-lit pictures are painted for when their name doesn't say: daytime (sky palette 9, the same every day). */
export const REF_SKY = 9;

/**
 * Is this picture lit by the sky (a view from outside; the palace balcony,
 * PALACE section byte 0x4B: BALCON.HSQ has no colours of its own; a sietch's
 * garden, SIET 0xDE, drawn over the sky)?
 */
export const isSkyLitRef = (ref: HdRef) => !!ref.view || (!!ref.room && sectionSky(ref.room.sal, ref.room.sectionByte) !== null);

/** The file whose palettes light a sky-lit picture (SKY.HSQ for the garden, else SKYDN.HSQ). */
export const skyFileOfRef = (ref: HdRef): SkyFile => (ref.room && sectionSky(ref.room.sal, ref.room.sectionByte)) || "SKYDN.HSQ";

/** The light a sky-lit picture was painted for (null for an indoor room, which has one picture). */
export const pictureLight = (ref: HdRef): number | null => (isSkyLitRef(ref) ? ref.sky ?? REF_SKY : null);

export function parseHdRoomPath(path: string): HdRoomRef | null {
  return parseHdPath(path)?.room ?? null;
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
  /** The palette index of each room pixel (where valid). */
  index: Uint8Array;
  /** Room pixel indices used for the quick per-frame check. */
  samples: Int32Array;
  /** How many different colours the samples show in the room's own palette. */
  sampleColours: number;
  /** Each sample's 4×4 dissolve phase, `(y & 3) * 4 + (x & 3)` (see transitionMatch). */
  samplePhase: Uint8Array;
  /** Each sample's 40×19-pixel block (8×8 blocks over the room). */
  sampleBlock: Uint8Array;
  /** Which command drew each room pixel (roomRender.ts owner): what stands in front of a character slot. */
  owner: Int16Array;
}

const BLOCK_W = ROOM_W / 8;
const BLOCK_H = ROOM_H / 8;

/** DAC colour 0, which the game clears rooms to, when no sheet sets it. */
const COLOUR_0: RGB = [0, 0, 0];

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
    // Where the room draws nothing the game shows colour 0: it clears the room
    // area before drawing it (clear_game_area @0xC432), so a cave's gaps are
    // part of the empty room too (and get the picture).
    const ix = r.drawn[i] ? r.index[i] : 0;
    const c = palette.get(ix) ?? (ix === 0 ? COLOUR_0 : undefined);
    if (!c) continue;
    valid[i] = 1;
    rgb6[i * 3] = to6(c[0]);
    rgb6[i * 3 + 1] = to6(c[1]);
    rgb6[i * 3 + 2] = to6(c[2]);
  }
  const s: number[] = [];
  for (let y = 2; y < ROOM_H; y += 5)
    for (let x = 3; x < ROOM_W; x += 7) if (valid[y * ROOM_W + x]) s.push(y * ROOM_W + x);
  const index = r.index.slice(0, n);
  const colours = new Set(s.map((i) => (rgb6[i * 3] << 12) | (rgb6[i * 3 + 1] << 6) | rgb6[i * 3 + 2]));
  const samplePhase = Uint8Array.from(s, (i) => (((i / ROOM_W) | 0) & 3) * 4 + ((i % ROOM_W) & 3));
  const sampleBlock = Uint8Array.from(s, (i) => ((((i / ROOM_W) | 0) / BLOCK_H) | 0) * 8 + (((i % ROOM_W) / BLOCK_W) | 0));
  return { id, rgb6, valid, index, samples: Int32Array.from(s), sampleColours: colours.size, samplePhase, sampleBlock, owner: r.owner };
}

export interface FrameMatch {
  /** Share of sample points that agree (0–1). */
  score: number;
  /** Brightness of the frame relative to the room (1 = fully shown, <1 = fading). */
  gain: number;
  /**
   * "exact": the room in its own colours. "mapped": the room's pixels under
   * another palette (a fade between palettes, colour cycling), recognised
   * because every pixel of one palette index shows one colour. "reveal": a
   * screen transition is drawing the room in, or wiping it out (see
   * transitionMatch); only the pixels already drawn get the picture.
   */
  mode: "exact" | "mapped" | "reveal";
  /**
   * "reveal" only: which parts of the room are drawn so far, by dissolve
   * phase (16: a pixel's (y & 3) · 4 + (x & 3)) or by wipe block (64: 40 × 19
   * blocks); 1 = drawn. The figures are looked for on those pixels only
   * (`drawnTest`).
   */
  drawn?: { by: "phase" | "block"; groups: Uint8Array };
}

/** A test for "is room pixel i drawn yet?" in a revealing frame, or undefined for a whole one. */
export function drawnTest(match: FrameMatch): ((i: number) => boolean) | undefined {
  const d = match.drawn;
  if (!d) return undefined;
  const g = d.groups;
  return d.by === "phase"
    ? (i) => g[(((i / ROOM_W) | 0) & 3) * 4 + ((i % ROOM_W) & 3)] === 1
    : (i) => g[((((i / ROOM_W) | 0) / BLOCK_H) | 0) * 8 + (((i % ROOM_W) / BLOCK_W) | 0)] === 1;
}

/** Share of exactly matching samples that rules out a fade. */
const EXACT_ENOUGH = 0.5;
/** A mapped frame must show at least this share of the room's distinct colours (not a near-black screen). */
const MIN_DISTINCT = 0.5;

/** A 6-bit DAC colour packed in 18 bits. */
const px6 = (f: Uint8Array, o: number) => ((f[o] >> 2) << 12) | ((f[o + 1] >> 2) << 6) | (f[o + 2] >> 2);
const lum6 = (c: number) => (c >> 12) + ((c >> 6) & 63) + (c & 63);

// Per-index majority vote (Boyer–Moore), reused between frames.
const voteColour = new Int32Array(256);
const voteCount = new Int32Array(256);

/**
 * How well a 320×200 frame (RGB or RGBA, `stride` 3 or 4) shows this room.
 * A score of about 0.8 or more means it's the room (characters, the cursor and
 * open menus cover the rest).
 *
 * The room in its own colours must match exactly. Otherwise the frame may be
 * the room while the game changes its palette: DN386 fades step every DAC
 * component towards the new palette (`cur += (target − cur) / stepsLeft`,
 * @0x09D1), from black or from the last room's colours, and cycles 0x80–0xBF.
 * Then each palette index still shows one colour everywhere, so the samples
 * are grouped by their index and must agree within each group.
 *
 * A room only partly lit by the sky (the garden: BOTA.HSQ's colours stay, the
 * sky's change with the hour) matches exactly only in part, about 70 % at
 * another hour: then the grouped match is tried too, and the better one kept.
 */
export function matchFrame(frame: Uint8Array, stride: number, width: number, height: number, plate: Plate): FrameMatch {
  const none: FrameMatch = { score: 0, gain: 0, mode: "exact" };
  if (width !== ROOM_W || height < ROOM_H || plate.samples.length === 0) return none;
  const { samples, rgb6, index } = plate;
  const n = samples.length;
  let exact = 0;
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const o = i * stride;
    const p = i * 3;
    if (frame[o] >> 2 === rgb6[p] && frame[o + 1] >> 2 === rgb6[p + 1] && frame[o + 2] >> 2 === rgb6[p + 2]) exact++;
  }
  const exactMatch: FrameMatch = { score: exact / n, gain: 1, mode: "exact" };
  if (exact >= n * ENTER) return exactMatch;

  voteCount.fill(0);
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const ix = index[i];
    const c = px6(frame, i * stride);
    if (voteCount[ix] === 0) {
      voteColour[ix] = c;
      voteCount[ix] = 1;
    } else voteCount[ix] += voteColour[ix] === c ? 1 : -1;
  }
  let agree = 0;
  let lumFrame = 0;
  let lumRoom = 0;
  const shown = new Set<number>();
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const c = px6(frame, i * stride);
    if (voteCount[index[i]] <= 0 || voteColour[index[i]] !== c) continue;
    agree++;
    shown.add(c);
    lumFrame += lum6(c);
    lumRoom += rgb6[i * 3] + rgb6[i * 3 + 1] + rgb6[i * 3 + 2];
  }
  if (shown.size < plate.sampleColours * MIN_DISTINCT) return exactMatch;
  // Mostly exact: the grouped match must do clearly better to be taken (a
  // character covering part of the room is no colour change).
  if (exact >= n * EXACT_ENOUGH && agree <= exact + n * 0.05) return exactMatch;
  let gain = lumRoom ? lumFrame / lumRoom : 1;
  if (Math.abs(gain - 1) < 0.06) gain = 1;
  return { score: agree / n, gain: Math.min(gain, 1.25), mode: "mapped" };
}

/** Per-sample state for transitionMatch: 1 = the room, 2 = the other picture, 0 = neither, 3 = can't tell. */
let tState = new Uint8Array(0);
const groupTot = new Int32Array(64);
const groupRoom = new Int32Array(64);
const groupOther = new Int32Array(64);

/**
 * Is the room part-way through a screen transition? DN386 changes the picture
 * with effects from a table (@0x2484): e.g. a dissolve that copies the new
 * picture in 16 passes, one pixel of every 4×4 square per pass in the order at
 * @0x2EC8, after one that dissolved the old picture to black the same way
 * (@0x2CB1 / @0x2CE8, 3 timer ticks a pass); others wipe or scroll. Until most
 * of the room is drawn the plain match fails, and the original picture would
 * show through, so the HD picture follows the game's pixels as they're drawn.
 *
 * Every sample is either the room, or "the other picture": one fill colour, or
 * what the previous frame showed there (a dissolve over the old room). Grouped
 * by dissolve phase (16 groups) or by block (64, for wipes), each group must be
 * nearly all room or nearly all other, with at most an eighth of the groups
 * mixed (the wipe's edge, a character). A different room that happens to share
 * walls with this one is mixed in every group, so it isn't taken for it.
 */
export function transitionMatch(frame: Uint8Array, stride: number, plate: Plate, prev: Uint8Array | null = null): FrameMatch | null {
  const { samples, rgb6, samplePhase, sampleBlock } = plate;
  const n = samples.length;
  if (!n) return null;
  if (tState.length < n) tState = new Uint8Array(n);
  let room = 0;
  let fill = -1;
  let votes = 0;
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const o = i * stride;
    const c = px6(frame, o);
    if (c === ((rgb6[i * 3] << 12) | (rgb6[i * 3 + 1] << 6) | rgb6[i * 3 + 2])) {
      tState[k] = 1;
      room++;
    } else {
      tState[k] = 0;
      if (votes === 0) {
        fill = c;
        votes = 1;
      } else votes += fill === c ? 1 : -1;
    }
  }
  if (room < n * 0.04 || room > n * 0.97) return null;
  let viaPrev = 0; // "other" only because the previous frame showed it there
  let moved = 0; // room pixels drawn, or wiped out, since the previous frame
  for (let k = 0; k < n; k++) {
    const i = samples[k];
    const own = (rgb6[i * 3] << 12) | (rgb6[i * 3 + 1] << 6) | rgb6[i * 3 + 2];
    if (own === fill) {
      tState[k] = 3; // the room has the fill colour here: no evidence either way
      continue;
    }
    const o = i * stride;
    if (tState[k] === 1) {
      if (prev && px6(prev, o) !== own) moved++;
      continue;
    }
    const c = px6(frame, o);
    if (prev && px6(prev, o) === own) moved++;
    if (c === fill) tState[k] = 2;
    else if (prev && px6(prev, o) === c) {
      tState[k] = 2;
      viaPrev++;
    }
  }
  // Leaning on the previous frame needs the transition to be moving: a still
  // frame of a look-alike room is "unchanged" everywhere.
  if (viaPrev > n * 0.02 && moved < n * 0.01) return null;
  const groupsOk = (groupOf: Uint8Array, groups: number): boolean => {
    groupTot.fill(0, 0, groups);
    groupRoom.fill(0, 0, groups);
    groupOther.fill(0, 0, groups);
    for (let k = 0; k < n; k++) {
      const st = tState[k];
      if (st === 3) continue;
      const g = groupOf[k];
      groupTot[g]++;
      if (st === 1) groupRoom[g]++;
      else if (st === 2) groupOther[g]++;
    }
    let shown = 0;
    let other = 0;
    let mixed = 0;
    for (let g = 0; g < groups; g++) {
      const t = groupTot[g];
      if (t < 4) continue;
      if (groupRoom[g] >= t * 0.85) shown++;
      else if (groupOther[g] >= t * 0.85) other++;
      else mixed++;
    }
    return shown > 0 && other > 0 && mixed <= groups / 8;
  };
  // A wipe needs more of the room drawn first: rooms built on the same walls
  // share their top rows exactly.
  const dissolving = groupsOk(samplePhase, 16);
  if (!dissolving && !(room >= n * 0.1 && groupsOk(sampleBlock, 64))) return null;
  // The last grouping checked is the one taken: its groups that aren't the
  // other picture are drawn (a character there makes a group mixed, not undrawn).
  const groups = new Uint8Array(dissolving ? 16 : 64);
  for (let g = 0; g < groups.length; g++) groups[g] = groupTot[g] > 0 && groupOther[g] <= groupTot[g] * 0.5 ? 1 : 0;
  return { score: room / n, gain: 1, mode: "reveal", drawn: { by: dissolving ? "phase" : "block", groups } };
}

/**
 * DN386's mosaics: each pass fills the room with N×N blocks, a block taking
 * the colour of one pixel of it (at the same offset in every block), from
 * the picture in the back buffer. A stage runs passes for 36 ticks of the
 * game's clock (DS:0xCE7A), the offset moving on each pass through a table:
 * 2×2 @0x2EB2 (table @0x2EA8), 4×4 @0x2EEA (table @0x2EC8, the dissolve's
 * order), 8×8 @0x2F22 (table @0x2F00); file offsets (cs: = file + 0x100),
 * see docs/vga_overlays.md. Effects (`transition` AL):
 * 0x28 = 2×2, 2×2, 2×2, palette, 2×2 and 0x26 = 2×2, 4×4, palette, 4×4, 2×2,
 * Paul's visions while news comes from afar (loc_02B2A, the same room before
 * and after); 0x06 = 2, 4, 8, palette, 8, 4, 2 and 0x2E = 8, 8, 8, 4, 4, 2, 2.
 * `transition` copies the picture to the screen whole when it's done.
 * Offsets as [x, y] in the block.
 */
export const MOSAIC_OFFSETS: Readonly<Record<2 | 4 | 8, readonly (readonly [number, number])[]>> = {
  2: [[0, 0], [1, 1], [1, 0], [0, 1]],
  4: [[1, 1], [0, 3], [3, 2], [2, 0], [0, 1], [2, 3], [0, 0], [1, 2], [3, 0], [1, 3], [2, 1], [3, 3], [2, 2], [1, 0], [3, 1], [0, 2]],
  8: [[3, 3], [0, 5], [5, 4], [4, 2], [0, 3], [4, 5], [0, 2], [3, 4], [5, 2], [3, 5], [4, 3], [5, 5], [4, 4], [3, 2], [5, 3], [2, 4]],
};

/** A mosaic pass: block size and the pixel each block takes (see MOSAIC_OFFSETS). */
export interface Mosaic {
  n: 2 | 4 | 8;
  ox: number;
  oy: number;
}

/**
 * Rows per band of a mosaic frame. The driver draws a pass block row by
 * block row, top to bottom, and a frame can catch it part-way (the rows
 * above with the new offset, the rest with the last one, or the stage
 * before's block size), so each band gets its own: 8 rows hold whole blocks
 * of every size.
 */
export const MOSAIC_BAND = 8;
export const MOSAIC_BANDS = ROOM_H / MOSAIC_BAND;

/** A mosaic frame: per band of MOSAIC_BAND rows the pass shown there, or null (drawn plainly). */
export type MosaicBands = (Mosaic | null)[];

/** The room pixel a mosaic block takes its colour from, for room pixel `i`. */
export const mosaicSource = (i: number, m: Mosaic): number => {
  const x = i % ROOM_W;
  const y = (i - x) / ROOM_W;
  return (y - (y % m.n) + m.oy) * ROOM_W + (x - (x % m.n) + m.ox);
};

/** Pixels the mosaic check looks at: every 5th of every row (x = 2, 7, …: all offsets in a block of 2, 4 or 8). */
const MOS_STEP = 5;
const MOS_PER_ROW = Math.ceil((ROOM_W - 2) / MOS_STEP);
const MOS_PER_BAND = MOS_PER_ROW * MOSAIC_BAND;

/**
 * Is the frame a mosaic of the room as `clean` showed it (the last frame of
 * it drawn plainly: the game mosaics the picture it has, people and all)?
 * Per band of rows, the block size and offset whose mosaic of `clean`
 * agrees best with the frame, where that's clearly better than the frame
 * as it is (a smooth band looks the same mosaicked a little: it stays
 * plain). A frame is a mosaic when a band is and, all bands together, it
 * agrees with `clean` nearly everywhere (the cursor, hidden during the
 * effect, is the rest). Null if not.
 */
export function mosaicMatch(frame: Uint8Array, stride: number, clean: Uint8Array): MosaicBands | null {
  const eq = (i: number, j: number) => frame[i * stride] >> 2 === clean[j * stride] >> 2 && frame[i * stride + 1] >> 2 === clean[j * stride + 1] >> 2 && frame[i * stride + 2] >> 2 === clean[j * stride + 2] >> 2;
  const bands: MosaicBands = new Array(MOSAIC_BANDS).fill(null);
  let any = false;
  let agreeAll = 0;
  for (let b = 0; b < MOSAIC_BANDS; b++) {
    const y0 = b * MOSAIC_BAND;
    let plain = 0;
    let blocky = 0;
    for (let y = y0; y < y0 + MOSAIC_BAND; y++)
      for (let x = 2; x < ROOM_W; x += MOS_STEP) {
        const i = y * ROOM_W + x;
        if (eq(i, i)) plain++;
        // the frame's own 2×2 squares are one colour in a mosaic
        const o = i * stride;
        const q = ((y & ~1) * ROOM_W + (x & ~1)) * stride;
        if (frame[o] === frame[q] && frame[o + 1] === frame[q + 1] && frame[o + 2] === frame[q + 2]) blocky++;
      }
    let best = plain;
    let bestM: Mosaic | null = null;
    if (blocky >= MOS_PER_BAND * 0.85 && plain < MOS_PER_BAND * 0.97)
      for (const size of [2, 4, 8] as const)
        for (const [ox, oy] of MOSAIC_OFFSETS[size]) {
          let agree = 0;
          for (let y = y0; y < y0 + MOSAIC_BAND; y++) {
            const sy = (y & ~(size - 1)) + oy;
            for (let x = 2; x < ROOM_W; x += MOS_STEP) if (eq(y * ROOM_W + x, sy * ROOM_W + (x & ~(size - 1)) + ox)) agree++;
          }
          if (agree > best) {
            best = agree;
            bestM = { n: size, ox, oy };
          }
        }
    if (bestM && best >= MOS_PER_BAND * 0.8 && best >= plain + MOS_PER_BAND * 0.1) {
      bands[b] = bestM;
      any = true;
      agreeAll += best;
    } else agreeAll += plain;
  }
  if (!any || agreeAll < MOS_PER_BAND * MOSAIC_BANDS * 0.9) return null;
  return bands;
}

/**
 * The mask for a mosaic frame (see mosaicMatch): each block shows what the
 * clean frame's mask showed at the pixel the block takes its colour from
 * (the HD picture, or the game's own pixels: people, the panel), so the
 * renderer, sampling the picture at that pixel too, mosaics it like the
 * game. Where the block isn't the clean frame's pixel (the cursor was
 * there) it's the picture's. Plain bands, and the rows under the room, keep
 * the clean frame's mask.
 */
export function mosaicMask(frame: Uint8Array, stride: number, clean: Uint8Array, cleanMask: Uint8Array, bands: MosaicBands, out: Uint8Array): Uint8Array {
  const n = ROOM_W * ROOM_H;
  for (let i = 0; i < n; i++) {
    const m = bands[((i / ROOM_W) | 0) >> 3];
    if (!m) {
      out[i] = cleanMask[i];
      continue;
    }
    const s = mosaicSource(i, m);
    out[i] = px6(frame, i * stride) === px6(clean, s * stride) ? cleanMask[s] : 0;
  }
  out.set(cleanMask.subarray(n, out.length), n);
  return out;
}

/**
 * Where the game draws something over the empty room: 255 = show the game's own
 * pixel, 0 = show the HD picture. Rows below the room (the menu panel) are
 * always 255. Gaps of up to two pixels inside a character are closed, so the
 * picture never peeks through it, and its outline stays exact.
 */
/**
 * `raw`, if given, gets the room pixels that differ from the empty room before
 * small gaps are closed (1 = differs; see hdChars.ts placeCharacters).
 */
export function buildMask(
  frame: Uint8Array,
  stride: number,
  plate: Plate,
  match: FrameMatch,
  out: Uint8Array = new Uint8Array(ROOM_W * SCREEN_H),
  raw?: Uint8Array,
): Uint8Array {
  const n = ROOM_W * ROOM_H;
  const fg = scratch(n, 0);
  const { rgb6, valid, index } = plate;
  if (match.mode === "mapped") {
    // The colour each palette index shows now: the majority over the whole room.
    voteCount.fill(0);
    for (let i = 0, o = 0; i < n; i++, o += stride) {
      if (!valid[i]) continue;
      const ix = index[i];
      const c = px6(frame, o);
      if (voteCount[ix] === 0) {
        voteColour[ix] = c;
        voteCount[ix] = 1;
      } else voteCount[ix] += voteColour[ix] === c ? 1 : -1;
    }
    for (let i = 0, o = 0; i < n; i++, o += stride) fg[i] = valid[i] && voteCount[index[i]] > 0 && voteColour[index[i]] === px6(frame, o) ? 0 : 1;
  } else {
    for (let i = 0, o = 0, p = 0; i < n; i++, o += stride, p += 3)
      fg[i] = valid[i] && frame[o] >> 2 === rgb6[p] && frame[o + 1] >> 2 === rgb6[p + 1] && frame[o + 2] >> 2 === rgb6[p + 2] ? 0 : 1;
  }
  if (raw) raw.set(fg.subarray(0, n));
  if (match.mode === "reveal") {
    // Mid-transition: exactly the pixels drawn so far (closing gaps would
    // fill in a dissolve's not-yet-drawn pixels).
    for (let i = 0; i < n; i++) out[i] = fg[i] ? 255 : 0;
    out.fill(255, n);
    return out;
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

/** Score to recognise a room; the room already on screen keeps it from `KEEP` up (menus, animations). */
export const ENTER = 0.7;
export const KEEP = 0.5;

const rivalCache = new WeakMap<Plate[], Map<Plate, Plate[]>>();

/** A plate drawn as a frame of the game (RGB). */
const plateFrames = new WeakMap<Plate, Uint8Array>();
function frameOf(q: Plate): Uint8Array {
  let f = plateFrames.get(q);
  if (!f) {
    f = new Uint8Array(ROOM_W * SCREEN_H * 3);
    for (let i = 0; i < ROOM_W * ROOM_H; i++) {
      if (!q.valid[i]) continue;
      for (let k = 0; k < 3; k++) {
        const v = q.rgb6[i * 3 + k];
        f[i * 3 + k] = (v << 2) | (v >> 4);
      }
    }
    plateFrames.set(q, f);
  }
  return f;
}
/** Whether two plates could pass for each other, by pair: a set shares most of its plates with the one before (the old station's). */
const pairs = new WeakMap<Plate, WeakMap<Plate, boolean>>();
function alike(a: Plate, b: Plate): boolean {
  let of = pairs.get(a);
  if (!of) pairs.set(a, (of = new WeakMap()));
  let yes = of.get(b);
  if (yes === undefined) {
    yes = matchFrame(frameOf(a), 3, ROOM_W, SCREEN_H, b).score >= KEEP || matchFrame(frameOf(b), 3, ROOM_W, SCREEN_H, a).score >= KEEP;
    of.set(b, yes);
    let back = pairs.get(b);
    if (!back) pairs.set(b, (back = new WeakMap()));
    back.set(a, yes);
  }
  return yes;
}

/**
 * The plates that could pass for this one on the lower KEEP threshold: drawn
 * as a frame, either room scores ≥ KEEP against the other. Worked out once per
 * set of plates (a profile's pictures), and once per pair of them.
 */
export function rivalsOf(plates: Plate[], p: Plate): Plate[] {
  let map = rivalCache.get(plates);
  if (!map) {
    map = new Map(plates.map((q) => [q, []]));
    for (let a = 0; a < plates.length; a++)
      for (let b = a + 1; b < plates.length; b++)
        if (alike(plates[a], plates[b])) {
          map.get(plates[a])!.push(plates[b]);
          map.get(plates[b])!.push(plates[a]);
        }
    rivalCache.set(plates, map);
  }
  return map.get(p) ?? [];
}

/**
 * Pick the room a frame shows, trying `last` first (frames rarely change room).
 * `prev` is the previous frame (same layout), to follow a transition drawn over
 * the old picture.
 */
export function findRoom(
  frame: Uint8Array,
  stride: number,
  width: number,
  height: number,
  plates: Plate[],
  last: Plate | null,
  opts: { prev?: Uint8Array | null; threshold?: number; keep?: number } = {},
): { plate: Plate; match: FrameMatch } | null {
  const { prev = null, threshold = ENTER, keep = KEEP } = opts;
  if (width !== ROOM_W || height < ROOM_H) return null;
  // A screen transition (the room being drawn in, or wiped out) wins over the
  // plain match: its mask must follow the drawn pixels exactly.
  const judge = (p: Plate, min: number): FrameMatch | null => {
    const m = matchFrame(frame, stride, width, height, p);
    const t = m.score < 0.97 ? transitionMatch(frame, stride, p, prev) : null;
    return t ?? (m.score >= min ? m : null);
  };
  if (last) {
    const m = judge(last, keep);
    if (m) {
      // Unless it matches perfectly, the last room could be a look-alike of
      // the one now on screen (two sietch caves share most walls; the
      // communications room's story looks differ in under 3% of the room):
      // those get a say before it stays. Most rooms have none.
      let best = { plate: last, match: m };
      if (m.score < 1)
        for (const q of rivalsOf(plates, last)) {
          const mq = judge(q, threshold);
          if (mq && mq.score > best.match.score) best = { plate: q, match: mq };
        }
      return best;
    }
  }
  let best: { plate: Plate; match: FrameMatch } | null = null;
  for (const p of plates) {
    if (p === last) continue;
    const m = judge(p, threshold);
    if (m && (!best || m.score > best.match.score)) best = { plate: p, match: m };
  }
  return best;
}
