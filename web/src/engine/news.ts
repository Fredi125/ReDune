/**
 * News from your people (the list at DS:0x1190, story.ts addNews), told
 * while you stand idle in the walking menu (the idle task loc_02B2A,
 * from chapter 0x15: DS:0x0A bit 0 lets news in, loc_01071 sets it).
 *
 * The first item [kind | speaker << 8, place]: if the speaker is in the
 * room (DS:0x12; the troop leader only at his place) he tells it himself
 * (loc_02AD8) and the talk goes on (loc_03542). Else Paul sees it from afar
 * (loc_02BD2): the speaker's close-up (a troop's news: the troop leader, of
 * the troop at that place; the prospectors for kind 0x0E), the place's talk
 * variables (loc_0331E, "-" its name), then the item is dropped (loc_02A34)
 * and the game waits 3000 ticks.
 *
 * Either way the line is DIALOGUE entry 132 (the messenger 0x10's +4,
 * loc_096D8) by DS:0xEA = the kind:
 *
 *   1  a message has arrived in the palace     8  disease
 *   2  nothing coming from -                    9  cured
 *   3  saboteurs                               10  shield down
 *   4  something terrible in the palace        11  the Emperor's shipments
 *   5  Jessica: "how I would like you here"    12  the Harkonnens attack -
 *   6  a worm swallowed a harvester            13  … the prospectors there
 *   7  a battle won                            14  prospecting finished
 */
import type { Ctx, Line } from "./lines";
import type { GameMemory } from "./memory";
import { dropNews } from "./story";
import { sayFrom } from "./talk";
import { dropNewsOf, placeNameCodes, placeVars, troopDs } from "./troopTalk";

/** The messenger's entry (0x10 · 8 + 4). */
export const NEWS_ENTRY = 132;
const TROOP_LEADER = 0x0f;
const CHIEF = 0x0e;

export interface NewsItem {
  kind: number;
  speaker: number;
  /** the place it's about (DS record), 0 for none */
  place: number;
}

/** The news waiting, first to tell first. */
export function newsList(mem: GameMemory): NewsItem[] {
  const out: NewsItem[] = [];
  for (let i = 0; i < mem.u8(0x1190); i++) {
    const ax = mem.u16(0x1191 + 4 * i);
    out.push({ kind: ax & 0xff, speaker: ax >> 8, place: mem.u16(0x1193 + 4 * i) });
  }
  return out;
}

/**
 * loc_02B2A @0x2B2A: news can be told now (from chapter 0x15, not flying).
 * The game also wants the walking menu (bp 0x1F0E) and not the map screen
 * (DS:0xFB ≥ 0): the caller checks its own screen for those, as DS:0xFB is
 * kept across a load (@0xB3CD), so the byte in a save means nothing.
 */
export function newsDue(mem: GameMemory): boolean {
  return !mem.u8(0x11c9) && mem.u8(0x2a) > 0x14 && mem.u8(0x1190) > 0;
}

/** loc_02AD8: whoever has the first news is here (the troop leader: at his place) and tells it himself. */
export function newsInPerson(mem: GameMemory): boolean {
  const speaker = mem.u8(0x1192);
  return speaker < 16 && ((mem.u16(0x12) >> speaker) & 1) === 1 && (speaker !== TROOP_LEADER || mem.u16(0x1193) === mem.u16(0x114e));
}

export interface Told {
  item: NewsItem;
  /** told in person (the talk goes on with them) or seen from afar */
  inPerson: boolean;
  /** whose voice and close-up (0x0E the troop leader's face for a troop's news) */
  voice: number;
  line: Line | null;
}

/** Tell the first news item (loc_02AD8, else loc_02BD2). */
export function tellNews(ctx: Ctx): Told | null {
  const { mem } = ctx;
  if (!mem.u8(0x1190)) return null;
  const ax = mem.u16(0x1191);
  const item: NewsItem = { kind: ax & 0xff, speaker: ax >> 8, place: mem.u16(0x1193) };
  if (newsInPerson(mem)) {
    // loc_02AD8: in person
    const back = mem.u16(0x11ce);
    if (item.place) placeVars(mem, item.place);
    mem.set8(0xea, item.kind);
    const line = sayFrom(ctx, item.speaker, NEWS_ENTRY, false);
    mem.set8(0xea, 0xff);
    if (back && mem.has(back, 0x1c)) placeVars(mem, back);
    // loc_03542: their news dropped, the talk goes on
    dropNewsOf(mem, item.speaker, mem.u16(0x114e));
    mem.set8(0xe7, 0);
    return { item, inPerson: true, voice: item.speaker, line };
  }
  // loc_02BD2: from afar
  if (item.place) {
    if (item.place - 0x100 >= 0x7aa) mem.set8(0x1193, 0);
    else placeVars(mem, item.place);
  }
  mem.set8(0xea, item.kind);
  if (item.kind === 1) mem.set8(0xeb, 1);
  const di = mem.u16(0x1193);
  if (item.speaker >= 0x10 || (item.speaker === CHIEF && !di)) {
    dropNews(ctx);
    mem.set8(0xea, 0xff);
    return null;
  }
  let voice = item.speaker;
  if (di && mem.has(di, 0x1c)) {
    placeVars(mem, di);
    placeNameCodes(mem, di);
    if (voice >= CHIEF) {
      const n = item.kind === 0x0e ? 3 : mem.u8(di + 9);
      if (n && mem.has(troopDs(n), 27)) voice = CHIEF;
    }
  }
  const line = sayFrom(ctx, voice, NEWS_ENTRY, false);
  dropNews(ctx);
  mem.set8(0xea, 0xff);
  return { item, inPerson: false, voice, line };
}

/**
 * loc_035E9 on the way (by ornithopter or worm): something came up, `reason`
 * = DS:0x23: 3 a place that wasn't on the map (loc_04101), 4 the Harkonnens'
 * zone (loc_04182). One of the two with you says it (loc_0366F: DS:0x1152,
 * the first or, by the running count DS:0, the second), entry 132 again.
 * null: you're alone, the zone's warning is on the panel's screen instead.
 */
export function tripLine(ctx: Ctx, reason: 3 | 4): { voice: number; line: Line | null } | null {
  const { mem } = ctx;
  const w = mem.u16(0x1152);
  if (w === 0xffff) {
    mem.set8(0x23, 0);
    return null;
  }
  const voice = w >> 8 !== 0xff && !(mem.u16(0) & 0x80) ? w >> 8 : w & 0xff;
  mem.set8(0x1a, 0);
  mem.set8(0x23, reason);
  const line = sayFrom(ctx, voice, NEWS_ENTRY, false);
  mem.set8(0x23, 0);
  return { voice, line };
}
