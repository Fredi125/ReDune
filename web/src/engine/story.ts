/**
 * The story's own bookkeeping, ported from DNCDPRG.EXE (CD v3.7; addresses
 * in the Cryogenic listing doc/DNCDPRG.lst): moving to the next chapter
 * (GameStage, DS:0x2A), what each chapter changes, locations appearing on
 * the map, the narrator's page in the book, charisma, and the two lists the
 * game keeps for later (messages for the communication room, characters with
 * news for you).
 */
import { locationName } from "../codecs/constants";
import { DIRS, roomRecordPtr } from "../codecs/roomGraph";
import { BOOK_ENTRY, type Ctx, entryPtr, NARRATOR, sayLine, scanLines } from "./lines";
import type { GameMemory } from "./memory";
import { setScene } from "./sceneQueue";

const LOCATIONS = 0xe4;
const LOCATION_SIZE = 28;
/** Troop records (27 bytes each) DS:0x8AA..0xFBB; +3 flags, +0x15 motivation. */
const TROOPS = 0x8aa;
const TROOPS_END = 0xfbb;

const hex = (n: number, w = 2) => "0x" + n.toString(16).toUpperCase().padStart(w, "0");

/** The character whose record holds DS:`ds` (0xFD8 + 16·id), for messages. */
function whose(ds: number): string {
  const names = ["Leto", "Jessica", "Thufir", "Duncan", "Gurney", "Stilgar", "Kynes", "Chani", "Harah"];
  return names[(ds - 0xfd8) >> 4] ?? `character ${(ds - 0xfd8) >> 4}`;
}

function locationLabel(ctx: Ctx, di: number): string {
  const { mem } = ctx;
  const n = (di - LOCATIONS) / LOCATION_SIZE;
  return mem.has(di, 2) ? `${locationName(mem.u8(di), mem.u8(di + 1))} (location ${n})` : `location ${n}`;
}

/**
 * set_game_phase @0x121F: only moves forward. The narrator adds a page to
 * the book (loc_0B17A), then the chapter's own changes run (the table @0x11E7,
 * one routine per multiple of 4 up to 0x6C).
 */
export function setGamePhase(ctx: Ctx, al: number): void {
  const { mem } = ctx;
  const from = mem.u8(0x2a);
  if (al <= from) return;
  mem.set8(0x2a, al);
  mem.set8(0xff, 0);
  ctx.effects.push({ text: `the story moves on: GameStage ${hex(from)} → ${hex(al)}`, rebuilt: true });
  bookMessage(ctx);
  const st = mem.u8(0x2a);
  if (st > 0x6c) return;
  if (st & 3) {
    ctx.effects.push({ text: `chapter ${hex(st)} isn't a multiple of 4: the original reads its routine from the middle of a word`, rebuilt: false });
    return;
  }
  CHAPTERS[st]?.(ctx);
}

/** GameStage + 1 (action 11 @0xA219). */
export function nextStage(ctx: Ctx): void {
  const { mem } = ctx;
  const from = mem.u8(0x2a);
  mem.set8(0x2a, from + 1);
  mem.set8(0xff, 0);
  ctx.effects.push({ text: `the story moves on: GameStage ${hex(from)} → ${hex(from + 1)}`, rebuilt: true });
  bookMessage(ctx);
  // loc_0100B: the day after the intro, Duncan is at the palace.
  if (mem.u8(0x2a) === 1) {
    mem.set8(0x100b, 1);
    ctx.effects.push({ text: "Duncan is now at the palace", rebuilt: true });
  }
}

/**
 * The narrator's next story page (loc_0B17A @0xB17A → loc_096B5 @0x96B5):
 * the first line of entry 135 not said yet whose condition holds is said
 * silently, so it lands in the book.
 */
export function bookMessage(ctx: Ctx): void {
  const start = entryPtr(ctx.mem, BOOK_ENTRY);
  const r = scanLines(ctx, NARRATOR, start, 0x80);
  if (r.found === null) return;
  const outerFormat = ctx.format;
  ctx.format = undefined;
  try {
    const line = sayLine(ctx, NARRATOR, BOOK_ENTRY, start, r.found, false);
    ctx.effects.push(...line.effects);
  } finally {
    ctx.format = outerFormat;
  }
}

/** loc_0425B @0x425B: a location appears on the map; finding the right one also moves the story on. */
export function discover(ctx: Ctx, di: number): void {
  const { mem } = ctx;
  if (!mem.has(di, LOCATION_SIZE) || !(mem.u8(di + 0x0a) & 0x80)) return;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0x7f);
  mem.set8(di + 0x0b, 0);
  ctx.effects.push({ text: `${locationLabel(ctx, di)} appears on the map`, rebuilt: true });
  if (mem.u8(di + 8) >= 0x20) return;
  mem.set8(0x27, mem.u8(0x27) + 1);
  if (mem.u16(di) === 0x0603) setGamePhase(ctx, 0x10);
}

/** The location whose finding moves the story to chapter 0x10 (Tuono-Harg: discover above): only the game finds it. */
export const storyPlace = (mem: GameMemory, l: { ds: number }) => mem.u16(l.ds) === 0x0603;

/**
 * A location goes on your map as loc_0425B writes it (discover: +0x0A bit
 * 0x80 off, +0x0B = 0, one more sietch found in DS:0x27), with no story
 * moved on: for the Save editor's Reveal and the Game tab, which write it
 * into a save or the running game. Not for storyPlace; false if it was
 * already found.
 */
export function revealPlace(mem: GameMemory, l: { ds: number }): boolean {
  const di = l.ds;
  if (!(mem.u8(di + 0x0a) & 0x80) || storyPlace(mem, l)) return false;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0x7f);
  mem.set8(di + 0x0b, 0);
  if (mem.u8(di + 8) < 0x20) mem.set8(0x27, (mem.u8(0x27) + 1) & 0xff);
  return true;
}

function discoverAll(ctx: Ctx, list: number[]): void {
  for (const di of list) discover(ctx, di);
}

/** increase_charisma_by_al @0x6F78: up to 0xC8; every 4 points also raise the troops' motivation (loc_06F56). */
export function increaseCharisma(ctx: Ctx, by: number): void {
  const { mem } = ctx;
  const ah = mem.u8(0x29);
  let al = (by + ah) & 0xff;
  if (al > 0xc8) al = 0xc8;
  mem.set8(0x29, al);
  ctx.effects.push({ text: `charisma ${ah} → ${al}`, rebuilt: true });
  const step = (((al & 0xfc) - (ah & 0xfc)) & 0xff) >> 2;
  if (!step) return;
  for (let si = TROOPS; si < TROOPS_END; si += 27) {
    if (mem.u8(si + 3) & 0xa0) continue;
    let m = (mem.u8(si + 0x15) + step) & 0xff;
    if (m > 0x64) m = 0x64;
    mem.set8(si + 0x15, m);
  }
}

/**
 * loc_026DA @0x26DA: a message for the communication room (the list at
 * DS:0x1179, count DS:0xC8, unread DS:0xC9; ten at most, the oldest drops).
 */
export function addMessage(ctx: Ctx, ax: number): void {
  const { mem } = ctx;
  let cl = mem.u8(0xc8);
  for (let i = 0; i < cl; i++) if (mem.u16(0x1179 + 2 * i) === ax) return;
  if (cl >= 10) {
    // loc_0272F: drop the oldest
    mem.set8(0xc8, mem.u8(0xc8) - 1);
    for (let i = 0; i < 9; i++) mem.set16(0x1179 + 2 * i, mem.u16(0x117b + 2 * i));
    mem.set16(0x1179 + 18, 0);
    cl = 9;
  }
  mem.set16(0x1179 + 2 * cl, ax);
  mem.set8(0xc8, mem.u8(0xc8) + 1);
  mem.set8(0xc9, mem.u8(0xc9) + 1);
  ctx.effects.push({ text: `a new message in the communication room (${hex(ax, 4)})`, rebuilt: true });
  if (mem.u8(0x2a) >= 0x38 && mem.u8(0x0b) !== 8) addNews(ctx, 0x201, 0);
}

/**
 * loc_029F0 @0x29F0: a character has news for you (the list at DS:0x1190:
 * a count, then words [kind | id<<8, location]; only once DS:0x0A bit 0 is set).
 */
export function addNews(ctx: Ctx, ax: number, di: number): void {
  const { mem } = ctx;
  if (!(mem.u8(0x0a) & 1)) return;
  let cl = mem.u8(0x1190);
  for (let i = 0; i < cl; i++) if (mem.u16(0x1191 + 4 * i) === ax && mem.u16(0x1193 + 4 * i) === di) return;
  if (cl >= 10) {
    dropNews(ctx);
    cl = 9;
  }
  mem.set8(0x1190, mem.u8(0x1190) + 1);
  mem.set16(0x1191 + 4 * cl, ax);
  mem.set16(0x1193 + 4 * cl, di);
}

/** loc_02A34 @0x2A34: drop the oldest piece of news. */
export function dropNews(ctx: Ctx): void {
  const { mem } = ctx;
  const n = (mem.u8(0x1190) - 1) & 0xff;
  mem.set8(0x1190, n);
  if (!n) mem.set8(0x118f, 0);
  for (let i = 0; i < 0x24; i++) mem.set8(0x1191 + i, mem.u8(0x1195 + i));
  for (let i = 0; i < 4; i++) mem.set8(0x1191 + 0x24 + i, 0);
}

/** loc_01771 @0x1771: a scripted scene starts (its script at CS:`script`, engine/scenes.ts). */
export function scene(ctx: Ctx, script: number): void {
  ctx.state.scene = true;
  setScene(ctx.mem, script);
  ctx.effects.push({ text: "a scene begins", rebuilt: true });
}

/** loc_05098's dx: your troops attacking the place (job 6, not lost). */
function attackers(mem: GameMemory, di: number): number {
  let n = 0;
  for (let id = mem.u8(di + 9), guard = 0; id && guard < 80; guard++) {
    const t = 0x8aa + 27 * (id - 1);
    if (!mem.has(t, 27)) break;
    if (!(mem.u8(t + 3) & 0x20) && !(mem.u8(t + 0x10) & 0x80) && mem.u8(t + 3) === 6) n++;
    id = mem.u8(t + 1);
  }
  return n;
}

/** Write a byte and say what it means. */
function put8(ctx: Ctx, ds: number, v: number, what: string) {
  ctx.mem.set8(ds, v);
  ctx.effects.push({ text: what, rebuilt: true });
}

/** A door the story opens: an exit byte 0x80|room in the palace's room table (DS:0x1225) loses its 0x80. */
function openDoor(ctx: Ctx, ds: number) {
  const { mem } = ctx;
  const b = mem.u8(ds);
  mem.set8(ds, b & 0x7f);
  if (!(b & 0x80)) return;
  const at = ds - roomRecordPtr(0x20, 1);
  const from = Math.floor(at / 5) + 1;
  const dir = DIRS[(at % 5) - 1] ?? "?";
  ctx.effects.push({ text: `a door opens in the palace: room ${from} (${dir}) → room ${b & 0x7f}`, rebuilt: true });
}

const moved = (ds: number, room: number) => `${whose(ds)} goes to room ${room} of the palace`;

/** loc_011CB: chapter 0x60: Chani is in room 2 of the Harkonnens' palace (location 2). */
export function chaniTaken(ctx: Ctx): void {
  const { mem } = ctx;
  mem.set8(0xff, 0);
  mem.set8(0x2a, 0x60);
  const di = 0x11c;
  mem.set16(0x1048, (mem.u8(di + 8) << 8) | 2);
  mem.set16(0x104a, ((((di - 0x100) / LOCATION_SIZE + 1) & 0xff) << 8) | 0x80);
  ctx.effects.push({ text: "Chani goes to room 2 of location 2", rebuilt: true });
}

/** The routines of set_game_phase's table @0x11E7, by chapter (stage). */
const CHAPTERS: Record<number, (ctx: Ctx) => void> = {
  // loc_01011: the communication room changes look, two locations appear, Jessica moves
  0x04: (ctx) => {
    const { mem } = ctx;
    mem.set8(0x122a, mem.u8(0x122a) - 1);
    ctx.effects.push({ text: "a palace room changes (room 2's look)", rebuilt: true });
    discoverAll(ctx, [0x218, 0x2dc]);
    put8(ctx, 0xfe8, 9, moved(0xfe8, 9));
  },
  // loc_01027
  0x08: (ctx) => openDoor(ctx, 0x122e),
  // loc_0102F
  0x0c: (ctx) => {
    openDoor(ctx, 0x124a);
    openDoor(ctx, 0x1247);
    ctx.mem.set16(0x121d, 0xffff);
    scene(ctx, 0x1321);
  },
  // loc_01045: Leto and Jessica move, a message
  0x10: (ctx) => {
    put8(ctx, 0xfd8, 5, moved(0xfd8, 5));
    put8(ctx, 0xfe8, 9, moved(0xfe8, 9));
    addMessage(ctx, 0x10b);
  },
  // loc_01053
  0x14: (ctx) => {
    put8(ctx, 0xfd8, 0x0a, moved(0xfd8, 0x0a));
    discoverAll(ctx, [0x34c, 0x368, 0x384]);
  },
  // loc_010A4
  0x1c: (ctx) => {
    openDoor(ctx, 0x1245);
    ctx.mem.set16(0x1217, 0xffff);
  },
  // loc_010B2
  0x20: (ctx) => put8(ctx, 0xffb, 1, "Thufir is back at the palace"),
  // loc_010B8
  0x28: (ctx) => discover(ctx, 0x800),
  // loc_010BE: Gurney, Thufir and Jessica take new places, charisma, five locations
  0x2c: (ctx) => {
    const { mem } = ctx;
    mem.set16(0x1154, mem.u16(2));
    mem.set16(0x1018, 0x2006);
    mem.set16(0xff8, 0x2008);
    mem.set16(0xffa, 0x180);
    mem.set8(0xfe8, 0x0a);
    mem.set16(0xfea, 0x180);
    mem.set16(0x1201, 0x109);
    ctx.effects.push({ text: "Gurney goes to room 6, Thufir to room 8, Jessica to room 10 of the palace", rebuilt: true });
    increaseCharisma(ctx, 0x14);
    mem.set8(0x0a, mem.u8(0x0a) | 0x10);
    discoverAll(ctx, [0x5ec, 0x5d0, 0x608, 0x640, 0x65c]);
  },
  // loc_01103
  0x30: (ctx) => {
    addNews(ctx, 4, 0);
    addMessage(ctx, 0x1409);
  },
  // loc_0110F
  0x34: (ctx) => {
    const { mem } = ctx;
    if (mem.u8(0xfe8) !== 8) {
      mem.set8(0xfe8, 0x0a);
      mem.set16(0xfea, 0x180);
      ctx.effects.push({ text: moved(0xfe8, 0x0a), rebuilt: true });
    }
    addMessage(ctx, 0x280a);
  },
  // loc_01127
  0x38: (ctx) => put8(ctx, 0xfdb, 0xff, "Leto is gone"),
  // loc_0112D
  0x40: (ctx) => ctx.mem.set8(0x1067, ctx.mem.u8(0x1067) | 2),
  // loc_01133
  0x44: (ctx) => discover(ctx, 0x3d8),
  // loc_01139
  0x48: (ctx) => {
    const { mem } = ctx;
    increaseCharisma(ctx, 0x0a);
    scene(ctx, 0x1313);
    mem.set8(0x1057, (mem.u8(0x1057) | 0x10) & 0xfd);
    mem.set8(0x1178, mem.u8(0x28) + 2);
    discoverAll(ctx, [0x3f4, 0x410, 0x3bc, 0x88c]);
  },
  // loc_01166
  0x4c: (ctx) => {
    const { mem } = ctx;
    mem.set8(0x1141, mem.u8(0x1141) + 1);
    mem.set8(0xfe8, 2);
    mem.set16(0xfea, 0x180);
    ctx.effects.push({ text: moved(0xfe8, 2), rebuilt: true });
    addNews(ctx, 0x105, 0);
  },
  // loc_0117B
  0x50: (ctx) => {
    const { mem } = ctx;
    mem.set8(0x0a, mem.u8(0x0a) | 0x40);
    increaseCharisma(ctx, 0x28);
    put8(ctx, 0xfe8, 9, moved(0xfe8, 9));
  },
  // loc_01188
  0x54: (ctx) => {
    openDoor(ctx, 0x1259);
    ctx.mem.set16(0x1211, 0xffff);
  },
  // loc_01196
  0x58: (ctx) => {
    const { mem } = ctx;
    mem.set8(0x0a, mem.u8(0x0a) | 0x20);
    scene(ctx, 0x12fb);
    discoverAll(ctx, [0x7e4, 0x790, 0x7ac, 0x854, 0x818]);
  },
  // loc_011B3
  0x5c: (ctx) => {
    const { mem } = ctx;
    put8(ctx, 0x1038, 5, "Kynes goes to room 5");
    mem.set8(0x11d1, mem.u8(0x11d1) + 0x0c);
    mem.set16(0x1156, (mem.u16(2) >> 4) + 3);
    mem.set8(0x1141, mem.u8(0x1141) + 1);
  },
  // loc_011CB: Chani is in the Harkonnens' palace (location 2)
  0x60: (ctx) => chaniTaken(ctx),
  // loc_01F13: Chani is held in the southernmost Harkonnen fortress of the
  // first seven regions none of yours is attacking (from location 3), and
  // the message about it
  0x64: (ctx) => {
    const { mem } = ctx;
    const s16 = (v: number) => (v << 16) >> 16;
    let best = -100;
    let si = 0;
    for (let di = 0x138; mem.has(di, LOCATION_SIZE); di += LOCATION_SIZE) {
      const lat = s16(mem.u16(di + 4));
      const held = mem.u8(di + 8) < 0x28 || !!(mem.u8(di + 0x0a) & 8);
      if (lat > best && !held && !attackers(mem, di)) {
        best = lat;
        si = di;
      }
      if (!mem.has(di + LOCATION_SIZE, 1) || mem.u8(di + LOCATION_SIZE) >= 8) break;
    }
    if (!si) si = 0x100;
    mem.set16(0x1048, (mem.u8(si + 8) << 8) | 3);
    mem.set16(0x104a, ((((si - 0x100) / LOCATION_SIZE + 1) & 0xff) << 8) | 0x80);
    mem.set16(0xf2, (mem.u8(si) << 8) | mem.u8(si + 1));
    ctx.effects.push({ text: `Chani is held in ${locationName(mem.u8(si), mem.u8(si + 1))}`, rebuilt: true });
    addMessage(ctx, 0x2b0a);
  },
};
