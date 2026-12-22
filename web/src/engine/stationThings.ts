/**
 * The things to click in the pictures of the station's other rooms
 * (stationSpots.ts has the ways in and the first five): the main rooms, the
 * wing under the worm hall, and the west wing.
 *
 * Every room follows what was done in it, as its picture does: the lamps burn
 * or don't, the robot sits, stands or is gone, a room in use has your people in
 * it. What a click does at once (`act`) costs nothing; what costs something, or
 * can be done once, opens the menu on it (`menu`). When a choice isn't there
 * any more (a find is taken, a thing done) what's left to see is said instead,
 * so `look` is always about the thing *after* it.
 */
import type { Dir } from "../codecs/roomGraph";
import { ROOM, type StationChoiceId, type StationState } from "./station";
import type { SpotArea, StationSpot } from "./stationSpots";
import { U_CHARTS, U_DRILL, U_MESS, U_SCHOOL, U_SICK, U_SORTING, U_STOVE } from "./stationUse";

export type Make = (s: StationState, can: (id: StationChoiceId) => boolean) => (StationSpot | false)[];

const isArea = (a: SpotArea | readonly SpotArea[]): a is SpotArea => typeof a[0] === "number";
const thing = (id: string, name: string, areas: SpotArea | readonly SpotArea[], look: string, more: Partial<StationSpot> = {}): StationSpot => ({ id, name, areas: isArea(areas) ? [areas] : areas, look, ...more });
const way = (dir: Dir, name: string, areas: SpotArea | readonly SpotArea[], look = "", more: Partial<StationSpot> = {}) => thing(dir, name, areas, look, { way: dir, ...more });
/** One of your people, where the profile's Fremen stand in the rooms in use (game/hdStationWest.ts `people`): x, feet, height. */
/** Somebody is about: a troop of yours, or those who live there for good. */
const lived = (s: StationState) => s.people || s.crews > 0;
const folk = (id: string, x: number, feet: number, h: number, look: string) => thing(id, "one of your people", [Math.round(x - h * 0.17), Math.round(x + h * 0.17), feet - h, feet], look);

const ASH = "The lamps burn along the whole wing now. You can see how clean the dust is, and that yours are the only prints in it.";
const DEAD_LAMP = "Dead, like every lamp in this wing. The line that feeds them runs west, to a cabinet somewhere.";

export const THINGS: Partial<Record<number, Make>> = {
  // ---- the rooms round the gate hall ----
  [ROOM.quarters]: (s) => [
    way("right", "the way to the corridor", [286, 318, 38, 106]),
    thing("log", "the logbook", [32, 76, 102, 116], "", { act: "log" }),
    thing(
      "bunks",
      "the bunks",
      [
        [0, 85, 44, 101],
        [0, 85, 117, 148],
        [86, 135, 60, 116],
      ],
      lived(s) ? "Your people have hung their stillsuits over the rails to dry. The last bunk, the one with the book, they've left alone." : "Thirty of them, two and two. The mattresses went for fuel. On the last rail somebody has filed a notch for every night, and then stopped counting.",
    ),
    thing("crates", "the crates", [158, 260, 14, 105], "Open and empty. The smugglers' mark is burnt into every lid, and in one of them there's still a nest of straw in the shape of a gun.", { act: "crates" }),
    thing("drawings", "the two drawings", [129, 172, 36, 58], "Plants, drawn leaf by leaf by somebody who had them in front of him. Neither of them grows anywhere on Arrakis."),
    s.power && thing("worklist", "the blackboard", [124, 178, 55, 80], "", { act: "worklist" }),
  ],
  [ROOM.corridor]: (s) => [
    s.hall
      ? way("up", "the stair up", [138, 183, 40, 109])
      : way("up", "the stair under the sand", [138, 187, 28, 60], "Two steps, and a hand's breadth of dark over them. Cold air comes out of it. There's a lot of station up there.", { menu: ["digHall", "callTroop"] }),
    !s.hall && thing("sand", "the sand", [[20, 300, 88, 131]], "It came down the stair like a river, and it's been lying here so long that it has ripples on it. There's a path along the front of it, one man wide. Somebody walked it every day.", { menu: ["digHall", "callTroop"] }),
    way("left", "the left end of the corridor", [0, 13, 28, 112]),
    way("right", "the right end of the corridor", [303, 320, 28, 112]),
    thing(
      "hatch",
      "a round hatch",
      [
        [228, 264, 56, 90],
        [14, 28, 56, 90],
      ],
      "Iron, this one, riveted, and rusted to its frame. It's only trying to look like the plates in the gate hall. Somebody here wanted to learn how to make them.",
    ),
    thing(
      "cloth",
      "the rags on the rope",
      [
        [42, 97, 34, 74],
        [222, 280, 32, 60],
      ],
      "It was a curtain once, to keep the sand out of their beds. You can see the wall through it.",
    ),
    thing("lamp", "the lamp", [118, 131, 46, 61], s.west ? ASH : DEAD_LAMP),
    thing("box", "the junction box", [201, 220, 70, 100], s.west ? "It ticks, very quietly, about once a breath." : "The cable comes in from the gate hall and goes on to the west. It's cold. Nothing is coming down it."),
    s.hall && thing("vent", "the vent by the floor", [87, 107, 96, 106], "The air that comes out of it is cooler than the air in here, and it smells of metal that has never seen any rust."),
  ],
  [ROOM.cistern]: (s) => [
    way("up", "the stair up", [142, 170, 48, 82]),
    thing(
      "pump",
      "the old pump",
      [[226, 292, 58, 118]],
      s.power ? "It hums, and the water by the edge has begun to shiver in time with it." : "Two men could lie down in it. Without power it's the heaviest thing you've ever seen that does nothing.",
      { menu: ["pump", "flood"] },
    ),
    thing("wheel", "the pump's wheel", [264, 288, 76, 100], s.power ? "It turns with one finger now. It used to take four men, by the wear on the rim." : "You lean on it with all your weight. It doesn't even creak.", { menu: ["pump"] }),
    thing(
      "garden",
      "the pipe up into the rock",
      [[262, 298, 0, 57]],
      s.bloom ? "It's cold, and wet on the outside. Somewhere above you something is drinking." : "It goes up into the rock, to whatever it was that they grew down here.",
      { menu: ["garden"] },
    ),
    thing("out", "the pipe out to the desert", [[293, 320, 62, 86]], s.power ? "It's as wide as your shoulders. When the pump turns over you can hear the water start out on its way, and you find you've begun to count the days." : "It goes out through the wall towards the desert, further than you can hear. There are sietches out there that have never known where their water came from.", { menu: ["pump"] }),
    thing("pipe", "the pipe down through the floor", [[186, 228, 84, 119]], s.pipe ? "It's clear. Put your hand on it, and you can feel how far down it goes." : "Choked, right up to the flange. You knock on it, and the knock goes down for a long time.", { menu: ["pipe", "flood"] }),
    thing("water", "the black water", [[0, 184, 66, 111]], "You could drown a sietch in it. There isn't a ring on the whole of it, and then there is, and you didn't see what made it."),
    thing("pillar", "a pillar", [[14, 52, 14, 91]], "The rust stops at a line a hand above the water, and below it there's another line, and another. It has been going down. It has taken its time."),
    thing("ring", "the iron ring", [[110, 197, 15, 32]], "A crane ran round on it. It was built to lift something out of the water. It's bent."),
  ],
  [ROOM.hangar]: (s, can) => [
    way("left", "the way to the gate hall", [8, 44, 58, 106]),
    way("right", "the hatch at the top of the stair", [[288, 314, 20, 54]], "Iron, a hand thick, and shut. There's a lamp over it, and it's dead: it wants power."),
    way("right", "the stair to the hatch", [[252, 302, 40, 107]], "It goes up to an iron hatch, and the hatch is shut. It wants power."),
    thing(
      "generator",
      "the generator",
      [[62, 113, 58, 103]],
      s.main ? "Three cells side by side, and none of them made for it. It has found a note it likes, and holds it." : s.power ? "It runs on a cell that was made for something else entirely, and it hasn't noticed. There's room beside it for two more." : "Whole, and so well greased that you leave prints on it. Only its cell has died. The socket would take any machine's.",
      { menu: s.power ? ["main"] : ["harvester", "orni"] },
    ),
    thing("wreck", "the old ornithopter", [[94, 256, 62, 106]], can("mend") ? "Older than any you've flown. Its wings are cloth on ribs, like a bat's, and in the cockpit there's a glove on the stick." : "The tarpaulin, and the wing that couldn't be mended. The rest of it is outside, and flies.", { menu: ["mend"] }),
    s.power &&
      thing("press", "the press", [[112, 163, 6, 62]], s.press ? "It's warm, and it ticks as it cools. What it makes comes out blue at the edges." : "It forges parts for machines, or it would. Its jaws are empty: there was a cutting head in them, and somebody unscrewed it.", {
        menu: ["press", "makeHarvester", "makeOrni", "makeLaser", "makeWeirding"],
      }),
    thing("roof", "the hole in the roof", [[178, 262, 0, 42]], "The dune came in through it with half of the roof on its back. It's the only sky there is in here, so you look at it for longer than you need to."),
    thing("boxes", "the boxes", [[292, 320, 82, 108]], "Bolts, sorted by size, and one missing of every size. Somebody was building something, and nobody was supposed to notice."),
  ],
  [ROOM.weather]: (s) => [
    way("left", "the hatch to the hangar", [5, 44, 58, 110]),
    way("right", "the iron shutter", [[284, 320, 34, 119]], "Warm light comes from under it.", { act: "shutter" }),
    s.masts && s.machine !== 3 && thing("lamp", "the green lamp", [[290, 304, 16, 34]], "No storm, it says. It hasn't been able to say that since before there were Fremen."),
    thing(
      "console",
      "the dials and levers",
      [[104, 274, 62, 101]],
      s.machine === 3 ? "Every needle lies on its pin. The levers move, and nothing else does." : "Wind, heat, dew, and a row of levers that no weather station has any use for. They've been pulled so often that the brass is worn to the shape of a hand.",
      { menu: s.masts ? ["storm", "sands"] : ["masts", "callTroop", "storm", "sands"] },
    ),
    thing("windows", "the windows", [[134, 240, 25, 62]], s.machine === 3 ? "The masts stand still out there. It's only a view now." : s.masts ? "The masts are out there, a whole row of them. They're turning, and there isn't any wind." : "Brown, from edge to edge. You take it for a storm. Then you see that it's only the glass.", { menu: s.masts ? undefined : ["masts", "callTroop"] }),
    thing(
      "charts",
      "the charts",
      [
        [66, 106, 25, 70],
        [246, 276, 26, 66],
      ],
      "Rings inside rings, drawn by hand, one a day. You take it for a storm, seen from above. Then you see that all of them are turning about the same point, and that the point is under your feet.",
    ),
    thing("model", "the brass rings", [[106, 130, 58, 75]], "A model of the sky over Arrakis: two moons on their hoops. There's a third hoop, and nothing on it."),
    thing("desk", "the desk", [[58, 101, 72, 107]], "Somebody left his coat on it. Every page of the pad has been torn off, down to the cardboard."),
  ],
  [ROOM.vault]: (s) => [
    way("left", "the vault door", [14, 68, 46, 121]),
    thing("blades", "the blades over the door", [[24, 68, 22, 52]], s.vault === "emptied" ? "They're awake: you can hear the springs. They'll let you out, and nobody in again." : "Six of them, in a rack, each with its own spring. They've been waiting for a thousand years, and there isn't a speck of rust on them."),
    thing(
      "wires",
      "the wires",
      [
        [66, 150, 50, 72],
        [150, 206, 60, 78],
      ],
      "One to each crate, and all of them to the blades. You couldn't cut them. You could make them slack, but only one at a time.",
    ),
    thing(
      "crates",
      "the crates on the plinth",
      [
        [130, 164, 80, 107],
        [156, 193, 70, 107],
        [185, 220, 80, 108],
      ],
      s.vault === "emptied" ? "Two are left, and nobody will ever lift them." : !s.air ? "They stand up out of the mist like rocks out of milk. You could be there in six steps. You'd be asleep in four." : "Three crates. One of them has a leaf pressed into the lid, and the other two the mark of the Tueks. You may lift one of them.",
      { menu: ["bulbs", "weirding", "atomics"] },
    ),
    !s.air && s.vault !== "emptied" && thing("mist", "the mist", [[0, 320, 112, 150]], "You hold your hand in it. It's cold, and after a while you notice that you've stopped thinking about your hand.", { menu: ["air", "callTroop"] }),
    thing("plinth", "the plinth", [[118, 234, 104, 123]], "It's one piece with the floor. Cut into the rim is a line of dots, and one bigger than the others: twelve small, one large."),
    thing("lamp", "the lamp", [[158, 192, 16, 46]], "The only lamp in here that has never gone out. You follow its cable with your eyes. It goes up through the roof, and it isn't the generator's."),
    thing(
      "drawers",
      "the drawers",
      [
        [78, 132, 46, 112],
        [218, 272, 46, 112],
        [278, 320, 40, 114],
      ],
      "Seeds, once. You pull out one after the other: each has a little dust in it, in the shape of whatever it was.",
    ),
  ],
  [ROOM.garden]: (s) => [
    way("left", "the iron shutter", [0, 34, 46, 112]),
    thing(
      "shoot",
      s.bloom ? "the white flowers" : "the green shoot",
      s.bloom ? [[268, 318, 108, 132]] : [[282, 300, 108, 123]],
      s.bloom ? "They came up where the shoot was. It's still there in the middle of them, a little taller than the rest." : s.growing ? "It has seven leaves now, and it isn't alone any more." : s.beds ? "Two leaves, no longer than your fingernail, and round them somebody has laid a ring of stones, the way they do for a well." : "Two leaves, no longer than your fingernail. Everything else in here has been dead for centuries, and nobody told it.",
      { menu: s.bloom ? ["seeds"] : undefined },
    ),
    thing(
      "beds",
      "the beds",
      [
        [38, 120, 68, 112],
        [246, 320, 92, 142],
      ],
      s.bloom ? "You put your hand into the earth, and it comes out black. There are people who've lived their whole lives on Arrakis and never seen that." : s.growing ? "Hundreds of small green hairs, in rows. They came up in rows: somebody sowed these, and never saw them." : s.beds ? "Dark, and combed as straight as cloth. You could put your finger on the place where every seed will go." : "Grey soil with a crust of salt on it, and dead wood as hard as wire. It's not sand, though. They brought it here from another world, in sacks.",
      { menu: s.bloom ? ["seeds"] : ["beds", "callTroop"] },
    ),
    thing("basin", s.bloom ? "the pool" : "the basin", [[102, 276, 78, 103]], s.bloom ? "Lilies. On Arrakis. You look at them for a while, and then you look round to see whether anybody saw your face." : s.growing ? "There's a hand's breadth of water in it, and the sky is in the water." : s.beds ? "Swept, down to the stone. They found four fish hooks in the sand, and passed them round, and nobody could say what they were for." : "Dry, and cracked like the floor of a sea. It was one, for a few dozen fish."),
    thing("pillar", "the pillar with the pipe", [[160, 202, 0, 92]], s.bloom || s.growing ? "The water climbs up it from the cistern. Put your ear to the pipe and it sounds like somebody talking in the next room." : "The second pipe comes up here from the cistern, and it's as dry as the rest."),
    thing("dome", "the glass roof", [[62, 300, 0, 46]], s.bloom ? "It's raining. It takes you a moment to understand that: the glass is wet on the inside, and it's raining." : "The dune lies on it with its whole weight. The sand has scoured the glass so blind that the light comes through like honey."),
    s.bloom ? thing("fall", "the waterfall", [[230, 278, 36, 90]], "They built that for no reason at all, except to hear it.") : thing("terraces", "the terraces", [[206, 316, 34, 82]], s.growing ? "A thin thread of water finds its way down from step to step, and wherever it has been there's a line of green." : s.beds ? "Steps, for plants to climb. There are strings along every one of them now." : "Steps, for plants to climb. The sand has gone up them instead."),
  ],
  // ---- under the worm hall ----
  [ROOM.machine]: (s) =>
    s.machine === 3
      ? [
          thing("body", "what's left of the machine", [[72, 248, 0, 112]], "It fell in on itself, like a tent. You've stood in front of dead men who looked less surprised."),
          thing("face", "the broken plate", [[130, 180, 64, 100]], "It was the one that turned to you. The rings on it don't lead anywhere."),
          thing("lines", "the lines in the floor", [[60, 260, 113, 150]], "They still run off into the dark in all directions, and there's sand in them now."),
        ]
      : [
          thing("face", "the plate that faces you", [[142, 179, 42, 75]], s.machine === 2 ? "It doesn't turn when you do. It has nothing more to say to you." : "You take a step to the side. It hasn't moved. It's still facing you.", { menu: ["ask", "seal", "break"] }),
          thing(
            "faces",
            "one of the other plates",
            [
              [118, 140, 46, 75],
              [181, 204, 46, 75],
              [108, 117, 50, 76],
              [204, 212, 50, 76],
            ],
            "It's looking at something else. You'd rather not know what: there's nothing over there but the wall, and behind the wall there's Arrakis.",
          ),
          thing("body", "the machine", [[82, 246, 0, 109]], "It goes up through the ceiling and down through the floor. What you can see of it is only the place where it comes through your room.", { menu: ["ask", "seal", "break"] }),
          thing("lines", "the lines in the floor", [[60, 260, 110, 150]], "They all run to where you're standing. You go and stand somewhere else, and then you see that they always did."),
          thing(
            "lights",
            "the lights",
            [
              [3, 10, 60, 98],
              [50, 61, 58, 98],
              [260, 271, 58, 98],
              [309, 317, 60, 98],
            ],
            "They were out when you came to the door. It has put them on for you.",
          ),
        ],
  [ROOM.smoothPassage]: (s) => [
    way("left", "the opening that shines", [0, 38, 44, 100]),
    way("right", "the opening to the worm hall", [279, 320, 45, 102]),
    thing("prints", "the prints in the dust", [[44, 276, 98, 107]], "", { act: "prints" }),
    thing("groove", "the groove in the floor", [[40, 280, 108, 126]], "", { act: "groove" }),
    thing("wall", "the wall", [[40, 278, 4, 92]], s.machine === 3 ? "Only a wall now. It has begun to sweat." : "Dark metal, curved like the inside of a throat. Where you look at it, it's a little brighter than where you don't."),
  ],
  [ROOM.glass]: (s) => [
    way("left", "the round opening on the left", [6, 32, 70, 102]),
    way("right", "the round opening on the right", [282, 320, 50, 114]),
    thing("glass", "the nearest column", [[40, 80, 22, 104]], "", { act: "glass" }),
    thing("marks", "the marks on the column's edge", [[236, 280, 22, 104]], "", { act: "marks" }),
    thing(
      "straps",
      "a harness",
      [
        [80, 107, 42, 100],
        [211, 236, 42, 100],
      ],
      "The buckles are on the back, where whoever was in it couldn't have reached them. They were never meant to.",
    ),
    thing(
      "far",
      "the columns further down",
      [
        [107, 146, 54, 100],
        [174, 210, 54, 100],
      ],
      s.main ? "Right at the end one of them has stayed dark. It's the only one that's broken, and the glass lies outside." : "They get smaller and smaller, and closer together, until they're one green light. If there's a last one, it isn't here.",
      { menu: ["walkGlass"] },
    ),
  ],
  [ROOM.globe]: () => [
    way("right", "the round opening", [272, 318, 78, 128]),
    thing("dark", "the dark patch", [[176, 192, 32, 48]], "", { act: "arrakeen" }),
    thing("globe", "the globe", [[98, 222, 13, 114]], "", { act: "turn" }),
    thing("pit", "the pit under the globe", [[20, 270, 115, 127]], "You can't see what the globe stands on, because it doesn't stand on anything. You drop a grain of sand over the edge. It falls up.", { menu: ["walkGlobe"] }),
    thing("ribs", "the ribs of the room", [[4, 90, 18, 112]], "They bend round the globe the way fingers bend round a thing that mustn't be dropped."),
  ],
  [ROOM.moulds]: (s) => [
    way("left", "the gap beside the slab", [28, 52, 34, 112]),
    way("right", "the doorway framed in iron", [286, 320, 14, 116]),
    thing("slab", "the slab", [[0, 27, 22, 119]], "A finger thick, and it took the winch off its bed. There isn't a scratch on it where the hook held."),
    thing("open", "the hundredth mould", [[230, 284, 26, 106]], "Wider open than the rest. The hollow in it has a crack where the chest would be, and the floor in front of it is worn bright.", { act: "hollow" }),
    thing(
      "rows",
      "the rows of moulds",
      [
        [60, 138, 32, 104],
        [184, 229, 42, 104],
      ],
      "",
      { act: "places" },
    ),
    thing("wall", "the end of the hall", [[140, 182, 0, 98]], s.main ? "The light runs up it in one thin line, all the way, like a crack in a door." : "It's drawn up into a fold, like cloth that somebody has pinched. You have the feeling that it opens.", { menu: ["walkMoulds"] }),
  ],
  [ROOM.robot]: (s) => [
    way("left", "the doorway framed in iron", [0, 32, 12, 120]),
    s.robotAwake
      ? thing("robot", "the robot", [[84, 157, 6, 113]], "It looks at you, and you hear its eye find you: a small click, like a lens.", { menu: ["report", "talk", "thufir", "wants", "letGo", "sendIn", "arm", "search", "fortress", "carry"] })
      : s.robotAway
        ? thing("robot", "where the robot was", [[100, 196, 60, 112]], "A bare patch on the wall and on the floor, in the shape of something that sat there for a very long time.")
        : thing("robot", "the robot", [[122, 200, 28, 111]], s.robot ? "Its fingers have closed a little since you were last here. Nobody has touched them." : "One arm gone, the chest open and empty, a hole where the eye was. Dust lies on it, but not on its hand.", { menu: ["heart", "arm", "eye"] }),
    thing(
      "list",
      "the papers over the bench",
      [[42, 101, 36, 74]],
      s.robotAwake ? "The director's list, and the last line of it: “Then we ask it what happened here.” It has read that too. It has never said a word about it." : "Drawings of an arm, from every side, and the director's list, in his small neat hand: “A heart, an arm, an eye.”",
    ),
    thing("lamp", "the lamp", [[203, 226, 52, 107]], "It was burning when you first came in. You've gone over that several times, and you've decided not to go over it again."),
    thing("dead", "the other lamp", [[232, 256, 48, 106]], "This one is out, as it ought to be."),
    thing("tools", "the tools on the wall", [[252, 320, 26, 74]], "Laid out by size. The big one at the end would fit a bolt as wide as your head, and there's no such bolt anywhere in the station."),
    thing(
      "benches",
      "the workbench",
      [
        [36, 113, 76, 113],
        [246, 320, 76, 122],
      ],
      "The vice has something in it still: a finger, dark metal, three joints. It's pointing at the door.",
    ),
  ],
  // ---- the west wing: where they lived ----
  [ROOM.mess]: (s) =>
    s.used & U_MESS
      ? [
          way("up", "the doorway to the kitchen", [161, 201, 42, 86]),
          thing("names", "the edge of the table", [[126, 320, 124, 131]], "", { act: "look-names" }),
          way("left", "the doorway on the left", [0, 32, 38, 90]),
          thing("cups", "the nine cups over the door", [[152, 206, 24, 40]], "One for each of them. They're washed every evening with the others, and put back up there dry."),
          thing("pot", "the pot", [[218, 270, 86, 118]], lived(s) ? "You're handed a spoon before you've said anything. It's very hot, and there's too much spice in it, and you finish it." : "Clean, and cold. It wants thirty people round it.", { menu: ["meal"] }),
          thing(
            "bread",
            "the flat bread",
            [
              [146, 184, 102, 122],
              [280, 316, 106, 124],
            ],
            "Baked this morning, on a stove that was banked a thousand years ago.",
            { menu: ["meal"] },
          ),
          thing(
            "cloaks",
            "the blankets on the benches",
            [
              [18, 60, 96, 130],
              [114, 140, 78, 100],
              [126, 192, 132, 151],
              [264, 298, 78, 98],
            ],
            "That's how you know who sits where. Nobody ever said so out loud.",
          ),
          thing("fan", "the fan", [[234, 256, 44, 65]], "It turns. It has a squeak, and somebody has started to sing to it."),
          ...(lived(s)
            ? [
                folk("folk1", 82, 143, 90, "“They say there were nine of them,” he tells you, “and that they went out for help. We've left them the cups. If they come, they'll want something to drink.”"),
                folk("folk2", 127, 108, 60, "He's telling a story. When you come nearer you notice that it's about you, and that you're a head taller in it."),
                folk("folk3", 180, 88, 37, "He's looking down the passage to the kitchen. “Is it ready?” he asks. It's always ready. He always asks."),
              ]
            : []),
        ]
      : [
          way("up", "the doorway ahead", [160, 199, 40, 86]),
          way("left", "the doorway on the left", [0, 32, 38, 90]),
          thing("knife", "the knife in the table", [[242, 260, 80, 104]], "A slit in the table, as deep as your finger is long. He must have been losing badly.", { act: "find-knife" }),
          thing("game", "the board game", [[196, 276, 103, 116]], "Pebbles and cones on a six-sided board. You work it out: it was nobody's turn. Whoever was winning got up first."),
          thing("places", "the nine places", [[142, 318, 90, 124]], "Plate, cup, spoon. The plates have rusted to the table. It would take more than hands to clear them away.", { menu: ["places"] }),
          thing("names", "the edge of the table", [[124, 320, 125, 134]], s.west ? "Nine names, one at each place." : "There's something scratched into it. You can feel it with your thumb, but it's too dark to read.", { act: "look-names" }),
          thing(
            "benches",
            "the benches",
            [
              [0, 80, 94, 130],
              [102, 156, 78, 96],
              [184, 318, 80, 90],
            ],
            s.west ? "Twenty-one of them stand pushed back in a row. The other nine are where they were when somebody got up." : "You go down on one knee. It's as dark under there as in a sack.",
            { act: "find-bench" },
          ),
          thing("fan", "the fan", [[234, 256, 44, 65]], s.west ? "It turns, slowly, and drops a little sand with every turn." : "It would turn if there were any current. There's a thread of cobweb on it, and that doesn't move either."),
          thing("box", "the cupboard", [[52, 90, 60, 78]], "Thirty cups in it, upside down. No, twenty-one."),
        ],
  [ROOM.kitchen]: (s) => [
    way("left", "the low door on the left", [6, 52, 42, 112]),
    thing("tag", "the hook beside the stove", [[288, 301, 48, 72]], "Bare, but for a scrap of string.", { act: "find-casque" }),
    ...(s.used & U_STOVE
      ? [
          thing(
            "fire",
            "the fire",
            [
              [152, 178, 82, 108],
              [250, 276, 82, 108],
            ],
            "You hold out your hands to it before you know that you're doing it. So has everybody who has come in here.",
          ),
          thing("bread", "the flat bread", [[136, 180, 66, 86]], lived(s) ? "You look round, and take one. Somebody behind you coughs." : "It has gone hard. There's no one here to eat it."),
          thing("loaf", "the old loaf", [[88, 112, 36, 56]], "They found it in the oven, and nobody had the heart. It lies on the top shelf now, and you still can't cut it."),
          thing("shelves", "the shelves", [[70, 126, 58, 100]], "Flour, roots, dates. It's a kitchen again. You wouldn't think that would be so hard to look at."),
          ...(s.people ? [folk("folk", 236, 129, 78, "“It's Casque's kitchen,” she says. “I only cook in it.” She hits your hand with the spoon, not hard.")] : []),
        ]
      : [
          thing("tins", "the tins", [[72, 127, 42, 94]], "The seals are broken, and they're dry. You put them back in their rows all the same.", { act: "find-tins" }),
          thing("oven", "the open oven", [[198, 248, 82, 112]], "The loaf is still in it. You knock on it, and it rings. Nobody bakes one loaf for thirty people: that one was for the nine who were on shift."),
          thing("stove", "the stove", [[128, 302, 76, 116]], "It was banked for the morning: the coal is still laid. One match would do it, and somebody to cook for.", { menu: ["stove"] }),
        ]),
    thing("pots", "the pots", [[138, 284, 30, 74]], s.used & U_STOVE ? "The biggest is still hanging where it hung. “When we're three hundred,” they say, and they mean it." : "From one you could bathe in down to one for a single egg. There's no dust in the smallest."),
    thing("light", "the grating in the roof", [[172, 240, 0, 13]], "Daylight, cut into squares. On its way down it crosses the whole kitchen, once a day, like somebody looking for something."),
  ],
  [ROOM.northPassage]: () => [
    way("left", "the left end of the passage", [0, 26, 28, 112]),
    way("right", "the right end of the passage", [292, 320, 28, 112]),
    thing("plate", "the loose plate", [[165, 220, 42, 79]], "There's nothing behind it now but the wall behind the wall.", { act: "find-plate" }),
    thing("rail", "the bright rail", [[30, 290, 78, 89]], "You take hold of it, and it leads your hand along: there's a dent for each finger. In the dark you'd always know where you are by it. It's just that every passage has one."),
    thing("pipes", "the pipes", [[28, 292, 12, 29]], "Water, air, and a third one with nothing on it to say what it was for."),
  ],
  [ROOM.wash]: () => [
    way("left", "the doorway on the left", [0, 34, 44, 114]),
    way("right", "the doorway on the right", [286, 320, 44, 114]),
    thing("box", "the boiler's little door", [[240, 270, 78, 95]], "Open. It has stopped clicking.", { act: "find-fuse1" }),
    thing("boiler", "the boiler", [[230, 285, 18, 106]], "Big enough to boil thirty shirts a day in water that nobody had to count."),
    thing("mangle", "the mangle", [[36, 106, 38, 112]], "It takes both hands to turn. A button is stuck between the rollers, flat as a coin.", { act: "find-maud" }),
    thing("shirts", "the washing", [[88, 234, 40, 82]], "As thin as cobweb. You touch a sleeve, and the sleeve isn't there any more."),
    thing("tubs", "the troughs", [[100, 230, 83, 105]], "They washed in here, and let the water run away down a hole in the floor. The Fremen who hear of it won't believe you, and then they won't sleep."),
  ],
  [ROOM.crossing]: (s) => [
    s.tower
      ? way("left", "the way to the left", [0, 48, 42, 110])
      : way("left", "the barricade", [0, 68, 48, 114], "Lockers, crates, half of a door. It's good work, for people in a hurry. The gun in the slot follows you.", { menu: ["takeTower", "callTroop"] }),
    !s.tower && thing("light", "the light behind it", [30, 68, 66, 88], "Hard and white, and it doesn't flicker. They brought that with them. It's the only new thing in the whole station.", { menu: ["takeTower", "callTroop"] }),
    !s.tower && thing("shots", "the burnt places on the wall", [218, 248, 66, 98], "Three of them, at the height of a man's chest. They're not old. Whoever they were meant for bent down at the right moment, or didn't."),
    way("up", "the way ahead", [128, 192, 56, 108]),
    way("right", "the way to the right", [272, 320, 42, 110]),
    thing("lantern", "the lantern", [[150, 170, 28, 56]], s.west ? "Empty. It still swings a little, and there's still no wind." : "There's something in the glass. You'd have to see it to get it out.", { act: "find-lantern" }),
    thing(
      "marks",
      "a mark on the rib",
      [
        [50, 64, 68, 84],
        [198, 212, 68, 84],
        [255, 270, 68, 84],
      ],
      "",
      { act: "look-arrows" },
    ),
    thing(
      "cloth",
      "the rags",
      [
        [54, 107, 34, 66],
        [213, 270, 34, 66],
      ],
      "Flags, you'd say, if you didn't know the Emperor's. These have a circle on them, and a line through it.",
    ),
  ],
  [ROOM.lockers]: (s) => [
    way("right", "the doorway on the right", [298, 320, 50, 118]),
    thing("board", "the board with the tags", [[122, 198, 48, 92]], s.lamp || !s.wen ? "Thirty tags on thirty hooks. It's the only list in the station that's finished." : "It hangs open like a door. There was a key behind it, on a nail of its own.", { act: "tags" }),
    thing("roster", "the empty hooks", [[172, 196, 54, 88]], "", { act: "look-roster" }),
    thing(
      "coats",
      "the coats",
      [
        [18, 40, 46, 120],
        [98, 114, 52, 106],
        [208, 224, 52, 106],
        [270, 292, 46, 112],
      ],
      "They're made for cold, not for heat. It takes you a while: the botanists came from somewhere where it rained.",
      { act: "find-pockets" },
    ),
    thing("window", "the round window", [[28, 58, 0, 36]], "It looks up, not out. At noon the light falls straight on the board, and all the tags are lit at once. Somebody built that on purpose."),
    thing(
      "lockers",
      "the lockers",
      [
        [41, 97, 48, 106],
        [225, 269, 48, 106],
      ],
      "Shut, all of them. You open one, and another. First shift folded everything, and put it away as if they were going for good.",
    ),
  ],
  [ROOM.records]: (s) => [
    way("up", "the doorway in the far wall", [118, 168, 46, 104]),
    thing("plan", "the plan on the wall", [[172, 246, 40, 84]], "Four holes and a pale square, where the plan was. It's in your pocket now.", { act: "find-plan" }),
    ...(s.used & U_CHARTS
      ? [
          thing(
            "charts",
            "the charts",
            [
              [32, 68, 12, 120],
              [230, 320, 14, 118],
            ],
            "Sand, drawn by people who had a hundred years to look at it. The red rings are where they were right.",
          ),
          thing("table", "the table", [[172, 268, 84, 120]], "Your people have started a chart of their own. It has a new ring on it, and a question mark."),
          thing("letters", "the bundle under the chart", [[172, 204, 86, 99]], "", { act: "look-letters" }),
          thing("lamp", "the reading lamp", [[218, 260, 68, 98]], "Somebody has put a new fuse in it. You didn't ask from where."),
          ...(s.people ? [folk("folk1", 74, 139, 82, "“Here,” he says, and puts his finger on the empty desert. “They drew nothing here. They drew everything else. So what is it that they saw?”"), folk("folk2", 118, 132, 70, "He's learning the names of the winds by heart. There are twenty-nine, and he's afraid of the eleventh.")] : []),
        ]
      : [
          thing("lamp", "the reading lamp", [[218, 260, 68, 96]], "What's left of it: a foot, a shade, and a hole where the fuse was.", { act: "find-fuse2" }),
          thing("letters", "the papers on the desk", [[168, 228, 84, 98]], "", { act: "look-letters" }),
          thing(
            "floor",
            s.used & U_SORTING ? "the stacks of paper" : "the paper on the floor",
            [
              [0, 116, 98, 124],
              [140, 320, 104, 130],
            ],
            s.used & U_SORTING ? "Sorted by year, by month, by hand. In one of the months there's no paper at all." : "Up to your knees. You pick out a sheet, and it's about dew. You pick out another, and it's about dew. Somebody went through all of this looking for one line.",
            { menu: ["sort", "charts"] },
          ),
          thing(
            "drawers",
            "the drawers",
            [
              [0, 106, 8, 97],
              [256, 320, 8, 103],
            ],
            "All pulled out but one, and that one has been nailed shut. You get it open with your knife. It's empty, and it's the only one without any dust.",
          ),
        ]),
    thing("grating", "the grating in the roof", [[132, 202, 0, 18]], "The light falls on the paper and moves on, and the paper curls a little after it."),
  ],
  [ROOM.tower]: (s) => [
    way("up", "the stair up", [
      [116, 156, 66, 99],
      [150, 250, 14, 78],
    ]),
    way("down", "the stair down", [220, 320, 104, 144]),
    way("right", "the doorway on the right", [274, 314, 50, 103]),
    way("left", "the steel door", [0, 46, 38, 106], "No handle, no keyhole, and a dead lamp over it. It's waiting for current, like the one in the gate hall."),
    thing("cabinet", "the steel cabinet", [[200, 236, 56, 99]], s.west ? "Three fuses, a boiler's, a reading lamp's and a dead man's. It hums as if it had never stopped." : "Three round sockets, and all three empty. They were taken out by somebody who knew what he was doing, and he took them a long way off.", { act: "fuses" }),
    thing("doorlamp", "the lamp over the steel door", [[22, 38, 20, 40]], s.west ? "Green." : "Dead."),
    thing("slits", "the slits in the tower", [[76, 222, 4, 32]], "Five of them, one over the other, as the stair goes round. From outside they look like eyes. From in here they look like that too."),
    thing(
      "cloth",
      "the rags",
      [
        [54, 98, 26, 66],
        [234, 276, 30, 60],
      ],
      "The wind gets in up there somewhere, and they stir. You've put your hand on your knife twice now.",
    ),
  ],
  [ROOM.signal]: (s, can) => [
    thing("horn", "the horn", [[232, 272, 22, 72]], s.west ? (can("callOff") ? "The voice comes out of it. When he stops to breathe, you can hear that he isn't alone in the room." : "It's quiet. Hold your ear to it and you hear the wind, on the other side of the planet.") : "Dead. You put your ear to it, as everybody would.", { act: "find-iskan" }),
    thing("levers", "the levers", [[82, 246, 78, 106]], s.west ? "They're warm. One of them has been held down with a loop of wire, for a very long time." : "They move, and nothing happens. The line that feeds them comes up from the cabinet at the tower's foot.", { menu: ["callOff", "listen", "speak"] }),
    thing("dials", "the dials", [[70, 256, 62, 84]], s.west ? "Every needle leans a little to the left, towards the shaft. You turn your back, and turn round again. So did they." : "A hundred needles, all at nothing."),
    thing("coils", "the coils", [[102, 222, 26, 68]], s.west ? "They glow like the bars of a stove. The hairs on your arm stand up when you go near." : "Copper, as red as the day it was wound. The smugglers never found the stair, or never dared."),
    thing("chair", "the chair", [[172, 214, 78, 116]], "One arm of it has been worn through to the iron. Iskan was right-handed, and he sat here for as long as he could."),
    thing(
      "windows",
      "the windows",
      [
        [0, 22, 34, 82],
        [26, 54, 40, 82],
        [58, 82, 46, 80],
        [270, 294, 40, 82],
        [298, 320, 34, 82],
      ],
      "Sanded blind. In one of them somebody has rubbed a hole with his thumb, just big enough for an eye.",
    ),
  ],
  [ROOM.darkPassage]: (s) => [
    way("up", "the low doorway ahead", [148, 172, 60, 100]),
    way("down", "the chute: down, and not back up", [122, 198, 105, 123]),
    way("right", "the steel door", [284, 320, 34, 106]),
    way("left", "the dark end of the passage", [0, 24, 34, 106]),
    thing("man", "the dead man", [[202, 248, 70, 104]], "He's sitting the way you sit when you only mean to rest for a minute. The end of the string is clean. It didn't break.", { act: "find-gun" }),
    thing(
      "lamps",
      "the smashed lamps",
      [
        [28, 44, 50, 74],
        [76, 92, 50, 74],
        [116, 132, 50, 74],
        [190, 206, 50, 74],
        [254, 270, 50, 74],
      ],
      s.west ? "There's current in them, and no glass. Whoever smashed them went about it calmly, one after the other, and swept up." : "Every one, and the glass lies in small neat heaps under them. Nobody sweeps up after a fight.",
    ),
  ],
  [ROOM.drying]: (s) => [
    way("left", "the round door on the left", [0, 48, 58, 114]),
    way("right", "the round door on the right", [272, 320, 58, 114]),
    thing("drawer", "the open drawer", [[142, 188, 90, 108]], "Little paper packets, all empty, all named. You read them for a while. They sound like people.", { act: "find-seeds" }),
    ...(s.used & U_SCHOOL
      ? [
          thing(
            "trays",
            "the seed trays",
            [
              [76, 130, 78, 92],
              [136, 190, 78, 90],
              [196, 246, 78, 92],
              [80, 134, 98, 114],
              [198, 246, 98, 114],
            ],
            "Each of them is no longer than an eyelash. Somebody has put a scrap of cloth round the weakest, against the draught.",
          ),
          thing("can", "the watering can", [[250, 280, 98, 116]], "It's half full, and it stands in the middle of the floor, and nobody guards it. That's the strangest thing in the whole station."),
          ...(s.people ? [folk("folk1", 70, 140, 84, "“This one is called saxifrage,” he says. “It breaks stones.” He looks at it, and at the wall, and you can see that he's working something out."), folk("folk2", 250, 128, 72, "She's saying the labels over to herself, aloud, like a prayer. When she gets one wrong she starts again from the first.")] : []),
        ]
      : [
          thing("bench", "the workbench", [[64, 260, 74, 112]], "A knife, a ball of string, and a bunch that was never tied. She was called away in the middle of it.", { menu: ["school"] }),
        ]),
    thing("tag", "a tag among the flowers", [[96, 150, 14, 66]], "The hook she hung on is empty, and the flowers on either side have moved closer.", { act: "find-orsi" }),
    thing(
      "flowers",
      "the dried flowers",
      [
        [0, 95, 0, 58],
        [151, 320, 0, 66],
      ],
      "They've kept their colour. You take a deep breath, and for a moment you're ten years old, and it's raining on Caladan.",
      { act: "herbs" },
    ),
    thing(
      "grates",
      "the gratings in the roof",
      [
        [74, 114, 6, 22],
        [206, 246, 6, 22],
      ],
      "The light is let in here by the hour: there's a shutter over each, on a clock. The clock has stopped, and the shutters are open.",
    ),
  ],
  [ROOM.infirmary]: (s) => [
    thing("book", "the day book", [[258, 298, 78, 92]], "", { act: "look-daybook" }),
    thing("lamp", "the lamp over the desk", [[278, 316, 58, 90]], "It's turned to the beds. You leave it like that.", { act: "find-halloran" }),
    thing("cabinet", "the cabinet", [[194, 246, 30, 106]], s.used & U_SICK ? "Full, in rows, and all of them with Halloran's way of writing a seven, though Halloran has been gone for a thousand years." : "Empty. It shuts with a sigh, like something that has been holding its breath.", { act: "find-medicine" }),
    thing(
      "beds",
      "the beds",
      [[18, 202, 74, 114]],
      s.used & U_SICK ? (lived(s) ? "Two of them are taken. One is asleep, and the other pretends to be." : "Four beds with clean blankets, and nobody in them. That's the best thing you can say of an infirmary.") : "Made, with the corners folded in. In the last one the pillow has a hollow in it. Nobody lay here on the last night. Nobody, it says in the book.",
      { menu: ["sickbay"] },
    ),
    thing("window", "the round window", [[102, 152, 24, 72]], "Dunes, from close by. The bed under it was the one they gave to whoever wasn't going to get better."),
    s.people && !!(s.used & U_SICK) && folk("folk", 76, 140, 86, "“Slept well,” he says, and it isn't until later that you notice he had his eyes on the door the whole time."),
  ],
  [ROOM.tanks]: (_, can) => [
    way("up", "the stair up", [124, 202, 26, 108]),
    thing("tag", "the tag on the sixth lid", [[298, 310, 62, 84]], "A double knot, and nothing in it.", { act: "find-ferez" }),
    thing("sixth", "the sixth tank", [[262, 318, 56, 122]], can("makers") ? "The sand in it turns over. You lay your hand on the glass, and on the other side something lays itself against your hand." : "Still, like the others. On the inside of the glass there's a print, as round as a plate.", { menu: ["makers"] }),
    thing(
      "tanks",
      "the tanks",
      [
        [0, 58, 58, 122],
        [60, 88, 62, 114],
        [90, 114, 66, 104],
        [208, 232, 68, 104],
        [234, 260, 62, 112],
      ],
      "Sand, as still as sand is. There's a scoop beside every one of them, and a towel. They used to feed them.",
    ),
  ],
  // ---- the west wing: along the wall ----
  [ROOM.outerPassage]: () => [
    way("up", "the stair in the wall", [156, 190, 30, 108]),
    way("left", "the way on to the left", [0, 56, 26, 104]),
    thing("ledge", "the ledge under the slits", [[60, 154, 78, 104]], "You've swept it. By tomorrow the wind will have put a little back.", { act: "find-ledge" }),
    thing(
      "light",
      "the stripes of daylight",
      [
        [56, 154, 44, 77],
        [192, 290, 54, 104],
        [0, 320, 108, 130],
      ],
      "They move along the wall as you watch, a hand an hour. Somebody has scratched the hours into the iron. There are sixteen of them, as there should be.",
    ),
    thing("wall", "the front wall", [[192, 284, 34, 53]], "As thick as you are tall, and still the desert got in. You lay your ear to it, and hear the whole of the dune, breathing."),
  ],
  [ROOM.crawler]: (s, can) => [
    way("left", "the round door on the left", [0, 50, 58, 120]),
    s.crawler && can("find-dorrin") && thing("tag", "something bright in the sand", [292, 316, 104, 118], "", { act: "find-dorrin" }),
    thing("chute", "the mouth of the chute", [[46, 98, 0, 32]], "You came down there. It's three men high, and polished like the inside of a bottle."),
    ...(s.used & U_DRILL
      ? [
          thing(
            "rings",
            "the circles",
            [
              [54, 130, 96, 116],
              [132, 208, 96, 116],
              [210, 290, 96, 116],
            ],
            "Whoever steps out of one has lost. There's no line where the blood goes: they don't draw any here, and they're proud of it.",
          ),
          thing("knives", "the rack of knives", [[184, 214, 58, 90]], "Bent tin. You take one out and it's lighter than your thumb. A man who can hit with this can hit with anything."),
          thing("guns", "the rack of poles", [[214, 246, 54, 92]], "And among them one real laser gun, tied to its pole with a wire. They take turns at it."),
          thing("cloaks", "the cloaks", [[248, 304, 54, 96]], "Hung up by size, under the lamp. Two of them would have been too small for anybody a month ago."),
          ...(s.people
            ? [
                folk("folk1", 157, 108, 50, "“Again,” says the one on the floor, before he has got his breath back."),
                folk("folk2", 183, 107, 49, "He steps back, and lets the other one get up. He learned that here. It isn't how it's done at home."),
                folk("folk3", 262, 126, 70, "He's counting out loud for the two in the ring. He's going a little faster than the seconds do, and nobody has caught him at it yet."),
              ]
            : []),
        ]
      : s.crawler
        ? [thing("hole", "the hole in the sand", [[52, 316, 52, 124]], "The size of a crawler, and it still has the shape of its wheels. The sand hasn't noticed yet that there's nothing to lean on.", { menu: ["drill"] })]
        : [
            thing("cab", "the crawler's cab", [[238, 312, 62, 100]], "The chain of the horn still swings. You're not going to try it again.", { act: "find-dorrin" }),
            thing("wheels", "the wheels", [[54, 237, 82, 112]], "Eight on this side. Each of them is taller than you, and there are roots in the treads: it has been somewhere where things grew."),
            thing("crawler", "the old crawler", [[60, 300, 48, 82]], "It came in here by itself, by the tracks under the sand, and stopped with its nose to the door. It's older than spice.", { menu: ["crawler"] }),
          ]),
  ],
  [ROOM.filters]: () => [
    way("up", "the way ahead, between the frames", [148, 172, 66, 90]),
    way("left", "the way along the frames to the left", [0, 40, 36, 112]),
    way("right", "the way along the frames to the right", [280, 320, 36, 112]),
    thing(
      "frames",
      "the great filters",
      [
        [48, 120, 26, 106],
        [200, 272, 26, 106],
      ],
      "They've begun to breathe. The cloth goes in, and the cloth goes out, and it takes you a moment to notice that you're keeping time with it.",
      { act: "find-filters" },
    ),
    thing(
      "rows",
      "the frames behind",
      [
        [121, 146, 28, 108],
        [174, 199, 28, 108],
      ],
      "One behind the other, twelve deep. Between the seventh and the eighth somebody has hung up a hammock.",
    ),
  ],
  [ROOM.lock]: () => [
    way("left", "the outer door: out into the desert", [0, 54, 26, 108]),
    way("up", "the way ahead", [130, 188, 44, 106]),
    way("right", "the inner door", [274, 320, 24, 116]),
    thing("tag", "the tag on the wheel", [[26, 38, 80, 98]], "The wheel turns now, without the tag on it. It turns very easily.", { act: "find-anselm" }),
    thing("can", "the ninth can", [[244, 262, 58, 82]], "Nine empty pegs. Now they've all gone.", { act: "find-can" }),
    thing(
      "pegs",
      "the pegs",
      [
        [62, 124, 56, 68],
        [194, 243, 56, 68],
      ],
      "Eight cans were enough for eight people, for two days. The nearest water was four days off, and they had the map.",
    ),
    thing("gap", "the line of light", [[46, 58, 34, 100]], "The outer door doesn't quite shut. That's how the tag came to hang on the inside."),
  ],
  [ROOM.farTower]: () => [
    way("up", "the iron gate on the stair", [106, 184, 32, 110], "Locked, and the lock has been oiled. It takes a key, and the key isn't here."),
    way("right", "the doorway on the right", [280, 320, 36, 116]),
    thing("marks", "the marks on the wall", [[196, 272, 32, 100]], "", { act: "look-marks" }),
    thing("slit", "the slit over the gate", [[132, 144, 0, 20]], "At night a light comes and goes in it, if there's a lamp up there. There ought to be a lamp up there."),
    thing("wall", "the dented plates", [[14, 98, 30, 104]], "Dents, at the height of a fist, all the way along. From this side."),
  ],
  [ROOM.lamp]: (s) => [
    s.wen && thing("wen", "Wen", [[182, 232, 60, 112]], "The dry air has kept everything: the coat, the hair, the hand on the switch. You catch yourself speaking softly.", { menu: ["layToRest"] }),
    !s.wen && thing("chair", "the chair", [[192, 236, 70, 114]], "Empty. Nobody who comes up here ever sits down in it, and nobody has told them not to."),
    thing("book", "the book under the chair", [[184, 236, 113, 122]], "", { act: "look-book" }),
    thing(
      "lamp",
      "the lamp",
      [
        [140, 182, 22, 60],
        [138, 184, 61, 110],
      ],
      s.lamp ? "You can feel the heat of it on your face from here. It turns, and out there in the dunes the shadows get up and lie down again." : s.wen ? "Its lens has cracked, right across. The switch is still on: it has been trying to burn for a thousand years." : "Its lens has cracked, right across.",
      { menu: ["lens", "bringIn"] },
    ),
    thing(
      "mirror",
      "the great mirror",
      [
        [106, 139, 6, 82],
        [183, 212, 14, 58],
      ],
      s.lamp ? "It has been polished until your own face in it is as big as a moon." : "Half of the silver has come off. In what's left you can see the room behind you, and it takes you a moment to find yourself in it.",
    ),
    thing(
      "windows",
      "the glass",
      [
        [18, 104, 4, 84],
        [240, 312, 4, 84],
      ],
      s.lamp ? "The beam walks out over the dunes and comes back. Tonight, somewhere out there, somebody has sat up." : "You can see as far as they walked. You look for a long time. It was only the dunes.",
    ),
  ],
  [ROOM.wallPassage]: () => [
    way("left", "the left end of the passage", [0, 9, 30, 128]),
    way("right", "the right end of the passage", [308, 320, 74, 128]),
    way("down", "the bent plate, down by the floor", [218, 240, 82, 112]),
    thing("nest", "the nest in the slit", [[190, 212, 60, 74]], "", { act: "look-hawk" }),
    thing(
      "slits",
      "the slits",
      [
        [14, 32, 34, 70],
        [74, 92, 26, 72],
        [200, 216, 32, 59],
        [304, 320, 36, 70],
      ],
      "No wider than a hand, and all of them look at the same dune. It wasn't the desert they were watching for.",
    ),
    thing("grating", "the sand between the buttresses", [[92, 186, 98, 128]], "Seven gratings under it, and you've had the right one up. You put it back, for the next one who forgets.", { act: "find-grating" }),
    thing(
      "buttress",
      "a buttress",
      [
        [10, 88, 14, 114],
        [192, 238, 16, 114],
      ],
      "It leans in from outside with its whole weight. Lay your hand on it: it's warm on the one side and cold on the other.",
    ),
  ],
  [ROOM.southCrossing]: () => [
    way("left", "the way to the left", [4, 58, 36, 96]),
    way("up", "the way ahead", [130, 192, 38, 94]),
    way("right", "the way to the right", [262, 316, 36, 96]),
    thing("compass", "the compass in the sand", [[206, 250, 118, 142]], "", { act: "look-compass" }),
    thing("corner", "the sand in the corner", [[0, 110, 100, 140]], "A hole as deep as your arm, already filling up again.", { act: "find-corner" }),
    thing(
      "hatches",
      "a round hatch",
      [
        [72, 104, 48, 82],
        [214, 248, 48, 82],
      ],
      "The same on both sides. You came in here by one of the three ways, and it takes you longer than it should to say which.",
    ),
  ],
  [ROOM.sanded]: (s) => [
    way("right", "the way on to the right", [254, 320, 46, 98]),
    way("left", s.dug ? "the way dug through the sand" : "the sand", s.dug ? [0, 46, 44, 112] : [0, 100, 26, 108], "It climbs until it meets the roof. Put your ear to it, and there's a hollow sound behind. Thirty people and a morning would do it.", { menu: ["dig"] }),
    thing("print", "the footprint", [[118, 200, 116, 140]], "", { act: "look-print" }),
    thing("slits", "the two slits", [[204, 236, 36, 84]], "Two bars of light. When you hold your breath they stand quite still, and so does the dust in them."),
    thing("ribs", "the panels", [[66, 200, 34, 88]], "The sand has polished them. At the height of a hand there's a stripe where it hasn't."),
  ],
  [ROOM.buried]: (s) => [
    way("up", "the doorway in the wall", [132, 190, 38, 102]),
    way("left", "the left end of the passage", [0, 28, 32, 100]),
    way("right", s.dug ? "the way dug through the sand" : "the sand on the right", [294, 320, 32, 104], "It fills the passage to the roof. It's been leaning there for so long that it has a grain, like wood.", { menu: ["dig"] }),
    thing(
      "boots",
      "the boots",
      [
        [20, 131, 84, 102],
        [180, 293, 84, 102],
      ],
      "",
      { act: "look-boots" },
    ),
    thing("wall", "the wall over the boots", [[46, 124, 40, 82]], "There are thirty pegs in it, higher up, and nothing on them. Coats in the lockers, boots in here. They went as they were."),
  ],
  [ROOM.stores]: () => [
    way("up", "the way ahead", [134, 184, 62, 106]),
    way("right", "the doorway on the right", [286, 320, 40, 132]),
    thing("crate", "the long crate", [[0, 98, 98, 146]], "Straw, and a round hollow in the straw as wide as your two arms.", { act: "find-lens" }),
    thing(
      "shelves",
      "the shelves",
      [
        [18, 98, 0, 97],
        [212, 284, 14, 118],
      ],
      "Bare, but for the labels: rope, lamp oil, rope, glass, and one that only says “for later”.",
      { act: "find-shelves" },
    ),
    thing("grating", "the grating in the roof", [[118, 190, 0, 20]], "Somebody has pushed up one of the bars from inside, just far enough for a hand."),
  ],
  [ROOM.cell]: () => [
    way("up", "the bent plate: back out", [118, 198, 70, 112]),
    thing("nest", "the nest", [[222, 288, 86, 116]], "Paper, thread, and half a label from the drying room. Whoever lives here has it better than most.", { act: "find-nest" }),
    thing("slit", "the slit", [[42, 62, 0, 36]], "The light comes in, falls on the sand in a square, and crosses it in a day. The mouse moves its nest a little every season, to stay out of it."),
    thing("light", "the square of light", [[52, 136, 112, 134]], "Small tracks run round it, never across."),
  ],
  [ROOM.farCell]: () => [
    way("up", "the gap in the wall: back out", [146, 208, 84, 108]),
    thing("lantern", "the lantern", [[50, 72, 28, 72]], "Only the hook is left of it, and a round mark of soot on the iron.", { act: "find-fuse3" }),
    thing("bed", "the bed of sacks", [[22, 122, 78, 120]], "Eleven sacks, one on top of the other. He slept on the best view he had of the way in.", { act: "find-bed" }),
    thing("wall", "the scratches on the wall", [[94, 146, 44, 82]], "", { act: "look-wall" }),
    thing("plate", "the heavy plate", [[238, 300, 44, 120]], "He stood it against the opening every night. It's been pushed aside from out there, by one hand: you can see the four fingers."),
    thing("tin", "the tin plate", [[30, 68, 115, 126]], "Licked clean. By him, or later."),
  ],
};
