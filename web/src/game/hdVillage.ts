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
export async function drawVillageTile(scene: Scene, hd: PlayHd | null): Promise<{ canvas: HTMLCanvasElement; hd: boolean; path: string | null; /** who's where, 320×152 (scene.ts OWNER_FIGURE − n: the n-th of the people) */ owner: Int16Array }> {
  const frame = hd ? await hd.compose(scene, null, undefined, true) : null;
  if (frame) return { canvas: frame.canvas as HTMLCanvasElement, hd: true, path: frame.path, owner: frame.owner };
  const c = document.createElement("canvas");
  c.width = ROOM_W;
  c.height = ROOM_H;
  c.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H), ROOM_W, ROOM_H), 0, 0);
  return { canvas: c, hd: false, path: null, owner: scene.owner };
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

/** What there is on each village's square (by its close view VIL1..6), day in, day out; the people met there are drawn on top. */
const TILE_LIFE: Record<VillageTile, string[]> = {
  market: [
    "the caravans' square at the foot of the towers. Between the towers on the left, long awnings of faded blue and cream spice-cloth are strung from one tower's foot to the next, and in their shade stand trestle tables, most of them bare, a few with baskets of dates and folded cloth. At the right edge, by the steps of the great tower, are stacked bales, tall clay water jars and a copper dew collector on a tripod. Through the arch between two towers far back a small caravan crawler is parked.",
    "the square at the foot of the great ramp. Awnings of faded ochre and dark red spice-cloth lean on poles along the foot of the rock at the right, with low tables, rolled carpets and copper pots under them; at the left edge a round stone well-house with a heavy lid and a row of clay jars. Washing lines and strings of small pennants run between the houses above, thin smoke rises from a cooking fire, and tiny people climb the ramp far off with bundles on their heads.",
    "the market in the shade of the wide mushroom roof. The deep round shadow of the great roof falls across the back of the square, and in it hang dozens of small brass lamps on chains; under them trestles, heaps of melons and baskets of dates, a rack of patched stillsuits, folded blankets on the ground. At the left edge an awning of striped cream and rust-red cloth between two poles, with big clay water jars under it.",
    "the market under the sweeping roof. The huge curved roof reaches out over the square like a wing and gives it shade; coloured cloths, dark red, cream and faded blue, hang down from its edge on ropes like sails. Under it stand a few trestle tables, a pair of scales, sacks of grain, rolled carpets. At the right edge, in front of the low domed house, a parked sand sledge loaded with bales and a copper dew collector.",
    "the market at the great arch. The caravan road comes in through the tall arch between the two towers; on both sides of it, along the feet of the towers, stand small stalls with patched awnings in cream and faded blue, crates, coils of rope, stacked baskets. At the left edge, on the steps of the great round tower, clay jars and bundles of dried herbs. Far off through the arch the next caravan crawler is coming across the dunes, only a speck and a little dust.",
    "the market between the low houses. The small mushroom-roofed houses stand in a half circle round the square and awnings of cream and rust-red cloth are stretched from roof to roof over the back of it; in their shade stand trestles, big flat baskets of dates and spices in yellow and red heaps, carpets hung over a rope. At the left edge, by the great round house, a tall copper dew collector and a row of clay water jars.",
  ],
  homes: [
    "the homes at the feet of the towers. People have built small flat-roofed clay houses against the towers, with wooden ladders, little balconies and doorways hung with faded blue and red cloth; washing hangs on lines from tower to tower; clay jars by a door; a round stone cistern with a lid and a bucket at the far side of the open sand. A small toy, a carved wooden sandworm on a string, lies forgotten in the sand at the left edge.",
    "the lanes at the foot of the hill town. Narrow stairs climb between small stacked clay houses with rounded corners, doorways hung with cloth, tiny windows with shutters, flat roofs where rugs and herbs are laid out to dry; a stone bench along a wall in the shade; a round stone cistern with a bucket on its rim at the right edge; a dew collector on a roof.",
    "the homes round the domed house. The low domed house is a family's home: a doorway hung with a striped cloth, clay jars and sandals beside it, a bench, a ladder up to its roof where washing dries; a few smaller clay houses lean against the great round house behind it, with little windows and thin smoke from a hole in a roof. At the right edge a stone cistern under a wooden lid, its bucket on top.",
    "the quiet back of the town, under the rock. Small clay houses and doorways are cut into the foot of the rock below the stacked houses, each with a coloured cloth for a door; a stair with flower pots of grey-green desert plants; rugs hung over a railing to be beaten; a dew collector on a balcony. At the left edge the low domed house with a bench and clay jars at its door.",
    "the yard behind the great tower. The tall narrow doorway of the great round tower is hung with a dark blue cloth; beside it a clay oven with a little smoke, a bench, a loom with a half-woven rug, clay jars; washing lines run from the tower to the arch, with white and faded red cloths; a low round cistern with a bucket stands towards the back, near the arch.",
    "the street of small houses. The row of low houses under their round roofs runs away into the distance, each with its own door cloth in a different faded colour, jars and a bench beside it, thin smoke from some of the roofs; washing on lines between them; a child's kite caught on a roof edge; a stone cistern with a bucket between the first two houses.",
  ],
};

/** A prompt for a village square's picture (attach the template with it). */
export function villageTilePrompt(view: number, tile: VillageTile, size = { width: 1920, height: 1094 }, fromHd = false): string {
  const t = villageTile(tile)!;
  const v = VILLAGE_VIEWS.find((x) => x.view === view) ?? VILLAGE_VIEWS[0];
  const look = VILLAGE_LOOKS[v.view - 1] ?? "";
  const who = QUEST_CHARS.filter((c) => tileFigures(tile).some((f) => f.quest === c.id)).map((c) => c.name);
  return `Use the attached picture as the reference: the buildings must come out as they are in it.

A new picture for a remastered version of the 1992 Dune video game by Cryo. The attached picture is ${fromHd ? "the remastered view of" : "the game's own view of"} ${v.name}, a village of the pans on Arrakis${t.mirror ? ", seen from its other side (mirrored)" : ""}: ${look}. Paint another spot of the SAME village, a few steps away, somewhere people really live, ${t.where}: ${TILE_LIFE[tile][v.view - 1]}

It has to be recognisable as the same village at first sight: the same buildings with the same shapes and proportions stand behind and around the square, seen from a little closer. ${fromHd ? "The same painting style as the attached picture" : "The style of the remastered views of the game"}: crisp, detailed painted concept art, warm rose and burnt orange walls and sand, saturated colours, a deep blue cloudless sky that gets paler toward the horizon, clear daylight. The game recolours it for mornings, sunsets and nights by height, so keep the sky above and the sand below.

Composition: a wide landscape view at a person's eye level, the horizon line at the same height as in the attached picture. Plain empty sand along the whole bottom edge: the game's menu bar sits right below it.
Very important: the middle of the foreground is one big open area of flat bare sand, from one quarter to four fifths of the picture's width and over the whole lower two fifths of its height, clear of people, tables, jars, big stones and strong shadows: the game draws the people you meet there on top of this picture (${who.join(", ")}), and on quiet days nobody stands there. Everything described above stands behind that open sand or at the far left and right edges.

Life: a few very small townsfolk in desert robes and headcloths, far back or in doorways, none of them taller than a tenth of the picture's height.

No writing, letters, signs or symbols anywhere. No open or running water (this is Arrakis), no animals, no palm trees, no modern objects. No frame, border, logo or interface.

Output the same wide landscape format as the attachment (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
}

/** A prompt for one of the people met in the villages (attach the template: the game's figure they stand in for, blown up). */
export function questCharPrompt(id: string): string {
  const c = questChar(id);
  if (!c) return "";
  const base = CHAR_INFO[c.look];
  const pose = base?.pose ? ` (${base.pose})` : "";
  return `Paint a high-resolution full-length figure for a remastered version of the 1992 Dune video game by Cryo: ${c.about}. One of the people of the villages of the pans on Arrakis, not one of the game's named characters.

The attached picture is the game's figure drawn in their place, blown up. Keep its pose, its proportions and the direction it faces${pose}: the game draws this painting where that figure stands, from head to feet, mirrored in some places (it may be up to twice as wide as the figure: a held-out hand or a child in the arms is fine). Give them their own face and clothes, as the people of the pans: worn desert robes and headcloths over stillsuits, sun-darkened skin, the blue-in-blue eyes of the spice.

Style: the same as the remastered characters of the game: detailed painted concept art, with even, neutral light (the figure is shown at every hour, the game recolours it), sharp edges around the figure. Show the whole figure from the top of the head to the feet, nothing cropped, on nothing (no floor, no shadow on the ground).

Background: transparent. If that isn't possible, one flat plain colour (${charBackground(c.look)}) that appears nowhere in the figure, with no gradient, texture or vignette. No text, frame, border or logo.

Portrait format, the figure filling the height of the picture.`;
}
