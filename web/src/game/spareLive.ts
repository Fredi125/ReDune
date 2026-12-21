/**
 * The moving sietch in the running original (the Game tab's live link): each
 * reading, Celimyn-Tuek's record is moved to the pack place (WORLD/PLACES.JSON)
 * nearest to you, or to the one you point at on the map screen, unless
 * something holds it (engine/spareSlot.ts). A move writes the record and the
 * map cells' bit 0x40 in the map's own segment (its far pointer DS:0xDCFE);
 * every couple of seconds the bits are checked again, since the game sets
 * them only when it starts (a save loaded since then doesn't). Nothing is
 * written when the profile has no place for the original.
 */
import type { GameMemory } from "../engine/memory";
import type { PackPlace } from "../engine/places";
import {
  choosePlace,
  hostedOf,
  isFound,
  MAP_EQUATOR,
  MAP_POINTER_DS,
  memoryStash,
  moveSlot,
  recordNow,
  recordOf,
  SLOT_DS,
  slotBits,
  slotPins,
  slotPlaces,
  type CellBit,
  type SlotPlace,
  type SpareStash,
} from "../engine/spareSlot";
import { DEFAULT_STATION, stationRecord, type StationRules } from "../engine/station";
import { mapPosition, type WorldMap } from "../engine/travel";
import type { MemLink } from "./memLink";

const STASH_KEY = "redune.spare.stash";

/** The places' kept states in this browser (localStorage), by the game's hour they were left at. */
export function browserStash(): SpareStash {
  return memoryStash(
    () => {
      try {
        return localStorage.getItem(STASH_KEY);
      } catch {
        return null;
      }
    },
    (s) => {
      try {
        localStorage.setItem(STASH_KEY, s);
      } catch {
        /* private mode: kept until the page closes */
      }
    },
  );
}

/** What the Game tab shows of it. */
export interface SpareView {
  /** Celimyn-Tuek, then the pack places the original can hold */
  list: SlotPlace[];
  problems: string[];
  /** the place the record holds now (null: none of them) */
  hosted: SlotPlace | null;
  /** what holds it there */
  pins: string[];
  /** the places on your map (for the marks over the game's map screen) */
  found: { p: SlotPlace; hosted: boolean }[];
  /** the last move */
  note: string | null;
  /** why it does nothing */
  off: string | null;
}

/** How often the map's bits are checked again when nothing moved (ms). */
const BITS_MS = 2000;

export class SpareLive {
  private places: PackPlace[] = [];
  private map: WorldMap | null = null;
  private map2: Uint8Array | null = null;
  /** Celimyn-Tuek comes home as the old station (engine/station.ts) */
  private station: StationRules = DEFAULT_STATION;
  private list: SlotPlace[] | null = null;
  private problems: string[] = [];
  private bitsAt = 0;
  private note: string | null = null;

  constructor(readonly stash: SpareStash = browserStash()) {}

  /** The profile's places and the map files (a change makes the list again at the next reading). */
  configure(places: PackPlace[], map: WorldMap | null, map2: Uint8Array | null, station: StationRules = DEFAULT_STATION): void {
    if (places === this.places && map === this.map && map2 === this.map2 && station === this.station) return;
    this.station = station;
    this.places = places;
    this.map = map;
    this.map2 = map2;
    this.list = null;
  }

  /**
   * One reading: move the record if it should, keep the map's bits right.
   * `prefer` is the key of a place pointed at on the map screen; on the map
   * screen nothing moves without one (places shouldn't jump under the
   * pointer). Null when there's nothing to do (no pack places).
   */
  async step(link: MemLink, mem: GameMemory, o: { onMap: boolean; boxPlace: number; prefer: string | null }): Promise<SpareView | null> {
    const map = this.map;
    if (!this.places.length || !map || link.ds === null) return null;
    if (!this.list) {
      const r = slotPlaces(mem, map, this.map2, this.places, (rec) => stationRecord(rec, this.station));
      this.list = r.list;
      this.problems = r.problems;
    }
    const list = this.list;
    const view = (hosted: SlotPlace | null, pins: string[], off: string | null): SpareView => {
      const t = mem.u16(2);
      const found = list
        .map((p) => ({ p, hosted: p === hosted, rec: p === hosted ? recordNow(mem) : recordOf(p, this.stash, t) }))
        .filter((f) => isFound(f.rec))
        .map(({ p, hosted }) => ({ p, hosted }));
      return { list, problems: this.problems, hosted, pins, found, note: this.note, off };
    };
    if (list.length < 2) return view(hostedOf(mem, list), [], "no place in WORLD/PLACES.JSON has a sietch's rooms");
    const ptr = await link.read([[MAP_POINTER_DS, 4]]);
    if (!ptr) return null;
    const p = ptr[0];
    const mapOff = p[0] | (p[1] << 8);
    const mapSeg = p[2] | (p[3] << 8);
    // +6 is an offset in the map's segment; ours index MAP.HSQ: the same when the map starts the segment (as in every save)
    if (mapOff !== MAP_EQUATOR || !mapSeg) return view(hostedOf(mem, list), [], `the game's map isn't where expected (DS:0xDCFE = ${mapSeg.toString(16)}:${mapOff.toString(16)})`);
    const addr = (cell: number) => (mapSeg - link.ds!) * 16 + cell;
    const setBits = async (bits: CellBit[]) => {
      const got = await link.read(bits.map((b) => [addr(b.cell), 1] as [number, number]));
      if (!got) return false;
      for (let i = 0; i < bits.length; i++) {
        const was = got[i][0];
        const want = bits[i].on ? was | 0x40 : was & ~0x40;
        if (want !== was && !(await link.write(addr(bits[i].cell), Uint8Array.of(want)))) return false;
      }
      return true;
    };
    let hosted = hostedOf(mem, list);
    const pins = slotPins(mem, o.boxPlace);
    if (!pins.length) {
      const prefer = o.prefer ? list.find((q) => q.key === o.prefer) ?? null : null;
      const to = o.onMap ? (prefer && prefer !== hosted ? choosePlace(mem, map, list, hosted, prefer, this.stash, prefer) : hosted) : choosePlace(mem, map, list, hosted, mapPosition(mem), this.stash);
      if (to && to !== hosted) {
        const mv = moveSlot(mem, list, to, this.stash);
        const on = mv.bits.filter((b) => b.on);
        const off = mv.bits.filter((b) => !b.on);
        // the new cell first, then the record, then the old cell: never a record without its bit
        if ((await setBits(on)) && (await link.write(SLOT_DS, mv.record))) {
          await setBits(off);
          mv.record.forEach((b, i) => mem.set8(SLOT_DS + i, b));
          this.note = `${to.key === "home" ? "Celimyn-Tuek is back" : `${to.name} is in Celimyn-Tuek's record, as ${to.gameName}`} (day ${(mem.u16(2) + 3) >> 4}, hour ${mem.u16(2) & 15})`;
          this.bitsAt = performance.now();
          hosted = to;
        }
      }
    }
    if (performance.now() - this.bitsAt >= BITS_MS) {
      this.bitsAt = performance.now();
      await setBits(slotBits(mem, list));
    }
    return view(hosted, pins, null);
  }
}
