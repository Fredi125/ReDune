/**
 * The old testing station in the running original (the Game tab's live
 * link). Three things have to be right in the game's memory:
 *
 * - Celimyn-Tuek's record and what was done there: saved, and kept by
 *   engine/station.ts.
 * - **the rooms** (stationLayout.ts `stationRoomTable`), 5 bytes each, at
 *   DS:0x2306: 256 bytes of zeros in the EXE's data that nothing reads,
 *   writes or points at. They follow from what was done, so they're written
 *   again whenever a door opens or a save is loaded.
 * - the layout pointer of place kind 0x1F (DS:0x13C4 + 2 · 0x1F = DS:0x1402),
 *   which must point at those rooms before the game walks into them.
 *
 * Neither of the last two is saved. They're put back as soon as the link is
 * up, so a save made inside the station opens in its rooms (without the link,
 * in plain DOSBox, they'd be a sietch's caves).
 *
 * A program whose pointer holds neither the original's layout nor ours, or
 * whose 256 bytes aren't empty, isn't the version we know: nothing is written.
 */
import type { GameMemory } from "../engine/memory";
import {
  ensureStation,
  isStation,
  roomsWork,
  STATION_DS,
  STATION_POINTER_DS,
  STATION_POINTER_WAS,
  STATION_ROOMS_DS,
  STATION_SIZE,
  stationFound,
  stationInView,
  stationRumour,
  stationWalked,
  type StationRules,
} from "../engine/station";
import { STATION_NEW_ROOMS, STATION_ROOMS_FREE, stationRoomTable } from "../engine/stationLayout";
import { SLOT_DS } from "../engine/spareSlot";
import { LOCATION_SIZE } from "../engine/world";
import { NEW_LOOK, stationLook, type StationLook } from "./hdStation";
import type { MemLink } from "./memLink";

/** The pointer once the station's in: its first room's record. */
export const STATION_POINTER = STATION_ROOMS_DS;
/** What the snapshot must read besides the saved memory: the pointer, and where the rooms go. */
export const STATION_RANGES: [number, number][] = [
  [STATION_POINTER_DS, 2],
  [STATION_ROOMS_DS, STATION_ROOMS_FREE],
];

export interface StationLiveView {
  /** it's in the game's memory */
  on: boolean;
  /** it's on your map */
  found: boolean;
  /** its pictures are what you see (station.ts stationInView) */
  inView: boolean;
  /** where you are in it, and what the rooms look like by now */
  look: StationLook;
  /** why it can't be there */
  off: string | null;
}
const NOWHERE: StationLiveView = { on: false, found: false, inView: false, look: NEW_LOOK, off: null };

/** The rooms as they should be, or null when they're there already. */
function roomsToWrite(mem: GameMemory, there: Uint8Array): Uint8Array | null {
  const table = stationRoomTable(mem);
  return table.every((b, i) => there[i] === b) ? null : table;
}
/** Nothing is in the way: the bytes are empty, or our rooms are there. */
const free = (there: Uint8Array) => there.every((b) => b === 0) || STATION_NEW_ROOMS[0].every((b, i) => there[i] === b);

/**
 * One reading: put the station in (or take it out, `rules.on` false) and keep
 * its rooms and its pointer right. `pointer` and `there`: the bytes of
 * STATION_RANGES. `mem` is changed along.
 */
export async function keepStation(link: Pick<MemLink, "write" | "writeDiff">, mem: GameMemory, pointer: Uint8Array, there: Uint8Array, rules: StationRules): Promise<StationLiveView> {
  const word = pointer[0] | (pointer[1] << 8);
  const view = (): StationLiveView => {
    const on = isStation(mem);
    return { on, found: on && stationFound(mem), inView: on && stationInView(mem), look: stationLook(mem), off: null };
  };
  if (word !== STATION_POINTER && word !== STATION_POINTER_WAS) return { ...NOWHERE, off: `not this version of the game (DS:0x1402 = ${word.toString(16)})` };
  if (!free(there)) return { ...NOWHERE, off: `not this version of the game (DS:0x${STATION_ROOMS_DS.toString(16)} isn't empty)` };
  const setWord = (v: number) => (word === v ? Promise.resolve(true) : link.write(STATION_POINTER_DS, Uint8Array.of(v & 0xff, v >> 8)));
  const before = mem.clone();
  const placed = ensureStation(mem, rules);
  const changed = stationWalked(mem) || placed;
  // what was done and the rooms, then the word that points at them, then the record that sends you there
  // (a save with an older station gets its new rooms, the Harkonnens' fortress or not)
  if (changed && !(await link.writeDiff(before, mem, STATION_DS, STATION_SIZE))) return { ...view(), on: false };
  // (a save with the station in it may be loaded any time: with it on, the rooms and the word stay ready)
  const ready = isStation(mem) || rules.on;
  const rooms = ready ? roomsToWrite(mem, there) : null;
  if (rooms && !(await link.write(STATION_ROOMS_DS, rooms))) return { ...view(), on: false };
  if (isStation(mem)) {
    if (!(await setWord(STATION_POINTER))) return { ...view(), on: false };
    if (changed) await link.writeDiff(before, mem, SLOT_DS, LOCATION_SIZE);
  } else {
    if (changed) await link.writeDiff(before, mem, SLOT_DS, LOCATION_SIZE);
    await setWord(rules.on ? STATION_POINTER : STATION_POINTER_WAS);
  }
  return view();
}

/** As days pass: the good the rooms in use do the troops there (stationUse.ts), written into the game. Only the bytes that changed, so the game's own work on the troops stays as it is. */
export async function workRooms(link: Pick<MemLink, "writeChanges">, mem: GameMemory, rules: StationRules): Promise<boolean> {
  const before = mem.clone();
  return roomsWork(mem, rules) && (await link.writeChanges(before, mem)) >= 0;
}

/** After a choice there: the doors it opened (what was done is written already). */
export const openDoors = (link: Pick<MemLink, "write">, mem: GameMemory): Promise<boolean> => (isStation(mem) ? link.write(STATION_ROOMS_DS, stationRoomTable(mem)) : Promise.resolve(true));

/** What someone met in the desert says of it, written into the game ("" when there's nothing to tell). */
export async function tellOfStation(link: Pick<MemLink, "writeChanges">, mem: GameMemory, rules: StationRules): Promise<string> {
  const before = mem.clone();
  const heard = stationRumour(mem, rules);
  return heard && (await link.writeChanges(before, mem)) >= 0 ? heard : "";
}
