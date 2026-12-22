/**
 * Dialogue lines, the low-level part of talking, ported from DNCDPRG.EXE
 * (CD v3.7; addresses in the Cryogenic listing doc/DNCDPRG.lst). The DIALOGUE
 * table lives at DS:0xAA76 (and in the save): word k is the address of entry
 * k's lines, 4 bytes each, up to 0xFFFF.
 *
 *   byte 0  bit 7 = said, bit 6 = may repeat, bit 5 = skipped once said
 *           when scanning with mask 0x20; bits 3-0 = an action the game runs
 *           when the line is said (the table @0xA107, see actions.ts)
 *   byte 1  condition number, low 8 bits
 *   byte 2  bits 7-6 condition number, high bits; bits 3-2 = a book chapter
 *           (the first time it's said the line becomes a page of the book);
 *           bits 1-0 phrase number, high bits
 *   byte 3  phrase number, low 8 bits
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
/** Id 16: the narrator; entry 135 holds the book's story pages. */
export const NARRATOR = 0x10;
export const BOOK_ENTRY = 135;
/** Lines are numbered from here for the book (si - 0xAA78) / 4. */
const LINE_BASE = 0xaa78;
/** DS:0x11BD: where the next page goes. */
const BOOK_END = 0x11bd;
const BOOK_START = 0xaa;

export const entryPtr = (mem: GameMemory, k: number) => mem.u16(DIALOGUE_DS + 2 * k);
/** The character record of id (the game keeps it in [47A2h]): DS:0xFD8 + 16·id. */
export const characterRecord = (id: number) => 0xfd8 + 16 * id;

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
  /** byte 0 & 0x0F: the action run when the line is said */
  action: number;
  /** the line said for the first time adds a page to the book (chapter 1–3) */
  topic: boolean;
  /** said on arrival in the room (or when trying to leave it) */
  greeting: boolean;
  /** the text, filled in when the line is said (before its action runs) */
  text?: string;
  /** what saying the line did */
  effects: Effect[];
  /** they hold up a screen with a number (action 10, actions.ts phrasePicture) */
  screen?: { str: number; x: number; y: number; ink: number; ground: number };
  /** the place (DS) shown in a window of the map while they talk (action 13) */
  window?: number;
}

/** What a line did, for the player. */
export interface Effect {
  text: string;
  /** false: the original game does this, the rebuilt engine doesn't yet */
  rebuilt: boolean;
}

/** The state of one conversation, outside the saved memory. */
export interface TalkState {
  /** [47A5h]: the answer to "come with me", "stay here" and leaving a room: 0xFF yes, 0 no, 0x80 */
  answer: number;
  /** [47A8h]: the conversation ends after this line (action 6) */
  end: boolean;
  /** a question waits for ACCEPT / REFUSE / ARGUE (actions 4 and 5) */
  question: null | { kind: 0 | 1 };
  /** [476Dh]: the last question was an offer (action 5): Duncan's bills */
  offer: 0 | 1;
  /** [227Eh]: run once the line has been shown */
  after: null | (() => void);
  /** [4774h]: a scripted scene started (engine/scenes.ts plays it) */
  scene: boolean;
  /** the Water of Life's vision (@0x2CF5): shown, then whoever is there speaks */
  vision?: boolean;
}

export const newTalkState = (): TalkState => ({ answer: 0xff, end: false, question: null, offer: 0, after: null, scene: false });

export interface Ctx {
  cf: ConditFile;
  mem: GameMemory;
  state: TalkState;
  /** collects what the current line does */
  effects: Effect[];
  /** run a line's action (actions.ts) */
  act(line: Line, first: boolean): void;
  /** the line's text, made before its action changes anything */
  format?(line: Line): string;
}

/** loc_01243, registered by actions.ts: Thufir counts the troops ready for the palace before he speaks. */
let beforeThufir: ((mem: GameMemory) => void) | null = null;
export function setBeforeThufir(f: (mem: GameMemory) => void): void {
  beforeThufir = f;
}

/**
 * Before each scan the game notes the speaker's follower flag in DS:0x18 and
 * the time since they joined (+8) or left (+0x0A) you in DS:0x16, and for
 * the main characters the location they talk about (DS:0x11DB) becomes
 * text codes 0x81/0x82 (loc_094F3 @0x94F3, loc_02E98 @0x2E98).
 */
export function noteSpeaker(mem: GameMemory, id: number): void {
  // loc_09F48: Thufir (his count is in actions.ts, which imports this module)
  if (id === 2) beforeThufir?.(mem);
  if (id >= 0x10) return;
  const si = characterRecord(id);
  const flags = mem.u8(si + 0x0f);
  mem.set8(0x18, flags);
  const since = mem.u16(si + (flags & 0x40 ? 8 : 0x0a));
  mem.set16(0x16, (mem.u16(2) - since) & 0xffff);
  if (mem.u8(0x2a) >= 0x64 || id >= 9) return;
  const di = mem.u16(0x11db);
  if (!di || !mem.has(di, 2)) return;
  mem.set16(0x11ed, mem.u8(di));
  mem.set16(0x11ef, mem.u8(di + 1) + 0x0c);
}

/** Scan a list of lines from `ds` (loc_09F9E @0x9F9E) for the first one to say. */
export function scanLines(ctx: Ctx, id: number, ds: number, mask: number): { found: number | null; end: number } {
  const { mem, cf } = ctx;
  noteSpeaker(mem, id);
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

export function lineAt(mem: GameMemory, id: number, entry: number, listStart: number, si: number, greeting: boolean): Line {
  const bytes: [number, number, number, number] = [mem.u8(si), mem.u8(si + 1), mem.u8(si + 2), mem.u8(si + 3)];
  return {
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
    effects: [],
  };
}

/**
 * Say the line at `si` (loc_09FF7 @0x9FF7, loc_0A03F @0xA03F): its text, its
 * action, the first time a page of the book if it has a chapter, then it's
 * marked said (`or byte [si], 80h` @0xA097) and DS:0x19 set.
 */
export function sayLine(ctx: Ctx, id: number, entry: number, listStart: number, si: number, greeting: boolean): Line {
  const { mem } = ctx;
  const line = lineAt(mem, id, entry, listStart, si, greeting);
  if (ctx.format) line.text = ctx.format(line);
  const first = !(line.bytes[0] & 0x80);
  const outer = ctx.effects;
  ctx.effects = line.effects;
  try {
    if (line.action) ctx.act(line, first);
    if (line.bytes[2] & 0x0c && first) addBookPage(ctx, si, id);
  } finally {
    ctx.effects = outer;
  }
  mem.set8(0x19, 0xff);
  mem.set8(si, mem.u8(si) | 0x80);
  return line;
}

/** A page of the book: the line's number, the speaker in the top bits (@0xA06A). */
function addBookPage(ctx: Ctx, si: number, id: number): void {
  const { mem } = ctx;
  const bp = mem.u16(BOOK_END);
  // The game has no check; the saved block holds 80 pages.
  if (!mem.hasCs(bp) || !mem.hasCs(bp + 2)) return;
  const word = (((si - LINE_BASE) >> 2) | ((id << 11) & 0xf800)) & 0xffff;
  mem.setCs16(bp, word);
  mem.setCs16(bp + 2, 0);
  mem.set16(BOOK_END, bp + 2);
  const chapter = (mem.u8(si + 2) >> 2) & 3;
  ctx.effects.push({ text: `a new page in the book (${["", "Paul Atreides", "Spice", "The Fremen"][chapter]})`, rebuilt: true });
}

export interface BookPage {
  /** page number, from 1 */
  n: number;
  /** the speaker (16 = the narrator) */
  id: number;
  /** DS address of the line */
  ds: number;
  /** what it's about: 1 Paul Atreides, 2 Spice, 3 The Fremen (COMMAND strings 0x104–0x106), 0 neither */
  topic: number;
  /** the word in the list (bits 0–10 the line, 11–15 who says it) */
  word: number;
  phrase: number;
  part: 1 | 2;
}

/**
 * The book's pages (CS:0xAA up to DS:0x11BD): each is a line, with its topic
 * COMMAND 0x103 + topic at the foot, after COMMAND 0xF3 + id ("Duncan Idaho
 * told Paul:") the line's phrase (loc_0B039 @0xB039). engine/book.ts turns
 * them, game/bookDraw.ts draws them.
 */
export function bookPages(mem: GameMemory): BookPage[] {
  const end = mem.u16(BOOK_END);
  const split = entryPtr(mem, PHRASE_SPLIT_ENTRY);
  const out: BookPage[] = [];
  for (let cs = BOOK_START; cs < end && mem.hasCs(cs); cs += 2) {
    const w = mem.cs16(cs);
    if (!w) break;
    const ds = LINE_BASE + 4 * (w & 0x7ff);
    if (!mem.has(ds, 4)) continue;
    const b2 = mem.u8(ds + 2);
    out.push({ n: out.length + 1, id: w >> 11, ds, word: w, topic: (b2 >> 2) & 3, phrase: ((b2 & 3) << 8) | mem.u8(ds + 3), part: ds < split ? 1 : 2 });
  }
  return out;
}
