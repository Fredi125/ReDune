/**
 * What a dialogue line does when it's said: byte 0 & 0x0F picks a routine
 * from the table @0xA107 (loc_0A04F @0xA04F: action n is word n-1), run
 * while the line's "said" bit still shows whether this is the first time.
 * Ported from DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic listing).
 *
 *   1  @0xA1D0  answers yes ([47A5h] = 0xFF)
 *   2  @0xA1D6  answers no ([47A5h] = 0): won't follow, won't stay, won't let you leave
 *   3  @0xA1F7  a scripted scene, by GameStage (loc_01771, scenes.ts)
 *   4  @0xA244  asks a question: ACCEPT / REFUSE / ARGUE → DS:0x9F
 *   5  @0xA248  the same, an offer ([476Dh] = 1)
 *   6  @0xA1E8  the conversation ends after this line
 *   7  @0xA1DC  [47A5h] = 0x80 (a troop's report)
 *   8  @0xA125  the speaker's own: Jessica's powers, Duncan's shipment and
 *               bills, Stilgar's Water of Life, the captain's fortress, the
 *               smuggler's offer (smuggler.ts)
 *   9  @0xA157  the speaker's second: Duncan acts on your answer, Stilgar's
 *               march on the Harkonnens' palace (loc_02D2C)
 *  10  @0xA25B  they hold up a screen with a number on it (phrasePicture)
 *  11  @0xA219  GameStage + 1 (the first time)
 *  12  @0xA235  the next chapter: GameStage → (GameStage & 0xFC) + 4 (the first time)
 *  13  @0xA28E  a window with the map round the place they talk about
 *  14  @0xA1ED  DS:0xC2 + 1 (the first time): the attack on the
 *                Harkonnen palace moves on (DS:0xC2 ≥ 7 is the end, @0x1B5E)
 *  15  @0xA172  Jessica: DS:0xF5 + 1; Duncan: the Emperor's next message
 */
import { type Ctx, type Line, setBeforeThufir } from "./lines";
import type { GameMemory } from "./memory";
import { runHours, worldFor } from "./travel";
import { HARKONNEN_PALACE, moveTroop, sendTroop } from "./troopWork";
import { locations } from "./world";
import { addMessage, increaseCharisma, scene, setGamePhase, nextStage } from "./story";
import { locationName } from "../codecs/constants";
import { duncanDecides, duncanSetup, smugglerOffer } from "./smuggler";
import { endGame } from "./ending";

export const ACTION_NAMES: Record<number, string> = {
  1: "answers yes",
  2: "answers no",
  3: "a scripted scene",
  4: "asks a question",
  5: "makes an offer",
  6: "ends the conversation",
  7: "a troop report",
  8: "the speaker's own action",
  9: "the speaker's second action",
  10: "shows a picture",
  11: "the story moves on (+1)",
  12: "the next chapter",
  13: "shows the map",
  14: "the attack on the Harkonnens moves on",
  15: "the speaker's third action",
};

const did = (ctx: Ctx, text: string) => ctx.effects.push({ text, rebuilt: true });

export function runAction(ctx: Ctx, line: Line, first: boolean): void {
  const { mem, state } = ctx;
  const id = line.id;
  switch (line.action) {
    case 1:
      state.answer = 0xff;
      return;
    case 2:
      state.answer = 0;
      return;
    case 7:
      state.answer = 0x80;
      return;
    case 3: {
      const st = mem.u8(0x2a);
      scene(ctx, st < 0x14 ? 0x12f8 : st < 0x18 ? 0x134f : st < 0x30 ? 0x1370 : 0x12db);
      return;
    }
    case 4:
    case 5:
      // loc_0A24A: the ACCEPT / REFUSE / ARGUE / WHAT? menu (DS:0x1FFE); the choice goes to DS:0x9F
      state.question = { kind: line.action === 4 ? 0 : 1 };
      state.offer = line.action === 4 ? 0 : 1;
      mem.set8(0x9f, 0);
      return;
    case 6:
      state.end = true;
      return;
    case 8:
      return ownAction(ctx, id);
    case 9:
      if (id === 3) duncanDecides(ctx, state.offer === 1);
      else if (id === 5) convergeOnPalace(ctx);
      return;
    case 10:
      // loc_0A25B: they hold up their screen with a number on it (phrasePicture)
      line.screen = phrasePicture(line) ?? undefined;
      return;
    case 11:
      if (first) nextStage(ctx);
      return;
    case 12:
      if (first) setGamePhase(ctx, (mem.u8(0x2a) & 0xfc) + 4);
      return;
    case 13:
      // loc_0A28E: a window with the map round the place they talk about ([47E6h])
      line.window = placeTalkedAbout(mem) || undefined;
      return;
    case 14:
      if (!first) return;
      mem.set8(0xc2, mem.u8(0xc2) + 1);
      did(ctx, `the attack on the Harkonnen palace moves on: DS:0xC2 = ${mem.u8(0xc2)}`);
      return;
    case 15:
      if (id === 1) {
        mem.set8(0xf5, mem.u8(0xf5) + 1);
        did(ctx, `Jessica has told you how tired you look: DS:0xF5 = ${mem.u8(0xf5)}`);
      } else if (id === 3) duncanNews(ctx);
      return;
  }
}

/** Action 8 (@0xA125), by speaker. */
function ownAction(ctx: Ctx, id: number): void {
  const { mem, state } = ctx;
  switch (id) {
    case 1:
      return jessicaPowers(ctx);
    case 3:
      return duncanSetup(ctx);
    case 5:
      // [227Eh] = 0x2CCF: once the line is shown, the Water of Life
      state.after = () => waterOfLife(ctx);
      return;
    case 0x0c: {
      // The captain gives away a fortress: [11CEh] is its location
      const di = mem.u16(0x11ce);
      if (!mem.has(di + 0x0a)) return;
      const was = mem.u8(di + 0x0a);
      mem.set8(di + 0x0a, was & 0x7f);
      if (was & 0x80) did(ctx, `${locationName(mem.u8(di), mem.u8(di + 1))} appears on the map`);
      return;
    }
    case 0x0d:
      // loc_02388: dealing with the smuggler moves the story to 0x3C, then his offer
      return smugglerOffer(ctx);
  }
}

/** loc_0A186 @0xA186: Jessica feels Paul's powers grow (DS:0x1176 = how far he reaches). */
function jessicaPowers(ctx: Ctx): void {
  const { mem } = ctx;
  const before = mem.u16(0x1176);
  let ax: number;
  if (mem.u8(0x0a) & 2) {
    increaseCharisma(ctx, 0x28);
    ax = 0xffce;
  } else {
    ax = before;
    if (ax === 1) {
      increaseCharisma(ctx, 0x0a);
      ax = 0x0a;
    }
  }
  ax = (ax + 0x14) & 0xffff;
  mem.set16(0x1176, ax);
  mem.set8(0xd5, ax < 0x64 ? (0x80 - Math.floor(ax / 6)) & 0xff : 0);
  did(ctx, `Paul's mind reaches further: DS:0x1176 ${before} → ${ax}`);
}

/** loc_02CCF @0x2CCF, after Stilgar's line: the Water of Life, if Paul accepted (DS:0x9F = 1). */
function waterOfLife(ctx: Ctx): void {
  const { mem } = ctx;
  mem.set8(0x0a, mem.u8(0x0a) | 8);
  did(ctx, "the Water of Life has been offered (DS:0x0A bit 3)");
  if (mem.u8(0x9f) !== 1) return;
  if (mem.u8(0x29) < 0x64) {
    endGame(mem, 3);
    did(ctx, "Paul drinks the Water of Life and doesn't survive: charisma under 100 (game over)");
    return;
  }
  mem.set8(0x0a, mem.u8(0x0a) | 2);
  mem.set8(0xd5, 0xff);
  mem.set8(0x23, 0x11);
  did(ctx, "Paul drinks the Water of Life and survives: his powers awaken (DS:0x0A bit 1)");
  // @0x2D18: the vision takes 3 hours; then whoever is there speaks (DS:0x23 = 0x11, loc_035AD)
  runHours(ctx, 3);
  ctx.state.vision = true;
}

/** loc_024A3 @0x24A3: Duncan's answer from the Emperor. */
function duncanNews(ctx: Ctx): void {
  const { mem, state } = ctx;
  if (mem.u8(0x2a) < 0x10) {
    mem.set8(0xff7, mem.u8(0xff7) | 0x10);
    did(ctx, "Jessica's record gets flag 0x10 (she'll tell you about spice)");
    return;
  }
  state.end = true;
  mem.set16(0xc0, 0);
  mem.set8(0xbf, mem.u8(0xbf) | 1);
  // loc_024D2: how far DS:0xBE is from the thresholds 1, 0x40, 0x80, 0x90, 0xFF
  const al = mem.u8(0xbe);
  const ah = [1, 0x40, 0x80, 0x90, 0xff].filter((t) => al < t).length + 7;
  if (ah === 0x0c) mem.set8(0x11bb, mem.u8(0x11bb) + 1);
  addMessage(ctx, (ah << 8) | 0x0b);
}

/**
 * loc_0A25B: the screens held up with a line (table DS:0x1984, 10 bytes
 * each: phrase | 0x800, string, x, y, then the ink and ground). A string of
 * 0x38 and up isn't printed: its digits are part of the speaker's picture.
 */
const PHRASE_SCREENS: Readonly<Record<number, readonly [number, number, number, number, number]>> = (() => {
  const t: Record<number, readonly [number, number, number, number, number]> = {};
  for (let n = 0x9f; n <= 0xa3; n++) t[n] = [0x37, 13, 91, 0x38, 0x33];
  for (let n = 0xc6; n <= 0xcb; n++) t[n] = [0x39, 86, 113, 0x28, 0x2d];
  t[0xe8] = [0x30, 113, 89, 0x2c, 0x46];
  t[0xea] = [0x31, 113, 86, 0x2c, 0x46];
  t[0xeb] = [0x32, 113, 86, 0x2c, 0x46];
  t[0xf0] = [0x37, 113, 89, 0x2c, 0x46];
  const duncan = [0x33, 0x34, 0x35, 0x36, 0x33, 0x34, 0x34, 0x35, 0x36, 0x36, 0x35, 0x36];
  duncan.forEach((s, i) => (t[0xf1 + i] = [s, 113, 89, 0x2c, 0x46]));
  return t;
})();
export interface PhraseScreen {
  /** the game's string number (COMMAND entry str − 1) */
  str: number;
  x: number;
  y: number;
  ink: number;
  ground: number;
}
export function phrasePicture(line: Pick<Line, "phrase">): PhraseScreen | null {
  const e = PHRASE_SCREENS[line.phrase];
  return e && e[0] < 0x38 ? { str: e[0], x: e[1], y: e[2], ink: e[3], ground: e[4] } : null;
}

/** The place the names in the talk stand for (DS:0x11ED / 0x11EF, [47E6h]), unless you're there; 0: none. */
export function placeTalkedAbout(mem: GameMemory): number {
  const region = mem.u16(0x11ed);
  const sub = mem.u16(0x11ef) - 0x0c;
  const l = locations(mem).find((p) => p.region === region && p.subregion === sub);
  return l && l.ds !== mem.u16(0x114e) ? l.ds : 0;
}

/**
 * Stilgar gives the order (loc_02D2C @0x2D2C): DS:0xC2 + 1, and the troops
 * of locations 3, 4 and 5 ready for it (an army, job 4, with atomics; seven
 * at most) march on the Harkonnens' palace, 4 steps at once (8 by ornithopter).
 */
export function convergeOnPalace(ctx: Ctx): void {
  const { mem } = ctx;
  mem.set8(0xc2, mem.u8(0xc2) + 1);
  const troops = readyForPalace(mem).slice(0, 7);
  const map = worldFor(mem);
  for (const t of troops) {
    if (!map) break;
    const r = sendTroop(ctx, map, t, HARKONNEN_PALACE);
    // loc_08308: on their way at once
    if (r && !r.there) moveTroop(ctx, map, t);
  }
  did(ctx, `${troops.length} troop${troops.length === 1 ? "" : "s"} march on the Harkonnens' palace: DS:0xC2 = ${mem.u8(0xc2)}`);
}

/** loc_01258 + loc_01269 / loc_02D62: the army troops with atomics at locations 3, 4 and 5. */
export function readyForPalace(mem: GameMemory): number[] {
  const out: number[] = [];
  for (const di of [0x138, 0x154, 0x170])
    for (let id = mem.u8(di + 9), guard = 0; id && guard < 80; guard++) {
      const t = 0x8aa + 27 * (id - 1);
      if (!mem.has(t, 27)) break;
      if (!(mem.u8(t + 0x10) & 0x80) && mem.u8(t + 3) === 4 && mem.u8(t + 0x19) & 4) out.push(t);
      id = mem.u8(t + 1);
    }
  return out;
}

/** loc_01243: Thufir looks before he speaks: 1000 men of the army with atomics round the palace, and it can begin (DS:0xC2 4 → 5). */
export function thufirCounts(mem: GameMemory): void {
  if (mem.u8(0xc2) !== 4) return;
  const men = readyForPalace(mem).reduce((n, t) => n + mem.u8(t + 0x1a), 0);
  if (men >= 1000) mem.set8(0xc2, 5);
}
setBeforeThufir(thufirCounts);
