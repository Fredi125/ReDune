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
 *   colour transfer (hdSky.ts, on the CPU here: once per light);
 * - a village's squares `HD/VILLAGE/<TILE><n>.PNG` (else the village's view,
 *   mirrored for the houses) with the people met there `HD/QUEST/<ID>.PNG`
 *   at their spots `HD/VILLAGE/<TILE><n>.JSON` (hdVillage.ts).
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
  fitWidePicture,
  lookOutline,
  lookSprites,
  NO_PLACE,
  parseCharPath,
  parseSpots,
  parseSpotsPath,
  placeBox,
  slotCovers,
  spotKey,
  WIDE,
  wideBox,
  type Outline,
  type Rgba,
  type SpotPlace,
  type Spots,
} from "./hdChars";
import { buildCharAtlas, type CharAtlas } from "./hdRooms";
import { clearWhiteGaps, FLIGHT_SHEET, nearGap, ornyFlight, poseKeys, poseShift } from "./ornyFlight";
import { applyColourMap, fitVehiclePicture, parseVehiclePath, vehicleArtOf, vehicleColourMap, vehicleInfo, vehicleOutline, VEHICLES } from "./hdVehicles";
import { bandTransfer, colourTransfer, packPalette, pickKey, refStats, tintPicture, type RefStats } from "./hdSky";
import { parseQuestCharPath, parseVillagePath } from "./hdVillage";
import { questCharKey, questCharOfKey, villageTileId } from "../engine/villages";

/** `band`: recoloured to the hour by height only (the old station's views: hdStation.ts). */
type HdFile = { path: string; blob: Blob; band?: boolean };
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
    const vil = parseVillagePath(k);
    if (vil) {
      const id = villageTileId(vil.view, vil.tile);
      if (vil.spots) spots.set(id, f);
      else {
        const g = pictures.get(id);
        if (g) g.push({ ref: { id, sky: null }, file: f });
        else pictures.set(id, [{ ref: { id, sky: null }, file: f }]);
      }
      key.push(`${k}:${f.blob.size}`);
      continue;
    }
    const qc = parseQuestCharPath(k);
    if (qc) {
      if (!chars.has(questCharKey(qc))) chars.set(questCharKey(qc), f);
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

/** Which picture a scene shows: a room's (by its section byte), a village square's, or a view's (by its backdrop). */
export function hdTargetOf(scene: Scene): { id: string; skyLit: boolean } | null {
  if (scene.hdId) return { id: scene.hdId, skyLit: true };
  if (!scene.salFile || !scene.sheet) return scene.backdrop ? { id: hdViewId(scene.backdrop), skyLit: true } : null;
  if (scene.sectionByte === null) return null;
  return { id: hdRoomId(scene.salFile, scene.sectionByte), skyLit: scene.skyLit };
}

/**
 * The picture file(s) for a scene, if the profile has any: in a new place
 * (`folder`, its HD/PLACE folder) its own picture of the room first, else the
 * one of the room it borrows.
 */
export function hdPicturesFor(
  index: PlayHdIndex,
  scene: Scene,
  folder: string | null = null,
): { id: string; skyLit: boolean; group: { ref: HdRef; file: HdFile }[]; flip?: boolean } | null {
  const t = hdTargetOf(scene);
  if (!t) return null;
  if (folder && scene.roomNo !== null) {
    const own = placeId(folder, scene.roomNo);
    const g = index.pictures.get(own);
    if (g?.length) return { id: own, skyLit: t.skyLit, group: g };
  }
  const group = index.pictures.get(t.id);
  if (group?.length) return { ...t, group };
  // a village's square without a picture of its own: the village's view's, mirrored like the square
  if (scene.hdId && scene.backdrop) {
    const id = hdViewId(scene.backdrop);
    const g = index.pictures.get(id);
    if (g?.length) return { id, skyLit: true, group: g, flip: !!scene.mirrored };
  }
  return null;
}

/** Will a figure be drawn from an HD picture: its own (a village's person), else its look's (null: the game's pixels). */
export function figurePicKey(fig: SceneFigure, pics: { has(k: number): boolean } | null): number | null {
  if (!pics) return null;
  if (fig.hdLook !== undefined && pics.has(fig.hdLook)) return fig.hdLook;
  return pics.has(fig.look) ? fig.look : null;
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
  /** …its key in the atlas (a village person's own, else the look's). */
  picKey: number;
}

export function placeFigures(scene: Scene, spots: Spots, pics: ReadonlySet<number> | null): PlacedFigure[] {
  return scene.figures.map((fig) => {
    const key = fig.spot ?? (fig.slot ? spotKey(fig.slot) : null);
    const p: SpotPlace = key ? spots[key] ?? NO_PLACE : NO_PLACE;
    const pk = figurePicKey(fig, pics);
    return { fig, dst: placeBox(fig.box, p), cut: p.cut ?? Infinity, tilt: p.cut === undefined ? 0 : p.tilt ?? 0, pic: pk !== null, picKey: pk ?? fig.look };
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
  /** decoded pictures by their file: sets that share one (the old station's, at every step) decode it once */
  private static bitmaps = new WeakMap<Blob, Promise<ImageBitmap | null>>();
  private tinted = new Map<string, Canvas2D>();
  private stats = new Map<string, RefStats>();
  private spotsCache = new Map<string, Promise<Spots>>();
  private atlas: Promise<CharAtlas | null> | null = null;
  /** …of the last set, for the next one with the same characters */
  private static lastAtlas: { pers: SpriteFile | null; chars: Map<number, Blob>; atlas: Promise<CharAtlas | null> } | null = null;
  private covers = new WeakMap<Scene, Uint8Array>();
  readonly problems: { path: string; reason: string }[] = [];

  constructor(
    readonly index: PlayHdIndex,
    private pers: SpriteFile | null,
    /** The vehicles' sheets (ORNY.HSQ, MOIS.HSQ), for fitting their pictures. */
    private vehicleSheets: ReadonlyMap<string, SpriteFile | null> = new Map(),
    /** The pictures aren't of the rooms the game draws (the old station): its furniture hides nobody. */
    private ownRooms = false,
  ) {}

  /** Is there a picture for this scene (`folder`: a new place's own pictures)? A village's square: or a picture of one of its people. */
  has(scene: Scene, folder: string | null = null): boolean {
    if (hdPicturesFor(this.index, scene, folder)) return true;
    return !!scene.hdId && scene.figures.some((f) => figurePicKey(f, this.index.chars) !== null);
  }

  private bitmap(f: HdFile): Promise<ImageBitmap | null> {
    let p = PlayHd.bitmaps.get(f.blob);
    if (!p) {
      p = createImageBitmap(new Blob([f.blob], { type: hdMime(f.path) })).catch((e) => {
        this.problems.push({ path: f.path, reason: `couldn't be read (${e instanceof Error ? e.message : e})` });
        return null;
      });
      PlayHd.bitmaps.set(f.blob, p);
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
      const last = PlayHd.lastAtlas;
      if (last && last.pers === this.pers && last.chars.size === this.index.chars.size && [...this.index.chars].every(([k, f]) => last.chars.get(k) === f.blob)) this.atlas = last.atlas;
    }
    if (!this.atlas) {
      const outlines = new Map<number, Outline>();
      const fits = new Map<number, typeof fitVehiclePicture>();
      const more = new Map<number, (img: Rgba) => []>();
      for (const look of this.index.chars.keys()) {
        const v = VEHICLES.find((x) => x.key === look);
        if (v) {
          const sheet = this.vehicleSheets.get(v.sheet);
          const art = sheet ? vehicleArtOf(v.kind, sheet) : null;
          if (art) {
            outlines.set(look, vehicleOutline(art));
            fits.set(look, fitVehiclePicture);
            if (v.kind === "ORNY") {
              const gap = nearGap(art.frames[0], art.box.w, art.box.h);
              more.set(look, (img) => {
                clearWhiteGaps(img, gap);
                return [];
              });
            }
          }
          continue;
        }
        // a village's person: fitted by the outline of the look drawn for them
        const o = this.pers ? lookOutline(lookSprites(this.pers, questCharOfKey(look)?.look ?? look)) : null;
        if (o) outlines.set(look, o);
        if (questCharOfKey(look)) fits.set(look, fitWidePicture);
      }
      this.atlas = buildCharAtlas(this.index.chars, outlines, this.problems, fits, more).catch(() => null);
      PlayHd.lastAtlas = { pers: this.pers, chars: new Map([...this.index.chars].map(([k, f]) => [k, f.blob])), atlas: this.atlas };
    }
    return this.atlas;
  }

  private coverOf(scene: Scene): Uint8Array | null {
    if (this.ownRooms || !scene.cmdOwner || !scene.slots.length) return null;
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
   * A village's square without any picture (`bare`, or when one of its
   * people has a picture): the game's view scaled up sharp, the people
   * over it at their spots.
   */
  async compose(scene: Scene, folder: string | null = null, under?: (ctx: Ctx2D, width: number, height: number) => void, bare = false): Promise<HdFrame | null> {
    const found = hdPicturesFor(this.index, scene, folder);
    if (!found) return scene.hdId && (bare || this.has(scene)) ? this.composeBare(scene) : null;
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
    const flip = !!found.flip;
    if (tintFrom !== null && lit) {
      ctx.drawImage(await this.tint(scene, found.id, pick.file.path, bmp, width, height, lit, flip, pick.file.band), 0, 0);
    } else drawFlipped(ctx, bmp, width, height, flip);
    under?.(ctx, width, height);

    // The figures. Views have no character slots of their own; the balcony, the garden and a village's squares do.
    const spots = scene.hdId ? await this.spots(scene.hdId) : found.id.startsWith("view/") ? {} : await this.spots(found.id);
    const { placed, cover, hdFigures } = await this.drawFigures(scene, ctx, width, spots);
    return { canvas: out, width, height, owner: hdOwnerMap(scene, placed, cover), path: pick.file.path, tinted: tintFrom, hdFigures };
  }

  /**
   * An ornithopter taking off from (landing at) this view, in HD: the view
   * without it, and what draws a pose of it over that (ornyFlight.ts, made
   * from the parked painting once). null: no picture of the view or of the
   * ornithopter.
   */
  async flight(scene: Scene, anchor: { x: number; y: number }, folder: string | null = null): Promise<{ base: Canvas2D; width: number; height: number; draw: (ctx: Ctx2D, pose: number, landing: boolean) => void; others: Canvas2D } | null> {
    const orny = vehicleInfo("ORNY");
    const file = this.index.chars.get(orny.key);
    const parked = this.vehicleSheets.get(orny.sheet);
    const flying = this.vehicleSheets.get(FLIGHT_SHEET);
    const art = parked ? vehicleArtOf("ORNY", parked) : null;
    if (!file || !parked || !flying || !art) return null;
    const vehicles = scene.figures.filter((f) => f.vehicle);
    const base = await this.compose({ ...scene, figures: scene.figures.filter((f) => !f.vehicle) }, folder);
    if (!base) return null;
    if (!this.pieces) {
      const gap = nearGap(art.frames[0], art.box.w, art.box.h);
      const more = new Map([
        [
          orny.key,
          (img: Rgba) => {
            clearWhiteGaps(img, gap);
            return ornyFlight(img, art.box, parked, flying);
          },
        ],
      ]);
      this.pieces = buildCharAtlas(new Map([[orny.key, file]]), new Map([[orny.key, vehicleOutline(art)]]), this.problems, new Map([[orny.key, fitVehiclePicture]]), more).catch(() => null);
    }
    const atlas = await this.pieces;
    if (!atlas?.boxes?.size) return null;
    // one colour map from daylight for all of it, from the parked one's own colours
    const hist = new Uint32Array(256);
    for (const v of art.frames[0]) if (v >= 0) hist[v]++;
    const map = scene.paletteAt ? vehicleColourMap(hist, scene.paletteAt(REF_SKY), scene.palette) : null;
    const sheet = makeCanvas(atlas.width, atlas.height);
    const cx = ctxOf(sheet);
    cx.drawImage(atlas.image as CanvasImageSource, 0, 0);
    if (map) {
      const img = cx.getImageData(0, 0, atlas.width, atlas.height);
      applyColourMap(img.data, map);
      cx.putImageData(img, 0, 0);
    }
    const { width, height } = base;
    const others = makeCanvas(width, height);
    // the one flying is the first; the others stay parked in front of it
    await this.drawFigures({ ...scene, figures: vehicles.slice(1) }, ctxOf(others), width);
    const s = width / ROOM_W;
    return {
      base: base.canvas,
      others,
      width,
      height,
      draw: (ctx, pose, landing) => {
        const by = poseShift(pose, landing);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        for (const k of poseKeys(pose)) {
          const r = atlas.rects.get(k);
          const b = atlas.boxes!.get(k);
          if (!r || !b) continue;
          ctx.drawImage(sheet as CanvasImageSource, r.x * atlas.width, r.y * atlas.height, r.w * atlas.width, r.h * atlas.height, (anchor.x + by.x + b.x) * s, (anchor.y + by.y + b.y) * s, b.w * s, b.h * s);
        }
      },
    };
  }
  private pieces: Promise<CharAtlas | null> | null = null;

  /** A village's square without a picture: the game's view scaled up (sharp), its people over it. */
  private async composeBare(scene: Scene): Promise<HdFrame> {
    const width = MAX_W;
    const height = Math.round((width * ROOM_H) / ROOM_W);
    const out = makeCanvas(width, height);
    const ctx = ctxOf(out);
    const img = new ImageData(ROOM_W, ROOM_H);
    for (let i = 0; i < N; i++) {
      if (!scene.roomDrawn[i]) continue;
      const c: RGB = scene.palette.get(scene.room[i]) ?? [0, 0, 0];
      img.data[i * 4] = c[0];
      img.data[i * 4 + 1] = c[1];
      img.data[i * 4 + 2] = c[2];
      img.data[i * 4 + 3] = 255;
    }
    const small = makeCanvas(ROOM_W, ROOM_H);
    ctxOf(small).putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(small as CanvasImageSource, 0, 0, width, height);
    const spots = scene.hdId ? await this.spots(scene.hdId) : {};
    const { placed, cover, hdFigures } = await this.drawFigures(scene, ctx, width, spots);
    return { canvas: out, width, height, owner: hdOwnerMap(scene, placed, cover), path: "", tinted: null, hdFigures };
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
    for (const p of placed) {
      // a village's person: the picture may be wider than the game's figure
      const f = p.pic && questCharOfKey(p.picKey) ? { ...p, dst: wideBox(p.dst), cut: p.cut - p.tilt * WIDE, tilt: p.tilt * (1 + 2 * WIDE) } : p;
      const layer = f.pic && atlas ? this.figurePicture(f, atlas, cover, s, f.fig.vehicle ? vehicleMap(scene, f.fig) : f.fig.hdLook !== undefined ? peopleMap(scene) : null) : this.figurePixels(scene, f, s);
      if (!layer) continue;
      if (f.pic) hdFigures++;
      ctx.drawImage(layer.canvas as CanvasImageSource, layer.x, layer.y);
    }
    return { placed, cover, hdFigures };
  }

  /** A sky-lit picture recoloured from the light it was painted for to the scene's (kept per light). */
  private async tint(scene: Scene, id: string, path: string, bmp: ImageBitmap, w: number, h: number, lit: NonNullable<ReturnType<typeof chooseLight>>, flip = false, band = false): Promise<Canvas2D> {
    const key = `${path}|${w}|${scene.sky}|${hashPal(lit.now)}|${flip ? 1 : 0}`;
    const hit = this.tinted.get(key);
    if (hit) return hit;
    const ref = roomImage(scene, lit.pal);
    let coeffs: Float32Array;
    if (band || id.startsWith("place/") || id.startsWith("village/")) {
      // A new place's own picture (a village's square too) isn't painted over the borrowed view pixel
      // for pixel: recoloured by height only, so the original's shapes don't show through.
      coeffs = bandTransfer(ref, roomImage(scene, lit.now));
    } else {
      const statsKey = `${id}|${path}|${lit.light}|${flip ? 1 : 0}`;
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
    drawFlipped(cx, bmp, w, h, flip);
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
    const r = atlas.rects.get(f.picKey);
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

/** Draw a picture over the whole canvas, mirrored left to right with `flip` (a village's houses: its view mirrored). */
function drawFlipped(ctx: Ctx2D, img: CanvasImageSource, w: number, h: number, flip: boolean) {
  if (!flip) {
    ctx.drawImage(img, 0, 0, w, h);
    return;
  }
  ctx.save();
  ctx.translate(w, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
}

/** A vehicle's colour map from daylight (its picture's light) to the scene's, on its own colours. */
function vehicleMap(scene: Scene, fig: SceneFigure): Float32Array | null {
  if (!scene.paletteAt) return null;
  const hist = new Uint32Array(256);
  for (const i of fig.pix) hist[scene.index[i]]++;
  return vehicleColourMap(hist, scene.paletteAt(REF_SKY), scene.palette);
}

/** How much of the hour's light a village's people take (all of it would drown their colours at night). */
export const PEOPLE_LIGHT = 0.6;
/**
 * The colour map from daylight (a person's picture) to the hour, for the
 * people of the villages' squares: the change of the ground they stand on,
 * per channel, at PEOPLE_LIGHT. null: daylight, nothing to do.
 */
export function peopleMap(scene: Pick<Scene, "paletteAt" | "palette" | "room" | "roomDrawn">): Float32Array | null {
  if (!scene.paletteAt) return null;
  const day = scene.paletteAt(REF_SKY);
  const a = [0, 0, 0];
  const b = [0, 0, 0];
  for (let i = GROUND_ROW * ROOM_W; i < N; i++) {
    if (!scene.roomDrawn[i]) continue;
    const was = day.get(scene.room[i]);
    const now = scene.palette.get(scene.room[i]);
    if (!was || !now) continue;
    for (let c = 0; c < 3; c++) {
      a[c] += was[c];
      b[c] += now[c];
    }
  }
  if (!a[0] || a.every((v, c) => v === b[c])) return null;
  const gain = a.map((v, c) => 1 + PEOPLE_LIGHT * (Math.min(1.5, b[c] / Math.max(1, v)) - 1));
  return Float32Array.of(gain[0], 0, 0, 0, 0, gain[1], 0, 0, 0, 0, gain[2], 0);
}
/** The ground in front of the villages' close views starts about here. */
const GROUND_ROW = 118;

function hashPal(p: Int32Array): number {
  let h = 2166136261;
  for (let i = 0; i < p.length; i++) h = Math.imul(h ^ p[i], 16777619);
  return h >>> 0;
}
