/**
 * A battle where you are (DS:0x2B), ported from DNCDPRG.EXE (CD v3.7;
 * addresses in the Cryogenic listing doc/DNCDPRG.lst).
 *
 * Reaching a place (loc_0503C @0x503C): under attack (+0x0A bit 2), or a
 * Harkonnen fortress your troops are attacking, and you're in the middle of
 * it: DS:0x2B = 1, DS:0xFD = who's winning (loc_06144). A fortress that has
 * Harkonnens and none of yours attacking shoots you (DS:0x46D9 = 4); an
 * empty one lets you in.
 *
 * The room is the night attack then (@0x2DD3, game/battleDraw.ts), nobody
 * walks (loc_02FFB), and the menu is MASSIVE ATTACK, FIGHT FOR A WHOLE DAY
 * and CALL A WORM (loc_02EFB @0x2F1D):
 *
 * - MASSIVE ATTACK (loc_07317): one roll against the balance (DS:0x9C) says
 *   who strikes, then up to 16 rounds at once, every attacking troop in each,
 *   until one side has no strength left; DS:0x98 / 0x9A = the strength each
 *   side lost.
 * - FIGHT FOR A WHOLE DAY (loc_00FC5): up to 16 hours of the ordinary hourly
 *   fighting, until it's decided.
 * - CALL A WORM: away (loc_04718: DS:0x2B = 0).
 *
 * After each (and after every hour, loc_01BEC) the place is looked at again:
 * won, and you're standing in front of it; lost, and you're captured
 * (DS:0x46D9 = 6).
 */
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { endGame, gameEnd } from "./ending";
import { battleBalance } from "./placeBox";
import { random } from "./random";
import { placeVars, forces } from "./troopTalk";
import { battleCount, eachAt, newLog, placeName, sietchOrHeld, strike, struck, take, type WorkLog } from "./troopWork";
import { setArrivalRunner, type WorldMap } from "./travel";

/** Is a battle going on round you? */
export const inBattle = (mem: GameMemory): boolean => mem.u8(0x2b) !== 0;

/** loc_05D36: the Harkonnens hold this place (a fortress not taken yet). */
export const harkonnenHeld = (mem: GameMemory, di: number): boolean => !sietchOrHeld(mem, di);

/**
 * loc_0503C @0x503C: the state of the place `di` as you stand there.
 * "shot": they saw you first (DS:0x46D9 = 4, set by the caller's endGame).
 */
export function battleState(mem: GameMemory, di: number): "peace" | "battle" | "shot" {
  mem.set8(0xfd, 0);
  mem.set8(0x2b, 0);
  if (!(mem.u8(di + 0x0a) & 2)) {
    if (!harkonnenHeld(mem, di)) return "peace";
    const b = battleCount(mem, di);
    if (!b.dx) return b.cx ? "shot" : "peace";
  }
  mem.set8(0x2b, 1);
  // loc_06144 (loc_060F8, never 0)
  mem.set8(0xfd, battleBalance(mem, di) | 1);
  return "battle";
}

/** loc_0503C on arriving: the battle begins, or you're shot. */
export function arriveAt(mem: GameMemory, di: number): "peace" | "battle" | "shot" {
  const s = battleState(mem, di);
  if (s === "shot") endGame(mem, 4);
  return s;
}

/**
 * loc_01BEC @0x1BEC, after every hour and every attack while DS:0x2B is on:
 * still fighting, won (you're outside the place) or lost (captured, 6).
 */
export function battleCheck(mem: GameMemory): "none" | "battle" | "won" | "lost" {
  if (!inBattle(mem)) return "none";
  if (gameEnd(mem)) return "lost";
  const di = mem.u16(0x114e);
  if (!di || !mem.has(di, 0x1c)) return "none";
  const s = battleState(mem, di);
  if (s === "shot") {
    endGame(mem, 6);
    return "lost";
  }
  return s === "battle" ? "battle" : "won";
}

export interface AttackResult {
  /** you struck (else they did) */
  yours: boolean;
  rounds: number;
  /** DS:0x98: the Harkonnens' strength gone, DS:0x9A: yours */
  theirsLost: number;
  yoursLost: number;
  result: "none" | "battle" | "won" | "lost";
  /** what happened, for the page */
  text: string;
  log: WorkLog;
}

/** MASSIVE ATTACK, loc_07317 @0x7317. */
export function massiveAttack(ctx: Ctx, map: WorldMap | null): AttackResult | null {
  const { mem } = ctx;
  const di = mem.u16(0x114e);
  if (!inBattle(mem) || !mem.has(di, 0x1c)) return null;
  const log = newLog();
  placeVars(mem, di);
  forces(mem, di);
  const theirs = mem.u16(0x94);
  const yours = mem.u16(0x96);
  const mine = (random.rand() & 0xff) < mem.u8(0x9c);
  let rounds = 0;
  for (; rounds < 16; ) {
    rounds++;
    forces(mem, di);
    const list: number[] = [];
    eachAt(mem, di, (s) => list.push(s));
    for (const s of list) {
      // loc_07419 / loc_07516: each troop attacking (+3 = 6)
      if (mem.u8(s + 3) !== 6 || mem.u8(s + 0x10) & 0x80) continue;
      if (mine) {
        if (!mem.u16(0x94)) take(ctx, map, di, log);
        else strike(ctx, map, s, di, log);
      } else struck(ctx, map, s, di, log);
    }
    if (!mem.u16(0x94) || !mem.u16(0x96)) break;
  }
  forces(mem, di);
  mem.set16(0x98, Math.max(0, theirs - mem.u16(0x94)));
  mem.set16(0x9a, Math.max(0, yours - mem.u16(0x96)));
  const result = battleCheck(mem);
  const name = placeName(mem, di);
  const text =
    result === "won"
      ? `the massive attack carries the day: ${name} is yours`
      : result === "lost"
        ? `the massive attack is broken at ${name}, and Paul is captured`
        : mine
          ? `the massive attack hits the Harkonnens hard at ${name}, but they hold`
          : `the Harkonnens throw the massive attack back at ${name}`;
  return { yours: mine, rounds, theirsLost: mem.u16(0x98), yoursLost: mem.u16(0x9a), result, text, log };
}

// arriving somewhere (travel.ts can't import this module: it's below it)
setArrivalRunner(arriveAt);
