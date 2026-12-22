/**
 * HD pictures of the old testing station (engine/station.ts). Not in the
 * original: Celimyn-Tuek, a sietch nobody finds, is the station, and its
 * rooms and views are ours.
 *
 * - `HD/STATION/<SLOT>.PNG`, one per room (GATE, QUARTERS, CISTERN, HANGAR,
 *   GALLERY, CONTROL, VAULT, GARDEN, BLOOM = the garden in flower, SHAFT,
 *   WORMHALL, MACHINE, GLASS, GLOBE, MOULDS, ROBOT), and five views from
 *   outside painted in daylight: `DOOR@09` (at its door) and `STEP1@09` …
 *   `STEP4@09` (that many steps south). `NEAR@09` and `FAR@09` are the older
 *   names of the first and the last step's.
 * - The steps are the same picture from further and further away: the doorway
 *   stays where it is and shrinks as it would (`DOORWAY`). So a step without a
 *   picture is the next one further out, cut to the size it has from there.
 * - The original draws the station with a sietch's caves and views (it only
 *   knows those), so a room's picture goes over the cave its section byte
 *   names, and the outside ones over DS0–DS4. The profile's own pictures of
 *   those caves and views stay the sietches': `stationHdFiles` gives a set of
 *   files of its own for the time the station is what you see
 *   (station.ts stationInView), and both tabs use either set, never both.
 * - A room without a picture gets a stand-in: another room of the profile
 *   that has its shape (a fortress's hall, the palace's stores…), drained and
 *   tinted to rust. Without that either, the game's cave shows.
 * - A room can look different later (GATEOPEN, GALLERYOPEN once the machine
 *   was used, MACHINEBROKEN, ROBOTAWAKE; GATEON… once the generator runs,
 *   GALLERYON… once the main line is coupled). There's no cave left for them, so
 *   they go over the same one: which file is used follows what was done there
 *   (`StationLook`), and the set is made again when that changes. One nobody
 *   painted is made from the room's own picture: its lamps are lit
 *   (`lightPixels`), a plate is drawn open (`pictureFor`).
 * - There are more rooms than caves, so a cave stands for several of them. A
 *   set holds the pictures of the room you're in and of the rooms next to it
 *   (`StationLook.room`), whose caves are all different (stationLayout.ts).
 * - The west wing's slots are in hdStationWest.ts. Many of its rooms take
 *   another slot's picture, mirrored and in another tone, until they have
 *   their own (`like`).
 * - The outside views aren't painted over the sietch's pixel for pixel, so
 *   they're recoloured to the hour by height only (`band`).
 */
import { renderScene, renderView, type Scene, type SceneFiles } from "../engine/scene";
import { HOME_RECORD, SLOT, SLOT_DS } from "../engine/spareSlot";
import type { GameMemory } from "../engine/memory";
import { DEFAULT_STATION, ensureStation, ROOM, stationRoom, stationState } from "../engine/station";
import { CREWS, workersIn } from "../engine/stationCrews";
import { parseCrewPath } from "./hdCrew";
import { BLOOM_SECTION, F_BLOOM, isDeepRoom, raise, roomsNextTo, STATION_KIND, STATION_ROOM_SECTIONS } from "../engine/stationLayout";
import { keyOf } from "./files";
import { keyBackground, opaqueBox, parseCharPath } from "./hdChars";
import { memoryAt } from "./hdEvents";
import { westSlots, type WestSlot } from "./hdStationWest";
import { hdMime, hdRoomPath, hdViewPath, parseHdPath, REF_SKY } from "./hdOverlay";

/** A profile's picture; `band`: recoloured by height only (its shapes aren't the game's). */
export type StationFile = { path: string; blob: Blob; band?: boolean };

export type StationSlot =
  | "DOOR"
  | "STEP1"
  | "STEP2"
  | "STEP3"
  | "STEP4"
  | "GATE"
  | "QUARTERS"
  | "CISTERN"
  | "HANGAR"
  | "GALLERY"
  | "CONTROL"
  | "VAULT"
  | "GARDEN"
  | "SPROUTING"
  | "BLOOM"
  | "SHAFT"
  | "WORMHALL"
  | "MACHINE"
  | "GLASS"
  | "GLOBE"
  | "MOULDS"
  | "ROBOT"
  | "GATEOPEN"
  | "GATECLEAR"
  | "CORRIDORSAND"
  | "CROSSINGHELD"
  | "SHAFTGUNS"
  | "CONTROLON"
  | "VAULTSLEEP"
  | "GARDENTENDED"
  | "GALLERYOPEN"
  | "MACHINEBROKEN"
  | "ROBOTAWAKE"
  | "ROBOTGONE"
  | "GATEON"
  | "QUARTERSON"
  | "CISTERNON"
  | "HANGARON"
  | "GALLERYON"
  | "SHAFTON"
  | "WORMHALLON"
  | "GLASSON"
  | "GLOBEON"
  | "MOULDSON"
  | "SMOOTHWAY"
  | "SMOOTHWAYON"
  | WestSlot;
/** Older names of a slot's file. */
const OLD_NAMES: Record<string, StationSlot> = { NEAR: "STEP1", FAR: "STEP4" };

/** What the pictures depend on. */
export interface StationLook {
  /** the machine (station.ts stationState: 0 untouched, 1 used, 2 sealed, 3 broken) */
  machine: 0 | 1 | 2 | 3;
  /** the robot is awake, or out (on a job, or for good) */
  robot?: boolean | "away";
  /** the generator runs: light in the rooms upstairs */
  power?: boolean;
  /** the main line is coupled: light on the way down, and below */
  main?: boolean;
  /** the west line is on: light in the west wing */
  west?: boolean;
  /** the lamp room: Wen still sits there, was laid to rest, or the lamp burns */
  lamp?: "wen" | "rest" | "lit";
  /** the passage behind the wall is dug free; the crawler is out of the sand */
  dug?: boolean;
  crawler?: boolean;
  /** the garden has had its first water and isn't in flower yet */
  growing?: boolean;
  /** what people opened (engine/stationGates.ts): the hall and the corridor's stairs dug out, the near tower taken, the shaft's guns gone, the storm masts set, the garden's beds worked, the vault's mist drawn off */
  clear?: boolean;
  tower?: boolean;
  guns?: boolean;
  masts?: boolean;
  beds?: boolean;
  air?: boolean;
  /** the rooms of the wing that are in use again (engine/stationUse.ts U_*), and whether a troop of yours is there: its people stand in them */
  used?: number;
  people?: boolean;
  /** who has moved in for good (a bit for each crew: engine/stationCrews.ts): they're drawn into the rooms they look after */
  crews?: number;
  /** the room you're in (1: at the door or outside): its pictures and those of the rooms next to it are what's needed */
  room?: number;
}
export const NEW_LOOK: StationLook = { machine: 0 };
export const stationLook = (mem: GameMemory): Required<StationLook> => {
  const s = stationState(mem);
  return {
    machine: s?.machine ?? 0,
    robot: s?.robotAway ? "away" : !!s?.robotAwake,
    power: !!s?.power,
    main: !!s?.main,
    west: !!s?.west,
    lamp: s?.lamp ? "lit" : s && !s.wen ? "rest" : "wen",
    dug: !!s?.dug,
    crawler: !!s?.crawler,
    growing: !!s?.growing,
    clear: !!s?.hall,
    tower: !!s?.tower,
    guns: !!s?.guns,
    masts: !!s?.masts,
    beds: !!s?.beds,
    air: !!s?.air,
    used: s?.used ?? 0,
    people: !!s?.people,
    crews: s?.crews ?? 0,
    room: stationRoom(mem) ?? 1,
  };
};
/** Two looks are the same when this is. */
export const lookKey = (l: StationLook): string => [l.machine, l.robot ?? false, !!l.power, !!l.main, !!l.west, l.lamp ?? "wen", !!l.dug, !!l.crawler, !!l.growing, [l.clear, l.tower, l.guns, l.masts, l.beds, l.air].map((v) => (v ? 1 : 0)).join(""), l.used ?? 0, !!l.used && !!l.people, l.crews ?? 0, l.room ?? 1].join();

/**
 * When a room's later look is what you see. A few of them are how you find it,
 * until somebody has opened the way: `sanded`, `held`, `armed` (the main line
 * has woken the guns), `asleep`.
 */
export type StationWhen = { machine: 1 | 3 } | { robot: true | "away" } | { power: true } | { main: true } | { west: true } | { lamp: "rest" | "lit" } | { dug: true } | { crawler: true } | { growing: true } | { inUse: number } | { clear: true } | { sanded: true } | { held: true } | { armed: true } | { asleep: true } | { masts: true } | { tended: true };

/** A lamp: where it is, how far its light reaches (room pixels), how much brighter it makes what's next to it, its colour, and how big it is itself (0: only its light). */
export type Lamp = readonly [x: number, y: number, reach: number, power: number, colour: keyof typeof LIGHT, size: number];
/** Light put into a picture: all of it `ambient` times as bright, and the lamps. */
export interface StationLamps {
  ambient: number;
  lamps: readonly Lamp[];
}
/** One of the profile's Fremen (HD/CHAR), or somebody who lives there (`pic`: HD/CREW), drawn into a room: where their feet are and how tall they are, in room pixels. */
export interface StationPerson {
  pic?: string;
  look: number;
  x: number;
  feet: number;
  h: number;
  flip: boolean;
}
const LIGHT = { warm: [1.16, 0.96, 0.66], green: [0.5, 1.2, 0.62], cold: [0.74, 0.96, 1.26], pale: [1.02, 1, 0.94] } as const;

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
  /** another slot whose picture it takes until it has its own: mirrored, and in this tone */
  like?: { slot: StationSlot; flip: boolean; colour: number; light: number; tint: [number, number, number] };
  /** nothing in it that isn't in the picture it takes: painting it can wait */
  spare?: boolean;
  /** the look it's made from until it's painted, when there's a picture of that one (else the room's own) */
  base?: StationSlot;
  /** a later look that can't be made: the room stays as it was until it's painted */
  onlyPainted?: boolean;
  /** the same room, seen instead of that slot when the machine is in that state, once the robot is awake or out, or with the power or the main line on */
  later?: { of: StationSlot } & StationWhen;
  /** a room in use again: its lamps until it's painted, the people drawn into it while a troop is there (painted or not), and the look it's made from when the room's own picture won't do */
  lived?: { lamps: StationLamps; people: readonly StationPerson[]; from?: StationSlot };
  /** until it's painted: the lamps that are lit in that slot's picture */
  lamps?: StationLamps;
  /** by the time you see it the power is on: its picture is painted with it */
  powered?: boolean;
  /** until a later look is painted: how the room's own picture is changed for it (without: like a stand-in) */
  relit?: { colour: number; light: number; tint: [number, number, number] };
  /** a view from outside: how many steps south */
  step?: 1 | 2 | 3 | 4;
  /** what the room has got since its picture could first be painted: the prompt that puts it into that picture */
  added?: string;
  /** until it's painted: a round plate of that picture (x0, x1, y0, y1 in the room's 320×152) drawn open, its lid to the left (−1) or the right (1) */
  opens?: { plate: readonly [number, number, number, number]; lid: -1 | 1 };
}

const RUST: [number, number, number] = [1.08, 0.86, 0.66];
const DAMP: [number, number, number] = [0.86, 1, 0.98];
const DEAD: [number, number, number] = [1.05, 0.94, 0.78];
const COLD: [number, number, number] = [0.62, 0.86, 1.14];
const STAYS = "Everything else stays exactly where it is.";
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
    slot: "STEP1",
    name: "1 step back",
    room: 1,
    views: ["DS1"],
    section: null,
    step: 1,
    where: "1 step south of it, on foot",
    about: "the station from a hundred paces across the sand: its long rusted iron wall with great slanting buttresses runs from the right edge into the distance on the left, a squat round tower stands behind the wall near the middle, sand is drifted against the foot of it, and the tall dark doorway stands in the wall on the right",
    ways: "The dark doorway on the right is the way back in.",
  },
  {
    slot: "STEP2",
    name: "2 steps back",
    room: 1,
    views: ["DS2"],
    section: null,
    step: 2,
    where: "2 steps south of it, on foot",
    about: "the station from two hundred paces across the sand: the same long rusted iron wall with its slanting buttresses and the squat round tower behind it, now with sky above all of it and one low dune between it and the viewer, and the dark doorway small in the wall on the right",
    ways: "The dark doorway on the right is the way back in.",
  },
  {
    slot: "STEP3",
    name: "3 steps back",
    room: 1,
    views: ["DS3"],
    section: null,
    step: 3,
    where: "3 steps south of it, on foot",
    about: "the station from three hundred paces across the dunes: the whole length of the rusted iron wall, its buttresses and its round tower, a second tower far behind it in the haze, two or three rows of dunes between it and the viewer, and the dark doorway a small dark mark in the wall on the right",
    ways: "The dark doorway on the right is the way back in.",
  },
  {
    slot: "STEP4",
    name: "4 steps back",
    room: 1,
    views: ["DS4"],
    section: null,
    step: 4,
    where: "4 steps south of it, on foot",
    about: "the whole station far off across the dunes, small under the sky: its long rusted iron wall and buttresses half swallowed by the sand, the round tower, a second one far behind it in the haze, wide dunes in front, and the doorway no more than a dark dot in the wall on the right",
    ways: "The dark doorway on the right is the way back in.",
  },
  {
    slot: "GATE",
    name: "Gate hall",
    room: ROOM.gate,
    views: null,
    section: section(ROOM.gate),
    where: "the first room, up from the door",
    about: "a high entrance hall of leaning rusted iron ribs and riveted plates, long drifts of sand blown in over the floor, a whole wall plate fallen into the sand on the left, daylight falling in from behind the viewer, and low in the wall on the right one round plate of smooth dark metal without a trace of rust",
    ways: "A narrow dark doorway in the middle of the far wall; dark gaps between the ribs on the left and on the right.",
    standIn: { sal: "HARK", section: 0xa6, colour: 0.55, light: 0.95, tint: RUST },
  },
  {
    slot: "QUARTERS",
    name: "Quarters",
    room: ROOM.quarters,
    views: null,
    section: section(ROOM.quarters),
    where: "at the left end of the west corridor",
    about: "the botanists' old sleeping quarters: rows of stripped iron bunks, a logbook on the last one, and smugglers' wooden crates stacked to the ceiling",
    ways: "One open doorway, on the right.",
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.45, light: 0.85, tint: RUST },
  },
  {
    slot: "CISTERN",
    name: "Cistern",
    room: ROOM.cistern,
    views: null,
    section: section(ROOM.cistern),
    where: "down the stair from the hangar",
    about: "a dark lake under an iron ceiling on rusted pillars, black still water to the far wall, a wide iron platform along the whole foreground with an old hand-built pump at its far edge, three pipes leaving it: one along the wall, one up into the rock, and one straight down into the floor, choked with sand",
    ways: "One way out: in the middle of the far wall, over the water, a narrow iron stair climbs up into faint daylight, with a walkway along the pillars leading to it.",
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
    ways: "An open doorway on the left; an iron stairway up to a hatch on the right.",
    standIn: { sal: "HARK", section: 0xa7, colour: 0.5, light: 0.92, tint: RUST },
  },
  {
    slot: "GALLERY",
    name: "Long gallery",
    room: 6,
    views: null,
    section: section(6),
    where: "behind the steel door, once the generator runs",
    about: "a long narrow gallery of rusted iron ribs running away from the viewer and sinking into complete darkness, no lamps, sand drifted in over the first few steps, round plates of smooth dark metal without rust set along both walls",
    ways: "The dark end of the gallery in the middle; the nearest round plate on the right is a vault door.",
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.45, light: 0.9, tint: RUST },
  },
  {
    slot: "CONTROL",
    name: "Weather room",
    room: 7,
    views: null,
    section: section(7),
    where: "up the stairs on the right of the hangar",
    about: "the station's old weather room: banks of brass dials, needles and levers under thick dust, paper charts of storms on the walls, thin windows with the masts turning outside",
    ways: "An iron shutter in the wall on the right with warm light at its edge; the hatch back down is on the left.",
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
    standIn: { sal: "HARK", section: 0xa6, colour: 0.15, light: 0.85, tint: DAMP },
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
    slot: "SPROUTING",
    name: "Garden, beginning to grow",
    room: 9,
    views: null,
    section: section(9),
    where: "the same garden from the first watering on, until it's in flower",
    about:
      "the same buried greenhouse a few days after its first water in centuries: the soil in the beds is dark and wet now, with lines of pale green shoots in it no longer than a hand, thick in the nearest beds and thin further back, one creeper has found its way a little up an iron rib, and a few drops of water bead on the glass; the dead stalks still stand between them, half of the beds are still bare, and nothing is in flower yet",
    ways: STAYS,
    later: { of: "GARDEN", growing: true },
    relit: { colour: 1.35, light: 1.05, tint: [0.9, 1.08, 0.84] },
    standIn: { sal: "PALACE", section: 0xcf, colour: 0.52, light: 0.88, tint: [0.98, 1, 0.82] },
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
  {
    slot: "SHAFT",
    name: "Shaft",
    room: 10,
    views: null,
    section: section(10),
    where: "at the end of the gallery, past the hunter-seeker",
    about: "a vast round pit under a rusted iron dome: at its rim the iron stops, and below it the wall is smooth dark blue-grey metal without a seam or a grain of rust, with eight round openings in a ring; four steel cables as thick as an arm run tight down the middle into blue mist",
    ways: "A stairway with steps far too tall for a man curves down along the wall on the right.",
    standIn: { sal: "HARK", section: 0xa7, colour: 0.25, light: 0.75, tint: COLD },
  },
  {
    slot: "WORMHALL",
    name: "Worm hall",
    room: 11,
    views: null,
    section: section(11),
    where: "down the shaft's stairs",
    about: "a great dark hall where a giant dead sandworm hangs head down from steel cables through a round opening in the ceiling, its hide gone to stone and its mouth of crystal teeth open over a wide shallow basin stained blue; rusted winches on both sides, one torn off its bed, glass vessels with a little blue left in them, a rack with three long teeth",
    ways: "Three ways lead on: a narrow doorway in the far wall, right of the middle; at the left edge, behind the winch, a round opening in the dark metal at the height of the floor, as tall as a man and black inside; at the right edge, behind the broken winch, a tall slab of the wall dragged half open, with a black gap beside it just wide enough to squeeze through. The stairs back up are behind the viewer.",
    standIn: { sal: "HARK", section: 0xa6, colour: 0.2, light: 0.7, tint: COLD },
    added:
      "At the left edge, behind the winch, a round opening in the dark metal wall at the height of the floor, as tall as a man, with a plain smooth rim and only blackness inside. At the right edge, behind the broken winch, a tall slab of the wall that the winch has dragged half open, with a black gap beside it just wide enough for a man to squeeze through. Move or shrink the two winches a little if that's needed to see both",
  },
  {
    slot: "MACHINE",
    name: "Machine room",
    room: 12,
    views: null,
    section: section(12),
    where: "up from the worm hall, behind the slab: where the machine that thinks stands",
    about: "a bare round room of smooth dark metal without a seam or a grain of rust, cold and clean, with no lamps and yet a faint even blue-grey light, no iron and nothing the botanists brought, and standing alone in the middle a machine that thinks, older than anything men build now: tall, dark and still, without a face, screens, keys or lights, only a ring of round plates like the ones in the station's walls, all turned towards the viewer",
    ways: "The doorway back is behind the viewer: no other door.",
    standIn: { sal: "PALACE", section: 0x64, colour: 0.1, light: 1.15, tint: COLD },
  },
  {
    slot: "SMOOTHWAY",
    name: "Smooth passage",
    room: ROOM.smoothPassage,
    views: null,
    section: section(ROOM.smoothPassage),
    where: "left of the worm hall, through the round opening behind the winch: the way to the glass hall",
    about: "a low round passage of the same smooth dark metal seen from the side, so that it runs across the whole picture, curved like the inside of a throat, without a seam, a rib or a lamp, a thin bluish light coming from its left end; down the middle of its floor runs a shallow groove worn by feet, and in the grey dust that lies on it there's one line of old prints of bare feet, all of them going to the left",
    ways: "A round opening at the right edge leads back; a second round opening at the left edge leads on, with a faint cold shine behind it.",
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.08, light: 0.6, tint: COLD },
  },
  {
    slot: "GLASS",
    name: "Glass hall",
    room: 13,
    views: null,
    section: section(13),
    where: "left of the smooth passage",
    about: "a long hall of the same smooth dark metal running away from the viewer until it's lost in the dark, with rows of tall glass columns standing from floor to ceiling on both sides, each filled with a clear still liquid and lit faintly from inside, and in every column an empty harness of worn straps hanging in the shape of a standing man; every harness is empty; small marks are cut one above the other into the metal edge of the nearest column",
    ways: "A round opening in the wall at the right edge leads back; a second, smaller round opening, black inside, in the wall at the left edge leads on.",
    standIn: { sal: "PALACE", section: 0x3a, colour: 0.12, light: 0.8, tint: COLD },
  },
  {
    slot: "GLOBE",
    name: "The globe",
    room: 14,
    views: null,
    section: section(14),
    where: "left of the glass hall",
    about: "a vast dark round chamber of the same smooth metal with no floor but a narrow walkway along the near side, and in the middle of the dark, with nothing holding it, a globe of a planet as big as a house, lit from inside: blue seas, white clouds, green coasts and small ice caps, with hundreds of tiny lights along the shores, many of them gone out; its blue light falls on the walkway",
    ways: "The round opening in the wall at the right edge is the only way out.",
    standIn: { sal: "SIET", section: 0x7d, colour: 0.15, light: 0.55, tint: COLD },
  },
  {
    slot: "MOULDS",
    name: "Hall of moulds",
    room: 15,
    views: null,
    section: section(15),
    where: "right of the worm hall, through the gap behind the broken winch",
    about: "a long narrow hall of the same smooth dark metal with tall moulds standing upright side by side along both walls, each one split open down the middle like a seed pod and hollow inside, and every hollow the smooth shape of a standing man without a face; they shine as if they were new; the last one on the right stands wider open than the others, and the floor in front of it is worn",
    ways: "At the left edge a gap beside a slab dragged half open leads back; at the right edge a doorway the botanists cut and framed in rusted iron leads on, with yellow lamplight behind it.",
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.1, light: 0.75, tint: COLD },
  },
  {
    slot: "ROBOT",
    name: "Workshop",
    room: 16,
    views: null,
    section: section(16),
    where: "right of the hall of moulds: the robot, as you find it",
    about: "a small workshop the botanists set up in a chamber of the same smooth dark metal: rusted iron benches, hand tools laid out by size and rusted fast, yellow work lamps on stands, paper drawings pinned to a board, and against the far wall in the middle, sitting on the floor with its legs stretched out and its head on its chest, the lifeless robot they were working on: the shape of a man but a head taller, of the same clean dark metal as the walls, one arm gone at the shoulder, its chest open and empty, and an empty round socket where its one eye was",
    ways: "The doorway framed in rusted iron at the left edge is the only way out.",
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.3, light: 0.75, tint: DAMP },
  },
  {
    slot: "GATEOPEN",
    name: "Gate hall, the plate open",
    room: ROOM.gate,
    views: null,
    section: section(ROOM.gate),
    where: "the gate hall once the machine has been asked for something",
    about: "the same hall, with one change: the round plate low on the right stands open like a hatch, and there's only blackness behind it",
    ways: STAYS,
    later: { of: "GATE", machine: 1 },
    base: "GATECLEAR",
    powered: true,
    opens: { plate: [270, 289, 66, 104], lid: -1 },
  },
  {
    slot: "GALLERYOPEN",
    name: "Long gallery, a plate open",
    room: 6,
    views: null,
    section: section(6),
    where: "the gallery once the machine has been asked for something",
    about: "the same gallery, with one change: the third round plate along the left wall stands open like a hatch, and there's only blackness behind it",
    ways: STAYS,
    later: { of: "GALLERY", machine: 1 },
    opens: { plate: [107, 115, 74, 98], lid: 1 },
  },
  {
    slot: "MACHINEBROKEN",
    name: "Machine room, broken",
    room: 12,
    views: null,
    section: section(12),
    where: "the machine room after the atomic",
    about: "the same room with the machine broken: a dark collapsed heap in the middle, its round plates split and blind, rust spreading over everything that was clean, the light gone except for a little that falls in from the doorway",
    ways: "The room and the camera stay exactly where they are.",
    standIn: { sal: "PALACE", section: 0x64, colour: 0.3, light: 0.55, tint: RUST },
    later: { of: "MACHINE", machine: 3 },
  },
  {
    slot: "ROBOTAWAKE",
    name: "Workshop, the robot awake",
    room: 16,
    views: null,
    section: section(16),
    where: "the workshop once the robot has its three parts",
    about: "the same workshop, with one change: the robot is awake. It no longer sits against the wall: it stands by the bench in the middle, stooping a little under the lamps, and looks at the viewer with one small steady amber light for an eye; a harvester's power cell glows dull orange in its open chest, and its missing arm is now the long jointed strut of an ornithopter's wing, the colour of sand",
    ways: STAYS,
    relit: { colour: 1, light: 1.12, tint: [1.04, 1, 0.95] },
    later: { of: "ROBOT", robot: true },
  },
  {
    slot: "ROBOTGONE",
    name: "Workshop, the robot out",
    room: ROOM.robot,
    views: null,
    section: section(ROOM.robot),
    where: "the workshop while the robot is out on a job, or once it's gone",
    about: "the same workshop without the robot: against the far wall where it sat there's only a clean patch in the dust in the shape of a sitting man, larger than a man, and big footprints lead from it across the floor to the doorway; the hand tools lie on the bench in a perfect row, in order of size",
    ways: STAYS,
    later: { of: "ROBOT", robot: "away" },
  },
  // as you find it, and once people have been at work (engine/stationGates.ts)
  {
    slot: "CORRIDORSAND",
    name: "West corridor, full of sand",
    room: ROOM.corridor,
    views: null,
    section: section(ROOM.corridor),
    where: "the corridor as you find it, until a troop has dug the hall out",
    about: "the same corridor choked with sand: the desert has come down the stair in the far wall and filled its doorway almost to the top, and spreads out from it in a long smooth fan over the floor and along the foot of the wall, half way up the iron ribs; a narrow path stays free along the front of the picture, from the left edge to the right edge",
    ways: STAYS,
    later: { of: "CORRIDOR", sanded: true },
    onlyPainted: true,
  },
  {
    slot: "CROSSINGHELD",
    name: "Crossing, the way to the tower held",
    room: ROOM.crossing,
    views: null,
    section: section(ROOM.crossing),
    where: "the crossing until your fighters have taken the near tower",
    about: "the same crossing with the opening on the left edge blocked by a barricade as high as a man's chest: iron lockers on their sides, dented black metal crates, sandbags and a bent steel door, with one narrow slot in the middle, the muzzle of a gun in it, and a small hard blue-white field lamp behind it that throws its light across the floor; a few scorch marks on the wall opposite",
    ways: STAYS,
    later: { of: "CROSSING", held: true },
    onlyPainted: true,
  },
  {
    slot: "SHAFTGUNS",
    name: "Shaft, the guns awake",
    room: ROOM.shaft,
    views: null,
    section: section(ROOM.shaft),
    where: "the shaft with the main line on, until your fighters have silenced the guns",
    about: "the same shaft with its lamps lit and two old automatic guns awake on the rim, one on each side of the top of the stairs: squat drums of dark brass and iron on three short legs, each with one long thin barrel and a small red glowing eye, both pointing down into the pit and along the stairs, never at the viewer",
    ways: STAYS,
    later: { of: "SHAFT", armed: true },
    base: "SHAFTON",
    onlyPainted: true,
  },
  {
    slot: "CONTROLON",
    name: "Weather room, working",
    room: ROOM.weather,
    views: null,
    section: section(ROOM.weather),
    where: "the weather room once the storm masts are set, until the machine is broken",
    about: "the same weather room with its instruments working again: the round dials glow from inside with soft amber light, their needles at different angles, small green and amber lamps burn along the switches, the dust is wiped off; in the windows the sky is clear, with a row of slim iron masts outside, and one small green lamp burns over the closed shutter on the right",
    ways: STAYS,
    later: { of: "CONTROL", masts: true },
    onlyPainted: true,
  },
  {
    slot: "VAULTSLEEP",
    name: "Seed vault, the mist in it",
    room: ROOM.vault,
    views: null,
    section: section(ROOM.vault),
    where: "the vault until people who know plants have drawn the mist off",
    about: "the same vault with a heavy pale blue-green mist lying on the floor from wall to wall, knee-high and flat on top like water, flowing over the rim of the plinth and hanging in threads from the drawers, with frost on the cables and the drawers' rims; the three crates stand up out of it",
    ways: STAYS,
    later: { of: "VAULT", asleep: true },
    onlyPainted: true,
  },
  {
    slot: "GARDENTENDED",
    name: "Garden, the beds worked",
    room: ROOM.garden,
    views: null,
    section: section(ROOM.garden),
    where: "the garden once people who know plants have worked its beds, until its first water",
    about: "the same garden with every dead root and stump gone from the beds and the sand carried off the floor and the terraces: dark dry soil in clean raked furrows, small wooden stakes with strings along the rows, the basin swept clean, and the one green shoot at the lower right still there with a ring of small stones round it; nothing else grows yet",
    ways: STAYS,
    later: { of: "GARDEN", tended: true },
    onlyPainted: true,
  },
  // with the generator running
  {
    slot: "GATEON",
    name: "Gate hall, the power on",
    room: ROOM.gate,
    views: null,
    section: section(ROOM.gate),
    where: "the gate hall once the generator runs",
    about: "the same hall with the station's power on again: a small green lamp glows over the open doorway in the middle of the far wall, dim yellow work lamps in wire cages burn high on the iron ribs, a few of them dead, and their light lies in warm pools on the bare iron floor and catches the rust: by then the sand has been dug out, so there's none left on the floor",
    ways: STAYS,
    later: { of: "GATE", power: true },
    base: "GATECLEAR",
    lamps: {
      ambient: 1.12,
      lamps: [
        [165, 59, 24, 2.4, "green", 1.5],
        [82, 24, 44, 1.1, "warm", 1.7],
        [240, 24, 44, 1.1, "warm", 1.7],
        [111, 42, 30, 1.6, "warm", 1.2],
        [214, 42, 30, 1.6, "warm", 1.2],
        [134, 54, 20, 2, "warm", 0.8],
        [196, 54, 20, 2, "warm", 0.8],
      ],
    },
  },
  {
    slot: "GATECLEAR",
    name: "Gate hall, dug out",
    room: ROOM.gate,
    views: null,
    section: section(ROOM.gate),
    where: "the gate hall once a troop has dug it out, until the generator runs",
    about: "the same hall after a troop has dug all the sand out of it: a floor of big riveted iron deck plates, dark and worn smooth down the middle, running away to the narrow doorway in the far wall; the bases of the ribs stand free on it, with paler metal up to knee height where the sand had covered them; the dark gaps between the ribs on the left and on the right are open down to the floor; the fallen wall plate lies on the bare floor where it lay, and beside it a few wooden shovels lean on the rib with a stack of empty baskets",
    ways: STAYS,
    later: { of: "GATE", clear: true },
    onlyPainted: true,
  },
  {
    slot: "QUARTERSON",
    name: "Quarters, the power on",
    room: ROOM.quarters,
    views: null,
    section: section(ROOM.quarters),
    where: "the quarters once the generator runs",
    about: "the same sleeping quarters with the station's power on again: caged yellow lamps burn over the bunks, one of them flickering, and in their light a dark slate has come out of the shadow on the back wall, rubbed and smeared with pale worn marks nobody could read",
    ways: STAYS,
    later: { of: "QUARTERS", power: true },
    lamps: {
      ambient: 1.18,
      lamps: [
        [58, 26, 54, 1, "warm", 1.6],
        [160, 20, 54, 1, "warm", 1.6],
        [262, 26, 54, 1, "warm", 1.6],
      ],
    },
  },
  {
    slot: "CISTERNON",
    name: "Cistern, the power on",
    room: ROOM.cistern,
    views: null,
    section: section(ROOM.cistern),
    where: "the cistern once the generator runs",
    about: "the same lake under the iron ceiling with the station's power on again: a few yellow lamps burn on the pillars, every one of them doubled in the black water, the needles on the old pump stand up, and thin rings run out over the water from its platform",
    ways: STAYS,
    later: { of: "CISTERN", power: true },
    lamps: {
      ambient: 1.15,
      lamps: [
        [56, 44, 40, 1.3, "warm", 1.4],
        [124, 50, 30, 1.5, "warm", 1],
        [202, 50, 30, 1.5, "warm", 1],
        [268, 44, 40, 1.3, "warm", 1.4],
        [56, 104, 26, 0.9, "warm", 0],
        [268, 104, 26, 0.9, "warm", 0],
      ],
    },
  },
  {
    slot: "HANGARON",
    name: "Hangar, the power on",
    room: ROOM.hangar,
    views: null,
    section: section(ROOM.hangar),
    where: "the hangar once the generator runs",
    about: "the same hangar with the station's power on again: the generator runs with a red glow in its grille, yellow lamps burn along the walls, and along the back wall their light shows a tall iron press for forging machine parts, whole, its jaws open; the hatch at the top of the stairs on the right stands open with light behind it",
    ways: STAYS,
    later: { of: "HANGAR", power: true },
    lamps: {
      ambient: 1.1,
      lamps: [
        [38, 46, 40, 1.2, "warm", 1.4],
        [102, 42, 34, 1.3, "warm", 1.2],
        [218, 42, 34, 1.3, "warm", 1.2],
        [282, 46, 40, 1.2, "warm", 1.4],
      ],
    },
  },
  // with the main line coupled: the way down, and below
  {
    slot: "GALLERYON",
    name: "Long gallery, lit",
    room: ROOM.gallery,
    views: null,
    section: section(ROOM.gallery),
    where: "the gallery once the main line is coupled",
    about: "the same gallery with its lamps lit: one yellow lamp in a wire cage under the roof at every iron rib, rib after rib, smaller and smaller, so that for the first time you see how far it runs and how far down it goes, and the round plates along both walls shine",
    ways: STAYS,
    later: { of: "GALLERY", main: true },
    lamps: {
      ambient: 1.12,
      lamps: [
        [160, 15, 62, 1.2, "warm", 2.2],
        [160, 31, 44, 2, "warm", 1.7],
        [160, 43, 32, 2.8, "warm", 1.3],
        [160, 53, 24, 3.6, "warm", 1],
        [160, 61, 18, 4.4, "warm", 0.8],
        [160, 67, 13, 5, "warm", 0.6],
        [160, 72, 9, 6, "warm", 0.45],
      ],
    },
  },
  {
    slot: "SHAFTON",
    name: "Shaft, lit",
    room: ROOM.shaft,
    views: null,
    section: section(ROOM.shaft),
    where: "the shaft once the main line is coupled",
    about: "the same pit with a ring of yellow lamps lit round its rim, one at the foot of every iron rib, their light running down the first of the smooth dark wall; far below, where the four cables end in the blue mist, there's the pale shape of something very big hanging on them",
    ways: STAYS,
    later: { of: "SHAFT", main: true },
    lamps: {
      ambient: 1.1,
      lamps: [
        [21, 59, 30, 1.4, "warm", 1.5],
        [62, 55, 26, 1.5, "warm", 1.3],
        [96, 52, 22, 1.7, "warm", 1.1],
        [126, 51, 18, 1.9, "warm", 0.9],
        [193, 51, 18, 1.9, "warm", 0.9],
        [224, 52, 22, 1.7, "warm", 1.1],
        [262, 55, 26, 1.5, "warm", 1.3],
        [302, 59, 30, 1.4, "warm", 1.5],
        [160, 112, 26, 0.9, "pale", 0],
      ],
    },
  },
  {
    slot: "WORMHALLON",
    name: "Worm hall, lit",
    room: ROOM.wormHall,
    views: null,
    section: section(ROOM.wormHall),
    where: "the worm hall once the main line is coupled",
    about: "the same hall under two white floodlights on the iron rails, one on each side, both turned on the worm: every ring of its hide stands out, its teeth shine like glass, and its shadow lies long across the far wall",
    ways: STAYS,
    later: { of: "WORMHALL", main: true },
    lamps: {
      ambient: 1.12,
      lamps: [
        [82, 16, 26, 1.2, "pale", 2.2],
        [236, 26, 26, 1.2, "pale", 2.2],
        [152, 56, 58, 1.1, "pale", 0],
        [152, 106, 56, 0.8, "cold", 0],
      ],
    },
  },
  {
    slot: "SMOOTHWAYON",
    name: "Smooth passage, lit",
    room: ROOM.smoothPassage,
    views: null,
    section: section(ROOM.smoothPassage),
    where: "the smooth passage once the main line is coupled",
    about: "the same passage with a thin unbroken line of cold blue light along each side of the groove in its floor, running to the left and into the opening there",
    ways: STAYS,
    later: { of: "SMOOTHWAY", main: true },
    lamps: {
      ambient: 1.12,
      lamps: [
        [30, 112, 40, 1.6, "cold", 0],
        [90, 116, 40, 1.3, "cold", 0],
        [160, 118, 40, 1.1, "cold", 0],
        [230, 118, 40, 0.9, "cold", 0],
      ],
    },
  },
  {
    slot: "GLASSON",
    name: "Glass hall, lit",
    room: ROOM.glass,
    views: null,
    section: section(ROOM.glass),
    where: "the glass hall once the main line is coupled",
    about: "the same hall, the light inside the glass columns grown strong and even, so that they stand in two bright rows all the way to the far end, where one last column across the hall is dark",
    ways: STAYS,
    later: { of: "GLASS", main: true },
    lamps: {
      ambient: 1.12,
      lamps: [
        [44, 70, 34, 1.7, "cold", 0],
        [92, 70, 26, 1.8, "cold", 0],
        [126, 70, 18, 2, "cold", 0],
        [194, 70, 18, 2, "cold", 0],
        [228, 70, 26, 1.8, "cold", 0],
        [276, 70, 34, 1.7, "cold", 0],
      ],
    },
  },
  {
    slot: "GLOBEON",
    name: "Globe, lit",
    room: ROOM.globe,
    views: null,
    section: section(ROOM.globe),
    where: "the globe once the main line is coupled",
    about: "the same chamber and the same globe, which has turned a little and shines brighter: the lights along its shores have come on again, thousands of them, whole coasts drawn in light, except for one dark patch in the middle of the largest land; its blue light reaches the chamber's far wall",
    ways: STAYS,
    later: { of: "GLOBE", main: true },
    lamps: { ambient: 1.15, lamps: [[160, 66, 78, 1, "cold", 0]] },
  },
  {
    slot: "MOULDSON",
    name: "Hall of moulds, lit",
    room: ROOM.moulds,
    views: null,
    section: section(ROOM.moulds),
    where: "the hall of moulds once the main line is coupled",
    about: "the same hall with a thin line of cold light running round the edge of every open mould, as if they were being kept ready; only round the last one on the right, the one that stands wider open, the line of light is a warm yellow",
    ways: STAYS,
    later: { of: "MOULDS", main: true },
    lamps: {
      ambient: 1.12,
      lamps: [
        [40, 68, 34, 1.4, "cold", 0],
        [92, 68, 26, 1.6, "cold", 0],
        [130, 68, 18, 1.8, "cold", 0],
        [190, 68, 18, 1.8, "cold", 0],
        [232, 68, 26, 1.6, "cold", 0],
        [282, 68, 34, 1.5, "warm", 0],
      ],
    },
  },
  ...westSlots(section),
];
/** The room is in the shaft or below it. */
const isDeep = (s: StationSlotInfo) => isDeepRoom(s.room);
/** A later look's time has come. */
const isNow = ({ later }: StationSlotInfo, look: StationLook): boolean => {
  if (!later) return false;
  if ("machine" in later) return later.machine === look.machine;
  if ("robot" in later) return (look.robot ?? false) === later.robot;
  if ("lamp" in later) return (look.lamp ?? "wen") === later.lamp;
  if ("inUse" in later) return ((look.used ?? 0) & later.inUse) !== 0;
  if ("sanded" in later) return !look.clear;
  if ("held" in later) return !look.tower;
  if ("armed" in later) return !!look.main && !look.guns;
  if ("asleep" in later) return !look.air;
  // (what leaned on the storms was the machine: with it broken the dials are dead again)
  if ("masts" in later) return !!look.masts && look.machine !== 3;
  if ("tended" in later) return !!look.beds;
  return Object.keys(later).every((k) => k === "of" || !!look[k as "power" | "main" | "west" | "dug" | "crawler" | "growing" | "clear"]);
};
/** The look a card or a test needs to see that slot. */
export const lookFor = (s: StationSlotInfo): StationLook => {
  // (everything open, but for the hall itself as you find it)
  const look: StationLook = { machine: 0, room: s.room, clear: s.slot !== "GATE", tower: true, guns: true, air: true };
  if (!s.later) return look;
  const { of: _of, ...when } = s.later;
  if ("sanded" in when) return { ...look, clear: false };
  if ("clear" in when) return look;
  if ("held" in when) return { ...look, power: true, tower: false };
  if ("armed" in when) return { ...look, power: true, main: true, guns: false };
  if ("asleep" in when) return { ...look, power: true, air: false };
  if ("masts" in when) return { ...look, power: true, masts: true };
  if ("tended" in when) return { ...look, power: true, masts: true, beds: true };
  if ("inUse" in when) return { ...look, power: true, west: true, crawler: s.room === ROOM.crawler, used: when.inUse, people: true };
  return { ...look, ...("robot" in when || "west" in when || "dug" in when || "crawler" in when ? {} : { power: true }), ...("lamp" in when ? { west: true } : {}), ...when };
};

/** A room with everybody who can live there at work in it (the Rooms tab's cards of them): lit, and in use. */
export const crewLook = (room: number): StationLook => ({
  machine: 0,
  room,
  power: true,
  main: true,
  west: true,
  crawler: true,
  clear: true,
  tower: true,
  guns: true,
  masts: true,
  beds: true,
  air: true,
  used: 0xff,
  crews: CREWS.filter((c) => c.room === room).reduce((n, c) => n | c.bit, 0),
});

/** The rooms and views as you first see them, without the looks they take later. */
export const STATION_MAIN: StationSlotInfo[] = STATION_SLOTS.filter((s) => !s.later);
export const stationSlot = (slot: string): StationSlotInfo | null => STATION_SLOTS.find((s) => s.slot === slot) ?? null;

const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
const lightTag = (sky: number) => `@${sky.toString(16).toUpperCase().padStart(2, "0")}`;

/** `HD/STATION/GATE.PNG`, `HD/STATION/DOOR@09.PNG` */
export const stationPicturePath = (slot: StationSlot, ext = "PNG") => `HD/STATION/${slot}${stationSlot(slot)!.views ? lightTag(REF_SKY) : ""}.${extOf(ext)}`;
/** A profile's file of the station: which picture, the light it's painted for (outside), or a room's character spots. */
export function parseStationPath(path: string): { slot: StationSlot; sky: number | null; spots: boolean } | null {
  const m = /^HD\/STATION\/([A-Z0-9]+)(?:@([0-9A-F]{1,2}))?\.(PNG|JPE?G|WEBP|JSON)$/.exec(keyOf(path).replace(/^\/+/, ""));
  const s = m && stationSlot(OLD_NAMES[m[1]] ?? m[1]);
  if (!m || !s) return null;
  const spots = m[3] === "JSON";
  if (m[2] !== undefined && (!s.views || spots)) return null;
  return { slot: s.slot, sky: s.views && !spots ? (m[2] === undefined ? REF_SKY : parseInt(m[2], 16)) : null, spots };
}

/** The profile's own picture of a slot (null: none); one under the slot's name before one under its older name. */
export function stationPicture<F extends { path: string }>(files: readonly F[], slot: StationSlot): F | null {
  const all = files.filter((f) => {
    const p = parseStationPath(f.path);
    return p?.slot === slot && !p.spots;
  });
  return all.find((f) => keyOf(f.path).includes(`/${slot}`)) ?? all[0] ?? null;
}

/** How tall the doorway is in the pictures from 0 (at the door) to 4 steps, of the room's 152 rows; its middle stays at (243, 66). */
const DOORWAY = [105, 44, 25, 19, 14];
const DOORWAY_AT = [243, 66] as const;
/**
 * A step nobody painted: the closest painted one further out, `zoom` times
 * closer (its doorway as big as it is from here), else one closer in as it is.
 */
export function stepSource<F extends { path: string }>(files: readonly F[], step: number): { file: F; step: number; zoom: number } | null {
  const of = (n: number) => (n >= 1 && n <= 4 ? stationPicture(files, `STEP${n}` as StationSlot) : null);
  for (let n = step; n <= 4; n++) {
    const file = of(n);
    if (file) return { file, step: n, zoom: DOORWAY[step] / DOORWAY[n] };
  }
  for (let n = step - 1; n >= 1; n--) {
    const file = of(n);
    if (file) return { file, step: n, zoom: 1 };
  }
  return null;
}
/** The part of a w×h picture that `zoom` times closer fills it, the doorway where it was. */
export const zoomRect = (w: number, h: number, zoom: number) => {
  const [cw, ch] = [w / zoom, h / zoom];
  return { x: (DOORWAY_AT[0] / 320) * (w - cw), y: (DOORWAY_AT[1] / 152) * (h - ch), w: cw, h: ch };
};

/** What's done to a picture to make a slot's out of it, in this order. */
export interface Making {
  /** another room, or another time: its colours drained, darkened and tinted */
  age?: NonNullable<StationSlotInfo["relit"]>;
  /** made from a room of the station itself: as sharp as that one */
  sharp?: boolean;
  /** its lamps lit */
  lamps?: StationLamps;
  /** a round plate drawn open */
  opens?: NonNullable<StationSlotInfo["opens"]>;
  /** …and all of it mirrored */
  flip?: boolean;
  /** people drawn over it, last */
  people?: readonly (StationPerson & { path: string; bytes: number; blob: Blob })[];
}
type Tone = NonNullable<StationSlotInfo["relit"]>;
const both = (a: Tone | undefined, b: Tone): Tone => (a ? { colour: a.colour * b.colour, light: a.light * b.light, tint: [0, 1, 2].map((i) => a.tint[i] * b.tint[i]) as Tone["tint"] } : b);
const PLAIN = (t: Tone) => t.colour === 1 && t.light === 1 && t.tint.every((v) => v === 1);

/**
 * The picture a room's slot shows, and what's done to it (null: it's the
 * profile's own, as it is): a later look nobody painted is made from the
 * picture of the same room before (its lamps lit, a plate drawn open, a broken
 * machine out of the whole one), a room nobody painted from the station's room
 * it's like, or from the profile's room of its shape. Null: there's nothing to
 * make it from.
 */
export function pictureFor<F extends { path: string }>(files: readonly F[], slot: StationSlot, look: StationLook = NEW_LOOK): { file: F; how: Making | null } | null {
  const pic = roomPicture(files, slot, look);
  const s = stationSlot(slot)!;
  if (!pic || !look.crews || s.views) return pic;
  // whoever lives there, in front of the picture whatever it looks like by now (a troop's people make room for them)
  const live = peopleIn(files, workersIn(s.room, look.crews).map((w) => ({ pic: w.pic, look: w.look, x: w.x, feet: w.feet, h: w.h, flip: !!w.flip })));
  if (!live.length) return pic;
  const others = (pic.how?.people ?? []).filter((o) => !live.some((w) => Math.abs(w.x - o.x) < PERSONAL_SPACE));
  return { file: pic.file, how: { ...pic.how, people: [...others, ...live] } };
}
function roomPicture<F extends { path: string }>(files: readonly F[], slot: StationSlot, look: StationLook): { file: F; how: Making | null } | null {
  const s = stationSlot(slot)!;
  const roomOf = (o: StationSlotInfo): { file: F; how: Making } | null => {
    if (!o.standIn) return null;
    const id = parseHdPath(hdRoomPath(o.standIn.sal, o.standIn.section))!.id;
    const file = files.find((f) => parseHdPath(f.path)?.id === id);
    return file ? { file, how: { age: o.standIn } } : null;
  };
  /** the picture of the slot it's like, turned round: `lit` with its lamps on */
  const likeOf = (o: StationSlotInfo, lit: boolean): { file: F; how: Making } | null => {
    if (!o.like) return null;
    const of = stationSlot(o.like.slot)!;
    const on = lit ? STATION_SLOTS.find((x) => x.lamps && x.later!.of === of.slot && "west" in x.later!) : null;
    const from = pictureFor(files, (on ?? of).slot);
    if (!from) return null;
    const age = PLAIN(o.like) ? from.how?.age : both(from.how?.age, o.like);
    return { file: from.file, how: { ...from.how, age, sharp: from.how?.age ? from.how.sharp : true, flip: !!from.how?.flip !== o.like.flip } };
  };
  const own = stationPicture(files, slot);
  const asIs = own && { file: own, how: null };
  if (s.lived) {
    // in use again: painted, or the room as it was with its light on, warmer; and the people who are there
    const { lamps, people, from } = s.lived;
    const base = from ?? s.later!.of;
    const lit = from ? null : stationPicture(files, `${base}ON` as StationSlot);
    const was = lit ?? stationPicture(files, base);
    const room = !own && !was ? roomOf(s) : null;
    const pic = asIs ?? (was ? { file: was, how: { age: s.relit, sharp: true, ...(lit ? {} : { lamps }) } } : room && { file: room.file, how: { ...room.how, lamps } });
    // (the ones who live there eat in the mess hall too)
    const there = pic && (look.people || (look.crews && s.room === ROOM.mess)) ? peopleIn(files, people) : [];
    return pic && (there.length ? { file: pic.file, how: { ...pic.how, people: there } } : pic);
  }
  if (!s.later) return asIs ?? likeOf(s, false) ?? roomOf(s);
  const base = stationSlot(s.later.of)!;
  const before = (s.base && stationPicture(files, s.base)) ?? stationPicture(files, base.slot);
  if (s.onlyPainted) return asIs;
  if (s.lamps) {
    if (asIs) return asIs;
    // (a room that takes another's picture takes it with the light on)
    const like = before ? null : likeOf(base, true);
    if (like) return like.how.lamps || stationPicture(files, `${base.like!.slot}ON` as StationSlot) ? like : { ...like, how: { ...like.how, lamps: s.lamps } };
    const from = before ? { file: before, how: {} } : roomOf(base);
    return from && { file: from.file, how: { ...from.how, lamps: s.lamps } };
  }
  // (the room's own picture has the robot in it)
  if (isEmptied(s)) return asIs ?? roomOf(base);
  if (s.opens) {
    // the same room with its light on, when it is
    const lit = STATION_SLOTS.find((o) => o.lamps && o.later!.of === base.slot && (s.powered || isNow(o, look)));
    const litPicture = lit && stationPicture(files, lit.slot);
    if (asIs && (!lit || s.powered)) return asIs;
    if (litPicture) return { file: litPicture, how: { opens: s.opens } };
    if (own) return { file: own, how: { lamps: lit!.lamps } };
    return before && { file: before, how: { lamps: lit?.lamps, opens: s.opens } };
  }
  if (asIs || before) return asIs ?? { file: before!, how: { age: s.relit ?? s.standIn } };
  // (the garden in flower, with most of its colour gone again)
  const flower = "growing" in s.later ? stationPicture(files, "BLOOM") : null;
  return flower ? { file: flower, how: { age: FADED, sharp: true } } : roomOf(s);
}
/** How close (room pixels) somebody else can stand to one who lives there. */
const PERSONAL_SPACE = 30;
const FADED: Tone = { colour: 0.5, light: 0.86, tint: [1, 0.98, 0.84] };

/** The profile's pictures of the people who are in a room (none of the look asked for: the other Fremen's; none at all: nobody). */
function peopleIn(files: readonly { path: string }[], people: readonly StationPerson[]): NonNullable<Making["people"]> {
  type Found = { path: string; blob?: Blob } | undefined;
  const of = (look: number) => files.find((f) => parseCharPath(keyOf(f.path)) === look) as Found;
  return people.flatMap((p) => {
    const own = p.pic ? (files.find((f) => parseCrewPath(f.path) === p.pic) as Found) : undefined;
    const f = own ?? (p.look < 0 ? undefined : of(p.look) ?? of(0x0e) ?? of(0x0f));
    return f?.blob ? [{ ...p, path: f.path, bytes: f.blob.size, blob: f.blob }] : [];
  });
}

/** The picture a slot nobody painted is made from (null: it's painted, or there's none). From outside: the picture from another step. */
export function standInSource<F extends { path: string }>(files: readonly F[], slot: StationSlot, look: StationLook = NEW_LOOK): F | null {
  const info = stationSlot(slot);
  if (info?.step) return stepSource(files, info.step)?.file ?? null;
  const p = info && pictureFor(files, slot, look);
  return p?.how ? p.file : null;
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

const LAMP_GRID = [81, 39] as const; // a node every 4 room pixels
/** Light a picture's lamps in place: what's near them gets brighter in their colour, and they shine themselves. */
export function lightPixels(px: Uint8ClampedArray, w: number, h: number, l: StationLamps): void {
  const [gw, gh] = LAMP_GRID;
  const gain = new Float32Array(gw * gh * 3);
  for (let y = 0; y < gh; y++)
    for (let x = 0; x < gw; x++) {
      const o = (y * gw + x) * 3;
      for (let c = 0; c < 3; c++) gain[o + c] = l.ambient;
      for (const [lx, ly, reach, power, colour] of l.lamps) {
        const d2 = ((x * 4 - lx) ** 2 + (y * 4 - ly) ** 2) / (reach * reach);
        if (d2 > 9) continue;
        const k = power * Math.exp(-1.6 * d2);
        for (let c = 0; c < 3; c++) gain[o + c] += k * LIGHT[colour][c];
      }
    }
  const [sx, sy] = [320 / w, 152 / h];
  // (bright things don't burn out: from 190 on they get less and less)
  const soft = (v: number) => (v <= 190 ? v : 255 - 65 * Math.exp((190 - v) / 65));
  for (let y = 0; y < h; y++) {
    const gy = Math.min(gh - 1.001, ((y + 0.5) * sy) / 4);
    const y0 = gy | 0;
    const fy = gy - y0;
    for (let x = 0; x < w; x++) {
      const gx = Math.min(gw - 1.001, ((x + 0.5) * sx) / 4);
      const x0 = gx | 0;
      const fx = gx - x0;
      const o = (y0 * gw + x0) * 3;
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const top = gain[o + c] * (1 - fx) + gain[o + 3 + c] * fx;
        const low = gain[o + gw * 3 + c] * (1 - fx) + gain[o + gw * 3 + 3 + c] * fx;
        px[i + c] = soft(px[i + c] * (top * (1 - fy) + low * fy));
      }
    }
  }
  for (const [lx, ly, , , colour, size] of l.lamps) {
    if (!size) continue;
    const far = size * 7;
    for (let y = Math.max(0, Math.floor((ly - far) / sy)); y < Math.min(h, (ly + far) / sy); y++)
      for (let x = Math.max(0, Math.floor((lx - far) / sx)); x < Math.min(w, (lx + far) / sx); x++) {
        const d = Math.hypot((x + 0.5) * sx - lx, (y + 0.5) * sy - ly) / size;
        const shine = d < 0.8 ? 1 : Math.exp(-(d - 0.8) * 1.5) * 0.85;
        const halo = 0.22 * Math.max(0, 1 - d / 7) ** 2;
        const i = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const glow = Math.min(255, 235 * LIGHT[colour][c] + (d < 0.8 ? 40 : 0));
          px[i + c] = px[i + c] + (glow - px[i + c]) * Math.min(1, shine + halo);
        }
      }
  }
}

/** Draw a round plate of a picture open: black behind it, its lid swung out into the room (browser only). */
function openPlate(cx: CanvasRenderingContext2D, w: number, h: number, o: NonNullable<StationSlotInfo["opens"]>): void {
  const [x0, x1, y0, y1] = o.plate;
  const sx = w / 320;
  const sy = h / 152;
  const rx = ((x1 - x0 + 1) / 2) * sx;
  const ry = ((y1 - y0 + 1) / 2) * sy;
  const x = x0 * sx + rx;
  const y = y0 * sy + ry;
  // the plate as it is now, to swing it out
  const lid = document.createElement("canvas");
  lid.width = Math.ceil(rx * 2);
  lid.height = Math.ceil(ry * 2);
  const lx = lid.getContext("2d")!;
  lx.beginPath();
  lx.ellipse(rx, ry, rx, ry, 0, 0, Math.PI * 2);
  lx.clip();
  lx.drawImage(cx.canvas, x - rx, y - ry, rx * 2, ry * 2, 0, 0, rx * 2, ry * 2);
  const oval = (dx: number, k: number, fill: string | CanvasGradient) => {
    cx.beginPath();
    cx.ellipse(x + dx, y, rx * k, ry * k, 0, 0, Math.PI * 2);
    cx.fillStyle = fill;
    cx.fill();
  };
  // the hole: a lit edge of the wall's thickness on the lid's side, then nothing
  oval(0, 0.88, "rgb(38,44,52)");
  cx.save();
  cx.beginPath();
  cx.ellipse(x, y, rx * 0.88, ry * 0.88, 0, 0, Math.PI * 2);
  cx.clip();
  const g = cx.createRadialGradient(x, y, 0, x, y, ry);
  g.addColorStop(0, "rgb(1,2,4)");
  g.addColorStop(1, "rgb(6,9,14)");
  oval(-o.lid * rx * 0.16, 0.88, g);
  cx.restore();
  // the lid: hinged at that edge, a little narrower as it's turned, its thickness behind it, a shadow on the wall
  const lw = rx * 2 * 0.72;
  const at = o.lid < 0 ? x - rx - lw + rx * 0.1 : x + rx - rx * 0.1;
  const mid = at + lw / 2;
  cx.save();
  cx.filter = `blur(${Math.max(1, rx * 0.12)}px)`;
  cx.beginPath();
  cx.ellipse(mid - o.lid * rx * 0.05, y + ry * 0.05, lw / 2, ry, 0, 0, Math.PI * 2);
  cx.fillStyle = "rgba(0,0,0,0.55)";
  cx.fill();
  cx.restore();
  cx.beginPath();
  cx.ellipse(mid - o.lid * rx * 0.07, y, lw / 2, ry * 0.995, 0, 0, Math.PI * 2);
  cx.fillStyle = "rgb(24,27,31)";
  cx.fill();
  cx.save();
  // (its inner side: the plate mirrored, a little darker)
  cx.translate(mid, y);
  cx.scale(-1, 1);
  cx.drawImage(lid, -lw / 2, -ry, lw, ry * 2);
  cx.beginPath();
  cx.ellipse(0, 0, lw / 2, ry, 0, 0, Math.PI * 2);
  const shade = cx.createLinearGradient(-lw / 2, 0, lw / 2, 0);
  shade.addColorStop(0, "rgba(0,0,0,0.12)");
  shade.addColorStop(1, "rgba(0,0,0,0.5)");
  cx.fillStyle = shade;
  cx.fill();
  cx.restore();
}

const cut = new WeakMap<Blob, Promise<HTMLCanvasElement | null>>();
/** A character's picture without its background, cut to the figure (browser only). */
function figure(p: { path: string; blob: Blob }): Promise<HTMLCanvasElement | null> {
  let c = cut.get(p.blob);
  if (!c)
    cut.set(
      p.blob,
      (c = (async () => {
        const bmp = await createImageBitmap(new Blob([p.blob], { type: hdMime(p.path) }));
        const all = document.createElement("canvas");
        const k = Math.min(1, 900 / bmp.height);
        all.width = Math.round(bmp.width * k);
        all.height = Math.round(bmp.height * k);
        const ax = all.getContext("2d", { willReadFrequently: true })!;
        ax.imageSmoothingQuality = "high";
        ax.drawImage(bmp, 0, 0, all.width, all.height);
        bmp.close();
        const img = ax.getImageData(0, 0, all.width, all.height);
        if (keyBackground(img)) ax.putImageData(img, 0, 0);
        const box = opaqueBox(img);
        if (!box) return null;
        const out = document.createElement("canvas");
        out.width = box.w;
        out.height = box.h;
        out.getContext("2d")!.drawImage(all, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
        return out;
      })().catch(() => null)),
    );
  return c;
}
/** The light somebody stands in: the average colour of the picture round them, as what's to be multiplied with it (its brightness left alone). */
function colourRound(cx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): string {
  const N = 24;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const s = c.getContext("2d", { willReadFrequently: true })!;
  s.imageSmoothingQuality = "high";
  const [x0, y0] = [Math.max(0, x), Math.max(0, y)];
  s.drawImage(cx.canvas, x0, y0, Math.max(1, Math.min(cx.canvas.width - x0, w)), Math.max(1, Math.min(cx.canvas.height - y0, h)), 0, 0, N, N);
  const px = s.getImageData(0, 0, N, N).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k] += px[i + k];
  return roomTint(sum);
}
/** How much of a room's colour people take on: red to blue, 0–255 each. */
export function roomTint(sum: readonly number[]): string {
  const most = Math.max(1, ...sum);
  return `rgb(${sum.map((v) => Math.round(255 * (1 - 0.5 * (1 - v / most)))).join(",")})`;
}
/** Draw people into a room's picture, those further back first: in the room's light, with a shadow at their feet (browser only). */
async function drawPeople(cx: CanvasRenderingContext2D, w: number, h: number, people: NonNullable<Making["people"]>): Promise<void> {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  const [sx, sy] = [w / 320, h / 152];
  for (const p of [...people].sort((a, b) => a.feet - b.feet)) {
    const f = await figure(p);
    if (!f) continue;
    const fh = p.h * sy;
    const fw = (f.width / f.height) * fh;
    const [x, y] = [p.x * sx, p.feet * sy];
    const light = colourRound(cx, x - fw, y - fh, fw * 2, fh + 10 * sy);
    cx.save();
    cx.filter = `blur(${Math.max(1, 1.6 * sx)}px)`;
    cx.fillStyle = "rgba(0,0,0,0.5)";
    cx.beginPath();
    cx.ellipse(x, y - 0.5 * sy, fw * 0.5, Math.max(2, 2.6 * sy), 0, 0, Math.PI * 2);
    cx.fill();
    cx.restore();
    // lit from above by lamps: warm, and darker towards the floor
    const lit = document.createElement("canvas");
    lit.width = Math.max(1, Math.round(fw));
    lit.height = Math.max(1, Math.round(fh));
    const lx = lit.getContext("2d")!;
    lx.imageSmoothingQuality = "high";
    lx.drawImage(f, 0, 0, lit.width, lit.height);
    lx.globalCompositeOperation = "source-atop";
    const shade = lx.createLinearGradient(0, 0, 0, lit.height);
    shade.addColorStop(0, "rgba(58,30,8,0.16)");
    shade.addColorStop(1, "rgba(20,10,4,0.5)");
    lx.fillStyle = shade;
    lx.fillRect(0, 0, lit.width, lit.height);
    // …and in the room's own colour (what's transparent stays so)
    lx.globalCompositeOperation = "multiply";
    lx.fillStyle = light;
    lx.fillRect(0, 0, lit.width, lit.height);
    lx.globalCompositeOperation = "destination-in";
    lx.drawImage(f, 0, 0, lit.width, lit.height);
    cx.save();
    // (what the colour takes away of the brightness, given back)
    cx.filter = "brightness(1.12)";
    cx.translate(x, y - fh);
    if (p.flip) cx.scale(-1, 1);
    cx.drawImage(lit, -fw / 2, 0, fw, fh);
    cx.restore();
  }
}

/** The widest a stand-in is drawn (it's drained and dark: more shows nothing). */
const STAND_IN_W = 1280;
const made = new WeakMap<Blob, Map<string, Promise<Blob | null>>>();

/** A stand-in's picture, made once per source picture and what's done to it (browser only; `pictureFor`). From outside it's cut out of the picture from further away. */
export function standInPicture(file: { path: string; blob: Blob }, slot: StationSlot, how: Making | null = pictureFor([file], slot)?.how ?? null): Promise<Blob | null> {
  const key = stationSlot(slot)!.step ? slot : JSON.stringify(how);
  let of = made.get(file.blob);
  if (!of) made.set(file.blob, (of = new Map()));
  let p = of.get(key);
  if (!p) {
    p = (async () => {
      const bmp = await createImageBitmap(new Blob([file.blob], { type: hdMime(file.path) }));
      const info = stationSlot(slot)!;
      if (info.step) {
        const cut = zoomRect(bmp.width, bmp.height, stepSource([file], info.step)?.zoom ?? 1);
        const c = document.createElement("canvas");
        c.width = Math.min(1920, bmp.width);
        c.height = Math.round((bmp.height * c.width) / bmp.width);
        const cx = c.getContext("2d")!;
        cx.imageSmoothingQuality = "high";
        cx.drawImage(bmp, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height);
        bmp.close();
        return new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.94));
      }
      const own = !how?.age || !!how.sharp || (!!info.relit && !info.lived);
      const w = Math.min(own ? 1920 : STAND_IN_W, bmp.width);
      const h = Math.round((bmp.height * w) / bmp.width);
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const cx = c.getContext("2d", { willReadFrequently: true })!;
      cx.imageSmoothingQuality = "high";
      cx.drawImage(bmp, 0, 0, w, h);
      bmp.close();
      if (how?.age || how?.lamps) {
        const img = cx.getImageData(0, 0, w, h);
        if (how.age) agePixels(img.data, w, h, how.age);
        if (how.lamps) lightPixels(img.data, w, h, how.lamps);
        cx.putImageData(img, 0, 0);
      }
      if (how?.opens) openPlate(cx, w, h, how.opens);
      if (how?.flip) {
        // (drawn over itself through a second canvas: a canvas can't be mirrored in place)
        const m = document.createElement("canvas");
        m.width = w;
        m.height = h;
        const mx = m.getContext("2d")!;
        mx.translate(w, 0);
        mx.scale(-1, 1);
        mx.drawImage(c, 0, 0);
        if (how.people?.length) await drawPeople(mx, w, h, how.people);
        return new Promise<Blob | null>((r) => m.toBlob(r, "image/jpeg", own ? 0.94 : 0.9));
      }
      if (how?.people?.length) await drawPeople(cx, w, h, how.people);
      return new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", own ? 0.94 : 0.9));
    })().catch(() => null);
    of.set(key, p);
  }
  return p;
}

/** The workshop without its robot: never shown by the picture that has the robot in it. */
const isEmptied = (o: StationSlotInfo) => !!o.later && "robot" in o.later && o.later.robot === "away";
/** The slot whose picture a room shows: a later look only when there's a picture of it (or one can be made); an open plate goes before the light. */
export function slotShown(files: readonly { path: string }[], s: StationSlotInfo, look: StationLook): StationSlotInfo {
  return STATION_SLOTS.find((o) => o.later?.of === s.slot && isNow(o, look) && (isEmptied(o) || pictureFor(files, o.slot, look))) ?? s;
}

/** The slot of the station's room (or view from outside) you see, and whether the profile has its own picture of it. */
export function slotOf(files: readonly { path: string }[], at: { room: number; bloom?: boolean } | { steps: number }, look: StationLook): { slot: StationSlot; own: boolean } | null {
  const main = "steps" in at ? stationSlot(`STEP${at.steps}`) : STATION_MAIN.find((s) => s.room === at.room && (s.room !== 1 || s.slot === "DOOR") && (s.room !== 9 || (s.slot === "BLOOM") === !!at.bloom));
  if (!main) return null;
  const s = slotShown(files, main, look);
  // (a later look made from the profile's picture of the room is still that picture, and so is a step cut out of the picture from further away)
  const from = s.step ? stepSource(files, s.step) : null;
  return { slot: s.slot, own: !!stationPicture(files, s.slot) || (!!s.later && !isEmptied(s) && !!stationPicture(files, s.later.of)) || (!!from && from.step > s.step!) };
}

/** …of the room you're in (or its door), from the game's memory; null when you're not in the station. */
export function slotNow(files: readonly { path: string }[], mem: GameMemory): { slot: StationSlot; own: boolean } | null {
  const room = stationRoom(mem);
  return room === null ? null : slotOf(files, { room, bloom: stationState(mem)?.bloom }, stationLook(mem));
}

/** The sietch views the station's pictures go over. */
const VIEWS = STATION_MAIN.flatMap((s) => (s.views ?? []).map((v) => ({ view: v, slot: s.slot })));

type MakeStandIn = (file: { path: string; blob: Blob }, slot: StationSlot, how?: Making | null) => Promise<Blob | null>;
const extIn = (p: string) => /\.([A-Za-z]+)$/.exec(p)?.[1] ?? "PNG";
const filesOf = (files: readonly StationFile[], slot: StationSlot) => files.filter((f) => parseStationPath(f.path)?.slot === slot);

/** What's the same wherever you are in the station: its views from outside under the names of the sietch's, the characters, vehicles and desert as they are, and nothing of the sietches' own caves. */
export async function stationViewFiles(files: readonly StationFile[], standIn: MakeStandIn = standInPicture): Promise<StationFile[]> {
  const out: StationFile[] = [];
  const kept = new Set(VIEWS.map((v) => `view/${v.view}`));
  for (const f of files) {
    const k = keyOf(f.path);
    if (/^HD\/(CHAR|VEHICLE|QUEST|TRAIL)\//.test(k)) out.push(f);
    const id = k.startsWith("HD/VIEW/") ? parseHdPath(k)?.id : null;
    if (id && !kept.has(id)) out.push(f);
  }
  for (const { view, slot } of VIEWS) {
    const all = filesOf(files, slot).filter((f) => !parseStationPath(f.path)!.spots);
    // (under the slot's name rather than its older one, where there are both)
    const named = all.filter((f) => keyOf(f.path).includes(`/${slot}`));
    const own = named.length ? named : all;
    if (own.length) {
      for (const f of own) out.push({ path: hdViewPath(view, parseStationPath(f.path)!.sky!, extIn(f.path)), blob: f.blob, band: true });
      continue;
    }
    const from = stationSlot(slot)!.step ? stepSource(files, stationSlot(slot)!.step!) : null;
    const blob = from && (from.zoom === 1 ? from.file.blob : await standIn(from.file, slot));
    if (blob) out.push({ path: hdViewPath(view, parseStationPath(from!.file.path)!.sky!, from!.zoom === 1 ? extIn(from!.file.path) : "JPG"), blob, band: true });
    // (no picture of the station from any step: the profile's sietch, as the game shows one)
    else out.push(...files.filter((f) => parseHdPath(f.path)?.id === `view/${view}`));
  }
  return out;
}

/** A room's picture as it looks by now, under the name of the cave the game draws there. */
export interface StationRoomPicture {
  room: number;
  slot: StationSlot;
  /** the cave (its section byte) */
  section: number;
  path: string;
  blob: Blob;
  /** the characters' spots in it, if it has any of its own */
  spots: Blob | null;
}
/** The slots of a room (two for the garden, each with a cave of its own). */
const mainSlots = (room: number) => STATION_MAIN.filter((s) => s.room === room && s.section !== null);
/** The pictures of a room (none when there's nothing to show). */
export async function stationRoomPictures(files: readonly StationFile[], room: number, look: StationLook = NEW_LOOK, standIn: MakeStandIn = standInPicture): Promise<StationRoomPicture[]> {
  const out = await Promise.all(
    mainSlots(room).map(async (main): Promise<StationRoomPicture | null> => {
      const s = slotShown(files, main, look);
      const pic = pictureFor(files, s.slot, look);
      const blob = pic && (pic.how ? await standIn(pic.file, s.slot, pic.how) : pic.file.blob);
      if (!blob) return null;
      // (a later look keeps the character spots of the room as it was; a room that stands in has none of the station's)
      const spots = [...filesOf(files, s.slot), ...filesOf(files, main.slot)].find((f) => parseStationPath(f.path)!.spots);
      return { room, slot: s.slot, section: s.section!, path: hdRoomPath("SIET", s.section!, pic.how ? "JPG" : extIn(pic.file.path)), blob, spots: spots && parseStationPath(pic.file.path) ? spots.blob : null };
    }),
  );
  return out.filter((p): p is StationRoomPicture => !!p);
}
/** The room you're in and the rooms next to it: their caves are all different. */
export const roomsAround = (room = 1): number[] => [room, ...roomsNextTo(room)];

/**
 * The profile's files as they are while the station is what you see: its views
 * and the pictures of the room you're in and those next to it, under the names
 * of the caves and views the game draws there. `look`: where you are, and what
 * the rooms look like by now. `standIn` makes a stand-in's picture
 * (standInPicture; tests pass their own).
 */
export async function stationHdFiles(files: readonly StationFile[], look: StationLook = NEW_LOOK, standIn: MakeStandIn = standInPicture): Promise<StationFile[]> {
  const [views, ...rooms] = await Promise.all([stationViewFiles(files, standIn), ...roomsAround(look.room).map((n) => stationRoomPictures(files, n, look, standIn))]);
  return [...views, ...rooms.flat().flatMap((p) => [{ path: p.path, blob: p.blob }, ...(p.spots ? [{ path: hdRoomPath("SIET", p.section, "JSON"), blob: p.spots }] : [])])];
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
  if (s.section === BLOOM_SECTION && s.room === ROOM.garden) raise(mem, F_BLOOM);
  mem.set16(4, (STATION_KIND << 8) | s.room);
  mem.set16(6, (SLOT << 8) | 0x80);
  return renderScene(mem, files);
}

const PICTURES = /^HD\/(STATION|CREW|CHAR|VEHICLE|VIEW|ROOM|QUEST)\//;
/** The profile's files the station's pictures are made of, as one key. */
export const stationSourceKey = (files: readonly StationFile[]) =>
  files
    .filter((f) => PICTURES.test(keyOf(f.path)))
    .map((f) => `${f.path}:${f.blob.size}`)
    .sort()
    .join("|");
/** …and with them the pictures the rooms round you show (their set is made again when this changes). */
export const stationFilesKey = (files: readonly StationFile[], look: StationLook = NEW_LOOK) =>
  `${roomsAround(look.room)
    .flatMap(mainSlots)
    .map((s) => {
      const o = slotShown(files, s, look);
      const how = pictureFor(files, o.slot, look)?.how;
      return `${s.room}:${o.slot}${how?.lamps ? "*" : ""}${how?.people ? `+${how.people.map((p) => p.pic ?? p.look).join(".")}` : ""}`;
    })
    .join()}|${stationSourceKey(files)}`;

/** A prompt that puts what a room has got since into the picture there is of it (attach that picture), or null when nothing was added. */
export function stationAddPrompt(slot: StationSlot, size = { width: 1920, height: 1094 }): string | null {
  const s = stationSlot(slot)!;
  if (!s.added) return null;
  return `Repaint the attached picture for a remastered version of the 1992 Dune video game by Cryo. Keep the picture as it is, its camera, its objects and its light, and add two things to it: ${s.added}.

The player walks between the rooms with a compass, and these are the ways to the left and to the right: both must be easy to see at the very edges of the picture. The doorway in the far wall stays where it is.

Style: the same as the attached picture. No people, text, frame, border, logo or interface.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
}

/** A prompt for one of the station's pictures (attach the template, or its picture from outside, with it). */
export function stationPrompt(slot: StationSlot, size = { width: 1920, height: 1094 }): string {
  const s = stationSlot(slot)!;
  const STATION =
    "an abandoned Imperial botanical testing station on Arrakis, sealed and forgotten centuries before the spice, half swallowed by the dunes and used by smugglers since";
  if (s.views)
    return `Paint a high-resolution picture of ${STATION}, for a remastered version of the 1992 Dune video game by Cryo: ${s.about}. ${s.ways}

${
  s.step
    ? `The player walks away from the station step by step, and this is the view from step ${s.step} of 4. If the attached picture shows the station, that's how it lies from here, but coarse and short of detail: paint it sharp, with everything where it is and as big as it is there. Above all the dark doorway must keep its place, three quarters of the way across the picture and a little above the middle, and its height, about ${Math.round((DOORWAY[s.step] / 152) * 100)} % of the picture's: the player clicks on it to go back. If other pictures of the station are attached too, it's the same building: keep its walls, buttresses, towers and rust.`
    : "If a picture of the station is attached, it's the same building: keep its walls, towers, doorway and rust."
}

Style: the same as the remastered views of the game: detailed painted concept art in the spirit of the original, warm rose and ochre sand and red-brown rusted iron under a deep blue sky, soft haze toward the horizon. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

Leave the sand in the foreground clear: the game parks ornithopters there and draws people on it. No people, text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
  const deep = isDeep(s);
  const back = /no other door/.test(s.ways) && !/^An? /.test(s.ways);
  if (s.later)
    return `Repaint the attached picture for a remastered version of the 1992 Dune video game by Cryo. It shows the ${stationSlot(s.later.of)!.name.toLowerCase().replace(/,.*/, "")} of ${STATION}. Paint ${s.about}.

${s.ways} ${
      s.lived
        ? "The player walks into the same room again after a troop of Fremen has moved in, so the camera, the walls, the ceiling and the ways on must match the attached picture exactly, and big things stay where they are; what's described here is new, and the room looks warm and lived in, though the iron is as old as it was. Leave open floor in the foreground, on the left and on the right: the game draws the Fremen standing there, and when they're away the room is empty."
        : s.lamps
        ? "The player walks into the same room again after the power has come back, so the camera, every wall and every object must match the attached picture exactly. Only the lamps, what they light up and what's described here are different; the corners stay dark, and it's still an old, abandoned place."
        : "The player walks into the same room and sees that something in it has changed, so the camera, every wall, every object and the light must match the attached picture exactly, apart from that change."
    }

Style: the same as the attached picture. No people, text, frame, border, logo or interface.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
  return `Paint a high-resolution picture of a room inside ${STATION}, for a remastered version of the 1992 Dune video game by Cryo: ${s.about}.

${s.ways} ${back ? "The player leaves the way they came, so show no door, stairs or opening anywhere." : "The player walks between the rooms with a compass, so these ways on must be easy to see and stay where they are described."}

The attached picture is only a guide to the size and the camera (a wide view of a whole room, seen from standing height): replace what it shows with this room.${deep ? " This room lies deep below it, in something much older that the station was built on: smooth dark blue-grey metal that never rusts. Iron is only what the botanists brought down. If the pictures of the shaft or the worm hall are attached, it's the same place: keep their metal and their light." : " If a picture of the station from outside is attached too, its iron, rivets and rust are what the inside is built of."}

Style: the same as the remastered rooms of the game: detailed painted concept art in the spirit of the original, rich but quiet colours, soft light with deep shadows${slot === "BLOOM" ? ", green and full of life" : slot === "CISTERN" || slot === "VAULT" || deep ? ", cool and dim" : ", rust-brown and dusty"}.

Leave the floor in the foreground clear: the game may draw people standing there. ${/figure/.test(s.about) ? "Nobody else in it" : "No people"}, no ${/\bword\b|words|label|list of names/.test(s.about) ? "other text" : "text"}, frame, border, logo or interface.

Wide landscape format (${size.width}×${size.height}, about 1.75:1), with nothing cropped.`;
}
