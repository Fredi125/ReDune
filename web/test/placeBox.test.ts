/**
 * A place's box on the map screen (engine/placeBox.ts, loc_05FB0): which
 * place a click picks, how much the box tells, where it goes and what's in
 * it, the battle's balance and the box's menu; drawn with the game's own
 * fonts and pictures when they're in gamedata/.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dncharFonts, gameCodes } from "../src/codecs/font";
import { DuneSave } from "../src/codecs/save";
import { loadSpriteFile } from "../src/codecs/sprite";
import { GameMemory } from "../src/engine/memory";
import {
  balanceSprite,
  battleAt,
  battleBalance,
  nearestSpot,
  PLACE_BOX_EDGE,
  PLACE_BOX_FILL,
  PLACE_CLICK_RANGE,
  placeBoxRect,
  placeBoxView,
  placeLevel,
  placeMenu,
  type PlaceSpot,
  rowOfCopies,
  threeDigits,
} from "../src/engine/placeBox";
import { troopDs } from "../src/engine/troopTalk";
import { locations, type LocationRec } from "../src/engine/world";
import { drawPlaceBox, SheetArt } from "../src/game/globeScreen";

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

console.log("A place's box on the map (engine/placeBox.ts):");

// --- where it goes ----------------------------------------------------------
{
  const a = placeBoxRect(100, 60, 0x58);
  ok("loc_05F25: 106 wide, 15 right of the marker, its middle on the marker's row", a.x0 === 115 && a.x1 === 221 && a.y0 === 16 && a.y1 === 104, JSON.stringify(a));
  const b = placeBoxRect(0xd2 - 0x0f, 60, 0x1e);
  ok("…130 further left once it would start at x 0xD2", b.x0 === 0xd2 - 0x82 && b.x1 === b.x0 + 0x6a, JSON.stringify(b));
  const top = placeBoxRect(50, 10, 0x58);
  const low = placeBoxRect(50, 140, 0x3c);
  ok("…within y 4 to 0x94", top.y0 === 4 && low.y1 === 0x94, `${top.y0} ${low.y1}`);
}

// --- which place a click picks ---------------------------------------------
{
  const l = (n: number, kind = 0): LocationRec => ({ n, ds: 0x100 + 28 * n, region: 1, subregion: 1, name: `p${n}`, kind, status: 0 });
  const spots: PlaceSpot[] = [
    { place: l(1), x: 100, y: 50 },
    { place: l(2), x: 110, y: 50 },
    { place: l(3), x: 105, y: 55 },
  ];
  const a = nearestSpot(spots, 104, 50);
  ok("loc_05E6D: the nearest by |dx| + |dy|", a?.spot.place.n === 1 && a.dist === 4, JSON.stringify(a && { n: a.spot.place.n, d: a.dist }));
  const b = nearestSpot(spots, 105, 50);
  ok("…the first of equals", b?.spot.place.n === 1 && b.dist === 5);
  const far = nearestSpot(spots, 140, 50);
  ok("…under 0x14 away only (the caller's check)", !!far && far.dist >= PLACE_CLICK_RANGE, `${far?.dist}`);
}

// --- small routines -----------------------------------------------------------
ok("loc_0E295: three characters, leading zeros as spaces", String.fromCharCode(...threeDigits(5)) === "  5" && String.fromCharCode(...threeDigits(40)) === " 40" && String.fromCharCode(...threeDigits(105)) === "105" && String.fromCharCode(...threeDigits(0)) === "  0");
{
  const fit = rowOfCopies(5, 6, 10, 100);
  const tight = rowOfCopies(40, 6, 10, 100);
  const tiny = rowOfCopies(100, 6, 10, 50);
  ok("loc_0617A: copies width + 2 apart, closer when they don't fit, 2 apart at least (then fewer)", fit.join() === "10,18,26,34,42" && tight.length === 40 && tight[1] - tight[0] === 2 && tiny.length === 16 && tiny[1] - tiny[0] === 2, `${tight[1] - tight[0]} ${tiny.length}`);
}

// --- on a save --------------------------------------------------------------
const SAVE = join(ROOT, "Stilgar.SAV");
if (existsSync(SAVE)) {
  const fresh = () => new GameMemory(new DuneSave(read(SAVE)).data);
  const mem = fresh();
  const known = locations(mem).filter((l) => !(l.status & 0x80));
  const level = (l: LocationRec) => placeLevel(mem, l.ds);
  const sietches = known.filter((l) => l.kind < 0x20);
  const palace = known.find((l) => l.kind === 0x20)!;
  const fort = locations(mem).find((l) => l.kind >= 0x28 && l.kind < 0x30)!;
  const harkPalace = known.find((l) => l.kind >= 0x30)!;
  ok("loc_06252: the sietches looked round (+0x0A bit 0x10) tell everything (0)", sietches.length === 19 && sietches.every((l) => level(l) === 0));
  ok("…the palaces (Carthag 0x20, Arrakeen 0x30) and a Harkonnen fortress their name only (2)", level(palace) === 2 && level(harkPalace) === 2 && level(fort) === 2);
  const m2 = fresh();
  const village = locations(m2).find((l) => l.kind > 0x20 && l.kind < 0x28)!;
  m2.set8(village.ds + 0x0a, (m2.u8(village.ds + 0x0a) & 0x7f) | 0x10);
  const s1 = sietches[0];
  m2.set8(s1.ds + 0x0a, m2.u8(s1.ds + 0x0a) & ~0x10);
  m2.set8(fort.ds + 0x0a, m2.u8(fort.ds + 0x0a) | 0x18);
  ok("…a village looked round 1, a sietch not looked round 2, a fortress you hold 0", placeLevel(m2, village.ds) === 1 && placeLevel(m2, s1.ds) === 2 && placeLevel(m2, fort.ds) === 0);
  m2.set8(sietches[1].ds + 0x0a, m2.u8(sietches[1].ds + 0x0a) | 2);
  ok("loc_0627E: a battle (+0x0A bit 2) is 1, whatever the place", battleAt(m2, sietches[1].ds) && placeLevel(m2, sietches[1].ds) === 1);

  // a Harkonnen fortress your troop attacks (job 6, loc_05098)
  const m3 = fresh();
  const fd = fort.ds;
  const yours = 30;
  const theirs = 31;
  const ty = troopDs(yours);
  const th = troopDs(theirs);
  m3.set8(fd + 9, yours);
  m3.set8(ty + 1, theirs);
  m3.set8(th + 1, 0);
  m3.set8(ty + 3, 6);
  m3.set8(ty + 0x10, 0);
  m3.set8(th + 3, 0x80);
  m3.set8(th + 0x10, 0x80);
  m3.set8(ty + 0x1a, 100);
  m3.set16(ty + 0x0e, 0);
  m3.set16(ty + 0x0c, 50);
  m3.set8(th + 0x1a, 50);
  ok("…your troop attacking a Harkonnen fortress is a battle", battleAt(m3, fd) && placeLevel(m3, fd) === 1);
  const b1 = battleBalance(m3, fd);
  ok("loc_060F8: none of yours lost, half of theirs killed: 0xC0, ONMAP 0x94", b1 === 0xc0 && balanceSprite(b1) === 0x94, b1.toString(16));
  m3.set16(ty + 0x0c, 0);
  const even = battleBalance(m3, fd);
  m3.set16(ty + 0x0e, 300);
  const losing = battleBalance(m3, fd);
  m3.set8(th + 0x1a, 0);
  m3.set16(ty + 0x0e, 0);
  m3.set16(ty + 0x0c, 10);
  const wrap = battleBalance(m3, fd);
  ok("…even: 0x80 (ONMAP 0x92); yours losing: under 0x80; theirs all gone: the game's wrap to 0", even === 0x80 && balanceSprite(even) === 0x92 && losing < 0x80 && wrap === 0, [even, losing, wrap].map((v) => v.toString(16)).join(" "));

  // the layout
  const size = () => ({ w: 6, h: 8 });
  const spot = { place: sietches[2], x: 100, y: 60 };
  const v = placeBoxView(mem, spot, size);
  const counts = Array.from({ length: 7 }, (_, i) => mem.u8(spot.place.ds + 0x14 + i));
  ok(
    "loc_0600E: a sietch's box 88 high: its type (0x44) and name, \"Equipment:\" 25 down, its equipment 10 lower (no water before the ecology, DS:0x0A bit 0x20)",
    v.level === 0 && v.rect.y1 - v.rect.y0 === 0x58 && v.type.str === 0x44 && v.type.x === v.rect.x0 + 0x0c && v.type.y === v.rect.y0 + 4 && v.name.y === v.rect.y0 + 13 && !v.water && !!v.equipment && v.equipment.y === v.rect.y0 + 25 && v.equipment.counts.join() === counts.join() && (v.equipment.items === null) === counts.every((c) => !c),
    JSON.stringify({ rect: v.rect, counts }),
  );
  const m4 = fresh();
  m4.set8(0x0a, m4.u8(0x0a) | 0x20);
  m4.set8(spot.place.ds + 0x0a, m4.u8(spot.place.ds + 0x0a) | 0x20);
  m4.set8(spot.place.ds + 0x1b, 12);
  const w = placeBoxView(m4, spot, size);
  m4.set8(spot.place.ds + 0x0a, m4.u8(spot.place.ds + 0x0a) & ~0x20);
  const nw = placeBoxView(m4, spot, size);
  ok(
    "loc_0605C: with the ecology, \"water: \" and the amount 23 down, the drops 7 lower; \"No wind-trap\" without one; \"Equipment:\" then 42 down",
    w.water?.amount === 12 && w.water.y === w.rect.y0 + 23 && w.water.drops.length === 12 && w.water.drops[0].y === w.rect.y0 + 30 && !w.water.noWindtrap && nw.water?.amount === null && nw.water.noWindtrap?.x === nw.rect.x0 + 10 && w.equipment?.y === w.rect.y0 + 42 && nw.equipment?.y === w.rect.y0 + 42,
    JSON.stringify(w.water?.drops.slice(0, 3)),
  );
  const p = placeBoxView(mem, { place: palace, x: 100, y: 60 }, size);
  const hp = placeBoxView(mem, { place: harkPalace, x: 100, y: 60 }, size);
  ok("…a palace: 30 high, its type 0x45 (\"Palace: \", Arrakeen's 0x30 too) and name only", p.level === 2 && p.rect.y1 - p.rect.y0 === 0x1e && p.type.str === 0x45 && hp.type.str === 0x45 && !p.water && !p.battle && !p.equipment);
  const bv = placeBoxView(m3, { place: fort, x: 100, y: 60 }, size);
  ok("loc_060AC: a battle: 60 high, \"Battle:\" and its balance's picture at +0x2F / +6", bv.level === 1 && bv.rect.y1 - bv.rect.y0 === 0x3c && bv.battle?.at.x === bv.rect.x0 + 4 + 0x2f && bv.battle.at.y === bv.battle.y + 6 && !bv.equipment);

  // the menu
  const other = sietches.find((l) => l.ds !== mem.u16(0x114e))!;
  const menu = placeMenu(mem, other.ds);
  ok("loc_05FB0: at a place, GO THERE FLYING AN ORNI (0x59) and Cancel (DS:0x20DA)", menu?.map((e) => `${e.str.toString(16)}${e.disabled ? "-" : ""}`).join() === "59,a3" && menu[0].place === other.ds, JSON.stringify(menu));
  ok("…none at the place you're at", placeMenu(mem, mem.u16(0x114e)) === null);
  const m5 = fresh();
  const at = m5.u16(0x114e);
  m5.set8(at + 0x15, 0);
  ok("…dim without an ornithopter free here (loc_07F27)", placeMenu(m5, other.ds)?.[0].disabled === true);
  m5.set8(8, 0x20);
  m5.set8(0x0b, 3);
  ok("…none past the second room of a palace, village or fortress", placeMenu(m5, other.ds) === null);
  m5.set8(8, 0xff);
  const noWorm = placeMenu(m5, other.ds);
  m5.set8(0x0a, m5.u8(0x0a) | 0x40);
  const worm = placeMenu(m5, other.ds);
  ok("…on the way (DS:8 = 0xFF): GO THERE RIDING A WORM (0x5A, DS:0x20E6) once worms can be ridden (DS:0x0A bit 0x40)", noWorm === null && worm?.map((e) => e.str.toString(16)).join() === "5a,a3");

  // drawn
  const files = ["ONMAP.HSQ", "DNCHAR.BIN"].map((f) => join(GD, f));
  if (files.every((f) => existsSync(f))) {
    const onmap = new SheetArt(loadSpriteFile(read(files[0])));
    const fonts = dncharFonts(read(files[1]));
    const fb = new Uint8Array(320 * 152);
    const real = placeBoxView(m4, spot, (sp) => onmap.size(sp));
    const t = { type: gameCodes("Sietch: "), name: gameCodes("Tuono-Tabr"), water: gameCodes("water: "), noWindtrap: gameCodes("No wind-trap"), battle: gameCodes("Battle:"), equipment: gameCodes("Equipment:"), none: gameCodes("none") };
    drawPlaceBox(fb, onmap, fonts.tall, fonts.small, real, t);
    const r = real.rect;
    const used = new Set(fb.subarray(r.y0 * 320, r.y1 * 320));
    ok(
      "drawn: filled 0x10, edged 0xF8, the type / name / water / labels in 0x9A, 0x96, 0x90",
      fb[r.y0 * 320 + r.x0] === PLACE_BOX_EDGE && fb[(r.y1 - 1) * 320 + r.x1 - 1] === PLACE_BOX_EDGE && fb[(r.y0 + 2) * 320 + r.x0 + 2] === PLACE_BOX_FILL && used.has(0x9a) && used.has(0x96) && used.has(0x90) && fb[r.y0 * 320 + r.x1] === 0,
      [...used].map((c) => c.toString(16)).join(" "),
    );
  } else skip("the box drawn", "needs ONMAP.HSQ and DNCHAR.BIN");
} else skip("on a save", "needs Stilgar.SAV");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exit(1);
console.log("All place box tests passed.");
