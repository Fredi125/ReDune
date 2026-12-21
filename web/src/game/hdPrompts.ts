/**
 * Prompts for an image generator, for the characters' HD pictures
 * (HD/CHAR/0X<look>.PNG): the room figure repainted to look like the
 * character's own close-up (the talking head shown while you talk), quirks
 * and all. Attach the figure's template (pose, size) and the close-up (face,
 * hair, clothes): Rooms tab → 👥 → 🖼 HD pictures of the characters.
 *
 * The descriptions were written from the close-ups as the game composes them
 * (codecs/portrait.ts, frame 0 of animation 0) and from the PERS.HSQ figures.
 */

import { lookName } from "./hdChars";

export interface CharLookInfo {
  /** The talking head (LETO.HSQ …); others the game also uses for this look. */
  portrait: string;
  also?: string[];
  /** Face and hair, as in the close-up. */
  face: string;
  /** The touches that make the character: kept, not smoothed away. */
  quirks: string;
  /** What the figure wears (the figure's colours). */
  clothes: string;
  /** The figure's pose. */
  pose: string;
  /** A note on the close-up's colours, when they differ from the figure's. */
  colours?: string;
  /** The plain background to ask for when transparency isn't possible (default pure green #00FF00, keyed out by `keyBackground`). */
  background?: string;
}

/** The plain background a look's prompt asks for. */
export const charBackground = (look: number) => CHAR_INFO[look]?.background ?? "pure green #00FF00";

export const CHAR_INFO: Record<number, CharLookInfo> = {
  0x00: {
    portrait: "LETO.HSQ",
    face: "a hard, square-jawed face with deep lines and heavy brows, pale grey-blue eyes under a stern frown, dark hair streaked with grey combed up and back into one sharp crest",
    quirks: "the pointed crest of hair, the deep frown lines, the stiff, proud bearing of a duke",
    clothes: "the black Atreides uniform: a high collar striped grey and red, a silver cord hanging from the shoulder, the small red Atreides hawk on the chest, tall black boots",
    pose: "standing straight, arms down",
  },
  0x01: {
    portrait: "JESS.HSQ",
    face: "a calm, beautiful pale face with full lips and a level, knowing gaze; copper-red hair sculpted high into a heart shape that rises in two curls over the forehead",
    quirks: "the tall heart-shaped hair, the collar curling out like waves, the stillness of a Bene Gesserit",
    clothes: "a deep blue gown with a long cape, its tall collar curling out in waves around the neck",
    pose: "standing, arms down, the cape falling to the floor",
  },
  0x02: {
    portrait: "HAWA.HSQ",
    face: "an old, gaunt face with sunken cheeks, heavy-lidded pale eyes, a long sharp nose and short dark hair cropped close to the skull, and the dark red stain of sapho juice on his lips",
    quirks: "the red-stained lips of a Mentat, the wide stiff collar standing up round the head, the hunched, watchful old age",
    clothes: "a long dark red robe down to the feet, a wide stiff white-grey collar rising round the neck, a purple patterned panel at the shoulder",
    pose: "standing, hands together in front",
  },
  0x03: {
    portrait: "IDAH.HSQ",
    face: "a broad, scowling face with a square jaw and heavy black brows; jet-black hair with a widow's peak, swept out at the sides into two sharp points like horns",
    quirks: "the two horn-like points of hair, the scowl, the arms folded across the chest of a swordmaster",
    clothes: "the black Atreides uniform with grey piping on the shoulders and the red hawk on the chest, black boots",
    pose: "standing with his arms folded across his chest",
  },
  0x04: {
    portrait: "GURN.HSQ",
    face: "a bald, lumpy head with wild tufts of straw-blond hair sticking out over the ears, pale green eyes, a crooked half-grin and the inkvine scar running down his cheek to the jaw",
    quirks: "the tufts of hair, the scar, the crooked grin of a warrior-troubadour",
    clothes: "a long black coat buttoned to the neck, with thin blue piping and the red hawk on the chest",
    pose: "standing, hands together in front",
  },
  0x05: {
    portrait: "STIL.HSQ",
    face: "a lean, hard face framed by a sand-coloured hood, a black moustache and a long forked black beard curling into points, the deep blue-in-blue eyes of the Fremen",
    quirks: "the hood, the forked beard, the blue-in-blue eyes, the tall staff of a Naib",
    clothes: "layered sand and ochre Fremen robes over a ribbed stillsuit, the hood up",
    pose: "standing, holding a tall staff upright",
  },
  0x06: {
    portrait: "KYNE.HSQ",
    face: "a weathered old face with deep laugh lines and a kindly smile, blue-in-blue eyes, lost in an enormous wind-blown mane of ginger-blond hair and a long beard",
    quirks: "the huge wild mane and beard, the warm smile, the blue-in-blue eyes",
    clothes: "a blue stillsuit with a long blue cape and a bandolier of brown pouches across the chest",
    pose: "standing, one hand at the chest",
  },
  0x07: {
    portrait: "CHAN.HSQ",
    face: "a young woman with long, dark brown curling hair, full lips and the blue-in-blue eyes of the Fremen",
    quirks: "the long dark curls, the blue-in-blue eyes, the tall ribbed collar",
    clothes: "a fitted blue stillsuit with a tall ribbed collar",
    pose: "standing, arms down",
  },
  0x08: {
    portrait: "HARA.HSQ",
    face: "a young woman with a calm oval face and blue-in-blue eyes, her dark brown hair shaped into a smooth rounded helmet that flares out at the sides",
    quirks: "the smooth helmet of hair flaring at the sides, the blue-in-blue eyes",
    clothes: "a fitted blue stillsuit",
    pose: "standing, hands together at the waist",
  },
  0x09: {
    portrait: "BARO.HSQ",
    face: "an enormously fat, bald, red-skinned man with a small face, tiny eyes and a gaping mouth",
    quirks: "the huge floating bulk, the gaping mouth, the suspensor harness holding him up",
    clothes: "nothing but a purple harness of straps with hexagonal silver suspensor buckles and a loincloth",
    pose: "hands on his hips, floating just above the ground on his suspensors",
  },
  0x0a: {
    portrait: "FEYD.HSQ",
    face: "a young, handsome, cruel face with narrow eyes and short spiky copper-red hair",
    quirks: "the spiky copper hair, the narrow, cruel eyes, the arrogant stance",
    clothes: "a fitted dark red-brown fighting suit crossed with straps, tall boots (in the close-up, a high ribbed purple collar)",
    pose: "standing, hands on his hips",
  },
  0x0b: {
    portrait: "EMPR.HSQ",
    face: "an old, gaunt, haughty face with thin lips, his hair shaped into three sharp horns like a crown: one rising from the top of the head and one curving out from each side",
    quirks: "the three horns of hair, the haughty old face, the black and gold of the Padishah Emperor",
    clothes: "a black high-collared uniform with a gold diamond-shaped clasp at the throat, a long black cloak and a gold belt",
    pose: "standing, hands together at the waist",
  },
  0x0c: {
    portrait: "HARK.HSQ",
    face: "a brutal, flat-headed Harkonnen officer with a heavy grimacing face and bared teeth",
    quirks: "the grimace with bared teeth, the bulk of the quilted armour, the long sword held point down",
    clothes: "black armour of quilted square plates with rust-red shoulder guards, a red Harkonnen emblem on the chest, a long dark cloak",
    pose: "standing, a long sword held point down in one hand",
    colours: "The close-up is lit purple; keep the figure's own colours (black and rust-red).",
  },
  0x0d: {
    portrait: "SMUG.HSQ",
    face: "a shaven head with two black tufts of hair rising like horns, a thick black beard, cunning blue eyes",
    quirks: "the two horn-like tufts, the thick beard, the sly look",
    clothes: "a long dark red robe with a layered collar, the hands tucked in the sleeves",
    pose: "standing, arms folded into the sleeves",
  },
  0x0e: {
    portrait: "FRM1.HSQ",
    face: "a lean face with sharp cheekbones, black hair slicked back into spiky points, a black goatee and moustache, blue-in-blue Fremen eyes",
    quirks: "the spiky slicked-back hair, the goatee, the blue-in-blue eyes",
    clothes: "a fitted blue stillsuit (in the close-up, with a huge ribbed blue collar)",
    pose: "standing, arms down",
  },
  0x0f: {
    portrait: "FRM2.HSQ",
    face: "a hard face with black hair rising into sharp spikes, a black goatee and moustache, blue-in-blue Fremen eyes",
    quirks: "the spiky black hair, the goatee, the tall pointed collar",
    clothes: "a ribbed orange-brown Fremen robe with a tall pointed collar",
    pose: "standing, arms down",
  },
  0x10: {
    portrait: "FRM3.HSQ",
    face: "a gaunt, balding head with tufts of black hair sticking out in spikes at the top and over the ears, a thin drooping moustache, a long black goatee split into points, sunken cheeks, blue-in-blue Fremen eyes",
    quirks: "the spiky tufts of hair around the bald crown, the long pointed goatee, the gaunt cheeks, the blue-in-blue eyes",
    clothes: "a fitted bright green stillsuit with a woven diamond pattern on the chest and a high round collar (in the close-up, ribbed green armour with huge rounded shoulders)",
    pose: "standing, arms down",
    colours: "The figure's greens are the game's own: keep them bright green, not olive or teal.",
    background: "pure magenta #FF00FF",
  },
  0x11: {
    portrait: "GURN.HSQ",
    face: "a bald, lumpy head with wild tufts of straw-blond hair, the inkvine scar on his cheek, his eyes closed in pain",
    quirks: "the tufts of hair, the scar",
    clothes: "a long black coat with thin blue piping, torn and dusty",
    pose: "lying on his back, wounded",
  },
  0x12: {
    portrait: "HARK.HSQ",
    face: "a brutal, flat-headed Harkonnen officer with a heavy grimacing face and bared teeth",
    quirks: "the grimace, the bulk of the quilted armour",
    clothes: "black armour of quilted square plates with rust-red shoulder guards, a red Harkonnen emblem on the chest",
    pose: "standing, his wrists chained together in front of him",
    colours: "The close-up is lit purple; keep the figure's own colours (black and rust-red).",
  },
};

/** The close-up's file for a look (null: none, e.g. the messages). */
export const portraitOf = (look: number): string | null => CHAR_INFO[look]?.portrait ?? null;

/** A prompt for an image generator: attach the figure's template first, then the close-up. */
export function charPrompt(look: number): string {
  const name = lookName(look).replace(/,.*$/, "");
  const c = CHAR_INFO[look];
  if (!c) return "";
  const lying = look === 0x11;
  return `Repaint the first attached picture (a character figure from the 1992 Dune video game by Cryo, blown up) as a high-resolution painting of the same character: ${name}.

The second attached picture is the same character's close-up from the game, shown while you talk to them. Make the figure look like that close-up: ${c.face}. Keep the quirks of the game's own art, they are what makes the character: ${c.quirks}. It is the game's character, not a likeness of any film actor.${c.colours ? ` ${c.colours}` : ""}

Keep the figure's pose, proportions and the direction it faces exactly as in the first picture (${c.pose}): the game draws this painting exactly where its figure ${lying ? "lies" : "stands"}, mirrored in some rooms, so the head, shoulders and feet must stay where they are. Clothes: ${c.clothes}. Show the whole figure from the top of the head to the feet, nothing cropped, on nothing (no floor, no shadow on the ground).

Style: detailed painted concept art like the close-up, with even, neutral light (the figure is shown in many different rooms), sharp edges around the figure.

Background: transparent. If that isn't possible, one flat plain colour (${charBackground(look)}) that appears nowhere in the figure, with no gradient, texture or vignette. No text, frame, border or logo.

${lying ? "Landscape format, the figure filling the width of the picture." : "Portrait format, the figure filling the height of the picture."}`;
}

// ---------------------------------------------------------------------------
// The views on foot (Rooms tab → 🌄 Desert views).

/** The dune views DN20–DN38 and the green views VG01–VG10 (desert.ts `desertView`). */
export const isGreenView = (name: string): boolean => /^VG/i.test(name);

/**
 * The prompt for a view on foot (HD/VIEW/<name>@<light>.PNG). These are
 * recoloured like the views from outside, from the original's colours at the
 * same spot (hdSky.ts), so unlike the meetings the layout must not move. The
 * same view comes back on many squares and the game draws people, trail
 * clues and meetings over it: the sand stays empty. A second attachment is
 * one already painted, for the style.
 */
export function desertViewPrompt(name: string, size = { width: 1920, height: 1094 }): string {
  const green = isGreenView(name);
  const what = green
    ? "the green desert of Arrakis, where the Fremen's planting has taken hold among the dunes, with huge twisted trunks, smooth and ribbed like wind-carved sandstone and the colour of the sand, broad serrated leaves of deep and olive green with pale spots, round green pods where the reference shows them, clumps of low palm-like plants on the dunes beyond, and rose and ochre sand rippled by the wind between them"
    : "the open deep desert of Arrakis seen from the sand, with rose and ochre dunes, sharp wind-cut crests, rippled slopes and deep shadowed slip faces";
  const keep = green ? "every trunk, leaf, plant, dune crest and shadow" : "every dune crest, field of ripples, shadow and distant ridge";
  const empty = green
    ? "Leave the sand between the plants empty: no people, no animals, no footprints or tracks, no rocks, bones, wrecks, buildings or plants that aren't in the reference."
    : "Leave the sand empty: no people, no animals, no footprints or tracks, no rocks, plants, bones, wrecks or buildings that aren't in the reference.";
  const ratio = (Math.floor((100 * size.width) / size.height) / 100).toFixed(2);
  return [
    `Repaint the attached picture as a high-resolution painting of the same view, for a remastered version of the 1992 Dune video game by Cryo: ${what}, under a clear sky that deepens from pale blue at the horizon to dark blue at the top, with distant violet mountains along the horizon where the reference shows them.`,
    `Keep the composition exactly as it is: same camera, same horizon line, ${keep} in the same place, at the same size and with the same outline. This painting will be laid precisely over the original picture inside the game, and the game recolours it for every hour of the day from the original's colours at the same spot, so nothing may move, grow, shrink or be added at the edges.`,
    `Keep the light and colours of the attachment: the same time of day, the same sky and sand colours${green ? ", the same greens" : ""} and the same direction of the shadows. Keep the sky clear: no clouds, no sun, no moons, no birds.`,
    `Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, crisp crests, soft haze toward the horizon${green ? ", lush leaves with visible veins and the trunks' ribbed bark" : ""}. If a second picture is attached, it is another of these views already painted for this remaster: match its sky, its sand colours, its light and its brushwork, but not its layout.`,
    `${empty} The same view is shown on many squares of the desert, and the game draws its people, trail clues and meetings on top. No text, frame, border, logo or interface. The bottom edge must stay ${green ? "ground" : "sand"}, because the game's menu bar sits directly below it.`,
    `Output the same wide landscape format as the attachment (${size.width}×${size.height}, about ${ratio}:1), with nothing cropped.`,
  ].join("\n\n");
}
