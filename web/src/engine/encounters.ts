/**
 * Meetings in the desert (the rebuilt game only, not in the original).
 *
 * A profile's `WORLD/EVENTS.JSON` turns them on and tunes them. The first
 * one: **stray Fremen**. Walking in the desert you may come upon a band of
 * Fremen in need; you give them water (it isn't counted, nothing is needed),
 * and they offer to join the troop at the nearest sietch: ACCEPT adds 25–75
 * people to the nearest Fremen troop (+0x1A, up to 255), which the game's own
 * save keeps, so the original plays on with the bigger troop.
 *
 * ```json
 * { "strayFremen": { "on": true, "chance": 0.05, "after": 10, "troops": [25, 75], "everyHours": 16 } }
 * ```
 *
 * `chance` is per step out there, from the `after`-th step since you left a
 * place, and they're met at most once every `everyHours` hours of game time
 * (16 = a day). `text` can replace any of the lines (`{place}`, `{n}`,
 * `{before}`, `{after}` are filled in).
 */
import type { DesertStep } from "./desert";
import { cellsTo, position } from "./desert";
import type { GameMemory } from "./memory";
import { random } from "./random";
import type { ViewFigure } from "./scene";
import { addPopulation, allTroops, isFremen, MAX_POPULATION, type Troop, TROOP_BASE, TROOP_COUNT, TROOP_SIZE } from "./troops";
import { isPackPlace, type WorldMap } from "./travel";

export const EVENTS_PATH = "WORLD/EVENTS.JSON";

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
}

export interface StrayFremenRules {
  on: boolean;
  /** the chance a step brings them, 0..1 */
  chance: number;
  /** not before this many steps since you left a place */
  after: number;
  /** how many join: from, to */
  troops: [number, number];
  /** at most once every this many hours of game time */
  everyHours: number;
  text: StrayFremenText;
}

export interface EventRules {
  strayFremen: StrayFremenRules;
}

export const STRAY_FREMEN_TEXT: StrayFremenText = {
  meet: "Among the dunes you come upon a band of Fremen, lost and close to death: their stillsuits are torn and their water is gone.",
  thanks: "Water is life, and you have shared yours. We owe you a water debt. Let us go to {place} and join the troop there: we will work and fight at your side.",
  thanksAlone: "Water is life, and you have shared yours. We owe you a water debt, and our sietch will hear of it.",
  joined: "{n} Fremen join the troop at {place}: {before} → {after}.",
  refused: "They thank you again and walk off into the dunes, towards their sietch.",
  left: "You walk on and leave them to the desert.",
};

export const DEFAULT_EVENTS: EventRules = {
  strayFremen: { on: false, chance: 0.05, after: 10, troops: [25, 75], everyHours: 16, text: STRAY_FREMEN_TEXT },
};

/** The rules the Play tab's switch writes: stray Fremen on, everything else as by default. */
export const withStrayFremen = (r: EventRules, on: boolean): EventRules => ({ ...r, strayFremen: { ...r.strayFremen, on } });

/** Read WORLD/EVENTS.JSON; what's wrong in it is reported and left at the default. */
export function parseEventRules(text: string): { rules: EventRules; problems: string[] } {
  const problems: string[] = [];
  const d = DEFAULT_EVENTS.strayFremen;
  const out: StrayFremenRules = { ...d, troops: [...d.troops], text: { ...d.text } };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch (e) {
    return { rules: DEFAULT_EVENTS, problems: [`${EVENTS_PATH} isn't valid JSON: ${(e as Error).message}`] };
  }
  const top = json && typeof json === "object" && !Array.isArray(json) ? (json as Record<string, unknown>) : null;
  if (!top) return { rules: DEFAULT_EVENTS, problems: [`${EVENTS_PATH} should be an object like { "strayFremen": { "on": true } }`] };
  for (const k of Object.keys(top)) if (k !== "strayFremen") problems.push(`${EVENTS_PATH}: unknown event "${k}" (known: strayFremen)`);
  const s = top.strayFremen;
  if (s !== undefined) {
    if (!s || typeof s !== "object" || Array.isArray(s)) problems.push(`${EVENTS_PATH}: strayFremen should be an object`);
    else {
      const o = s as Record<string, unknown>;
      const num = (k: string, lo: number, hi: number, int: boolean): number | null => {
        if (o[k] === undefined) return null;
        const v = o[k];
        if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi || (int && !Number.isInteger(v))) {
          problems.push(`strayFremen.${k} should be ${int ? "a whole number" : "a number"} from ${lo} to ${hi}`);
          return null;
        }
        return v;
      };
      if (o.on !== undefined) {
        if (typeof o.on === "boolean") out.on = o.on;
        else problems.push("strayFremen.on should be true or false");
      }
      out.chance = num("chance", 0, 1, false) ?? out.chance;
      out.after = num("after", 0, 10000, true) ?? out.after;
      out.everyHours = num("everyHours", 0, 100000, true) ?? out.everyHours;
      if (o.troops !== undefined) {
        const t = o.troops;
        if (Array.isArray(t) && t.length === 2 && t.every((v) => Number.isInteger(v) && v >= 1 && v <= MAX_POPULATION) && (t[0] as number) <= (t[1] as number))
          out.troops = [t[0] as number, t[1] as number];
        else problems.push(`strayFremen.troops should be [from, to], whole numbers from 1 to ${MAX_POPULATION}`);
      }
      if (o.text !== undefined) {
        if (!o.text || typeof o.text !== "object" || Array.isArray(o.text)) problems.push("strayFremen.text should be an object of lines");
        else
          for (const [k, v] of Object.entries(o.text as Record<string, unknown>)) {
            if (!(k in STRAY_FREMEN_TEXT)) problems.push(`strayFremen.text: unknown line "${k}" (known: ${Object.keys(STRAY_FREMEN_TEXT).join(", ")})`);
            else if (typeof v !== "string" || !v.trim()) problems.push(`strayFremen.text.${k} should be some text`);
            else out.text[k as keyof StrayFremenText] = v;
          }
      }
      for (const k of Object.keys(o))
        if (!["on", "chance", "after", "troops", "everyHours", "text"].includes(k)) problems.push(`strayFremen: unknown setting "${k}"`);
    }
  }
  return { rules: { strayFremen: out }, problems };
}

/** WORLD/EVENTS.JSON for these rules (only the text lines that differ from the default). */
export function eventRulesJson(r: EventRules): string {
  const s = r.strayFremen;
  const text: Partial<StrayFremenText> = {};
  for (const k of Object.keys(STRAY_FREMEN_TEXT) as (keyof StrayFremenText)[]) if (s.text[k] !== STRAY_FREMEN_TEXT[k]) text[k] = s.text[k];
  const o: Record<string, unknown> = { on: s.on, chance: s.chance, after: s.after, troops: s.troops, everyHours: s.everyHours };
  if (Object.keys(text).length) o.text = text;
  return JSON.stringify({ strayFremen: o }, null, 2) + "\n";
}

/** What the meetings remember (not saved: reopening a save starts afresh). */
export interface EventState {
  /** the game time (DS:2) of the last meeting */
  lastMet: number | null;
}
export const newEventState = (): EventState => ({ lastMet: null });

export interface Encounter {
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
}

const fill = (t: string, v: Record<string, string | number>) => t.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));

/** After a step out there: do you meet anyone? (Not on a step that took you in, showed the sun, or ended in a collapse.) */
export function rollEncounter(
  mem: GameMemory,
  step: DesertStep,
  rules: EventRules,
  state: EventState,
  rng: { rand(): number } = random,
): Encounter | null {
  const r = rules.strayFremen;
  if (!r.on || r.chance <= 0 || step.entered || step.rescued || step.sun) return null;
  if (step.steps < r.after) return null;
  const now = mem.u16(2);
  if (state.lastMet !== null && now - state.lastMet < r.everyHours && now >= state.lastMet) return null;
  if (rng.rand() % 10000 >= Math.round(r.chance * 10000)) return null;
  state.lastMet = now;
  const [lo, hi] = r.troops;
  const bonus = lo + (rng.rand() % (hi - lo + 1));
  return { kind: "strayFremen", stage: "met", bonus, figures: strayFigures(bonus), troop: null, named: false };
}

/** Two to four Fremen (troop leader look 0x0F), the more the more will join; some mirrored, the far ones smaller. */
export function strayFigures(bonus: number): ViewFigure[] {
  const all: ViewFigure[] = [
    { look: 0x0f, x: 120, feet: 130, flags: 0x03 },
    { look: 0x0f, x: 216, feet: 128, flags: 0x14 },
    { look: 0x0f, x: 185, feet: 135, flags: 0x11 },
    { look: 0x0f, x: 150, feet: 140, flags: 0 },
  ];
  const n = bonus >= 60 ? 4 : bonus >= 40 ? 3 : 2;
  return all.slice(all.length - n);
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
export function giveWater(mem: GameMemory, map: WorldMap, e: Encounter, rules: EventRules): string {
  const t = rules.strayFremen.text;
  const pick = nearestFremenTroop(mem, map);
  e.troop = pick?.troop ?? null;
  e.named = pick?.named ?? false;
  e.stage = pick ? "offer" : "done";
  return pick ? fill(t.thanks, { place: e.named ? pick.troop.location!.name : "our sietch" }) : t.thanksAlone;
}

/** ACCEPT: they join the troop. */
export function acceptJoin(mem: GameMemory, e: Encounter, rules: EventRules): { text: string; before: number; after: number; added: number } | null {
  if (e.stage !== "offer" || !e.troop) return null;
  e.stage = "done";
  const r = addPopulation(mem, e.troop, e.bonus);
  refreshPopulations(mem);
  const place = e.named ? e.troop.location!.name : "a sietch you haven't found yet";
  return { ...r, text: fill(rules.strayFremen.text.joined, { n: r.added, place, before: r.before, after: r.after }) };
}

/** REFUSE: they go their way. */
export function refuseJoin(e: Encounter, rules: EventRules): string {
  e.stage = "done";
  return rules.strayFremen.text.refused;
}

/** Walking on without giving them water. */
export function walkOn(e: Encounter, rules: EventRules): string {
  e.stage = "done";
  return rules.strayFremen.text.left;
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
