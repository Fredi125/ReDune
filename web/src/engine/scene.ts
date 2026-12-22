/**
 * Draw the player's room the way the game does, characters included.
 *
 * Room: the record's section of the location's SAL file with its furniture
 * sheet (resource 0x13 + nibble), or, for a location's view from outside,
 * the backdrop the game picks (loc_0380C @0x380C: resource [DS:0x1972 + kind]
 * + 0 when inside; villages take VIL1..6 by region). Sky-lit rooms take
 * their colours from SKYDN.HSQ by the time of day, a sietch's garden from
 * SKY.HSQ; the balcony and the garden are drawn over SKY.HSQ's sky
 * (loc_039EC @0x39EC → draw_sky @0x38B4).
 *
 * Characters (sal_read_position_markers @0x3D83, loc_03D12 @0x3D12): a
 * section starts with its number of character slots. Each character drawn
 * here (bit id of DS:0x12 xor DS:0x10) takes slot (id + DS:0xC5 & 15) mod
 * slots, or the first free one. Every placement of sprite 0 in the section
 * then draws the next slot from the last: PERS.HSQ sprites 2*id and
 * 2*id+1 at its position (ids from 15 share look 15; Gurney looks
 * different from stage 0x15 to 0x1F, sprite 0x11 lower by 0x35; the
 * captain once handcuffed, sprite 0x12).
 */
import type { SalFile, SalSection } from "../codecs/sal";
import { loadSal } from "../codecs/sal";
import { decodeSprite, loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { roomSky, skyPalette, skyPaletteId, skyTiles, type SkyFile } from "../codecs/sky";
import { OUTSIDE_BACKDROPS } from "../codecs/roomGraph";
import { blitSprite, drawBackdrop, drawLine, fillPolygon, type PixelSink, ROOM_H, ROOM_W } from "../game/roomRender";
import { lookSize, type CharSlot } from "../game/hdChars";
import { harvesterAnchor, harvesterPlume, ornyAnchors, PLUME_KEY, vehicleArtOf, vehicleInfo, type VehicleArt, type VehicleKind } from "../game/hdVehicles";
import { parkedOrnithopters } from "./vehicles";
import { questCharKey } from "./villages";
import type { GameMemory } from "./memory";
import { fremenLook, inRoom, location, place, roomInfo, roomSeating, troopFace } from "./world";

export type Loader = (name: string) => Promise<Uint8Array | null>;

/** Decoded game files, read once. */
export class SceneFiles {
  private sal = new Map<string, Promise<SalFile | null>>();
  private sheets = new Map<string, Promise<{ file: SpriteFile; sprites: (Sprite | null)[] } | null>>();
  constructor(readonly load: Loader) {}

  salFile(name: string): Promise<SalFile | null> {
    let p = this.sal.get(name);
    if (!p) {
      p = this.load(name).then((b) => (b ? loadSal(b) : null)).catch(() => null);
      this.sal.set(name, p);
    }
    return p;
  }
  sheet(name: string): Promise<{ file: SpriteFile; sprites: (Sprite | null)[] } | null> {
    let p = this.sheets.get(name);
    if (!p) {
      p = this.load(name)
        .then((b) => {
          if (!b) return null;
          const file = loadSpriteFile(b);
          const sprites: (Sprite | null)[] = [];
          for (let i = 0; i < file.count; i++) {
            try {
              const s = decodeSprite(file.data, i);
              sprites.push(s.width && s.height ? s : null);
            } catch {
              sprites.push(null);
            }
          }
          return { file, sprites };
        })
        .catch(() => null);
      this.sheets.set(name, p);
    }
    return p;
  }
}

export const OWNER_ROOM = -1;
export const OWNER_NONE = -2;
/** Owner of a vehicle's pixels: OWNER_VEHICLE − n for the parked ornithopters, − 20 the harvester, − 21 its dust plume. */
export const OWNER_VEHICLE = -200;

/**
 * Draw a vehicle's frame at (x, y) as one figure of the scene (its pixels
 * owned by `who`, kept apart from the empty room).
 */
function drawVehicle(art: VehicleArt, frame: number, x: number, y: number, look: number, who: number, put: (x: number, y: number, v: number, who: number) => number[]): SceneFigure {
  const f = art.frames[frame] ?? art.frames[0];
  const pix: number[] = [];
  for (let j = 0; j < f.length; j++) {
    if (f[j] < 0) continue;
    pix.push(...put(x + art.box.x + (j % art.box.w), y + art.box.y + Math.floor(j / art.box.w), f[j], who));
  }
  return {
    owner: who,
    look,
    slot: null,
    box: { x: x + art.box.x, y: y + art.box.y, w: art.box.w, h: art.box.h },
    mirror: false,
    flipY: false,
    pix: Int32Array.from(pix),
    ...(look === PLUME_KEY ? {} : { vehicle: art.kind }),
  };
}

/** Someone drawn in a scene: a character in its slot, or a figure standing in a view. */
export interface SceneFigure {
  /** Its pixels' owner in Scene.owner (a character record index, or OWNER_FIGURE − n). */
  owner: number;
  look: number;
  /** The section's slot it stands in (null: a figure in a view). */
  slot: CharSlot | null;
  /** The full shrunk box its sprites take (room pixels), as the Game tab's stamps (hdChars.ts makeStamp). */
  box: { x: number; y: number; w: number; h: number };
  mirror: boolean;
  flipY: boolean;
  /** Room pixel indices its sprites drew (hidden ones too: furniture drawn later covers some). */
  pix: Int32Array;
  /** A vehicle (`look` = its atlas key, hdVehicles.ts), not a person. */
  vehicle?: VehicleKind;
  /** A village meeting's person (villages.ts QUEST_CHARS): its spot's key in the square's spots file. */
  spot?: string;
  /** …and the key of its own HD picture (used before the look's). */
  hdLook?: number;
}

export interface Scene {
  /** palette index per pixel, 320×200 (the room is the top 152 rows) */
  index: Uint8Array;
  drawn: Uint8Array;
  /** which character (record index) drew a pixel, else OWNER_ROOM / OWNER_NONE */
  owner: Int16Array;
  palette: Map<number, RGB>;
  /** The empty room: what's under the characters and figures. */
  room: Uint8Array;
  roomDrawn: Uint8Array;
  /** Which SAL command drew each pixel of the empty room (roomRender.ts owner; -1 the backdrop, -2 nothing), null in a view. */
  cmdOwner: Int16Array | null;
  /** The section's character slots, and who's drawn in the scene. */
  slots: CharSlot[];
  figures: SceneFigure[];
  /** Lit by the sky (views from outside, the palace balcony), and its colours at any light (sky palette 8–39). */
  skyLit: boolean;
  paletteAt: ((sky: number) => Map<number, RGB>) | null;
  /** files used, for the UI */
  salFile: string;
  /** The room table's section byte (HD pictures are named after it), null in a view. */
  sectionByte: number | null;
  /** The location and room (null in a view). */
  location: number | null;
  roomNo: number | null;
  salSection: number;
  sheet: string | null;
  backdrop: string | null;
  sky: number | null;
  /** characters drawn, and the ones in the room without a slot to stand in */
  shown: number[];
  unplaced: number[];
  /** what's missing from the player's game files */
  missing: string[];
  /** A picture of its own instead of the backdrop's (a village's square: villages.ts villageTileId). */
  hdId?: string | null;
  /** The backdrop drawn mirrored left to right (the houses of a village). */
  mirrored?: boolean;
}

/** Which outside picture a location's first room shows while the player is inside it. */
export function outsideBackdrop(salFile: string, kind: number, region: number): string | null {
  if (salFile === "VILG.SAL") return `VIL${Math.min(6, (region >> 1) + 1)}.HSQ`;
  const list = kind >= 0x30 ? OUTSIDE_BACKDROPS["HARK.SAL#0x30"] : OUTSIDE_BACKDROPS[salFile];
  return list?.[0] ?? null;
}

/**
 * The look (PERS sprite pair) a character is drawn with (loc_03D2F: ids
 * from 0x0F are the troop leaders, the n-th = id − 0x0F; loc_09123 picks a
 * Fremen's look by his troop, world.ts `fremenLook`).
 */
export function characterLook(mem: GameMemory, id: number): { look: number; dy: number } {
  let look = id >= 0x0e ? (fremenLook(mem, id) ?? Math.min(id, 0x0f)) : id;
  let dy = 0;
  const stage = mem.u8(0x2a);
  if (look === 4 && stage >= 0x15 && stage < 0x20) {
    look = 0x11;
    dy = 0x35;
  }
  if (look === 0x0c && mem.u8(0x10a7) & 0x10) look = 0x12;
  return { look, dy };
}

/**
 * loc_09123 / loc_091A0: which face of their close-up a character has
 * (DS:0x47D0, 0: the file has only one) and the shift of its animations
 * (DS:0xF0 / 2: the captain in chains). A smuggler's by his village's
 * region, a Fremen's by his troop.
 */
export function portraitFace(mem: GameMemory, id: number): { face: number; shift: number } {
  if (id === 0x0c) return { face: 0, shift: mem.u8(0x10a7) & 0x10 ? 5 : 0 };
  if (id === 0x0d) {
    const di = mem.u16(0x114e);
    return { face: (di && mem.has(di) ? mem.u8(di) >> 1 : 0) + 1, shift: 0 };
  }
  if (id < 0x0e) return { face: 0, shift: 0 };
  if (mem.u8(0x2a) === 0xc8) return { face: 1, shift: 0 };
  const s = roomSeating(mem);
  const t = id === 0x0e ? s.chief : s.leaders[Math.max(0, id - 0x0f)];
  return { face: t !== null && t !== undefined && mem.has(t) ? troopFace(mem.u8(t)) : 1, shift: 0 };
}

/** Assign the characters drawn here to the section's slots. */
export function characterSlots(mem: GameMemory, slotCount: number): (number | null)[] {
  const slots: (number | null)[] = Array(slotCount).fill(null);
  if (!slotCount) return slots;
  const { list, drawn } = inRoom(mem);
  const ch = mem.u8(0xc5) & 0x0f;
  for (let id = 0; id < 16; id++) {
    if (!(drawn & (1 << id))) continue;
    const who = list.find((c) => c.id === id);
    if (!who) continue;
    let b = (id + ch) % slotCount;
    if (slots[b] !== null) b = slots.indexOf(null);
    if (b >= 0) slots[b] = who.index;
  }
  // The other troop leaders seated here (sal_read_position_markers @0x3DD4:
  // ids 0x10, 0x11… after the 16 characters), drawn as "records" 16, 17….
  const extra = roomSeating(mem).leaders.length - 1;
  for (let id = 0x10; id < 0x10 + extra; id++) {
    let b = (id + ch) % slotCount;
    if (slots[b] !== null) b = slots.indexOf(null);
    if (b >= 0) slots[b] = id;
  }
  return slots;
}

/** A scripted scene's cast in the section's slots, as record numbers. */
function castSlots(mem: GameMemory, count: number, cast: readonly number[]): (number | null)[] {
  return Array.from({ length: count }, (_, i) => {
    const id = cast[i] ?? 0xff;
    if (id === 0xff) return null;
    for (let r = 0; r < 16; r++) if (mem.u8(0xfd8 + 16 * r + 0x0e) === id) return r;
    return null;
  });
}

/** A figure's character record: the extra troop leaders (16, 17…) are character 15's. */
export const figureRecord = (owner: number) => (owner >= 16 ? 15 : owner);

/**
 * `cast`: a scripted scene's (engine/scenes.ts): who stands in the section's
 * slots, first to last (0xFF nobody), whoever is really there (@0x3D95).
 */
export async function renderScene(mem: GameMemory, files: SceneFiles, cast: readonly number[] | null = null): Promise<Scene | null> {
  const p = place(mem);
  const info = roomInfo(mem);
  if (!info) return null;
  const missing: string[] = [];
  const sal = await files.salFile(info.salFile);
  if (!sal) missing.push(info.salFile);
  const section: SalSection | undefined = sal?.sections[info.salSection];

  const sheet = info.sheet ? await files.sheet(info.sheet) : null;
  if (info.sheet && !sheet) missing.push(info.sheet);
  const loc = location(mem, p.location);
  const backdropName = info.sheet ? null : outsideBackdrop(info.salFile, p.kind, loc?.region ?? 0);
  const backdropFile = backdropName ? await files.sheet(backdropName) : null;
  if (backdropName && !backdropFile) missing.push(backdropName);
  const backdrop = backdropFile?.sprites[0] ?? null;
  const pers = await files.sheet("PERS.HSQ");
  if (!pers) missing.push("PERS.HSQ");

  // Colours: what stays in the DAC (colour 0, the characters), the sky for
  // sky-lit rooms, the room's sheet on top. The balcony and the garden are
  // drawn over the sky (loc_039EC @0x39EC → draw_sky); the garden's colours
  // come from SKY.HSQ, the others' from SKYDN.HSQ.
  const palette = new Map<number, RGB>([[0, [0, 0, 0]]]);
  pers?.file.palette.forEach((v, k) => palette.set(k, v));
  const overSky = info.sheet ? roomSky(p.kind, p.room) : null;
  const skyFile: SkyFile | null = info.sheet ? overSky : "SKYDN.HSQ";
  const skyLit = skyFile !== null;
  let sky: number | null = null;
  let paletteAt: Scene["paletteAt"] = null;
  if (skyFile) {
    const skyHsq = await files.sheet(skyFile);
    if (!skyHsq) missing.push(skyFile);
    else {
      const t = mem.u16(2);
      sky = skyPaletteId(t & 15, (t >> 4) & 7);
      const base = new Map(palette);
      paletteAt = (id) => {
        const m = new Map(base);
        skyPalette(skyHsq.file, id, skyFile)?.forEach((v, k) => m.set(k, v));
        sheet?.file.palette.forEach((v, k) => m.set(k, v));
        return m;
      };
      skyPalette(skyHsq.file, sky, skyFile)?.forEach((v, k) => palette.set(k, v));
    }
  }
  let tiles: Sprite | null = null;
  if (overSky) {
    const f = await files.sheet("SKY.HSQ");
    if (!f) missing.push("SKY.HSQ");
    else tiles = skyTiles(f.file);
  }
  sheet?.file.palette.forEach((v, k) => palette.set(k, v));

  const N = ROOM_W * ROOM_H;
  const index = new Uint8Array(N);
  const drawn = new Uint8Array(N);
  const owner = new Int16Array(N).fill(OWNER_NONE);
  const room = new Uint8Array(N);
  const roomDrawn = new Uint8Array(N);
  const cmdOwner = new Int16Array(N).fill(OWNER_NONE);
  let who = OWNER_ROOM;
  let cmdNo = OWNER_ROOM;
  let figPix: number[] | null = null;
  const put: PixelSink = (x, y, v) => {
    if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
    const i = y * ROOM_W + x;
    index[i] = v & 0xff;
    drawn[i] = 1;
    owner[i] = who;
    if (figPix) figPix.push(i);
    else {
      room[i] = v & 0xff;
      roomDrawn[i] = 1;
      cmdOwner[i] = cmdNo;
    }
  };
  const shown: number[] = [];
  const figures: SceneFigure[] = [];
  const slotList: CharSlot[] = [];
  section?.commands.forEach((c, order) => {
    if (c.type === "sprite" && c.spriteIndex === 0) slotList.push({ x: c.x, y: c.y, flags: c.flags, order, index: slotList.length });
  });
  const slots = !section ? [] : cast ? castSlots(mem, section.spriteSlots, cast) : characterSlots(mem, section.spriteSlots);
  if (backdrop) drawBackdrop(backdrop, put);
  if (tiles) drawBackdrop(tiles, put);
  if (section) {
    section.commands.forEach((cmd, order) => {
      cmdNo = order;
      if (cmd.type === "polygon") fillPolygon(cmd, put);
      else if (cmd.type === "rect_fill") drawLine(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.header & 0xff, put);
    });
    let next = slots.length - 1;
    let slotNo = -1;
    section.commands.forEach((cmd, order) => {
      if (cmd.type !== "sprite") return;
      who = OWNER_ROOM;
      cmdNo = order;
      if (cmd.spriteIndex > 0) {
        const sp = sheet?.sprites[cmd.spriteIndex];
        if (sp) blitSprite(sp, cmd.x, cmd.y, cmd.flags, cmd.paletteOffset, put);
        return;
      }
      slotNo++;
      const rec = next >= 0 ? slots[next] : null;
      next--;
      if (rec === null || !pers) return;
      const id = rec < 16 ? mem.u8(0xfd8 + 16 * rec + 0x0e) : rec;
      const { look, dy } = characterLook(mem, id);
      who = rec;
      figPix = [];
      const sprites = [pers.sprites[2 * look], pers.sprites[2 * look + 1]].filter((s): s is Sprite => !!s);
      for (const s of sprites) blitSprite(s, cmd.x, cmd.y + dy, cmd.flags, cmd.paletteOffset, put);
      const { w, h } = lookSize(sprites);
      const div = SHRINK[cmd.flags & 7];
      figures.push({
        owner: rec,
        look,
        slot: slotList[slotNo] ?? null,
        box: { x: cmd.x, y: cmd.y + dy, w: cmd.flags & 7 ? Math.floor((w << 8) / div) : w, h: cmd.flags & 7 ? Math.floor((h << 8) / div) : h },
        mirror: (cmd.flags & 0x10) !== 0,
        flipY: (cmd.flags & 0x08) !== 0,
        pix: Int32Array.from(figPix),
      });
      figPix = null;
      shown.push(rec);
    });
  }
  // The ornithopters parked outside (loc_03A24, after draw_SAL): in front of everything.
  const parked = !info.sheet ? parkedOrnithopters(mem) : null;
  if (parked) {
    const orny = await files.sheet(vehicleInfo("ORNY").sheet);
    const art = orny ? vehicleArtOf("ORNY", orny.file) : null;
    if (!orny) missing.push(vehicleInfo("ORNY").sheet);
    if (art)
      ornyAnchors(parked.sietch, parked.count).forEach((a, n) => {
        figures.push(
          drawVehicle(art, 0, a.x, a.y, vehicleInfo("ORNY").key, OWNER_VEHICLE - n, (x, y, v, w) => {
            who = w;
            figPix = [];
            put(x, y, v);
            const got = figPix;
            figPix = null;
            return got;
          }),
        );
      });
  }
  const unplaced = inRoom(mem)
    .list.filter((c) => inRoom(mem).drawn & (1 << c.id))
    .map((c) => c.index)
    .filter((i) => !shown.includes(i));
  return {
    index,
    drawn,
    owner,
    palette,
    room,
    roomDrawn,
    cmdOwner,
    slots: slotList,
    figures,
    skyLit,
    paletteAt,
    salFile: info.salFile,
    sectionByte: info.sectionByte,
    location: p.location,
    roomNo: p.room,
    salSection: info.salSection,
    sheet: info.sheet,
    backdrop: backdropName,
    sky,
    shown,
    unplaced,
    missing,
  };
}

/**
 * A copy of the game's memory with you in room `room` of location `n` at
 * daytime and nobody else there: for drawing a room's template.
 */
export function emptyRoomAt(mem: GameMemory, n: number, room: number, hour = 6): GameMemory | null {
  const loc = location(mem, n);
  if (!loc) return null;
  const m = mem.clone();
  m.set16(4, (loc.kind << 8) | (room & 0xff));
  m.set16(6, (n << 8) | 0x80);
  m.set16(2, (m.u16(2) & ~15) | (hour & 15));
  for (let i = 0; i < 16; i++) {
    m.set16(0xfd8 + 16 * i, 0);
    m.set16(0xfd8 + 16 * i + 2, 0);
  }
  m.set16(0x10, 0);
  return m;
}

/** Someone standing in a view: a PERS look, feet at (x, feet), flags as a SAL sprite's (0x10 mirror, & 7 shrink). */
export interface ViewFigure {
  look: number;
  x: number;
  feet: number;
  flags: number;
  /** a village meeting's person (villages.ts QUEST_CHARS id) */
  quest?: string;
}
/** Owner of a view figure's pixels: OWNER_FIGURE − its index. */
export const OWNER_FIGURE = -100;
/** The shrink divisors DS:0x2774 (8.8). */
const SHRINK = [0x100, 0x120, 0x140, 0x160, 0x180, 0x1c0, 0x200, 0x280];

/**
 * A full-screen picture outside (the desert, the sun, a place seen from
 * afar): the sky's colours for the hour (set_sky_palette @0x388D), then the
 * picture's own (the green dunes have some), as loc_0380C draws it.
 */
export async function renderView(
  mem: GameMemory,
  files: SceneFiles,
  name: string,
  figures: ViewFigure[] = [],
  opts: {
    harvester?: { k: number; working: boolean } | null;
    /** Ornithopters parked in front of a place's first view (as its first room draws them). */
    ornithopters?: { count: number; sietch: boolean } | null;
    /** Ornithopters at these anchors (a meeting's: the crashed trader's), as draw_orni places them. */
    orniAt?: { x: number; y: number }[] | null;
    /** The picture mirrored left to right (a village's houses). */
    mirror?: boolean;
    /** Its HD picture's own id (a village's square), not the backdrop's. */
    hdId?: string | null;
  } = {},
): Promise<Scene> {
  const missing: string[] = [];
  const file = await files.sheet(name);
  if (!file) missing.push(name);
  const palette = new Map<number, RGB>([[0, [0, 0, 0]]]);
  const pers = figures.length ? await files.sheet("PERS.HSQ") : null;
  if (figures.length && !pers) missing.push("PERS.HSQ");
  const skydn = await files.sheet("SKYDN.HSQ");
  let sky: number | null = null;
  let paletteAt: Scene["paletteAt"] = null;
  if (!skydn) missing.push("SKYDN.HSQ");
  else {
    const t = mem.u16(2);
    sky = skyPaletteId(t & 15, (t >> 4) & 7);
    skyPalette(skydn.file, sky)?.forEach((v, k) => palette.set(k, v));
    paletteAt = (id) => {
      const m = new Map<number, RGB>([[0, [0, 0, 0]]]);
      skyPalette(skydn.file, id)?.forEach((v, k) => m.set(k, v));
      file?.file.palette.forEach((v, k) => m.set(k, v));
      return m;
    };
  }
  file?.file.palette.forEach((v, k) => palette.set(k, v));
  // The figures' 16 colours (PERS 0xE0..0xEF) go to a block the sky and the
  // picture leave free (the green dunes use 0xE0..), else they stay at 0xE0.
  let figBlock = 0xe0;
  if (pers) {
    for (let b = 0x10; b <= 0xf0; b += 0x10) {
      let free = true;
      for (let i = 1; i < 16 && free; i++) if (palette.has(b + i)) free = false;
      if (free) {
        figBlock = b;
        break;
      }
    }
    for (let i = 1; i < 16; i++) {
      const c = pers.file.palette.get(0xe0 + i);
      if (c) palette.set(figBlock + i, c);
    }
  }
  const N = ROOM_W * ROOM_H;
  const index = new Uint8Array(N);
  const drawn = new Uint8Array(N);
  const owner = new Int16Array(N).fill(OWNER_NONE);
  let who = OWNER_ROOM;
  let figPix: number[] | null = null;
  const put: PixelSink = (x, y, v) => {
    if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
    const i = y * ROOM_W + x;
    index[i] = v & 0xff;
    drawn[i] = 1;
    owner[i] = who;
    figPix?.push(i);
  };
  const pic = file?.sprites[0];
  if (pic) drawBackdrop(pic, opts.mirror ? (x, y, v) => put(ROOM_W - 1 - x, y, v) : put);
  const room = index.slice();
  const roomDrawn = drawn.slice();
  const shown: SceneFigure[] = [];
  const sinkAs = (x: number, y: number, v: number, w: number) => {
    who = w;
    figPix = [];
    put(x, y, v);
    const got = figPix;
    figPix = null;
    return got;
  };
  const anchors = [...(opts.ornithopters?.count ? ornyAnchors(opts.ornithopters.sietch, opts.ornithopters.count) : []), ...(opts.orniAt ?? [])];
  if (anchors.length) {
    const orny = await files.sheet(vehicleInfo("ORNY").sheet);
    if (!orny) missing.push(vehicleInfo("ORNY").sheet);
    const art = orny ? vehicleArtOf("ORNY", orny.file) : null;
    if (art) anchors.slice(0, 16).forEach((a, n) => shown.push(drawVehicle(art, 0, a.x, a.y, vehicleInfo("ORNY").key, OWNER_VEHICLE - n, sinkAs)));
  }
  // the harvester near the place you left (loc_04D06), its dust plume behind it while it works
  const hv = opts.harvester;
  if (hv) {
    const mois = await files.sheet(vehicleInfo("HARVESTER").sheet);
    if (!mois) missing.push(vehicleInfo("HARVESTER").sheet);
    const art = mois ? vehicleArtOf("HARVESTER", mois.file) : null;
    const plume = hv.working && mois ? harvesterPlume(mois.file) : null;
    const a = harvesterAnchor(hv.k);
    if (plume) shown.push(drawVehicle(plume, 0, a.x, a.y, PLUME_KEY, OWNER_VEHICLE - 21, sinkAs));
    if (art) shown.push(drawVehicle(art, 0, a.x, a.y, vehicleInfo("HARVESTER").key, OWNER_VEHICLE - 20, sinkAs));
  }
  // figures standing in the view (rebuilt game only: someone met in the desert)
  figures.forEach((fig, n) => {
    const sp = pers?.sprites[2 * fig.look];
    if (!sp) return;
    const shrink = SHRINK[fig.flags & 7];
    who = OWNER_FIGURE - n;
    figPix = [];
    const w = Math.floor((sp.width * 256) / shrink);
    const h = Math.floor(((sp.height & 0xff) * 256) / shrink);
    blitSprite(sp, fig.x, fig.feet - h, fig.flags, figBlock || 0xe0, put);
    const q = fig.quest ? { spot: fig.quest, hdLook: questCharKey(fig.quest) } : {};
    shown.push({ owner: who, look: fig.look, slot: null, box: { x: fig.x, y: fig.feet - h, w, h }, mirror: (fig.flags & 0x10) !== 0, flipY: (fig.flags & 0x08) !== 0, pix: Int32Array.from(figPix), ...q });
    figPix = null;
  });
  return {
    index,
    drawn,
    owner,
    palette,
    room,
    roomDrawn,
    cmdOwner: null,
    slots: [],
    figures: shown,
    skyLit: true,
    paletteAt,
    salFile: "",
    sectionByte: null,
    location: null,
    roomNo: null,
    salSection: -1,
    sheet: null,
    backdrop: name,
    sky,
    shown: [],
    unplaced: [],
    missing,
    hdId: opts.hdId ?? null,
    mirrored: !!opts.mirror,
  };
}

/** RGBA pixels of a scene (undrawn pixels black, as the game clears the room); `empty`: without its characters and figures. */
export function sceneRgba(s: Scene, rows = 152, empty = false): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(ROOM_W * rows * 4));
  const index = empty ? s.room : s.index;
  const drawn = empty ? s.roomDrawn : s.drawn;
  for (let i = 0; i < ROOM_W * rows; i++) {
    const c = s.palette.get(drawn[i] ? index[i] : 0) ?? [0, 0, 0];
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  }
  return out;
}
