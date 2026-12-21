/**
 * A troop's box on the map screen (SEE DUNE MAP): what one of the troops on
 * the map is doing, next to its figure.
 *
 * * In the game, a **right click** shows it (the map's mouse table DS:0x1A9E:
 *   [0] 0x5C03 the pointer over the map, [+2] 0x5C76 a click, [+4] 0x5CE4 a
 *   right click). loc_05CE4: with another box up (the place's, the density
 *   window: [DBE0h] not DS:0x18DF) nothing; a right click inside the troop's
 *   box closes it (loc_0D6FE → loc_079DE); on a figure of one of your troops
 *   (loc_06946: the last drawn first, carry only for +3 < 0x80, so not the
 *   Harkonnen's or Fremen not with you yet) the same
 *   troop again closes it, another one lets a troop in contact go and closes
 *   the place's box (loc_07B36), then loc_078BC; anywhere else nothing.
 *   The Play tab also shows it while the pointer is over a figure (ours).
 * * loc_078BC: only for a troop Paul reaches (loc_07C63 < DS:0x1176) whose
 *   figure is up (loc_06917: the particle list DS:0x3CAF, hidden ones left
 *   out); the box (DS:0x18DF, edge 0xFB, inside 0xF0) is placed by the
 *   figure's corner as the place's is by its marker (loc_05F25: 0x6A wide,
 *   0x64 high, y kept within 4 … 0x94 − 0x64); DS:0x46FA = the troop,
 *   DS:0x1955 its id.
 * * loc_078E9 (also run by the hourly update @0x1C2A while it's up): the
 *   troop's talk variables (loc_031F6), DS:0x11F3 + 0x0C (the job's name,
 *   COMMAND 0x24 + job), the box, then in the small font on 0xF0:
 *   - at (+0x0C, +4) in 0x9A "Settled in " (0x3A) or, on the move (+3 &
 *     0x40), "Going to " (0x3B); at (+4, +13) in 0x96 the place
 *     (draw_location_name, DS:0x2C);
 *   - 10 lower in 0x9A: captured (+3 & 0x20) "Captured" (0x41), or
 *     "Freed Prisoner" (0x42) for +3 = 0x22, then 0x11 lower; else 0x3C
 *     (the job, then the men and the motivation), 0x0F lower; unless it
 *     only awaits orders (+3 = 2): its skill in its line of work (DS:0x11F7
 *     + (job >> 1 & 6): "On trial", "Novice"…), 10 lower; unless it's on
 *     the move: "Repairing" (0x3F, +0x10 & 0x200), "Inactive" (0x40, no
 *     +0x10 & 0x100, or +0x12 & 0x30), the spice (0x3D, mining: +3 = 0),
 *     "Covered Area" (0x43, prospecting: job 1), the losses (0x3E,
 *     attacking: +3 = 6), then 0x11 lower;
 *   - 4 lower in 0x96 "Equipment:" (0x6E), 8 lower its equipment
 *     (loc_07EFB: +0x19's bits 7…1 → DS:0x4705, loc_07E3D down to the
 *     box's bottom, or "none" 0x69 at + 0x0C, + 5).
 *
 * Ours: the box is worked out on a copy of the memory, so showing it (on
 * every hover) changes nothing; the game writes the talk variables and the
 * troop's production (loc_0329D) when it shows it.
 */
import { GameMemory } from "./memory";
import { placeBoxRect } from "./placeBox";
import { equipmentLayout, troopDistance, troopVars } from "./troopTalk";
import type { WorldMap } from "./travel";
import { formatString, rewrittenStrings, type Strings } from "./text";

/** DS:0x18DF's edge and inside (+8, +9). */
export const TROOP_BOX_EDGE = 0xfb;
export const TROOP_BOX_FILL = 0xf0;
/** loc_078BC: the height given to loc_05F25. */
export const TROOP_BOX_HEIGHT = 0x64;
/** COMMAND strings drawn in it. */
export const STR_SETTLED_IN = 0x3a;
export const STR_GOING_TO = 0x3b;
export const STR_JOB_MEN = 0x3c;
export const STR_CAPTURED = 0x41;
export const STR_FREED = 0x42;
export const STR_TROOP_EQUIPMENT = 0x6e;
export const STR_TROOP_NONE = 0x69;

/**
 * Does a troop's box show: one of your troops (loc_06946, +3 < 0x80) that
 * Paul reaches (loc_078BC: loc_07C63 < DS:0x1176)? Its figure being up is
 * the caller's (loc_06917).
 */
export const troopBoxShows = (mem: GameMemory, map: WorldMap, t: number) => mem.u8(t + 3) < 0x80 && troopDistance(mem, map, t) < mem.u16(0x1176);

/** A line of the box: a COMMAND string (its codes filled in) at (x, y) in `ink`. */
export interface TroopBoxLine {
  str: number;
  x: number;
  y: number;
  ink: number;
  /** the place's name (draw_location_name), not a string */
  place?: boolean;
}

export interface TroopBoxView {
  troop: number;
  rect: { x0: number; y0: number; x1: number; y1: number };
  lines: TroopBoxLine[];
  /** the place the troop is at or goes to (DS:0x2C) */
  placeDs: number;
  equipment: { x: number; y: number; items: { sprite: number; x: number; y: number }[] | null; none: { x: number; y: number } };
}

/** loc_078E9's status line (after the skill), or null when it has none. */
export function troopStatus(occ: number, f10: number, f12: number): number | null {
  if (f10 & 0x200) return 0x3f;
  if (!(f10 & 0x100) || f12 & 0x30) return 0x40;
  if (occ === 0) return 0x3d;
  if ((occ & 0x0f) === 1) return 0x43;
  if (occ === 6) return 0x3e;
  return null;
}

/** loc_07EFB: the troop's equipment bits (+0x19, bit 7 first) as the 7 counts loc_07E3D lays out. */
export const troopEquipment = (bits: number) => Array.from({ length: 7 }, (_, i) => (bits >> (7 - i)) & 1);

/**
 * loc_078BC + loc_078E9: the box of troop `t` (DS record) whose figure's
 * corner is at (x, y) on the game's screen, and the memory its strings are
 * filled in from (a copy with the troop's talk variables set).
 */
export function troopBoxView(
  mem: GameMemory,
  t: number,
  x: number,
  y: number,
  size: (sprite: number) => { w: number; h: number } | null,
): { view: TroopBoxView; vars: GameMemory } {
  const vars = scratchCopy(mem);
  troopVars(vars, t);
  vars.set16(0x11f3, (vars.u16(0x11f3) + 0x0c) & 0xffff);
  const rect = placeBoxRect(x, y & 0xff, TROOP_BOX_HEIGHT);
  const occ = vars.u8(0x30);
  const lines: TroopBoxLine[] = [];
  lines.push({ str: occ & 0x40 ? STR_GOING_TO : STR_SETTLED_IN, x: rect.x0 + 0x0c, y: rect.y0 + 4, ink: 0x9a });
  const dx = rect.x0 + 4;
  let by = rect.y0 + 13;
  lines.push({ str: 0, x: dx, y: by, ink: 0x96, place: true });
  by += 0x0a;
  if (occ & 0x20) {
    lines.push({ str: occ === 0x22 ? STR_FREED : STR_CAPTURED, x: dx, y: by, ink: 0x9a });
    by += 0x11;
  } else {
    lines.push({ str: STR_JOB_MEN, x: dx, y: by, ink: 0x9a });
    by += 0x0f;
    if (occ !== 2) {
      const job = vars.u8(0x2f);
      lines.push({ str: vars.u16(0x11f7 + ((job >> 1) & 6)), x: dx, y: by, ink: 0x9a });
      by += 0x0a;
      const s = occ & 0x40 ? null : troopStatus(occ, vars.u16(0x32), vars.u16(0x34));
      if (s !== null) {
        lines.push({ str: s, x: dx, y: by, ink: 0x9a });
        by += 0x11;
      }
    }
  }
  by += 4;
  lines.push({ str: STR_TROOP_EQUIPMENT, x: dx, y: by, ink: 0x96 });
  by += 8;
  const items = equipmentLayout(troopEquipment(vars.u8(t + 0x19)), size, dx, by, rect.y1);
  return {
    view: { troop: t, rect, lines, placeDs: vars.u16(0x2c), equipment: { x: dx, y: by, items, none: { x: dx + 0x0c, y: by + 5 } } },
    vars,
  };
}

/** A copy of the memory to work the box out on (the pack places and the rewritten strings too). */
function scratchCopy(mem: GameMemory): GameMemory {
  const c = new GameMemory(mem.data.slice());
  c.live = mem.live;
  c.extra.set(mem.extra);
  c.extraNames = [...mem.extraNames];
  c.extraOnFoot = new Set(mem.extraOnFoot);
  c.extraArt = [...mem.extraArt];
  for (const [k, v] of rewrittenStrings(mem)) rewrittenStrings(c).set(k, v);
  return c;
}

/** A COMMAND string as the game prints it (format_interpolated_string: codes filled in from `mem`), as font codes. */
export function troopBoxCodes(str: number, mem: GameMemory, strings: Strings): number[] {
  const n = str - 1;
  const raw = n >= 0 ? strings.command?.entries[n]?.raw : null;
  if (!raw) return [];
  return Array.from(formatString(raw, mem, strings), (ch) => ch.charCodeAt(0) & 0xff);
}
