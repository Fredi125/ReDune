/**
 * Where the player is, who is around, and walking between rooms, ported from
 * DNCDPRG.EXE (CD v3.7, addresses in the Cryogenic listing doc/DNCDPRG.lst).
 *
 *   DS:4  word  dl = room (1-based), dh = the location's kind (appearance byte)
 *   DS:6  word  bl = 0x80 inside a location, bh = location number
 *   DS:0x114E   pointer to the location record, DS:0xE4 + 28 * number (0x8F0)
 *
 * Location records (28 bytes, DS:0x100 for number 1, up to a byte 0xFF):
 *   +0 region, +1 subregion (the name), +2/+4 map position, +8 kind,
 *   +0x0A status (0x10 = visited).
 * Character records (16 × 16 bytes at DS:0xFD8):
 *   +0 word = DS:4 and +2 word = DS:6 of where they are, +0x0E id, +0x0F flags.
 */
import { CHARACTER_NAMES, locationName } from "../codecs/constants";
import { decodeExit, DIRS, type Dir, roomRecordPtr, roomView, salFileForType, staticRoomRecord } from "../codecs/roomGraph";
import { DS_SAVED, EXTRA_FIRST, type GameMemory } from "./memory";
import { placeRoomTroops } from "./roomTroops";
import { STATION_KIND, stationRoomRecord } from "./stationLayout";

export const LOCATION_BASE = 0xe4;
export const LOCATION_SIZE = 28;
export const CHARACTERS = 0xfd8;
export const CHARACTER_SIZE = 16;
export const CHARACTER_COUNT = 16;

export interface Place {
  inside: boolean;
  room: number;
  kind: number;
  location: number;
}

export function place(mem: GameMemory): Place {
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  return { inside: (bx & 0xff) === 0x80, room: dx & 0xff, kind: dx >> 8, location: bx >> 8 };
}

export interface LocationRec {
  n: number;
  ds: number;
  region: number;
  subregion: number;
  name: string;
  kind: number;
  status: number;
}

/** Location `n`: 1.. from the game's table, EXTRA_FIRST.. a place from a pack (engine/places.ts). */
export function location(mem: GameMemory, n: number): LocationRec | null {
  const ds = LOCATION_BASE + LOCATION_SIZE * n;
  const extra = n >= EXTRA_FIRST;
  if (extra ? n - EXTRA_FIRST >= mem.extraNames.length : n < 1 || !mem.has(ds, LOCATION_SIZE) || mem.u8(ds) === 0xff) return null;
  if (!extra && tableEnd(mem) <= n) return null;
  const region = mem.u8(ds);
  const subregion = mem.u8(ds + 1);
  const name = extra ? mem.extraNames[n - EXTRA_FIRST] : locationName(region, subregion);
  return { n, ds, region, subregion, name, kind: mem.u8(ds + 8), status: mem.u8(ds + 0x0a) };
}

/**
 * The number of the table's end marker, 71 in every game: the byte 0xFF
 * (@0x01C3; elsewhere `cmp word ptr [si], 0FFh` with the byte sign-extended,
 * i.e. the word 0xFFFF that DS:0x8A8 holds).
 */
function tableEnd(mem: GameMemory): number {
  for (let n = 1; ; n++) {
    const ds = LOCATION_BASE + LOCATION_SIZE * n;
    if (!mem.has(ds, 2) || mem.u8(ds) === 0xff) return n;
  }
}

/** The game's locations, then the packs' places. */
export function locations(mem: GameMemory): LocationRec[] {
  const out: LocationRec[] = [];
  const end = tableEnd(mem);
  for (let n = 1; n < end; n++) {
    const l = location(mem, n);
    if (l) out.push(l);
  }
  for (let n = EXTRA_FIRST; n < EXTRA_FIRST + mem.extraNames.length; n++) out.push(location(mem, n)!);
  return out;
}

export interface Character {
  index: number;
  ds: number;
  id: number;
  name: string;
  where: Place;
  flags: number;
}

export const characterName = (id: number) => CHARACTER_NAMES[id] ?? `character ${id}`;

export function characters(mem: GameMemory): Character[] {
  const out: Character[] = [];
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const ds = CHARACTERS + CHARACTER_SIZE * i;
    const dx = mem.u16(ds);
    const bx = mem.u16(ds + 2);
    const id = mem.u8(ds + 0x0e);
    out.push({
      index: i,
      ds,
      id,
      name: characterName(id),
      where: { inside: (bx & 0xff) === 0x80, room: dx & 0xff, kind: dx >> 8, location: bx >> 8 },
      flags: mem.u8(ds + 0x0f),
    });
  }
  return out;
}

/**
 * The characters in the player's room, in the order the game finds them
 * (loc_03093 @0x3093: those not following first, then followers, flag 0x40),
 * and the mask it draws: DS:0x12 (everyone here) xor DS:0x10 (sal_read_position_markers
 * @0x3D83), so followers walking with the player aren't drawn.
 */
export function inRoom(mem: GameMemory): { list: Character[]; present: number; drawn: number } {
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  const all = characters(mem).filter((c) => mem.u16(c.ds) === dx && mem.u16(c.ds + 2) === bx);
  const list = [...all.filter((c) => !(c.flags & 0x40)), ...all.filter((c) => c.flags & 0x40)];
  let present = 0;
  for (const c of list) present |= (1 << c.id) & 0xffff;
  return { list, present, drawn: (present ^ mem.u16(0x10)) & 0xffff };
}

/**
 * The troops seated in the room you're in (loc_03127 @0x3127: loc_06603
 * walks the place's troop chain, +9 then each troop's +1, and loc_0316E
 * seats each one). A troop sits in room 2; one not counted (+3 bit 0x20) in
 * room 3 of a fortress (place kind ≥ 0x28); a Fremen troop in room 1 while
 * there's a battle (DS:0x2B); a Harkonnen troop that is counted nowhere.
 * Harkonnens give the captain (character 12, DS:0x4768), a troop not yet
 * yours (+3 ≥ 0x80) the Fremen chief (14, DS:0x4756), yours the troop
 * leaders (15, DS:0x4758 + 2n, n = a count & 7: the game keeps eight; troop
 * 3, DS:0x8E0, also sets DS:0x476B = n + 1). Those DS words aren't saved, so
 * this is worked out again from the place whenever it's needed.
 */
export interface Seating {
  /** the troops' records (DS) */
  captain: number | null;
  chief: number | null;
  leaders: number[];
}
const TROOP_DS = (id: number) => 0x8aa + 27 * (id - 1);
export function roomSeating(mem: GameMemory): Seating {
  const out: Seating = { captain: null, chief: null, leaders: [] };
  const p = place(mem);
  const di = mem.u16(0x114e);
  if (!p.inside || !mem.has(di, 10)) return out;
  const slots: number[] = [];
  let count = 0;
  let id = mem.u8(di + 9);
  for (let guard = 0; id && guard < 68; guard++) {
    const si = TROOP_DS(id);
    if (!mem.has(si, 27)) break;
    const al = mem.u8(si + 3);
    const hark = (mem.u8(si + 0x10) & 0x80) !== 0;
    let ah = 2;
    let seat = true;
    if (al & 0x20) {
      if (mem.u8(di + 8) >= 0x28) ah = 3;
    } else if (hark) seat = false;
    else if (mem.u8(0x2b)) ah = 1;
    if (seat && ah === p.room) {
      if (hark) out.captain = si;
      else if (al >= 0x80) out.chief = si;
      else {
        const n = count & 7;
        count = n + 1;
        slots[n] = si;
      }
    }
    id = mem.u8(si + 1);
  }
  out.leaders = slots.slice(0, count);
  return out;
}

/**
 * Seat them (the writes of loc_03127): characters 12–15 out of the way
 * (+2 = 0x7F80), then at your room: the captain (his +0x0F bit 0x10 from
 * the troop's +3, DS:0xEE = 0, DS:0xED = 0xFF or the troop's +0x15), the
 * chief, the leader (where the last one seated stands), and in a smuggler's
 * village (kind 0x21) the smuggler. The game then meets the smuggler
 * (loc_02318: smuggler.ts `meetSmuggler`, which talking to him runs) and
 * fills the place's talk variables (loc_0331E: troopTalk.ts, run on talking).
 */
export function seatCharacters(mem: GameMemory): Seating {
  for (const rec of [0x1098, 0x10a8, 0x10b8, 0x10c8]) mem.set16(rec + 2, 0x7f80);
  const s = roomSeating(mem);
  const p = place(mem);
  const di = mem.u16(0x114e);
  if (!p.inside || !mem.has(di, 10)) return s;
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  const sit = (rec: number) => {
    mem.set16(rec, dx);
    mem.set16(rec + 2, bx);
  };
  if (s.captain !== null) {
    const al = mem.u8(s.captain + 3) & 0x10;
    mem.set8(0x1098 + 0x0f, (mem.u8(0x1098 + 0x0f) & 0xef) | al);
    mem.set16(0xee, 0);
    mem.set8(0xed, al ? 0xff : mem.u8(s.captain + 0x15));
    sit(0x1098);
  }
  if (s.chief !== null) sit(0x10b8);
  if (s.leaders.length) sit(0x10c8);
  if (mem.u8(di + 8) === 0x21) sit(0x10a8);
  return s;
}

/**
 * The look a Fremen is drawn with (loc_09123 @0x9123): the chief (14) by his
 * troop, a leader (15, the n-th seated) by his, as 0x0E + troop id % 3
 * (0x0E blue: troops 3, 6, 9…; 0x0F brown: 1, 4, 7…; 0x10 green: 2, 5, 8…;
 * FRM1/FRM2/FRM3 for the close-ups). At the end (GameStage 0xC8) the
 * leaders keep 0x0F. Null: no troop seated for him here.
 */
export function fremenLook(mem: GameMemory, id: number, s: Seating = roomSeating(mem)): number | null {
  if (id === 0x0e) return s.chief !== null ? troopLook(mem.u8(s.chief)) : null;
  if (mem.u8(0x2a) === 0xc8) return 0x0f;
  const si = s.leaders[id - 0x0f];
  return si !== undefined ? troopLook(mem.u8(si)) : null;
}
/** 0x0E + troop id % 3 (loc_09123). */
export const troopLook = (troopId: number) => 0x0e + (troopId % 3);
/** The face of a troop's man in his look's close-ups, from 1 (loc_09155: FRM1 has 15, FRM2 and FRM3 17). */
export const troopFace = (troopId: number) => 1 + (Math.floor(troopId / 3) % (troopId % 3 ? 0x11 : 0x0f));

/**
 * Set the room up the way entering it does (loc_03093): the troops' people
 * put in it (loc_03127, engine/roomTroops.ts, which also meets the smuggler
 * and fills the talk variables), then the characters here noted (DS:0x12).
 */
export function markPresent(mem: GameMemory): void {
  placeRoomTroops(mem);
  mem.set16(0x12, inRoom(mem).present);
}

export type Way =
  | { kind: "none" }
  | { kind: "room"; room: number }
  /** 0x80 | room: a door the story opens later */
  | { kind: "locked"; room: number }
  /** out into the desert on foot (exit 0xFC–0xFF: engine/desert.ts stepOut) */
  | { kind: "outside"; exit: number };

/** The current room's record [section, up, right, down, left], live from the save where it holds it. */
export function roomRecord(mem: GameMemory, kind: number, room: number): Uint8Array | null {
  if (room < 1) return null;
  // the old testing station keeps its own rooms in the save (station.ts)
  const own = kind === STATION_KIND ? stationRoomRecord(mem, room) : null;
  if (own) return own;
  const ptr = roomRecordPtr(kind, room);
  if (ptr + 5 <= DS_SAVED) return Uint8Array.from({ length: 5 }, (_, i) => mem.u8(ptr + i));
  return staticRoomRecord(ptr);
}

export interface RoomInfo {
  salFile: string;
  sectionByte: number;
  salSection: number;
  sheet: string | null;
  ways: Record<Dir, Way>;
}

export function roomInfo(mem: GameMemory): RoomInfo | null {
  const p = place(mem);
  if (!p.inside) return null;
  const rec = roomRecord(mem, p.kind, p.room);
  if (!rec) return null;
  const v = roomView(rec[0]);
  const ways = {} as Record<Dir, Way>;
  DIRS.forEach((d, i) => {
    const e = decodeExit(rec[i + 1]);
    ways[d] =
      e.kind === "room" ? (e.locked ? { kind: "locked", room: e.room } : { kind: "room", room: e.room }) : e.kind === "outside" ? { kind: "outside", exit: rec[i + 1] } : e;
  });
  return { salFile: salFileForType(p.kind), sectionByte: rec[0], salSection: v.salSection, sheet: v.sheet, ways };
}

/**
 * Walk through an exit (ui_click_move_room @0x3F27, the inside branch): the
 * first step inside a location marks it visited (+0x0A |= 0x10) and counts a
 * sietch in DS:0x25, the characters following you come along (loc_040C3
 * @0x40C3: records with flag 0x40 take the new DS:4 / DS:6), then the room
 * changes (DS:4, DS:0x0B/0x0D = this and the previous room, DS:0x0C).
 * In between, the characters in the room may stop you (DS:0x23 = 1): that's
 * events.ts `tryWalk`; this walks without asking.
 */
export function walk(mem: GameMemory, dir: Dir, autosave?: Autosave): boolean {
  const room = beginWalk(mem, dir, autosave);
  if (room === null) return false;
  finishWalk(mem, room);
  return true;
}

/**
 * The game saves by itself as you walk in (create_save_cl @0xB389): log 3,
 * LAST ENTERING INTO A PLACE, on every step from a place's outside (DS:0x0B =
 * 1: @0x3F72), and log 4, LAST ENTERING NEW SIETCH, the first time you walk
 * on at a place (@0x3F88). engine/logs.ts keeps them.
 */
export type Autosave = (log: 2 | 3) => void;

/** The first half of a step: the visited flags and DS:0x0C = the room you're heading for. */
export function beginWalk(mem: GameMemory, dir: Dir, autosave?: Autosave): number | null {
  // loc_02FFB: nobody walks in the middle of a battle
  if (mem.u8(0x2b)) return null;
  const info = roomInfo(mem);
  const way = info?.ways[dir];
  if (!way || way.kind !== "room") return null;
  const p = place(mem);
  if (mem.u8(0x0b) === 1) autosave?.(2);
  mem.set8(0x26, 0);
  const loc = LOCATION_BASE + LOCATION_SIZE * p.location;
  if (mem.has(loc, LOCATION_SIZE) && !(mem.u8(loc + 0x0a) & 0x10)) {
    mem.set8(loc + 0x0a, mem.u8(loc + 0x0a) | 0x10);
    if (p.kind < 0x20) mem.set8(0x25, mem.u8(0x25) + 1);
    mem.set8(0x26, 0xff);
    autosave?.(3);
  }
  mem.set8(0x0c, way.room);
  return way.room;
}

/** The second half (@0x3FCA, loc_04057): DS:0x23 = 5, the followers come along, the room changes. */
export function finishWalk(mem: GameMemory, room: number): void {
  mem.set8(0x23, 5);
  const dx = (mem.u16(4) & 0xff00) | room;
  const bx = mem.u16(6);
  for (const c of characters(mem))
    if (c.flags & 0x40) {
      mem.set16(c.ds, dx);
      mem.set16(c.ds + 2, bx);
    }
  mem.set8(4, room);
  mem.set8(0x0d, mem.u8(0x0b));
  mem.set8(0x0b, room);
  markPresent(mem);
}

/** Game time DS:2: hour 0–15, and the day the game shows (a day starts at hour 13). */
export function gameTime(mem: GameMemory): { raw: number; hour: number; day: number } {
  const raw = mem.u16(2);
  return { raw, hour: raw & 15, day: (raw + 3) >> 4 };
}
