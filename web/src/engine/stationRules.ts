/**
 * WORLD/EVENTS.JSON `station`: the old testing station's settings (station.ts),
 * apart from it so that the event rules (encounters.ts) can hold them.
 */
import type { CrewId } from "./stationCrews";

export interface StationRules {
  on: boolean;
  /** the GameStage from which it can be spotted from the air or heard of (1–0xFE) */
  from: number;
  /** a desert meeting's people tell you of it once that chapter has come */
  rumour: boolean;
  /** the smugglers' crates: laser guns and krys knives, from..to */
  lasers: [number, number];
  krys: [number, number];
  /** kg of spice to mend the old ornithopter */
  repair: number;
  /** water the pump sends to each of the two closest wind-traps, and days between two pumpings */
  water: [number, number];
  pump: number;
  /** days the vault's dial jams after a wrong sign */
  jam: number;
  /** what the vault holds: one of the three can be taken */
  vault: { atomics: number; weirding: number; bulbs: number };
  /** a storm: how many of a fortress's men it buries (%), and days between two uses of the weather room */
  storm: [number, number];
  weather: number;
  /** the garden: waterings until it blooms, then bulbs from..to every so many days */
  waterings: number;
  bulbs: [number, number];
  seeds: number;
  /** the satchel under the fallen wall plate in the gate hall: bulbs, from..to */
  satchel: [number, number];
  /** the shaft's stairs: from this GameStage Paul climbs them with his maker hooks (before it Stilgar or Chani must be with him; 0: anyone can) */
  climb: number;
  /** the worm's teeth: krys knives, from..to */
  teeth: [number, number];
  /** the blue water: motivation each of your troops there gains, from..to */
  blue: [number, number];
  /** a victory from the machine: how many of a garrison's men it sends into the desert (%), days between two, and after how many it can't be sealed or broken any more */
  victory: [number, number];
  ask: number;
  asks: number;
  /** breaking the machine: motivation every troop of yours gains */
  morale: number;
  /** the station's work: men of yours who must be there for it */
  crew: number;
  /** water down the third pipe: spice density the station's field gains, from..to; how much bigger the field gets; bulbs it takes; how often a worm comes (%) */
  flood: [number, number];
  field: number;
  feed: number;
  worm: number;
  /** the press: kg of spice for each piece, and days between two */
  press: { harvester: number; ornithopter: number; laser: number; weirding: number };
  work: number;
  robot: RobotRules;
  west: WestRules;
  rooms: RoomRules;
  gates: GateRules;
  crews: CrewRules;
}
/** Who stays at the station for good once a job is done (stationCrews.ts): how many men of the troop that did it (0: nobody), and how many days sooner is ready what they look after. */
export type CrewRules = Record<CrewId, number> & { sooner: number };
/** What a troop's training decides (stationGates.ts): fighters for the near tower and the shaft's guns, people who know plants for the storm masts, the garden's beds and the vault's mist. */
export interface GateRules {
  /** the army skill from which it can't go wrong (0: it never does) */
  tower: number;
  guns: number;
  /** …the ecology skill */
  masts: number;
  beds: number;
  air: number;
  /** how often it works with hardly any skill (%) */
  least: number;
  /** a failure: the troop's men lost (%), from..to, the motivation every troop there loses, and the days until they try again */
  lost: [number, number];
  morale: number;
  rest: number;
}
/** The wing's rooms put back into use (stationUse.ts): what they do for each of your troops at the station. */
export interface RoomRules {
  /** kg of spice each takes (the mess hall: its stove) */
  spice: number;
  /** a day: motivation (the mess hall), men until there are `full` (the infirmary), army / ecology / spice skill until it's `top` (the drill floor, the seed school, the chart room) */
  mess: number;
  sick: number;
  full: number;
  drill: number;
  school: number;
  charts: number;
  top: number;
  /** motivation every troop of yours gains when word of the mess hall gets round */
  word: number;
  /** sitting down with them: motivation, from..to, and days between two times */
  meal: [number, number];
  meals: number;
  /** days the papers take to sort, and bulbs the seed school takes */
  sort: number;
  seeds: number;
}
/** The west wing (stationWest.ts). */
export interface WestRules {
  /** the infirmary's medicines: men of the closest troop back on their feet, from..to */
  sick: [number, number];
  /** the signal room: days between two uses, and the motivation Paul's voice gives every troop of yours, from..to */
  signal: number;
  voice: [number, number];
  /** the little makers let down the third pipe: spice density the station gains, from..to */
  makers: [number, number];
  /** the lamp: men it brings in, from..to, and days between two times */
  lamp: [number, number];
  nights: number;
}
/** The robot once it's awake (robot.ts). */
export interface RobotRules {
  /** days it's away: searching, at a fortress, carrying water */
  search: [number, number];
  fortress: [number, number];
  water: number;
  /** trips with water that win charisma back (up to 7) */
  trips: number;
  /** what it breaks at the fortress, from..to; how often it's seen and loses its arm (%) */
  breaks: { lasers: [number, number]; ornithopters: [number, number]; harvesters: [number, number] };
  seen: number;
  /** motivation your troops at the station lose each time it does the work there instead of men */
  grudge: number;
  /** seedlings it leaves you when you let it go */
  seeds: number;
}
export const DEFAULT_STATION: StationRules = {
  on: true,
  from: 0x48,
  rumour: true,
  lasers: [2, 3],
  krys: [2, 3],
  repair: 500,
  water: [20, 35],
  pump: 3,
  jam: 2,
  vault: { atomics: 1, weirding: 3, bulbs: 10 },
  storm: [15, 30],
  weather: 4,
  waterings: 3,
  bulbs: [4, 6],
  seeds: 4,
  satchel: [1, 2],
  climb: 0x4f,
  teeth: [3, 5],
  blue: [20, 40],
  victory: [40, 60],
  ask: 5,
  asks: 3,
  morale: 15,
  crew: 30,
  flood: [30, 50],
  field: 30,
  feed: 2,
  worm: 25,
  press: { harvester: 400, ornithopter: 1000, laser: 400, weirding: 800 },
  work: 2,
  robot: { search: [3, 4], fortress: [4, 5], water: 2, trips: 5, breaks: { lasers: [2, 4], ornithopters: [1, 2], harvesters: [1, 2] }, seen: 20, grudge: 5, seeds: 10 },
  west: { sick: [10, 20], signal: 4, voice: [3, 6], makers: [15, 25], lamp: [10, 25], nights: 4 },
  rooms: { spice: 200, mess: 4, sick: 5, full: 200, drill: 3, school: 3, charts: 3, top: 63, word: 2, meal: [5, 10], meals: 2, sort: 3, seeds: 2 },
  gates: { tower: 32, guns: 48, masts: 32, beds: 48, air: 63, least: 25, lost: [10, 20], morale: 8, rest: 1 },
  crews: { sweepers: 4, mechanics: 6, smiths: 4, pumpmen: 5, watchers: 3, gardeners: 6, guards: 6, sentries: 2, cooks: 2, healers: 2, masters: 2, teachers: 2, readers: 2, sooner: 1 },
};
export const copyStation = (r: StationRules): StationRules => ({
  ...r,
  lasers: [...r.lasers],
  krys: [...r.krys],
  water: [...r.water],
  vault: { ...r.vault },
  storm: [...r.storm],
  bulbs: [...r.bulbs],
  satchel: [...r.satchel],
  teeth: [...r.teeth],
  blue: [...r.blue],
  victory: [...r.victory],
  flood: [...r.flood],
  press: { ...r.press },
  robot: { ...r.robot, search: [...r.robot.search], fortress: [...r.robot.fortress], breaks: { lasers: [...r.robot.breaks.lasers], ornithopters: [...r.robot.breaks.ornithopters], harvesters: [...r.robot.breaks.harvesters] } },
  west: { ...r.west, sick: [...r.west.sick], voice: [...r.west.voice], makers: [...r.west.makers], lamp: [...r.west.lamp] },
  rooms: { ...r.rooms, meal: [...r.rooms.meal] },
  gates: { ...r.gates, lost: [...r.gates.lost] },
  crews: { ...r.crews },
});

/** WORLD/EVENTS.JSON `station`: the settings that are right; the wrong ones are reported and keep their default. */
export function readStation(v: unknown, problems: string[]): StationRules {
  const r = copyStation(DEFAULT_STATION);
  if (v === undefined) return r;
  if (!v || typeof v !== "object" || Array.isArray(v)) {
    problems.push("station should be an object");
    return r;
  }
  const o = v as Record<string, unknown>;
  const int = (x: unknown, lo: number, hi: number): x is number => typeof x === "number" && Number.isInteger(x) && x >= lo && x <= hi;
  const flag = (k: "on" | "rumour") => {
    if (o[k] === undefined) return;
    if (typeof o[k] === "boolean") r[k] = o[k] as boolean;
    else problems.push(`station.${k} should be true or false`);
  };
  const num = (k: "from" | "repair" | "pump" | "jam" | "weather" | "waterings" | "seeds" | "climb" | "ask" | "asks" | "morale" | "crew" | "field" | "feed" | "worm" | "work", lo: number, hi: number) => {
    if (o[k] === undefined) return;
    if (int(o[k], lo, hi)) r[k] = o[k] as number;
    else problems.push(`station.${k} should be a whole number from ${lo} to ${hi}`);
  };
  const range = (k: "lasers" | "krys" | "water" | "storm" | "bulbs" | "satchel" | "teeth" | "blue" | "victory" | "flood", hi: number) => {
    const x = o[k];
    if (x === undefined) return;
    if (Array.isArray(x) && x.length === 2 && int(x[0], 0, hi) && int(x[1], 0, hi) && x[0] <= x[1]) r[k] = [x[0], x[1]];
    else problems.push(`station.${k} should be [from, to], whole numbers from 0 to ${hi}`);
  };
  flag("on");
  flag("rumour");
  num("from", 1, 0xfe);
  num("repair", 0, 100000);
  num("pump", 1, 1000);
  num("jam", 0, 1000);
  num("weather", 1, 1000);
  num("waterings", 1, 15);
  num("seeds", 1, 1000);
  range("lasers", 50);
  range("krys", 50);
  range("water", 250);
  range("storm", 100);
  range("bulbs", 50);
  num("climb", 0, 0xff);
  num("ask", 1, 1000);
  num("asks", 1, 15);
  num("morale", 0, 100);
  range("satchel", 50);
  range("teeth", 50);
  range("blue", 100);
  range("victory", 100);
  range("flood", 250);
  num("crew", 1, 255);
  num("field", 0, 250);
  num("feed", 0, 50);
  num("worm", 0, 100);
  num("work", 1, 1000);
  if (o.robot !== undefined) {
    const x = o.robot as Record<string, unknown> | null;
    const t = r.robot;
    const two = (v: unknown, hi: number, set: (v: [number, number]) => void, name: string) => {
      if (Array.isArray(v) && v.length === 2 && int(v[0], 0, hi) && int(v[1], v[0] as number, hi)) set([v[0] as number, v[1] as number]);
      else problems.push(`station.robot.${name} should be [from, to], whole numbers up to ${hi}`);
    };
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.robot should be an object");
    else
      for (const [k, v] of Object.entries(x)) {
        if (k === "search" || k === "fortress") two(v, 100, (n) => (t[k] = n), k);
        else if (k === "breaks") {
          if (!v || typeof v !== "object" || Array.isArray(v)) problems.push("station.robot.breaks should be an object");
          else
            for (const [b, n] of Object.entries(v as Record<string, unknown>))
              if (b in t.breaks) two(n, 50, (q) => (t.breaks[b as keyof typeof t.breaks] = q), `breaks.${b}`);
              else problems.push(`station.robot.breaks: unknown setting "${b}"`);
        } else if (k === "water" || k === "trips" || k === "seen" || k === "grudge" || k === "seeds") {
          const [lo, hi] = { water: [1, 100], trips: [0, 7], seen: [0, 100], grudge: [0, 100], seeds: [0, 100] }[k];
          if (int(v, lo, hi)) t[k] = v as number;
          else problems.push(`station.robot.${k} should be a whole number from ${lo} to ${hi}`);
        } else problems.push(`station.robot: unknown setting "${k}"`);
      }
  }
  if (o.west !== undefined) {
    const x = o.west as Record<string, unknown> | null;
    const t = r.west;
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.west should be an object");
    else
      for (const [k, v] of Object.entries(x)) {
        if (k === "sick" || k === "voice" || k === "makers" || k === "lamp") {
          const hi = { sick: 250, voice: 100, makers: 250, lamp: 250 }[k];
          if (Array.isArray(v) && v.length === 2 && int(v[0], 0, hi) && int(v[1], v[0] as number, hi)) t[k] = [v[0] as number, v[1] as number];
          else problems.push(`station.west.${k} should be [from, to], whole numbers up to ${hi}`);
        } else if (k === "signal" || k === "nights") {
          if (int(v, 1, 1000)) t[k] = v as number;
          else problems.push(`station.west.${k} should be a whole number from 1 to 1000`);
        } else problems.push(`station.west: unknown setting "${k}"`);
      }
  }
  if (o.rooms !== undefined) {
    const x = o.rooms as Record<string, unknown> | null;
    const t = r.rooms;
    const most: Record<Exclude<keyof RoomRules, "meal">, [number, number]> = { spice: [0, 100000], mess: [0, 100], sick: [0, 250], full: [1, 255], drill: [0, 95], school: [0, 95], charts: [0, 95], top: [1, 95], word: [0, 100], meals: [1, 1000], sort: [1, 1000], seeds: [0, 50] };
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.rooms should be an object");
    else
      for (const [k, v] of Object.entries(x)) {
        if (k === "meal") {
          if (Array.isArray(v) && v.length === 2 && int(v[0], 0, 100) && int(v[1], v[0] as number, 100)) t.meal = [v[0] as number, v[1] as number];
          else problems.push("station.rooms.meal should be [from, to], whole numbers up to 100");
        } else if (k in most) {
          const [lo, hi] = most[k as keyof typeof most];
          if (int(v, lo, hi)) t[k as keyof typeof most] = v as number;
          else problems.push(`station.rooms.${k} should be a whole number from ${lo} to ${hi}`);
        } else problems.push(`station.rooms: unknown setting "${k}"`);
      }
  }
  if (o.gates !== undefined) {
    const x = o.gates as Record<string, unknown> | null;
    const t = r.gates;
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.gates should be an object");
    else
      for (const [k, v] of Object.entries(x)) {
        if (k === "lost") {
          if (Array.isArray(v) && v.length === 2 && int(v[0], 0, 100) && int(v[1], v[0] as number, 100)) t.lost = [v[0] as number, v[1] as number];
          else problems.push("station.gates.lost should be [from, to], whole numbers up to 100");
        } else if (k in t) {
          const hi = k === "rest" ? 1000 : k === "least" || k === "morale" ? 100 : 95;
          if (int(v, 0, hi)) t[k as Exclude<keyof GateRules, "lost">] = v as number;
          else problems.push(`station.gates.${k} should be a whole number from 0 to ${hi}`);
        } else problems.push(`station.gates: unknown setting "${k}"`);
      }
  }
  if (o.crews !== undefined) {
    const x = o.crews as Record<string, unknown> | null;
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.crews should be an object");
    else
      for (const [k, v] of Object.entries(x)) {
        if (!(k in r.crews)) problems.push(`station.crews: unknown setting "${k}"`);
        else if (int(v, 0, 100)) r.crews[k as keyof CrewRules] = v as number;
        else problems.push(`station.crews.${k} should be a whole number from 0 to 100`);
      }
  }
  if (o.press !== undefined) {
    const x = o.press as Record<string, unknown> | null;
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.press should be an object");
    else
      for (const k of Object.keys(x)) {
        if (!(k in r.press)) problems.push(`station.press: unknown setting "${k}"`);
        else if (int(x[k], 0, 100000)) r.press[k as keyof typeof r.press] = x[k] as number;
        else problems.push(`station.press.${k} should be a whole number from 0 to 100000`);
      }
  }
  if (o.vault !== undefined) {
    const x = o.vault as Record<string, unknown> | null;
    if (!x || typeof x !== "object" || Array.isArray(x)) problems.push("station.vault should be an object");
    else
      for (const k of Object.keys(x)) {
        if (k !== "atomics" && k !== "weirding" && k !== "bulbs") problems.push(`station.vault: unknown setting "${k}"`);
        else if (int(x[k], 0, 50)) r.vault[k] = x[k] as number;
        else problems.push(`station.vault.${k} should be a whole number from 0 to 50`);
      }
  }
  for (const k of Object.keys(o)) if (!(k in DEFAULT_STATION)) problems.push(`station: unknown setting "${k}"`);
  return r;
}
