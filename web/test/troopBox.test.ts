/**
 * A troop's box on the map screen (engine/troopBox.ts, loc_078BC /
 * loc_078E9): which troops get one, its status line, the equipment bits,
 * the lines it lays out for each kind of troop, the strings filled in from
 * the troop's talk variables (on a copy of the memory), and the box drawn
 * with the game's own fonts and pictures when they're in gamedata/.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dncharFonts, gameCodes } from "../src/codecs/font";
import { decodeMap } from "../src/codecs/map";
import { DuneSave } from "../src/codecs/save";
import { loadSpriteFile } from "../src/codecs/sprite";
import { loadTextTable } from "../src/codecs/text";
import { GameMemory } from "../src/engine/memory";
import { placeBoxRect } from "../src/engine/placeBox";
import { WorldMap } from "../src/engine/travel";
import {
  STR_CAPTURED,
  STR_FREED,
  STR_GOING_TO,
  STR_JOB_MEN,
  STR_SETTLED_IN,
  STR_TROOP_EQUIPMENT,
  TROOP_BOX_EDGE,
  TROOP_BOX_FILL,
  TROOP_BOX_HEIGHT,
  troopBoxCodes,
  troopBoxShows,
  troopBoxView,
  troopEquipment,
  troopStatus,
} from "../src/engine/troopBox";
import { troopDistance, troopDs } from "../src/engine/troopTalk";
import { drawTroopBox, SheetArt } from "../src/game/globeScreen";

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

console.log("A troop's box on the map (engine/troopBox.ts):");

// --- the status line and the equipment bits ---------------------------------
{
  ok("loc_078E9: repairing (+0x10 & 0x200) first", troopStatus(0, 0x300, 0) === 0x3f);
  ok("…inactive without +0x10 & 0x100, or with +0x12 & 0x30", troopStatus(0, 0, 0) === 0x40 && troopStatus(0, 0x100, 0x10) === 0x40 && troopStatus(0, 0x100, 0x20) === 0x40);
  ok("…mining (+3 = 0): the spice (0x3D)", troopStatus(0, 0x100, 0) === 0x3d);
  ok("…prospecting (job 1): Covered Area (0x43), on the move too", troopStatus(1, 0x100, 0) === 0x43 && troopStatus(0x51, 0x100, 0) === 0x43);
  ok("…attacking (+3 = 6): the losses (0x3E)", troopStatus(6, 0x100, 0) === 0x3e);
  ok("…otherwise none", troopStatus(2, 0x100, 0) === null && troopStatus(4, 0x100, 0) === null && troopStatus(0x10, 0x100, 0) === null);
  ok("loc_07EFB: +0x19's bits 7…1 are the 7 items", troopEquipment(0b10100011).join("") === "1010001" && troopEquipment(1).join("") === "0000000");
  const r = placeBoxRect(100, 60, TROOP_BOX_HEIGHT);
  ok("loc_05F25 places it: 0x6A wide, 0x64 high, 15 right of the figure", r.x0 === 115 && r.x1 - r.x0 === 0x6a && r.y1 - r.y0 === 0x64, JSON.stringify(r));
}

// --- on a save ---------------------------------------------------------------
const SAVE = join(ROOT, "Stilgar.SAV");
const need = [SAVE, ...["MAP.HSQ", "TABLAT.BIN", "COMMAND1.HSQ"].map((f) => join(GD, f))];
if (need.every((f) => existsSync(f))) {
  const mem = new GameMemory(new DuneSave(read(SAVE)).data);
  const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
  map.mark(mem);
  const command = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
  const strings = { command };
  const size = () => ({ w: 10, h: 8 });
  const before = mem.data.slice();
  const say = (t: number) => {
    const { view, vars } = troopBoxView(mem, t, 100, 60, size);
    return { view, texts: view.lines.map((l) => (l.place ? "" : String.fromCharCode(...troopBoxCodes(l.str, vars, strings)).replace(/\r/g, "|"))) };
  };

  // which troops get a box
  let yours = 0;
  let shown = 0;
  let rightRule = true;
  for (let id = 1; id <= 67; id++) {
    const t = troopDs(id);
    const mine = mem.u8(t + 3) < 0x80;
    const s = troopBoxShows(mem, map, t);
    if (mine) yours++;
    if (s) shown++;
    if (s !== (mine && troopDistance(mem, map, t) < mem.u16(0x1176))) rightRule = false;
  }
  ok("loc_06946 + loc_078BC: your troops (+3 < 0x80) that Paul reaches (distance < DS:0x1176), not the Harkonnen's", rightRule && shown > 0 && shown < yours && !troopBoxShows(mem, map, troopDs(27)), `${shown} of your ${yours}, powers ${mem.u16(0x1176)}`);

  // a mining troop: settled, job and men, skill, the spice
  const m = say(troopDs(4));
  ok(
    "a mining troop: Settled in / the place / the job, men and motivation / its skill / the spice / Equipment:",
    m.view.lines.map((l) => l.str).join() === [STR_SETTLED_IN, 0, STR_JOB_MEN, m.view.lines[3].str, 0x3d, STR_TROOP_EQUIPMENT].join() && m.view.lines[1].place === true,
    m.texts.join(" / "),
  );
  ok("…the job's name is COMMAND 0x24 + job (DS:0x11F3 + 0x0C), then the men and the motivation", /^Spice Mining\|\d+0 men {2}Motiv\. \d+%$/.test(m.texts[2]), m.texts[2]);
  ok("…the skill from DS:0x11F7 (On trial, Novice…)", /^(On trial|Novice|Average|Efficient|Expert|Master|Ace)/i.test(m.texts[3]), m.texts[3]);
  ok("…the spice: average and current kg an hour", /^Average: +\d+ kgs\/h\|Current: +\d+ kgs\/h$/.test(m.texts[4]), m.texts[4]);
  const r = m.view.rect;
  const ys = m.view.lines.map((l) => l.y - r.y0).join();
  ok("…the rows: +4, +13, +23, +38, +48, then Equipment: 4 below the spice's 0x11", ys === "4,13,23,38,48,69" && m.view.equipment.y === r.y0 + 77, ys);
  ok("…the first line at +0x0C, the others at +4; inks 0x9A, the place and Equipment: 0x96", m.view.lines[0].x === r.x0 + 0x0c && m.view.lines.slice(1).every((l) => l.x === r.x0 + 4) && m.view.lines.map((l) => l.ink.toString(16)).join() === "9a,96,9a,9a,9a,96");
  ok("…its place is the troop's own (DS:0x2C = +4)", m.view.placeDs === mem.u16(troopDs(4) + 4));

  // awaiting orders: no skill, no status
  const w = say(troopDs(7));
  ok("awaiting orders (+3 = 2): no skill and no status line", w.view.lines.map((l) => l.str).join() === [STR_SETTLED_IN, 0, STR_JOB_MEN, STR_TROOP_EQUIPMENT].join() && w.texts[2].startsWith("Awaiting orders|"), w.texts.join(" / "));
  ok("…no equipment: \"none\" 0x0C right of and 5 below where the items would start (loc_07E3D)", w.view.equipment.items === null && w.view.equipment.none.x === w.view.equipment.x + 0x0c && w.view.equipment.none.y === w.view.equipment.y + 5);

  // on the move: Going to, its destination, no status
  const g = say(troopDs(3));
  ok("on the move (+3 & 0x40): Going to, where it goes, the skill but no status", g.view.lines[0].str === STR_GOING_TO && g.view.lines.length === 5 && g.view.placeDs === mem.u16(troopDs(3) + 4) && g.texts[2].startsWith("Spice Prospecting|"), g.texts.join(" / "));
  ok("…its equipment laid out (2 items)", g.view.equipment.items?.length === 2);

  // captured, freed
  const cap = new GameMemory(mem.data.slice());
  cap.set8(troopDs(4) + 3, 0x20);
  const c = troopBoxView(cap, troopDs(4), 100, 60, size).view;
  cap.set8(troopDs(4) + 3, 0x22);
  const fr = troopBoxView(cap, troopDs(4), 100, 60, size).view;
  ok("captured (+3 & 0x20): Captured (0x41), then Equipment: 0x11 + 4 lower", c.lines.map((l) => l.str).join() === [STR_SETTLED_IN, 0, STR_CAPTURED, STR_TROOP_EQUIPMENT].join() && c.lines[3].y - c.lines[2].y === 0x15);
  ok("…+3 = 0x22: Freed Prisoner (0x42)", fr.lines[2].str === STR_FREED);

  // the strings rewritten by the talk variables stay on the copy
  ok("worked out on a copy: the save's memory unchanged", before.every((b, i) => b === mem.data[i]));

  // drawn
  const files = ["ONMAP.HSQ", "DNCHAR.BIN"].map((f) => join(GD, f));
  if (files.every((f) => existsSync(f))) {
    const onmap = new SheetArt(loadSpriteFile(read(files[0])));
    const fonts = dncharFonts(read(files[1]));
    const fb = new Uint8Array(320 * 152);
    const { view, vars } = troopBoxView(mem, troopDs(4), 100, 60, (sp) => onmap.size(sp));
    const texts = view.lines.map((l) => (l.place ? gameCodes("Tuono-Tabr") : troopBoxCodes(l.str, vars, strings)));
    drawTroopBox(fb, onmap, fonts.small, view, texts, gameCodes("none"));
    const b = view.rect;
    const used = new Set(fb.subarray(b.y0 * 320, b.y1 * 320));
    let outside = 0;
    for (let y = 0; y < 152; y++) for (let x = 0; x < 320; x++) if ((x < b.x0 || x >= b.x1 || y < b.y0 || y >= b.y1) && fb[y * 320 + x]) outside++;
    ok(
      "drawn: filled 0xF0, edged 0xFB, the text in 0x9A and 0x96, the equipment's pictures, nothing outside",
      fb[b.y0 * 320 + b.x0] === TROOP_BOX_EDGE && fb[(b.y1 - 1) * 320 + b.x1 - 1] === TROOP_BOX_EDGE && fb[(b.y0 + 2) * 320 + b.x0 + 2] === TROOP_BOX_FILL && used.has(0x9a) && used.has(0x96) && used.size > 4 && outside === 0,
      [...used].map((k) => k.toString(16)).join(" "),
    );
  } else skip("the box drawn", "needs ONMAP.HSQ and DNCHAR.BIN");
} else skip("on a save", "needs Stilgar.SAV, MAP.HSQ, TABLAT.BIN and COMMAND1.HSQ");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exit(1);
