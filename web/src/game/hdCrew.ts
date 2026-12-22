/**
 * Pictures of the people who live at the old station for good
 * (engine/stationCrews.ts), drawn over the rooms they look after (hdStation.ts
 * `drawPeople`): `HD/CREW/<ID>.PNG`, a cut-out figure, or one on a plain
 * colour that's taken out like a character's (hdChars.ts `keyBackground`).
 * Until one is painted, one of the profile's Fremen stands there; a thing of
 * theirs (CAMP) only shows when it's painted.
 */
import { CREWS, WORKERS } from "../engine/stationCrews";
import { ROOM_NAMES } from "../engine/station";
import { keyOf } from "./files";

export interface CrewFigure {
  pic: string;
  name: string;
  /** what it shows, and how it stands, for the prompt */
  about: string;
  pose: string;
  /** the plain colour that's nowhere in it */
  key: "green" | "magenta";
}
export const CREW_FIGURES: readonly CrewFigure[] = [
  { pic: "SWEEPER", name: "Sweeper", about: "a Fremen man in his forties sweeping up sand: he bends forward with both hands on a long-handled wooden shovel, its blade low to the floor in front of him with a little sand on it. A cloth is tied over his nose and mouth and pushed down round his neck, his sleeves are rolled up, his robe is tucked up into his belt.", pose: "seen from the side, three-quarter view, facing left", key: "green" },
  { pic: "CARRIER", name: "Boy with a basket", about: "a young Fremen carrying a big round woven basket full of sand on one shoulder, one hand up to hold it, walking, the other arm out a little for balance. A strip of cloth round the forehead, dusty robe over a patched stillsuit, bare forearms.", pose: "walking towards the left, three-quarter view from the front", key: "green" },
  { pic: "MECHANIC", name: "Mechanic", about: "a Fremen mechanic at work on an engine: he kneels on one knee with his back half turned to us, a long iron wrench in both hands at the height of his chest, a coil of cable over one shoulder. Beside his knee on the ground stand a small lit brass hand lantern and an open roll of tools. Dark oil stains on his sleeves and his headcloth.", pose: "kneeling, seen from behind and from the right, facing left; leave out the engine itself", key: "green" },
  { pic: "SMITH", name: "Smith", about: "a broad Fremen woman who works a metal press: a scorched leather apron over her stillsuit, thick gloves to the elbow, old round goggles pushed up on her forehead, grey-streaked hair tied back. She holds a glowing orange piece of iron, a hand's length, away from herself in long tongs.", pose: "standing, three-quarter view, facing right", key: "green" },
  { pic: "PUMPMAN", name: "Pump man", about: "an old Fremen who looks after a water pump: he leans one ear towards something, listening, one hand cupped behind it, a lit brass hand lantern held low in the other. Big iron keys and a valve handle hang from his belt. A white beard, a very patched stillsuit, wet boots.", pose: "standing, leaning a little to the right, three-quarter view, facing right", key: "green" },
  { pic: "FILLER", name: "Girl with water skins", about: "a young Fremen woman filling water skins: she kneels and holds the neck of a bulging leather water skin with both hands, very carefully, and two full skins and a small brass measuring cup lie beside her knees. Her hood is down, two long braids with water rings tied into them.", pose: "kneeling, seen from the side, facing left; no water and no floor in the picture", key: "green" },
  { pic: "WATCHER", name: "Weather watcher", about: "a Fremen weather watcher sitting on a low wooden stool with his back to us, an open ledger on his knees and a stub of a pencil in his hand, his head lifted to look at something high in front of him. His cloak hangs down over the back of the stool, a wind gauge with four small cups is strapped to his shoulder.", pose: "sitting on the stool, seen from behind, turned a little to the right", key: "green" },
  { pic: "GARDENER", name: "Gardener", about: "a Fremen woman planting: she kneels with her sleeves rolled up and both hands cupped round a small green seedling with a ball of dark wet soil. Beside her knees stands a flat wooden tray with more seedlings, and a short trowel is stuck in her belt. Soil on her cheek, a faded green headcloth.", pose: "kneeling, three-quarter view from the front, looking down, facing left; no floor and no flower bed in the picture", key: "magenta" },
  { pic: "WATERER", name: "Gardener with a can", about: "a tall Fremen man carrying a dented copper watering can with a long spout in both hands, held level like something precious, not pouring. Seed bags hang from his belt, a string of small wooden plant labels round his neck, soil on his knees.", pose: "standing, walking slowly, three-quarter view, facing right", key: "magenta" },
  { pic: "GUARD", name: "Guard", about: "a Fremen guard: a lean woman in a desert cloak over a stillsuit, the hood up, a long laser rifle held slanting across her body with both hands, a krys knife at her belt, feet apart.", pose: "standing still and straight, three-quarter view, facing left, looking at us from the corner of her eye", key: "green" },
  { pic: "LOOKOUT", name: "Guard off his watch", about: "a Fremen guard off his watch: he sits on a battered black metal ammunition crate and warms his hands over a small iron brazier with glowing coals that stands on three legs in front of him; a laser rifle leans against the crate, a tin cup stands beside him.", pose: "sitting, seen from the side, facing right", key: "green" },
  { pic: "SENTRY", name: "Sentry", about: "a very old Fremen keeping watch: he sits cross-legged on a folded blanket, wrapped in his cloak, his eyes shut, a krys knife in its sheath across his knees. In one hand he holds a taut thin cord that runs down out of the picture in front of him, and a small brass bell is tied to the cord. A small oil lamp stands beside him.", pose: "sitting cross-legged, three-quarter view, facing right", key: "green" },
  { pic: "COOK", name: "Cook", about: "an old Fremen woman who cooks for thirty: small, round and very upright, sleeves rolled up over strong forearms, a stained apron, a scarf round her white hair, a long wooden ladle in one hand like a sceptre and the other hand on her hip. She has an opinion about you.", pose: "standing, three-quarter view, facing left", key: "green" },
  { pic: "HEALER", name: "Healer", about: "a Fremen healer: a calm woman in her fifties, a pale cloth tied over her robe, a small steaming bowl carried in both hands, a bunch of dried herbs and little brown bottles in loops on her belt.", pose: "standing, three-quarter view, facing right", key: "magenta" },
  { pic: "MASTER", name: "Drill master", about: "an old Fremen drill master: scarred, wiry, one eye white, standing with a long practice staff planted upright in one hand and the other hand behind his back, looking on. A training knife of bent tin is pushed through his belt.", pose: "standing, three-quarter view, facing left", key: "green" },
  { pic: "TEACHER", name: "Teacher", about: "a Fremen teacher of plants: a thin man with a grey beard and a stack of small hand-drawn cards of leaves and roots under one arm, holding up a single tiny seedling between two fingers to show it to somebody.", pose: "standing, three-quarter view, facing right", key: "magenta" },
  { pic: "READER", name: "Chart reader", about: "a Fremen woman who reads charts: two long rolled-up charts under one arm, one hand raised with the finger pointing, as if along a line on a wall in front of her. Ink on her fingers, a magnifying glass on a cord round her neck.", pose: "standing, seen in three-quarter view from behind, facing left", key: "green" },
  { pic: "CAMP", name: "Bedrolls", about: "the sleeping corner of a few Fremen who live in an old abandoned desert station. Three bedrolls: two rolled up and tied, one spread out with a folded striped blanket in faded red and cream on it; a tall clay water jar with a cup turned over on its lid; a patched desert cloak and a stillsuit hood folded on a small wooden chest; one small brass lamp, lit. No people.", pose: "Seen from a standing person's eye height, a little from above, all of it close together in one low wide group, about twice as wide as high.", key: "green" },
];
const extOf = (ext: string) => ext.replace(/^\./, "").toUpperCase().replace("JPEG", "JPG");
/** `HD/CREW/SMITH.PNG` */
export const crewPicturePath = (pic: string, ext = "PNG") => `HD/CREW/${pic}.${extOf(ext)}`;
/** Whose picture a profile file is, or null. */
export function parseCrewPath(path: string): string | null {
  const m = /^HD\/CREW\/([A-Z]+)\.(PNG|JPE?G|WEBP)$/.exec(keyOf(path).replace(/^\/+/, ""));
  return m && CREW_FIGURES.some((f) => f.pic === m[1]) ? m[1] : null;
}
/** Where one is seen: "the hangar, once six mechanics live there". */
export function crewWhere(pic: string): string {
  const at = WORKERS.filter((w) => w.pic === pic).map((w) => {
    const c = CREWS.find((x) => x.id === w.crew)!;
    return `${ROOM_NAMES[c.room]}, with the ${c.names}`;
  });
  return at.join("; ");
}

/** The rooms somebody lives in, in the order the player comes to see them, and who's drawn there. */
export const CREW_ROOMS: readonly { room: number; pics: string[] }[] = [...new Set(CREWS.map((c) => c.room))].map((room) => ({
  room,
  pics: [...new Set(WORKERS.filter((w) => CREWS.some((c) => c.id === w.crew && c.room === room)).map((w) => w.pic))],
}));

const KEYS = { green: "pure bright green #00FF00", magenta: "pure magenta #FF00FF" };
/** A prompt for one of them (attach two of the profile's Fremen, HD/CHAR/0X0E and 0X0F, and the room's picture). */
export function crewPrompt(pic: string): string {
  const f = CREW_FIGURES.find((x) => x.pic === pic);
  if (!f) return "";
  const thing = pic === "CAMP";
  return `${thing ? "Paint a small group of objects" : "Paint one full-length figure"} for a remastered version of the 1992 Dune video game by Cryo: ${f.about}

${thing ? f.pose : `Pose: ${f.pose}.

One of the ordinary Fremen of Arrakis who live and work in an old abandoned desert station, not one of the game's named characters and not a likeness of any film actor. The first two attached pictures are Fremen of the same people: the same kind of worn, sand-coloured desert robes over fitted stillsuits, sun-darkened skin and blue-in-blue eyes. Give this one a face, age and clothes of their own, as described.`}

Style: the same as the first two attached pictures: detailed painted concept art, ${thing ? "" : "natural human proportions, "}with even, soft, neutral light, a little warm from above (the game darkens it for the room), sharp edges all round. The third attached picture only shows the room it will be put into: match how it's painted, but paint nothing of the room itself.

${thing ? "Show all of the objects whole" : "Show the whole figure from the top of the head to the feet, with everything they carry"}, nothing cropped, on nothing: no floor, no ground, no shadow on the ground, no wall.

Background: transparent. If that isn't possible, one flat plain colour, ${KEYS[f.key]}, the same everywhere, with no gradient, texture or vignette, and no ${f.key} light on anything. No text, letters or signs, no frame, border or logo.`;
}
