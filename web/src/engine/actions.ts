/**
 * What a dialogue line does when it's said: byte 0 & 0x0F picks a routine
 * from the table @0xA107 (loc_0A04F @0xA04F: action n is word n-1), run
 * while the line's "said" bit still shows whether this is the first time.
 * Ported from DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic listing).
 *
 *   1  @0xA1D0  answers yes ([47A5h] = 0xFF)
 *   2  @0xA1D6  answers no ([47A5h] = 0): won't follow, won't stay, won't let you leave
 *   3  @0xA1F7  a scripted scene, by GameStage (loc_01771)          not rebuilt
 *   4  @0xA244  asks a question: ACCEPT / REFUSE / ARGUE → DS:0x9F
 *   5  @0xA248  the same, an offer ([476Dh] = 1)
 *   6  @0xA1E8  the conversation ends after this line
 *   7  @0xA1DC  [47A5h] = 0x80 (a troop's report)
 *   8  @0xA125  the speaker's own: Jessica's powers, Duncan's shipment, Stilgar's
 *               Water of Life, the captain's fortress, the smuggler's shop
 *   9  @0xA157  the speaker's second: Duncan sends the spice, Stilgar's attack
 *  10  @0xA25B  a picture for the phrase (spice stocks, the Emperor's demand)  not rebuilt
 *  11  @0xA219  GameStage + 1 (the first time)
 *  12  @0xA235  the next chapter: GameStage → (GameStage & 0xFC) + 4 (the first time)
 *  13  @0xA28E  the map opens on a location                        not rebuilt
 *  14  @0xA1ED  DS:0xC2 + 1 (the first time): the attack on the
 *                Harkonnen palace moves on (DS:0xC2 ≥ 7 is the end, @0x1B5E)
 *  15  @0xA172  Jessica: DS:0xF5 + 1; Duncan: the Emperor's next message
 */
import type { Ctx, Line } from "./lines";
import { addMessage, increaseCharisma, scene, setGamePhase, nextStage } from "./story";
import { locationName } from "../codecs/constants";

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

const not = (ctx: Ctx, text: string) => ctx.effects.push({ text, rebuilt: false });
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
      mem.set8(0x9f, 0);
      if (id === 0x0d) not(ctx, "the smuggler haggles over the price (his side of it isn't rebuilt yet)");
      return;
    case 6:
      state.end = true;
      return;
    case 8:
      return ownAction(ctx, id);
    case 9:
      if (id === 3) not(ctx, "Duncan sends the spice shipment to the Emperor");
      else if (id === 5) not(ctx, "the troops converge on the palace for the final attack");
      return;
    case 10:
      not(ctx, "a picture for this phrase is shown (spice stocks, the Emperor's demand)");
      return;
    case 11:
      if (first) nextStage(ctx);
      return;
    case 12:
      if (first) setGamePhase(ctx, (mem.u8(0x2a) & 0xfc) + 4);
      return;
    case 13:
      not(ctx, "the map opens on the location");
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
      not(ctx, "Duncan works out the spice shipment the Emperor asks for");
      return;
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
      setGamePhase(ctx, 0x3c);
      not(ctx, "the smuggler makes an offer (what he sells and his price aren't rebuilt yet)");
      return;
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
    not(ctx, "Paul drinks the Water of Life and doesn't survive: charisma under 100 (game over)");
    return;
  }
  mem.set8(0x0a, mem.u8(0x0a) | 2);
  mem.set8(0xd5, 0xff);
  mem.set8(0x23, 0x11);
  did(ctx, "Paul drinks the Water of Life and survives: his powers awaken (DS:0x0A bit 1)");
  not(ctx, "the vision, and the 3 hours it takes");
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
