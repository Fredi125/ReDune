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
 * - What you did in them is kept in the save itself. The game saves 0x11F8
 *   bytes of the dialogue table at DS:0xAA76, but DIALOGUE.HSQ is only 0x1190
 *   long: DS:0xBC06..0xBC6D is saved, zero, and read by nothing. The rooms
 *   follow from that (stationLayout.ts), and for the running game the Game tab
 *   writes them where the EXE has 256 unused bytes, with the layout word that
 *   points at them (stationLive.ts). Neither is saved: without the link the
 *   kind has the 4 rooms the EXE gives it, and a save still plays in the
 *   original.
 * - A door that's shut leads back into the room it's in: the arrow is there,
 *   the door doesn't open.
 * - The garden has two looks, two section bytes, as the game does for the
 *   palace's communications room. The other rooms that change (the plates
 *   once the machine was used, the machine once it's broken) keep their
 *   section byte: `stationLook` says which picture goes over them.
 * - The first station had nine rooms, the second twelve, then sixteen, and
 *   since then the west wing (stationWest.ts) and a passage below make it 44. A save with an
 *   older one is brought up to date as it's opened (`update`): what was done
 *   stays done.
 * - Most of it is shut when Paul finds it: a troop has to dig the hall out,
 *   the lines have to be brought back one after the other, and some doors want
 *   fighters or people who know plants, with odds (stationGates.ts).
 *
 * The story: the botanists built their iron station on something much older,
 * dark metal that never rusts. In its shaft they hung a worm, drowned it and
 * took its teeth and its Water of Life. What told them how is a thinking
 * machine from before the Butlerian Jihad; when they understood what they
 * were listening to they left in one night. The plates on the walls are how
 * it watches, and the weather room can lean on storms because it does it.
 * It's a sietch of the game's all the same: a troop can be sent there, and
 * mines the field it lies on by the game's own rules. The station's work
 * (the main line to the lower levels, the third pipe, the press) needs such a
 * troop there, with what it brought: `crew`, `there`. The third pipe is how
 * spice is made: water on what the little makers leave in the deep sand.
 *
 * Beside the worm hall is what it was for: to the left the hall where it kept
 * people and a globe of what Arrakis was, to the right the moulds of its
 * hands and, in the botanists' workshop, the last of them. That robot can be
 * mended with a harvester, an ornithopter and a laser gun. It wakes, and what
 * it does from there on is in robot.ts: it goes out for days on four kinds of
 * work, and has a story that ends for good.
 */
import { trainable } from "./council";
import { CHANI, DEFAULT_DEEDS, doDeed, STILGAR, THUFIR, type Deed, type DeedRules } from "./deeds";
import { drankWaterOfLife } from "./desert";
import { refreshPopulations, WATER, WATER_MAX } from "./encounters";
import type { GameMemory } from "./memory";
import { random } from "./random";
import { gateChoices, type GateChoiceId, gateDo, gateTry, isTry, gatesFromPast, trails } from "./stationGates";
import { afterJob, crewList, crewPage, crewsThere, daysWith, living, stayChoice, stayDo, stayInfo } from "./stationCrews";
import {
  givePart,
  R_ARM,
  R_EYE,
  R_HEART,
  robotAway,
  robotChoices,
  type RobotChoiceId,
  robotDo,
  type RobotHelp,
  robotHome,
  type RobotMemory,
  robotPage,
  robotState,
  robotWalk,
  robotWords,
  type StationWorld,
} from "./robot";
import { HOME_RECORD, SLOT, SLOT_DS } from "./spareSlot";
import { revealPlace } from "./story";
import { freeEquipment } from "./travel";
import { allMotivationUp, motivationUp } from "./troopWork";
import { CHARACTER_COUNT, CHARACTER_SIZE, CHARACTERS, type LocationRec } from "./world";
import {
  again,
  ATOMICS,
  BULBS,
  closest,
  count,
  byRobotNow,
  crewMen,
  fremenWith,
  garrison,
  give,
  hands,
  HARVESTERS,
  kg,
  KRYS,
  LASERS,
  later,
  list,
  NOWHERE,
  ORNIS,
  pick,
  range,
  robotWorked,
  workers,
  SELF,
  STORE,
  STORE_SIZE,
  stormTarget,
  takeThere,
  there,
  unprospected,
  wait,
  WEIRDING,
  windtraps,
  withPaul,
} from "./stationHelp";
import {
  ASK_AT,
  at,
  COUNTS,
  F2_BLUE,
  F2_KNOCK,
  F2_MAIN,
  F2_PIPE,
  F2_PRESS,
  F2_SATCHEL,
  F2_STAIRS,
  F_BLOOM,
  F_CRATES,
  F_DIAL,
  F_LOG,
  F_ORNI,
  F_POWER,
  F_SEEKER,
  F_SHUTTER,
  FLAGS,
  FLAGS2,
  GALLERY_AT,
  has,
  has2,
  hasWest,
  isStationRooms,
  isWestRoom,
  M_BROKEN,
  M_SEALED,
  M_USED,
  MACHINE,
  oldStation,
  picked,
  PICKS,
  PRESS_AT,
  PUMP_AT,
  raise,
  raise2,
  ROBOT,
  ROOM,
  seen,
  SEEDS_AT,
  SEEN_WAS,
  setPick,
  setSeen,
  setWalked,
  SIGN,
  STATE,
  STATION_DS,
  STATION_KIND,
  STATION_ROOMS,
  STATION_SIZE,
  STATION_VERSION,
  TAKEN,
  TEETH,
  W_AIR,
  W_BEDS,
  W_CRAWLER,
  W_DUG,
  W_GUNS,
  W_HALL,
  W_LAMP,
  W_LINE,
  W_MASTS,
  W_REST,
  W_TOWER,
  WEATHER_AT,
} from "./stationLayout";
import type { StationRules } from "./stationRules";
import { useList, usedRooms } from "./stationUse";
import { roomsFoundIn, WEST_NAMES, type WestChoiceId, westDo, westNews, westSeen, westStatus, westVisit } from "./stationWest";

export { BLOOM_SECTION, isDeepRoom, isWestRoom, ROOM, STATION_DS, STATION_KIND, STATION_ROOMS, STATION_ROOMS_DS, STATION_SIZE, STATION_VERSION } from "./stationLayout";
export { stormTarget, unprospected } from "./stationHelp";
export { hasPlan } from "./stationWest";
export { roomsWork } from "./stationUse";
export * from "./stationRules";

/** DS:0x13C4 + 2 × kind: the layout word the running game needs to find the rooms. */
export const STATION_POINTER_DS = 0x13c4 + 2 * STATION_KIND;
/** What the word is without the station (the layout of kind 0x0F). */
export const STATION_POINTER_WAS = 0x134c;
/** Celimyn-Tuek's own kind, and what its store holds as the game starts it (a harvester, an ornithopter, three krys knives): nothing in an abandoned station. */
const HOME_KIND = HOME_RECORD[8];

export const ROOM_NAMES: Record<number, string> = {
  1: "at the door",
  2: "the quarters",
  17: "the gate hall",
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
  44: "the smooth passage",
  ...WEST_NAMES,
};
export const watered = (mem: GameMemory) => mem.u8(at(COUNTS)) & 15;
const setWatered = (mem: GameMemory, n: number) => mem.set8(at(COUNTS), (mem.u8(at(COUNTS)) & 0xf0) | Math.min(15, n));
const victories = (mem: GameMemory) => mem.u8(at(COUNTS)) >> 4;
const setVictories = (mem: GameMemory, n: number) => mem.set8(at(COUNTS), watered(mem) | (Math.min(15, n) << 4));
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

/** A new station: nothing done yet. */
function fresh(mem: GameMemory, sign: number): void {
  for (let i = 0; i < STATION_SIZE; i++) mem.set8(at(i), 0);
  mem.set8(at(0), 0x52);
  mem.set8(at(1), 0x53);
  mem.set8(at(2), STATION_VERSION);
  setPick(mem, SIGN, sign);
}

/** The save has the station in it, of this version or an older one. */
export const hasStation = (mem: GameMemory): boolean => mem.has(STATION_DS, STATION_SIZE) && slotAtHome(mem) && (isStationRooms(mem) || oldStation(mem) > 0);
/**
 * The station as nobody has touched it yet, for a save where it was (the Save
 * editor's button). Its place on the map, the troops there and what's in its
 * store stay; whoever is in one of its rooms (Paul, the characters) stands in
 * the gate hall. True when there was a station to start over.
 */
export function startStationOver(mem: GameMemory, rng: { rand(): number } = random): boolean {
  if (!hasStation(mem)) return false;
  update(mem);
  fresh(mem, rng.rand());
  const here = (SLOT << 8) | 0x80;
  const inARoom = (kind: number, room: number) => kind === STATION_KIND && room > ROOM.outside;
  if (mem.u16(6) === here && inARoom(mem.u8(5), mem.u8(4))) for (const a of [4, 0x0b]) mem.set8(a, ROOM.gate);
  if (mem.u16(6) === here) mem.set8(0x0d, ROOM.outside);
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const c = CHARACTERS + CHARACTER_SIZE * i;
    if (mem.u16(c + 2) === here && inARoom(mem.u8(c + 1), mem.u8(c))) mem.set8(c, ROOM.gate);
  }
  return true;
}

/** What rooms 2, 3 and 4 were in each older version. */
const ROOMS_WERE: Record<number, readonly [number, number, number]> = {
  1: [ROOM.gate, ROOM.quarters, ROOM.cistern],
  2: [ROOM.gate, ROOM.quarters, ROOM.cistern],
  3: [ROOM.gate, ROOM.quarters, ROOM.cistern],
  4: [ROOM.cistern, ROOM.quarters, ROOM.gate],
  5: [ROOM.quarters, ROOM.gate, ROOM.cistern],
  6: [ROOM.quarters, ROOM.corridor, ROOM.cistern],
};
/** A room's number now, from the number it had in version `v`. */
const nowRoom = (v: number, room: number) => (room < 2 || room > 4 ? room : ROOMS_WERE[v][room - 2]);

/**
 * A save with an older station: everything that was done there kept, and
 * whoever is in it (Paul, people left there) in the same room under its new
 * number. The older ones kept their rooms in these bytes too, and after them:
 *
 * - 1 and 2 (nine and twelve rooms): flags, rooms seen (word), sign,
 *   waterings, the dial's hour, the seeker's, the pump's, the weather room's,
 *   the seedlings' (words), what the vault gave; and the second flags 2, teeth,
 *   machine, victories, the machine's hour.
 * - 3 (sixteen): flags, rooms seen (word), the four choices in a byte,
 *   waterings, victories, the hours of the gallery, the pump, the weather
 *   room, the seedlings and the machine (words), flags 2 and the robot.
 * - 4 and 5: what's there now from `STATE` on, with the rooms seen as a word.
 * - 6: everything where it is now, but hardly a door shut. What was done stays
 *   done, and the gates it takes to have done it are open (`gatesFromPast`);
 *   rooms Paul only walked through don't open any.
 */
function update(mem: GameMemory): boolean {
  const v = oldStation(mem);
  if (!v) return false;
  if (v < 6) bringOver(mem, v as 1 | 2 | 3 | 4 | 5);
  mem.set8(at(2), STATION_VERSION);
  gatesFromPast(mem, roomsFoundIn(mem));
  return true;
}
function bringOver(mem: GameMemory, v: 1 | 2 | 3 | 4 | 5): void {
  /** the rooms seen: a bit by the number they had (room 16's is bit 0) */
  const read = (word: number) => {
    for (let room = 2; room <= (v < 3 ? 15 : 16); room++) if (word & (1 << (room & 15))) {
        setSeen(mem, nowRoom(v, room));
        setWalked(mem, nowRoom(v, room));
      }
  };
  if (v >= 4) {
    const old = Array.from({ length: STATION_SIZE - STATE }, (_, i) => mem.u8(at(STATE + i)));
    const was = mem.u16(at(SEEN_WAS));
    fresh(mem, 0);
    old.forEach((b, i) => mem.set8(at(STATE + i), b));
    mem.set16(at(SEEN_WAS), 0);
    read(was);
    movePeople(mem, v);
    return;
  }
  const from = 3 + { 1: 9, 2: 12, 3: 16 }[v as 1 | 2 | 3] * 5;
  const kept = { 1: 16, 2: 22, 3: 18 }[v as 1 | 2 | 3];
  const old = Array.from({ length: 22 }, (_, i) => (i < kept ? mem.u8(at(from + i)) : 0));
  const word = (i: number) => old[i] | (old[i + 1] << 8);
  fresh(mem, v === 3 ? old[3] & 3 : old[3]);
  mem.set8(at(FLAGS), old[0]);
  read(word(1));
  setWatered(mem, old[4]);
  if (v === 3) {
    mem.set8(at(PICKS), old[3]);
    setVictories(mem, old[5]);
    [GALLERY_AT, PUMP_AT, WEATHER_AT, SEEDS_AT, ASK_AT].forEach((to, i) => mem.set16(at(to), word(6 + 2 * i)));
    mem.set8(at(FLAGS2), old[16]);
    mem.set8(at(ROBOT), old[17]);
  } else {
    mem.set16(at(GALLERY_AT), old[0] & F_SEEKER ? word(5) : word(7));
    mem.set16(at(PUMP_AT), word(9));
    mem.set16(at(WEATHER_AT), word(11));
    mem.set16(at(SEEDS_AT), word(13));
    setPick(mem, TAKEN, old[15]);
    mem.set8(at(FLAGS2), old[16]);
    setPick(mem, TEETH, old[17]);
    setPick(mem, MACHINE, old[18]);
    setVictories(mem, old[19]);
    mem.set16(at(ASK_AT), word(20));
  }
  movePeople(mem, v);
}
/** Whoever is in the station stays in the same room under its new number: DS:4 and the rooms before (DS:0x0B, DS:0x0D), and the characters' own (+0 the room and kind, +2 the place). */
function movePeople(mem: GameMemory, v: number): void {
  const here = (SLOT << 8) | 0x80;
  if (mem.u16(6) === here && mem.u8(5) === STATION_KIND) for (const a of [4, 0x0b, 0x0d]) mem.set8(a, nowRoom(v, mem.u8(a)));
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const c = CHARACTERS + CHARACTER_SIZE * i;
    if (mem.u16(c + 2) === here && mem.u8(c + 1) === STATION_KIND) mem.set8(c, nowRoom(v, mem.u8(c)));
  }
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
  | "stay"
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
  | "groove"
  | "prints"
  | "glass"
  | "marks"
  | "arrakeen"
  | "turn"
  | "hollow"
  | "places"
  | "heart"
  | "arm"
  | "eye"
  | "talk"
  | RobotChoiceId
  | WestChoiceId
  | GateChoiceId
  | "worklist"
  | "main"
  | "pipe"
  | "flood"
  | "press"
  | "makeHarvester"
  | "makeOrni"
  | "makeLaser"
  | "makeWeirding";
export interface StationChoice {
  id: StationChoiceId;
  action: string;
  /** why it can't be done now */
  blocked: string | null;
  info: string;
  /** how often it works, in % (a troop's try: stationGates.ts) */
  odds?: number;
}
/** Its line in the menu: a try has its odds behind it. */
export const choiceLine = (c: { action: string; odds?: number }) => (c.odds === undefined ? c.action : `${c.action}  ${c.odds} %`);
export interface StationVisit {
  room: number;
  name: string;
  text: string;
  choices: StationChoice[];
  /** the first time in this room: the page opens by itself */
  first: boolean;
}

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
  /** the garden has had water and something is coming up; it's in flower */
  growing: boolean;
  bloom: boolean;
  /** parts the robot has (0–3); with all three it wakes */
  robot: number;
  /** it's awake and in the workshop; it's out on a job, or gone for good */
  robotAwake: boolean;
  robotAway: boolean;
  /** the main line: light in the gallery, the shaft and the worm hall */
  main: boolean;
  /** the third pipe runs down to the deep sand */
  pipe: boolean;
  /** the press runs */
  press: boolean;
  /** the west line: light in the west wing */
  west: boolean;
  /** Wen still sits by the lamp; the lamp burns */
  wen: boolean;
  lamp: boolean;
  /** the passage behind the wall is dug free; the crawler is out of the sand */
  dug: boolean;
  crawler: boolean;
  /** what people opened (stationGates.ts): the hall is dug out, the near tower taken, the shaft's guns gone, the storm masts set, the garden's beds worked, the vault's mist drawn off */
  hall: boolean;
  tower: boolean;
  guns: boolean;
  masts: boolean;
  beds: boolean;
  air: boolean;
  /** the rooms of the wing that are in use again (stationUse.ts U_*), and whether a troop of yours is there to use them */
  used: number;
  people: boolean;
  /** who has moved in for good (a bit for each crew: stationCrews.ts) */
  crews: number;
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
    growing: watered(mem) > 0 && !has(mem, F_BLOOM),
    bloom: has(mem, F_BLOOM),
    robot: ROBOT_PARTS.filter((p) => mem.u8(at(ROBOT)) & p.bit).length,
    robotAwake: robotState(mem).awake && !robotAway(mem),
    robotAway: robotAway(mem),
    main: has2(mem, F2_MAIN),
    pipe: has2(mem, F2_PIPE),
    press: has2(mem, F2_PRESS),
    west: hasWest(mem, W_LINE),
    wen: !hasWest(mem, W_REST),
    lamp: hasWest(mem, W_LAMP),
    dug: hasWest(mem, W_DUG),
    crawler: hasWest(mem, W_CRAWLER),
    hall: hasWest(mem, W_HALL),
    tower: hasWest(mem, W_TOWER),
    guns: hasWest(mem, W_GUNS) || has2(mem, F2_STAIRS),
    masts: hasWest(mem, W_MASTS),
    beds: hasWest(mem, W_BEDS),
    air: hasWest(mem, W_AIR),
    used: usedRooms(mem),
    people: crewMen(mem) > 0,
    crews: crewsThere(mem),
  };
}

/** The closest sietch with troops of yours that the blue water can still lift. */
const blueAt = (mem: GameMemory) => closest(mem, (l) => trainable(mem, l).some((t) => mem.u8(t + 0x15) < 0x64));

/** Where the bulbs for the deep sand come from: the station's own, else the closest sietch with enough. */
const feedFrom = (mem: GameMemory, n: number): LocationRec | null => (freeEquipment(mem, SLOT_DS)[6] >= n ? SELF : closest(mem, (l) => freeEquipment(mem, l.ds)[6] >= n));
const FIELD = 0x11; // how big the spice field is: a bigger one lasts longer
const DENSITY = 0x12;
const DENSITY_MAX = 0xfa;

/** The press's pieces: what each takes besides spice, and where it goes in a store. */
const PIECES = [
  { id: "makeHarvester", action: "MAKE A HARVESTER", price: "harvester", needs: null, off: HARVESTERS, one: "a harvester" },
  { id: "makeOrni", action: "MAKE AN ORNITHOPTER", price: "ornithopter", needs: null, off: ORNIS, one: "an ornithopter" },
  { id: "makeLaser", action: "MAKE A LASER GUN", price: "laser", needs: { i: 2, n: 1, name: "krys knife", names: "krys knives" }, off: LASERS, one: "a laser gun" },
  { id: "makeWeirding", action: "MAKE A WEIRDING MODULE", price: "weirding", needs: { i: 3, n: 2, name: "laser gun", names: "laser guns" }, off: WEIRDING, one: "a weirding module" },
] as const;

/** The board in the quarters: the work nobody finished, and what it takes. */
function workList(mem: GameMemory, rules: StationRules): string {
  const job = (done: boolean, name: string, what: string) => `${name}: ${done ? "crossed out" : what}.`;
  const men = workers(mem, rules);
  return `The work of the last week, on a slate on the back wall, rubbed almost away. ${job(has2(mem, F2_MAIN), "Main line to the lower levels", "two more cells, a harvester's and an ornithopter's, and men to couple them, in the hangar")} ${job(
    has2(mem, F2_PIPE),
    "Third pipe, down to the deep sand",
    "blocked, men wanted, in the cistern",
  )} ${job(has2(mem, F2_PRESS), "Press", "wants a cutting head out of a laser gun, in the hangar")} ${
    men >= rules.crew ? `You have ${men} men here to do it.` : robotHome(mem) ? "The robot can do it by itself, if it has the parts." : `It takes ${rules.crew} men: ${men ? `you have ${men} here` : "a troop has to come here, with what it needs"}.`
  }${rooms(mem)}${crewList(mem, rules)}`;
}
/** …and under it, once there's light in the west wing, what could be lived in again. */
const rooms = (mem: GameMemory) => {
  const left = hasWest(mem, W_LINE) ? useList(mem) : null;
  return left ? ` Under it, in a new hand: “We could live here.” And a list: ${left}.` : "";
};

/** What the robot is missing, and what each part comes out of. */
const ROBOT_PARTS = [
  { id: "heart", bit: R_HEART, part: "a heart", now: "a harvester's cell in its chest", action: "SCRAP A HARVESTER", i: 0, off: HARVESTERS, one: "harvester", why: "its cell for a heart" },
  { id: "arm", bit: R_ARM, part: "an arm", now: "an ornithopter's wing joint for an arm", action: "SCRAP AN ORNITHOPTER", i: 1, off: ORNIS, one: "ornithopter", why: "a wing joint for an arm" },
  { id: "eye", bit: R_EYE, part: "an eye", now: "a laser gun's crystal for an eye", action: "SCRAP A LASER GUN", i: 3, off: LASERS, one: "laser gun", why: "its crystal for an eye" },
] as const;

/** What the robot needs to know to answer (robot.ts). */
const robotHelp = (mem: GameMemory, rules: StationRules, deeds: DeedRules, world?: StationWorld): RobotHelp => ({ rules, deeds, world, target: stormTarget(mem), machine: picked(mem, MACHINE), met: seen(mem, ROOM.machine), thufir: withPaul(mem, THUFIR) });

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
export function stationVisit(mem: GameMemory, rules: StationRules, deeds: DeedRules = DEFAULT_DEEDS, world?: StationWorld): StationVisit | null {
  const room = stationRoom(mem);
  return room === null ? null : roomPage(mem, rules, room, deeds, world);
}
/**
 * Any room's page as it is now, wherever Paul is (for the status board:
 * stationBoard.ts), with whoever has moved in: a job says who would stay, and
 * one that was done before leaves that to be done.
 */
export function roomPage(mem: GameMemory, rules: StationRules, room: number, deeds: DeedRules = DEFAULT_DEEDS, world?: StationWorld): StationVisit | null {
  const v = thePage(mem, rules, room, deeds, world);
  if (!v) return null;
  const choices = v.choices.map((c) => {
    const stay = c.blocked || byRobotNow(mem, rules) ? "" : stayInfo(mem, rules, c.id);
    return stay ? { ...c, info: `${c.info.replace(/[.;]? *$/, "")}${/\. /.test(c.info) ? ". " : "; "}${stay}` } : c;
  });
  return { ...v, text: `${v.text}${crewPage(mem, room)}`, choices: [...choices, ...stayChoice(mem, rules, room)] };
}
function thePage(mem: GameMemory, rules: StationRules, room: number, deeds: DeedRules, world?: StationWorld): StationVisit | null {
  if (room < 2 || room > STATION_ROOMS) return null;
  const first = !seen(mem, room);
  if (isWestRoom(room)) {
    const v = westVisit(mem, rules, room, first, world);
    return v && { room, name: ROOM_NAMES[room], text: v.text, choices: [...gateChoices(mem, rules, room, world), ...v.choices], first: first || westNews(mem, room) };
  }
  const power = has(mem, F_POWER);
  const c = (id: StationChoiceId, action: string, info: string, blocked: string | null = null): StationChoice => ({ id, action, info, blocked });
  /** showing the robot this room */
  const walk = (m: RobotMemory): StationChoice[] => [robotWalk(mem, m)].filter((x) => x !== null);
  // (what opens a way goes first)
  const visit = (text: string, choices: StationChoice[] = []): StationVisit => ({ room, name: ROOM_NAMES[room], text, choices: [...gateChoices(mem, rules, room, world), ...choices], first });

  switch (room) {
    case ROOM.gate: {
      const dug = hasWest(mem, W_HALL);
      const door = power
        ? "The doorway at the far end stands open under a green lamp, with nothing but dark behind it."
        : "The doorway at the far end is shut by a steel door with no handle and no keyhole, only a dead lamp over it: it wants power.";
      const to = closest(mem);
      const men = crewMen(mem);
      return visit(
        first
          ? `Sand lies in long drifts down a hall of leaning iron ribs. The walls are rusted through in places, and iron rusts only where there is water. This was never a sietch: it's one of the Emperor's botanical testing stations, sealed and forgotten before the first harvester came to Arrakis. ${dug ? "Between the ribs ways lead off to the right, and to the left, where most of the station must be," : "On the right, between the ribs, the desert has come in to stay: it fills the way there up to the roof, and whatever is behind it. On the left somebody has kept a path free along the wall, to where most of the station must be,"} and a whole wall plate has come down in the sand. ${door} One thing in here has no rust on it at all: a round plate, low in the wall on the right.`
          : dug
            ? `The gate hall rings when you walk in it: iron plates, worn smooth down the middle by feet, and not a grain of sand on them. You can see on the ribs how high it lay. The hangar is to the right. On the left a corridor goes off to the west, to the quarters and the rest of the station. ${door}`
            : `The gate hall, half full of sand. On the right it goes up to the roof, and there's a draught in it that smells of oil: the station goes on behind it. On the left a path leads to a corridor. ${door} ${men ? "Your people have walked round the sand once already, with their heads on one side." : "It's nothing one man could dig, or ten."}`,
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
        `Bunks for thirty, stripped to the springs. The botanists left in a hurry, and smugglers found the place after them: ${crates ? "their crates stand open and empty" : "their crates are stacked to the ceiling, the mark of the Tueks burnt into the lids"}. A logbook lies on the last bunk.${crewMen(mem) ? " Your people have moved in between them: there are stillsuits hung up to dry, and nobody has taken the bunk with the book." : ""}${power ? " The lamps are on over the bunks, and by the doorway they've brought a blackboard out of the dark." : ""}`,
        [
          c("log", "READ THE LOGBOOK", has(mem, F_LOG) ? "read it again" : "the last page is marked"),
          ...(power ? [c("worklist", "READ THE WORK LIST", "a board by the doorway, now that there's light")] : []),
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
      const garden = watered(mem);
      const pipe = has2(mem, F2_PIPE);
      const food = feedFrom(mem, rules.feed);
      const d = mem.u8(SLOT_DS + DENSITY);
      return visit(
        `The stair ends at the edge of black water. A whole lake of it under the iron floor, enough to rust the station from the inside for a thousand years. ${power ? "The old pump over it is humming." : "An old pump stands over it, dead."} Three pipes leave it: one follows the wall out towards the desert, one goes up into the rock, and ${pipe ? "the third goes straight down, and hums." : "the third goes straight down into the floor, choked with sand."}${crewMen(mem) ? " Some of your people have come down to look at it. They stand well back from the edge, and nobody has said a word yet." : ""} Somewhere out there it drips, and rings run over the black.`,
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
            dry ?? (!has(mem, F_SHUTTER) ? "it runs into a wall: you haven't found what it feeds" : !hasWest(mem, W_BEDS) ? "the beds up there are salt and dead roots, and water would only finish them: somebody who knows plants has to work them first" : garden >= rules.waterings ? "the garden has all the water it can hold" : null),
          ),
          ...(!power
            ? []
            : pipe
              ? [
                  c(
                    "flood",
                    "FLOOD THE DEEP SAND",
                    food ? `the station's spice density ${d} goes up by ${range(rules.flood)}, for ${count(rules.feed, "bulb")}${food === SELF ? "" : ` from ${food.name}`}; a worm comes ${rules.worm} % of the time` : "",
                    dry ?? (d >= DENSITY_MAX ? "the sand round the station is as rich as it gets" : hands(mem, rules) ?? (food ? null : `something living has to go down with the water: ${count(rules.feed, "bulb")}, and no sietch on your map has them to spare`)),
                  ),
                ]
              : [c("pipe", "CLEAR THE THIRD PIPE", "it leads down to the deep sand, where spice begins", has2(mem, F2_MAIN) ? hands(mem, rules) : "the big pump needs the main line: that's coupled in the hangar")]),
        ],
      );
    }
    case ROOM.hangar: {
      const h = power ? null : closest(mem, (l) => freeEquipment(mem, l.ds)[0] > 0);
      const o = power ? null : closest(mem, (l) => freeEquipment(mem, l.ds)[1] > 0);
      const mended = has(mem, F_ORNI);
      const up = power ? "On the right a stairway leads up to the weather room, its hatch open." : "On the right a stairway ends at an iron hatch, shut.";
      const stock = mem.u16(0xa0) * 10;
      const main = has2(mem, F2_MAIN);
      const press = has2(mem, F2_PRESS);
      const busy = wait(mem, PRESS_AT);
      const cells = [there(mem, 0) ? "" : "a harvester", there(mem, 1) ? "" : "an ornithopter"].filter(Boolean);
      return visit(
        `Half the roof has come down with the dune on top of it. ${mended ? "Of the old ornithopter there's only the tarpaulin left, and a broken wing." : "An ornithopter older than any you've flown sits under a tarpaulin with a broken wing."} ${power ? "Behind it the generator runs, and a few lamps burn yellow along the wall." : "Behind it stands a generator, whole, with its power cell long dead. Any machine's cell would start it."}${press ? " Along the back wall the press is warm, and there's metal in its jaws." : power ? " Along the back wall stands a press for forging machine parts, whole, but without a cutting head." : ""} ${up} Behind you an iron stair goes down through the floor, and the air that comes up it is damp.`,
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
          ...(power && !main
            ? [
                c(
                  "main",
                  "COUPLE THE MAIN LINE",
                  "light and power for the lower levels, and for the gate that shuts them off; takes a harvester's cell and an ornithopter's, out of what your people here have with them",
                  hands(mem, rules) ?? (cells.length ? `it takes two more cells, and your people here haven't got ${cells.join(" or ")} with them` : null),
                ),
              ]
            : []),
          ...(main && !press ? [c("press", "SET UP THE PRESS", "takes a laser gun your people here have with them, for its cutting head", hands(mem, rules) ?? (there(mem, 3) ? null : "it wants a cutting head, and nobody here has a laser gun with them"))] : []),
          ...(press
            ? PIECES.map((p) => {
                const cost = rules.press[p.price];
                const n = p.needs ? there(mem, p.needs.i) : 0;
                return c(
                  p.id,
                  p.action,
                  `${p.needs ? `out of ${count(p.needs.n, p.needs.name, p.needs.names)} here and ` : "for "}${kg(cost)}; it stays at the station`,
                  busy
                    ? `the press is cooling, ${again(busy)}`
                    : hands(mem, rules) ?? (p.needs && n < p.needs.n ? `it takes ${count(p.needs.n, p.needs.name, p.needs.names)}, and there ${n === 1 ? "is one" : n ? `are ${n}` : "are none"} here` : stock < cost ? `it costs ${kg(cost)}, your stock has ${kg(stock)}` : null),
                );
              })
            : []),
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
        `${has2(mem, F2_MAIN) ? "Lamps burn along the roof of the long gallery, rib after rib, and you can see how far down it goes. It's further than you thought." : has2(mem, F2_STAIRS) ? "The long gallery is quiet, and dark as far as you can see: it only goes on, and down." : "The long gallery is quiet, and dark as far as you can see. It goes down, and at its end you run into bars as thick as your arm, from the floor to the roof: a gate, with a dead lamp over it. What runs the lamps upstairs doesn't come this far."} ${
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
      const astray = hasWest(mem, W_MASTS) ? null : "the needles all say storm, whatever you do: the masts have to be set first";
      return visit(
        `Banks of dials under the dust: wind, heat, dew. ${hasWest(mem, W_MASTS) ? "The masts outside turn, slowly, each in its own time." : "Every needle stands on storm, all the way over, as it has for longer than anybody has lived, and out there the masts hang crooked in the sand."} ${dead ? "Every needle has dropped to its pin, and the levers move nothing." : `The botanists didn't only watch the storms from here: they could lean on them.${seen(mem, ROOM.machine) ? " Now you know who did it for them." : ""}`} ${has(mem, F_SHUTTER) ? "Daylight falls in from the right, green at the edges." : "In the wall on the right there's an iron shutter, with warm light under it."}`,
        [
          ...(has(mem, F_SHUTTER) ? [] : [c("shutter", "RAISE THE SHUTTER", "there's warm light under it", hasWest(mem, W_MASTS) ? null : "it's a storm shutter: it won't go up while the masts say there's a storm out there")]),
          c("storm", "LEAN ON A STORM", f ? `over ${f.name}: it buries ${range(rules.storm)} % of its Harkonnens` : "", dead ?? astray ?? rest ?? (f ? null : "no place the Harkonnens hold on your map")),
          c("sands", "READ THE SANDS", dry.length ? `the spice at ${list(dry.map((l) => l.name))}, as if prospected` : "", dead ?? astray ?? rest ?? (dry.length ? null : "every sietch on your map is prospected")),
        ],
      );
    }
    case ROOM.vault: {
      const taken = picked(mem, TAKEN);
      const to = closest(mem);
      const why = to ? null : NOWHERE;
      if (taken) return visit("Two crates are left on the plinth, and nobody will lift them: the wire is as tight as a string. The door only waits for you to leave.");
      if (!hasWest(mem, W_AIR))
        return visit(
          `${first ? "The door lets go of a breath it has held since before the spice, and the breath is cold. " : ""}A mist lies on the floor from wall to wall, knee-deep and as flat as water, and it comes out of the drawers in threads. That's what has kept the seeds asleep in here all this time. A desert mouse has followed you in. It takes three hops, sits down, and goes to sleep. You carry it back to the gallery by its tail. On a plinth in the middle three crates stand up out of the white, and nobody is going to get to them like this.`,
        );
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
      const n = watered(mem);
      const bloom = n >= rules.waterings;
      if (!bloom && !n && !hasWest(mem, W_BEDS))
        return visit(
          "Daylight falls through sand-scoured glass: a garden under the dune, beds of grey soil as far as the wall, everything in them dead for centuries. Except in one corner, where something small and green is still alive. The soil is crusted with salt, and it's full of roots, black and as hard as wire. If you let water in here now it would run off them and be gone.",
        );
      if (!bloom && !n)
        return visit("The beds lie dark and combed under the glass, row by row, with strings from stake to stake, and round the one green thing somebody has laid a ring of stones. It's as ready as it will ever be, and as dry as the day it was sealed: the second pipe down in the cistern comes up here.");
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
      const guns = stairs || hasWest(mem, W_GUNS);
      const can = mem.u8(0x2a) >= rules.climb || withPaul(mem, STILGAR) || withPaul(mem, CHANI);
      return visit(
        `${guns ? "" : "Something clicks as you come in, twice, and you stand still. On the rim, one on each side of the stairs, two old guns have woken with the main line. Each of them has one red eye. They aren't looking at you. Whoever bolted them down pointed them into the pit, at what might come up, and they'll fire at anything that moves on those stairs. "}The gallery ends at the rim of a pit you could lose the gate hall in. The iron stops at the edge. Below it the wall is something else: dark, smooth, without a seam or a grain of rust, and far older than the station that was built on top of it. Cables as thick as your arm come down out of the dark overhead and go on down, tight as strings: something heavy hangs on them.${has2(mem, F2_MAIN) ? " The lamps round the rim are lit, and a long way down there's a pale shape on their end." : ""} ${stairs ? "On the right the stairs lead down, and you know the way now." : "On the right a stairway leads down along the wall, each step taller than a man."}`,
        [
          c("stone", "DROP A STONE", ""),
          ...(stairs ? [] : [c("stairs", "CLIMB DOWN THE STAIRS", "", !guns ? "the two guns cover every step of them" : can ? null : "the steps are taller than a man: it takes someone who climbs worms")]),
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
            : `The worm hangs over its basin and doesn't stir. It never will.${has2(mem, F2_MAIN) ? " In the floodlights you can count its rings, and somebody has: every tenth one has a notch cut beside it." : ""}`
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
      const asked = victories(mem);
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
    case ROOM.smoothPassage:
      return visit(
        first
          ? "You go in bent, through one of the round openings. There's no hall behind it yet, only a passage of the same dark metal as the shaft, round like the inside of a throat. No ribs, no lamps, no rust. The floor isn't quite flat: a groove runs down the middle of it, like the hollow in a very old step. It takes you a moment to know what wears a groove like that. Feet, one behind the other. At the far end, on the left, there's a second opening, and something behind it shines."
          : "The smooth passage, with the groove down the middle of its floor. The worm hall is to the right, the hall that shines to the left." + (has2(mem, F2_MAIN) ? " Since the main line came on a thin line of light runs along each side of the groove, to the left, like a finger pointing." : ""),
        [c("groove", "FOLLOW THE GROOVE", "it's the length of a step, over and over"), c("prints", "LOOK AT THE DUST", "somebody has walked in it")],
      );
    case ROOM.glass:
      return visit(
        first
          ? "The passage opens into a hall so long that its far end is only a guess. Glass columns stand in it in rows, floor to ceiling, full of something clear that isn't water, and in every one hangs a harness of straps. Every harness has the shape of a man. They're all empty. The straps are worn. On the left another opening leads on."
          : "The glass columns stand in their rows, lit from nowhere. You count them as you go past, and you never get the same number twice. The passage back is to the right, another opening to the left." + (has2(mem, F2_MAIN) ? " They're brighter since the main line came on, all but one, right at the end. Nobody ever ran a wire down here." : ""),
        [c("glass", "LOOK INTO THE GLASS", ""), c("marks", "READ THE MARKS", "somebody cut them into the edge of a column"), ...walk("glass")],
      );
    case ROOM.globe:
      return visit(
        first
          ? "The passage comes out on a walkway over nothing. In front of you, in the dark, with nothing to hold it, a globe turns, as big as a house and lit from inside: blue seas, white clouds, green coasts, a little ice at both ends. It takes you a long time to know it. It's the mountains that do it in the end. This is Arrakis."
          : "The globe turns in the dark over its pit, blue and white and green, and doesn't make a sound. The only way is back, to the right." + (has2(mem, F2_MAIN) ? " With the main line on, the lights along its coasts have come back, thousands of them. There's one dark patch, where the palace stands." : ""),
        [c("arrakeen", "FIND ARRAKEEN", ""), c("turn", "WATCH IT TURN", ""), ...walk("globe")],
      );
    case ROOM.moulds:
      return visit(
        first
          ? "They hooked the broken winch to a slab in this wall, and the slab gave by the width of a man before the winch did. You squeeze through, and your knife is out before you understand: the people standing along both walls aren't people. They're moulds, split open like seed pods, and each of them is hollow in the shape of a man. None of the hollows has a face. On the right there's lamplight, yellow, and the smell of rust."
          : "The moulds stand open along both walls, as clean as if somebody meant to use them tomorrow. The worm hall is back through the gap on the left, the lamplight is on the right." + (has2(mem, F2_MAIN) ? " Since the main line came on a thin line of light runs round the edge of every mould. It's cold and blue, except round the last one." : ""),
        [c("hollow", "TOUCH A HOLLOW HAND", ""), c("places", "COUNT THE MOULDS", ""), ...walk("moulds")],
      );
    case ROOM.robot: {
      const alone = fremenWith(mem);
      const page = robotPage(mem, alone.length ? ` ${list(alone)} ${alone.length === 1 ? "doesn't" : "don't"} turn their back on it.` : "");
      const robot = robotState(mem);
      const work: StationChoice[] = robotChoices(mem, robotHelp(mem, rules, deeds, world));
      if (page && (robot.parts === 7 || robot.end || robot.job)) return visit(page, [...work, ...(robotHome(mem) ? [c("talk", "TALK TO IT", "it's waiting to be told what to do")] : [])]);
      const got = ROBOT_PARTS.filter((p) => mem.u8(at(ROBOT)) & p.bit);
      const left = ROBOT_PARTS.filter((p) => !(mem.u8(at(ROBOT)) & p.bit));
      const cost = -(deeds.robotWoken ?? 0) >> 1;
      return visit(
        page ??
        (first
          ? "Somebody cut a doorway into the dark metal here and framed it in iron: the botanists had a workshop. Benches, lamps, tools laid out by size and rusted fast. And against the far wall sits what they were working on. It has the shape of a man, and it's the same clean dark metal as the walls, legs stretched out, head on its chest. One arm is gone, its chest is open and empty, and there's a hole where its one eye was. Every child in the Imperium knows the words: thou shalt not make a machine in the likeness of a human mind. Over the bench hangs a list in the director's small neat hand. “A heart, an arm, an eye. Then we ask it what happened here.”"
          : got.length
            ? `The robot sits against the far wall as you left it, with ${list(got.map((p) => p.now))}. Something in it has begun to tick. It still wants ${list(left.map((p) => p.part))}.`
            : "The robot sits against the far wall, its head on its chest. The director's list still hangs over the bench: a heart, an arm, an eye."),
        left.map((p) => {
          const from = closest(mem, (l) => freeEquipment(mem, l.ds)[p.i] > 0);
          const wakes = robot.awake ? "; it's whole again with it" : left.length === 1 ? `; it's the last part: the robot wakes${cost > 0 ? `, and it costs you ${cost} charisma` : ""}` : "";
          return c(p.id, p.action, from ? `${p.why}, from ${from.name}'s free ones${wakes}` : "", from ? null : `no sietch on your map has ${p.one === "ornithopter" ? "an" : "a"} ${p.one} to spare`);
        }),
      );
    }
  }
  return null;
}

/** Paul is in this room now: true when he's never been here (it goes onto the plan). */
export const stationWalked = (mem: GameMemory): boolean => {
  const room = stationRoom(mem);
  return room !== null && setWalked(mem, room);
};
/** The room's first words were read: its page doesn't open by itself any more. */
export function stationSeen(mem: GameMemory, room: number): void {
  setSeen(mem, room);
  westSeen(mem, room);
}

/**
 * Do one of the visit's choices (nothing when it's blocked): what happened.
 * `deeds`: WORLD/EVENTS.JSON `charisma`. `world`: for the robot's search,
 * whose find the caller keeps once the memory is written (`keepFind`).
 */
export function stationDo(mem: GameMemory, rules: StationRules, id: StationChoiceId, deeds: DeedRules, rng: { rand(): number } = random, world?: StationWorld): string {
  // (whoever does the job is who stays: the troop that tries it, else the biggest there)
  const t = isTry(id) ? gateTry(mem, rules, id).troop : null;
  const robot = byRobotNow(mem, rules);
  const text = doIt(mem, rules, id, deeds, rng, world);
  return `${text}${robot ? "" : afterJob(mem, rules, id, t)}`;
}
function doIt(mem: GameMemory, rules: StationRules, id: StationChoiceId, deeds: DeedRules, rng: { rand(): number }, world?: StationWorld): string {
  const v = stationVisit(mem, rules, deeds, world);
  const choice = v?.choices.find((c) => c.id === id);
  if (!v || !choice) return "";
  if (choice.blocked) return `${choice.action}: ${choice.blocked}.`;
  const deed = (d: Deed) => {
    const t = doDeed(mem, deeds, d);
    return t ? ` ${t}` : "";
  };
  /** the robot does the station's work, not enough men being there for it */
  const byRobot = byRobotNow(mem, rules);
  if (id === "stay") return stayDo(mem, rules, v.room);
  const gate = gateDo(mem, rules, id, v.room, deed, rng, world);
  if (gate !== null) return gate;
  const west = isWestRoom(v.room) ? westDo(mem, rules, id, deed, rng, world) : null;
  if (west !== null) return west;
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
      return `The cell comes from ${from.name}, out of ${id === "harvester" ? "a harvester" : "an ornithopter"} that won't run again. The generator coughs and catches, and a few lamps come up along the wall for the first time in centuries. The hatch at the top of the stairs swings open, and back in the gate hall something heavy slides aside.`;
    }
    case "mend":
      mem.set16(0xa0, mem.u16(0xa0) - Math.round(rules.repair / 10));
      give(mem, SELF, ORNIS, 1);
      raise(mem, F_ORNI);
      return `The smugglers bring the parts and ask no questions. By evening the old machine shakes the sand off its wings and lifts through the hole in the roof. It stands outside, and it's yours (${kg(mem.u16(0xa0) * 10)} left).`;
    case "pump": {
      const got = windtraps(mem).map((l) => {
        const was = mem.u8(l.ds + WATER);
        mem.set8(l.ds + WATER, Math.min(WATER_MAX, was + pick(rules.water, rng)));
        return `${l.name} ${was} → ${mem.u8(l.ds + WATER)}`;
      });
      later(mem, PUMP_AT, daysWith(mem, rules, "pumpmen", rules.pump));
      return `The pipe along the wall knocks, then sings. Out in the desert the Fremen are waiting at its end with every skin they own. Water: ${got.join(", ")}.`;
    }
    case "garden": {
      const n = watered(mem) + 1;
      setWatered(mem, n);
      later(mem, PUMP_AT, daysWith(mem, rules, "pumpmen", rules.pump));
      if (n < rules.waterings) return `The second pipe fills, and somewhere above you water falls on dry soil (${n} of ${rules.waterings}).`;
      const first = !has(mem, F_BLOOM);
      raise(mem, F_BLOOM);
      return `The second pipe fills, and somewhere above you the water no longer sinks away: the garden has all it can hold. A smell comes down the stairs that no Fremen has a word for.${first ? deed("garden") : ""}`;
    }
    case "worklist":
      return workList(mem, rules);
    case "main":
      takeThere(mem, 0);
      takeThere(mem, 1);
      raise2(mem, F2_MAIN);
      return `${byRobot ? "The robot takes the two cells out with its hands, carries them in under one arm, and sets them down beside the first." : "Your people take the two cells out, carry them in on poles, and set them down beside the first. Somebody counts to three."} The generator drops a whole tone, the lamps go out, and then they come on again, all of them, and from the gate hall comes a sound like a long breath: rib after rib, the lamps are lighting up along the gallery, and down.${robotWorked(mem, rules)}`;
    case "pipe":
      raise2(mem, F2_PIPE);
      return `${byRobot ? "The robot goes in head first, and for a night and half a day there's only the sound of it, further and further down. It hands up the sand in both its palms, and the sand is wet." : "They dig for a night and half a day, and hand up the sand in water skins, because it's wet. Nobody says anything about that."} Then the pipe takes a breath of its own, and you can hear how far down it goes. In the pump's log there's one line about it: “Third pipe open. The little makers will do the rest.”${robotWorked(mem, rules)}`;
    case "flood": {
      const from = feedFrom(mem, rules.feed);
      if (from) mem.set8(from.ds + BULBS, mem.u8(from.ds + BULBS) - rules.feed);
      const was = mem.u8(SLOT_DS + DENSITY);
      const now = Math.max(was, Math.min(DENSITY_MAX, was + pick(rules.flood, rng)));
      mem.set8(SLOT_DS + DENSITY, now);
      mem.set8(SLOT_DS + FIELD, Math.max(mem.u8(SLOT_DS + FIELD), Math.min(DENSITY_MAX, mem.u8(SLOT_DS + FIELD) + rules.field)));
      // (what comes up is there to be seen: nobody has to prospect it)
      mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) | 0x40);
      later(mem, PUMP_AT, daysWith(mem, rules, "pumpmen", rules.pump));
      let worm = "";
      if (rng.rand() % 100 < rules.worm)
        if (!there(mem, 0)) worm = " Then the worm comes, as it always does. It finds nobody out there, turns once round the place, and goes.";
        else if (there(mem, 1)) worm = " Then the worm comes, as it always does. The ornithopter has the harvester in the air before it breaks the surface.";
        else {
          takeThere(mem, 0);
          worm = ` Then the worm comes, as it always does, and there's no ornithopter here to lift the harvester clear. ${byRobot ? "The robot walks away from it, and it doesn't follow. The harvester can't." : "Your men get away. The harvester doesn't."}`;
        }
      return `The lake drops by the height of a hand. Far down the water meets what the little makers have left there for a thousand years, and for a while nothing happens. Towards evening the dune behind the station lifts, and splits, and the wind smells of cinnamon. Spice density at the station: ${was} → ${now}.${worm}${robotWorked(mem, rules)}`;
    }
    case "press":
      takeThere(mem, 3);
      raise2(mem, F2_PRESS);
      return `The laser gun goes into the press's head as if it had been made for it, and perhaps the press was made for something like it. The first cut goes through a finger's breadth of iron and two of the floor. ${byRobot ? "“I know this machine,” the robot says. “It made my feet.”" : "Your people look at each other. They could make things with this."}${robotWorked(mem, rules)}`;
    case "makeHarvester":
    case "makeOrni":
    case "makeLaser":
    case "makeWeirding": {
      const p = PIECES.find((x) => x.id === id)!;
      if (p.needs) for (let i = 0; i < p.needs.n; i++) takeThere(mem, p.needs.i);
      mem.set16(0xa0, mem.u16(0xa0) - Math.round(rules.press[p.price] / 10));
      give(mem, SELF, p.off, 1);
      later(mem, PRESS_AT, daysWith(mem, rules, "smiths", rules.work));
      return `The press works through the night, and ${byRobot ? "the robot" : "your people"} with it. In the morning there's ${p.one} on the hangar floor, still too hot to touch (${kg(mem.u16(0xa0) * 10)} left). It's the station's: any troop here can take it.${robotWorked(mem, rules)}`;
    }
    case "still":
      raise(mem, F_SEEKER);
      return "You don't breathe. The needle drifts past your cheek, close enough to smell the poison, looks for you in the empty gallery, and slides back into the wall. Its little door shuts behind it. The way is open.";
    case "catch":
      if (mem.u8(0x0a) & 2 || rng.rand() & 0x100) {
        raise(mem, F_SEEKER);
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
          return "The dial goes round without a sound, and the round door swings out as if it had been oiled this morning.";
      }
      later(mem, GALLERY_AT, rules.jam);
      return `The dial turns half way and stops, and bolts slam home inside the door.${rules.jam ? ` It lets go ${rules.jam === 1 ? "tomorrow" : `in ${rules.jam} days`}.` : ""} Whoever chose the sign must have written it down somewhere.`;
    case "shutter":
      raise(mem, F_SHUTTER);
      return "The shutter goes up a hand's breadth at a time, and the light that comes in under it isn't lamplight.";
    case "storm": {
      const f = stormTarget(mem)!;
      const { men, of } = bury(mem, f, pick(rules.storm, rng));
      later(mem, WEATHER_AT, daysWith(mem, rules, "watchers", rules.weather));
      return `You lean on the dials, and far off the sky goes brown. The storm walks over ${f.name} for a day and a night. When it has passed, ${men} of its ${of} Harkonnens are under the sand.`;
    }
    case "sands": {
      const got = unprospected(mem);
      for (const l of got) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) | 0x40);
      later(mem, WEATHER_AT, daysWith(mem, rules, "watchers", rules.weather));
      return `The wind carries more than sand, and these needles were made to weigh it. You read off the spice at ${list(got.map((l) => l.name))}: no need to send the prospectors there.`;
    }
    case "bulbs":
    case "weirding":
    case "atomics": {
      const to = closest(mem)!;
      const [off, one, many] = ({ bulbs: [BULBS, "bulb", "bulbs"], weirding: [WEIRDING, "weirding module", "weirding modules"], atomics: [ATOMICS, "atomic", "atomics"] } as const)[id];
      const n = give(mem, to, off, rules.vault[id]);
      setPick(mem, TAKEN, id === "bulbs" ? 1 : id === "weirding" ? 2 : 3);
      return `You lift the crate, and above the door the blades begin to count. ${count(n, one, many)} for ${to.name}. The other two stay behind for good.`;
    }
    case "seeds": {
      const to = closest(mem)!;
      const n = give(mem, to, BULBS, pick(rules.bulbs, rng));
      later(mem, SEEDS_AT, daysWith(mem, rules, "gardeners", rules.seeds));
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
      return `They come off the rack like tools off a wall. Cut and ground they make ${count(n, "krys knife", "krys knives")} for ${to.name}.${fremenWith(mem).length ? ` ${list(fremenWith(mem))} won't look at them.` : ""}${deed("wormTeeth")} In the far wall the slab slides aside without a sound. Nobody touched it. It was waiting to see what you would do.`;
    }
    case "rest": {
      setPick(mem, TEETH, 2);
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
      const n = Math.min(15, victories(mem) + 1);
      setVictories(mem, n);
      setPick(mem, MACHINE, M_USED);
      later(mem, ASK_AT, rules.ask);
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
      return `You tell it that you're leaving and that nobody will come down here again. It thinks about that. “They always come back,” it says, and then the hum goes down and down until you can't hear it.${deed("machineSealed")} The slab in the doorway has begun to move: when you're through, it shuts for good.`;
    case "break": {
      const from = closest(mem, (l) => freeEquipment(mem, l.ds)[5] > 0)!;
      mem.set8(from.ds + ATOMICS, mem.u8(from.ds + ATOMICS) - 1);
      const heard = breakMachine(mem, rules, deed);
      return `The atomic comes down the shaft on the worm's own cables, from ${from.name}, and you set it at the machine's feet. It watches you do it. “You could have asked,” it says. The whole desert feels it. When you climb down again there's a heap of dark metal, and there's already rust on it.${heard}`;
    }
    case "groove":
      return "You put your foot into it and it fits, and so does the next. It isn't one man's walk: they were all made to take the same step. Nobody ever walked beside it, and only one edge is worn, the one you'd wear away if you always went to the left.";
    case "prints":
      return "There's a thousand years of dust on the floor, and there are prints under the dust: bare feet, one behind the other, right down the middle of the groove. They all go to the left. You count twenty-one. You look for the ones coming back.";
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
      const again = robotState(mem).awake;
      const whole = givePart(mem, p.bit);
      const did = {
        heart: `They take a harvester apart at ${from.name} and carry its cell down the stairs in a sling. It goes into the open chest as if the hollow had been made for it, and something in there begins to tick.`,
        arm: `They take an ornithopter apart at ${from.name}, and bring you the joint of a wing. It's too long, and the colour of sand. You hold it to the shoulder, and the dark metal closes round it by itself.`,
        eye: `They take a laser gun apart at ${from.name}. All you want of it is the crystal, no bigger than a date stone. You set it in the empty socket, and it stays there.`,
      }[id];
      if (again) return `${did} The robot opens its new hand and closes it. “Thank you,” it says. “I'll be more careful with this one.”`;
      if (!whole) return did;
      const friends = fremenWith(mem);
      return `${did} For a moment nothing else happens. Then the robot lifts its head off its chest and finds you. It gets up, and goes on getting up until it has to stoop under the lamps. It looks at its new hand, opens it and closes it. “Thank you,” it says. “Who won?”${friends.length ? ` ${list(friends)} ${friends.length === 1 ? "has a knife" : "have their knives"} out, for all the good it would do.` : ""}${deed("robotWoken")}`;
    }
    case "talk":
      return robotWords(mem, picked(mem, MACHINE), seen(mem, ROOM.machine));
    default: {
      const r = robotDo(mem, id as RobotChoiceId, robotHelp(mem, rules, deeds, world), rng);
      if (!r.broke) return r.text;
      return `${r.text}${breakMachine(mem, rules, deed)}`;
    }
  }
}

/** The machine is broken: what comes of it, whoever did it. */
function breakMachine(mem: GameMemory, rules: StationRules, deed: (d: Deed) => string): string {
  setPick(mem, MACHINE, M_BROKEN);
  if (rules.morale) allMotivationUp(mem, rules.morale);
  return `${deed("machineBroken")} Every troop of yours has heard what you broke (motivation up by ${rules.morale}). In the weather room all the needles have dropped at once.`;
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

const ROOMS_INSIDE = Array.from({ length: STATION_ROOMS - 1 }, (_, i) => i + 2);
/** A line for the map's card and the notes: what's ready at the station (null: it isn't on your map). */
export function stationStatus(mem: GameMemory, rules: StationRules): string | null {
  if (!stationFound(mem)) return null;
  const power = has(mem, F_POWER);
  if (!ROOMS_INSIDE.some((r) => seen(mem, r))) return "not explored yet";
  // what a troop sent there could do next
  const wants = trails(mem, rules, () => false).filter((t) => t.kind === "sand" || t.kind === "fight" || t.kind === "plants").map((t) => t.next);
  const wanted = wants.length ? `wants ${list(wants)}` : "";
  if (!power) return [wanted, "no power yet"].filter(Boolean).join(", ");
  const out: string[] = wanted ? [wanted] : [];
  const live = living(mem, rules);
  if (live) out.push(`${live} live here`);
  const say = (name: string, days: number) => out.push(`${name} ${days ? (days <= 1 ? "tomorrow" : `in ${days} days`) : "ready"}`);
  say("pump", wait(mem, PUMP_AT));
  if (picked(mem, MACHINE) !== M_BROKEN) say("weather room", wait(mem, WEATHER_AT));
  if (has(mem, F_SHUTTER)) {
    const n = watered(mem);
    if (n >= rules.waterings) say("seedlings", wait(mem, SEEDS_AT));
    else out.push(`garden ${n} of ${rules.waterings}`);
  }
  if (seen(mem, ROOM.machine) && picked(mem, MACHINE) <= M_USED) say("the machine", wait(mem, ASK_AT));
  if (has2(mem, F2_PRESS)) say("press", wait(mem, PRESS_AT));
  if (has2(mem, F2_PIPE)) out.push(`spice density ${mem.u8(SLOT_DS + DENSITY)}`);
  const parts = stationState(mem)!.robot;
  const robot = robotState(mem);
  if (robot.job) out.push(robot.days ? `the robot back ${robot.days === 1 ? "tomorrow" : `in ${robot.days} days`}` : "the robot is back");
  else if (robot.awake && !robot.end && parts < ROBOT_PARTS.length) out.push("the robot wants an arm");
  else if (!robot.awake && seen(mem, ROOM.robot) && parts < ROBOT_PARTS.length) out.push(`the robot has ${parts} of ${ROBOT_PARTS.length} parts`);
  out.push(...westStatus(mem));
  return out.join(", ");
}
