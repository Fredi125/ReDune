/**
 * HD pictures of the old testing station (engine/station.ts). Not in the
 * original: Celimyn-Tuek, a sietch nobody finds, is the station, and its
 * rooms and views are ours.
 *
 * - `HD/STATION/<SLOT>.PNG`, one per room (GATE, QUARTERS, CISTERN, HANGAR,
 *   GALLERY, CONTROL, VAULT, GARDEN, BLOOM = the garden in flower), and three
 *   views from outside painted in daylight: `DOOR@09` (at its door), `NEAR@09`
 *   (1–2 steps south) and `FAR@09` (3–4 steps south).
 * - The original draws the station with a sietch's caves and views (it only
 *   knows those), so a room's picture goes over the cave its section byte
 *   names, and the outside ones over DS0–DS4. The profile's own pictures of
 *   those caves and views stay the sietches': `stationHdFiles` gives a set of
 *   files of its own for the time the station is what you see
 *   (station.ts stationInView), and both tabs use either set, never both.
 * - A room without a picture gets a stand-in: another room of the profile
 *   that has its shape (a fortress's hall, the palace's stores…), drained and
 *   tinted to rust. Without that either, the game's cave shows.
 * - The outside views aren't painted over the sietch's pixel for pixel, so
 *   they're recoloured to the hour by height only (`band`).
 */
import { renderScene, renderView, type Scene, type SceneFiles } from "../engine/scene";
import { HOME_RECORD, SLOT, SLOT_DS } from "../engine/spareSlot";
import { DEFAULT_STATION, ensureStation } from "../engine/station";
import { BLOOM_SECTION, STATION_DS, STATION_KIND, STATION_ROOM_SECTIONS } from "../engine/stationLayout";
import { keyOf } from "./files";
import { memoryAt } from "./hdEvents";
import { hdMime, hdRoomPath, hdViewPath, parseHdPath, REF_SKY } from "./hdOverlay";

/** A profile's picture; `band`: recoloured by height only (its shapes aren't the game's). */
export type StationFile = { path: string; blob: Blob; band?: boolean };

export type StationSlot = "DOOR" | "NEAR" | "FAR" | "GATE" | "QUARTERS" | "CISTERN" | "HANGAR" | "GALLERY" | "CONTROL" | "VAULT" | "GARDEN" | "BLOOM";
export interface StationSlotInfo {
  slot: StationSlot;
  name: string;
  /** the station's room (1 = outside) */
  room: number;
  /** the sietch views it goes over (outside), or null */
  views: string[] | null;
  /** the cave it goes over (indoors), or null */
  section: number | null;
  /** where you see it */
  where: string;
  /** what it shows, for the prompt */
  about: string;
  /** what leads on, and where: the compass's arrows */
  ways: string;
  /** the profile's room that stands in until it's painted, and how it's aged */
  standIn?: { sal: "SIET" | "PALACE" | "HARK"; section: number; colour: number; light: number; tint: [number, number, number] };
}

const RUST: [number, number, number] = [1.08, 0.86, 0.66];
const DAMP: [number, number, number] = [0.86, 1, 0.98];
const DEAD: [number, number, number] = [1.05, 0.94, 0.78];
const section = (room: number) => STATION_ROOM_SECTIONS[room - 1];

export const STATION_SLOTS: StationSlotInfo[] = [
  {
    slot: "DOOR",
    name: "At the door",
    room: 1,
    views: ["DS0"],
    section: null,
    where: "standing at the station, before you walk in",
    about: "the foot of its rusted iron walls, half buried in the dunes, with one great dark doorway standing open in the middle",
    ways: "The dark doorway in the middle is the way in.",
  },
  {
    slot: "NEAR",
    name: "Close by",
    room: 1,
    views: ["DS1", "DS2"],
    section: null,
    where: "1 or 2 steps south of it, on foot",
    about: "the station from a hundred paces across the sand: a squat tower of rusted iron over long low walls, sand drifted against them, a small dark doorway to the right",
    ways: "",
  },
  {
    slot: "FAR",
    name: "From afar",
    room: 1,
    views: ["DS3", "DS4"],
    section: null,
    where: "3 or 4 steps south of it, on foot",
    about: "the whole station far off across the dunes, small under the sky: rusted towers and broken masts, half swallowed by the sand",
    ways: "",
  },
  {
    slot: "GATE",
    name: "Gate hall",
    room: 2,
    views: null,
    section: section(2),
    where: "the first room, up from the door",
    about: "a high entrance hall of rusted iron plates and rivets, long drifts of sand blown in over the floor, daylight falling in from behind the viewer",
    ways: "A heavy steel door in the far wall in the middle, with a small lamp over it; an open doorway on the left and another on the right.",
    standIn: { sal: "HARK", section: 0xa6, colour: 0.55, light: 0.95, tint: RUST },
  },
  {
    slot: "QUARTERS",
    name: "Quarters",
    room: 3,
    views: null,
    section: section(3),
    where: "left of the gate hall",
    about: "the botanists' old sleeping quarters: rows of stripped iron bunks, a logbook on the last one, and smugglers' wooden crates stacked to the ceiling",
    ways: "Narrow stairs lead down in the back wall in the middle; an open doorway on the right.",
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.45, light: 0.85, tint: RUST },
  },
  {
    slot: "CISTERN",
    name: "Cistern",
    room: 4,
    views: null,
    section: section(4),
    where: "down the stairs from the quarters",
    about: "a dark lake under an iron ceiling on rusted pillars, black still water to the far wall, an old hand-built pump on a platform in front, two pipes leaving it, one along the wall and one up into the rock",
    ways: "You came down the stairs behind the viewer: no other door.",
    standIn: { sal: "SIET", section: 0x7d, colour: 0.55, light: 0.8, tint: DAMP },
  },
  {
    slot: "HANGAR",
    name: "Hangar",
    room: 5,
    views: null,
    section: section(5),
    where: "right of the gate hall",
    about: "a wide hangar with half its roof fallen in under a dune, sand and a shaft of daylight pouring through, an ancient ornithopter under a tarpaulin with a broken wing, a squat generator behind it",
    ways: "An open doorway on the left.",
    standIn: { sal: "HARK", section: 0xa7, colour: 0.5, light: 0.92, tint: RUST },
  },
  {
    slot: "GALLERY",
    name: "Long gallery",
    room: 6,
    views: null,
    section: section(6),
    where: "behind the steel door, once the generator runs",
    about: "a long narrow gallery of iron arches lit by a row of weak yellow lamps running away from the viewer, dust in the air",
    ways: "A door at the far end in the middle; on the right a round vault door with a dial, four signs cut into its rim: a hand, a mouse, a worm and a thorn bush.",
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.45, light: 0.9, tint: RUST },
  },
  {
    slot: "CONTROL",
    name: "Weather room",
    room: 7,
    views: null,
    section: section(7),
    where: "at the gallery's end, past the hunter-seeker",
    about: "the station's old weather room: banks of brass dials, needles and levers under thick dust, paper charts of storms on the walls, thin windows with the masts turning outside",
    ways: "An iron shutter in the wall on the right with warm light at its edge; the doorway back is behind the viewer.",
    standIn: { sal: "PALACE", section: 0x3a, colour: 0.5, light: 0.9, tint: RUST },
  },
  {
    slot: "VAULT",
    name: "Seed vault",
    room: 8,
    views: null,
    section: section(8),
    where: "right of the gallery, behind the dial",
    about: "a small round vault of dull steel with shelves of empty seed drawers, three crates on a plinth in the middle under one lamp, thin wires running from them to a row of blades over the door",
    ways: "The round door on the left is the only way out.",
    standIn: { sal: "PALACE", section: 0x64, colour: 0.25, light: 0.95, tint: DAMP },
  },
  {
    slot: "GARDEN",
    name: "Garden, dead",
    room: 9,
    views: null,
    section: section(9),
    where: "right of the weather room, behind the shutter",
    about: "a greenhouse buried under a dune, daylight falling through sand-scoured glass on long beds of grey dry soil, every plant in them dead for centuries, one small green shoot alive in a corner",
    ways: "The shutter back is on the left.",
    standIn: { sal: "PALACE", section: 0xcf, colour: 0.22, light: 0.9, tint: DEAD },
  },
  {
    slot: "BLOOM",
    name: "Garden, in flower",
    room: 9,
    views: null,
    section: BLOOM_SECTION,
    where: "the same garden after three waterings",
    about: "the same greenhouse under the dune brought back to life: green beds, creepers up the iron ribs, desert flowers, water beading on the glass and running back into the soil",
    ways: "The shutter back is on the left.",
    standIn: { sal: "PALACE", section: 0xcf, colour: 0.95, light: 1, tint: [0.96, 1, 0.92] },
  },
];
export const stationSlot = (slot: string): StationSlotInfo | null => STATION_SLOTS.find((s) => s.slot === slot) ?? null;

const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
const lightTag = (sky: number) => `@${sky.toString(16).toUpperCase().padStart(2, "0")}`;

/** `HD/STATION/GATE.PNG`, `HD/STATION/DOOR@09.PNG` */
export const stationPicturePath = (slot: StationSlot, ext = "PNG") => `HD/STATION/${slot}${stationSlot(slot)!.views ? lightTag(REF_SKY) : ""}.${extOf(ext)}`;
/** A profile's file of the station: which picture, the light it's painted for (outside), or a room's character spots. */
export function parseStationPath(path: string): { slot: StationSlot; sky: number | null; spots: boolean } | null {
  const m = /^HD\/STATION\/([A-Z]+)(?:@([0-9A-F]{1,2}))?\.(PNG|JPE?G|WEBP|JSON)$/.exec(keyOf(path).replace(/^\/+/, ""));
  const s = m && stationSlot(m[1]);
  if (!m || !s) return null;
  const spots = m[3] === "JSON";
  if (m[2] !== undefined && (!s.views || spots)) return null;
  return { slot: s.slot, sky: s.views && !spots ? (m[2] === undefined ? REF_SKY : parseInt(m[2], 16)) : null, spots };
}

/** The profile's own picture of a slot (null: none). */
export const stationPicture = <F extends { path: string }>(files: readonly F[], slot: StationSlot): F | null =>
  files.find((f) => {
    const p = parseStationPath(f.path);
    return p?.slot === slot && !p.spots;
  }) ?? null;

/** The profile's room that stands in for a slot (null: it hasn't got it). */
export function standInSource<F extends { path: string }>(files: readonly F[], slot: StationSlot): F | null {
  const s = stationSlot(slot)?.standIn;
  if (!s) return null;
  const id = parseHdPath(hdRoomPath(s.sal, s.section))!.id;
  return files.find((f) => parseHdPath(f.path)?.id === id) ?? null;
}

/** Age a picture in place: its colours drained, darkened and tinted. */
export function agePixels(px: Uint8ClampedArray, w: number, h: number, a: { colour: number; light: number; tint: [number, number, number] }): void {
  for (let y = 0; y < h; y++) {
    // darker towards the top corners, as a room lit from the floor's side
    const v = 0.88 + 0.12 * Math.sin((Math.PI * (y + 0.5)) / h);
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const l = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      for (let c = 0; c < 3; c++) px[i + c] = (l + (px[i + c] - l) * a.colour) * a.light * a.tint[c] * v;
    }
  }
}

/** The widest a stand-in is drawn (it's drained and dark: more shows nothing). */
const STAND_IN_W = 1280;
const made = new WeakMap<Blob, Map<StationSlot, Promise<Blob | null>>>();

/** A stand-in's picture, made once per source picture (browser only). */
export function standInPicture(file: { path: string; blob: Blob }, slot: StationSlot): Promise<Blob | null> {
  let of = made.get(file.blob);
  if (!of) made.set(file.blob, (of = new Map()));
  let p = of.get(slot);
  if (!p) {
    p = (async () => {
      const bmp = await createImageBitmap(new Blob([file.blob], { type: hdMime(file.path) }));
      const w = Math.min(STAND_IN_W, bmp.width);
      const h = Math.round((bmp.height * w) / bmp.width);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const cx = c.getContext("2d", { willReadFrequently: true })!;
      cx.imageSmoothingQuality = "high";
      cx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      const img = cx.getImageData(0, 0, w, h);
      agePixels(img.data, w, h, stationSlot(slot)!.standIn!);
      cx.putImageData(img, 0, 0);
      return new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.9));
    })().catch(() => null);
    of.set(slot, p);
  }
  return p;
}

/** The sietch views the station's pictures go over. */
const VIEWS = STATION_SLOTS.flatMap((s) => (s.views ?? []).map((v) => ({ view: v, slot: s.slot })));

/**
 * The profile's files as they are while the station is what you see: its
 * pictures under the names of the caves and views the game draws there, the
 * characters, vehicles and desert as they are, and nothing of the sietches'
 * own caves. `standIn` makes a stand-in's picture (standInPicture; tests
 * pass their own).
 */
export async function stationHdFiles(
  files: readonly StationFile[],
  standIn: (file: { path: string; blob: Blob }, slot: StationSlot) => Promise<Blob | null> = standInPicture,
): Promise<StationFile[]> {
  const out: StationFile[] = [];
  const kept = new Set(VIEWS.map((v) => `view/${v.view}`));
  for (const f of files) {
    const k = keyOf(f.path);
    if (/^HD\/(CHAR|VEHICLE|QUEST|TRAIL)\//.test(k)) out.push(f);
    const id = k.startsWith("HD/VIEW/") ? parseHdPath(k)?.id : null;
    if (id && !kept.has(id)) out.push(f);
  }
  const of = (slot: StationSlot) => files.filter((f) => parseStationPath(f.path)?.slot === slot);
  const ext = (p: string) => /\.([A-Za-z]+)$/.exec(p)?.[1] ?? "PNG";
  for (const { view, slot } of VIEWS) {
    const own = of(slot).filter((f) => !parseStationPath(f.path)!.spots);
    if (own.length) for (const f of own) out.push({ path: hdViewPath(view, parseStationPath(f.path)!.sky!, ext(f.path)), blob: f.blob, band: true });
    // (no picture of the station from here: the profile's sietch, as the game shows one)
    else out.push(...files.filter((f) => parseHdPath(f.path)?.id === `view/${view}`));
  }
  await Promise.all(
    STATION_SLOTS.filter((s) => s.section !== null).map(async (s) => {
      const own = of(s.slot);
      const pic = own.find((f) => !parseStationPath(f.path)!.spots);
      if (pic) {
        out.push({ path: hdRoomPath("SIET", s.section!, ext(pic.path)), blob: pic.blob });
        const spots = own.find((f) => parseStationPath(f.path)!.spots);
        if (spots) out.push({ path: hdRoomPath("SIET", s.section!, "JSON"), blob: spots.blob });
        return;
      }
      const src = standInSource(files, s.slot);
      const blob = src && (await standIn(src, s.slot));
      if (blob) out.push({ path: hdRoomPath("SIET", s.section!, "JPG"), blob });
    }),
  );
  return out;
}

/**
 * What the game itself draws where a slot's picture goes, at an hour of day
 * 1 with nobody there: the sietch's view from outside, or the cave. For the
 * Rooms tab's previews (PlayHd puts the station's set over it) and templates.
 */
export async function stationScene(files: SceneFiles, slot: StationSlot, hour: number): Promise<Scene | null> {
  const s = stationSlot(slot)!;
  const mem = memoryAt(hour);
  if (s.views) return renderView(mem, files, `${s.views[0]}.HSQ`);
  HOME_RECORD.forEach((b, i) => mem.set8(SLOT_DS + i, b));
  ensureStation(mem, { ...DEFAULT_STATION, on: true }, { rand: () => 0 });
  mem.set8(STATION_DS + 3 + (s.room - 1) * 5, s.section!);
  mem.set16(4, (STATION_KIND << 8) | s.room);
  mem.set16(6, (SLOT << 8) | 0x80);
  return renderScene(mem, files);
}

/** The profile's files the station's set is made of, as one key (it's made again when this changes). */
export const stationFilesKey = (files: readonly StationFile[]) =>
  files
    .filter((f) => /^HD\/(STATION|CHAR|VEHICLE|VIEW|ROOM|QUEST)\//.test(keyOf(f.path)))
    .map((f) => `${f.path}:${f.blob.size}`)
    .sort()
    .join("|");

/** A prompt for one of the station's pictures (attach the template, or its picture from outside, with it). */
export function stationPrompt(slot: StationSlot, size = { width: 1920, height: 1094 }): string {
  const s = stationSlot(slot)!;
  const STATION =
    "an abandoned Imperial botanical testing station on Arrakis, sealed and forgotten centuries before the spice, half swallowed by the dunes and used by smugglers since";
  if (s.views)
    return `Paint a high-resolution picture of ${STATION}, for a remastered version of the 1992 Dune video game by Cryo: ${s.about}. ${s.ways ? `${s.ways} ` : ""}

If a picture of the station is attached, it's the same building: keep its walls, towers, doorway and rust.

Style: the same as the remastered views of the game: detailed painted concept art in the spirit of the original, warm rose and ochre sand and red-brown rusted iron under a deep blue sky, soft haze toward the horizon. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

Leave the sand in the foreground clear: the game parks ornithopters there and draws people on it. No people, text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
  return `Paint a high-resolution picture of a room inside ${STATION}, for a remastered version of the 1992 Dune video game by Cryo: ${s.about}.

${s.ways} The player walks between the rooms with a compass, so these ways on must be easy to see and stay where they are described.

The attached picture is only a guide to the size and the camera (a wide view of a whole room, seen from standing height): replace what it shows with this room. If a picture of the station from outside is attached too, its iron, rivets and rust are what the inside is built of.

Style: the same as the remastered rooms of the game: detailed painted concept art in the spirit of the original, rich but quiet colours, soft light with deep shadows${slot === "BLOOM" ? ", green and full of life" : slot === "CISTERN" || slot === "VAULT" ? ", cool and dim" : ", rust-brown and dusty"}.

Leave the floor in the foreground and the middle clear: the game draws the characters who come along with Paul there. No people, text, frame, border, logo or interface.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
}
