/**
 * What the Play tab shows in place of a room: the videos of a journey, the
 * worm's back, the battle, the story's pictures, the palace plan, and the
 * engine behind choosing where to go (a heading over the desert, what a
 * companion says on the way).
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { decodeMap } from "../src/codecs/map";
import { parsePortrait, showAnimation, talkAnimation } from "../src/codecs/portrait";
import { DuneSave } from "../src/codecs/save";
import { skyPalette } from "../src/codecs/sky";
import { loadSpriteFile, type RGB } from "../src/codecs/sprite";
import { loadTextTable } from "../src/codecs/text";
import { GameMemory } from "../src/engine/memory";
import { tripLine } from "../src/engine/news";
import { makeCtx, phraseIndex } from "../src/engine/talk";
import { headingOnly, mapPosition, nearestKnown, overDestination, setCourse, setRoute, takeOff, travelStep, WorldMap } from "../src/engine/travel";
import { characters, locations } from "../src/engine/world";
import { BattleView, battleSprite } from "../src/game/battleDraw";
import { GameTablat } from "../src/game/globeRender";
import { globePalette, SheetArt } from "../src/game/globeScreen";
import { canSeePlan, drawPalacePlan } from "../src/game/palacePlan";
import { drawPlaceWindow, drawSmallMap, heightAhead, SMALL_MAP } from "../src/game/rideDraw";
import { blankPic, CAST, castString, dissolvePics, mirrorPic, paulFace, PIC_H, PIC_W, sunsetPic, theEndPic } from "../src/game/storyArt";
import { arrivalVideo, nextRideVideo, RIDE_VIDEOS, VIDEO_TICKS, videoFrameMs, VideoRun, Videos } from "../src/game/videos";
import { WormBack } from "../src/game/wormDraw";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const has = (n: string) => existsSync(join(ROOT, "gamedata", n));
const file = (n: string) => new Uint8Array(readFileSync(join(ROOT, "gamedata", n)));
const sheet = (n: string) => loadSpriteFile(file(n));
const save = ["Stilgar.SAV", "SampleSave.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).find(existsSync);

console.log("What the Play tab shows (journeys, battles, the story's pictures):");
if (!save || !has("CONDIT.HSQ") || !has("ATTACK.HSQ")) console.warn("  ⊘ skip: no sample save or game files");
else {
  const cf = loadCondit(file("CONDIT.HSQ"));
  const game = () => new GameMemory(new DuneSave(new Uint8Array(readFileSync(save))).data);
  const world = () => new WorldMap(decodeMap(file("MAP.HSQ")), file("TABLAT.BIN"));
  const seen = (pic: Uint8ClampedArray) => {
    const s = new Set<number>();
    for (let i = 0; i < pic.length; i += 4) s.add((pic[i] << 16) | (pic[i + 1] << 8) | pic[i + 2]);
    return s.size;
  };

  // --- the videos
  ok("over dunes: MNT1 again and again", nextRideVideo(false, 0, 3) === 2 && nextRideVideo(false, 2, 7) === 2);
  ok("mountains ahead: up (MNT2), over them (MNT3), down (MNT4), dunes", nextRideVideo(false, 2, 9) === 3 && nextRideVideo(false, 3, 9) === 4 && nextRideVideo(false, 4, 9) === 4 && nextRideVideo(false, 4, 2) === 5 && nextRideVideo(false, 5, 2) === 2);
  ok("a worm keeps to the dunes (DFL2)", [0, 2, 4].every((c) => RIDE_VIDEOS[nextRideVideo(true, c, 12)] === "DFL2.HNM"));
  ok("arriving: a sietch, the palace, a fortress have their video, a village none", [0x05, 0x20, 0x29, 0x30].map(arrivalVideo).join() === "6,7,9,9" && arrivalVideo(0x23) === null);
  const videos = new Videos(async (n) => (has(n) ? file(n) : null));
  for (const n of Object.values(RIDE_VIDEOS)) {
    const f = await videos.get(n);
    ok(`${n} plays`, !!f && f.frameCount > 10 && !!VIDEO_TICKS[n] && videoFrameMs(n) > 20, f ? `${f.frameCount} frames, ${Math.round(videoFrameMs(n))} ms each` : "missing");
  }
  ok("a video that isn't there: null", (await videos.get("NOPE.HNM")) === null);
  const run = new VideoRun((await videos.get("MNT1.HNM"))!, "MNT1.HNM");
  let frames = 0;
  while (run.next()) frames++;
  ok("every frame once, then it's done", run.done && frames === run.file.frameCount && !run.next());
  const day = skyPalette(sheet("SKYDN.HSQ"), 9, "SKYDN.HSQ")!;
  const plain = run.rgba(null);
  const lit = run.rgba(day);
  ok("the hour's colours are laid over its own", lit.length === PIC_W * PIC_H * 4 && lit.some((v, i) => v !== plain[i]) && lit[2] > 100);

  // --- the worm
  const worm = new WormBack(file("VER.BIN"), sheet("VER.HSQ"));
  const fb = new Uint8Array(PIC_W * PIC_H);
  worm.draw(fb, 0);
  const top = fb.findIndex((v) => v > 0) / PIC_W;
  ok("the worm's back: 238 frames, at the bottom of the picture, in its own colours", worm.frames.length === 238 && top > 80 && fb.every((v) => v === 0 || v >= 0x4c), `from row ${Math.floor(top)}`);
  const other = new Uint8Array(PIC_W * PIC_H);
  worm.draw(other, 60);
  ok("…and it moves", other.some((v, i) => v !== fb[i]));

  // --- the battle
  ok("a place's shape against the sky by its kind", [0x05, 0x20, 0x24, 0x30, 0x28].map(battleSprite).map((n) => n.toString(16)).join() === "2f,30,30,30,33");
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000);
  const view = new BattleView(sheet("ATTACK.HSQ"), 0x28, rnd);
  const quiet = view.rgba();
  let shots = 0;
  let booms = 0;
  let moved = 0;
  let last = quiet;
  for (let i = 0; i < 900; i++) {
    const r = view.step();
    if (r.shot) shots++;
    if (r.boom) booms++;
    if (i % 30 === 0) {
      const now = view.rgba();
      if (now.some((v, k) => v !== last[k])) moved++;
      last = now;
    }
  }
  ok("shots and explosions over a while", shots > 40 && booms > 3 && moved > 20, `${shots} shots, ${booms} explosions`);
  ok("the picture is whole (no black holes in the sky)", [...Array(PIC_W).keys()].every((x) => quiet[(60 * PIC_W + x) * 4 + 1] > 0));

  // --- the story's pictures
  const final = sheet("FINAL.HSQ");
  const head = (n: string) => ({ file: sheet(n), portrait: parsePortrait(sheet(n))! });
  const mem = game();
  const paul = head("PAUL.HSQ");
  ok("Paul's face goes with the days", [0, 64, 640].map((t) => (mem.set16(2, t), mem.set8(0xf4, 0), paulFace(mem))).join() === "1,3,17" && (mem.set8(0xf4, 0x10), paulFace(mem)) === 18);
  ok("…and every one of them is in PAUL.HSQ", Array.from({ length: 18 }, (_, i) => talkAnimation(paul.portrait, i + 1)).every((a) => a.length > 0));
  const sunset = sunsetPic(final, head("CHAN.HSQ"), paul, 1);
  ok("the sunset with the two of them", seen(sunset) > 60 && seen(sunset) > seen(sunsetPic(final, null, null, 1)));
  const [hawk, end] = [theEndPic(final, false), theEndPic(final, true)];
  ok("THE END is written over the hawk", seen(hawk) > 10 && end.some((v, i) => v !== hawk[i]));
  ok("the cast: 16 cards, 13 names", CAST.length === 16 && CAST.filter((c) => c.who !== undefined || c.kind === "paul").length === 13);
  const command = loadTextTable(file("COMMAND1.HSQ"));
  const names = CAST.map((c, i) => (c.who !== undefined || c.kind === "paul" ? command.entries[castString(i) - 1]?.text ?? "" : null));
  ok("…each with its own name", names[1]!.startsWith("Paul") && names[2]!.includes("Leto") && names[13]!.includes("Kynes") && new Set(names.filter(Boolean)).size === 13, `${names[1]} … ${names[13]}`);
  ok("the mirror frames Paul", seen(mirrorPic(sheet("MIRROR.HSQ"), paul, 1)) > 30);
  const [a, b] = [blankPic([200, 0, 0]), blankPic([0, 200, 0])];
  const count = (p: Uint8ClampedArray, c: number) => p.reduce((n, v, i) => n + (i % 4 === c && v === 200 ? 1 : 0), 0);
  ok("the dissolve: half gone, all black, half there", count(dissolvePics(a, b, 0.25), 0) === (PIC_W * PIC_H) / 2 && count(dissolvePics(a, b, 0.5), 0) + count(dissolvePics(a, b, 0.5), 1) === 0 && count(dissolvePics(a, b, 0.75), 1) === (PIC_W * PIC_H) / 2);
  ok("Duncan holds up his tablet", (showAnimation(parsePortrait(sheet("IDAH.HSQ"))!) ?? []).length > 3);

  // --- the palace plan
  mem.set16(4, 0x2003);
  mem.set16(6, 0x180);
  ok("the plan is for inside the palace only", canSeePlan(mem) && (mem.set8(4, 1), !canSeePlan(mem)) && (mem.set16(4, 0x0503), !canSeePlan(mem)));
  const plan = (room: number) => {
    mem.set16(4, 0x2000 | room);
    mem.set16(6, 0x180);
    const px = new Map<number, number>();
    drawPalacePlan(sheet("PALPLAN.HSQ"), mem, (x, y, c) => px.set(y * 320 + x, c));
    return px;
  };
  for (const c of characters(mem)) (mem.set16(0xfd8 + 16 * c.index, 0), mem.set16(0xfd8 + 16 * c.index + 2, 0));
  const you = [...plan(3)].filter(([, c]) => c === 3 || c === 4).map(([k]) => [k % 320, Math.floor(k / 320)]);
  const cx = you.reduce((n, p) => n + p[0], 0) / you.length;
  const cy = you.reduce((n, p) => n + p[1], 0) / you.length;
  ok("you're the red dot in room 3 (at 182 + 85, 12 + 49)", Math.abs(cx - (182 + 85 + 14)) < 3 && Math.abs(cy - (12 + 49 + 7)) < 3, `${cx.toFixed(1)}, ${cy.toFixed(1)}`);
  const before = [...plan(3).values()].filter((c) => c >= 0xfd).length;
  mem.set16(0xfd8, 0x2004);
  mem.set16(0xfd8 + 2, 0x180);
  ok("somebody in room 4: a dot more", [...plan(3).values()].filter((c) => c >= 0xfd).length > before);

  // --- where to
  {
    const m = game();
    const w = world();
    w.mark(m);
    const l = locations(m).find((x) => x.kind < 0x20 && !(x.status & 0x80))!;
    m.set16(4, (l.kind << 8) | 1);
    m.set16(6, (l.n << 8) | 0x80);
    m.set8(8, l.kind);
    m.set8(9, l.n);
    m.set16(0x114e, l.ds);
    m.set16(0x1150, l.ds);
    m.set8(l.ds + 0x15, 4);
    m.set16(0x10, 0);
    const from = { lon: m.u16(l.ds + 2), lat: m.u16(l.ds + 4) };
    const f = takeOff(makeCtx(cf, m), w, { lon: (from.lon + 0x4000) & 0xffff, lat: from.lat });
    ok("a heading over the desert: DS:0x11CB, back to where you left kept", headingOnly(m) && m.u16(0x11c5) === l.ds && m.u8(0x11c8) === 1);
    const heading = m.u8(0x11c7);
    for (let i = 0; i < 30; i++) travelStep(makeCtx(cf, m), w, f);
    ok("…and you go straight on that way", m.u8(0x11c7) === heading && !overDestination(m, w) && mapPosition(m).lon !== from.lon);
    ok("the flying menu's TOWARDS NEAREST PLACE", nearestKnown(m, mapPosition(m).lon, mapPosition(m).lat) > 0);
    setCourse(m, l);
    ok("back to the start: steered again", !headingOnly(m) && m.u16(0x11c5) === l.ds && m.u8(0x11c8) === 0);
    const h = [m.u8(0x11c7), m.u16(0x11cc)].join();
    const height = heightAhead(m, w);
    ok("looking ahead leaves the course alone", [m.u8(0x11c7), m.u16(0x11cc)].join() === h && height >= 0 && height < 16);

    // what a companion says on the way (entry 132)
    const phrases = loadTextTable(file("PHRASE12.HSQ"));
    const words = (x: ReturnType<typeof tripLine>) => (x?.line ? phrases.entries[phraseIndex(x.line)]?.text ?? "" : "");
    m.set16(0x1152, 0xffff);
    ok("alone nobody says it (the panel does)", tripLine(makeCtx(cf, m), 4) === null && m.u8(0x23) === 0);
    m.set16(0x1152, 0x0508);
    m.set16(0, m.u16(0) & ~0x80);
    const warn = tripLine(makeCtx(cf, m), 4);
    m.set16(0, m.u16(0) | 0x80);
    const warn2 = tripLine(makeCtx(cf, m), 4);
    ok("with two along, one or the other by the running count", warn?.voice === 5 && warn2?.voice === 8 && /Harkonnen zone/.test(words(warn)));
    m.set8(0xe1, 1);
    const right = words(tripLine(makeCtx(cf, m), 3));
    m.set8(0xe1, 0);
    const left = words(tripLine(makeCtx(cf, m), 3));
    ok("a place ahead: on the right, on the left", /right/.test(right) && /left/.test(left));

    // the small map and the window
    setRoute(m, locations(m).find((x) => x.ds !== l.ds && !(x.status & 0x80))!.ds);
    const art = { onmap: new SheetArt(sheet("ONMAP.HSQ")), icones: new SheetArt(sheet("ICONES.HSQ")) };
    const palette: Map<number, RGB> = globePalette({ onmap: art.onmap.file.palette });
    const tab = new GameTablat(file("TABLAT.BIN"));
    const pic = blankPic();
    drawSmallMap(pic, { mem: m, map: w, tab, art, palette, flight: f });
    let out = 0;
    let within = 0;
    for (let y = 0; y < PIC_H; y++)
      for (let x = 0; x < PIC_W; x++) {
        const on = pic[(y * PIC_W + x) * 4] || pic[(y * PIC_W + x) * 4 + 1];
        if (!on) continue;
        if (x >= SMALL_MAP.x0 && x < SMALL_MAP.x1 && y >= SMALL_MAP.y0 && y < SMALL_MAP.y1) within++;
        else out++;
      }
    ok("the small map keeps to its corner", !out && within > 4000, `${within} pixels`);
    const win = blankPic();
    const low = blankPic();
    const o = { mem: m, map: w, tab, art, palette, place: l.ds };
    drawPlaceWindow(win, new SheetArt(sheet("PALPLAN.HSQ")), o);
    drawPlaceWindow(low, new SheetArt(sheet("PALPLAN.HSQ")), { ...o, down: 40 });
    const rowOf = (p: Uint8ClampedArray) => Math.floor(p.findIndex((v, i) => i % 4 < 3 && v > 0) / 4 / PIC_W);
    ok("the window of a place someone talks about, lower under their words", rowOf(win) === 23 && rowOf(low) === 63);
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
