/**
 * Draw the player's room the way the game does, characters included.
 *
 * Room: the record's section of the location's SAL file with its furniture
 * sheet (resource 0x13 + nibble), or, for a location's view from outside,
 * the backdrop the game picks (loc_0380C @0x380C: resource [DS:0x1972 + kind]
 * + 0 when inside; villages take VIL1..6 by region). Sky-lit rooms take
 * their colours from SKYDN.HSQ by the time of day.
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
import { skyPalette, skyPaletteId } from "../codecs/sky";
import { OUTSIDE_BACKDROPS } from "../codecs/roomGraph";
import { blitSprite, drawBackdrop, drawLine, fillPolygon, type PixelSink, ROOM_H, ROOM_W } from "../game/roomRender";
import type { GameMemory } from "./memory";
import { inRoom, location, place, roomInfo } from "./world";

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

export interface Scene {
  /** palette index per pixel, 320×200 (the room is the top 152 rows) */
  index: Uint8Array;
  drawn: Uint8Array;
  /** which character (record index) drew a pixel, else OWNER_ROOM / OWNER_NONE */
  owner: Int16Array;
  palette: Map<number, RGB>;
  /** files used, for the UI */
  salFile: string;
  salSection: number;
  sheet: string | null;
  backdrop: string | null;
  sky: number | null;
  /** characters drawn, and the ones in the room without a slot to stand in */
  shown: number[];
  unplaced: number[];
  /** what's missing from the player's game files */
  missing: string[];
}

/** Which outside picture a location's first room shows while the player is inside it. */
export function outsideBackdrop(salFile: string, kind: number, region: number): string | null {
  if (salFile === "VILG.SAL") return `VIL${Math.min(6, (region >> 1) + 1)}.HSQ`;
  const list = kind >= 0x30 ? OUTSIDE_BACKDROPS["HARK.SAL#0x30"] : OUTSIDE_BACKDROPS[salFile];
  return list?.[0] ?? null;
}

/** The look (PERS sprite pair) a character is drawn with. */
export function characterLook(mem: GameMemory, id: number): { look: number; dy: number } {
  let look = Math.min(id, 0x0f);
  let dy = 0;
  const stage = mem.u8(0x2a);
  if (look === 4 && stage >= 0x15 && stage < 0x20) {
    look = 0x11;
    dy = 0x35;
  }
  if (look === 0x0c && mem.u8(0x10a7) & 0x10) look = 0x12;
  return { look, dy };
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
  return slots;
}

export async function renderScene(mem: GameMemory, files: SceneFiles): Promise<Scene | null> {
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
  // sky-lit rooms, the room's sheet on top.
  const palette = new Map<number, RGB>([[0, [0, 0, 0]]]);
  pers?.file.palette.forEach((v, k) => palette.set(k, v));
  const skyLit = !info.sheet || (info.salFile === "PALACE.SAL" && p.room === 5);
  let sky: number | null = null;
  if (skyLit) {
    const skydn = await files.sheet("SKYDN.HSQ");
    if (!skydn) missing.push("SKYDN.HSQ");
    else {
      const t = mem.u16(2);
      sky = skyPaletteId(t & 15, (t >> 4) & 7);
      skyPalette(skydn.file, sky)?.forEach((v, k) => palette.set(k, v));
    }
  }
  sheet?.file.palette.forEach((v, k) => palette.set(k, v));

  const index = new Uint8Array(ROOM_W * ROOM_H);
  const drawn = new Uint8Array(ROOM_W * ROOM_H);
  const owner = new Int16Array(ROOM_W * ROOM_H).fill(OWNER_NONE);
  let who = OWNER_ROOM;
  const put: PixelSink = (x, y, v) => {
    if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
    const i = y * ROOM_W + x;
    index[i] = v & 0xff;
    drawn[i] = 1;
    owner[i] = who;
  };
  const shown: number[] = [];
  const slots = section ? characterSlots(mem, section.spriteSlots) : [];
  if (backdrop) drawBackdrop(backdrop, put);
  if (section) {
    for (const cmd of section.commands) {
      if (cmd.type === "polygon") fillPolygon(cmd, put);
      else if (cmd.type === "rect_fill") drawLine(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.header & 0xff, put);
    }
    let next = slots.length - 1;
    for (const cmd of section.commands) {
      if (cmd.type !== "sprite") continue;
      who = OWNER_ROOM;
      if (cmd.spriteIndex > 0) {
        const sp = sheet?.sprites[cmd.spriteIndex];
        if (sp) blitSprite(sp, cmd.x, cmd.y, cmd.flags, cmd.paletteOffset, put);
        continue;
      }
      const rec = next >= 0 ? slots[next] : null;
      next--;
      if (rec === null || !pers) continue;
      const id = mem.u8(0xfd8 + 16 * rec + 0x0e);
      const { look, dy } = characterLook(mem, id);
      who = rec;
      for (const s of [pers.sprites[2 * look], pers.sprites[2 * look + 1]]) if (s) blitSprite(s, cmd.x, cmd.y + dy, cmd.flags, cmd.paletteOffset, put);
      shown.push(rec);
    }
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
    salFile: info.salFile,
    salSection: info.salSection,
    sheet: info.sheet,
    backdrop: backdropName,
    sky,
    shown,
    unplaced,
    missing,
  };
}

/** Someone standing in a view: a PERS look, feet at (x, feet), flags as a SAL sprite's (0x10 mirror, & 7 shrink). */
export interface ViewFigure {
  look: number;
  x: number;
  feet: number;
  flags: number;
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
export async function renderView(mem: GameMemory, files: SceneFiles, name: string, figures: ViewFigure[] = []): Promise<Scene> {
  const missing: string[] = [];
  const file = await files.sheet(name);
  if (!file) missing.push(name);
  const palette = new Map<number, RGB>([[0, [0, 0, 0]]]);
  const pers = figures.length ? await files.sheet("PERS.HSQ") : null;
  if (figures.length && !pers) missing.push("PERS.HSQ");
  const skydn = await files.sheet("SKYDN.HSQ");
  let sky: number | null = null;
  if (!skydn) missing.push("SKYDN.HSQ");
  else {
    const t = mem.u16(2);
    sky = skyPaletteId(t & 15, (t >> 4) & 7);
    skyPalette(skydn.file, sky)?.forEach((v, k) => palette.set(k, v));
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
  const index = new Uint8Array(ROOM_W * ROOM_H);
  const drawn = new Uint8Array(ROOM_W * ROOM_H);
  const owner = new Int16Array(ROOM_W * ROOM_H).fill(OWNER_NONE);
  let who = OWNER_ROOM;
  const put: PixelSink = (x, y, v) => {
    if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
    const i = y * ROOM_W + x;
    index[i] = v & 0xff;
    drawn[i] = 1;
    owner[i] = who;
  };
  const pic = file?.sprites[0];
  if (pic) drawBackdrop(pic, put);
  // figures standing in the view (rebuilt game only: someone met in the desert)
  figures.forEach((fig, n) => {
    const sp = pers?.sprites[2 * fig.look];
    if (!sp) return;
    const shrink = SHRINK[fig.flags & 7];
    who = OWNER_FIGURE - n;
    blitSprite(sp, fig.x, fig.feet - Math.floor((sp.height * 256) / shrink), fig.flags, figBlock || 0xe0, put);
  });
  return { index, drawn, owner, palette, salFile: "", salSection: -1, sheet: null, backdrop: name, sky, shown: [], unplaced: [], missing };
}

/** RGBA pixels of a scene (undrawn pixels black, as the game clears the room). */
export function sceneRgba(s: Scene, rows = 152): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(new ArrayBuffer(ROOM_W * rows * 4));
  for (let i = 0; i < ROOM_W * rows; i++) {
    const c = s.palette.get(s.drawn[i] ? s.index[i] : 0) ?? [0, 0, 0];
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = 255;
  }
  return out;
}
