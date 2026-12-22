/**
 * The old testing station in the running original (the Game tab's live
 * link): Celimyn-Tuek's record, its rooms in the saved spare bytes
 * (engine/station.ts), and the one word that isn't saved, the layout pointer
 * of place kind 0x1F (DS:0x13C4 + 2 · 0x1F = DS:0x1402), which must point at
 * those rooms before the game walks into them. It's put back as soon as the
 * link is up, so a save made inside the station opens in its rooms (without
 * the link, in plain DOSBox, they'd be a sietch's caves).
 *
 * A program whose word holds neither the original's layout nor ours isn't the
 * version we know: nothing is written then.
 */
import type { GameMemory } from "../engine/memory";
import {
  ensureStation,
  isStation,
  STATION_DS,
  STATION_POINTER_DS,
  STATION_POINTER_WAS,
  STATION_SIZE,
  stationFound,
  stationInView,
  stationRumour,
  type StationRules,
} from "../engine/station";
import { SLOT_DS } from "../engine/spareSlot";
import { LOCATION_SIZE } from "../engine/world";
import { stationLook } from "./hdStation";
import type { MemLink } from "./memLink";

/** The word once the station's in: its first room's record. */
export const STATION_POINTER = STATION_DS + 3;
/** What the snapshot must read besides the saved memory. */
export const STATION_RANGE: [number, number] = [STATION_POINTER_DS, 2];

export interface StationLiveView {
  /** it's in the game's memory */
  on: boolean;
  /** it's on your map */
  found: boolean;
  /** its pictures are what you see (station.ts stationInView) */
  inView: boolean;
  /** the machine (station.ts stationState): some rooms look different by it */
  machine: 0 | 1 | 2 | 3;
  /** the robot is awake, or out: the workshop looks different */
  robot: boolean | "away";
  /** the generator runs; the main line is coupled: there's light */
  power: boolean;
  main: boolean;
  /** you're in the shaft or below it (hdStation.ts StationLook) */
  deep: boolean;
  /** why it can't be there */
  off: string | null;
}

/** One reading: put the station in (or take it out, `rules.on` false) and keep its word right. `mem` is changed along. */
export async function keepStation(link: Pick<MemLink, "write" | "writeDiff">, mem: GameMemory, word: number, rules: StationRules): Promise<StationLiveView> {
  const view = (off: string | null = null): StationLiveView => {
    const on = isStation(mem);
    return { on, found: on && stationFound(mem), inView: on && stationInView(mem), ...stationLook(mem), off };
  };
  if (word !== STATION_POINTER && word !== STATION_POINTER_WAS)
    return { on: false, found: false, inView: false, machine: 0, robot: false, power: false, main: false, deep: false, off: `not this version of the game (DS:0x1402 = ${word.toString(16)})` };
  const setWord = (v: number) => (word === v ? Promise.resolve(true) : link.write(STATION_POINTER_DS, Uint8Array.of(v & 0xff, v >> 8)));
  const before = mem.clone();
  const changed = ensureStation(mem, rules);
  // the rooms, then the word that points at them, then the record that sends you there
  // (a save with the first station gets its new rooms, the Harkonnens' fortress or not)
  if (changed && !(await link.writeDiff(before, mem, STATION_DS, STATION_SIZE))) return { ...view(), on: false };
  if (isStation(mem)) {
    if (!(await setWord(STATION_POINTER))) return { ...view(), on: false };
    if (changed) await link.writeDiff(before, mem, SLOT_DS, LOCATION_SIZE);
  } else {
    if (changed) await link.writeDiff(before, mem, SLOT_DS, LOCATION_SIZE);
    // (a save with the station in it may be loaded any time: with it on, the word stays ready)
    await setWord(rules.on ? STATION_POINTER : STATION_POINTER_WAS);
  }
  return view();
}

/** What someone met in the desert says of it, written into the game ("" when there's nothing to tell). */
export async function tellOfStation(link: Pick<MemLink, "writeChanges">, mem: GameMemory, rules: StationRules): Promise<string> {
  const before = mem.clone();
  const heard = stationRumour(mem, rules);
  return heard && (await link.writeChanges(before, mem)) >= 0 ? heard : "";
}
