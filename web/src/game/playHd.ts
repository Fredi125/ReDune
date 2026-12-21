/**
 * HD pictures in the Play tab (the rebuilt game).
 *
 * The Game tab has to recognise the room in each frame the original game
 * draws (hdOverlay.ts); the Play tab draws the room itself, so it knows
 * which one it is, where every character stands and which light the sky
 * gives, and uses the same profile files:
 *
 * - indoor rooms `HD/ROOM/<SAL>/0X<NN>.PNG`, with their character spots
 *   (`.JSON`, hdChars.ts) and the characters' pictures `HD/CHAR/0X<look>.PNG`;
 * - views lit by the sky `HD/VIEW/<BACKDROP>@<LL>.PNG` (a location from
 *   outside, and in the rebuilt game also the desert: DN20–38, VG01–10, SUN)
 *   and the palace balcony, recoloured to the hour with the Game tab's
 *   colour transfer (hdSky.ts, on the CPU here: once per light).
 *
 * The picture is drawn at its own size (at most MAX_W wide) over the
 * 320×152 room; the figures go on top: the game's own pixels scaled up
 * (sharp), or their HD pictures, at their spots, hidden by the furniture
 * in front and below the spot's cut, as the Game tab's shader does.
 */
import type { RGB, SpriteFile } from "../codecs/sprite";
import type { Scene, SceneFigure } from "../engine/scene";
import { OWNER_NONE, OWNER_ROOM } from "../engine/scene";
import { keyOf } from "./files";
import { hdMime, hdRoomId, hdViewId, parseHdPath, pictureLight, REF_SKY, ROOM_H, ROOM_W, type HdRef } from "./hdOverlay";
import {
  coveredAt,
  lookOutline,
  lookSprites,
  NO_PLACE,
  parseCharPath,
  parseSpots,
  parseSpotsPath,
  placeBox,
  slotCovers,
  spotKey,
  type Outline,
  type SpotPlace,
  type Spots,
} from "./hdChars";
import { buildCharAtlas, type CharAtlas } from "./hdRooms";
import { applyColourMap, fitVehiclePicture, parseVehiclePath, vehicleArtOf, vehicleColourMap, vehicleInfo, vehicleOutline, VEHICLES } from "./hdVehicles";
import { bandTransfer, colourTransfer, packPalette, pickKey, refStats, tintPicture, type RefStats } from "./hdSky";

type HdFile = { path: string; blob: Blob };
const N = ROOM_W * ROOM_H;

/**
 * A new place's own pictures (rebuilt game only): `HD/PLACE/<FOLDER>/ROOM<n>.PNG`,
 * room n of the layout it's “like”; a sky-lit room (its view from outside)
 * says the light it's painted for, `ROOM1@09.PNG`; spots `ROOM<n>.JSON`.
 * Rooms without one show the picture of the location it's like.
 */
export const placeId = (folder: string, room: number) => `place/${folder.toUpperCase()}/${room}`;
export function placePicturePath(folder: string, room: number, ext = "PNG", sky: number | null = null): string {
  const tag = sky === null ? "" : `@${sky.toString(16).toUpperCase().padStart(2, "0")}`;
  return `HD/PLACE/${folder.toUpperCase()}/ROOM${room}${tag}.${ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG")}`;
}
export const placeSpotsPath = (folder: string, room: number) => `HD/PLACE/${folder.toUpperCase()}/ROOM${room}.JSON`;
export function parsePlacePath(path: string): { folder: string; room: number; sky: number | null; spots: boolean } | null {
  const m = /^HD\/PLACE\/([A-Z0-9_]+)\/ROOM(\d{1,2})(?:@([0-9A-F]{1,2}))?\.(PNG|JPE?G|WEBP|JSON)$/.exec(keyOf(path).replace(/^\/+/, ""));
  if (!m) return null;
  const spots = m[4] === "JSON";
  if (spots && m[3] !== undefined) return null;
  return { folder: m[1], room: +m[2], sky: m[3] === undefined ? null : parseInt(m[3], 16), spots };
}
/** The widest the Play tab draws a picture (the canvas is shown 960 px wide: 2× for sharp screens). */
export const MAX_W = 1920;

/** A profile's HD files, by what they replace. */
export interface PlayHdIndex {
  pictures: Map<string, { ref: HdRef; file: HdFile }[]>;
  spots: Map<string, HdFile>;
  /** The characters' pictures by look, and the vehicles' by their key (hdVehicles.ts). */
  chars: Map<number, HdFile>;
  /** Changes whenever the files do. */
  key: string;
}

export function indexPlayHd(files: readonly HdFile[]): PlayHdIndex {
  const pictures: PlayHdIndex["pictures"] = new Map();
  const spots = new Map<string, HdFile>();
  const chars = new Map<number, HdFile>();
  const key: string[] = [];
  for (const f of files) {
    const k = keyOf(f.path);
    if (!k.startsWith("HD/")) continue;
    const veh = parseVehiclePath(k);
    if (veh) {
      const vk = vehicleInfo(veh).key;
      if (!chars.has(vk)) chars.set(vk, f);
      key.push(`${k}:${f.blob.size}`);
      continue;
    }
    const pl = parsePlacePath(k);
    const sid = pl ? (pl.spots ? placeId(pl.folder, pl.room) : null) : parseSpotsPath(k);
    const look = sid || pl ? null : parseCharPath(k);
    const ref: HdRef | null = pl ? (pl.spots ? null : { id: placeId(pl.folder, pl.room), sky: pl.sky }) : sid || look !== null ? null : parseHdPath(k);
    if (sid) spots.set(sid, f);
    else if (look !== null) chars.set(look, f);
    else if (ref) {
      const g = pictures.get(ref.id);
      if (g) g.push({ ref, file: f });
      else pictures.set(ref.id, [{ ref, file: f }]);
    } else continue;
    key.push(`${k}:${f.blob.size}`);
  }
  return { pictures, spots, chars, key: key.sort().join("|") };
}

/** Which picture a scene shows: a room's (by its section byte) or a view's (by its backdrop). */
export function hdTargetOf(scene: Scene): { id: string; skyLit: boolean } | null {
  if (!scene.salFile || !scene.sheet) return scene.backdrop ? { id: hdViewId(scene.backdrop), skyLit: true } : null;
  if (scene.sectionByte === null) return null;
  return { id: hdRoomId(scene.salFile, scene.sectionByte), skyLit: scene.skyLit };
}

/**
 * The picture file(s) for a scene, if the profile has any: in a new place
 * (`folder`, its HD/PLACE folder) its own picture of the room first, else the
 * one of the room it borrows.
 */
export function hdPicturesFor(index: PlayHdIndex, scene: Scene, folder: string | null = null): { id: string; skyLit: boolean; group: { ref: HdRef; file: HdFile }[] } | null {
  const t = hdTargetOf(scene);
  if (!t) return null;
  if (folder && scene.roomNo !== null) {
    const own = placeId(folder, scene.roomNo);
    const g = index.pictures.get(own);
    if (g?.length) return { id: own, skyLit: t.skyLit, group: g };
  }
  const group = index.pictures.get(t.id);
  return group?.length ? { ...t, group } : null;
}

/** Palette indices the empty room uses, and how often. */
export function roomHistogram(scene: Scene): Uint32Array {
  const h = new Uint32Array(256);
  for (let i = 0; i < N; i++) if (scene.roomDrawn[i]) h[scene.room[i]]++;
  return h;
}

/** The empty room under a palette (6-bit packed, packPalette), RGBA 320×152 at the game's levels (alpha 0 = unknown). */
export function roomImage(scene: Scene, pal: Int32Array): Uint8Array {
  const out = new Uint8Array(N * 4);
  const ex = (v: number) => (v << 2) | (v >> 4);
  for (let i = 0; i < N; i++) {
    const c = scene.roomDrawn[i] ? pal[scene.room[i]] : -1;
    if (c < 0) continue;
    out[i * 4] = ex(c >> 12);
    out[i * 4 + 1] = ex((c >> 6) & 63);
    out[i * 4 + 2] = ex(c & 63);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** Do two palettes show the room the same? */
function samePalette(a: Int32Array, b: Int32Array, hist: Uint32Array): boolean {
  for (let i = 0; i < 256; i++) if (hist[i] && a[i] !== b[i]) return false;
  return true;
}

/**
 * Which of a sky-lit room's pictures to show now, and whether it needs
 * recolouring: the one painted for the light closest to the room's colours now.
 */
export function chooseLight(scene: Scene, lights: readonly number[]): { light: number; pal: Int32Array; now: Int32Array; same: boolean } | null {
  if (!lights.length) return null;
  const now = packPalette(scene.palette);
  const hist = roomHistogram(scene);
  const keys = lights.map((light) => ({ light, pal: scene.paletteAt ? packPalette(scene.paletteAt(light)) : now }));
  const k = pickKey(keys, now, hist);
  return { light: k.light, pal: k.pal, now, same: k.light === scene.sky || samePalette(k.pal, now, hist) };
}

/** A figure as the Play tab draws it over an HD picture. */
export interface PlacedFigure {
  fig: SceneFigure;
  /** Where it goes (room pixels, fractions allowed). */
  dst: { x: number; y: number; w: number; h: number };
  /** Hidden at room row ≥ cut + tilt·q (q = 0 at the box's left edge, 1 at its right; no cut: Infinity). */
  cut: number;
  tilt: number;
  /** It has an HD picture. */
  pic: boolean;
}

export function placeFigures(scene: Scene, spots: Spots, pics: ReadonlySet<number> | null): PlacedFigure[] {
  return scene.figures.map((fig) => {
    const p: SpotPlace = fig.slot ? spots[spotKey(fig.slot)] ?? NO_PLACE : NO_PLACE;
    return { fig, dst: placeBox(fig.box, p), cut: p.cut ?? Infinity, tilt: p.cut === undefined ? 0 : p.tilt ?? 0, pic: !!pics?.has(fig.look) };
  });
}

/** Is room point (x, y) of a placed figure's box below its cut? */
const belowCutAt = (f: PlacedFigure, x: number, y: number) => y >= f.cut + (f.tilt * (x - f.dst.x)) / Math.max(1e-6, f.dst.w);

/**
 * Who's where in the HD picture (for clicks and hover): the figures at
 * their spots, room elsewhere. `cover` = slotCovers of the scene (for
 * figures drawn from their HD pictures).
 */
export function hdOwnerMap(scene: Scene, placed: readonly PlacedFigure[], cover: Uint8Array | null): Int16Array {
  const out = new Int16Array(N);
  for (let i = 0; i < N; i++) out[i] = scene.roomDrawn[i] ? OWNER_ROOM : OWNER_NONE;
  for (const f of placed) {
    const { fig, dst } = f;
    const src = fig.box;
    const full = f.pic ? new Set(fig.pix) : null;
    for (let y = Math.max(0, Math.floor(dst.y)); y < Math.min(ROOM_H, Math.ceil(dst.y + dst.h)); y++)
      for (let x = Math.max(0, Math.floor(dst.x)); x < Math.min(ROOM_W, Math.ceil(dst.x + dst.w)); x++) {
        if (belowCutAt(f, x + 0.5, y + 0.5)) continue;
        const sx = Math.floor(src.x + ((x + 0.5 - dst.x) / dst.w) * src.w);
        const sy = Math.floor(src.y + ((y + 0.5 - dst.y) / dst.h) * src.h);
        if (sx < 0 || sy < 0 || sx >= ROOM_W || sy >= ROOM_H) continue;
        const si = sy * ROOM_W + sx;
        if (full) {
          if (!full.has(si)) continue;
          if (cover && fig.slot && coveredAt(cover, fig.slot.index, si)) continue;
        } else if (scene.owner[si] !== fig.owner) continue;
        out[y * ROOM_W + x] = fig.owner;
      }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Drawing (browser only).

type Canvas2D = HTMLCanvasElement | OffscreenCanvas;
type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function makeCanvas(w: number, h: number): Canvas2D {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
const ctxOf = (c: Canvas2D) => c.getContext("2d") as Ctx2D;

export interface HdFrame {
  canvas: Canvas2D;
  width: number;
  height: number;
  /** Who's where, 320×152 (hdOwnerMap). */
  owner: Int16Array;
  /** The picture used, and whether it was recoloured to the hour (and from which light). */
  path: string;
  tinted: number | null;
  /** Figures drawn from their HD pictures. */
  hdFigures: number;
}

/**
 * Draws a scene with the profile's HD pictures. Decoded pictures, recoloured
 * ones (per light) and the characters' atlas are kept between calls.
 */
export class PlayHd {
  private bitmaps = new Map<string, Promise<ImageBitmap | null>>();
  private tinted = new Map<string, Canvas2D>();
  private stats = new Map<string, RefStats>();
  private spotsCache = new Map<string, Promise<Spots>>();
  private atlas: Promise<CharAtlas | null> | null = null;
  private covers = new WeakMap<Scene, Uint8Array>();
  readonly problems: { path: string; reason: string }[] = [];

  constructor(
    readonly index: PlayHdIndex,
    private pers: SpriteFile | null,
    /** The vehicles' sheets (ORNY.HSQ, MOIS.HSQ), for fitting their pictures. */
    private vehicleSheets: ReadonlyMap<string, SpriteFile | null> = new Map(),
  ) {}

  /** Is there a picture for this scene (`folder`: a new place's own pictures)? */
  has(scene: Scene, folder: string | null = null): boolean {
    return !!hdPicturesFor(this.index, scene, folder);
  }

  private bitmap(f: HdFile): Promise<ImageBitmap | null> {
    let p = this.bitmaps.get(f.path);
    if (!p) {
      p = createImageBitmap(new Blob([f.blob], { type: hdMime(f.path) })).catch((e) => {
        this.problems.push({ path: f.path, reason: `couldn't be read (${e instanceof Error ? e.message : e})` });
        return null;
      });
      this.bitmaps.set(f.path, p);
    }
    return p;
  }

  private spots(id: string): Promise<Spots> {
    const f = this.index.spots.get(id);
    if (!f) return Promise.resolve({});
    let p = this.spotsCache.get(id);
    if (!p) {
      p = f.blob.text().then(parseSpots, () => ({}));
      this.spotsCache.set(id, p);
    }
    return p;
  }

  private charAtlas(): Promise<CharAtlas | null> {
    if (!this.index.chars.size) return Promise.resolve(null);
    if (!this.atlas) {
      const outlines = new Map<number, Outline>();
      const fits = new Map<number, typeof fitVehiclePicture>();
      for (const look of this.index.chars.keys()) {
        const v = VEHICLES.find((x) => x.key === look);
        if (v) {
          const sheet = this.vehicleSheets.get(v.sheet);
          const art = sheet ? vehicleArtOf(v.kind, sheet) : null;
          if (art) {
            outlines.set(look, vehicleOutline(art));
            fits.set(look, fitVehiclePicture);
          }
          continue;
        }
        const o = this.pers ? lookOutline(lookSprites(this.pers, look)) : null;
        if (o) outlines.set(look, o);
      }
      this.atlas = buildCharAtlas(this.index.chars, outlines, this.problems, fits).catch(() => null);
    }
    return this.atlas;
  }

  private coverOf(scene: Scene): Uint8Array | null {
    if (!scene.cmdOwner || !scene.slots.length) return null;
    let c = this.covers.get(scene);
    if (!c) {
      c = slotCovers(scene.cmdOwner, scene.slots);
      this.covers.set(scene, c);
    }
    return c;
  }

  /**
   * The scene with its HD picture, or null (no picture: show the original).
   * `under` draws over the picture before the figures (the botanists' camp).
   */
  async compose(scene: Scene, folder: string | null = null, under?: (ctx: Ctx2D, width: number, height: number) => void): Promise<HdFrame | null> {
    const found = hdPicturesFor(this.index, scene, folder);
    if (!found) return null;
    let pick = found.group.find((g) => g.ref.sky === null) ?? found.group[0];
    let tintFrom: number | null = null;
    let lit: ReturnType<typeof chooseLight> = null;
    if (found.skyLit) {
      const byLight = new Map<number, (typeof found.group)[number]>();
      for (const g of found.group) {
        const l = g.ref.sky ?? pictureLight(g.ref) ?? REF_SKY;
        if (!byLight.has(l)) byLight.set(l, g);
      }
      lit = scene.paletteAt ? chooseLight(scene, [...byLight.keys()]) : null;
      if (lit) {
        pick = byLight.get(lit.light)!;
        if (!lit.same) tintFrom = lit.light;
      }
    }
    const bmp = await this.bitmap(pick.file);
    if (!bmp) return null;
    const width = Math.min(MAX_W, bmp.width);
    const height = Math.round((width * ROOM_H) / ROOM_W);
    const out = makeCanvas(width, height);
    const ctx = ctxOf(out);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    if (tintFrom !== null && lit) {
      ctx.drawImage(await this.tint(scene, found.id, pick.file.path, bmp, width, height, lit), 0, 0);
    } else ctx.drawImage(bmp, 0, 0, width, height);
    under?.(ctx, width, height);

    // The figures. Views have no character slots of their own; the balcony and the garden do.
    const spots = found.id.startsWith("view/") ? {} : await this.spots(found.id);
    const { placed, cover, hdFigures } = await this.drawFigures(scene, ctx, width, spots);
    return { canvas: out, width, height, owner: hdOwnerMap(scene, placed, cover), path: pick.file.path, tinted: tintFrom, hdFigures };
  }

  /**
   * The scene's figures drawn onto a canvas `width` wide in the room's shape
   * (320×152 scaled evenly): from their HD pictures where the profile has
   * them, else the game's pixels scaled up sharp, at their spots.
   */
  async drawFigures(scene: Scene, ctx: Ctx2D, width: number, spots: Spots = {}): Promise<{ placed: PlacedFigure[]; cover: Uint8Array | null; hdFigures: number }> {
    const atlas = scene.figures.length ? await this.charAtlas() : null;
    const pics = atlas ? new Set(atlas.rects.keys()) : null;
    const placed = placeFigures(scene, spots, pics);
    const cover = placed.some((f) => f.pic) ? this.coverOf(scene) : null;
    const s = width / ROOM_W;
    let hdFigures = 0;
    for (const f of placed) {
      const layer = f.pic && atlas ? this.figurePicture(f, atlas, cover, s, f.fig.vehicle ? vehicleMap(scene, f.fig) : null) : this.figurePixels(scene, f, s);
      if (!layer) continue;
      if (f.pic) hdFigures++;
      ctx.drawImage(layer.canvas as CanvasImageSource, layer.x, layer.y);
    }
    return { placed, cover, hdFigures };
  }

  /** A sky-lit picture recoloured from the light it was painted for to the scene's (kept per light). */
  private async tint(scene: Scene, id: string, path: string, bmp: ImageBitmap, w: number, h: number, lit: NonNullable<ReturnType<typeof chooseLight>>): Promise<Canvas2D> {
    const key = `${path}|${w}|${scene.sky}|${hashPal(lit.now)}`;
    const hit = this.tinted.get(key);
    if (hit) return hit;
    const ref = roomImage(scene, lit.pal);
    let coeffs: Float32Array;
    if (id.startsWith("place/")) {
      // A new place's own picture isn't painted over the borrowed view pixel
      // for pixel: recoloured by height only, so the original's shapes don't show through.
      coeffs = bandTransfer(ref, roomImage(scene, lit.now));
    } else {
      const statsKey = `${id}|${path}|${lit.light}`;
      let st = this.stats.get(statsKey);
      if (!st) {
        st = refStats(ref);
        this.stats.set(statsKey, st);
      }
      coeffs = colourTransfer(st, ref, roomImage(scene, lit.now));
    }
    const c = makeCanvas(w, h);
    const cx = ctxOf(c);
    cx.imageSmoothingEnabled = true;
    cx.imageSmoothingQuality = "high";
    cx.drawImage(bmp, 0, 0, w, h);
    const img = cx.getImageData(0, 0, w, h);
    tintPicture(img.data, w, h, coeffs, img.data);
    cx.putImageData(img, 0, 0);
    if (this.tinted.size >= 6) this.tinted.delete(this.tinted.keys().next().value!);
    this.tinted.set(key, c);
    return c;
  }

  /** A figure from the game's own pixels, scaled up sharp, at its spot. */
  private figurePixels(scene: Scene, f: PlacedFigure, s: number) {
    const src = f.fig.box;
    if (src.w <= 0 || src.h <= 0) return null;
    const img = new ImageData(src.w, src.h);
    let any = false;
    for (let y = 0; y < src.h; y++)
      for (let x = 0; x < src.w; x++) {
        const rx = src.x + x;
        const ry = src.y + y;
        if (rx < 0 || ry < 0 || rx >= ROOM_W || ry >= ROOM_H) continue;
        const i = ry * ROOM_W + rx;
        if (scene.owner[i] !== f.fig.owner) continue;
        const c: RGB = scene.palette.get(scene.index[i]) ?? [0, 0, 0];
        const o = (y * src.w + x) * 4;
        img.data[o] = c[0];
        img.data[o + 1] = c[1];
        img.data[o + 2] = c[2];
        img.data[o + 3] = 255;
        any = true;
      }
    if (!any) return null;
    const small = makeCanvas(src.w, src.h);
    ctxOf(small).putImageData(img, 0, 0);
    return this.layer(f, s, (cx, w, h) => {
      cx.imageSmoothingEnabled = false;
      cx.drawImage(small as CanvasImageSource, 0, 0, w, h);
    });
  }

  /** A figure's HD picture over its whole box, hidden by the furniture in front where the game's figure was. */
  private figurePicture(f: PlacedFigure, atlas: CharAtlas, cover: Uint8Array | null, s: number, tint: Float32Array | null = null) {
    const r = atlas.rects.get(f.fig.look);
    if (!r) return null;
    const src = f.fig.box;
    const im = atlas.image as CanvasImageSource;
    return this.layer(f, s, (cx, w, h) => {
      cx.imageSmoothingEnabled = true;
      cx.imageSmoothingQuality = "high";
      cx.save();
      cx.translate(f.fig.mirror ? w : 0, f.fig.flipY ? h : 0);
      cx.scale(f.fig.mirror ? -1 : 1, f.fig.flipY ? -1 : 1);
      cx.drawImage(im, r.x * atlas.width, r.y * atlas.height, r.w * atlas.width, r.h * atlas.height, 0, 0, w, h);
      cx.restore();
      if (tint) {
        // painted in daylight: the colours of the hour (a vehicle)
        const img = cx.getImageData(0, 0, w, h);
        applyColourMap(img.data, tint);
        cx.putImageData(img, 0, 0);
      }
      if (!cover || !f.fig.slot) return;
      // What the furniture leaves visible, in the figure's own box, scaled smoothly.
      const k = f.fig.slot.index;
      const m = new ImageData(src.w, src.h);
      let hidden = false;
      for (let y = 0; y < src.h; y++)
        for (let x = 0; x < src.w; x++) {
          const rx = src.x + x;
          const ry = src.y + y;
          const inside = rx >= 0 && ry >= 0 && rx < ROOM_W && ry < ROOM_H;
          const cov = inside && coveredAt(cover, k, ry * ROOM_W + rx);
          if (cov) hidden = true;
          m.data[(y * src.w + x) * 4 + 3] = cov ? 0 : 255;
        }
      if (!hidden) return;
      const mc = makeCanvas(src.w, src.h);
      ctxOf(mc).putImageData(m, 0, 0);
      cx.globalCompositeOperation = "destination-in";
      cx.drawImage(mc as CanvasImageSource, 0, 0, w, h);
      cx.globalCompositeOperation = "source-over";
    });
  }

  /** A figure's own canvas at its spot (output pixels), cut below its line. */
  private layer(f: PlacedFigure, s: number, draw: (cx: Ctx2D, w: number, h: number) => void) {
    const x = Math.round(f.dst.x * s);
    const y = Math.round(f.dst.y * s);
    const w = Math.max(1, Math.round((f.dst.x + f.dst.w) * s) - x);
    const h = Math.max(1, Math.round((f.dst.y + f.dst.h) * s) - y);
    const c = makeCanvas(w, h);
    const cx = ctxOf(c);
    draw(cx, w, h);
    if (Number.isFinite(f.cut)) {
      // Below the cut line: cut + tilt·q, q = 0 at the left edge, 1 at the right.
      const yl = (f.cut - f.dst.y) * s;
      const yr = (f.cut + f.tilt - f.dst.y) * s;
      cx.globalCompositeOperation = "destination-out";
      cx.beginPath();
      cx.moveTo(0, yl);
      cx.lineTo(w, yr);
      cx.lineTo(w, h + 1);
      cx.lineTo(0, h + 1);
      cx.closePath();
      cx.fill();
      cx.globalCompositeOperation = "source-over";
    }
    return { canvas: c, x, y };
  }
}

/** A vehicle's colour map from daylight (its picture's light) to the scene's, on its own colours. */
function vehicleMap(scene: Scene, fig: SceneFigure): Float32Array | null {
  if (!scene.paletteAt) return null;
  const hist = new Uint32Array(256);
  for (const i of fig.pix) hist[scene.index[i]]++;
  return vehicleColourMap(hist, scene.paletteAt(REF_SKY), scene.palette);
}

function hashPal(p: Int32Array): number {
  let h = 2166136261;
  for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 16777619);
  return h >>> 0;
}
