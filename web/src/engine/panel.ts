/**
 * The command panel under the picture (rows 152–199): what it shows and
 * what each part does, as the game builds it.
 *
 *   - the walk-around menu (loc_02EFB @0x2EFB, entries DS:0x21DC–0x221F:
 *     a COMMAND string number and an action), then the people here
 *     (loc_03090: those not following first, then followers, string
 *     0x78 + character id); more than five lines and the fifth is
 *     "Others..." (0xA0);
 *   - the talk menu (DS:0x1F7E, the second line set by loc_090BD);
 *   - the Mixer Panel's music menu (DS:0x201A);
 *   - the compass (loc_03020): an arrow for each exit 1–0x7F or 0xFB–0xFF,
 *     the red centre (the palace plan) only in the palace;
 *   - the sun and moon dial and the day (@0x1A34, positions DS:0x1E7E);
 *   - the two followers' faces (DS:0x1152 / DS:0x1153, 0xFF = nobody);
 *   - Paul's head over the menu (ui_draw_head_and_shoulders @0x1797,
 *     frame DS:0xE8: 10 = up, it goes down while someone talks).
 *
 * String numbers are the game's (COMMAND entry n − 1).
 */
import type { PanelControl } from "./globe";
import type { GameMemory } from "./memory";
import { inRoom, roomRecord } from "./world";
import { CHIEF, chiefLines } from "./roomTroops";

export type Command =
  // walking around (DS:0x21DC…)
  | "map" // SEE DUNE MAP 0x98 → 0x186B
  | "orni" // TAKE AN ORNITHOPTER 0xA7 → 0x42E9
  | "worm" // CALL A WORM 0xA8 → 0x42D1
  | "attack" // MASSIVE ATTACK 0x9A → 0x7317
  | "fight" // FIGHT FOR A WHOLE DAY 0x9B → 0x0FC5
  | "waitEvening" // WAIT FOR EVENING 0xA5 → 0x0F48
  | "waitMorning" // WAIT FOR MORNING 0xA6 → 0x0F67
  | "messages" // VIEW NEW MESSAGES 0xD7 → 0x283A
  | "oldMessages" // Messages already seen 0xD8 → 0x283E
  | "mirror" // LOOK AT MIRROR 0x99 → 0x0EA6
  | "mixer" // Mixer Panel 0x9E → 0xA3F0
  | "skip" // SKIP TO DESTINATION 0xA9 → 0x4FFB
  | "back" // BACK TO STARTING POINT 0xAC → 0x50A5
  | "nearest" // TOWARDS NEAREST PLACE 0xAA → 0x50C4
  | "destination" // CHANGE DESTINATION 0x58 → 0x497A
  | "person" // 0x78 + id: talk to them
  | "others" // Others... 0xA0
  // the talk menu (DS:0x1F7E)
  | "talk" // >>>> TALK TO ME <<<< 0x90 → 0x9472
  | "follow" // " COME WITH ME " 0x91 → 0x95E2
  | "stay" // " STAY HERE " 0x92 → 0x9533
  | "work" // " WORK FOR ME " 0x96 / " RALLY ME " 0x97 → 0x95C1
  | "orders" // GIVE ORDERS TO TROOP 0x93 → 0x5A03
  | "what" // " WHAT ? " 0x95 → 0x9ED5: the last line again
  | "stopTalking" // STOP TALKING 0x94
  // the Mixer Panel (DS:0x201A)
  | "musicOff" // MUSIC OFF 0x10E
  | "musicGame" // MUSIC ON (GAME RELATIVE) 0x10B
  | "musicCd" // MUSIC ON (CD-STYLE) 0x10A
  | "done" // Done 0xA1
  // the map screen (DS:0x20F2, loc_0878C)
  | "exitMaps" // EXIT MAPS 0x63 → 0x186B
  | "contact" // CONTACT FREMEN TROOPS 0x62 → 0x86CC
  | "density" // SEE SPICE DENSITY 0x64 → 0x53F1
  | "prospectors" // FIND PROSPECTORS 0x67 → 0x5B1E
  // a troop picked on the map (DS:0x210A / 0x2122 / 0x214A, loc_0780A)
  | "askInfo" // ASK FOR MORE INFORMATION 0x4D → 0x7BED
  | "occupation" // CHANGE TROOP OCCUPATION 0x4F → 0x69B3
  | "selectOccupation" // SELECT TROOP OCCUPATION 0x56 (in the same slot)
  | "equipment" // MODIFY EQUIPMENT 0x4E → 0x7CBB
  | "moveTroop" // MOVE TROOP 0x50 → 0x8064
  | "changeDestination" // CHANGE DESTINATION 0x58 → 0x8064 (a troop on the move)
  | "nextTroop" // NEXT TROOP 0x51 → 0x86FA
  | "noMoreOrders" // CUT CONTACT 0x53 / NO MORE ORDERS 0x52 → 0x8763 / 0x8770
  | "cancelTroop" // "  Cancel" 0xA3 → 0xD2E2
  // a place's box on the map (DS:0x20DA / 0x20E6, loc_05FB0; engine/placeBox.ts)
  | "flyThere" // GO THERE FLYING AN ORNI 0x59 → 0x50DB
  | "wormThere" // GO THERE RIDING A WORM 0x5A → 0x50EA
  | "cancelPlace" // "  Cancel" 0xA3 → 0xD2E2 (the box closes, loc_05F91)
  // the orders' menus (engine/troopOrders.ts)
  | "jobSpice" // SPECIALIZE IN SPICE 0x75 → 0x6A71
  | "jobArmy" // ARMY 0x76 → 0x6A83
  | "jobEcology" // ECOLOGY 0x77 → 0x6A87
  | "jobSearch" // GO & SEARCH FOR EQUIPMENT 0x5D → 0x776D / 0x7734 / 0x775C
  | "jobEspionage" // ESPIONAGE 0x5F → 0x6A45
  | "jobAttack" // ATTACK 0x60 → 0x6A2F
  | "jobWindtrap" // ASSEMBLY WIND-TRAP 0x61 → 0x6A2B
  | "cancelOrder" // "  Cancel" 0xA3 → 0xD2E2 (the order's menu closes)
  | "addDestination" // ADD A DESTINATION 0x5B → 0x80C7 (the prospectors; places are added by clicking)
  | "newDestinations" // GIVE NEW DESTINATIONS 0x5C → 0x80D9
  | "moveDone" // Done 0xA1 → 0x8214
  | "equipmentDone" // Done 0xA1 → 0xD2E2 → 0x7D68 (MODIFY EQUIPMENT, DS:0x2012)
  // the globe (DS:0x204A, loc_0B941; DS:0x2062 over the globe)
  | "exitGlobe" // EXIT GLOBE 0xB7 → 0xBC81
  | "results" // SEE RESULTS 0xB1 → 0xB96B
  | "standard" // STANDARD VISION 0xB2 → 0xB961
  | "load" // LOAD GAME 0xB4 → 0xB29E
  | "save" // SAVE GAME 0xB3 → 0xB28C
  | "quit" // EXIT GAME 0xBB → 0x0E3E
  | "seeArea"; // SEE MAP OF THIS AREA 0xB6 (lit while the pointer is on the globe)

export interface MenuEntry {
  /** the game's string number (COMMAND entry str − 1) */
  str: number;
  cmd: Command;
  /** drawn dim, does nothing (bit 0x4000) */
  disabled?: boolean;
  /** "person": the character's id */
  who?: number;
  /** "person" for a Fremen chief: his troop's slot (DS:0x476C, engine/roomTroops.ts) */
  slot?: number;
  /** "flyThere" / "wormThere": the place's record (DS:0x46F8) */
  place?: number;
}

export const MENU_LINES = 5;
export const STR_OTHERS = 0xa0;

export interface WalkMenuOptions {
  /** ornithopters free here (loc_07F27 → DS:0x46FF) */
  freeOrnithopters: number;
}

/** loc_02EFB + loc_03090: the menu while walking around (or flying). */
export function walkMenu(mem: GameMemory, o: WalkMenuOptions): MenuEntry[] {
  const out: MenuEntry[] = [];
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  const room = dx & 0xff;
  const stage = mem.u8(0x2a);
  const worm: MenuEntry = { str: 0xa8, cmd: "worm", disabled: stage < 0x4f };
  const mixer: MenuEntry = { str: 0x9e, cmd: "mixer" };
  if ((bx & 0xff) === 0x80) {
    out.push({ str: 0x98, cmd: "map" });
    if (room === 1) {
      if (mem.u8(0x2b)) out.push({ str: 0x9a, cmd: "attack" }, { str: 0x9b, cmd: "fight" }, worm);
      else out.push({ str: 0xa7, cmd: "orni", disabled: o.freeOrnithopters < 1 });
    } else if (bx >> 8 === 1) {
      // the palace: messages in the comm room (room 8), the mirror in room 9
      if (room === 8 && mem.u8(0xc8)) {
        const seen = mem.u8(0xc9);
        out.push({ str: 0xd7, cmd: "messages", disabled: seen < 1 }, { str: 0xd8, cmd: "oldMessages", disabled: seen >= mem.u8(0xc8) });
      }
      if (room === 9) out.push({ str: 0x99, cmd: "mirror" });
    }
    out.push(mixer);
  } else if (!(mem.u8(0x11c9) & 3)) {
    // on foot
    out.push({ str: 0x98, cmd: "map" }, worm, (mem.u16(2) & 15) < 11 ? { str: 0xa5, cmd: "waitEvening" } : { str: 0xa6, cmd: "waitMorning" }, mixer);
  } else {
    // flying (loc_02FD7)
    if (!mem.u8(0x11cb)) out.push({ str: 0xa9, cmd: "skip" });
    else {
      out.push({ str: 0xac, cmd: "back" });
      if (stage >= 0x32) out.push({ str: 0xaa, cmd: "nearest" });
    }
    out.push({ str: 0x58, cmd: "destination" });
  }
  for (const c of inRoom(mem).list) {
    // loc_030CA: the Fremen chief has a line per troop of yours here (engine/roomTroops.ts)
    const lines = c.id === CHIEF ? chiefLines(mem) : [];
    if (lines.length) for (const l of lines) out.push({ str: l.str, cmd: "person", who: c.id, slot: l.slot });
    else out.push({ str: 0x78 + c.id, cmd: "person", who: c.id });
  }
  return out;
}

/** The talk menu for character `id` (DS:0x1F7E; its second line, loc_090BD). */
export function talkMenu(mem: GameMemory, id: number): MenuEntry[] {
  const c = inRoom(mem).list.find((x) => x.id === id);
  const flags = c ? c.flags : 0;
  let second: MenuEntry;
  if (id === 0x0f) second = { str: 0x93, cmd: "orders" };
  else if (id === 0x0e) second = { str: mem.u8(0x0a) & 0x10 ? 0x97 : 0x96, cmd: "work" };
  else if (flags & 0x40) second = { str: 0x92, cmd: "stay" };
  else second = { str: 0x91, cmd: "follow", disabled: !!(flags & 0x80) };
  return [{ str: 0x90, cmd: "talk" }, second, { str: 0x95, cmd: "what" }, { str: 0x94, cmd: "stopTalking" }];
}

/** The Mixer Panel's music lines (DS:0x201A, EXIT GAME left out). */
export const MIXER_MENU: readonly MenuEntry[] = [
  { str: 0x10e, cmd: "musicOff" },
  { str: 0x10b, cmd: "musicGame" },
  { str: 0x10a, cmd: "musicCd" },
  { str: 0xa1, cmd: "done" },
];

/**
 * The open book's halves on the panel turn its pages, the rest of it and the
 * bare compass close it (DS:0x1E28…0x1E60; nothing more is drawn: sprite −1
 * is none).
 */
export const BOOK_CONTROLS: readonly PanelControl[] = [
  { x0: 0x15, y0: 0xa1, x1: 0x2a, y1: 0xba, sprite: -1, id: "bookBack" },
  { x0: 0x2b, y0: 0xa1, x1: 0x3f, y1: 0xba, sprite: -1, id: "bookOn" },
  { x0: 0x00, y0: 0x9a, x1: 0x5c, y1: 0xc8, sprite: -1, id: "bookClose" },
  { x0: 0xff, y0: 0xa2, x1: 0x127, y1: 0xc0, sprite: 0x21, id: "bookClose" },
];

/** Five lines of a long menu: four entries and "Others..." for the next four (wrapping round). */
export function menuPage(list: readonly MenuEntry[], page: number): { lines: MenuEntry[]; pages: number } {
  if (list.length <= MENU_LINES) return { lines: list.slice(), pages: 1 };
  const per = MENU_LINES - 1;
  const pages = Math.ceil(list.length / per);
  const p = ((page % pages) + pages) % pages;
  return { lines: [...list.slice(p * per, p * per + per), { str: STR_OTHERS, cmd: "others" }], pages };
}

export interface Compass {
  /** ICONES sprite of the compass's background: 0x21 inside, 0x22 a place's outside view, 0x23 the desert */
  sprite: number;
  /** up, right, down, left */
  arrows: [boolean, boolean, boolean, boolean];
  /** the red centre (the palace plan) */
  centre: boolean;
}

/** loc_03020: the compass. */
export function compass(mem: GameMemory): Compass {
  const bx = mem.u16(6);
  const dx = mem.u16(4);
  if ((bx & 0xff) !== 0x80 || dx >> 8 === 0x21) return { sprite: 0x23, arrows: [true, true, true, true], centre: false };
  // loc_0301A: no way out of a battle on foot
  if (mem.u8(0x2b)) return { sprite: 0x22, arrows: [false, false, false, false], centre: false };
  const rec = roomRecord(mem, dx >> 8, dx & 0xff);
  const shown = (b: number) => b !== 0 && (b < 0x80 || b >= 0xfb);
  const arrows = [1, 2, 3, 4].map((i) => shown(rec?.[i] ?? 0)) as Compass["arrows"];
  const outside = (dx & 0xff) === 1;
  return { sprite: outside ? 0x22 : 0x21, arrows, centre: !outside && mem.u16(0x114e) === 0x100 };
}

/** DS:0x1E7E: (sun x, y, moon x, y) for each hour, 0 = not drawn; drawn inside (6,181)–(30,190). */
export const SUN_MOON: readonly (readonly [number, number, number, number])[] = [
  [6, 187, 25, 186],
  [6, 186, 26, 188],
  [6, 185, 0, 0],
  [7, 183, 0, 0],
  [9, 182, 0, 0],
  [10, 181, 0, 0],
  [13, 181, 0, 0],
  [16, 181, 0, 0],
  [18, 182, 0, 0],
  [20, 183, 0, 0],
  [20, 185, 0, 0],
  [20, 186, 8, 188],
  [20, 187, 9, 186],
  [0, 0, 12, 183],
  [0, 0, 17, 182],
  [0, 0, 23, 183],
];
export const DIAL_CLIP = { x0: 6, y0: 181, x1: 30, y1: 190 } as const;

export function sunMoon(mem: GameMemory): { sun: [number, number] | null; moon: [number, number] | null } {
  const [sx, sy, mx, my] = SUN_MOON[mem.u16(2) & 15];
  return { sun: sx || sy ? [sx, sy] : null, moon: mx || my ? [mx, my] : null };
}

/** The day under the dial: (day mod 365) + 1, three characters wide plus a space, nudged left for short numbers. */
export function dayLabel(mem: GameMemory): { text: string; x: number; y: number } {
  const n = (((mem.u16(2) + 3) >> 4) % 365) + 1;
  return { text: String(n).padStart(3, " ") + " ", x: 11 - (n < 100 ? 2 : 0) - (n < 10 ? 2 : 0), y: 190 };
}

/** DS:0x1152 / DS:0x1153: the characters following you, shown in the two boxes (0xFF = nobody). */
export function followerFaces(mem: GameMemory): (number | null)[] {
  return [0x1152, 0x1153].map((a) => {
    const v = mem.u8(a);
    return v === 0xff ? null : v;
  });
}

/** DS:0xE8: Paul's head, 0 (down) … 10 (up). */
export const HEAD_UP = 10;
export function headFrame(mem: GameMemory): number {
  const v = mem.u8(0xe8);
  return v > HEAD_UP ? HEAD_UP : v;
}
