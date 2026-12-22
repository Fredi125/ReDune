/**
 * The old station's status board (not in the original): what every
 * instrument you've seen there is doing. For the strip and the board over the
 * game's picture (ui/StationBoard.tsx).
 *
 * It says nothing the rooms don't: whether something can be done now, and what
 * is in the way, comes from the room's own page (station.ts `roomPage`), the
 * days from the clocks in the station's bytes. A room you haven't been in
 * isn't on it at all, only counted.
 */
import type { GameMemory } from "./memory";
import { robotState } from "./robot";
import { roomPage, ROOM_NAMES, stationRoom, stationState, watered } from "./station";
import { crewsIn, living } from "./stationCrews";
import { type Trail, trailHere, trails } from "./stationGates";
import { crew, crewMen, wait } from "./stationHelp";
import {
  ASK_AT,
  GALLERY_AT,
  isDeepRoom,
  isWestRoom,
  hasWest,
  LAMP_AT,
  MEAL_AT,
  PRESS_AT,
  PUMP_AT,
  ROOM,
  SEEDS_AT,
  SIGNAL_AT,
  SORT_AT,
  STATION_ROOMS,
  TRY_AT,
  W_CALL,
  W_KEY,
  W_MAKERS,
  walked,
  WEATHER_AT,
} from "./stationLayout";
import type { StationRules } from "./stationRules";
import { inUse, U_CHARTS, U_DRILL, U_HERBS, U_MESS, U_SCHOOL, U_SICK, U_SORTING, U_STOVE } from "./stationUse";
import { FUSES, fusesFound, TAGS, tagsFound } from "./stationWest";

/**
 * An instrument's lamp:
 * `off` it doesn't work yet, something is missing; `wait` it needs days;
 * `ready` you can use it now; `on` it runs by itself; `gone` used up, broken
 * or shut for good.
 */
export type BoardLamp = "off" | "wait" | "ready" | "on" | "gone";
export interface BoardItem {
  id: string;
  name: string;
  lamp: BoardLamp;
  /** in a word or two */
  state: string;
  /** what it does, or what's in the way */
  about: string;
}
export interface BoardRoom {
  room: number;
  name: string;
  /** there's light in it; null: nothing there that could be lit */
  lit: boolean | null;
  items: BoardItem[];
  /** who lives in it for good, in words ("6 mechanics and 4 smiths"; "": nobody) */
  crew: string;
}
export type BoardPart = "upper" | "deep" | "west";
export interface StationBoard {
  /** the room you're in */
  here: number;
  /** the station's three lines, those you know of */
  power: BoardItem[];
  /** the rooms with something in them, by the part of the station, in the order you come to them */
  parts: { part: BoardPart; name: string; rooms: BoardRoom[] }[];
  /** what can be used now */
  ready: number;
  /** what comes next on each way through the station you've seen the start of, and the one to show first (stationGates.ts) */
  trails: Trail[];
  next: Trail | null;
  /** your people here, the best of them at fighting and with plants (their troop's skill, 0–95; 0: nobody), and the rooms you've been in */
  men: number;
  /** those who live here for good (stationCrews.ts) */
  living: number;
  army: number;
  ecology: number;
  known: number;
  rooms: number;
}

const PARTS: { part: BoardPart; name: string; rooms: number[] }[] = [
  { part: "upper", name: "Upper level", rooms: [ROOM.gate, ROOM.hangar, ROOM.cistern, ROOM.weather, ROOM.garden, ROOM.gallery, ROOM.vault] },
  { part: "deep", name: "Below", rooms: [ROOM.shaft, ROOM.wormHall, ROOM.machine, ROOM.robot] },
  {
    part: "west",
    name: "West wing",
    rooms: [ROOM.mess, ROOM.kitchen, ROOM.crossing, ROOM.tower, ROOM.signal, ROOM.lockers, ROOM.records, ROOM.infirmary, ROOM.drying, ROOM.crawler, ROOM.tanks, ROOM.sanded, ROOM.farTower, ROOM.lamp],
  },
];
/** Rooms no lamp was ever put in, or none that still works. */
const UNLIT: ReadonlySet<number> = new Set([ROOM.machine, ROOM.darkPassage, ROOM.farTower, ROOM.outerPassage, ROOM.wallPassage, ROOM.southCrossing, ROOM.sanded, ROOM.buried, ROOM.cell, ROOM.farCell, ROOM.garden]);

/** Whether a room's lamps burn: the upper level with the generator, the lower ones with the main line, the wing with its own. */
export function roomLit(mem: GameMemory, room: number): boolean | null {
  const s = stationState(mem);
  if (!s || room < 2 || UNLIT.has(room)) return null;
  if (room === ROOM.lamp) return s.lamp;
  if (isWestRoom(room)) return s.west;
  return isDeepRoom(room) || room === ROOM.gallery || room === ROOM.shaft ? s.main : s.power;
}

const short = (days: number) => (days <= 1 ? "tomorrow" : `${days} days`);
const cap = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const noArticle = (t: string) => t.replace(/^(the|a) /, "");
/** Shorter names, where the room's own is too long for a line. */
const NAMES: Record<number, string> = { [ROOM.garden]: "Garden", [ROOM.tower]: "Near tower", [ROOM.farTower]: "Far tower" };
/** One of the station's lines: it carries current or it doesn't, whatever could be done about it. */
const current = (i: BoardItem): BoardItem => (i.lamp === "on" ? i : { ...i, lamp: "off" });

export function stationBoard(mem: GameMemory, rules: StationRules): StationBoard | null {
  const here = stationRoom(mem);
  const s = stationState(mem);
  if (here === null || !s) return null;
  const pages = new Map<number, ReturnType<typeof roomPage>>();
  const choice = (room: number, id: string) => {
    if (!pages.has(room)) pages.set(room, roomPage(mem, rules, room));
    return pages.get(room)?.choices.find((c) => c.id === id) ?? null;
  };
  const it = (id: string, name: string, lamp: BoardLamp, state: string, about = ""): BoardItem => ({ id, name, lamp, state, about: about && cap(about) });
  /** One of a room's choices: ready, or the days it needs, or `not` and what's in the way. */
  const by = (id: string, name: string, room: number, choices: string | string[], not: string, days = 0, ready = "ready"): BoardItem => {
    const all = [choices].flat().map((c) => choice(room, c)).filter((c) => c !== null);
    const can = all.find((c) => !c.blocked);
    if (can) return it(id, name, "ready", ready, can.info);
    return days ? it(id, name, "wait", short(days), all[0]?.blocked ?? "") : it(id, name, "off", not, all[0]?.blocked ?? all[0]?.info ?? "");
  };

  /** a gate a troop tries: how often it would work */
  const attempt = (id: string, name: string, room: number, not: string): BoardItem => {
    const c = choice(room, id);
    const i = by(id, name, room, id, not, wait(mem, TRY_AT));
    return i.lamp === "ready" && c?.odds !== undefined ? { ...i, state: `${c.odds} %` } : i;
  };

  const items = (room: number): BoardItem[] => {
    switch (room) {
      case ROOM.gate:
        return s.hall ? [] : [by("sand", "Sand", room, "digHall", "up to the roof", 0, "can be dug out")];
      case ROOM.crossing:
        return s.tower ? [] : [attempt("takeTower", "Barricade", room, "Harkonnens")];
      case ROOM.hangar:
        return [
          s.power ? it("generator", "Generator", "on", "running", "light on the upper level, and current for the pump, the masts and the workshop") : by("generator", "Generator", room, ["harvester", "orni"], "dead", 0, "wants a cell"),
          ...(!s.power ? [] : [s.main ? it("main", "Main line", "on", "coupled", "light and current for everything below the gallery") : by("main", "Main line", room, "main", "cut", 0, "can be coupled")]),
          ...(!s.main ? [] : [s.press ? by("press", "Press", room, ["makeHarvester", "makeOrni", "makeLaser", "makeWeirding"], "idle", wait(mem, PRESS_AT)) : by("press", "Press", room, "press", "no cutting head", 0, "can be set up")]),
          choice(room, "mend") ? by("orni", "Old orni", room, "mend", "broken wing", 0, "can be mended") : it("orni", "Old orni", "on", "yours", "it was mended, and it's outside with the others"),
        ];
      case ROOM.cistern: {
        const days = wait(mem, PUMP_AT);
        const n = watered(mem);
        return [
          by("pump", "Pump", room, "pump", s.power ? "idle" : "no current", s.power ? days : 0),
          n >= rules.waterings ? it("pipe2", "Second pipe", "on", "open", "the garden has all the water it can hold") : by("pipe2", "Second pipe", room, "garden", n ? `${n} of ${rules.waterings}` : s.power ? "shut" : "no current", s.power && n ? days : 0, `ready, ${n} of ${rules.waterings}`),
          ...(!s.power ? [] : [s.pipe ? by("pipe3", "Third pipe", room, "flood", "idle", days) : by("pipe3", "Third pipe", room, "pipe", "choked", 0, "can be cleared")]),
        ];
      }
      case ROOM.weather: {
        const dead = s.machine === 3;
        return [
          dead ? it("masts", "Storm masts", "gone", "dead", "what leaned on the storms was the machine") : !s.masts ? attempt("masts", "Storm masts", room, "all say storm") : by("masts", "Storm masts", room, ["storm", "sands"], "nothing to do", wait(mem, WEATHER_AT)),
          choice(room, "shutter") ? by("shutter", "Shutter", room, "shutter", "storm-locked", 0, "can be raised") : it("shutter", "Shutter", "on", "up", "the garden is behind it"),
        ];
      }
      case ROOM.garden: {
        const n = watered(mem);
        if (s.bloom) return [by("garden", "Seedlings", room, "seeds", "nowhere to go", wait(mem, SEEDS_AT))];
        if (!s.beds && !n) return [attempt("beds", "Beds", room, "salt and roots")];
        return [it("garden", "Beds", "off", n ? `watered ${n} of ${rules.waterings}` : "dry", "they want water: the second pipe in the cistern comes up here")];
      }
      case ROOM.gallery: {
        const jam = wait(mem, GALLERY_AT);
        return [
          ...(s.seeker && !s.main && !s.stairs ? [it("gate", "Gate at its end", "off", "no current", "it wants the main line, and that's coupled in the hangar")] : []),
          s.seeker ? it("seeker", "Hunter-seeker", "gone", "dealt with", "nothing hangs in the air here any more") : it("seeker", "Hunter-seeker", jam ? "wait" : "off", jam ? "seeker awake" : "guarded", jam ? "it goes back to its slot by tomorrow" : "it guards the way down"),
          ...(!s.seeker
            ? []
            : [
                s.vault === "emptied"
                  ? it("dial", "Vault door", "gone", "shut for good", "it gave up one crate, and that was the bargain")
                  : s.vault === "open"
                    ? it("dial", "Vault door", "on", "open", "the seed vault is on the right")
                    : jam
                      ? it("dial", "Vault door", "wait", "jammed", `the lock lets go ${jam <= 1 ? "tomorrow" : `in ${jam} days`}`)
                      : it("dial", "Vault door", "ready", "four signs", "one of them opens it: the logbook in the quarters knows which"),
              ]),
        ];
      }
      case ROOM.vault:
        if (!s.air && s.vault !== "emptied") return [attempt("air", "Mist", room, "knee-deep")];
        return [s.vault === "emptied" ? it("crates", "Crates", "gone", "two left", "nobody will lift them: the wire is tight") : it("crates", "Crates", "ready", "one is yours", "seed cases, weirding modules or atomics")];
      case ROOM.shaft:
        if (!s.guns) return [attempt("guns", "Two guns", room, "awake")];
        return [s.stairs ? it("stairs", "Stairs", "on", "climbed", "the way down to the worm hall") : { ...by("stairs", "Stairs", room, "stairs", "too steep", 0, "to be climbed"), ...(choice(room, "stairs")?.blocked ? {} : { about: "The only way further down" }) }];
      case ROOM.wormHall:
        return [
          s.teeth ? it("teeth", "Worm's teeth", "gone", s.teeth === 1 ? "taken" : "at rest", s.teeth === 1 ? "krys knives now; the Fremen haven't forgotten" : "in the sand, as the Fremen would") : it("teeth", "Worm's teeth", "ready", "on their rack", "take them, or lay them to rest"),
          s.blue ? it("blue", "Blue water", "gone", "shared", "the vessels are empty") : by("blue", "Blue water", room, "blue", "left in a basin"),
        ];
      case ROOM.machine:
        if (s.machine >= 2) return [it("machine", "The machine", "gone", s.machine === 2 ? "sealed in" : "broken", s.machine === 2 ? "its door is shut for good" : "nobody is counting you")];
        return [by("machine", "The machine", room, "ask", "listening", wait(mem, ASK_AT), "waiting")];
      case ROOM.robot: {
        const r = robotState(mem);
        const parts = s.robot;
        if (r.end) return [it("robot", "Robot", "gone", r.end === "free" ? "let go" : "gone in", r.end === "free" ? "it walked out into the desert" : "it went in to the machine and didn't come back")];
        if (r.job) return [r.days ? it("robot", "Robot", "wait", `out, ${short(r.days)}`, "it's on a job") : it("robot", "Robot", "ready", "is back", "ask it what it found")];
        if (parts < 3) return [by("robot", "Robot", room, ["heart", "arm", "eye"], r.awake ? "wants an arm" : `${parts} of 3 parts`, 0, r.awake ? "wants an arm" : `${parts} of 3 parts`)];
        return [it("robot", "Robot", "ready", "waiting", "it's waiting to be told what to do")];
      }
      case ROOM.kitchen:
        return [inUse(mem, U_STOVE) ? it("stove", "Stove", "on", "stove lit", "the mess hall can eat") : by("stove", "Stove", room, "stove", "stove cold", 0, "stove can be lit")];
      case ROOM.mess:
        return [
          inUse(mem, U_MESS)
            ? { ...by("mess", "Tables", room, "meal", "empty", crewMen(mem) ? wait(mem, MEAL_AT) : 0, "come and eat"), ...((crewMen(mem) ? wait(mem, MEAL_AT) : living(mem, rules)) ? { lamp: "on" as const, state: "in use" } : {}) }
            : by("mess", "Tables", room, "places", "laid for nine", 0, "can be cleared"),
        ];
      case ROOM.tower:
        return [s.west ? it("fuses", "Fuse cabinet", "on", "line on", "light in this wing, and its steel doors") : by("fuses", "Fuse cabinet", room, "fuses", `${fusesFound(mem)} of ${FUSES.length} fuses`, 0, "fuses fit")];
      case ROOM.signal:
        if (!s.west) return [it("signal", "Transmitter", "off", "no current", "that's the west line, in the cabinet at the foot of the tower")];
        return [hasWest(mem, W_CALL) ? by("signal", "Transmitter", room, ["listen", "speak"], "silent", wait(mem, SIGNAL_AT)) : it("signal", "Transmitter", "ready", "calling", "it's still sending an old call")];
      case ROOM.lockers:
        return [hasWest(mem, W_KEY) ? it("tags", "Tag board", "on", "board full", "the far tower's gate is open") : by("tags", "Tag board", room, "tags", `${tagsFound(mem)} of ${TAGS.length} tags`, 0, "hang them up")];
      case ROOM.records:
        if (inUse(mem, U_CHARTS)) return [it("papers", "Charts", "on", "in use", `spice skill up by ${rules.rooms.charts} a day for every troop here`)];
        return [inUse(mem, U_SORTING) ? by("papers", "Papers", room, "charts", "being sorted", wait(mem, SORT_AT), "sorted") : by("papers", "Papers", room, "sort", "not sorted", 0, "can be sorted")];
      case ROOM.infirmary:
        return [inUse(mem, U_SICK) ? it("sick", "Beds", "on", "in use", `${rules.rooms.sick} men more a day for every troop here, until it has ${rules.rooms.full}`) : by("sick", "Beds", room, "sickbay", "closed", 0, "can be opened")];
      case ROOM.drying:
        return [
          ...(inUse(mem, U_HERBS) ? [] : [by("herbs", "Medicines", room, "herbs", "on their strings", 0, "to be picked")]),
          inUse(mem, U_SCHOOL) ? it("school", "Seed school", "on", "in use", `ecology skill up by ${rules.rooms.school} a day for every troop here`) : by("school", "Seed trays", room, "school", "empty", 0, "can be filled"),
        ];
      case ROOM.crawler:
        if (!s.crawler) return [by("crawler", "Crawler", room, "crawler", "crawler buried", 0, "can be dug out")];
        return [inUse(mem, U_DRILL) ? it("drill", "Drill floor", "on", "in use", `army skill up by ${rules.rooms.drill} a day for every troop here`) : by("drill", "Drill floor", room, "drill", "no drill floor", 0, "drill floor wanted")];
      case ROOM.tanks:
        return [hasWest(mem, W_MAKERS) ? it("makers", "Tanks", "gone", "empty", "what lived in them is in the deep sand now") : by("makers", "Little makers", room, "makers", "something alive", 0, "can be let go")];
      case ROOM.sanded:
        return [s.dug ? it("sand", "Sand", "on", "dug through", "the passage goes on, all the way") : by("sand", "Sand", room, "dig", "full of sand", 0, "can be dug out")];
      case ROOM.farTower:
        return [hasWest(mem, W_KEY) ? it("gate", "Stair gate", "on", "open", "the stair goes up to the lamp") : it("gate", "Stair gate", "off", "locked", "its key hangs behind the tag board in the locker room")];
      case ROOM.lamp:
        if (!s.lamp) return [by("lamp", "Signal lamp", room, "lens", "lamp cracked", 0, "can be mended")];
        return [wait(mem, LAMP_AT) ? it("lamp", "Signal lamp", "on", "burning", "nobody has seen it yet") : by("lamp", "Signal lamp", room, "bringIn", "burning", 0, "somebody saw it")];
    }
    return [];
  };

  const parts = PARTS.map(({ part, name, rooms }) => ({
    part,
    name,
    // (the sanded passage's sand is the buried one's too: whichever side you've seen)
    rooms: rooms
      .filter((r) => walked(mem, r) || (r === ROOM.sanded && walked(mem, ROOM.buried)))
      .map((room): BoardRoom => ({ room, name: NAMES[room] ?? cap(noArticle(ROOM_NAMES[room])), lit: roomLit(mem, room), items: items(room), crew: crewsIn(mem, rules, room) }))
      .filter((r) => r.items.length > 0 || r.crew),
  })).filter((p) => p.rooms.length);
  const item = (room: number, id: string) => parts.flatMap((p) => p.rooms).find((r) => r.room === room)?.items.find((i) => i.id === id);
  const all = trails(mem, rules, (room, ...ids) => ids.some((id) => choice(room, id)?.blocked === null));
  const best = (skill: number) => Math.max(0, ...crew(mem).map((t) => mem.u8(t + 0x16 + skill)));
  const known = Array.from({ length: STATION_ROOMS - 1 }, (_, i) => i + 2).filter((r) => walked(mem, r));
  return {
    here,
    power: [
      item(ROOM.hangar, "generator") ? current({ ...item(ROOM.hangar, "generator")!, id: "power", name: "Power" }) : it("power", "Power", s.power ? "on" : "off", s.power ? "running" : "dead", s.power ? "" : "no lamp burns anywhere: there must be a generator somewhere"),
      ...[item(ROOM.hangar, "main")].filter((x) => x !== undefined).map(current),
      ...[item(ROOM.tower, "fuses")].filter((x) => x !== undefined).map((x) => current({ ...x, id: "west", name: "West line" })),
    ],
    parts,
    ready: parts.reduce((n, p) => n + p.rooms.reduce((k, r) => k + r.items.filter((i) => i.lamp === "ready").length, 0), 0),
    trails: all,
    next: trailHere(all, here),
    men: crewMen(mem),
    living: living(mem, rules),
    army: best(1),
    ecology: best(2),
    known: known.length,
    rooms: STATION_ROOMS - 1,
  };
}
