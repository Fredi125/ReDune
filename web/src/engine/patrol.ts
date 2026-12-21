/**
 * The Harkonnen patrol at a quest's end (not in the original: encounters.ts
 * "scouts"). A patrol is a share of the nearest Harkonnen troop (at most a
 * fifth of it), camped round its ornithopter. Four choices:
 *
 * - **SEND YOUR FREMEN**: only with a troop of yours at the sietch the
 *   quest is from. With surprise on their side each of your Fremen counts
 *   twice, more with army skill (+0x17): the Harkonnen hurt are
 *   `fremen · 2 · (1 + level / 4)`, at most the patrol. Your losses: at worst
 *   (army level 0, "On trial") a `risk[0]` % chance of losing up to
 *   `risk[1]` % of what they lost, less with each level, none from level
 *   `safeAt` (2 = Average, the game's third level). The troop keeps one man.
 * - **BEND A SOLDIER'S MIND**: with Paul's powers (DS:0x1176 ≥ 2). One of
 *   them wrecks the camp: `0.8 · min(1, powers / 100)` of the patrol, times
 *   0.5–1.25 by chance, hurt (1 at least, 80 % at most). No risk.
 * - **STEAL THEIR LASER GUNS**: 1 or 2 laser guns for the sietch (+0x17);
 *   `seen` % of the time a sentry sees you and you run with nothing.
 * - WALK ON.
 *
 * Companions (encounters.ts, `PatrolAid`): each of Gurney and Stilgar with
 * you makes your Fremen fight one army level better; with Thufir the
 * sentries see you half as often.
 *
 * A patrol with half or more hurt breaks (a chance of 2 · hurt / men below
 * that), and its camp may give a reward, by `rewards` percent: laser guns
 * (1–2), spice (150–400 kg), its ornithopter (+0x15) for the sietch, or none
 * of them getting back to their garrison (it loses the hurt: +0x1A, never
 * below 10), or nothing. Only then does the garrison change.
 */
import type { GameMemory } from "./memory";
import { addPopulation, allTroops, troopsAt, type Troop } from "./troops";
import type { LocationRec } from "./world";

export type PatrolChoiceId = "fremen" | "powers" | "steal";
export type PatrolReward = "lasers" | "spice" | "orni" | "fortress" | "nothing";
export const PATROL_REWARDS: PatrolReward[] = ["lasers", "spice", "orni", "fortress", "nothing"];

export interface PatrolRules {
  /** its size, a percent of the troop it comes from: from, to (at most MAX_PATROL_SHARE) */
  share: [number, number];
  /** the army level (skill / 16: 0 On trial … 5 Expert) from which your Fremen risk nothing */
  safeAt: number;
  /** at worst (army level 0): percent chance of losses, and at most this percent of the Harkonnen hurt */
  risk: [number, number];
  /** stealing: percent of the time a sentry sees you */
  seen: number;
  /** what a broken patrol's camp gives, in percent */
  rewards: Record<PatrolReward, number>;
}

export const MAX_PATROL_SHARE = 20;
export const MAX_LEVEL = 5;
export const DEFAULT_PATROL: PatrolRules = {
  share: [8, 20],
  safeAt: 2,
  risk: [50, 50],
  seen: 20,
  rewards: { lasers: 25, spice: 25, orni: 15, fortress: 25, nothing: 10 },
};
export const copyPatrol = (p: PatrolRules): PatrolRules => ({ ...p, share: [...p.share], risk: [...p.risk], rewards: { ...p.rewards } });

/** The game's names for skill levels (COMMAND 0xD1 + skill / 16). */
export const LEVEL_NAMES = ["On trial", "Novice", "Average", "Efficient", "Skilled", "Expert"];

export interface PatrolText {
  meet: string;
  nothing: string;
  left: string;
  fremen: string;
  fremenHeld: string;
  lost: string;
  safe: string;
  powers: string;
  powersHeld: string;
  steal: string;
  seen: string;
  broke: string;
  lasers: string;
  spice: string;
  orni: string;
  fortress: string;
  none: string;
}

export const PATROL_TEXT: PatrolText = {
  meet: "From the crest of a dune you see a Harkonnen patrol camped below, around their ornithopter: {men} soldiers from {from}. They haven't seen you.",
  nothing: "You slip away before they see you.",
  left: "You slip away before they see you.",
  fremen: "You send word to your Fremen at {place}, and they fall on the camp at dusk: {hurt} of the {men} Harkonnen won't fight again.",
  fremenHeld: "The patrol holds them off and pulls back to {from} with its wounded.",
  lost: "{lost} of your Fremen don't come back (the troop at {place}: {before} → {after}).",
  safe: "Your Fremen all come back.",
  powers: "You reach into the mind of one of the soldiers. At night he wrecks their ornithopter and turns his gun on his own: {hurt} of the {men} are hurt.",
  powersHeld: "The others break camp and drag their wounded back to {from}.",
  steal: "While they sleep you slip into the camp and make off with {what} for {place}.",
  seen: "A sentry sees you: you drop what you took and run into the dunes.",
  broke: "The patrol is broken.",
  lasers: "In the camp you find {what} for {place}.",
  spice: "In the camp you find {kg} kg of spice (your stock: {before} → {after}).",
  orni: "Their ornithopter is yours: it goes to {place}.",
  fortress: "None of them get back to {from}: it is {n} men fewer ({before} → {after}).",
  none: "The camp holds nothing worth taking.",
};

/** The patrol: the Harkonnen troop it's from and how many. */
export interface Patrol {
  /** the troop's id, where it's from ("the garrison at …", or "a Harkonnen fortress nearby"), its men when you met them */
  troop: number;
  from: string;
  garrison: number;
  men: number;
}

/** Who's with you: Gurney / Stilgar lead the fight (+1 army level each), Thufir (his name) times the sentries' rounds. */
export interface PatrolAid {
  leaders: string[];
  quiet: string | null;
}
export const NO_AID: PatrolAid = { leaders: [], quiet: null };

/** One choice: its menu line, why it can't be made (null: it can), what you know about it. */
export interface PatrolOption {
  id: PatrolChoiceId;
  action: string;
  blocked: string | null;
  info: string;
}

export const PATROL_ACTIONS: Record<PatrolChoiceId, string> = {
  fremen: "SEND YOUR FREMEN",
  powers: "BEND A SOLDIER'S MIND",
  steal: "STEAL THEIR LASER GUNS",
};

type Rng = { rand(): number };
const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
/** a whole number lo..hi */
const pick = (rng: Rng, lo: number, hi: number) => lo + (rng.rand() % (hi - lo + 1));
/** percent, to a hundredth: true that often */
const chance = (rng: Rng, pct: number) => pct > 0 && (rng.rand() * 0x10000 + rng.rand()) % 10000 < Math.round(pct * 100);
/** "the garrison at Arrakeen-Harg", or (a place not on your map) "a Harkonnen fortress nearby" */
const garrisonName = (l: LocationRec | null | undefined) => (l && !(l.status & 0x80) ? `the garrison at ${l.name}` : "a Harkonnen fortress nearby");

/** The troop the patrol comes from (FindEncounter.patrol): the nearest Harkonnen troop, a share of it. */
export function makePatrol(t: Troop, r: PatrolRules, rng: Rng): Patrol {
  const [lo, hi] = [Math.min(r.share[0], MAX_PATROL_SHARE), Math.min(r.share[1], MAX_PATROL_SHARE)];
  const share = pick(rng, lo, hi);
  const max = Math.max(1, Math.floor((t.population * MAX_PATROL_SHARE) / 100));
  const men = Math.max(1, Math.min(max, Math.round((t.population * share) / 100)));
  return { troop: t.id, from: garrisonName(t.location), garrison: t.population, men };
}

/** The Harkonnen troop now, by id (null: gone). */
const garrisonOf = (mem: GameMemory, p: Patrol) => allTroops(mem).find((t) => t.id === p.troop && t.harkonnen) ?? null;

/** A troop's army skill (+0x17) and its level (skill / 16). */
export const armySkill = (mem: GameMemory, t: Troop) => mem.u8(t.ds + 0x17);
export const armyLevel = (mem: GameMemory, t: Troop) => Math.min(MAX_LEVEL, armySkill(mem, t) >> 4);

/** Your troop at the sietch to send: the one that would hurt the patrol most (most men, weighted by army level). */
export function squadAt(mem: GameMemory, place: LocationRec | null): Troop | null {
  if (!place || !mem.has(place.ds, 10)) return null;
  let best: Troop | null = null;
  let score = -1;
  for (const t of troopsAt(mem, place)) {
    if (!t.yours || t.population < 1) continue;
    const s = t.population * (4 + armyLevel(mem, t));
    if (s > score) {
      best = t;
      score = s;
    }
  }
  return best;
}

/** What your troop does to the patrol, and what it risks. */
export function fightOdds(mem: GameMemory, t: Troop, p: Patrol, r: PatrolRules, aid: PatrolAid = NO_AID) {
  const level = Math.min(MAX_LEVEL, armyLevel(mem, t) + aid.leaders.length);
  const hurt = Math.min(p.men, Math.round(t.population * 2 * (1 + level / 4)));
  const scale = r.safeAt <= 0 ? 0 : Math.max(0, 1 - level / r.safeAt);
  const lossChance = r.risk[0] * scale;
  const most = Math.min(Math.max(0, t.population - 1), Math.max(1, Math.floor((hurt * r.risk[1] * scale) / 100)));
  return { level, hurt, breaks: Math.min(100, Math.round((200 * hurt) / p.men)), lossChance: most > 0 ? lossChance : 0, most: lossChance > 0 ? most : 0 };
}

/** Paul's powers (DS:0x1176): 2 and up reaches minds (desert.ts telepathy). */
const powersOf = (mem: GameMemory) => mem.u16(0x1176);
const sabotageBase = (mem: GameMemory) => 0.8 * Math.min(1, powersOf(mem) / 100);
function sabotageRange(mem: GameMemory, p: Patrol): [number, number] {
  const b = sabotageBase(mem);
  const cap = Math.max(1, Math.round(p.men * 0.8));
  return [Math.max(1, Math.min(cap, Math.round(p.men * b * 0.5))), Math.max(1, Math.min(cap, Math.round(p.men * b * 1.25)))];
}

const JOBS: Record<number, string> = {
  0: "mining spice",
  1: "prospecting",
  4: "in army training",
  5: "spying",
  6: "attacking",
  8: "working on the ecology",
  9: "building a wind-trap",
  10: "growing bulbs",
};
const ITEMS = ["harvesters", "ornithopters", "krys knives", "laser guns", "weirding modules", "atomics", "bulbs"];
/** "krys knives and laser guns" (+0x19: bit 0x80 >> item). */
export function equipmentText(e: number): string {
  const have = ITEMS.filter((_, i) => e & (0x80 >> i));
  if (!have.length) return "no equipment";
  return have.length === 1 ? have[0] : `${have.slice(0, -1).join(", ")} and ${have[have.length - 1]}`;
}

/** The choices, with what blocks them and what you'd risk (`place`: the sietch the quest is from). */
/** The sentries' chance of seeing you steal: halved with Thufir. */
const seenChance = (r: PatrolRules, aid: PatrolAid) => (aid.quiet ? r.seen / 2 : r.seen);

export function patrolOptions(mem: GameMemory, place: LocationRec | null, p: Patrol, r: PatrolRules, aid: PatrolAid = NO_AID): PatrolOption[] {
  const out: PatrolOption[] = [];
  const at = place && !(place.status & 0x80) ? place.name : "the sietch";
  const t = squadAt(mem, place);
  if (!t) out.push({ id: "fremen", action: PATROL_ACTIONS.fremen, blocked: `no troop of yours at ${at} to send`, info: "" });
  else {
    const o = fightOdds(mem, t, p, r, aid);
    const job = JOBS[mem.u8(t.ds + 3) & 0x0f] ?? "waiting";
    const own = armyLevel(mem, t);
    const led =
      aid.leaders.length && o.level > own ? ` — ${aid.leaders.join(" and ")} ${aid.leaders.length === 1 ? "leads" : "lead"} them: they fight as ${LEVEL_NAMES[o.level]}` : "";
    const who = `the troop at ${at}: ${t.population} Fremen, ${job}, army skill ${LEVEL_NAMES[own]} (${armySkill(mem, t)}), ${equipmentText(mem.u8(t.ds + 0x19))}${led}`;
    const hits = o.hurt >= p.men ? `They'd take out all ${p.men}` : `They'd hurt ${o.hurt} of the ${p.men} (${o.breaks} % it breaks)`;
    const risk =
      o.most > 0
        ? `a ${Math.round(o.lossChance)} % chance of losing up to ${o.most} of them${r.safeAt <= MAX_LEVEL ? ` (none from ${LEVEL_NAMES[Math.max(0, r.safeAt)]} up)` : ""}`
        : "no risk to them";
    out.push({ id: "fremen", action: PATROL_ACTIONS.fremen, blocked: null, info: `${who}. ${hits}; ${risk}.` });
  }
  if (powersOf(mem) < 2) out.push({ id: "powers", action: PATROL_ACTIONS.powers, blocked: "Paul's powers haven't woken yet (Jessica will tell him of them)", info: "" });
  else {
    const [lo, hi] = sabotageRange(mem, p);
    out.push({
      id: "powers",
      action: PATROL_ACTIONS.powers,
      blocked: null,
      info: `Paul's power ${Math.min(powersOf(mem), 999)}: the soldier would hurt ${lo === hi ? lo : `${lo}–${hi}`} of the ${p.men}; with half of them down the patrol breaks. No risk.`,
    });
  }
  if (!place || !mem.has(place.ds + 0x17)) out.push({ id: "steal", action: PATROL_ACTIONS.steal, blocked: "no sietch to bring them to", info: "" });
  else if (mem.u8(place.ds + 0x17) >= 0xff) out.push({ id: "steal", action: PATROL_ACTIONS.steal, blocked: `${at} can't hold more laser guns`, info: "" });
  else
    out.push({
      id: "steal",
      action: PATROL_ACTIONS.steal,
      blocked: null,
      info: `1 or 2 laser guns for ${at}; ${seenChance(r, aid)} % of the time a sentry sees you and you run with nothing${aid.quiet ? ` (${aid.quiet} times the sentries' rounds: half as often)` : ""}.`,
    });
  return out;
}

/** The overview shown under the meeting's line: each choice and what it means (or why it can't be made). */
export function patrolOverview(options: PatrolOption[]): string[] {
  return options.map((o) => `${o.action}: ${o.blocked ? `can't — ${o.blocked}.` : o.info}`);
}

function addAt(mem: GameMemory, place: LocationRec, off: number, n: number): number {
  const before = mem.u8(place.ds + off);
  const after = Math.min(0xff, before + n);
  mem.set8(place.ds + off, after);
  return after - before;
}

/** A broken patrol's camp: one reward by its odds (one that can't be given = nothing). */
function reward(mem: GameMemory, place: LocationRec | null, p: Patrol, hurt: number, r: PatrolRules, t: PatrolText, rng: Rng): string {
  const total = PATROL_REWARDS.reduce((a, k) => a + Math.max(0, r.rewards[k]), 0);
  let x = total > 0 ? ((rng.rand() * 0x10000 + rng.rand()) % Math.round(total * 100)) / 100 : 0;
  let kind: PatrolReward = "nothing";
  for (const k of PATROL_REWARDS) {
    const w = Math.max(0, r.rewards[k]);
    if (x < w) {
      kind = k;
      break;
    }
    x -= w;
  }
  const at = place && !(place.status & 0x80) ? place.name : "your sietch";
  const hasPlace = !!place && mem.has(place.ds + 0x17);
  if (kind === "lasers" && hasPlace) {
    const n = addAt(mem, place!, 0x17, pick(rng, 1, 2));
    if (n) return fill(t.lasers, { what: n === 1 ? "a laser gun" : `${n} laser guns`, place: at });
  }
  if (kind === "spice") {
    const before = mem.u16(0xa0);
    const after = Math.min(0xffff, before + pick(rng, 15, 40));
    if (after > before) {
      mem.set16(0xa0, after);
      return fill(t.spice, { kg: ((after - before) * 10).toLocaleString("en"), before: (before * 10).toLocaleString("en"), after: (after * 10).toLocaleString("en") });
    }
  }
  if (kind === "orni" && hasPlace && addAt(mem, place!, 0x15, 1)) return fill(t.orni, { place: at });
  if (kind === "fortress") {
    const g = garrisonOf(mem, p);
    if (g && g.population > 10) {
      const res = addPopulation(mem, g, -Math.min(hurt, g.population - 10));
      return fill(t.fortress, { from: p.from, n: res.before - res.after, before: res.before, after: res.after });
    }
  }
  return t.none;
}

/** The choice made: what happens (the save keeps it). */
export function choosePatrol(
  mem: GameMemory,
  place: LocationRec | null,
  p: Patrol,
  id: PatrolChoiceId,
  r: PatrolRules,
  t: PatrolText,
  rng: Rng,
  aid: PatrolAid = NO_AID,
): { text: string; done: boolean; broke?: boolean } {
  const opt = patrolOptions(mem, place, p, r, aid).find((o) => o.id === id);
  if (!opt || opt.blocked) return { text: opt?.blocked ? `${opt.action}: ${opt.blocked}.` : "", done: false };
  const at = place && !(place.status & 0x80) ? place.name : "the sietch";
  const v = { men: p.men, from: p.from, place: at };
  if (id === "steal") {
    if (chance(rng, seenChance(r, aid))) return { text: t.seen, done: true };
    const n = addAt(mem, place!, 0x17, pick(rng, 1, 2));
    return { text: fill(t.steal, { ...v, what: n === 1 ? "a laser gun" : `${n} laser guns` }), done: true };
  }
  let hurt: number;
  const parts: string[] = [];
  if (id === "fremen") {
    const sq = squadAt(mem, place)!;
    const o = fightOdds(mem, sq, p, r, aid);
    hurt = o.hurt;
    parts.push(fill(t.fremen, { ...v, hurt }));
    if (o.most > 0 && chance(rng, o.lossChance)) {
      const res = addPopulation(mem, sq, -pick(rng, 1, o.most));
      parts.push(fill(t.lost, { ...v, lost: res.before - res.after, before: res.before, after: res.after }));
    } else parts.push(t.safe);
  } else {
    const [lo, hi] = sabotageRange(mem, p);
    const b = sabotageBase(mem);
    const u = (rng.rand() % 1000) / 1000;
    hurt = Math.max(lo, Math.min(hi, Math.round(p.men * b * (0.5 + 0.75 * u))));
    parts.push(fill(t.powers, { ...v, hurt }));
  }
  const breaks = hurt * 2 >= p.men || chance(rng, (200 * hurt) / p.men);
  if (!breaks) parts.push(fill(id === "fremen" ? t.fremenHeld : t.powersHeld, v));
  else parts.push(t.broke, reward(mem, place, p, hurt, r, t, rng));
  return { text: parts.join(" "), done: true, broke: breaks };
}
