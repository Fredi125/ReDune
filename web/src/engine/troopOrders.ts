/**
 * Orders to a troop picked on the map screen (the troop menu DS:0x210A):
 *
 *   CHANGE / SELECT TROOP OCCUPATION  0x69B3: a menu by the troop's line of
 *       work (DS:0x215A / 0x216E / 0x2182 / 0x219A / 0x21A6), the job set
 *       (loc_06A89 → loc_06ACB), the leader answers (event 0x0A) and a
 *       refusal puts the old job back;
 *   GO & SEARCH FOR EQUIPMENT (0x7734 / 0x775C / 0x776D): the first item
 *       its line needs, from its own place (loc_077D7) or the nearest place
 *       that has one (loc_07F90), where it's sent;
 *   ESPIONAGE (0x6A45): to the nearest fortress not found yet;
 *   MODIFY EQUIPMENT 0x7CBB: the troop's row and its place's unused
 *       equipment side by side, clicks move items (loc_07E97 / loc_07EB8),
 *       Done writes the row back (loc_07F11) and the leader answers
 *       (loc_07D81, event 0x0C);
 *   MOVE TROOP / CHANGE DESTINATION 0x8064: a place picked in the SEE SPICE
 *       DENSITY window (the prospectors take three, DS:0x11D3), the leader
 *       answers (loc_082DA, event 0x0B, or 0x10 for its own place) and the
 *       troop sets off (loc_084A6): 7 steps at once, a cell each (loc_08604).
 *
 * The leader's answers are character 15's lines in DIALOGUE entry 124
 * (loc_07BB9 → loc_096F1(0x0F)), chosen by DS:0x23 = the event; a line
 * with action 2 answers no ([47A5h] = 0).
 *
 * Not rebuilt: what happens when a troop gets there (loc_08357: settling,
 * battles, a fortress found or taken) and the hourly update that moves it
 * on (4 steps an hour, 8 with an ornithopter, loc_06C6F → loc_08308). A
 * troop that gets within 7 cells during its first 7 steps stops there, still
 * on the move; the original game finishes the trip at its next hour.
 */
import type { GameMemory } from "./memory";
import { entryPtr, sayLine, scanLines, type Ctx, type Line } from "./lines";
import { freeEquipment, type WorldMap } from "./travel";
import type { MenuEntry } from "./panel";
import { EQUIPMENT_SPRITES, placeNameCodes, placeVars, troopVars, equipmentRow, TROOP_LEADER, troopDs, PROSPECTORS, type StringNumber } from "./troopTalk";

/** loc_096F1(0x0F): the leader's answers, DIALOGUE entry 0x0F·8 + 4. */
export const ORDER_ENTRY = 124;

/** DS:0x23 for the leader's answer. */
export const ORDER_EVENT = {
  occupation: 0x0a,
  move: 0x0b,
  equipment: 0x0c,
  /** loc_077C8: nothing of the kind anywhere near */
  notNearby: 0x0e,
  /** loc_07758: it has all its line needs */
  allEquipment: 0x0f,
  /** loc_082DA: its own place picked */
  stay: 0x10,
} as const;

/** The prospectors' record (si = 0x8E0). */
const PROSPECTORS_DS = troopDs(PROSPECTORS);
/** DS:0x11D3: the prospectors' next three places. */
export const PROSPECTOR_ROUTE = 0x11d3;
/** loc_084A6: the steps a troop makes the moment it's sent. */
export const FIRST_STEPS = 7;

const s16 = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

/** loc_0693B: the troop's line of work (0 spice, 1 army, 2 ecology). */
export const lineOfWork = (mem: GameMemory, t: number) => (mem.u8(t + 3) & 0x0f) >> 2;

// ---------------------------------------------------------------------------
// The leader's answer.

export interface OrderAnswer {
  line: Line | null;
  /** [47A5h] still 0xFF (loc_0A1E2): no line answered no */
  accepted: boolean;
  numbers: StringNumber[];
}

/**
 * loc_07BB9 (`vars`) / loc_07BBE: the troop's talk variables (loc_031F6),
 * DS:0x23 = the event, then the leader's first line in entry 124 that
 * holds (said ones with flag 0x20 skipped).
 */
export function leaderAnswer(ctx: Ctx, t: number, event: number, vars = true, numbers?: Map<number, number>): OrderAnswer {
  const { mem } = ctx;
  const patched = vars ? troopVars(mem, t) : null;
  // the string the game rewrote, for the line's text (made in sayLine)
  if (vars) {
    numbers?.clear();
    if (patched) numbers?.set(patched.str, patched.value);
  }
  mem.set8(0x23, event);
  const start = entryPtr(mem, ORDER_ENTRY);
  const found = scanLines(ctx, TROOP_LEADER, start, 0x20).found;
  const line = found === null ? null : sayLine(ctx, TROOP_LEADER, ORDER_ENTRY, start, found, false);
  return { line, accepted: ctx.state.answer === 0xff, numbers: patched ? [patched] : [] };
}

// ---------------------------------------------------------------------------
// The job (loc_06A89, loc_06ACB, loc_06C15).

/** loc_06B25: the job starts now (its time, production and search reset). */
function restartJob(mem: GameMemory, t: number): void {
  mem.set16(t + 0x0a, mem.u16(2));
  mem.set16(t + 0x0c, 0);
  mem.set16(t + 0x0e, 0);
}

/**
 * loc_06C15: whether the job can't be done (the carry): mining needs the
 * place prospected, not green, with spice; prospecting a place not
 * prospected nor green; job 8 a wind-trap, water and a bulb. Others can.
 * Then loc_06BB6: +3 bit 0x10 = can't, the job restarting when it can again.
 */
export function workCheck(mem: GameMemory, t: number): boolean {
  const di = mem.u16(t + 4);
  const job = mem.u8(t + 3) & 0x0f;
  const status = mem.u8(di + 0x0a);
  let carry: boolean;
  if (job === 0) carry = !!(mem.u16(t + 0x10) & 0x200) || !!(mem.u16(t + 0x12) & 0x30) || mem.u8(di + 0x12) < 1 || ((status ^ 0x40) & 0x41) !== 0;
  else if (job === 1) carry = (status & 0x41) !== 0;
  else if (job === 8) carry = !!(mem.u16(t + 0x12) & 0x30) || mem.u8(di + 0x1b) < 1 || !(status & 0x20) || !(mem.u8(t + 0x19) & 2);
  else return false;
  const was = mem.u8(t + 3) & 0x10;
  if ((carry ? 0x10 : 0) !== was) {
    mem.set8(t + 3, mem.u8(t + 3) ^ 0x10);
    if (was) restartJob(mem, t);
  }
  return carry;
}

/**
 * loc_06ACB: the troop takes job `cl` (a whole +3 byte when putting one
 * back): ecology at DS:0x7C8 without bulbs is bulb growing (0x0A); its
 * flags reset, +0x10 bit 0x100 = it can work, the job's time restarts and
 * +0x12 notes the line of work (0x2000 << line) unless it's waiting.
 */
export function applyJob(mem: GameMemory, t: number, cl: number): void {
  if ((mem.u8(t + 3) & 0x0f) === cl) return;
  forceJob(mem, t, cl);
}

/** loc_06AD4: applyJob without the compare (a job taken again). */
export function forceJob(mem: GameMemory, t: number, cl: number): void {
  const di = mem.u16(t + 4);
  let job = cl & 0xff;
  if (job === 8 && di === 0x7c8 && mem.u8(di + 0x1a) === 0) job = 0x0a;
  mem.set8(t + 3, job);
  mem.set8(t + 0x12, mem.u8(t + 0x12) & 0xcf);
  mem.set16(t + 0x10, mem.u16(t + 0x10) & 0xfeff);
  if (!workCheck(mem, t)) mem.set16(t + 0x10, mem.u16(t + 0x10) | 0x100);
  restartJob(mem, t);
  if (mem.u8(t + 3) !== 2) mem.set16(t + 0x12, mem.u16(t + 0x12) | ((0x2000 << lineOfWork(mem, t)) & 0xffff));
}

/** loc_06AC5: back to its line's first job (0 / 4 / 8). */
export const backToLine = (mem: GameMemory, t: number) => applyJob(mem, t, mem.u8(t + 3) & 0xfc);

/**
 * loc_06A89: give job `cl`; the leader answers (event 0x0A) and a no puts
 * the old job back. A yes to a job outside spice drops the harvester.
 * Null when it's the job it has (the menu just closes).
 */
export function setJob(ctx: Ctx, t: number, cl: number, numbers?: Map<number, number>): OrderAnswer | null {
  const { mem } = ctx;
  if ((mem.u8(t + 3) & 0x0f) === cl) return null;
  const old3 = mem.u8(t + 3);
  const old12 = mem.u16(t + 0x12);
  applyJob(mem, t, cl);
  ctx.state.answer = 0xff;
  const a = leaderAnswer(ctx, t, ORDER_EVENT.occupation, true, numbers);
  if (!a.accepted) {
    mem.set16(t + 0x12, old12);
    applyJob(mem, t, old3);
  } else if (lineOfWork(mem, t)) mem.set8(t + 0x19, mem.u8(t + 0x19) & 0x7f);
  return a;
}

// ---------------------------------------------------------------------------
// The occupation menu (loc_069B3).

export type JobOrder = "jobSpice" | "jobArmy" | "jobEcology" | "jobSearch" | "jobEspionage" | "jobAttack" | "jobWindtrap" | "cancelOrder";

const CANCEL: MenuEntry = { str: 0xa3, cmd: "cancelOrder" };

/**
 * loc_069B3: waiting (job 2) → SPICE / ARMY / ECOLOGY (DS:0x215A); spice
 * → SEARCH / ARMY / ECOLOGY (0x216E); army → SEARCH / ESPIONAGE / SPICE /
 * ECOLOGY (0x2182; ESPIONAGE when a fortress not found is under 30 away,
 * DS:0xE2), or ATTACK alone while spying (0x219A); ecology → SEARCH /
 * WIND-TRAP / SPICE / ARMY (0x21A6). The first line dimmed before
 * GameStage 0x10, ECOLOGY until DS:0x0A bit 0x20.
 */
export function occupationMenu(mem: GameMemory, t: number): MenuEntry[] {
  const job = mem.u8(t + 3) & 0x0f;
  const spice: MenuEntry = { str: 0x75, cmd: "jobSpice" };
  const army: MenuEntry = { str: 0x76, cmd: "jobArmy" };
  const ecology: MenuEntry = { str: 0x77, cmd: "jobEcology" };
  const search: MenuEntry = { str: 0x5d, cmd: "jobSearch" };
  let entries: MenuEntry[];
  if (job === 2) entries = [spice, army, ecology];
  else {
    const line = lineOfWork(mem, t);
    if (line === 1 && job === 5) return [{ str: 0x60, cmd: "jobAttack" }, CANCEL];
    if (line === 0) entries = [search, army, ecology];
    else if (line === 1) entries = [search, { str: 0x5f, cmd: "jobEspionage", disabled: mem.u16(0xe2) >= 0x1e }, spice, ecology];
    else entries = [search, { str: 0x61, cmd: "jobWindtrap" }, spice, army];
    entries[0] = { ...entries[0], disabled: mem.u8(0x2a) < 0x10 };
  }
  entries = entries.map((e) => (e.str === 0x77 ? { ...e, disabled: !(mem.u8(0x0a) & 0x20) } : e));
  return [...entries, CANCEL];
}

/** The +3 a job order gives: SPICE 0 (prospecting 1 for the prospectors), ARMY 4, ECOLOGY 8, the rest the line's own + 1…3 (loc_06A35). */
export function jobFor(mem: GameMemory, t: number, cmd: JobOrder): number | null {
  const line = mem.u8(t + 3) & 0x0c;
  switch (cmd) {
    case "jobSpice":
      return t === PROSPECTORS_DS ? 1 : 0;
    case "jobArmy":
      return 4;
    case "jobEcology":
      return 8;
    case "jobWindtrap":
    case "jobEspionage":
      return line | 1;
    case "jobAttack":
      return line | 2;
    case "jobSearch":
      return line | 3;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// Going for equipment (loc_07734 / 0775C / 0776D).

/** The equipment bits, harvester first (+0x19 bit 7 … bulb bit 1). */
export const ITEM_BIT = (i: number) => 0x80 >> i;

/** Which item the search is for: army the first of krys, laser, weirding, atomics; ecology a bulb; spice a harvester, else an ornithopter; null = it has them all. */
export function searchItem(mem: GameMemory, t: number): number | null {
  const e = mem.u8(t + 0x19);
  const line = lineOfWork(mem, t);
  const wanted = line === 1 ? [2, 3, 4, 5] : line === 2 ? [6] : [0, 1];
  for (const i of wanted) if (!(e & ITEM_BIT(i))) return i;
  return null;
}

/** loc_07F90 + loc_08018: the nearest found place under 50 away (villages and fortresses a quarter as far) with the item free, not counting what other searchers are bringing. */
export function nearestWithItem(mem: GameMemory, t: number, item: number): { place: number; distance: number } | null {
  const home = mem.u16(t + 4);
  const hx = mem.u16(home + 2);
  const hy = mem.u16(home + 4);
  let best: { place: number; distance: number } | null = null;
  for (let di = 0x138; mem.has(di, 0x1c) && mem.u16(di) !== 0xffff; di += 0x1c) {
    if (mem.u8(di + 0x0a) & 0x80 || mem.u8(di + 8) >= 0x28 || di === home) continue;
    const dLon = Math.abs(s16(mem.u16(di + 2) - hx));
    const dLat = Math.abs(s16(mem.u16(di + 4) - hy));
    let d = (dLon >> 8) & 0xff;
    if (d < (dLat & 0xff)) d = dLat & 0xffff;
    if ((d & 0xff) >= 0x32) continue;
    if (mem.u8(di + 8) >= 0x21) d >>= 2;
    if (best && d >= best.distance) continue;
    const free = freeEquipment(mem, di);
    if (!free[item]) continue;
    // loc_08018: searchers already on their way there for this item
    let left = free[item];
    for (let si = 0x8aa; si < 0xfbb; si += 0x1b) {
      const occ = mem.u8(si + 3);
      if (!(occ & 0x40) || (occ & 3) !== 3 || mem.u16(si + 4) !== di || mem.u16(si + 0x0c) === di || mem.u8(si + 0x0e) !== item) continue;
      if (left > 0) left--;
    }
    // the ornithopter you came in stays (before GameStage 0x50)
    if (item === 1 && di === mem.u16(0x1150) && mem.u8(0x2a) < 0x50 && left > 0) left--;
    if (!left) continue;
    best = { place: di, distance: d };
  }
  return best;
}

export type SearchResult =
  | { kind: "here"; answer: OrderAnswer }
  | { kind: "sent"; answer: OrderAnswer; to: number; moved: MoveResult | null }
  | { kind: "refused"; answer: OrderAnswer }
  | { kind: "none"; answer: OrderAnswer };

/**
 * GO & SEARCH FOR EQUIPMENT: DS:0x1203 = the item's name (0xE8 + item);
 * one free at its place (two for an ornithopter where you are) is taken at
 * once (the equipment answer); else the nearest place with one: the job
 * becomes the line's search (+3), and on a yes +0x0E = item | bit << 8,
 * +0x0C = home, off it goes. Nothing near: event 0x0E; nothing missing: 0x0F.
 */
export function searchForEquipment(ctx: Ctx, map: WorldMap, t: number, numbers?: Map<number, number>): SearchResult {
  const { mem } = ctx;
  const item = searchItem(mem, t);
  if (item === null) return { kind: "none", answer: leaderAnswer(ctx, t, ORDER_EVENT.allEquipment, true, numbers) };
  mem.set16(0x1203, 0xe8 + item);
  const home = mem.u16(t + 4);
  const need = item === 1 && home === mem.u16(0x1150) ? 2 : 1;
  if (freeEquipment(mem, home)[item] >= need) {
    mem.set8(0x3d, mem.u8(t + 0x19));
    mem.set8(t + 0x19, mem.u8(t + 0x19) | ITEM_BIT(item));
    return { kind: "here", answer: equipmentAnswer(ctx, t, numbers) };
  }
  const near = nearestWithItem(mem, t, item);
  if (!near) return { kind: "none", answer: leaderAnswer(ctx, t, ORDER_EVENT.notNearby, true, numbers) };
  const a = setJob(ctx, t, (mem.u8(t + 3) & 0x0c) | 3, numbers) ?? { line: null, accepted: true, numbers: [] };
  if (!a.accepted) return { kind: "refused", answer: a };
  mem.set16(t + 0x0e, item | (ITEM_BIT(item) << 8));
  mem.set16(t + 0x0c, mem.u16(t + 4));
  const moved = sendTroop(mem, map, t, near.place);
  return { kind: "sent", answer: a, to: near.place, moved };
}

/** ESPIONAGE (0x6A45): job 5, then to the nearest fortress not found (DS:0xE4); a no to going puts it back on its line's first job. */
export function spy(ctx: Ctx, map: WorldMap, t: number, numbers?: Map<number, number>): { job: OrderAnswer | null; move: OrderAnswer | null; moved: MoveResult | null } {
  const { mem } = ctx;
  const job = setJob(ctx, t, (mem.u8(t + 3) & 0x0c) | 1, numbers);
  mem.set8(t + 0x10, mem.u8(t + 0x10) & 0xbf);
  placeVars(mem, mem.u16(t + 4));
  const to = mem.u16(0xe4);
  if (!mem.has(to, 0x1c)) return { job, move: null, moved: null };
  const move = moveAnswer(ctx, t, to, numbers);
  if (!move.accepted) {
    backToLine(mem, t);
    return { job, move, moved: null };
  }
  return { job, move, moved: sendTroop(mem, map, t, to) };
}

// ---------------------------------------------------------------------------
// MODIFY EQUIPMENT (loc_07CBB).

/** The two rows: the troop's (DS:0x4705…0x470B) and its place's unused (DS:0x46FE…0x4704). */
export interface EquipmentSwap {
  troop: number[];
  place: number[];
}

/** Opened: DS:0x3D = the troop's equipment before, its row (loc_07EFB) and the place's free equipment (loc_07F27). */
export function openEquipment(mem: GameMemory, t: number): EquipmentSwap {
  mem.set8(0x3d, mem.u8(t + 0x19));
  return { troop: equipmentRow(mem.u8(t + 0x19)), place: freeEquipment(mem, mem.u16(t + 4)) };
}

/** loc_07E97: an item clicked in the troop's row goes back to the place. */
export function giveBack(s: EquipmentSwap, i: number): EquipmentSwap | null {
  if (!s.troop[i]) return null;
  const troop = [...s.troop];
  const place = [...s.place];
  troop[i]--;
  place[i]++;
  return { troop, place };
}

/** loc_07EB8: an item clicked in the place's row goes to the troop, one of each kind. */
export function takeFrom(s: EquipmentSwap, i: number): EquipmentSwap | null {
  if (!s.place[i] || s.troop[i]) return null;
  const troop = [...s.troop];
  const place = [...s.place];
  troop[i]++;
  place[i]--;
  return { troop, place };
}

/** loc_07F11: the row back into +0x19 (only each count's bit 0 counts). */
export const rowByte = (row: number[]) => row.reduce((b, n, i) => b | ((n & 1) << (7 - i)), 0);

/** Done (0x7D68): the row written back, then the leader's answer (loc_07D81). */
export function closeEquipment(ctx: Ctx, t: number, s: EquipmentSwap, numbers?: Map<number, number>): OrderAnswer {
  ctx.mem.set8(t + 0x19, rowByte(s.troop));
  return equipmentAnswer(ctx, t, numbers);
}

/**
 * loc_07D81: DS:0x3D = what it got, 0x3E = what it gave back, 0x3F = 0x40
 * when it took an ornithopter from where you are; job 8 checks its work
 * again; the leader answers (event 0x0C).
 */
export function equipmentAnswer(ctx: Ctx, t: number, numbers?: Map<number, number>): OrderAnswer {
  const { mem } = ctx;
  const now = mem.u8(t + 0x19);
  const before = mem.u8(0x3d);
  const changed = now ^ before;
  mem.set8(0x3d, now & changed);
  mem.set8(0x3e, before & changed);
  mem.set8(0x3f, now & changed & 0x40 && mem.u16(t + 4) === mem.u16(0x1150) ? 0x40 : 0);
  if ((mem.u8(t + 3) & 0x0f) === 8) workCheck(mem, t);
  return leaderAnswer(ctx, t, ORDER_EVENT.equipment, true, numbers);
}

/** loc_07E3D: each item's [start, end) across a row from x0 (DS:0x4C60: x before and after loc_061D3 draws its column), for the clicks. */
export function equipmentRanges(row: number[], width: (sprite: number) => number, x0: number): ([number, number] | null)[] {
  let x = x0;
  return row.map((n, i) => {
    if (!(n & 0xff)) return null;
    const start = x;
    x += (width(EQUIPMENT_SPRITES[i]) & 0x0fff) + 1;
    return [start, x] as [number, number];
  });
}

/** loc_07EE2: the item whose range holds x. */
export function itemAt(ranges: ([number, number] | null)[], x: number): number | null {
  for (let i = 0; i < 7; i++) {
    const r = ranges[i];
    if (r && r[0] && x >= r[0] && x < r[1]) return i;
  }
  return null;
}

/**
 * loc_07DD9: the panels round the leader's box (DS:0x18E9): the troop's
 * (DS:0x1936) over its lower right, the place's (DS:0x1940) under the box,
 * or above it when that runs past y 0x70; 0xFB / 0xF5 and 0x1E / 0x19.
 */
export function equipmentPanels(box: { x0: number; y0: number; x1: number; y1: number }) {
  let py = box.y1 + 1;
  if (py >= 0x70) py -= 0x6d;
  return {
    troop: { x0: box.x0 + 0x30 + 0x4d, y0: box.y0 + 0x2b, x1: box.x1, y1: box.y1, fill: 0xfb, edge: 0xf5 },
    place: { x0: box.x0 + 0x30, y0: py, x1: box.x1, y1: py + 0x28, fill: 0x1e, edge: 0x19, ink: 0x19 },
    /** string 0x6F "  Sietch:" / "(unused eqp.)" */
    label: { x: box.x0 + 0x30 + 8, y: py + 4 },
    /** the place's row (loc_07D2B) */
    row: { x: box.x0 + 0x30 + 0x50, y: py + 4, bottom: py + 0x28 },
  };
}
export type EquipmentPanels = ReturnType<typeof equipmentPanels>;

// ---------------------------------------------------------------------------
// MOVE TROOP / CHANGE DESTINATION (0x8064).

/** Picking where to (DS:0x4718 the prospectors' three, DS:0x4738 how many). */
export interface DestinationPick {
  troop: number;
  prospectors: boolean;
  route: [number, number, number];
  count: number;
}

/** 0x8064: "Show me where you want me to go..." (0x54), the prospectors "Show me 3 sietchs…" (0x55) with their route so far. */
export function startMove(mem: GameMemory, t: number): { pick: DestinationPick; prompt: number } {
  if (t !== PROSPECTORS_DS) return { pick: { troop: t, prospectors: false, route: [0, 0, 0], count: 0 }, prompt: 0x54 };
  const route: [number, number, number] = [mem.u16(PROSPECTOR_ROUTE), mem.u16(PROSPECTOR_ROUTE + 2), mem.u16(PROSPECTOR_ROUTE + 4)];
  // DS:0x4738: repnz scasw for the first empty word (three when there's none)
  const count = route.indexOf(0);
  return { pick: { troop: t, prospectors: true, route, count: count < 0 ? 3 : count }, prompt: 0x55 };
}

/** The menu while picking: Cancel (DS:0x212E), the prospectors' ADD A DESTINATION (lit for 1–2) / GIVE NEW DESTINATIONS / Done / Cancel (DS:0x2136, loc_080AC). */
export function moveMenu(p: DestinationPick): MenuEntry[] {
  if (!p.prospectors) return [CANCEL];
  return [
    { str: 0x5b, cmd: "addDestination", disabled: !(p.count >= 1 && p.count <= 2) },
    { str: 0x5c, cmd: "newDestinations" },
    { str: 0xa1, cmd: "moveDone" },
    CANCEL,
  ];
}

/** loc_080C8: GIVE NEW DESTINATIONS empties the route. */
export const clearRoute = (p: DestinationPick): DestinationPick => ({ ...p, route: [0, 0, 0], count: 0 });

/**
 * loc_08256: a place clicked. Others go at once; the prospectors take
 * sietches (and the rest only once taken, +0x0A bit 8), three in turn (a
 * fourth starts over), and go after the third.
 */
export function addDestination(mem: GameMemory, p: DestinationPick, place: number): { pick: DestinationPick; go: boolean } | null {
  if (!p.prospectors) return { pick: { ...p, route: [place, 0, 0], count: 1 }, go: true };
  if (mem.u8(place + 8) >= 0x20 && !(mem.u8(place + 0x0a) & 8)) return null;
  let q = p.count >= 3 ? clearRoute(p) : p;
  const route = [...q.route] as [number, number, number];
  route[q.count] = place;
  q = { ...q, route, count: q.count + 1 };
  return { pick: q, go: q.count >= 3 };
}

/**
 * loc_082DA: the leader's answer to going to `di`: its own place is event
 * 0x10 (the talk's variables as they were), else 0x0B with the variables
 * and the place name of where it would go (+4 for a moment = di).
 */
export function moveAnswer(ctx: Ctx, t: number, di: number, numbers?: Map<number, number>): OrderAnswer {
  const { mem } = ctx;
  const bp = mem.u16(t + 4);
  let event: number = ORDER_EVENT.stay;
  let rewritten: StringNumber[] = [];
  if (t === PROSPECTORS_DS || di !== bp) {
    mem.set16(t + 4, di);
    const patched = troopVars(mem, t);
    rewritten = patched ? [patched] : [];
    numbers?.clear();
    if (patched) numbers?.set(patched.str, patched.value);
    placeNameCodes(mem, di);
    mem.set16(t + 4, bp);
    event = ORDER_EVENT.move;
  }
  ctx.state.answer = 0xff;
  const a = leaderAnswer(ctx, t, event, false, numbers);
  return { ...a, numbers: rewritten };
}

/**
 * Done / the last place clicked (loc_081EC): the prospectors' route goes
 * to DS:0x11D3 and they head for its first place; the leader answers, and
 * on a yes the troop sets off. Null when there's nowhere to go.
 */
export function orderMove(ctx: Ctx, map: WorldMap, p: DestinationPick, numbers?: Map<number, number>): { answer: OrderAnswer; to: number; moved: MoveResult | null } | null {
  const { mem } = ctx;
  const t = p.troop;
  let di = p.route[0];
  if (p.prospectors) {
    p.route.forEach((w, i) => mem.set16(PROSPECTOR_ROUTE + 2 * i, w));
    di = mem.u16(PROSPECTOR_ROUTE);
  }
  if (!di) return null;
  const answer = moveAnswer(ctx, t, di, numbers);
  return { answer, to: di, moved: answer.accepted ? sendTroop(mem, map, t, di) : null };
}

// ---------------------------------------------------------------------------
// Setting off (loc_084A6) and the steps (loc_08604).

export interface MoveResult {
  /** where it's going (+4) */
  to: number;
  /** steps made at once */
  steps: number;
  /** its next step would have arrived (loc_08357, not rebuilt) */
  there: boolean;
  /** what the rebuild left out */
  notes: string[];
}

/** loc_08347: the prospectors' route moves up a place. */
function nextOnRoute(mem: GameMemory): void {
  mem.set16(PROSPECTOR_ROUTE, mem.u16(PROSPECTOR_ROUTE + 2));
  mem.set16(PROSPECTOR_ROUTE + 2, mem.u16(PROSPECTOR_ROUTE + 4));
  mem.set16(PROSPECTOR_ROUTE + 4, mem.u16(PROSPECTOR_ROUTE + 6));
}

/** loc_0858C: the troop leaves its place's list (+9 the first, +1 the next). */
function leavePlace(mem: GameMemory, t: number): void {
  const id = mem.u8(t);
  const di = mem.u16(t + 4);
  if (!(mem.u8(t + 3) & 0x40)) {
    if (mem.u8(di + 9) === id) {
      mem.set8(di + 9, mem.u8(t + 1));
      mem.set8(t + 1, 0);
      return;
    }
    let cur = mem.u8(di + 9);
    for (let guard = 0; cur && guard < 68; guard++) {
      const si = troopDs(cur);
      const next = mem.u8(si + 1);
      if (next === id) {
        mem.set8(si + 1, mem.u8(t + 1));
        break;
      }
      cur = next;
    }
  }
  mem.set8(t + 1, 0);
}

/** loc_07F75: its equipment no longer counted at the place it leaves. */
function takeEquipment(mem: GameMemory, t: number, di: number): void {
  const e = mem.u8(t + 0x19);
  for (let i = 0; i < 7; i++) if (e & ITEM_BIT(i)) mem.set8(di + 0x14 + i, Math.max(0, mem.u8(di + 0x14 + i) - 1));
}

/** rol word [DS:0], 1: the bit that decides a diagonal step. */
function coin(mem: GameMemory): boolean {
  const v = mem.u16(0);
  const c = (v >> 15) & 1;
  mem.set16(0, ((v << 1) | c) & 0xffff);
  return !!c;
}

/**
 * loc_08604: a step towards +4 (lon, lat units of a cell: the row's
 * width DS:0x4880 and 1), null once within 7 cells both ways (there). The
 * longer way always moves a step, the other on a coin (rol DS:0), and a
 * longitude left under one step is closed at once.
 */
export function troopStep(mem: GameMemory, map: WorldMap, t: number): { dLon: number; dLat: number } | null {
  const di = mem.u16(t + 4);
  const lat = s16(mem.u16(t + 8));
  let bp = map.stepTable[Math.min(map.stepTable.length - 1, Math.abs(2 * lat) >> 1)] || 1;
  let bx = s16(mem.u16(di + 4) - mem.u16(t + 8));
  let sy = 1;
  if (bx < 0) {
    sy = -1;
    bx = -bx;
  }
  const dx = s16(mem.u16(di + 2) - mem.u16(t + 6));
  const lonSteps = Math.floor(Math.abs(dx) / bp);
  const latSteps = bx;
  if (lonSteps < latSteps) {
    if (latSteps < 7) return null;
    if (lonSteps === 0) return { dLon: dx, dLat: sy };
    if (dx < 0) bp = -bp;
    return coin(mem) ? { dLon: bp, dLat: sy } : { dLon: 0, dLat: sy };
  }
  if (lonSteps < 7) return null;
  let dLat = latSteps === 0 ? 0 : sy;
  if (dx < 0) bp = -bp;
  if (!coin(mem)) dLat = 0;
  return { dLon: bp, dLat };
}

/** loc_0686E…: where the troop's figure is while it goes (+6 lon, +8 lat). */
function stepTroop(mem: GameMemory, t: number, s: { dLon: number; dLat: number }): void {
  mem.set16(t + 6, (mem.u16(t + 6) + s.dLon) & 0xffff);
  mem.set16(t + 8, (mem.u16(t + 8) + s.dLat) & 0xffff);
}

/**
 * loc_084A6: send the troop to `di`. The prospectors skip places of their
 * route they're at. On the move already: just the new +4 (a search turns
 * back to its line's job). Else: the troops at its place that were
 * waiting on it start again (loc_06EBF), it leaves the place's list and
 * its equipment there, an attacking troop going to a sietch loses 3
 * motivation, +3 bit 0x40, +2 = 0, and 7 steps at once (unless +0x10 bit
 * 0x10).
 */
export function sendTroop(mem: GameMemory, map: WorldMap, t: number, to: number): MoveResult | null {
  let di = to;
  const notes: string[] = [];
  if (t === PROSPECTORS_DS) {
    for (let guard = 0; guard < 4; guard++) {
      const d = mem.u16(PROSPECTOR_ROUTE);
      if (d && mem.u16(t + 4) === d && !(mem.u8(t + 3) & 0x40)) nextOnRoute(mem);
      else break;
    }
    di = mem.u16(PROSPECTOR_ROUTE);
    if (!di) return null;
  }
  if (mem.u8(t + 3) & 0x40) {
    mem.set16(t + 4, di);
    if ((mem.u8(t + 3) & 3) === 3) mem.set8(t + 3, mem.u8(t + 3) & 0xfc);
    return { to: di, steps: 0, there: false, notes };
  }
  const here = mem.u16(t + 4);
  // loc_06EBF: troops here whose work waited on this one (+0x12 bit 0x10) take their job again
  for (let id = mem.u8(here + 9), guard = 0; id && guard < 68; guard++) {
    const si = troopDs(id);
    if (mem.u8(si + 3) < 0x80 && mem.u8(si + 0x12) & 0x10) forceJob(mem, si, mem.u8(si + 3) & 0x0f);
    id = mem.u8(si + 1);
  }
  leavePlace(mem, t);
  if (mem.u8(t + 3) === 6) {
    if (mem.u8(here + 0x0a) & 2) notes.push("the battle where it was isn't rebuilt (loc_05098 / loc_074B6)");
    if (mem.u8(di + 8) < 0x28) {
      if (mem.u8(di + 0x0a) & 2) return { to: here, steps: 0, there: false, notes };
      // decrease_troop_motivation(3)
      const m = Math.max(0, mem.u8(t + 0x15) - 3);
      mem.set8(t + 0x15, m);
      if (m < 5) {
        mem.set8(t + 0x15, 4);
        mem.set16(t + 0x12, mem.u16(t + 0x12) | 0x20);
        notes.push("it loses heart (loc_07085 isn't rebuilt)");
      }
    }
  }
  mem.set16(t + 4, di);
  mem.set8(t + 3, mem.u8(t + 3) | 0x40);
  mem.set8(t + 2, 0);
  takeEquipment(mem, t, here);
  let steps = 0;
  let there = false;
  if (!(mem.u8(t + 0x10) & 0x10)) {
    for (; steps < FIRST_STEPS; steps++) {
      const s = troopStep(mem, map, t);
      if (!s) {
        there = true;
        break;
      }
      stepTroop(mem, t, s);
    }
  }
  if (there) notes.push("it's there at its next step: arriving (loc_08357) and the hourly update aren't rebuilt, the original game finishes the trip");
  else notes.push("on its way: the hourly update that moves troops on (4 steps an hour, 8 with an ornithopter) isn't rebuilt");
  return { to: di, steps, there, notes };
}
