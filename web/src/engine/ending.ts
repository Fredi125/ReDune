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

/** RESTART GAME, EXIT GAME (DS:0x20A2): COMMAND 185, 186. */
export const END_MENU = [185, 186] as const;

export const END_REASONS: Record<number, string> = {
  2: "your ornithopter was shot down",
  3: "the Water of Life killed Paul",
  4: "Paul was shot at a fortress",
  6: "Paul was captured after a battle",
  7: "the Emperor's Sardaukar took Dune: you didn't answer his spice demands",
};
