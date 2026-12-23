/**
 * Problem reports from the Game tab: the game's last frames (frameTrail.ts),
 * its memory as a save (liveSave.ts), the log, the file (problemReport.ts)
 * and the tool that opens one (tools/report.ts).
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateSync } from "node:zlib";

import { savDecode } from "../src/codecs/compression";
import { DuneSave } from "../src/codecs/save";
import { CS_SAVED, CS_SAVED_SIZE, DIALOGUE_DS, DIALOGUE_SIZE, DS_SAVED, GameMemory, MAP_BITS_SIZE } from "../src/engine/memory";
import { MAP_EQUATOR, MAP_POINTER_DS } from "../src/engine/spareSlot";
import { crc32, type GameFile, readZip, writeZip, writeZipPacked } from "../src/game/files";
import { FrameTrail, playTrail, readTrail, trailFrame, writeTrail } from "../src/game/frameTrail";
import { GameLog } from "../src/game/gameLog";
import { loadHdRooms } from "../src/game/hdRooms";
import { CS_TO_DS, type MemReader, readLiveSave } from "../src/game/liveSave";
import { zonesFromBits } from "../src/game/mapViews";
import { describeSaves, isProfileSetting, newestSaves, openReport, ourStorage, packReport, type ProblemReport, REPORT_FORMAT, REPORT_VERSION, reportName, reportText } from "../src/game/problemReport";
import { pick, png, replay, sheet } from "../tools/report";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GD = join(ROOT, "gamedata");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const same = (a: Uint8Array | null | undefined, b: Uint8Array) => !!a && a.length === b.length && a.every((v, i) => v === b[i]);
const read = (f: string) => new Uint8Array(readFileSync(f));
const W = 320;
const H = 200;

console.log("The game's last frames:");
{
  // a made-up game: a picture that changes in places, now and then altogether
  let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const frame = (from: Uint8Array | null, rows: number): Uint8Array => {
    const f = from ? from.slice() : new Uint8Array(W * H * 4).fill(255);
    for (let k = 0; k < rows; k++) {
      const y = rows === H ? k : Math.floor(rnd() * H);
      const x = Math.floor(rnd() * 300);
      for (let i = x; i < x + 20; i++) for (let c = 0; c < 3; c++) f[(y * W + i) * 4 + c] = Math.floor(rnd() * 256);
    }
    return f;
  };
  const rgb = (f: Uint8Array) => Uint8Array.from({ length: W * H * 3 }, (_, i) => f[Math.floor(i / 3) * 4 + (i % 3)]);
  const all: { f: Uint8Array; t: number }[] = [];
  const t = new FrameTrail(W, H, 5000, 3 << 20);
  let f: Uint8Array | null = null;
  for (let n = 0; n < 120; n++) {
    f = frame(f, n % 10 === 0 ? H : 12);
    all.push({ f: rgb(f), t: n * 40 });
    t.add(f, 4, W, H, n * 40, n % 3 ? "room/PALACE/0x61" : "");
  }
  const c = t.copy();
  const kept = all.slice(-c.shots.length);
  let good = c.shots.length > 20 && c.shots.length < 120;
  playTrail(c, (px, s, n) => {
    if (s.t !== kept[n].t || !same(px, kept[n].f)) good = false;
  });
  ok("each frame comes back as it was, also once the oldest ones are gone", good, `${c.shots.length} of 120 kept`);
  ok("the first one brings every row, the others only what changed", c.shots[0].rows.length === H && c.shots.slice(1).every((s) => s.rows.length <= 12 || s.rows.length > 190));
  const bytes = c.data.reduce((a, d) => a + d.length, 0);
  ok("no more than it may keep, no further back than it should", bytes <= (3 << 20) + W * H * 3 && c.shots[c.shots.length - 1].t - c.shots[0].t <= 5000, `${(bytes / 1048576).toFixed(1)} MB`);
  const back = readTrail(writeTrail(c));
  ok("written and read back: the same frames, times and pictures shown", JSON.stringify(back.shots) === JSON.stringify(c.shots) && back.data.every((d, i) => same(d, c.data[i])));
  const n = c.shots.length - 5;
  ok("one frame by itself", same(trailFrame(c, n), kept[n].f) && trailFrame(c, c.shots.length) === null && trailFrame(c, -1) === null);
  const before = t.length;
  t.add(f, 4, W, H, 5000, "");
  t.add(f, 4, W, H, 5010, "");
  ok("the same frame again counts only when we showed something else for it", t.length === before + 1 || t.copy().shots.at(-1)!.shown === "", `${before} → ${t.length}`);
  const small = t.length;
  t.add(new Uint8Array(640 * 400 * 3), 3, 640, 400, 5020, "");
  t.add(null, 4, W, H, 5030, "");
  ok("frames of another size aren't the game's", t.length === small);
  const three = new FrameTrail();
  three.add(rgb(f!), 3, W, H, 1, "x");
  ok("RGB frames as well as RGBA", same(trailFrame(three.copy(), 0), rgb(f!)));
  let cut = false;
  try {
    readTrail(writeTrail(c).slice(0, -10));
  } catch {
    cut = true;
  }
  ok("a file that's cut off is told", cut);
  // it keeps up with the game
  const fast = new FrameTrail();
  const [a, b] = [frame(null, H), frame(null, H)];
  const t0 = performance.now();
  for (let k = 0; k < 200; k++) fast.add(k & 1 ? a : b, 4, W, H, k * 14, "");
  const took = (performance.now() - t0) / 200;
  ok("a whole new picture takes it no more than a few milliseconds", took < 6, `${took.toFixed(2)} ms`);
  t.clear();
  ok("cleared", t.length === 0 && t.copy().shots.length === 0);
}

console.log("\nThe game's memory as a save (create_save_in_memory @0xB427):");
{
  const saves = readdirSync(ROOT).filter((f) => /\.SAV$/i.test(f));
  /** DOS memory with the game in it as it would be after loading that save */
  const running = (d: Uint8Array, o: { code?: boolean; map?: boolean } = {}): MemReader & { mem: Uint8Array } => {
    const ds = 0x1138 + 0x200;
    const mapSeg = 0x4000;
    const mem = new Uint8Array(0xa0000);
    const base = ds * 16;
    const at = { cs: 6 + MAP_BITS_SIZE, talk: 6 + MAP_BITS_SIZE + CS_SAVED_SIZE, ds: 6 + MAP_BITS_SIZE + CS_SAVED_SIZE + DIALOGUE_SIZE };
    mem.set(d.subarray(at.ds, at.ds + DS_SAVED), base);
    mem.set(d.subarray(at.talk, at.talk + DIALOGUE_SIZE), base + DIALOGUE_DS);
    const cs = base - CS_TO_DS * 16;
    if (o.code !== false) mem.set([0xb9, 0x78, 0x05, 0xe8], cs + 0xb427);
    mem.set(d.subarray(at.cs, at.cs + CS_SAVED_SIZE), cs + CS_SAVED);
    const cells = zonesFromBits(d.subarray(6, 6 + MAP_BITS_SIZE), MAP_BITS_SIZE * 4);
    // (heights and places in the other bits, as in the real map)
    for (let i = 0; i < cells.length; i++) mem[mapSeg * 16 + i] = (cells[i] & 0x30) | ((i * 7) & 0x0f) | (i % 90 ? 0 : 0x40);
    if (o.map !== false) mem.set([MAP_EQUATOR & 0xff, MAP_EQUATOR >> 8, mapSeg & 0xff, mapSeg >> 8], base + MAP_POINTER_DS);
    return { ds, mem, read: async (ranges) => ranges.map(([off, n]) => mem.slice(base + off, base + off + n)) };
  };
  if (!saves.length) console.warn("  ⊘ skip: no sample save");
  else {
    const bad: string[] = [];
    for (const f of saves) {
      const file = read(join(ROOT, f));
      const s = new DuneSave(file);
      const got = await readLiveSave(running(s.data));
      if (!got || got.map !== "memory" || got.book !== "memory" || !same(got.save, s.serialize())) bad.push(f);
    }
    ok("byte for byte the save the game would write, map and book included", !bad.length, bad.join() || saves.join(", "));
    const one = new DuneSave(read(join(ROOT, saves[0])));
    const other = saves.length > 1 ? read(join(ROOT, saves[1])) : null;
    const lone = await readLiveSave(running(one.data, { code: false, map: false }));
    const zero = lone && savDecode(lone.save);
    ok("without the map and the code where they should be: told, and the rest is there", !!lone && lone.map === "none" && lone.book === "none" && new GameMemory(zero!).u16(2) === new GameMemory(one.data).u16(2));
    if (other) {
      const helped = await readLiveSave(running(one.data, { code: false, map: false }), other);
      const d = savDecode(helped!.save);
      const o = savDecode(other);
      ok("…with a save at hand they come from there, the game's state from memory", helped!.map === "save" && helped!.book === "save" && same(d.subarray(6, 6 + MAP_BITS_SIZE + CS_SAVED_SIZE), o.subarray(6, 6 + MAP_BITS_SIZE + CS_SAVED_SIZE)) && new GameMemory(d).u16(2) === new GameMemory(one.data).u16(2));
    }
    ok("a file that's no save does no harm", (await readLiveSave(running(one.data), new Uint8Array(30)))?.map === "memory");
    ok("the game gone: nothing", (await readLiveSave({ ds: null, read: async () => null })) === null);
  }
}

console.log("\nThe log:");
{
  const log = new GameLog();
  log.state("where", "Arrakeen, room 4", 1000);
  log.state("where", "Arrakeen, room 4", 2000);
  log.state("where", "Arrakeen, room 5", 3000);
  log.note("chose DIG", false, 4000);
  log.note("chose DIG", false, 5000);
  log.note("x".repeat(5000), true, 6000);
  const l = log.lines();
  ok("a state once, the same line in a row counted, long ones cut", l.length === 4 && l[2].times === 2 && l[2].until === 5000 && l[3].what.length < 700 && l[3].bad === true);
  for (let i = 0; i < 900; i++) log.note(`line ${i}`);
  ok("only the last few hundred", log.lines().length === 500 && log.lines().at(-1)!.what === "line 899");
}

console.log("\nThe file:");
{
  const enc = new TextEncoder();
  const trail = new FrameTrail();
  const px = new Uint8Array(W * H * 3);
  for (let n = 0; n < 6; n++) {
    px.fill(20 + n * 10, n * W * 3 * 10);
    trail.add(px, 3, W, H, 100 + n * 50, n < 3 ? "room/PALACE/0x61" : "");
  }
  const save = (path: string, modified?: number): GameFile => ({ path, blob: new Blob([Uint8Array.of(0x23, 0x01, 0xf7)]), modified });
  const files = [save("DUNE37S1.SAV", 5000), save("DUNE37S2.SAV", 9000), save("DUNE37S3.SAV"), save("DUNE37S4.SAV", 7000), save("DUNE37S5.SAV", 6000), save("DUNE.DAT", 99999), save("SAVES/OLD.SAV", 99999)];
  const newest = newestSaves(files);
  ok("the four newest saves, no other files", newest.map((f) => f.path).join() === "DUNE37S2.SAV,DUNE37S4.SAV,DUNE37S5.SAV,DUNE37S1.SAV");
  const profile: GameFile[] = [
    { path: "HD/ROOM/PALACE/0X61.PNG", blob: new Blob([new Uint8Array(500)]) },
    { path: "HD/ROOM/PALACE/0X26.JSON", blob: new Blob(['{"a":1}']) },
    { path: "WORLD/EVENTS.JSON", blob: new Blob(['{"on":true}']) },
    { path: "WORLD/BIG.JSON", blob: new Blob([new Uint8Array(200_000)]) },
    { path: "PHRASE11.HSQ", blob: new Blob([new Uint8Array(10)]) },
  ];
  const at = new Date(2026, 11, 23, 14, 5, 9);
  const report: ProblemReport = {
    format: REPORT_FORMAT, version: REPORT_VERSION, at: at.toISOString(), local: "2026-12-23 14:05:09", clock: 370,
    text: "I left the cistern.\nThe “old” picture showed: 🐛", moment: { frame: 3, before: 120 },
    build: { commit: "a099e40", branch: "dev", date: "2026-12-22T23:25:19Z", changed: 2 },
    browser: { agent: "test" }, game: { state: "running" }, settings: { hd: true }, profile: { name: "Remaster", files: profile.map((f) => ({ path: f.path, size: f.blob.size })) },
    hd: { on: true, shown: "room/PALACE/0x61", rooms: [{ id: "room/PALACE/0x61", key: "room/PALACE/0x61", path: "HD/ROOM/PALACE/0X61.PNG" }] },
    live: { link: "data segment 0x1138", where: "Celimyn-Tuek, the cistern", page: { station: "the cistern", lines: ["Black water.", "It drips."], choices: ["PUMP IT", "FLOOD IT (not now: again in 2 days)"] } }, now: { map: "memory", book: "save" },
    saves: await describeSaves(newest), storage: {}, log: [{ at: at.getTime() - 4000, what: "where: the hangar" }, { at: at.getTime() - 200_000, what: "error: boom", bad: true, times: 3, until: at.getTime() - 180_000 }], missing: ["SCREEN.PNG: no"],
  };
  const text = reportText(report);
  ok("to read: the words, when it went wrong, which ReDune, where, the log with how long before", /The “old” picture showed: 🐛/.test(text) && /0\.1 s before \(frame 3/.test(text) && /ReDune a099e40 \(dev\).*2 files changed/.test(text) && /where: Celimyn-Tuek, the cistern/.test(text) && /the map as it was, the book from the newest save/.test(text) && /open: the old station, the cistern\n    “It drips.”\n    - PUMP IT\n    - FLOOD IT \(not now/.test(text) && /4 s before: where: the hangar/.test(text) && /3 min before \(3×\): !! error: boom/.test(text) && !/undefined|NaN|\[object/.test(text));
  ok("its name says when", reportName(report) === "redune-report-2026-12-23-140509.zip", reportName(report));
  const live = { save: Uint8Array.of(1, 2, 3), ds: new Uint8Array(0x10000), map: "memory" as const, book: "save" as const };
  const zip = await packReport(report, { screen: Uint8Array.of(9, 9), game: null, trail: trail.copy(), live, saves: newest, profile });
  const back = await openReport(zip);
  const names = [...back.files.keys()].sort().join();
  ok(
    "what's in it: no pictures of the profile, no game files, nothing big",
    names === "FRAMES.BIN,MEMORY.BIN,NOW.SAV,PROFILE/HD/ROOM/PALACE/0X26.JSON,PROFILE/WORLD/EVENTS.JSON,REPORT.JSON,REPORT.TXT,SAVES/DUNE37S1.SAV,SAVES/DUNE37S2.SAV,SAVES/DUNE37S4.SAV,SAVES/DUNE37S5.SAV,SCREEN.PNG",
    names,
  );
  ok("opened: the same report, the same frames", JSON.stringify(back.report) === JSON.stringify(report) && same(trailFrame(readTrail(back.files.get("FRAMES.BIN")!), 5), px) && back.files.get("MEMORY.BIN")!.length === 0x10000);
  ok("packed small", zip.size < 12_000, `${zip.size} bytes`);
  ok("which of the profile's files are settings", isProfileSetting("HD/VILLAGE/MARKET1.JSON") && isProfileSetting("WORLD\\PLACES.JSON") && !isProfileSetting("HD/CHAR/0X01.PNG") && !isProfileSetting("NOTES.JSON"));
  let refused = 0;
  for (const other of [writeZip([{ path: "REDUNE-PROFILE.JSON", data: enc.encode("{}") }]), await packReport({ ...report, version: 99 }, { screen: null, game: null, trail: { w: W, h: H, shots: [], data: [] }, live: null, saves: [], profile: [] })])
    await openReport(other).catch(() => refused++);
  ok("another .zip isn't one, nor one from a newer ReDune", refused === 2);
  // packed entries, by themselves
  const data = enc.encode("the spice must flow ".repeat(500));
  const [a, b] = await readZip(await writeZipPacked([{ path: "A.TXT", data }, { path: "TINY", data: Uint8Array.of(1) }]));
  ok("packed entries of a .zip read back", same(new Uint8Array(await a.blob.arrayBuffer()), data) && b.blob.size === 1);

  const store = new Map([["redune.quests.log", "{}"], ["redune.big", "x".repeat(30_000)], ["other.site", "secret"]]);
  const ours = ourStorage({ length: 3, key: (i) => [...store.keys()][i] ?? null, getItem: (k) => store.get(k) ?? null });
  ok("the page's notes: only ours, big ones left out", Object.keys(ours).join() === "redune.quests.log,redune.big" && /left out/.test(ours["redune.big"]) && Object.keys(ourStorage(null)).length === 0);

  console.log("\nOpening one (tools/report.ts):");
  const c = trail.copy();
  ok("the sheet's frames: round the moment pointed at, else the last ones", pick(report, c, c.shots[3].t + 120, { from: 0.18, to: 0.1 }).join() === "2,3" && pick({ ...report, moment: null }, c, c.shots[5].t).length === 6);
  const s = sheet(c, [0, 3, 5], 2);
  const file = png(s.px, s.w, s.h);
  const idat = file.subarray(33 + 8, 33 + 8 + new DataView(file.buffer, file.byteOffset).getUint32(33));
  const raw = inflateSync(idat);
  ok("…as a PNG: their size, their pixels", s.w === 652 && s.h === 412 && raw.length === s.h * (s.w * 3 + 1) && raw[(3 + 100) * (s.w * 3 + 1) + 1 + (3 + 100) * 3] === trailFrame(c, 0)![(100 * W + 100) * 3] && crc32(file.subarray(37, 41 + idat.length)) === new DataView(file.buffer, file.byteOffset).getUint32(41 + idat.length));
}

const need = ["PALACE.SAL", "POR.HSQ", "COMM.HSQ", "MIRROR.HSQ", "PERS.HSQ"];
if (!need.every((n) => existsSync(join(GD, n)))) console.warn(`  ⊘ skip: needs ${need.join(", ")} in gamedata/`);
else {
  // two rooms of the palace, and one we have no picture of (black): what the player saw comes out again
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap ??= async () => ({ width: 1920, height: 912, close() {} });
  const source = { find: async (n: string) => (existsSync(join(GD, n.toUpperCase())) ? { bytes: read(join(GD, n.toUpperCase())), path: n } : null) };
  const paths = ["HD/ROOM/PALACE/0X61.PNG", "HD/ROOM/PALACE/0X26.PNG"];
  const { rooms } = await loadHdRooms(paths.map((path) => ({ path, blob: new Blob([]) })) as never, source as never);
  const draw = (n: number) => {
    const f = new Uint8Array(W * H * 4);
    const p = rooms[n]?.plate;
    if (p) for (let i = 0; i < W * 152; i++) if (p.valid[i]) for (let k = 0; k < 3; k++) f[i * 4 + k] = (p.rgb6[i * 3 + k] << 2) | (p.rgb6[i * 3 + k] >> 4);
    return f;
  };
  const trail = new FrameTrail();
  const seen = [0, 0, 1, 1, 2, 2, 0];
  seen.forEach((n, k) => trail.add(draw(n), 4, W, H, 1000 + k * 400, n < 2 ? rooms[n].id : ""));
  const c = trail.copy();
  const r = { hd: { rooms: rooms.map((x) => ({ id: x.id, key: x.key, path: x.path })) } } as unknown as ProblemReport;
  const got = await replay(r, c);
  ok("the frames through the matcher again: the picture the player had, or none", rooms.length === 2 && got.rooms === 2 && got.shown.length === c.shots.length && got.shown.every((s, n) => s.replace("+old", "") === c.shots[n].shown), got.shown.join(" | "));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
