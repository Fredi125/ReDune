/**
 * Talking, ported from DNCDPRG.EXE (CD v3.7). The DIALOGUE table lives in the
 * data segment at DS:0xAA76 (and in the save): word k is the address of entry
 * k's lines, 4 bytes each, up to 0xFFFF.
 *
 *   byte 0  bit 7 = said, bit 6 = may repeat, bit 5 = said on arrival,
 *           bits 3-0 = an action the game runs after the line (table @0xA107)
 *   byte 1  condition number, low 8 bits
 *   byte 2  bits 7-6 condition number, high bits; bits 3-2 = adds a topic;
 *           bits 1-0 phrase number, high bits
 *   byte 3  phrase number, low 8 bits
 *
 * Character `id` owns entries id*8 .. id*8+7. Talking (loc_093DF @0x93DF,
 * loc_09472 @0x9472) goes through entries id*8 .. id*8+3, each from where it
 * left off, and says the first line that isn't said yet (unless it may
 * repeat) and whose condition holds (loc_09F9E @0x9F9E). When the four are
 * used up the talk ends; the smuggler starts over (his shop). Entering a room
 * the first character there may greet: entry id*8+4, skipping lines with
 * bit 5 (loc_096F1 @0x96F1).
 *
 * Conditions are numbered from 1: number n is CONDIT entry n-1
 * (evaluate_condition_ax @0xA396). Phrases too: phrase n is string n-1 of
 * PHRASE<lang>1.HSQ for entries before entry 48's lines and of
 * PHRASE<lang>2.HSQ after (load_PHRASExx_HSQ @0xD00F).
 */
import type { ConditFile } from "../codecs/condit";
import { evalBytecode } from "../codecs/conditVM";
import { DIALOGUE_DS, type GameMemory } from "./memory";

export const DIALOGUE_ENTRIES = 136;
/** Entry 48's lines start the second phrase file (DS:0xAAD6). */
export const PHRASE_SPLIT_ENTRY = 48;
/** The smuggler (id 13) never runs out of things to say. */
export const SMUGGLER = 13;

export const entryPtr = (mem: GameMemory, k: number) => mem.u16(DIALOGUE_DS + 2 * k);

/** True when condition number `n` holds against the game's memory. */
export function conditionHolds(cf: ConditFile, mem: GameMemory, n: number, vars = mem.vars()): boolean {
  const off = cf.offsets[n - 1];
  if (off === undefined) return false;
  return (evalBytecode(cf.data, off, vars) & 0xffff) !== 0;
}

export interface Line {
  /** the character speaking */
  id: number;
  entry: number;
  /** DS address of the line's 4 bytes */
  ds: number;
  bytes: [number, number, number, number];
  condition: number;
  phrase: number;
  /** which PHRASE file: 1 or 2 */
  part: 1 | 2;
  /** byte 0 & 0x0F: an action the original runs after this line (not ported yet) */
  action: number;
  /** the line adds a topic to talk about later (not ported yet) */
  topic: boolean;
  /** said on arrival in the room */
  greeting: boolean;
}

/** Scan a list of lines from `ds` (loc_09F9E). */
function scan(cf: ConditFile, mem: GameMemory, ds: number, mask: number): { found: number | null; end: number } {
  const vars = mem.vars();
  for (let si = ds; mem.has(si, 4); si += 4) {
    if (mem.u16(si) === 0xffff) return { found: null, end: si };
    const b0 = mem.u8(si);
    if (b0 & 0x80 && !(b0 & 0x40) && b0 & mask) continue;
    const n = ((mem.u8(si + 2) >> 6) << 8) | mem.u8(si + 1);
    if (conditionHolds(cf, mem, n, vars)) return { found: si, end: si };
  }
  return { found: null, end: ds };
}

/** Say the line at `si`: mark it said (`or byte [si], 80h` @0xA097). */
function say(mem: GameMemory, id: number, entry: number, listStart: number, si: number, greeting: boolean): Line {
  const bytes: [number, number, number, number] = [mem.u8(si), mem.u8(si + 1), mem.u8(si + 2), mem.u8(si + 3)];
  const line: Line = {
    id,
    entry,
    ds: si,
    bytes,
    condition: ((bytes[2] >> 6) << 8) | bytes[1],
    phrase: ((bytes[2] & 3) << 8) | bytes[3],
    part: listStart < entryPtr(mem, PHRASE_SPLIT_ENTRY) ? 1 : 2,
    action: bytes[0] & 0x0f,
    topic: !!(bytes[2] & 0x0c) && !(bytes[0] & 0x80),
    greeting,
  };
  mem.set8(si, bytes[0] | 0x80);
  mem.set8(0x19, 0xff);
  return line;
}

/** A conversation with one character, step by step. */
export class Talk {
  private entry: number;
  private next: number | null = null;
  private mask = 0x80;
  done = false;

  constructor(
    private cf: ConditFile,
    private mem: GameMemory,
    readonly id: number,
  ) {
    this.entry = id * 8;
    // Talking marks the character as talked to (DS:0x0E and DS:0x14).
    const bit = (1 << id) & 0xffff;
    mem.set16(0x0e, mem.u16(0x0e) | bit);
    mem.set16(0x14, mem.u16(0x14) | bit);
    mem.set8(0x19, 0);
  }

  /** The next line, or null when the character has nothing more to say. */
  step(): Line | null {
    if (this.done) return null;
    const mem = this.mem;
    let retries = 0;
    let si = this.next ?? entryPtr(mem, this.entry);
    let listStart = entryPtr(mem, this.entry);
    for (let guard = 0; guard < 64; guard++) {
      if (si !== 0xff) {
        const r = scan(this.cf, mem, si, this.mask);
        if (r.found !== null) {
          const line = say(mem, this.id, this.entry, listStart, r.found, false);
          this.next = r.found + 4;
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
}

/** The greeting of a character the player walks in on (entry id*8+4, skipping bit-5 lines). */
export function greeting(cf: ConditFile, mem: GameMemory, id: number): Line | null {
  const entry = id * 8 + 4;
  if (entry >= DIALOGUE_ENTRIES) return null;
  const start = entryPtr(mem, entry);
  if (start === 0xff) return null;
  const r = scan(cf, mem, start, 0x20);
  return r.found === null ? null : say(mem, id, entry, start, r.found, true);
}

/** The text of a phrase: string n-1 of the part's PHRASE table. */
export function phraseIndex(line: Pick<Line, "phrase">): number {
  return line.phrase - 1;
}
