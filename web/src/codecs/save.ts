/**
 * ReDune codecs — save file reader/writer.
 * Direct port of tools/save_editor.py (DuneSave class).
 * Handles F7 RLE transparently; edits operate on the decompressed buffer.
 */

import { savDecode, savEncode } from "./compression";
import {
  SAVE_OFFSETS as OFF,
  SIETCH_COUNT,
  SIETCH_SIZE,
  TROOP_COUNT,
  TROOP_SIZE,
  NPC_COUNT,
  NPC_STRIDE,
  SMUGGLER_COUNT,
  SMUGGLER_STRIDE,
  CHARACTER_NAMES,
  GAME_STAGES,
  TROOP_JOBS,
  TROOP_HARKONNEN,
  LOCATION_DS,
  equipmentStr,
  locationName,
  sietchStatusStr,
} from "./constants";

/** A character record (DS:0xFD8 + 16·index). The game compares its first two
 * words with the player's place (DS:4, DS:6) to know who is in the room. */
export interface NPC {
  index: number;
  /** byte 14: who this is (CHARACTER_NAMES), also their dialogue (id*8) and sprites */
  id: number;
  name: string;
  /** byte 0: room number inside the location (1-based) */
  room: number;
  /** byte 1: the location's kind (its appearance byte: 0x20 the palace …) */
  placeType: number;
  /** byte 2: 0x80 when inside a location */
  inside: number;
  /** byte 3: location number (1-based, record DS:0xE4 + 28·n) */
  location: number;
  /** byte 15: 0x40 = follows the player (left out of the room's drawing) */
  flags: number;
}

/** Field offsets inside a character record. */
export const NPC_FIELD = { room: 0, placeType: 1, inside: 2, location: 3, id: 14, flags: 15 } as const;

export interface Smuggler {
  index: number;
  region: number;
  haggle: number;
  harvesters: number;
  ornithopters: number;
  krysknives: number;
  laserguns: number;
  weirding: number;
  priceHarvesters: number;
  priceOrnithopters: number;
  priceKrysknives: number;
  priceLaserguns: number;
  priceWeirding: number;
}

/** A troop record (DS:0x8AA + 27·index; its id is index + 1). Layout: docs/save_format.md. */
export interface Troop {
  index: number;
  troop_id: number;
  /** the next troop at the same location (0 = none) */
  next_troop: number;
  position: number;
  /** +3: job (& 0x0F) and flags (TROOP_OCCUPATION_FLAGS) */
  occupation: number;
  job: number;
  job_name: string;
  /** a Fremen troop working for you (occupation bit 0x80 clear) */
  yours: boolean;
  harkonnen: boolean;
  moving: boolean;
  uncounted: boolean;
  /** +4: the DS address of its location's record, and that location's number (0 = none) */
  location_ptr: number;
  location: number;
  location_name: string;
  map_x: number;
  map_y: number;
  joined_time: number;
  /** +0x0C / +0x0E: the job's two counters (spice: harvest rate and total) */
  counter_a: number;
  counter_b: number;
  /** +0x10 (TROOP_HARKONNEN) */
  flags: number;
  dissatisfaction: number;
  joined_day: number;
  motivation: number;
  spice_skill: number;
  army_skill: number;
  eco_skill: number;
  equipment: number;
  equipment_str: string;
  /** +0x1A, a byte */
  population: number;
}

export interface Sietch {
  index: number;
  byte0: number;
  region: number;
  subregion: number;
  name: string;
  coord1: number;
  coord2: number;
  pos_x: number;
  pos_y: number;
  appearance: number;
  troop_id: number;
  status: number;
  status_str: string;
  discovered: boolean;
  prospected: boolean;
  windtrap: boolean;
  inventory: boolean;
  in_battle: boolean;
  vegetation: boolean;
  stage_gate: number;
  spice_field: number;
  spice_amount: number;
  spice_density: number;
  harvesters: number;
  ornithopters: number;
  knives: number;
  guns: number;
  weirding: number;
  atomics: number;
  bulbs: number;
}

// field name -> [offset within record, size]; "job" writes the occupation's low 4 bits only
const TROOP_FIELDS: Record<string, [number, number]> = {
  troop_id: [0, 1], next_troop: [1, 1], position: [2, 1],
  occupation: [3, 1], job: [3, 1], location_ptr: [4, 2],
  map_x: [6, 2], map_y: [8, 2], joined_time: [0x0a, 2],
  counter_a: [0x0c, 2], counter_b: [0x0e, 2], flags: [0x10, 2],
  dissatisfaction: [0x12, 2], joined_day: [0x14, 1],
  motivation: [0x15, 1], spice_skill: [0x16, 1], army_skill: [0x17, 1],
  eco_skill: [0x18, 1], equipment: [0x19, 1], equip: [0x19, 1],
  population: [0x1a, 1],
};

/** A troop's +4 (the DS address of its location's record) as a location number, else 0. */
export function troopLocation(ptr: number): number {
  const d = ptr - LOCATION_DS;
  const n = d / SIETCH_SIZE;
  return d >= 0 && Number.isInteger(n) && n >= 1 && n <= SIETCH_COUNT ? n : 0;
}

const SIETCH_FIELDS: Record<string, [number, number]> = {
  byte0: [0x00, 1], region: [0x01, 1], subregion: [0x02, 1],
  appearance: [0x09, 1], troop_id: [0x0a, 1], troop: [0x0a, 1],
  status: [0x0b, 1], stage_gate: [0x0c, 1],
  spice_field: [0x11, 1], spice_amount: [0x12, 1], spice: [0x12, 1],
  spice_density: [0x13, 1],
  harvesters: [0x15, 1], ornithopters: [0x16, 1],
  knives: [0x17, 1], guns: [0x18, 1],
  weirding: [0x19, 1], atomics: [0x1a, 1], bulbs: [0x1b, 1],
};

export class DuneSave {
  data: Uint8Array;
  compressedSize: number;
  decompressedSize: number;

  constructor(raw: Uint8Array) {
    this.data = savDecode(raw);
    this.compressedSize = raw.length;
    this.decompressedSize = this.data.length;
    // Highest field we read is contact_distance @0x5594. A real save
    // decompresses to ~22146 bytes; anything much shorter is corrupt.
    const MIN = OFF.contact_distance + 1;
    if (this.data.length < MIN) {
      throw new Error(
        `This .SAV decompressed to only ${this.data.length} bytes (a valid save is ~22146). ` +
          `The file looks corrupted — on Windows this is almost always Git rewriting line endings in binary ` +
          `files. Fix: 'git config core.autocrlf false', then re-checkout (see the repo .gitattributes / README).`,
      );
    }
  }

  u8(o: number): number {
    return this.data[o];
  }
  u16(o: number): number {
    return this.data[o] | (this.data[o + 1] << 8);
  }
  w8(o: number, v: number): void {
    this.data[o] = v & 0xff;
  }
  w16(o: number, v: number): void {
    this.data[o] = v & 0xff;
    this.data[o + 1] = (v >> 8) & 0xff;
  }

  // --- globals ---
  get gameStage() { return this.u8(OFF.game_stage); }
  set gameStage(v: number) { this.w8(OFF.game_stage, v); }
  get charisma() { return this.u8(OFF.charisma); }
  set charisma(v: number) { this.w8(OFF.charisma, v); }
  get ralliedTroops() { return this.u8(OFF.rallied_troops); }
  set ralliedTroops(v: number) { this.w8(OFF.rallied_troops, v); }
  get spice() { return this.u16(OFF.spice); }
  set spice(v: number) { this.w16(OFF.spice, v); }
  /** The game time DS:2 (get_ingame_time_of_day @0x1AE0, get_ingame_day_in_ax @0x1AD1). */
  get datetimeRaw() { return this.u16(OFF.datetime); }
  get hour() { return this.datetimeRaw & 0xf; }
  /** The day the game shows: a new day starts at hour 13. */
  get day() { return (this.datetimeRaw + 3) >> 4; }
  setTime(day?: number, hour?: number) {
    const d = day ?? this.day;
    const h = (hour ?? this.hour) & 0xf;
    this.w16(OFF.datetime, (Math.max(0, d - (h >= 13 ? 1 : 0)) << 4) | h);
  }
  get contactDistance() { return this.u8(OFF.contact_distance); }
  set contactDistance(v: number) { this.w8(OFF.contact_distance, v); }

  get stageName(): string {
    return GAME_STAGES[this.gameStage] ?? "Unknown";
  }

  // --- troops ---
  troopOffset(idx: number) { return OFF.troop_block + idx * TROOP_SIZE; }

  troop(idx: number): Troop {
    const off = this.troopOffset(idx);
    const d = this.data;
    const w = (o: number) => d[off + o] | (d[off + o + 1] << 8);
    const occupation = d[off + 3];
    const flags = w(0x10);
    const harkonnen = !!(flags & TROOP_HARKONNEN);
    const location = troopLocation(w(4));
    const equipment = d[off + 0x19];
    return {
      index: idx,
      troop_id: d[off], next_troop: d[off + 1], position: d[off + 2],
      occupation, job: occupation & 0x0f, job_name: TROOP_JOBS[occupation & 0x0f] ?? `?${occupation & 0x0f}`,
      yours: !harkonnen && !(occupation & 0x80), harkonnen,
      moving: !!(occupation & 0x40), uncounted: !!(occupation & 0x20),
      location_ptr: w(4), location, location_name: location ? this.sietch(location - 1).name : "",
      map_x: w(6), map_y: w(8), joined_time: w(0x0a),
      counter_a: w(0x0c), counter_b: w(0x0e),
      flags, dissatisfaction: w(0x12), joined_day: d[off + 0x14],
      motivation: d[off + 0x15], spice_skill: d[off + 0x16], army_skill: d[off + 0x17],
      eco_skill: d[off + 0x18], equipment, equipment_str: equipmentStr(equipment),
      population: d[off + 0x1a],
    };
  }

  allTroops(): Troop[] {
    return Array.from({ length: TROOP_COUNT }, (_, i) => this.troop(i));
  }

  setTroopField(idx: number, field: string, value: number): boolean {
    const f = TROOP_FIELDS[field];
    if (!f) return false;
    const [foff, fsize] = f;
    const off = this.troopOffset(idx) + foff;
    if (field === "job") value = (this.data[off] & 0xf0) | (value & 0x0f);
    if (fsize === 1) this.w8(off, value);
    else this.w16(off, value);
    return true;
  }

  // --- sietches ---
  sietchOffset(idx: number) { return OFF.sietch_block + idx * SIETCH_SIZE; }

  sietch(idx: number): Sietch {
    const off = this.sietchOffset(idx);
    const d = this.data;
    const status = d[off + 0x0b];
    return {
      index: idx,
      byte0: d[off + 0x00],
      region: d[off + 0x01],
      subregion: d[off + 0x02],
      name: locationName(d[off + 0x01], d[off + 0x02]),
      coord1: d[off + 0x03],
      coord2: d[off + 0x04],
      pos_x: d[off + 0x07],
      pos_y: d[off + 0x08],
      appearance: d[off + 0x09],
      troop_id: d[off + 0x0a],
      status,
      status_str: sietchStatusStr(status),
      discovered: !(status & 0x80),
      prospected: !!(status & 0x40),
      windtrap: !!(status & 0x20),
      inventory: !!(status & 0x10),
      in_battle: !!(status & 0x02),
      vegetation: !!(status & 0x01),
      stage_gate: d[off + 0x0c],
      spice_field: d[off + 0x11],
      spice_amount: d[off + 0x12],
      spice_density: d[off + 0x13],
      harvesters: d[off + 0x15],
      ornithopters: d[off + 0x16],
      knives: d[off + 0x17],
      guns: d[off + 0x18],
      weirding: d[off + 0x19],
      atomics: d[off + 0x1a],
      bulbs: d[off + 0x1b],
    };
  }

  allSietches(): Sietch[] {
    return Array.from({ length: SIETCH_COUNT }, (_, i) => this.sietch(i));
  }

  setSietchField(idx: number, field: string, value: number): boolean {
    const f = SIETCH_FIELDS[field];
    if (!f) return false;
    this.w8(this.sietchOffset(idx) + f[0], value);
    return true;
  }

  // --- characters (DS:0xFD8, 16 × 16 bytes) ---
  npcOffset(idx: number) { return OFF.npc_data + idx * NPC_STRIDE; }

  npc(idx: number): NPC {
    const o = this.npcOffset(idx);
    const d = this.data;
    const id = d[o + NPC_FIELD.id];
    return {
      index: idx,
      id,
      name: CHARACTER_NAMES[id] ?? `character 0x${id.toString(16).toUpperCase().padStart(2, "0")}`,
      room: d[o + NPC_FIELD.room],
      placeType: d[o + NPC_FIELD.placeType],
      inside: d[o + NPC_FIELD.inside],
      location: d[o + NPC_FIELD.location],
      flags: d[o + NPC_FIELD.flags],
    };
  }
  allNpcs(): NPC[] {
    return Array.from({ length: NPC_COUNT }, (_, i) => this.npc(i));
  }
  /** fieldOffset: one of NPC_FIELD */
  setNpcByte(idx: number, fieldOffset: number, value: number) {
    this.w8(this.npcOffset(idx) + fieldOffset, value);
  }

  // --- Smugglers (0x54F6, 6 × 17 bytes) ---
  smugglerOffset(idx: number) { return OFF.smuggler_data + idx * SMUGGLER_STRIDE; }

  smuggler(idx: number): Smuggler {
    const o = this.smugglerOffset(idx);
    const d = this.data;
    return {
      index: idx,
      region: d[o],
      haggle: d[o + 1],
      harvesters: d[o + 4],
      ornithopters: d[o + 5],
      krysknives: d[o + 6],
      laserguns: d[o + 7],
      weirding: d[o + 8],
      priceHarvesters: d[o + 9],
      priceOrnithopters: d[o + 10],
      priceKrysknives: d[o + 11],
      priceLaserguns: d[o + 12],
      priceWeirding: d[o + 13],
    };
  }
  allSmugglers(): Smuggler[] {
    return Array.from({ length: SMUGGLER_COUNT }, (_, i) => this.smuggler(i));
  }
  setSmugglerByte(idx: number, fieldOffset: number, value: number) {
    this.w8(this.smugglerOffset(idx) + fieldOffset, value);
  }

  /** Re-compress the (possibly edited) buffer back to a .SAV byte array. */
  serialize(): Uint8Array {
    return savEncode(this.data);
  }
}

export const SAVE_FIELD_NAMES = {
  troop: Object.keys(TROOP_FIELDS),
  sietch: Object.keys(SIETCH_FIELDS),
};
