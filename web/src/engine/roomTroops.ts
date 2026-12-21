/**
 * The troops' people in the room you're in (loc_03127 @0x3127, run with the
 * room's menu, loc_03093, on every room entry and after each talk): every
 * troop at the place (its +9, then each one's +1, loc_06603) whose people
 * stand in this room (loc_0316E) puts a character there:
 *
 * * one of yours (+3 < 0x80): the Fremen chief, character 15 (DS:0x10C8),
 *   its troop in the next of 8 slots of DS:0x4758 ([476Ah] & 7; a ninth
 *   starts again at the first); the prospectors (troop 3, DS:0x8E0) note
 *   their slot + 1 in DS:0x476B;
 * * a Fremen troop not with you yet: character 14 (DS:0x10B8), its troop in
 *   DS:0x4756 (the last one found);
 * * a Harkonnen troop (+0x10 bit 7): their captain, character 12
 *   (DS:0x1098), in chains when +3 & 0x10 (his flags +0x0F bit 4), DS:0xED =
 *   0xFF then, else the troop's +0x15; DS:0xEE = 0.
 *
 * The room: 2 (the fortresses' 3 for troops with +3 & 0x20), 1 for your own
 * Fremen while the Harkonnens raid the place (DS:0x2B); a Harkonnen troop
 * without 0x20 isn't shown. Characters 12–15 go nowhere first (+2 =
 * 0x7F80). In a smuggler's village (kind 0x21) he's in the room too
 * (character 13) and you meet him (loc_02318), then the place's talk
 * variables are set (loc_0331E).
 *
 * The menu (loc_030CA): character 15's line "Fremen Chief" (0x87) is the
 * first slot's, then one more line per slot, 0x88 "2nd Fremen Chief" …
 * 0x8E "8th Fremen Chief"; from GameStage 5 the prospectors' slot says
 * 0x8F "Prospector Chief". Each has a figure of his own: character 15 for
 * the first, the others seated as ids 0x10, 0x11… after the room's
 * characters (sal_read_position_markers @0x3DD4, [476Ah] − 1 of them) and
 * drawn as leader id − 0x0F (loc_03D2F, DS:0x476C). Picking a line
 * (loc_0937E): the slot's troop goes to DS:0x476C, Chani's news is checked
 * (loc_01EBE) and the talk's variables come from the troop (loc_031F6);
 * then character 15 talks. The Fremen (14) talk with DS:0x4756's troop
 * (loc_09373).
 *
 * GIVE ORDERS TO TROOP in the chief's talk menu (0x5A03): the talk ends, the
 * map opens on you without its info box, the slot's troop is picked
 * (loc_08685) with DS:0x46F3 set, so NO MORE ORDERS (0x52 in place of CUT
 * CONTACT, loc_0780A) and a click on the map away from a troop (loc_08763)
 * bring you back to the room (loc_0186B).
 *
 * DS:0x4756…0x476C and DS:0x46F3 are past the saved data: the list is
 * worked out from the troops each time it's needed (the game makes it again
 * on every room entry, after each talk and on loading), the picked slot and
 * DS:0x46F3 are kept here per memory image.
 */
import type { GameMemory } from "./memory";
import type { Ctx } from "./lines";
import { setGamePhase } from "./story";
import { meetSmuggler } from "./smuggler";
import { placeVars, PROSPECTORS, troopDs, troopsAt, troopVars } from "./troopTalk";
import { CHARACTERS, CHARACTER_SIZE, LOCATION_BASE, LOCATION_SIZE } from "./world";

/** Character 12, the Harkonnen captain. */
export const CAPTAIN = 0x0c;
/** Character 13, the smuggler. */
const SMUGGLER_ID = 0x0d;
/** Character 14, a Fremen troop's chief not with you yet. */
export const FREMEN = 0x0e;
/** Character 15, the chief of one of your troops. */
export const CHIEF = 0x0f; // troopTalk.ts TROOP_LEADER (a literal: the modules import each other)
/** COMMAND 0x87 "Fremen Chief" (0x78 + 15), 0x88 "2nd Fremen Chief" … */
export const CHIEF_STR = 0x87;
/** COMMAND 0x8F "Prospector Chief" */
export const PROSPECTOR_CHIEF_STR = 0x8f;
/** A character's +2 when he's nowhere (loc_03127). */
const NOWHERE = 0x7f80;
const SLOTS = 8;

const record = (id: number) => CHARACTERS + CHARACTER_SIZE * id;

export interface RoomTroops {
  /** DS:0x4758: your troops whose chief is here, by slot (a ninth overwrites the first) */
  chiefs: number[];
  /** DS:0x476B: the prospectors' slot + 1 (0: not here) */
  prospectors: number;
  /** DS:0x4756: the troop of the Fremen not with you yet (0: none) */
  fremen: number;
  /** DS:0x4768: the Harkonnen troop whose captain is here (0: none) */
  captain: number;
}

const none = (): RoomTroops => ({ chiefs: [], prospectors: 0, fremen: 0, captain: 0 });

/** loc_0316E: the room a troop's people stand in at place `di`, or null when they don't show. */
function troopRoom(mem: GameMemory, t: number, di: number): number | null {
  if (mem.u8(t + 3) & 0x20) return mem.u8(di + 8) >= 0x28 ? 3 : 2;
  if (mem.u8(t + 0x10) & 0x80) return null;
  return mem.u8(0x2b) ? 1 : 2;
}

/** The place you're inside (DS:0x114E), or 0 outside (DS:6's low byte isn't 0x80). */
function placeInside(mem: GameMemory): number {
  if (mem.u8(6) !== 0x80) return 0;
  const di = mem.u16(0x114e);
  if (di < LOCATION_BASE || !mem.has(di, LOCATION_SIZE)) return 0;
  return di;
}

/** loc_03127's walk over the place's troops, `put` for each one shown in this room. */
function walkTroops(mem: GameMemory, put?: (id: number, t: number) => void): RoomTroops {
  const out = none();
  const di = placeInside(mem);
  if (!di) return out;
  const room = mem.u8(4);
  const slots: number[] = [];
  let n = 0;
  for (const t of troopsAt(mem, di)) {
    if (troopRoom(mem, t, di) !== room) continue;
    if (mem.u8(t + 0x10) & 0x80) {
      out.captain = t;
      put?.(CAPTAIN, t);
    } else if (mem.u8(t + 3) >= 0x80) {
      out.fremen = t;
      put?.(FREMEN, t);
    } else {
      n &= SLOTS - 1;
      slots[n] = t;
      if (t === troopDs(PROSPECTORS)) out.prospectors = n + 1;
      n++;
      put?.(CHIEF, t);
    }
  }
  out.chiefs = slots.slice(0, n);
  return out;
}

const state = new WeakMap<GameMemory, { slot: number; fromRoom: boolean; pick: number }>();
function st(mem: GameMemory) {
  let s = state.get(mem);
  if (!s) state.set(mem, (s = { slot: 0, fromRoom: false, pick: 0 }));
  return s;
}

/** Who of the troops at the place you're in stands in this room (DS:0x4756…0x476B). */
export function roomTroops(mem: GameMemory): RoomTroops {
  return walkTroops(mem);
}

/** loc_03127: put the troops' people in the room you've walked into (characters 12–15) and meet the smuggler. */
export function placeRoomTroops(mem: GameMemory): RoomTroops {
  for (const id of [CHIEF, FREMEN, SMUGGLER_ID, CAPTAIN]) mem.set16(record(id) + 2, NOWHERE);
  const di = placeInside(mem);
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  const r = walkTroops(mem, (id, t) => {
    const si = record(id);
    if (id === CAPTAIN) {
      const chained = mem.u8(t + 3) & 0x10;
      mem.set8(si + 0x0f, (mem.u8(si + 0x0f) & 0xef) | chained);
      mem.set16(0xee, 0);
      mem.set8(0xed, chained ? 0xff : mem.u8(t + 0x15));
    }
    mem.set16(si, dx);
    mem.set16(si + 2, bx);
  });
  if (di) {
    if (mem.u8(di + 8) === 0x21) {
      mem.set16(record(SMUGGLER_ID), dx);
      mem.set16(record(SMUGGLER_ID) + 2, bx);
      meetSmuggler(mem, di);
    }
    placeVars(mem, di);
  }
  st(mem).slot = 0;
  return r;
}

/** One line of the room's menu for character 15: its string and slot. */
export interface ChiefLine {
  str: number;
  slot: number;
}

/** loc_030CA / loc_030FE: character 15's lines in the room's menu, one per slot. */
export function chiefLines(mem: GameMemory): ChiefLine[] {
  const r = roomTroops(mem);
  const out: ChiefLine[] = r.chiefs.map((_, slot) => ({ str: CHIEF_STR + slot, slot }));
  if (mem.u8(0x2a) >= 5 && r.prospectors && r.prospectors <= out.length) out[r.prospectors - 1].str = PROSPECTOR_CHIEF_STR;
  return out;
}

/** loc_0937E: the slot a chief's line stands for (0x8F: the prospectors'; past the list: the first). */
export function slotOfLine(mem: GameMemory, str: number): number {
  let al = (str - CHIEF_STR) & 0xff;
  if (al >= 9) al = 0;
  if (al === 8) al = roomTroops(mem).prospectors ? roomTroops(mem).prospectors - 1 : 0;
  return al;
}

/** DS:0x476C: the chief picked in the room's menu (his slot). */
export const chiefSlot = (mem: GameMemory) => st(mem).slot;

/** The troop of the chief in slot `slot` (0: none). */
export function chiefTroop(mem: GameMemory, slot = chiefSlot(mem)): number {
  return roomTroops(mem).chiefs[slot] ?? 0;
}

/**
 * Picking someone in the room's menu: for the chiefs (loc_0937E) the slot's
 * troop and its talk variables (loc_01EBE, loc_031F6), for the Fremen
 * (loc_09373) DS:0x4756's. Returns the troop (0: none).
 */
export function chooseTroopPerson(mem: GameMemory, id: number, slot = 0, ctx?: Ctx): number {
  const r = roomTroops(mem);
  let t = 0;
  if (id === CHIEF) {
    st(mem).slot = slot;
    t = r.chiefs[slot] ?? 0;
    // loc_01EBE: a troop that told of Chani's disappearance moves the story on
    if (t && ctx && mem.u16(t + 0x12) & 0x800 && ((mem.u8(0x2a) - 0x60) & 0xff) < 4) setGamePhase(ctx, 0x64);
  } else if (id === FREMEN) t = r.fremen;
  if (t) troopVars(mem, t);
  return t;
}

/**
 * 0x5A03, GIVE ORDERS TO TROOP: DS:0x46F3 set and the chief's troop to be
 * picked when the map opens (DS:0x1954). Returns its id (0: none, nothing
 * happens).
 */
export function ordersFromRoom(mem: GameMemory): number {
  const t = chiefTroop(mem);
  if (!t || mem.u8(t + 3) >= 0x80) return 0;
  const s = st(mem);
  s.fromRoom = true;
  s.pick = mem.u8(t);
  return s.pick;
}

/** The troop GIVE ORDERS TO TROOP left for the map to pick, once (0: none). */
export function takeOrdersPick(mem: GameMemory): number {
  const s = st(mem);
  const id = s.pick;
  s.pick = 0;
  return id;
}

/** DS:0x46F3: the map was opened by a chief's GIVE ORDERS TO TROOP. */
export const orderedFromRoom = (mem: GameMemory) => st(mem).fromRoom;

/** loc_08770 / loc_05ADF: DS:0x46F3 = 0. */
export function clearOrdersFromRoom(mem: GameMemory): void {
  const s = st(mem);
  s.fromRoom = false;
  s.pick = 0;
}
