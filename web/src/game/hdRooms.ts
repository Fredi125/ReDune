/**
 * Load a profile's HD pictures for the Game tab: for each room or view, the
 * empty picture it replaces (its plate, see hdOverlay.ts) and the decoded
 * image(s). The room's SAL file and sheets come from the files the game will
 * use (the profile's changes over the player's own files), so a recoloured
 * sheet is matched as the game shows it.
 *
 * Views from outside (`HD/VIEW/DS1@09.PNG`) and the palace balcony
 * (`HD/ROOM/PALACE/0X4B@09.PNG`) are lit by the sky: one picture per view,
 * painted for one light, recoloured to the game's light every frame; more
 * pictures of the same view, painted for other lights, are keyframes (see
 * hdSky.ts).
 */
import { loadSal, type SalSection } from "../codecs/sal";
import { decodeSprite, loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { roomView } from "../codecs/roomGraph";
import { skyTiles, type SkyFile } from "../codecs/sky";
import type { AssetSource } from "./assetSource";
import { buildPlate, hdMime, isSkyLitRef, parseHdPath, pictureLight, skyFileOfRef, type HdRef, type Plate } from "./hdOverlay";
import {
  CHAR_LOOKS,
  fitCharPicture,
  keyBackground,
  lookOutline,
  lookSprites,
  atlasKey,
  makeStamps,
  slotCovers,
  packAtlas,
  parseCharPath,
  parseSpots,
  parseSpotsPath,
  slotsOf,
  viewSlots,
  viewSlotSource,
  type AtlasRect,
  type CharFit,
  type CharSlot,
  type CharStamp,
  type Outline,
  type Rgba,
  type Spots,
} from "./hdChars";
import { indexHistogram, packPalette, REF_SKY, refImage, refStats, SKY_IDS, skyLitPalette, skyName, type SkyKey } from "./hdSky";
import {
  fitVehiclePicture,
  harvesterAnchor,
  ornyAnchors,
  parseVehiclePath,
  vehicleArtOf,
  vehicleHistogram,
  vehicleInfo,
  vehicleOutline,
  vehicleStamps,
  flightStamps,
  viewVehicles,
  VEHICLES,
  type VehicleArt,
  type VehicleStamp,
} from "./hdVehicles";
import { clearWhiteGaps, FLIGHT_SHEET, type FlightPiece, nearGap, ornyFlight } from "./ornyFlight";

/** A sky-lit room or view: its pictures (one per light painted) and its lights. */
export interface HdSkyRoom {
  keys: SkyKey[];
  /** How many pixels of the view use each palette index. */
  hist: Uint32Array;
  /** The view's palette at each light (8–39), 6-bit packed (see packPalette). */
  pals: Map<number, Int32Array>;
}

/** A room the Game tab draws the characters in itself: at its own spots (hdChars.ts), and/or with their HD pictures. */
export interface HdRoomChars {
  /** Every look at every slot of the room, cut by the furniture in front. */
  stamps: CharStamp[];
  spots: Spots;
  /** The spots file, or "" (the figures stay where the game puts them). */
  path: string;
  /** Where the furniture hides each slot's figure (hdChars.ts slotCovers). */
  cover: Uint8Array;
}

/** A view the Game tab draws the vehicles in (hdVehicles.ts): their stamps everywhere the game can draw them there. */
export interface HdRoomVehicles {
  stamps: VehicleStamp[];
  /** Pixels per palette index, per vehicle key (for the colour map). */
  hists: Map<number, Uint32Array>;
  /** The light `stamps` are coloured for (-1: not yet), and each vehicle's colour map from daylight to it. */
  light: number;
  maps: Map<number, Float32Array | null>;
  /** What the last frame showed, per place (findVehicles). */
  last?: Map<number, VehicleStamp>;
}

/** The HD pictures of the characters, packed into one texture (hdChars.ts packAtlas). */
export interface CharAtlas {
  /** Changes whenever the pictures do. */
  key: string;
  image: TexImageSource;
  width: number;
  height: number;
  /** Per look: its picture in the atlas, 0–1. */
  rects: Map<number, AtlasRect>;
  /** Per look: the file it came from. */
  paths: Map<number, string>;
  /** Where the flying ornithopter's painted pieces go (ornyFlight.ts), by their key. */
  boxes?: Map<number, FlightPiece["box"]>;
}

export interface HdRoom {
  id: string;
  /** the renderer's key, when it isn't the id (a second set beside the profile's) */
  key?: string;
  path: string;
  plate: Plate;
  /** The picture (for a sky-lit room, its first keyframe's). */
  image: ImageBitmap;
  sky?: HdSkyRoom;
  chars?: HdRoomChars;
  vehicles?: HdRoomVehicles;
}

export interface HdRoomsLoaded {
  rooms: HdRoom[];
  /** The characters' HD pictures (null: none in the profile). */
  charAtlas: CharAtlas | null;
  /** Pictures that can't be used, with the reason. */
  problems: { path: string; reason: string }[];
}


/** The renderer's key for one picture of a sky-lit room. */
export const skyKeyOf = (id: string, sky: number) => `${id}@${sky.toString(16).toUpperCase().padStart(2, "0")}`;

/** The pictures to upload to the GPU ahead of time (every keyframe). */
export function hdPictures(rooms: readonly HdRoom[]): { key: string; image: ImageBitmap }[] {
  return rooms.flatMap((r) => (r.sky ? r.sky.keys.map((k) => ({ key: k.key, image: k.image })) : [{ key: r.key ?? r.id, image: r.image }]));
}

const EMPTY_SECTION: SalSection = { index: 0, offset: 0, size: 0, spriteSlots: 0, commands: [] } as unknown as SalSection;

function spritesOf(sf: SpriteFile): (Sprite | null)[] {
  const out: (Sprite | null)[] = [];
  for (let i = 0; i < sf.count; i++) {
    try {
      const s = decodeSprite(sf.data, i);
      out.push(s.width && s.height ? s : null);
    } catch {
      out.push(null);
    }
  }
  return out;
}

const decodeImage = (f: { path: string; blob: Blob }) => createImageBitmap(new Blob([f.blob], { type: hdMime(f.path) }));

/** How a set of pictures is loaded; the old station's (game/hdStation.ts) goes beside the profile's. */
export interface HdSetOptions {
  /** put before the renderer's keys, so both sets can be on the GPU at once */
  prefix?: string;
  /** the rooms aren't the ones the game draws under them: its furniture hides none of our figures */
  ownRooms?: boolean;
  /** the characters' pictures, already packed (the profile's set has the same ones) */
  charAtlas?: CharAtlas | null;
}

export async function loadHdRooms(files: { path: string; blob: Blob; band?: boolean }[], source: AssetSource, set: HdSetOptions = {}): Promise<HdRoomsLoaded> {
  const rooms: HdRoom[] = [];
  const problems: HdRoomsLoaded["problems"] = [];
  const groups = new Map<string, { ref: HdRef; file: { path: string; blob: Blob; band?: boolean } }[]>();
  const spotFiles = new Map<string, { path: string; blob: Blob }>();
  const charFiles = new Map<number, { path: string; blob: Blob }>();
  const vehicleKeys = new Set<number>();
  for (const f of files) {
    const veh = parseVehiclePath(f.path);
    if (veh) {
      const key = vehicleInfo(veh).key;
      if (!charFiles.has(key)) charFiles.set(key, f);
      vehicleKeys.add(key);
      continue;
    }
    const sid = parseSpotsPath(f.path);
    if (sid) {
      spotFiles.set(sid, f);
      continue;
    }
    const look = parseCharPath(f.path);
    if (look !== null) {
      charFiles.set(look, f);
      continue;
    }
    const ref = parseHdPath(f.path);
    if (!ref) continue;
    const g = groups.get(ref.id);
    if (g) g.push({ ref, file: f });
    else groups.set(ref.id, [{ ref, file: f }]);
  }

  // What sky-lit views need, read once: the sky palettes (SKYDN.HSQ, the
  // garden's SKY.HSQ) and the colours that stay in the DAC (colour 0 and the
  // character sheet).
  const skyLights = new Map<SkyFile, { sky: SpriteFile; base: Map<number, RGB> } | null>();
  const getSky = async (file: SkyFile) => {
    const had = skyLights.get(file);
    if (had !== undefined) return had;
    const skyFile = await source.find(file);
    const pers = await source.find("PERS.HSQ");
    const base = new Map<number, RGB>([[0, [0, 0, 0]]]);
    if (pers) loadSpriteFile(pers.bytes).palette.forEach((v, k) => base.set(k, v));
    const got = skyFile ? { sky: loadSpriteFile(skyFile.bytes), base } : null;
    skyLights.set(file, got);
    return got;
  };
  // draw_sky's tiles (SKY.HSQ), behind the balcony and the garden.
  let tiles: Sprite | null | undefined;
  const getTiles = async () => {
    if (tiles === undefined) {
      const f = await source.find("SKY.HSQ");
      tiles = f ? skyTiles(loadSpriteFile(f.bytes)) : null;
    }
    return tiles;
  };

  const loadSky = async (
    id: string,
    group: { ref: HdRef; file: { path: string; blob: Blob; band?: boolean } }[],
    section: SalSection,
    sprites: (Sprite | null)[] | null,
    sheetPalette: Map<number, RGB> | null,
    backdrop: Sprite | null,
    file: SkyFile,
    /** a view's character slots (a room's come from its section) */
    viewSlotList?: CharSlot[],
  ) => {
    const s = await getSky(file);
    if (!s) {
      for (const g of group) problems.push({ path: g.file.path, reason: `${file} (the sky's colours) isn't in your game files` });
      return;
    }
    const pals = new Map<number, Int32Array>();
    for (const sky of SKY_IDS) pals.set(sky, packPalette(skyLitPalette(s.sky, sky, s.base, sheetPalette, file)));
    const plate = buildPlate(id, section, sprites, skyLitPalette(s.sky, REF_SKY, s.base, sheetPalette, file), backdrop);
    const keys: SkyKey[] = [];
    for (const { ref, file } of group) {
      const sky = pictureLight(ref)!;
      const pal = pals.get(sky);
      if (!pal) {
        problems.push({ path: file.path, reason: `@${sky.toString(16).toUpperCase().padStart(2, "0")} isn't a light the views use (sky palettes 08–27)` });
        continue;
      }
      if (keys.some((k) => k.sky === sky)) {
        problems.push({ path: file.path, reason: `there's already a picture of this view for the ${skyName(sky)}` });
        continue;
      }
      const view = refImage(plate, pal);
      keys.push({ sky, key: (set.prefix ?? "") + skyKeyOf(id, sky), path: file.path, image: await decodeImage(file), ref: view, pal, stats: refStats(view), band: file.band });
    }
    if (!keys.length) return;
    keys.sort((a, b) => a.sky - b.sky);
    // A room (the balcony, the garden) has character slots: spots and HD
    // pictures work as indoors. A view has its room 1's (the village's
    // smuggler, a fortress's men): HD pictures only, no spots file.
    const sp = spotFiles.get(id);
    const slots = viewSlotList ?? (sprites ? slotsOf(section) : []);
    const chars = slots.length && (sp || charPics) ? await loadChars(sp, slots, sheetPalette, plate) : undefined;
    rooms.push({ id, path: keys[0].path, plate, image: keys[0].image, sky: { keys, hist: indexHistogram(plate), pals }, chars });
  };

  // The characters' sprites, for rooms whose picture has its own spots.
  let pers: { looks: { look: number; sprites: Sprite[] }[]; palette: Map<number, RGB> } | null | undefined;
  const loadPers = async () => {
    if (pers === undefined) {
      const f = await source.find("PERS.HSQ");
      if (!f) pers = null;
      else {
        const sf = loadSpriteFile(f.bytes);
        pers = { looks: CHAR_LOOKS.map((l) => ({ look: l.look, sprites: lookSprites(sf, l.look) })).filter((l) => l.sprites.length), palette: sf.palette };
      }
    }
    return pers;
  };
  const loadChars = async (file: { path: string; blob: Blob } | undefined, slots: CharSlot[], sheetPalette: Map<number, RGB> | null, plate: Plate): Promise<HdRoomChars | undefined> => {
    const pers = await loadPers();
    if (!pers) {
      if (file) problems.push({ path: file.path, reason: "PERS.HSQ (the characters) isn't in your game files" });
      return undefined;
    }
    // The game's colours: the characters', then the room's own over them.
    const palette = new Map<number, RGB>([[0, [0, 0, 0]], ...pers.palette, ...(sheetPalette ?? [])]);
    const spots = file ? parseSpots(await file.blob.text()) : {};
    const cover = slotCovers(plate.owner, slots);
    return { stamps: makeStamps(pers.looks, palette, slots, plate.owner), spots, path: file?.path ?? "", cover: set.ownRooms ? cover.fill(0) : cover };
  };

  // The vehicles' pixels (from the sheets the game will use), for their pictures' fit and for finding them.
  const arts = new Map<number, VehicleArt>();
  for (const v of VEHICLES) {
    if (!vehicleKeys.has(v.key)) continue;
    const f = await source.find(v.sheet);
    const art = f ? vehicleArtOf(v.kind, loadSpriteFile(f.bytes)) : null;
    if (art) arts.set(v.key, art);
    else problems.push({ path: charFiles.get(v.key)!.path, reason: `${v.sheet} (the ${v.name.toLowerCase()}'s sprites) isn't in your game files` });
  }

  let charAtlas: CharAtlas | null = null;
  let flightSheet: SpriteFile | null = null;
  if (charFiles.size) {
    const p = vehicleKeys.size < charFiles.size ? await loadPers() : null;
    const outlines = new Map<number, Outline>();
    const fits = new Map<number, typeof fitVehiclePicture>();
    for (const l of p?.looks ?? []) {
      const o = lookOutline(l.sprites);
      if (o) outlines.set(l.look, o);
    }
    for (const [key, art] of arts) {
      outlines.set(key, vehicleOutline(art));
      fits.set(key, fitVehiclePicture);
    }
    // The ornithopter taking off and landing: more poses, made from its painting.
    const more = new Map<number, (img: Rgba) => FlightPiece[]>();
    const orny = arts.get(vehicleInfo("ORNY").key);
    const parked = orny ? await source.find(vehicleInfo("ORNY").sheet) : null;
    const flying = orny ? await source.find(FLIGHT_SHEET) : null;
    if (orny) {
      const gap = nearGap(orny.frames[0], orny.box.w, orny.box.h);
      more.set(vehicleInfo("ORNY").key, (img) => {
        clearWhiteGaps(img, gap);
        return parked && flying ? ornyFlight(img, orny.box, loadSpriteFile(parked.bytes), loadSpriteFile(flying.bytes)) : [];
      });
    }
    charAtlas = set.charAtlas ?? (await buildCharAtlas(charFiles, outlines, problems, fits, more));
    if (flying && charAtlas?.boxes?.size) flightSheet = loadSpriteFile(flying.bytes);
  }
  // Characters' pictures (not only the vehicles'): the rooms find their figures.
  const charPics = !!charAtlas && charFiles.size > vehicleKeys.size;
  /** The vehicles a view can show, as stamps (none without their pictures). */
  const viewStamps = (view: string): HdRoomVehicles | undefined => {
    if (!arts.size) return undefined;
    const vv = viewVehicles(view);
    const stamps: VehicleStamp[] = [];
    const hists = new Map<number, Uint32Array>();
    const orny = arts.get(vehicleInfo("ORNY").key);
    if (vv.orny && orny) {
      const at = ornyAnchors(vv.orny === "sietch");
      stamps.push(...vehicleStamps(orny, vehicleInfo("ORNY").key, at));
      if (flightSheet && charAtlas?.boxes) stamps.push(...flightStamps(flightSheet, vehicleInfo("ORNY").key, at, charAtlas.boxes));
      hists.set(vehicleInfo("ORNY").key, vehicleHistogram(orny));
    }
    const hv = arts.get(vehicleInfo("HARVESTER").key);
    if (vv.harvester !== null && hv) {
      stamps.push(...vehicleStamps(hv, vehicleInfo("HARVESTER").key, [harvesterAnchor(vv.harvester)], 100));
      hists.set(vehicleInfo("HARVESTER").key, vehicleHistogram(hv));
    }
    return stamps.length ? { stamps, hists, light: -1, maps: new Map() } : undefined;
  };

  for (const [id, group] of groups) {
    const first = group[0];
    try {
      if (first.ref.view) {
        const name = `${first.ref.view}.HSQ`;
        const f = await source.find(name);
        const vf = f ? loadSpriteFile(f.bytes) : null;
        const bd = vf ? spritesOf(vf)[0] : null;
        if (!bd) {
          for (const g of group) problems.push({ path: g.file.path, reason: `${name} (the view's picture) isn't in your game files` });
          continue;
        }
        // The characters standing in front of it: the slots of the room 1 drawn on it.
        let vs: CharSlot[] | undefined;
        const src = charPics ? viewSlotSource(first.ref.view) : null;
        if (src?.sections.length) {
          const salFile = await source.find(`${src.sal}`);
          if (salFile) vs = viewSlots(loadSal(salFile.bytes), src.sections);
        }
        // the green dunes (VG01–10) bring colours of their own (0x11–0xEF) over the sky's; the others have none
        await loadSky(id, group, EMPTY_SECTION, null, vf!.palette.size ? vf!.palette : null, bd, "SKYDN.HSQ", vs);
        const room = rooms.find((r) => r.id === id);
        if (room) room.vehicles = viewStamps(name);
        continue;
      }
      const room = first.ref.room!;
      const view = roomView(room.sectionByte);
      if (!view.sheet) {
        for (const g of group)
          problems.push({ path: g.file.path, reason: "this is a location's view from outside: name its picture after the view, like HD/VIEW/DS1@09.PNG (the Rooms tab does)" });
        continue;
      }
      const salFile = await source.find(`${room.sal}.SAL`);
      const sheetFile = await source.find(view.sheet);
      if (!salFile || !sheetFile) {
        for (const g of group) problems.push({ path: g.file.path, reason: `${!salFile ? `${room.sal}.SAL` : view.sheet} isn't in your game files` });
        continue;
      }
      const section = loadSal(salFile.bytes).sections[view.salSection];
      if (!section) {
        for (const g of group) problems.push({ path: g.file.path, reason: `${room.sal}.SAL has no section ${view.salSection}` });
        continue;
      }
      const sf = loadSpriteFile(sheetFile.bytes);
      const sprites = spritesOf(sf);
      if (isSkyLitRef(first.ref)) {
        // The balcony (its sheet has no colours of its own) and the garden:
        // drawn over the sky (draw_sky @0x38B4), which lights them.
        const tl = await getTiles();
        if (!tl && skyFileOfRef(first.ref) === "SKY.HSQ") {
          for (const g of group) problems.push({ path: g.file.path, reason: "SKY.HSQ (the sky behind this room) isn't in your game files" });
          continue;
        }
        await loadSky(id, group, section, sprites, sf.palette, tl, skyFileOfRef(first.ref));
        continue;
      }
      // Indoors: one picture per room (the first; a light tag means nothing here).
      const pick = group.find((g) => g.ref.sky === null) ?? first;
      for (const g of group) if (g !== pick) problems.push({ path: g.file.path, reason: `${pick.file.path} is used for this room (an indoor room has one picture)` });
      const plate = buildPlate(id, section, sprites, sf.palette);
      const sp = spotFiles.get(id);
      const chars = sp || charPics ? await loadChars(sp, slotsOf(section), sf.palette, plate) : undefined;
      rooms.push({ id, path: pick.file.path, plate, image: await decodeImage(pick.file), chars });
    } catch (e) {
      for (const g of group) problems.push({ path: g.file.path, reason: `couldn't be read (${e instanceof Error ? e.message : e})` });
    }
  }
  for (const [id, f] of spotFiles)
    if (!rooms.some((r) => r.id === id && r.chars)) problems.push({ path: f.path, reason: "the characters' spots are only used with an HD picture of this indoor room" });
  if (charAtlas && !rooms.some((r) => r.chars))
    for (const [key, p] of charAtlas.paths)
      if (!vehicleKeys.has(key)) problems.push({ path: p, reason: "characters' pictures are only drawn in rooms and views from outside that have an HD picture" });
  for (const key of vehicleKeys)
    if (charAtlas?.paths.has(key) && !rooms.some((r) => r.vehicles?.hists.has(key)))
      problems.push({
        path: charAtlas.paths.get(key)!,
        reason:
          key === vehicleInfo("ORNY").key
            ? "the ornithopter is only drawn over a place's first view that has an HD picture (HD/VIEW/DS0, DP1, DF1, DH0, VIL1–6)"
            : "the harvester is only drawn over a place's views that have an HD picture (HD/VIEW/DS0–4 …)",
      });
  if (set.prefix) for (const r of rooms) r.key = set.prefix + r.id;
  return { rooms, charAtlas, problems };
}

/** The atlas is at most this wide; each picture at most ATLAS_MAX_H tall in it. */
const ATLAS_W = 2048;
const ATLAS_MAX_H = 512;

/**
 * Decode the characters' pictures (taking a plain background out, see
 * keyBackground) and pack them into one texture.
 */
export async function buildCharAtlas(
  files: Map<number, { path: string; blob: Blob }>,
  outlines: ReadonlyMap<number, Outline>,
  problems: HdRoomsLoaded["problems"],
  /** How to fit a picture of another shape, per key (default: a character's, fitCharPicture). */
  fits?: ReadonlyMap<number, (img: Rgba, outline: Outline) => CharFit | null>,
  /** More pictures made from one of them (it may clean the picture up too), per key. */
  more?: ReadonlyMap<number, (img: Rgba) => FlightPiece[]>,
): Promise<CharAtlas | null> {
  const pics: { look: number; path: string; image: ImageBitmap | HTMLCanvasElement | OffscreenCanvas; size: number }[] = [];
  const boxes = new Map<number, FlightPiece["box"]>();
  for (const [look, f] of files) {
    try {
      const bmp = await decodeImage(f);
      const c = makeCanvas(bmp.width, bmp.height);
      const ctx = c.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
      if (!ctx) throw new Error("no 2D canvas");
      ctx.drawImage(bmp, 0, 0);
      const img = ctx.getImageData(0, 0, bmp.width, bmp.height);
      const keyed = keyBackground(img) > 0;
      if (keyed) ctx.putImageData(img, 0, 0);
      const outline = outlines.get(look);
      const fit = outline ? (fits?.get(look) ?? fitCharPicture)(img, outline) : null;
      let made: (typeof pics)[number]["image"] = keyed ? c : bmp;
      if (fit) {
        // Not the template's shape: laid over the figure by its outline.
        const out = makeCanvas(fit.width, fit.height);
        const octx = out.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
        if (!octx) throw new Error("no 2D canvas");
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = "high";
        octx.drawImage(c as CanvasImageSource, fit.sx, fit.sy, fit.sw, fit.sh, fit.dx, fit.dy, fit.dw, fit.dh);
        made = out;
      }
      const make = more?.get(look);
      if (make) {
        const canvas = made === bmp ? c : (made as HTMLCanvasElement | OffscreenCanvas);
        const cx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
        const data = cx.getImageData(0, 0, canvas.width, canvas.height);
        for (const p of make(data)) {
          const pc = makeCanvas(p.image.width, p.image.height);
          const px = pc.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
          if (!px) continue;
          const to = px.createImageData(p.image.width, p.image.height);
          to.data.set(p.image.data);
          px.putImageData(to, 0, 0);
          pics.push({ look: p.key, path: f.path, image: pc, size: f.blob.size });
          boxes.set(p.key, p.box);
        }
        cx.putImageData(data, 0, 0);
        made = canvas;
      }
      pics.push({ look, path: f.path, image: made, size: f.blob.size });
    } catch (e) {
      problems.push({ path: f.path, reason: `couldn't be read (${e instanceof Error ? e.message : e})` });
    }
  }
  if (!pics.length) return null;
  const size = (im: (typeof pics)[number]["image"]) => ({ w: im.width, h: im.height });
  const packed = packAtlas(
    pics.map((p) => ({ key: p.look, ...size(p.image) })),
    ATLAS_W,
    ATLAS_MAX_H,
  );
  const atlas = makeCanvas(packed.width, packed.height);
  const ctx = atlas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  const rects = new Map<number, AtlasRect>();
  const paths = new Map<number, string>();
  for (const p of pics) {
    const r = packed.rects.get(p.look)!;
    ctx.drawImage(p.image as CanvasImageSource, r.x, r.y, r.w, r.h);
    rects.set(p.look, { x: r.x / packed.width, y: r.y / packed.height, w: r.w / packed.width, h: r.h / packed.height });
    if (files.has(p.look)) paths.set(p.look, p.path);
  }
  const key = atlasKey(pics.map((p) => ({ look: p.look, path: p.path, size: p.size })), packed.rects);
  return { key, image: atlas as TexImageSource, width: packed.width, height: packed.height, rects, paths, boxes };
}

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
