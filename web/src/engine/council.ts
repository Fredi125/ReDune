/**
 * The Reverend Mothers after the Water of Life (not in the original: rules
 * in WORLD/EVENTS.JSON, `reverendMothers.afterWater`). Paul has passed the
 * only test that matters, so their cave stops testing him and serves him,
 * every `every` days (2 by default; the test came every 5):
 *
 * - RAISE A TROOP, once the sietch the cave belongs to (the spot's home)
 *   has a wind-trap (+0x0A bit 0x20): its water feeds more mouths. Fremen of
 *   the deep desert come to that sietch as a new troop, made the way the
 *   game makes a troop that changes sides (loc_075EA: motivation 20–35,
 *   spice and army skill 10–41, no equipment; `men` its people, the game's
 *   own 100–227 by default) and hired through the game's own routine
 *   (troopWork.ts recruitTroop = loc_066CE: one more troop in DS:0x28,
 *   charisma + 1, waiting for orders). The record is a spare one: a troop
 *   gone (+4 = 0xFBC: merged into another, a Harkonnen troop removed when
 *   its fortress became a sietch) or one lost in battle (+3 bit 0x20, the
 *   game itself pushes those out when a ninth troop settles, loc_085CC),
 *   one at the sietch first. A sietch holds eight Fremen troops; with no
 *   room or no spare record, the Mothers call the nearest troop on your
 *   map that doesn't work for you yet, where it is; with none either, the
 *   Fremen who come join the smallest of your troops at the sietch (the
 *   table has 67 troops and a new game uses them all). Stilgar with you:
 *   a quarter more men (encounters.ts passes who's with you).
 * - TRAIN THE FREMEN at that sietch: the Sayyadinas teach your troops there
 *   the weirding way, army skill + `train` each (skillUp, at most 0x5F).
 *   (Jessica never leaves the palace, so she adds nothing here.)
 *
 *
 * and three rites, each on its own clock:
 *
 * - SWEAR IN FEDAYKIN: a troop there the Sayyadinas have trained becomes
 *   Muad'Dib's death commandos: army skill and motivation to the top. The
 *   oath is drunk in water from the sietch (`water`), and only `max` troops
 *   a game can take it.
 * - SHARE THE TAU: the Mothers change the spice essence and the tribe
 *   shares it: motivation + `motivation` for each of your troops at the
 *   closest sietch or fortress of yours where it isn't full, for spice from
 *   your stock (`spice`: more with more troops).
 * - LOOK INTO A FORTRESS: Paul sees the closest Harkonnen fortress on your
 *   map that you don't know yet as if your spies had worked there for days:
 *   its men, equipment and stock (mapInfo.ts: the info layer shows them
 *   from now on), and the troops the game hides there (+0x10 bit 0x10,
 *   which its own espionage clears: loc_072B0).
 *
 * After the Water of Life Paul's mind reaches all of Dune (Jessica's line
 * sets DS:0x1176 to 0xFFE2, @0xA186), so these take the closest place
 * instead of asking what he reaches.
 *
 * One a visit; then the cave is empty until `every` days later. What was
 * trained, sworn and seen, and when, is kept in the quest log (footMap.ts
 * QuestLog, by the game's hour): "mothers|trained|<troop>",
 * "mothers|fedaykin|<troop>", "mothers|tau|<n>", "mothers|sight|<n>".
 */
import { dayOfTime, type QuestLog } from "./footMap";
import { harkonnenHeld, intelOf, learnIntel, PLACE_EQUIPMENT } from "./mapInfo";
import type { GameMemory } from "./memory";
import { random } from "./random";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { isPackPlace, type WorldMap } from "./travel";
import { GONE, joinPlace, leavePlace, motivationUp, PROSPECTORS_DS, recruitTroop, skillUp } from "./troopWork";
import { locations, type LocationRec } from "./world";

export interface AfterWaterRules {
  /** off: the test goes on after the Water of Life */
  on: boolean;
  /** days the cave stays empty after a visit */
  every: number;
  /** the new troop's people, from..to (at most 255) */
  men: [number, number];
  /** army skill the training adds to each of your troops at the sietch, from..to */
  train: [number, number];
  /** SWEAR IN FEDAYKIN: how many troops a game, and the water the oath takes from the sietch */
  fedaykin: { on: boolean; max: number; water: number };
  /** SHARE THE TAU: days between two, kg of spice (from: few troops, to: eight), motivation each troop gains */
  tau: { on: boolean; every: number; spice: [number, number]; motivation: [number, number] };
  /** LOOK INTO A FORTRESS: days between two */
  sight: { on: boolean; every: number };
}
export const DEFAULT_AFTER_WATER: AfterWaterRules = {
  on: true,
  every: 2,
  men: [100, 227],
  train: [4, 10],
  fedaykin: { on: true, max: 3, water: 40 },
  tau: { on: true, every: 5, spice: [300, 600], motivation: [20, 40] },
  sight: { on: true, every: 4 },
};
export const copyAfterWater = (r: AfterWaterRules): AfterWaterRules => ({
  ...r,
  men: [...r.men],
  train: [...r.train],
  fedaykin: { ...r.fedaykin },
  tau: { ...r.tau, spice: [...r.tau.spice], motivation: [...r.tau.motivation] },
  sight: { ...r.sight },
});

/** Fremen troops a sietch holds (settle's loc_085CC: a ninth pushes a lost one out). */
export const SIETCH_TROOPS = 8;
/** Army skill's top (skillUp). */
export const ARMY_MAX = 0x5f;
/** Motivation's top (motivationUp). */
export const MOTIVATION_MAX = 0x64;
/** A place's water (+0x1B). */
const WATER = 0x1b;

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const pick = ([lo, hi]: [number, number], rng: { rand(): number }) => lo + (rng.rand() % (hi - lo + 1));
const troopDs = (id: number) => TROOP_BASE + TROOP_SIZE * (id - 1);
const valid = (mem: GameMemory, id: number) => mem.has(troopDs(id), TROOP_SIZE) && mem.u8(troopDs(id)) === id;
const harkonnen = (mem: GameMemory, t: number) => (mem.u8(t + 0x10) & 0x80) !== 0;

/** The troops in a place's list (+9, then each one's +1), as records. */
function listAt(mem: GameMemory, l: LocationRec): number[] {
  const out: number[] = [];
  let id = mem.has(l.ds, 10) ? mem.u8(l.ds + 9) : 0;
  for (let guard = 0; id && guard < TROOP_COUNT && valid(mem, id); guard++) {
    out.push(troopDs(id));
    id = mem.u8(troopDs(id) + 1);
  }
  return out;
}

/** Your troops at the place that can learn (counted, not on the move, someone in them). */
export function trainable(mem: GameMemory, l: LocationRec | null): number[] {
  if (!l) return [];
  return listAt(mem, l).filter((t) => !harkonnen(mem, t) && !(mem.u8(t + 3) & 0xe0) && mem.u8(t + 0x1a) > 0);
}

/**
 * How far a place is from another, in map rows: the longitude gap in cells
 * of the row between them (398 round the equator, fewer towards the poles)
 * and the rows.
 */
function apart(mem: GameMemory, a: LocationRec, b: LocationRec): number {
  const la = s16(mem.u16(a.ds + 4));
  const lb = s16(mem.u16(b.ds + 4));
  const cells = 398 * Math.cos(((la + lb) / 2 / 99) * (Math.PI / 2));
  return Math.hypot((s16(mem.u16(a.ds + 2) - mem.u16(b.ds + 2)) / 0x10000) * cells, la - lb);
}

/** The places on your map (not a pack's) that `ok`, the closest to `home` first (home itself at the head). */
function closest(mem: GameMemory, home: LocationRec, ok: (l: LocationRec) => boolean): LocationRec[] {
  return locations(mem)
    .filter((l) => !(l.status & 0x80) && !isPackPlace(l) && ok(l))
    .map((l) => ({ l, d: apart(mem, home, l) }))
    .sort((a, b) => a.d - b.d || a.l.n - b.l.n)
    .map((x) => x.l);
}

/** The sietch the cave belongs to, if it's still a Fremen sietch (a fortress the Harkonnens took back isn't). */
const sietchOf = (l: LocationRec | null) => (l && l.kind < 0x20 ? l : null);

/**
 * new: a gone record made a troop at the sietch · lost: a lost troop's record ·
 * called: the nearest troop on your map not working for you yet, hired where
 * it is · reinforce: no troop to be had, the Fremen who come join your troop
 * at the sietch (`men` capped by the 255 a troop holds).
 */
export interface RaisePlan {
  how: "new" | "lost" | "called" | "reinforce";
  t: number;
  at: LocationRec;
  men: [number, number];
}

/**
 * What RAISE A TROOP would do at the cave of `home`, or why it can't: a
 * spare record made a troop there ("new": gone, "lost": a lost troop's),
 * else the nearest troop on your map that doesn't work for you yet
 * ("called", where it is), else more men for your troop there ("reinforce").
 */
export function raisePlan(mem: GameMemory, home: LocationRec | null, r: AfterWaterRules, stilgar = false): { plan: RaisePlan | null; blocked: string | null } {
  const at = sietchOf(home);
  if (!home) return { plan: null, blocked: "no sietch near the cave to raise them at" };
  if (!at) return { plan: null, blocked: `${home.name} isn't a Fremen sietch now` };
  if (!(mem.u8(at.ds + 0x0a) & 0x20)) return { plan: null, blocked: `no wind-trap at ${at.name} yet: there's no water there for more mouths` };
  const men: [number, number] = stilgar ? [Math.min(255, Math.round(r.men[0] * 1.25)), Math.min(255, Math.round(r.men[1] * 1.25))] : [r.men[0], r.men[1]];
  const here = listAt(mem, at);
  const fremenHere = here.filter((t) => !harkonnen(mem, t)).length;
  const lostHere = here.find((t) => !harkonnen(mem, t) && mem.u8(t + 3) & 0x20 && !(mem.u8(t + 3) & 0x40) && t !== PROSPECTORS_DS);
  if (lostHere) return { plan: { how: "lost", t: lostHere, at, men }, blocked: null };
  if (fremenHere < SIETCH_TROOPS) {
    let gone: number | null = null;
    let lost: number | null = null;
    for (let id = 1; id <= TROOP_COUNT; id++) {
      if (!valid(mem, id)) continue;
      const t = troopDs(id);
      if (t === PROSPECTORS_DS) continue;
      if (mem.u16(t + 4) === GONE) gone ??= t;
      else if (!harkonnen(mem, t) && mem.u8(t + 3) & 0x20 && !(mem.u8(t + 3) & 0x40)) lost ??= t;
    }
    const t = gone ?? lost;
    if (t !== null) return { plan: { how: gone !== null ? "new" : "lost", t, at, men }, blocked: null };
  }
  // no spare record (or no room): the nearest troop on your map not working for you yet
  let best: { t: number; l: LocationRec; d: number } | null = null;
  let unfound = 0;
  for (const l of locations(mem)) {
    if (l.kind >= 0x28) continue;
    for (const t of listAt(mem, l)) {
      if (t === PROSPECTORS_DS || harkonnen(mem, t) || (mem.u8(t + 3) & 0xe0) !== 0x80) continue;
      if (l.status & 0x80) {
        unfound++;
        continue;
      }
      const d = apart(mem, at, l);
      if (!best || d < best.d) best = { t, l, d };
    }
  }
  if (best) return { plan: { how: "called", t: best.t, at: best.l, men: [mem.u8(best.t + 0x1a), mem.u8(best.t + 0x1a)] }, blocked: null };
  // no troop to be had: the Fremen who come join the smallest of your troops there
  const mine = trainable(mem, at).sort((a, b) => mem.u8(a + 0x1a) - mem.u8(b + 0x1a))[0];
  const room = mine === undefined ? 0 : 255 - mem.u8(mine + 0x1a);
  if (mine !== undefined && room > 0) return { plan: { how: "reinforce", t: mine, at, men: [Math.min(men[0], room), Math.min(men[1], room)] }, blocked: null };
  return {
    plan: null,
    blocked:
      (fremenHere >= SIETCH_TROOPS ? `${at.name} holds ${SIETCH_TROOPS} troops already` : "no troop is free to raise (one lost in battle, merged into another or taken from the Harkonnens frees one)") +
      (unfound ? `, and the ${unfound === 1 ? "troop" : `${unfound} troops`} not working for you yet ${unfound === 1 ? "is in a sietch" : "are in sietches"} you haven't found` : ", and every troop on your map works for you") +
      (mine !== undefined ? `; your troop at ${at.name} is full` : `; no troop of yours at ${at.name} for them to join`),
  };
}

/**
 * Raise the troop (raisePlan's): a spare record becomes a new Fremen troop
 * at the sietch, waiting to be hired (+3 = 0x80), then hired; a called one
 * is hired where it is. Returns its id and people, and whether the story's
 * count of troops (DS:0x28 at DS:0x1178) is reached.
 */
export function raiseTroop(mem: GameMemory, map: WorldMap | null, plan: RaisePlan, rng: { rand(): number } = random): { id: number; men: number; before: number; story: boolean } {
  const t = plan.t;
  const before = mem.u8(t + 0x1a);
  if (plan.how === "reinforce") {
    mem.set8(t + 0x1a, Math.min(255, before + Math.max(1, pick(plan.men, rng))));
    return { id: mem.u8(t), men: mem.u8(t + 0x1a), before, story: false };
  }
  if (plan.how !== "called") {
    const di = plan.at.ds;
    const moves = mem.u16(t + 4) !== di;
    if (moves && mem.u16(t + 4) !== GONE) leavePlace(mem, t);
    // a Fremen troop from here on (a removed Harkonnen troop's record keeps its +0x10 bit 0x80: joinPlace seats by it)
    mem.set16(t + 0x10, 0);
    mem.set16(t + 0x12, 0);
    mem.set8(t + 3, 0x80);
    if (moves) {
      mem.set16(t + 4, di);
      mem.set8(t + 1, 0);
      joinPlace(mem, t);
    }
    mem.set16(t + 6, mem.u16(di + 2));
    mem.set16(t + 8, mem.u16(di + 4));
    // loc_075EA's troop changing sides: motivation 0x14 + 0..15, spice / army skill 0x0A + 0..31
    mem.set8(t + 0x15, 0x14 + (rng.rand() & 0x0f));
    mem.set8(t + 0x16, 0x0a + (rng.rand() & 0x1f));
    mem.set8(t + 0x17, 0x0a + (rng.rand() & 0x1f));
    mem.set8(t + 0x18, 0x0a + (rng.rand() & 0x1f));
    mem.set8(t + 0x19, 0);
    mem.set8(t + 0x1a, Math.max(1, Math.min(255, pick(plan.men, rng))));
  }
  const r = recruitTroop(mem, map, t);
  return { id: mem.u8(t), men: mem.u8(t + 0x1a), before, story: r.story };
}

/** Train your troops at the sietch: army skill + n each. */
export function trainTroops(mem: GameMemory, at: LocationRec | null, r: AfterWaterRules, rng: { rand(): number } = random): { id: number; before: number; after: number }[] {
  const n = pick(r.train, rng);
  return trainable(mem, at).map((t) => {
    const before = mem.u8(t + 0x17);
    skillUp(mem, t, 1, n);
    return { id: mem.u8(t), before, after: mem.u8(t + 0x17) };
  });
}

// ---------------------------------------------------------------------------
// The rites: what the quest log remembers of them.

/** What the Mothers have done for Paul, from the quest log, and the days left to wait. */
export interface CouncilPast {
  /** the troops (ids) the Sayyadinas have trained */
  trained: number[];
  /** the troops sworn in as Fedaykin */
  sworn: number[];
  /** days until the tau / the sight can be asked for again (0: now) */
  wait: { tau: number; sight: number };
  /** the Harkonnens' places (numbers) you know everything of already */
  known: number[];
}
export const NO_PAST: CouncilPast = { trained: [], sworn: [], wait: { tau: 0, sight: 0 }, known: [] };

/** What a visit did, for the quest log (councilUsed). */
export interface CouncilDone {
  trained?: number[];
  sworn?: number;
  tau?: boolean;
  /** the fortress Paul looked into (its number) */
  sight?: number;
}

const troopKey = (what: "trained" | "fedaykin", id: number) => `mothers|${what}|${id}`;
const riteKey = (what: "tau" | "sight", k: number) => `mothers|${what}|${k}`;
type Log = Pick<QuestLog, "hasBy" | "dayOf" | "addAt">;

/** How many times a rite was held by `time`. */
function held(log: Log, what: "tau" | "sight", time: number): number {
  let k = 0;
  while (k < 999 && log.hasBy(riteKey(what, k + 1), time)) k++;
  return k;
}

/** What the log holds of the Mothers' rites by now. */
export function councilPast(mem: GameMemory, log: Log, r: AfterWaterRules): CouncilPast {
  const now = mem.u16(2);
  const day = dayOfTime(now);
  const ids = (what: "trained" | "fedaykin") => {
    const out: number[] = [];
    for (let id = 1; id <= TROOP_COUNT; id++) if (log.hasBy(troopKey(what, id), now)) out.push(id);
    return out;
  };
  const wait = (what: "tau" | "sight", every: number) => {
    const k = held(log, what, now);
    const last = k ? log.dayOf(riteKey(what, k)) : undefined;
    return last === undefined ? 0 : Math.max(0, last + every - day);
  };
  return {
    trained: ids("trained"),
    sworn: ids("fedaykin"),
    wait: { tau: wait("tau", r.tau.every), sight: wait("sight", r.sight.every) },
    known: locations(mem)
      .filter((l) => harkonnenHeld(mem, l) && (intelOf(mem, l, log) ?? 0) >= 3)
      .map((l) => l.n),
  };
}

/** Keep what a visit did in the log, at the game's hour now. */
export function councilUsed(mem: GameMemory, log: Log, d: CouncilDone): void {
  const now = mem.u16(2);
  for (const id of d.trained ?? []) log.addAt(troopKey("trained", id), now);
  if (d.sworn) log.addAt(troopKey("fedaykin", d.sworn), now);
  if (d.tau) log.addAt(riteKey("tau", held(log, "tau", now) + 1), now);
  if (d.sight !== undefined) {
    log.addAt(riteKey("sight", held(log, "sight", now) + 1), now);
    learnIntel(log, d.sight, now);
  }
}

const again = (days: number) => `again ${days <= 1 ? "tomorrow" : `in ${days} days`}`;

// ---------------------------------------------------------------------------
// SWEAR IN FEDAYKIN

export interface FedaykinPlan {
  at: LocationRec;
  t: number;
  id: number;
  men: number;
  army: number;
  motivation: number;
  water: number;
}

/** The troop that would take the oath (the best fighters the Sayyadinas trained at the sietch), or why none can. */
export function fedaykinPlan(mem: GameMemory, home: LocationRec | null, r: AfterWaterRules, past: CouncilPast): { plan: FedaykinPlan | null; blocked: string | null } {
  const no = (blocked: string) => ({ plan: null, blocked });
  if (past.sworn.length >= r.fedaykin.max) return no(r.fedaykin.max === 1 ? "your Fedaykin are sworn in already: one troop, no more" : `your ${r.fedaykin.max} troops of Fedaykin are sworn in already`);
  const at = sietchOf(home);
  if (!at) return no(home ? `${home.name} isn't a Fremen sietch now` : "no sietch near the cave");
  const here = trainable(mem, at);
  if (!here.length) return no(`no troop of yours at ${at.name}`);
  const taught = here.filter((t) => past.trained.includes(mem.u8(t)));
  if (!taught.length) return no(`the Sayyadinas haven't trained ${here.length === 1 ? "your troop" : "any of your troops"} at ${at.name} yet: TRAIN THE FREMEN first`);
  const free = taught.filter((t) => !past.sworn.includes(mem.u8(t)));
  if (!free.length) return no(`the troops they trained at ${at.name} are Fedaykin already`);
  const has = mem.u8(at.ds + WATER);
  if (has < r.fedaykin.water) return no(`the oath takes ${r.fedaykin.water} measures of water, ${at.name} has ${has}`);
  const t = free.sort((a, b) => mem.u8(b + 0x17) - mem.u8(a + 0x17) || mem.u8(b + 0x1a) - mem.u8(a + 0x1a))[0];
  return {
    plan: { at, t, id: mem.u8(t), men: mem.u8(t + 0x1a), army: mem.u8(t + 0x17), motivation: mem.u8(t + 0x15), water: r.fedaykin.water },
    blocked: null,
  };
}

/** The oath: army skill and motivation to the top, the water drunk. */
export function swearIn(mem: GameMemory, p: FedaykinPlan): { water: number } {
  skillUp(mem, p.t, 1, ARMY_MAX);
  motivationUp(mem, p.t, MOTIVATION_MAX);
  const water = Math.max(0, mem.u8(p.at.ds + WATER) - p.water);
  mem.set8(p.at.ds + WATER, water);
  return { water };
}

// ---------------------------------------------------------------------------
// SHARE THE TAU

export interface TauPlan {
  at: LocationRec;
  troops: number[];
  /** kg of spice */
  spice: number;
}

/** Where the tau would be shared (the closest sietch or fortress of yours with a troop it can lift) and its price, or why it can't. */
export function tauPlan(mem: GameMemory, home: LocationRec | null, r: AfterWaterRules, past: CouncilPast): { plan: TauPlan | null; blocked: string | null } {
  const no = (blocked: string) => ({ plan: null, blocked });
  if (past.wait.tau) return no(`the tribe shared it lately, ${again(past.wait.tau)}`);
  if (!home) return no("no sietch near the cave");
  // a sietch (+8 < 0x20) or a fortress that isn't the Harkonnens' any more
  const mine = closest(mem, home, (l) => (l.kind < 0x20 || (l.kind >= 0x28 && !harkonnenHeld(mem, l))) && trainable(mem, l).length > 0);
  if (!mine.length) return no("no troop of yours in any sietch to share it");
  const at = mine.find((l) => trainable(mem, l).some((t) => mem.u8(t + 0x15) < MOTIVATION_MAX));
  if (!at) return no("your troops' motivation is full everywhere");
  const troops = trainable(mem, at);
  const [lo, hi] = r.tau.spice;
  const spice = Math.min(hi, Math.max(lo, Math.ceil((hi * troops.length) / SIETCH_TROOPS / 10) * 10));
  const stock = mem.u16(0xa0) * 10;
  if (stock < spice) return no(`it takes ${spice.toLocaleString("en")} kg of spice for ${at.name}, your stock has ${stock.toLocaleString("en")}`);
  return { plan: { at, troops, spice }, blocked: null };
}

/** The tau: motivation up for each troop there, the spice taken from your stock. */
export function shareTau(mem: GameMemory, p: TauPlan, r: AfterWaterRules, rng: { rand(): number } = random): { troops: { id: number; before: number; after: number }[]; kgBefore: number; kgAfter: number } {
  const n = pick(r.tau.motivation, rng);
  const kgBefore = mem.u16(0xa0) * 10;
  mem.set16(0xa0, Math.max(0, mem.u16(0xa0) - Math.round(p.spice / 10)));
  const troops = p.troops.map((t) => {
    const before = mem.u8(t + 0x15);
    motivationUp(mem, t, n);
    return { id: mem.u8(t), before, after: mem.u8(t + 0x15) };
  });
  return { troops, kgBefore, kgAfter: mem.u16(0xa0) * 10 };
}

// ---------------------------------------------------------------------------
// LOOK INTO A FORTRESS

/** The closest Harkonnen fortress on your map you don't know everything of, or why there's nothing to look into. */
export function sightPlan(mem: GameMemory, home: LocationRec | null, past: CouncilPast): { plan: LocationRec | null; blocked: string | null } {
  const no = (blocked: string) => ({ plan: null, blocked });
  if (past.wait.sight) return no(`the sight still tires Paul, ${again(past.wait.sight)}`);
  if (!home) return no("no sietch near the cave");
  const held = closest(mem, home, (l) => harkonnenHeld(mem, l));
  if (!held.length) return no("no Harkonnen fortress on your map");
  const at = held.find((l) => !past.known.includes(l.n));
  return at ? { plan: at, blocked: null } : no("you know every Harkonnen fortress on your map already");
}

/** What Paul sees there: the hidden troops brought to light, the men, the stock (and its spice). */
export function lookInto(mem: GameMemory, l: LocationRec): { troops: number; men: number; hidden: number; stock: { name: string; n: number }[] } {
  let men = 0;
  let troops = 0;
  let hidden = 0;
  for (const t of listAt(mem, l)) {
    if (!harkonnen(mem, t)) continue;
    if (mem.u8(t + 0x10) & 0x10) {
      mem.set8(t + 0x10, mem.u8(t + 0x10) & 0xef);
      hidden++;
    }
    if (mem.u8(t + 3) & 0x20) continue;
    troops++;
    men += mem.u8(t + 0x1a);
  }
  const stock = PLACE_EQUIPMENT.map((name, i) => ({ name, n: mem.u8(l.ds + 0x14 + i) })).filter((x) => x.n > 0);
  return { troops, men, hidden, stock };
}
