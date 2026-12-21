/**
 * ReDune codecs — game constants.
 * Ported from lib/constants.py (subset needed by the web app).
 * All offsets are 0-indexed (CD v3.7).
 */

/**
 * Offsets into a decoded save (savDecode: the 6 header bytes + the game's
 * 0x567A-byte memory image). The image ends with DS:0x0000..0x1260, so a
 * game variable DS:x sits at `ds_base + x` (the game time DS:2 is also the
 * file's first word, which pins it down). The old values for charisma,
 * stage, spice and time were one byte early (they came from DuneEdit2's
 * offsets, which were already 0-based).
 */
export const SAVE_OFFSETS = {
  /** DS:0 of the game's data segment */
  ds_base: 0x441f,
  /** DS:0xAA76, the live DIALOGUE table: byte 0 bit 7 of a line = said */
  dialogue_table: 0x3227,
  dialogue_state: 0x3338,
  /** DS:0x27 (inc byte [27h] @0x426F) */
  rallied_troops: 0x4446,
  /** DS:0x29 (increase_charisma_by_al @0x6F78) */
  charisma: 0x4448,
  /** DS:0x2A, the story stage */
  game_stage: 0x4449,
  /** DS:0xA0, spice stockpile ×10 kg */
  spice: 0x44bf,
  /** location records, documented 1 byte early: memory record = this + 1 */
  sietch_block: 0x451e,
  troop_block: 0x4cc9, // DS:0x8AA (docs/save_format.md)
  /** DS:0xFD8, the 16 characters (16 bytes each) */
  npc_data: 0x53f7,
  /** not yet checked against the game's code */
  smuggler_data: 0x54f6,
  /** DS:2, the game time: hour = t & 15, day = (t + 3) >> 4 */
  datetime: 0x4421,
  contact_distance: 0x5594,
} as const;

export const SIETCH_COUNT = 70;
export const SIETCH_SIZE = 28;
export const TROOP_COUNT = 68;
export const TROOP_SIZE = 27;
export const NPC_COUNT = 16;
export const NPC_STRIDE = 16;
export const SMUGGLER_COUNT = 6;
export const SMUGGLER_STRIDE = 17;

/**
 * The characters by id (byte 14 of their record), named from their own lines:
 * a character's dialogue is entries id*8 .. id*8+7 of DIALOGUE.HSQ (talking
 * starts at id*8, loc_093DF @0x93DF) and their portrait sprites 2*id, 2*id+1
 * of PERS.HSQ (@0x3D2F).
 */
export const CHARACTER_NAMES: Record<number, string> = {
  0x00: "Duke Leto Atreides",
  0x01: "Jessica Atreides",
  0x02: "Thufir Hawat",
  0x03: "Duncan Idaho",
  0x04: "Gurney Halleck",
  0x05: "Stilgar",
  0x06: "Liet Kynes",
  0x07: "Chani",
  0x08: "Harah",
  0x09: "Baron Vladimir Harkonnen",
  0x0a: "Feyd-Rautha Harkonnen",
  0x0b: "Emperor Shaddam IV",
  0x0c: "Harkonnen captain",
  0x0d: "Smuggler",
  0x0e: "Fremen chief",
  0x0f: "Fremen troop leader",
  0x10: "Messages",
};
/** @deprecated the old (one-off) table; use CHARACTER_NAMES */
export const NPC_SPRITES = CHARACTER_NAMES;

export const GAME_STAGES: Record<number, string> = {
  0x00: "Start (intro sequence)",
  0x01: "Met Gurney",
  0x04: "Find Prospectors",
  0x08: "Prospectors Found",
  0x0c: "Found Communications",
  0x10: "Found Harvester",
  0x14: "Post-Harvester",
  0x18: "Ecology Intro",
  0x1c: "Water Discovery",
  0x20: "Mid-Game",
  0x24: "Sietch Tuek",
  0x28: "Pre-Stilgar",
  0x2c: "Take Stilgar",
  0x30: "Post-Stilgar",
  0x35: "Leto Left",
  0x38: "Harkonnen Push",
  0x3c: "Resistance",
  0x40: "Counter-Attack",
  0x48: "Pre-Worm Riding",
  0x4f: "Can Worm-Ride",
  0x50: "Rode Worm",
  0x58: "Army Building",
  0x60: "Find Chani",
  0x64: "Chani Kidnapped",
  0x68: "Chani Returned",
  0xc8: "Ending / Victory",
};

/**
 * A troop's job = occupation (+3) & 0x0F: bits 2-3 the speciality (0 spice,
 * 4 army, 8 ecology: SPECIALIZE IN ... @0x6A71 / @0x6A83 / @0x6A87), bits 0-1
 * the task (1 @0x6A2B/@0x6A45, 2 @0x6A2F attack, 3 @0x6A33 search for
 * equipment); the game dispatches on it @0x6C15. Names: COMMAND1 strings
 * 35-46. 12 is what the Harkonnen troops have (occupation 0x8C).
 */
export const TROOP_JOBS: Record<number, string> = {
  0: "Spice Mining",
  1: "Spice Prospecting",
  2: "Awaiting orders",
  3: "Search for Equipment",
  4: "Military Training",
  5: "Espionage",
  6: "Attacks",
  7: "Search for Equipment",
  8: "Irrigation & Tree Care",
  9: "Wind-trap Assembly",
  10: "Bulb growing",
  11: "Search for Equipment",
  12: "(Harkonnen)",
};

/** The rest of the occupation byte. */
export const TROOP_OCCUPATION_FLAGS: [number, string][] = [
  [0x80, "not working for you yet"],
  [0x40, "on the move"],
  [0x20, "not counted"],
  [0x10, "bit 0x10"],
];

/** A troop's flags word (+0x10): a Harkonnen troop. */
export const TROOP_HARKONNEN = 0x80;

/** Location n's record is at DS:0xE4 + 28n (n = 1..70; save sietch index n - 1). */
export const LOCATION_DS = 0xe4;

/**
 * A troop's equipment (+0x19): bit 0x80 first, in the order of a location's
 * equipment counts (+0x14..0x1A), as loc_07F27 @0x7F27 walks them.
 */
export const EQUIPMENT_FLAGS: [number, string][] = [
  [0x80, "Harvesters"],
  [0x40, "Ornithopters"],
  [0x20, "Krysknives"],
  [0x10, "LaserGuns"],
  [0x08, "Weirding"],
  [0x04, "Atomics"],
  [0x02, "Bulbs"],
];

export function equipmentStr(val: number): string {
  const parts = EQUIPMENT_FLAGS.filter(([bit]) => val & bit).map(([, n]) => n);
  return parts.length ? parts.join(", ") : "None";
}

export const LOCATION_FIRST_NAMES: Record<number, string> = {
  1: "Arrakeen", 2: "Carthag", 3: "Tuono", 4: "Habbanya",
  5: "Oxtyn", 6: "Tsympo", 7: "Bledan", 8: "Ergsun",
  9: "Haga", 10: "Cielago", 11: "Sihaya", 12: "Celimyn",
};

export const LOCATION_SECOND_NAMES: Record<number, string> = {
  1: "(Atreides)", 2: "(Harkonnen)", 3: "Tabr", 4: "Timin",
  5: "Tuek", 6: "Harg", 7: "Clam", 8: "Tsymyn",
  9: "Siet", 10: "Pyons", 11: "Pyort",
};

export function locationName(region: number, subregion: number): string {
  const first = LOCATION_FIRST_NAMES[region] ?? `?${region}`;
  const second = LOCATION_SECOND_NAMES[subregion] ?? `?${subregion}`;
  return subregion <= 2 ? `${first} ${second}` : `${first}-${second}`;
}

/**
 * Places the game never reveals, by save index (location number − 1): no
 * chapter's list names them (loc_0105B's tables, run for every chapter in
 * test/hiddenPlaces.test.ts) and their stage gate is 0xFF, so they're never
 * spotted from the air (loc_04101: GameStage ≥ +0x0B, at most 0xC8) nor
 * pointed at by a troop leader (loc_05274); a sietch isn't found by the
 * green spreading or by espionage either (fortresses only). No code names
 * the record (DS:0x870) at all.
 */
export const NEVER_FOUND: Record<number, string> = {
  68:
    "No event in the game reveals Celimyn-Tuek: its stage gate is 0xFF and no chapter's list names it " +
    "(its neighbour Celimyn-Harg, also 0xFF, is revealed by chapter 0x48). It's a complete sietch otherwise: " +
    "look 3, spice field 0x35 at density 140, 1 harvester, 1 ornithopter and 3 krys knives, no troop, no water. " +
    "It lies 16 from Habbanya-Tabr and Habbanya-Tuek, far from the other Celimyn sietches.",
};

export const SIETCH_STATUS_FLAGS: [number, string][] = [
  [0x01, "Vegetation"],
  [0x02, "InBattle"],
  [0x10, "Inventory"],
  [0x20, "WindTrap"],
  [0x40, "Prospected"],
  [0x80, "Undiscovered"],
];

export function sietchStatusStr(val: number): string {
  const parts = SIETCH_STATUS_FLAGS.filter(([bit]) => val & bit).map(([, n]) => n);
  return parts.length ? parts.join(", ") : "Visible";
}

// Which decoration sprite sheet pairs with each SAL room file (normal mode).
// Recommended sheet to load for rendering each SAL's *sprite tiles*.
// Ground truth (draw_SAL @0x13B59): the SAL sprite indices are drawn from a
// context sheet chosen at runtime by the engine section number's high nibble
// (resource 0x13+nibble: GENERIC, PROGUE, COMM, EQUI, BALCON, CORR, POR, SIET1…),
// so the SAL geometry is REUSED across room contexts with different furniture
// sheets. SIET rooms resolve cleanly to SIET1.HSQ (66 sprites + own palette);
// PALACE/VILG/HARK rooms are per-room context sheets (no single sheet), so the
// backdrop sheet is the safe default and the user can pick a furniture sheet
// from SAL_FURNITURE_SHEETS. (The per-room "decoration HSQ" — MAP2/MIRROR/DS0/
// DS1 from calc_SAL_index — are the full-screen *backdrop* layers, not the tiles.)
export const SAL_DECORATION: Record<string, string> = {
  "SIET.SAL": "SIET1.HSQ", // confirmed sietch furniture sheet (self-contained palette)
  "PALACE.SAL": "MIRROR.HSQ", // backdrop; furniture is per-room context (COMM/EQUI/BALCON/CORR/POR)
  "VILG.SAL": "DS0.HSQ",
  "HARK.SAL": "DS1.HSQ",
};

/** Room furniture/context sprite sheets the user can try in the Rooms tab. */
export const SAL_FURNITURE_SHEETS = [
  "SIET1.HSQ", "COMM.HSQ", "EQUI.HSQ", "BALCON.HSQ", "CORR.HSQ", "POR.HSQ",
  "GENERIC.HSQ", "MIRROR.HSQ", "MIXR.HSQ", "ICONES.HSQ", "MAP2.HSQ", "DS0.HSQ", "DS1.HSQ",
];

export function recommendedDecoration(salName: string): string | undefined {
  return SAL_DECORATION[salName.toUpperCase()];
}

// CONDIT VM operations: index -> [name, symbol, description]
export const CONDIT_OPS: Record<number, [string, string, string]> = {
  0x00: ["EQ", "==", "dx == ax"],
  0x01: ["LT", "<u", "dx < ax unsigned"],
  0x02: ["GT", ">u", "dx > ax unsigned"],
  0x03: ["NE", "!=", "dx != ax"],
  0x04: ["LE", "<=s", "dx <= ax signed"],
  0x05: ["GE", ">=s", "dx >= ax signed"],
  0x06: ["ADD", "+", "dx = dx + ax"],
  0x07: ["SUB", "-", "dx = dx - ax"],
  0x08: ["AND", "&", "dx = dx & ax"],
  0x09: ["OR", "|", "dx = dx | ax"],
};

// Known DS-segment variables referenced by CONDIT bytecodes (offset -> name)
export const CONDIT_VARIABLES: Record<number, string> = {
  0x0002: "GameElapsedTime",
  0x000a: "MapFlags",
  0x000b: "SietchTroopCount",
  0x0010: "SietchBitfield1",
  0x0012: "SietchBitfield2",
  0x0023: "DialogueChoiceState",
  0x0025: "SpiceShipmentCarry",
  0x0026: "SpiceShipmentFlag",
  0x002a: "GameStage",
  0x002b: "GameStageChanged",
  0x0090: "NPCEncounterCounter",
  0x00bf: "BattleFlags",
  0x00c2: "BattlePhase",
  0x00c8: "HarkonnenStrength",
  0x00ea: "EventNPCId",
  0x00f4: "DayNightPhase",
  0x00fb: "WormSignFlag",
  0x00fc: "ConditVarFC",
};
