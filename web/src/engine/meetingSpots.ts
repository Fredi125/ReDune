/**
 * What there is to click in the desert meetings' pictures (encounters.ts;
 * `HD/EVENT/<KIND>.PNG`) and on the villages' squares (villages.ts;
 * `HD/VILLAGE/<TILE><n>`). Not in the original game: the meetings are ours.
 *
 * Unlike the station's rooms, a meeting's choices nearly all change
 * something, and they're in the menu while it lasts. So a click says what
 * there is to see, and often what a choice would be about; only what's simply
 * there for the taking (a cache, a wreck's guns, an old cistern) is taken by
 * a click (`act`).
 *
 * The areas are in the room's pixels (320×152, from..to inclusive), read off
 * the Remaster pack's pictures: they count where a picture of the meeting is
 * what you see. The people on a village's square are drawn into it, wherever
 * the profile puts them, so they're found by their figure instead
 * (`figure`: which of `e.figures`).
 */
import { CAMP_STAGES, type Encounter, type EventKind, type FindChoice, type FindEncounter, isFind } from "./encounters";
import type { SpotArea } from "./stationSpots";
import type { VillageTile } from "./villages";

export interface MeetingSpot {
  id: string;
  /** what it is, shown at the pointer */
  name: string;
  areas: readonly SpotArea[];
  /** …or one of the people drawn into the picture */
  figure?: number;
  /** the choice a click makes, while it's one: what's lying there is taken */
  act?: FindChoice["id"];
  look: string;
}

const thing = (id: string, name: string, areas: readonly SpotArea[], look: string, act?: FindChoice["id"]): MeetingSpot => ({ id, name, areas, look, act });
const person = (id: string, name: string, figure: number, look: string): MeetingSpot => ({ id, name, areas: [], figure, look });

/** The deserter who isn't one, for whoever looks closely: which of the three has it, and what it is. */
const SPY_SIGNS = [
  "His uniform is in rags like the others'. But rags fray, and his have straight edges, as if somebody had used a knife.",
  "He's as thin as the others, and as tired. His boots are new.",
  "When you look at him he looks down, like the others. When you look away you can feel that he doesn't.",
];
const DESERTERS = [
  "He has been holding his hands up for so long that they're shaking. He doesn't dare to take them down before you say so.",
  "There's a pale patch on his chest where the Baron's sign was. He tore it off himself, and it took some of the cloth along.",
  "He counts your people, and then your water. He's an old soldier. He'd be counting at his own funeral.",
];

function desertersSpots(e: FindEncounter | null): MeetingSpot[] {
  const d = e?.deserters;
  const spy = d?.spy ? (e!.amount + d.harkonnen) % 3 : -1;
  const look = (n: number) => (n !== spy ? DESERTERS[n] : d!.probed ? "He looks straight at you now. There's no point in doing anything else." : SPY_SIGNS[n]);
  return [
    thing("front", "the man in front", [[118, 174, 40, 128]], look(0)),
    thing("left", "the man on the left", [[58, 100, 46, 104]], look(1)),
    thing("right", "the man on the right", [[224, 272, 44, 112]], look(2)),
    thing(
      "behind",
      "the ones behind",
      [
        [180, 198, 50, 76],
        [200, 224, 52, 88],
      ],
      "They've stopped where they are, with their hands up, to see what you do with the first ones.",
    ),
    thing("tracks", "their tracks", [[176, 264, 90, 142]], "They came in single file, each in the steps of the man before him. No Harkonnen drills that. They learned it on the way, from whoever they lost."),
  ];
}

/** The camp's two botanists stand at the same place in all of its pictures. */
const BOTANISTS = (n: number): MeetingSpot[] => [
  thing("spade", "the botanist with the spade", [[230, 260, 70, 142]], n < 3 ? "“They told us that nothing grows here,” he says. “So we asked them what they'd tried.”" : "“My father's sietch says I'm mad,” he says. “They come every month to tell me so. They stay longer every time.”"),
  thing("sickle", "the botanist with the sickle", [[272, 304, 70, 140]], n < 4 ? "He has an armful of something green, and he's holding it the way you'd hold somebody's child." : "He's cutting a path. It takes you a moment to see what's odd about that: on Arrakis, somebody is cutting plants back."),
];
const WORKERS = "They work on their knees, with their backs to the sun, and nobody talks. When one of them comes to the end of a row he pours his own day's water on it, and goes on to the next.";
const PRESS = "A dew collector: it opens with the cold before the sun is up, and folds when it's warm. A cupful a day, and nobody drinks it.";

/** What the camp has to show for itself, by its look (1..CAMP_STAGES). */
const CAMP: Record<number, readonly MeetingSpot[]> = {
  1: [
    thing(
      "tents",
      "the tents",
      [
        [28, 78, 92, 122],
        [134, 176, 92, 122],
      ],
      "Two tents, and everything in them could be carried off in an hour. They haven't decided yet whether they believe in it themselves.",
    ),
    thing("bed", "the bed of plants", [[84, 138, 111, 128]], "Forty plants, and you'd bet that each of them has a name."),
    thing("shade", "the shade cloth", [[82, 144, 93, 107]], "A Fremen's own cloak, by the weave. He'll be cold tonight, and they won't."),
  ],
  2: [
    thing("collector", "the dew collector", [[180, 216, 106, 133]], PRESS),
    thing(
      "workers",
      "somebody at work in the beds",
      [
        [28, 64, 112, 142],
        [156, 180, 108, 126],
      ],
      WORKERS,
    ),
    thing(
      "bed",
      "the beds",
      [
        [2, 88, 122, 142],
        [76, 138, 114, 130],
        [140, 192, 114, 128],
      ],
      "Each has a ring of stones round it, laid by hand. Inside the ring the sand is a different colour: it's turning into earth.",
    ),
    thing(
      "tents",
      "the tents",
      [
        [26, 76, 92, 116],
        [132, 176, 92, 116],
      ],
      "There's a sprig of something over each of the doors. They've begun to say “home” by mistake.",
    ),
  ],
  3: [
    thing("collector", "the dew collector", [[180, 208, 104, 130]], PRESS),
    thing(
      "workers",
      "somebody at work in the beds",
      [
        [30, 72, 108, 136],
        [136, 154, 102, 118],
      ],
      WORKERS,
    ),
    thing(
      "palms",
      "the palms",
      [
        [14, 62, 62, 104],
        [68, 104, 68, 100],
        [140, 186, 58, 102],
      ],
      "They weren't here the last time. You ask how old they are, and he shows you with his hand: up to there, on the day you brought the water.",
    ),
    thing(
      "bed",
      "the beds",
      [
        [2, 96, 114, 136],
        [74, 130, 106, 118],
        [108, 180, 114, 132],
        [146, 208, 104, 114],
      ],
      "You can smell them before you're near: wet, and a little sweet. One of your people has taken off his nose plugs, and doesn't seem to know it.",
    ),
  ],
  4: [
    thing(
      "collector",
      "the dew collectors",
      [
        [32, 50, 90, 114],
        [160, 182, 90, 118],
      ],
      PRESS,
    ),
    thing(
      "workers",
      "somebody at work in the beds",
      [
        [62, 84, 96, 114],
        [122, 138, 92, 104],
        [188, 206, 90, 108],
      ],
      WORKERS,
    ),
    thing("wall", "the wall", [[8, 232, 105, 130]], "They've built it against the wind, not against people: it only comes up to your chest, and there's a step to climb over it."),
    thing(
      "palms",
      "the palms",
      [
        [16, 60, 52, 90],
        [56, 86, 58, 84],
        [94, 134, 52, 84],
        [168, 238, 52, 88],
      ],
      "There are birds in them. Three, and they came by themselves. Everybody in the camp knows where they are at any moment.",
    ),
  ],
  5: [
    thing("windtrap", "the wind-trap", [[106, 124, 35, 90]], "It hums, and it's cold to the touch. They poured the first cup of it out on the sand, and the second one they gave to you."),
    thing(
      "houses",
      "the houses",
      [
        [34, 86, 70, 98],
        [138, 182, 70, 98],
        [186, 228, 70, 98],
      ],
      "Three houses with doors. A year ago there were two tents, and nobody was sure about the second.",
    ),
    thing(
      "collector",
      "the dew collectors",
      [
        [32, 50, 90, 112],
        [174, 194, 88, 110],
      ],
      PRESS,
    ),
    thing(
      "workers",
      "somebody at work in the beds",
      [
        [58, 80, 98, 116],
        [110, 128, 88, 102],
        [146, 158, 82, 98],
        [198, 210, 84, 98],
      ],
      WORKERS,
    ),
    thing("wall", "the wall", [[8, 232, 106, 132]], "Children have drawn on it with coal: a tree, a tree, a tree, and a worm looking at them over the edge."),
  ],
};

const strayAsked = (e: Encounter | null) => !!e && !isFind(e) && e.stage !== "met";

const PICTURES: Record<Exclude<EventKind, "market" | "sickChild" | "botanists">, (e: Encounter | null) => MeetingSpot[]> = {
  strayFremen: (e) => [
    thing(
      "tall",
      "the one who's still standing",
      [[130, 171, 48, 142]],
      strayAsked(e) ? "“We took you for a mirage,” he says. “You were the third one today. The others didn't have any water.”" : "He's holding the other one up, and you can't tell any more who's holding whom. He looks at your water, and then he makes himself look at you instead.",
    ),
    thing("held", "the one he holds up", [[172, 204, 56, 141]], strayAsked(e) ? "He's asleep on his feet, with his mouth a little open, and his friend doesn't move so as not to wake him." : "He has lost his nose plugs. He tells you so, twice, as if it were yours to forgive him."),
    thing("bent", "the one bending over", [[95, 131, 70, 131]], strayAsked(e) ? "He has drunk half of his, and he's put the other half away. He'll carry it for a week before he believes that he may drink it." : "His stillsuit is torn from the hip to the knee. He's breathing through his mouth. No Fremen does that, not with others there."),
    thing("kneeling", "the one on his knee", [[202, 250, 84, 132]], "He has one hand flat on the sand. He's listening for the worm. It's the last thing they'll all of them give up."),
    thing(
      "others",
      "the ones far behind",
      [
        [36, 98, 64, 84],
        [204, 296, 64, 92],
      ],
      "The rest of the band, strung out over the dunes for as far as you can see. On foot nobody would find them all before dark. From the air, somebody might.",
    ),
  ],
  spiceCache: () => [
    thing(
      "spice",
      "the spice",
      [
        [158, 222, 86, 124],
        [184, 262, 108, 132],
      ],
      "",
      "take",
    ),
    thing(
      "mark",
      "the mark on a lid",
      [
        [84, 128, 90, 120],
        [108, 160, 106, 129],
        [236, 278, 86, 106],
      ],
      "Two strokes and a roof over them. The smugglers bury what they can't carry, and they never forget where. Somebody is going to stand here and swear.",
    ),
    thing(
      "jars",
      "the sealed jars",
      [
        [54, 92, 82, 112],
        [120, 178, 62, 106],
        [184, 216, 70, 92],
        [212, 254, 70, 98],
        [82, 118, 76, 90],
      ],
      "Wax on the lids, and cloth under the wax. You put your ear to one. Spice is a quiet thing to own.",
    ),
    thing("rim", "the edge of the hollow", [[222, 312, 58, 74]], "The wind opened this last night, and it's closing it again already. You can see the sand coming over the edge, a little at a time."),
  ],
  wreck: () => [
    thing("rack", "the weapons rack", [[138, 170, 62, 84]], "", "take"),
    thing("cockpit", "the cockpit", [[198, 254, 58, 88]], "The glass is cracked from the inside. You look in, and then you ask your people to come round the other way."),
    thing("body", "the hull", [[56, 200, 46, 84]], "Harkonnen work: it's heavy, it's ugly, and there's twice as much armour under the pilot's seat as under anybody else's."),
    thing(
      "wing",
      "the torn wing",
      [
        [0, 112, 22, 62],
        [218, 296, 44, 72],
      ],
      "It didn't come down because of the engine. There's a row of small holes in the cloth, burnt through, all from below. Somebody out here is a good shot, and hasn't said so.",
    ),
    thing(
      "pieces",
      "a piece of the hull",
      [
        [16, 68, 78, 100],
        [102, 132, 80, 92],
        [154, 182, 88, 100],
      ],
      "Still warm on one side. Fremen children will have it by the end of the week, and by the end of the month it will be knives.",
    ),
  ],
  scouts: (e) => {
    const men = e && isFind(e) ? e.patrol?.men : undefined;
    return [
      thing("tent", "their tent", [[136, 186, 54, 76]], "The Baron's sign is painted on the flap. A pair of boots stands outside, side by side. Whoever they belong to believes that he's somewhere safe."),
      thing("soldier", "the one who stands apart", [[204, 226, 58, 80]], "He's looking the wrong way, towards home. If you wanted to get into one of these heads, you'd start with that one."),
      thing("men", "the men by the fire", [[150, 203, 62, 78]], `${men ? `You count ${men} of them, and then you count again.` : "You count them, and then you count again."} Two of them are on watch, and both are watching the pot.`),
      thing("orni", "their ornithopter", [[206, 282, 44, 73]], "Fuelled, with its wings lashed down for the night. In a hurry they'd have to find a knife first."),
      thing(
        "stores",
        "the crates",
        [
          [214, 234, 68, 79],
          [252, 278, 60, 74],
        ],
        "The laser guns are leaning on them in a row, because of the sand. Good drill. It would be better drill if somebody stood next to them.",
      ),
      thing("dune", "the dune you're lying behind", [[90, 320, 80, 150]], "The sand is hot enough to bake bread. Nobody behind you has moved for an hour, and nobody will before you do."),
    ];
  },
  cistern: () => [
    thing("water", "the water", [[152, 230, 88, 112]], "", "take"),
    thing("lid", "the lid", [[186, 276, 74, 114]], "It took four men to put it there. A root as thick as your thumb has lifted it."),
    thing("palm", "the old palm", [[104, 240, 14, 98]], "It grew towards the water for so long that its trunk has a knee in it. The Fremen say that a palm never lies, and that it's the only thing that doesn't."),
    thing("rim", "the ring of stones", [[142, 276, 113, 124]], "Marks have been cut into it, one for each time somebody drank. The last ones are older than the palaces."),
    thing(
      "plants",
      "the young plants",
      [
        [74, 156, 66, 106],
        [20, 60, 36, 66],
        [226, 320, 44, 66],
      ],
      "Your people planted these. Nobody told them that there was a cistern down here. The plants knew.",
    ),
  ],
  trader: () => [
    thing("trader", "the driver", [[160, 202, 64, 138]], "“I could tell you where I get it,” he says, “and then I'd have to be somebody else.” He names no sietch, and he looks at none of your people for long."),
    thing("tank", "the water tank", [[76, 136, 58, 86]], "It sweats. Down the side of it a drop is running, and everybody here is watching that drop."),
    thing("hose", "the pump", [[128, 152, 56, 86]], "There's a lead seal on the tap, and he breaks it in front of you, so that you can see that it was one."),
    thing("crawler", "the crawler", [[48, 212, 86, 126]], "Half of it was a harvester once, and you'd rather not know whose. The other half is patience."),
    thing("tracks", "the tracks behind him", [[4, 84, 104, 130]], "They run in a long, uneven curve. He drives as the Fremen walk: without rhythm. A tank like that is worth a worm's while."),
  ],
  crashedTrader: () => [
    thing("trader", "the pilot", [[232, 268, 58, 132]], "He has brushed the sand off his cloak, and he stands as if you'd come to his shop. “A small matter of a leg,” he says. “And a wing.”"),
    thing("cockpit", "the cockpit", [[44, 94, 78, 122]], "The seat is pushed all the way back, and there are two cups. He was alone, he says. You don't ask."),
    thing("wing", "the torn wing", [[110, 234, 62, 104]], "A clean tear, from the third rib to the end. Your people could mend that in a day, with a needle and a few bad words."),
    thing("smoke", "the smoke", [[104, 170, 0, 64]], "You can see it from two sietches away, and from at least one fortress. It would be good to be somewhere else by evening."),
    thing(
      "goods",
      "his bundles",
      [
        [204, 238, 102, 132],
        [268, 294, 108, 130],
      ],
      "Tied twice, and he never quite turns his back on them. When he sees you looking he moves a little to the left.",
    ),
    thing("leg", "the broken leg", [[24, 62, 112, 136]], "It folded under him when he touched down. The strut has been welded before. It's been welded before in that place."),
  ],
  reverendMothers: (e) => {
    const f = e && isFind(e) ? e : null;
    const asked = f?.stage === "asked";
    const council = !!f?.council;
    return [
      thing(
        "mother",
        "the Reverend Mother",
        [[74, 107, 55, 126]],
        council ? "She doesn't sit down again until you do. You don't know what to do with that, and she knows it, and there's something at the corner of her mouth." : asked ? "She waits. She has waited longer than this, for worse answers." : "Her eyes are blue from edge to edge, and very old. You have the feeling of being read from the last page.",
      ),
      thing("left", "the Sayyadina on the left", [[42, 73, 62, 124]], council ? "She was there when it was sung of. She's looking at your hands, to see whether they got that right." : "She's moving her lips. It isn't until later that you understand she was saying what you'd say, a moment before you said it."),
      thing("right", "the Sayyadina on the right", [[108, 140, 62, 124]], asked ? "She has closed her eyes. She knows the answer, and she doesn't trust her face." : "She's the youngest, and she must be seventy. She's the one who carried the water up here."),
      thing(
        "lights",
        "a glowglobe",
        [
          [56, 70, 36, 50],
          [118, 131, 46, 60],
          [250, 264, 28, 48],
        ],
        "Woven grass round a light no bigger than a nut. When somebody lies in here, they say, it goes out. It's an old one. It flickers.",
      ),
      thing("mouth", "the mouth of the cave", [[206, 246, 44, 108]], "The desert looks small from in here, and very bright. Nobody has ever found this cave twice who wasn't let."),
    ];
  },
  spiceBlow: (e) => {
    const renew = !!(e && isFind(e) && e.renew);
    return [
      thing(
        "crater",
        renew ? "the old blow" : "the spice blow",
        [[120, 198, 42, 68]],
        renew ? "The sand over it has gone pale. You dig with your hand, down to the wrist, and it comes up red." : "The sand is still warm, and it moves when you're not looking. Thirty steps across, and every grain of it worth a man's daily water.",
      ),
      thing("dust", "the dust over it", [[150, 202, 22, 50]], renew ? "Only the wind, now." : "It hangs there without falling. You can taste it at the back of your tongue: cinnamon, and something under it that isn't."),
      thing("far", "the dunes behind", [[210, 320, 20, 90]], renew ? "Quiet. The worm that made this has gone back down, or on." : "You look along the ridge for the ripple that runs against the wind. Nothing yet. There's always a “yet”."),
      thing("sand", "the sand at your feet", [[60, 240, 92, 150]], renew ? "You leave no red on it any more when you walk." : "It's trembling, very slightly. You shift your feet, out of time, as you've been taught."),
    ];
  },
  deserters: (e) => desertersSpots(e && isFind(e) ? e : null),
};

/** The things in a meeting's own picture (`HD/EVENT/`); `camp`: the look the botanists' camp has. */
export function eventSpots(kind: EventKind, e: Encounter | null, camp = 1): MeetingSpot[] {
  const stage = Math.max(1, Math.min(CAMP_STAGES, camp));
  if (kind === "botanists") return [...BOTANISTS(stage), ...CAMP[stage]];
  if (kind === "market" || kind === "sickChild") return [];
  return PICTURES[kind](e);
}

// ---- the villages ----------------------------------------------------------

/** What's on each square, day in, day out (HD/VILLAGE/MARKET1–6, HOMES1–6). */
const SQUARES: Record<VillageTile, readonly (readonly MeetingSpot[])[]> = {
  market: [
    [
      thing("crawler", "the caravan crawler", [[182, 202, 90, 110]], "It came in last night, and it leaves tonight. In between, everybody here has somebody to see about something."),
      thing("cloths", "the awnings", [[4, 176, 70, 100]], "Every trader has his own colour, and has had it for ten generations. The blue one's grandfather once moved his pole a step to the left. They still talk about it."),
      thing("tables", "the tables", [[20, 178, 100, 120]], "Dates, cloth, dates. The other things are under the table, and you have to know what to ask for."),
      thing("still", "the copper dew collector", [[298, 320, 84, 122]], "Polished until you can see the whole square in it, upside down."),
      thing("tower", "the great tower", [[250, 297, 0, 96]], "The crack in it has been there since before the pans were settled. A mark is painted at its end every spring. It's a hand longer than it was."),
    ],
    [
      thing("ramp", "the great ramp", [[92, 226, 76, 106]], "Two hundred and twelve steps. The children run it, for a date. The old ones count it, for the same reason."),
      thing("stalls", "the stalls", [[210, 320, 72, 110]], "Rugs, copper, and rope by the arm. He measures with his own arm, and he's the shortest man in the village. That's why they let him sell rope."),
      thing("well", "the well-house", [[26, 66, 90, 114]], "The lid has two locks on it. The keys belong to two families, and they haven't spoken to each other for thirty years."),
      thing("jars", "the clay jars", [[0, 32, 94, 116]], "Empty. When they're full they stand inside, and somebody sleeps next to them."),
      thing("arch", "the great arch", [[130, 204, 42, 76]], "There was a gate in it once. They took it down because nobody could remember what it was for. The hinges are still oiled every year."),
    ],
    [
      thing("lamps", "the brass lamps", [[104, 300, 36, 78]], "One for everybody who was born under the roof, and they're lit on the day. Tonight it will be four."),
      thing("suits", "the rack of stillsuits", [[256, 306, 80, 114]], "Patched, and patched again. “The patches are the best part of it,” they tell you. “That's where it doesn't leak.”"),
      thing("melons", "the melons", [[172, 216, 92, 112]], "A melon is nine tenths water. You can see what it costs by who's standing round it, and by how nobody is touching it."),
      thing("jars", "the great jars", [[0, 54, 88, 120]], "Taller than a child, and there's always a child who has tried."),
      thing("roof", "the great roof", [[84, 318, 4, 48]], "It's the only shade in half a day's walk. Whoever built it asked no rent for that, and so they made him a saint."),
    ],
    [
      thing("scales", "the scales", [[92, 122, 92, 112]], "He lays a date on the one side and nothing on the other, and shows you that it moves. Then he weighs the spice, a little to the left of it."),
      thing("sails", "the coloured cloths", [[62, 244, 44, 92]], "When the wind gets up the whole square strains at its ropes, as if it meant to put to sea. There are people here who know what a sea is. They've been told."),
      thing("sledge", "the loaded sledge", [[248, 318, 80, 116]], "Loaded for tonight. The runners are wrapped in cloth, so that it makes no sound that repeats."),
      thing("rugs", "the rolled carpets", [[156, 194, 92, 114]], "Unroll one, and there's the desert as it was before the spice, green and blue. The weaver has never seen it either. It's only how the pattern goes."),
      thing("roof", "the sweeping roof", [[160, 306, 28, 44]], "Some say it was a wing. It's stone, but you look at it for longer than you'd look at a roof."),
    ],
    [
      thing("arch", "the arch", [[140, 172, 56, 112]], "The next caravan is a speck in the middle of it. It has been a speck since this morning. Everybody has agreed not to say so."),
      thing("herbs", "the bundles of herbs", [[18, 42, 74, 100]], "Good against thirst, she says. You ask how. “You hold it in your mouth, and then you can't talk.”"),
      thing("left", "the stalls by the tower", [[60, 140, 80, 118]], "He has everything twice, and swears that it's the last one."),
      thing("right", "the stalls by the wall", [[176, 296, 82, 120]], "Baskets in baskets in baskets. The smallest would hold a ring. He won't sell it by itself."),
      thing("door", "the narrow door", [[42, 58, 50, 108]], "It's as narrow as that so that only one can come in at a time. It was built when that mattered. It's been mattering again."),
    ],
    [
      thing("still", "the copper dew collector", [[6, 44, 34, 110]], "The village drinks from it, and the square is where it is because of that. Nobody has ever leaned anything against it."),
      thing("spices", "the heaps of spices", [[104, 158, 88, 106]], "Yellow, red, and a brown one that he covers with his hand when you come near. Not that brown one. Only the good cumin."),
      thing("rugs", "the carpets on the rope", [[188, 220, 74, 102]], "They hang there every market day, and they've never been for sale. They're there so that the others look dear."),
      thing("cloths", "the awnings", [[100, 288, 68, 88]], "From roof to roof. Somewhere under there two people are arguing about a goat, and neither of them has one."),
      thing("jars", "the water jars", [[44, 78, 90, 110]], "Four, in a row, by size. The smallest is for guests. It's the only one that's full."),
    ],
  ],
  homes: [
    [
      thing("toy", "a toy in the sand", [[0, 32, 116, 132]], "A sandworm on wheels, carved by somebody who had seen one and didn't want to talk about it. The string has been chewed."),
      thing("washing", "the washing", [[84, 296, 76, 92]], "It dries in the time it takes to hang it up. They leave it out all the same. It's how you tell the neighbours that everybody's well."),
      thing("cistern", "the cistern", [[280, 316, 100, 122]], "The bucket stands beside it, upside down. It's been like that for a while: there's a ring under it where the wind hasn't been."),
      thing("doors", "the doors hung with cloth", [[206, 284, 94, 116]], "There isn't a lock in the whole street. If the cloth is down you call out, and if it's up you come in."),
      thing("ladder", "the ladder", [[96, 106, 92, 116]], "The bottom rung is missing. That's for the smallest one: until she can reach the second, she isn't allowed on the roof."),
    ],
    [
      thing("stairs", "the narrow stairs", [[68, 98, 86, 114], [190, 222, 80, 114]], "They go up between the houses and come out somewhere else. Everybody who grew up here has a way home that nobody else knows, and it's always the same one."),
      thing("bench", "the stone bench", [[10, 58, 102, 124]], "Worn into three hollows. The one in the middle is deeper. That's where whoever is telling it sits."),
      thing("cistern", "the cistern", [[254, 310, 90, 124]], "Rope, bucket, and a stone with a line on it. When the water is under the line nobody washes. It's been under the line since spring."),
      thing("rug", "the rug on the wall", [[166, 188, 60, 80]], "It's hung out when there's a birth in the house, and left until the sun has taken the red. This one is still very red."),
      thing("herbs", "the drying herbs", [[136, 164, 62, 82], [260, 290, 72, 90]], "You know the smell: it's in every sietch, and in the comm room, on the days when your mother has been there."),
    ],
    [
      thing("door", "the striped door cloth", [[64, 92, 78, 112]], "Somebody's eye is at the edge of it, about as high as your belt. It goes away. It comes back a little lower down."),
      thing("sandals", "the sandals", [[94, 112, 104, 116]], "One pair, and small. The others have gone out in boots."),
      thing("cistern", "the well", [[264, 318, 62, 120]], "The bucket hangs a hand above the lid, and swings. You can hear by the rope that it has been a long time since it came up heavy."),
      thing("bench", "the bench by the ladder", [[108, 154, 66, 114]], "A cloth is folded on it, and a cup stands on the cloth. It's for whoever comes by. It's empty, but it's there."),
      thing("smoke", "the smoke", [[168, 192, 34, 66]], "Bread, by the smell of it, and one loaf at that. They bake together here, turn by turn, and whoever has the oven has the news."),
    ],
    [
      thing("pots", "the flower pots", [[186, 274, 70, 122]], "Grey, thorny things that nobody could love, and somebody does: the leaves have been wiped."),
      thing("rugs", "the rugs on the railing", [[206, 246, 54, 76]], "Out for beating. By the look of them it's always just about to be done."),
      thing("fan", "the dew catcher on the balcony", [[238, 274, 34, 56]], "Cloth and wire, and it opens like a hand. In a year it catches as much as you're carrying on your belt."),
      thing("door", "the red door cloth", [[36, 58, 86, 120]], "It moves, and there's no wind. Behind it somebody is telling somebody else to come away from there."),
      thing("rock", "the doors in the rock", [[126, 188, 88, 116], [286, 312, 82, 122]], "Cut by hand into the rock. It's the coolest place in the village, and the oldest people live there. They say that it's for the coolness."),
    ],
    [
      thing("loom", "the loom", [[112, 148, 82, 116]], "Half a rug. You can see where she stopped: one thread hangs down, and the shuttle has been put where a child can't get at it."),
      thing("oven", "the clay oven", [[52, 88, 80, 118]], "There's a flat loaf inside on the wall. It'll burn if nobody comes. Somebody always does, and nobody ever saw who."),
      thing("washing", "the washing", [[80, 160, 46, 78], [198, 260, 70, 88]], "Four white, two red, and one very small one, which is the cleanest of them all."),
      thing("well", "the ones at the well", [[194, 232, 94, 114]], "They stop talking when you look over, and start again when you don't. It isn't about you. It is now."),
      thing("door", "the blue door cloth", [[22, 46, 44, 104]], "Dark blue: somebody in that house has died this year. When it has gone pale they'll take it down."),
    ],
    [
      thing("kite", "the kite on the roof", [[148, 168, 52, 78]], "It has been up there since the wind turned. The boy it belongs to has decided that it lives there now, and brings it things."),
      thing("cistern", "the cistern", [[72, 110, 76, 114]], "The rope is wound up tight, and there's a knot in it that wasn't made here. Somebody has been measuring how far down it is."),
      thing("doors", "the coloured doors", [[34, 66, 84, 114], [122, 146, 82, 110], [200, 212, 86, 102], [286, 306, 82, 112]], "Every one another colour, so that the children find home, and so that the grown-ups do, after market day."),
      thing("washing", "the washing", [[186, 262, 66, 82]], "Strung right across the street, at the height of a rider's neck. They say that it's only washing."),
      thing("smoke", "the smoke", [[158, 176, 18, 52], [282, 298, 40, 60]], "Straight up, both of them. No wind until evening, then, and everybody will sleep on the roofs."),
    ],
  ],
};

/** The people on a square, in the order of the meeting's figures (encounters.ts marketFigures, childFigures). */
const PEOPLE: Partial<Record<EventKind, readonly MeetingSpot[]>> = {
  market: [
    person("merchant", "the merchant", 0, "“Knives, water, and no questions,” he says. “The questions cost extra.”"),
    person("buyer", "a villager", 1, "He came for a length of cloth, and he's had it between his fingers for an hour. It's the best hour of his week, and he's not going to spoil it by buying."),
    person("seller", "the water seller", 2, "No shouting, no price on a board. Nobody who sells water has ever had to raise their voice."),
  ],
  sickChild: [
    person("mother", "the mother", 0, "She doesn't hold the child out to you. She only turns a little, so that you can see her face. The child's hand is closed round a carved worm, very tightly, and that's a good sign."),
    person("neighbour", "a neighbour", 1, "“We'd give her ours,” he says, “if there were any.” You can see his cups through the door behind him, upside down in a row."),
  ],
};

/** The things on a village's square (`view`: its close view VIL1–6), with the people met there while `e` lasts. */
export function squareSpots(view: number, tile: VillageTile, e: Encounter | null): MeetingSpot[] {
  const people = e ? (PEOPLE[e.kind] ?? []).filter((p) => p.figure! < e.figures.length) : [];
  return [...people, ...(SQUARES[tile][view - 1] ?? [])];
}

/** The spot at a point: the people in front, then small things over big ones. `figureAt`: which of the meeting's figures is drawn there (-1: none). */
export function meetingSpotAt(spots: readonly MeetingSpot[], x: number, y: number, figureAt: (x: number, y: number) => number = () => -1, slack = 1): MeetingSpot | null {
  // (their paintings are wider than the game's figures they stand in for: a few pixels beside one still count)
  for (const dx of [0, -3, 3, -6, 6, -9, 9]) {
    const n = x + dx >= 0 && x + dx < 320 ? figureAt(x + dx, y) : -1;
    const who = n >= 0 ? spots.find((s) => s.figure === n) : null;
    if (who) return who;
  }
  let best: MeetingSpot | null = null;
  let size = Infinity;
  for (const s of spots)
    for (const [x0, x1, y0, y1] of s.areas) {
      if (x < x0 - slack || x > x1 + slack || y < y0 - slack || y > y1 + slack) continue;
      const a = (x1 - x0 + 1) * (y1 - y0 + 1);
      if (a < size) [best, size] = [s, a];
    }
  return best;
}
