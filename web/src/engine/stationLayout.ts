/**
 * The old testing station's rooms (station.ts): how they lie, which doors
 * what was done has opened, and where all of it is kept. Apart from the rest
 * so that world.ts can read them without pulling it in.
 *
 * Two places in the game's data segment, neither read nor written by the game:
 *
 * - DS:0xBC06..0xBC6D, 104 bytes, saved: the end of the dialogue area that
 *   DIALOGUE.HSQ (0x1190 bytes) doesn't fill. **What was done** is kept here,
 *   so it goes with a save. Up to version 5 the rooms were in here as well.
 * - DS:0x2306..0x2405, 256 bytes, not saved: a run of zeros in the EXE's own
 *   data. In the running game **the rooms** go here (game/stationLive.ts), as
 *   the game reads them: 5 bytes a room, 51 at most. They follow from what was
 *   done (`stationRoomRecord`), so nothing is lost when a save is loaded.
 */
import type { GameMemory } from "./memory";

export const STATION_DS = 0xaa76 + 0x1190;
export const STATION_SIZE = 0x68;
/** Where the running game finds the rooms, and how much is free there. */
export const STATION_ROOMS_DS = 0x2306;
export const STATION_ROOMS_FREE = 0x100;
/** The sietch kind it takes (+8 of its record): no place of the game has 0x11–0x1F. */
export const STATION_KIND = 0x1f;
/** What the third byte says: 1 = the first station's nine rooms, 2 = twelve, 3 = sixteen, with the gate hall as room 2, 4 = with the gate hall as room 4, 5 = as room 3, 6 = with the west wing, 7 = with most of it shut off until people open it (stationGates.ts; station.ts brings such saves up to date). */
export const STATION_VERSION = 7;

/** Its figure on the map screens (game/stationFigure.ts): how big, and where the place's point is in it (the sietch's is 27×14, centred). */
export const STATION_FIGURE = { w: 27, h: 17, dx: 13, dy: 10 } as const;

/** The garden's section byte once it's in bloom. */
export const BLOOM_SECTION = 0x7c;

/** The rooms, by the game's number (1 = the view from outside). */
export const ROOM = {
  outside: 1,
  quarters: 2,
  corridor: 3,
  cistern: 4,
  hangar: 5,
  gallery: 6,
  weather: 7,
  vault: 8,
  garden: 9,
  shaft: 10,
  wormHall: 11,
  machine: 12,
  glass: 13,
  globe: 14,
  moulds: 15,
  robot: 16,
  gate: 17,
  // the west wing
  mess: 18,
  kitchen: 19,
  northPassage: 20,
  wash: 21,
  crossing: 22,
  lockers: 23,
  records: 24,
  tower: 25,
  signal: 26,
  darkPassage: 27,
  drying: 28,
  infirmary: 29,
  tanks: 30,
  outerPassage: 31,
  crawler: 32,
  filters: 33,
  lock: 34,
  farTower: 35,
  lamp: 36,
  wallPassage: 37,
  southCrossing: 38,
  sanded: 39,
  buried: 40,
  stores: 41,
  cell: 42,
  farCell: 43,
  // between the worm hall and the glass hall
  smoothPassage: 44,
} as const;
export const STATION_ROOMS = 44;
/** The shaft and what's below it: far older than the station on top. */
export const isDeepRoom = (room: number) => (room >= ROOM.shaft && room <= ROOM.robot) || room === ROOM.smoothPassage;
/** The corridor and everything behind it. */
export const isWestRoom = (room: number) => room === ROOM.corridor || (room >= ROOM.mess && room <= ROOM.farCell);

/**
 * Every room: its cave (section byte), and where up, right, down and left
 * lead once every door is open.
 *
 *                                                                            12 machine room
 *                                                                            │
 *                             14 globe ── 13 glass hall ── 44 smooth passage ─ 11 worm hall ── 15 moulds ── 16 workshop
 *                                                                            │
 *                                                                            10 shaft
 *                                                                            │ (down from the gallery)
 *
 *  lamp                infirmary  signal   lockers ── wash house ─ kitchen
 *   │                     │         │         │                      │
 *  far     drying       dark      tower     the       north         mess
 *  tower ─ room ─────── passage ══ foot ─── crossing ─ passage ──── hall            6 gallery ── 8 vault
 *   │        │            ┊         │         │                      │               │
 *  sand    filter       crawler   tanks     records   2 quarters ─ 3 corridor ───── 17 gate ─── 5 hangar ─ 7 weather ─ 9 garden
 *  lock ── room ─────── bay                 office                   │               │             │
 *            │            │                   │                      │               1 outside     4 cistern
 *          stores ───── buried ══ sanded ── south ──── wall ──────── outer
 *                       passage   passage   crossing   passage       passage
 *                                   │                   │
 *                                 far cell            cell
 *
 * (═ shut until something is done; ┊ only down)
 *
 * As you find it only 1, 17, 3 and 2 are open: sand fills the way to the
 * hangar and the corridor's stairs. `DOORS` has everything that shuts a way,
 * stationGates.ts who opens it.
 *
 * Three rooms have to have the numbers they have, because the game does
 * something of its own in every room of that number (kind < 0x20):
 *
 * - **2**: it seats a place's troops there (loc_03127), and a troop's leader
 *   lets nobody past him into a room above 3 unless Stilgar is there (DIALOGUE
 *   entry 124, "Wait… I haven't finished yet!", its condition DS:0x0C > 3). So
 *   room 2 is the quarters, whose only way out is room **3**, the corridor:
 *   your people have the bunks, and the rest of the station stays open with a
 *   troop in it. Its cave is one with places for people (0x7D has none).
 * - **4**: it's a sietch's pool, and the game lets rings run over it with a
 *   drip (room_frame_task @0xC0B6, added by @0x3A7C). So room 4 is the
 *   cistern, with the pool's own cave, 0x7D.
 *
 * The original has twelve sietch caves to draw, and there are 43 rooms here,
 * so a cave stands for several of them. A room and all the rooms next to it
 * have different ones, though: with the room you're in known, a cave can only
 * be one of them, and that's whose picture goes over it (game/hdStation.ts).
 */
export const STATION_NEW_ROOMS: readonly (readonly number[])[] = [
  [0x01, 17, 0xfe, 0xfd, 0xfc],
  [0x72, 0, 3, 0, 0],
  [0x7c, 18, 17, 31, 2],
  [0x7d, 5, 0, 0, 0],
  [0x79, 0, 7, 4, 17],
  [0x77, 10, 8, 17, 0],
  [0x7b, 0, 9, 0, 5],
  [0x7a, 0, 0, 0, 6],
  [0x76, 0, 0, 0, 7],
  [0x74, 11, 0, 6, 0],
  [0x75, 12, 15, 10, 44],
  [0x78, 0, 0, 11, 0],
  [0x76, 0, 44, 0, 14],
  [0x7d, 0, 13, 0, 0],
  [0x7b, 0, 16, 0, 11],
  [0x7c, 0, 0, 0, 15],
  [0x73, 6, 5, 1, 3],
  // the west wing
  [0x78, 19, 0, 3, 20],
  [0x74, 0, 0, 18, 21],
  [0x7a, 0, 18, 0, 22],
  [0x72, 0, 19, 0, 23],
  [0x79, 23, 20, 24, 25],
  [0x75, 0, 21, 22, 0],
  [0x73, 22, 0, 38, 0],
  [0x76, 26, 22, 30, 27],
  [0x74, 0, 0, 25, 0],
  [0x77, 29, 25, 32, 28],
  [0x72, 0, 27, 33, 35],
  [0x73, 0, 0, 27, 0],
  [0x7b, 25, 0, 0, 0],
  [0x77, 3, 0, 0, 37],
  [0x75, 0, 0, 40, 33],
  [0x7b, 28, 32, 41, 34],
  [0x7c, 35, 33, 0, 0xfc], // left: the lock's outer door, into the desert
  [0x7a, 36, 28, 34, 0],
  [0x77, 0, 0, 35, 0],
  [0x78, 0, 31, 42, 38],
  [0x7c, 24, 37, 0, 39],
  [0x7a, 0, 38, 43, 40],
  [0x79, 32, 39, 0, 41],
  [0x78, 33, 40, 0, 0],
  [0x73, 37, 0, 0, 0],
  [0x75, 39, 0, 0, 0],
  // below
  [0x79, 0, 11, 0, 13],
];
if (STATION_NEW_ROOMS.length !== STATION_ROOMS || STATION_ROOMS * 5 > STATION_ROOMS_FREE) throw new Error("the station's rooms don't fit");
/** Each room's section byte when the station is new (the cave the original draws there). */
export const STATION_ROOM_SECTIONS: readonly number[] = STATION_NEW_ROOMS.map((r) => r[0]);

/** Where each room lies: columns to the right, rows down, the gate hall at 0, 0. */
export const STATION_PLAN: Readonly<Record<number, readonly [x: number, y: number]>> = {
  1: [0, 1],
  2: [-2, 0],
  3: [-1, 0],
  4: [1, 1],
  5: [1, 0],
  6: [0, -1],
  7: [2, 0],
  8: [1, -1],
  9: [3, 0],
  10: [0, -2],
  11: [0, -3],
  12: [0, -4],
  13: [-2, -3],
  14: [-3, -3],
  15: [1, -3],
  16: [2, -3],
  17: [0, 0],
  18: [-1, -1],
  19: [-1, -2],
  20: [-2, -1],
  21: [-2, -2],
  22: [-3, -1],
  23: [-3, -2],
  24: [-3, 0],
  25: [-4, -1],
  26: [-4, -2],
  27: [-5, -1],
  28: [-6, -1],
  29: [-5, -2],
  30: [-4, 0],
  31: [-1, 1],
  32: [-5, 0],
  33: [-6, 0],
  34: [-7, 0],
  35: [-7, -1],
  36: [-7, -2],
  37: [-2, 1],
  38: [-3, 1],
  39: [-4, 1],
  40: [-5, 1],
  41: [-6, 1],
  42: [-2, 2],
  43: [-4, 2],
  44: [-1, -3],
};

// ---- what was done: the saved bytes ----------------------------------------

/** Rooms whose first words were read: a bit each, room 1's first. */
export const SEEN = 3;
/** The west wing's tiny finds (stationWest.ts): a bit each, 64 at most. */
export const FOUND = 9;
export const WEST = 17; // word: W_*
export const MOUSE = 19; // where the mouse is on its way (stationWest.ts)
export const SIGNAL_AT = 20; // word: the signal room can be used again
export const LAMP_AT = 22; // word: somebody has seen the lamp again
/** Rooms you've set foot in, a bit each like SEEN (a page can be missed by walking on quickly). */
export const WALKED = 24;
/** Rooms of the wing put back into use (stationUse.ts U_*), the day their good was counted up to (+ 1; 0: not yet), and the hours when Paul can sit down in the mess hall again and the papers are sorted. */
export const USED = 30;
export const USED_DAY = 31; // word
export const MEAL_AT = 33; // word
export const SORT_AT = 35; // word
export const TRY_AT = 37; // word: after a failed try your people will have another go (stationGates.ts)
export const CREWS_AT = 39; // word: who has moved in for good, a bit for each crew (stationCrews.ts)
// (41–82: free. From here on it's where versions 4 and 5 had it.)
export const STATE = 83;
export const FLAGS = STATE; // F_*
/** Versions 4 and 5: the rooms seen, one word. */
export const SEEN_WAS = STATE + 1;
export const PICKS = STATE + 3; // four choices of two bits: SIGN, TAKEN, TEETH, MACHINE
export const COUNTS = STATE + 4; // low half: times the garden was watered, high half: victories the machine gave
export const GALLERY_AT = STATE + 5; // word: the gallery opens again after the seeker, and once that's gone the dial works again (0: now)
export const PUMP_AT = STATE + 7; // word
export const WEATHER_AT = STATE + 9; // word
export const SEEDS_AT = STATE + 11; // word
export const ASK_AT = STATE + 13; // word: the machine can be asked again
export const PRESS_AT = STATE + 15; // word: the press is free again
export const FLAGS2 = STATE + 17; // F2_*
/** The robot: its parts and job, the day it's back, its story (robot.ts). */
export const ROBOT = STATE + 18;
if (ROBOT + 3 !== STATION_SIZE) throw new Error("the station's state doesn't fit");

// PICKS: each one's place
export const SIGN = 0; // the vault's sign, 0–3
export const TAKEN = 2; // what was taken from the vault (1–3)
export const TEETH = 4; // the worm's teeth: 1 taken, 2 laid to rest
export const MACHINE = 6; // M_*

export const F_POWER = 1;
export const F_SEEKER = 2; // the hunter-seeker is dealt with
export const F_CRATES = 4;
export const F_LOG = 8;
export const F_DIAL = 0x10; // the vault is open
export const F_SHUTTER = 0x20;
export const F_ORNI = 0x40;
export const F_BLOOM = 0x80; // the garden is in flower

export const F2_STAIRS = 1; // the way down the shaft
export const F2_BLUE = 2; // the blue water was shared
export const F2_KNOCK = 4; // something knocked back
export const F2_SATCHEL = 8; // the satchel under the wall plate
export const F2_MAIN = 0x10; // the main line: light on the way down
export const F2_PIPE = 0x20; // the third pipe is clear
export const F2_PRESS = 0x40; // the press in the hangar runs

export const W_LINE = 1; // the west line: light in the wing, and the steel doors open
export const W_DUG = 2; // the passage along the wall is dug free
export const W_KEY = 4; // eight tags hang on the board: the far tower's key
export const W_REST = 8; // Wen was laid to rest
export const W_LAMP = 0x10; // the lamp burns
export const W_CALL = 0x20; // the old call was switched off
export const W_MAKERS = 0x40; // the little makers went down the pipe
export const W_CRAWLER = 0x80; // the crawler was dug out
// what people opened (stationGates.ts)
export const W_HALL = 0x100; // the gate hall and the corridor's stairs are dug out
export const W_TOWER = 0x200; // the Harkonnens are out of the near tower
export const W_GUNS = 0x400; // the two guns in the shaft are gone
export const W_MASTS = 0x800; // the storm masts are set right
export const W_BEDS = 0x1000; // the garden's beds are ready for water
export const W_AIR = 0x2000; // what kept the vault's seeds asleep is drawn off

// the machine: 0 = nobody asked it anything yet
export const M_USED = 1;
export const M_SEALED = 2;
export const M_BROKEN = 3;

export const at = (off: number) => STATION_DS + off;
export const has = (mem: GameMemory, f: number) => (mem.u8(at(FLAGS)) & f) !== 0;
export const raise = (mem: GameMemory, f: number) => mem.set8(at(FLAGS), mem.u8(at(FLAGS)) | f);
export const has2 = (mem: GameMemory, f: number) => (mem.u8(at(FLAGS2)) & f) !== 0;
export const raise2 = (mem: GameMemory, f: number) => mem.set8(at(FLAGS2), mem.u8(at(FLAGS2)) | f);
export const hasWest = (mem: GameMemory, f: number) => (mem.u16(at(WEST)) & f) !== 0;
export const raiseWest = (mem: GameMemory, f: number) => mem.set16(at(WEST), mem.u16(at(WEST)) | f);
export const picked = (mem: GameMemory, what: number) => ((mem.u8(at(PICKS)) >> what) & 3) as 0 | 1 | 2 | 3;
export const setPick = (mem: GameMemory, what: number, v: number) => mem.set8(at(PICKS), (mem.u8(at(PICKS)) & ~(3 << what)) | ((v & 3) << what));
const bit = (mem: GameMemory, from: number, n: number) => (mem.u8(at(from + (n >> 3))) & (1 << (n & 7))) !== 0;
const setBit = (mem: GameMemory, from: number, n: number) => mem.set8(at(from + (n >> 3)), mem.u8(at(from + (n >> 3))) | (1 << (n & 7)));
export const seen = (mem: GameMemory, room: number) => bit(mem, SEEN, room - 1);
export const setSeen = (mem: GameMemory, room: number) => setBit(mem, SEEN, room - 1);
export const walked = (mem: GameMemory, room: number) => bit(mem, WALKED, room - 1);
/** You're in that room: true when it's the first time. */
export function setWalked(mem: GameMemory, room: number): boolean {
  if (room < 1 || room > STATION_ROOMS || walked(mem, room)) return false;
  setBit(mem, WALKED, room - 1);
  return true;
}
export const found = (mem: GameMemory, find: number) => bit(mem, FOUND, find);
export const setFound = (mem: GameMemory, find: number) => setBit(mem, FOUND, find);

/** The station's bytes are there ("RS"): its version, else 0. */
const versionAt = (mem: GameMemory) => (mem.has(STATION_DS, STATION_SIZE) && mem.u8(STATION_DS) === 0x52 && mem.u8(STATION_DS + 1) === 0x53 ? mem.u8(STATION_DS + 2) : 0);
/** The station with all its rooms. */
export const isStationRooms = (mem: GameMemory) => versionAt(mem) === STATION_VERSION;
/** …as an older station left them (1: nine rooms, 2: twelve, 3–5: sixteen, under other numbers, 6: all of them, with hardly anything shut), or 0. */
export const oldStation = (mem: GameMemory): 0 | 1 | 2 | 3 | 4 | 5 | 6 => {
  const v = versionAt(mem);
  return v >= 1 && v <= 6 ? (v as 1 | 2 | 3 | 4 | 5 | 6) : 0;
};

/** A door: the room and the way it's in (1 up, 2 right, 3 down, 4 left), and whether what was done has opened it. */
const DOORS: readonly { room: number; way: 1 | 2 | 3 | 4; open: (mem: GameMemory) => boolean }[] = [
  // (sand: the way to the right, and the corridor's two stairs)
  { room: ROOM.gate, way: 2, open: (m) => hasWest(m, W_HALL) },
  { room: ROOM.corridor, way: 1, open: (m) => hasWest(m, W_HALL) },
  { room: ROOM.corridor, way: 3, open: (m) => hasWest(m, W_HALL) },
  { room: ROOM.gate, way: 1, open: (m) => has(m, F_POWER) },
  { room: ROOM.hangar, way: 2, open: (m) => has(m, F_POWER) },
  { room: ROOM.weather, way: 2, open: (m) => has(m, F_SHUTTER) },
  // the gate at its far end hangs on the main line (whoever has climbed the stairs has been through it)
  { room: ROOM.gallery, way: 1, open: (m) => has(m, F_SEEKER) && has2(m, F2_MAIN | F2_STAIRS) },
  // the vault shuts for good behind you once a crate is lifted
  { room: ROOM.gallery, way: 2, open: (m) => has(m, F_DIAL) && !picked(m, TAKEN) },
  { room: ROOM.shaft, way: 1, open: (m) => has2(m, F2_STAIRS) },
  { room: ROOM.wormHall, way: 1, open: (m) => picked(m, TEETH) > 0 && picked(m, MACHINE) !== M_SEALED },
  { room: ROOM.crossing, way: 4, open: (m) => hasWest(m, W_TOWER) },
  { room: ROOM.tower, way: 4, open: (m) => hasWest(m, W_LINE) },
  { room: ROOM.sanded, way: 4, open: (m) => hasWest(m, W_DUG) },
  { room: ROOM.buried, way: 2, open: (m) => hasWest(m, W_DUG) },
  { room: ROOM.farTower, way: 1, open: (m) => hasWest(m, W_KEY) },
];

/** A room's record [section, up, right, down, left] as what was done leaves it (a shut door leads back into its own room), or null (no such room, or no station in this memory). */
export function stationRoomRecord(mem: GameMemory, room: number): Uint8Array | null {
  if (room < 1 || room > STATION_ROOMS || !isStationRooms(mem)) return null;
  const rec = Uint8Array.from(STATION_NEW_ROOMS[room - 1]);
  for (const d of DOORS) if (d.room === room && !d.open(mem)) rec[d.way] = room;
  if (room === ROOM.garden && has(mem, F_BLOOM)) rec[0] = BLOOM_SECTION;
  return rec;
}
/** All of them one after the other, as the running game reads them (at STATION_ROOMS_DS). */
export function stationRoomTable(mem: GameMemory): Uint8Array {
  const out = new Uint8Array(STATION_ROOMS * 5);
  for (let n = 1; n <= STATION_ROOMS; n++) out.set(stationRoomRecord(mem, n) ?? STATION_NEW_ROOMS[n - 1], (n - 1) * 5);
  return out;
}

/** The way between these two is shut at first: a door that opens as things are worked out. */
export const opensLater = (a: number, b: number): boolean =>
  DOORS.some((d) => (d.room === a && STATION_NEW_ROOMS[a - 1][d.way] === b) || (d.room === b && STATION_NEW_ROOMS[b - 1][d.way] === a));

/** The rooms a way leads to from this one or that lead into it, doors shut or not. */
export const roomsNextTo = (room: number): number[] => {
  const out = new Set<number>();
  STATION_NEW_ROOMS.forEach((r, i) => {
    for (const to of r.slice(1)) if (to >= 1 && to <= STATION_ROOMS && (i + 1 === room || to === room)) out.add(i + 1 === room ? to : i + 1);
  });
  return [...out];
};

/** One room of the plan: a room you've been in, or one behind a way you've seen and not taken. */
export interface PlanRoom {
  room: number;
  x: number;
  y: number;
  been: boolean;
}
/** A way on it: between two rooms, or a shut door out of one (`to` is where it would lead). */
export interface PlanWay {
  from: number;
  to: number;
  shut: boolean;
  /** the way out of `from` it is */
  way: 1 | 2 | 3 | 4;
  /** it only goes from `from` to `to` */
  oneWay: boolean;
}
/** What you know of the station's plan: the rooms you've been in, and the ways out of them. */
export function stationPlan(mem: GameMemory): { rooms: PlanRoom[]; ways: PlanWay[] } {
  const rooms = new Map<number, PlanRoom>();
  const put = (room: number, been: boolean) => {
    const [x, y] = STATION_PLAN[room];
    if (been || !rooms.has(room)) rooms.set(room, { room, x, y, been });
  };
  const ways: PlanWay[] = [];
  for (let n = 1; n <= STATION_ROOMS; n++) if (walked(mem, n)) put(n, true);
  for (const { room } of [...rooms.values()]) {
    const now = stationRoomRecord(mem, room);
    if (!now) continue;
    STATION_NEW_ROOMS[room - 1].forEach((to, way) => {
      if (!way || to < 1 || to > STATION_ROOMS || ways.some((w) => w.from === to && w.to === room)) return;
      const shut = now[way] !== to;
      // (what's behind a door that has never opened isn't known: only that there's a door)
      if (!shut) put(to, false);
      ways.push({ from: room, to, shut, way: way as PlanWay["way"], oneWay: !STATION_NEW_ROOMS[to - 1].slice(1).includes(room) });
    });
  }
  return { rooms: [...rooms.values()], ways };
}

/** A place on the map is the station (`l`: its record's address and kind). */
export const isStationPlace = (mem: GameMemory, l: { ds: number; kind: number }) => l.kind === STATION_KIND && isStationRooms(mem);
