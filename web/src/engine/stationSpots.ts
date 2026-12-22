/**
 * What there is to click on in the old station's pictures (station.ts,
 * game/hdStation.ts): the ways on, the things its choices are about, and the
 * rest, which only have something to be seen.
 *
 * The areas are in the room's own pixels (320×152, from..to inclusive), read
 * off the Remaster pack's pictures; they count only where a profile's own
 * picture of the slot is what you see (a stand-in shows another room). The
 * menu and the compass do everything without them.
 *
 * This file has the first rooms, and what a click does; stationThings.ts the
 * things in all the others.
 */
import type { Dir } from "../codecs/roomGraph";
import type { GameMemory } from "./memory";
import { DEFAULT_STATION, hasPlan, ROOM, ROOM_NAMES, stationRoom, stationState, stationVisit, type StationChoiceId, type StationState } from "./station";
import { staying, type Worker, workerSays, workersIn } from "./stationCrews";
import { walked } from "./stationLayout";
import { THINGS, type Make } from "./stationThings";
import { place, roomInfo } from "./world";

/** x0, x1, y0, y1 */
export type SpotArea = readonly [number, number, number, number];
export interface StationSpot {
  id: string;
  /** what it is, shown at the pointer */
  name: string;
  areas: readonly SpotArea[];
  /** it leads on that way, when it's open */
  way?: Dir;
  /** a choice of the room that a click makes at once (nothing it does can be regretted); gone once it isn't a choice there any more */
  act?: StationChoiceId;
  /** choices it stands for, of those there are now: a click opens the menu on them */
  menu?: readonly StationChoiceId[];
  /** what there is to see, now ("" when it only leads on, or does what it does) */
  look: string;
}

const PLATE_LOOK = (s: StationState) =>
  s.machine === 3
    ? "Rust has started round the rim. It's going the way of the iron now."
    : s.machine === 2
      ? "You knock. Nothing knocks back."
      : s.knocked
        ? "You knock again. This time nothing answers. It knows you're here already."
        : "Smooth and dark and clean, set into the rusted wall like an eye.";

/** The first rooms: at the door, the gate hall, and the way down to the worm. */
const ROOM_SPOTS: Partial<Record<number, Make>> = {
  [ROOM.outside]: () => [{ id: "gateway", name: "the gateway", areas: [[188, 233, 24, 129]], way: "up", look: "" }],
  [ROOM.gate]: (s) => [
    { id: "far", name: "the doorway at the far end", areas: [[158, 173, 64, 96]], way: "up", look: "A steel door with no handle and no keyhole. The lamp over it is dead: it wants power." },
    { id: "left", name: "the way between the ribs on the left", areas: [[98, 131, 42, 101]], way: "left", look: "" },
    {
      id: "right",
      name: s.hall ? "the way between the ribs on the right" : "the sand between the ribs on the right",
      areas: [[196, 232, 42, 101]],
      way: "right",
      menu: s.hall ? undefined : ["digHall", "callTroop"],
      look: s.hall ? "" : "It goes up to the roof, and it's packed as hard as a wall. When you put your ear to it you can hear how much there is behind it.",
    },
    s.hall && { id: "tools", name: "the shovels and the baskets", areas: [[68, 108, 72, 110]], look: "They've left them where the last one put them down. There are three shovels for thirty people. The rest did it with their hands, and nobody thought that was worth mentioning." },
    { id: "plate", name: s.machine === 1 ? "the open plate" : "the round plate", areas: s.machine === 1 ? [[250, 289, 62, 104]] : [[270, 289, 66, 104]], act: "plate", look: "" },
    {
      id: "wallplate",
      name: "the fallen wall plate",
      areas: [[3, 99, 83, 116]],
      act: s.satchel ? undefined : "lift",
      look: `The wall plate lies where you let it fall. There's nothing under it now but ${s.hall ? "the floor" : "sand"}.`,
    },
    {
      id: "ribs",
      name: "the iron ribs",
      areas: [
        [66, 96, 14, 104],
        [232, 254, 14, 104],
      ],
      look: `They lean in over you, one after the other. Nobody builds like that. It was round once, and the dune has been sitting on it.${s.hall ? " Up to your knee the iron is almost bright: that's how long the sand has kept the air off it." : ""}`,
    },
  ],
  [ROOM.gallery]: (s) => [
    {
      id: "far",
      name: "the dark end of the gallery",
      areas: [[146, 176, 78, 98]],
      way: "up",
      look: s.seeker ? "Bars as thick as your arm, from the floor to the roof. The lamp over them is dead: it takes more than what runs the lamps upstairs." : "Something no longer than a finger hangs in the dark down there. It hunts what moves.",
    },
    {
      id: "vault",
      name: "the vault door",
      areas: [[275, 308, 40, 102]],
      way: "right",
      menu: s.vault === "shut" && s.seeker ? ["hand", "mouse", "worm", "thorn"] : undefined,
      look:
        s.vault === "emptied"
          ? "The vault door is shut for good. It gave up one crate, and that was the bargain."
          : s.seeker
            ? "A vault door hung in the frame of a round plate, with a dial. Four signs are cut into its rim: a hand, a mouse, a worm and a thorn bush."
            : "There's a dial on that one. You won't get to it while the hunter-seeker hangs in the way.",
    },
    { id: "plate1", name: "the nearest plate on the left", areas: [[13, 45, 40, 101]], act: s.seeker && !s.knocked && s.machine < 2 ? "knock" : undefined, look: PLATE_LOOK(s) },
    {
      id: "plate2",
      name: "a round plate",
      areas:
        s.machine === 1
          ? [[229, 241, 63, 99]]
          : [
              [79, 91, 63, 99],
              [229, 241, 63, 99],
            ],
      act: s.seeker && !s.knocked && s.machine < 2 ? "knock" : undefined,
      look: PLATE_LOOK(s),
    },
    {
      id: "plate3",
      // (the pictures show the second one open)
      name: s.machine === 1 ? "the open plate" : "the third plate on the left",
      areas: s.machine === 1 ? [[78, 113, 60, 102]] : [[107, 115, 74, 98]],
      look:
        s.machine === 1
          ? "It stands open. The dark behind it goes back further than your arm, and the air that comes out of it is clean and cold."
          : s.machine === 0
            ? "The third along. If you hold your breath there's a hum in it, like a word being kept back."
            : PLATE_LOOK(s),
    },
    { id: "plate4", name: "the third plate on the right", areas: [[205, 213, 74, 98]], look: s.machine === 0 ? "Colder than the ones before it. The further down, the colder they get." : PLATE_LOOK(s) },
  ],
  [ROOM.shaft]: (s): (StationSpot | false)[] => [
    {
      id: "stairs",
      name: "the stairs down",
      areas: [
        [283, 312, 64, 100],
        [254, 300, 95, 111],
      ],
      way: "up",
      act: s.stairs ? undefined : "stairs",
      look: "",
    },
    !s.guns &&
      s.main && {
        id: "guns",
        name: "one of the two guns",
        areas: [
          [231, 256, 45, 66],
          [294, 318, 47, 76],
        ],
        menu: ["guns", "callTroop"],
        look: "Its one red eye goes over you and past you, and back down into the pit. It hasn't been built to look at people.",
      },
    { id: "cables", name: "the cables", areas: [[155, 166, 0, 117]], look: "As thick as your arm, and tight as strings. Put your hand on one and you can feel that it's carrying something. Now and then, whatever it is turns a little." },
    {
      id: "openings",
      name: "an opening in the wall",
      areas: [
        [32, 44, 70, 90],
        [71, 81, 64, 78],
        [104, 111, 62, 73],
        [134, 142, 61, 70],
        [175, 182, 61, 70],
        [205, 212, 62, 72],
        [237, 246, 65, 78],
        [269, 278, 70, 89],
      ],
      look:
        s.machine === 3
          ? "Eight round holes in a dead wall. They look at nothing."
          : "Eight round openings in the dark metal, each with a rim like the plates in the gallery, but no plate. Walk along the edge and you'd swear the nearest one is always the one that's facing you.",
    },
    { id: "pit", name: "the pit", areas: [[62, 154, 84, 113], [167, 250, 84, 113]], act: "stone", look: "" },
  ],
  [ROOM.wormHall]: (s) => [
    {
      id: "door",
      name: "the doorway",
      areas: [[193, 211, 76, 101]],
      way: "up",
      look: s.machine === 2 ? "The slab is back in its place, and you can't see a line where it ends and the wall begins." : "A slab of the shaft's dark metal fills the doorway. No handle, no dial, no lamp. It isn't locked. It's waiting.",
    },
    { id: "mouth", name: "the worm's mouth", areas: [[131, 181, 63, 101]], look: "You could stand up in it. Every tooth in there is a krys knife that nobody has made yet." },
    { id: "body", name: "the worm", areas: [[112, 183, 0, 62]], look: "Each of its rings is as thick as a wall. The arms on the gantry still have their needles in its side." },
    {
      id: "basin",
      name: "the basin",
      areas: [[88, 214, 102, 113]],
      menu: s.blue ? undefined : ["blue"],
      look: s.blue ? "It's dry now, and it's still blue." : "Wide and shallow, right under the mouth. The stain in it is blue, and it goes as deep as the metal does.",
    },
    {
      id: "vessels",
      name: "the glass vessels",
      areas: [[65, 107, 67, 103]],
      menu: s.blue ? undefined : ["blue"],
      look: s.blue ? "Empty, all four of them." : "Four tall glass vessels, with pipes that run up to the arms in the worm's side. There's a hand's breadth of blue at the bottom of each.",
    },
    {
      id: "rack",
      name: "the rack of teeth",
      areas: [[216, 252, 65, 102]],
      menu: s.teeth ? undefined : ["teeth", "rest"],
      look:
        s.teeth === 1
          ? "What's left on the rack is cracked through: the good ones are gone."
          : s.teeth === 2
            ? "You left the empty husks on the rack. What was in them is back in the sand."
            : "Three teeth, each as long as your arm, sorted by size like tools. Somebody meant to come back for them.",
    },
    // the two ways beside the machine are behind the winches, at the picture's edges
    { id: "left", name: "the round opening behind the winch", areas: [[0, 14, 28, 122]], way: "left", look: "" },
    { id: "right", name: "the slab behind the broken winch", areas: [[306, 320, 40, 118]], way: "right", look: "" },
    { id: "saw", name: "the saw", areas: [[226, 247, 30, 63]], look: "A saw for cutting the rings apart. A strip of hide has dried in its teeth, as hard as horn." },
    { id: "ladder", name: "the ladder", areas: [[259, 270, 29, 62]], look: "It goes up to the gantry, and the gantry goes nowhere: the last of them cut the walkway behind them." },
    { id: "winch", name: "the winch", areas: [[0, 64, 6, 122]], look: "The brake is still on. It has held the worm up for longer than anybody has known what spice is." },
    { id: "broken", name: "the broken winch", areas: [[253, 320, 63, 115]], look: "It tore itself off its bed. They had hooked it to the slab in the wall behind it, and the slab moved by the width of a man before the winch did." },
  ],
};

/** The rooms whose pictures have things to click in them (at the door, `ROOM.outside`, too). */
export const spotRooms = (): number[] => [...new Set([...Object.keys(ROOM_SPOTS), ...Object.keys(THINGS)].map(Number))].sort((a, b) => a - b);

/**
 * The things in the picture of the station's room you're in (or at its door),
 * front to back. `choices`: what can be done there now (its page's); a thing
 * keeps only what's among them. With the station's plan in your hands the ways
 * say where they lead, for the rooms you've been in.
 */
export function stationSpots(mem: GameMemory, choices: readonly { id: string }[] = stationVisit(mem, DEFAULT_STATION)?.choices ?? []): StationSpot[] {
  const room = stationRoom(mem);
  const s = room === null ? null : stationState(mem);
  const make = room === null ? undefined : ROOM_SPOTS[room] ?? THINGS[room];
  if (!s || !make) return [];
  const can = (id: StationChoiceId) => choices.some((c) => c.id === id);
  const plan = hasPlan(mem);
  // (whoever lives here stands in front of everything, and a troop's people make room for them: hdStation.ts)
  const live = workersIn(room!, s.crews).sort((a, b) => b.feet - a.feet);
  const stay = can("stay") ? staying(mem, DEFAULT_STATION, room!)?.at : undefined;
  const things = make(s, can)
    .filter((x): x is StationSpot => !!x)
    .filter((x) => !/^folk/.test(x.id) || !live.some((w) => Math.abs(w.x - (x.areas[0][0] + x.areas[0][1]) / 2) < 30));
  return [...live.map((w) => workerSpot(mem, w)), ...things]
    .map((x) => {
      // (leaving somebody here: on what they'd look after)
      const menu = [...(x.menu ?? []), ...(x.id === stay ? ["stay" as const] : [])].filter(can);
      const to = plan && x.way && leadsOn(mem, x) ? leadsTo(mem, x) : null;
      return { ...x, act: x.act && can(x.act) ? x.act : undefined, menu: menu.length ? menu : undefined, name: to && walked(mem, to) ? `${x.name}: ${ROOM_NAMES[to]}` : x.name };
    });
}

const workerSpot = (mem: GameMemory, w: Worker): StationSpot => {
  const half = (w.h * w.wide) / 2;
  return { id: `crew-${w.pic.toLowerCase()}`, name: w.name, areas: [[Math.max(0, Math.round(w.x - half)), Math.min(320, Math.round(w.x + half)), w.feet - w.h, w.feet]], look: workerSays(mem, w) };
};

/** The room of the station a way leads to, or null (out into the desert). */
function leadsTo(mem: GameMemory, s: StationSpot): number | null {
  const way = s.way ? roomInfo(mem)?.ways[s.way] : null;
  return way?.kind === "room" ? way.room : null;
}
/** What there is to say of a way that's open, where a click can't go there itself (over the original game). */
export function wayWords(mem: GameMemory, s: StationSpot): string {
  const to = leadsTo(mem, s);
  if (to === null) return "It leads out into the desert.";
  return walked(mem, to) ? `That's the way to ${ROOM_NAMES[to]}.` : "You haven't been that way yet.";
}

/** It leads somewhere now: out, or to another room (a shut door leads back into its own). */
export function leadsOn(mem: GameMemory, s: StationSpot): boolean {
  if (!s.way) return false;
  const way = roomInfo(mem)?.ways[s.way];
  return !way || way.kind !== "room" || way.room !== place(mem).room;
}

/** The gateway in the picture from 1, 2, 3 and 4 steps south (game/hdStation.ts STEP1–STEP4), with a little room round the far ones. */
const GATEWAYS: readonly SpotArea[] = [
  [238, 248, 45, 89],
  [249, 264, 58, 85],
  [237, 250, 57, 75],
  [224, 235, 62, 74],
];
/** On foot south of the station: the gateway in its picture from there (`steps` away) is the way back. */
export function gatewayFrom(steps: number): StationSpot[] {
  const area = GATEWAYS[steps - 1];
  return area ? [{ id: "gateway", name: "back to the station", areas: [area], way: "up", look: "" }] : [];
}

/** The spot at a point of the room, small ones over big ones; `slack` pixels round it still count. */
export function spotAt(spots: readonly StationSpot[], x: number, y: number, slack = 1): StationSpot | null {
  let best: StationSpot | null = null;
  let size = Infinity;
  for (const s of spots)
    for (const [x0, x1, y0, y1] of s.areas) {
      if (x < x0 - slack || x > x1 + slack || y < y0 - slack || y > y1 + slack) continue;
      const a = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (a < size) [best, size] = [s, a];
    }
  return best;
}
