/**
 * The epidemic among the Fremen (chapters 0x5C–0x60), ported from
 * DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic listing).
 *
 * - It breaks out on the first new day from DS:0x1156 (three days after the
 *   chapter began) while GameStage is 0x5C (loc_01E43 @0x1E43): where most
 *   of your troops with a job under 8 are, not at 0x2C0, and not while you're
 *   at 0x7C8. They stop (+3 bit 0x10) and are sick (+0x12 bit 0x400);
 *   DS:0xF8 + 1, DS:0x11DB = the place, the leader's news (kind 8).
 * - Chani, left there at stage 0x5D (loc_01E01), cures it while you're away
 *   (loc_01D9F @0x1D9F, every hour): DS:0xF9 + 8 until it runs over
 *   (loc_01EDA): the troops well (+0x12: 0x800 for 0x400), her news (kind 9),
 *   DS:0xF8 − 1; the next sick place, or, when there's none, the Harkonnens
 *   have her: chapter 0x60 (loc_011CB).
 */
import type { Ctx } from "./lines";
import type { GameMemory } from "./memory";
import { addNews, chaniTaken } from "./story";
import { chaniCures } from "./talk";
import { eachAt, eachYoursAt, placeName, type WorkLog } from "./troopWork";
import { LOCATION_SIZE } from "./world";

const SICK = 0x400;
const CURED = 0x800;

function* places(mem: GameMemory): Generator<number> {
  for (let di = 0x100; mem.has(di, LOCATION_SIZE) && mem.u8(di) !== 0xff; di += LOCATION_SIZE) yield di;
}

/** loc_01E43: the epidemic breaks out (a new day). */
export function epidemicStarts(ctx: Ctx, log: WorkLog): boolean {
  const { mem } = ctx;
  if (mem.u8(0x2a) !== 0x5c || mem.u16(2) >> 4 < mem.u16(0x1156) || mem.u16(0x114e) === 0x7c8) return false;
  let most = 0;
  let at = 0;
  for (const di of places(mem)) {
    if (mem.u8(di + 8) >= 0x28 || mem.u8(di + 0x0a) & 0x80 || di === 0x2c0) continue;
    let n = 0;
    eachYoursAt(mem, di, (s) => {
      if (mem.u8(s + 3) < 8) n++;
    });
    if (n > most) {
      most = n;
      at = di;
    }
  }
  if (!at) return false;
  mem.set16(0x11db, at);
  mem.set8(0xf8, mem.u8(0xf8) + 1);
  eachYoursAt(mem, at, (s) => {
    mem.set16(s + 0x12, mem.u16(s + 0x12) | SICK);
    mem.set8(s + 3, mem.u8(s + 3) | 0x10);
  });
  addNews(ctx, 0x0f08, at);
  log.events.push({ kind: "news", troop: 0, place: at, text: `a strange disease breaks out in ${placeName(mem, at)}` });
  return true;
}

/** loc_01E24: a troop there is sick. */
function sickAt(mem: GameMemory, di: number): boolean {
  let sick = false;
  eachAt(mem, di, (s) => {
    if (mem.u16(s + 0x12) & SICK) sick = true;
  });
  return sick;
}

/** loc_01D9F → loc_01EDA: an hour of Chani's care (not while she's with you). */
export function chaniCaresHour(ctx: Ctx, log: WorkLog): void {
  const { mem } = ctx;
  if (mem.u16(0x12) & 0x80 || !chaniCures(mem, 0x1048)) return;
  const v = (mem.u8(0xf9) + 8) & 0xff;
  mem.set8(0xf9, v);
  if (v) return;
  const di = (mem.u16(0x104a) >> 8) * LOCATION_SIZE + 0xe4;
  eachAt(mem, di, (s) => mem.set16(s + 0x12, (mem.u16(s + 0x12) & ~SICK & 0xffff) | CURED));
  addNews(ctx, 0x709, di);
  log.events.push({ kind: "news", troop: 0, place: di, text: `Chani has cured the Fremen of ${placeName(mem, di)}` });
  mem.set8(0xf8, mem.u8(0xf8) - 1);
  let next = 0;
  for (const p of places(mem))
    if (sickAt(mem, p)) {
      next = p;
      break;
    }
  mem.set16(0x11db, next);
  if (!next) chaniTaken(ctx);
}
