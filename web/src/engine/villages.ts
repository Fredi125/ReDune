/**
 * The villages' own meetings (not in the original game; rules in
 * WORLD/EVENTS.JSON, meetings in encounters.ts).
 *
 * The six villages of the pans (location kind 0x21, one per region 1, 3, 5,
 * 6, 9, 11: Arrakeen-, Tuono-, Oxtyn-, Tsympo-, Haga- and Sihaya-Pyons) are
 * where the smugglers live. Walk out of one into the desert and the square
 * just south of it (V, one step: the game shows DV1 there, the village from
 * close by) is where its people meet you:
 *
 * - **market day** every `market.every` days (one day): a krys knife at a
 *   share of the local smuggler's price (`market.krys` percent of his
 *   price for item 2, SMUGGLERS DS:0x10D8 +9+2, in tens of kg), for the
 *   nearest sietch on your map (+0x16), or water for the nearest wind-trap
 *   with room (+0x1B) for `market.waterPrice` kg; one deal a market day;
 * - **a sick child** every `sickChild.every` days, for `sickChild.lasts`
 *   days (then the healers have done what they could): water from the
 *   nearest wind-trap that has it, for charisma (the deed "child"); the
 *   mother tells of a sietch where a quest waits.
 *
 * When both are up the child comes first. Each village keeps its own pace
 * (a seeded phase per village and meeting, the same all game). What's done
 * is kept in the quest log ("village|<n>|<kind>|<first day>" → the game
 * hour, DS:2), so an older save brings it back. No meetings before the
 * stillsuits, like the desert's (desert.ts hasStillsuits).
 */
import type { FindRules, FindText } from "./encounters";
import { EXTRA_FIRST } from "./memory";
import { seeded, type QuestsDone, type Square, type VillageMark } from "./footMap";
import type { LocationRec } from "./world";

export type VillageKind = "market" | "sickChild";
/** In the order they're met when both are up. */
export const VILLAGE_KINDS: VillageKind[] = ["sickChild", "market"];
export const isVillageKind = (k: string): k is VillageKind => (VILLAGE_KINDS as string[]).includes(k);

/** The village square (V): one step south of the village (north = −y). */
export const VILLAGE_SQUARE: Square = { x: 0, y: 1 };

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
}
export interface MarketRules extends VillageRule {
  /** the krys knife's price, percent of the village smuggler's */
  krys: number;
  /** kg of spice for the water (`amount` measures) */
  waterPrice: number;
  text: MarketText;
}
export interface SickChildRules extends VillageRule {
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
  rumour: "\"My husband rides with the water caravans,\" she says. \"At {quest} the Fremen speak of something waiting out in the dunes.\"",
  nothing: "No wind-trap of yours has {n} measures to spare.",
  left: "You leave them to the village healers.",
};

export const DEFAULT_MARKET: MarketRules = { on: true, amount: [20, 30], every: 3, lasts: 1, krys: 70, waterPrice: 150, text: MARKET_TEXT };
export const DEFAULT_SICK_CHILD: SickChildRules = { on: true, amount: [5, 15], every: 5, lasts: 2, text: SICK_CHILD_TEXT };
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
 * The village square of `l` today (`day` = (DS:2 + 3) >> 4) with what's up
 * there (null when `l` isn't a village): the first meeting that's on, up
 * and not done by `time` (DS:2); else the next one coming.
 */
export function villageNow(l: LocationRec, day: number, time: number, done: QuestsDone, rules: Record<VillageKind, VillageRule>): VillageMark | null {
  if (!isVillage(l)) return null;
  const mark: VillageMark = { s: { ...VILLAGE_SQUARE }, view: villageView(l), kind: null, key: null, name: null, next: null };
  let next: { name: string; days: number } | null = null;
  for (const kind of VILLAGE_KINDS) {
    const r = rules[kind];
    if (!r.on) continue;
    const every = Math.max(1, r.every);
    const start = villageStart(l.n, kind, day, every);
    const key = villageKey(l.n, kind, start);
    const up = day - start < Math.max(1, Math.min(r.lasts, every)) && !done.hasBy(key, time);
    if (up && !mark.kind) Object.assign(mark, { kind, key, name: VILLAGE_NAMES[kind] });
    const days = up ? 0 : start + every - day;
    if (!up && (!next || days < next.days)) next = { name: VILLAGE_NAMES[kind], days };
  }
  mark.next = next;
  return mark;
}
