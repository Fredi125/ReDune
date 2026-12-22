/**
 * What Paul does in the desert's meetings, and who is with him (not in the
 * original: encounters.ts, rules in WORLD/EVENTS.JSON).
 *
 * Charisma (DS:0x29) moves through the game's own routines: up with
 * increase_charisma_by_al @0x6F78 (at most 0xC8), down with loc_06FB0 (at
 * least 1); every 4 points either way raise or lower the motivation of
 * every troop working for you, as in the game. The game shows half the
 * value (SEE RESULTS, "CHARISMA = n"); the amounts here are the raw ones,
 * like the game's own (+1 a troop that joins, +4 a fortress taken, −4 a
 * troop lost).
 *
 * Companions are the characters following you (+0x0F bit 0x40), the ones
 * the game lets come along: Jessica, Thufir, Duncan, Gurney, Stilgar, Chani,
 * Harah (Kynes only at the very end, so he isn't one).
 */

import type { GameMemory } from "./memory";
import { charismaDown, charismaUp } from "./troopWork";
import { characters } from "./world";

export type Deed = "water" | "passBy" | "rescue" | "patrol" | "test" | "cistern" | "botanists" | "deserters" | "child" | "childRefused" | "seeker" | "garden" | "wormTeeth" | "wormRest" | "machineUsed" | "machineSealed" | "machineBroken" | "robotWoken" | "robotWater" | "robotFreed" | "wen" | "lamp" | "room";
export const DEED_NAMES: Deed[] = ["water", "passBy", "rescue", "patrol", "test", "cistern", "botanists", "deserters", "child", "childRefused", "seeker", "garden", "wormTeeth", "wormRest", "machineUsed", "machineSealed", "machineBroken", "robotWoken", "robotWater", "robotFreed", "wen", "lamp", "room"];

/** What each deed is, and its raw charisma by default (the game shows half). */
export const DEEDS: Record<Deed, { label: string; def: number }> = {
  water: { label: "giving the stray Fremen water", def: 2 },
  passBy: { label: "walking past the stray Fremen without giving them water", def: -2 },
  rescue: { label: "getting the crashed trader home (an ornithopter or a repair)", def: 2 },
  patrol: { label: "breaking a Harkonnen patrol", def: 2 },
  test: { label: "passing the Reverend Mothers' test", def: 4 },
  cistern: { label: "bringing a cistern's water to a sietch", def: 2 },
  botanists: { label: "trading water with the botanists", def: 2 },
  deserters: { label: "taking in Harkonnen deserters who were telling the truth", def: 2 },
  child: { label: "giving water to a sick child in a village", def: 2 },
  childRefused: { label: "turning a sick child's mother away", def: -2 },
  seeker: { label: "catching the hunter-seeker in the old station by hand", def: 2 },
  garden: { label: "bringing the old station's garden into flower", def: 4 },
  wormTeeth: { label: "taking the teeth of the dead worm under the old station", def: -4 },
  wormRest: { label: "laying the dead worm's teeth to rest", def: 4 },
  machineUsed: { label: "asking the machine under the old station for a victory", def: -6 },
  machineSealed: { label: "sealing the machine in", def: 2 },
  machineBroken: { label: "breaking the machine", def: 8 },
  robotWoken: { label: "bringing the old robot under the station back to life", def: -20 },
  robotWater: { label: "the robot carrying water to a village", def: 4 },
  robotFreed: { label: "letting the robot go", def: 10 },
  wen: { label: "laying the last of the old station's second shift to rest", def: 4 },
  lamp: { label: "lighting the lamp in the old station's far tower", def: 4 },
  room: { label: "putting a room of the old station back into use", def: 2 },
};
export const MAX_DEED = 20;

export type DeedRules = Record<Deed, number>;
export const DEFAULT_DEEDS: DeedRules = Object.fromEntries(DEED_NAMES.map((d) => [d, DEEDS[d].def])) as DeedRules;

/**
 * The deed done: charisma moves by its amount (the game's routines). The
 * note says what the game would show after (half the raw value), or "" when
 * nothing moved (0, or at the top already).
 */
export function doDeed(mem: GameMemory, amounts: DeedRules, d: Deed): string {
  const by = amounts[d] ?? 0;
  if (!by) return "";
  const before = mem.u8(0x29);
  if (by > 0) charismaUp(mem, by);
  else charismaDown(mem, -by);
  const after = mem.u8(0x29);
  if (after === before) return "";
  const [b, a] = [before >> 1, after >> 1];
  return b === a ? `The Fremen hear of it (charisma ${a}).` : `The Fremen hear of it: charisma ${b} → ${a}.`;
}

/**
 * Characters who can come with you and what they bring to the meetings.
 * Duncan and Jessica never leave the palace, so they help with nothing on
 * foot; Kynes leaves his sietch only at the end.
 */
export const JESSICA = 0x01;
export const THUFIR = 0x02;
export const DUNCAN = 0x03;
export const GURNEY = 0x04;
export const STILGAR = 0x05;
export const CHANI = 0x07;
export const HARAH = 0x08;

export const COMPANION_HELP: Record<number, string> = {
  [GURNEY]: "a patrol fight: your Fremen fight one army level better; in the old station your fighters manage it 10 % more often",
  [STILGAR]: "a patrol fight one level better too; half as many stray Fremen again join; at a spice blow the worm comes half as often; a troop the Reverend Mothers raise after the Water of Life: a quarter more men; in the old station your fighters manage it 10 % more often, and in its shaft he climbs the stairs without maker hooks",
  [THUFIR]: "stealing laser guns: the sentries see you half as often; he tells a deserter's lie",
  [CHANI]: "the Reverend Mothers' test: she strikes out one wrong answer; a sick child in a village needs half the water; in the old station your planters manage it 10 % more often, and under it she climbs the stairs and knows the blue water",
  [HARAH]: "a cistern: half as much water again",
};

/** The characters following you (flag 0x40), by id → name. */
export function companions(mem: GameMemory): Map<number, string> {
  const out = new Map<number, string>();
  for (const c of characters(mem)) if (c.flags & 0x40 && COMPANION_HELP[c.id] !== undefined) out.set(c.id, c.name.split(" ")[0]);
  return out;
}

/** with you, when companions count (rules.companions) */
export const withYou = (mem: GameMemory, on: boolean, id: number) => on && companions(mem).has(id);
