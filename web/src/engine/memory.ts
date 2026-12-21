/**
 * The game's memory as a save holds it. A decoded save (savDecode) is the 6
 * header bytes followed by the 0x567A-byte image create_save_in_memory
 * (@0xB427) builds, and two parts of it are the game's live data segment:
 *
 *   DS:0x0000..0x1260   (image 0x4419): the game state
 *   DS:0xAA76..0xBC6D   (image 0x3221): the DIALOGUE table, whose lines'
 *                       byte 0 bit 7 says "already said"
 *   CS:0x00AA..0x014B   (image 0x317F): the book's pages
 *
 * Everything the walk-and-talk engine reads and writes goes through here, so
 * a save written back is what the original game would have saved.
 */
import { SAV_HEADER } from "../codecs/compression";
import type { VarStore } from "../codecs/conditVM";

export const DS_SAVED = 0x1261;
export const DIALOGUE_DS = 0xaa76;
export const DIALOGUE_SIZE = 0x11f8;
/** CS:0xAA..0x14B, saved too: the book's pages (words, 0-terminated; DS:0x11BD = the end). */
export const CS_SAVED = 0xaa;
export const CS_SAVED_SIZE = 0xa2;
const IMG_CS = 0x317f;
const IMG_DIALOGUE = IMG_CS + CS_SAVED_SIZE;
const IMG_DS = IMG_DIALOGUE + DIALOGUE_SIZE;

/**
 * Places added by packs (engine/places.ts) have no room in the original's
 * table of 70, so they live past the saved data: location 160 = DS:0x1264
 * (0xE4 + 28 * 160), up to 255 (DS:6 holds the number in a byte). They exist
 * only in the rebuilt game and aren't written to a save.
 */
export const EXTRA_FIRST = 160;
export const EXTRA_DS = 0xe4 + 28 * EXTRA_FIRST;
export const EXTRA_END = 0xe4 + 28 * 256;

export const hexW = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(4, "0");

/** The save image's first 0x317F bytes: the map cells' bits 4–5 (0x30), four cells a byte, the first in the top bits. */
export const MAP_BITS_SIZE = IMG_CS;

export class GameMemory {
  /** Read from the running game (no map bits, no book). */
  live = false;
  /** The pack places' records (DS:0x1264..), not saved. */
  readonly extra = new Uint8Array(EXTRA_END - EXTRA_DS);
  /** How many pack places there are, and their names. */
  extraNames: string[] = [];
  /** Pack places found only by walking onto them on foot (WORLD/PLACES.JSON "onFoot"), by number. */
  extraOnFoot = new Set<number>();
  /** Each pack place's picture folder (HD/PLACE/<folder>/, WORLD/PLACES.JSON "art" or its name), by place index. */
  extraArt: string[] = [];

  /** `data` is a decoded save (DuneSave.data); it is edited in place. */
  constructor(readonly data: Uint8Array) {
    if (data.length < SAV_HEADER + IMG_DS + DS_SAVED) throw new Error("not a decoded save");
  }

  /**
   * The running game's memory (the Game tab's live link): DS:0..0x1261 and
   * the dialogue table, as read from the emulator; the book stays empty.
   */
  static fromLive(ds: Uint8Array, dialogue?: Uint8Array): GameMemory {
    const m = new GameMemory(new Uint8Array(SAV_HEADER + IMG_DS + DS_SAVED));
    m.data.set(ds.subarray(0, DS_SAVED), SAV_HEADER + IMG_DS);
    if (dialogue) m.data.set(dialogue.subarray(0, DIALOGUE_SIZE), SAV_HEADER + IMG_DIALOGUE);
    m.live = true;
    return m;
  }

  /**
   * The save's map bits (create_save_in_memory @0xB427 packs each cell's
   * bits 0x30: 0x10 green, 0x20 the Fremen's, 0x30 the Harkonnens'), or null
   * for the running game's memory.
   */
  mapBits(): Uint8Array | null {
    return this.live ? null : this.data.subarray(SAV_HEADER, SAV_HEADER + MAP_BITS_SIZE);
  }

  /** DS:0..0x1261 as the game holds it (a view: what the live link writes back). */
  liveImage(): Uint8Array {
    return this.data.subarray(SAV_HEADER + IMG_DS, SAV_HEADER + IMG_DS + DS_SAVED);
  }

  /** `size` bytes at DS:`off` (a view: what the live link compares and writes back); empty when they aren't saved. */
  liveBytes(off: number, size: number): Uint8Array {
    const i = this.at(off);
    return i < 0 || this.at(off + size - 1) !== i + size - 1 ? new Uint8Array(0) : this.data.subarray(i, i + size);
  }

  /** A copy to change without touching this one (the pack places too). */
  clone(): GameMemory {
    const m = new GameMemory(this.data.slice());
    m.live = this.live;
    m.extra.set(this.extra);
    m.extraNames = [...this.extraNames];
    m.extraOnFoot = new Set(this.extraOnFoot);
    m.extraArt = [...this.extraArt];
    return m;
  }

  /** Where DS:`ds` is in the save, or -1 if the save doesn't hold it. */
  at(ds: number): number {
    if (ds >= 0 && ds < DS_SAVED) return SAV_HEADER + IMG_DS + ds;
    if (ds >= DIALOGUE_DS && ds < DIALOGUE_DS + DIALOGUE_SIZE) return SAV_HEADER + IMG_DIALOGUE + (ds - DIALOGUE_DS);
    return -1;
  }
  has(ds: number, n = 1): boolean {
    if (ds >= EXTRA_DS && ds + n <= EXTRA_END) return true;
    return this.at(ds) >= 0 && this.at(ds + n - 1) >= 0;
  }
  private need(ds: number): number {
    const i = this.at(ds);
    if (i < 0) throw new RangeError(`DS:${hexW(ds)} isn't saved`);
    return i;
  }
  u8(ds: number): number {
    if (ds >= EXTRA_DS && ds < EXTRA_END) return this.extra[ds - EXTRA_DS];
    return this.data[this.need(ds)];
  }
  u16(ds: number): number {
    return this.u8(ds) | (this.u8(ds + 1) << 8);
  }
  set8(ds: number, v: number): void {
    if (ds >= EXTRA_DS && ds < EXTRA_END) this.extra[ds - EXTRA_DS] = v & 0xff;
    else this.data[this.need(ds)] = v & 0xff;
  }
  set16(ds: number, v: number): void {
    this.set8(ds, v);
    this.set8(ds + 1, v >> 8);
  }

  /** The saved code-segment words (the book): true when CS:`cs`..+1 is held. */
  hasCs(cs: number): boolean {
    return cs >= CS_SAVED && cs + 2 <= CS_SAVED + CS_SAVED_SIZE;
  }
  cs16(cs: number): number {
    if (!this.hasCs(cs)) throw new RangeError(`CS:${hexW(cs)} isn't saved`);
    const i = SAV_HEADER + IMG_CS + (cs - CS_SAVED);
    return this.data[i] | (this.data[i + 1] << 8);
  }
  setCs16(cs: number, v: number): void {
    if (!this.hasCs(cs)) throw new RangeError(`CS:${hexW(cs)} isn't saved`);
    const i = SAV_HEADER + IMG_CS + (cs - CS_SAVED);
    this.data[i] = v & 0xff;
    this.data[i + 1] = (v >> 8) & 0xff;
  }

  /**
   * The condition VM's variables: operand `01 XX` reads byte DS:XX, any other
   * type below 0x80 the word DS:XX (read_condit_operand_into_ax @0xA30B), so
   * every condition reads DS:0x00..0xFF.
   */
  vars(): VarStore {
    const m: VarStore = new Map();
    for (let x = 0; x < 0x100; x++) m.set(x, this.u16(x));
    return m;
  }
}
