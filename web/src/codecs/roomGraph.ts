/**
 * How the rooms of each location connect: the game's own exit table.
 *
 * Source: DNCDPRG.EXE (CD v3.7) data segment, read from the Cryogenic listing
 * (doc/DNCDPRG.lst, seg001). `ui_click_room_up/right/down/left` (@0x3F15) call
 * `loc_03efe`, which looks up the current room's record:
 *
 *   si = word [0x13C4 + 2 * locationType]     ; one layout per location type
 *   si += (room - 1) * 5                     ; rooms are numbered from 1
 *   record = [section, up, right, down, left]
 *
 * locationType is the sietch record's appearance byte (+0x09 in the save):
 * 0x00-0x1F sietches, 0x20 the palace, 0x21-0x27 villages, 0x28-0x2F
 * Harkonnen fortresses, 0x30 the last fortress (calc_SAL_index @0x5E4F picks the
 * SAL file with the same thresholds).
 *
 * `section` is what draw_SAL (@0x3B59) draws: (section - 1) & 0x0F is the
 * section inside the SAL file and (section - 1) >> 4 picks the furniture sheet,
 * resource 0x13 + n (none for n = 0, see SHEET_BY_NIBBLE).
 *
 * An exit byte is 0 for no exit, 1..0x7F for a room of the same location,
 * 0x80 | room for a door the story opens later (the intro script clears the bit
 * with `and byte [..], 7Fh` @0x1027, 0x102F, 0x10A4, 0x1188), and 0xFC..0xFF to
 * walk out into the desert (ui_click_move_room @0x3F27, `js` branch).
 */
import { roomSky, type SkyFile } from "./sky";

/** DS:0x1225..0x13C3, the 5-byte room records of every layout. */
const TABLE_BASE = 0x1225;
const TABLE_END = 0x13c4;
const TABLE_HEX =
  "4c0200fd003a0700018ccf0000000b620a0007004b0000000a150b0000005d048b02882600870c006300000a00610905" +
  "040064008306075e080200000102fefdfc72000001000102fefdfc73000001000102fefdfc74000001000102fefdfc75" +
  "000001000102fefdfc76000001000102fefdfc770300010072000002000103fefdfc78000003007b020001000102fefd" +
  "fc7a0300010072000002000103fefdfc79040003007b020001007d000002000103fefdfc7c040003007b020001007d00" +
  "0002000103fefdfc74040003007b020001007d000002000102fefdfc750403010072000000027d000002000102fefdfc" +
  "760300010073040002007d000003000102fefdfc770304010072000002007d000000020103fefdfc78040003007b0200" +
  "01007d000002000102fefdfc7a0304010072000002007d000000020103fefdfc7c050003007b020001007d00050000de" +
  "0000020401fffefdfc0102fefdfca700030100a6000000020202fefdfca700000103a6000200000302fefdfca7000301" +
  "00a6000000020402fefdfca700000103a6000200000502fefdfca800000100";

/** DS:0x13C4, the layout pointer for each location type 0x00..0x30. */
const LAYOUT_PTRS = [
  0x1261, 0x126b, 0x1275, 0x127f, 0x1289, 0x1293, 0x12a2, 0x12b1, 0x12c0, 0x12d4, 0x12e8, 0x12fc, 0x1310, 0x1324, 0x1338,
  0x134c, 0x1360, 0x126b, 0x1275, 0x127f, 0x1289, 0x1293, 0x12a2, 0x12b1, 0x12c0, 0x12d4, 0x12e8, 0x12fc, 0x1310, 0x1324,
  0x1338, 0x134c, 0x1225, 0x1379, 0x1379, 0x1379, 0x1379, 0x1379, 0x1379, 0x1379, 0x137e, 0x138d, 0x139c, 0x13ab, 0x137e,
  0x138d, 0x139c, 0x13ab, 0x13ba,
];

const TABLE = (() => {
  const b = new Uint8Array(TABLE_HEX.length / 2);
  for (let i = 0; i < b.length; i++) b[i] = parseInt(TABLE_HEX.slice(i * 2, i * 2 + 2), 16);
  return b;
})();

/** The layout of a location kind (appearance byte): its rooms start here. */
export function layoutPtr(kind: number): number {
  return LAYOUT_PTRS[Math.max(0, Math.min(kind, LAYOUT_PTRS.length - 1))];
}

/** Address of a room's 5-byte record (loc_03efe @0x3EFE). */
export const roomRecordPtr = (kind: number, room: number) => layoutPtr(kind) + (room - 1) * 5;

/** A room record as the EXE ships it (the palace's live copy is in the save). */
export function staticRoomRecord(ptr: number): Uint8Array | null {
  if (ptr < TABLE_BASE || ptr + 5 > TABLE_END) return null;
  return TABLE.slice(ptr - TABLE_BASE, ptr - TABLE_BASE + 5);
}

/**
 * Furniture sheet for each value of (section - 1) >> 4: resource 0x13 + n from
 * the engine's resource-name table (DS:0x31FF). n = 0 opens nothing, so the
 * room's sprites come from whatever the engine loaded last (the outside
 * backdrop for a location's first room).
 */
export const SHEET_BY_NIBBLE: readonly (string | null)[] = [
  null, "PROUGE.HSQ", "COMM.HSQ", "EQUI.HSQ", "BALCON.HSQ", "CORR.HSQ", "POR.HSQ", "SIET1.HSQ",
  "XPLAIN9.HSQ", null /* "libre": unused slot */, "BUNK.HSQ", "FINAL.HSQ", "SERRE.HSQ", "BOTA.HSQ", "PALPLAN.HSQ", null,
];

/**
 * The full-screen backdrops behind a location's first room (the view from
 * outside), by SAL kind: resource [DS:0x1972 + kind] + direction, at most
 * [DS:0x1977 + kind] of them (loc_0380c @0x380C). The direction is the one
 * the player arrived from.
 */
export const OUTSIDE_BACKDROPS: Record<string, readonly string[]> = {
  "SIET.SAL": ["DS0.HSQ", "DS1.HSQ", "DS2.HSQ", "DS3.HSQ", "DS4.HSQ"],
  "PALACE.SAL": ["DP1.HSQ", "DP0.HSQ", "DP2.HSQ", "DP3.HSQ"],
  /** villages: VIL1–6 close up (the game picks one by region, loc_0380C), DV1–4 from afar */
  "VILG.SAL": ["VIL1.HSQ", "VIL2.HSQ", "VIL3.HSQ", "VIL4.HSQ", "VIL5.HSQ", "VIL6.HSQ", "DV1.HSQ", "DV2.HSQ", "DV3.HSQ", "DV4.HSQ"],
  "HARK.SAL": ["DF1.HSQ", "DF2.HSQ", "DF3.HSQ", "DF4.HSQ"],
  /** location type 0x30 uses HARK.SAL with its own backdrops */
  "HARK.SAL#0x30": ["DH0.HSQ", "DH1.HSQ", "DH2.HSQ", "DH3.HSQ"],
};

/**
 * What each outside view shows, for the Rooms tab's picker. A village's close
 * view follows its region (VIL1 + region/2, scene.ts outsideBackdrop): one
 * village each in the game's table. The others are the place seen from
 * further and further away (desert.ts: by how many rows you are from it).
 */
export const VIEW_LABELS: Record<string, string> = {
  "VIL1.HSQ": "Arrakeen-Pyons",
  "VIL2.HSQ": "Tuono-Pyons",
  "VIL3.HSQ": "Oxtyn-Pyons",
  "VIL4.HSQ": "Tsympo-Pyons",
  "VIL5.HSQ": "Haga-Pyons",
  "VIL6.HSQ": "Sihaya-Pyons",
  "DV1.HSQ": "from afar",
  "DV2.HSQ": "further",
  "DV3.HSQ": "further",
  "DV4.HSQ": "furthest",
};

/** Index into a record's exits, in the game's order (bp = 1..4). */
export const DIRS = ["up", "right", "down", "left"] as const;
export type Dir = (typeof DIRS)[number];
export const DIR_DELTA: Record<Dir, [number, number]> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] };
export const OPPOSITE: Record<Dir, Dir> = { up: "down", right: "left", down: "up", left: "right" };

export type Exit =
  | { kind: "none" }
  | { kind: "room"; room: number; locked: boolean }
  | { kind: "outside" };

export function decodeExit(b: number): Exit {
  if (b === 0) return { kind: "none" };
  if (b >= 0xfc) return { kind: "outside" };
  if (b & 0x80) return { kind: "room", room: b & 0x7f, locked: true };
  return { kind: "room", room: b, locked: false };
}

export interface Room {
  /** 1-based, as the game numbers them */
  room: number;
  /** the record's section byte */
  sectionByte: number;
  /** section inside the SAL file (0-based, as the Rooms tab lists them) */
  salSection: number;
  /** furniture sheet, or null when the engine opens none */
  sheet: string | null;
  exits: Record<Dir, Exit>;
  /** other section bytes the story writes into this record (other looks of the room) */
  variants: number[];
}

/**
 * Section bytes the game writes into a record during the story, by layout
 * address and room: the equipment room's later look (`dec byte [122Ah]`
 * @0x1011: 0x3A → 0x39) and the communications room's two others
 * (`mov [1248h], ch` @0x2F83 with ch = 0x27 or 0x28).
 */
const STORY_VARIANTS: Record<number, Record<number, number[]>> = {
  0x1225: { 2: [0x39], 8: [0x27, 0x28] },
};

export interface Layout {
  /** table address, for identity */
  ptr: number;
  /** location types (appearance bytes) that use this layout */
  types: number[];
  salFile: string;
  rooms: Room[];
}

/** Which SAL file a location type draws from (calc_SAL_index thresholds). */
export function salFileForType(t: number): string {
  if (t < 0x20) return "SIET.SAL";
  if (t < 0x21) return "PALACE.SAL";
  if (t < 0x28) return "VILG.SAL";
  return "HARK.SAL";
}

export function roomView(sectionByte: number): { salSection: number; sheet: string | null } {
  const s = (sectionByte - 1) & 0xff;
  return { salSection: s & 0x0f, sheet: SHEET_BY_NIBBLE[s >> 4] ?? null };
}

function readLayout(ptr: number): Room[] {
  const ends = [...new Set(LAYOUT_PTRS), TABLE_END].sort((a, b) => a - b);
  const end = ends.find((e) => e > ptr) ?? TABLE_END;
  const rooms: Room[] = [];
  for (let p = ptr, n = 1; p + 5 <= end; p += 5, n++) {
    const r = TABLE.subarray(p - TABLE_BASE, p - TABLE_BASE + 5);
    const v = roomView(r[0]);
    rooms.push({
      room: n,
      sectionByte: r[0],
      salSection: v.salSection,
      sheet: v.sheet,
      exits: { up: decodeExit(r[1]), right: decodeExit(r[2]), down: decodeExit(r[3]), left: decodeExit(r[4]) },
      variants: STORY_VARIANTS[ptr]?.[n] ?? [],
    });
  }
  return rooms;
}

/** Every distinct layout, in table order of first use. */
export const LAYOUTS: readonly Layout[] = (() => {
  const byPtr = new Map<number, Layout>();
  LAYOUT_PTRS.forEach((ptr, t) => {
    const have = byPtr.get(ptr);
    if (have) have.types.push(t);
    else byPtr.set(ptr, { ptr, types: [t], salFile: salFileForType(t), rooms: readLayout(ptr) });
  });
  return [...byPtr.values()];
})();

export function layoutsFor(salFile: string): Layout[] {
  const f = salFile.toUpperCase();
  return LAYOUTS.filter((l) => l.salFile === f);
}

export const hex2 = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(2, "0");

/** Short label for a layout, e.g. "Palace" or "Sietch layout 3 (0x03, 0x13)". */
export function layoutLabel(l: Layout, i: number): string {
  const types = l.types.map(hex2).join(", ");
  if (l.salFile === "PALACE.SAL") return "Palace";
  if (l.salFile === "VILG.SAL") return `Village (${hex2(l.types[0])}–${hex2(l.types[l.types.length - 1])})`;
  if (l.salFile === "HARK.SAL") return `${l.types.includes(0x30) ? "Last fortress" : "Fortress " + (i + 1)} (${types})`;
  return `Sietch layout ${i + 1} (${types})`;
}

/**
 * A readable room name. Rooms are named after their art sheet (the game has no
 * room names); room 1 of every location is the view from outside, and the
 * palace's room 10 is the throne room of the first scene.
 */
const SHEET_ROOM_NAMES: Record<string, string> = {
  "PROUGE.HSQ": "Red room",
  "COMM.HSQ": "Communications",
  "EQUI.HSQ": "Equipment room",
  "BALCON.HSQ": "Balcony",
  "CORR.HSQ": "Corridor",
  "POR.HSQ": "Hall",
  "SIET1.HSQ": "Cave",
  "BUNK.HSQ": "Bunker",
  "SERRE.HSQ": "Greenhouse",
  "BOTA.HSQ": "Garden",
};
export function roomName(l: Layout, r: Room): string {
  if (r.room === 1) return "Outside";
  if (l.salFile === "PALACE.SAL" && r.room === 10) return "Throne room";
  return (r.sheet && SHEET_ROOM_NAMES[r.sheet]) || `Room ${r.room}`;
}

/** All section bytes a room can show: its own first, then the story's others. */
export const roomLooks = (r: Room) => [r.sectionByte, ...r.variants];

/** The room (and which of its looks) that draws a given SAL section, if any. */
export function roomForSection(l: Layout, salSection: number): { room: Room; sectionByte: number } | null {
  for (const r of l.rooms)
    for (const b of roomLooks(r)) if (roomView(b).salSection === salSection) return { room: r, sectionByte: b };
  return null;
}

/**
 * Which sky palette lights a room, if any: every location's outside view
 * (SKYDN.HSQ), the palace balcony (room 5, `cmp ax, 2005h` @0x39F8 →
 * draw_sky, SKYDN.HSQ) and the garden of sietch layout 0x10 (room 5,
 * `cmp ax, 1005h` @0x39FD, SKY.HSQ). The last two are drawn over the sky.
 */
export function skyFileOf(l: Layout, r: Room): SkyFile | null {
  if (r.room === 1) return "SKYDN.HSQ";
  for (const t of l.types) {
    const f = roomSky(t, r.room);
    if (f) return f;
  }
  return null;
}

export const usesSkyPalette = (l: Layout, r: Room): boolean => skyFileOf(l, r) !== null;

/** Drawn over the sky (draw_sky: the balcony and the garden), not a view of its own. */
export const drawnOverSky = (l: Layout, r: Room): boolean => r.room !== 1 && skyFileOf(l, r) !== null;

/** The backdrop behind a room, if it is a location's outside view. */
export function outsideBackdrops(l: Layout, r: Room): readonly string[] {
  if (r.room !== 1) return [];
  if (l.types.includes(0x30)) return OUTSIDE_BACKDROPS["HARK.SAL#0x30"];
  return OUTSIDE_BACKDROPS[l.salFile] ?? [];
}

/**
 * Grid positions for a mini map: walk the exits from room 1 (up = one row up,
 * and so on). A room whose cell is taken goes to the nearest free cell, so a
 * layout that doesn't fold flat still shows every room.
 */
export function mapLayout(rooms: readonly Room[]): Map<number, [number, number]> {
  const pos = new Map<number, [number, number]>();
  const used = new Set<string>();
  const key = (x: number, y: number) => `${x},${y}`;
  const place = (room: number, x: number, y: number) => {
    let best: [number, number] = [x, y];
    if (used.has(key(x, y))) {
      outer: for (let d = 1; d < 8; d++) {
        for (let dy = -d; dy <= d; dy++)
          for (let dx = -d; dx <= d; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dy)) !== d) continue;
            if (!used.has(key(x + dx, y + dy))) {
              best = [x + dx, y + dy];
              break outer;
            }
          }
      }
    }
    pos.set(room, best);
    used.add(key(best[0], best[1]));
  };
  const byNum = new Map(rooms.map((r) => [r.room, r]));
  const start = rooms[0];
  if (!start) return pos;
  place(start.room, 0, 0);
  const queue = [start.room];
  while (queue.length) {
    const r = byNum.get(queue.shift()!)!;
    const [x, y] = pos.get(r.room)!;
    for (const d of DIRS) {
      const e = r.exits[d];
      if (e.kind !== "room" || pos.has(e.room) || !byNum.has(e.room)) continue;
      place(e.room, x + DIR_DELTA[d][0], y + DIR_DELTA[d][1]);
      queue.push(e.room);
    }
  }
  // Rooms no exit reaches (none in the shipped tables) go in a row below.
  let spare = 0;
  const maxY = Math.max(0, ...[...pos.values()].map((p) => p[1]));
  for (const r of rooms) if (!pos.has(r.room)) place(r.room, spare++, maxY + 2);
  return pos;
}
