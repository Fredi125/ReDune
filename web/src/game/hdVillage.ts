/**
 * HD pictures for the villages' squares (engine/villages.ts) and the
 * people met there. Not in the original game: the two squares beside each
 * village (V on your map, the market square to the west, the houses to the
 * east) and their people are ours.
 *
 * - A square's picture: `HD/VILLAGE/<TILE><n>.PNG` (TILE = MARKET or
 *   HOMES, n = the village's close view VIL1..6), painted in daylight and
 *   recoloured for the hour by height (hdSky.ts bandTransfer). Without one,
 *   the village's own HD view (`HD/VIEW/VIL<n>@…`), mirrored for the houses;
 *   without that, the game's view (mirrored the same).
 * - Where the people stand on it: `HD/VILLAGE/<TILE><n>.JSON`, a spots file
 *   (hdChars.ts) keyed by the person's id (`MOTHER`); the Rooms tab's
 *   placement editor writes it.
 * - The people: `HD/QUEST/<ID>.PNG` (villages.ts QUEST_CHARS), fitted by
 *   the outline of the PERS.HSQ look the game would draw for them; without
 *   one, that look's own HD picture (`HD/CHAR/0X<look>.PNG`); without that,
 *   the game's pixels. They are drawn over the square's picture, so the
 *   picture itself has nobody at their spots.
 */

import { childFigures, marketFigures } from "../engine/encounters";
import { renderView, sceneRgba, type Scene, type SceneFiles, type ViewFigure } from "../engine/scene";
import { questChar, QUEST_CHARS, villageTile, villageTileView, VILLAGE_TILES, VILLAGE_VIEWS, type VillageTile } from "../engine/villages";
import type { GameMemory } from "../engine/memory";
import { keyOf } from "./files";
import { ROOM_H, ROOM_W } from "./hdOverlay";
import { charBackground, CHAR_INFO } from "./hdPrompts";
import type { PlayHd } from "./playHd";

const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");

/** `HD/VILLAGE/MARKET3.PNG` */
export const villageTilePath = (view: number, tile: VillageTile, ext = "PNG") => `HD/VILLAGE/${tile.toUpperCase()}${view}.${extOf(ext)}`;
/** `HD/VILLAGE/MARKET3.JSON`: where the people stand on it. */
export const villageSpotsPath = (view: number, tile: VillageTile) => `HD/VILLAGE/${tile.toUpperCase()}${view}.JSON`;

/** A profile file of a village's square: which square, and whether it's the picture or its spots. */
export function parseVillagePath(path: string): { view: number; tile: VillageTile; spots: boolean } | null {
  const m = /^HD\/VILLAGE\/([A-Z]+)([1-6])\.(PNG|JPE?G|WEBP|JSON)$/.exec(keyOf(path).replace(/^\/+/, ""));
  if (!m) return null;
  const t = VILLAGE_TILES.find((x) => x.tile.toUpperCase() === m[1]);
  return t ? { view: +m[2], tile: t.tile, spots: m[3] === "JSON" } : null;
}

/** `HD/QUEST/MOTHER.PNG` */
export const questCharPath = (id: string, ext = "PNG") => `HD/QUEST/${id.toUpperCase()}.${extOf(ext)}`;
/** The person a profile file is the picture of (QUEST_CHARS id), or null. */
export function parseQuestCharPath(path: string): string | null {
  const m = /^HD\/QUEST\/([A-Z][A-Z0-9_]*)\.(PNG|JPE?G|WEBP)$/.exec(keyOf(path).replace(/^\/+/, ""));
  return m && questChar(m[1]) ? m[1] : null;
}

/** The people met on a square (their default places: where the game would draw them, encounters.ts). */
export const tileFigures = (tile: VillageTile): ViewFigure[] => (villageTile(tile)?.kind === "market" ? marketFigures() : childFigures());

/** A square's view at the memory's hour (with its people for the previews). */
export function villageTileScene(mem: GameMemory, files: SceneFiles, view: number, tile: VillageTile, withPeople = false): Promise<Scene> {
  const v = villageTileView(view, tile);
  return renderView(mem, files, v.file, withPeople ? tileFigures(tile) : [], { mirror: v.mirror, hdId: v.hdId });
}

/**
 * The square as shown over the game or in a preview: with `hd`, its HD
 * picture (or the village's view picture, or the game's pixels scaled up)
 * with the people at their spots (PlayHd.compose); without, the game's
 * pixels at 320×152 (scale it up sharp).
 */
export async function drawVillageTile(scene: Scene, hd: PlayHd | null): Promise<{ canvas: HTMLCanvasElement; hd: boolean; path: string | null }> {
  const frame = hd ? await hd.compose(scene, null, undefined, true) : null;
  if (frame) return { canvas: frame.canvas as HTMLCanvasElement, hd: true, path: frame.path };
  const c = document.createElement("canvas");
  c.width = ROOM_W;
  c.height = ROOM_H;
  c.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H), ROOM_W, ROOM_H), 0, 0);
  return { canvas: c, hd: false, path: null };
}

/** What each village's close view shows (VIL1..6), for the prompts. */
export const VILLAGE_LOOKS = [
  "a row of slender domed towers joined by arches, a great round tower on the right",
  "a walled hill town of terraced houses and towers round a great arch, a ramp of sand leading up to it",
  "a great round house under a wide mushroom-shaped roof, a smaller domed house in front and a domed tower on the left",
  "a tall town of stacked houses and towers on a rock, a sweeping curved roof reaching out over the sand, a low domed house on the right",
  "two domed towers joined by an arch, a great round wall with a doorway on the left",
  "a great round house under a wide mushroom-shaped roof, a row of low domed houses running off to the right",
];

/** What a square is like day to day (its people are drawn on top). */
const TILE_LIFE: Record<VillageTile, string> = {
  market:
    "the market square by the village gate, where the caravans unload: awnings of faded spice-cloth on poles, empty trestles and folded blankets where the stalls go on market day, a dew collector on a stand, bales and water jars stacked against a wall, cloth drying on a line between two houses, a thin smoke from a cooking fire, a few townsfolk going about their day in the distance and in doorways",
  homes:
    "the houses at the edge of the village, where its people live: low walls and doorways shaded with hanging cloth, a stone cistern with a bucket on its rim, water jars by a door, a dew collector on a roof, washing on a line, a child's toy in the sand, an old man asleep in the shade far off, a woman at a window",
};

/** A prompt for a village square's picture (attach the template with it). */
export function villageTilePrompt(view: number, tile: VillageTile, size = { width: 1920, height: 1094 }, fromHd = false): string {
  const t = villageTile(tile)!;
  const v = VILLAGE_VIEWS.find((x) => x.view === view) ?? VILLAGE_VIEWS[0];
  const look = VILLAGE_LOOKS[v.view - 1] ?? "";
  const who = QUEST_CHARS.filter((c) => tileFigures(tile).some((f) => f.quest === c.id)).map((c) => c.name);
  return `Paint a high-resolution picture of ${t.where} of ${v.name}, a village of the pans on Arrakis where the townsfolk and the smugglers live, for a remastered version of the 1992 Dune video game by Cryo: ${TILE_LIFE[tile]}.

The attached picture is ${fromHd ? "the remastered view of that village" : "the game's own view of that village"}${t.mirror ? " seen from its other side (mirrored)" : ""}: ${look}. Use it as a guide: keep its camera, its horizon line and its wide view, and the village's buildings where they are (${fromHd ? "keep their look and the painting's style, so both pictures read as the same village" : "their shapes can gain detail and life"}), so the picture sits in the game like its other views of the village. Make it a lived-in place: the details of daily life above, people going about their day far off and in doorways.

Leave the open sand in the foreground and the middle distance clear of people and big objects: the game draws the people you meet there on top of this picture (${who.join(", ")}), and on quiet days nobody stands there.

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, warm rose and ochre sand and sun-baked walls under a deep blue sky, soft haze toward the horizon. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
}

/** A prompt for one of the people met in the villages (attach the template: the game's figure they stand in for, blown up). */
export function questCharPrompt(id: string): string {
  const c = questChar(id);
  if (!c) return "";
  const base = CHAR_INFO[c.look];
  const pose = base?.pose ? ` (${base.pose})` : "";
  return `Paint a high-resolution full-length figure for a remastered version of the 1992 Dune video game by Cryo: ${c.about}. One of the people of the villages of the pans on Arrakis, not one of the game's named characters.

The attached picture is the game's figure drawn in their place, blown up. Keep its pose, its proportions and the direction it faces exactly${pose}: the game draws this painting exactly where that figure stands, mirrored in some places, so the head, shoulders and feet must stay where they are. Give them their own face and clothes, as the people of the pans: worn desert robes and headcloths over stillsuits, sun-darkened skin, the blue-in-blue eyes of the spice.

Style: the same as the remastered characters of the game: detailed painted concept art, with even, neutral light (the figure is shown at every hour, the game recolours it), sharp edges around the figure. Show the whole figure from the top of the head to the feet, nothing cropped, on nothing (no floor, no shadow on the ground).

Background: transparent. If that isn't possible, one flat plain colour (${charBackground(c.look)}) that appears nowhere in the figure, with no gradient, texture or vignette. No text, frame, border or logo.

Portrait format, the figure filling the height of the picture.`;
}
