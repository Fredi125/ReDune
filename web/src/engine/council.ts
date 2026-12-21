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
 *   Jessica with you (she taught it to them first): half as much again.
 *
 * One of the two a visit; then the cave is empty until `every` days later.
 */
import type { GameMemory } from "./memory";
import { random } from "./random";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import type { WorldMap } from "./travel";
import { GONE, joinPlace, leavePlace, PROSPECTORS_DS, recruitTroop, skillUp } from "./troopWork";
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
}
export const DEFAULT_AFTER_WATER: AfterWaterRules = { on: true, every: 2, men: [100, 227], train: [4, 10] };
export const copyAfterWater = (r: AfterWaterRules): AfterWaterRules => ({ ...r, men: [...r.men], train: [...r.train] });

/** Fremen troops a sietch holds (settle's loc_085CC: a ninth pushes a lost one out). */
export const SIETCH_TROOPS = 8;
/** Army skill's top (skillUp). */
export const ARMY_MAX = 0x5f;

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
  const lon = mem.u16(at.ds + 2);
  const lat = s16(mem.u16(at.ds + 4));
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
      const d = Math.abs(s16(mem.u16(l.ds + 2) - lon)) + Math.abs(s16(mem.u16(l.ds + 4)) - lat) * 4;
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

/** Train your troops at the sietch: army skill + n each (Jessica: half as much again). */
export function trainTroops(mem: GameMemory, at: LocationRec | null, r: AfterWaterRules, jessica = false, rng: { rand(): number } = random): { id: number; before: number; after: number }[] {
  const n = Math.round(pick(r.train, rng) * (jessica ? 1.5 : 1));
  return trainable(mem, at).map((t) => {
    const before = mem.u8(t + 0x17);
    skillUp(mem, t, 1, n);
    return { id: mem.u8(t), before, after: mem.u8(t + 0x17) };
  });
}
