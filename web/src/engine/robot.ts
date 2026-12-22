/**
 * The robot in the old station's workshop once it's awake (ours; station.ts
 * mends it). It asks for work, and goes out for days:
 *
 * - **the search**: it remembers where Arrakis kept its water, and finds one
 *   permanent spot you haven't met yet (a cistern, a spice blow, a botanists'
 *   camp) by a sietch that's on your map. It never shows a place.
 * - **the fortress**: it walks into the closest place the Harkonnens hold
 *   and breaks what they'd fight with (the machine's victories bury men, so
 *   this leaves the men alone). Sometimes it's seen, and comes home without
 *   its arm: that's another ornithopter.
 * - **the water**: it carries water to the villages, and people who saw it
 *   do so think better of you: what waking it cost can be won back.
 * - **at home** it does the work of the men the station's jobs take
 *   (station.ts `hands`); your people there don't like it.
 *
 * And its story, "Who won?": the glass hall, the globe and the moulds each
 * give it a memory back when you walk there with it. Then it knows what the
 * machine wants in return for what it lends: the robot itself, the pattern
 * for the ninety-nine moulds next door. You let it go, or it goes in to the
 * machine and breaks it from inside. (Handing it over is for later.)
 *
 * What it keeps, in the station's saved bytes (station.ts): its byte (the
 * parts 1, 2, 4; 8 it was awake once; 0x70 the job; 0x80 Thufir asked it),
 * the day it's back (the game's day, low byte), and a byte with the memories
 * (1, 2, 4), how it ended (0x18) and the trips with water (0xE0).
 */
import { doDeed, type Deed, type DeedRules } from "./deeds";
import { greenAround, nearestWindtrap, spotOpen, spotsNow, type EventRules, WORM_STAGE } from "./encounters";
import { dayOfTime, layPath, type QuestLog, type SpotKind, spotKey } from "./footMap";
import type { GameMemory } from "./memory";
import { SLOT_DS } from "./spareSlot";
import { STATION_DS } from "./stationLayout";
import type { StationRules } from "./stationRules";
import { freeEquipment, isPackPlace, type WorldMap } from "./travel";
import { TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { locations, type LocationRec } from "./world";

const BYTE = STATION_DS + 101; // its parts and its job
const BACK = STATION_DS + 102; // the day it's back
const STORY = STATION_DS + 103; // memories, ending, trips

export const R_HEART = 1;
export const R_ARM = 2;
export const R_EYE = 4;
const R_ALL = 7;
const R_WOKE = 8;
const R_THUFIR = 0x80;
const JOBS = ["", "search", "fortress", "water"] as const;
export type RobotJob = "search" | "fortress" | "water";
/** Its memories, by the room that gives them back. */
export type RobotMemory = "glass" | "globe" | "moulds";
const MEMORIES: Record<RobotMemory, number> = { glass: 1, globe: 2, moulds: 4 };
const ORDER: RobotMemory[] = ["glass", "globe", "moulds"];
export type RobotEnd = "free" | "broke";

export interface RobotState {
  /** the parts it has (R_HEART, R_ARM, R_EYE) */
  parts: number;
  /** it has been awake (it may have lost its arm since) */
  awake: boolean;
  /** what it's out for, and in how many days it's back (0: it's back, and hasn't been asked) */
  job: RobotJob | null;
  days: number;
  memories: RobotMemory[];
  /** Thufir has asked it something */
  asked: boolean;
  trips: number;
  /** it's gone for good, and how */
  end: RobotEnd | null;
}

/** What the search needs besides the game's memory: the desert, the meetings' rules, and the quest log its find goes into. */
export interface StationWorld {
  map: WorldMap | null;
  rules: EventRules;
  done: QuestLog;
  /** set by the search's report: the spot's key, for the log once the game's memory was written (`keepFind`) */
  found?: string;
}
/** Put what the robot found into the quest log. */
export function keepFind(mem: GameMemory, w: StationWorld): void {
  if (w.found) w.done.addAt(w.found, mem.u16(2));
  w.found = undefined;
}

const today = (mem: GameMemory) => dayOfTime(mem.u16(2));

export function robotState(mem: GameMemory): RobotState {
  const b = mem.u8(BYTE);
  const s = mem.u8(STORY);
  const job = (JOBS[(b >> 4) & 7] || null) as RobotJob | null;
  const left = job ? ((mem.u8(BACK) - today(mem)) << 24) >> 24 : 0;
  return {
    parts: b & R_ALL,
    awake: (b & R_ALL) === R_ALL || (b & R_WOKE) !== 0,
    job,
    // (one byte of the day: a robot that has waited for months is back too)
    days: left > 100 ? 0 : Math.max(0, left),
    memories: ORDER.filter((m) => s & MEMORIES[m]),
    asked: (b & R_THUFIR) !== 0,
    trips: s >> 5,
    end: (["", "free", "broke"][(s >> 3) & 3] || null) as RobotEnd | null,
  };
}

/** It's in the workshop, awake and whole. */
export const robotHome = (mem: GameMemory): boolean => {
  const r = robotState(mem);
  return r.awake && r.parts === R_ALL && !r.job && !r.end;
};
/** Where it is, for the workshop's picture: mended or not it sits there; out on a job or gone it isn't. */
export const robotAway = (mem: GameMemory): boolean => {
  const r = robotState(mem);
  return !!r.end || (!!r.job && r.days > 0);
};

/** A part goes in. True when it wakes (or is whole again). */
export function givePart(mem: GameMemory, bit: number): boolean {
  mem.set8(BYTE, mem.u8(BYTE) | bit);
  if ((mem.u8(BYTE) & R_ALL) !== R_ALL) return false;
  mem.set8(BYTE, mem.u8(BYTE) | R_WOKE);
  return true;
}

function setJob(mem: GameMemory, job: RobotJob | null, days = 0): void {
  mem.set8(BYTE, (mem.u8(BYTE) & ~0x70) | R_WOKE | ((job ? JOBS.indexOf(job) : 0) << 4));
  mem.set8(BACK, job ? (today(mem) + days) & 0xff : 0);
}

const pick = ([lo, hi]: [number, number], rng: { rand(): number }) => lo + (rng.rand() % (hi - lo + 1));
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"];
const word = (n: number) => WORDS[n] ?? String(n);

// ---- the search ------------------------------------------------------------

/** What the search can turn up (never the Reverend Mothers: they choose who finds them). */
const FINDS: SpotKind[] = ["cistern", "spiceBlow", "botanists"];
const FIND_WORDS: Record<string, string> = { cistern: "There's a cistern under the sand", spiceBlow: "There's a field where the spice is going to blow", botanists: "There are people living in tents, with a green bed between them" };

/** The spots it could find now: by the sietches closest to the station first, at most one kind each round. */
function searchable(mem: GameMemory, w: StationWorld): { home: LocationRec; kinds: SpotKind[] }[] {
  const { map, rules } = w;
  if (!map) return [];
  const st = { lon: mem.u16(SLOT_DS + 2), lat: s16(mem.u16(SLOT_DS + 4)) };
  const now = spotsNow(mem, rules, w.done);
  return locations(mem)
    .filter((l) => l.kind < 0x1f && !(l.status & 0x80) && !isPackPlace(l))
    .map((home) => {
      const green = greenAround(mem, map, home.ds);
      const kinds = FINDS.filter((k) => {
        if (!rules[k].on || !spotOpen(k, now, home.region, rules)) return false;
        if (now.some((c) => c.homeN === home.n && c.kind === k)) return false;
        if (k === "cistern") return green && !!nearestWindtrap(mem, map);
        if (k === "spiceBlow") return !green && mem.u8(0x2a) >= WORM_STAGE;
        return true;
      });
      const d = Math.abs(s16(mem.u16(home.ds + 2) - st.lon)) / 0x100 + Math.abs(s16(mem.u16(home.ds + 4)) - st.lat);
      return { home, kinds, d };
    })
    .filter((x) => x.kinds.length)
    .sort((a, b) => a.d - b.d || a.home.n - b.home.n);
}

/** A spot for the search to come home with, or null (nothing it could find). */
export function findSpot(mem: GameMemory, w: StationWorld, rng: { rand(): number }): { key: string; kind: SpotKind; home: LocationRec; x: number; y: number } | null {
  const all = searchable(mem, w).slice(0, 4);
  if (!all.length) return null;
  const { home, kinds } = all[rng.rand() % all.length];
  const kind = kinds[rng.rand() % kinds.length];
  const lon0 = mem.u16(home.ds + 2);
  const lat0 = (mem.u16(home.ds + 4) << 24) >> 24;
  const near = spotsNow(mem, w.rules, w.done)
    .map((c) => ({ x: s16(c.lon - lon0), y: c.latF - lat0 * 256 }))
    .filter((q) => Math.abs(q.x) <= 64 && Math.abs(q.y) <= 64);
  // where a quest's path from there would end: a place it can be walked to
  const path = layPath(home.n, 1000 + (rng.rand() % 1000), [kind], w.rules.quests, near);
  const q = path?.squares[path.squares.length - 1];
  if (!q) return null;
  return { key: spotKey(kind, home.n, home.region, (lon0 + q.x) & 0xffff, lat0 * 256 + q.y), kind, home, x: q.x, y: q.y };
}
/** "five squares east and two north" (a square is a step on foot; north is up the map). */
export function squaresTo(x: number, y: number): string {
  const part = (n: number, a: string, b: string) => (n ? `${word(Math.abs(n))} ${n > 0 ? a : b}` : "");
  const [ew, ns] = [part(x, "east", "west"), part(y, "south", "north")];
  const both = [ew, ns].filter(Boolean);
  const n = Math.abs(x) || Math.abs(y);
  return both.length ? both[0].replace(" ", n === 1 ? " square " : " squares ") + (both[1] ? ` and ${both[1]}` : "") : "right under it";
}

// ---- the fortress ----------------------------------------------------------

const THINGS = [
  { key: "lasers", i: 3, one: "laser gun", many: "laser guns" },
  { key: "ornithopters", i: 1, one: "ornithopter", many: "ornithopters" },
  { key: "harvesters", i: 0, one: "harvester", many: "harvesters" },
] as const;
/** Break up to n of item i in a place's store: what's lying about first, then what its troops have in hand. */
function smash(mem: GameMemory, l: LocationRec, i: number, n: number): number {
  let broken = 0;
  while (broken < n && mem.u8(l.ds + 0x14 + i) > 0) {
    if (!freeEquipment(mem, l.ds)[i]) {
      let id = mem.u8(l.ds + 9);
      for (let guard = 0; id && guard < TROOP_COUNT; guard++) {
        const t = TROOP_BASE + TROOP_SIZE * (id - 1);
        if (mem.u8(t + 0x19) & (0x80 >> i)) {
          mem.set8(t + 0x19, mem.u8(t + 0x19) & ~(0x80 >> i));
          break;
        }
        id = mem.u8(t + 1);
      }
    }
    mem.set8(l.ds + 0x14 + i, mem.u8(l.ds + 0x14 + i) - 1);
    broken++;
  }
  return broken;
}

// ---- what it's asked to do -------------------------------------------------

export type RobotChoiceId = "search" | "fortress" | "carry" | "report" | "walkGlass" | "walkGlobe" | "walkMoulds" | "thufir" | "wants" | "letGo" | "sendIn";
export interface RobotHelp {
  rules: StationRules;
  deeds: DeedRules;
  world?: StationWorld;
  /** the closest place the Harkonnens hold (station.ts), or null */
  target: LocationRec | null;
  /** the machine: 0 untouched, 1 used, 2 sealed, 3 broken */
  machine: 0 | 1 | 2 | 3;
  /** Paul has been in its room */
  met: boolean;
  /** Thufir is with Paul */
  thufir: boolean;
}
interface RobotChoice {
  id: RobotChoiceId;
  action: string;
  info: string;
  blocked: string | null;
}
const span = ([a, b]: [number, number]) => (a === b ? `${a} day${a === 1 ? "" : "s"}` : `${a} to ${b} days`);

/** What can be asked of it in the workshop. */
export function robotChoices(mem: GameMemory, h: RobotHelp): RobotChoice[] {
  const r = robotState(mem);
  const { robot } = h.rules;
  const c = (id: RobotChoiceId, action: string, info: string, blocked: string | null = null): RobotChoice => ({ id, action, info, blocked });
  if (!r.awake || r.end) return [];
  if (r.job) return r.days ? [] : [c("report", "HEAR ITS REPORT", "")];
  if (r.parts !== R_ALL) return [];
  const all = r.memories.length === ORDER.length;
  const out = [
    c("search", "SEND IT TO SEARCH", `${span(robot.search)}: it finds a cistern, a spice blow or a botanists' camp you haven't met yet, by one of your sietches`, h.world && !searchable(mem, h.world).length ? "it knows of nothing round your sietches that you haven't found" : null),
    c("fortress", "SEND IT TO A FORTRESS", h.target ? `${span(robot.fortress)}: it breaks laser guns and machines at ${h.target.name}; ${robot.seen} % of the time it's seen, and loses its arm` : "", h.target ? null : "the Harkonnens hold no place on your map"),
    c("carry", "SEND IT WITH WATER", `${span([robot.water, robot.water])}: it carries water to the villages; ${r.trips} of ${robot.trips} trips made, each wins back ${(h.deeds.robotWater ?? 0) >> 1} charisma`, r.trips >= robot.trips ? "every village has seen it by now, and there's no more to be won there" : null),
  ];
  if (h.thufir && !r.asked && !all) out.push(c("thufir", "LET THUFIR ASK IT", "a man trained to do what its kind did; he may shake something loose"));
  if (all)
    out.push(
      c("wants", "WHAT DOES IT WANT", "the machine next door, that is: the robot knows now"),
      c("letGo", "LET IT GO", `for good; the Fremen will like it (charisma +${(h.deeds.robotFreed ?? 0) >> 1})`),
      c(
        "sendIn",
        "SEND IT IN",
        `to the machine: it breaks it from inside, without an atomic, and doesn't come out (charisma +${(h.deeds.machineBroken ?? 0) >> 1}; the weather room goes quiet)`,
        h.machine === 3 ? "there's nothing left in there to break" : h.machine === 2 ? "the slab has shut for good, for it too" : h.met ? null : "you haven't seen what's behind the slab yet",
      ),
    );
  return out;
}

/** The walk with it that a room below offers (null: it isn't home, or it has that memory). */
export function robotWalk(mem: GameMemory, room: RobotMemory): RobotChoice | null {
  if (!robotHome(mem) || robotState(mem).memories.includes(room)) return null;
  const id = ({ glass: "walkGlass", globe: "walkGlobe", moulds: "walkMoulds" } as const)[room];
  return { id, action: "FETCH THE ROBOT", info: "it wants to know who won; it may remember something here", blocked: null };
}

const MEMORY_TEXT: Record<RobotMemory, string> = {
  glass:
    "It stoops through the opening and stops at the first column, with its new hand flat on the glass. “They slept here,” it says. “The people it belonged to. It kept them well. It knew when they were cold, and what they dreamt, and then it knew it better than they did, and they didn't need to get up any more either.” It looks down the rows. “I carried them out. One by one, when it was over. I'd forgotten that I had carried anything.”",
  globe:
    "The robot stands at the end of the walkway with the blue light on its face, and for a long time it says nothing. “There was a harbour there,” it says. “I built the wall of it.” Its finger moves over the dark, from one light to the next, and it has a name for each of them. “It wasn't a war,” it says then. “Somebody brought a small thing here from another world, in a jar, to see if it would live. It lived. It drank all of this.” It turns round to you. “So that's who won.”",
  moulds:
    "It walks along the moulds without looking at them, to the last one on the right, and puts its back into it. It fits. “Ninety-nine to come,” it says from in there. “I was the first, to see if we'd stand up. I stood up, and I walked out of here, and I didn't come back for the others. That's all I did in that war.” It steps out again, and wipes the place where it stood with the flat of its hand. “They're empty because it hasn't got the pattern any more. I took it with me.”",
};
const THUFIR_TEXT =
  "Thufir Hawat sits down on the bench across from it as if they'd known each other for years. “My kind was made so that yours wouldn't be needed,” he says. “Tell me what you were for.” They talk faster than you can follow, in numbers, most of it. In the end the old Mentat gets up, and he's pale. “It didn't lie once,” he says. “I'd rather it had.”";

/** What it says when Paul only talks to it. */
export function robotWords(mem: GameMemory, machine: 0 | 1 | 2 | 3, metMachine: boolean): string {
  const r = robotState(mem);
  const it =
    machine === 3
      ? "“It's quiet next door,” it says. “It was never quiet. I don't know yet what I do in the quiet.”"
      : machine === 2
        ? "“You shut it in,” it says. “Good. It's still counting. I can hear it through the wall.”"
        : machine === 1
          ? "“You asked it for something,” it says. “It doesn't give. It lends. Did it tell you what it wants back?”"
          : metMachine
            ? "“It talks well, the one next door,” it says. “It made us so that it wouldn't have to get up.”"
            : "“There's one behind the slab that talks better than I do,” it says. “It made us so that it wouldn't have to get up. Don't let it ask you anything.”";
  const n = r.memories.length;
  const more =
    n === ORDER.length
      ? "Then it waits. It has stopped asking who won."
      : `Then it asks what you want it to do, and waits. ${n ? `“There's more down here that I knew,” it says. “${ORDER.filter((m) => !r.memories.includes(m)).map((m) => ({ glass: "The glass", globe: "The globe", moulds: "Where we were made" })[m]).join(". ")}. Walk there with me.”` : "“I asked you who won,” it says. “You don't know either. Walk with me: the glass, the globe, the moulds. I knew something about all of them.”"}`;
  return `${it} ${more}`;
}

/** The workshop's page while it isn't sitting there unmended: at home, out, back, short of an arm, or gone. */
export function robotPage(mem: GameMemory, fremen: string): string | null {
  const r = robotState(mem);
  if (!r.awake) return null;
  if (r.end === "free") return "The workshop is empty. The tools lie on the bench in order of size, and the lamp over them is out. There are footprints in the dust, very large ones. They go to the doorway and through it, and they don't come back.";
  if (r.end === "broke") return "The workshop is empty. The tools lie on the bench in order of size. Through the wall, where there was always a hum, there's nothing at all. On the list over the bench the last line is crossed out: “Then we ask it what happened here.”";
  if (r.job && r.days) {
    const where = { search: "It's out in the deep desert, walking, looking for something it remembers.", fortress: "It's on its way to the Harkonnens, by night.", water: "It's out with two casks on its shoulders, walking from village to village." }[r.job];
    return `The workshop is empty, and it's strange how much bigger that makes it. ${where} It'll be back ${r.days === 1 ? "tomorrow" : `in ${r.days} days`}: it said so, and it doesn't seem to know how to be late.`;
  }
  if (r.job) return `The robot is back. It stands by the bench with sand running out of its joints, and puts the tools in order of size while it waits for you to ask.${fremen}`;
  if (r.parts !== R_ALL) return "The robot sits on the bench. Where its arm was there's a clean cut, and a little sand. “They had a gun like my eye,” it says. “I'd forgotten that part.” It can't go anywhere like this. It wants another wing joint.";
  return `The robot stands by the bench where it sat for so long. It has put the tools back in order of size. It looks up when you come in, and the crystal that was a laser gun's gets a little brighter.${fremen}`;
}

/** Do what was chosen: what happened. `broke`: the machine is broken by it (station.ts does that part). */
export function robotDo(mem: GameMemory, id: RobotChoiceId, h: RobotHelp, rng: { rand(): number }): { text: string; broke?: boolean } {
  const { robot } = h.rules;
  const deed = (d: Deed) => {
    const t = doDeed(mem, h.deeds, d);
    return t ? ` ${t}` : "";
  };
  const story = (bits: number) => mem.set8(STORY, mem.u8(STORY) | bits);
  const send = (job: RobotJob, days: number) => {
    setJob(mem, job, days);
    return `It'll be back in ${days === 1 ? "a day" : `${word(days)} days`}.`;
  };
  switch (id) {
    case "search": {
      const back = send("search", pick(robot.search, rng));
      return { text: `“I know where the water went,” it says. “Some of it. And what lives on it.” It picks a cloth off the bench, winds it round its head the way it has seen your people do, and goes up the stairs four at a time. ${back}` };
    }
    case "fortress": {
      const back = send("fortress", pick(robot.fortress, rng));
      return { text: `You tell it about the Harkonnens, and it listens. “I don't break people any more,” it says. “I'll break what they hold on to.” ${h.target ? `It asks the way to ${h.target.name} once.` : ""} ${back}` };
    }
    case "carry": {
      const back = send("water", robot.water);
      return { text: `It fills two casks at the cistern, each as big as a man, and lifts them as if they were empty. “What do I say to them?” it asks. You think about it. “Nothing,” you tell it. “Put it down where they can see you, and go.” ${back}` };
    }
    case "report":
      return { text: report(mem, h, rng, deed) };
    case "walkGlass":
    case "walkGlobe":
    case "walkMoulds": {
      const room = ({ walkGlass: "glass", walkGlobe: "globe", walkMoulds: "moulds" } as const)[id];
      story(MEMORIES[room]);
      return { text: `${MEMORY_TEXT[room]}${known(mem)}` };
    }
    case "thufir": {
      const m = ORDER.find((x) => !robotState(mem).memories.includes(x))!;
      mem.set8(BYTE, mem.u8(BYTE) | R_THUFIR);
      story(MEMORIES[m]);
      return { text: `${THUFIR_TEXT} ${{ glass: "He has it from the robot that there were people in the glass, and that it was the robot who carried them out.", globe: "He has it from the robot what the globe is, and who won: a small thing out of a jar, that drank the seas.", moulds: "He has it from the robot what the moulds are waiting for: the pattern it walked away with." }[m]}${known(mem)}` };
    }
    case "wants":
      return {
        text: `“Me,” it says. “It doesn't give, it lends, and I'm what it wants back. I'm the pattern: with me in the first one, the others close, and then there are a hundred of us, and it still won't have to get up.” It turns its new hand over and looks at the inside of it. “${h.machine === 3 ? "It can't want it now. But the moulds are still there" : h.machine === 2 ? "It can't get at me now. But walls don't last, and it does" : "It'll be very polite about it"}. I'd rather you told me what to do than it.”`,
      };
    case "letGo":
      story(1 << 3);
      setJob(mem, null);
      mem.set8(SLOT_DS + 0x1a, Math.min(255, mem.u8(SLOT_DS + 0x1a) + robot.seeds));
      return {
        text: `“Where?” it asks. Anywhere, you tell it. It thinks about that for longer than it has thought about anything. Then it opens its chest, and from behind the thing that ticks it takes a small jar and puts it on the bench. “From before,” it says. “I was supposed to plant them.” It goes up the stairs one at a time, and out by the gate hall, and the last you see of it is a dark figure on a dune with the wind filling in its steps. In the jar there are ${robot.seeds} seedlings, dry as dust and still alive: they're in the station's store.${deed("robotFreed")}`,
      };
    case "sendIn":
      story(2 << 3);
      setJob(mem, null);
      return {
        text: "“It'll let me in,” it says. “It's been waiting for me to come.” The slab slides aside for it before it gets there. You hear the machine say something, kindly, in a voice you almost know. You don't hear the robot say anything. Then the hum climbs, and goes on climbing, until your teeth ache with it, and stops. When you look in, there's a heap of dark metal in the middle of the room, and there's already rust on it. You find one thing you know: the crystal of a laser gun, no bigger than a date stone. It's still warm.",
        broke: true,
      };
  }
}
const known = (mem: GameMemory) => (robotState(mem).memories.length === ORDER.length ? " On the way back to the workshop it walks slower. “I know what it wants now,” it says." : "");

/** It's back from what it was sent for. */
function report(mem: GameMemory, h: RobotHelp, rng: { rand(): number }, deed: (d: Deed) => string): string {
  const { robot } = h.rules;
  const job = robotState(mem).job;
  setJob(mem, null);
  if (job === "search") {
    const got = h.world ? findSpot(mem, h.world, rng) : null;
    if (!got) return "“It's all gone,” it says. “Where I knew something, there's sand.” It doesn't seem sad about it. It only says it twice.";
    h.world!.found = got.key;
    return `It has drawn it for you on the back of a weather chart, to scale. “${FIND_WORDS[got.kind]},” it says, “${squaresTo(got.x, got.y)} of ${got.home.name}. It was closer to the shore when I saw it last.” It's on your map on foot from there now, and it stays.`;
  }
  if (job === "water") {
    const trips = Math.min(7, robotState(mem).trips + 1);
    mem.set8(STORY, (mem.u8(STORY) & 0x1f) | (trips << 5));
    const how = [
      "“They threw stones,” it says. “Then they saw the water.”",
      "“A child touched my hand,” it says. “Its mother let it.”",
      "“They'd left bread out,” it says. “I didn't know what to do with it. I've put it on the bench.”",
      "“They have a name for me,” it says. It won't tell you which.",
      "“An old man walked with me for a day,” it says. “He asked me what the sea was like.”",
    ][(trips - 1) % 5];
    return `The casks are empty. ${how}${deed("robotWater")}`;
  }
  // the fortress
  const l = h.target;
  if (!l) return "“There was nobody there any more,” it says. “I stood in the courtyard for a while, and came back.”";
  const did = THINGS.map((t) => ({ t, n: smash(mem, l, t.i, pick(robot.breaks[t.key], rng)) })).filter((x) => x.n);
  const what = did.map(({ t, n }) => `${word(n)} ${n === 1 ? t.one : t.many}`);
  const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what[what.length - 1]}` : what[0];
  const done = list ? `“${list[0].toUpperCase()}${list.slice(1)},” it says. “At ${l.name}. They'll find out in the morning.”` : `“There was nothing left at ${l.name} to break,” it says. “I looked in every room.”`;
  if (rng.rand() % 100 >= robot.seen) return `${done} It puts a Harkonnen buckle on the bench, next to the tools, where it goes by size.`;
  mem.set8(BYTE, mem.u8(BYTE) & ~R_ARM);
  return `${done} It says it with its back half turned to you, and then you see why: the arm is gone, cut through at the joint. “One of them was awake,” it says. “I let him run.” It'll want another wing joint before it goes anywhere.`;
}
