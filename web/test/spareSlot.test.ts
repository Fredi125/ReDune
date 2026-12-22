/**
 * The moving sietch (engine/spareSlot.ts): Celimyn-Tuek's record holding a
 * pack's new places one at a time in the original game. Checked on the
 * sample saves with the real MAP / MAP2 / TABLAT: the start-up rule for the
 * spice field and its size, names the original can show, what holds the
 * record in place, the nearest place chosen, the places kept and brought
 * back by the game's hour, and the rebuilt game flying to a hosted place,
 * spotting it from the air and walking in.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { decodeMap } from "../src/codecs/map";
import { DuneSave } from "../src/codecs/save";
import { GameMemory } from "../src/engine/memory";
import type { PackPlace } from "../src/engine/places";
import {
  available,
  cellDistance,
  choosePlace,
  fieldSizes,
  HOME_KEY,
  HOME_RECORD,
  hostedOf,
  memoryStash,
  moveSlot,
  parseGameName,
  recordNow,
  SLOT,
  SLOT_DS,
  slotBits,
  slotPins,
  slotPlaces,
  type CellBit,
} from "../src/engine/spareSlot";
import { makeCtx } from "../src/engine/talk";
import { enterAt, fly, land, mapPosition, takeOff, WorldMap } from "../src/engine/travel";
import { location, locations, place } from "../src/engine/world";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, "..", "..");
const GD = join(ROOT, "gamedata");

let passed = 0;
let failed = 0;
let skipped = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}${detail ? "  (" + detail + ")" : ""}`);
  } else {
    failed++;
    console.error(`  ✗ FAIL: ${name}${detail ? "  (" + detail + ")" : ""}`);
  }
}
function skip(name: string, why: string) {
  skipped++;
  console.warn(`  ⊘ skip: ${name} — ${why}`);
}
const read = (f: string) => new Uint8Array(readFileSync(f));
const s16 = (v: number) => (v << 16) >> 16;

console.log("The moving sietch (Celimyn-Tuek's record):");

ok("names: the game's own pairs only", JSON.stringify(parseGameName("Arrakeen-Pyort")) === '{"region":1,"subregion":11}' && parseGameName("sihaya tabr")?.region === 11 && !parseGameName("Oasis of the Lost") && !parseGameName("Arrakeen (Atreides)"));

const saves = ["SampleSave.SAV", "ModMe.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f)).filter((f) => existsSync(f));
const files = ["MAP.HSQ", "MAP2.HSQ", "TABLAT.BIN", "CONDIT.HSQ"];
if (!saves.length || !files.every((f) => existsSync(join(GD, f)))) {
  skip("on a save", `needs a sample save and ${files.join(", ")}`);
} else {
  const map2 = decodeMap(read(join(GD, "MAP2.HSQ")));
  const sizes = fieldSizes(map2);
  const freshMap = () => new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
  const condit = loadCondit(read(join(GD, "CONDIT.HSQ")));
  const memOf = (f: string) => new GameMemory(new DuneSave(read(f)).data);

  // the start-up rule (@0x0192): +0x10 = MAP2 under the cell, +0x11 = (cells of that field + 7) / 16
  let all = 0;
  let good = 0;
  for (const f of saves) {
    const mem = memOf(f);
    for (const l of locations(mem)) {
      all++;
      const c = mem.u16(l.ds + 6);
      if (map2[c] === mem.u8(l.ds + 0x10) && ((sizes[map2[c]] >> 4) & 0xff) === mem.u8(l.ds + 0x11)) good++;
    }
  }
  ok("every location's spice field and its size as the game sets them at start-up (@0x0192)", good === all, `${good}/${all}`);
  ok("Celimyn-Tuek's record as the game starts it, in every save", saves.every((f) => recordNow(memOf(f)).every((b, i) => b === HOME_RECORD[i])));

  const stilgar = saves.find((f) => f.endsWith("Stilgar.SAV")) ?? saves[saves.length - 1];
  const base = memOf(stilgar);
  const map = freshMap();
  map.mark(base);
  const byName = (n: string) => locations(base).find((l) => l.name === n)!;
  const tabr = byName("Habbanya-Tabr");
  const at = (l: { ds: number }) => ({ lon: base.u16(l.ds + 2), lat: s16(base.u16(l.ds + 4)) });
  const off = (p: { lon: number; lat: number }, cols: number, rows: number) => ({
    lon: (p.lon + Math.round((cols * 0x10000) / map.rowLength(p.lat + rows))) & 0xffff,
    lat: p.lat + rows,
  });
  const free = (p: { lon: number; lat: number }) => {
    const taken = new Set(locations(base).map((l) => base.u16(l.ds + 6)));
    for (let d = 0; d < 30; d++) {
      const q = off(p, d, 0);
      if (!taken.has(map.cell(q.lon, q.lat))) return q;
    }
    return p;
  };
  const near = free(off(at(tabr), 4, 2));
  const far = free(off(at(byName("Arrakeen-Tabr")), 3, -3));
  const pack: PackPlace[] = [
    { name: "Oasis East", ...near, like: "Tuono-Tabr", found: "start", ornithopters: 1 },
    { name: "Old Fort", lon: near.lon + 3000, lat: near.lat + 5, like: "Arrakeen-Tabr" },
    { name: "Deep Cave", ...far, kind: 5, found: 0x60, gameName: "Arrakeen-Pyort", density: 77 },
    { name: "On Tabr", ...at(tabr), kind: 3 },
  ];
  const { list, problems } = slotPlaces(base, map, map2, pack);
  const [home, oasis, cave] = list;
  ok(
    "places for the original: Celimyn-Tuek first, then the sietch looks (a fortress look or a taken cell is left out, said why)",
    list.length === 3 && home.key === HOME_KEY && oasis?.name === "Oasis East" && cave?.name === "Deep Cave" && problems.length === 2 && problems.some((p) => p.startsWith("Old Fort")) && problems.some((p) => p.includes("Habbanya-Tabr")),
    problems.join(" | "),
  );
  const pairs = new Set(locations(base).filter((l) => l.n !== SLOT).map((l) => `${l.region}:${l.subregion}`));
  ok(
    "…each gets a name the original can show: its gameName, else a second name free in its region",
    cave.gameName === "Arrakeen-Pyort" && oasis.region === tabr.region && oasis.subregion >= 3 && !pairs.has(`${oasis.region}:${oasis.subregion}`),
    `${oasis.name} → ${oasis.gameName}`,
  );
  ok(
    "…its record: position snapped to its cell, look, found or its chapter, the spice field under it, density, equipment",
    oasis.initial[8] === byName("Tuono-Tabr").kind && oasis.initial[0x0a] === 0 && oasis.initial[0x10] === map2[oasis.cell] && oasis.initial[0x11] === sizes[map2[oasis.cell]] >> 4 && oasis.initial[0x15] === 1 &&
      cave.initial[0x0a] === 0x80 && cave.initial[0x0b] === 0x60 && cave.initial[0x12] === 77 && map.cell(oasis.lon, oasis.lat) === oasis.cell,
  );

  // writing a move into a GameMemory and a map, as the Game tab does into the running game
  const apply = (mem: GameMemory, m: WorldMap, r: { record: Uint8Array; bits: CellBit[] }) => {
    r.record.forEach((b, i) => mem.set8(SLOT_DS + i, b));
    for (const b of r.bits) m.cells[b.cell] = b.on ? m.cells[b.cell] | 0x40 : m.cells[b.cell] & ~0x40;
  };
  const stash = memoryStash();
  {
    const mem = memOf(stilgar);
    const m = freshMap();
    m.mark(mem);
    ok("hostedOf: the record at Celimyn-Tuek's own spot holds Celimyn-Tuek", hostedOf(mem, list) === home);
    ok("nothing holds the record on Stilgar.SAV", slotPins(mem).length === 0, slotPins(mem).join(", "));
    const pick = choosePlace(mem, m, list, home, mapPosition(mem), stash);
    ok("the place chosen near you: the nearest available (Celimyn-Tuek is hidden, Deep Cave's chapter hasn't come)", pick === oasis && !available(mem, home, HOME_RECORD) && !available(mem, cave, cave.initial), pick?.name);
    const mv = moveSlot(mem, list, oasis, stash);
    apply(mem, m, mv);
    const l = location(mem, SLOT)!;
    ok(
      "moved: the record is the new place (name, position, cell); bit 0x40 on its cell, off on Celimyn-Tuek's",
      hostedOf(mem, list) === oasis && l.name === oasis.gameName && mem.u16(SLOT_DS + 6) === oasis.cell && !!(m.cells[oasis.cell] & 0x40) && !(m.cells[home.cell] & 0x40),
      l.name,
    );
    ok("…and Celimyn-Tuek kept as it was, at this hour", stash.get(HOME_KEY, mem.u16(2))?.every((b, i) => b === HOME_RECORD[i]) === true);
    ok("…slotBits agrees with what was written", slotBits(mem, list).every((b) => !!(m.cells[b.cell] & 0x40) === b.on));
    // the rebuilt game flies there from where Stilgar.SAV is, lands and walks in
    const ctx = makeCtx(condit, mem, () => "");
    const from = mapPosition(mem);
    const flight = takeOff(ctx, m, l);
    ok("flying there: the destination is the record (DS:0x11C5), which holds it in place", mem.u16(0x11c5) === SLOT_DS && slotPins(mem).includes("you're flying there"));
    const arrived = fly(ctx, m, flight, 400);
    if (arrived) land(ctx, m, flight);
    ok(
      "…the flight arrives over its cell and you land in its first room (DS:4 = its look, room 1; DS:6 = location 69 inside)",
      arrived && mem.u16(4) === (oasis.initial[8] << 8 | 1) && mem.u16(6) === (SLOT << 8 | 0x80),
      `${flight.steps} steps from ${from.lon},${from.lat}`,
    );
    ok("…now you're there: it can't move", slotPins(mem).includes("you're there"));
    // a troop there holds it too
    const t = 0x8aa;
    const was = mem.u16(t + 4);
    mem.set16(t + 4, SLOT_DS);
    ok("a troop there or on its way holds it", slotPins(mem).some((p) => p.startsWith("troop 1 ")));
    mem.set16(t + 4, was);
  }
  {
    // kept and brought back by the hour
    const mem = memOf(stilgar);
    const m = freshMap();
    m.mark(mem);
    const st = memoryStash();
    const t0 = mem.u16(2);
    apply(mem, m, moveSlot(mem, list, oasis, st));
    mem.set8(SLOT_DS + 0x17, 4); // 4 krys knives brought there
    mem.set16(2, t0 + 5);
    apply(mem, m, moveSlot(mem, list, home, st));
    ok("moving away keeps the place's state; Celimyn-Tuek comes back as it was", hostedOf(mem, list) === home && recordNow(mem).every((b, i) => b === HOME_RECORD[i]) && st.get(oasis.key, t0 + 5)?.[0x17] === 4);
    mem.set16(2, t0 + 9);
    apply(mem, m, moveSlot(mem, list, oasis, st));
    ok("…back later: the knives are still there", hostedOf(mem, list) === oasis && mem.u8(SLOT_DS + 0x17) === 4);
    const older = memOf(stilgar);
    older.set16(2, t0 + 2);
    ok("…an older save (before it was left) gets the place as it was first", st.get(oasis.key, t0 + 2) === null && st.get(oasis.key, t0)?.[0x17] !== 4);
    // nearest, with a margin
    const nearCave = { lon: cave.lon, lat: cave.lat };
    mem.set8(0x2a, 0x60); // Deep Cave's chapter
    ok("near another place whose chapter has come, the record goes there", choosePlace(mem, m, list, oasis, nearCave, st) === cave);
    const mid = { lon: oasis.lon, lat: oasis.lat + 1 };
    ok("…but not while the one it holds is nearly as near", choosePlace(mem, m, list, oasis, mid, st) === oasis && cellDistance(m, mid, oasis) < 2);
    ok("…a place pointed at wins when it's available", choosePlace(mem, m, list, oasis, mid, st, cave) === cave);
    mem.set8(0x2a, 0x2c);
    ok("…and isn't taken before its chapter", choosePlace(mem, m, list, oasis, nearCave, st, cave) === oasis);
  }
  {
    // spotted from the air (loc_04101): an unfound place ahead, the companions see it and you fly there
    const mem = memOf(stilgar);
    const m = freshMap();
    m.mark(mem);
    const p0 = mapPosition(mem);
    // a sietch or a village a way off (over the Harkonnens' fortresses you'd be shot down)
    const dest = locations(mem).find((l) => l.kind < 0x28 && !(l.status & 0x80) && l.n !== place(mem).location && cellDistance(m, p0, at(l)) > 12)!;
    const d0 = at(dest);
    // a point a few cells short of the destination, on the way
    const dLon = s16((p0.lon - d0.lon) & 0xffff);
    const dist = cellDistance(m, p0, d0);
    const k = 4 / dist;
    const ahead = { lon: (d0.lon + Math.round(dLon * k)) & 0xffff, lat: Math.round(d0.lat + (p0.lat - d0.lat) * k) };
    const hidden = slotPlaces(mem, m, map2, [{ name: "Hidden Spring", ...ahead, kind: 3, found: 0 }]).list[1];
    if (!hidden) skip("spotted from the air", "no free cell on the way");
    else {
      apply(mem, m, moveSlot(mem, [home, hidden], hidden, memoryStash()));
      if (!mem.u16(0x10)) mem.set16(0x10, 1);
      const ctx = makeCtx(condit, mem, () => "");
      const flight = takeOff(ctx, m, dest);
      const arrived = fly(ctx, m, flight, 400);
      if (arrived) land(ctx, m, flight);
      ok(
        "an unfound new place on the way is spotted by your companions, found, and you land there instead (loc_04101)",
        flight.spotted.some((l) => l.n === SLOT) && !(mem.u8(SLOT_DS + 0x0a) & 0x80) && mem.u16(6) === (SLOT << 8 | 0x80),
        `${flight.notes.map((n) => n.text).find((t) => t.includes("spot")) ?? "not spotted"}; spotted ${flight.spotted.map((l) => l.n)} status ${mem.u8(SLOT_DS + 0x0a).toString(16)} dest ${mem.u16(0x11c5).toString(16)}`,
      );
    }
  }
  {
    // a save with the record moved: the rebuilt game (Play tab) marks its cell from the record and walks in
    const sav = new DuneSave(read(stilgar));
    const mem = new GameMemory(sav.data);
    const m = freshMap();
    m.mark(mem);
    apply(mem, m, moveSlot(mem, list, oasis, memoryStash()));
    const back = new GameMemory(new DuneSave(sav.serialize()).data);
    const m2 = freshMap();
    m2.mark(back);
    const ctx = makeCtx(condit, back, () => "");
    const entered = enterAt(ctx, m2, oasis.lon, oasis.lat);
    ok("a save written with it there: the rebuilt game walks into it", entered?.n === SLOT && location(back, SLOT)?.name === oasis.gameName, entered?.name ?? "not entered");
  }
}

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exit(1);
