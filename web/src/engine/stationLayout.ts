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
export const STATION_ROOMS = 9;

/** The garden's section byte once it's in bloom. */
export const BLOOM_SECTION = 0x7c;

/**
 * The rooms when the station is new: [section, up, right, down, left].
 *
 *     4 cistern   7 weather ─ 9 garden
 *     │           │
 *     3 quarters  6 gallery ─ 8 vault        (the gallery is up from the gate hall)
 *           └─ 2 gate hall ─ 5 hangar
 *              1 outside
 */
export const STATION_NEW_ROOMS: readonly (readonly number[])[] = [
  [0x01, 2, 0xfe, 0xfd, 0xfc],
  [0x73, 2, 5, 1, 3], // up: the steel door, no power
  [0x72, 4, 2, 0, 0],
  [0x7d, 0, 0, 3, 0],
  [0x79, 0, 0, 0, 2],
  [0x77, 6, 6, 2, 0], // up: past the hunter-seeker; right: the vault's dial
  [0x7b, 0, 7, 6, 0], // right: the shutter
  [0x7a, 0, 0, 0, 6],
  [0x76, 0, 0, 0, 7],
];
/** Each room's section byte when the station is new (the cave the original draws there). */
export const STATION_ROOM_SECTIONS: readonly number[] = STATION_NEW_ROOMS.map((r) => r[0]);

/** The station's bytes are there: "RS", version 1. */
export const isStationRooms = (mem: GameMemory) =>
  mem.has(STATION_DS, STATION_SIZE) && mem.u8(STATION_DS) === 0x52 && mem.u8(STATION_DS + 1) === 0x53 && mem.u8(STATION_DS + 2) === 1;

/** A room's record [section, up, right, down, left], or null (no such room, or no station in this memory). */
export function stationRoomRecord(mem: GameMemory, room: number): Uint8Array | null {
  if (room < 1 || room > STATION_ROOMS || !isStationRooms(mem)) return null;
  const at = STATION_DS + 3 + (room - 1) * 5;
  return Uint8Array.from({ length: 5 }, (_, i) => mem.u8(at + i));
}
