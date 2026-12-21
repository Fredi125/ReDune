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
export const STATION_ROOMS = 16;
/** What the third byte says: 1 = the first station's nine rooms, 2 = twelve (station.ts brings such saves up to date), 3 = these sixteen. */
export const STATION_VERSION = 3;

/** The garden's section byte once it's in bloom. */
export const BLOOM_SECTION = 0x7c;
/** From this room on (the shaft) you're below the station. */
export const DEEP_FROM = 10;

/**
 * The rooms when the station is new: [section, up, right, down, left].
 *
 *                             12 machine room
 *                             │
 *  14 globe ── 13 glass hall ─ 11 worm hall ── 15 moulds ── 16 workshop
 *                             │
 *                             10 shaft
 *                             │
 *                 4 cistern   6 gallery ─── 8 vault
 *                 │           │
 *                 3 quarters ─ 2 gate hall ─ 5 hangar ─ 7 weather room ─ 9 garden
 *                             │
 *                             1 outside
 *
 * The station lies at the surface; from the gallery on it goes down. The
 * original has twelve sietch caves to draw and all of them are used up at the
 * shaft and the machine, so the four rooms beside the worm hall have the caves
 * of the garden, the cistern and the weather room again: those are the ones
 * furthest from them, and which picture goes over such a cave follows from how
 * deep you are (game/hdStation.ts).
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
  [0x75, 11, 15, 10, 13], // up: the slab that waits for the choice about the teeth
  [0x78, 0, 0, 11, 0],
  [0x76, 0, 11, 0, 14],
  [0x7d, 0, 13, 0, 0],
  [0x7b, 0, 16, 0, 11],
  [0x7c, 0, 0, 0, 15],
];
/** Each room's section byte when the station is new (the cave the original draws there). */
export const STATION_ROOM_SECTIONS: readonly number[] = STATION_NEW_ROOMS.map((r) => r[0]);

/** The station's bytes are there ("RS"): its version, else 0. */
const versionAt = (mem: GameMemory) => (mem.has(STATION_DS, STATION_SIZE) && mem.u8(STATION_DS) === 0x52 && mem.u8(STATION_DS + 1) === 0x53 ? mem.u8(STATION_DS + 2) : 0);
/** The station with all its rooms. */
export const isStationRooms = (mem: GameMemory) => versionAt(mem) === STATION_VERSION;
/** …as an older station left them (1: nine rooms, 2: twelve), or 0. */
export const oldStation = (mem: GameMemory): 0 | 1 | 2 => {
  const v = versionAt(mem);
  return v === 1 || v === 2 ? v : 0;
};

/** A room's record [section, up, right, down, left], or null (no such room, or no station in this memory). */
export function stationRoomRecord(mem: GameMemory, room: number): Uint8Array | null {
  if (room < 1 || room > STATION_ROOMS || !isStationRooms(mem)) return null;
  const at = STATION_DS + 3 + (room - 1) * 5;
  return Uint8Array.from({ length: 5 }, (_, i) => mem.u8(at + i));
}
