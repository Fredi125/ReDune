/**
 * The running game's memory as a save (for a problem report): what
 * create_save_in_memory @0xB427 would write now, read through the live link
 * (memLink.ts). The map's bits come from the map in its own segment (far
 * pointer DS:0xDCFE), the book's pages from the code segment, which lies
 * 0xF4B paragraphs below the data segment (known by the bytes of
 * create_save_in_memory itself). What can't be read is taken from a save.
 */
import { SAV_HEADER, savDecode, savEncode } from "../codecs/compression";
import { CS_SAVED, CS_SAVED_SIZE, DIALOGUE_DS, DIALOGUE_SIZE, DS_SAVED, MAP_BITS_SIZE } from "../engine/memory";
import { MAP_EQUATOR, MAP_POINTER_DS } from "../engine/spareSlot";
import { zonesToBits } from "./mapViews";

/** The paragraphs from the game's code to its data (seg000 is 0xF4B0 bytes). */
export const CS_TO_DS = 0xf4b;
const CS_OFF = -CS_TO_DS * 16;
/** create_save_in_memory: mov cx, 578h; call … */
const CODE_AT = 0xb427;
const CODE = [0xb9, 0x78, 0x05, 0xe8];

/** What a live save needs of a link. */
export interface MemReader {
  readonly ds: number | null;
  read(ranges: [number, number][]): Promise<Uint8Array[] | null>;
}
export interface LiveSave {
  /** the save's file */
  save: Uint8Array;
  /** the whole data segment, DS:0..0xFFFF */
  ds: Uint8Array;
  /** where the map's bits and the book's pages are from */
  map: "memory" | "save" | "none";
  book: "memory" | "save" | "none";
}

/** Read it all; null when the game is gone. `last`: the newest save there is, for what can't be read. */
export async function readLiveSave(link: MemReader, last: Uint8Array | null = null): Promise<LiveSave | null> {
  const got = await link.read([[0, 0x10000], [CS_OFF + CODE_AT, CODE.length], [CS_OFF + CS_SAVED, CS_SAVED_SIZE]]);
  if (!got || link.ds === null) return null;
  const [ds, code, pages] = got;
  const w = (o: number) => ds[o] | (ds[o + 1] << 8);
  let old: Uint8Array | null = null;
  try {
    old = last && savDecode(last);
  } catch {
    /* not a save: nothing from it */
  }
  const out = new Uint8Array(SAV_HEADER + MAP_BITS_SIZE + CS_SAVED_SIZE + DIALOGUE_SIZE + DS_SAVED);
  if (old) out.set(old.subarray(0, out.length));
  const at = { map: SAV_HEADER, book: SAV_HEADER + MAP_BITS_SIZE, talk: SAV_HEADER + MAP_BITS_SIZE + CS_SAVED_SIZE, ds: SAV_HEADER + MAP_BITS_SIZE + CS_SAVED_SIZE + DIALOGUE_SIZE };
  let map: LiveSave["map"] = old ? "save" : "none";
  let book: LiveSave["book"] = old ? "save" : "none";
  if (w(MAP_POINTER_DS) === MAP_EQUATOR && w(MAP_POINTER_DS + 2)) {
    const cells = (await link.read([[(w(MAP_POINTER_DS + 2) - link.ds) * 16, MAP_BITS_SIZE * 4]]))?.[0];
    if (cells?.length === MAP_BITS_SIZE * 4) {
      zonesToBits(cells, out.subarray(at.map, at.map + MAP_BITS_SIZE));
      map = "memory";
    }
  }
  if (code.length === CODE.length && code.every((b, i) => b === CODE[i])) {
    out.set(pages, at.book);
    book = "memory";
  }
  out.set(ds.subarray(DIALOGUE_DS, DIALOGUE_DS + DIALOGUE_SIZE), at.talk);
  out.set(ds.subarray(0, DS_SAVED), at.ds);
  return { save: savEncode(out), ds, map, book };
}
