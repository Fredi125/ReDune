/**
 * HD pictures for the meetings in the desert (engine/encounters.ts): one
 * picture per meeting, `HD/EVENT/<KIND>.PNG` in a profile, shown while the
 * meeting is on (Play tab: in place of the desert view; Game tab: over the
 * paused game's screen). It's a picture of the whole meeting, people
 * included: nothing is drawn on top of it.
 *
 * It's painted in daylight (light 9) and recoloured for the hour by height,
 * like a new place's own view (hdSky.ts bandTransfer): from the meeting's
 * desert view as the game shows it in daylight to the same view now.
 *
 * The Rooms tab's "🏜 Desert meetings" (ui/EventPictures.tsx) has a template
 * (the game's desert with the figures the Play tab shows, drawn from the
 * profile's HD character pictures when it has them), a prompt, add,
 * download and remove for each.
 */

import { type EventKind, EVENT_KINDS, scoutFigures, strayFigures } from "../engine/encounters";
import { DS_SAVED, GameMemory } from "../engine/memory";
import { renderView, sceneRgba, type Scene, type SceneFiles, type ViewFigure } from "../engine/scene";
import { keyOf } from "./files";
import { REF_SKY, ROOM_H, ROOM_W } from "./hdOverlay";
import { CHAR_INFO } from "./hdPrompts";
import { bandTransfer, packPalette, tintPicture } from "./hdSky";
import { roomImage, type PlayHd } from "./playHd";

export interface EventPictureInfo {
  kind: EventKind;
  /** The meeting's name in the lists. */
  name: string;
  /** The game's desert view the template is drawn from (and the picture recoloured by). */
  view: string;
  /** The figures the Play tab draws there (the template shows them). */
  figures: ViewFigure[];
  /** What to paint. */
  scene: string;
  /**
   * The people in it (the figures' looks, `as` = what the prompt calls each
   * kind): with the profile's HD pictures of them, the template shows them
   * as painted for the remaster and the prompt says to keep each look
   * (`scene` instead of the one above).
   */
  people?: { looks: { look: number; as: string }[]; who: string; scene: string; state: string };
}

export const EVENT_PICTURES: EventPictureInfo[] = [
  {
    kind: "strayFremen",
    name: "Stray Fremen",
    view: "DN20.HSQ",
    figures: strayFigures(75),
    scene:
      "a band of Fremen, lost and close to death, standing on the sand in the middle distance where the attachment's figures stand: two to four men in torn sand-coloured stillsuits and hooded cloaks, mouth filters hanging loose, the blue-in-blue eyes of the Fremen, one leaning on another, their water gone. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [
        { look: 0x0e, as: "the chief" },
        { look: 0x0f, as: "the troop leader" },
      ],
      who: "Fremen",
      scene: "a band of Fremen, lost and close to death, standing on the sand in the middle distance where the attachment's figures stand, one leaning on another, their water gone",
      state: "Show them worn and dusty from days in the open desert, their clothes torn, but keep their faces, hair and clothes recognisable",
    },
  },
  {
    kind: "tracks",
    name: "Tracks in the sand",
    view: "DN26.HSQ",
    figures: [],
    scene:
      "fresh tracks crossing the sand: a line of footprints in the broken, uneven rhythm of Fremen feet (that doesn't call the worm), coming from near the bottom of the picture and running away over the dunes towards the horizon, slightly to one side, their edges just starting to soften in the wind. No one in sight",
  },
  {
    kind: "spiceCache",
    name: "A smuggler's spice cache",
    view: "DN32.HSQ",
    figures: [],
    scene:
      "where a dune has slid, the wind has bared a smuggler's cache in the foreground: a cluster of sealed clay and metal jars half buried in the sand, a smuggler's mark scratched on their lids, one cracked open and spilling rust-orange spice that stains the sand around it. No people",
  },
  {
    kind: "wreck",
    name: "A wrecked ornithopter",
    view: "DN29.HSQ",
    figures: [],
    scene:
      "the wreck of a Harkonnen ornithopter in the middle ground, half buried in the sand where it crashed: a dark, angular machine in black and rust-red with its long articulated wings broken and bent, the cockpit cracked, its weapons rack still whole on the side, a few pieces of debris scattered on the dune. No people, no fire or smoke: it came down a while ago",
  },
  {
    kind: "scouts",
    name: "A Harkonnen patrol",
    view: "DN35.HSQ",
    figures: scoutFigures(),
    scene:
      "seen from the crest of a dune, looking down: a Harkonnen patrol camped in the hollow below, small in the middle distance, around their landed ornithopter: three or four soldiers in black quilted armour with rust-red shoulder guards and lasguns, a low tent, a small fire, unaware of you. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [{ look: 0x0c, as: "the captain" }],
      who: "Harkonnen soldiers",
      scene:
        "a Harkonnen patrol camped in the sand where the attachment's figures stand, around their landed ornithopter, with a low tent and a small fire, unaware of you",
      state: "Three or four of them, armed as in the attachment",
    },
  },
];

export const eventInfo = (kind: EventKind) => EVENT_PICTURES.find((e) => e.kind === kind)!;

/** `HD/EVENT/SPICECACHE.PNG` */
export const hdEventPath = (kind: EventKind, ext = "PNG") => `HD/EVENT/${kind.toUpperCase()}.${ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG")}`;

/** The meeting a profile file is the picture of. */
export function parseEventPath(path: string): EventKind | null {
  const m = /^HD\/EVENT\/([A-Z]+)\.(PNG|JPG|JPEG|WEBP)$/.exec(keyOf(path));
  if (!m) return null;
  return EVENT_KINDS.find((k) => k.toUpperCase() === m[1]) ?? null;
}

/** The meetings' pictures in a profile, by meeting (the first file per meeting). */
export function eventFiles<F extends { path: string }>(files: readonly F[]): Map<EventKind, F> {
  const out = new Map<EventKind, F>();
  for (const f of files) {
    const k = parseEventPath(f.path);
    if (k && !out.has(k)) out.set(k, f);
  }
  return out;
}

/** A memory with nothing in it but the hour (day 1): for templates and previews. */
export function memoryAt(hour: number, day = 0): GameMemory {
  const m = GameMemory.fromLive(new Uint8Array(DS_SAVED));
  m.set16(2, ((day & 7) << 4) | (hour & 15));
  return m;
}

/** The meeting's desert view at the memory's hour (with its figures for the template). */
export function eventScene(mem: GameMemory, files: SceneFiles, kind: EventKind, withFigures = false): Promise<Scene> {
  const info = eventInfo(kind);
  return renderView(mem, files, info.view, withFigures ? info.figures : []);
}

/**
 * The colour map from daylight to the scene's light, by height (null: it is
 * daylight, nothing to do). Layout of hdSky.ts colourTransfer.
 */
export function eventTint(scene: Scene): Float32Array | null {
  if (!scene.paletteAt) return null;
  const day = packPalette(scene.paletteAt(REF_SKY));
  const now = packPalette(scene.palette);
  // Only the colours the view itself uses (the figures' aren't in paletteAt).
  let same = true;
  for (let i = 0; i < ROOM_W * ROOM_H && same; i++) if (scene.roomDrawn[i] && day[scene.room[i]] !== now[scene.room[i]]) same = false;
  if (same) return null;
  return bandTransfer(roomImage(scene, day), roomImage(scene, now));
}

/** The picture at `w`×`h`, recoloured for the scene's hour (`coeffs` from eventTint). */
export function drawEventPicture(img: CanvasImageSource, w: number, h: number, coeffs: Float32Array | null): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  if (coeffs) {
    const d = ctx.getImageData(0, 0, w, h);
    tintPicture(d.data, w, h, coeffs, d.data);
    ctx.putImageData(d, 0, 0);
  }
  return c;
}

/** Widest a meeting picture is drawn (it's scaled to the screen). */
export const EVENT_MAX_W = 1920;
export const eventHeight = (w: number) => Math.round((w * ROOM_H) / ROOM_W);

/**
 * The template: the meeting's desert view (the game's pixels, sharp) at
 * `w`×`h`, with its figures drawn by `hd` (PlayHd.drawFigures: the
 * profile's HD character pictures where it has them, else the game's
 * figures). Without `hd`, the game's figures as they are.
 */
export async function drawEventTemplate(scene: Scene, w: number, h: number, hd: PlayHd | null): Promise<{ canvas: HTMLCanvasElement; hdFigures: number }> {
  const withHd = !!hd && scene.figures.length > 0;
  const small = document.createElement("canvas");
  small.width = ROOM_W;
  small.height = ROOM_H;
  small.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H, withHd), ROOM_W, ROOM_H), 0, 0);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, w, h);
  if (!withHd) return { canvas: c, hdFigures: 0 };
  // The figures on a layer in the room's own shape, then stretched like the room.
  const layer = document.createElement("canvas");
  layer.width = w;
  layer.height = eventHeight(w);
  const { hdFigures } = await hd!.drawFigures(scene, layer.getContext("2d")!, w);
  ctx.imageSmoothingEnabled = hdFigures > 0;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(layer, 0, 0, w, h);
  return { canvas: c, hdFigures };
}

/** A look's quirks and clothes for a meeting's prompt (the figure is the attachment's, so no close-up asides). */
function lookOf(look: number): string | null {
  const c = CHAR_INFO[look];
  return c ? `${c.quirks}; ${c.clothes.replace(/\(in the close-up, ([^)]*)\)/, "($1)")}` : null;
}

/** What the prompt asks to paint: with `hdPeople`, the people kept as the remaster's own pictures of them. */
export function eventScenePrompt(kind: EventKind, hdPeople = false): string {
  const info = eventInfo(kind);
  const p = hdPeople ? info.people : undefined;
  const looks = p ? p.looks.map((l) => ({ ...l, text: lookOf(l.look) })).filter((l) => l.text) : [];
  if (!p || !looks.length) return info.scene;
  const keep =
    looks.length === 1
      ? `keep their look (${looks[0].text}) so they match the rest of the game`
      : `there are ${looks.length === 2 ? "two" : looks.length} kinds of them, keep each one's look so they match the rest of the game: ${looks.map((l) => `${l.as} (${l.text})`).join(" and ")}. Keep both kinds where the attachment has them`;
  return `${p.scene}. The people in the attachment are this remaster's own ${p.who}, already painted for it: ${keep}. ${p.state}. Paint the people in: the game draws nothing on top of this picture`;
}

/**
 * A prompt for an image generator (attach the template with it).
 * `hdPeople`: the template shows the meeting's people from the profile's
 * HD character pictures.
 */
export function eventPrompt(kind: EventKind, size = { w: 1920, h: 1094 }, hdPeople = false): string {
  return `Paint a high-resolution picture of a meeting in the deep desert of Arrakis, for a remastered version of the 1992 Dune video game by Cryo: ${eventScenePrompt(kind, hdPeople)}.

The attached picture is the game's own desert at that spot, as a guide: keep its camera, its horizon line and its wide view, so the picture sits in the game like the game's other desert views. The dunes and the details can change.

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, soft haze toward the horizon, warm rose and ochre sand under a deep blue sky. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (${size.w}×${size.h}, about 1.75:1), with nothing cropped.`;
}
