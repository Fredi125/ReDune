/**
 * The late game rebuilt: the scripted scenes (engine/scenes.ts), riding a
 * worm and the Harkonnen zone (travel.ts), battles where you are
 * (battle.ts), the epidemic (epidemic.ts), the march on the Harkonnens'
 * palace and the end.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { DuneSave } from "../src/codecs/save";
import { loadTextTable } from "../src/codecs/text";
import { decodeMap } from "../src/codecs/map";
import { convergeOnPalace, phrasePicture, readyForPalace, thufirCounts } from "../src/engine/actions";
import { battleCheck, battleState, inBattle, massiveAttack } from "../src/engine/battle";
import { clearEnd, gameEnd } from "../src/engine/ending";
import { chaniCaresHour, epidemicStarts } from "../src/engine/epidemic";
import { departure, finaleBegins } from "../src/engine/events";
import { bindWorld, fightAllDay, passHours } from "../src/engine/hourly";
import { DIALOGUE_ENTRIES, entryPtr, lineAt } from "../src/engine/lines";
import { GameMemory } from "../src/engine/memory";
import { musicFor } from "../src/engine/music";
import { compass, walkMenu } from "../src/engine/panel";
import { setSeed } from "../src/engine/random";
import { renderScene, SceneFiles } from "../src/engine/scene";
import { clearScene, FINALE, pendingScene, SceneRun, SCENES } from "../src/engine/scenes";
import { setGamePhase } from "../src/engine/story";
import { makeCtx, phraseIndex } from "../src/engine/talk";
import { canCallWorm, fly, peopleMove, rideWorm, takeOff, WorldMap, zoneCheck, ZONE_STEPS } from "../src/engine/travel";
import { HARKONNEN_PALACE, newLog, take } from "../src/engine/troopWork";
import { beginWalk, location, locations, place } from "../src/engine/world";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const file = (n: string) => new Uint8Array(readFileSync(join(ROOT, "gamedata", n)));
const save = ["Stilgar.SAV", "SampleSave.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).find(existsSync);

console.log("The late game (scenes, worms, battles, the end):");
if (!save || !existsSync(join(ROOT, "gamedata", "CONDIT.HSQ"))) console.warn("  ⊘ skip: no sample save or game files");
else {
  const cf = loadCondit(file("CONDIT.HSQ"));
  const phrases = { 1: loadTextTable(file("PHRASE11.HSQ")), 2: loadTextTable(file("PHRASE12.HSQ")) } as const;
  const bytes = new Uint8Array(readFileSync(save));
  const map = () => new WorldMap(decodeMap(file("MAP.HSQ")), file("TABLAT.BIN"));
  /** a game with nothing said yet for scenes */
  const game = (stage: number) => {
    const mem = new GameMemory(new DuneSave(bytes).data);
    mem.set8(0x2a, stage);
    for (let e = 7; e < DIALOGUE_ENTRIES; e += 8) for (let si = entryPtr(mem, e); mem.has(si, 4) && mem.u16(si) !== 0xffff; si += 4) mem.set8(si, mem.u8(si) & 0x7f);
    return mem;
  };
  const text = (l: ReturnType<typeof lineAt>) => phrases[l.part].entries[phraseIndex(l)]?.text ?? "";

  // --- scenes
  {
    const stages: Record<number, number> = { 0x12f8: 8, 0x1321: 0x0c, 0x134f: 0x15, 0x1370: 0x2c, 0x1313: 0x48, 0x12fb: 0x58, 0x12db: 0x64, 0x128f: 0xc8 };
    const silent: string[] = [];
    let lines = 0;
    let home = true;
    for (const [key, stage] of Object.entries(stages)) {
      const script = +key;
      const mem = game(stage);
      if (script === 0x12db) mem.set8(0xc2, 2);
      const was = mem.u8(4);
      const run = new SceneRun(makeCtx(cf, mem), script);
      const shots: string[] = [];
      for (let guard = 0; guard < 60 && !run.done; guard++) {
        const s = run.next();
        if (run.done) break;
        if (s.line) {
          lines++;
          shots.push(text(s.line).slice(0, 30));
        } else if (s.who !== null && s.picture === "room" && !s.dissolve && SCENES[script].ops[run.progress.at - 1].op === "say") silent.push(`${run.name}: ${s.who}`);
      }
      if (mem.u8(4) !== was && script !== FINALE) home = false;
    }
    ok("every speaker of every scene has a line at its chapter", silent.length === 0, silent.join(" | ") || `${lines} lines`);
    ok("a scene ends in the room it began in", home);
  }
  {
    const mem = game(8);
    clearScene(mem);
    setGamePhase(makeCtx(cf, mem), 0x0c);
    ok("chapter 0x0C starts the scene in the communication room", pendingScene(mem) === 0x1321);
    ok("its music is the scenes' own", musicFor(mem, { scene: true }).file === "WATER.HSQ" && musicFor(game(0x48), { scene: true }).file === "MORNING.HSQ");
  }
  {
    // Chani: the night comes, two pictures, and the lines in order
    const mem = game(0x48);
    mem.set16(2, (mem.u16(2) & ~15) | 6);
    const run = new SceneRun(makeCtx(cf, mem), 0x1313);
    const seen: string[] = [];
    while (!run.done) {
      const s = run.next();
      if (!run.done) seen.push(s.line ? text(s.line).slice(0, 12) : s.picture);
    }
    ok("the night with Chani", seen.join("|") === "It's so good|night|kiss|Paul, this i|kiss|night|With Chani's|I've never b", seen.join("|"));
    ok("the hours pass to 13", (mem.u16(2) & 15) === 13 && run.hours === 7);
  }

  // --- drawing the casts
  {
    const files = new SceneFiles(async (n) => (existsSync(join(ROOT, "gamedata", n)) ? file(n) : null));
    const mem = game(0x15);
    mem.set16(4, 0x2005);
    mem.set16(6, 0x180);
    const s = await renderScene(mem, files, [0, 1, 3, 8]);
    ok("the balcony's cast stands in the balcony's slots", s!.shown.length === 4 && s!.unplaced.length >= 0, s!.shown.join(","));
    const fin = game(0xc8);
    fin.set16(4, 0x3002);
    fin.set16(6, 0x280);
    const f = await renderScene(fin, files, SCENES[FINALE].ops[0].op === "room" ? SCENES[FINALE].ops[0].cast : []);
    ok("the Emperor's hall: everybody's there", f!.shown.length === 16, `${f!.salFile} ${f!.salSection}: ${f!.shown.join(",")}`);
  }

  // --- worms
  {
    const mem = game(0x4e);
    mem.set16(4, 0x1234);
    mem.set16(6, 0x05);
    mem.set8(0x11c9, 0);
    ok("no worm before chapter 0x4F", !canCallWorm(mem).ok);
    mem.set8(0x2a, 0x4f);
    ok("a worm comes out in the desert", canCallWorm(mem).ok);
    const w = map();
    w.mark(mem);
    const dest = locations(mem).find((l) => l.kind < 0x20 && !(l.status & 0x80) && l.n > 3)!;
    mem.set16(0x10, 0); // nobody along to spot other places
    const orni = mem.u8(dest.ds + 0x15);
    const f = rideWorm(makeCtx(cf, mem), w, dest);
    ok("riding: DS:0x11C9 = 8 | 2, the first ride is chapter 0x50", mem.u8(0x11c9) === 10 && mem.u8(0x2a) === 0x50);
    ok("the ride's music and menu", musicFor(mem).situation === 7 && walkMenu(mem, { freeOrnithopters: 0 })[0].cmd === "skip");
    const there = fly(makeCtx(cf, mem), w, f, 2000);
    ok("the worm takes you there, no ornithopter is left behind", there && mem.u16(0x114e) === dest.ds && mem.u8(dest.ds + 0x15) === orni && mem.u8(0x11c9) === 0, `${f.steps} steps, ${there}, at ${place(mem).location} for ${dest.n} ${dest.name}, ${orni} → ${mem.u8(dest.ds + 0x15)}: ${f.notes.map((n) => n.text).join("; ")}`);
  }

  // --- the Harkonnen zone
  const fortress = (mem: GameMemory) => locations(mem).find((l) => l.kind >= 0x28 && l.kind < 0x30 && !(mem.u8(l.ds + 0x0a) & 8))!;
  {
    const w = map();
    for (let i = 0; i < w.cells.length; i++) w.cells[i] = (w.cells[i] & 0xcf) | 0x30;
    const go = (kindAt: (m: GameMemory) => number, worm = false) => {
      const mem = game(0x50);
      mem.set16(4, 0x2001);
      mem.set16(6, 0x180);
      mem.set16(0x114e, 0x100);
      mem.set16(0x1150, 0x100);
      mem.set8(0x115, 2);
      const l = location(mem, (kindAt(mem) - 0xe4) / 28)!;
      const f = worm ? rideWorm(makeCtx(cf, mem), w, l) : takeOff(makeCtx(cf, mem), w, l);
      return { mem, f };
    };
    const a = go((m) => fortress(m).ds);
    ok("over the Harkonnens, on the way to a fortress: a warning", a.f.zone === "warn" && !gameEnd(a.mem));
    let n = 1;
    while (zoneCheck(a.mem, w, a.f) !== "shot" && n < 40) n++;
    ok("…and shot down at the eighth step", n + 1 === ZONE_STEPS && gameEnd(a.mem) === 2, `${n + 1}`);
    const b = go((m) => locations(m).find((l) => l.kind < 0x20 && l.n > 3)!.ds);
    ok("on the way to a sietch they let you pass", b.f.zone === "" && !gameEnd(b.mem));
    const c = go((m) => fortress(m).ds, true);
    ok("on a worm nobody sees you", !c.f.zone && !gameEnd(c.mem));
  }

  // --- battles
  /** you ride to a fortress; `men` of your troops attack it, `them` Harkonnens hold it */
  const battle = (men: number, them: number, skill = 60) => {
    const mem = game(0x50);
    const w = map();
    bindWorld(mem, w);
    const l = fortress(mem);
    const di = l.ds;
    const yours = [0x8aa + 27 * 60, 0x8aa + 27 * 61];
    const hers = [0x8aa + 27 * 62];
    mem.set8(di + 9, 61);
    [...yours, ...hers].forEach((t, i, all) => {
      const id = 61 + i;
      mem.set8(t, id);
      mem.set8(t + 1, i + 1 < all.length ? id + 1 : 0);
      mem.set16(t + 4, di);
      for (let k = 0x0c; k < 0x1b; k++) mem.set8(t + k, 0);
      const ours = i < yours.length;
      mem.set8(t + 3, ours ? 6 : 0x0c);
      mem.set8(t + 0x10, ours ? 0 : 0x80);
      mem.set8(t + 0x15, 90);
      mem.set8(t + 0x17, ours ? skill : 30);
      mem.set8(t + 0x1a, ours ? men : them);
    });
    return { mem, w, di, l };
  };
  {
    const { mem, di, l } = battle(200, 100);
    ok("your troops attack it: you're in the battle", battleState(mem, di) === "battle" && inBattle(mem) && mem.u8(0xfd) !== 0);
    mem.set16(4, ((l.kind << 8) | 1) & 0xffff);
    mem.set16(6, (l.n << 8) | 0x80);
    mem.set16(0x114e, di);
    ok("nobody walks away from it", beginWalk(mem, "up") === null && !compass(mem).arrows.some(Boolean));
    ok("its menu", walkMenu(mem, { freeOrnithopters: 2 }).slice(0, 5).map((e) => e.cmd).join() === "map,attack,fight,worm,mixer");
    const none = battle(0, 100);
    for (const t of [60, 61]) none.mem.set8(0x8aa + 27 * t + 3, 4);
    ok("nobody of yours attacking: they shoot you", battleState(none.mem, none.di) === "shot");
    const empty = battle(0, 0);
    for (const t of [60, 61, 62]) empty.mem.set8(0x8aa + 27 * t + 3, 0x20);
    empty.mem.set8(empty.di + 9, 0);
    ok("an empty fortress lets you in", battleState(empty.mem, empty.di) === "peace");
  }
  {
    let won = 0;
    let lost = 0;
    let on = 0;
    for (let seed = 1; seed <= 40; seed++) {
      setSeed(seed * 977);
      const { mem, w, di, l } = battle(seed % 2 ? 230 : 40, seed % 2 ? 60 : 250, seed % 2 ? 90 : 10);
      mem.set16(4, (l.kind << 8) | 1);
      mem.set16(6, (l.n << 8) | 0x80);
      mem.set16(0x114e, di);
      battleState(mem, di);
      const r = massiveAttack(makeCtx(cf, mem), w)!;
      if (r.result === "won") {
        won++;
        if (inBattle(mem) || !(mem.u8(di + 0x0a) & 8) || gameEnd(mem)) on = -99;
      } else if (r.result === "lost") {
        lost++;
        if (gameEnd(mem) !== 6) on = -99;
      } else on++;
    }
    ok("massive attacks: strong troops win, weak ones get you captured", won > 10 && lost > 5 && on >= 0, `${won} won, ${lost} lost, ${on} undecided`);
  }
  {
    setSeed(4711);
    const { mem, w, di, l } = battle(230, 60, 90);
    mem.set16(4, (l.kind << 8) | 1);
    mem.set16(6, (l.n << 8) | 0x80);
    mem.set16(0x114e, di);
    battleState(mem, di);
    const r = fightAllDay(makeCtx(cf, mem), w);
    ok("fighting a whole day ends with the battle", r.hours >= 1 && r.hours <= 16 && battleCheck(mem) !== "battle" ? !inBattle(mem) : r.hours === 16, `${r.hours} hours, ${gameEnd(mem) ? "captured" : inBattle(mem) ? "still on" : "won"}`);
    take(makeCtx(cf, mem), w, di, newLog());
  }

  // --- the epidemic and Chani
  {
    const mem = game(0x5c);
    bindWorld(mem, map());
    mem.set16(0x114e, 0x100);
    mem.set16(0x1156, 0);
    const log = newLog();
    const began = epidemicStarts(makeCtx(cf, mem), log);
    const di = mem.u16(0x11db);
    ok("the epidemic breaks out where most of your troops are", began && mem.u8(0xf8) === 1 && di >= 0x100, log.events[0]?.text);
    mem.set8(0x2a, 0x5d);
    mem.set16(0x12, 0);
    mem.set8(0xf9, 0);
    mem.set16(0x1048, (mem.u8(di + 8) << 8) | 1);
    mem.set16(0x104a, ((((di - 0xe4) / 28) & 0xff) << 8) | 0x80);
    let hours = 0;
    while (mem.u8(0x2a) === 0x5d && hours < 100) {
      hours++;
      chaniCaresHour(makeCtx(cf, mem), log);
    }
    ok("Chani cures it in 32 hours; then the Harkonnens have her", hours === 32 && mem.u8(0x2a) === 0x60 && mem.u16(0x1048) === 0x3002 && mem.u8(0xf8) === 0, `${hours} hours`);
    setGamePhase(makeCtx(cf, mem), 0x64);
    const at = location(mem, mem.u16(0x104a) >> 8)!;
    ok("the last chapter: she's held in a Harkonnen fortress", mem.u8(0x1048) === 3 && at.kind >= 0x28 && !(mem.u8(at.ds + 0x0a) & 8), at.name);
  }

  // --- people on the move
  {
    const mem = game(0x30);
    mem.set8(9, 5);
    mem.set16(0xfd8 + 0x30, 0x2006); // Duncan
    mem.set16(0xfd8 + 0x32, 0x180);
    mem.set8(0xfd8 + 0x3f, 0);
    mem.set16(0xfd8 + 0x10, 0x2001); // Jessica at the palace's door
    mem.set16(0xfd8 + 0x12, 0x180);
    mem.set8(0xfd8 + 0x1f, 0);
    const h = location(mem, 7)!;
    mem.set16(0xfd8 + 0x50, mem.u16(h.ds + 2)); // Stilgar out in the desert
    mem.set16(0xfd8 + 0x52, mem.u16(h.ds + 4));
    mem.set8(0xfd8 + 0x5f, 0);
    mem.set8(h.ds + 0x0a, mem.u8(h.ds + 0x0a) & 0x7f);
    peopleMove(mem);
    ok("meanwhile Duncan is back in his room, Jessica in hers, Stilgar at the nearest place", mem.u8(0xfd8 + 0x30) === 4 && mem.u8(0xfd8 + 0x10) === 9 && mem.u16(0xfd8 + 0x52) === 0x780);
    departure(cf, mem);
    ok("leaving leaves DS:0x23 clear", mem.u8(0x23) === 0);
  }

  // --- the march on the palace, the end
  {
    const mem = game(0x68);
    const w = map();
    bindWorld(mem, w);
    mem.set8(0xc2, 4);
    const di = 0x138;
    mem.set8(di + 9, 50);
    mem.set8(0x154 + 9, 0);
    mem.set8(0x170 + 9, 0);
    for (let i = 0; i < 6; i++) {
      const t = 0x8aa + 27 * (49 + i);
      for (let k = 2; k < 0x1b; k++) mem.set8(t + k, 0);
      mem.set8(t, 50 + i);
      mem.set8(t + 1, i < 5 ? 51 + i : 0);
      mem.set8(t + 3, 4);
      mem.set16(t + 4, di);
      mem.set16(t + 6, mem.u16(di + 2));
      mem.set16(t + 8, mem.u16(di + 4));
      mem.set8(t + 0x19, 4);
      mem.set8(t + 0x1a, 160);
    }
    thufirCounts(mem);
    ok("960 men with atomics aren't enough for Thufir", mem.u8(0xc2) === 4 && readyForPalace(mem).length === 6);
    mem.set8(0x8aa + 27 * 49 + 0x1a, 220);
    thufirCounts(mem);
    ok("1020 are: the attack can begin", mem.u8(0xc2) === 5);
    convergeOnPalace(makeCtx(cf, mem));
    ok("Stilgar's word: they march", mem.u8(0xc2) === 6 && [0, 1, 2, 3, 4, 5].every((i) => mem.u16(0x8aa + 27 * (49 + i) + 4) === HARKONNEN_PALACE));
    let hours = 0;
    while (mem.u8(0xc2) < 7 && hours < 200) {
      passHours(makeCtx(cf, mem), 1, w);
      hours++;
    }
    ok("the Harkonnens' palace falls, every cell of theirs is yours", mem.u8(0xc2) >= 7 && !w.cells.some((c, i) => i < 0xc5f9 && (c & 0x30) === 0x30), `after ${hours} hours`);
    clearEnd(mem);
    ok("nobody shoots any more", battleState(mem, HARKONNEN_PALACE) === "peace");
    mem.set16(4, 0x3002);
    mem.set16(6, 0x280);
    ok("into the great hall: the finale", finaleBegins(mem) && mem.u8(0x2a) === 0xc8 && pendingScene(mem) === FINALE);
  }
  ok("Duncan's screen shows the spice you hold", phrasePicture({ phrase: 232 })?.str === 0x30 && phrasePicture({ phrase: 1 }) === null);
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
