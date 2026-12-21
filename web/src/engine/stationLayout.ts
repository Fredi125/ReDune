/**
 * Where the old testing station's rooms are kept (station.ts): apart from it
 * so that world.ts can read them without pulling the rest in.
 *
 * DS:0xBC06..0xBC6D: the end of the saved dialogue area that DIALOGUE.HSQ
 * (0x1190 bytes) doesn't fill. Zero in every save, read by nothing.
 */
import type { GameMemory } from "./memory";

export const STATION_DS = 0xaa76 + 0x1190;
export const STATION_SIZE = 0x68;
/** The sietch kind it takes (+8 of its record): no place of the game has 0x11–0x1F. */
export const STATION_KIND = 0x1f;
export const STATION_ROOMS = 12;
/** What the third byte says: 1 = the nine rooms of the first station (station.ts brings such a save up to date), 2 = these twelve. */
export const STATION_VERSION = 2;

/** The garden's section byte once it's in bloom. */
export const BLOOM_SECTION = 0x7c;

/**
 * The rooms when the station is new: [section, up, right, down, left].
 *
 *                 12 the last room
 *                 │
 *                 11 worm hall
 *                 │
 *                 10 shaft
 *                 │
 *     4 cistern   6 gallery ─── 8 vault
 *     │           │
 *     3 quarters ─ 2 gate hall ─ 5 hangar ─ 7 weather room ─ 9 garden
 *                 │
 *                 1 outside
 *
 * The station lies at the surface; from the gallery on it goes down.
 */
export const STATION_NEW_ROOMS: readonly (readonly number[])[] = [
  [0x01, 2, 0xfe, 0xfd, 0xfc],
  [0x73, 2, 5, 1, 3], // up: the steel door, no power
  [0x72, 4, 2, 0, 0],
  [0x7d, 0, 0, 3, 0],
  [0x79, 0, 5, 0, 2], // right: the hatch at the top of the stairs, no power
  [0x77, 6, 6, 2, 0], // up: past the hunter-seeker; right: the vault's dial
  [0x7b, 0, 7, 0, 5], // right: the shutter
  [0x7a, 0, 0, 0, 6],
  [0x76, 0, 0, 0, 7],
  [0x74, 10, 0, 6, 0], // up: down the stairs
  [0x75, 11, 0, 10, 0], // up: the slab that waits for the choice about the teeth
  [0x78, 0, 0, 11, 0],
];
/** Each room's section byte when the station is new (the cave the original draws there). */
export const STATION_ROOM_SECTIONS: readonly number[] = STATION_NEW_ROOMS.map((r) => r[0]);

const signed = (mem: GameMemory, version: number) =>
  mem.has(STATION_DS, STATION_SIZE) && mem.u8(STATION_DS) === 0x52 && mem.u8(STATION_DS + 1) === 0x53 && mem.u8(STATION_DS + 2) === version;
/** The station's bytes are there: "RS", version 2. */
export const isStationRooms = (mem: GameMemory) => signed(mem, STATION_VERSION);
/** …as the first station left them ("RS", version 1: nine rooms). */
export const isFirstStation = (mem: GameMemory) => signed(mem, 1);

/** A room's record [section, up, right, down, left], or null (no such room, or no station in this memory). */
export function stationRoomRecord(mem: GameMemory, room: number): Uint8Array | null {
  if (room < 1 || room > STATION_ROOMS || !isStationRooms(mem)) return null;
  const at = STATION_DS + 3 + (room - 1) * 5;
  return Uint8Array.from({ length: 5 }, (_, i) => mem.u8(at + i));
}
