/**
 * The old station's small signs for what a shut way wants (engine/
 * stationGates.ts), 7 × 7 pixels: on its status board (boardRender.ts) and on
 * its plan (ui/StationPlan.tsx).
 */
import type { GateKind } from "../engine/stationGates";

export type SignKind = GateKind | "go";
const SIGNS: Record<SignKind, { colour: number; rows: readonly string[]; name: string }> = {
  sand: { colour: 0xe8b45c, name: "it wants digging", rows: [".......", "...#...", "..###..", ".##.##.", "#######", ".#.#.#.", "......."] },
  power: { colour: 0x8fd6ff, name: "it wants power", rows: ["...##..", "..##...", ".##....", ".#####.", "...##..", "..##...", ".##...."] },
  fight: { colour: 0xff8060, name: "it wants fighters", rows: ["#.....#", "##...##", ".##.##.", "..###..", ".##.##.", "##...##", "#.....#"] },
  plants: { colour: 0x86e07a, name: "it wants people who know plants", rows: [".##.##.", "#######", "##.#.##", "...#...", "...#...", "..###..", "......."] },
  lock: { colour: 0xe6d28c, name: "it wants something found or worked out", rows: ["..###..", "..#.#..", "..###..", "...#...", "...##..", "...#...", "...##.."] },
  go: { colour: 0xffffff, name: "it's open", rows: ["..#....", "..##...", "#####..", "######.", "#####..", "..##...", "..#...."] },
};
export const SIGN_SIZE = 7;
export const signColour = (k: SignKind) => SIGNS[k].colour;
export const signName = (k: SignKind) => SIGNS[k].name;
/** Its pixels, from its upper left corner. */
export function signPixels(k: SignKind): [x: number, y: number][] {
  return SIGNS[k].rows.flatMap((r, y) => [...r].flatMap((c, x): [number, number][] => (c === "#" ? [[x, y]] : [])));
}
export const cssColour = (n: number) => `#${n.toString(16).padStart(6, "0")}`;
