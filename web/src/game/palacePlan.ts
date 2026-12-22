/**
 * The palace plan (ui_draw_palace_plan @0x18EE): the panel's middle, while
 * you're inside the palace. A window at (160, 0)–(320, 116) (colour 0xF1,
 * its frame 0xF7 and two shades darker each line in: loc_05B6E) with
 * PALPLAN.HSQ's plan; in each room a dot for everybody there (up to five a
 * row: those who stay above, those following you below) and where you are.
 */
import type { SpriteFile } from "../codecs/sprite";
import type { GameMemory } from "../engine/memory";
import { CHARACTER_COUNT, CHARACTER_SIZE, CHARACTERS } from "../engine/world";
import { SheetArt } from "./globeScreen";
import { blitSprite } from "./roomRender";

/** The plan's pieces (icon list DS:0x120B). */
const PIECES: readonly (readonly [number, number, number])[] = [
  [0, 182, 12],
  [3, 266, 65],
  [4, 238, 65],
  [5, 193, 65],
];
/** Rooms 2–12 on the plan (DS:0x1426, from the first piece's corner). */
const ROOMS: readonly (readonly [number, number])[] = [
  [29, 65],
  [85, 49],
  [29, 33],
  [57, 17],
  [57, 65],
  [29, 49],
  [1, 49],
  [29, 1],
  [29, 17],
  [57, 49],
  [1, 65],
];

/** Inside the palace, past its gate (@0x18FD). */
export const canSeePlan = (mem: GameMemory): boolean => (mem.u16(6) & 0xff) === 0x80 && mem.u16(4) >> 8 === 0x20 && mem.u8(4) !== 1;

export function drawPalacePlan(sheet: SpriteFile, mem: GameMemory, put: (x: number, y: number, colour: number) => void): void {
  const art = new SheetArt(sheet);
  for (let y = 0; y < 116; y++) for (let x = 160; x < 320; x++) put(x, y, 0xf1);
  let [x0, y0, x1, y1] = [163, 3, 316, 112];
  for (let c = 0xf7, k = 0; k < 4; k++, c -= 2) {
    for (let x = x0; x <= x1; x++) (put(x, y0, c), put(x, y1, c));
    for (let y = y0; y <= y1; y++) (put(x0, y, c), put(x1, y, c));
    x0--;
    y0--;
    x1++;
    y1++;
  }
  const blit = (i: number, x: number, y: number) => {
    const s = art.sprite(i);
    if (s) blitSprite(s, x, y, 0, 0, put);
  };
  for (const [i, x, y] of PIECES) blit(i, x, y);
  const count = new Uint8Array(0x24);
  for (let k = 0; k < CHARACTER_COUNT; k++) {
    const si = CHARACTERS + CHARACTER_SIZE * k;
    if (mem.u8(7) !== mem.u8(si + 3)) continue;
    // loc_0127C: Gurney has gone missing in chapters 0x15–0x1F
    if (mem.u8(si + 0x0e) === 4 && mem.u8(0x2a) >= 0x15 && mem.u8(0x2a) < 0x20) continue;
    const i = mem.u8(si) - 1 + (mem.u8(si + 0x0f) & 0x40 ? 12 : 0);
    if (i >= 0 && i < count.length) count[i]++;
  }
  ROOMS.forEach(([dx, dy], k) => {
    const x = PIECES[0][1] + dx + 3;
    const y = PIECES[0][2] + dy + 2;
    for (const [n, row] of [
      [count[k + 1], 0],
      [count[k + 13], 7],
    ])
      for (let j = 0; j < Math.min(5, n); j++) blit(2, x + 4 * j, y + row);
    if (mem.u8(4) === k + 2) blit(1, x + 9, y + 3);
  });
}
