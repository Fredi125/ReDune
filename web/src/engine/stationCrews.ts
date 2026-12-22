/**
 * The people who stay at the old station for good (station.ts; not in the
 * original): most of the work done there leaves something that has to be
 * looked after, so when a troop has done it a few of its men move in. They
 * come off the troop (+0x1A) and never go back to it.
 *
 * - They live in the room they look after: you see them at work there, and
 *   can talk to them (`WORKERS`, drawn by game/hdStation.ts and clicked in
 *   stationSpots.ts).
 * - They're hands like any others: the station's own work takes 30 men, those
 *   who live there counted (`workers`), so in the end it runs without a troop.
 * - What they look after is ready a day sooner (`sooner`): the pump, the
 *   weather room, the seedlings, the press, the signal room.
 *
 * Who has moved in is a word of the station's saved bytes (a bit for each
 * crew). When the troop there was too small, the robot did the work, or it was
 * done before there were crews, the room offers it afterwards (`stayChoice`).
 */
import { refreshPopulations } from "./encounters";
import type { GameMemory } from "./memory";
import type { StationChoice } from "./station";
import { count, crew } from "./stationHelp";
import { at, COUNTS, CREWS_AT, F_BLOOM, F2_MAIN, F2_PIPE, F2_PRESS, F2_STAIRS, has, has2, hasWest, M_BROKEN, MACHINE, picked, ROOM, W_BEDS, W_GUNS, W_HALL, W_MASTS, W_TOWER } from "./stationLayout";
import type { StationRules } from "./stationRules";
import { inUse, U_CHARTS, U_DRILL, U_SCHOOL, U_SICK, U_STOVE } from "./stationUse";

export type CrewId = "sweepers" | "mechanics" | "smiths" | "pumpmen" | "watchers" | "gardeners" | "guards" | "sentries" | "cooks" | "healers" | "masters" | "teachers" | "readers";

export interface Crew {
  id: CrewId;
  /** the thing in the room's picture they look after (stationSpots.ts) */
  at: string;
  bit: number;
  /** where they live */
  room: number;
  /** "mechanics", "mechanic" */
  names: string;
  name: string;
  /** the choice of the station's that leaves them there, and whether it's been done */
  job: string;
  done: (mem: GameMemory) => boolean;
  /** what they look after */
  keep: string;
  /** what's ready a day sooner with them there */
  sooner?: string;
  /** how they come to stay (`n`: how many, in words) */
  stay: (n: string) => string;
  /** …and what the room's page says of them from then on */
  page: (mem: GameMemory) => string;
}

export const CREWS: readonly Crew[] = [
  {
    id: "sweepers",
    at: "ribs",
    bit: 1,
    room: ROOM.gate,
    names: "sweepers",
    name: "sweeper",
    job: "digHall",
    done: (m) => hasWest(m, W_HALL),
    keep: "keep the sand out",
    stay: (n) => `${n} of them hang their cloaks on a rib and don't put them on again. Sand comes back, they say, and somebody has to be here when it does.`,
    page: () => "The sweepers are at it, as they are every morning: what the night has brought in goes out again by the gate, basket after basket.",
  },
  {
    id: "mechanics",
    at: "generator",
    bit: 2,
    room: ROOM.hangar,
    names: "mechanics",
    name: "mechanic",
    job: "main",
    done: (m) => has2(m, F2_MAIN),
    keep: "look after the generator",
    stay: (n) => `${n} of them stay with it. A generator is like a child, the oldest says: it's when you can't hear it that you have to get up.`,
    page: () => "The mechanics have moved in beside the generator, and one of them always has a hand on it.",
  },
  {
    id: "smiths",
    at: "press",
    bit: 4,
    room: ROOM.hangar,
    names: "smiths",
    name: "smith",
    job: "press",
    done: (m) => has2(m, F2_PRESS),
    keep: "keep the press warm",
    sooner: "the press",
    stay: (n) => `${n} of them stay with the press. It must never go quite cold, they've found out, and it doesn't like strangers.`,
    page: () => "At the press the smiths are filing something. It's never finished, and it's never the same thing.",
  },
  {
    id: "pumpmen",
    at: "pump",
    bit: 8,
    room: ROOM.cistern,
    names: "pump men",
    name: "pump man",
    job: "pipe",
    done: (m) => has2(m, F2_PIPE),
    keep: "look after the pump",
    sooner: "the pump",
    stay: (n) => `${n} of them stay down here. It takes a few nights until they can sleep beside that much water. After that, they say, they'll never sleep anywhere else.`,
    page: () => "The pump crew live down here now. Every evening they measure the lake with a knotted cord and write it down, to the breadth of a finger.",
  },
  {
    id: "watchers",
    at: "console",
    bit: 0x10,
    room: ROOM.weather,
    names: "weather watchers",
    name: "weather watcher",
    job: "masts",
    done: (m) => hasWest(m, W_MASTS),
    keep: "watch the weather",
    sooner: "the weather room",
    stay: (n) => `${n} of them bring up their bedrolls. One sleeps, one watches the dials, and one watches the sky, in case the dials are lying.`,
    page: (m) => (picked(m, MACHINE) === M_BROKEN ? "The weather watchers are still here. The dials are dead, so they watch the window, and they're right more often than the dials were." : "The weather watchers have moved in: two bedrolls under the charts, and a ledger with a line in it for every hour."),
  },
  {
    id: "gardeners",
    at: "beds",
    bit: 0x20,
    room: ROOM.garden,
    names: "gardeners",
    name: "gardener",
    job: "beds",
    done: (m) => hasWest(m, W_BEDS),
    keep: "look after the beds",
    sooner: "the seedlings",
    stay: (n) => `${n} of them don't get up again. They stay on their knees by the beds, and after a while somebody brings them their bread, and that's how it's settled.`,
    page: (m) => (has(m, F_BLOOM) ? "The gardeners have stopped whispering in here. Most of them." : hasWater(m) ? "The gardeners count the shoots every morning, aloud, and every morning somebody has to go out for a moment." : "The gardeners sit beside the beds and wait. They've sown already, as if the water were on its way."),
  },
  {
    id: "guards",
    at: "slits",
    bit: 0x40,
    room: ROOM.tower,
    names: "guards",
    name: "guard",
    job: "takeTower",
    done: (m) => hasWest(m, W_TOWER),
    keep: "hold the tower",
    sooner: "the signal room",
    stay: (n) => `${n} of them stay in the tower. A barricade makes good firewood, and from the window at the top you see everybody long before they see you.`,
    page: () => "Your guards hold the tower now: one on her feet by the steel door, and the others round a brazier with their backs to the wall.",
  },
  {
    id: "sentries",
    at: "pit",
    bit: 0x80,
    room: ROOM.shaft,
    names: "sentries",
    name: "sentry",
    job: "guns",
    done: (m) => hasWest(m, W_GUNS) || has2(m, F2_STAIRS),
    keep: "listen at the shaft",
    stay: (n) => `When the others go up again ${n.toLowerCase()} old ones stay sitting at the edge. Nobody told them to. They've let down a cord with a bell on it, as far as it would go.`,
    page: () => "An old sentry sits at the edge with his eyes shut, and holds the cord with the bell on it between two fingers.",
  },
  {
    id: "cooks",
    at: "fire",
    bit: 0x100,
    room: ROOM.kitchen,
    names: "cooks",
    name: "cook",
    job: "stove",
    done: (m) => inUse(m, U_STOVE),
    keep: "keep the fire in",
    stay: (n) => `${n} of them have taken their cloaks off and rolled their sleeves up, and it's clear to everybody else that they're to get out.`,
    page: () => "It has a cook now, and it has rules.",
  },
  {
    id: "healers",
    at: "beds",
    bit: 0x200,
    room: ROOM.infirmary,
    names: "healers",
    name: "healer",
    job: "sickbay",
    done: (m) => inUse(m, U_SICK),
    keep: "sit with the sick",
    stay: (n) => `${n} of them stay with the beds, and take turns at the lamp.`,
    page: () => "One of the healers is always up, whatever the hour.",
  },
  {
    id: "masters",
    at: "rings",
    bit: 0x400,
    room: ROOM.crawler,
    names: "drill masters",
    name: "drill master",
    job: "drill",
    done: (m) => inUse(m, U_DRILL),
    keep: "teach whoever comes",
    stay: (n) => `${n} old fighters move in beside the rack of knives. They've done enough walking, they say.`,
    page: () => "The drill master lives behind the rack, and he hears everything.",
  },
  {
    id: "teachers",
    at: "trays",
    bit: 0x800,
    room: ROOM.drying,
    names: "teachers",
    name: "teacher",
    job: "school",
    done: (m) => inUse(m, U_SCHOOL),
    keep: "look after the trays",
    stay: (n) => `${n} of them stay with the trays, and with the cards. They've begun to write new ones.`,
    page: () => "The teachers sleep under the drying racks, and smell of it.",
  },
  {
    id: "readers",
    at: "charts",
    bit: 0x1000,
    room: ROOM.records,
    names: "chart readers",
    name: "chart reader",
    job: "charts",
    done: (m) => inUse(m, U_CHARTS),
    keep: "read the charts",
    stay: (n) => `${n} of them can't be got away from it. They stay, and nobody is surprised.`,
    page: () => "The chart readers have put a bed in the last drawer row, and hardly use it.",
  },
];
const hasWater = (mem: GameMemory) => (mem.u8(at(COUNTS)) & 15) > 0;

/** Which crews have moved in (a bit each). */
export const crewsThere = (mem: GameMemory): number => mem.u16(at(CREWS_AT));
export const manned = (mem: GameMemory, id: CrewId): boolean => (crewsThere(mem) & CREWS.find((c) => c.id === id)!.bit) !== 0;
/** How many live at the station for good. */
export const living = (mem: GameMemory, rules: StationRules): number => CREWS.reduce((n, c) => n + (crewsThere(mem) & c.bit ? rules.crews[c.id] : 0), 0);
/** Days until something is ready again: one fewer when somebody looks after it. */
export const daysWith = (mem: GameMemory, rules: StationRules, id: CrewId, days: number): number => (days > 1 && manned(mem, id) ? Math.max(1, days - rules.crews.sooner) : days);

const WORDS = ["Nobody", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const word = (n: number) => WORDS[n] ?? String(n);
const MEN = 0x1a;
/** The troop there with the most men (or `t`), when it can spare `n` and still be one. */
function spare(mem: GameMemory, n: number, t?: number | null): number | null {
  const best = t ?? [...crew(mem)].sort((a, b) => mem.u8(b + MEN) - mem.u8(a + MEN))[0];
  return best !== undefined && best !== null && mem.u8(best + MEN) > n ? best : null;
}
const wanted = (mem: GameMemory, rules: StationRules, c: Crew) => rules.crews[c.id] > 0 && !(crewsThere(mem) & c.bit);

/** Some of a troop's men move in: what's said of it. */
function moveIn(mem: GameMemory, rules: StationRules, c: Crew, t: number): string {
  const n = rules.crews[c.id];
  const men = mem.u8(t + MEN);
  mem.set8(t + MEN, men - n);
  mem.set16(at(CREWS_AT), crewsThere(mem) | c.bit);
  refreshPopulations(mem);
  const all = living(mem, rules);
  return `${c.stay(word(n))} (${count(n, "man", "men")} of troop ${mem.u8(t)} ${n === 1 ? "lives" : "live"} here for good now: ${men} → ${men - n}${all > n ? `; ${all} in all` : ""}.)`;
}

/** What a job's choice says of the men it keeps, for its line in the bubble ("" when nobody stays). */
export function stayInfo(mem: GameMemory, rules: StationRules, job: string): string {
  const c = CREWS.find((x) => x.job === job);
  if (!c || !wanted(mem, rules, c) || spare(mem, rules.crews[c.id]) === null) return "";
  return `${count(rules.crews[c.id], "man stays", "men stay")} for good, to ${c.keep}`;
}

/** The job is done: whoever stays moves in, out of troop `t` (without: the biggest there). What's said, or "". */
export function afterJob(mem: GameMemory, rules: StationRules, job: string, t: number | null): string {
  const c = CREWS.find((x) => x.job === job);
  if (!c || !wanted(mem, rules, c) || !c.done(mem)) return "";
  const from = spare(mem, rules.crews[c.id], t);
  return from === null ? "" : ` ${moveIn(mem, rules, c, from)}`;
}

/** Done before there was anybody to stay: the room's own choice for it. */
export function stayChoice(mem: GameMemory, rules: StationRules, room: number): StationChoice[] {
  const c = staying(mem, rules, room);
  if (!c) return [];
  const n = rules.crews[c.id];
  const most = Math.max(0, ...crew(mem).map((t) => mem.u8(t + MEN)));
  return [
    {
      id: "stay",
      action: `LEAVE ${n} ${(n === 1 ? c.name : c.names).toUpperCase()}`,
      info: `${count(n, "man", "men")} of your troop here stay for good, to ${c.keep}${c.sooner ? `: ${c.sooner} ready a day sooner` : ""}, and they count for the station's work`,
      blocked: spare(mem, n) !== null ? null : most ? `the biggest troop here has ${count(most, "man", "men")}: too few to leave any behind` : "no troop of yours is here to leave anybody behind",
    },
  ];
}
/** The crew a room's `stay` is about, or null. */
export const staying = (mem: GameMemory, rules: StationRules, room: number): Crew | null => CREWS.find((x) => x.room === room && wanted(mem, rules, x) && x.done(mem)) ?? null;
export function stayDo(mem: GameMemory, rules: StationRules, room: number): string {
  const c = staying(mem, rules, room);
  const t = c ? spare(mem, rules.crews[c.id]) : null;
  return c && t !== null ? moveIn(mem, rules, c, t) : "";
}

/** What a room's page says of whoever lives there ("" when nobody does). */
export const crewPage = (mem: GameMemory, room: number): string =>
  CREWS.filter((c) => c.room === room && crewsThere(mem) & c.bit)
    .map((c) => ` ${c.page(mem)}`)
    .join("");
/** Who lives in a room: "6 mechanics and 4 smiths" (without the rules: "mechanics and smiths"). */
export function crewsIn(mem: GameMemory, rules: StationRules | null, room: number): string {
  const names = CREWS.filter((c) => c.room === room && crewsThere(mem) & c.bit).map((c) => (rules ? count(rules.crews[c.id], c.name, c.names) : c.names));
  return names.join(" and ");
}
/** For the board in the quarters: who lives here, and what nobody looks after yet. */
export function crewList(mem: GameMemory, rules: StationRules): string {
  const here = CREWS.filter((c) => crewsThere(mem) & c.bit).map((c) => count(rules.crews[c.id], c.name, c.names));
  const open = CREWS.filter((c) => wanted(mem, rules, c) && c.done(mem)).map((c) => c.names);
  return `${here.length ? ` Beside it, in chalk, who lives here: ${here.join(", ")}. That makes ${living(mem, rules)}.` : ""}${open.length ? ` Still wanted: ${open.join(", ")}.` : ""}`;
}

// ---- where you see them ----------------------------------------------------

/** Somebody at work in a room: their picture, where their feet are and how tall they are (the room's 320×152), and what they say. */
export interface Worker {
  crew: CrewId;
  /** their picture (HD/CREW/<pic>.PNG); `look`: the Fremen (HD/CHAR) who stands in until there is one */
  pic: string;
  look: number;
  x: number;
  feet: number;
  h: number;
  /** their picture turned round */
  flip?: boolean;
  /** how wide the picture is, of its height (for the pointer) */
  wide: number;
  /** what you point at ("" : a thing of theirs) */
  name: string;
  /** what they say, one after the other by the day */
  says: readonly string[];
}
export const WORKERS: readonly Worker[] = [
  {
    crew: "sweepers", pic: "SWEEPER", wide: 0.87, look: 0x0f, x: 124, feet: 123, h: 56, name: "a sweeper",
    says: ["“It's the same sand,” he says. “I know it by now. I carry it out, and it waits by the door.”", "He's swept round the edge of the clean plate, and left a hand's breadth. “It does that part itself,” he says, and doesn't look at it."],
  },
  { crew: "sweepers", pic: "CARRIER", wide: 0.48, look: 0x0e, x: 214, feet: 113, h: 50, name: "a boy with a basket", says: ["“Two hundred and six,” he says as he goes past. He's counting baskets. He began the day they moved in.", "He's whistling. When he sees you he stops, and you wish he hadn't."] },
  { crew: "mechanics", pic: "MECHANIC", wide: 0.7, look: 0x0f, x: 92, feet: 110, h: 34, name: "a mechanic", says: ["“Listen,” he says, and you do. You can't hear anything. “That's it,” he says. “That's how it should be.”", "He lays your hand on the casing. It's warm. “She likes you,” he says. He's quite serious."] },
  { crew: "smiths", pic: "SMITH", wide: 0.59, look: 0x0e, x: 186, feet: 122, h: 52, name: "a smith", says: ["“Stand back, Muad'Dib. It doesn't know who you are.” She turns the iron over, and it goes from orange to red.", "“Whoever built that press had bigger hands than I have,” she says. “Three fingers, I think.”"] },
  { crew: "mechanics", pic: "CAMP", wide: 2.04, look: -1, x: 140, feet: 111, h: 16, name: "their bedrolls", says: ["Three beds for six of them. The generator has to be listened to at night as well."] },
  { crew: "pumpmen", pic: "PUMPMAN", wide: 0.52, look: 0x0f, x: 183, feet: 131, h: 60, name: "a pump man", says: ["He holds up a hand: wait. Then he nods. “It breathes in at midnight,” he says. “All of it. By a finger.”", "“I was born in the deep desert,” he says. “I was forty before I saw a cupful in one place.” He doesn't look at the lake when he says it."] },
  { crew: "pumpmen", pic: "FILLER", wide: 0.96, look: 0x0e, x: 70, feet: 124, h: 36, name: "a girl with water skins", says: ["She doesn't spill a drop. Then she sees that you're watching, and spills one, and both of you look at where it fell.", "“My mother asked me what it sounds like,” she says. “I said, like people talking in the next room.”"] },
  { crew: "watchers", pic: "WATCHER", wide: 0.56, look: 0x0f, x: 178, feet: 121, h: 42, name: "a weather watcher", says: ["“Wind in the west,” he says without turning round. “It'll change its mind by noon.”", "He shows you the ledger. There's a line for every hour, and in one of them, last night, at three, only a question mark."] },
  { crew: "watchers", pic: "CAMP", wide: 2.04, look: -1, x: 96, feet: 118, h: 19, name: "their bedrolls", says: ["One of the beds is always warm. They take turns."] },
  { crew: "gardeners", pic: "GARDENER", wide: 0.67, look: 0x0e, x: 100, feet: 120, h: 40, name: "a gardener", says: ["“It wants to live,” she says. She sounds as if she were telling you off for something.", "She holds it out for you to smell. It smells of nothing at all, and then, a moment later, of rain."] },
  { crew: "gardeners", pic: "WATERER", wide: 0.48, look: 0x0f, x: 214, feet: 114, h: 52, name: "a gardener with a can", says: ["He walks as if the can were asleep. “Every drop has a name on it,” he says.", "“They laughed at my father for this,” he says. “He planted a stick, and watered it for nine years.” You ask what became of it. “It was a stick,” he says."] },
  { crew: "guards", pic: "GUARD", wide: 0.6, look: 0x0e, x: 74, feet: 114, h: 54, name: "a guard", says: ["“Nobody has gone in, and nobody has come out,” she says. “I wanted you to know that I check both.”", "She's looking at the steel door, not at you. “It's a good door,” she says. “I'd like to know what they thought it was for.”"] },
  { crew: "guards", pic: "LOOKOUT", wide: 1.35, look: 0x0f, x: 170, feet: 126, h: 42, name: "a guard off his watch", says: ["He moves over to make room for you at the fire. The leg of a Harkonnen chair is burning in it.", "“The lads they took prisoner still write to us,” he says. “One of them wants to know if he can come back.”"] },
  { crew: "sentries", pic: "SENTRY", wide: 0.92, look: 0x0f, x: 78, feet: 130, h: 36, name: "the sentry", says: ["“It hasn't rung,” he says, with his eyes shut. “It has pulled, though.”", "“How deep is it?” you ask. “It was three hundred arm's lengths when we let it down,” he says. “It's three hundred and two now.”"] },
  { crew: "cooks", pic: "COOK", wide: 0.54, look: 0x0e, x: 236, feet: 122, h: 69, name: "the cook", says: ["“It's Casque's kitchen,” she says. “I only cook in it.” She hits your hand with the ladle, not hard.", "“You're too thin,” she says to the Kwisatz Haderach, and that seems to be the end of it."] },
  { crew: "healers", pic: "HEALER", wide: 0.33, look: 0x0e, x: 76, feet: 140, h: 84, name: "the healer", says: ["“Slept well,” she says, “all of them,” and only later you notice that her eyes were on the door the whole time.", "She looks at the blue in your eyes the way other people look at a cut. “Does it hurt?” she asks. Nobody has ever asked you that."] },
  { crew: "masters", pic: "MASTER", wide: 0.36, look: 0x0f, x: 262, feet: 122, h: 66, name: "the drill master", says: ["“Again,” he says, to nobody in particular.", "He looks you up and down. “Who taught you to stand like that?” You tell him: Gurney Halleck. “Hm,” he says. It's the highest praise anybody has heard from him."] },
  { crew: "teachers", pic: "TEACHER", wide: 0.46, look: 0x0f, x: 70, feet: 140, h: 82, name: "the teacher", says: ["“This one is called saxifrage,” he says. “It breaks stones.” He looks at it, and at the wall, and you can see that he's working something out.", "“They ask me what the big ones are for,” he says. “Trees. I say, to sit under. They think I'm joking.”"] },
  { crew: "readers", pic: "READER", wide: 0.5, look: 0x0e, x: 112, feet: 136, h: 74, name: "a chart reader", says: ["“Here,” she says, and puts her finger on the empty desert. “They drew nothing here. They drew everything else. So what is it that they saw?”", "She has found the station on the oldest chart. It's drawn in the same ink as the rocks."] },
];
/** The ones at work in a room now. */
export const workersIn = (room: number, crews: number): Worker[] => {
  const here = new Set(CREWS.filter((c) => c.room === room && crews & c.bit).map((c) => c.id));
  return WORKERS.filter((w) => here.has(w.crew));
};
/** What one of them says today. */
export const workerSays = (mem: GameMemory, w: Worker): string => w.says[((mem.u16(2) + 3) >> 4) % w.says.length];
