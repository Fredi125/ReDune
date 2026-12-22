/**
 * The scripted scene a line or a chapter has started and that waits to be
 * played (loc_01771 sets [4774h] and [477Ah]; engine/scenes.ts plays it).
 * The game keeps it in its running memory only, not in the save, so it
 * stays beside the memory image. A module of its own: story.ts starts the
 * scenes, and the scenes need the talking and the hours that need story.ts.
 */
import type { GameMemory } from "./memory";

const pending = new WeakMap<GameMemory, number>();
/** loc_01771: the scene at CS:`script` starts. */
export function setScene(mem: GameMemory, script: number): void {
  pending.set(mem, script);
}
/** The scene waiting to be played (0: none). */
export const pendingScene = (mem: GameMemory): number => pending.get(mem) ?? 0;
export function clearScene(mem: GameMemory): void {
  pending.delete(mem);
}
