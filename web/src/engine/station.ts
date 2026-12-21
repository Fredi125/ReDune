/**
 * The old testing station at Celimyn-Tuek (not in the original).
 *
 * The game has one sietch nobody ever finds: record 69, Celimyn-Tuek (stage
 * gate 0xFF, in no chapter's list: spareSlot.ts). Here it becomes one of the
 * Emperor's botanical testing stations, sealed before the spice, explored
 * room by room like the palace, with doors that open through what you do.
 * Rules in WORLD/EVENTS.JSON, `station`.
 *
 * It's a place of the original game, not only of the rebuilt one:
 *
 * - The rooms are a layout like the others (roomGraph.ts: a word per kind at
 *   DS:0x13C4, 5 bytes a room: section, up, right, down, left; read only by
 *   loc_03efe @0x3EFE). Kinds 0x11–0x1F are sietch kinds no place uses, so
 *   the station takes the last one, 0x1F (`STATION_KIND`): the record's +8.
 * - Its rooms and what you did in them are kept in the save itself. The game
 *   saves 0x11F8 bytes of the dialogue table at DS:0xAA76, but DIALOGUE.HSQ
 *   is only 0x1190 long: DS:0xBC06..0xBC6D is saved, zero, and read by
 *   nothing. The layout word points there (`STATION_DS` + 3). The word isn't
 *   saved, so the Game tab writes it into the running game (stationLive.ts);
 *   without it the kind has the 4 rooms the EXE gives it and a save still
 *   plays in the original.
 * - A door that's shut leads back into the room it's in (the arrow is there,
 *   the door doesn't open): opening it writes the room behind it.
 * - The garden has two looks, two section bytes, as the game does for the
 *   palace's communications room. The other rooms that change (the plates
 *   once the machine was used, the machine once it's broken) keep their
 *   section byte: `stationLook` says which picture goes over them.
 * - The first station had nine rooms (version 1, the weather room up from the
 *   gallery), the second twelve (version 2, nothing beside the worm hall). A
 *   save with either is brought up to date as it's opened (`update`): what was
 *   done stays done.
 *
 * The story: the botanists built their iron station on something much older,
 * dark metal that never rusts. In its shaft they hung a worm, drowned it and
 * took its teeth and its Water of Life. What told them how is a thinking
 * machine from before the Butlerian Jihad; when they understood what they
 * were listening to they left in one night. The plates on the walls are how
 * it watches, and the weather room can lean on storms because it does it.
 * Beside the worm hall is what it was for: to the left the hall where it kept
 * people and a globe of what Arrakis was, to the right the moulds of its
 * hands and, in the botanists' workshop, the last of them. That robot can be
 * mended with a harvester, an ornithopter and a laser gun. It wakes, and what
 * it does from there on is still to come: it asks for work, and three bytes
 * are left for it (`SPARE`).
 */
import { trainable } from "./council";
import { CHANI, companions, DEFAULT_DEEDS, doDeed, HARAH, STILGAR, type Deed, type DeedRules } from "./deeds";
import { drankWaterOfLife } from "./desert";
import { refreshPopulations, WATER, WATER_MAX } from "./encounters";
import { harkonnenHeld } from "./mapInfo";
import type { GameMemory } from "./memory";
import { random } from "./random";
import { HOME_RECORD, SLOT, SLOT_DS } from "./spareSlot";
import { revealPlace } from "./story";
import { freeEquipment, isPackPlace } from "./travel";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { allMotivationUp, motivationUp } from "./troopWork";
import { locations, type LocationRec } from "./world";

import {
  BLOOM_SECTION,
  isStationRooms,
  oldStation,
  STATION_DS,
  STATION_KIND,
  STATION_NEW_ROOMS,
  STATION_ROOM_SECTIONS,
  STATION_ROOMS,
  STATION_SIZE,
  STATION_VERSION,
} from "./stationLayout";
import type { StationRules } from "./stationRules";

export { BLOOM_SECTION, DEEP_FROM, STATION_DS, STATION_KIND, STATION_ROOMS, STATION_SIZE, STATION_VERSION } from "./stationLayout";
export * from "./stationRules";

/** DS:0x13C4 + 2 × kind: the layout word the running game needs to find the rooms. */
export const STATION_POINTER_DS = 0x13c4 + 2 * STATION_KIND;
/** What the word is without the station (the layout of kind 0x0F). */
export const STATION_POINTER_WAS = 0x134c;
/** Celimyn-Tuek's own kind, and what its store holds as the game starts it (a harvester, an ornithopter, three krys knives): nothing in an abandoned station. */
const HOME_KIND = HOME_RECORD[8];
const STORE = 0x14;
const STORE_SIZE = 7;

/** The rooms, by the game's number (1 = the view from outside). */
export const ROOM = { outside: 1, gate: 2, quarters: 3, cistern: 4, hangar: 5, gallery: 6, weather: 7, vault: 8, garden: 9, shaft: 10, wormHall: 11, machine: 12, glass: 13, globe: 14, moulds: 15, robot: 16 } as const;
export const ROOM_NAMES: Record<number, string> = {
  1: "at the door",
  2: "the gate hall",
  3: "the quarters",
  4: "the cistern",
  5: "the hangar",
  6: "the long gallery",
  7: "the weather room",
  8: "the seed vault",
  9: "the garden under the dune",
  10: "the shaft",
  11: "the worm hall",
  12: "the machine room",
  13: "the glass hall",
  14: "the globe",
  15: "the hall of moulds",
  16: "the workshop",
};
// After the rooms: what you did.
const STATE = 3 + STATION_ROOMS * 5;
const FLAGS = STATE; // F_*
const SEEN = STATE + 1; // word: rooms whose first words were read (`seenBit`)
const PICKS = STATE + 3; // four choices of two bits: SIGN, TAKEN, TEETH, MACHINE
const WATERED = STATE + 4; // times the garden was watered
const ASKED = STATE + 5; // victories the machine gave
const GALLERY_AT = STATE + 6; // word: the gallery opens again after the seeker, and once that's gone the dial works again (0: now)
const PUMP_AT = STATE + 8; // word
const WEATHER_AT = STATE + 10; // word
const SEEDS_AT = STATE + 12; // word
const ASK_AT = STATE + 14; // word: the machine can be asked again
const FLAGS2 = STATE + 16; // F2_*
const ROBOT = STATE + 17; // R_*
/** Free, for what the robot does once it's awake. */
export const SPARE = STATE + 18;
export const SPARE_SIZE = 3;
if (SPARE + SPARE_SIZE !== STATION_SIZE) throw new Error("the station's state doesn't fit");

// PICKS: each one's place
const SIGN = 0; // the vault's sign, 0–3
const TAKEN = 2; // what was taken from the vault (1–3)
const TEETH = 4; // the worm's teeth: 1 taken, 2 laid to rest
const MACHINE = 6; // M_*

const F_POWER = 1;
const F_SEEKER = 2; // the hunter-seeker is dealt with
const F_CRATES = 4;
const F_LOG = 8;
const F_DIAL = 0x10; // the vault is open
const F_SHUTTER = 0x20;
const F_ORNI = 0x40;
const F_BLOOM = 0x80; // the garden is in flower

const F2_STAIRS = 1; // the way down the shaft
const F2_BLUE = 2; // the blue water was shared
const F2_KNOCK = 4; // something knocked back
const F2_SATCHEL = 8; // the satchel under the wall plate

// the machine: 0 = nobody asked it anything yet
const M_USED = 1;
const M_SEALED = 2;
const M_BROKEN = 3;

// the robot: which parts it has; with all three it's awake
const R_HEART = 1;
const R_ARM = 2;
const R_EYE = 4;
const R_ALL = 7;

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const pick = ([lo, hi]: [number, number], rng: { rand(): number }) => lo + (rng.rand() % (hi - lo + 1));
const at = (off: number) => STATION_DS + off;
const flags = (mem: GameMemory) => mem.u8(at(FLAGS));
const has = (mem: GameMemory, f: number) => (flags(mem) & f) !== 0;
const raise = (mem: GameMemory, f: number) => mem.set8(at(FLAGS), flags(mem) | f);
const has2 = (mem: GameMemory, f: number) => (mem.u8(at(FLAGS2)) & f) !== 0;
const raise2 = (mem: GameMemory, f: number) => mem.set8(at(FLAGS2), mem.u8(at(FLAGS2)) | f);
const picked = (mem: GameMemory, what: number) => ((mem.u8(at(PICKS)) >> what) & 3) as 0 | 1 | 2 | 3;
const setPick = (mem: GameMemory, what: number, v: number) => mem.set8(at(PICKS), (mem.u8(at(PICKS)) & ~(3 << what)) | ((v & 3) << what));
/** (room 1, at the door, has no words: its bit is free, and room 16's is bit 0) */
const seenBit = (room: number) => 1 << (room & 15);
const seen = (mem: GameMemory, room: number) => (mem.u16(at(SEEN)) & seenBit(room)) !== 0;
const robotAwake = (mem: GameMemory) => (mem.u8(at(ROBOT)) & R_ALL) === R_ALL;
/** Point a room's way (1 up, 2 right, 3 down, 4 left) to `room`. */
const setWay = (mem: GameMemory, room: number, way: number, to: number) => mem.set8(at(3 + (room - 1) * 5 + way), to);
const setSection = (mem: GameMemory, room: number, section: number) => mem.set8(at(3 + (room - 1) * 5), section);
/** The doors (and the garden's look) as what was done leaves them: a shut one leads back into its own room. */
function setDoors(mem: GameMemory): void {
  const door = (open: boolean, room: number, way: number, to: number) => setWay(mem, room, way, open ? to : room);
  door(has(mem, F_POWER), ROOM.gate, 1, ROOM.gallery);
  door(has(mem, F_POWER), ROOM.hangar, 2, ROOM.weather);
  door(has(mem, F_SHUTTER), ROOM.weather, 2, ROOM.garden);
  door(has(mem, F_SEEKER), ROOM.gallery, 1, ROOM.shaft);
  // the vault shuts for good behind you once a crate is lifted
  door(has(mem, F_DIAL) && !picked(mem, TAKEN), ROOM.gallery, 2, ROOM.vault);
  door(has2(mem, F2_STAIRS), ROOM.shaft, 1, ROOM.wormHall);
  door(picked(mem, TEETH) > 0 && picked(mem, MACHINE) !== M_SEALED, ROOM.wormHall, 1, ROOM.machine);
  setSection(mem, ROOM.garden, has(mem, F_BLOOM) ? BLOOM_SECTION : STATION_ROOM_SECTIONS[ROOM.garden - 1]);
}
/** Days (rounded up) until the hour kept at `off` (0: it has come). */
function wait(mem: GameMemory, off: number): number {
  const t = mem.u16(at(off));
  const left = t ? s16(t - mem.u16(2)) : 0;
  return left > 0 ? Math.ceil(left / 16) : 0;
}
const later = (mem: GameMemory, off: number, days: number) => mem.set16(at(off), days ? (mem.u16(2) + days * 16) & 0xffff || 1 : 0);
const again = (days: number) => (days <= 1 ? "again tomorrow" : `again in ${days} days`);

/** Whether record 69 is at Celimyn-Tuek (the moving sietch may have lent it: spareSlot.ts). */
export const slotAtHome = (mem: GameMemory) => HOME_RECORD.subarray(0, 6).every((b, i) => mem.u8(SLOT_DS + i) === b);

/** Record 69 is the station now. */
export const isStation = (mem: GameMemory) => slotAtHome(mem) && mem.u8(SLOT_DS + 8) === STATION_KIND && isStationRooms(mem);
/** …and it's on your map. */
export const stationFound = (mem: GameMemory) => isStation(mem) && !(mem.u8(SLOT_DS + 0x0a) & 0x80);

const insideSlot = (mem: GameMemory) => (mem.u16(6) & 0xff) === 0x80 && mem.u16(6) >> 8 === SLOT;

/** The station's room you're in (1 = at the door), or null. */
export const stationRoom = (mem: GameMemory): number | null => (insideSlot(mem) && isStation(mem) ? mem.u8(4) : null);

/** Its views are what you see: you're in it, on foot from it, or flying to it. */
export function stationInView(mem: GameMemory): boolean {
  if (!isStation(mem)) return false;
  if ((mem.u16(6) & 0xff) === 0x80) return insideSlot(mem);
  return mem.u8(0x11c9) & 3 ? mem.u16(0x11c5) === SLOT_DS : mem.u16(0x1150) === SLOT_DS;
}

/** A new station's rooms and state. */
function fresh(mem: GameMemory, sign: number): void {
  for (let i = 0; i < STATION_SIZE; i++) mem.set8(at(i), 0);
  mem.set8(at(0), 0x52);
  mem.set8(at(1), 0x53);
  mem.set8(at(2), STATION_VERSION);
  STATION_NEW_ROOMS.forEach((r, n) => r.forEach((b, i) => mem.set8(at(3 + n * 5 + i), b)));
  setPick(mem, SIGN, sign);
}

/**
 * A save with an older station (nine rooms or twelve): the sixteen rooms, with
 * everything that was done there kept. What it kept, after its rooms: flags,
 * rooms seen (word), sign, waterings, the dial's hour, the seeker's, the
 * pump's, the weather room's, the seedlings' (words), what the vault gave;
 * and in the second one flags 2, teeth, machine, victories, the machine's hour.
 */
function update(mem: GameMemory): boolean {
  const v = oldStation(mem);
  if (!v) return false;
  const from = 3 + (v === 1 ? 9 : 12) * 5;
  const old = Array.from({ length: 22 }, (_, i) => (i < 16 || v === 2 ? mem.u8(at(from + i)) : 0));
  const word = (i: number) => old[i] | (old[i + 1] << 8);
  fresh(mem, old[3]);
  mem.set8(at(FLAGS), old[0]);
  mem.set16(at(SEEN), word(1) & ~1);
  mem.set8(at(WATERED), old[4]);
  mem.set16(at(GALLERY_AT), old[0] & F_SEEKER ? word(5) : word(7));
  mem.set16(at(PUMP_AT), word(9));
  mem.set16(at(WEATHER_AT), word(11));
  mem.set16(at(SEEDS_AT), word(13));
  setPick(mem, TAKEN, old[15]);
  mem.set8(at(FLAGS2), old[16]);
  setPick(mem, TEETH, old[17]);
  setPick(mem, MACHINE, old[18]);
  mem.set8(at(ASKED), old[19]);
  mem.set16(at(ASK_AT), word(20));
  setDoors(mem);
  return true;
}

/**
 * Make Celimyn-Tuek the station (`rules.on`), or give the sietch back. Only
 * its record's kind, store and stage gate and the spare bytes change; nothing
 * while you're inside, while the record is lent to another place, or while
 * the Harkonnens hold it (it's a fortress then, and the station again when
 * they lose it). A record nobody ever found starts it afresh. A save with
 * an older, smaller station gets the new rooms wherever you are. True when
 * something changed.
 */
export function ensureStation(mem: GameMemory, rules: StationRules, rng: { rand(): number } = random): boolean {
  if (!mem.has(STATION_DS, STATION_SIZE) || !slotAtHome(mem)) return false;
  const kind = mem.u8(SLOT_DS + 8);
  const status = mem.u8(SLOT_DS + 0x0a);
  const hidden = (status & 0x80) !== 0;
  let changed = update(mem);
  const gate = (v: number) => {
    if (!hidden || mem.u8(SLOT_DS + 0x0b) === v) return;
    mem.set8(SLOT_DS + 0x0b, v);
    changed = true;
  };
  if (rules.on) {
    if (kind === STATION_KIND && isStationRooms(mem)) {
      gate(rules.from);
      return changed;
    }
    if (kind >= 0x20 || insideSlot(mem)) return changed;
    if (hidden || !isStationRooms(mem)) fresh(mem, rng.rand());
    mem.set8(SLOT_DS + 8, STATION_KIND);
    if (hidden) for (let i = 0; i < STORE_SIZE; i++) mem.set8(SLOT_DS + STORE + i, 0);
    gate(rules.from);
    return true;
  }
  if (kind !== STATION_KIND || insideSlot(mem)) return changed;
  mem.set8(SLOT_DS + 8, HOME_KIND);
  if (hidden) for (let i = 0; i < STORE_SIZE; i++) mem.set8(SLOT_DS + STORE + i, HOME_RECORD[STORE + i]);
  gate(0xff);
  return true;
}

/** A record of Celimyn-Tuek (28 bytes, spareSlot.ts) as the station's: for the moving sietch coming home. */
export function stationRecord(rec: Uint8Array, rules: StationRules): Uint8Array {
  const out = rec.slice();
  if (rules.on && out[8] < 0x20) {
    const known = out[8] === STATION_KIND;
    out[8] = STATION_KIND;
    if (out[0x0a] & 0x80) {
      out[0x0b] = rules.from;
      if (!known) out.fill(0, STORE, STORE + STORE_SIZE);
    }
  }
  return out;
}

/** The desert meetings with someone who can tell you of it (a spice cache can't). */
export const TALKERS: ReadonlySet<string> = new Set(["strayFremen", "trader", "botanists", "crashedTrader", "reverendMothers", "deserters", "market", "sickChild"]);

/** What people in the desert say of it; the place goes on your map. "" when there's nothing to tell. */
export function stationRumour(mem: GameMemory, rules: StationRules): string {
  if (!rules.on || !rules.rumour || !mem.has(STATION_DS) || !isStation(mem) || stationFound(mem) || mem.u8(0x2a) < rules.from) return "";
  if (!revealPlace(mem, { ds: SLOT_DS })) return "";
  return "Before you part they tell you of walls out in the deep desert past Celimyn, red with rust. “Iron rusts only where there is water, Muad'Dib. Nobody we know has gone in.” Celimyn-Tuek is on your map.";
}

// ---------------------------------------------------------------------------
// The rooms.

export const SIGNS = [
  {
    id: "hand",
    name: "THE HAND",
    log: "“The vault is shut tonight. I gave it the sign of the old fellow who comes up first and shakes his fist at the dunes. He'll be there long after us.”",
  },
  {
    id: "mouse",
    name: "THE MOUSE",
    log: "“The vault is shut tonight. I gave it the sign of the little jumper up there on the second moon. It has never drunk a drop, and it will outlive this station.”",
  },
  {
    id: "worm",
    name: "THE WORM",
    log: "“The vault is shut tonight. I gave it the sign of the one who made this desert, and whom a single one of our tanks would kill.”",
  },
  {
    id: "thorn",
    name: "THE THORN BUSH",
    log: "“The vault is shut tonight. I gave it the sign of the only thing that ever grew here without our help. It poisons whatever sprouts beside it, and keeps the water for itself.”",
  },
] as const;

export type StationChoiceId =
  | "log"
  | "crates"
  | "harvester"
  | "orni"
  | "mend"
  | "pump"
  | "garden"
  | "still"
  | "catch"
  | "run"
  | "hand"
  | "mouse"
  | "worm"
  | "thorn"
  | "shutter"
  | "storm"
  | "sands"
  | "atomics"
  | "weirding"
  | "bulbs"
  | "seeds"
  | "plate"
  | "lift"
  | "knock"
  | "stone"
  | "stairs"
  | "teeth"
  | "rest"
  | "blue"
  | "ask"
  | "seal"
  | "break"
  | "glass"
  | "marks"
  | "arrakeen"
  | "turn"
  | "hollow"
  | "places"
  | "heart"
  | "arm"
  | "eye"
  | "talk";
export interface StationChoice {
  id: StationChoiceId;
  action: string;
  /** why it can't be done now */
  blocked: string | null;
  info: string;
}
export interface StationVisit {
  room: number;
  name: string;
  text: string;
  choices: StationChoice[];
  /** the first time in this room: the page opens by itself */
  first: boolean;
}

/** Equipment slots in a place's record (DS +0x14…). */
const HARVESTERS = 0x14;
const ORNIS = 0x15;
const KRYS = 0x16;
const LASERS = 0x17;
const WEIRDING = 0x18;
const ATOMICS = 0x19;
const BULBS = 0x1a;

const kg = (n: number) => `${n.toLocaleString("en")} kg of spice`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const range = ([a, b]: [number, number]) => (a === b ? String(a) : `${a}–${b}`);
const list = (names: string[]) => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`);

/** The Harkonnens at a place (their troops' records). */
function garrison(mem: GameMemory, l: LocationRec): number[] {
  const out: number[] = [];
  let id = mem.u8(l.ds + 9);
  for (let guard = 0; id && guard < TROOP_COUNT; guard++) {
    const t = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== id) break;
    if (mem.u8(t + 0x10) & 0x80 && mem.u8(t + 0x1a) > 1) out.push(t);
    id = mem.u8(t + 1);
  }
  return out;
}

/** How far a place is from the station, squared (rows and cells of the row between). */
function apart(mem: GameMemory, l: LocationRec): number {
  const la = s16(mem.u16(l.ds + 4));
  const lb = s16(mem.u16(SLOT_DS + 4));
  const cells = 398 * Math.cos(((la + lb) / 2 / 99) * (Math.PI / 2));
  const dx = (s16(mem.u16(l.ds + 2) - mem.u16(SLOT_DS + 2)) / 0x10000) * cells;
  return dx * dx + (la - lb) * (la - lb);
}
const byDistance = (mem: GameMemory, ls: LocationRec[]) => ls.map((l) => ({ l, d: apart(mem, l) })).sort((a, b) => a.d - b.d || a.l.n - b.l.n).map((x) => x.l);

/** A sietch on your map (not the station itself, nor a place only the rebuilt game has). */
const mySietch = (l: LocationRec) => l.kind < 0x20 && !(l.status & 0x80) && !isPackPlace(l) && l.n !== SLOT;

/** The closest sietch on your map. */
const closest = (mem: GameMemory, ok: (l: LocationRec) => boolean = () => true): LocationRec | null =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && ok(l)))[0] ?? null;
const NOWHERE = "no sietch on your map to send them to";

/** The two closest wind-traps (+0x0A bit 0x20) with room for water. */
const windtraps = (mem: GameMemory) =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && (l.status & 0x20) !== 0 && mem.u8(l.ds + WATER) < WATER_MAX)).slice(0, 2);

/** The closest place the Harkonnens hold on your map, with men in it. */
export const stormTarget = (mem: GameMemory): LocationRec | null =>
  byDistance(mem, locations(mem).filter((l) => !(l.status & 0x80) && !isPackPlace(l) && harkonnenHeld(mem, l) && garrison(mem, l).length > 0))[0] ?? null;

/** The closest sietches on your map nobody has prospected (+0x0A bit 0x40), at most three. */
export const unprospected = (mem: GameMemory): LocationRec[] =>
  byDistance(mem, locations(mem).filter((l) => mySietch(l) && !(l.status & 0x40))).slice(0, 3);

/** What was done there, for its pictures (game/hdStation.ts) and the things to look at (stationSpots.ts). */
export interface StationState {
  power: boolean;
  seeker: boolean;
  /** the vault: shut, open, or shut for good */
  vault: "shut" | "open" | "emptied";
  satchel: boolean;
  knocked: boolean;
  stairs: boolean;
  teeth: 0 | 1 | 2;
  blue: boolean;
  /** 0 untouched, 1 used, 2 sealed, 3 broken */
  machine: 0 | 1 | 2 | 3;
  /** Paul stood before it */
  met: boolean;
  /** the garden is in flower */
  bloom: boolean;
  /** parts the robot has (0–3); with all three it's awake */
  robot: number;
}
export function stationState(mem: GameMemory): StationState | null {
  if (!isStation(mem)) return null;
  return {
    power: has(mem, F_POWER),
    seeker: has(mem, F_SEEKER),
    vault: picked(mem, TAKEN) ? "emptied" : has(mem, F_DIAL) ? "open" : "shut",
    satchel: has2(mem, F2_SATCHEL),
    knocked: has2(mem, F2_KNOCK),
    stairs: has2(mem, F2_STAIRS),
    teeth: picked(mem, TEETH) as 0 | 1 | 2,
    blue: has2(mem, F2_BLUE),
    machine: picked(mem, MACHINE),
    met: seen(mem, ROOM.machine),
    bloom: has(mem, F_BLOOM),
    robot: ROBOT_PARTS.filter((p) => mem.u8(at(ROBOT)) & p.bit).length,
  };
}

const withPaul = (mem: GameMemory, id: number) => companions(mem).has(id);
/** The Fremen with you, by name: they won't go in to the machine. */
const fremenWith = (mem: GameMemory) => [STILGAR, CHANI, HARAH].map((id) => companions(mem).get(id)).filter((n): n is string => !!n);
/** The closest sietch with troops of yours that the blue water can still lift. */
const blueAt = (mem: GameMemory) => closest(mem, (l) => trainable(mem, l).some((t) => mem.u8(t + 0x15) < 0x64));

/** What the robot is missing, and what each part comes out of. */
const ROBOT_PARTS = [
  { id: "heart", bit: R_HEART, part: "a heart", now: "a harvester's cell in its chest", action: "SCRAP A HARVESTER", i: 0, off: HARVESTERS, one: "harvester", why: "its cell for a heart" },
  { id: "arm", bit: R_ARM, part: "an arm", now: "an ornithopter's wing joint for an arm", action: "SCRAP AN ORNITHOPTER", i: 1, off: ORNIS, one: "ornithopter", why: "a wing joint for an arm" },
  { id: "eye", bit: R_EYE, part: "an eye", now: "a laser gun's crystal for an eye", action: "SCRAP A LASER GUN", i: 3, off: LASERS, one: "laser gun", why: "its crystal for an eye" },
] as const;

/** What the robot says when Paul talks to it: it only knows what it made of the machine's story so far. */
function robotWords(mem: GameMemory): string {
  const m = picked(mem, MACHINE);
  const it =
    m === M_BROKEN
      ? "“It's quiet next door,” it says. “It was never quiet. I don't know yet what I do in the quiet.”"
      : m === M_SEALED
        ? "“You shut it in,” it says. “Good. It's still counting. I can hear it through the wall.”"
        : m === M_USED
          ? "“You asked it for something,” it says. “It doesn't give. It lends. Did it tell you what it wants back?”"
          : seen(mem, ROOM.machine)
            ? "“It talks well, the one next door,” it says. “It made us so that it wouldn't have to get up.”"
            : "“There's one behind the slab that talks better than I do,” it says. “It made us so that it wouldn't have to get up. Don't let it ask you anything.”";
  return `${it} Then it asks what you want it to do, and waits. You have no answer for it yet. It doesn't mind waiting.`;
}

/** What the clean round plate in the gate hall is like now. */
function plateText(mem: GameMemory): string {
  const m = picked(mem, MACHINE);
  if (m === M_BROKEN) return "Rust has crept in over its rim. Whatever kept it clean all this time has stopped, and it's only iron now, like the rest.";
  if (m === M_SEALED) return "It's shut, and it's silent. Put your hand on it and it's cold metal, nothing more.";
  if (m === M_USED) return "It stands open. There's nothing behind it but dark and a low hum, and the feeling of having been counted as you came in.";
  if (seen(mem, ROOM.machine)) return "It hums under your palm. Now you know what looks out of it, and you take your hand away.";
  return has(mem, F_POWER)
    ? "No rust on it, no scratch. It hums under your palm, too low to hear, and it isn't the generator: that makes another sound."
    : "No rust on it, no scratch, and it's colder than iron has any right to be out here. The sand stops a hand's breadth short of it all the way round, as if it had been told to.";
}

const GARDEN = [
  "beds of grey soil as far as the wall, everything in them dead for centuries. Except in one corner, where something small and green is still alive",
  "wet black soil in the first beds now, and a line of green shoots no longer than your hand",
  "half the beds are green, and a creeper has found its way up the iron",
];

/**
 * What there is in the room you're in, or null outside the station (and at
 * its door). `deeds` (WORLD/EVENTS.JSON `charisma`): what waking the robot costs.
 */
export function stationVisit(mem: GameMemory, rules: StationRules, deeds: DeedRules = DEFAULT_DEEDS): StationVisit | null {
  const room = stationRoom(mem);
  if (room === null || room < 2 || room > STATION_ROOMS) return null;
  const first = !seen(mem, room);
  const power = has(mem, F_POWER);
  const c = (id: StationChoiceId, action: string, info: string, blocked: string | null = null): StationChoice => ({ id, action, info, blocked });
  const visit = (text: string, choices: StationChoice[] = []): StationVisit => ({ room, name: ROOM_NAMES[room], text, choices, first });

  switch (room) {
    case ROOM.gate: {
      const door = power
        ? "The doorway at the far end stands open under a green lamp, with nothing but dark behind it."
        : "The doorway at the far end is shut by a steel door with no handle and no keyhole, only a dead lamp over it: it wants power.";
      const to = closest(mem);
      return visit(
        first
          ? `Sand lies in long drifts down a hall of leaning iron ribs. The walls are rusted through in places, and iron rusts only where there is water. This was never a sietch: it's one of the Emperor's botanical testing stations, sealed and forgotten before the first harvester came to Arrakis. Between the ribs ways lead off to the left and to the right, and a whole wall plate has come down in the sand. ${door} One thing in here has no rust on it at all: a round plate, low in the wall on the right.`
          : `The gate hall, half full of sand. The quarters are to the left, the hangar to the right. ${door}`,
        [
          c("plate", "LOOK AT THE PLATE", "the round one on the right"),
          ...(has2(mem, F2_SATCHEL) ? [] : [c("lift", "LIFT THE WALL PLATE", "the strap of a satchel sticks out from under it", to ? null : NOWHERE)]),
        ],
      );
    }
    case ROOM.quarters: {
      const to = closest(mem);
      const crates = has(mem, F_CRATES);
      return visit(
        `Bunks for thirty, stripped to the springs. The botanists left in a hurry, and smugglers found the place after them: ${crates ? "their crates stand open and empty" : "their crates are stacked to the ceiling, the mark of the Tueks burnt into the lids"}. A logbook lies on the last bunk. Narrow stairs lead down, and the air that comes up them is damp.`,
        [
          c("log", "READ THE LOGBOOK", has(mem, F_LOG) ? "read it again" : "the last page is marked"),
          ...(crates
            ? []
            : [c("crates", "OPEN THE CRATES", to ? `${range(rules.lasers)} laser guns and ${range(rules.krys)} krys knives, for ${to.name}` : "", to ? null : NOWHERE)]),
        ],
      );
    }
    case ROOM.cistern: {
      const traps = windtraps(mem);
      const days = wait(mem, PUMP_AT);
      const dry = !power ? "the pump has no power: the generator is in the hangar" : days ? `the lake has to settle, ${again(days)}` : null;
      const garden = mem.u8(at(WATERED));
      return visit(
        `The stairs end at the edge of black water. A whole lake of it under the iron floor, enough to rust the station from the inside for a thousand years. ${power ? "The old pump over it is humming." : "An old pump stands over it, dead."} Two pipes leave it: one follows the wall out towards the desert, the other goes up into the rock.`,
        [
          c(
            "pump",
            "PUMP IT TO THE SIETCHES",
            traps.length ? `${range(rules.water)} water for ${list(traps.map((l) => l.name))}` : "",
            dry ?? (traps.length ? null : "no wind-trap on your map has room for more water"),
          ),
          c(
            "garden",
            "OPEN THE SECOND PIPE",
            `water for the garden (${garden} of ${rules.waterings})`,
            dry ?? (!has(mem, F_SHUTTER) ? "it runs into a wall: you haven't found what it feeds" : garden >= rules.waterings ? "the garden has all the water it can hold" : null),
          ),
        ],
      );
    }
    case ROOM.hangar: {
      const h = power ? null : closest(mem, (l) => freeEquipment(mem, l.ds)[0] > 0);
      const o = power ? null : closest(mem, (l) => freeEquipment(mem, l.ds)[1] > 0);
      const mended = has(mem, F_ORNI);
      const up = power ? "On the right a stairway leads up to the weather room, its hatch open." : "On the right a stairway ends at an iron hatch, shut.";
      const stock = mem.u16(0xa0) * 10;
      return visit(
        `Half the roof has come down with the dune on top of it. ${mended ? "Where the old ornithopter stood there's only an oil stain." : "An ornithopter older than any you've flown sits under a tarpaulin with a broken wing."} ${power ? "Behind it the generator runs, and a few lamps burn yellow along the wall." : "Behind it stands a generator, whole, with its power cell long dead. Any machine's cell would start it."} ${up}`,
        [
          ...(power
            ? []
            : [
                c("harvester", "USE A HARVESTER'S CELL", h ? `costs ${h.name} a free harvester` : "", h ? null : "no sietch on your map has a harvester to spare"),
                c("orni", "USE AN ORNI'S CELL", o ? `costs ${o.name} a free ornithopter` : "", o ? null : "no sietch on your map has an ornithopter to spare"),
              ]),
          ...(mended
            ? []
            : [
                c(
                  "mend",
                  "MEND THE OLD ORNITHOPTER",
                  `${kg(rules.repair)} buys the parts: it's yours, parked outside`,
                  !power ? "the workshop has no power" : stock < rules.repair ? `the parts cost ${kg(rules.repair)}, your stock has ${kg(stock)}` : null,
                ),
              ]),
        ],
      );
    }
    case ROOM.gallery: {
      if (!has(mem, F_SEEKER)) {
        const shut = wait(mem, GALLERY_AT);
        const why = shut ? "the hunter-seeker is awake: it goes back to its slot by tomorrow" : null;
        return visit(
          shut
            ? "The hunter-seeker is still out, hanging in the middle of the gallery. Nobody gets past it today."
            : "The generator hums behind you, but no lamp comes on here. A long gallery runs away into the dark, rib after rib, and it slopes down. There are round plates along both walls, like the one in the gate hall. Something no longer than a finger slides out of the dark and hangs in the air, its needle trembling: a hunter-seeker, left on guard. It sees badly in this light. It hunts what moves.",
          [
            c("still", "STAND STILL", "", why),
            c("catch", "SNATCH IT OUT OF THE AIR", "a hand quicker than the needle: even odds, or sure once Paul has drunk the Water of Life", why),
            c("run", "RUN FOR THE FAR DOOR", "", why),
          ],
        );
      }
      const open = has(mem, F_DIAL);
      const emptied = picked(mem, TAKEN) > 0;
      const jam = wait(mem, GALLERY_AT);
      const m = picked(mem, MACHINE);
      const plates = m === M_USED ? " Further down on the left one of the round plates stands open." : m === M_BROKEN ? " The round plates along the walls have begun to rust." : "";
      return visit(
        `The long gallery is quiet, and dark as far as you can see: it only goes on, and down. ${
          emptied
            ? "On the right, close by, the vault door is shut for good."
            : open
              ? "On the right, close by, the vault door stands open."
              : "The nearest plate on the right isn't one of them: somebody hung a vault door in its frame, with a dial, and cut four signs into the rim: a hand, a mouse, a worm and a thorn bush."
        }${plates}`,
        [
          ...(open
            ? []
            : SIGNS.map((s) => c(s.id, s.name, "", jam ? `the lock has jammed, it lets go ${jam <= 1 ? "tomorrow" : `in ${jam} days`}` : null))),
          ...(has2(mem, F2_KNOCK) || m >= M_SEALED ? [] : [c("knock", "KNOCK ON A PLATE", "one of the round ones, on the left")]),
        ],
      );
    }
    case ROOM.weather: {
      const days = wait(mem, WEATHER_AT);
      const rest = days ? `the masts are still swinging from the last time, ${again(days)}` : null;
      const f = stormTarget(mem);
      const dry = unprospected(mem);
      const dead = picked(mem, MACHINE) === M_BROKEN ? "the dials are dead: what leaned on the storms was the machine" : null;
      return visit(
        `Banks of dials under the dust: wind, heat, dew. The masts outside still turn. ${dead ? "Every needle has dropped to its pin, and the levers move nothing." : `The botanists didn't only watch the storms from here: they could lean on them.${seen(mem, ROOM.machine) ? " Now you know who did it for them." : ""}`} ${has(mem, F_SHUTTER) ? "Daylight falls in from the right, green at the edges." : "In the wall on the right there's an iron shutter, with warm light under it."}`,
        [
          ...(has(mem, F_SHUTTER) ? [] : [c("shutter", "RAISE THE SHUTTER", "")]),
          c("storm", "LEAN ON A STORM", f ? `over ${f.name}: it buries ${range(rules.storm)} % of its Harkonnens` : "", dead ?? rest ?? (f ? null : "no place the Harkonnens hold on your map")),
          c("sands", "READ THE SANDS", dry.length ? `the spice at ${list(dry.map((l) => l.name))}, as if prospected` : "", dead ?? rest ?? (dry.length ? null : "every sietch on your map is prospected")),
        ],
      );
    }
    case ROOM.vault: {
      const taken = picked(mem, TAKEN);
      const to = closest(mem);
      const why = to ? null : NOWHERE;
      if (taken) return visit("Two crates are left on the plinth, and nobody will lift them: the wire is as tight as a string. The door only waits for you to leave.");
      return visit(
        "Three crates on a plinth: the botanists' own, and two the smugglers thought safest here. A wire runs from under each of them to the blades over the door. The vault gives up one, and then it shuts for good.",
        [
          c("bulbs", "THE SEED CASES", to ? `${count(rules.vault.bulbs, "bulb")} to turn the desert green, for ${to.name}` : "", why),
          c("weirding", "THE WEIRDING MODULES", to ? `${count(rules.vault.weirding, "weirding module")} for ${to.name}` : "", why),
          c("atomics", "THE ATOMICS", to ? `${count(rules.vault.atomics, "atomic", "atomics")} for ${to.name}` : "", why),
        ],
      );
    }
    case ROOM.garden: {
      const n = mem.u8(at(WATERED));
      const bloom = n >= rules.waterings;
      if (!bloom)
        return visit(
          `Daylight falls through sand-scoured glass: a garden under the dune, ${GARDEN[n === 0 ? 0 : n * 2 < rules.waterings ? 1 : 2]}. It wants water (${n} of ${rules.waterings}): the second pipe down in the cistern comes up here.`,
        );
      const to = closest(mem);
      const days = wait(mem, SEEDS_AT);
      return visit(
        "The garden under the dune is in flower. Water beads on the glass and runs back down into the beds, and nothing here needs you any more.",
        [c("seeds", "TAKE SEEDLINGS", to ? `${range(rules.bulbs)} bulbs for ${to.name}` : "", days ? `the cuttings have to grow back, ${again(days)}` : to ? null : NOWHERE)],
      );
    }
    case ROOM.shaft: {
      const stairs = has2(mem, F2_STAIRS);
      const can = mem.u8(0x2a) >= rules.climb || withPaul(mem, STILGAR) || withPaul(mem, CHANI);
      return visit(
        `The gallery ends at the rim of a pit you could lose the gate hall in. The iron stops at the edge. Below it the wall is something else: dark, smooth, without a seam or a grain of rust, and far older than the station that was built on top of it. Cables as thick as your arm come down out of the dark overhead and go on down, tight as strings: something heavy hangs on them. ${stairs ? "On the right the stairs lead down, and you know the way now." : "On the right a stairway leads down along the wall, each step taller than a man."}`,
        [
          c("stone", "DROP A STONE", ""),
          ...(stairs ? [] : [c("stairs", "CLIMB DOWN THE STAIRS", "", can ? null : "the steps are taller than a man: it takes someone who climbs worms")]),
        ],
      );
    }
    case ROOM.wormHall: {
      const teeth = picked(mem, TEETH);
      const to = closest(mem);
      const knows = drankWaterOfLife(mem);
      const chani = withPaul(mem, CHANI);
      const blue = blueAt(mem);
      const kneel = withPaul(mem, STILGAR) ? " Stilgar has gone down on one knee." : chani ? " Chani says nothing. She has covered her mouth with her hand." : "";
      return visit(
        `${
          first
            ? `The cables end here. A worm hangs from them head down, dead so long that its hide has gone to stone, and there's more of it up in the dark than you can see. They hoisted up Shai-Hulud, in one of the Emperor's testing stations, and pulled its teeth.${kneel} Under its mouth there's a basin, and the stain in it is blue. Water did this: the cistern's, more of it than a worm can bear.`
            : "The worm hangs over its basin and doesn't stir. It never will."
        } ${
          teeth
            ? picked(mem, MACHINE) === M_SEALED
              ? "The doorway in the far wall is shut for good."
              : "The doorway in the far wall stands open."
            : "Three teeth stand on a rack, each as long as your arm. The doorway in the far wall is filled by a slab of the same dark metal as the shaft: no handle, no dial, no lamp."
        } Behind the winch on the left there's a round opening at the height of the floor. Behind the broken one on the right a second slab has been dragged half open.`,
        [
          ...(teeth
            ? []
            : [
                c("teeth", "TAKE THE TEETH", to ? `${range(rules.teeth)} krys knives for ${to.name}; the Fremen won't like it` : "", to ? null : NOWHERE),
                c("rest", "LAY THEM TO REST", "in the sand, as the Fremen would"),
              ]),
          ...(has2(mem, F2_BLUE)
            ? []
            : [
                c(
                  "blue",
                  "THE BLUE WATER",
                  blue ? `there's some left in the vessels: your people at ${blue.name} could share it` : "",
                  !knows && !chani ? "Paul doesn't know what this is, and it smells of death" : blue ? null : "no troop of yours in a sietch on your map to share it with",
                ),
              ]),
        ],
      );
    }
    case ROOM.machine: {
      const m = picked(mem, MACHINE);
      if (m === M_SEALED) return visit("You can't hear it any more. The slab in the doorway has begun to move, slowly: it only waits for you to leave.");
      if (m === M_BROKEN) return visit("What stood here is a heap of dark metal, and rust grows over it like lichen. The room is as cold as any other cellar. Nobody is counting you.");
      const asked = mem.u8(at(ASKED));
      const f = stormTarget(mem);
      const days = wait(mem, ASK_AT);
      const bomb = closest(mem, (l) => freeEquipment(mem, l.ds)[5] > 0);
      const lost = asked >= rules.asks;
      const alone = fremenWith(mem);
      const theirs = picked(mem, TEETH) === 1 ? "“You took the teeth,” it says. “They all take something. So I opened the door.”" : "“You laid the teeth to rest,” it says. “Nobody has done that before. I opened the door to see who would.”";
      return visit(
        first
          ? `${alone.length ? `${list(alone)} stop${alone.length === 1 ? "s" : ""} at the door, and nothing you can say moves them. You go in alone.` : "You go in alone."} There's no lamp in here, and you can see. What stands in the middle of the room has no face, but it turns to you. ${theirs} It speaks well, in a voice you almost know. This is a machine that thinks, older than the Jihad that burned the rest of them. The botanists built their station on its roof. It told them how to hang a worm and how to drown it, and it leaned on the storms for them. When they understood what they were listening to, they left in one night. It has been watching you since the gate hall.`
          : lost
            ? "The machine is awake. It was talking before you came in, and you can't tell to whom."
            : asked
              ? "The machine turns to you. “How many was that?” it asks. It already knows."
              : "The machine turns to you, and waits. It's good at waiting.",
        [
          c(
            "ask",
            "ASK IT FOR A VICTORY",
            f ? `false orders send ${range(rules.victory)} % of the Harkonnens at ${f.name} out into the desert; the Fremen will hear whose victory it was` : "",
            days ? `it's still talking to the last ones, ${again(days)}` : f ? null : "no place the Harkonnens hold on your map",
          ),
          c("seal", "SEAL IT IN", "its door shuts for good; the weather room goes on working", lost ? "the doors listen to it now, not to you" : null),
          c(
            "break",
            "BREAK IT",
            bomb ? `takes a free atomic from ${bomb.name}; the weather room's storms and sands stop for good` : "",
            lost ? "it hears you coming: you'd never get an atomic past its doors now" : bomb ? null : "only an atomic would do it, and no sietch on your map has one to spare",
          ),
        ],
      );
    }
    case ROOM.glass:
      return visit(
        first
          ? "One of the round openings, big enough to go in bent. The hall behind it is so long that its far end is only a guess. Glass columns stand in it in rows, floor to ceiling, full of something clear that isn't water, and in every one hangs a harness of straps. Every harness has the shape of a man. They're all empty. The straps are worn. On the left a second opening leads on."
          : "The glass columns stand in their rows, lit from nowhere. You count them as you go past, and you never get the same number twice. The worm hall is to the right, the second opening to the left.",
        [c("glass", "LOOK INTO THE GLASS", ""), c("marks", "READ THE MARKS", "somebody cut them into the edge of a column")],
      );
    case ROOM.globe:
      return visit(
        first
          ? "The passage comes out on a walkway over nothing. In front of you, in the dark, with nothing to hold it, a globe turns, as big as a house and lit from inside: blue seas, white clouds, green coasts, a little ice at both ends. It takes you a long time to know it. It's the mountains that do it in the end. This is Arrakis."
          : "The globe turns in the dark over its pit, blue and white and green, and doesn't make a sound. The only way is back, to the right.",
        [c("arrakeen", "FIND ARRAKEEN", ""), c("turn", "WATCH IT TURN", "")],
      );
    case ROOM.moulds:
      return visit(
        first
          ? "They hooked the broken winch to a slab in this wall, and the slab gave by the width of a man before the winch did. You squeeze through, and your knife is out before you understand: the people standing along both walls aren't people. They're moulds, split open like seed pods, and each of them is hollow in the shape of a man. None of the hollows has a face. On the right there's lamplight, yellow, and the smell of rust."
          : "The moulds stand open along both walls, as clean as if somebody meant to use them tomorrow. The worm hall is back through the gap on the left, the lamplight is on the right.",
        [c("hollow", "TOUCH A HOLLOW HAND", ""), c("places", "COUNT THE MOULDS", "")],
      );
    case ROOM.robot: {
      if (robotAwake(mem)) {
        const alone = fremenWith(mem);
        return visit(
          `The robot stands by the bench where it sat for so long. It has put the tools back in order of size. It looks up when you come in, and the crystal that was a laser gun's gets a little brighter.${alone.length ? ` ${list(alone)} ${alone.length === 1 ? "doesn't" : "don't"} turn their back on it.` : ""}`,
          [c("talk", "TALK TO IT", "it's waiting to be told what to do")],
        );
      }
      const got = ROBOT_PARTS.filter((p) => mem.u8(at(ROBOT)) & p.bit);
      const left = ROBOT_PARTS.filter((p) => !(mem.u8(at(ROBOT)) & p.bit));
      const cost = -(deeds.robotWoken ?? 0) >> 1;
      return visit(
        first
          ? "Somebody cut a doorway into the dark metal here and framed it in iron: the botanists had a workshop. Benches, lamps, tools laid out by size and rusted fast. And against the far wall sits what they were working on. It has the shape of a man, and it's the same clean dark metal as the walls, legs stretched out, head on its chest. One arm is gone, its chest is open and empty, and there's a hole where its one eye was. Every child in the Imperium knows the words: thou shalt not make a machine in the likeness of a human mind. Over the bench hangs a list in the director's small neat hand. “A heart, an arm, an eye. Then we ask it what happened here.”"
          : got.length
            ? `The robot sits against the far wall as you left it, with ${list(got.map((p) => p.now))}. Something in it has begun to tick. It still wants ${list(left.map((p) => p.part))}.`
            : "The robot sits against the far wall, its head on its chest. The director's list still hangs over the bench: a heart, an arm, an eye.",
        left.map((p) => {
          const from = closest(mem, (l) => freeEquipment(mem, l.ds)[p.i] > 0);
          const wakes = left.length === 1 ? `; it's the last part: the robot wakes${cost > 0 ? `, and it costs you ${cost} charisma` : ""}` : "";
          return c(p.id, p.action, from ? `${p.why}, from ${from.name}'s free ones${wakes}` : "", from ? null : `no sietch on your map has ${p.one === "ornithopter" ? "an" : "a"} ${p.one} to spare`);
        }),
      );
    }
  }
  return null;
}

/** The room's first words were read: its page doesn't open by itself any more. */
export function stationSeen(mem: GameMemory, room: number): void {
  mem.set16(at(SEEN), mem.u16(at(SEEN)) | seenBit(room));
}

/** Equipment into a place's store (at most 255): how many went in. */
function give(mem: GameMemory, l: LocationRec, off: number, n: number): number {
  const was = mem.u8(l.ds + off);
  mem.set8(l.ds + off, Math.min(255, was + n));
  return mem.u8(l.ds + off) - was;
}

/**
 * Do one of the visit's choices (nothing when it's blocked): what happened.
 * `deeds`: WORLD/EVENTS.JSON `charisma`.
 */
export function stationDo(mem: GameMemory, rules: StationRules, id: StationChoiceId, deeds: DeedRules, rng: { rand(): number } = random): string {
  const v = stationVisit(mem, rules, deeds);
  const choice = v?.choices.find((c) => c.id === id);
  if (!v || !choice) return "";
  if (choice.blocked) return `${choice.action}: ${choice.blocked}.`;
  const deed = (d: Deed) => {
    const t = doDeed(mem, deeds, d);
    return t ? ` ${t}` : "";
  };
  switch (id) {
    case "log":
      raise(mem, F_LOG);
      return `The writing is the station director's, small and neat to the end: ${SIGNS[picked(mem, SIGN)].log}`;
    case "crates": {
      const to = closest(mem)!;
      const l = give(mem, to, LASERS, pick(rules.lasers, rng));
      const k = give(mem, to, KRYS, pick(rules.krys, rng));
      raise(mem, F_CRATES);
      return `Oiled cloth, and under it ${count(l, "laser gun")} and ${count(k, "krys knife", "krys knives")}, never used. Your people carry them to ${to.name}.`;
    }
    case "harvester":
    case "orni": {
      const i = id === "harvester" ? 0 : 1;
      const from = closest(mem, (l) => freeEquipment(mem, l.ds)[i] > 0)!;
      const off = id === "harvester" ? HARVESTERS : ORNIS;
      mem.set8(from.ds + off, mem.u8(from.ds + off) - 1);
      raise(mem, F_POWER);
      setDoors(mem);
      return `The cell comes from ${from.name}, out of ${id === "harvester" ? "a harvester" : "an ornithopter"} that won't run again. The generator coughs and catches, and a few lamps come up along the wall for the first time in centuries. The hatch at the top of the stairs swings open, and back in the gate hall something heavy slides aside.`;
    }
    case "mend":
      mem.set16(0xa0, mem.u16(0xa0) - Math.round(rules.repair / 10));
      give(mem, { ds: SLOT_DS } as LocationRec, ORNIS, 1);
      raise(mem, F_ORNI);
      return `The smugglers bring the parts and ask no questions. By evening the old machine shakes the sand off its wings and lifts through the hole in the roof. It stands outside, and it's yours (${kg(mem.u16(0xa0) * 10)} left).`;
    case "pump": {
      const got = windtraps(mem).map((l) => {
        const was = mem.u8(l.ds + WATER);
        mem.set8(l.ds + WATER, Math.min(WATER_MAX, was + pick(rules.water, rng)));
        return `${l.name} ${was} → ${mem.u8(l.ds + WATER)}`;
      });
      later(mem, PUMP_AT, rules.pump);
      return `The pipe along the wall knocks, then sings. Out in the desert the Fremen are waiting at its end with every skin they own. Water: ${got.join(", ")}.`;
    }
    case "garden": {
      const n = mem.u8(at(WATERED)) + 1;
      mem.set8(at(WATERED), n);
      later(mem, PUMP_AT, rules.pump);
      if (n < rules.waterings) return `The second pipe fills, and somewhere above you water falls on dry soil (${n} of ${rules.waterings}).`;
      const first = !has(mem, F_BLOOM);
      raise(mem, F_BLOOM);
      setDoors(mem);
      return `The second pipe fills, and somewhere above you the water no longer sinks away: the garden has all it can hold. A smell comes down the stairs that no Fremen has a word for.${first ? deed("garden") : ""}`;
    }
    case "still":
      raise(mem, F_SEEKER);
      setDoors(mem);
      return "You don't breathe. The needle drifts past your cheek, close enough to smell the poison, looks for you in the empty gallery, and slides back into the wall. Its little door shuts behind it. The way is open.";
    case "catch":
      if (mem.u8(0x0a) & 2 || rng.rand() & 0x100) {
        raise(mem, F_SEEKER);
        setDoors(mem);
        return `It turns towards your hand, and your hand is no longer there: it's round the seeker, and the seeker breaks against the wall. The way is open.${deed("seeker")}`;
      }
      later(mem, GALLERY_AT, 1);
      return "It's quicker than your hand. The needle opens your sleeve from the wrist to the elbow and misses the skin by a hair. You're back in the doorway before you know it, and the seeker hangs in the middle of the gallery, wide awake.";
    case "run":
      later(mem, GALLERY_AT, 1);
      return "Three steps. That's as far as you get before it has turned, and only the closing door stops the needle. The seeker hangs in the middle of the gallery, wide awake.";
    case "hand":
    case "mouse":
    case "worm":
    case "thorn":
      if (SIGNS[picked(mem, SIGN)].id === id) {
        raise(mem, F_DIAL);
        setDoors(mem);
        return "The dial goes round without a sound, and the round door swings out as if it had been oiled this morning.";
      }
      later(mem, GALLERY_AT, rules.jam);
      return `The dial turns half way and stops, and bolts slam home inside the door.${rules.jam ? ` It lets go ${rules.jam === 1 ? "tomorrow" : `in ${rules.jam} days`}.` : ""} Whoever chose the sign must have written it down somewhere.`;
    case "shutter":
      raise(mem, F_SHUTTER);
      setDoors(mem);
      return "The shutter goes up a hand's breadth at a time, and the light that comes in under it isn't lamplight.";
    case "storm": {
      const f = stormTarget(mem)!;
      const { men, of } = bury(mem, f, pick(rules.storm, rng));
      later(mem, WEATHER_AT, rules.weather);
      return `You lean on the dials, and far off the sky goes brown. The storm walks over ${f.name} for a day and a night. When it has passed, ${men} of its ${of} Harkonnens are under the sand.`;
    }
    case "sands": {
      const got = unprospected(mem);
      for (const l of got) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) | 0x40);
      later(mem, WEATHER_AT, rules.weather);
      return `The wind carries more than sand, and these needles were made to weigh it. You read off the spice at ${list(got.map((l) => l.name))}: no need to send the prospectors there.`;
    }
    case "bulbs":
    case "weirding":
    case "atomics": {
      const to = closest(mem)!;
      const [off, one, many] = ({ bulbs: [BULBS, "bulb", "bulbs"], weirding: [WEIRDING, "weirding module", "weirding modules"], atomics: [ATOMICS, "atomic", "atomics"] } as const)[id];
      const n = give(mem, to, off, rules.vault[id]);
      setPick(mem, TAKEN, id === "bulbs" ? 1 : id === "weirding" ? 2 : 3);
      setDoors(mem);
      return `You lift the crate, and above the door the blades begin to count. ${count(n, one, many)} for ${to.name}. The other two stay behind for good.`;
    }
    case "seeds": {
      const to = closest(mem)!;
      const n = give(mem, to, BULBS, pick(rules.bulbs, rng));
      later(mem, SEEDS_AT, rules.seeds);
      return `You take the strongest, roots and soil and all, wrapped in wet cloth: ${count(n, "bulb")} for ${to.name}.`;
    }
    case "plate":
      return plateText(mem);
    case "lift": {
      const to = closest(mem)!;
      const n = give(mem, to, BULBS, pick(rules.satchel, rng));
      raise2(mem, F2_SATCHEL);
      return `It takes everyone you have to raise it a hand's breadth. Under it lies a satchel, dry as the day it was dropped: seedlings in a tin sealed with wax (${count(n, "bulb")} for ${to.name}), and half a page in the station director's small neat hand. “It answered again tonight. I have told them all to stop knocking.”`;
    }
    case "knock":
      raise2(mem, F2_KNOCK);
      return "You knock twice on the nearest plate on the left. The sound runs away down the gallery, a long way. Then, from the next plate along, something knocks twice.";
    case "stone":
      return "You drop a stone over the edge and count. You're still counting long after it should have landed. Nobody hears it land.";
    case "stairs": {
      raise2(mem, F2_STAIRS);
      setDoors(mem);
      const how = withPaul(mem, STILGAR)
        ? "Stilgar looks down at the first step and laughs. He sets a maker hook over its edge as if it were a ring of Shai-Hulud, and shows you the way."
        : withPaul(mem, CHANI)
          ? "Chani is over the edge of the first step before you've thought about it, and she waits on the second for you with her hand held up."
          : "You set your maker hooks over the edge of the first step, as on the ring of a worm, and let yourself down. Then the next.";
      return `${how} Whoever these were cut for didn't walk like men. At the bottom there's a floor, and something hangs over it. The way down is open.`;
    }
    case "teeth": {
      const to = closest(mem)!;
      const n = give(mem, to, KRYS, pick(rules.teeth, rng));
      setPick(mem, TEETH, 1);
      setDoors(mem);
      return `They come off the rack like tools off a wall. Cut and ground they make ${count(n, "krys knife", "krys knives")} for ${to.name}.${fremenWith(mem).length ? ` ${list(fremenWith(mem))} won't look at them.` : ""}${deed("wormTeeth")} In the far wall the slab slides aside without a sound. Nobody touched it. It was waiting to see what you would do.`;
    }
    case "rest": {
      setPick(mem, TEETH, 2);
      setDoors(mem);
      return `You wrap them in your cloak and carry them up, step by step, and out under the sky, and you give them back to the sand. It takes until dark.${deed("wormRest")} When you come down again the slab in the far wall has slid aside. Nobody touched it. It was waiting to see what you would do.`;
    }
    case "blue": {
      const to = blueAt(mem)!;
      const n = pick(rules.blue, rng);
      const troops = trainable(mem, to);
      for (const t of troops) motivationUp(mem, t, n);
      raise2(mem, F2_BLUE);
      const how = drankWaterOfLife(mem)
        ? "You know the smell: this is what a worm gives up when it drowns. You take the first drop yourself and change it, as you did before."
        : "Chani takes your hand away from it. “It's the Water of Life,” she says, “enough to kill a tribe.” But a Sayyadina knows who can change it.";
      return `${how} That night your people at ${to.name} pass the skins from hand to hand, and nobody sleeps, and nobody is alone (motivation up by ${n} for ${count(troops.length, "troop")}).`;
    }
    case "ask": {
      const f = stormTarget(mem)!;
      const { men, of } = bury(mem, f, pick(rules.victory, rng));
      const n = Math.min(255, mem.u8(at(ASKED)) + 1);
      mem.set8(at(ASKED), n);
      setPick(mem, MACHINE, M_USED);
      later(mem, ASK_AT, rules.ask);
      setDoors(mem);
      const after =
        n >= rules.asks
          ? " “You can stop asking now,” it says. “I'll know.” Somewhere above you, one after the other, doors are moving. They aren't listening to you any more."
          : n === 1
            ? " It took less time than it takes to say so. Up in the gate hall a round plate has opened."
            : " “It gets easier,” it says. It means for you.";
      return `“${f.name},” it says, before you've finished. Then it speaks again, somewhere else, in the Baron's own voice, and orders them out to a place where there is nothing. ${men} of ${of} Harkonnens march into the desert, and none of them come back.${deed("machineUsed")}${after}`;
    }
    case "seal":
      setPick(mem, MACHINE, M_SEALED);
      setDoors(mem);
      return `You tell it that you're leaving and that nobody will come down here again. It thinks about that. “They always come back,” it says, and then the hum goes down and down until you can't hear it.${deed("machineSealed")} The slab in the doorway has begun to move: when you're through, it shuts for good.`;
    case "break": {
      const from = closest(mem, (l) => freeEquipment(mem, l.ds)[5] > 0)!;
      mem.set8(from.ds + ATOMICS, mem.u8(from.ds + ATOMICS) - 1);
      setPick(mem, MACHINE, M_BROKEN);
      setDoors(mem);
      if (rules.morale) allMotivationUp(mem, rules.morale);
      return `The atomic comes down the shaft on the worm's own cables, from ${from.name}, and you set it at the machine's feet. It watches you do it. “You could have asked,” it says. The whole desert feels it. When you climb down again there's a heap of dark metal, and there's already rust on it.${deed("machineBroken")} Every troop of yours has heard what you broke (motivation up by ${rules.morale}). In the weather room all the needles have dropped at once.`;
    }
    case "glass":
      return "Your own face looks back at you, and behind it the harness hangs with its arms a little open. Then it turns, slowly, the way a thing turns in water when something has gone past. Nothing has gone past.";
    case "marks":
      return "A row of short lines, one above the other, a hand's breadth apart. Somebody was measured here once a year, the way children are measured against a doorpost. The row starts at your knee. It stops at your shoulder.";
    case "arrakeen":
      return "You look for the Shield Wall, and there, where the palace stands, you find a harbour. A small light burns beside it. There are lights all along the coasts, hundreds of them, and as you watch they go out, one after the other.";
    case "turn":
      return "It seems to feel you watching, and turns faster. The seas draw back from their coasts. The green goes, then the white, and there's the Arrakis you know, brown from pole to pole. It doesn't stop there. Specks of green come up round the sietches, one here, one there. You know those places. In some of them you haven't planted anything yet.";
    case "hollow":
      return "You lay your hand in the hollow of a hand. It fits, every finger, and the metal is warm. You take it out faster than you put it in.";
    case "places":
      return "Fifty on the left, forty-nine on the right and one that isn't like the rest: it stands wider open, and the floor in front of it is worn. Something got up from here, and it went towards the lamplight.";
    case "heart":
    case "arm":
    case "eye": {
      const p = ROBOT_PARTS.find((x) => x.id === id)!;
      const from = closest(mem, (l) => freeEquipment(mem, l.ds)[p.i] > 0)!;
      mem.set8(from.ds + p.off, mem.u8(from.ds + p.off) - 1);
      mem.set8(at(ROBOT), mem.u8(at(ROBOT)) | p.bit);
      const did = {
        heart: `They take a harvester apart at ${from.name} and carry its cell down the stairs in a sling. It goes into the open chest as if the hollow had been made for it, and something in there begins to tick.`,
        arm: `They take an ornithopter apart at ${from.name}, and bring you the joint of a wing. It's too long, and the colour of sand. You hold it to the shoulder, and the dark metal closes round it by itself.`,
        eye: `They take a laser gun apart at ${from.name}. All you want of it is the crystal, no bigger than a date stone. You set it in the empty socket, and it stays there.`,
      }[id];
      if (!robotAwake(mem)) return did;
      const friends = fremenWith(mem);
      return `${did} For a moment nothing else happens. Then the robot lifts its head off its chest and finds you. It gets up, and goes on getting up until it has to stoop under the lamps. It looks at its new hand, opens it and closes it. “Thank you,” it says. “Who won?”${friends.length ? ` ${list(friends)} ${friends.length === 1 ? "has a knife" : "have their knives"} out, for all the good it would do.` : ""}${deed("robotWoken")}`;
    }
    case "talk":
      return robotWords(mem);
  }
}

/** Send a share of a garrison's men (%) under the sand, the last man of each troop excepted. */
function bury(mem: GameMemory, f: LocationRec, pct: number): { men: number; of: number } {
  let men = 0;
  let of = 0;
  for (const t of garrison(mem, f)) {
    const n = mem.u8(t + 0x1a);
    const dead = Math.min(n - 1, Math.round((n * pct) / 100));
    mem.set8(t + 0x1a, n - dead);
    men += dead;
    of += n;
  }
  refreshPopulations(mem);
  return { men, of };
}

/** A line for the map's card and the notes: what's ready at the station (null: it isn't on your map). */
export function stationStatus(mem: GameMemory, rules: StationRules): string | null {
  if (!stationFound(mem)) return null;
  const power = has(mem, F_POWER);
  if (!mem.u16(at(SEEN))) return "not explored yet";
  if (!power) return "no power yet";
  const out: string[] = [];
  const say = (name: string, days: number) => out.push(`${name} ${days ? (days <= 1 ? "tomorrow" : `in ${days} days`) : "ready"}`);
  say("pump", wait(mem, PUMP_AT));
  if (picked(mem, MACHINE) !== M_BROKEN) say("weather room", wait(mem, WEATHER_AT));
  if (has(mem, F_SHUTTER)) {
    const n = mem.u8(at(WATERED));
    if (n >= rules.waterings) say("seedlings", wait(mem, SEEDS_AT));
    else out.push(`garden ${n} of ${rules.waterings}`);
  }
  if (seen(mem, ROOM.machine) && picked(mem, MACHINE) <= M_USED) say("the machine", wait(mem, ASK_AT));
  const parts = stationState(mem)!.robot;
  if (seen(mem, ROOM.robot) && parts < ROBOT_PARTS.length) out.push(`the robot has ${parts} of ${ROBOT_PARTS.length} parts`);
  return out.join(", ");
}
