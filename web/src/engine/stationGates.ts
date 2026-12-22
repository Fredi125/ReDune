/**
 * What shuts most of the old station off (station.ts), and who opens it.
 *
 * Paul finds a hall full of sand, a corridor, and the quarters behind it.
 * Everything else wants something first, and nearly always people:
 *
 * - **sand**: the gate hall and the stairs of the west corridor are choked.
 *   A troop of `crew` men digs them out, and the hangar, the cistern and the
 *   near half of the west wing are open.
 * - **power**: the generator opens the steel door to the gallery and the
 *   hatch to the weather room, the main line the gate at the gallery's end,
 *   the west line the door at the near tower's foot.
 * - **fighters**: the crew of a Harkonnen ornithopter has dug in in the near
 *   tower; and the main line wakes two old guns on the rim of the shaft. They
 *   point down.
 * - **people who know plants**: the storm masts, the garden's dead beds, and
 *   what keeps the seeds asleep in the vault, and would do it to you.
 *
 * The last two kinds are tried by the troop there that's best at it, and how
 * well it's trained is how often it works (`gateTry`): from `least` % with
 * hardly any skill to a sure thing at the gate's own skill. A failure costs
 * that troop men, every troop there motivation, and the rest of the day.
 *
 * `shutWays` says what's wrong with each shut door of a room, `trails` what
 * comes next, for the board, the plan and the map's card.
 */
import type { Dir } from "../codecs/roomGraph";
import { CHANI, type Deed, GURNEY, STILGAR } from "./deeds";
import { refreshPopulations } from "./encounters";
import type { GameMemory } from "./memory";
import { LEVEL_NAMES } from "./patrol";
import type { StationWorld } from "./robot";
import { SLOT_DS } from "./spareSlot";
import type { StationChoice } from "./station";
import { count, crew, crewMen, give, LASERS, later, pick, range, SELF, wait, withPaul } from "./stationHelp";
import {
  at,
  COUNTS,
  F2_BLUE,
  F2_MAIN,
  F2_SATCHEL,
  F2_STAIRS,
  F_BLOOM,
  F_CRATES,
  F_DIAL,
  F_LOG,
  F_POWER,
  F_SEEKER,
  F_SHUTTER,
  FLAGS,
  FLAGS2,
  GALLERY_AT,
  has,
  has2,
  hasWest,
  isWestRoom,
  M_BROKEN,
  M_SEALED,
  MACHINE,
  MOUSE,
  picked,
  raiseWest,
  ROOM,
  seen,
  STATION_NEW_ROOMS,
  stationRoomRecord,
  TAKEN,
  TEETH,
  TRY_AT,
  USED,
  W_AIR,
  W_BEDS,
  W_CALL,
  W_DUG,
  W_GUNS,
  W_HALL,
  W_KEY,
  W_LAMP,
  W_LINE,
  W_MAKERS,
  W_MASTS,
  W_REST,
  W_TOWER,
  walked,
  WEATHER_AT,
  WEST,
} from "./stationLayout";
import { living } from "./stationCrews";
import type { StationRules } from "./stationRules";
import type { Ctx } from "./lines";
import { MAX_POPULATION, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { powers, PROSPECTORS, troopDistance } from "./troopTalk";
import { lineOfWork, motivationDown, placeName, sendTroop, skillUp } from "./troopWork";
import type { WorldMap } from "./travel";

const CHOICES = ["digHall", "takeTower", "guns", "masts", "beds", "air", "callTroop"] as const;
export type GateChoiceId = (typeof CHOICES)[number];
/** It opens a way (or sends for the people who can). */
export const isGateChoice = (id: string): id is GateChoiceId => (CHOICES as readonly string[]).includes(id);
/** What a shut way wants: digging, current, fighters, people who know plants, something found or worked out. */
export type GateKind = "sand" | "power" | "fight" | "plants" | "lock";

const MEN = 0x1a;
const EQUIPMENT = 0x19;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

// ---- the tries --------------------------------------------------------------

/** The gates a troop's training decides: the bit they set, the skill they need (0 spice, 1 army, 2 ecology) and the rule that says how much of it makes it sure. */
export const TRIES = {
  takeTower: { bit: W_TOWER, room: ROOM.crossing, skill: 1, rule: "tower" },
  guns: { bit: W_GUNS, room: ROOM.shaft, skill: 1, rule: "guns" },
  masts: { bit: W_MASTS, room: ROOM.weather, skill: 2, rule: "masts" },
  beds: { bit: W_BEDS, room: ROOM.garden, skill: 2, rule: "beds" },
  air: { bit: W_AIR, room: ROOM.vault, skill: 2, rule: "air" },
} as const;
export type TryId = keyof typeof TRIES;
export const isTry = (id: string): id is TryId => id in TRIES;

/** What helps besides the skill, in %: what the troop has in its hands (+0x19), and who's with Paul. */
const ARMS: readonly (readonly [bit: number, name: string, by: number])[] = [
  [0x20, "krys knives", 5],
  [0x10, "laser guns", 10],
  [0x08, "weirding modules", 15],
];
const BULB = 0x02;
const HELP = 10;

export interface GateTry {
  /** the troop that would do it (its record), or null */
  troop: number | null;
  men: number;
  skill: number;
  /** how often it works, in % (0: nobody can) */
  chance: number;
  /** "krys knives +5" … */
  extras: string[];
  /** why nobody can try now */
  blocked: string | null;
}

/** How often a troop manages it, and what helps it. */
function odds(mem: GameMemory, rules: StationRules, id: TryId, t: number): { chance: number; extras: string[] } {
  const { skill, rule } = TRIES[id];
  const g = rules.gates;
  const has_ = mem.u8(t + 0x16 + skill);
  if (!has_) return { chance: 0, extras: [] };
  const safe = g[rule];
  let chance = safe ? g.least + ((100 - g.least) * Math.min(has_, safe)) / safe : 100;
  const extras: string[] = [];
  const add = (name: string, by: number) => {
    chance += by;
    extras.push(`${name} +${by}`);
  };
  if (chance < 100) {
    const e = mem.u8(t + EQUIPMENT);
    if (skill === 1) {
      for (const [bit, name, by] of ARMS) if (e & bit) add(name, by);
      if (withPaul(mem, GURNEY)) add("Gurney", HELP);
      if (withPaul(mem, STILGAR)) add("Stilgar", HELP);
    } else {
      if (e & BULB) add("bulbs", HELP);
      if (withPaul(mem, CHANI)) add("Chani", HELP);
    }
  }
  return { chance: Math.min(100, Math.round(chance)), extras };
}

const NOBODY = { troop: null, men: 0, skill: 0, chance: 0, extras: [] };
const WHO = { 1: "fighters", 2: "people who know plants" } as const;

/** Who would try it, how often it works, or why nobody can. */
export function gateTry(mem: GameMemory, rules: StationRules, id: TryId): GateTry {
  const { skill } = TRIES[id];
  const troops = crew(mem);
  const off = (blocked: string): GateTry => ({ ...NOBODY, blocked });
  if (!troops.length) return off(`it takes ${WHO[skill]}, and no troop of yours is here`);
  // (those who live here lend a hand)
  const live = living(mem, rules);
  const big = troops.filter((t) => mem.u8(t + MEN) + live >= rules.crew);
  if (!big.length) return off(`it takes ${rules.crew} men${live ? "" : " in one troop"}: the biggest ${live ? "troop " : ""}here has ${Math.max(...troops.map((t) => mem.u8(t + MEN)))}${live ? `, and ${live} live here` : ""}`);
  const best = big
    .map((t) => ({ t, ...odds(mem, rules, id, t) }))
    .sort((a, b) => b.chance - a.chance || mem.u8(b.t + MEN) - mem.u8(a.t + MEN))[0];
  if (!best.chance) return off(skill === 1 ? "nobody here has ever been in a fight: it takes a troop with army training" : "nobody here knows the first thing about plants: it takes a troop with training in ecology");
  const days = wait(mem, TRY_AT);
  return { troop: best.t, men: mem.u8(best.t + MEN), skill: mem.u8(best.t + 0x16 + skill), chance: best.chance, extras: best.extras, blocked: days ? `they're still counting who came back, ${days === 1 ? "again tomorrow" : `again in ${days} days`}` : null };
}

const level = (skill: number) => LEVEL_NAMES[Math.min(LEVEL_NAMES.length - 1, skill >> 4)];
const field = (skill: 1 | 2) => (skill === 1 ? "army" : "ecology");
/** "troop 4 (243 men, ecology: Novice)" */
const troopText = (mem: GameMemory, t: number, skill: 0 | 1 | 2) => `troop ${mem.u8(t)} (${mem.u8(t + MEN)} men${skill ? `, ${field(skill)}: ${level(mem.u8(t + 0x16 + skill))}` : ""})`;
/** What the menu says of a try while the pointer is on it. */
function tryInfo(mem: GameMemory, rules: StationRules, id: TryId, g: GateTry, what: string): string {
  if (g.troop === null) return what;
  const lost = g.chance < 100 ? ` If it goes wrong: ${range(rules.gates.lost)} % of its men, and ${rules.gates.morale} motivation for every troop here` : " They can't fail";
  return `${what}: ${troopText(mem, g.troop, TRIES[id].skill)}, ${g.chance} %${g.extras.length ? ` with ${g.extras.join(", ")}` : ""}.${lost}`;
}

// ---- sending for a troop -----------------------------------------------------

export interface TroopCall {
  /** the troop that could come (its record) */
  troop: number;
  /** hours it needs, about */
  hours: number;
  /** what it does there now */
  now: string;
  /** it's on its way already */
  coming: boolean;
  chance: number;
}
const WORK = ["at work on the spice", "on army orders", "at work on the green"];
/** Hours a troop on the move needs from where it is (4 steps an hour, 8 with an ornithopter; `first`: the steps it makes at once). */
function hoursTo(mem: GameMemory, map: WorldMap, t: number, first: number): number {
  const lat = s16(mem.u16(t + 8));
  const step = map.stepTable[Math.min(map.stepTable.length - 1, Math.abs(lat))] || 1;
  const steps = Math.max(Math.abs(s16(mem.u16(SLOT_DS + 2) - mem.u16(t + 6))) / step, Math.abs(s16(mem.u16(SLOT_DS + 4)) - lat));
  return Math.max(0, Math.ceil((steps - 7 - first) / (mem.u8(t + EQUIPMENT) & 0x40 ? 8 : 4)));
}
const about = (hours: number) => (hours < 1 ? "it's there at once" : hours < 16 ? `about ${count(hours, "hour")}` : `about ${count(Math.round(hours / 16), "day")}`);

/**
 * A troop of yours for this gate: one on its way already, else the best
 * trained (for digging: the closest) that Paul can reach, that has the men and
 * isn't in a fight, spying or prospecting. Null: there's none, or no map.
 */
export function troopFor(mem: GameMemory, rules: StationRules, id: TryId | "digHall", world?: StationWorld): TroopCall | null {
  const map = world?.map;
  if (!map) return null;
  const out: (TroopCall & { d: number })[] = [];
  for (let i = 0; i < TROOP_COUNT; i++) {
    const t = TROOP_BASE + TROOP_SIZE * i;
    if (!mem.has(t, TROOP_SIZE) || mem.u8(t) !== i + 1) continue;
    const job = mem.u8(t + 3);
    if (mem.u8(t + 0x10) & 0x80 || job & 0xa0 || mem.u8(t) === PROSPECTORS) continue;
    const men = mem.u8(t + MEN);
    const chance = isTry(id) ? odds(mem, rules, id, t).chance : 100;
    if (men + living(mem, rules) < rules.crew || !chance) continue;
    const coming = !!(job & 0x40);
    const to = mem.u16(t + 4);
    if (coming ? to !== SLOT_DS || (job & 3) === 3 : to === SLOT_DS || [5, 6, 7].includes(job & 15) || (job & 3) === 3) continue;
    if (!coming && troopDistance(mem, map, t) >= powers(mem)) continue;
    out.push({ troop: t, hours: hoursTo(mem, map, t, coming ? 0 : 7), now: WORK[lineOfWork(mem, t)] ?? "waiting", coming, chance, d: troopDistance(mem, map, t) });
  }
  out.sort((a, b) => +b.coming - +a.coming || b.chance - a.chance || a.d - b.d);
  return out[0] ?? null;
}

const CALLS = { digHall: "SEND FOR DIGGERS", takeTower: "SEND FOR FIGHTERS", guns: "SEND FOR FIGHTERS", masts: "SEND FOR PLANTERS", beds: "SEND FOR PLANTERS", air: "SEND FOR PLANTERS" } as const;
/** The choice that sends for one, when nobody here can do it (or nobody well enough: someone better can come). */
function callChoice(mem: GameMemory, rules: StationRules, id: TryId | "digHall", here: number, world?: StationWorld): StationChoice[] {
  const c = troopFor(mem, rules, id, world);
  if (!c || (here >= 100 && !c.coming) || (here > 0 && c.chance <= here)) return [];
  const who = troopText(mem, c.troop, isTry(id) ? TRIES[id].skill : 0);
  const odds_ = isTry(id) ? `, ${c.chance} %` : "";
  return [
    {
      id: "callTroop",
      action: CALLS[id],
      info: `${who}${odds_}, from ${placeName(mem, mem.u16(c.troop + 4))}, ${c.now}: ${about(c.hours)}`,
      blocked: c.coming ? `${who} is on its way: ${c.hours < 1 ? "it'll be here within the hour" : `${about(c.hours)} yet`}` : null,
    },
  ];
}

// ---- the choices ------------------------------------------------------------

/** What's to be opened in a room, if anything: its choices, the troop's odds with them. */
export function gateChoices(mem: GameMemory, rules: StationRules, room: number, world?: StationWorld): StationChoice[] {
  if ((room === ROOM.gate || room === ROOM.corridor) && !hasWest(mem, W_HALL)) {
    const men = crewMen(mem);
    const able = men >= rules.crew;
    return [
      { id: "digHall", action: "DIG OUT THE HALL", info: `your ${count(men, "man", "men")} here can do it: the hall, the way to the right, and the stairs in the corridor`, blocked: able ? null : men ? `it takes ${rules.crew} men, and you have ${men} here` : `it takes a troop of ${rules.crew} men, and none of yours is here` },
      ...(able ? [] : callChoice(mem, rules, "digHall", 0, world)),
    ];
  }
  const id = (Object.keys(TRIES) as TryId[]).find((k) => TRIES[k].room === room);
  if (!id || hasWest(mem, TRIES[id].bit)) return [];
  if (id === "guns" && (!has2(mem, F2_MAIN) || has2(mem, F2_STAIRS))) return [];
  if (id === "beds" && (has(mem, F_BLOOM) || mem.u8(at(COUNTS)) & 15)) return [];
  if (id === "air" && picked(mem, TAKEN)) return [];
  const g = gateTry(mem, rules, id);
  const [action, what] = {
    takeTower: ["TAKE THE TOWER", "the Harkonnens behind the barricade"],
    guns: ["SILENCE THE GUNS", "the two on the rim"],
    masts: ["SET THE MASTS", "so that the needles tell the truth again"],
    beds: ["WORK THE BEDS", "the dead roots out, the salt out, the soil turned"],
    air: ["DRAW OFF THE MIST", "it keeps the seeds asleep, and anybody who breathes it"],
  }[id];
  return [{ id, action, info: tryInfo(mem, rules, id, g, what), blocked: g.blocked, ...(g.chance && !g.blocked ? { odds: g.chance } : {}) }, ...callChoice(mem, rules, id, g.chance, world)];
}

type Rng = { rand(): number };
const WON: Record<TryId, (mem: GameMemory, rng: Rng) => string> = {
  takeTower: (mem, rng) => {
    const n = give(mem, SELF, LASERS, pick([1, 2], rng));
    return `They go in without a light, along the wall, the way the smugglers did, and when the lamp behind the barricade goes out somebody shouts once. Then it's quiet. There were eleven of them, off an ornithopter that came down behind the wall weeks ago; they'd climbed in by a window at the top of the tower and never found the way out. The ones who are left sit in a row with their hands on their heads, and drink. The barricade is firewood now, and the way to the tower is open. (${count(n, "laser gun")} for the station's store.)`;
  },
  guns: (mem) => {
    const n = give(mem, SELF, LASERS, 2);
    return `They crawl along the rim with their cloaks over their heads, a hand's breadth at a time, and stop whenever the red eyes stop. The first one gets a cloak thrown over it, and the second turns to look at the first. That's all it takes. They unbolt them, keep the crystals, and tip the rest over the edge. Nobody hears it land. The stairs are only steep now. (${count(n, "laser gun")} for the station's store.)`;
  },
  masts: () =>
    "They sit in front of the dials for a whole day and don't touch anything. Then somebody goes out and climbs the first mast, and calls down what the wind smells of, and somebody else turns a wheel by the width of a hair. By evening the needles have come off their pins, one after the other, and there isn't a storm on any of them. Over the shutter a small green lamp has come on.",
  beds: () =>
    "They take out what's dead, down to the last thread of root, and they don't throw any of it away. They carry off the salt on their shovels like snow. Then they turn the soil and turn it again, and one of them puts some of it on his tongue and nods. Round the one thing that's alive they lay a ring of stones. The beds are ready. They want water.",
  air: () =>
    "“It isn't poison,” the oldest of them says, “it's sleep.” They go down on their knees with wet cloths over their faces, and find the grating it comes out of, and stop it with clay. They let the rest run down the gallery, low along the floor, a whole night long. In the drawers something ticks, very quietly, as it warms. The crates stand on their plinth, and you can go up to them.",
};
const LOST: Record<TryId, string> = {
  takeTower: "They get as far as the barricade. There's a gun in the slot, and somebody behind it who has had weeks to think about where he'd point it.",
  guns: "Half way along the rim somebody coughs. Both guns turn round at once, and they're quicker than anybody who ever made one.",
  masts: "They turn a wheel the wrong way. Outside the masts swing round, all together, and bring down on the ones who are out there what they've been holding off for a thousand years.",
  beds: "They cut the wrong root. What it bleeds smokes on the soil, and the ones who were kneeling over it don't get up again.",
  air: "One of them takes the cloth from his face to say something. He lies down instead, and so does everybody who goes in to fetch him.",
};

/** Do one of them (checked already: it isn't blocked): what happened, or null when it's another choice. */
export function gateDo(mem: GameMemory, rules: StationRules, id: string, room: number, deed: (d: Deed) => string, rng: Rng, world?: StationWorld): string | null {
  if (id === "digHall") {
    raiseWest(mem, W_HALL);
    return `They look at it, and spit on their hands, and that's all that's said. For a night and half a day the baskets go from hand to hand, out by the gate, and come back empty. Towards noon somebody's shovel rings on iron. There's a floor: big plates, worn smooth down the middle by feet. The gap on the right is clear, and so are both stairs in the corridor. You can hear the station breathe in.${deed("room")}`;
  }
  if (id === "callTroop") {
    const map = world?.map;
    const gate = gateHere(mem, room);
    const c = gate && troopFor(mem, rules, gate, world);
    if (!map || !c || c.coming) return "";
    const who = troopText(mem, c.troop, 0);
    const from = placeName(mem, mem.u16(c.troop + 4));
    // (sending needs nothing of the talk: only a place under attack does, and the station isn't)
    const r = sendTroop({ mem } as Ctx, map, c.troop, SLOT_DS);
    if (!r) return "";
    if (r.there) return `You close your eyes and call, and at ${from} they look up. It isn't far: they're here before you've opened them again (${who}).`;
    return `You close your eyes and call, and at ${from} somebody puts down what he's holding. ${who.replace(/^./, (x) => x.toUpperCase())} is on its way: ${about(hoursTo(mem, map, c.troop, 0))}. You'll see it on the map.`;
  }
  if (!isTry(id)) return null;
  const g = gateTry(mem, rules, id);
  const t = g.troop!;
  const { bit, skill } = TRIES[id];
  if (rng.rand() % 100 < g.chance) {
    raiseWest(mem, bit);
    skillUp(mem, t, skill, 2);
    return WON[id](mem, rng);
  }
  const men = mem.u8(t + MEN);
  const dead = Math.min(men - 1, Math.max(1, Math.round((men * pick(rules.gates.lost, rng)) / 100)));
  mem.set8(t + MEN, Math.min(MAX_POPULATION, men - dead));
  for (const x of crew(mem)) motivationDown(mem, x, rules.gates.morale);
  refreshPopulations(mem);
  later(mem, TRY_AT, rules.gates.rest);
  return `${LOST[id]} ${count(dead, "man", "men")} of troop ${mem.u8(t)} ${dead === 1 ? "is" : "are"} dead (${men} → ${men - dead}), and it's very quiet in the quarters that night (motivation down by ${rules.gates.morale} for every troop here). They'll try again when you ask them to, but not today.`;
}
/** The gate that's waiting in a room. */
const gateHere = (mem: GameMemory, room: number): TryId | "digHall" | null =>
  (room === ROOM.gate || room === ROOM.corridor) && !hasWest(mem, W_HALL) ? "digHall" : ((Object.keys(TRIES) as TryId[]).find((k) => TRIES[k].room === room && !hasWest(mem, TRIES[k].bit)) ?? null);

// ---- a save from before the gates --------------------------------------------

/** What's behind the near tower and the steel door at its foot. */
export const BEHIND_TOWER: readonly number[] = [ROOM.tower, ROOM.signal, ROOM.tanks, ROOM.darkPassage, ROOM.infirmary, ROOM.drying, ROOM.crawler, ROOM.filters, ROOM.lock, ROOM.farTower, ROOM.lamp, ROOM.stores, ROOM.buried];
/** A station somebody has worked in before there were gates: the ones that must have been open for it are. `foundIn`: the rooms something was taken from. */
export function gatesFromPast(mem: GameMemory, foundIn: readonly number[]): void {
  const west = mem.u16(at(WEST));
  const far = !!(west & (W_LINE | W_CALL | W_MAKERS)) || foundIn.some((r) => BEHIND_TOWER.includes(r));
  const deep = has2(mem, F2_STAIRS | F2_BLUE) || picked(mem, TEETH) > 0 || picked(mem, MACHINE) > 0;
  const done =
    far || deep || !!west || foundIn.length > 0 || !!(mem.u8(at(FLAGS)) & ~(F_CRATES | F_LOG)) || !!(mem.u8(at(FLAGS2)) & ~F2_SATCHEL) || !!mem.u8(at(COUNTS)) || !!mem.u8(at(MOUSE)) || !!mem.u8(at(USED));
  if (done) raiseWest(mem, W_HALL);
  if (far) raiseWest(mem, W_TOWER);
  if (deep) raiseWest(mem, W_GUNS);
  if (has(mem, F_SHUTTER) || mem.u16(at(WEATHER_AT))) raiseWest(mem, W_MASTS);
  if (has(mem, F_BLOOM) || mem.u8(at(COUNTS)) & 15) raiseWest(mem, W_BEDS);
  if (picked(mem, TAKEN)) raiseWest(mem, W_AIR);
}

// ---- what's shut, and why -----------------------------------------------------

export interface ShutWay {
  way: Dir;
  /** the room behind it */
  to: number;
  kind: GateKind;
  /** what's in the way, and what it takes */
  why: string;
}
const WAYS: readonly Dir[] = ["up", "right", "down", "left"];
/** Why that way out of a room is shut. */
function reason(mem: GameMemory, room: number, way: Dir): { kind: GateKind; why: string } {
  switch (`${room} ${way}`) {
    case `${ROOM.gate} right`:
    case `${ROOM.corridor} up`:
    case `${ROOM.corridor} down`:
      return { kind: "sand", why: "sand up to the roof, but a troop could dig it out" };
    case `${ROOM.gate} up`:
      return { kind: "power", why: "a steel door that wants power" };
    case `${ROOM.hangar} right`:
      return { kind: "power", why: "a hatch that wants power (start the generator)" };
    case `${ROOM.weather} right`:
      return hasWest(mem, W_MASTS) ? { kind: "lock", why: "the shutter is down, but now it can be raised" } : { kind: "plants", why: "a storm shutter that won't go up while the masts say there's a storm" };
    case `${ROOM.gallery} up`:
      return has(mem, F_SEEKER) ? { kind: "power", why: "a gate that wants the main line (it's coupled in the hangar)" } : { kind: "lock", why: "the hunter-seeker lets nobody past" };
    case `${ROOM.gallery} right`:
      return { kind: "lock", why: picked(mem, TAKEN) ? "the vault is shut for good" : !has(mem, F_SEEKER) ? "the hunter-seeker lets nobody near it" : "the vault's dial wants the right one of four signs" };
    case `${ROOM.shaft} up`:
      return hasWest(mem, W_GUNS) ? { kind: "lock", why: "stairs taller than a man, for somebody who climbs worms" } : { kind: "fight", why: "two guns that cover the stairs (it takes fighters)" };
    case `${ROOM.wormHall} up`:
      return { kind: "lock", why: picked(mem, MACHINE) === M_SEALED ? "the slab is shut for good" : "a slab with no handle, waiting for you to do something about the teeth" };
    case `${ROOM.crossing} left`:
      return { kind: "fight", why: "Harkonnens behind a barricade, who hold the tower (it takes fighters)" };
    case `${ROOM.tower} left`:
      return { kind: "power", why: "a steel door that wants the west line (three fuses, in the cabinet beside it)" };
    case `${ROOM.farTower} up`:
      return { kind: "lock", why: "an iron gate that wants its key (it hangs behind the tag board)" };
    default:
      return { kind: "sand", why: "sand up to the roof, but it can be dug through from either side" };
  }
}
/** The shut ways out of a room of the station. */
export function shutWays(mem: GameMemory, room: number): ShutWay[] {
  const now = stationRoomRecord(mem, room);
  if (!now) return [];
  return WAYS.flatMap((way, i): ShutWay[] => {
    const to = STATION_NEW_ROOMS[room - 1][i + 1];
    return to >= 1 && to !== room && now[i + 1] === room ? [{ way, to, ...reason(mem, room, way) }] : [];
  });
}

/** What's shut in a room, a few words for each way ("" when nothing is): for whoever has just walked into a door (DS:0x0B, the room, is DS:0x0D, the one before). */
export function shutText(mem: GameMemory, room: number): string {
  return shutWays(mem, room).map((w) => `${w.way.replace(/^./, (c) => c.toUpperCase())}: ${w.why}.`).join(" ");
}
/** Paul has just walked into a shut door of the station's room he's in. */
export const bumped = (mem: GameMemory, room: number) => mem.u8(0x0b) === room && mem.u8(0x0d) === room;

// ---- what comes next -----------------------------------------------------------

export interface Trail {
  id: "down" | "garden" | "vault" | "west";
  name: string;
  /** what it wants next, in a few words */
  next: string;
  /** …and in which room */
  room: number;
  kind: GateKind | "go";
  /** it can be done now (the troop is here, the thing is found) */
  ready: boolean;
  /** steps done, of all of them */
  done: number;
  of: number;
}

/**
 * Where things stand on each way through the station: only what you've seen
 * the start of, one step at a time. `can`: whether one of a room's choices can
 * be made now (its page's).
 */
export function trails(mem: GameMemory, rules: StationRules, can: (room: number, ...ids: string[]) => boolean): Trail[] {
  const out: Trail[] = [];
  type Step = [done: boolean, next: string, room: number, kind: Trail["kind"], ready: boolean];
  const trail = (id: Trail["id"], name: string, steps: Step[]) => {
    const at_ = steps.findIndex((s) => !s[0]);
    if (at_ < 0) return;
    const [, next, room, kind, ready] = steps[at_];
    out.push({ id, name, next, room, kind, ready, done: at_, of: steps.length });
  };
  const w = (room: number) => walked(mem, room);
  const machine = picked(mem, MACHINE);
  trail("down", "The way down", [
    [hasWest(mem, W_HALL), `${rules.crew} men to dig out the hall`, ROOM.gate, "sand", can(ROOM.gate, "digHall")],
    [has(mem, F_POWER), w(ROOM.hangar) ? "a cell for the generator" : "what's right of the hall?", ROOM.hangar, w(ROOM.hangar) ? "power" : "go", !w(ROOM.hangar) || can(ROOM.hangar, "harvester", "orni")],
    [has(mem, F_SEEKER), w(ROOM.gallery) ? "past the hunter-seeker" : "the steel door is open", ROOM.gallery, w(ROOM.gallery) ? "lock" : "go", !wait(mem, GALLERY_AT)],
    [has2(mem, F2_MAIN) || has2(mem, F2_STAIRS), "couple the main line", ROOM.hangar, "power", can(ROOM.hangar, "main")],
    [hasWest(mem, W_GUNS) || has2(mem, F2_STAIRS), w(ROOM.shaft) ? "fighters for the two guns" : "the gallery's gate is up", ROOM.shaft, w(ROOM.shaft) ? "fight" : "go", !w(ROOM.shaft) || can(ROOM.shaft, "guns")],
    [has2(mem, F2_STAIRS), "someone who climbs worms", ROOM.shaft, "lock", can(ROOM.shaft, "stairs")],
    [picked(mem, TEETH) > 0, w(ROOM.wormHall) ? "the worm's teeth" : "down the stairs", ROOM.wormHall, w(ROOM.wormHall) ? "lock" : "go", true],
    [seen(mem, ROOM.machine) || machine > 0, "the last door is open", ROOM.machine, "go", true],
    [machine === M_SEALED || machine === M_BROKEN, "what to do about it?", ROOM.machine, "go", true],
  ]);
  if (w(ROOM.weather))
    trail("garden", "The garden", [
      [hasWest(mem, W_MASTS), "planters for the masts", ROOM.weather, "plants", can(ROOM.weather, "masts")],
      [has(mem, F_SHUTTER), "raise the shutter", ROOM.weather, "go", true],
      [hasWest(mem, W_BEDS), w(ROOM.garden) ? "planters for the beds" : "what's behind the shutter?", ROOM.garden, w(ROOM.garden) ? "plants" : "go", !w(ROOM.garden) || can(ROOM.garden, "beds")],
      [has(mem, F_BLOOM), `water, ${mem.u8(at(COUNTS)) & 15} of ${rules.waterings}`, ROOM.cistern, "lock", can(ROOM.cistern, "garden")],
    ]);
  if (w(ROOM.gallery) && has(mem, F_SEEKER))
    trail("vault", "The seed vault", [
      [has(mem, F_DIAL) || picked(mem, TAKEN) > 0, "the right sign for the dial", ROOM.gallery, "lock", !wait(mem, GALLERY_AT)],
      [hasWest(mem, W_AIR) || picked(mem, TAKEN) > 0, w(ROOM.vault) ? "planters for the mist" : "the vault is open", ROOM.vault, w(ROOM.vault) ? "plants" : "go", !w(ROOM.vault) || can(ROOM.vault, "air")],
      [picked(mem, TAKEN) > 0, "one of three crates", ROOM.vault, "go", true],
    ]);
  if (w(ROOM.crossing))
    trail("west", "The west wing", [
      [hasWest(mem, W_TOWER), "fighters for the near tower", ROOM.crossing, "fight", can(ROOM.crossing, "takeTower")],
      [hasWest(mem, W_LINE), w(ROOM.tower) ? "three fuses for the cabinet" : "the tower is yours: go in", ROOM.tower, w(ROOM.tower) ? "power" : "go", !w(ROOM.tower) || can(ROOM.tower, "fuses")],
      [hasWest(mem, W_KEY), "eight tags for the board", ROOM.lockers, "lock", can(ROOM.lockers, "tags")],
      [hasWest(mem, W_REST), "up the far tower's stair", ROOM.lamp, "go", true],
      [hasWest(mem, W_LAMP), "mend the lamp", ROOM.lamp, "lock", can(ROOM.lamp, "lens")],
      [hasWest(mem, W_DUG), "the sanded passage", ROOM.sanded, "sand", can(ROOM.sanded, "dig")],
    ]);
  return out;
}
/** The one to show first: of the room you're in, in the west wing the wing's, else the way in or down. */
export const trailHere = (all: readonly Trail[], room: number): Trail | null =>
  all.find((t) => t.room === room) ?? (isWestRoom(room) && room !== ROOM.corridor ? all.find((t) => t.id === "west") : undefined) ?? all.find((t) => t.id === "down") ?? all[0] ?? null;
