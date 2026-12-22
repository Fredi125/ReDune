/**
 * The villages' own meetings (not in the original game; rules in
 * WORLD/EVENTS.JSON, meetings in encounters.ts).
 *
 * The six villages of the pans (location kind 0x21, one per region 1, 3, 5,
 * 6, 9, 11: Arrakeen-, Tuono-, Oxtyn-, Tsympo-, Haga- and Sihaya-Pyons) are
 * where the smugglers live. Walk out of one into the desert and it has two
 * squares beside it (V), always there with their own view (the village's
 * close view VIL1..6, the houses' mirrored, or the profile's pictures
 * HD/VILLAGE/<TILE><n>.PNG), where its people meet you:
 *
 * - **the market square** (one step west): **market day** every
 *   `market.every` days (one day): a krys knife at a share of the local
 *   smuggler's price (`market.krys` percent of his price for item 2,
 *   SMUGGLERS DS:0x10D8 +9+2, in tens of kg), for the nearest sietch on
 *   your map (+0x16), or water for the nearest wind-trap with room (+0x1B)
 *   for `market.waterPrice` kg; one deal a market day;
 * - **the houses** (one step east): **a sick child** every
 *   `sickChild.every` days, for `sickChild.lasts` days: water from the
 *   nearest wind-trap that has it, for charisma (the deed "child") and a
 *   little of Paul's power (`sickChild.power`, once he has his powers); the
 *   mother tells of a quest at the nearest sietch that has none up, which
 *   is up there from then until done (footMap.ts toldKey). Turning her away
 *   costs charisma (the deed "childRefused").
 *
 * Each village keeps its own pace (a seeded phase per village and meeting,
 * the same all game). What's done is kept in the quest log
 * ("village|<n>|<kind>|<first day>" → the game hour, DS:2), so an older
 * save brings it back. The squares are there from the start; their
 * meetings come with the stillsuits, like the desert's (desert.ts
 * hasStillsuits). The meetings' people are drawn over the square's view
 * (QUEST_CHARS), each with its own HD picture.
 */
import type { FindRules, FindText } from "./encounters";
import { EXTRA_FIRST } from "./memory";
import { seeded, type QuestsDone, type Square, type VillageMark } from "./footMap";
import type { LocationRec } from "./world";

export type VillageKind = "market" | "sickChild";
/** In the order they're met when both are up. */
export const VILLAGE_KINDS: VillageKind[] = ["sickChild", "market"];
export const isVillageKind = (k: string): k is VillageKind => (VILLAGE_KINDS as string[]).includes(k);

/** A village's squares (V): the market square one step west, the houses one step east (+x = east, +y = south). */
export type VillageTile = "market" | "homes";
export interface VillageTileInfo {
  tile: VillageTile;
  s: Square;
  /** the meeting met there */
  kind: VillageKind;
  /** as the map's line says it */
  where: string;
  /** its view without a picture of its own: the village's close view, mirrored for the houses */
  mirror: boolean;
  /** what it is, for the Rooms tab and the prompt */
  about: string;
}
export const VILLAGE_TILES: VillageTileInfo[] = [
  { tile: "market", s: { x: -1, y: 0 }, kind: "market", where: "the market square", mirror: false, about: "the open square by the village gate where the caravans unload and the market is held" },
  { tile: "homes", s: { x: 1, y: 0 }, kind: "sickChild", where: "the houses", mirror: true, about: "the houses at the village's edge, where its people live" },
];
export const villageTile = (t: string): VillageTileInfo | null => VILLAGE_TILES.find((x) => x.tile === t) ?? null;
/** Its picture's id (game/hdVillage.ts): village/<view>/<TILE>. */
export const villageTileId = (view: number, tile: VillageTile) => `village/${view}/${tile.toUpperCase()}`;
/** What a square shows (scene.ts renderView): the village's close view, mirrored for the houses, under the square's own picture id. */
export function villageTileView(view: number, tile: VillageTile): { file: string; mirror: boolean; hdId: string } {
  return { file: villageViewFile(view), mirror: !!villageTile(tile)?.mirror, hdId: villageTileId(view, tile) };
}

/**
 * The people met on the villages' squares: not the game's characters, so
 * each has its own HD picture (HD/QUEST/<ID>.PNG, game/hdVillage.ts),
 * drawn over the square's view at its spot; without one, the nearest look
 * PERS.HSQ has (its HD/CHAR picture if the profile has one).
 */
export interface QuestChar {
  id: string;
  name: string;
  /** the PERS.HSQ look drawn for them */
  look: number;
  about: string;
}
export const QUEST_CHARS: QuestChar[] = [
  { id: "MERCHANT", name: "the merchant", look: 0x0d, about: "a prosperous trader of the pans on market day: a broad, cheerful man of fifty with a curled black moustache and a big cream turban, a saffron robe with a dark blue sash, an embroidered brown coat, purses and a small brass pair of scales at his belt, his arms folded, sizing up a customer" },
  { id: "BUYER", name: "a buyer", look: 0x0e, about: "a young villager of the pans haggling at the market: lean and clever, a sand-coloured headcloth, a patched grey-brown stillsuit under a frayed brick-red cloak, a straw bag over his shoulder, not convinced by the price" },
  { id: "WATERSELLER", name: "the water-seller", look: 0x0f, about: "an old wandering water-seller of the pans: wiry and weathered, a dark indigo headcloth, a long cream tunic, two fat leather waterskins on a harness, a row of small brass cups on his belt, a hand bell" },
  { id: "MOTHER", name: "the mother", look: 0x08, about: "a young mother of the pans, desperate for her sick child: a faded pale blue headcloth, a plain cream dress with a rust-red sash, a small sleeping girl wrapped in a rust-red shawl held close in her arms" },
  { id: "NEIGHBOUR", name: "a neighbour", look: 0x0e, about: "an old neighbour who came out of the houses with her, worried: stooped, a long thin white beard, a small round brown cap, a grey shawl over a worn purple-brown robe, a knotted walking stick" },
];
export const questChar = (id: string): QuestChar | null => QUEST_CHARS.find((c) => c.id === id) ?? null;
/** A quest character's key in the HD figures' atlas (above the looks 0..0x1F and the vehicles' keys). */
export const QUEST_KEY = 0x400;
export const questCharKey = (id: string) => QUEST_KEY + QUEST_CHARS.findIndex((c) => c.id === id);
export const questCharOfKey = (key: number): QuestChar | null => (key >= QUEST_KEY ? (QUEST_CHARS[key - QUEST_KEY] ?? null) : null);

/** A village of the game's table (not a pack's place). */
export const isVillage = (l: LocationRec) => l.kind === 0x21 && l.n < EXTRA_FIRST;
/** Its close view, VIL1..VIL6: resource 0x7A + (+0x00 region >> 1) (desert.ts loc_0380C). */
export const villageView = (l: LocationRec) => Math.min(6, Math.max(1, (l.region >> 1) + 1));
export const villageViewFile = (n: number) => `VIL${n}.HSQ`;
/** The six close views, as the Rooms tab names them (region → village). */
export const VILLAGE_VIEWS: { view: number; name: string }[] = [
  { view: 1, name: "Arrakeen-Pyons" },
  { view: 2, name: "Tuono-Pyons" },
  { view: 3, name: "Oxtyn-Pyons" },
  { view: 4, name: "Tsympo-Pyons" },
  { view: 5, name: "Haga-Pyons" },
  { view: 6, name: "Sihaya-Pyons" },
];

/** How often a village meeting comes (days) and how long it stays. */
export interface VillageRule extends FindRules {
  every: number;
  lasts: number;
}
export interface MarketText extends FindText {
  krys: string;
  water: string;
  quiet: string;
}
export interface SickChildText extends FindText {
  rumour: string;
  /** Paul's power grew a little (only said when it did) */
  power: string;
  /** turning her away */
  refused: string;
  /** a quiet day at the houses */
  quiet: string;
}
export interface MarketRules extends VillageRule {
  /** the krys knife's price, percent of the village smuggler's */
  krys: number;
  /** kg of spice for the water (`amount` measures) */
  waterPrice: number;
  text: MarketText;
}
export interface SickChildRules extends VillageRule {
  /** Paul's power (DS:0x1176) up by this much once he has his powers (2 and more) */
  power: number;
  text: SickChildText;
}

export const MARKET_TEXT: MarketText = {
  meet:
    "It's market day in {village}. Under awnings of spice-cloth the people of the pans trade what the caravans brought in: dates, stillsuit patches, sealed waterskins, and on one blanket a row of krys knives. Children run between the stalls, and an old man haggles over a dew collector as if his life hung on it.",
  krys: "You buy a krys knife for {price} ({before} → {after} kg of spice). It goes to {place} with the next caravan: {kBefore} → {kAfter} krys knives there.",
  water: "You buy {water} measures of water for {price} ({before} → {after} kg of spice). The trader's crawler takes it to the wind-trap at {place}: {wBefore} → {wAfter}.",
  done: "The deal is struck.",
  nothing: "You can't strike a deal today.",
  left: "You leave the market to its noise.",
  quiet:
    "A quiet day in {village}: the women draw water at the cistern and the men patch stillsuits in the shade of the walls, while the children chase each other between the houses.",
};

export const SICK_CHILD_TEXT: SickChildText = {
  meet: "At the edge of {village} a woman runs out to you with a child in her arms. The child is burning with fever and her lips are cracked: the village cistern is nearly dry, and the water-sellers want more than she has. \"Please. A little water, and she will live.\"",
  done: "{n} measures of water come from the wind-trap at {place} ({before} → {after}). By evening the fever breaks; the mother presses your hands and won't let go.",
  rumour: "\"My husband rides with the water caravans,\" she says. \"The Fremen of {quest} need help with something out in the dunes. Go to them: they'll follow the one who saved my child.\"",
  power: "As the fever breaks Paul feels a stillness in him, as if the desert had answered (his power {before} → {after}).",
  refused: "You turn away. Behind you the woman sinks down by the wall with her child, and the people of {village} watch you go.",
  nothing: "No wind-trap of yours has {n} measures to spare.",
  left: "You leave them to the village healers.",
  quiet:
    "The houses of {village} doze in the heat: a woman beats a rug against a wall, two boys mend a dew collector, and an old man sleeps in a doorway.",
};

export const DEFAULT_MARKET: MarketRules = { on: true, amount: [20, 30], every: 3, lasts: 1, krys: 70, waterPrice: 150, text: MARKET_TEXT };
export const DEFAULT_SICK_CHILD: SickChildRules = { on: true, amount: [5, 15], every: 5, lasts: 2, power: 2, text: SICK_CHILD_TEXT };
export const MAX_CHILD_POWER = 20;
export const MAX_VILLAGE_EVERY = 30;

/** How the map's line names each meeting. */
export const VILLAGE_NAMES: Record<VillageKind, string> = { market: "market day", sickChild: "a sick child" };

const mod = (a: number, b: number) => ((a % b) + b) % b;
/** A village meeting's phase: seeded per village and meeting, the same all game. */
const phase = (n: number, kind: VillageKind, every: number) => Math.floor(seeded(Math.imul(n + 1, 0x7feb352d) ^ (kind === "market" ? 0x3c6ef372 : 0x1b873593))() * every);
/** The first day of the meeting's time that holds `day` (it's up from then for `lasts` days). */
export const villageStart = (n: number, kind: VillageKind, day: number, every: number) => day - mod(day + phase(n, kind, every), every);
export const villageKey = (n: number, kind: VillageKind, start: number) => `village|${n}|${kind}|${start}`;

/**
 * The squares of village `l` today (`day` = (DS:2 + 3) >> 4), each with
 * what's up there (none when `l` isn't a village): its meeting when it's
 * on, up and not done by `time` (DS:2), else when it comes next.
 * `meetings` false (no stillsuits yet): the squares, quiet.
 */
export function villageNow(l: LocationRec, day: number, time: number, done: QuestsDone, rules: Record<VillageKind, VillageRule>, meetings = true): VillageMark[] {
  if (!isVillage(l)) return [];
  return VILLAGE_TILES.map((t) => {
    const mark: VillageMark = { s: { ...t.s }, tile: t.tile, where: t.where, view: villageView(l), kind: null, key: null, name: null, next: null };
    const r = rules[t.kind];
    if (!meetings || !r.on) return mark;
    const every = Math.max(1, r.every);
    const start = villageStart(l.n, t.kind, day, every);
    const key = villageKey(l.n, t.kind, start);
    const up = day - start < Math.max(1, Math.min(r.lasts, every)) && !done.hasBy(key, time);
    if (up) Object.assign(mark, { kind: t.kind, key, name: VILLAGE_NAMES[t.kind] });
    else mark.next = { name: VILLAGE_NAMES[t.kind], days: start + every - day };
    return mark;
  });
}
