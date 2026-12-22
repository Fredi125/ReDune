/**
 * Hour 4: the Harkonnens raid a sietch (loc_01F64 @0x1F64), ported from
 * DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic listing).
 *
 * Before chapter 0x3C only from 7 days (0x70 hours) after DS:0x1154; on
 * even days only; not the day after DS:0x11BC was set (cleared then); and on
 * a coin (rol DS:0). The target (ui_comm @0x2017): the sietch, among the
 * places of the first seven regions (until a record's first byte is 8 or
 * more), not under attack nor undiscovered (+0x0A & 0x82), with no sick
 * troop (loc_01E24: +0x12 bit 0x400), where you have troops that aren't
 * prospecting (loc_0331E: DS:0x60 − DS:0x63), with a Harkonnen fortress
 * within 30 (the nearest not found yet, else the nearest found, never the
 * Harkonnen palace) holding Harkonnens and none of yours attacking it
 * (loc_05098), with the smallest +4 under 100.
 *
 * Then (DS:0xC4 + 1) up to two of the fortress's Harkonnen troops march
 * there and arrive at once (+3 = 0x8D, loc_084A6 then loc_08357), the
 * sietch is under attack (+0x0A | 2), your troops there fight (loc_083FD),
 * the characters there go out to its first room (loc_040AE), and the news
 * "The Harkonnens are attacking -!" (kind 0x0C, or 0x0D when the
 * prospectors are there; the troop leader 0x0F, loc_071B2). If you're there
 * the battle starts round you (DS:0x2B, loc_06144: engine/battle.ts).
 */
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { addNews } from "./story";
import { battleBalance } from "./placeBox";
import { placeVars, troopDs } from "./troopTalk";
import { allAttack, arrive, battleCount, coin, HARKONNEN_PALACE, placeName, sendTroop, type WorkLog } from "./troopWork";
import type { WorldMap } from "./travel";

/** The prospectors' record (troop 3). */
const PROSPECTORS = 0x8e0;

/** loc_06906: the troops in a place's list (+9 the first, troop +1 the next). */
function* chain(mem: GameMemory, di: number): Generator<number> {
  let n = mem.u8(di + 9);
  for (let guard = 0; n && guard < 80; guard++) {
    const si = troopDs(n);
    yield si;
    n = mem.u8(si + 1);
  }
}

/** loc_01E24 @0x1E24: a troop there is sick (+0x12 bit 0x400). */
const sick = (mem: GameMemory, di: number) => [...chain(mem, di)].some((si) => (mem.u16(si + 0x12) & 0x400) !== 0);

/** ui_comm @0x2017: the sietch and the fortress that attacks it, or null. */
export function raidTarget(mem: GameMemory): { sietch: number; fortress: number } | null {
  let best = 0x64;
  let sietch = 0;
  let fortress = 0;
  const s16 = (v: number) => (v << 16) >> 16;
  for (let di = 0x100; mem.has(di, 0x1c); di += 0x1c) {
    if (mem.u8(di + 8) < 0x20 && !(mem.u8(di + 0x0a) & 0x82) && s16(mem.u16(di + 4)) < s16(best) && !sick(mem, di)) {
      placeVars(mem, di);
      if ((mem.u8(0x60) - mem.u8(0x63)) & 0xff) {
        let bp = mem.u16(0xe4);
        let ok = true;
        if (mem.u16(0xe2) >= 0x1e) {
          if (mem.u16(0xdc) >= 0x1e) ok = false;
          else bp = mem.u16(0xde);
        }
        if (ok && bp !== HARKONNEN_PALACE && mem.has(bp, 0x1c)) {
          const b = battleCount(mem, bp);
          if (b.cx && !b.dx) {
            best = mem.u16(di + 4);
            sietch = di;
            fortress = bp;
          }
        }
      }
    }
    if (!mem.has(di + 0x1c, 1) || mem.u8(di + 0x1c) >= 8) break;
  }
  return sietch ? { sietch, fortress } : null;
}

export interface Raid {
  sietch: number;
  fortress: number;
  /** the Harkonnen troops sent (ids) */
  troops: number[];
  /** the characters who were there (ids), now outside */
  people: number[];
  /** you're at that place: the battle starts round you (DS:0x2B) */
  here: boolean;
  text: string;
}

/** loc_01F64 @0x1F64 (hour 4). */
export function raidHour(ctx: Ctx, map: WorldMap | null, log: WorkLog): Raid | null {
  const { mem } = ctx;
  if (mem.u8(0x2a) < 0x3c) {
    const ax = mem.u16(2) - mem.u16(0x1154);
    if (ax < 0 || ax < 0x70) return null;
  }
  if (mem.u16(2) & 0x10) return null;
  const skip = mem.u8(0x11bc);
  mem.set8(0x11bc, 0);
  if (skip) return null;
  if (!coin(mem)) return null;
  const target = raidTarget(mem);
  if (!target) return null;
  if (!map) {
    log.notRebuilt.add("a Harkonnen raid (hour 4) needs the map to move the troops");
    return null;
  }
  const { sietch: di, fortress: bp } = target;
  mem.set8(0xc4, mem.u8(0xc4) + 1);
  const troops: number[] = [];
  for (let k = 0; k < 2; k++) {
    const si = [...chain(mem, bp)].find((t) => mem.u8(t + 0x10) & 0x80);
    if (si === undefined) break;
    mem.set8(si + 3, 0x8d);
    const r = sendTroop(ctx, map, si, di, log);
    mem.set8(si + 0x10, mem.u8(si + 0x10) & 0xef);
    // the game arrives again even when the 7 steps got there: once is enough for the lists
    if (!r?.there) arrive(ctx, map, si, log);
    troops.push(mem.u8(si));
  }
  mem.set8(di + 0x0a, mem.u8(di + 0x0a) | 2);
  allAttack(mem, di);
  // loc_040AE: the place's number and its first room
  const n = ((di - 0x100) / 0x1c + 1) & 0xff;
  const bx = (n << 8) | 0x80;
  const dx = (mem.u8(di + 8) << 8) | 1;
  const people: number[] = [];
  for (let k = 0, si = 0xfd8; k < 9; k++, si += 0x10) {
    if (mem.u16(si + 2) !== bx) continue;
    mem.set16(si, dx);
    people.push(mem.u8(si + 0x0e));
  }
  const kind = mem.u16(PROSPECTORS + 4) === di ? 0x0d : 0x0c;
  addNews(ctx, (0x0f << 8) | kind, di);
  const here = bx === mem.u16(6);
  if (here) {
    mem.set16(4, dx);
    mem.set8(0x0b, 1);
    mem.set8(0x2b, 1);
    mem.set8(0xfd, battleBalance(mem, di) | 1);
  }
  const name = placeName(mem, di);
  const text = `the Harkonnens of ${placeName(mem, bp)} raid ${name}: ${troops.length ? `troop${troops.length > 1 ? "s" : ""} ${troops.join(" and ")} attack` : "no troop could go"}, your troops there fight${kind === 0x0d ? " (the prospectors are there)" : ""}${here ? "; you're there: the battle starts round you" : ""}`;
  log.events.push({ kind: "raid", troop: troops[0] ?? 0, place: di, text });
  return { sietch: di, fortress: bp, troops, people, here, text };
}
