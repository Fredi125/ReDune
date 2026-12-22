/**
 * The Play tab's last pieces of the original: the screen effects
 * (game/screenFx.ts, fxRules.ts), the book (engine/book.ts, game/bookDraw.ts),
 * the logs the game keeps and saves by itself (engine/logs.ts, playLogs.ts,
 * world.ts), the narrator (engine/voice.ts), the vision, the box that opens
 * and the end.
 *
 * The effects' checksums are of maps found equal, step by step and pixel by
 * pixel, to what the real driver (DN386, run in an x86 emulator) puts on the
 * screen.
 *
 * Run: npx tsx test/screenPlay.test.ts
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dncharFonts, gameCodes } from "../src/codecs/font";
import { DuneSave } from "../src/codecs/save";
import { decodeSprite, loadSpriteFile } from "../src/codecs/sprite";
import { loadTextTable } from "../src/codecs/text";
import { BOOK_FILMS, BOOK_TOPICS, openTopic, pageFilm, topicsOpen, turnPage, type BookPlace } from "../src/engine/book";
import { END_MENU, END_REASONS, END_TELLER, END_VIDEO, RESTART_VIDEO } from "../src/engine/ending";
import { bookPages } from "../src/engine/lines";
import { LOG_STRINGS, logDay, logLine, logTime, STR_TIMES } from "../src/engine/logs";
import { GameMemory } from "../src/engine/memory";
import { newsInPerson } from "../src/engine/news";
import { BOOK_CONTROLS } from "../src/engine/panel";
import { formatString } from "../src/engine/text";
import { messageNarrator, NARRATOR, narratorPages, placeNarrator, wayNarrator } from "../src/engine/voice";
import { beginWalk, location, locations, place, walk } from "../src/engine/world";
import { BookArt, drawCover, drawPage, PAGE_H, PAGE_W } from "../src/game/bookDraw";
import { effectBetween } from "../src/game/fxRules";
import { BOX_STEPS, growingBox } from "../src/game/globeScreen";
import { type LogStorage, PlayLogs } from "../src/game/playLogs";
import { AFTER, BAND, BLACK, FOLD, FX_H, FX_N, FX_W, type FxName, fxTicks, LIVE, paintFx, startFx } from "../src/game/screenFx";
import { WAVE, wavePush } from "../src/game/visionDraw";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const GD = join(ROOT, "gamedata");
let pass = 0;
let fail = 0;
const ok = (name: string, good: boolean, extra = "") => {
  if (good) pass++;
  else fail++;
  console.log(`  ${good ? "✓" : "✗ FAIL"} ${name}${extra ? ` — ${extra}` : ""}`);
};
const read = (f: string) => new Uint8Array(readFileSync(f));
const has = (...f: string[]) => f.every((x) => existsSync(x));

// ---------------------------------------------------------------------------
console.log("Screen effects");
/** FNV-1a over every step's map (only the rows the effect has). */
function checksum(name: FxName): { steps: number; sum: string } {
  const r = startFx(name);
  let h = 0x811c9dc5;
  let steps = 0;
  while (r.next()) {
    steps++;
    for (let i = 0; i < FX_N; i++) {
      let v = r.map[i];
      if (v === LIVE) continue;
      if (v >= FOLD) v -= FOLD;
      h = Math.imul(h ^ (v & 0xffff), 0x01000193);
      h = Math.imul(h ^ (v >> 16), 0x01000193);
    }
  }
  return { steps, sum: (h >>> 0).toString(16) };
}
const KNOWN: Readonly<Record<string, readonly [steps: number, ticks: number, sum: string]>> = {
  room: [32, 96, "92d79d05"],
  screen: [32, 96, "f759c905"],
  map: [74, 74, "c4a354c5"],
  globe: [19, 114, "bfe79fc5"],
  flip: [16, 96, "122d9805"],
  page: [58, 174, "256457b3"],
  pageBack: [58, 174, "e6bbc307"],
  collapse: [410, 410, "2f1d52a2"],
  message: [219, 219, "6a529781"],
  pulse: [48, 144, "796f5dc5"],
  pulseMore: [48, 144, "a59e3dc5"],
  vision: [72, 216, "544c5c5"],
};
for (const [name, [steps, ticks, sum]] of Object.entries(KNOWN)) {
  const c = checksum(name as FxName);
  ok(`${name}: every step as the driver draws it`, c.steps === steps && c.sum === sum && fxTicks(name as FxName) === ticks, `${c.steps} steps, ${fxTicks(name as FxName)} ticks, ${c.sum}`);
}
{
  const names: FxName[] = ["room", "screen", "map", "globe", "flip", "page", "pageBack", "collapse", "message", "pulse", "pulseMore", "vision"];
  const bad = names.filter((n) => {
    const r = startFx(n);
    while (r.next());
    return r.map.some((v, i) => v !== AFTER + i);
  });
  ok("each ends on the next picture, whole", !bad.length, bad.join(" "));
  const r = startFx("room");
  for (let i = 0; i < 16; i++) r.next();
  ok("a room's dissolve is black half way, and leaves the panel alone", r.map.subarray(0, 152 * FX_W).every((v) => v === BLACK) && r.map.subarray(152 * FX_W).every((v) => v === LIVE));
  const g = startFx("globe");
  g.next();
  ok("the globe slides in from below behind a band of 8 rows", g.map[0] === 8 * FX_W && g.map[144 * FX_W] === BAND && g.map[143 * FX_W] === 151 * FX_W);
  // painted at twice the size: a pixel of the game keeps its four of the picture
  const s = 2;
  const W = FX_W * s;
  const before = Uint32Array.from({ length: W * FX_H * s }, (_, i) => i);
  const after = before.map((v) => v + 0x1000000);
  const out = new Uint32Array(before.length);
  const half = startFx("screen");
  for (let i = 0; i < 20; i++) half.next();
  paintFx(half.map, { before, after, scale: s }, out);
  let good = true;
  for (let i = 0; i < FX_N && good; i++) {
    const x = i % FX_W;
    const y = (i - x) / FX_W;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const at = (y * s + dy) * W + x * s + dx;
      const want = half.map[i] === BLACK ? 0xff000000 : half.map[i] >= AFTER ? after[at] : before[at];
      if (out[at] !== want) good = false;
    }
  }
  ok("an HD picture dissolves in its own detail", good);
}
{
  const e = effectBetween;
  ok("rooms: only a change of light dissolves", e("room:0", "room:0") === null && e("room:0", "room:1") === "room" && e("room:1", "room:0") === "room");
  ok("the maps: dissolve in and out, the globe slides, the map comes in blocks", e("room:0", "map") === "screen" && e("map", "globe") === "globe" && e("globe", "map") === "map" && e("map", "room:1") === "screen");
  ok("the book: pages forward and back", e("room:0", "book:cover") === "screen" && e("book:cover", "book:1") === "page" && e("book:4", "book:2") === "pageBack" && e("book:1", "book:cover") === "pageBack" && e("book:18", "book:end") === "page" && e("book:end", "book:18") === "pageBack" && e("book:3", "bookfilm") === "screen");
  ok("the mirror flips, visions blur, messages fizzle, the collapse too", e("room:0", "mirror") === "flip" && e("mirror", "room:0") === "flip" && e("room:1", "vision") === "vision" && e("room:0", "message:9") === "message" && e("cut:0", "cut:1") === "collapse" && e("cut:5", "room:0") === "screen");
  ok("off the ground and into the air, nothing while a save loads or at the end", e("film", "ride") === "room" && e("ride", "film") === null && e("loading", "room:1") === null && e("end", "room:1") === null && e("room:1", "flat") === null);
}

// ---------------------------------------------------------------------------
console.log("The book");
const SAVE = join(ROOT, "Stilgar.SAV");
if (has(SAVE)) {
  const mem = new GameMemory(new DuneSave(read(SAVE)).data);
  const pages = bookPages(mem);
  const run = (topic: number, by: 1 | -1, from: BookPlace["at"]) => {
    const seen: BookPlace["at"][] = [];
    for (let b: BookPlace | null = { at: from, topic }; b && seen.length < 99; b = turnPage(mem, b, by)) seen.push(b.at);
    return seen.join(" ");
  };
  ok("all topics: the cover, 18 pages, the credits", run(0, 1, "cover") === `cover ${pages.map((_, i) => i).join(" ")} end`);
  ok("and back", run(0, -1, "end") === `end ${pages.map((_, i) => i).reverse().join(" ")} cover`);
  ok("a topic turns only its own pages", run(3, 1, "cover") === "cover 3 6 17 end", run(3, 1, "cover"));
  ok("each topic opens at its first page", BOOK_TOPICS.map((t) => openTopic(mem, t.topic)?.at).join(" ") === "0 0 2 3" && topicsOpen(mem).every(Boolean), BOOK_TOPICS.map((t) => openTopic(mem, t.topic)?.at).join(" "));
  const films = pages.map((p) => pageFilm(p)).filter((f): f is number => f !== null);
  ok("the pages with a film", films.join(" ") === "0 1 3 2 4 5 8 6 7" && has(...films.map((f) => join(GD, BOOK_FILMS[f]))), films.map((f) => BOOK_FILMS[f]).join(" "));
  const empty = mem.clone();
  empty.set16(0x11bd, 0xaa);
  ok("a book with no pages: every topic is dim, the cover turns to the credits", topicsOpen(empty).every((x) => !x) && openTopic(empty, 1) === null && turnPage(empty, { at: "cover", topic: 0 }, 1)?.at === "end");
  ok("the open book's halves turn, the rest closes", BOOK_CONTROLS.map((c) => c.id).join(" ") === "bookBack bookOn bookClose bookClose");
  const files = ["BOOK.HSQ", "DNCHAR.BIN", "COMMAND1.HSQ", "PHRASE11.HSQ", "PHRASE12.HSQ"].map((n) => join(GD, n));
  if (has(...files)) {
    const art = new BookArt(loadSpriteFile(read(files[0])));
    const fonts = dncharFonts(read(files[1]));
    const command = loadTextTable(read(files[2]));
    const phrase = { 1: loadTextTable(read(files[3])), 2: loadTextTable(read(files[4])) };
    const cover = drawCover(art);
    const s0 = decodeSprite(art.file.data, 0);
    ok("the cover is BOOK.HSQ's first picture", s0.width === 320 && s0.height === 150 && s0.pixels.every((v, i) => cover[i] === v || v === 0));
    const draw = (i: number) => {
      const p = pages[i];
      const text = formatString(phrase[p.part].entries[p.phrase - 1].raw, mem, { command, phrase: phrase[p.part] });
      return drawPage(art, fonts.tall, fonts.small, { heading: gameCodes(command.entries[0xf3 + p.id - 1].raw), text, topic: i ? gameCodes(command.entries[0x103 + p.topic - 1].raw) : null, number: p.n, film: pageFilm(p) });
    };
    const drawn = pages.map((_, i) => draw(i));
    const at = (fb: Uint8Array, x: number, y: number) => fb[y * PAGE_W + x];
    ok("every page: the edge 0x53 all round, black words between the margins", drawn.every((fb) => at(fb, 0, 0) === 0x53 && at(fb, PAGE_W - 1, PAGE_H - 1) === 0x53 && fb.filter((v) => v === 0x64).length > 300));
    const inkAt = (fb: Uint8Array, x0: number, x1: number, y0: number, y1: number, c: number) => {
      let n = 0;
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (at(fb, x, y) === c) n++;
      return n;
    };
    ok("the first page has no topic at its foot, the others do", inkAt(drawn[0], 250, 318, 139, 149, 0x64) === 0 && drawn.slice(1).every((fb) => inkAt(fb, 250, 318, 139, 149, 0x64) > 40));
    ok("a strip of film only on the pages that have one", drawn.every((fb, i) => (inkAt(fb, 6, 34, 5, 41, 0x60) + inkAt(fb, 6, 34, 5, 41, 0x61) < 700) === (pageFilm(pages[i]) !== null)));
    ok("the words stay off the margins (x 60–270)", drawn.every((fb, i) => inkAt(fb, 1, 59, pageFilm(pages[i]) === null ? 1 : 42, 151, 0x64) === 0 && inkAt(fb, 271, 319, 12, 138, 0x64) === 0));
  }
}

// ---------------------------------------------------------------------------
console.log("The logs");
{
  const line = [...'Log 1: DAY  0 / 12.00 a.m.'].map((c) => c.charCodeAt(0));
  const text = (c: number[]) => String.fromCharCode(...c);
  const cmd = join(GD, "COMMAND1.HSQ");
  if (has(cmd)) {
    const t = loadTextTable(read(cmd));
    const raw = (n: number) => gameCodes(t.entries[n - 1].raw);
    ok("a log's line has its day and time", text(logLine(raw(0x10f), raw(STR_TIMES), 0x54)) === "Log 1: DAY  6 / 10.30 a.m.", text(logLine(raw(0x10f), raw(STR_TIMES), 0x54)));
    ok("the sixteen times of a day", Array.from({ length: 16 }, (_, h) => text(logTime(raw(STR_TIMES), h)).trim())[5] === "12.00 p.m." && raw(STR_TIMES).length === 160);
    ok("the four lines are there", LOG_STRINGS.map((n) => text(raw(n))).join("|") === "Log 1: DAY  0 / 12.00 a.m.|Log 2: DAY  0 / 12.00 a.m.|LAST ENTERING INTO A PLACE|LAST ENTERING NEW SIETCH");
  }
  const times = Array(160).fill(0x20);
  ok("day 1 begins the story, a day starts at hour 13; long days fit", logDay(2) === 1 && logDay(12) === 1 && logDay(13) === 2 && text(logLine(line, times, 0x7ff)).startsWith("Log 1: DAY129 /"));
  const store = new Map<string, string>();
  const mapStore: LogStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v), removeItem: (k) => void store.delete(k) };
  const logs = new PlayLogs(mapStore);
  const bytes = Uint8Array.from({ length: 40000 }, (_, i) => (i * 7) & 255);
  logs.keep(2, { name: "A.SAV", kept: "2026-12-22T00:00:00Z", time: 0x54, where: "Arrakeen-Tabr", bytes });
  const back = logs.get(2);
  ok("a log comes back byte for byte", !!back && back.bytes.length === bytes.length && back.bytes.every((v, i) => v === bytes[i]) && back.where === "Arrakeen-Tabr" && back.time === 0x54);
  ok("the others are empty, a broken one is none", logs.get(0) === null && (store.set("redune.play.log.1", "{oops"), logs.get(1) === null));
  logs.drop(2);
  ok("dropped, it's gone", logs.get(2) === null);
  const full = new PlayLogs({ getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} });
  ok("no room in the browser: it says so", !full.keep(0, { name: "", kept: "", time: 0, where: "", bytes }) && !new PlayLogs(null).keep(0, { name: "", kept: "", time: 0, where: "", bytes }));
}
if (has(SAVE)) {
  const sav = new DuneSave(read(SAVE));
  const mem = new GameMemory(sav.data);
  const l = locations(mem).find((x) => x.kind < 0x20)!;
  mem.set16(4, (l.kind << 8) | 1);
  mem.set16(6, (l.n << 8) | 0x80);
  mem.set16(0x114e, l.ds);
  mem.set8(0x0b, 1);
  mem.set8(0x2b, 0);
  const visited = () => !!(mem.u8(l.ds + 0x0a) & 0x10);
  mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) & ~0x10);
  const seen: string[] = [];
  const auto = (log: 2 | 3) => seen.push(`${log + 1}:${place(mem).room}:${visited() ? "known" : "new"}`);
  const went = walk(mem, "up", auto);
  ok("walking in from outside the first time: log 3 before anything changes, log 4 once the place is known", went && seen.join(" ") === "3:1:new 4:1:known", `${location(mem, place(mem).location)?.name}: ${seen.join(" ")}`);
  seen.length = 0;
  walk(mem, "up", auto);
  ok("further inside it doesn't save", !seen.length);
  mem.set16(4, (l.kind << 8) | 1);
  mem.set8(0x0b, 1);
  beginWalk(mem, "up", auto);
  ok("walking in again: only log 3", seen.join(" ") === "3:1:known", seen.join(" "));
}

// ---------------------------------------------------------------------------
console.log("The narrator, visions, the box, the end");
{
  const manifest = join(GD, "manifest.txt");
  if (has(manifest)) {
    const text = readFileSync(manifest, "latin1").replace(/\\/g, "/");
    const there = (n: number) => text.includes(narratorPages(n)[0][0]);
    const told = [NARRATOR.newMessages, NARRATOR.oldMessages, NARRATOR.messagesDone, NARRATOR.call, NARRATOR.destination, wayNarrator(null), ...Array.from({ length: 8 }, (_, i) => wayNarrator(i))];
    ok("the narrator's lines are in the game", told.every(there), told.filter((n) => !there(n)).map((n) => n.toString(16)).join(" "));
    ok("whose message it is: senders 6–12", [6, 7, 8, 9, 10, 11, 12].every((s) => there(messageNarrator(s))));
    if (has(SAVE)) {
      const mem = new GameMemory(new DuneSave(read(SAVE)).data);
      const all = locations(mem).filter((l) => l.kind < 0x31 && l.n < 70);
      const missing = all.filter((l) => !there(placeNarrator(mem.u8(l.ds), mem.u8(l.ds + 1))));
      ok("every place's name can be said, but one the game has no recording of", missing.map((l) => l.name).join() === "Habbanya-Harg", `${all.length} places`);
    }
  }
  ok("the vision's wave: 116 rows of 148, up to 5 aside, a row further each step", WAVE.length === 116 && Math.max(...WAVE) === 5 && Math.min(...WAVE) === -5 && wavePush(0, 0) === 1 && wavePush(30, 0) === wavePush(31, 1) && wavePush(150, 7) === 0 && wavePush(147, 0) === 0 && wavePush(0, 148) === wavePush(0, 0));
  const r = { x0: 100, y0: 20, x1: 206, y1: 100 };
  const steps = Array.from({ length: BOX_STEPS }, (_, i) => growingBox(60, 80, r, i + 1));
  ok("a place's box opens from its marker in 15 outlines", steps[0].w === 6 && steps[0].x === 62 && steps[0].y === 77 && steps[14].w === 90 && steps.every((s, i) => !i || s.w > steps[i - 1].w));
  if (has(SAVE)) {
    const mem = new GameMemory(new DuneSave(read(SAVE)).data);
    mem.set16(0x12, 1 << 5);
    mem.set8(0x1190, 1);
    mem.set16(0x1191, 0x0507);
    const here = newsInPerson(mem);
    mem.set16(0x1191, 0x0307);
    const afar = newsInPerson(mem);
    mem.set16(0x12, 1 << 15);
    mem.set16(0x1191, 0x0f07);
    mem.set16(0x1193, mem.u16(0x114e) + 28);
    ok("news in person only from somebody here, a troop leader only of this place", here && !afar && !newsInPerson(mem));
  }
  ok("the end's menu, videos and who tells it", END_MENU.length === 3 && has(join(GD, END_VIDEO), join(GD, RESTART_VIDEO)) && Object.keys(END_REASONS).every((k) => END_TELLER[+k] !== undefined));
}

console.log(`${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
