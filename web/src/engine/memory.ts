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

export const hexW = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(4, "0");

export class GameMemory {
  /** `data` is a decoded save (DuneSave.data); it is edited in place. */
  constructor(readonly data: Uint8Array) {
    if (data.length < SAV_HEADER + IMG_DS + DS_SAVED) throw new Error("not a decoded save");
  }

  /** Where DS:`ds` is in the save, or -1 if the save doesn't hold it. */
  at(ds: number): number {
    if (ds >= 0 && ds < DS_SAVED) return SAV_HEADER + IMG_DS + ds;
    if (ds >= DIALOGUE_DS && ds < DIALOGUE_DS + DIALOGUE_SIZE) return SAV_HEADER + IMG_DIALOGUE + (ds - DIALOGUE_DS);
    return -1;
  }
  has(ds: number, n = 1): boolean {
    return this.at(ds) >= 0 && this.at(ds + n - 1) >= 0;
  }
  private need(ds: number): number {
    const i = this.at(ds);
    if (i < 0) throw new RangeError(`DS:${hexW(ds)} isn't saved`);
    return i;
  }
  u8(ds: number): number {
    return this.data[this.need(ds)];
  }
  u16(ds: number): number {
    return this.u8(ds) | (this.u8(ds + 1) << 8);
  }
  set8(ds: number, v: number): void {
    this.data[this.need(ds)] = v & 0xff;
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
