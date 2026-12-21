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

import {
  botanistFigures,
  CAMP_LOOKS,
  childFigures,
  crashFigures,
  CRASH_ORNI,
  deserterFigures,
  type EventKind,
  EVENT_KINDS,
  marketFigures,
  mothersFigures,
  MOTHERS_VIEW,
  scoutFigures,
  strayFigures,
  traderFigures,
} from "../engine/encounters";
import { OWNER_FIGURE } from "../engine/scene";
import { VILLAGE_VIEWS, villageViewFile } from "../engine/villages";
import { type CampLook, drawCamp } from "./campDraw";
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
  /** Ornithopters the Play tab draws there (the crashed trader's), at draw_orni anchors. */
  ornis?: { x: number; y: number }[];
  /** What to paint. */
  scene: string;
  /**
   * The people in it (the figures' looks, `as` = what the prompt calls each
   * kind): with the profile's HD pictures of them, the template shows them
   * as painted for the remaster and the prompt says to keep each look
   * (`scene` instead of the one above).
   */
  people?: { looks: { look: number; as: string }[]; who: string; scene: string; state: string };
  /**
   * A place that grows (the botanists' camp): a picture per look,
   * `HD/EVENT/<KIND><n>.PNG` (n = 1..), what each look shows; the
   * template draws the camp at that look. `HD/EVENT/<KIND>.PNG` stands in
   * for a look without its own picture.
   */
  stages?: string[];
  /**
   * A meeting met in several places (the villages, engine/villages.ts): a
   * picture per place, `HD/EVENT/<KIND><n>.PNG` (n = the village's close
   * view, VIL1..6), each painted over its own view; `HD/EVENT/<KIND>.PNG`
   * stands in for a place without its own (never another place's).
   */
  places?: { view: string; name: string; text: string }[];
  /** Where it happens, for the prompt (default: a meeting in the deep desert). */
  setting?: string;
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
const VILLAGE_PLACES = VILLAGE_VIEWS.map((v) => ({ view: villageViewFile(v.view), name: v.name, text: VILLAGE_LOOKS[v.view - 1] }));
const VILLAGE_SETTING = "a day in one of the villages of the pans on Arrakis, where the townsfolk and the smugglers live";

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
  {
    kind: "cistern",
    name: "A buried cistern",
    view: "VG06.HSQ",
    figures: [],
    scene:
      "where the desert has started to turn green: in the foreground, among the young plants and their broad leaves, the wind and the roots have uncovered the stone lid of an old Fremen cistern, a low round wall of fitted stones half buried in the sand, the lid cracked open on dark still water; the sand round it dark and damp, the plants there greener and thicker than anywhere else. No people",
  },
  {
    kind: "trader",
    name: "A water trader",
    view: "DN30.HSQ",
    figures: traderFigures(),
    scene:
      "a lone wanderer who answers to no sietch, standing on the sand where the attachment's figure stands, beside his battered desert crawler stopped just behind him: a low, wide tracked machine patched with mismatched plates, a great round water tank strapped on its back with pipes and a hand pump, canvas bundles and jerrycans tied on its sides, the sand churned by its tracks. He wears a hooded travelling cloak over a worn stillsuit. Paint the man in: the game draws nothing on top of this picture",
    people: {
      looks: [{ look: 0x0d, as: "the trader" }],
      who: "smuggler (the trader has his look)",
      scene:
        "a lone wanderer who answers to no sietch, standing on the sand where the attachment's figure stands, beside his battered desert crawler stopped just behind him: a low, wide tracked machine patched with mismatched plates, a great round water tank strapped on its back with pipes and a hand pump, canvas bundles and jerrycans tied on its sides, the sand churned by its tracks",
      state: "Show him dusty from the road, a hooded travelling cloak thrown over his clothes",
    },
  },
  {
    kind: "botanists",
    name: "The botanists' camp",
    view: "DN25.HSQ",
    figures: botanistFigures(),
    scene:
      "the camp of a small group of independent Fremen botanists among the dunes, in the middle distance left of the middle, where the attachment has it roughly drawn: {camp}. Two Fremen in sand-coloured stillsuits and hooded cloaks stand where the attachment's figures stand, tools for planting in their hands. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [
        { look: 0x0e, as: "the elder botanist" },
        { look: 0x0f, as: "the younger botanist" },
      ],
      who: "Fremen",
      scene: "the camp of a small group of independent Fremen botanists among the dunes, in the middle distance left of the middle, where the attachment has it roughly drawn, its two botanists standing on the sand to its right: {camp}",
      state: "Show them with tools for planting in their hands, their clothes dusty from work in the beds",
    },
    stages: CAMP_LOOKS,
  },
  {
    kind: "crashedTrader",
    name: "A crashed trader",
    view: "DN33.HSQ",
    figures: crashFigures(),
    ornis: [CRASH_ORNI],
    scene:
      "a crashed ornithopter tilted on the sand where the attachment's ornithopter stands: one landing leg folded under it, a wing torn and hanging, scorch marks along the hull, a thin trail of smoke rising from its engine; its pilot, a trader from a village of the pans, stands beside it where the attachment's figure stands, his goods tied in bundles at his feet. He wears a hooded travelling cloak over a worn stillsuit. Paint the man in: the game draws nothing on top of this picture",
    people: {
      looks: [{ look: 0x0d, as: "the trader" }],
      who: "smuggler (the trader has his look)",
      scene:
        "a crashed ornithopter tilted on the sand where the attachment's ornithopter stands: one landing leg folded under it, a wing torn and hanging, scorch marks along the hull, a thin trail of smoke rising from its engine; its pilot, a trader from a village of the pans, stands beside it where the attachment's figure stands, his goods tied in bundles at his feet",
      state: "Show him dusty and shaken from the crash, a hooded travelling cloak thrown over his clothes",
    },
  },
  {
    kind: "reverendMothers",
    name: "The Reverend Mothers' test",
    view: MOTHERS_VIEW,
    figures: mothersFigures(),
    scene:
      "a rock outcrop rising from the sand with a small cave in its foot where the attachment has its dark mouth. In the cave's mouth, lit from inside by the soft yellow light of a single glowglobe, three old Fremen women stand where the attachment's figures stand: a Fremen Reverend Mother in the middle, ancient, small and straight-backed, her eyes blue within blue from a lifetime of spice, in a black aba robe with its hood thrown back, and two Sayyadinas beside her in dark desert robes, their faces deeply lined, their hands folded. The figures in the attachment only mark where they stand: paint them as old women, not as the young woman shown. Paint the people in: the game draws nothing on top of this picture",
  },
  {
    kind: "spiceBlow",
    name: "A spice blow",
    view: "DN28.HSQ",
    figures: [],
    scene:
      "a spice blow in the middle distance: a dune has burst open and a great column of rust-orange dust and spice rises from it into the sky, spreading at the top like a slow cloud, the sand all round it stained deep rust-red and purple where the fresh spice has spilled, small clods still falling. In the foreground the dunes as they were, pale and untouched. Far off on the right, a faint ripple running across the sand towards the blow: the first wormsign. No people, no machines",
  },
  {
    kind: "deserters",
    name: "Harkonnen deserters",
    view: "DN22.HSQ",
    figures: deserterFigures(15),
    scene:
      "close up on the sand in the foreground, where the attachment's figures stand: four Harkonnen soldiers who have deserted, walking towards you with their hands raised and empty: black quilted armour torn and scorched, rust-red shoulder guards, no weapons, helmets gone, faces burnt by the sun and drawn with thirst and fear. Behind them their footprints run back over the dunes. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [{ look: 0x0c, as: "the deserters" }],
      who: "Harkonnen soldiers",
      scene: "close up on the sand in the foreground, where the attachment's figures stand, walking towards you with their hands raised and empty, their footprints running back over the dunes behind them",
      state: "Show them as deserters: no weapons, their armour torn and scorched, helmets gone, faces burnt by the sun and drawn with thirst and fear",
    },
  },
  {
    kind: "traderReturns",
    name: "The trader comes back",
    view: "DN33.HSQ",
    figures: crashFigures(),
    ornis: [CRASH_ORNI],
    scene:
      "an ornithopter just landed on the sand where the attachment's ornithopter stands, whole and freshly mended, its wings folded back, dust still settling round its landing legs; its pilot, a trader from a village of the pans, walks towards you where the attachment's figure stands, a crate on his shoulder and a broad smile. He wears a hooded travelling cloak over a worn stillsuit. Paint the man in: the game draws nothing on top of this picture",
    people: {
      looks: [{ look: 0x0d, as: "the trader" }],
      who: "smuggler (the trader has his look)",
      scene:
        "an ornithopter just landed on the sand where the attachment's ornithopter stands, whole and freshly mended, its wings folded back, dust still settling round its landing legs; its pilot, a trader from a village of the pans, walks towards you where the attachment's figure stands, a crate on his shoulder",
      state: "Show him pleased to see you, a hooded travelling cloak thrown over his clothes",
    },
  },
  {
    kind: "market",
    name: "Market day",
    view: VILLAGE_PLACES[0].view,
    figures: marketFigures(),
    places: VILLAGE_PLACES,
    setting: VILLAGE_SETTING,
    scene:
      "market day in {place}. On the open ground in front of the houses, where the attachment's figures stand, the village has set up its market: awnings of faded spice-cloth on poles, blankets spread on the sand with dates, stillsuit patches and sealed waterskins, one with a row of krys knives, a dew collector on a trestle. A trader in a long dark robe stands in the middle behind his goods, two villagers in hooded desert robes haggle with him. Around them village life goes on: children running between the stalls, women carrying water jars on their shoulders, cloth drying on a line between two houses, a thin smoke from a cooking fire, doorways shaded with hanging cloth. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [
        { look: 0x0d, as: "the trader" },
        { look: 0x0e, as: "the villager on the left" },
        { look: 0x0f, as: "the villager on the right" },
      ],
      who: "smuggler and Fremen (the trader has the smuggler's look, the villagers the Fremen's)",
      scene:
        "market day in {place}. On the open ground in front of the houses, where the attachment's figures stand, the village has set up its market: awnings of faded spice-cloth on poles, blankets spread on the sand with dates, stillsuit patches and sealed waterskins, one with a row of krys knives, a dew collector on a trestle; the trader stands in the middle behind his goods, two villagers haggle with him. Around them village life goes on: children running between the stalls, women carrying water jars on their shoulders, cloth drying on a line between two houses, a thin smoke from a cooking fire, doorways shaded with hanging cloth",
      state: "Show the two villagers as townsfolk of the pans, hooded desert robes thrown over their clothes, haggling; the trader proud of his goods",
    },
  },
  {
    kind: "sickChild",
    name: "A sick child",
    view: VILLAGE_PLACES[0].view,
    figures: childFigures(),
    places: VILLAGE_PLACES,
    setting: VILLAGE_SETTING,
    scene:
      "at the edge of {place}, on the open ground in front of the houses where the attachment's figures stand: a young village woman in a hooded desert robe hurries out holding a small feverish child wrapped in cloth in her arms, an older villager behind her; by a wall a stone cistern gone dry with an empty bucket beside it, a water-seller's empty jars, doorways shaded with hanging cloth, a few neighbours watching from a doorway. Paint the people in: the game draws nothing on top of this picture",
    people: {
      looks: [
        { look: 0x08, as: "the mother" },
        { look: 0x0e, as: "the villager behind her" },
      ],
      who: "Fremen (the mother has Harah's look)",
      scene:
        "at the edge of {place}, on the open ground in front of the houses where the attachment's figures stand: the mother hurries out with her child, the villager behind her; by a wall a stone cistern gone dry with an empty bucket beside it, a water-seller's empty jars, doorways shaded with hanging cloth, a few neighbours watching from a doorway",
      state: "Show the mother holding a small feverish child wrapped in cloth in her arms, worried, a hooded desert robe thrown over her clothes; the villager behind her in a hooded desert robe",
    },
  },
];

export const eventInfo = (kind: EventKind) => EVENT_PICTURES.find((e) => e.kind === kind)!;
/** How many pictures of its own a meeting's looks or places can have (0: one picture). */
export const stageCount = (info: EventPictureInfo) => info.stages?.length ?? info.places?.length ?? 0;
/** The view a meeting is drawn on: a place's own (the villages), else its one view. */
export const eventView = (info: EventPictureInfo, stage?: number | null) => (info.places && stage ? (info.places[stage - 1]?.view ?? info.view) : info.view);

/** `HD/EVENT/SPICECACHE.PNG`; with a look of a place that grows, `HD/EVENT/BOTANISTS3.PNG` */
export const hdEventPath = (kind: EventKind, ext = "PNG", stage?: number | null) =>
  `HD/EVENT/${kind.toUpperCase()}${stage ? stage : ""}.${ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG")}`;

/** The meeting (and the look, for a place that grows) a profile file is the picture of. */
export function parseEventFile(path: string): { kind: EventKind; stage: number | null } | null {
  const m = /^HD\/EVENT\/([A-Z]+)([1-9])?\.(PNG|JPG|JPEG|WEBP)$/.exec(keyOf(path));
  if (!m) return null;
  const kind = EVENT_KINDS.find((k) => k.toUpperCase() === m[1]);
  if (!kind) return null;
  const stage = m[2] ? Number(m[2]) : null;
  const info = EVENT_PICTURES.find((e) => e.kind === kind);
  const n = info ? stageCount(info) : 0;
  if (stage !== null && stage > n) return null;
  return { kind, stage };
}
/** The meeting a profile file is the picture of. */
export const parseEventPath = (path: string): EventKind | null => parseEventFile(path)?.kind ?? null;

/** A picture's key in eventFiles: the meeting, or "botanists:3" for a look of a place that grows. */
export const eventKey = (kind: EventKind, stage?: number | null) => (stage ? `${kind}:${stage}` : kind);

/** The meetings' pictures in a profile, by eventKey (the first file per key). */
export function eventFiles<F extends { path: string }>(files: readonly F[]): Map<string, F> {
  const out = new Map<string, F>();
  for (const f of files) {
    const e = parseEventFile(f.path);
    const k = e ? eventKey(e.kind, e.stage) : null;
    if (k && !out.has(k)) out.set(k, f);
  }
  return out;
}

/** The picture for a meeting (at a look of a place that grows: that look's, else the nearest look before it, else the plain one; in a village: its own, else the plain one). */
export function eventPictureFor<F>(pics: ReadonlyMap<string, F>, kind: EventKind, stage?: number | null): F | null {
  if (eventInfo(kind)?.places) return (stage ? pics.get(eventKey(kind, stage)) : undefined) ?? pics.get(kind) ?? null;
  for (let s = stage ?? 0; s >= 1; s--) {
    const f = pics.get(eventKey(kind, s));
    if (f) return f;
  }
  return pics.get(kind) ?? null;
}

/** How many pictures a meeting can have (a place that grows: one per look, the plain one not counted). */
export const eventSlots = () => EVENT_PICTURES.reduce((n, e) => n + (stageCount(e) || 1), 0);

/** A memory with nothing in it but the hour (day 1): for templates and previews. */
export function memoryAt(hour: number, day = 0): GameMemory {
  const m = GameMemory.fromLive(new Uint8Array(DS_SAVED));
  m.set16(2, ((day & 7) << 4) | (hour & 15));
  return m;
}

/** The meeting's desert view at the memory's hour (with its figures for the template); `stage`: a village's own view. */
export function eventScene(mem: GameMemory, files: SceneFiles, kind: EventKind, withFigures = false, stage?: number | null): Promise<Scene> {
  const info = eventInfo(kind);
  return renderView(mem, files, eventView(info, stage), withFigures ? info.figures : [], { orniAt: withFigures ? info.ornis : null });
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

/**
 * How much of the hour's colour a meeting picture takes: 1 = all of it (the
 * game's own view under that light), 0 = none. A painted figure lit at
 * night by the view's colour map goes purple quickly, so it's softened.
 */
export const EVENT_TINT = 0.6;

/** Mix the recoloured pixels `tinted` back towards the painted ones by `k` (EVENT_TINT): painted + k · (tinted − painted), in place in `tinted`. */
export function softenTint(painted: ArrayLike<number>, tinted: Uint8Array | Uint8ClampedArray, k = EVENT_TINT): void {
  if (k >= 1) return;
  for (let i = 0; i < tinted.length; i++) if ((i & 3) !== 3) tinted[i] = Math.round(painted[i] + k * (tinted[i] - painted[i]));
}

/** The picture at `w`×`h`, recoloured for the scene's hour (`coeffs` from eventTint), softened by `k`. */
export function drawEventPicture(img: CanvasImageSource, w: number, h: number, coeffs: Float32Array | null, k = EVENT_TINT): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, 0, 0, w, h);
  if (coeffs && k > 0) {
    const d = ctx.getImageData(0, 0, w, h);
    const painted = k < 1 ? d.data.slice() : null;
    tintPicture(d.data, w, h, coeffs, d.data);
    if (painted) softenTint(painted, d.data, k);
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
export async function drawEventTemplate(scene: Scene, w: number, h: number, hd: PlayHd | null, camp?: CampLook | null): Promise<{ canvas: HTMLCanvasElement; hdFigures: number }> {
  const withHd = !!hd && scene.figures.length > 0;
  const empty = sceneRgba(scene, ROOM_H, true);
  const small = document.createElement("canvas");
  small.width = ROOM_W;
  small.height = ROOM_H;
  small.getContext("2d")!.putImageData(new ImageData(camp || withHd ? empty : sceneRgba(scene, ROOM_H), ROOM_W, ROOM_H), 0, 0);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, w, h);
  // a camp: drawn smooth at the template's size, under the figures
  if (camp) {
    drawCamp(ctx, w, h, camp, { data: empty, width: ROOM_W, height: ROOM_H });
    if (!withHd) {
      const full = sceneRgba(scene, ROOM_H);
      for (let i = 0; i < ROOM_W * ROOM_H; i++) if (!(scene.owner[i] <= OWNER_FIGURE)) full[i * 4 + 3] = 0;
      const figs = document.createElement("canvas");
      figs.width = ROOM_W;
      figs.height = ROOM_H;
      figs.getContext("2d")!.putImageData(new ImageData(full, ROOM_W, ROOM_H), 0, 0);
      ctx.drawImage(figs, 0, 0, w, h);
    }
  }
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
export function eventScenePrompt(kind: EventKind, hdPeople = false, stage?: number | null): string {
  const info = eventInfo(kind);
  const camp = info.stages ? info.stages[Math.max(1, Math.min(info.stages.length, stage ?? 1)) - 1] : "";
  const pl = info.places?.[Math.max(1, Math.min(info.places.length, stage ?? 1)) - 1];
  const place = pl ? `${pl.name}, ${pl.text}` : "";
  const fillIn = (t: string) => t.replace("{camp}", camp).replace("{place}", place);
  const p = hdPeople ? info.people : undefined;
  const looks = p ? p.looks.map((l) => ({ ...l, text: lookOf(l.look) })).filter((l) => l.text) : [];
  if (!p || !looks.length) return fillIn(info.scene);
  const keep =
    looks.length === 1
      ? `keep their look (${looks[0].text}) so they match the rest of the game`
      : `there are ${looks.length === 2 ? "two" : looks.length} kinds of them, keep each one's look so they match the rest of the game: ${looks.map((l) => `${l.as} (${l.text})`).join(" and ")}. Keep ${looks.length === 2 ? "both" : "all"} kinds where the attachment has them`;
  return `${fillIn(p.scene)}. The people in the attachment are this remaster's own ${p.who}, already painted for it: ${keep}. ${p.state}. Paint the people in: the game draws nothing on top of this picture`;
}

/** For a place that grows: how this look differs from the others (the prompt keeps the camp the same place from look to look). */
function stageNote(kind: EventKind, stage?: number | null): string {
  const st = eventInfo(kind).stages;
  if (!st || !stage) return "";
  const n = Math.max(1, Math.min(st.length, stage));
  return `

This is look ${n} of ${st.length} of the same camp: it grows each time you trade with them (${st.map((t, i) => `${i + 1}: ${t}`).join("; ")}). The attachment has the camp roughly drawn in at look ${n}: keep the camp where it is and about that size, so the looks follow on from one another like the same place over the months${n > 1 ? `, everything of look ${n - 1} still there unless it was built over` : ""}.`;
}

/**
 * A prompt for an image generator (attach the template with it).
 * `hdPeople`: the template shows the meeting's people from the profile's
 * HD character pictures.
 */
export function eventPrompt(kind: EventKind, size = { w: 1920, h: 1094 }, hdPeople = false, stage?: number | null): string {
  const info = eventInfo(kind);
  const guide = info.places
    ? "The attached picture is the game's own view of that village, as a guide: keep its camera, its horizon line, its wide view and its buildings where they are (their shapes can gain detail), so the picture sits in the game like the game's other views of the village."
    : "The attached picture is the game's own desert at that spot, as a guide: keep its camera, its horizon line and its wide view, so the picture sits in the game like the game's other desert views. The dunes and the details can change.";
  return `Paint a high-resolution picture of ${info.setting ?? "a meeting in the deep desert of Arrakis"}, for a remastered version of the 1992 Dune video game by Cryo: ${eventScenePrompt(kind, hdPeople, stage)}.${stageNote(kind, stage)}

${guide}

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, soft haze toward the horizon, warm rose and ochre sand under a deep blue sky. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (${size.w}×${size.h}, about 1.75:1), with nothing cropped.`;
}
