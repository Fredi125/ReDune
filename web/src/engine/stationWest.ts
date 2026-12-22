/**
 * The old testing station's west wing (station.ts): the corridor between the
 * gate hall and the quarters, and the twenty-six rooms behind it. From
 * outside the station is mostly this: the long wall that runs off to the
 * left, with its slits and buttresses, and the two round towers behind it.
 *
 * It's a labyrinth (stationLayout.ts has the plan): two rows of rooms that
 * keep meeting, a chute that only goes down, doors that open from one side.
 * Many rooms are only there to be passed through, and nearly every one has
 * something small in it (`FINDS`, each once: a bit in the station's saved
 * bytes). On top of that:
 *
 * - **the fuses**: three of them, lying about, start the west line in the
 *   tower's cabinet (the generator has to run). There's light in the wing,
 *   the steel door at the tower's foot opens, and more can be seen.
 * - **the second shift**: nine people worked here on the last night, and none
 *   of them came off. Eight of their tags hang where they worked. On the board
 *   in the locker room they give up the far tower's key, and up there is the
 *   ninth.
 * - **the lamp** in the far tower wants its spare lens. Lit, it brings people
 *   in out of the desert, every few nights.
 * - **the signal room**: Paul listens to the Harkonnens, or talks to his own.
 * - **the mouse**: it's always one room ahead, and it goes home.
 * - **the little makers** in the sixth tank go down the third pipe.
 * - **work for a troop** (or the robot): the way through the sand, and the
 *   botanists' own crawler under it.
 * - **rooms to live in**: the mess hall, the infirmary and three more can be
 *   put back into use, for the good of the troops that are there
 *   (stationUse.ts).
 *
 * Why nobody came off: the doors of the wing shut at the second bell, and
 * nobody had touched them. Eight went out through the sand lock to get help,
 * the youngest stayed to keep the lamp lit so that they'd find the way back.
 * The twenty-one others “left in one night”, the logbook says. It doesn't
 * say where to; their boots are still here, and far below, in the passage to
 * the glass hall, the dust has kept the prints of twenty-one bare pairs of
 * feet, all going one way.
 */
import { lookInto } from "./council";
import type { Deed } from "./deeds";
import { WATER, WATER_MAX } from "./encounters";
import { harkonnenHeld, learnIntel, PLACE_EQUIPMENT } from "./mapInfo";
import type { GameMemory } from "./memory";
import type { StationWorld } from "./robot";
import { daysWith } from "./stationCrews";
import { SLOT_DS } from "./spareSlot";
import {
  addMenNear,
  again,
  BULBS,
  byDistance,
  closest,
  count,
  byRobotNow,
  fremenWith,
  give,
  hands,
  HARVESTERS,
  kg,
  knowsAll,
  KRYS,
  LASERS,
  later,
  list,
  pick,
  range,
  robotWorked,
  SELF,
  wait,
  windtraps,
} from "./stationHelp";
import {
  at,
  F2_PIPE,
  F_POWER,
  found,
  has,
  has2,
  hasWest,
  LAMP_AT,
  MOUSE,
  raiseWest,
  ROOM,
  setFound,
  SIGNAL_AT,
  W_CALL,
  W_CRAWLER,
  W_DUG,
  W_HALL,
  W_KEY,
  W_LAMP,
  W_LINE,
  W_MAKERS,
  W_REST,
  W_TOWER,
} from "./stationLayout";
import type { StationRules } from "./stationRules";
import type { StationChoice } from "./station";
import { useChoices, type UseChoiceId, useDo, usePage, useStatus } from "./stationUse";
import { isPackPlace } from "./travel";
import { allMotivationUp } from "./troopWork";
import { locations, type LocationRec } from "./world";

export const WEST_NAMES: Record<number, string> = {
  [ROOM.corridor]: "the west corridor",
  [ROOM.mess]: "the mess hall",
  [ROOM.kitchen]: "the kitchen",
  [ROOM.northPassage]: "a passage",
  [ROOM.wash]: "the wash house",
  [ROOM.crossing]: "a crossing",
  [ROOM.lockers]: "the locker room",
  [ROOM.records]: "the records office",
  [ROOM.tower]: "the foot of the tower",
  [ROOM.signal]: "the signal room",
  [ROOM.darkPassage]: "the dark passage",
  [ROOM.drying]: "the drying room",
  [ROOM.infirmary]: "the infirmary",
  [ROOM.tanks]: "the tank room",
  [ROOM.outerPassage]: "the passage behind the wall",
  [ROOM.crawler]: "the crawler bay",
  [ROOM.filters]: "the filter room",
  [ROOM.lock]: "the sand lock",
  [ROOM.farTower]: "the foot of the far tower",
  [ROOM.lamp]: "the lamp room",
  [ROOM.wallPassage]: "the passage behind the wall",
  [ROOM.southCrossing]: "a crossing",
  [ROOM.sanded]: "the sanded passage",
  [ROOM.buried]: "the buried passage",
  [ROOM.stores]: "the stores",
  [ROOM.cell]: "the inside of a buttress",
  [ROOM.farCell]: "the inside of a buttress",
};

export type WestChoiceId = `find-${string}` | `look-${string}` | "fuses" | "tags" | "callOff" | "listen" | "speak" | "makers" | "crawler" | "dig" | "layToRest" | "lens" | "bringIn" | UseChoiceId;

// ---- the tiny finds --------------------------------------------------------

type Rng = { rand(): number };
interface Find {
  /** its bit (never changes: saves hold it) */
  n: number;
  id: string;
  room: number;
  action: string;
  info: string;
  /** there has to be light to see it */
  lit?: boolean;
  /** it isn't there yet */
  hidden?: (mem: GameMemory) => boolean;
  /** why it can't be taken now */
  blocked?: (mem: GameMemory) => string | null;
  text: (mem: GameMemory, rng: Rng, rules: StationRules) => string;
}

/** Spice into your stock (DS:0xA0, tens of kg): what's said of it. */
function spice(mem: GameMemory, n: number): string {
  const was = mem.u16(0xa0);
  mem.set16(0xa0, Math.min(0xffff, was + Math.round(n / 10)));
  return `(${kg((mem.u16(0xa0) - was) * 10)})`;
}
const NO_SIETCH = "no sietch on your map to send it to";
const toSietch = (mem: GameMemory) => (closest(mem) ? null : NO_SIETCH);
/** Something for the closest sietch's store. */
function send(mem: GameMemory, off: number, n: number, one: string, many = `${one}s`): string {
  const to = closest(mem)!;
  return `(${count(give(mem, to, off, n), one, many)} for ${to.name})`;
}
const NO_TRAP = "no wind-trap on your map has room for it";
const toTrap = (mem: GameMemory) => (windtraps(mem).length ? null : NO_TRAP);
/** Water for the closest wind-trap. */
function pour(mem: GameMemory, n: number): string {
  const to = windtraps(mem)[0];
  const was = mem.u8(to.ds + WATER);
  mem.set8(to.ds + WATER, Math.min(WATER_MAX, was + n));
  return `(water for ${to.name}: ${was} → ${mem.u8(to.ds + WATER)})`;
}

const lit = (mem: GameMemory) => hasWest(mem, W_LINE);

export const FINDS: readonly Find[] = [
  // the second shift's tags
  { n: 0, id: "casque", room: ROOM.kitchen, action: "TAKE THE TAG", info: "a brass tag by the stove", text: () => "“Casque. Kitchen, second shift.” It hung on the hook beside the stove. On the back somebody has scratched a loaf of bread." },
  { n: 1, id: "maud", room: ROOM.wash, action: "TAKE THE TAG", info: "a brass tag on the mangle", text: () => "“Maud. Wash house, second shift.” The string it hangs on has been plaited out of red thread and white, from two different shirts." },
  { n: 2, id: "iskan", room: ROOM.signal, action: "TAKE THE TAG", info: "a brass tag on the microphone", text: (m) => `“Iskan. Signal room, second shift.” It's tied to the microphone.${lit(m) ? " So that's whose voice it is." : ""}` },
  { n: 3, id: "halloran", room: ROOM.infirmary, action: "TAKE THE TAG", info: "a brass tag over the desk", text: () => "“Halloran. Infirmary, second shift.” It hangs from the lamp over the desk, turned to the beds, so that the sick could see who was up with them." },
  { n: 4, id: "ferez", room: ROOM.tanks, action: "TAKE THE TAG", info: "a brass tag on a lid", text: () => "“Ferez. The tanks, second shift.” It's tied to the lid of the sixth one, with a double knot." },
  { n: 5, id: "dorrin", room: ROOM.crawler, action: "TAKE THE TAG", info: "a brass tag in the cab", text: () => "“Dorrin. The crawler, second shift.” It swings from the chain of the horn. The horn still works. You wish you hadn't tried it." },
  { n: 6, id: "orsi", room: ROOM.drying, action: "TAKE THE TAG", info: "a brass tag among the flowers", text: () => "“Orsi. Drying room, second shift.” It hangs in a row of dried flowers with a sprig tied to it, as if it were one of them." },
  { n: 7, id: "anselm", room: ROOM.lock, action: "TAKE THE TAG", info: "a brass tag on the wheel", text: () => "“Anselm. Sand lock, second shift.” It hangs on the wheel of the outer door. Nobody can turn that wheel without taking it off first. Somebody took it off, went out, and hung it back up from outside, through the slit." },
  // the fuses, the plan, the lens
  { n: 8, id: "fuse1", room: ROOM.wash, action: "OPEN THE BOILER'S BOX", info: "something in it still clicks", text: () => "Behind the little door there's a fuse as thick as your thumb, and it's whole. The boiler won't miss it." },
  { n: 9, id: "fuse2", room: ROOM.records, action: "TAKE THE READING LAMP", info: "the one lamp here that isn't rusted through", text: () => "The lamp comes apart in your hands, but the fuse in its foot is whole, and as thick as your thumb." },
  { n: 10, id: "fuse3", room: ROOM.farCell, action: "TAKE THE LANTERN", info: "it hangs over the bed", text: () => "He'd rigged it up out of a dead lamp and a station fuse, and never found a wire with anything in it. The fuse is whole." },
  { n: 11, id: "plan", room: ROOM.records, action: "TAKE THE PLAN", info: "a drawing of the station, on the wall", text: () => "It's a proper plan, in ink, and somebody has been over it in pencil: doors that open from one side, a chute, question marks. You take it off the wall. From now on you can see where you've been, and which ways you haven't taken." },
  { n: 12, id: "lens", room: ROOM.stores, action: "OPEN THE LONG CRATE", info: "a round mark is burnt into its lid, like an eye", text: () => "Straw, and in the straw a lens as wide as your two arms, without a scratch on it. The mark on the lid is the same size. There's a lamp somewhere that has been waiting for it." },
  // and the rest
  { n: 13, id: "knife", room: ROOM.mess, action: "PULL OUT THE KNIFE", info: "it stands in the table", blocked: toSietch, text: (m) => `It's no botanist's: a smuggler left it here in the middle of a board game he was losing, and it's a krys ${send(m, KRYS, 1, "krys knife", "krys knives")}.` },
  { n: 14, id: "bench", room: ROOM.mess, lit: true, action: "LOOK UNDER THE BENCHES", info: "now that there's light", text: (m) => `Twenty-one benches were pushed back. Under one of the other nine lies a smuggler's pouch ${spice(m, 40)}.` },
  { n: 15, id: "tins", room: ROOM.kitchen, action: "OPEN THE TINS", info: "a dozen of them, sealed with wax", blocked: toTrap, text: (m) => `Water. It has been sitting on a shelf in the dark since before the first Fremen, and it's as good as the day they sealed it ${pour(m, 6)}.` },
  { n: 16, id: "plate", room: ROOM.northPassage, action: "TRY THE LOOSE PLATE", info: "it rattles under your hand", text: (m) => `A smuggler thought the same as you. There's a pouch behind it ${spice(m, 60)}.` },
  { n: 17, id: "lantern", room: ROOM.crossing, lit: true, action: "LOOK INTO THE LANTERN", info: "something lies in the glass", text: (m) => `Somebody used the lantern for a letter box. There's no letter, only what it was to pay for ${spice(m, 50)}.` },
  { n: 18, id: "pockets", room: ROOM.lockers, action: "GO THROUGH THE POCKETS", info: "nine lockers still have coats in them", text: (m) => `A button, a comb, half a biscuit, and in the last one a twist of paper with something brown in it. One of them had found out what it does ${spice(m, 30)}.` },
  { n: 19, id: "gun", room: ROOM.darkPassage, action: "TAKE THE DEAD MAN'S GUN", info: "he won't need it", blocked: toSietch, text: (m) => `It has never been fired ${send(m, LASERS, 1, "laser gun")}. You take his pouch as well ${spice(m, 60)}. The end of the string in his lap is clean. It didn't break.` },
  {
    n: 20,
    id: "medicine",
    room: ROOM.infirmary,
    action: "EMPTY THE CABINET",
    info: "bandages, powders, small brown bottles",
    text: (m, rng, rules) => {
      const got = addMenNear(m, pick(rules.west.sick, rng));
      return got ? `Halloran wrote on every bottle what it's for and how much. The sick of your troop at ${got.name} are back on their feet within the week (${got.before} → ${got.after} men).` : "Halloran wrote on every bottle what it's for and how much. You keep them: no troop of yours has anybody sick.";
    },
  },
  { n: 21, id: "seeds", room: ROOM.drying, action: "TAKE THE SEED PACKETS", info: "a drawer full, all of them named", blocked: toSietch, text: (m, rng) => `Most of them are dust. Not all ${send(m, BULBS, pick([1, 2], rng), "bulb")}.` },
  { n: 22, id: "ledge", room: ROOM.outerPassage, action: "SWEEP THE LEDGE", info: "it's red under the slits, not yellow", text: (m) => `The wind has been bringing it in for a thousand years, a grain at a time ${spice(m, 50)}.` },
  { n: 23, id: "filters", room: ROOM.filters, action: "SHAKE OUT THE FILTERS", info: "stand back and hold your breath", text: (m) => `They kept everything out, and everything is still in them. When you can see again it lies on the floor up to your ankles, red ${spice(m, 150)}.` },
  { n: 24, id: "can", room: ROOM.lock, action: "TAKE THE NINTH CAN", info: "eight are gone, one is full", blocked: toTrap, text: (m) => `They took eight and left one, and the one is still full. Whoever stayed behind could have gone after them ${pour(m, 5)}.` },
  { n: 25, id: "grating", room: ROOM.wallPassage, action: "LIFT THE GRATING", info: "there's a hollow under it", text: (m) => `A good place to hide things, until you forget which of the gratings it was ${spice(m, 70)}.` },
  { n: 26, id: "corner", room: ROOM.southCrossing, action: "DIG IN THE CORNER", info: "the sand has been disturbed", text: (m) => `Three smugglers' pouches, tied together. Two of them are empty ${spice(m, 40)}.` },
  { n: 27, id: "shelves", room: ROOM.stores, action: "GO ALONG THE SHELVES", info: "the smugglers were here first", blocked: toSietch, text: (m) => `They took everything that shines. What they left is a box of roots, each in its own paper, asleep ${send(m, BULBS, 1, "bulb")}, and what fell out of their sacks ${spice(m, 30)}.` },
  { n: 28, id: "bed", room: ROOM.farCell, action: "LOOK UNDER THE BED", info: "somebody lived here", blocked: toSietch, text: (m) => `His whole fortune, rolled up in a blanket: a krys ${send(m, KRYS, 1, "krys knife", "krys knives")} and a year of small thefts ${spice(m, 80)}. He never got to spend any of it.` },
  {
    n: 29,
    id: "nest",
    room: ROOM.cell,
    action: "LOOK INTO THE NEST",
    info: "it's at home, and it lets you",
    hidden: (m) => m.u8(at(MOUSE)) < MOUSE_WAY.length,
    blocked: toSietch,
    text: (m, rng) => {
      const got = send(m, BULBS, pick([2, 3], rng), "bulb");
      const p = m.u16(0x1176);
      let more = "";
      if (p >= 2 && p < 0xffff) {
        m.set16(0x1176, p + 1);
        more = ` It has very steady eyes. When you get up again you can hear a little further than before (Paul's power ${p} → ${p + 1}).`;
      }
      return `Seeds, by the hundred, sorted by kind: its people have been carrying them off from the drying room for longer than there have been Fremen. It moves over a little, so that you can reach ${got}. Muad'Dib, the Fremen call it: the one who makes its own water and knows the way.${more}`;
    },
  },
];
export const TAGS = FINDS.slice(0, 8);
export const FUSES = FINDS.filter((f) => f.id.startsWith("fuse"));
const PLAN = FINDS.find((f) => f.id === "plan")!;
const LENS = FINDS.find((f) => f.id === "lens")!;
const has1 = (mem: GameMemory, f: Find) => found(mem, f.n);
/** The plan from the records office is in your hands: the rooms you've seen can be drawn (ui/StationPlan). */
export const hasPlan = (mem: GameMemory) => has1(mem, PLAN);
/** The rooms of the wing something was taken from, and those the mouse has left (for a save from before the gates: stationGates.ts). */
export const roomsFoundIn = (mem: GameMemory): number[] => FINDS.filter((f) => has1(mem, f)).map((f) => f.room);
export const tagsFound = (mem: GameMemory) => TAGS.filter((t) => has1(mem, t)).length;
export const fusesFound = (mem: GameMemory) => FUSES.filter((t) => has1(mem, t)).length;

// ---- the mouse -------------------------------------------------------------

/** Where the mouse is on its way home, and what you see of it. */
export const MOUSE_WAY: readonly { room: number; text: string }[] = [
  { room: ROOM.northPassage, text: "A mouse sits on the rail with its long legs folded, washing its ears: a muad'dib. It looks at you as if you were late. Then it's off, to the left." },
  { room: ROOM.crossing, text: "The mouse is sitting right under the lantern. As soon as it's sure you've seen it, it goes on, down the way behind you." },
  { room: ROOM.records, text: "The mouse sits on a heap of paper with a corner of it between its paws. It has eaten one name out of the list. Then it goes on, down again." },
  { room: ROOM.southCrossing, text: "The mouse is here before you, and it can't have come by any way you know. It goes off to the right, along the wall." },
  { room: ROOM.wallPassage, text: "There's the mouse, a small shadow under the slits. It doesn't wait this time: it slips through under the plates of a buttress, by the way down." },
];
const mouseHere = (mem: GameMemory, room: number) => MOUSE_WAY[mem.u8(at(MOUSE))]?.room === room;
/** The mouse is in this room: its page opens by itself even if you've been here before. */
export const westNews = (mem: GameMemory, room: number) => mouseHere(mem, room);
/** The room's page was read: the mouse goes on to the next one. */
export function westSeen(mem: GameMemory, room: number): void {
  if (mouseHere(mem, room)) mem.set8(at(MOUSE), mem.u8(at(MOUSE)) + 1);
}

// ---- the rooms -------------------------------------------------------------

/** Things in a room there's only something to see of. */
interface Look {
  id: string;
  room: number;
  action: string;
  info: string;
  lit?: boolean;
  text: (mem: GameMemory) => string;
}
const LOOKS: readonly Look[] = [
  { id: "names", room: ROOM.mess, lit: true, action: "READ THE NAMES", info: "scratched into the edge of the table", text: () => "Casque, Maud, Iskan, Halloran, Ferez, Dorrin, Orsi, Anselm, Wen. One at each of the nine places. Next to Wen's somebody else has scratched: “sits down last, gets up first”." },
  { id: "arrows", room: ROOM.crossing, action: "LOOK AT THE MARKS", info: "scratched into the ribs, one beside every way", text: () => "The same mark beside every one of the ways: a circle with a line through it. It's no letter you know. Somebody told the ways apart by it once, or tried to, and stood here for a very long time." },
  {
    id: "roster",
    room: ROOM.lockers,
    action: "READ THE ROSTER",
    info: "nine names by nine empty hooks",
    text: (m) => {
      const left = TAGS.filter((t) => !has1(m, t));
      const posts: Record<string, string> = { casque: "Casque, kitchen", maud: "Maud, wash house", iskan: "Iskan, signal room", halloran: "Halloran, infirmary", ferez: "Ferez, the tanks", dorrin: "Dorrin, the crawler", orsi: "Orsi, drying room", anselm: "Anselm, sand lock" };
      return `“On shift the tag hangs where you work. Off shift it hangs here.” Beside the empty hooks, in the director's small neat hand: ${TAGS.map((t) => posts[t.id]).join("; ")}; Wen, the lamp. And under it, underlined: “Second shift did not come off.”${left.length && left.length < TAGS.length ? ` You still haven't got ${list(left.map((t) => t.id.replace(/^./, (c) => c.toUpperCase())))}.` : ""}`;
    },
  },
  { id: "letters", room: ROOM.records, action: "READ THE LETTERS", info: "a tray of them, stamped, never sent", text: () => "“Dear Mother, the work goes well and we have been told we may not say what it is.” “Dear Lio, do you remember how the house used to knock at night?” “Dear Mother, I sleep very little, but nobody here does.” They're all from the same week." },
  { id: "daybook", room: ROOM.infirmary, action: "READ THE DAY BOOK", info: "Halloran's, open on the desk", text: () => "“Sleeplessness, the whole of second shift. Orsi says something knocks. Dorrin says it knocks back.” A line further down: “I hear it too. I have told them it is the pipes.” And on the last page: “First shift sleeps very well. I have stopped being glad of it.”" },
  { id: "compass", room: ROOM.southCrossing, action: "PICK UP THE COMPASS", info: "brass, half buried", text: () => "A botanist's compass, and it works: the needle swings round and stops dead. It doesn't point north. It points down through the floor and a little to the right, to where the shaft must be. You put it back." },
  { id: "hawk", room: ROOM.wallPassage, action: "LOOK OUT OF A SLIT", info: "something moves out there", text: () => "A desert hawk has built in the slit, out of wire and plant tags. It looks at you with one eye and doesn't get up. Behind it lies the whole desert, and there's nobody in it." },
  { id: "print", room: ROOM.sanded, action: "LOOK AT THE SAND", info: "there's a mark in it", text: () => "One footprint, bare, as sharp as if it had been made this morning. Nothing leads up to it and nothing leads away. It's longer than yours by a hand." },
  { id: "boots", room: ROOM.buried, action: "COUNT THE BOOTS", info: "they stand along the wall", text: () => "Twenty-one pairs, set down side by side with their toes to the wall, laces tucked in. That's the whole of first shift. They left in one night, the logbook says. Nobody goes out into the desert without boots." },
  { id: "marks", room: ROOM.farTower, action: "COUNT THE MARKS", info: "strokes on the wall, in tens", text: () => "Two hundred and eleven. The first ones are cut deep and straight. The last ones have hardly gone through the paint." },
  {
    id: "book",
    room: ROOM.lamp,
    action: "READ WEN'S BOOK",
    info: "it lies under the chair",
    text: () =>
      "“First night. They've gone for help, and I'm to keep the lamp lit so that they can find the way back.” “Night 40. Somebody knocked. I didn't go down.” “Night 122. I thought I saw them. It was only the dunes.” “Night 211. The lens has cracked. There's a spare one in the stores. I'll go and get it when I've had a rest.”",
  },
  { id: "wall", room: ROOM.farCell, action: "READ THE WALL", info: "he wrote on it with a nail", text: () => "“Three days. The string is gone. I tied it to the first door myself.” And lower down, where a man would write who was sitting on the floor: “There's somebody in here who is better at this than I am.”" },
];

/** The rooms' pages: the first time, when you come back, and what light adds. */
interface Page {
  first: (mem: GameMemory) => string;
  again: (mem: GameMemory) => string;
}
const PAGES: Record<number, Page> = {
  [ROOM.corridor]: {
    first: (m) =>
      hasWest(m, W_HALL)
        ? "This is where the station goes on. From outside you saw how far its wall runs to the west: all of that lies behind this corridor. Iron ribs, iron plates, and a floor with a line on the wall above it to show how deep the sand was. The quarters are at its left end. A stair goes up in the far wall, into the dark, and behind you another goes down to where a little daylight comes from."
        : "This is where the station goes on. From outside you saw how far its wall runs to the west: all of that lies behind this corridor, and the desert got there first. It has come down the stair in the far wall like a river, and up the one behind you, and what's left is a path along the front, as wide as a man, to the quarters at the left end. The stairs are there, under it. You can see the top two steps.",
    again: (m) => !hasWest(m, W_HALL) ? "The west corridor, and the sand in it. Only the path to the quarters is free, on the left; the hall is to the right." : `The west corridor${lit(m) ? ", lamps burning along it as far as the quarters" : ", as dark as the rest"}. The quarters are to the left, the gate hall to the right. Up it goes to where they lived, down to the passage behind the front wall.`,
  },
  [ROOM.mess]: {
    first: () => "Long tables under a low iron roof, and benches for thirty. Twenty-one places have been cleared and wiped. Nine are still laid: plate, cup, spoon, and the plates have rusted to the table. A doorway in the far wall leads on, and a passage goes off to the left.",
    again: (m) => `The mess hall, with its nine places laid.${lit(m) ? " In the light of the lamps you can see that somebody scratched something into the edge of the table at each of them." : " It's too dark to see what's under the benches."}`,
  },
  [ROOM.kitchen]: {
    first: () => "Pots as big as barrels, hung up by size, and a stove that was banked for the morning. There's still bread in the oven. It rings when you knock on it. A low door on the left smells of soap.",
    again: () => "The kitchen. Nobody has come down for breakfast.",
  },
  [ROOM.northPassage]: {
    first: () => "A passage: iron ribs, iron plates, and a rail along the wall at the height of your hip. The rail has been worn bright by hands in the dark. It looks exactly like the last one.",
    again: () => "A passage with a bright rail. You think you've been here before.",
  },
  [ROOM.wash]: {
    first: (m) => `Stone troughs in a row, a boiler, and a line of washing right across the room: thirty shirts, gone as thin as cobweb. They washed in here, with water, and let it run away.${fremenWith(m).length ? ` ${list(fremenWith(m))} ${fremenWith(m).length === 1 ? "looks" : "look"} at the drain in the floor for a long time.` : ""} There's a doorway at each end.`,
    again: () => "The wash house. The shirts stir as you go past, and settle again.",
  },
  [ROOM.crossing]: {
    first: (m) =>
      `Four ways meet under an iron lantern with nothing in it. Each of them looks like the one you came by. Somebody has scratched marks into the ribs.${hasWest(m, W_TOWER) ? "" : " One of them doesn't look like the others any more: across the way on the left there are lockers and crates and half a door, piled up to a man's chest, and behind them burns a small hard light that never came out of this station. “Not one step closer,” somebody calls. You know that accent. It's from Giedi Prime."}`,
    again: (m) => !hasWest(m, W_TOWER) ? "The crossing under the lantern: up to the lockers, down to the records, right to where they ate. On the left the Harkonnens sit behind their barricade, in front of the tower. There's a gun in the slot, and it follows you as far as it can." : `The crossing under the lantern: up to the lockers, down to the records, left to a tower, right to where they ate.${lit(m) ? " The lantern swings a little, though there's no wind in here." : ""}`,
  },
  [ROOM.lockers]: {
    first: () => "Thirty lockers, and beside the way down a board with thirty hooks. Twenty-one brass tags hang on it in three straight rows. Nine hooks are empty.",
    again: (m) => (hasWest(m, W_KEY) ? (hasWest(m, W_REST) ? "The board hangs open like a door, with thirty tags on it. Second shift is off." : "The board hangs open like a door. One hook is still empty: Wen's.") : `The board with the tags. Nine hooks are empty${tagsFound(m) ? `, and you have ${count(tagsFound(m), "tag")} in your pocket` : ""}.`),
  },
  [ROOM.records]: {
    first: () => "Cabinets to the ceiling, all of their drawers pulled out, and paper over the floor up to your knees. Somebody went through a hundred years of it in one night, looking for a single line. They found it: the drawer that's left shut has been nailed. It's empty. There's a way on in the far wall, and one down behind you.",
    again: () => "The records office. It rustles. You tell yourself it's you.",
  },
  [ROOM.tower]: {
    first: (m) => `The passage comes out at the foot of a round tower: the near one, the one that looks over the wall. The Harkonnens' blankets are still on the stair, and a pot with something in it. An iron stair winds up along it, and another goes down into the cool. By the stair stands a steel cabinet with its door hanging open. ${lit(m) ? "It hums." : "“WEST LINE”, it says, and there are three sockets in it for fuses as thick as your thumb, all three empty."} On the left ${lit(m) ? "a steel door stands open under a green lamp." : "there's a steel door with no handle and a dead lamp over it, like the one in the gate hall."}`,
    again: (m) => (lit(m) ? "The foot of the near tower. The cabinet hums, and the steel door on the left stands open. Up is the signal room, down are the tanks." : `The foot of the near tower. The cabinet wants three fuses${fusesFound(m) ? ` (you have ${fusesFound(m)})` : ""}, and the steel door on the left wants the cabinet.`),
  },
  [ROOM.signal]: {
    first: (m) => `A round room at the top of the tower, windows all the way round, sanded blind. A transmitter fills half of it. ${lit(m) ? CALL : "It's dead, and so is every needle on it. The line that feeds it comes up from the cabinet at the tower's foot."}`,
    again: (m) => (!lit(m) ? "The signal room. The transmitter is dead: it hangs on the west line." : hasWest(m, W_CALL) ? "The signal room. The set is warm, and it's quiet now. It hears everything there is between here and the poles." : CALL),
  },
  [ROOM.darkPassage]: {
    first: () => "The steel door leads into a passage that stays dark. The lamps are all there, one on every rib, and every one of them has been smashed. A man sits against the wall with a ball of string in his lap: a smuggler, by his coat, and dead for fifty years. The string runs off along the floor, the way you came, for three steps. Then it stops. In the middle of the floor there's a chute, polished by sacks, that goes down into nothing. You'd get down there. You wouldn't get back up.",
    again: (m) => `The dark passage, and the man with his ${has1(m, FINDS[19]) ? "string" : "string and his gun"}. Up is the infirmary, left the drying room. The chute in the floor only goes down.`,
  },
  [ROOM.drying]: {
    first: () => "Plants hang from the ceiling in bunches, a thousand of them, head down, in rows, and every one has kept its colour. It's the only room in the station that smells of anything. There are labels, in a round and careful hand: what it was, where it grew, who found it. A way leads on to the left, and one down.",
    again: () => "The drying room. The rows of flowers don't stir.",
  },
  [ROOM.infirmary]: {
    first: () => "Four beds, made, with the corners folded in. A desk with a lamp, a day book, a cabinet with a red mark on its door. Nobody lay here on the last night. There was somebody up all the same: the chair is pushed back.",
    again: () => "The infirmary. The beds are made. The only way is back.",
  },
  [ROOM.tanks]: {
    first: (m) => `It's cool down here. Six glass tanks stand in two rows, as high as your chest, full of sand. In five of them the sand is as still as sand is. In the sixth it moves. They kept the little makers here, dry, and dry they'll sleep for as long as there's a desert.${fremenWith(m).length ? ` ${list(fremenWith(m))} ${fremenWith(m).length === 1 ? "puts a hand" : "put their hands"} flat on the glass.` : ""} The stair up is the only way out.`,
    again: (m) => (hasWest(m, W_MAKERS) ? "The six tanks. The sand is still in all of them now." : "The six tanks. In the sixth the sand still moves, slowly, like something turning over in its sleep."),
  },
  [ROOM.outerPassage]: {
    first: () => "This one runs along the inside of the front wall. Daylight falls through slits no wider than a hand, and the wind has been bringing the desert in through them for longer than there have been Fremen to see it. The passage goes on to the left. A stair in the wall leads back up to the corridor.",
    again: () => "The passage behind the front wall. Stripes of daylight lie across the sand.",
  },
  [ROOM.crawler]: {
    first: () => "A hall as big as the hangar, and up to its windows in sand the great-grandmother of every harvester there is: the botanists' own crawler, on eight wheels, each of them taller than you. The mouth of the chute is in the roof. You won't get back up there. There's a way to the left, and one down.",
    again: (m) => (hasWest(m, W_CRAWLER) ? "The crawler bay, with a hole in the sand the size of a crawler." : "The crawler bay. The old crawler sits in the sand up to its windows and looks at the door."),
  },
  [ROOM.filters]: {
    first: () => "The station breathed through this room. Frames of cloth stand one behind the other, each as tall as three men, and every one of them is packed solid. Four ways go off between them, and the air is quite still.",
    again: (m) => `The filter room.${has1(m, FINDS[23]) ? " It breathes again, a little: there's a draught from the left that smells of the desert." : " The frames stand there like a row of shut eyes."}`,
  },
  [ROOM.lock]: {
    first: () => "Two round doors with a wheel on each, and a bare room between them, for shaking the desert out of your clothes. The inner one stands open. The outer one, on the left, opens too, but only from here: it shuts behind you, and you'd have to walk round to the gate. On the wall there are pegs for nine water cans, and eight of them are empty.",
    again: () => "The sand lock. Left is the desert. The door only opens from inside, so you'd come back in by the gate.",
  },
  [ROOM.farTower]: {
    first: (m) => `The far tower: the one that was only a shadow in the haze when you first saw the station. The stair up is ${hasWest(m, W_KEY) ? "barred by an iron gate, and the key from behind the board turns in it as if it had been used yesterday" : "barred by an iron gate. The lock on it has been oiled, and it's shut"}. Beside it somebody has cut marks into the wall, in tens.`,
    again: (m) => (hasWest(m, W_KEY) ? "The far tower. The gate stands open, and the stair goes up to the lamp." : "The far tower. The iron gate on the stair wants its key."),
  },
  [ROOM.lamp]: {
    first: () => "A round room made of glass, under the whole of the sky, and in the middle a lamp as tall as a man with a mirror behind it. There's a chair beside the lamp, and somebody is in it. The dry air has kept everything: the coat, the hair, the hand on the switch, the brass tag on its string. Wen was the youngest of the nine.",
    again: (m) =>
      hasWest(m, W_LAMP)
        ? "The lamp turns, and its light walks out over the dunes and comes back."
        : hasWest(m, W_REST)
          ? "The lamp room. The chair is empty, and from up here you can see all the way to where they went."
          : "The lamp room, and Wen in the chair, with a hand on the switch.",
  },
  [ROOM.wallPassage]: {
    first: () => "Behind the wall again, or still. Every few steps a buttress leans in from outside and makes the passage narrower. Sand, a stripe of light, sand. In one of the buttresses a plate has been bent back, down by the floor.",
    again: () => "The passage behind the wall. There's a way down into one of the buttresses.",
  },
  [ROOM.southCrossing]: {
    first: () => "Four ways meet here too, and there's no lantern to tell this crossing from the other: only the sand. Up it goes back into the dark, to where the paper is.",
    again: () => "The crossing with the sand in it: up to the records, right along the wall, left to where the sand gets deeper.",
  },
  [ROOM.sanded]: {
    first: (m) => `The desert has come in here and stayed. ${hasWest(m, W_DUG) ? "It has been dug aside, and the passage goes on to the left between two walls of it." : "The sand climbs from right to left until it meets the roof. Put your ear to it and there's a hollow sound: the passage goes on behind it."} On the near side a buttress stands open, down three steps.`,
    again: (m) => (hasWest(m, W_DUG) ? "The sanded passage. There's a way through to the left now." : "The sanded passage. To the left the sand goes up to the roof."),
  },
  [ROOM.buried]: {
    first: (m) => `A passage that hasn't seen a slit of daylight since the sand closed over it. ${hasWest(m, W_DUG) ? "On the right the way is dug free." : "On the right the sand fills it to the roof."} Along the wall stand boots, a long row of them.`,
    again: (m) => `The buried passage, and the row of boots.${hasWest(m, W_DUG) ? "" : " On the right there's only sand."}`,
  },
  [ROOM.stores]: {
    first: () => "Shelves to the ceiling, every one with a label and nearly all of them bare: the smugglers have been through here with sacks. They left what was heavy, and what said GLASS.",
    again: () => "The stores. The labels are the only thing left on most of the shelves.",
  },
  [ROOM.cell]: {
    first: (m) => `You crawl through, and stand up inside one of the buttresses: three iron walls that lean together over your head, a slit, a square of light on the sand.${m.u8(at(MOUSE)) < MOUSE_WAY.length ? " There's a nest in the corner, lined with paper. It's empty. Whoever lives here is out." : " And there it is, in a nest in the corner lined with paper: the mouse, at home, with its paws folded."}`,
    again: (m) => `Inside the buttress.${m.u8(at(MOUSE)) < MOUSE_WAY.length ? " The nest in the corner is empty." : " The mouse looks up from its nest, and goes on with what it was doing."}`,
  },
  [ROOM.farCell]: {
    first: () => "Another buttress, and somebody lived in this one: a bed made out of sacks, a dead lantern, a tin plate. He stood something heavy against the opening from inside, every night. It's been pushed aside.",
    again: () => "The smuggler's den. You'd sleep badly in here.",
  },
};
const CALL = "The set has been waiting for the line to come back, and it goes on with what it was doing. It's a man's voice, very tired, and it says the same thing over and over: “This is the west wing. There are nine of us on shift. The doors have shut, and we can't get them open. Is anybody there?” It was sending that before the first harvester came to Arrakis.";

/** A room that still has something small in it that can be seen by now, for the talk over a meal. */
const stillThere = (mem: GameMemory): string | null => {
  const f = FINDS.find((x) => !has1(mem, x) && (lit(mem) || !x.lit) && !x.hidden?.(mem));
  return f ? WEST_NAMES[f.room] : null;
};

/** What a place's store holds, in its order. */
const STOCK: readonly (readonly [string, string])[] = [["harvester", "harvesters"], ["ornithopter", "ornithopters"], ["krys knife", "krys knives"], ["laser gun", "laser guns"], ["weirding module", "weirding modules"], ["atomic", "atomics"], ["bulb", "bulbs"]];
const c = (id: WestChoiceId, action: string, info: string, blocked: string | null = null): StationChoice => ({ id, action, info, blocked });

/** The Harkonnens nearest to the station that you don't know everything of yet. */
const listenTarget = (mem: GameMemory, world?: StationWorld): LocationRec | null =>
  byDistance(
    mem,
    locations(mem).filter((l) => !(l.status & 0x80) && !isPackPlace(l) && harkonnenHeld(mem, l) && !knowsAll(mem, l, world?.done)),
  )[0] ?? null;

/** What there is in a room of the wing (`first`: you've never been here), or null for any other room. */
export function westVisit(mem: GameMemory, rules: StationRules, room: number, first: boolean, world?: StationWorld): { text: string; choices: StationChoice[] } | null {
  const page = PAGES[room];
  if (!page) return null;
  const on = lit(mem);
  const r = rules.west;
  const choices: StationChoice[] = [];
  let text = usePage(mem, rules, room) ?? (first ? page.first(mem) : page.again(mem));
  if (mouseHere(mem, room)) text += ` ${MOUSE_WAY[mem.u8(at(MOUSE))].text}`;

  // the room's own business first
  switch (room) {
    case ROOM.lockers:
      if (!hasWest(mem, W_KEY)) {
        const n = tagsFound(mem);
        choices.push(c("tags", "HANG UP THE TAGS", `${n} of ${TAGS.length}: Wen's, the ninth, is up at the lamp`, n < TAGS.length ? `you have ${n} of the ${TAGS.length}: they hang where their owners worked` : null));
      }
      break;
    case ROOM.tower:
      if (!on) {
        const n = fusesFound(mem);
        choices.push(c("fuses", "PUT IN THE FUSES", "the west line: light in this wing, and its steel doors", !has(mem, F_POWER) ? "there's nothing behind it yet: the generator is in the hangar" : n < FUSES.length ? `it takes ${FUSES.length}, and you have ${n || "none"}: there must be some left in the rooms around` : null));
      }
      break;
    case ROOM.signal:
      if (on && !hasWest(mem, W_CALL)) choices.push(c("callOff", "SWITCH THE CALL OFF", "somebody has heard it now"));
      if (on && hasWest(mem, W_CALL)) {
        const days = wait(mem, SIGNAL_AT);
        const rest = days ? `the set has to cool down, ${again(days)}` : null;
        const l = listenTarget(mem, world);
        choices.push(
          c("listen", "LISTEN TO THE HARKONNENS", l ? `what they say to each other at ${l.name}: their men and what they have` : "", rest ?? (l ? null : "there's nothing on your map they could tell you anything new about")),
          c("speak", "SPEAK TO YOUR PEOPLE", `Paul's voice in every sietch: motivation up by ${range(r.voice)} for every troop of yours`, rest),
        );
      }
      break;
    case ROOM.tanks:
      if (!hasWest(mem, W_MAKERS)) choices.push(c("makers", "LET THEM DOWN THE PIPE", `into the deep sand under the station: its spice density goes up by ${range(r.makers)}`, has2(mem, F2_PIPE) ? null : "it's the third pipe in the cistern that goes there, and it's choked"));
      break;
    case ROOM.crawler:
      if (!hasWest(mem, W_CRAWLER)) choices.push(c("crawler", "DIG OUT THE CRAWLER", "a harvester for the station", hands(mem, rules)));
      break;
    case ROOM.sanded:
    case ROOM.buried:
      if (!hasWest(mem, W_DUG)) choices.push(c("dig", "DIG THROUGH THE SAND", "it opens the passage behind the wall, all the way", hands(mem, rules)));
      break;
    case ROOM.lamp:
      if (!hasWest(mem, W_REST)) choices.push(c("layToRest", "LAY WEN TO REST", "the watch is over"));
      if (!hasWest(mem, W_LAMP)) choices.push(c("lens", "MEND THE LAMP", "its lens has cracked", !hasWest(mem, W_REST) ? "Wen's hand is still on the switch" : !has1(mem, LENS) ? "it wants a new lens: there's a spare one in the stores" : !on ? "there's no current up here: that's the west line, in the cabinet by the near tower" : null));
      else {
        const days = wait(mem, LAMP_AT);
        choices.push(c("bringIn", "BRING THEM IN", `people who saw the light: ${range(r.lamp)} men for your closest troop`, days ? `nobody has seen it yet, ${again(days)}` : null));
      }
      break;
  }
  choices.push(...useChoices(mem, rules, room));
  for (const f of FINDS) if (f.room === room && !has1(mem, f) && (on || !f.lit) && !f.hidden?.(mem)) choices.push(c(`find-${f.id}`, f.action, f.info, f.blocked?.(mem) ?? null));
  for (const l of LOOKS) if (l.room === room && (on || !l.lit)) choices.push(c(`look-${l.id}`, l.action, l.info));
  return { text, choices };
}

/** Do one of the wing's choices (already checked: it isn't blocked): what happened, or null when it isn't one of them. */
export function westDo(mem: GameMemory, rules: StationRules, id: string, deed: (d: Deed) => string, rng: Rng, world?: StationWorld): string | null {
  const r = rules.west;
  const byRobot = byRobotNow(mem, rules);
  if (id.startsWith("look-")) return LOOKS.find((l) => `look-${l.id}` === id)?.text(mem) ?? null;
  const f = FINDS.find((x) => `find-${x.id}` === id);
  if (f) {
    const said = f.text(mem, rng, rules);
    setFound(mem, f.n);
    const n = tagsFound(mem);
    if (TAGS.includes(f)) return `${said} ${n === TAGS.length ? "That's the eighth: only Wen's is missing now. The board is in the locker room." : `(${n} of ${TAGS.length}.)`}`;
    if (FUSES.includes(f)) return `${said} (${fusesFound(mem)} of ${FUSES.length} for the cabinet at the tower's foot.)`;
    return said;
  }
  const used = useDo(mem, rules, id, deed, rng, stillThere(mem));
  if (used !== null) return used;
  switch (id as WestChoiceId) {
    case "fuses":
      raiseWest(mem, W_LINE);
      return "One, two, three, and each goes home with a click like a tongue. For a moment there's nothing. Then a lamp comes on over the stair, and another in the passage behind you, and another, further and further off, until the whole wing is lit and you can see how big it is. On the left the steel door has let go of its frame.";
    case "tags":
      raiseWest(mem, W_KEY);
      return "You hang them up one after the other, each on its own hook. At the eighth the board gives a click and swings out from the wall like a door. Behind it hangs a key, oiled and wrapped in paper: “Far tower. For whoever goes up to tell Wen.” The ninth hook stays empty.";
    case "callOff":
      raiseWest(mem, W_CALL);
      return "The voice stops in the middle of a word. You'd never have thought a room could get so quiet. “We heard you,” you say, into the microphone, for what it's worth, and you let it go out.";
    case "listen": {
      const l = listenTarget(mem, world)!;
      const got = lookInto(mem, l);
      if (world) learnIntel(world.done, l.n, mem.u16(2));
      later(mem, SIGNAL_AT, daysWith(mem, rules, "guards", r.signal));
      const stock = got.stock.map((s) => count(s.n, ...(STOCK[PLACE_EQUIPMENT.indexOf(s.name)] ?? ([s.name, s.name] as const))));
      return `They talk all night, and they talk like men who think nobody can hear them. At ${l.name} there ${got.men === 1 ? "is one man" : `are ${got.men} men`} in ${count(got.troops, "troop")}${got.hidden ? ` (${got.hidden === got.troops ? "well hidden" : `${got.hidden} of them hidden`})` : ""}${stock.length ? `, and in the stores ${list(stock)}` : ", and the stores are empty"}. It's all on your map now.`;
    }
    case "speak": {
      const n = pick(r.voice, rng);
      allMotivationUp(mem, n);
      later(mem, SIGNAL_AT, daysWith(mem, rules, "guards", r.signal));
      return `You don't say much. In every sietch they stop what they're doing and stand round the set, and nobody touches it, and when it's over they go back to work and don't talk about it (motivation up by ${n} for every troop of yours).`;
    }
    case "makers": {
      raiseWest(mem, W_MAKERS);
      const was = mem.u8(SLOT_DS + 0x12);
      const now = Math.max(was, Math.min(0xfa, was + pick(r.makers, rng)));
      mem.set8(SLOT_DS + 0x12, now);
      mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) | 0x40);
      const with_ = fremenWith(mem);
      return `You carry the sand down in buckets, and the water with it, and pour. For a while you can hear them in the pipe, a sound like leather on stone, and then you can't. ${with_.length ? `“Now it's a desert,” ${with_[0]} says.` : "It's what Ferez kept them for."} Spice density at the station: ${was} → ${now}.`;
    }
    case "crawler":
      raiseWest(mem, W_CRAWLER);
      give(mem, SELF, HARVESTERS, 1);
      return `${byRobot ? "The robot clears the sand away with its arms, like a man coming up out of water." : "They dig for a night and half a day."} When the wheels are free ${byRobot ? "it bends down and listens at the engine" : "somebody climbs into the cab, for the joke of it, and presses the button"}. It coughs, and coughs, and catches. They built well, the botanists. It's a harvester like any other now, and it's the station's.${robotWorked(mem, rules)}`;
    case "dig":
      raiseWest(mem, W_DUG);
      return `${byRobot ? "The robot walks into the sand as if it were a curtain. A long time later there's a knock from the other side." : "They pass the sand back in their cloaks, from hand to hand, and tip it out through the slits. Towards evening somebody's arm goes through into empty air."} The passage behind the wall is open from end to end.${robotWorked(mem, rules)}`;
    case "layToRest": {
      raiseWest(mem, W_REST);
      const with_ = fremenWith(mem);
      return `You carry Wen down yourself. There's hardly any weight to it. You find a place outside, by the lock, where the wind has left the sand smooth. ${with_.length ? `${with_[0]} says the words for one who kept the watch.` : "You don't know what they'd have said, so you say how many nights it was."} Then you go and hang the ninth tag on its hook. Second shift is off.${deed("wen")}`;
    }
    case "lens":
      raiseWest(mem, W_LAMP);
      later(mem, LAMP_AT, r.nights);
      return `The new lens slides into its frame as if it had been cut yesterday. You put your hand on the switch, where Wen's was. There's a hum, and then the light walks out over the dunes, further than you can see, and round, and comes back.${deed("lamp")} Somebody will see it.`;
    case "bringIn": {
      const got = addMenNear(mem, pick(r.lamp, rng));
      later(mem, LAMP_AT, r.nights);
      if (!got) return "They come in the morning, out of every direction, and there's no troop of yours to take them in. They drink, and thank you, and go on.";
      return `In the morning they're sitting at the foot of the tower with their packs, and none of them knows any of the others. They'd all seen a light. They go with your troop at ${got.name} (${got.before} → ${got.after} men).`;
    }
  }
  return null;
}

/** What's ready in the wing, for the map's card. */
export function westStatus(mem: GameMemory): string[] {
  const out: string[] = [];
  const say = (name: string, days: number) => out.push(`${name} ${days ? (days <= 1 ? "tomorrow" : `in ${days} days`) : "ready"}`);
  if (hasWest(mem, W_CALL)) say("signal room", wait(mem, SIGNAL_AT));
  if (hasWest(mem, W_LAMP)) {
    const days = wait(mem, LAMP_AT);
    out.push(days ? `the lamp burns` : "somebody has seen the lamp");
  }
  out.push(...useStatus(mem));
  return out;
}
