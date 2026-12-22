/**
 * The game's speech bubble and menu lines, for the characters and for our
 * quests (game/bubble.ts, game/panelRender.ts, ui/QuestScreen.tsx).
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dncharFonts, gameCodes, textWidth } from "../src/codecs/font";
import { loadSpriteFile, type RGB } from "../src/codecs/sprite";
import { STATION_NEW_ROOMS } from "../src/engine/stationLayout";
import { marketFigures } from "../src/engine/encounters";
import { MARKET_TEXT, SICK_CHILD_TEXT } from "../src/engine/villages";
import { BUBBLE_INK, BUBBLE_TILE, bubbleCodes, drawBubble, drawBubbleText, HEAD_BUBBLE_X, layoutText, LINE_STEP, linesOver, NOTE_LINES, noteBubble, notePages, PEOPLE_LINES, SPEECH_RECTS, speechBubble } from "../src/game/bubble";
import { drawMenuLines, drawPanel, MENU_X0, MENU_X1, MENU_Y0, PanelArt, panelPaletteOf, SCREEN_H, SCREEN_W } from "../src/game/panelRender";
import { itemWords, menuPageOf } from "../src/ui/QuestScreen";

const GD = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "gamedata");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const read = (n: string) => new Uint8Array(readFileSync(join(GD, n)));

console.log("The game's bubble:");
if (!["DNCHAR.BIN", "ICONES.HSQ", "POR.HSQ"].every((n) => existsSync(join(GD, n)))) console.warn("  ⊘ skip: DNCHAR.BIN, ICONES.HSQ or POR.HSQ not in gamedata/");
else {
  const { tall, small } = dncharFonts(read("DNCHAR.BIN"));
  const art = new PanelArt(loadSpriteFile(read("ICONES.HSQ")), small);
  const por = loadSpriteFile(read("POR.HSQ")).palette;
  const tile = art.sprite(BUBBLE_TILE)!;
  const words = (codes: number[]) => String.fromCharCode(...codes).split(/[ \r]+/).filter(Boolean);
  const LONG =
    "The cables end here. A worm hangs from them head down, dead so long that its hide has gone to stone, and there's more of it up in the dark than you can see. They hoisted up Shai-Hulud, and pulled its teeth.";

  {
    // loc_08E16: both sides straight
    const lines = layoutText(tall, gameCodes(LONG), 256);
    const widthOf = (l: (typeof lines)[number]) => l.words.reduce((n, w) => n + textWidth(tall, w), 0) + (l.words.length - 1) * l.space + l.extra;
    ok("lines are set to the full width, the last one isn't", lines.length > 3 && lines.slice(0, -1).every((l) => widthOf(l) === 256) && widthOf(lines[lines.length - 1]) <= 256 && lines[lines.length - 1].space === 6, lines.map(widthOf).join(" "));
    ok("no word is lost", lines.flatMap((l) => l.words).map((w) => String.fromCharCode(...w)).join(" ") === LONG);
    const wide = layoutText(tall, gameCodes("Thopters Harkonnens Atreides ornithopters"), 120);
    ok("a hole of 30 pixels in a line, and none is set straight (loc_08DF0)", wide.length > 1 && wide.every((l) => l.space === 6 && l.extra === 0));
    const para = layoutText(tall, gameCodes("One two three four five six seven eight nine.\rTen."), 90);
    ok("a paragraph's last line keeps its spaces", para.length >= 3 && para[para.length - 2].space === 6 && para[para.length - 1].words.length === 1);
  }

  {
    const b = speechBubble(tall, gameCodes("My troop is settled in Habbanya-Tabr, awaiting your orders."), "FRM2.HSQ");
    ok("someone talking: the smallest of the three sizes, from where that head leaves room (DS:0x22A8)", b.rect.w === 192 && b.rect.h === 72 && b.rect.x === 116 && b.x === 156 && b.y === 14 + 16 + ((40 - b.lines.length * LINE_STEP) >> 1));
    const more = speechBubble(tall, gameCodes(LONG.slice(0, 150)), "LETO.HSQ");
    const all = speechBubble(tall, gameCodes(LONG + " " + LONG), "KYNE.HSQ");
    ok("more to say, a bigger one; the biggest loses its margins", SPEECH_RECTS.findIndex((r) => r.h === more.rect.h) > 0 && all.rect.h === 97 && all.y < 8 + 16 && all.lines.length <= 9, `${more.rect.h} ${all.rect.h}`);
    ok("every head in the game has its place, and its words end on the screen", Object.keys(HEAD_BUBBLE_X).length === 17 && Object.values(HEAD_BUBBLE_X).every((x) => SPEECH_RECTS.every((r) => x + r.w - 16 <= 320)));
  }

  {
    const pages = notePages(tall, LONG.repeat(4).replace(/teeth\.The/g, "teeth. The"));
    const boxes = pages.map((p) => noteBubble(tall, p));
    ok("a long text goes over pages that end with a sentence", pages.length > 2 && boxes.every((b) => b.lines.length <= NOTE_LINES && b.rect.y + b.rect.h < 90) && pages.every((p) => /[.]$/.test(String.fromCharCode(...p))), `${pages.length} pages`);
    ok("…and says all of it", pages.flatMap(words).join(" ") === words(gameCodes(LONG.repeat(4).replace(/teeth\.The/g, "teeth. The"))).join(" "));
    const run = "word ".repeat(200).trim() + ".";
    const cut = notePages(tall, run);
    ok("a sentence longer than a page is cut between words", cut.length > 1 && cut.flatMap(words).length === 200 && cut.every((p) => noteBubble(tall, p).lines.length <= NOTE_LINES));
    // people of ours standing in the picture: the bubble ends above their heads (a figure at full size is 76 rows tall, its feet on row 147)
    const over = linesOver(marketFigures());
    const village = [MARKET_TEXT.meet, MARKET_TEXT.quiet, SICK_CHILD_TEXT.meet, SICK_CHILD_TEXT.rumour, SICK_CHILD_TEXT.refused].flatMap((t) => notePages(tall, t.replace(/\{\w+\}/g, "Arrakeen-Pyons"), over)).map((p) => noteBubble(tall, p));
    ok("with villagers in the picture a page is four lines at most and ends above their heads", over === PEOPLE_LINES && linesOver([]) === NOTE_LINES && linesOver(undefined) === NOTE_LINES && village.every((b) => b.lines.length <= PEOPLE_LINES && b.rect.y + b.rect.h <= 147 - 76), String(Math.max(...village.map((b) => b.rect.y + b.rect.h))));
    ok("nothing to say, no pages", notePages(tall, "").length === 0 && notePages(tall, "  ").length === 0);
    const quoted = notePages(tall, "“Who won?” it says. “I'll know.”");
    ok("quotes, dashes and arrows as the font can say them", String.fromCharCode(...quoted[0]) === `"Who won?" it says. "I'll know."` && String.fromCharCode(...bubbleCodes("50 → 40, 3–5 … ×2")) === "50 to 40, 3-5 ... x2");
    const seen = new Set<number>();
    for (const n of STATION_NEW_ROOMS) seen.add(n[0]);
    ok("the tall font has every character our texts use", [...`${LONG}0123456789()%-+/&!?:;'"`].every((c) => c === " " || (tall.widths[c.charCodeAt(0)] > 0 && tall.rows[c.charCodeAt(0)].some(Boolean))) && seen.size > 0);
  }

  {
    const b = noteBubble(tall, bubbleCodes("The way down is open."));
    const px = new Map<number, number>();
    const put = (x: number, y: number, c: number) => px.set(y * 320 + x, c);
    drawBubble(tile, b.rect, put);
    const ground = new Set(px.values());
    const area = px.size;
    drawBubbleText(tall, b, put);
    ok("ICONES 0x1C is laid over it without an edge, the words in 0xF0", tile.width === 33 && tile.height === 29 && [...ground].sort().join() === "250,251" && area === b.rect.w * b.rect.h && px.size === area && [...px.values()].includes(BUBBLE_INK));
  }

  {
    // the panel's colours, read off a frame of the running game
    const index = new Uint8Array(SCREEN_W * SCREEN_H);
    const drawn = new Uint8Array(SCREEN_W * SCREEN_H);
    drawPanel(art, { lines: [{ codes: gameCodes("SEE DUNE MAP") }], compass: { sprite: 0x1c, arrows: [true, false, true, false], centre: false }, sun: [10, 183], moon: null, day: { text: "12", x: 12, y: 191 }, faces: [5, null], head: 4 }, index, drawn);
    const night = new Map<number, RGB>([...por].map(([k, [r, g, b]]) => [k, [r >> 1, g >> 1, Math.min(255, (b >> 1) + 20)]]));
    const got = panelPaletteOf(art, (x, y) => night.get(index[y * SCREEN_W + x]) ?? [0, 0, 0], por);
    const same = [0xf0, 0xf2, 0xf3, 0xf5, 0xfa, 0xfb].filter((c) => got.get(c)?.join() === night.get(c)?.join());
    ok("the colours the panel has now are read off the running game's frame", same.length === 6, same.map((c) => c.toString(16)).join(" "));
    const rnd = (i: number) => (Math.imul(i + 1, 0x9e3779b1) >>> 8) & 0xff;
    const none = panelPaletteOf(art, (x, y) => [rnd(y * 320 + x), rnd(x * 200 + y), rnd(x + y * 7)], por);
    ok("a screen without the panel leaves the throne room's", [0xf0, 0xf3, 0xfa, 0xfb].every((c) => none.get(c)?.join() === por.get(c)?.join()));

    const black = panelPaletteOf(art, () => [0, 0, 0], por);
    ok("…and so does a black one: the words can always be read", [0xf0, 0xf3, 0xfa, 0xfb].every((c) => black.get(c)?.join() === por.get(c)?.join()));

    const cells: [number, number][] = [];
    drawMenuLines(art, [{ codes: gameCodes("LEAVE IT") }], (x, y) => cells.push([x, y]));
    ok("our menu covers the game's five lines and nothing else", cells.every(([x, y]) => x >= MENU_X0 && x < MENU_X1 && y >= MENU_Y0 && y < SCREEN_H) && new Set(cells.map(([x, y]) => y * 320 + x)).size === (MENU_X1 - MENU_X0) * (SCREEN_H - MENU_Y0), `${cells.length} pixels`);
  }

  {
    const seven = [1, 2, 3, 4, 5, 6, 7];
    ok("more than five choices: four and the way to the others, round and round", menuPageOf(seven.slice(0, 5), 3).items.length === 5 && !menuPageOf(seven.slice(0, 5), 0).more && menuPageOf(seven, 0).items.join() === "1,2,3,4" && menuPageOf(seven, 1).items.join() === "5,6,7" && menuPageOf(seven, 2).items.join() === "1,2,3,4" && menuPageOf(seven, 1).more);
    ok("a choice says what it takes, or why it can't be made", itemWords({ text: "A", info: "costs one" }) === "Costs one." && itemWords({ text: "A", info: "x", blocked: "no power" }) === "Not now: no power." && itemWords({ text: "A", info: "" }) === null && itemWords(null) === null);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
