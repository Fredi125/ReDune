/**
 * Meetings in the desert (not in the original: the Play tab, and the Game
 * tab through the running game's memory).
 *
 * They come only once you have stillsuits (GameStage 0x04, desert.ts
 * `hasStillsuits`). A profile's `WORLD/EVENTS.JSON` tunes them (all on
 * unless it turns them off):
 *
 * - **stray Fremen**: walking in the desert you may come upon a band of
 *   Fremen in need; you give them water (it isn't counted, nothing is
 *   needed), and they offer to join the troop at the nearest sietch: ACCEPT
 *   adds 25–75 people to the nearest Fremen troop (+0x1A, up to 255), which
 *   the game's own save keeps, so the original plays on with the bigger troop.
 * - **finds**, only at a quest's end: a spice cache (spice for your stock),
 *   a wrecked Harkonnen ornithopter (a laser gun or two, or krys knives, for
 *   the sietch you left: `loot`, 2 guns only now and then), a
 *   Harkonnen patrol (your Fremen ambush it), a buried cistern (only where
 *   the desert round the sietch you left is green: water for the nearest
 *   wind-trap), a water trader (water for the nearest wind-trap, for spice
 *   from your stock or krys knives, laser guns or weirding modules from that
 *   sietch: `offers`): FIND_INFO / takeFind. The water is a place's +0x1B,
 *   the reserve its wind-trap fills (hourly.ts, up to 250); only a sietch
 *   with a wind-trap (+0x0A bit 0x20) takes it (without one +0x1B counts
 *   the wind-trap being built).
 * - **the botanists**: a few Fremen botanists camped among the dunes, met
 *   at a quest's end (or pinned near a sietch by a pack: `place`,
 *   `square`). They ask for water from the nearest wind-trap and give spice
 *   they've no use for, or now and then a spare harvester; then they're
 *   busy `every` days, and their camp grows with each trade (5 looks:
 *   CAMP_LOOKS). campEncounter / takeFind.
 * - **permanent spots**: the botanists' camp (2 a game), the Reverend
 *   Mothers' cave (1), a spice blow's field (4, one per region: a harvester
 *   sent there later renews the home sietch's field by 2–3 density levels
 *   and is worn out, every 2 days) and a cistern (4, one per region) stay
 *   where their quest ended (`spots`: max, every; spotsNow, questMeeting,
 *   spotMeeting). What's been found and used is kept with the quests done.
 * - **tracks** (off unless WORLD/EVENTS.JSON turns them on: finding a place
 *   early can get ahead of the story): fresh tracks in the sand lead to a place that isn't on your
 *   map yet (one whose chapter has come, the rule your companions use when
 *   they spot places from the air: loc_04101), within `range` map cells.
 *   FOLLOW THE TRACKS: `hoursPerCell` hours a cell pass and you walk into
 *   it; it's on the map from then on (a game location: in the save too).
 *   The defaults: places a chapter opens lie 10–59 cells (median ~25) from
 *   the places known by then, so 40 cells; an ornithopter flies 16–20 cells
 *   an hour, following tracks a quarter of that (40 cells = 10 hours).
 *   A pack place can be found only this way (WORLD/PLACES.JSON "onFoot").
 *   The mini-map shows the tracks you've seen, and once Paul has his
 *   powers (desert.ts `telepathy`) senses the places they could lead to
 *   within `sense` cells (0 = never): `questMarks`.
 *
 * ```json
 * {
 *   "strayFremen": { "on": true, "chance": 0.05, "after": 10, "troops": [25, 75], "everyHours": 16 },
 *   "tracks": { "on": false, "chance": 0.05, "after": 5, "range": 40, "hoursPerCell": 0.25, "sense": 3, "everyHours": 16 }
 * }
 * ```
 *
 * `chance` is per step out there, from the `after`-th step since you left a
 * place; each meeting comes at most once every `everyHours` hours of game
 * time (16 = a day), and there's one meeting at a time.
 *
 * With the original's steps (a step is a fraction of a map cell: always in
 * the Game tab) the meetings are quests instead, waiting at the end of a
 * path (footMap.ts): `"quests": { "sietches": 0.5, "every": [2, 4],
 * "near": 4, "length": [6, 12] }` = half the sietches have quests, each gets
 * a new one every 2–4 days (it stays until you've done it), its path starts
 * (B) at most 4 squares from the sietch and runs 6–12 steps to the meeting
 * (Q). `chance`, `after` and `everyHours` are then not used. Both meetings
 * are on unless the file turns them off. `text` can replace
 * any of the lines (`{place}`, `{n}`, `{before}`, `{after}`, `{direction}`,
 * `{hours}` are filled in).
 */
import type { DesertStep, DesertWalk } from "./desert";
import { cellsTo, compass, drankWaterOfLife, hasStillsuits, onFoot, passHours, position, telepathy } from "./desert";
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { random } from "./random";
import type { ViewFigure } from "./scene";
import { addPopulation, allTroops, isFremen, MAX_POPULATION, type Troop, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { currentRecord, enterPlace, freeEquipment, headingTo, isPackPlace, type TravelNote, type WorldMap } from "./travel";
import { locations, type LocationRec } from "./world";
import { kg, smugglers } from "./smuggler";
import { choosePatrol, copyPatrol, DEFAULT_PATROL, makePatrol, MAX_LEVEL, MAX_PATROL_SHARE, type Patrol, type PatrolAid, type PatrolChoiceId, PATROL_REWARDS, PATROL_TEXT, patrolOptions, type PatrolReward, type PatrolRules, type PatrolText, squadAt } from "./patrol";
import { type AfterWaterRules, copyAfterWater, DEFAULT_AFTER_WATER, raisePlan, raiseTroop, trainable, trainTroops } from "./council";
import { CHANI, companions, DEED_NAMES, type DeedRules, DEFAULT_DEEDS, doDeed, DUNCAN, GURNEY, HARAH, JESSICA, MAX_DEED, STILGAR, THUFIR } from "./deeds";
import {
  DEFAULT_QUESTS,
  type FollowUp,
  type FootMap,
  type FootMaps,
  gameTime,
  isSpotKind,
  leftPlace,
  MAX_EVERY,
  MAX_LASTS,
  MAX_NEAR,
  MAX_PATH_LENGTH,
  MAX_WEIGHT,
  parseSpotKey,
  questsUp,
  type QuestLog,
  type QuestRules,
  seeded,
  type Spot,
  SPOT_KINDS,
  SPOT_NAMES,
  type SpotKind,
  type SpotMark,
} from "./footMap";

import {
  DEFAULT_MARKET,
  DEFAULT_SICK_CHILD,
  isVillageKind,
  MARKET_TEXT,
  type MarketRules,
  type MarketText,
  MAX_VILLAGE_EVERY,
  SICK_CHILD_TEXT,
  type SickChildRules,
  type SickChildText,
  VILLAGE_KINDS,
  villageNow,
  villageViewFile,
  type VillageKind,
  type VillageRule,
} from "./villages";

export const EVENTS_PATH = "WORLD/EVENTS.JSON";

/** Meetings that come by chance on longer walks (the Play tab), and at quests. */
type RolledKind = "strayFremen" | "tracks";
/** Meetings only at a quest's end (Q): something found or someone met, one choice. */
export type QuestFindKind = "spiceCache" | "wreck" | "scouts" | "cistern" | "trader" | "crashedTrader" | "reverendMothers" | "spiceBlow" | "deserters";
/** One-choice meetings: the quests' finds, the botanists at their camp, the crashed trader coming back (a follow-up), and the villages' (villages.ts). */
export type FindKind = QuestFindKind | "botanists" | "traderReturns" | VillageKind;
export type EventKind = RolledKind | FindKind;
export const QUEST_FINDS: QuestFindKind[] = ["spiceCache", "wreck", "scouts", "cistern", "trader", "crashedTrader", "reverendMothers", "spiceBlow", "deserters"];
export const FIND_KINDS: FindKind[] = [...QUEST_FINDS, "botanists", "traderReturns", ...VILLAGE_KINDS];
/** Meetings that only come as a later quest's follow-up (footMap.ts FollowUp), never picked for a path. */
export const FOLLOW_ONLY: EventKind[] = ["traderReturns"];
export const EVENT_KINDS: EventKind[] = ["strayFremen", "tracks", ...FIND_KINDS];

export interface StrayFremenText {
  /** what you see */
  meet: string;
  /** their thanks, naming the sietch whose troop they'd join */
  thanks: string;
  /** their thanks when there's no Fremen troop to join */
  thanksAlone: string;
  /** after ACCEPT */
  joined: string;
  /** after REFUSE */
  refused: string;
  /** walking on without giving water */
  left: string;
  /** the sietch's ornithopters bring back the rest of the band ({place}, {n} more, {all} in all) */
  ornis?: string;
}

export interface TracksText {
  /** Fremen tracks (to a sietch, or a pack place) */
  meet: string;
  /** a vehicle's ruts (to the palace, a village or a Harkonnen place) */
  meetRuts: string;
  /** after FOLLOW THE TRACKS */
  followed: string;
  /** at a path's end in the original game: the place is now on your map */
  seen: string;
  /** a broken patrol's survivors, fleeing to their garrison (a follow-up of the patrol) */
  survivors: string;
  /** walking on */
  left: string;
}

/** What every meeting has. */
interface Common {
  on: boolean;
  /** the chance a step brings it, 0..1 */
  chance: number;
  /** not before this many steps since you left a place */
  after: number;
  /** at most once every this many hours of game time */
  everyHours: number;
}

export interface StrayFremenRules extends Common {
  /** how many join: from, to */
  troops: [number, number];
  text: StrayFremenText;
}

export interface TracksRules extends Common {
  /** how far the place they lead to may be, in map cells */
  range: number;
  /** hours following them takes, per map cell (at least one hour) */
  hoursPerCell: number;
  /** the mini-map senses a place they could lead to this many cells away (0 = never) */
  sense: number;
  text: TracksText;
}

/** The lines of a find: what you see, after the choice, when there's nothing to take, walking on (the botanists have more). */
export interface FindText {
  meet: string;
  done: string;
  nothing: string;
  left: string;
  /** the botanists: no wind-trap to draw water from */
  dry?: string;
  /** the botanists: traded lately, more in a few days */
  busy?: string;
  /** the botanists: their camp after a trade */
  grown?: string;
  /** a permanent spot met again (else `meet`) */
  again?: string;
}

/** A find at a quest's end: how much, from..to (kg of spice, Harkonnen men; the wreck has `loot`). */
export interface FindRules {
  on: boolean;
  amount: [number, number];
  text: FindText;
}

/** What a wreck can hold (items 3 and 2 of smuggler.ts ITEMS, at the sietch's +0x17 and +0x16) and how often, in percent. */
export interface WreckLoot {
  lasers: number;
  krys: number;
  percent: number;
}

/** Mostly a single laser gun, two only now and then (10%), else krys knives. */
export const DEFAULT_WRECK_LOOT: WreckLoot[] = [
  { lasers: 2, krys: 0, percent: 10 },
  { lasers: 1, krys: 0, percent: 40 },
  { lasers: 0, krys: 2, percent: 30 },
  { lasers: 1, krys: 1, percent: 20 },
];
export const MAX_LOOT = 50;

export interface WreckRules extends FindRules {
  loot: WreckLoot[];
}

/** The Harkonnen patrol (patrol.ts): `amount` = its share of the nearest Harkonnen troop, percent. */
export interface ScoutRules extends FindRules {
  safeAt: number;
  risk: [number, number];
  seen: number;
  rewards: Record<PatrolReward, number>;
  text: FindText & PatrolText;
}
export const patrolRules = (r: ScoutRules): PatrolRules => ({ share: r.amount, safeAt: r.safeAt, risk: r.risk, seen: r.seen, rewards: r.rewards });

/** A place's water reserve (+0x1B): its wind-trap fills it up to 250 (hourly.ts, map_func_qq). */
export const WATER = 0x1b;
export const WATER_MAX = 0xfa;
const hasWindtrap = (mem: GameMemory, l: LocationRec) => !!(mem.u8(l.ds + 0x0a) & 0x20);

/** What the trader takes: spice from your stock (DS:0xA0, in kg here) or a sietch's krys knives, laser guns, weirding modules (+0x14 + item, smuggler.ts ITEMS). */
export type TradeItem = "spice" | "krys" | "lasers" | "weirding";
export const TRADE_ITEMS: Record<TradeItem, { off: number | null; one: string; many: string; lo: number; hi: number }> = {
  spice: { off: null, one: "spice", many: "spice", lo: 10, hi: 10000 },
  krys: { off: 0x16, one: "a krys knife", many: "krys knives", lo: 1, hi: 50 },
  lasers: { off: 0x17, one: "a laser gun", many: "laser guns", lo: 1, hi: 50 },
  weirding: { off: 0x18, one: "a weirding module", many: "weirding modules", lo: 1, hi: 50 },
};
export const TRADE_ITEM_NAMES = Object.keys(TRADE_ITEMS) as TradeItem[];
/** One of the trader's deals: `n` of the item (kg of spice) for `water`. */
export interface TradeOffer {
  item: TradeItem;
  n: number;
  water: number;
}
export const DEFAULT_TRADER_OFFERS: TradeOffer[] = [
  { item: "spice", n: 300, water: 30 },
  { item: "krys", n: 2, water: 25 },
  { item: "lasers", n: 1, water: 30 },
  { item: "weirding", n: 1, water: 50 },
];
export interface TraderRules extends FindRules {
  offers: TradeOffer[];
}

/** The crashed trader's lines: `done` = he flies home in your ornithopter, `repaired` = your Fremen mend his. */
export interface CrashText extends FindText {
  repaired: string;
}
/** The crashed trader (from GameStage 0x4F, when Paul can ride a worm): `amount` = kg of spice for an ornithopter, `repair` = kg for mending his. */
export interface CrashRules extends FindRules {
  repair: number;
  text: CrashText;
}
/** The crashed trader coming back: `done` = he brings back the ornithopter you gave him, `gift` = his gift for the Fremen who mended his. */
export interface ReturnText extends FindText {
  gift: string;
}
/** The crashed trader comes back to the sietch at its first quest `amount` days (from..to) after you helped him (footMap.ts FollowUp). */
export interface ReturnRules extends FindRules {
  text: ReturnText;
}
/** What he brings: the ornithopter back with krys knives (+0x15, +0x16), or laser guns for the menders (+0x17). */
export const RETURN_GIFTS = { orni: { ornis: 1, krys: 2 }, repair: { lasers: 2 } };

/** Where the crashed trader's ornithopter lies in the view (draw_orni's anchor) and where he stands. */
export const CRASH_ORNI = { x: 60, y: 70 };

/**
 * One of the Reverend Mothers' questions: the right answer, the wrong ones
 * (1 to 3) and what she says when Paul is wrong (else "The answer is …").
 * Answers are menu lines: at most MAX_ANSWER characters.
 */
export interface TrialQuestion {
  q: string;
  right: string;
  wrong: string[];
  why?: string;
}
export const MAX_ANSWER = 24;
/** The Reverend Mothers' lines: `asked` = her question, `done` = a right answer, `wrong`, `refused`. */
export interface MothersText extends FindText {
  asked: string;
  wrong: string;
  refused: string;
  /** after the Water of Life (council.ts): the cave serves Paul */
  council: string;
  /** a new troop at the sietch ({men}, {troop}, {place}) */
  raised: string;
  /** a lost troop's record gathered again at the sietch */
  regathered: string;
  /** no spare record: the nearest troop on your map not working for you yet is called */
  called: string;
  /** no troop to be had: the Fremen who come join your troop at the sietch ({before} → {men}) */
  reinforced: string;
  /** your troops at the sietch trained ({place}, {skill}) */
  trained: string;
}
/**
 * The Reverend Mothers' test (once Paul's powers have woken, DS:0x1176 ≥ 2):
 * `amount` = the power won (right) or lost (wrong), from..to. After the
 * Water of Life, `afterWater` (council.ts): no test, a troop raised or the
 * sietch's Fremen trained, every afterWater.every days.
 */
export interface MothersRules extends FindRules {
  questions: TrialQuestion[];
  afterWater: AfterWaterRules;
  text: MothersText;
}
/** Paul's power (DS:0x1176) never drops below this from the test: his powers stay woken. */
export const MIN_POWER = 2;

/** What the Reverend Mothers do after the Water of Life, for the Rooms tab's card. */
export function afterWaterLabel(w: AfterWaterRules | undefined): string {
  if (!w) return "";
  if (!w.on) return "; after the Water of Life the test goes on";
  return `; after the Water of Life no test: every ${w.every} day${w.every === 1 ? "" : "s"} they raise a new troop of ${w.men[0]}–${w.men[1]} at the sietch once it has a wind-trap, or train your Fremen there (army skill +${w.train[0]}–${w.train[1]})`;
}

/**
 * The spice blow's lines: `done` = the harvester worked the fresh field,
 * then `eaten` (the worm took it) or `lifted` (an ornithopter carried it
 * clear); `gathered` / `fled` = gathering by hand, with or without the worm.
 */
export interface SpiceBlowText extends FindText {
  eaten: string;
  lifted: string;
  gathered: string;
  fled: string;
  /** the blow's field come back to: a harvester can renew the home sietch's field */
  renew: string;
  /** the harvester sent: the field renewed, the harvester worn out */
  renewed: string;
}
/**
 * A spice blow (from GameStage 0x4F, when Paul can ride a worm):
 * `amount` = how much a harvester raises the field's density (+0x12, at
 * most 250), `spice` = kg gathered by hand, `worm` = the percent chance the
 * worm comes (half that while gathering, half again with Stilgar).
 */
export interface SpiceBlowRules extends FindRules {
  spice: [number, number];
  worm: number;
  text: SpiceBlowText;
}
/** A sietch's spice density (+0x12; save +0x13), what mining yields (0..250). */
export const DENSITY = 0x12;
export const DENSITY_MAX = 0xfa;

/**
 * The deserters' lines: `done` = taken in (no spy, or you knew there was
 * none), `spied` = taken in with a spy among them, `others` = the spy
 * held, the others taken; what Paul (`probed…`) or Thufir (`questioned…`)
 * finds out; `refused` = sent away.
 */
export interface DesertersText extends FindText {
  spied: string;
  others: string;
  probed: string;
  probedSpy: string;
  questioned: string;
  questionedSpy: string;
  refused: string;
}
/**
 * Harkonnen deserters (whenever there's a Harkonnen troop they could come
 * from and a Fremen troop for them to join): `amount` = how many, `spies`
 * = the percent chance one of them is a spy, `raid` = what his raid costs
 * the troop (percent of its men, from..to), `train` = the army skill
 * (+0x17, never past 0x50) the honest ones teach.
 */
export interface DesertersRules extends FindRules {
  spies: number;
  raid: [number, number];
  train: [number, number];
  text: DesertersText;
}
/** The army skill deserters train a troop up to at most (+0x17; 0x50 = level 5, Expert). */
export const TRAIN_MAX = 0x50;

/** Questions of Fremen lore, as the novel tells it (the game follows it). */
export const TRIAL_QUESTIONS: TrialQuestion[] = [
  {
    q: "A Fremen spits on the ground before you. What has he given you?",
    right: "the water of his body",
    wrong: ["an insult", "a warning"],
    why: "To spend the water of one's body before another is the greatest honour among us.",
  },
  {
    q: "A crysknife is drawn from its sheath. When may it go back?",
    right: "after it draws blood",
    wrong: ["when it is cleaned", "at the sun's setting"],
    why: "A crysknife once unsheathed must draw blood before it is sheathed again.",
  },
  {
    q: "How do you cross the open sand?",
    right: "without rhythm",
    wrong: ["in a steady stride", "as fast as you can"],
    why: "Steps in a rhythm call the worm. We walk the sand in a broken pace.",
  },
  {
    q: "Who is the Old Man of the Desert?",
    right: "Shai-Hulud, the worm",
    wrong: ["the planetologist", "the Emperor"],
    why: "Shai-Hulud, the great worm, is the Old Man of the Desert, the grandfather of the desert.",
  },
  {
    q: "To whom does the water of the dead belong?",
    right: "to the tribe",
    wrong: ["to his family", "to the desert"],
    why: "A man's flesh is his own; his water belongs to the tribe.",
  },
  {
    q: "What is fear?",
    right: "the mind-killer",
    wrong: ["a teacher", "a friend of the wise"],
    why: "Fear is the mind-killer, the little death that brings total obliteration.",
  },
  {
    q: "What is the muad'dib?",
    right: "the desert mouse",
    wrong: ["the desert hawk", "a young sandworm"],
    why: "Muad'dib is the little mouse of the desert, who is wise in the ways of the sand.",
  },
  {
    q: "What comes when a lasgun's beam strikes a shield?",
    right: "an atomic blast",
    wrong: ["the beam bends away", "nothing at all"],
    why: "Lasgun and shield together burst like an atomic: both are destroyed, and all around them.",
  },
  {
    q: "Why do the Fremen carry no shields in the deep desert?",
    right: "they draw the worm",
    wrong: ["they are too heavy", "the sand jams them"],
    why: "A shield's hum calls every worm within reach and drives it to fury.",
  },
  {
    q: "What does a stillsuit keep?",
    right: "the body's water",
    wrong: ["the body's warmth", "the spice in the air"],
    why: "The stillsuit keeps the body's water, so that a man loses no more than a thimbleful a day.",
  },
  {
    q: "Who changes the poison of the Water of Life?",
    right: "a Reverend Mother",
    wrong: ["the Naib of the sietch", "the oldest worm"],
    why: "Only a Reverend Mother can change the poison within her, so that the tribe may share it.",
  },
  {
    q: "What is the Lisan al-Gaib?",
    right: "the voice from outside",
    wrong: ["a sietch elder", "a Guild navigator"],
    why: "The Lisan al-Gaib is the voice from the outer world, whom the legends promised us.",
  },
  {
    q: "What do the Fremen hope Arrakis will become?",
    right: "a green world",
    wrong: ["a world of spice", "a world of cities"],
    why: "Water in the open, plants on the dunes: that is the dream Liet-Kynes gave us.",
  },
  {
    q: "What colour are the eyes of one long fed on spice?",
    right: "blue within blue",
    wrong: ["gold as the sand", "grey as ashes"],
    why: "The spice turns the eyes blue within blue, the eyes of Ibad.",
  },
];

/** "300 kg of spice", "2 krys knives", "a weirding module" */
export function priceText(o: { item: TradeItem; n: number }): string {
  const t = TRADE_ITEMS[o.item];
  if (o.item === "spice") return `${o.n.toLocaleString("en")} kg of spice`;
  return o.n === 1 ? t.one : `${o.n} ${t.many}`;
}

/** The place (or your stock, for spice) has the trader's price. */
export function canPay(mem: GameMemory, l: LocationRec, o: TradeOffer): boolean {
  const off = TRADE_ITEMS[o.item].off;
  return off === null ? mem.u16(0xa0) * 10 >= o.n : mem.u8(l.ds + off) >= o.n;
}

/** The botanists' camp as it grows: what you see there after 0, 1, 2, 3, 4 or more trades. */
export const CAMP_LOOKS = [
  "two low tents and a bed of seedlings shaded by a stretched cloth",
  "tents round rows of young plants and a dew collector",
  "a small farm: beds of green, three tents and young palms",
  "a farm walled against the wind, with palms and dew collectors",
  "a settlement: stone houses and a small wind-trap among palms and gardens",
];
export const CAMP_STAGES = CAMP_LOOKS.length;

export interface BotanistRules extends FindRules {
  /** their camp is near this sietch: its name, or its location number */
  place: string | number;
  /** where, in steps from it (x east, y south); null = picked from the place, 5 to 7 squares out */
  square: [number, number] | null;
  /** days they're busy after a trade */
  every: number;
  /** kg of spice they give, from, to (amount = the water they ask); both grow by a quarter with each look of the camp */
  spice: [number, number];
  /** percent of the trades they give a spare harvester instead, once the camp has grown */
  harvester: number;
}
export const MAX_CAMP_SQUARE = 40;

/** "2 laser guns", "a krys knife and a laser gun" */
export function lootText(l: { lasers: number; krys: number }): string {
  const one = (n: number, a: string, many: string) => (n === 1 ? a : `${n} ${many}`);
  const parts = [l.krys ? one(l.krys, "a krys knife", "krys knives") : "", l.lasers ? one(l.lasers, "a laser gun", "laser guns") : ""].filter(Boolean);
  return parts.join(" and ") || "nothing";
}

/** Each find: its setting's name in the file and its limits, the button, the switch's line. */
export const FIND_INFO: Record<FindKind, { key: string; lo: number; hi: number; action: string; label: (r: FindRules) => string }> = {
  spiceCache: {
    key: "kg",
    lo: 10,
    hi: 10000,
    action: "TAKE THE SPICE",
    label: (r) => `a spice cache: ${r.amount[0]}–${r.amount[1]} kg of spice for your stock (DS:0xA0)`,
  },
  wreck: {
    key: "guns",
    lo: 1,
    hi: 50,
    action: "SALVAGE THE WRECK",
    label: (r) =>
      `a wrecked Harkonnen ornithopter: weapons for the sietch you left (${((r as WreckRules).loot ?? DEFAULT_WRECK_LOOT).map((l) => `${lootText(l)} ${l.percent}%`).join(", ")})`,
  },
  scouts: {
    key: "share",
    lo: 1,
    hi: MAX_PATROL_SHARE,
    action: "SEND YOUR FREMEN",
    label: (r) =>
      `a Harkonnen patrol (${r.amount[0]}–${r.amount[1]} % of the nearest Harkonnen troop): send the Fremen of the sietch you left, bend a soldier's mind with Paul's powers, or steal their laser guns; a broken patrol's camp may give laser guns, spice, its ornithopter, or cost their garrison`,
  },
  cistern: {
    key: "water",
    lo: 1,
    hi: WATER_MAX,
    action: "CARRY THE WATER HOME",
    label: (r) => `a buried cistern, only where the desert round the sietch you left is green: ${r.amount[0]}–${r.amount[1]} water for the nearest wind-trap (+0x1B)`,
  },
  trader: {
    key: "offers",
    lo: 1,
    hi: WATER_MAX,
    action: "TRADE WITH HIM",
    label: (r) =>
      `a water trader: water for the nearest wind-trap, for ${((r as TraderRules).offers ?? DEFAULT_TRADER_OFFERS).map((o) => `${priceText(o)} (${o.water})`).join(" or ")}`,
  },
  botanists: {
    key: "water",
    lo: 1,
    hi: WATER_MAX,
    action: "GIVE THEM WATER",
    label: (r) => {
      const b = r as BotanistRules;
      return `the botanists' camp${b.place ? ` near ${b.place}` : ", met at a quest's end"}: ${b.amount[0]}–${b.amount[1]} water from the nearest wind-trap for ${b.spice[0]}–${b.spice[1]} kg of spice (a harvester ${b.harvester}% of the time once it's grown), every ${b.every} days; the camp grows with each trade and stays (F)`;
    },
  },
  crashedTrader: {
    key: "spice",
    lo: 10,
    hi: 10000,
    action: "GIVE HIM AN ORNITHOPTER",
    label: (r) =>
      `a crashed trader, once Paul can ride a worm (GameStage 0x4F): ${r.amount[0]}–${r.amount[1]} kg of spice for a free ornithopter of the sietch you left (+0x15), or ${(r as CrashRules).repair ?? 500} kg for its Fremen mending his`,
  },
  spiceBlow: {
    key: "density",
    lo: 1,
    hi: DENSITY_MAX,
    action: "SEND A HARVESTER",
    label: (r) => {
      const b = r as SpiceBlowRules;
      return `a spice blow, once Paul can ride a worm (GameStage 0x4F): a harvester of the sietch you left raises its field's spice density (+0x12) by ${b.amount[0]}–${b.amount[1]}, or you gather ${b.spice[0]}–${b.spice[1]} kg by hand; a worm comes ${b.worm}% of the time (half that while gathering) and takes the harvester unless a free ornithopter lifts it`;
    },
  },
  traderReturns: {
    key: "after",
    lo: 1,
    hi: 30,
    action: "ACCEPT HIS GIFT",
    label: (r) =>
      `the crashed trader you helped comes back to that sietch's first quest ${r.amount[0]}–${r.amount[1]} days later: the ornithopter you gave him, mended, with ${RETURN_GIFTS.orni.krys} krys knives; or ${RETURN_GIFTS.repair.lasers} laser guns for the Fremen who mended his`,
  },
  deserters: {
    key: "men",
    lo: 1,
    hi: 100,
    action: "TAKE THEM IN",
    label: (r) => {
      const d = r as DesertersRules;
      return `Harkonnen deserters from the nearest garrison: ${d.amount[0]}–${d.amount[1]} men for the nearest Fremen troop, who teach it their drill (army skill +${d.train[0]}–${d.train[1]}); a spy among them ${d.spies}% of the time, whose raid costs the troop ${d.raid[0]}–${d.raid[1]}% of its men; Paul's powers or Thufir can tell`;
    },
  },
  market: {
    key: "water",
    lo: 1,
    hi: WATER_MAX,
    action: "BUY A KRYS KNIFE",
    label: (r) => {
      const m = r as MarketRules;
      return `market day in the villages every ${m.every} days, on the square south of the village: a krys knife at ${m.krys}% of the village smuggler's price for the nearest sietch on your map, or ${m.amount[0]}–${m.amount[1]} water for the nearest wind-trap for ${m.waterPrice} kg of spice; one deal a market day`;
    },
  },
  sickChild: {
    key: "water",
    lo: 1,
    hi: WATER_MAX,
    action: "GIVE THEM WATER",
    label: (r) => {
      const c = r as SickChildRules;
      return `a sick child in a village every ${c.every} days (for ${c.lasts} ${c.lasts === 1 ? "day" : "days"}), on the square south of it: ${c.amount[0]}–${c.amount[1]} water from the nearest wind-trap that has it (half with Jessica or Chani with you), charisma, and word of a sietch where a quest waits`;
    },
  },
  reverendMothers: {
    key: "power",
    lo: 1,
    hi: 100,
    action: "FACE THEIR TEST",
    label: (r) =>
      `the Reverend Mothers' test in a cave, once Paul's powers have woken: a question of Fremen lore (${((r as MothersRules).questions ?? TRIAL_QUESTIONS).length} of them), Paul's power (DS:0x1176) +${r.amount[0]}–${r.amount[1]} for a right answer, −${r.amount[0]}–${r.amount[1]} for a wrong one` +
      afterWaterLabel((r as MothersRules).afterWater),
  },
};

export const FIND_TEXT: Record<Exclude<FindKind, "scouts" | "crashedTrader" | "reverendMothers" | "spiceBlow" | "deserters" | "traderReturns" | VillageKind>, FindText> & {
  market: MarketText;
  sickChild: SickChildText;
  traderReturns: ReturnText;
  scouts: FindText & PatrolText;
  crashedTrader: CrashText;
  reverendMothers: MothersText;
  spiceBlow: SpiceBlowText;
  deserters: DesertersText;
} = {
  market: MARKET_TEXT,
  sickChild: SICK_CHILD_TEXT,
  spiceCache: {
    meet: "Where a dune has slid, the wind has bared a cache: sealed jars with a smuggler's mark scratched on the lids. They're full of spice.",
    done: "You carry the jars back: {kg} of spice for your stock ({before} → {after}).",
    nothing: "Your stores can't hold any more spice: you leave the jars where they are.",
    left: "You leave the jars to the sand.",
  },
  wreck: {
    meet: "The wreck of a Harkonnen ornithopter lies half buried in the sand. Nobody lived through the crash, but its weapons rack is whole.",
    done: "You salvage {what} for your troops at {place}.",
    nothing: "There's no room for more weapons at {place}: you leave the wreck as it is.",
    left: "You leave the wreck to the sand.",
  },
  scouts: { ...PATROL_TEXT, done: PATROL_TEXT.fremen },
  cistern: {
    meet: "Where the new plants grow thickest the sand is dark and damp: their roots have found an old Fremen cistern, sealed long ago and still full of water.",
    done: "Your Fremen carry it to {place}: {n} measures of water for its wind-trap ({before} → {after}).",
    nothing: "There's no wind-trap near that could hold it: you leave the cistern to the plants.",
    left: "You leave the cistern to the plants.",
    again: "You come back to the old cistern under the plants: their roots have filled it again, cool water in the dark.",
    busy: "The old cistern is nearly dry: the plants' roots will fill it again {days}.",
  },
  trader: {
    meet: "A crawler grinds over the crest of a dune, a great water tank strapped on its back. Its driver, a wanderer who answers to no sietch, hails you: he'll fill the wind-trap at {place} with {water} measures of water, for {price}.",
    done: "He drains his tank into the wind-trap at {place} ({before} → {after}) and loads {price}.",
    nothing: "{place} hasn't {price} to give him: he drives on.",
    left: "You let him drive on.",
  },
  botanists: {
    meet: "Among the dunes you come upon the camp of a few Fremen botanists who answer to no sietch: {camp}. Their plants are thirsty: they ask for {water} measures of water from {place}, and offer {gift} in return.",
    done: "You send word to {place}: {water} measures of water go to the botanists ({before} → {after}), and you get {got}.",
    nothing: "{place} hasn't the water to spare ({n} left): the botanists will wait.",
    left: "You leave the botanists to their plants.",
    dry: "You have no wind-trap to draw water from: the botanists will wait.",
    busy: "The botanists are busy in their beds: they'll have more to trade {days}.",
    grown: "With the water their camp grows: {camp}.",
  },
  crashedTrader: {
    meet: "Beyond a dune an ornithopter lies tilted in the sand, a leg folded under it and a wing torn. Its pilot, a trader from a village of the pans, waits beside it: he offers {spice} for an ornithopter to fly home in.",
    done: "Your Fremen bring him an ornithopter from {place} ({before} → {after} there). He flies home and pays {spice} for your stock.",
    repaired: "Fremen from {place} come out to mend his ornithopter: by evening the wing is patched and the engine turns. He flies home and pays {repair} for their work.",
    nothing: "{place} has no ornithopter to spare: he'll wait for another caravan.",
    left: "You leave him to wait for another caravan.",
  },
  reverendMothers: {
    meet: "In the shade of the rock a small cave opens. Inside, by the light of one glowglobe, sit a Fremen Reverend Mother and her Sayyadinas, old women of the sietches. \"The one whose mind reaches across the sand,\" says the Reverend Mother. \"Will you be tested? Answer truly and your power grows; answer falsely and it fades.\"",
    asked: "\"Then hear me,\" says the Reverend Mother. \"{q}\"",
    done: "\"So the desert has taught you.\" The Sayyadinas touch his hands, and Paul feels his mind reach further: power {before} → {after}.",
    wrong: "\"No. {why}\" The old women turn away, and Paul feels his power dim: {before} → {after}.",
    refused: "\"Go, then. The desert will test you in its own time.\"",
    nothing: "The cave is empty.",
    left: "You walk past the cave.",
    busy: "The cave is empty: the Reverend Mother and her Sayyadinas are away among the sietches. They'll be back {days}.",
    council:
      "The Reverend Mother rises as Paul walks in, and the Sayyadinas bow their heads. \"You have drunk the Water of Life and lived, Muad'Dib. We test you no more: the sietches are yours to call on. Tell us what you need.\"",
    raised:
      "Word goes out from the cave along the sietches. Over the days that follow, Fremen of the deep desert walk in to {place}, where the wind-trap gives water: a new troop of {men} that works for you, waiting for your orders (troop {troop}).",
    regathered:
      "The Sayyadinas call back the scattered survivors of a troop lost in battle; with Fremen of the deep desert they gather at {place}, where the wind-trap gives water: {men} men who work for you, waiting for your orders (troop {troop}).",
    called: "The Reverend Mother sends word to {place}: its troop of {men} Fremen will work for you now, waiting for your orders (troop {troop}).",
    reinforced:
      "Word goes out from the cave along the sietches, but every troop of Dune is already in the field: the Fremen who answer walk in to {place} and join your troop there, {before} → {men} men (troop {troop}).",
    trained: "The Sayyadinas go down to {place} and teach its Fremen the weirding way: {skill}.",
  },
  traderReturns: {
    meet: "An ornithopter circles low over the dunes and lands near you: the trader you helped. \"I don't forget a debt,\" he calls, and climbs down with a crate on his shoulder.",
    done: "He gives back the ornithopter you lent him, mended and fuelled, for {place} ({before} → {after} there), and the crate: {what}.",
    gift: "The crate is for the Fremen of {place} who mended his wings: {what}.",
    nothing: "{place} can't take any more: he flies off with his crate.",
    left: "You wave him off.",
  },
  spiceBlow: {
    meet: "The sand trembles underfoot. Ahead, a dune bursts open in a column of orange dust: a spice blow. Where it settles the sand lies rust-red and rich, a fresh field breathing spice, and the smell of it carries for miles. Where there is spice, the worm will come.",
    done: "A harvester rolls out from {place} and works the fresh sand until dusk: the field round {place} is richer now, spice density {before} → {after}.",
    eaten: "Then the wormsign: a ripple runs towards it under the sand, and the worm takes the harvester ({hBefore} → {hAfter} at {place}).",
    lifted: "Then the wormsign: a ripple runs towards it under the sand, but an ornithopter from {place} lifts the harvester clear just in time.",
    gathered: "You fill everything you carry with the fresh spice: {kg} for your stock ({kgBefore} → {kgAfter}).",
    fled: "You've barely begun when the wormsign comes: you run for the rocks and leave the spice to the worm.",
    nothing: "{place} has no harvester to send: you leave the spice to the worm.",
    left: "You leave the spice to the worm.",
    renew: "You come back to the old spice blow. The rust-red sand has faded, but there is spice under it still: a harvester from {place} could work it until it's spent and renew the field round {place}.",
    renewed: "A harvester rolls out from {place} and works the old blow until the sand gives nothing more: the field round {place} is richer, spice density {before} → {after}. The sand wears the harvester out ({hBefore} → {hAfter} at {place}).",
    busy: "The old blow's sand is still churned from the last harvester: it can be worked again {days}.",
  },
  deserters: {
    meet: "Over the crest of a dune come {n} men in torn Harkonnen uniforms, their hands raised and empty: deserters from the garrison at {from}. \"We've had enough of the Baron,\" says the eldest. \"Take us in, and we'll fight him at your side.\"",
    done: "{n} deserters join the troop at {place} ({before} → {after}) and teach your Fremen the Harkonnens' drill: army skill {skillBefore} → {skillAfter}.",
    spied: "{n} deserters join the troop at {place}. Two nights later one of them slips away to {from}, and the Harkonnens come back with him: the troop loses {lost} men ({before} → {after}), and the deserters are gone.",
    others: "The spy is held at {place} for the Fremen to judge. The other {n} join the troop there ({before} → {after}) and teach your Fremen the Harkonnens' drill: army skill {skillBefore} → {skillAfter}.",
    probed: "Paul reaches into their minds: there is fear in them, and anger at the Baron, but no lie. They're telling the truth.",
    probedSpy: "Paul reaches into their minds: one of them hides something cold under his fear. He's a spy, sent to learn where your sietches lie.",
    questioned: "{thufir} questions them one by one, in the flat voice of a Mentat: their stories hold. They're telling the truth.",
    questionedSpy: "{thufir} questions them one by one, in the flat voice of a Mentat: one story doesn't hold. That one is a spy.",
    refused: "You send them away. They walk off into the dunes, towards nowhere.",
    nothing: "There's no Fremen troop of yours for them to join: you send them away.",
    left: "You walk on and leave them to the desert.",
  },
};

export interface EventRules {
  strayFremen: StrayFremenRules;
  tracks: TracksRules;
  spiceCache: FindRules;
  wreck: WreckRules;
  scouts: ScoutRules;
  cistern: FindRules;
  trader: TraderRules;
  botanists: BotanistRules;
  crashedTrader: CrashRules;
  reverendMothers: MothersRules;
  spiceBlow: SpiceBlowRules;
  deserters: DesertersRules;
  traderReturns: ReturnRules;
  market: MarketRules;
  sickChild: SickChildRules;
  /** where the meetings wait with the original's steps: quests at some sietches */
  quests: QuestRules;
  /** the meetings that stay where they were found: how many a game, how often they can be used */
  spots: SpotRules;
  /** raw charisma (DS:0x29, shown halved) for each deed (deeds.ts); 0 = none */
  charisma: DeedRules;
  /** the characters following you change what happens (deeds.ts COMPANION_HELP) */
  companions: boolean;
}

/** A kind of permanent spot: at most `max` a game, busy `every` days after a use (the botanists: botanists.every). */
export interface SpotRule {
  max: number;
  every: number;
}
export type SpotRules = Record<SpotKind, SpotRule>;
export const DEFAULT_SPOTS: SpotRules = {
  botanists: { max: 2, every: 3 },
  reverendMothers: { max: 1, every: 5 },
  spiceBlow: { max: 4, every: 2 },
  cistern: { max: 4, every: 3 },
};
/** Kinds with at most one spot in each region (the home sietch's first name). */
export const SPOT_PER_REGION: SpotKind[] = ["spiceBlow", "cistern"];
export const MAX_SPOTS = 12;
/** A harvester sent to a spice blow's field renews the home sietch's density by this many levels of SEE SPICE DENSITY (16 each: density.ts). */
export const RENEW_LEVELS: [number, number] = [2, 3];
export const DENSITY_LEVEL = 16;
const copySpots = (r: SpotRules): SpotRules => Object.fromEntries(SPOT_KINDS.map((k) => [k, { ...r[k] }])) as SpotRules;

export const STRAY_FREMEN_TEXT: StrayFremenText = {
  meet: "Among the dunes you come upon a band of Fremen, lost and close to death: their stillsuits are torn and their water is gone.",
  thanks: "Water is life, and you have shared yours. We owe you a water debt. Let us go to {place} and join the troop there: we will work and fight at your side.",
  thanksAlone: "Water is life, and you have shared yours. We owe you a water debt, and our sietch will hear of it.",
  joined: "{n} Fremen join the troop at {place}: {before} → {after}.",
  refused: "They thank you again and walk off into the dunes, towards their sietch.",
  left: "You walk on and leave them to the desert.",
  ornis: "The ornithopters of {place} sweep the dunes and bring back the rest of the band: {n} more Fremen, {all} in all.",
};

export const TRACKS_TEXT: TracksText = {
  meet: "In the sand you find fresh tracks, in the broken rhythm of Fremen feet that doesn't call the worm. They lead {direction}.",
  meetRuts: "In the sand you find the ruts of a heavy vehicle, not yet filled in by the wind. They lead {direction}.",
  followed: "You follow the tracks for {hours} and come to {place}.",
  seen: "From the top of a dune you see where they lead: {place}, {direction} of here. It's on your map now.",
  survivors: "In the sand you find the tracks of the patrol your Fremen broke: a few men in heavy boots, running at first, then stumbling, carrying one of theirs. They lead {direction}, back to their garrison.",
  left: "You leave the tracks to the wind.",
};

export const DEFAULT_EVENTS: EventRules = {
  strayFremen: { on: true, chance: 0.05, after: 10, troops: [25, 75], everyHours: 16, text: STRAY_FREMEN_TEXT },
  // off unless a pack turns them on: they can lead to a place the story means you to find much later (Dec 2026)
  tracks: { on: false, chance: 0.05, after: 5, everyHours: 16, range: 40, hoursPerCell: 0.25, sense: 3, text: TRACKS_TEXT },
  spiceCache: { on: true, amount: [250, 750], text: FIND_TEXT.spiceCache },
  wreck: { on: true, amount: [0, 2], loot: DEFAULT_WRECK_LOOT, text: FIND_TEXT.wreck },
  scouts: { on: true, amount: [...DEFAULT_PATROL.share], safeAt: DEFAULT_PATROL.safeAt, risk: [...DEFAULT_PATROL.risk], seen: DEFAULT_PATROL.seen, rewards: { ...DEFAULT_PATROL.rewards }, text: FIND_TEXT.scouts },
  cistern: { on: true, amount: [20, 50], text: FIND_TEXT.cistern },
  trader: { on: true, amount: [25, 50], offers: DEFAULT_TRADER_OFFERS, text: FIND_TEXT.trader },
  botanists: { on: true, amount: [15, 25], place: "", square: null, every: 3, spice: [300, 500], harvester: 25, text: FIND_TEXT.botanists },
  crashedTrader: { on: true, amount: [2000, 2500], repair: 500, text: FIND_TEXT.crashedTrader },
  reverendMothers: { on: true, amount: [1, 10], questions: TRIAL_QUESTIONS, afterWater: DEFAULT_AFTER_WATER, text: FIND_TEXT.reverendMothers },
  spiceBlow: { on: true, amount: [20, 60], spice: [100, 300], worm: 35, text: FIND_TEXT.spiceBlow },
  deserters: { on: true, amount: [5, 15], spies: 35, raid: [10, 25], train: [4, 12], text: FIND_TEXT.deserters },
  traderReturns: { on: true, amount: [3, 5], text: FIND_TEXT.traderReturns },
  market: DEFAULT_MARKET,
  sickChild: DEFAULT_SICK_CHILD,
  quests: DEFAULT_QUESTS,
  spots: DEFAULT_SPOTS,
  charisma: DEFAULT_DEEDS,
  companions: true,
};

/** Any meeting is on (else there are no quests). */
export const anyMeetingOn = (r: EventRules) => EVENT_KINDS.some((k) => r[k].on);
export const MAX_TRACKS_RANGE = 64;
export const MAX_SENSE = 20;

/** The rules the Play tab's switches write: one meeting on or off, everything else kept. */
export const withEvent = (r: EventRules, kind: EventKind, on: boolean): EventRules => ({ ...r, [kind]: { ...r[kind], on } });
export const withStrayFremen = (r: EventRules, on: boolean): EventRules => withEvent(r, "strayFremen", on);

export const copyQuestions = (qs: readonly TrialQuestion[]): TrialQuestion[] => qs.map((x) => ({ ...x, wrong: [...x.wrong] }));

/** reverendMothers.questions from a file: null if anything in it is wrong. */
function readQuestions(v: unknown): TrialQuestion[] | null {
  if (!Array.isArray(v) || !v.length) return null;
  const answer = (a: unknown) => typeof a === "string" && !!a.trim() && a.trim().length <= MAX_ANSWER;
  const out: TrialQuestion[] = [];
  for (const row of v) {
    const x = row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>) : null;
    if (!x || Object.keys(x).some((k) => !["q", "right", "wrong", "why"].includes(k))) return null;
    if (typeof x.q !== "string" || !x.q.trim() || !answer(x.right)) return null;
    if (!Array.isArray(x.wrong) || x.wrong.length < 1 || x.wrong.length > 3 || !x.wrong.every(answer)) return null;
    if (x.why !== undefined && (typeof x.why !== "string" || !x.why.trim())) return null;
    out.push({ q: x.q.trim(), right: (x.right as string).trim(), wrong: (x.wrong as string[]).map((w) => w.trim()), ...(x.why ? { why: (x.why as string).trim() } : {}) });
  }
  return out;
}

/** Read WORLD/EVENTS.JSON; what's wrong in it is reported and left at the default. */
export function parseEventRules(text: string): { rules: EventRules; problems: string[] } {
  const problems: string[] = [];
  const fresh = (): EventRules => ({
    strayFremen: { ...DEFAULT_EVENTS.strayFremen, troops: [...DEFAULT_EVENTS.strayFremen.troops], text: { ...STRAY_FREMEN_TEXT } },
    tracks: { ...DEFAULT_EVENTS.tracks, text: { ...TRACKS_TEXT } },
    spiceCache: { ...DEFAULT_EVENTS.spiceCache, amount: [...DEFAULT_EVENTS.spiceCache.amount], text: { ...FIND_TEXT.spiceCache } },
    wreck: { ...DEFAULT_EVENTS.wreck, amount: [...DEFAULT_EVENTS.wreck.amount], loot: DEFAULT_WRECK_LOOT.map((l) => ({ ...l })), text: { ...FIND_TEXT.wreck } },
    scouts: (() => {
      const p = copyPatrol(DEFAULT_PATROL);
      return { on: true, amount: p.share, safeAt: p.safeAt, risk: p.risk, seen: p.seen, rewards: p.rewards, text: { ...FIND_TEXT.scouts } };
    })(),
    cistern: { ...DEFAULT_EVENTS.cistern, amount: [...DEFAULT_EVENTS.cistern.amount], text: { ...FIND_TEXT.cistern } },
    trader: { ...DEFAULT_EVENTS.trader, amount: [...DEFAULT_EVENTS.trader.amount], offers: DEFAULT_TRADER_OFFERS.map((o) => ({ ...o })), text: { ...FIND_TEXT.trader } },
    botanists: { ...DEFAULT_EVENTS.botanists, amount: [...DEFAULT_EVENTS.botanists.amount], spice: [...DEFAULT_EVENTS.botanists.spice], text: { ...FIND_TEXT.botanists } },
    crashedTrader: { ...DEFAULT_EVENTS.crashedTrader, amount: [...DEFAULT_EVENTS.crashedTrader.amount], text: { ...FIND_TEXT.crashedTrader } },
    reverendMothers: {
      ...DEFAULT_EVENTS.reverendMothers,
      amount: [...DEFAULT_EVENTS.reverendMothers.amount],
      questions: copyQuestions(TRIAL_QUESTIONS),
      afterWater: copyAfterWater(DEFAULT_AFTER_WATER),
      text: { ...FIND_TEXT.reverendMothers },
    },
    spiceBlow: { ...DEFAULT_EVENTS.spiceBlow, amount: [...DEFAULT_EVENTS.spiceBlow.amount], spice: [...DEFAULT_EVENTS.spiceBlow.spice], text: { ...FIND_TEXT.spiceBlow } },
    traderReturns: { ...DEFAULT_EVENTS.traderReturns, amount: [...DEFAULT_EVENTS.traderReturns.amount], text: { ...FIND_TEXT.traderReturns } },
    deserters: {
      ...DEFAULT_EVENTS.deserters,
      amount: [...DEFAULT_EVENTS.deserters.amount],
      raid: [...DEFAULT_EVENTS.deserters.raid],
      train: [...DEFAULT_EVENTS.deserters.train],
      text: { ...FIND_TEXT.deserters },
    },
    market: { ...DEFAULT_MARKET, amount: [...DEFAULT_MARKET.amount], text: { ...MARKET_TEXT } },
    sickChild: { ...DEFAULT_SICK_CHILD, amount: [...DEFAULT_SICK_CHILD.amount], text: { ...SICK_CHILD_TEXT } },
    quests: { ...DEFAULT_QUESTS, every: [...DEFAULT_QUESTS.every], length: [...DEFAULT_QUESTS.length], lasts: [...DEFAULT_QUESTS.lasts], weights: { ...DEFAULT_QUESTS.weights } },
    spots: copySpots(DEFAULT_SPOTS),
    charisma: { ...DEFAULT_DEEDS },
    companions: true,
  });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { rules: fresh(), problems: [`${EVENTS_PATH} isn't valid JSON: ${(e as Error).message}`] };
  }
  const top = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  if (!top) return { rules: fresh(), problems: [`${EVENTS_PATH} should be an object like { "strayFremen": { "on": true } }`] };
  const out = fresh();
  for (const k of Object.keys(top))
    if (!["quests", "paths", "spots", "charisma", "companions"].includes(k) && !(EVENT_KINDS as string[]).includes(k))
      problems.push(`${EVENTS_PATH}: unknown event "${k}" (known: ${EVENT_KINDS.join(", ")}, and "quests", "spots", "charisma", "companions")`);
  if (top.spots !== undefined) {
    const o = top.spots as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o))
      problems.push(`${EVENTS_PATH}: spots should be an object like { "spiceBlow": { "max": 4, "every": 2 } } (the meetings that stay where they were found)`);
    else
      for (const [k, v] of Object.entries(o)) {
        if (!isSpotKind(k)) {
          problems.push(`spots: unknown spot "${k}" (known: ${SPOT_KINDS.join(", ")})`);
          continue;
        }
        const x = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
        if (!x) {
          problems.push(`spots.${k} should be an object like { "max": 2, "every": 3 }`);
          continue;
        }
        for (const f of Object.keys(x)) if (f !== "max" && f !== "every") problems.push(`spots.${k}: unknown setting "${f}" (known: max, every)`);
        if (x.max !== undefined) {
          if (Number.isInteger(x.max) && (x.max as number) >= 0 && (x.max as number) <= MAX_SPOTS) out.spots[k].max = x.max as number;
          else problems.push(`spots.${k}.max should be a whole number from 0 to ${MAX_SPOTS} (0: the meeting never stays)`);
        }
        if (x.every !== undefined) {
          if (k === "botanists") problems.push("spots.botanists.every: the botanists' days are botanists.every");
          else if (Number.isInteger(x.every) && (x.every as number) >= 1 && (x.every as number) <= MAX_EVERY) out.spots[k].every = x.every as number;
          else problems.push(`spots.${k}.every should be a whole number of days from 1 to ${MAX_EVERY}`);
        }
      }
  }
  if (top.companions !== undefined) {
    if (typeof top.companions === "boolean") out.companions = top.companions;
    else problems.push("companions should be true or false (whether the characters following you change what happens)");
  }
  if (top.charisma !== undefined) {
    const o = top.charisma as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o)) problems.push(`${EVENTS_PATH}: charisma should be an object like { "water": 2, "passBy": -2 }`);
    else
      for (const [k, v] of Object.entries(o)) {
        if (!(DEED_NAMES as string[]).includes(k)) problems.push(`charisma: unknown deed "${k}" (known: ${DEED_NAMES.join(", ")})`);
        else if (Number.isInteger(v) && Math.abs(v as number) <= MAX_DEED) out.charisma[k as keyof DeedRules] = v as number;
        else problems.push(`charisma.${k} should be a whole number from ${-MAX_DEED} to ${MAX_DEED} (raw charisma, the game shows half)`);
      }
  }
  const range = (o: Record<string, unknown>, k: string, lo: number, hi: number, what: string): [number, number] | null => {
    const l = o[k];
    if (l === undefined) return null;
    if (Array.isArray(l) && l.length === 2 && l.every((v) => Number.isInteger(v) && v >= lo && v <= hi) && (l[0] as number) <= (l[1] as number)) return [l[0] as number, l[1] as number];
    problems.push(`quests.${k} should be [from, to], whole numbers of ${what} from ${lo} to ${hi}`);
    return null;
  };
  // "paths" (Dec 2026, before quests): its length is still read, its chance a day no longer means anything
  const legacy = top.paths as Record<string, unknown> | undefined;
  if (legacy && typeof legacy === "object" && !Array.isArray(legacy) && top.quests === undefined) out.quests.length = range(legacy, "length", 1, MAX_PATH_LENGTH, "steps") ?? out.quests.length;
  if (top.quests !== undefined) {
    const o = top.quests as Record<string, unknown>;
    if (!o || typeof o !== "object" || Array.isArray(o))
      problems.push(`${EVENTS_PATH}: quests should be an object like { "sietches": 0.5, "every": [2, 4], "near": 4, "length": [6, 12], "timed": 0.25, "lasts": [1, 2] }`);
    else {
      for (const k of Object.keys(o))
        if (!["sietches", "every", "near", "length", "timed", "lasts", "weights"].includes(k)) problems.push(`quests: unknown setting "${k}" (known: sietches, every, near, length, timed, lasts, weights)`);
      if (o.weights !== undefined) {
        const w = o.weights as Record<string, unknown>;
        if (!w || typeof w !== "object" || Array.isArray(w)) problems.push(`quests.weights should be an object like { "spiceCache": 0.4 } (how often each meeting comes up, against 1)`);
        else
          for (const [k, v] of Object.entries(w)) {
            if (!(EVENT_KINDS as string[]).includes(k)) problems.push(`quests.weights: unknown meeting "${k}" (known: ${EVENT_KINDS.join(", ")})`);
            else if (typeof v !== "number" || !(v >= 0 && v <= MAX_WEIGHT)) problems.push(`quests.weights.${k} should be a number from 0 to ${MAX_WEIGHT}`);
            else out.quests.weights = { ...out.quests.weights, [k]: v };
          }
      }
      if (o.timed !== undefined) {
        if (typeof o.timed === "number" && o.timed >= 0 && o.timed <= 1) out.quests.timed = o.timed;
        else problems.push("quests.timed should be a number from 0 to 1 (the share of quests that don't wait)");
      }
      out.quests.lasts = range(o, "lasts", 1, MAX_LASTS, "days") ?? out.quests.lasts;
      if (o.sietches !== undefined) {
        if (typeof o.sietches === "number" && o.sietches >= 0 && o.sietches <= 1) out.quests.sietches = o.sietches;
        else problems.push("quests.sietches should be a number from 0 to 1 (the share of sietches with quests)");
      }
      if (o.near !== undefined) {
        if (Number.isInteger(o.near) && (o.near as number) >= 1 && (o.near as number) <= MAX_NEAR) out.quests.near = o.near as number;
        else problems.push(`quests.near should be a whole number of squares from 1 to ${MAX_NEAR}`);
      }
      out.quests.every = range(o, "every", 1, MAX_EVERY, "days") ?? out.quests.every;
      out.quests.length = range(o, "length", 1, MAX_PATH_LENGTH, "steps") ?? out.quests.length;
    }
  }
  const settings: Record<RolledKind, string[]> = {
    strayFremen: ["on", "chance", "after", "everyHours", "troops", "text"],
    tracks: ["on", "chance", "after", "everyHours", "range", "hoursPerCell", "sense", "text"],
  };
  const readText = (kind: EventKind, o: Record<string, unknown>, lines: Record<string, string>, known: object) => {
    if (o.text === undefined) return;
    if (!o.text || typeof o.text !== "object" || Array.isArray(o.text)) problems.push(`${kind}.text should be an object of lines`);
    else
      for (const [k, v] of Object.entries(o.text as Record<string, unknown>)) {
        if (!(k in known)) problems.push(`${kind}.text: unknown line "${k}" (known: ${Object.keys(known).join(", ")})`);
        else if (typeof v !== "string" || !v.trim()) problems.push(`${kind}.text.${k} should be some text`);
        else lines[k] = v;
      }
  };
  for (const kind of FIND_KINDS) {
    const s = top[kind];
    if (s === undefined) continue;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      problems.push(`${EVENTS_PATH}: ${kind} should be an object`);
      continue;
    }
    const o = s as Record<string, unknown>;
    const r = out[kind];
    const info = FIND_INFO[kind];
    if (o.on !== undefined) {
      if (typeof o.on === "boolean") r.on = o.on;
      else problems.push(`${kind}.on should be true or false`);
    }
    const a = kind === "trader" ? undefined : o[info.key];
    let amountRead = false;
    if (a !== undefined) {
      if (Array.isArray(a) && a.length === 2 && a.every((v) => Number.isInteger(v) && v >= info.lo && v <= info.hi) && (a[0] as number) <= (a[1] as number)) {
        r.amount = [a[0] as number, a[1] as number];
        amountRead = true;
      } else problems.push(`${kind}.${info.key} should be [from, to], whole numbers from ${info.lo} to ${info.hi}`);
    }
    const known =
      kind === "wreck"
        ? ["on", "loot", info.key, "text"]
        : kind === "trader"
          ? ["on", "offers", "text"]
          : kind === "botanists"
            ? ["on", info.key, "place", "square", "every", "spice", "harvester", "text"]
            : kind === "scouts"
              ? ["on", info.key, "safeAt", "risk", "seen", "rewards", "text"]
              : kind === "crashedTrader"
                ? ["on", info.key, "repair", "text"]
                : kind === "reverendMothers"
                  ? ["on", info.key, "questions", "afterWater", "text"]
                  : kind === "spiceBlow"
                    ? ["on", info.key, "spice", "worm", "text"]
                    : kind === "deserters"
                      ? ["on", info.key, "spies", "raid", "train", "text"]
                      : kind === "market"
                        ? ["on", info.key, "every", "lasts", "krys", "waterPrice", "text"]
                        : kind === "sickChild"
                          ? ["on", info.key, "every", "lasts", "text"]
                          : ["on", info.key, "text"];
    const pair = (k: string, lo: number, hi: number, what: string): [number, number] | null => {
      const v = o[k];
      if (v === undefined) return null;
      if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= lo && x <= hi) && (v[0] as number) <= (v[1] as number)) return [v[0] as number, v[1] as number];
      problems.push(`${kind}.${k} should be [from, to], whole numbers from ${lo} to ${hi} (${what})`);
      return null;
    };
    const percent = (k: string, what: string): number | null => {
      const v = o[k];
      if (v === undefined) return null;
      if (typeof v === "number" && v >= 0 && v <= 100) return v;
      problems.push(`${kind}.${k} should be a percent from 0 to 100 (${what})`);
      return null;
    };
    if (kind === "spiceBlow") {
      const b = r as SpiceBlowRules;
      b.spice = pair("spice", 10, 10000, "kg of spice gathered by hand") ?? b.spice;
      b.worm = percent("worm", "how often the worm comes") ?? b.worm;
    }
    if (isVillageKind(kind)) {
      const v = r as VillageRule;
      for (const k of ["every", "lasts"] as const) {
        const x = o[k];
        if (x === undefined) continue;
        if (Number.isInteger(x) && (x as number) >= 1 && (x as number) <= MAX_VILLAGE_EVERY) v[k] = x as number;
        else problems.push(`${kind}.${k} should be a whole number of days from 1 to ${MAX_VILLAGE_EVERY}`);
      }
      if (kind === "market") {
        const m = r as MarketRules;
        m.krys = percent("krys", "the krys knife's price against the village smuggler's") ?? m.krys;
        if (o.waterPrice !== undefined) {
          if (Number.isInteger(o.waterPrice) && (o.waterPrice as number) >= 0 && (o.waterPrice as number) <= 10000) m.waterPrice = o.waterPrice as number;
          else problems.push("market.waterPrice should be a whole number of kg of spice from 0 to 10000");
        }
      }
    }
    if (kind === "deserters") {
      const d = r as DesertersRules;
      d.spies = percent("spies", "how often a spy is among them") ?? d.spies;
      d.raid = pair("raid", 0, 100, "percent of the troop's men the spy's raid costs") ?? d.raid;
      d.train = pair("train", 0, TRAIN_MAX, "army skill the honest ones teach") ?? d.train;
    }
    if (kind === "crashedTrader" && o.repair !== undefined) {
      if (Number.isInteger(o.repair) && (o.repair as number) >= 10 && (o.repair as number) <= 10000) (r as CrashRules).repair = o.repair as number;
      else problems.push("crashedTrader.repair should be a whole number of kg of spice from 10 to 10000 (what he pays for your Fremen mending his ornithopter)");
    }
    if (kind === "reverendMothers" && o.afterWater !== undefined) {
      const w = (r as MothersRules).afterWater;
      const x = o.afterWater;
      if (!x || typeof x !== "object" || Array.isArray(x)) problems.push('reverendMothers.afterWater should be an object like { "on": true, "every": 2, "men": [100, 227], "train": [4, 10] }');
      else {
        const a = x as Record<string, unknown>;
        for (const f of Object.keys(a)) if (!["on", "every", "men", "train"].includes(f)) problems.push(`reverendMothers.afterWater: unknown setting "${f}" (known: on, every, men, train)`);
        if (a.on !== undefined) {
          if (typeof a.on === "boolean") w.on = a.on;
          else problems.push("reverendMothers.afterWater.on should be true or false (false: the test goes on after the Water of Life)");
        }
        if (a.every !== undefined) {
          if (Number.isInteger(a.every) && (a.every as number) >= 1 && (a.every as number) <= MAX_EVERY) w.every = a.every as number;
          else problems.push(`reverendMothers.afterWater.every should be a whole number of days from 1 to ${MAX_EVERY}`);
        }
        const two = (k: "men" | "train", lo: number, hi: number, what: string) => {
          const v = a[k];
          if (v === undefined) return;
          if (Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && n >= lo && n <= hi) && (v[0] as number) <= (v[1] as number)) w[k] = [v[0] as number, v[1] as number];
          else problems.push(`reverendMothers.afterWater.${k} should be [from, to], whole numbers from ${lo} to ${hi} (${what})`);
        };
        two("men", 1, MAX_POPULATION, "the new troop's people");
        two("train", 0, TRAIN_MAX, "army skill each of your troops at the sietch learns");
      }
    }
    if (kind === "reverendMothers" && o.questions !== undefined) {
      const read = readQuestions(o.questions);
      if (read) (r as MothersRules).questions = read;
      else
        problems.push(
          `reverendMothers.questions should be a list like [{"q": "What is fear?", "right": "the mind-killer", "wrong": ["a teacher", "a friend"], "why": "Fear is the mind-killer."}]: a question, its right answer, 1 to 3 wrong ones (each at most ${MAX_ANSWER} characters: they're menu lines), "why" optional`,
        );
    }
    if (kind === "scouts") {
      const sc = r as ScoutRules;
      // an older file's "men": [from, to] (Dec 2026, before the patrol's choices)
      if (o.men !== undefined) {
        problems.push(`scouts.men is no longer used: a patrol is a share of the nearest Harkonnen troop, "share": [from, to] percent, at most ${MAX_PATROL_SHARE}`);
        delete o.men;
      }
      if (o.safeAt !== undefined) {
        if (Number.isInteger(o.safeAt) && (o.safeAt as number) >= 0 && (o.safeAt as number) <= MAX_LEVEL + 1) sc.safeAt = o.safeAt as number;
        else problems.push(`scouts.safeAt should be the army level from which your Fremen risk nothing: 0 (On trial) to ${MAX_LEVEL} (Expert), or ${MAX_LEVEL + 1} for never`);
      }
      if (o.risk !== undefined) {
        const v = o.risk;
        if (Array.isArray(v) && v.length === 2 && v.every((x) => typeof x === "number" && x >= 0 && x <= 100)) sc.risk = [v[0] as number, v[1] as number];
        else problems.push("scouts.risk should be [percent chance, percent of the Harkonnen hurt at most], both 0 to 100: your losses at worst (army level 0)");
      }
      if (o.seen !== undefined) {
        if (typeof o.seen === "number" && o.seen >= 0 && o.seen <= 100) sc.seen = o.seen;
        else problems.push("scouts.seen should be a percent from 0 to 100 (stealing: how often a sentry sees you)");
      }
      if (o.rewards !== undefined) {
        const v = o.rewards;
        const x = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
        const bad = !x || Object.entries(x).some(([k, n]) => !(PATROL_REWARDS as string[]).includes(k) || typeof n !== "number" || n < 0 || n > 100);
        if (bad || !x || !Object.values(x).some((n) => (n as number) > 0))
          problems.push(`scouts.rewards should be an object of percents like {"lasers": 25, "spice": 25, "orni": 15, "fortress": 25, "nothing": 10} (${PATROL_REWARDS.join(", ")}; one above 0)`);
        else sc.rewards = Object.fromEntries(PATROL_REWARDS.map((k) => [k, typeof x[k] === "number" ? (x[k] as number) : 0])) as Record<PatrolReward, number>;
      }
    }
    if (kind === "trader" && o.offers !== undefined) {
      const rows = Array.isArray(o.offers) ? o.offers : null;
      const read: TradeOffer[] = [];
      for (const row of rows ?? []) {
        const x = row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>) : null;
        const items = x ? TRADE_ITEM_NAMES.filter((k) => x[k] !== undefined) : [];
        const extra = x ? Object.keys(x).filter((k) => k !== "water" && !(TRADE_ITEM_NAMES as string[]).includes(k)) : [];
        const item = items[0];
        const n = item ? x![item] : undefined;
        const w = x?.water;
        if (
          !x ||
          items.length !== 1 ||
          extra.length ||
          !Number.isInteger(n) ||
          (n as number) < TRADE_ITEMS[item].lo ||
          (n as number) > TRADE_ITEMS[item].hi ||
          !Number.isInteger(w) ||
          (w as number) < 1 ||
          (w as number) > WATER_MAX
        ) {
          read.length = 0;
          break;
        }
        read.push({ item, n: n as number, water: w as number });
      }
      if (read.length) (r as TraderRules).offers = read;
      else
        problems.push(
          `trader.offers should be a list like [{"spice": 300, "water": 30}, {"krys": 2, "water": 25}]: one of ${TRADE_ITEM_NAMES.join(", ")} (kg of spice 10 to 10000, else 1 to 50) and the water for it, 1 to ${WATER_MAX}`,
        );
    }
    if (kind === "trader") {
      const t = r as TraderRules;
      r.amount = [Math.min(...t.offers.map((x) => x.water)), Math.max(...t.offers.map((x) => x.water))];
    }
    if (kind === "botanists") {
      const b = r as BotanistRules;
      if (o.place !== undefined) {
        if (o.place === null || typeof o.place === "string" || (Number.isInteger(o.place) && (o.place as number) >= 1 && (o.place as number) <= 255))
          b.place = o.place === null ? "" : typeof o.place === "string" ? o.place.trim() : (o.place as number);
        else problems.push("botanists.place should be a sietch's name or its location number (a camp pinned near it), or \"\" (met at quests' ends)");
      }
      if (o.square !== undefined) {
        const q = o.square;
        if (q === null) b.square = null;
        else if (Array.isArray(q) && q.length === 2 && q.every((v) => Number.isInteger(v) && Math.abs(v as number) <= MAX_CAMP_SQUARE) && (q[0] || q[1]))
          b.square = [q[0] as number, q[1] as number];
        else problems.push(`botanists.square should be [x, y], steps east and south of the sietch, whole numbers up to ${MAX_CAMP_SQUARE} (not [0, 0]), or null`);
      }
      if (o.every !== undefined) {
        if (Number.isInteger(o.every) && (o.every as number) >= 1 && (o.every as number) <= MAX_EVERY) b.every = o.every as number;
        else problems.push(`botanists.every should be a whole number of days from 1 to ${MAX_EVERY}`);
      }
      if (o.spice !== undefined) {
        const v = o.spice;
        if (Array.isArray(v) && v.length === 2 && v.every((x) => Number.isInteger(x) && x >= 10 && x <= 10000) && (v[0] as number) <= (v[1] as number)) b.spice = [v[0] as number, v[1] as number];
        else problems.push("botanists.spice should be [from, to], whole kg from 10 to 10000");
      }
      if (o.harvester !== undefined) {
        if (typeof o.harvester === "number" && o.harvester >= 0 && o.harvester <= 100) b.harvester = o.harvester;
        else problems.push("botanists.harvester should be a percent from 0 to 100");
      }
    }
    if (kind === "wreck") {
      const w = r as WreckRules;
      // an older file's "guns": [from, to] laser guns, each as likely
      if (amountRead && o.loot === undefined) {
        const n = w.amount[1] - w.amount[0] + 1;
        w.loot = Array.from({ length: n }, (_, i) => ({ lasers: w.amount[0] + i, krys: 0, percent: Math.round((100 / n) * 100) / 100 }));
      }
      if (o.loot !== undefined) {
        const rows = Array.isArray(o.loot) ? o.loot : null;
        const read: WreckLoot[] = [];
        const count = (v: unknown) => (v === undefined ? 0 : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= MAX_LOOT ? (v as number) : NaN);
        for (const row of rows ?? []) {
          const x = row && typeof row === "object" && !Array.isArray(row) ? (row as Record<string, unknown>) : null;
          const l = x ? { lasers: count(x.lasers), krys: count(x.krys), percent: typeof x.percent === "number" && x.percent > 0 && x.percent <= 100 ? x.percent : NaN } : null;
          const extra = x ? Object.keys(x).filter((k) => !["lasers", "krys", "percent"].includes(k)) : [];
          if (!l || Number.isNaN(l.lasers) || Number.isNaN(l.krys) || Number.isNaN(l.percent) || l.lasers + l.krys === 0 || extra.length) {
            read.length = 0;
            break;
          }
          read.push(l);
        }
        if (read.length) w.loot = read;
        else
          problems.push(
            `wreck.loot should be a list like [{"lasers": 1, "percent": 40}, {"krys": 2, "percent": 30}]: laser guns and krys knives 0 to ${MAX_LOOT} (not both 0), percent above 0 up to 100`,
          );
      }
      // (amount: the fewest and most laser guns it can hold, for show)
      w.amount = [Math.min(...w.loot.map((l) => l.lasers)), Math.max(...w.loot.map((l) => l.lasers))];
    }
    readText(kind, o, r.text as unknown as Record<string, string>, FIND_TEXT[kind]);
    // the patrol's "done" was its ambush line before it had choices
    const tx = o.text as Record<string, unknown> | undefined;
    if (kind === "scouts" && tx && typeof tx.done === "string" && tx.fremen === undefined) (r as ScoutRules).text.fremen = tx.done;
    for (const k of Object.keys(o)) if (!known.includes(k)) problems.push(`${kind}: unknown setting "${k}" (known: ${known.join(", ")})`);
  }
  for (const kind of ["strayFremen", "tracks"] as RolledKind[]) {
    const s = top[kind];
    if (s === undefined) continue;
    if (!s || typeof s !== "object" || Array.isArray(s)) {
      problems.push(`${EVENTS_PATH}: ${kind} should be an object`);
      continue;
    }
    const o = s as Record<string, unknown>;
    const r = out[kind];
    const num = (k: string, lo: number, hi: number, int: boolean): number | null => {
      if (o[k] === undefined) return null;
      const v = o[k];
      if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) {
        problems.push(`${kind}.${k} should be ${int ? "a whole number" : "a number"} from ${lo} to ${hi}`);
        return null;
      }
      return v;
    };
    if (o.on !== undefined) {
      if (typeof o.on === "boolean") r.on = o.on;
      else problems.push(`${kind}.on should be true or false`);
    }
    r.chance = num("chance", 0, 1, false) ?? r.chance;
    r.after = num("after", 0, 10000, true) ?? r.after;
    r.everyHours = num("everyHours", 0, 100000, true) ?? r.everyHours;
    if (kind === "strayFremen" && o.troops !== undefined) {
      const t = o.troops;
      if (Array.isArray(t) && t.length === 2 && t.every((v) => Number.isInteger(v) && v >= 1 && v <= MAX_POPULATION) && (t[0] as number) <= (t[1] as number))
        out.strayFremen.troops = [t[0] as number, t[1] as number];
      else problems.push(`strayFremen.troops should be [from, to], whole numbers from 1 to ${MAX_POPULATION}`);
    }
    if (kind === "tracks") {
      out.tracks.range = num("range", 1, MAX_TRACKS_RANGE, true) ?? out.tracks.range;
      out.tracks.hoursPerCell = num("hoursPerCell", 0, 16, false) ?? out.tracks.hoursPerCell;
      out.tracks.sense = num("sense", 0, MAX_SENSE, true) ?? out.tracks.sense;
    }
    readText(kind, o, r.text as unknown as Record<string, string>, kind === "strayFremen" ? STRAY_FREMEN_TEXT : TRACKS_TEXT);
    for (const k of Object.keys(o)) if (!settings[kind].includes(k)) problems.push(`${kind}: unknown setting "${k}"`);
  }
  return { rules: out, problems };
}

/** WORLD/EVENTS.JSON for these rules (only the text lines that differ from the default). */
export function eventRulesJson(r: EventRules): string {
  const changed = <T extends object>(now: T, def: T) => {
    const o: Partial<T> = {};
    for (const k of Object.keys(def) as (keyof T)[]) if (now[k] !== def[k]) o[k] = now[k];
    return o;
  };
  const s = r.strayFremen;
  const t = r.tracks;
  const stray: Record<string, unknown> = { on: s.on, chance: s.chance, after: s.after, troops: s.troops, everyHours: s.everyHours };
  const tracks: Record<string, unknown> = { on: t.on, chance: t.chance, after: t.after, range: t.range, hoursPerCell: t.hoursPerCell, sense: t.sense, everyHours: t.everyHours };
  const st = changed(s.text, STRAY_FREMEN_TEXT);
  const tt = changed(t.text, TRACKS_TEXT);
  if (Object.keys(st).length) stray.text = st;
  if (Object.keys(tt).length) tracks.text = tt;
  const finds: Record<string, unknown> = {};
  for (const k of FIND_KINDS) {
    const b = r.botanists;
    const f: Record<string, unknown> =
      k === "wreck"
        ? { on: r.wreck.on, loot: r.wreck.loot.map((l) => ({ ...(l.lasers ? { lasers: l.lasers } : {}), ...(l.krys ? { krys: l.krys } : {}), percent: l.percent })) }
        : k === "trader"
          ? { on: r.trader.on, offers: r.trader.offers.map((o) => ({ [o.item]: o.n, water: o.water })) }
          : k === "botanists"
            ? { on: b.on, place: b.place, ...(b.square ? { square: b.square } : {}), every: b.every, water: b.amount, spice: b.spice, harvester: b.harvester }
            : k === "scouts"
              ? { on: r.scouts.on, share: r.scouts.amount, safeAt: r.scouts.safeAt, risk: r.scouts.risk, seen: r.scouts.seen, rewards: r.scouts.rewards }
              : k === "crashedTrader"
                ? { on: r.crashedTrader.on, spice: r.crashedTrader.amount, repair: r.crashedTrader.repair }
                : k === "reverendMothers"
                  ? {
                      on: r.reverendMothers.on,
                      power: r.reverendMothers.amount,
                      afterWater: { ...r.reverendMothers.afterWater },
                      ...(JSON.stringify(r.reverendMothers.questions) !== JSON.stringify(TRIAL_QUESTIONS) ? { questions: r.reverendMothers.questions } : {}),
                    }
                  : k === "spiceBlow"
                    ? { on: r.spiceBlow.on, density: r.spiceBlow.amount, spice: r.spiceBlow.spice, worm: r.spiceBlow.worm }
                    : k === "deserters"
                      ? { on: r.deserters.on, men: r.deserters.amount, spies: r.deserters.spies, raid: r.deserters.raid, train: r.deserters.train }
                      : k === "market"
                        ? { on: r.market.on, every: r.market.every, lasts: r.market.lasts, krys: r.market.krys, water: r.market.amount, waterPrice: r.market.waterPrice }
                        : k === "sickChild"
                          ? { on: r.sickChild.on, every: r.sickChild.every, lasts: r.sickChild.lasts, water: r.sickChild.amount }
                          : { on: r[k].on, [FIND_INFO[k].key]: r[k].amount };
    const ft = changed(r[k].text, FIND_TEXT[k]);
    if (Object.keys(ft).length) f.text = ft;
    finds[k] = f;
  }
  const q = r.quests;
  return (
    JSON.stringify(
      {
        strayFremen: stray,
        tracks,
        ...finds,
        quests: { sietches: q.sietches, every: q.every, near: q.near, length: q.length, timed: q.timed, lasts: q.lasts, weights: q.weights },
        spots: Object.fromEntries(SPOT_KINDS.map((k) => [k, k === "botanists" ? { max: r.spots[k].max } : { ...r.spots[k] }])),
        charisma: r.charisma,
        companions: r.companions,
      },
      null,
      2,
    ) + "\n"
  );
}

/** What the meetings remember (not saved: reopening a save starts afresh). */
export interface EventState {
  /** the game time (DS:2) each meeting last came */
  lastMet: Partial<Record<EventKind, number>>;
  /** tracks you've seen: where (DS:4 / DS:6) and the location they lead to, until it's found */
  seen: { place: number; dx: number; bx: number }[];
}
export const newEventState = (): EventState => ({ lastMet: {}, seen: [] });

export interface StrayEncounter {
  kind: "strayFremen";
  /** met: give water or walk on · offer: ACCEPT or REFUSE · done */
  stage: "met" | "offer" | "done";
  /** how many will join */
  bonus: number;
  /** who stands in the view */
  figures: ViewFigure[];
  /** the troop they'd join (once you've given water) */
  troop: Troop | null;
  /** its place is on your map (else they don't name it) */
  named: boolean;
  /** what the characters with you add (shown after the first line) */
  aid?: string[];
  /** the sietch's ornithopters were sent for the rest of the band */
  ornis?: boolean;
}

export interface TracksEncounter {
  kind: "tracks";
  /** met: follow them or walk on · done */
  stage: "met" | "done";
  /** where they lead (not named until you get there) */
  place: LocationRec;
  /** how far, in map cells, and which way (a heading byte) */
  cells: number;
  heading: number | null;
  /** how long following them takes */
  hours: number;
  /** a vehicle's ruts, not Fremen feet */
  ruts: boolean;
  /** a broken patrol's survivors' tracks, to their garrison (a follow-up) */
  survivors?: boolean;
  /** nobody stands in the view */
  figures: ViewFigure[];
  aid?: string[];
}

/** A find at a quest's end, or the botanists: one choice (FIND_INFO action) or walking on. */
export interface FindEncounter {
  kind: FindKind;
  /** met: the first choice · asked: the Reverend Mothers' question is put · done */
  stage: "met" | "asked" | "done";
  /** kg of spice, laser guns (the wreck), Harkonnen men; water (the cistern, the trader, what the botanists ask) */
  amount: number;
  /** the wreck's krys knives */
  krys?: number;
  /** the sietch you left (a wreck's guns go there); the wind-trap's sietch the water goes to or comes from (null: none) */
  place: LocationRec | null;
  /** who stands in the view (the patrol, the trader, the botanists) */
  figures: ViewFigure[];
  /** the trader's price */
  offer?: TradeOffer;
  /** the botanists: their camp, its look (1..5) and what they give */
  camp?: { key: string; stage: number; gift: "spice" | "harvester"; spice: number };
  /** the choice was made and something changed hands (the botanists' camp grows) */
  taken?: boolean;
  /** the Harkonnen patrol: the troop it's from, how many */
  patrol?: Patrol;
  /** the Reverend Mothers after the Water of Life (council.ts): no test, a troop raised or the sietch's Fremen trained; who with you helps */
  council?: { stilgar: string | null; jessica: string | null };
  /** the Reverend Mothers' question: its answers in the order shown, which is right, what she says to a wrong one; one Chani struck out, a wrong answer softened by Jessica */
  trial?: { q: string; answers: string[]; right: number; why: string; struck?: string; softened?: boolean };
  /** what the crashed trader pays for the repair (Duncan's quarter on it) */
  repair?: number;
  /** the spice blow: the density a harvester adds, the kg gathered by hand, the worm's percent (Stilgar halves it) */
  blow?: { density: number; spice: number; worm: number };
  /**
   * the deserters (`amount` = how many): the garrison they come from (its
   * troop), the Fremen troop they'd join (its place is `place`, named when
   * it's on your map), whether one is a spy, who found out (Paul's powers,
   * Thufir), the army skill they'd teach, what a spy's raid would cost
   */
  deserters?: { from: string; harkonnen: number; troop: number; named: boolean; spy: boolean; probed?: "paul" | "thufir"; train: number; raid: number };
  /** what the characters with you add (shown after the first line) */
  aid?: string[];
  /** the trader coming back: what you gave him (an ornithopter, or the Fremen's repair) */
  returned?: "orni" | "repair";
  /** a meeting this choice brings back later (the caller keeps it: FootMaps.followUp) */
  followUp?: FollowUp;
  /** the meeting's own desert view (the Reverend Mothers' rock), else the square's */
  view?: string;
  /** ornithopters in the view (the crashed trader's), at draw_orni anchors */
  ornis?: { x: number; y: number }[];
  /** at a permanent spot: its key (a use when something is taken: FootMaps.spotUsed) and kind */
  spot?: { key: string; kind: SpotKind };
  /** a spot met again (its `again` line, else `meet`) */
  again?: boolean;
  /** a spice blow's field come back to: the levels a harvester of `place` (its home) renews */
  renew?: { levels: number };
  /** at a village's square (villages.ts): the village, its close view (1..6), the meeting's key in the quest log (a use: villageUsed) */
  village?: { n: number; name: string; view: number; key: string };
  /** market day: the krys knife's price (kg) and the sietch it goes to; the water's price (kg; `amount` measures for `place`) */
  market?: { krys: number; krysTo: LocationRec | null; waterPrice: number };
  /** the sick child's mother: a sietch where a quest waits (null: none she knows of) */
  rumour?: string | null;
}

/** A find's choices (each a menu line): one for most, three for the patrol (patrol.ts); `blocked` says why one can't be made. */
export interface FindChoice {
  id: "take" | PatrolChoiceId | "orni" | "repair" | "test" | "decline" | "answer0" | "answer1" | "answer2" | "answer3" | "harvest" | "gather" | "probe" | "others" | "raise" | "train" | "buyKrys" | "buyWater";
  action: string;
  blocked: string | null;
  info: string;
}

export type Encounter = StrayEncounter | TracksEncounter | FindEncounter;
export const isFind = (e: Encounter): e is FindEncounter => (FIND_KINDS as string[]).includes(e.kind);

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
const hoursText = (n: number) => (n === 1 ? "an hour" : `${n} hours`);

/** The botanists' gift, as they offer it and as you get it. */
function giftText(e: FindEncounter): { gift: string; got: string } {
  const c = e.camp!;
  if (c.gift === "harvester") return { gift: "a spare spice harvester", got: `a spare spice harvester for ${e.place?.name ?? "your sietch"}` };
  const n = `${c.spice.toLocaleString("en")} kg of spice`;
  return { gift: `${n} they have no use for`, got: `${n} for your stock` };
}

/** The words a find's lines are filled in with. */
function findVars(e: FindEncounter): Record<string, string | number> {
  const v: Record<string, string | number> = { place: e.place?.name ?? "your sietches", water: e.amount, n: e.amount };
  if (e.patrol) Object.assign(v, { men: e.patrol.men, from: e.patrol.from });
  if (e.offer) v.price = priceText(e.offer);
  if (e.camp) Object.assign(v, { camp: CAMP_LOOKS[e.camp.stage - 1] }, giftText(e));
  if (e.kind === "crashedTrader") v.spice = `${e.amount.toLocaleString("en")} kg of spice`;
  if (e.trial) Object.assign(v, { q: e.trial.q, why: e.trial.why });
  if (e.deserters) Object.assign(v, { from: e.deserters.from, place: e.deserters.named ? e.place?.name ?? "your sietch" : "a sietch you haven't found yet" });
  if (e.village) v.village = e.village.name;
  return v;
}

/** A meeting's first line, what you see. */
export function meetText(e: Encounter, rules: EventRules): string {
  const first = isFind(e)
    ? fill(
        e.renew
          ? rules.spiceBlow.text.renew
          : e.council
            ? rules.reverendMothers.text.council
            : e.again
              ? (rules[e.kind].text.again ?? rules[e.kind].text.meet)
              : rules[e.kind].text.meet,
        findVars(e),
      )
    : e.kind === "strayFremen"
      ? rules.strayFremen.text.meet
      : fill(e.survivors ? rules.tracks.text.survivors : e.ruts ? rules.tracks.text.meetRuts : rules.tracks.text.meet, { direction: compass(e.heading) });
  return e.aid?.length ? `${first} ${e.aid.join(" ")}` : first;
}

/** The companions who count (rules.companions): id → first name. */
const helpers = (mem: GameMemory, rules: EventRules) => (rules.companions ? companions(mem) : new Map<number, string>());
/** a deed's charisma note after a line ("" = none) */
const plus = (text: string, note: string) => (note ? `${text} ${note}` : text);
/** the patrol's help: Gurney and Stilgar lead the fight, Thufir times the sentries */
function patrolAid(mem: GameMemory, rules: EventRules): PatrolAid {
  const h = helpers(mem, rules);
  return { leaders: [GURNEY, STILGAR].filter((id) => h.has(id)).map((id) => h.get(id)!), quiet: h.get(THUFIR) ?? null };
}

/**
 * After a step out there: do you meet anyone? Not on a step that took you
 * in, showed the sun, or ended in a collapse; the meetings are tried in
 * turn (stray Fremen, then tracks), each with its own chance and wait.
 */
export function rollEncounter(
  mem: GameMemory,
  step: DesertStep,
  rules: EventRules,
  state: EventState,
  /** the world map, for the tracks (without it they never come) */
  map?: WorldMap,
  rng: { rand(): number } = random,
): Encounter | null {
  if (step.entered || step.rescued || step.sun || !hasStillsuits(mem)) return null;
  const now = mem.u16(2);
  const ready = (kind: RolledKind) => {
    const r = rules[kind];
    if (!r.on || r.chance <= 0 || step.steps < r.after) return false;
    const last = state.lastMet[kind];
    return last === undefined || now - last >= r.everyHours || now < last;
  };
  const roll = (chance: number) => rng.rand() % 10000 < Math.round(chance * 10000);
  if (ready("strayFremen") && roll(rules.strayFremen.chance)) return strayMeeting(mem, rules, state, rng);
  if (map && ready("tracks")) {
    const target = tracksTarget(mem, map, rules.tracks.range);
    if (target && roll(rules.tracks.chance)) return tracksMeeting(mem, target, rules, state);
  }
  return null;
}

function strayMeeting(mem: GameMemory, rules: EventRules, state: EventState, rng: { rand(): number }): StrayEncounter {
  state.lastMet.strayFremen = mem.u16(2);
  const [lo, hi] = rules.strayFremen.troops;
  const bonus = lo + (rng.rand() % (hi - lo + 1));
  const e: StrayEncounter = { kind: "strayFremen", stage: "met", bonus, figures: strayFigures(bonus), troop: null, named: false };
  const st = helpers(mem, rules).get(STILGAR);
  if (st) {
    e.bonus = Math.min(MAX_POPULATION, Math.round(bonus * 1.5));
    e.aid = [`${st} is with you: his word will bring half as many again to your troop.`];
  }
  return e;
}

function tracksMeeting(mem: GameMemory, target: { place: LocationRec; cells: number; heading: number | null }, rules: EventRules, state: EventState): TracksEncounter {
  state.lastMet.tracks = mem.u16(2);
  state.seen = state.seen.filter((s) => s.place !== target.place.n);
  state.seen.push({ place: target.place.n, dx: mem.u16(4), bx: mem.u16(6) });
  const hours = Math.max(1, Math.round(target.cells * rules.tracks.hoursPerCell));
  return { kind: "tracks", stage: "met", place: target.place, cells: target.cells, heading: target.heading, hours, ruts: target.place.kind >= 0x20 && !isPackPlace(target.place), figures: [] };
}

/** Places tracks can't lead to in the Game tab: finding this sietch moves the story on (story.ts discover), which only the game itself can do. */
export const storyPlace = (mem: GameMemory, l: LocationRec) => mem.u16(l.ds) === 0x0603;

/**
 * The meetings a quest can lead to now (footMap.ts layPath): the ones that
 * are on; tracks only when there's a place for them to lead to, a patrol
 * only when there's a Harkonnen troop it could come from.
 * (A quest keeps its own pace: `everyHours` isn't used.)
 */
export function pathKinds(mem: GameMemory, rules: EventRules, map?: WorldMap, skip?: (l: LocationRec) => boolean): EventKind[] {
  return EVENT_KINDS.filter((k) => {
    // the trader comes back only after you helped him
    // (the villages' meetings are on their own square: villages.ts)
    if (!rules[k].on || FOLLOW_ONLY.includes(k) || isVillageKind(k)) return false;
    if (k === "tracks") return !!map && !!tracksTarget(mem, map, rules.tracks.range, skip);
    if (k === "scouts") return !!map && !!nearestHarkonnenTroop(mem, map);
    if (k === "cistern") {
      const from = mem.u16(0x1150);
      return !!map && !!from && mem.has(from + 0x0a) && greenAround(mem, map, from) && !!nearestWindtrap(mem, map, hasRoom(mem));
    }
    if (k === "trader") return !!map && !!traderDeal(mem, map, rules.trader, { rand: () => 0 });
    // once Paul can ride a worm (CALL A WORM: panel.ts), and once his powers have woken
    if (k === "crashedTrader") return mem.u8(0x2a) >= WORM_STAGE;
    if (k === "reverendMothers") return mem.u16(0x1176) >= MIN_POWER && ((drankWaterOfLife(mem) && rules.reverendMothers.afterWater.on) || rules.reverendMothers.questions.length > 0);
    if (k === "spiceBlow") return mem.u8(0x2a) >= WORM_STAGE;
    if (k === "deserters") return !!map && !!nearestHarkonnenTroop(mem, map) && !!nearestFremenTroop(mem, map);
    return true;
  });
}

/** The GameStage from which Paul can ride a worm (CALL A WORM is offered: panel.ts). */
export const WORM_STAGE = 0x4f;

/** A place can take more water (its wind-trap's reserve is below 250). */
const hasRoom = (mem: GameMemory) => (l: LocationRec) => mem.u8(l.ds + WATER) < WATER_MAX;

/**
 * The nearest sietch on your map with a wind-trap (+0x0A bit 0x20), that
 * `ok` too: where the desert's water goes and the trader's price comes
 * from. Not a pack place (a new place keeps its records only until the
 * save is reopened).
 */
export function nearestWindtrap(mem: GameMemory, map: WorldMap, ok: (l: LocationRec) => boolean = () => true): { place: LocationRec; cells: number } | null {
  return nearestSietch(mem, map, (l) => hasWindtrap(mem, l) && ok(l));
}

/** The nearest sietch on your map that `ok` (not a pack place), null: none. */
export function nearestSietch(mem: GameMemory, map: WorldMap, ok: (l: LocationRec) => boolean = () => true): { place: LocationRec; cells: number } | null {
  const { lon, lat } = position(mem);
  let best: { place: LocationRec; cells: number } | null = null;
  for (const l of locations(mem)) {
    if (l.kind >= 0x20 || isPackPlace(l) || l.status & 0x80 || !ok(l)) continue;
    const cells = cellsTo(mem, map, l, lon, lat);
    if (!best || cells < best.cells || (cells === best.cells && l.n < best.place.n)) best = { place: l, cells };
  }
  return best;
}

/** The desert round a place is green: its own +0x0A bit 0 (ecology), or green cells by it (desert.ts desertView's test). */
export function greenAround(mem: GameMemory, map: WorldMap, ds: number): boolean {
  if (mem.u8(ds + 0x0a) & 1) return true;
  const cell = map.cell(mem.u16(ds + 2), ((mem.u16(ds + 4) & 0xff) << 24) >> 24);
  for (let c = cell - 1; c <= cell + 2; c++) if (((map.cells[c] ?? 0) & 0x30) === 0x10) return true;
  return false;
}

/** The trader's deal: the nearest wind-trap with room, and one of the offers it (or your stock) can pay; null when there's none. */
export function traderDeal(mem: GameMemory, map: WorldMap, r: TraderRules, rng: { rand(): number }): { place: LocationRec; offer: TradeOffer } | null {
  const w = nearestWindtrap(mem, map, hasRoom(mem));
  if (!w) return null;
  const ok = r.offers.filter((o) => canPay(mem, w.place, o));
  return ok.length ? { place: w.place, offer: ok[rng.rand() % ok.length] } : null;
}

/** The Harkonnen troop a patrol comes from: the nearest with more than 20 men. */
export function nearestHarkonnenTroop(mem: GameMemory, map: WorldMap): { troop: Troop; cells: number } | null {
  const { lon, lat } = position(mem);
  let best: { troop: Troop; cells: number } | null = null;
  for (const t of allTroops(mem)) {
    if (!t.harkonnen || t.population <= 20 || !t.location) continue;
    const cells = cellsTo(mem, map, t.location, lon, lat);
    if (!best || cells < best.cells || (cells === best.cells && t.id < best.troop.id)) best = { troop: t, cells };
  }
  return best;
}

/** One row of the wreck's loot, by its percent. */
export function rollLoot(loot: readonly WreckLoot[], rng: { rand(): number }): WreckLoot {
  const total = loot.reduce((a, l) => a + l.percent, 0);
  // in hundredths of a percent, so 12.5% works; two draws (32 bits) so the odds come out even
  const x = rng.rand() * 0x10000 + rng.rand();
  let r = (x % Math.max(1, Math.round(total * 100))) / 100;
  for (const l of loot) {
    if (r < l.percent) return l;
    r -= l.percent;
  }
  return loot[loot.length - 1];
}

function findMeeting(
  mem: GameMemory,
  map: WorldMap | undefined,
  kind: QuestFindKind | "traderReturns",
  rules: EventRules,
  rng: { rand(): number },
  from?: LocationRec | null,
  follow?: string,
): FindEncounter | null {
  const h = helpers(mem, rules);
  if (kind === "traderReturns") {
    return { kind, stage: "met", amount: 0, place: from ?? null, figures: crashFigures(), ornis: [{ ...CRASH_ORNI }], returned: follow === "repair" ? "repair" : "orni" };
  }
  if (kind === "cistern") {
    const [lo, hi] = rules.cistern.amount;
    const w = map ? nearestWindtrap(mem, map, hasRoom(mem)) : null;
    const n = lo + (rng.rand() % (hi - lo + 1));
    const harah = h.get(HARAH);
    const e: FindEncounter = { kind, stage: "met", amount: harah ? Math.round(n * 1.5) : n, place: w?.place ?? null, figures: [] };
    if (harah) e.aid = [`${harah} knows these old cisterns: she finds a second chamber, half as much water again.`];
    return e;
  }
  if (kind === "trader") {
    const d = map ? traderDeal(mem, map, rules.trader, rng) : null;
    if (!d) return null;
    const duncan = h.get(DUNCAN);
    const offer = duncan ? { ...d.offer, water: Math.round(d.offer.water * 1.25) } : d.offer;
    const e: FindEncounter = { kind, stage: "met", amount: offer.water, offer, place: d.place, figures: traderFigures() };
    if (duncan) e.aid = [`${duncan} haggles with him: a quarter more water for the same price.`];
    return e;
  }
  if (kind === "wreck") {
    const l = rollLoot(rules.wreck.loot.length ? rules.wreck.loot : DEFAULT_WRECK_LOOT, rng);
    return { kind, stage: "met", amount: l.lasers, krys: l.krys, place: from ?? null, figures: [] };
  }
  if (kind === "scouts") {
    const h = map ? nearestHarkonnenTroop(mem, map) : null;
    if (!h) return null;
    const patrol = makePatrol(h.troop, patrolRules(rules.scouts), rng);
    return { kind, stage: "met", amount: patrol.men, place: from ?? null, figures: scoutFigures(), patrol };
  }
  if (kind === "crashedTrader") {
    const [lo, hi] = rules.crashedTrader.amount;
    const duncan = h.get(DUNCAN);
    const rate = duncan ? 1.25 : 1;
    const tens = (n: number) => Math.max(10, Math.round(n / 10) * 10);
    const amount = tens((lo + (rng.rand() % (hi - lo + 1))) * rate);
    const e: FindEncounter = { kind, stage: "met", amount, repair: tens(rules.crashedTrader.repair * rate), place: from ?? null, figures: crashFigures(), ornis: [{ ...CRASH_ORNI }] };
    if (duncan) e.aid = [`${duncan} knows his kind: he gets him to pay a quarter more.`];
    return e;
  }
  if (kind === "reverendMothers" && drankWaterOfLife(mem) && rules.reverendMothers.afterWater.on) {
    const council = { stilgar: h.get(STILGAR) ?? null, jessica: h.get(JESSICA) ?? null };
    const aid: string[] = [];
    if (council.stilgar) aid.push(`${council.stilgar} is with you: the Fremen he calls come in greater numbers.`);
    if (council.jessica) aid.push(`${council.jessica} is with you: she taught the Fremen the weirding way first, and teaches with the Sayyadinas.`);
    const e: FindEncounter = { kind, stage: "met", amount: 0, place: from ?? null, figures: mothersFigures(), council, view: MOTHERS_VIEW };
    if (aid.length) e.aid = aid;
    return e;
  }
  if (kind === "reverendMothers") {
    const qs = rules.reverendMothers.questions;
    if (!qs.length) return null;
    const trial = askTrial(qs[rng.rand() % qs.length], rng);
    const e: FindEncounter = { kind, stage: "met", amount: 0, place: from ?? null, figures: mothersFigures(), trial, view: MOTHERS_VIEW };
    const aid: string[] = [];
    const chani = h.get(CHANI);
    if (chani && trial.answers.length > 2) {
      // she strikes out one of the wrong answers (a random one)
      const wrong = trial.answers.map((_, i) => i).filter((i) => i !== trial.right);
      const out = wrong[rng.rand() % wrong.length];
      trial.struck = trial.answers[out];
      trial.answers = trial.answers.filter((_, i) => i !== out);
      if (out < trial.right) trial.right--;
      aid.push(`${chani} is with you: she knows the old women's ways.`);
    }
    const jessica = h.get(JESSICA);
    if (jessica) {
      trial.softened = true;
      aid.push(`${jessica} stands with him: if he's wrong, she'll speak for him.`);
    }
    if (aid.length) e.aid = aid;
    return e;
  }
  if (kind === "spiceBlow") {
    const r = rules.spiceBlow;
    const pick = ([lo, hi]: [number, number]) => lo + (rng.rand() % (hi - lo + 1));
    const density = pick(r.amount);
    const spice = Math.max(10, Math.round(pick(r.spice) / 10) * 10);
    const st = h.get(STILGAR);
    const e: FindEncounter = { kind, stage: "met", amount: density, place: from ?? null, figures: [], blow: { density, spice, worm: st ? Math.round(r.worm / 2) : r.worm } };
    if (st) e.aid = [`${st} posts watchers on the dunes: they'll see the wormsign in time, and the worm comes half as often.`];
    return e;
  }
  if (kind === "deserters") {
    const hk = map ? nearestHarkonnenTroop(mem, map) : null;
    const fr = map ? nearestFremenTroop(mem, map) : null;
    if (!hk || !fr) return null;
    const r = rules.deserters;
    const pick = ([lo, hi]: [number, number]) => lo + (rng.rand() % (hi - lo + 1));
    // never more than the garrison has
    const men = Math.max(1, Math.min(pick(r.amount), hk.troop.population - 1));
    const spy = rng.rand() % 100 < r.spies;
    const train = pick(r.train);
    const raid = pick(r.raid);
    const garrison = hk.troop.location && !(hk.troop.location.status & 0x80) ? hk.troop.location.name : "a Harkonnen fortress";
    return {
      kind,
      stage: "met",
      amount: men,
      place: fr.troop.location,
      figures: deserterFigures(men),
      deserters: { from: garrison, harkonnen: hk.troop.id, troop: fr.troop.id, named: fr.named, spy, train, raid },
    };
  }
  const [lo, hi] = rules[kind].amount;
  let amount = lo + (rng.rand() % (hi - lo + 1));
  if (kind === "spiceCache") amount = Math.max(10, Math.round(amount / 10) * 10);
  return { kind, stage: "met", amount, place: from ?? null, figures: [] };
}

/** The trader by his crawler: the smuggler's look (0x0D), a wanderer who answers to no sietch. */
export function traderFigures(): ViewFigure[] {
  return [{ look: 0x0d, x: 168, feet: 134, flags: 0x01 }];
}

/** Two botanists beside their camp (game/campDraw.ts draws it to their left): the chief's look and the troop leader's, as the stray Fremen. */
export function botanistFigures(): ViewFigure[] {
  return [
    { look: 0x0e, x: 236, feet: 137, flags: 0x02 },
    { look: 0x0f, x: 280, feet: 131, flags: 0x13 },
  ];
}

/** The crashed trader beside his ornithopter (CRASH_ORNI): the smuggler's look, as the water trader. */
export function crashFigures(): ViewFigure[] {
  return [{ look: 0x0d, x: 238, feet: 130, flags: 0x02 }];
}

/**
 * Market day on the village square: a trader (the smuggler's look 0x0D)
 * between two villagers (the Fremen chief's and troop leader's looks, the
 * nearest the game has to the people of the pans), on the open ground in
 * front of every close view VIL1..6.
 */
export function marketFigures(): ViewFigure[] {
  return [
    { look: 0x0d, x: 176, feet: 147, flags: 0x00 },
    { look: 0x0e, x: 118, feet: 141, flags: 0x12 },
    { look: 0x0f, x: 238, feet: 139, flags: 0x03 },
  ];
}

/** The sick child's mother (Harah's look 0x08, her arms full) and a villager behind her, on the village square. */
export function childFigures(): ViewFigure[] {
  return [
    { look: 0x08, x: 150, feet: 147, flags: 0x00 },
    { look: 0x0e, x: 214, feet: 140, flags: 0x13 },
  ];
}

/** The rock with a cave in it (a sietch's near view, DS0) where the Reverend Mothers wait. */
export const MOTHERS_VIEW = "DS0.HSQ";

/** The Reverend Mother in front of the cave's mouth, two Sayyadinas beside her (Harah's look 0x08, the only Fremen woman among the figures). */
export function mothersFigures(): ViewFigure[] {
  return [
    { look: 0x08, x: 80, feet: 118, flags: 0x02 },
    { look: 0x08, x: 112, feet: 114, flags: 0x14 },
    { look: 0x08, x: 50, feet: 114, flags: 0x04 },
  ];
}

/** A question with its answers shuffled (the right one anywhere). */
export function askTrial(t: TrialQuestion, rng: { rand(): number }): NonNullable<FindEncounter["trial"]> {
  const answers = [t.right, ...t.wrong];
  for (let i = answers.length - 1; i > 0; i--) {
    const j = rng.rand() % (i + 1);
    [answers[i], answers[j]] = [answers[j], answers[i]];
  }
  return { q: t.q, answers, right: answers.indexOf(t.right), why: t.why ?? `The answer is ${t.right}.` };
}

/** The ornithopters at a place that its troops don't use (travel.ts freeEquipment, loc_07F27). */
export const freeOrnis = (mem: GameMemory, l: LocationRec) => (mem.has(l.ds + 0x1b) ? freeEquipment(mem, l.ds)[1] : 0);

/** The patrol seen from the crest of a dune: Harkonnen soldiers (the captain's look) small in the hollow below. */
export function scoutFigures(): ViewFigure[] {
  return [
    { look: 0x0c, x: 134, feet: 118, flags: 0x05 },
    { look: 0x0c, x: 170, feet: 116, flags: 0x15 },
    { look: 0x0c, x: 196, feet: 121, flags: 0x04 },
  ];
}

/** The deserters close by, hands raised: Harkonnen soldiers (the captain's look), two to four by how many came. */
export function deserterFigures(men: number): ViewFigure[] {
  const all: ViewFigure[] = [
    { look: 0x0c, x: 132, feet: 140, flags: 0x01 },
    { look: 0x0c, x: 176, feet: 143, flags: 0x10 },
    { look: 0x0c, x: 214, feet: 137, flags: 0x12 },
    { look: 0x0c, x: 100, feet: 135, flags: 0x03 },
  ];
  return all.slice(0, men >= 12 ? 4 : men >= 8 ? 3 : 2);
}

/** A troop by its id (1..68), as it is now. */
const troopById = (mem: GameMemory, id: number) => allTroops(mem).find((t) => t.id === id) ?? null;

/** The find's choices now (the patrol's depend on your troop at the sietch and Paul's powers). */
export function findChoices(mem: GameMemory, e: FindEncounter, rules: EventRules): FindChoice[] {
  if (e.kind === "scouts" && e.patrol) return patrolOptions(mem, e.place, e.patrol, patrolRules(rules.scouts), patrolAid(mem, rules));
  if (e.kind === "crashedTrader") return crashChoices(mem, e);
  if (e.kind === "traderReturns") {
    const at = e.place && !(e.place.status & 0x80) ? e.place.name : "the sietch";
    const what = e.returned === "repair" ? `${RETURN_GIFTS.repair.lasers} laser guns for ${at}` : `the ornithopter back for ${at}, and ${RETURN_GIFTS.orni.krys} krys knives`;
    return [{ id: "take", action: FIND_INFO.traderReturns.action, blocked: e.place ? null : "no sietch to take it to", info: what }];
  }
  if (e.kind === "spiceBlow" && e.renew) return renewChoices(mem, e);
  if (e.kind === "spiceBlow" && e.blow) return blowChoices(mem, e);
  if (e.kind === "deserters" && e.deserters) return deserterChoices(mem, e, rules);
  if (e.kind === "reverendMothers" && e.council) return councilChoices(mem, e, rules.reverendMothers.afterWater);
  if (e.kind === "market") return marketChoices(mem, e);
  if (e.kind === "sickChild") return childChoices(mem, e);
  if (e.kind === "reverendMothers" && e.trial) {
    if (e.stage === "asked") return e.trial.answers.map((a, i) => ({ id: `answer${i}` as FindChoice["id"], action: a.toUpperCase(), blocked: null, info: "" }));
    const [lo, hi] = rules.reverendMothers.amount;
    return [
      { id: "test", action: "FACE THEIR TEST", blocked: null, info: `a question of Fremen lore: Paul's power ${powerText(mem)} grows by ${lo}–${hi} for the right answer, fades by as much for a wrong one` },
      { id: "decline", action: "REFUSE THE TEST", blocked: null, info: "nothing changes" },
    ];
  }
  return [{ id: "take", action: FIND_INFO[e.kind].action, blocked: null, info: "" }];
}

const powerText = (mem: GameMemory) => String(Math.min(mem.u16(0x1176), 999));

/** The Reverend Mothers' two services after the Water of Life (council.ts), at the sietch the cave belongs to. */
function councilChoices(mem: GameMemory, e: FindEncounter, w: AfterWaterRules): FindChoice[] {
  const at = e.place && !(e.place.status & 0x80) ? e.place.name : "the sietch";
  const { plan, blocked } = raisePlan(mem, e.place, w, !!e.council?.stilgar);
  const men = plan ? (plan.men[0] === plan.men[1] ? `${plan.men[0]}` : `${plan.men[0]}–${plan.men[1]}`) : "";
  const raise: FindChoice = {
    id: "raise",
    action: "RAISE A NEW TROOP",
    blocked,
    info: !plan
      ? ""
      : plan.how === "called"
        ? `no troop is free to be raised at ${at}: the troop at ${plan.at.name} (${men} Fremen) is called to work for you instead`
        : plan.how === "reinforce"
          ? `every troop on Dune is in the field: ${men} Fremen come to join your troop at ${at} (${mem.u8(plan.t + 0x1a)} now)`
          : `Fremen of the deep desert come to ${at}: a new troop of ${men}, waiting for your orders (charisma +1, as a troop that joins)`,
  };
  const ts = trainable(mem, e.place);
  const [lo, hi] = w.train.map((n) => Math.round(n * (e.council?.jessica ? 1.5 : 1)));
  const train: FindChoice = {
    id: "train",
    action: "TRAIN THE FREMEN",
    blocked: ts.length ? null : `no troop of yours at ${at} to train`,
    info: ts.length ? `the Sayyadinas teach your ${ts.length === 1 ? "troop" : `${ts.length} troops`} at ${at} the weirding way: army skill +${lo}–${hi}` : "",
  };
  return [raise, train];
}

/** RAISE A NEW TROOP / TRAIN THE FREMEN: one a visit, then the cave is empty for afterWater.every days. */
function councilStep(mem: GameMemory, map: WorldMap | undefined, e: FindEncounter, r: MothersRules, choice: FindChoice["id"], rng: { rand(): number }): string {
  const t = r.text;
  const c = councilChoices(mem, e, r.afterWater).find((x) => x.id === choice);
  if (!c) return "";
  if (c.blocked) return `${c.action}: ${c.blocked}.`;
  if (c.id === "raise") {
    const { plan } = raisePlan(mem, e.place, r.afterWater, !!e.council?.stilgar);
    if (!plan) return t.nothing;
    const charisma = mem.u8(0x29) >> 1;
    const got = raiseTroop(mem, map ?? null, plan, rng);
    e.stage = "done";
    e.taken = true;
    const said = fill(plan.how === "called" ? t.called : plan.how === "reinforce" ? t.reinforced : plan.how === "lost" ? t.regathered : t.raised, {
      ...findVars(e),
      place: plan.at.name,
      men: got.men,
      before: got.before,
      troop: got.id,
    });
    const story = got.story ? " (with this one, enough troops work for you for the story to move on: it does when the next one joins you in a sietch)" : "";
    const now = mem.u8(0x29) >> 1;
    return `${said}${story}${now !== charisma ? ` Charisma ${charisma} → ${now}.` : ""}`;
  }
  const done = trainTroops(mem, e.place, r.afterWater, !!e.council?.jessica, rng);
  e.stage = "done";
  e.taken = true;
  const skill = done.map((d) => `troop ${d.id} ${d.before} → ${d.after}`).join(", ");
  return fill(t.trained, { ...findVars(e), skill: `army skill ${skill}` });
}

/** The crashed trader's two offers: an ornithopter of the sietch you left, or its Fremen to mend his. */
function crashChoices(mem: GameMemory, e: FindEncounter): FindChoice[] {
  const l = e.place;
  const at = l && !(l.status & 0x80) ? l.name : "the sietch";
  const kgText = (n: number) => `${n.toLocaleString("en")} kg of spice`;
  const out: FindChoice[] = [];
  const all = l && mem.has(l.ds + 0x1b) ? mem.u8(l.ds + 0x15) : 0;
  const free = l ? freeOrnis(mem, l) : 0;
  if (!l) out.push({ id: "orni", action: FIND_INFO.crashedTrader.action, blocked: "no sietch to bring an ornithopter from", info: "" });
  else if (!all) out.push({ id: "orni", action: FIND_INFO.crashedTrader.action, blocked: `no ornithopter at ${at}`, info: "" });
  else if (!free) out.push({ id: "orni", action: FIND_INFO.crashedTrader.action, blocked: `${at}'s ${all === 1 ? "ornithopter is" : `${all} ornithopters are`} used by its troops`, info: "" });
  else out.push({ id: "orni", action: FIND_INFO.crashedTrader.action, blocked: null, info: `one of the ${free} free at ${at} (${all} there); he pays ${kgText(e.amount)}` });
  const t = squadAt(mem, l);
  if (!t) out.push({ id: "repair", action: "SEND FREMEN TO REPAIR IT", blocked: `no troop of yours at ${at} to send`, info: "" });
  else out.push({ id: "repair", action: "SEND FREMEN TO REPAIR IT", blocked: null, info: `the troop at ${at} (${t.population} Fremen) mends his ornithopter; he pays ${kgText(e.repair ?? 0)}` });
  return out;
}

/** The spice blow's choices: a harvester of the sietch you left to the fresh field, or gathering by hand. */
function blowChoices(mem: GameMemory, e: FindEncounter): FindChoice[] {
  const b = e.blow!;
  const l = e.place;
  const at = l && !(l.status & 0x80) ? l.name : "the sietch";
  const out: FindChoice[] = [];
  const harv = l && mem.has(l.ds + 0x1b) ? mem.u8(l.ds + 0x14) : 0;
  if (!l || !mem.has(l.ds + 0x1b)) out.push({ id: "harvest", action: FIND_INFO.spiceBlow.action, blocked: "no sietch to send a harvester from", info: "" });
  else if (!harv) out.push({ id: "harvest", action: FIND_INFO.spiceBlow.action, blocked: `no harvester at ${at}`, info: "" });
  else {
    const d = mem.u8(l.ds + DENSITY);
    const lift = freeOrnis(mem, l) > 0;
    out.push({
      id: "harvest",
      action: FIND_INFO.spiceBlow.action,
      blocked: null,
      info: `${at}'s field: spice density ${d} → ${Math.min(DENSITY_MAX, d + b.density)}; a worm comes ${b.worm}% of the time: ${lift ? `a free ornithopter of ${at} would lift the harvester clear` : `it would take the harvester (${harv} at ${at}), no free ornithopter there to lift it`}`,
    });
  }
  out.push({ id: "gather", action: "GATHER IT BY HAND", blocked: null, info: `${b.spice.toLocaleString("en")} kg of spice for your stock; a worm comes ${Math.round(b.worm / 2)}% of the time: you'd run with nothing` });
  return out;
}

/** A spice blow's field come back to: a harvester of its home sietch renews the field there, and is worn out. */
function renewChoices(mem: GameMemory, e: FindEncounter): FindChoice[] {
  const l = e.place;
  const action = "SEND A HARVESTER";
  if (!l || !mem.has(l.ds + 0x1b)) return [{ id: "harvest", action, blocked: "no sietch to send a harvester from", info: "" }];
  const harv = mem.u8(l.ds + 0x14);
  const d = mem.u8(l.ds + DENSITY);
  const to = Math.min(DENSITY_MAX, d + (e.renew?.levels ?? 2) * DENSITY_LEVEL);
  if (!harv) return [{ id: "harvest", action, blocked: `no harvester at ${l.name}`, info: "" }];
  if (d >= DENSITY_MAX) return [{ id: "harvest", action, blocked: `the field round ${l.name} is as rich as it gets (${d})`, info: "" }];
  return [{ id: "harvest", action, blocked: null, info: `a harvester of ${l.name} (${harv} there) works the old blow until it's spent: spice density ${d} → ${to} (${e.renew?.levels} levels); it's worn out after` }];
}

/** The harvester sent to a spice blow's field: +levels·16 density at its sietch (at most 250), one harvester fewer. */
function renewStep(mem: GameMemory, e: FindEncounter, t: SpiceBlowText): string {
  const c = renewChoices(mem, e)[0];
  if (c.blocked) return fill(t.nothing, findVars(e));
  const l = e.place!;
  e.stage = "done";
  e.taken = true;
  const before = mem.u8(l.ds + DENSITY);
  const after = Math.min(DENSITY_MAX, before + (e.renew?.levels ?? 2) * DENSITY_LEVEL);
  mem.set8(l.ds + DENSITY, after);
  const h = mem.u8(l.ds + 0x14);
  mem.set8(l.ds + 0x14, h - 1);
  return fill(t.renewed, { ...findVars(e), before, after, hBefore: h, hAfter: h - 1 });
}

/** Paul's powers woken, or Thufir with you: who can tell a deserter's lie (null: nobody). */
function whoProbes(mem: GameMemory, rules: EventRules): { by: "paul" | "thufir"; name: string } | null {
  if (mem.u16(0x1176) >= MIN_POWER) return { by: "paul", name: "Paul" };
  const t = helpers(mem, rules).get(THUFIR);
  return t ? { by: "thufir", name: t } : null;
}

/** The deserters' choices: take them in, find out first (Paul's powers or Thufir), send them away; once you know, take the honest ones. */
function deserterChoices(mem: GameMemory, e: FindEncounter, rules: EventRules): FindChoice[] {
  const d = e.deserters!;
  const t = troopById(mem, d.troop);
  const at = d.named ? e.place?.name ?? "your sietch" : "a sietch you haven't found yet";
  const send: FindChoice = { id: "decline", action: "SEND THEM AWAY", blocked: null, info: "nothing changes" };
  const join = (n: number): Omit<FindChoice, "id" | "action"> => {
    if (!t || !t.location) return { blocked: "no Fremen troop of yours for them to join", info: "" };
    const s = mem.u8(t.ds + 0x17);
    const known = e.stage === "asked" ? "no spy among them" : "a spy may be among them";
    return { blocked: null, info: `${n} men for the troop at ${at} (${t.population} Fremen), its army skill ${s} → ${Math.max(s, Math.min(TRAIN_MAX, s + d.train))}; ${known}` };
  };
  if (e.stage === "asked") {
    if (!d.spy) return [{ id: "take", action: "TAKE THEM IN", ...join(e.amount) }, send];
    return e.amount > 1 ? [{ id: "others", action: "TAKE THE OTHERS IN", ...join(e.amount - 1) }, send] : [send];
  }
  const who = whoProbes(mem, rules);
  const probe: FindChoice = who
    ? { id: "probe", action: who.by === "paul" ? "READ THEIR MINDS" : `LET ${who.name.toUpperCase()} QUESTION THEM`, blocked: null, info: "learn whether a spy is among them first" }
    : { id: "probe", action: "READ THEIR MINDS", blocked: "Paul's powers haven't woken, and Thufir isn't with you", info: "" };
  return [{ id: "take", action: FIND_INFO.deserters.action, ...join(e.amount) }, probe, send];
}

/**
 * The deserters, a choice made: they leave their garrison (its troop's
 * +0x1A), join the Fremen troop and teach it their drill (+0x17); with an
 * unknown spy among them, his raid costs the troop `raid` percent of its men
 * and the deserters themselves instead.
 */
function desertersStep(mem: GameMemory, e: FindEncounter, rules: EventRules, choice: FindChoice["id"]): string {
  const d = e.deserters!;
  const t = rules.deserters.text;
  const c = deserterChoices(mem, e, rules).find((x) => x.id === choice);
  if (!c || c.blocked) return c ? fill(t.nothing, findVars(e)) : "";
  const v = findVars(e);
  if (c.id === "decline") {
    e.stage = "done";
    return t.refused;
  }
  if (c.id === "probe") {
    const who = whoProbes(mem, rules)!;
    d.probed = who.by;
    e.stage = "asked";
    return fill(who.by === "paul" ? (d.spy ? t.probedSpy : t.probed) : d.spy ? t.questionedSpy : t.questioned, { ...v, thufir: who.name });
  }
  const troop = troopById(mem, d.troop)!;
  const n = c.id === "others" ? e.amount - 1 : e.amount;
  e.stage = "done";
  e.taken = true;
  // they've left the garrison
  const hk = troopById(mem, d.harkonnen);
  if (hk) addPopulation(mem, hk, -e.amount);
  const joined = addPopulation(mem, troop, n);
  if (d.spy && c.id === "take") {
    // the spy's raid: the troop loses its share and the deserters
    const lost = Math.min(joined.after - 1, joined.added + Math.round((joined.before * d.raid) / 100));
    const after = addPopulation(mem, troop, -lost);
    refreshPopulations(mem);
    return fill(t.spied, { ...v, n: joined.added, before: joined.before, after: after.after, lost: joined.before - after.after });
  }
  const s0 = mem.u8(troop.ds + 0x17);
  const s1 = Math.max(s0, Math.min(TRAIN_MAX, s0 + d.train));
  mem.set8(troop.ds + 0x17, s1);
  refreshPopulations(mem);
  const said = fill(c.id === "others" ? t.others : t.done, { ...v, n: joined.added, before: joined.before, after: joined.after, skillBefore: s0, skillAfter: s1 });
  return plus(said, doDeed(mem, rules.charisma, "deserters"));
}

/** Spice into your stock (DS:0xA0, tens of kg, at most 0xFFFF): the kg that went in. */
function addSpice(mem: GameMemory, kgs: number): number {
  const before = mem.u16(0xa0);
  const after = Math.min(0xffff, before + Math.round(kgs / 10));
  mem.set16(0xa0, after);
  return (after - before) * 10;
}

/**
 * The find's action (FIND_INFO): spice to your stock, guns to the sietch
 * you left, the patrol's choice (`choice`: patrol.ts), water to a wind-trap
 * (the cistern; the trader, for his price); water to the botanists for
 * their gift (`taken`: the caller records the trade, FootMaps.campTraded).
 * A choice that's blocked changes nothing (the meeting stays).
 */
export function takeFind(mem: GameMemory, _map: WorldMap | undefined, e: FindEncounter, rules: EventRules, choice: FindChoice["id"] = "take", rng: { rand(): number } = random): string {
  if (e.stage === "done") return "";
  if (e.kind === "reverendMothers" && e.council) return councilStep(mem, _map, e, rules.reverendMothers, choice, rng);
  if (e.kind === "reverendMothers") return trialStep(mem, e, rules.reverendMothers, choice, rng, rules.charisma);
  if (e.kind === "deserters" && e.deserters) return desertersStep(mem, e, rules, choice === "take" || choice === "fremen" ? "take" : choice);
  if (e.kind === "spiceBlow" && e.renew) return renewStep(mem, e, rules.spiceBlow.text);
  if (e.kind === "spiceBlow" && e.blow) return blowStep(mem, e, rules.spiceBlow.text, choice === "take" ? "harvest" : choice, rng);
  if (e.kind === "market") return marketStep(mem, e, rules.market.text, choice === "take" ? "buyKrys" : choice);
  if (e.kind === "sickChild") return childStep(mem, e, rules);
  const deed = (d: Parameters<typeof doDeed>[2]) => doDeed(mem, rules.charisma, d);
  if (e.kind === "crashedTrader") {
    const c = crashChoices(mem, e).find((x) => x.id === (choice === "take" ? "orni" : choice));
    const t = rules.crashedTrader.text;
    const l = e.place;
    if (!c || c.blocked || !l) return fill(t.nothing, findVars(e));
    e.stage = "done";
    e.taken = true;
    // he'll come back to this sietch's quests
    if (rules.traderReturns.on) {
      const [lo, hi] = rules.traderReturns.amount;
      e.followUp = { kind: "traderReturns", data: c.id, days: lo + (rng.rand() % (hi - lo + 1)) };
    }
    if (c.id === "repair") {
      const got = addSpice(mem, e.repair ?? rules.crashedTrader.repair);
      return plus(fill(t.repaired, { ...findVars(e), repair: `${got.toLocaleString("en")} kg of spice` }), deed("rescue"));
    }
    const before = mem.u8(l.ds + 0x15);
    mem.set8(l.ds + 0x15, before - 1);
    const got = addSpice(mem, e.amount);
    return plus(fill(t.done, { ...findVars(e), before, after: before - 1, spice: `${got.toLocaleString("en")} kg of spice` }), deed("rescue"));
  }
  if (e.kind === "scouts" && e.patrol) {
    const r = choosePatrol(mem, e.place, e.patrol, (choice === "take" ? "fremen" : choice) as PatrolChoiceId, patrolRules(rules.scouts), rules.scouts.text, rng, patrolAid(mem, rules));
    if (r.done) {
      e.stage = "done";
      e.taken = true;
      refreshPopulations(mem);
    }
    // the survivors flee to their garrison: their tracks at this sietch's next quest, if it isn't on your map
    const home = r.broke && rules.tracks.on ? troopById(mem, e.patrol.troop)?.location : null;
    if (home && home.status & 0x80 && !isPackPlace(home)) e.followUp = { kind: "tracks", data: `survivors:${home.n}`, days: 1 };
    return r.broke ? plus(r.text, deed("patrol")) : r.text;
  }
  e.stage = "done";
  const t = rules[e.kind].text;
  const l = e.place;
  const water = (n: number) => {
    const before = mem.u8(l!.ds + WATER);
    const after = Math.max(0, Math.min(WATER_MAX, before + n));
    mem.set8(l!.ds + WATER, after);
    return { before, after };
  };
  if (e.kind === "cistern") {
    if (!l || !hasWindtrap(mem, l) || mem.u8(l.ds + WATER) >= WATER_MAX) return t.nothing;
    const w = water(e.amount);
    e.taken = true;
    return plus(fill(t.done, { place: l.name, n: w.after - w.before, before: w.before, after: w.after }), deed("cistern"));
  }
  if (e.kind === "trader") {
    const o = e.offer;
    if (!l || !o || !hasWindtrap(mem, l) || !canPay(mem, l, o) || mem.u8(l.ds + WATER) >= WATER_MAX) return fill(t.nothing, findVars(e));
    const off = TRADE_ITEMS[o.item].off;
    if (off === null) mem.set16(0xa0, mem.u16(0xa0) - Math.ceil(o.n / 10));
    else mem.set8(l.ds + off, mem.u8(l.ds + off) - o.n);
    const w = water(o.water);
    e.taken = true;
    return fill(t.done, { ...findVars(e), before: w.before, after: w.after, water: w.after - w.before });
  }
  if (e.kind === "botanists") {
    const c = e.camp;
    if (!c) return "";
    if (!l) return t.dry ?? t.nothing;
    const have = mem.u8(l.ds + WATER);
    if (have < e.amount) return fill(t.nothing, { place: l.name, n: have });
    const w = water(-e.amount);
    if (c.gift === "harvester") mem.set8(l.ds + 0x14, Math.min(255, mem.u8(l.ds + 0x14) + 1));
    else mem.set16(0xa0, Math.min(0xffff, mem.u16(0xa0) + c.spice / 10));
    e.taken = true;
    const done = fill(t.done, { ...findVars(e), before: w.before, after: w.after });
    return plus(c.stage < CAMP_STAGES && t.grown ? `${done} ${fill(t.grown, { camp: CAMP_LOOKS[c.stage] })}` : done, deed("botanists"));
  }
  if (e.kind === "traderReturns") {
    const tt = rules.traderReturns.text;
    if (!l || !mem.has(l.ds + 0x1b)) return fill(tt.nothing, { place: "the sietch" });
    const add = (off: number, n: number) => {
      const before = mem.u8(l.ds + off);
      const after = Math.min(255, before + n);
      mem.set8(l.ds + off, after);
      return { before, after, n: after - before };
    };
    e.taken = true;
    if (e.returned === "repair") {
      const g = add(0x17, RETURN_GIFTS.repair.lasers);
      if (!g.n) return fill(tt.nothing, { place: l.name });
      return fill(tt.gift, { place: l.name, what: lootText({ lasers: g.n, krys: 0 }) });
    }
    const o = add(0x15, RETURN_GIFTS.orni.ornis);
    const k = add(0x16, RETURN_GIFTS.orni.krys);
    if (!o.n && !k.n) return fill(tt.nothing, { place: l.name });
    return fill(tt.done, { place: l.name, before: o.before, after: o.after, what: k.n ? lootText({ lasers: 0, krys: k.n }) : "nothing more" });
  }
  if (e.kind === "spiceCache") {
    const before = mem.u16(0xa0);
    const after = Math.min(0xffff, before + e.amount / 10);
    if (after === before) return t.nothing;
    mem.set16(0xa0, after);
    return fill(t.done, { kg: kg(after - before), before: kg(before), after: kg(after) });
  }
  if (e.kind === "wreck") {
    if (!l || !mem.has(l.ds + 0x17)) return fill(t.nothing, { place: "the sietch" });
    // krys knives and laser guns: items 2 and 3, counted at +0x14 + item (smuggler.ts)
    const add = (off: number, n: number) => {
      const before = mem.u8(l.ds + off);
      const after = Math.min(255, before + n);
      mem.set8(l.ds + off, after);
      return after - before;
    };
    const krys = add(0x16, e.krys ?? 0);
    const lasers = add(0x17, e.amount);
    if (!krys && !lasers) return fill(t.nothing, { place: l.name });
    return fill(t.done, { what: lootText({ lasers, krys }), place: l.name, n: krys + lasers });
  }
  // a patrol met before it had choices (no troop recorded): nothing to do
  return t.nothing;
}

/**
 * The spice blow, a choice made: the harvester raises the sietch's field
 * (+0x12, at most 250), then the worm may come and take it (+0x14 − 1)
 * unless a free ornithopter of the sietch lifts it clear; gathering by hand
 * puts the spice in your stock (DS:0xA0) unless the worm comes first.
 */
function blowStep(mem: GameMemory, e: FindEncounter, t: SpiceBlowText, choice: FindChoice["id"], rng: { rand(): number }): string {
  const b = e.blow!;
  const c = blowChoices(mem, e).find((x) => x.id === choice);
  if (!c) return "";
  if (c.blocked) return fill(t.nothing, findVars(e));
  e.stage = "done";
  e.taken = true;
  const l = e.place;
  if (c.id === "gather") {
    if (rng.rand() % 100 < Math.round(b.worm / 2)) return t.fled;
    const before = mem.u16(0xa0);
    const got = addSpice(mem, b.spice);
    return fill(t.gathered, { kg: `${got.toLocaleString("en")} kg of spice`, kgBefore: kg(before), kgAfter: kg(mem.u16(0xa0)) });
  }
  const before = mem.u8(l!.ds + DENSITY);
  const after = Math.max(before, Math.min(DENSITY_MAX, before + b.density));
  mem.set8(l!.ds + DENSITY, after);
  const v = { ...findVars(e), place: l!.name, before, after };
  const done = fill(t.done, v);
  if (rng.rand() % 100 >= b.worm) return done;
  if (freeOrnis(mem, l!) > 0) return `${done} ${fill(t.lifted, v)}`;
  const h = mem.u8(l!.ds + 0x14);
  mem.set8(l!.ds + 0x14, h - 1);
  return `${done} ${fill(t.eaten, { ...v, hBefore: h, hAfter: h - 1 })}`;
}

/**
 * The Reverend Mothers' test: "test" puts the question (stage "asked"),
 * "decline" ends it, an answer changes Paul's power (DS:0x1176) by
 * `amount` either way, never below MIN_POWER (nor above 0xFFFF).
 */
function trialStep(mem: GameMemory, e: FindEncounter, r: MothersRules, choice: FindChoice["id"], rng: { rand(): number }, charisma: DeedRules = DEFAULT_DEEDS): string {
  const t = r.text;
  if (!e.trial) return t.nothing;
  if (e.stage === "met") {
    if (choice === "decline") {
      e.stage = "done";
      return t.refused;
    }
    e.stage = "asked";
    const asked = fill(t.asked, findVars(e));
    return e.trial.struck ? `${asked} Chani leans close and whispers: "Not ${e.trial.struck.toLowerCase()}."` : asked;
  }
  const n = /^answer(\d)$/.exec(choice);
  if (!n || +n[1] >= e.trial.answers.length) return "";
  e.stage = "done";
  e.taken = true;
  const right = +n[1] === e.trial.right;
  const [lo, hi] = r.amount;
  const d = lo + (rng.rand() % (hi - lo + 1));
  const before = mem.u16(0x1176);
  // Jessica speaks for him: a wrong answer costs half (rounded up)
  const loss = e.trial.softened ? Math.ceil(d / 2) : d;
  const after = right ? Math.min(0xffff, before + d) : Math.max(Math.min(before, MIN_POWER), before - loss);
  mem.set16(0x1176, after);
  const said = fill(right ? t.done : t.wrong, { ...findVars(e), before, after });
  if (right) return plus(said, doDeed(mem, charisma, "test"));
  return e.trial.softened ? `${said} Jessica speaks for him, and the old women soften: only half of it.` : said;
}

/** At a path's end (Q): its meeting, or null if it can't come now (tracks with nowhere left to lead). */
export function pathEncounter(
  mem: GameMemory,
  kind: EventKind,
  rules: EventRules,
  state: EventState,
  map?: WorldMap,
  rng: { rand(): number } = random,
  skip?: (l: LocationRec) => boolean,
  /** the sietch you walked out of */
  from?: LocationRec | null,
  /** a follow-up's data (FootMap.follow): what the trader got, where the survivors flee */
  follow?: string,
): Encounter | null {
  if ((QUEST_FINDS as string[]).includes(kind) || kind === "traderReturns") return findMeeting(mem, map, kind as QuestFindKind, rules, rng, from, follow);
  if (kind === "botanists") return null;
  if (kind === "strayFremen") return strayMeeting(mem, rules, state, rng);
  // a broken patrol's survivors: their tracks to their garrison, while it isn't on your map
  const fled = /^survivors:(\d+)$/.exec(follow ?? "");
  const home = fled ? locations(mem).find((l) => l.n === +fled[1]) : undefined;
  if (map && home && home.status & 0x80) {
    const { lon, lat } = position(mem);
    const t = { place: home, cells: cellsTo(mem, map, home, lon, lat), heading: headingTo(lon, lat, mem.u16(home.ds + 2), (mem.u16(home.ds + 4) << 16) >> 16) };
    return { ...tracksMeeting(mem, t, rules, state), survivors: true };
  }
  const target = map ? tracksTarget(mem, map, rules.tracks.range, skip) : null;
  return target ? tracksMeeting(mem, target, rules, state) : null;
}

/**
 * The tracks' place goes on your map, as loc_0425B writes it (story.ts
 * discover: +0x0A bit 0x80 off, +0x0B = 0, one more sietch found in DS:0x27),
 * for the Game tab to write into the running game. Not for the place that
 * moves the story on (storyPlace).
 */
export function revealPlace(mem: GameMemory, l: LocationRec): boolean {
  const di = l.ds;
  if (!(mem.u8(di + 0x0a) & 0x80) || storyPlace(mem, l)) return false;
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) & 0x7f);
  mem.set8(di + 0x0b, 0);
  if (mem.u8(di + 8) < 0x20) mem.set8(0x27, (mem.u8(0x27) + 1) & 0xff);
  return true;
}

/** The line after revealPlace. */
export const seenText = (e: TracksEncounter, rules: EventRules) => fill(rules.tracks.text.seen, { place: e.place.name, direction: compass(e.heading) });

/**
 * Two to four Fremen, the more the more will join: the chief's look (0x0E)
 * and the troop leader's (0x0F) in turn, so even two show both; some
 * mirrored, the far ones smaller.
 */
export function strayFigures(bonus: number): ViewFigure[] {
  const all: ViewFigure[] = [
    { look: 0x0e, x: 120, feet: 130, flags: 0x03 },
    { look: 0x0f, x: 216, feet: 128, flags: 0x14 },
    { look: 0x0e, x: 185, feet: 135, flags: 0x11 },
    { look: 0x0f, x: 150, feet: 140, flags: 0 },
  ];
  const n = bonus >= 60 ? 4 : bonus >= 40 ? 3 : 2;
  return all.slice(all.length - n);
}

/**
 * Where tracks can lead: the nearest place within `range` cells that isn't
 * on your map yet and whose chapter has come (+0x0B ≤ GameStage, as for
 * the places your companions spot from the air), but the one you left.
 */
export function tracksTarget(mem: GameMemory, map: WorldMap, range: number, skip?: (l: LocationRec) => boolean): { place: LocationRec; cells: number; heading: number | null } | null {
  const { lon, lat } = position(mem);
  const stage = mem.u8(0x2a);
  const left = mem.u16(0x1150);
  const here = (mem.u16(6) & 0xff) === 0x80 ? currentRecord(mem) : -1;
  let best: { place: LocationRec; cells: number; heading: number | null } | null = null;
  for (const l of locations(mem)) {
    if (!(l.status & 0x80) || mem.u8(l.ds + 0x0b) > stage || l.ds === here || l.ds === left || skip?.(l)) continue;
    const cells = cellsTo(mem, map, l, lon, lat);
    if (cells > range || (best && (cells > best.cells || (cells === best.cells && l.n > best.place.n)))) continue;
    best = { place: l, cells, heading: headingTo(lon, lat, mem.u16(l.ds + 2), (mem.u16(l.ds + 4) << 16) >> 16) };
  }
  return best;
}

export interface QuestMark {
  /** where it is: a place not found yet that tracks can lead to */
  place: LocationRec;
  cells: number;
  heading: number | null;
  /** you've seen tracks leading there: from where (DS:4 / DS:6) */
  tracks: { dx: number; bx: number } | null;
  /** close enough to sense it (`sense` cells) */
  sensed: boolean;
}

/**
 * For the desert mini-map (rebuilt game only): the places tracks lead to
 * that you've seen and that aren't found yet, and the ones you're close
 * enough to sense (within `sense` cells, chapter come, as tracksTarget).
 * Nothing while the tracks meeting is off.
 */
export function questMarks(mem: GameMemory, map: WorldMap, rules: EventRules, state: EventState): QuestMark[] {
  const r = rules.tracks;
  if (!r.on) return [];
  const { lon, lat } = position(mem);
  const stage = mem.u8(0x2a);
  state.seen = state.seen.filter((s) => {
    const l = locations(mem).find((x) => x.n === s.place);
    return !!l && !!(l.status & 0x80);
  });
  const out: QuestMark[] = [];
  for (const l of locations(mem)) {
    if (!(l.status & 0x80)) continue;
    const seen = state.seen.find((s) => s.place === l.n) ?? null;
    const cells = cellsTo(mem, map, l, lon, lat);
    // only with Paul's powers: he senses the place, as he reaches sietches with his mind
    const sensed = r.sense > 0 && telepathy(mem) && cells <= r.sense && mem.u8(l.ds + 0x0b) <= stage;
    if (!seen && !sensed) continue;
    out.push({
      place: l,
      cells,
      heading: headingTo(lon, lat, mem.u16(l.ds + 2), (mem.u16(l.ds + 4) << 16) >> 16),
      tracks: seen ? { dx: seen.dx, bx: seen.bx } : null,
      sensed,
    });
  }
  return out.sort((a, b) => a.cells - b.cells);
}

/** 👣 FOLLOW THE TRACKS: the hours pass and you walk into the place, which is on your map from then on. */
export function followTracks(ctx: Ctx, e: TracksEncounter, rules: EventRules, walk: DesertWalk): { text: string; notes: TravelNote[] } | null {
  if (e.stage !== "met") return null;
  e.stage = "done";
  const notes: TravelNote[] = [];
  passHours(ctx, e.hours, notes);
  enterPlace(ctx, e.place, notes);
  walk.steps = 0;
  return { text: fill(rules.tracks.text.followed, { hours: hoursText(e.hours), place: e.place.name }), notes };
}

/**
 * The nearest Fremen troop that can grow, at a sietch: the ones on your map
 * first, else the nearest of the others (then the place isn't named).
 */
export function nearestFremenTroop(mem: GameMemory, map: WorldMap): { troop: Troop; cells: number; named: boolean } | null {
  const { lon, lat } = position(mem);
  const found: { troop: Troop; cells: number; named: boolean }[] = [];
  for (const t of allTroops(mem)) {
    const l = t.location;
    if (!l || !isFremen(t) || t.population >= MAX_POPULATION || l.kind >= 0x20 || isPackPlace(l)) continue;
    found.push({ troop: t, cells: cellsTo(mem, map, l, lon, lat), named: !(l.status & 0x80) });
  }
  found.sort((a, b) => Number(b.named) - Number(a.named) || a.cells - b.cells || a.troop.id - b.troop.id);
  return found[0] ?? null;
}

/** 💧 GIVE THEM WATER: they thank you and offer to join the nearest troop. */
export function giveWater(mem: GameMemory, map: WorldMap, e: StrayEncounter, rules: EventRules): string {
  const t = rules.strayFremen.text;
  const pick = nearestFremenTroop(mem, map);
  e.troop = pick?.troop ?? null;
  e.named = pick?.named ?? false;
  e.stage = pick ? "offer" : "done";
  const said = pick ? fill(t.thanks, { place: e.named ? pick.troop.location!.name : "our sietch" }) : t.thanksAlone;
  return plus(said, doDeed(mem, rules.charisma, "water"));
}

/** Free ornithopters the sietch you left must have to send for the rest of the band: two, one once Paul rides the worms. */
export const strayOrnisNeeded = (mem: GameMemory) => (mem.u8(0x2a) >= WORM_STAGE ? 1 : 2);

/** SEND ORNITHOPTERS: can it be done now (the free ornithopters of the sietch you left), and what it brings. */
export function strayOrniChoice(mem: GameMemory, e: StrayEncounter): { id: "ornis"; action: string; blocked: string | null; info: string } {
  const need = strayOrnisNeeded(mem);
  const action = need === 1 ? "SEND AN ORNITHOPTER" : "SEND TWO ORNITHOPTERS";
  const l = leftPlace(mem);
  if (!l || !mem.has(l.ds + 0x1b)) return { id: "ornis", action, blocked: "no sietch to send them from", info: "" };
  const have = freeOrnis(mem, l);
  if (have < need)
    return {
      id: "ornis",
      action,
      blocked: `${have ? "only one free ornithopter" : "no free ornithopter"} at ${l.name}${need === 2 ? " (two are needed until Paul rides the worms)" : ""}`,
      info: "",
    };
  const all = Math.min(MAX_POPULATION, Math.round(e.bonus * 1.5));
  const who = need === 1 ? `an ornithopter of ${l.name} searches` : `two ornithopters of ${l.name} search`;
  return { id: "ornis", action, blocked: null, info: `water for them, and ${who} the dunes for the rest of the band: ${all - e.bonus} more Fremen (${e.bonus} → ${all}); ${need === 1 ? "it comes" : "they come"} back` };
}

/** SEND ORNITHOPTERS: half as many Fremen again are found, then water as GIVE THEM WATER (null: it can't be done now). */
export function sendOrnis(mem: GameMemory, map: WorldMap, e: StrayEncounter, rules: EventRules): string | null {
  const c = strayOrniChoice(mem, e);
  const l = leftPlace(mem);
  if (c.blocked || e.stage !== "met" || !l) return null;
  const before = e.bonus;
  e.bonus = Math.min(MAX_POPULATION, Math.round(e.bonus * 1.5));
  e.ornis = true;
  const found = fill(rules.strayFremen.text.ornis ?? STRAY_FREMEN_TEXT.ornis!, { place: l.name, n: e.bonus - before, all: e.bonus });
  return `${found} ${giveWater(mem, map, e, rules)}`;
}

/** ACCEPT: they join the troop. */
export function acceptJoin(mem: GameMemory, e: StrayEncounter, rules: EventRules): { text: string; before: number; after: number; added: number } | null {
  if (e.stage !== "offer" || !e.troop) return null;
  e.stage = "done";
  const r = addPopulation(mem, e.troop, e.bonus);
  refreshPopulations(mem);
  const place = e.named ? e.troop.location!.name : "a sietch you haven't found yet";
  return { ...r, text: fill(rules.strayFremen.text.joined, { n: r.added, place, before: r.before, after: r.after }) };
}

/** REFUSE: they go their way. */
export function refuseJoin(e: StrayEncounter, rules: EventRules): string {
  e.stage = "done";
  return rules.strayFremen.text.refused;
}

/** Walking on: without giving them water (charisma "passBy", with `mem`), or leaving the tracks. */
export function walkOn(e: Encounter, rules: EventRules, mem?: GameMemory): string {
  const passed = e.kind === "strayFremen" && e.stage === "met";
  e.stage = "done";
  const left = rules[e.kind].text.left;
  return passed && mem ? plus(left, doDeed(mem, rules.charisma, "passBy")) : left;
}

/**
 * DS:0xAA / DS:0xAC, the populations of your troops and the Harkonnen's, as
 * the game adds them up (refreshResultsPopulations in swift-dune: skip
 * occupation bit 0x20; flags bit 0x80 = Harkonnen; else yours when
 * occupation bit 0x80 is clear). Two of the three sample saves hold exactly
 * this; Stilgar.SAV is 201 short, a troop that joined since the game last
 * added them up.
 */
export function refreshPopulations(mem: GameMemory): { yours: number; harkonnen: number } {
  let yours = 0;
  let harkonnen = 0;
  for (let id = 1; id <= TROOP_COUNT; id++) {
    const ds = TROOP_BASE + TROOP_SIZE * (id - 1);
    if (!mem.has(ds, TROOP_SIZE) || mem.u8(ds) === 0) break;
    const occ = mem.u8(ds + 3);
    if (occ & 0x20) continue;
    const pop = mem.u8(ds + 0x1a);
    if (mem.u16(ds + 0x10) & 0x80) harkonnen += pop;
    else if (!(occ & 0x80)) yours += pop;
  }
  mem.set16(0xaa, yours & 0xffff);
  mem.set16(0xac, harkonnen & 0xffff);
  return { yours, harkonnen };
}

/** The camp's square near its sietch when the rules don't give one: 5 to 7 squares out (past where quest paths start), seeded by the place. */
export function campSquare(place: number): [number, number] {
  const r = seeded(Math.imul(place + 1, 0x7feb352d) ^ 0x1b873593);
  for (;;) {
    const x = Math.floor(r() * 15) - 7;
    const y = Math.floor(r() * 15) - 7;
    const d = Math.max(Math.abs(x), Math.abs(y));
    if (d >= 5 && d <= 7) return [x, y];
  }
}

/** The sietch a pack pins the botanists' camp by (by name or location number), null when there's none or it isn't a sietch of this game. */
export function campHome(mem: GameMemory, r: BotanistRules): LocationRec | null {
  if (r.place === "" || r.place === 0) return null;
  const want = typeof r.place === "number" ? r.place : r.place.toLowerCase();
  const l = locations(mem).find((x) => (typeof want === "number" ? x.n === want : x.name.toLowerCase() === want));
  return l && l.kind < 0x20 ? l : null;
}

/** A botanists' camp by a sietch (a pack's pinned one, or one found before camps came from quests): its square in the world's steps. */
function campAt(mem: GameMemory, home: LocationRec, r: BotanistRules, square: [number, number] | null): Spot {
  const [x, y] = square ?? campSquare(home.n);
  const lon0 = mem.u16(home.ds + 2);
  const lat0 = ((mem.u16(home.ds + 4) & 0xff) << 24) >> 24;
  return { key: `camp:${home.n}`, kind: "botanists", home: home.name, homeN: home.n, region: home.region, lon: (lon0 + x) & 0xffff, latF: lat0 * 256 + y, every: r.every };
}

/** Where a pack pins the botanists' camp (botanists.place), for the maps on foot; null when it pins none or they're off. */
export function campSpot(mem: GameMemory, r: BotanistRules): Spot | null {
  if (!r.on) return null;
  const home = campHome(mem, r);
  return home ? campAt(mem, home, r, r.square) : null;
}

/** A spot's days between uses (the botanists: botanists.every; the Reverend Mothers after the Water of Life: afterWater.every). */
export const spotEvery = (rules: EventRules, kind: SpotKind, mem?: GameMemory) =>
  kind === "botanists"
    ? rules.botanists.every
    : kind === "reverendMothers" && mem && drankWaterOfLife(mem) && rules.reverendMothers.afterWater.on
      ? rules.reverendMothers.afterWater.every
      : rules.spots[kind].every;

/**
 * The permanent spots of this game by `time` on the game's clock (default: now):
 * those found at quests' ends (the quest log's "spot|…" keys), a camp
 * found by a sietch before camps came from quests ("camp:<n>:found"), and
 * the camp a pack pins (found or not). Only the kinds that are on, at
 * sietches of this game.
 */
export function spotsNow(mem: GameMemory, rules: EventRules, done: QuestLog, time = gameTime(mem)): Spot[] {
  const out: Spot[] = [];
  const keys = new Set<string>();
  const add = (c: Spot) => {
    if (keys.has(c.key) || !rules[c.kind].on) return;
    keys.add(c.key);
    out.push(c);
  };
  const byN = new Map(locations(mem).map((l) => [l.n, l]));
  const pinned = campSpot(mem, rules.botanists);
  if (pinned) add(pinned);
  for (const key of done.keys()) {
    if (!done.hasBy(key, time)) continue;
    const p = parseSpotKey(key);
    if (p) {
      const home = byN.get(p.homeN);
      if (home) add({ key, kind: p.kind, home: home.name, homeN: home.n, region: p.region, lon: p.lon, latF: p.latF, every: spotEvery(rules, p.kind, mem) });
      continue;
    }
    const old = /^camp:(\d+):found$/.exec(key);
    const home = old ? byN.get(+old[1]) : undefined;
    if (home && home.kind < 0x20) add(campAt(mem, home, rules.botanists, null));
  }
  return out;
}

/** Can a quest of `kind` from a sietch of `region` still end in a new spot? (Always, for kinds that don't stay.) */
export function spotOpen(kind: string, spots: readonly Spot[], region: number, rules: EventRules): boolean {
  if (!isSpotKind(kind)) return true;
  const mine = spots.filter((c) => c.kind === kind);
  if (mine.length >= rules.spots[kind].max) return false;
  return !SPOT_PER_REGION.includes(kind) || !mine.some((c) => c.region === region);
}

/**
 * At a spot's square (FootMap.atSpot), or `first` at the quest's end that
 * made it: its meeting, or `busy` (the line saying when it's ready again)
 * when it was used lately. The botanists trade (campEncounter), the
 * Reverend Mothers test Paul, the cistern gives water again, and a spice
 * blow's field takes a harvester of its home sietch (the first time: the
 * blow itself). The meeting carries the spot, for FootMaps.spotUsed.
 */
export function spotMeeting(
  mem: GameMemory,
  map: WorldMap | undefined,
  rules: EventRules,
  fm: FootMap,
  c: SpotMark,
  rng: { rand(): number } = random,
  first = false,
): { e: FindEncounter | null; busy: string | null } {
  if (!rules[c.kind].on) return { e: null, busy: null };
  if (!c.state.ready) return { e: null, busy: spotBusyText(fm, c, rules) };
  const tag = (e: FindEncounter | null): FindEncounter | null => (e ? Object.assign(e, { spot: { key: c.key, kind: c.kind }, again: !first }) : null);
  if (c.kind === "botanists") return { e: tag(campEncounter(mem, map, rules, fm, c)), busy: null };
  const home = locations(mem).find((l) => l.n === c.homeN) ?? null;
  if (c.kind === "spiceBlow" && !first) {
    const r = seeded(Math.imul(c.homeN + 1, 0x2545f491) ^ Math.imul(c.state.trades + 1, 0x9e3779b9) ^ c.lon);
    const [lo, hi] = RENEW_LEVELS;
    const levels = lo + Math.floor(r() * (hi - lo + 1));
    const e: FindEncounter = { kind: "spiceBlow", stage: "met", amount: levels * DENSITY_LEVEL, place: home, figures: [], renew: { levels } };
    return { e: tag(e), busy: null };
  }
  // the Reverend Mothers, the cistern, the blow found: their meetings, from the sietch you left
  const e = findMeeting(mem, map, c.kind, rules, rng, fm.place);
  // the blow's field and the Mothers' service belong to the sietch the spot was found from
  if (e && (c.kind === "spiceBlow" || (c.kind === "reverendMothers" && e.council))) e.place = home ?? e.place;
  return { e: tag(e), busy: e ? null : spotIdleText(c) };
}

/** A spot that's ready but has nothing to give now (the Reverend Mothers out of questions). */
export function spotIdleText(c: SpotMark): string {
  const n = SPOT_NAMES[c.kind].name;
  return `${n[0].toUpperCase()}${n.slice(1)}: nothing comes of it now.`;
}

/** A spot's line when it was used lately (the botanists: busy in their beds). */
export function spotBusyText(fm: FootMap, c: SpotMark, rules: EventRules): string {
  const t = rules[c.kind].text.busy ?? FIND_TEXT[c.kind].busy ?? "";
  return fill(t, { days: inDays((c.state.next ?? fm.day + 1) - fm.day), place: c.home });
}

/**
 * At a quest's end (Q, footStepTo): its meeting. A meeting that stays (a
 * spot kind) makes Q a permanent spot first, if this game has room for
 * one more of its kind (and, for spice blows and cisterns, none yet in the
 * region of the sietch you left): its meeting then comes from the spot.
 */
export function questMeeting(
  maps: FootMaps<EventKind>,
  fm: FootMap<EventKind>,
  mem: GameMemory,
  rules: EventRules,
  state: EventState,
  map?: WorldMap,
  rng: { rand(): number } = random,
  skip?: (l: LocationRec) => boolean,
): Encounter | null {
  const kind = fm.path?.kind;
  if (!kind) return null;
  if (isSpotKind(kind) && !fm.follow && spotOpen(kind, spotsNow(mem, rules, maps.done), fm.place.region, rules)) {
    const c = maps.spotFound(fm, kind, spotEvery(rules, kind, mem));
    if (c) return spotMeeting(mem, map, rules, fm, c, rng, true).e;
  }
  return pathEncounter(mem, kind, rules, state, map, rng, skip, fm.place, fm.follow?.data);
}

/** At the camp: the botanists' meeting, or null when they traded lately (spotBusyText says when) or they're off. */
export function campEncounter(mem: GameMemory, map: WorldMap | undefined, rules: EventRules, fm: FootMap, spot?: SpotMark | null): FindEncounter | null {
  const c = spot ?? fm.atSpot ?? fm.spots.find((x) => x.kind === "botanists") ?? null;
  const r = rules.botanists;
  if (!c || c.kind !== "botanists" || !r.on || !c.state.ready) return null;
  const stage = c.state.stage;
  const rnd = seeded(Math.imul(c.homeN + 1, 0x632be5ab) ^ Math.imul(c.state.trades + 1, 0x85ebca77) ^ (c.key.startsWith("spot|") ? c.lon * 31 + c.latF : 0));
  const grow = 1 + 0.25 * (stage - 1);
  const pick = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
  const water = Math.min(WATER_MAX, Math.round(pick(r.amount[0], r.amount[1]) * grow));
  const spice = Math.max(10, Math.round((pick(r.spice[0], r.spice[1]) * grow) / 10) * 10);
  const harvester = stage >= 2 && rnd() * 100 < r.harvester;
  const w = map ? nearestWindtrap(mem, map, (l) => mem.u8(l.ds + WATER) >= water) ?? nearestWindtrap(mem, map) : null;
  return {
    kind: "botanists",
    stage: "met",
    amount: water,
    place: w?.place ?? null,
    figures: botanistFigures(),
    camp: { key: c.key, stage, gift: harvester ? "harvester" : "spice", spice },
    spot: { key: c.key, kind: "botanists" },
  };
}

/** "tomorrow", "in 3 days" */
export const inDays = (n: number) => (n <= 1 ? "tomorrow" : `in ${n} days`);

/** The botanists' line when they've traded lately. */
export function campBusyText(fm: FootMap, rules: EventRules): string {
  const c = fm.atSpot?.kind === "botanists" ? fm.atSpot : fm.spots.find((x) => x.kind === "botanists");
  const t = rules.botanists.text.busy ?? FIND_TEXT.botanists.busy!;
  return fill(t, { days: inDays((c?.state.next ?? fm.day + 1) - fm.day) });
}

/** Your map on foot now: the path laid for the meetings that can come now, the permanent spots near, and a village's square (footMap.ts FootMaps.at). */
export function footMapNow(maps: FootMaps<EventKind>, mem: GameMemory, rules: EventRules, map?: WorldMap, skip?: (l: LocationRec) => boolean): FootMap<EventKind> | null {
  const follows = (["traderReturns", "tracks"] as EventKind[]).filter((k) => rules[k].on);
  const from = onFoot(mem) ? leftPlace(mem) : null;
  const spots = from ? spotsNow(mem, rules, maps.done) : [];
  // a meeting that stays comes no more once this game has its share of them (or one in this region)
  const kinds = pathKinds(mem, rules, map, skip).filter((k) => !from || spotOpen(k, spots, from.region, rules));
  const fm = maps.at(mem, kinds, rules.quests, map, spots, follows);
  if (fm) fm.village = fm.waiting ? null : villageNow(fm.place, fm.day, gameTime(mem), maps.done, rules);
  return fm;
}

/** A krys knife's price when the village has no smuggler selling them (kg): his usual 20 units. */
export const KRYS_KG = 200;

/**
 * At a village's square (FootMap.atVillage): the meeting up there today
 * (the sick child first, then market day), or `busy`: a quiet day, and
 * when the next one comes. The meeting carries the village and its key,
 * for villageUsed.
 */
export function villageMeeting(
  mem: GameMemory,
  map: WorldMap | undefined,
  rules: EventRules,
  maps: FootMaps<EventKind>,
  fm: FootMap,
  rng: { rand(): number } = random,
): { e: FindEncounter | null; busy: string | null } {
  const v = fm.village;
  if (!v || fm.waiting) return { e: null, busy: null };
  const name = fm.place.name;
  if (!v.kind || !v.key || !isVillageKind(v.kind) || !rules[v.kind].on) {
    const next = v.next ? ` ${v.next.name[0].toUpperCase()}${v.next.name.slice(1)} comes ${inDays(v.next.days)}.` : "";
    return { e: null, busy: `${fill(rules.market.text.quiet, { village: name })}${next}` };
  }
  const village = { n: fm.place.n, name, view: v.view, key: v.key };
  const h = helpers(mem, rules);
  const pick = ([lo, hi]: [number, number]) => lo + (rng.rand() % (hi - lo + 1));
  if (v.kind === "sickChild") {
    const nurse = h.get(JESSICA) ?? h.get(CHANI);
    const n = nurse ? Math.max(1, Math.round(pick(rules.sickChild.amount) / 2)) : pick(rules.sickChild.amount);
    const w = map ? (nearestWindtrap(mem, map, (l) => mem.u8(l.ds + WATER) >= n) ?? nearestWindtrap(mem, map)) : null;
    const quest = questsUp(mem, rules.quests, maps.done, map)[0]?.place.name ?? null;
    const e: FindEncounter = { kind: "sickChild", stage: "met", amount: n, place: w?.place ?? null, figures: childFigures(), village, rumour: quest, view: villageViewFile(v.view) };
    if (nurse) e.aid = [`${nurse} kneels by the child: she knows this fever and how to cool it. Half the water will do.`];
    return { e, busy: null };
  }
  const r = rules.market;
  const duncan = h.get(DUNCAN);
  const rate = duncan ? 0.8 : 1;
  const tens = (n: number) => Math.max(10, Math.round(n / 10) * 10);
  const sm = smugglers(mem).find((x) => x.region === fm.place.region);
  const base = sm?.prices[2] ? sm.prices[2] * 10 : KRYS_KG;
  const w = map ? nearestWindtrap(mem, map, hasRoom(mem)) : null;
  const k = map ? nearestSietch(mem, map, (l) => mem.has(l.ds + 0x1b) && mem.u8(l.ds + 0x16) < 255) : null;
  const e: FindEncounter = {
    kind: "market",
    stage: "met",
    amount: pick(r.amount),
    place: w?.place ?? null,
    figures: marketFigures(),
    village,
    market: { krys: tens(((base * r.krys) / 100) * rate), krysTo: k?.place ?? null, waterPrice: r.waterPrice ? tens(r.waterPrice * rate) : 0 },
    view: villageViewFile(v.view),
  };
  if (duncan) e.aid = [`${duncan} knows the traders of the pans: he gets a fifth off every price.`];
  return { e, busy: null };
}

/** A village meeting done (something changed hands): it's done for its time, and the square shows what's next. */
export function villageUsed(maps: FootMaps<EventKind>, fm: FootMap, mem: GameMemory, rules: EventRules, key: string): void {
  maps.done.addAt(key, gameTime(mem));
  fm.village = fm.waiting ? null : villageNow(fm.place, fm.day, gameTime(mem), maps.done, rules);
}

const kgText = (n: number) => `${n.toLocaleString("en")} kg of spice`;

/** Market day's two deals: a krys knife for the nearest sietch, or water for the nearest wind-trap with room. */
function marketChoices(mem: GameMemory, e: FindEncounter): FindChoice[] {
  const m = e.market!;
  const stock = mem.u16(0xa0) * 10;
  const short = (price: number) => `it costs ${kgText(price)}, you have ${stock.toLocaleString("en")} kg`;
  const k = m.krysTo;
  const krys: FindChoice = !k
    ? { id: "buyKrys", action: "BUY A KRYS KNIFE", blocked: "no sietch on your map to send it to", info: "" }
    : stock < m.krys
      ? { id: "buyKrys", action: "BUY A KRYS KNIFE", blocked: short(m.krys), info: "" }
      : { id: "buyKrys", action: "BUY A KRYS KNIFE", blocked: null, info: `${kgText(m.krys)} from your stock (${stock.toLocaleString("en")} kg); for ${k.name} (${mem.u8(k.ds + 0x16)} krys knives there)` };
  const l = e.place;
  const water: FindChoice = !l
    ? { id: "buyWater", action: "BUY WATER", blocked: "no wind-trap of yours has room for it", info: "" }
    : stock < m.waterPrice
      ? { id: "buyWater", action: "BUY WATER", blocked: short(m.waterPrice), info: "" }
      : {
          id: "buyWater",
          action: "BUY WATER",
          blocked: null,
          info: `${e.amount} measures for ${m.waterPrice ? kgText(m.waterPrice) : "nothing"}, to the wind-trap at ${l.name} (${mem.u8(l.ds + WATER)} there)`,
        };
  return [krys, water];
}

/** One deal on market day: the spice from your stock (DS:0xA0), the knife to its sietch (+0x16) or the water to its wind-trap (+0x1B). */
function marketStep(mem: GameMemory, e: FindEncounter, t: MarketText, choice: FindChoice["id"]): string {
  const c = marketChoices(mem, e).find((x) => x.id === choice);
  if (!c) return "";
  if (c.blocked) return `${c.action}: ${c.blocked}.`;
  const m = e.market!;
  const v = findVars(e);
  const before = mem.u16(0xa0) * 10;
  const pay = (price: number) => mem.set16(0xa0, Math.max(0, mem.u16(0xa0) - Math.round(price / 10)));
  e.stage = "done";
  e.taken = true;
  if (c.id === "buyKrys") {
    const l = m.krysTo!;
    pay(m.krys);
    const kb = mem.u8(l.ds + 0x16);
    mem.set8(l.ds + 0x16, Math.min(255, kb + 1));
    return fill(t.krys, { ...v, price: kgText(m.krys), before: before.toLocaleString("en"), after: (mem.u16(0xa0) * 10).toLocaleString("en"), place: l.name, kBefore: kb, kAfter: mem.u8(l.ds + 0x16) });
  }
  const l = e.place!;
  pay(m.waterPrice);
  const wb = mem.u8(l.ds + WATER);
  const wa = Math.min(WATER_MAX, wb + e.amount);
  mem.set8(l.ds + WATER, wa);
  return fill(t.water, {
    ...v,
    water: wa - wb,
    price: m.waterPrice ? kgText(m.waterPrice) : "nothing",
    before: before.toLocaleString("en"),
    after: (mem.u16(0xa0) * 10).toLocaleString("en"),
    place: l.name,
    wBefore: wb,
    wAfter: wa,
  });
}

/** The sick child: water from the nearest wind-trap that has it. */
function childChoices(mem: GameMemory, e: FindEncounter): FindChoice[] {
  const l = e.place;
  const action = FIND_INFO.sickChild.action;
  if (!l) return [{ id: "take", action, blocked: "you have no wind-trap to draw water from", info: "" }];
  const have = mem.u8(l.ds + WATER);
  if (have < e.amount) return [{ id: "take", action, blocked: `no wind-trap of yours has ${e.amount} measures to spare (${l.name}: ${have})`, info: "" }];
  return [{ id: "take", action, blocked: null, info: `${e.amount} measures from the wind-trap at ${l.name} (${have} there); the Fremen will hear of it` }];
}

/** The water given (+0x1B − n), the deed "child", and the mother's word of a sietch where a quest waits. */
function childStep(mem: GameMemory, e: FindEncounter, rules: EventRules): string {
  const t = rules.sickChild.text;
  const c = childChoices(mem, e)[0];
  if (c.blocked) return fill(t.nothing, findVars(e));
  const l = e.place!;
  const before = mem.u8(l.ds + WATER);
  const after = before - e.amount;
  mem.set8(l.ds + WATER, after);
  e.stage = "done";
  e.taken = true;
  const said = fill(t.done, { ...findVars(e), n: e.amount, before, after, place: l.name });
  const word = e.rumour && t.rumour ? ` ${fill(t.rumour, { quest: e.rumour })}` : "";
  return plus(`${said}${word}`, doDeed(mem, rules.charisma, "child"));
}
