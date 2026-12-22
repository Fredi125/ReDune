/**
 * The pictures of the old station's west wing (hdStation.ts, engine/
 * stationWest.ts): a slot for every room, `HD/STATION/<SLOT>.PNG`.
 *
 * Nobody has to paint twenty-seven of them. Many rooms there are meant to look
 * like the last one, so a room without a picture of its own takes another
 * slot's (`like`), mirrored and in another tone: one passage, one crossing,
 * one way behind the wall and one buttress go a long way. Those that have
 * something of their own in them (`main`) are worth painting first; before
 * that they show the station's gate hall and gallery, or a room of the
 * profile that has their shape.
 *
 * With the west line on, the lamps are lit in whatever picture a room has
 * (`<SLOT>ON` when it's painted).
 *
 * Six of them have a second look for when your people have put them back into
 * use (engine/stationUse.ts): `<SLOT>INUSE`. Nobody is painted into it: while
 * a troop of yours is at the station the profile's Fremen are drawn over it
 * (`lived.people`), and when they've gone it's the same room, empty.
 *
 * What the ways say is what the compass does (stationLayout.ts): up is in the
 * far wall, left and right are at the edges, down is behind the viewer. The
 * tests hold them together.
 */
import { ROOM } from "../engine/stationLayout";
import { U_CHARTS, U_DRILL, U_MESS, U_SCHOOL, U_SICK, U_STOVE } from "../engine/stationUse";
import type { StationLamps, StationPerson, StationSlotInfo } from "./hdStation";

export type WestRoomSlot =
  | "CORRIDOR"
  | "MESS"
  | "KITCHEN"
  | "PASSAGE"
  | "WASH"
  | "CROSSING"
  | "LOCKERS"
  | "RECORDS"
  | "TOWER"
  | "SIGNAL"
  | "DARKWAY"
  | "DRYING"
  | "INFIRMARY"
  | "TANKS"
  | "OUTER"
  | "CRAWLER"
  | "FILTERS"
  | "LOCK"
  | "FARTOWER"
  | "LAMP"
  | "WALLWAY"
  | "SANDCROSS"
  | "SANDWAY"
  | "BOOTS"
  | "STORES"
  | "BUTTRESS"
  | "DEN";
/** The rooms with a look for when they're in use. */
export type UsedSlot = "MESS" | "KITCHEN" | "INFIRMARY" | "CRAWLER" | "DRYING" | "RECORDS";
export type WestSlot = WestRoomSlot | `${WestRoomSlot}ON` | `${UsedSlot}INUSE` | "LAMPREST" | "CRAWLEROUT" | "SANDWAYOPEN";

type Tone = { colour: number; light: number; tint: [number, number, number] };
const RUST: [number, number, number] = [1.08, 0.86, 0.66];
const DAMP: [number, number, number] = [0.86, 1, 0.98];
const DEAD: [number, number, number] = [1.05, 0.94, 0.78];
const SAND: [number, number, number] = [1.1, 1, 0.86];
const DUSK: [number, number, number] = [0.84, 0.92, 1.06];

/** A room that takes another slot's picture until it has its own. */
const like = (slot: string, flip = false, tone: Partial<Tone> = {}) => ({ slot: slot as StationSlotInfo["slot"], flip, colour: 1, light: 1, tint: [1, 1, 1] as [number, number, number], ...tone });

/** Lamps along the ceiling, `n` of them. */
const along = (n: number, y = 28, reach = 46, power = 1.2): StationLamps => ({
  ambient: 1.14,
  lamps: Array.from({ length: n }, (_, i) => [Math.round((320 * (i + 0.5)) / n), y, reach, power, "warm", 1.4] as const),
});
/** One lamp over the middle. */
const middle = (y: number, reach = 90, power = 1.3): StationLamps => ({ ambient: 1.12, lamps: [[160, y, reach, power, "warm", 2]] });

interface WestSpec {
  slot: WestRoomSlot;
  name: string;
  room: number;
  where: string;
  about: string;
  ways: string;
  /** it has something of its own in it: worth painting before the others */
  main?: true;
  like?: StationSlotInfo["like"];
  standIn?: StationSlotInfo["standIn"];
  /** the lamps, and what's new to see, once the west line is on */
  lit?: StationLamps & { shows: string };
}

const SPECS: WestSpec[] = [
  {
    slot: "CORRIDOR",
    name: "West corridor",
    room: ROOM.corridor,
    main: true,
    where: "left of the gate hall, on the way to the quarters",
    about: "a long low corridor of rusted iron ribs and riveted plates seen from the side, so that it runs across the whole picture, just wide enough for two men; a drift of sand swept against the foot of the far wall a very long time ago; torn, dusty cloths hanging from the pipes, and round iron plates riveted into the wall that nobody can say the use of; one lamp in an iron cage beside the stair, dead for centuries; a little daylight comes from behind the viewer",
    ways: "The corridor goes on at the left edge and at the right edge; in the middle of the far wall a narrow iron stair leads up into the dark.",
    like: like("GALLERY", true, { colour: 0.9, light: 0.95 }),
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.42, light: 0.8, tint: RUST },
    lit: { ...along(4), shows: "caged yellow lamps burn along the ceiling from one end to the other, and one more at the top of the stair" },
  },
  {
    slot: "MESS",
    name: "Mess hall",
    room: ROOM.mess,
    main: true,
    where: "up the stair from the west corridor",
    about: "a low mess hall with long iron tables and benches for thirty: most places have been cleared and wiped, but at the nearest table nine are still laid, each with a plate, a cup and a spoon, the plates rusted fast to the table; a krys knife stands upright in the tabletop beside a board game left half played, its marbles and pieces still where they stood",
    ways: "A doorway in the middle of the far wall leads on; a dark passage opens at the left edge.",
    standIn: { sal: "PALACE", section: 0x26, colour: 0.12, light: 1.05, tint: RUST },
    lit: { ...along(3), shows: "caged yellow lamps burn low over the tables, and in their light names can be seen scratched into the edge of the table at the nine places" },
  },
  {
    slot: "KITCHEN",
    name: "Kitchen",
    room: ROOM.kitchen,
    where: "up from the mess hall",
    about: "the station's kitchen: iron pots as big as barrels hanging in a row by size, a long black stove banked for a morning that never came, a loaf turned to stone in the open oven, shelves with a dozen sealed tins, a brass tag on a hook beside the stove",
    ways: "A low door at the left edge leads on. The way back is behind the viewer.",
    standIn: { sal: "PALACE", section: 0x15, colour: 0.16, light: 0.8, tint: RUST },
    lit: { ...along(2, 24, 60), shows: "two caged yellow lamps burn over the stove, and every pot has a rim of light" },
  },
  {
    slot: "PASSAGE",
    name: "Passage",
    room: ROOM.northPassage,
    main: true,
    where: "left of the mess hall",
    about: "a plain passage of rusted iron ribs and riveted plates seen from the side, so that it runs across the whole picture: no door, no window, nothing to tell it from any other, only a handrail along the far wall at the height of a hip, worn bright by hands in the dark, and one plate that doesn't sit quite right",
    ways: "The passage goes on into the dark at the left edge and at the right edge.",
    like: like("GALLERY", false, { colour: 0.8, light: 0.82, tint: RUST }),
    standIn: { sal: "PALACE", section: 0x5d, colour: 0.35, light: 0.65, tint: RUST },
    lit: { ...along(3), shows: "a caged yellow lamp burns on every second rib" },
  },
  {
    slot: "WASH",
    name: "Wash house",
    room: ROOM.wash,
    where: "left of the kitchen",
    about: "a wash house: stone troughs in a row, an iron mangle, a rusted boiler with a small open door, and across the whole room a line of washing that nobody took down, thirty shirts gone as thin and grey as cobweb",
    ways: "A doorway at the right edge leads to the kitchen, another at the left edge leads on.",
    standIn: { sal: "PALACE", section: 0x3a, colour: 0.14, light: 0.85, tint: DAMP },
    lit: { ...along(2, 30, 60), shows: "two caged yellow lamps burn behind the shirts and shine through them" },
  },
  {
    slot: "CROSSING",
    name: "Crossing",
    room: ROOM.crossing,
    main: true,
    where: "where four ways meet, left of the first passage",
    about: "a small square hall of rusted iron ribs where four passages meet, each of them looking exactly like the others, with an empty iron lantern hanging on a chain in the middle and beside each passage one strange mark scratched into the iron, a circle with a line through it, like no letter",
    ways: "Three identical dark passages lead on: one in the middle of the far wall, one at the left edge, one at the right edge. The fourth is behind the viewer.",
    like: like("GATE", true, { colour: 0.75, light: 0.75, tint: RUST }),
    standIn: { sal: "HARK", section: 0xa6, colour: 0.5, light: 0.7, tint: RUST },
    lit: { ...middle(40), shows: "a yellow light burns in the lantern, and all three passages have a lamp far down them" },
  },
  {
    slot: "LOCKERS",
    name: "Locker room",
    room: ROOM.lockers,
    main: true,
    where: "up from the crossing",
    about: "a locker room: thirty narrow iron lockers along the walls, some with old coats still in them, and in the middle of the far wall a wooden board with three rows of ten hooks, a small brass tag on twenty-one of them and nine hooks empty, with a list of names in small neat writing beside it",
    ways: "A doorway at the right edge leads on. The way back is behind the viewer.",
    standIn: { sal: "PALACE", section: 0x39, colour: 0.14, light: 0.85, tint: RUST },
    lit: { ...along(2, 26, 64), shows: "a caged yellow lamp burns right over the board, and the brass tags shine" },
  },
  {
    slot: "RECORDS",
    name: "Records office",
    room: ROOM.records,
    where: "down from the crossing",
    about: "a records office after somebody has gone through all of it in one night: filing cabinets to the ceiling with every drawer pulled out, yellow paper over the floor up to the knees, one drawer nailed shut, a reading lamp on a desk, and on the wall a large ink plan of the station with pencil marks on it",
    ways: "A doorway in the middle of the far wall leads on. The other way is behind the viewer.",
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.35, light: 0.8, tint: DEAD },
    lit: { ...middle(26), shows: "a caged yellow lamp burns under the ceiling, and the paper glows" },
  },
  {
    slot: "TOWER",
    name: "Foot of the tower",
    room: ROOM.tower,
    main: true,
    where: "left of the crossing: the near round tower",
    about: "the inside of a round iron tower at its foot, high and rusted, with an iron stair winding up along the wall, narrow slits with daylight far above, a grey steel cabinet standing open beside the stair with three empty sockets for thick fuses, and a second stair going down through the floor in the foreground",
    ways: "The iron stair in the far wall winds up; at the left edge a steel door with no handle and a dead lamp over it, shut; at the right edge the passage back.",
    standIn: { sal: "HARK", section: 0xa7, colour: 0.45, light: 0.8, tint: RUST },
    lit: { ...middle(18, 110), shows: "caged lamps burn up along the winding stair, the cabinet has three thick fuses in it and hums, and the steel door on the left stands open under a small green lamp" },
  },
  {
    slot: "SIGNAL",
    name: "Signal room",
    room: ROOM.signal,
    main: true,
    where: "at the top of the near tower",
    about: "a round room at the top of an iron tower with windows all the way round, sanded blind so that only a dull glow comes in, and an ancient transmitter that fills half the room: banks of dials, coils, brass switches, a microphone on a stalk with a brass tag tied to it and an empty chair in front of it",
    ways: "The stair back down is behind the viewer: no other door.",
    standIn: { sal: "PALACE", section: 0x27, colour: 0.14, light: 1.1, tint: RUST },
    lit: { ambient: 1.12, lamps: [[160, 74, 60, 1.4, "warm", 0], [90, 78, 30, 1.2, "warm", 1], [230, 78, 30, 1.2, "warm", 1]], shows: "every dial of the transmitter is lit from behind, the needles stand up, and one red lamp burns over the microphone" },
  },
  {
    slot: "DARKWAY",
    name: "Dark passage",
    room: ROOM.darkPassage,
    where: "left of the near tower, behind the steel door",
    about: "a passage of rusted iron ribs in deep darkness, a lamp on every rib and every one of them smashed, broken glass on the floor; against the wall sits a motionless figure in a long dusty coat, its hood over its face, a ball of string in its lap and an old gun beside it; in the middle of the floor the square black mouth of an iron chute, its edge polished",
    ways: "The passage goes on into the dark at the left edge; at the right edge light falls in through the steel door; in the middle of the far wall there's a narrow doorway.",
    like: like("CROSSING", true, { light: 0.62, tint: DUSK }),
    standIn: { sal: "HARK", section: 0xa6, colour: 0.4, light: 0.5, tint: DUSK },
  },
  {
    slot: "DRYING",
    name: "Drying room",
    room: ROOM.drying,
    where: "left of the dark passage",
    about: "a drying room: a thousand bunches of desert plants hanging head down from the iron ceiling in rows, every one with its colour kept, dusty reds and yellows and grey greens, and a long bench below with a drawer of seed packets",
    ways: "A doorway at the right edge leads back, another at the left edge leads on. A third way is behind the viewer.",
    standIn: { sal: "PALACE", section: 0xcf, colour: 0.35, light: 0.7, tint: DEAD },
    lit: { ...along(3, 34, 50, 1), shows: "a few caged yellow lamps burn between the bunches, and the colours come up as if the plants had been cut yesterday" },
  },
  {
    slot: "INFIRMARY",
    name: "Infirmary",
    room: ROOM.infirmary,
    where: "up from the dark passage",
    about: "a small infirmary: four iron beds, made, with their corners folded in, a white cabinet with a red mark on its door, a desk with a lamp and an open day book, and the chair behind it pushed back as if somebody had just got up",
    ways: "The way back is behind the viewer: no other door.",
    standIn: { sal: "PALACE", section: 0x63, colour: 0.12, light: 0.9, tint: DAMP },
    lit: { ...middle(30, 80), shows: "the lamp over the desk burns, and its light falls on the empty chair" },
  },
  {
    slot: "TANKS",
    name: "Tank room",
    room: ROOM.tanks,
    main: true,
    where: "down from the near tower",
    about: "a cool dim cellar with six glass tanks as high as a man's chest in two rows, full of dry sand, their iron lids shut; in the last one on the right the sand is not still: small smooth shapes like leather press against the glass from inside, and a brass tag is tied to its lid",
    ways: "An iron stair in the middle of the far wall climbs back up: no other door.",
    standIn: { sal: "PALACE", section: 0x3a, colour: 0.1, light: 0.7, tint: DUSK },
    lit: { ...along(2, 40, 60, 1.1), shows: "a lamp burns under the lid of every tank and shines through the sand" },
  },
  {
    slot: "OUTER",
    name: "Behind the front wall",
    room: ROOM.outerPassage,
    main: true,
    where: "down the stair from the west corridor",
    about: "a passage along the inside of the station's huge slanting front wall: rusted iron on both sides, a row of tall slits no wider than a hand in the outer wall, stripes of hard yellow daylight falling through them across deep drifts of sand, and red dust lying on the ledge under the slits",
    ways: "The passage goes on at the left edge; in the middle of the far wall a narrow stair leads back up; the right side is solid wall.",
    like: like("WALLWAY"),
    standIn: { sal: "HARK", section: 0xa7, colour: 0.6, light: 1, tint: SAND },
  },
  {
    slot: "CRAWLER",
    name: "Crawler bay",
    room: ROOM.crawler,
    main: true,
    where: "where the chute in the dark passage ends",
    about: "a hall as big as a hangar, half full of sand, and in the sand up to its windows the botanists' own crawler, the ancestor of all spice harvesters: a huge blunt riveted iron machine on eight wheels, each of them taller than a man, its cab windows blind with dust; the mouth of an iron chute in the roof lets in a little light",
    ways: "A wide doorway at the left edge leads on. Another way is behind the viewer.",
    standIn: { sal: "HARK", section: 0xa7, colour: 0.4, light: 0.75, tint: SAND },
    lit: { ...along(3, 24, 60), shows: "work lamps burn along the walls, and the windows of the crawler shine" },
  },
  {
    slot: "FILTERS",
    name: "Filter room",
    room: ROOM.filters,
    where: "between the drying room, the crawler bay and the sand lock",
    about: "the room the station breathed through: huge frames of grey cloth standing one behind the other like pages, each as tall as three men and packed solid with red dust, with narrow gangways between them",
    ways: "Gangways lead on at the left edge, at the right edge and in the middle towards a doorway in the far wall. A fourth is behind the viewer.",
    like: like("CROSSING", false, { light: 0.95, tint: SAND }),
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.2, light: 0.85, tint: SAND },
    lit: { ...along(2, 26, 60), shows: "lamps burn behind the frames and shine through the cloth, red" },
  },
  {
    slot: "LOCK",
    name: "Sand lock",
    room: ROOM.lock,
    main: true,
    where: "left of the filter room, at the station's west end",
    about: "a bare iron room for shaking the desert out of one's clothes: on the left a massive round iron door with a wheel in its middle, a brass tag hanging on the wheel and a narrow slit beside it with a strip of daylight; pegs along the wall for nine water cans, eight of them empty and one can left; sand on the floor by the round door",
    ways: "The round door at the left edge leads out into the desert; the second round door, at the right edge, stands open to the way back; in the middle of the far wall an open doorway leads on.",
    standIn: { sal: "HARK", section: 0xa6, colour: 0.6, light: 0.9, tint: SAND },
    lit: { ...middle(28, 100), shows: "a caged yellow lamp burns over the round door" },
  },
  {
    slot: "FARTOWER",
    name: "Foot of the far tower",
    room: ROOM.farTower,
    where: "up from the sand lock: the far round tower",
    about: "the inside of another round iron tower at its foot, narrower and older than the first, with an iron stair winding up behind a barred iron gate whose lock shines with oil, and beside the gate more than two hundred strokes cut into the wall in groups of ten, the last of them hardly there",
    ways: "The stair behind its iron gate is in the middle of the far wall; at the right edge a doorway leads on. The way back is behind the viewer.",
    like: like("TOWER", true, { light: 0.88 }),
    standIn: { sal: "HARK", section: 0xa7, colour: 0.35, light: 0.7, tint: DUSK },
  },
  {
    slot: "LAMP",
    name: "Lamp room",
    room: ROOM.lamp,
    main: true,
    where: "at the top of the far tower, once the tags hang on the board",
    about: "a round room made of glass at the top of a tower, high over the desert, the dunes far below on every side in the last light of the evening; in the middle an old signal lamp as tall as a man with a great mirror behind it and its lens cracked across; in a chair beside the lamp, seen from behind, a small motionless figure wrapped in a long grey coat, one sleeve still lying on the lamp's switch",
    ways: "The stair back down is behind the viewer: no other door.",
    standIn: { sal: "PALACE", section: 0x64, colour: 0.15, light: 1.1, tint: DUSK },
  },
  {
    slot: "WALLWAY",
    name: "Along the wall",
    room: ROOM.wallPassage,
    where: "left of the passage behind the front wall",
    about: "the same passage behind the slanting front wall, further along: rusted iron, stripes of daylight through tall narrow slits, sand in ripples over the floor, and every few steps the inner side of a great triangular buttress leaning in; a hawk has built a nest of wire in one of the slits",
    ways: "The passage goes on at the left edge and at the right edge.",
    like: like("GATE", false, { colour: 1, light: 1.05, tint: SAND }),
    standIn: { sal: "HARK", section: 0xa7, colour: 0.6, light: 1, tint: SAND },
  },
  {
    slot: "SANDCROSS",
    name: "Crossing in the sand",
    room: ROOM.southCrossing,
    where: "down from the records office",
    about: "a small square hall of rusted iron ribs where passages meet, exactly like the other crossing but without a lantern, and with sand drifted over its floor; a brass compass lies half buried in it",
    ways: "Three identical passages lead on: one in the middle of the far wall, dark, one at the left edge, deep in sand, and one at the right edge with a little daylight.",
    like: like("CROSSING", false, { light: 1.1, tint: SAND }),
    standIn: { sal: "HARK", section: 0xa6, colour: 0.6, light: 0.85, tint: SAND },
  },
  {
    slot: "SANDWAY",
    name: "Sanded passage",
    room: ROOM.sanded,
    where: "left of the crossing in the sand",
    about: "the passage behind the front wall where the desert has come in and stayed: the sand climbs from the right to the left until it meets the roof; in the smooth sand in the foreground there is one single footprint of a bare foot, too long for a man",
    ways: "The passage leads back at the right edge; at the left edge it's filled with sand up to the roof.",
    like: like("WALLWAY", true),
    standIn: { sal: "HARK", section: 0xa7, colour: 0.6, light: 0.95, tint: SAND },
  },
  {
    slot: "BOOTS",
    name: "Buried passage",
    room: ROOM.buried,
    where: "behind the sand, down from the crawler bay",
    about: "a dark passage that no daylight reaches, sand in its corners, and along the foot of the far wall twenty-one pairs of old work boots, set down side by side in one long row with their toes to the wall and their laces tucked in",
    ways: "The passage goes on at the left edge and at the right edge, where sand lies high; in the middle of the far wall there's a doorway.",
    like: like("CROSSING", true, { light: 0.72, tint: DUSK }),
    standIn: { sal: "HARK", section: 0xa6, colour: 0.4, light: 0.6, tint: DUSK },
  },
  {
    slot: "STORES",
    name: "Stores",
    room: ROOM.stores,
    where: "left of the buried passage",
    about: "the station's store room: iron shelves to the ceiling, nearly all of them bare, a few boxes nobody wanted, and on the floor a long flat wooden crate with straw coming out of it and a round mark like an eye burnt into its lid",
    ways: "A doorway in the middle of the far wall leads on, another at the right edge leads back.",
    like: like("RECORDS", true, { light: 0.85, tint: RUST }),
    standIn: { sal: "PALACE", section: 0x5e, colour: 0.4, light: 0.65, tint: RUST },
  },
  {
    slot: "BUTTRESS",
    name: "Inside a buttress",
    room: ROOM.cell,
    main: true,
    where: "down from the passage along the wall",
    about: "the inside of one of the station's hollow buttresses: a narrow cell between three rusted iron walls that lean together high overhead, one slit, a square of daylight on the sandy floor, and in the corner a small nest lined with torn paper with a kangaroo mouse of the desert sitting in it",
    ways: "A gap where a plate has been bent back, low in the middle of the far wall, is the only way out.",
    standIn: { sal: "HARK", section: 0xa6, colour: 0.6, light: 0.8, tint: SAND },
  },
  {
    slot: "DEN",
    name: "The smuggler's den",
    room: ROOM.farCell,
    where: "down from the sanded passage, inside another buttress",
    about: "the inside of another hollow buttress where somebody once lived: a bed made of sacks, a tin plate, a dead lantern on a hook over the bed, a heavy iron plate that was used to bar the opening and has been pushed aside, and words scratched into the wall with a nail",
    ways: "A gap low in the middle of the far wall is the only way out.",
    like: like("BUTTRESS", true, { light: 0.8, tint: RUST }),
    standIn: { sal: "HARK", section: 0xa6, colour: 0.5, light: 0.65, tint: RUST },
  },
];

const STAYS = "Everything else stays exactly where it is.";

interface UseSpec {
  of: UsedSlot;
  bit: number;
  name: string;
  where: string;
  about: string;
  lamps: StationLamps;
  /** the Fremen in it: look, where their feet are, how tall (room pixels), turned round */
  people: StationPerson[];
  /** until it's painted: the profile's room that stands in, brighter and with more of its colour than when the room was dead */
  standIn: Tone;
  /** the picture it's made from, when not the room's own */
  from?: StationSlotInfo["slot"];
}
const HOME: [number, number, number] = [1.12, 0.98, 0.78];
// (feet above row 130 on the right: the status board's strip is there, ui/StationBoard.tsx)
const person = (look: number, x: number, feet: number, h: number, flip = false): StationPerson => ({ look, x, feet, h, flip });
const USED: UseSpec[] = [
  {
    of: "MESS",
    bit: U_MESS,
    name: "Mess hall, in use",
    where: "the mess hall once your people have cleared the nine places",
    about: "the same mess hall in use again: the tables scrubbed and laid for thirty with bowls, cups and stacks of flat bread, steam rising from a big iron pot at the end of the nearest table, desert cloaks thrown over the benches, the lamps burning low and warm over the tables, the knife and the board game gone, and over the doorway in the far wall a shelf with nine old cups standing on it in a row",
    lamps: { ...along(3, 26, 56, 1.3), ambient: 1.2 },
    // on the clear floor left of the laid table, between the benches, and coming in at the far doorway
    people: [person(0x0f, 82, 143, 90), person(0x0e, 127, 108, 60, true), person(0x0f, 180, 88, 37, true)],
    standIn: { colour: 0.42, light: 1.2, tint: HOME },
  },
  {
    of: "KITCHEN",
    bit: U_STOVE,
    name: "Kitchen, the stove lit",
    where: "the kitchen once your people have lit the stove",
    about: "the same kitchen at work again: a fire glowing in the long black stove, the smallest pot steaming over it, flat bread stacked on a cloth, dates and sacks of meal on the shelves, and the loaf that turned to stone set up on the highest shelf like a trophy",
    lamps: { ambient: 1.16, lamps: [[160, 92, 78, 1.5, "warm", 0], [80, 24, 56, 1, "warm", 1.4], [240, 24, 56, 1, "warm", 1.4]] },
    people: [person(0x0e, 236, 129, 78, true)],
    standIn: { colour: 0.42, light: 1.05, tint: HOME },
  },
  {
    of: "INFIRMARY",
    bit: U_SICK,
    name: "Infirmary, in use",
    where: "the infirmary once your people have opened it again",
    about: "the same infirmary in use again: clean blankets on the four beds, two of them turned back and slept in, the lamp over the desk burning and turned to the beds, the cabinet full of small brown bottles with new labels, bunches of dried herbs hanging from its open door",
    lamps: { ...middle(30, 96, 1.4), ambient: 1.2 },
    people: [person(0x0e, 76, 140, 86)],
    standIn: { colour: 0.3, light: 1.15, tint: [1.06, 1, 0.9] },
  },
  {
    of: "CRAWLER",
    bit: U_DRILL,
    name: "Crawler bay, a drill floor",
    where: "the crawler bay once your people drill there",
    about: "the same hall without the crawler, made into a drill floor: in the hollow where it stood the sand is trodden flat, with three wide circles drawn in it, a rack of tin practice knives and staves stands against the far wall, cloaks and water cans lie beside it, and work lamps burn all round",
    lamps: { ...along(4, 24, 60, 1.3), ambient: 1.18 },
    // two in the middle circle, and one waiting his turn
    people: [person(0x0f, 157, 108, 50), person(0x0e, 183, 107, 49, true), person(0x0f, 262, 126, 70, true)],
    standIn: { colour: 0.62, light: 0.98, tint: SAND },
    from: "CRAWLEROUT",
  },
  {
    of: "DRYING",
    bit: U_SCHOOL,
    name: "Drying room, a seed school",
    where: "the drying room once your people learn to plant there",
    about: "the same drying room used as a school for planters: under the rows of hanging plants stand long trays of wet black soil with lines of small green seedlings in them, cards with drawings of roots and leaves are pinned along the bench beside a dented watering can, and the lamps hang low over the trays",
    lamps: { ...along(3, 40, 56, 1.2), ambient: 1.18 },
    people: [person(0x0e, 70, 140, 84), person(0x0f, 250, 128, 72, true)],
    standIn: { colour: 0.8, light: 0.95, tint: [1.02, 1, 0.9] },
  },
  {
    of: "RECORDS",
    bit: U_CHARTS,
    name: "Records office, a chart room",
    where: "the records office once your people have hung up the charts",
    about: "the same records office put in order: the floor swept clear, every drawer shut, great yellowed charts of the dunes with red marks on them hanging from the ceiling to the floor over the cabinets, and a long table in the middle with one more unrolled on it under the lamp",
    lamps: { ...middle(28, 100, 1.5), ambient: 1.2 },
    people: [person(0x0f, 74, 139, 82), person(0x0e, 118, 132, 70)],
    standIn: { colour: 0.5, light: 1.1, tint: HOME },
  },
];
/** From the room's own picture: a little warmer and brighter. */
const LIVED: Tone = { colour: 1.08, light: 1.1, tint: [1.05, 1, 0.92] };

/** `section`: the cave a room has (its section byte). */
export function westSlots(section: (room: number) => number): StationSlotInfo[] {
  const rooms = SPECS.map(
    ({ lit: _lit, main, ...s }): StationSlotInfo => ({ ...s, views: null, section: section(s.room), spare: !main }),
  );
  const spec = (slot: string) => SPECS.find((s) => s.slot === slot)!;
  const later: StationSlotInfo[] = [
    // (first: in use goes before everything else a room can look like)
    ...USED.map((u): StationSlotInfo => {
      const s = spec(u.of);
      return {
        slot: `${u.of}INUSE`,
        name: u.name,
        room: s.room,
        views: null,
        section: section(s.room),
        where: u.where,
        about: u.about,
        ways: STAYS,
        later: { of: u.of, inUse: u.bit },
        relit: LIVED,
        standIn: { sal: s.standIn!.sal, section: s.standIn!.section, ...u.standIn },
        lived: { lamps: u.lamps, people: u.people, from: u.from },
      };
    }),
    {
      slot: "LAMPREST",
      name: "Lamp room, the chair empty",
      room: ROOM.lamp,
      views: null,
      section: section(ROOM.lamp),
      where: "the lamp room once Wen was laid to rest",
      about: "the same glass room with one change: the chair beside the lamp is empty",
      ways: STAYS,
      later: { of: "LAMP", lamp: "rest" },
      onlyPainted: true,
    },
    {
      slot: "LAMPON",
      name: "Lamp room, the lamp lit",
      room: ROOM.lamp,
      views: null,
      section: section(ROOM.lamp),
      where: "the lamp room once the lamp is mended",
      about: "the same glass room at night, the chair beside the lamp empty and the lamp burning: a new lens in its frame, a beam of white light going out through the glass over the dark dunes as far as one can see",
      ways: STAYS,
      later: { of: "LAMP", lamp: "lit" },
      lamps: { ambient: 1, lamps: [[160, 70, 70, 2.6, "pale", 7]] },
    },
    {
      slot: "CRAWLEROUT",
      name: "Crawler bay, empty",
      room: ROOM.crawler,
      views: null,
      section: section(ROOM.crawler),
      where: "the crawler bay once the crawler was dug out",
      about: "the same hall without the crawler: where it stood there's only a deep hollow in the sand in its shape, with the tracks of eight huge wheels leading out of it, and the work lamps are lit",
      ways: STAYS,
      later: { of: "CRAWLER", crawler: true },
      onlyPainted: true,
    },
    {
      slot: "SANDWAYOPEN",
      name: "Sanded passage, dug free",
      room: ROOM.sanded,
      views: null,
      section: section(ROOM.sanded),
      where: "the sanded passage once your people have dug through",
      about: "the same passage with a way dug through the sand on the left, as wide as a man, between two walls of it, going on into the dark",
      ways: STAYS,
      later: { of: "SANDWAY", dug: true },
      onlyPainted: true,
    },
    ...SPECS.filter((s) => s.lit).map(
      (s): StationSlotInfo => ({
        slot: `${s.slot}ON`,
        name: `${s.name}, lit`,
        room: s.room,
        views: null,
        section: section(s.room),
        where: `${s.name[0].toLowerCase()}${s.name.slice(1)}: once the west line is on`,
        about: `the same room with the west wing's power on again: ${s.lit!.shows}`,
        ways: STAYS,
        later: { of: s.slot, west: true },
        lamps: { ambient: s.lit!.ambient, lamps: s.lit!.lamps },
      }),
    ),
  ];
  return [...rooms, ...later];
}
