/**
 * The troops' people in a room (engine/roomTroops.ts, loc_03127): who the
 * game puts in the room you're in, the Fremen chiefs' lines in its menu,
 * picking one, GIVE ORDERS TO TROOP; checked against what the game itself
 * wrote into the sample saves.
 *
 * Run: npm test   (from web/)
 */
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { DuneSave } from "../src/codecs/save";
import { loadTextTable } from "../src/codecs/text";
import { GameMemory } from "../src/engine/memory";
import { talkMenu, walkMenu } from "../src/engine/panel";
import {
  CHIEF,
  CHIEF_STR,
  chiefLines,
  chiefTroop,
  chooseTroopPerson,
  clearOrdersFromRoom,
  orderedFromRoom,
  ordersFromRoom,
  placeRoomTroops,
  PROSPECTOR_CHIEF_STR,
  roomTroops,
  slotOfLine,
  takeOrdersPick,
} from "../src/engine/roomTroops";
import { makeCtx, phraseIndex, Talk } from "../src/engine/talk";
import { formatString } from "../src/engine/text";
import { troopDs, troopMenu } from "../src/engine/troopTalk";
import { WorldMap } from "../src/engine/travel";
import { decodeMap } from "../src/codecs/map";
import { finishWalk, inRoom } from "../src/engine/world";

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
const where = (mem: GameMemory, id: number) => [mem.u16(0xfd8 + 16 * id), mem.u16(0xfd8 + 16 * id + 2)];

console.log("\nThe troops' people in a room:");
const saves = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f));
if (saves.every(existsSync)) {
  const load = (f: string) => new GameMemory(new DuneSave(read(join(ROOT, f))).data);

  // what the game wrote: characters 12, 14, 15 where loc_03127 put them for the room the save was made in
  for (const f of ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"]) {
    const mem = load(f);
    const before = [12, 14, 15].map((id) => where(mem, id).join("/"));
    const r = roomTroops(mem);
    const here = mem.u16(4) + "/" + mem.u16(6);
    const expect = [r.captain, r.fremen, r.chiefs.length].map((n, i) => (n ? here : before[i].split("/")[0] + "/" + 0x7f80));
    placeRoomTroops(mem);
    const after = [12, 14, 15].map((id) => where(mem, id).join("/"));
    ok(`${f}: the troops' people stand where the game put them (characters 12, 14, 15)`, before.join(" ") === after.join(" ") && after.join(" ") === expect.join(" "), after.join(" "));
  }

  // Stilgar.SAV: Habbanya-Tabr's room 2, troop 7 (spice mining)
  const mem = load("Stilgar.SAV");
  const r = roomTroops(mem);
  ok("Stilgar.SAV: troop 7's chief in Habbanya-Tabr's room 2, one line \"Fremen Chief\" (0x87)", r.chiefs.length === 1 && mem.u8(r.chiefs[0]) === 7 && inRoom(mem).list.some((c) => c.id === CHIEF) && JSON.stringify(chiefLines(mem)) === JSON.stringify([{ str: CHIEF_STR, slot: 0 }]));
  const menu = walkMenu(mem, { freeOrnithopters: 0 });
  ok("the walking menu: SEE DUNE MAP, Mixer Panel, Fremen Chief, STILGAR, HARAH", menu.map((e) => e.str.toString(16)).join(" ") === "98 9e 87 7d 80", menu.map((e) => e.str.toString(16)).join(" "));

  // more of your troops at the place: troops 1 and 3 (the prospectors) linked in after troop 7
  const m4 = load("Stilgar.SAV");
  m4.set8(troopDs(7) + 1, 1);
  m4.set8(troopDs(1) + 1, 3);
  m4.set8(troopDs(3) + 1, 0);
  const lines = chiefLines(m4);
  ok("three troops: Fremen Chief, 2nd Fremen Chief, then the prospectors' slot says Prospector Chief (loc_030FE)", lines.map((l) => l.str.toString(16)).join(" ") === `87 88 ${PROSPECTOR_CHIEF_STR.toString(16)}` && roomTroops(m4).prospectors === 3, lines.map((l) => l.str.toString(16)).join(" "));
  ok("the lines stand for their slots (loc_0937E: 0x8F the prospectors')", slotOfLine(m4, 0x88) === 1 && slotOfLine(m4, PROSPECTOR_CHIEF_STR) === 2 && slotOfLine(m4, 0x99) === 0);
  m4.set8(0x2a, 4);
  ok("before GameStage 5 the prospectors are a plain 3rd Fremen Chief", chiefLines(m4).map((l) => l.str.toString(16)).join(" ") === "87 88 89");
  m4.set8(0x2a, mem.u8(0x2a));
  // nine troops: the ninth starts again at the first slot ([476Ah] & 7)
  {
    const m9 = load("Stilgar.SAV");
    const ids = [7, 1, 2, 4, 5, 6, 8, 9, 10];
    ids.forEach((id, i) => {
      m9.set8(troopDs(id) + 1, ids[i + 1] ?? 0);
      m9.set8(troopDs(id) + 3, 2);
      m9.set8(troopDs(id) + 0x10, 0);
    });
    const c = roomTroops(m9).chiefs.map((t) => m9.u8(t));
    ok("a ninth chief takes the first slot again, one line left ([476Ah] & 7)", c.join(",") === "10", c.join(","));
  }

  // walking in: the chief goes with the room (room 1 has no one, room 2 has him again)
  {
    const m = load("Stilgar.SAV");
    finishWalk(m, 1);
    const out = where(m, CHIEF);
    finishWalk(m, 2);
    const back = where(m, CHIEF);
    ok("walking into room 1 puts the chief nowhere, back in room 2 he's there (loc_03127 on entry)", out[1] === 0x7f80 && back[0] === m.u16(4) && back[1] === m.u16(6) && !!(m.u16(0x12) & (1 << CHIEF)));
  }

  const need = ["CONDIT.HSQ", "PHRASE11.HSQ", "PHRASE12.HSQ", "COMMAND1.HSQ", "MAP.HSQ", "TABLAT.BIN"].map((f) => join(GD, f));
  if (need.every(existsSync)) {
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const command = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const phrase = [null, loadTextTable(read(join(GD, "PHRASE11.HSQ"))), loadTextTable(read(join(GD, "PHRASE12.HSQ")))];
    const format = (m: GameMemory) => (l: { part: number; phrase: number; id: number }) => formatString(phrase[l.part]!.entries[phraseIndex(l as never)].raw, m, { command, phrase: phrase[l.part] });
    const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));

    // picking the 2nd chief: the talk's variables from troop 1 (loc_031F6), his lines say so
    const ctx = makeCtx(cf, m4, format(m4));
    const t = chooseTroopPerson(m4, CHIEF, 1, ctx);
    ok("the 2nd Fremen Chief's troop: troop 1, the talk's variables from it (DS:0x2E, DS:0x2C)", t === troopDs(1) && m4.u8(0x2e) === 1 && m4.u16(0x2c) === m4.u16(t + 4) && chiefTroop(m4) === t);
    const talk = new Talk(cf, m4, CHIEF, { format: format(m4) });
    const first = talk.step();
    // loc_032C7: 0x20 hours or more at the job → COMMAND 0x73 "for 12 days" with its days rewritten in the string
    const since = (m4.u16(2) - m4.u16(t + 0x0a)) & 0xffff;
    const days = `for${String(since >> 4).padStart(3, " ")} days`;
    ok("he speaks of his own troop, its days at the job written into the string (entry 15·8, COMMAND 0x73)", since >= 0x20 && !!first?.text?.includes("Habbanya-Tabr") && first.text.includes(days), first?.text ?? "(nothing)");
    ok("GIVE ORDERS TO TROOP is his talk menu's second line (0x93)", talkMenu(m4, CHIEF)[1].cmd === "orders");
    // GIVE ORDERS TO TROOP (0x5A03): troop 1 to pick on the map, DS:0x46F3 set
    const id = ordersFromRoom(m4);
    ok("GIVE ORDERS TO TROOP: troop 1 picked when the map opens, once, DS:0x46F3 set", id === 1 && orderedFromRoom(m4) && takeOrdersPick(m4) === 1 && takeOrdersPick(m4) === 0);
    const t7 = troopDs(7);
    const lastLine = () => troopMenu(m4, map, t7, orderedFromRoom(m4)).at(-1)!;
    ok("the orders' menu ends with NO MORE ORDERS (0x52) when they came from the room (loc_0780A)", lastLine().str === 0x52 && troopMenu(m4, map, t7).length === 5);
    clearOrdersFromRoom(m4);
    ok("loc_08770: DS:0x46F3 cleared, CUT CONTACT (0x53) again", !orderedFromRoom(m4) && lastLine().str === 0x53);
    chooseTroopPerson(m4, CHIEF, 7);
    ok("a slot past the list picks nobody (GIVE ORDERS does nothing)", chiefTroop(m4) === 0 && ordersFromRoom(m4) === 0 && !orderedFromRoom(m4));
  } else skip("talking to a chief", "needs CONDIT, PHRASE1x, COMMAND1, MAP and TABLAT in gamedata/");
} else skip("the troops' people in a room", "needs the sample saves");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
assert.equal(failed, 0, `${failed} room troop test(s) failed`);
console.log("All room troop tests passed.\n");
