/**
 * Rooms of the old station's west wing your people put back into use
 * (stationWest.ts; not in the original). Each takes a troop there, spice for
 * what has to be bought in the villages, and something of its own; from then
 * on it does your troops at the station good, every day they're there:
 *
 * - **the mess hall** (motivation): the stove in the kitchen has to be lit,
 *   and nobody sits down at a table that's still laid for nine dead people:
 *   second shift has to be off first (its tags on the board, Wen at rest).
 * - **the infirmary** (men, up to `full`): medicines out of the drying room.
 * - **the drill floor** (army skill): the crawler bay once the crawler's out
 *   of it, and a laser gun to practise with.
 * - **the seed school** (ecology skill): the drying room, and bulbs.
 * - **the chart room** (spice skill): the records office, once a troop has
 *   sorted a hundred years of paper, which takes days.
 *
 * It has to be people: the robot does the heavy work elsewhere, but it can't
 * make a room anybody would want to sit in.
 *
 * What's in use is a byte of the station's saved ones, so it goes with a
 * save. The good it does is counted by the game's days (`roomsWork`, called
 * as time passes in either tab): the day it was counted up to is saved too.
 */
import type { Deed } from "./deeds";
import { CREWS, crewsThere } from "./stationCrews";
import { refreshPopulations } from "./encounters";
import type { GameMemory } from "./memory";
import { robotHome } from "./robot";
import type { StationChoice } from "./station";
import { again, BULBS, closest, count, crew, crewMen, hands, kg, LASERS, later, list, pick, range, SELF, wait, workers } from "./stationHelp";
import { at, hasWest, isStationRooms, MEAL_AT, ROOM, SORT_AT, USED, USED_DAY, W_CRAWLER, W_LINE, W_REST } from "./stationLayout";
import type { StationRules } from "./stationRules";
import { freeEquipment } from "./travel";
import { allMotivationUp, motivationUp, skillUp } from "./troopWork";
import type { LocationRec } from "./world";

// ---- the byte: what's in use, and the steps towards it ----------------------

export const U_STOVE = 1;
export const U_MESS = 2;
export const U_SICK = 4;
export const U_DRILL = 8;
export const U_SCHOOL = 0x10;
export const U_CHARTS = 0x20;
export const U_HERBS = 0x40; // medicines picked in the drying room
export const U_SORTING = 0x80; // the papers are being sorted, or are

export const usedRooms = (mem: GameMemory) => mem.u8(at(USED));
export const inUse = (mem: GameMemory, bit: number) => (usedRooms(mem) & bit) !== 0;
const use = (mem: GameMemory, bit: number) => mem.set8(at(USED), usedRooms(mem) | bit);

export type UseChoiceId = "stove" | "places" | "meal" | "herbs" | "sickbay" | "drill" | "school" | "sort" | "charts";

/** The rooms that do your troops good, as they're called once they're in use. */
export const USES = [
  { bit: U_MESS, room: ROOM.mess, name: "mess hall" },
  { bit: U_SICK, room: ROOM.infirmary, name: "infirmary" },
  { bit: U_DRILL, room: ROOM.crawler, name: "drill floor" },
  { bit: U_SCHOOL, room: ROOM.drying, name: "seed school" },
  { bit: U_CHARTS, room: ROOM.records, name: "chart room" },
] as const;
const ANY = USES.reduce((n, u) => n | u.bit, 0);

// ---- the good they do, day by day ------------------------------------------

const MOTIVATION = 0x15;
const SKILL = 0x16; // spice, army, ecology
const MEN = 0x1a;
/** the game's day (DS:2 counts hours, 16 a day) */
const today = (mem: GameMemory) => (mem.u16(2) + 3) >> 4;
/** Days made up for at most when nobody was counting (a save played on without this tool). */
const CATCH_UP = 3;

/**
 * Time has passed: what the rooms in use did for the troops that are there.
 * True when something in the memory changed.
 */
export function roomsWork(mem: GameMemory, rules: StationRules): boolean {
  if (!isStationRooms(mem) || !(usedRooms(mem) & ANY)) return false;
  const stamp = (today(mem) + 1) & 0xffff;
  const was = mem.u16(at(USED_DAY));
  if (was === stamp) return false;
  mem.set16(at(USED_DAY), stamp);
  const gone = (stamp - was) & 0xfff;
  if (!was || gone > 0x800) return true;
  const r = rules.rooms;
  for (let day = Math.min(CATCH_UP, gone); day > 0; day--)
    for (const t of crew(mem)) {
      if (inUse(mem, U_MESS)) motivationUp(mem, t, r.mess);
      const men = mem.u8(t + MEN);
      if (inUse(mem, U_SICK) && men < r.full) mem.set8(t + MEN, Math.min(r.full, men + r.sick));
      for (const [bit, skill, by] of [[U_CHARTS, 0, r.charts], [U_DRILL, 1, r.drill], [U_SCHOOL, 2, r.school]] as const) {
        const now = mem.u8(t + SKILL + skill);
        if (inUse(mem, bit) && now < r.top) skillUp(mem, t, skill, Math.min(by, r.top - now));
      }
    }
  if (inUse(mem, U_SICK)) refreshPopulations(mem);
  return true;
}

/** What a room in use does, and how the troops there stand by now. */
function good(mem: GameMemory, rules: StationRules, bit: number): string {
  const r = rules.rooms;
  const here = crew(mem);
  const now = (off: number) => (here.length ? `: ${list(here.map((t) => String(mem.u8(t + off))))} now,` : "");
  switch (bit) {
    case U_MESS:
      return ` (Your troops here: motivation${now(MOTIVATION)} up by ${r.mess} every day.)`;
    case U_SICK:
      return ` (Your troops here: men${now(MEN)} ${r.sick} more every day until there are ${r.full}.)`;
    case U_DRILL:
      return ` (Your troops here: army skill${now(SKILL + 1)} up by ${r.drill} every day until it's ${r.top}.)`;
    case U_SCHOOL:
      return ` (Your troops here: ecology skill${now(SKILL + 2)} up by ${r.school} every day until it's ${r.top}.)`;
    default:
      return ` (Your troops here: spice skill${now(SKILL)} up by ${r.charts} every day until it's ${r.top}.)`;
  }
}

// ---- what the rooms are like in use ----------------------------------------

/** A room's page once it's in use (`text`), or null: it's as it was. */
export function usePage(mem: GameMemory, rules: StationRules, room: number): string | null {
  // (a troop's, or the ones who live there)
  const troop = crewMen(mem) > 0;
  const live = crewsThere(mem) !== 0;
  const people = troop || CREWS.some((c) => c.room === room && crewsThere(mem) & c.bit);
  switch (room) {
    case ROOM.kitchen:
      if (!inUse(mem, U_STOVE)) return null;
      return `The stove is lit, and the kitchen is warm for the first time in longer than anyone can count. One pot hangs over the fire, the smallest: any of the others would feed an army.${people ? " Somebody is always stirring it." : " It's been banked. There's nobody of yours here to cook for."} Down is the mess hall, and the low door on the left goes to the wash house.`;
    case ROOM.mess:
      if (!inUse(mem, U_MESS)) return null;
      return troop
        ? `You hear the mess hall before you see it. Every bench is full: spoons, elbows, somebody telling a story that gets longer every evening. On a shelf over the door stand nine cups, and nobody has ever taken one down by mistake.${good(mem, rules, U_MESS)}`
        : live
          ? `The ones who live here sit together at the end of one table, and the rest of the mess hall listens. Thirty cups hang in a row. On the shelf over the door stand nine, and nobody has ever taken one down by mistake.${good(mem, rules, U_MESS)}`
          : `The mess hall is swept, and the tables are scrubbed. Thirty cups hang in a row, upside down, and nine stand on the shelf over the door. There's no troop of yours here to sit down.${good(mem, rules, U_MESS)}`;
    case ROOM.infirmary:
      if (!inUse(mem, U_SICK)) return null;
      return `${people ? "Four beds, and two of them are taken. The lamp over the desk is lit and turned to the beds, the way Halloran had it, and there's a new hand in the day book: “Slept well. All of them.”" : "The infirmary is ready: clean blankets, full bottles, the lamp turned to the beds. There's nobody of yours here to be sick."}${good(mem, rules, U_SICK)}`;
    case ROOM.crawler:
      if (!inUse(mem, U_DRILL)) return null;
      return `${people ? "The bay rings. Where the crawler stood they've trodden the sand flat and drawn circles in it, and two at a time step in with knives of bent tin. The ones who are waiting count out loud." : "The hollow where the crawler stood has been trodden flat, with circles drawn in it, and a rack of tin knives stands by the wall. There's nobody to use them just now."}${good(mem, rules, U_DRILL)} There's a way to the left, and one down.`;
    case ROOM.drying:
      if (!inUse(mem, U_SCHOOL)) return null;
      return `${people ? "Orsi's flowers still hang in their rows, and under them stand trays of black soil, each with a green hair of something in it. They learn the labels by heart in here, aloud, like prayers." : "Trays of black soil stand under the rows of dried flowers, each with something green in it no longer than a fingernail. It wants people to look after it."}${good(mem, rules, U_SCHOOL)} A way leads on to the left, and one down.`;
    case ROOM.records:
      if (inUse(mem, U_CHARTS))
        return `${people ? "Charts hang from the floor to the ceiling, and every drawer is shut. Your people stand in front of them with their hands behind their backs, the way you'd look at water, and argue about sand." : "The records office is in order, and charts hang from the floor to the ceiling. There's nobody to read them just now."}${good(mem, rules, U_CHARTS)}`;
      if (inUse(mem, U_SORTING)) return wait(mem, SORT_AT) ? "The paper has gone from half of the floor. Where it was there are stacks, as high as your chest and as straight as walls, with paths between them." : "There isn't a sheet left on the floor. In the middle of it lies a roll as thick as a man, tied with string: “This is what they kept it all for,” somebody says.";
      return null;
  }
  return null;
}

// ---- what can be done ------------------------------------------------------

const c = (id: UseChoiceId, action: string, info: string, blocked: string | null = null): StationChoice => ({ id, action, info, blocked });
const NO_LIGHT = "there's no current: that's the west line, in the cabinet by the near tower";

/** People for it, and what it costs: why not, or null. */
function able(mem: GameMemory, rules: StationRules, cost = rules.rooms.spice): string | null {
  if (!hasWest(mem, W_LINE)) return NO_LIGHT;
  if (workers(mem, rules) < rules.crew) return robotHome(mem) ? `it takes ${rules.crew} men of yours: the robot can clear a room, but nobody would sit down in it` : hands(mem, rules);
  const have = mem.u16(0xa0) * 10;
  return have < cost ? `it takes ${kg(cost)}, and you have ${kg(have)}` : null;
}
const pay = (mem: GameMemory, cost: number) => mem.set16(0xa0, Math.max(0, mem.u16(0xa0) - Math.ceil(cost / 10)));
/** Where `n` of something free come from: the station's own store, else the closest sietch with enough. */
const from = (mem: GameMemory, item: number, n: number): LocationRec | null => (freeEquipment(mem, SELF.ds)[item] >= n ? SELF : closest(mem, (l) => freeEquipment(mem, l.ds)[item] >= n));
const bring = (mem: GameMemory, item: number, off: number, n: number) => {
  const l = from(mem, item, n)!;
  mem.set8(l.ds + off, mem.u8(l.ds + off) - n);
  return l.name ?? "the station's own store";
};

/** The choices a room has towards being used, and once it is. */
export function useChoices(mem: GameMemory, rules: StationRules, room: number): StationChoice[] {
  const r = rules.rooms;
  const cost = `${rules.crew} men and ${kg(r.spice)}`;
  switch (room) {
    case ROOM.kitchen:
      return inUse(mem, U_STOVE) ? [] : [c("stove", "LIGHT THE STOVE", `the mess hall can't do without it: ${cost}`, able(mem, rules))];
    case ROOM.mess: {
      if (!inUse(mem, U_MESS))
        return [
          c(
            "places",
            "CLEAR THE NINE PLACES",
            `your people could eat here: motivation up by ${r.mess} a day for every troop at the station`,
            !hasWest(mem, W_REST) ? "nobody will sit down where nine people are still expected: second shift has to come off first" : !inUse(mem, U_STOVE) ? "there's nothing to eat yet: the stove in the kitchen is cold" : able(mem, rules, 0),
          ),
        ];
      const days = wait(mem, MEAL_AT);
      return [c("meal", "SIT DOWN WITH THEM", `motivation up by ${range(r.meal)} for your troops here`, !crewMen(mem) ? "there's no troop of yours here to sit down with" : days ? `they've only just eaten with you, ${again(days)}` : null)];
    }
    case ROOM.infirmary:
      return inUse(mem, U_SICK)
        ? []
        : [c("sickbay", "OPEN THE INFIRMARY", `${r.sick} men more a day for every troop at the station, until it has ${r.full}: ${cost}`, !inUse(mem, U_HERBS) ? "what's in the bottles wouldn't last a week: it wants medicines, and those grew in the drying room" : able(mem, rules))];
    case ROOM.drying:
      return [
        ...(inUse(mem, U_HERBS) ? [] : [c("herbs", "PICK WHAT HEALS", "a list in Halloran's hand hangs by the door")]),
        ...(inUse(mem, U_SCHOOL)
          ? []
          : [c("school", "START A SEED SCHOOL", `ecology skill up by ${r.school} a day for every troop at the station: ${cost}, and ${count(r.seeds, "bulb")}`, able(mem, rules) ?? (from(mem, 6, r.seeds) ? null : `it takes ${count(r.seeds, "bulb")}, and no sietch on your map has that many to spare`))]),
      ];
    case ROOM.crawler:
      return inUse(mem, U_DRILL) || !hasWest(mem, W_CRAWLER)
        ? []
        : [c("drill", "MAKE A DRILL FLOOR", `army skill up by ${r.drill} a day for every troop at the station: ${cost}, and a laser gun`, able(mem, rules) ?? (from(mem, 3, 1) ? null : "it takes a laser gun to practise with, and no sietch on your map has one to spare"))];
    case ROOM.records: {
      if (inUse(mem, U_CHARTS)) return [];
      if (!inUse(mem, U_SORTING)) return [c("sort", "SORT THE PAPERS", `there may be something in them your people could use: ${cost}`, able(mem, rules))];
      const days = wait(mem, SORT_AT);
      return [c("charts", "HANG UP THE CHARTS", `spice skill up by ${r.charts} a day for every troop at the station`, days ? `they're still sorting: ${count(days, "more day")}` : null)];
    }
  }
  return [];
}

const MEALS = [
  "You take the end of a bench. Nobody gets up, and that's how you know it's all right. It's mostly dates.",
  "They make room without a word and push a bowl over. It's hot, it's brown, and they watch you until you've finished it.",
  "An old man at the end of the table asks whether it's true, what they say about water on your world. You tell them about rain. They laugh until they see that you mean it.",
  "They're in the middle of an argument about who snores, and they ask you to settle it. You've never been so careful with an answer.",
];

/** Do one of them (it isn't blocked): what happened, or null when it's something else. `hint`: a room that still has something small in it. */
export function useDo(mem: GameMemory, rules: StationRules, id: string, deed: (d: Deed) => string, rng: { rand(): number }, hint: string | null): string | null {
  const r = rules.rooms;
  /** it's in use from today on */
  const open = (bit: number, said: string) => {
    roomsWork(mem, rules);
    use(mem, bit);
    mem.set16(at(USED_DAY), (today(mem) + 1) & 0xffff);
    return `${said}${good(mem, rules, bit)}${deed("room")}`;
  };
  switch (id as UseChoiceId) {
    case "stove":
      pay(mem, r.spice);
      use(mem, U_STOVE);
      return "They go round it twice before anybody opens the door. Then somebody's grandmother's way of lighting a fire turns out to work on a stove from before the spice. The iron ticks, and stretches, and after a while a smell comes out of it that has nothing to do with rust. The stone loaf from the oven goes on the shelf: nobody wants to be the one who throws it out.";
    case "places": {
      const said = open(
        U_MESS,
        "They take their time over it. Each of the nine plates comes off the table with the tip of a knife, slowly, and somebody says the name that's scratched beside it. The cups they won't throw out: they put up a shelf for them over the door. Then the benches scrape, all of them at once, and there's a noise in the mess hall that hasn't been there since before the spice.",
      );
      if (r.word) allMotivationUp(mem, r.word);
      return `${said}${r.word ? ` Word of it gets round (motivation up by ${r.word} for every troop of yours).` : ""}`;
    }
    case "meal": {
      const n = pick(r.meal, rng);
      const first = !mem.u16(at(MEAL_AT));
      for (const t of crew(mem)) motivationUp(mem, t, n);
      later(mem, MEAL_AT, r.meals);
      const story = first ? "You take the end of a bench, and find a name under your hand, new, next to Wen's: “Usul”. Nobody says anything. Somebody pushes a bowl over." : MEALS[rng.rand() % MEALS.length];
      return `${story} Your troops here have more heart for it afterwards (motivation up by ${n}). ${hint ? `Before you get up somebody leans over: there's still something in ${hint}, they say, if you know where to look.` : "They've been into every corner of the wing by now, they say, and there's nothing left in it."}`;
    }
    case "herbs":
      use(mem, U_HERBS);
      return "Halloran's list and Orsi's labels use the same names. You go along the rows with it: this one for a fever, that one for the lungs, the grey one for people who can't sleep. Of the grey one there's hardly any left.";
    case "sickbay":
      pay(mem, r.spice);
      return open(U_SICK, "They beat the dust out of the blankets and boil everything that can be boiled, in water, a whole can of it, and nobody says a word. Orsi's bunches go into Halloran's bottles. Before the lamp is trimmed the first three have lain down, with things they'd been carrying about since the last fight.");
    case "drill": {
      pay(mem, r.spice);
      const where = bring(mem, 3, LASERS, 1);
      return open(U_DRILL, `They tread the hollow flat in an evening and draw the circles with a rope and a peg. The laser gun comes from ${where}, without its cell: it goes from hand to hand until everybody could take it apart in the dark. “Again,” somebody says. It's going to be the word you hear most in here.`);
    }
    case "school": {
      pay(mem, r.spice);
      const where = bring(mem, 6, BULBS, r.seeds);
      return open(U_SCHOOL, `The black soil comes down from the garden in cloaks, and the bulbs from ${where}. They cut them the way Orsi's cards say, as thin as a coin, and lay them out in trays. In the evening you hear them in there with the labels: what it was, where it grew, who found it.`);
    }
    case "sort":
      pay(mem, r.spice);
      use(mem, U_SORTING);
      later(mem, SORT_AT, r.sort);
      return `They sit down in the paper, in a ring, and begin. It will take them ${count(r.sort, "day")}: not for the reading, somebody says, but for the not stopping to read.`;
    case "charts":
      return open(U_CHARTS, "They cut the string, and it takes six of them to unroll it: a hundred years of charts of the sand, one over the other. Where it lies deep. Where it moves, and how fast. And in red, on every one of them, the places where the botanists' instruments had gone wrong and nobody ever found out why. You know why, and so does everybody else in the room.");
  }
  return null;
}

/** For the map's card: the rooms in use, and what's waiting. */
export function useStatus(mem: GameMemory): string[] {
  const on = USES.filter((u) => inUse(mem, u.bit)).map((u) => u.name);
  const out = on.length ? [`in use: ${list(on)}`] : [];
  if (inUse(mem, U_SORTING) && !inUse(mem, U_CHARTS)) {
    const days = wait(mem, SORT_AT);
    out.push(days ? `the papers sorted ${days === 1 ? "tomorrow" : `in ${days} days`}` : "the papers are sorted");
  }
  return out;
}
/** For the board in the quarters: what could be lived in again, or null when all of it is. */
export function useList(mem: GameMemory): string | null {
  const left: Record<number, string> = { [U_MESS]: "the mess hall", [U_SICK]: "the infirmary", [U_DRILL]: "the crawler bay", [U_SCHOOL]: "the drying room", [U_CHARTS]: "the records office" };
  const names = USES.filter((u) => !inUse(mem, u.bit)).map((u) => left[u.bit]);
  return names.length ? list(names) : null;
}
