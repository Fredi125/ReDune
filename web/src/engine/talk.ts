/**
 * Talking, ported from DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic
 * listing doc/DNCDPRG.lst). The line format and what saying a line does are
 * in lines.ts and actions.ts.
 *
 * Character `id` owns entries id*8 .. id*8+7. Talking (loc_093DF @0x93DF,
 * loc_09472 @0x9472) goes through entries id*8 .. id*8+3, each from where it
 * left off, and says the first line that isn't said yet (unless it may
 * repeat) and whose condition holds (loc_09F9E @0x9F9E). When the four are
 * used up the talk ends; the smuggler starts over (his shop). Entry id*8+4
 * is what they say when you walk in or try to leave (events.ts), +5 their
 * answer to "come with me" (loc_095C1 @0x95C1), +6 to "stay here"
 * (loc_09533 @0x9533), all scanned with mask 0x20 (loc_09F8B @0x9F8B).
 */
import type { ConditFile } from "../codecs/condit";
import { runAction } from "./actions";
import { characterRecord, type Ctx, DIALOGUE_ENTRIES, type Effect, entryPtr, type Line, newTalkState, sayLine, scanLines, SMUGGLER, type TalkState } from "./lines";
import type { GameMemory } from "./memory";
import { ensureMet, smugglerAnswer } from "./smuggler";
import { setGamePhase } from "./story";
import type { WorldMap } from "./travel";
import { recruitTroop } from "./troopWork";
import { roomSeating, seatCharacters } from "./world";

export { conditionHolds, DIALOGUE_ENTRIES, entryPtr, PHRASE_SPLIT_ENTRY, SMUGGLER, bookPages, type BookPage, type Effect, type Line, type TalkState } from "./lines";
export { ACTION_NAMES } from "./actions";
export { ITEMS, kg, smugglers, type SmugglerRec } from "./smuggler";

/** The line's text, made when it's said (before its action changes anything). */
export type Format = (line: Line) => string;

/** The Fremen chief (id 14): "come with me" hires his troop instead. */
export const CHIEF = 0x0e;

export function makeCtx(cf: ConditFile, mem: GameMemory, format?: Format, state: TalkState = newTalkState()): Ctx {
  const ctx: Ctx = { cf, mem, state, effects: [], format, act: (l, first) => runAction(ctx, l, first) };
  return ctx;
}

/** Run what a line left for after it's shown ([227Eh], @0xA0D6), into the line's effects. */
function finish(ctx: Ctx, line: Line): void {
  const after = ctx.state.after;
  if (!after) return;
  ctx.state.after = null;
  const outer = ctx.effects;
  ctx.effects = line.effects;
  try {
    after();
  } finally {
    ctx.effects = outer;
  }
}

/** Say the first line of entry `entry` with mask 0x20 (loc_09F8B; 0x80 in a scripted scene: each line once), or null. */
export function sayFrom(ctx: Ctx, id: number, entry: number, greeting: boolean, mask = 0x20): Line | null {
  if (entry >= DIALOGUE_ENTRIES) return null;
  const start = entryPtr(ctx.mem, entry);
  if (start === 0xff) return null;
  const r = scanLines(ctx, id, start, mask);
  if (r.found === null) return null;
  const line = sayLine(ctx, id, entry, start, r.found, greeting);
  finish(ctx, line);
  return line;
}

/** Note when a character joined (+8) or left (+0x0A) you, unless the other was within 2 hours (loc_0956D @0x956D). */
export function stamp(mem: GameMemory, id: number, left: boolean): void {
  const si = characterRecord(id);
  const t = mem.u16(2);
  if (((t - mem.u16(si + 8 + (left ? 0 : 2))) & 0xffff) >= 2) mem.set16(si + 8 + (left ? 2 : 0), t);
}

/** A conversation with one character, step by step. */
export class Talk {
  readonly ctx: Ctx;
  private entry: number;
  private next: number | null = null;
  private mask = 0x80;
  done = false;
  /** the smuggler: his village's setup had to be run first (loc_02318, which the game runs on walking in) */
  readonly met: boolean = false;

  constructor(
    cf: ConditFile,
    mem: GameMemory,
    readonly id: number,
    opts: { format?: Format; state?: TalkState } = {},
  ) {
    this.ctx = makeCtx(cf, mem, opts.format, opts.state);
    this.entry = id * 8;
    // loc_093DF: talking marks the character as talked to (DS:0x0E and DS:0x14).
    const bit = (1 << id) & 0xffff;
    mem.set16(0x0e, mem.u16(0x0e) | bit);
    mem.set16(0x14, mem.u16(0x14) | bit);
    mem.set8(0x19, 0);
    if (id === SMUGGLER) this.met = ensureMet(mem)?.met ?? false;
  }

  get state(): TalkState {
    return this.ctx.state;
  }
  /** A question waits for ACCEPT / REFUSE / ARGUE (choose). */
  get asking(): boolean {
    return this.ctx.state.question !== null;
  }

  /** The next line, or null when the character has nothing more to say (or waits for an answer). */
  step(): Line | null {
    if (this.done || this.asking) return null;
    const mem = this.ctx.mem;
    let retries = 0;
    let si = this.next ?? entryPtr(mem, this.entry);
    let listStart = entryPtr(mem, this.entry);
    for (let guard = 0; guard < 64; guard++) {
      if (si !== 0xff) {
        const r = scanLines(this.ctx, this.id, si, this.mask);
        if (r.found !== null) {
          const line = sayLine(this.ctx, this.id, this.entry, listStart, r.found, false);
          finish(this.ctx, line);
          this.next = r.found + 4;
          // Action 6: [47A8h] makes the next position 0xFFFF, the end (@0xA09D).
          if (this.ctx.state.end) {
            this.ctx.state.end = false;
            this.done = true;
          }
          return line;
        }
        this.next = r.end;
      }
      this.entry++;
      if (this.entry & 3) {
        si = listStart = entryPtr(mem, this.entry);
        this.next = null;
        continue;
      }
      // The four entries are used up (loc_094B9).
      if (this.id !== SMUGGLER || retries++ > 0) break;
      this.entry &= 0xf8;
      this.mask = 0x20;
      si = listStart = entryPtr(mem, this.entry);
      this.next = null;
    }
    this.done = true;
    return null;
  }

  /**
   * The answer to a question (actions 4/5): 1 ACCEPT, 2 REFUSE, 3 ARGUE
   * (loc_0241A / loc_02432 / loc_02453 → loc_02496: DS:0x9F, then DS:0x1A + 1,
   * and the conversation goes on). To the smuggler it's a deal
   * (smugglerAnswer). Returns what the answer did.
   */
  choose(choice: 1 | 2 | 3): Effect[] {
    if (!this.asking) return [];
    const ctx = this.ctx;
    const mem = ctx.mem;
    const outer = ctx.effects;
    const effects: Effect[] = (ctx.effects = []);
    try {
      mem.set8(0x9f, this.id === SMUGGLER ? smugglerAnswer(ctx, choice) : choice);
    } finally {
      ctx.effects = outer;
    }
    mem.set8(0x1a, mem.u8(0x1a) + 1);
    ctx.state.question = null;
    return effects;
  }

  /**
   * "Come with me" (loc_095C1 @0x95C1): their answer is entry id*8+5; unless
   * it says no they follow you (flag 0x40, DS:0x10). DS:0x23 is 2 while they
   * answer if your army is 1000 strong and your charisma too low for it.
   * The Fremen chief's yes hires his troop instead (loc_0961B: the troop of
   * the room, DS:0x4756, joins you through loc_066CE; the prospectors,
   * troop 3, get motivation + 0x18 and DS:0x36 + 0x18; then the room is
   * seated again, where the chief now stands as its leader). `map` takes
   * the area round a sietch whose first troop it is.
   */
  follow(map: WorldMap | null = null): { line: Line | null; yes: boolean; note?: string } {
    const { mem, state } = this.ctx;
    let ah = 0;
    if (mem.u16(0xac) >= 0x3e8) {
      const c = mem.u8(0x29);
      if (c <= 0x64 && (0x64 - c) >> 2 > mem.u8(0x36)) ah = 2;
    }
    mem.set8(0x23, ah);
    state.answer = 0xff;
    const line = sayFrom(this.ctx, this.id, this.id * 8 + 5, false);
    mem.set8(0x1b, mem.u8(0x1b) + 1);
    mem.set8(0x23, 0);
    if (state.answer !== 0xff) return { line, yes: false };
    if (this.id === CHIEF) return { line, yes: true, note: hireTroop(this.ctx, map) };
    const si = characterRecord(this.id);
    mem.set8(si + 0x0f, mem.u8(si + 0x0f) | 0x40);
    stamp(mem, this.id, false);
    mem.set16(0x10, mem.u16(0x10) | ((1 << this.id) & 0xffff));
    return { line, yes: true };
  }

  /** "Stay here" (loc_09533 @0x9533): their answer is entry id*8+6; unless it says no they stop following. */
  stay(): { line: Line | null; yes: boolean; note?: string } {
    const { mem, state } = this.ctx;
    state.answer = 0xff;
    const line = sayFrom(this.ctx, this.id, this.id * 8 + 6, false);
    mem.set8(0x1b, mem.u8(0x1b) + 1);
    if (state.answer !== 0xff) return { line, yes: false };
    const si = characterRecord(this.id);
    // loc_01E01: Chani stays in a sietch at stage 0x5D (to cure the Fremen): she goes to room 2,
    // and DS:0xF9 + 0x10 if a troop there has flag 0x400 (+0x12) set.
    let note: string | undefined;
    if (chaniCures(mem, si)) {
      mem.set8(0xf9, mem.u8(0xf9) + 0x10);
      note = `Chani stays to cure the Fremen: DS:0xF9 = ${mem.u8(0xf9)}`;
    }
    mem.set8(si + 0x0f, mem.u8(si + 0x0f) & 0xbf);
    stamp(mem, this.id, true);
    mem.set16(0x10, mem.u16(0x10) & ~((1 << this.id) & 0xffff) & 0xffff);
    return { line, yes: true, note };
  }
}

/** loc_0961B: the chief's troop joins you; what changed, for the talk's log. */
function hireTroop(ctx: Ctx, map: WorldMap | null): string {
  const { mem } = ctx;
  const si = roomSeating(mem).chief;
  if (si === null) return "no troop waits for you here";
  const id = mem.u8(si);
  const charisma = mem.u8(0x29);
  const r = recruitTroop(mem, map, si);
  if (!r.joined) return `troop ${id} already works for you`;
  if (si === 0x8e0) {
    mem.set8(si + 0x15, (mem.u8(si + 0x15) + 0x18) & 0xff);
    mem.set8(0x36, (mem.u8(0x36) + 0x18) & 0xff);
  }
  if (r.story) setGamePhase(ctx, 0x4c);
  seatCharacters(mem);
  return `his troop (troop ${id}, ${mem.u8(si + 0x1a)} Fremen) works for you now, waiting for orders: troops ${mem.u8(0x28)}, charisma ${charisma >> 1} → ${mem.u8(0x29) >> 1}`;
}

/** loc_01E01 @0x1E01 (carry = true). */
export function chaniCures(mem: GameMemory, si: number): boolean {
  if (mem.u8(0x2a) !== 0x5d || mem.u8(si + 0x0e) !== 7) return false;
  const bx = mem.u16(si + 2);
  if ((bx & 0xff) !== 0x80) return false;
  mem.set8(si, 2);
  // the location's troops: +9 the first, troop +1 the next (loc_06906: troop n at 0x8AA + 27·(n−1))
  let n = mem.u8(0xe4 + 0x1c * (bx >> 8) + 9);
  for (let guard = 0; n && guard < 68; guard++) {
    const t = 0x8aa + 27 * (n - 1);
    if (mem.u16(t + 0x12) & 0x400) return true;
    n = mem.u8(t + 1);
  }
  return false;
}

/** The text of a phrase: string n-1 of the part's PHRASE table. */
export function phraseIndex(line: Pick<Line, "phrase">): number {
  return line.phrase - 1;
}
