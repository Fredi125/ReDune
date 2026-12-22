/**
 * The end of the game (DS:0x46D9, set by loc_0215F and others; not in the
 * save): the main loop shows string reason + 0xBA (COMMAND entry reason +
 * 0xB9), then the menu at DS:0x20A2 (RESTART GAME / EXIT GAME).
 *
 *   2  your ornithopter is shot down         COMMAND 187
 *   3  the Water of Life kills Paul          COMMAND 188
 *   4  shot at a fortress                    COMMAND 189
 *   6  captured after a battle               COMMAND 191
 *   7  the Emperor's Sardaukar take Dune     COMMAND 192
 *
 * The game keeps it in its running memory only, so we keep it beside the
 * memory image (per GameMemory).
 */
import type { GameMemory } from "./memory";

const ends = new WeakMap<GameMemory, number>();

/** loc_0215F and the others: DS:0x46D9 = reason (the first one stays). */
export function endGame(mem: GameMemory, reason: number): void {
  if (!ends.get(mem)) ends.set(mem, reason);
}

/** DS:0x46D9: 0 while the game goes on. */
export const gameEnd = (mem: GameMemory): number => ends.get(mem) ?? 0;

/** RESTART: the reason is forgotten (a save loaded afresh has none). */
export function clearEnd(mem: GameMemory): void {
  ends.delete(mem);
}

/** The COMMAND entry the game shows for a reason (string reason + 0xBA). */
export const endCommand = (reason: number): number => reason + 0xb9;

/** DS:0x20A2: RESTART GAME, LOAD GAME, EXIT GAME (string numbers; its fourth, WHAT ?, has no voice to repeat and is left out) */
export const END_MENU = [0xba, 0xb4, 0xbb] as const;
/** loc_00E3E: EXIT GAME asks first: YES I WANT TO EXIT GAME, NO I WISH TO CONTINUE */
export const EXIT_MENU = [0xb8, 0xb9] as const;

/** The videos of the end: Paul turns to sand until only his ring is left (loc_00E66), and out of it again as a new game starts (@0x0E51). */
/** what the clock (DS:2) is set to for the end */
export const END_TIME = 0x16c5;
export const END_VIDEO = "DEAD.HNM";
export const RESTART_VIDEO = "DEAD2.HNM";
/** DS:0x225D: who tells it, by the reason, their picture in a small box (nobody for the others) */
export const END_TELLER: Readonly<Record<number, number>> = { 2: 0x0c, 3: 0x05, 4: 0x0a, 6: 0x09, 7: 0x0b };

export const END_REASONS: Record<number, string> = {
  2: "your ornithopter was shot down",
  3: "the Water of Life killed Paul",
  4: "Paul was shot at a fortress",
  6: "Paul was captured after a battle",
  7: "the Emperor's Sardaukar took Dune: you didn't answer his spice demands",
};
