/**
 * Places the game never reveals (codecs/constants.ts NEVER_FOUND): every
 * chapter's routine run on a save from the start, what is still hidden
 * after it and why, and the Save editor's reveal (DuneSave.revealPlace,
 * loc_0425B) with the place then entered by the rebuilt game.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { NEVER_FOUND, SAVE_OFFSETS } from "../src/codecs/constants";
import { decodeMap } from "../src/codecs/map";
import { DuneSave } from "../src/codecs/save";
import { revealPlace } from "../src/engine/encounters";
import { GameMemory } from "../src/engine/memory";
import { setGamePhase } from "../src/engine/story";
import { makeCtx } from "../src/engine/talk";
import { enterAt, WorldMap } from "../src/engine/travel";
import { location, locations } from "../src/engine/world";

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

console.log("Places the game never reveals:");

const CELIMYN_TUEK = 69;
const CELIMYN_HARG = 70;
const saves = ["SampleSave.SAV", "ModMe.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f)).filter((f) => existsSync(f));
if (saves.length) {
  // on every save: hidden, gate 0xFF, a sietch with look 3
  const states = saves.map((f) => {
    const mem = new GameMemory(new DuneSave(read(f)).data);
    const l = location(mem, CELIMYN_TUEK)!;
    return { l, gate: mem.u8(l.ds + 0x0b), kind: mem.u8(l.ds + 8), troop: mem.u8(l.ds + 9) };
  });
  ok(
    "Celimyn-Tuek (location 69, DS:0x870) is hidden on every save: +0x0A & 0x80, gate 0xFF, sietch look 3, no troop",
    states.every((s) => s.l.name === "Celimyn-Tuek" && s.l.ds === 0x870 && s.l.status & 0x80 && s.gate === 0xff && s.kind === 3 && s.troop === 0),
    `${states.length} saves`,
  );
  ok("NEVER_FOUND is by save index (location − 1): 68 = Celimyn-Tuek", Object.keys(NEVER_FOUND).join() === String(CELIMYN_TUEK - 1));

  // every chapter from the start
  if (existsSync(join(GD, "CONDIT.HSQ"))) {
    const mem = new GameMemory(new DuneSave(read(saves[0])).data);
    mem.set8(0x2a, 0);
    const ctx = makeCtx(loadCondit(read(join(GD, "CONDIT.HSQ"))), mem, () => "");
    for (let st = 4; st <= 0x6c; st += 4) setGamePhase(ctx, st);
    const hidden = locations(mem).filter((l) => l.status & 0x80);
    const never = hidden.filter((l) => mem.u8(l.ds + 0x0b) === 0xff && mem.u8(l.ds + 8) < 0x28);
    const fortresses = hidden.filter((l) => mem.u8(l.ds + 8) >= 0x28);
    const gated = hidden.filter((l) => mem.u8(l.ds + 0x0b) !== 0xff);
    ok(
      "after every chapter's routine (0x04…0x6C), the only sietch or village still hidden with gate 0xFF is Celimyn-Tuek",
      never.map((l) => l.n).join() === String(CELIMYN_TUEK),
      never.map((l) => l.name).join(", "),
    );
    ok(
      "…the rest still hidden are fortresses (found by espionage, battles, the green) and places with a stage gate (spotted from the air, loc_04101)",
      hidden.length === never.length + fortresses.length + gated.length && gated.every((l) => mem.u8(l.ds + 0x0b) <= 0xc8),
      `${fortresses.length} fortresses, ${gated.length} with a gate`,
    );
    ok("…its neighbour Celimyn-Harg (gate 0xFF too) is revealed by chapter 0x48 (loc_01139)", !(location(mem, CELIMYN_HARG)!.status & 0x80));
  } else skip("every chapter", "needs CONDIT.HSQ");

  // the Save editor's reveal: the engine's revealPlace on the save's own bytes
  const stilgar = saves.find((f) => f.endsWith("Stilgar.SAV")) ?? saves[0];
  const sav = new DuneSave(read(stilgar));
  const reveal = (sv: DuneSave, n: number) => {
    const m = new GameMemory(sv.data);
    return revealPlace(m, location(m, n)!);
  };
  const found0 = sav.u8(SAVE_OFFSETS.rallied_troops);
  const first = reveal(sav, CELIMYN_TUEK);
  const again = reveal(sav, CELIMYN_TUEK);
  const s = sav.sietch(CELIMYN_TUEK - 1);
  ok(
    "revealPlace on the save's bytes (loc_0425B): undiscovered off, gate 0, one more sietch found in DS:0x27; again, nothing",
    first && !again && s.discovered && s.stage_gate === 0 && sav.u8(SAVE_OFFSETS.rallied_troops) === found0 + 1 && s.status === 0,
    `DS:0x27 ${found0} → ${sav.u8(SAVE_OFFSETS.rallied_troops)}`,
  );
  const fortress = new DuneSave(read(stilgar));
  const f0 = fortress.u8(SAVE_OFFSETS.rallied_troops);
  reveal(fortress, 3); // Arrakeen-Tabr, a fortress
  ok("…a fortress (+8 ≥ 0x20) isn't counted", fortress.sietch(2).discovered && fortress.u8(SAVE_OFFSETS.rallied_troops) === f0);
  const story = new DuneSave(read(stilgar));
  ok("…the sietch that moves the story on (Tuono-Harg, 0x0603) is left to the game", !story.sietch(19 - 1).discovered ? !reveal(story, 19) : true, story.sietch(19 - 1).name);
  const back = new DuneSave(sav.serialize());
  const mem = new GameMemory(back.data);
  ok("…written and read back, the rebuilt game sees it found", back.sietch(CELIMYN_TUEK - 1).discovered && !(location(mem, CELIMYN_TUEK)!.status & 0x80));
  if (["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].every((f) => existsSync(join(GD, f)))) {
    const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
    map.mark(mem);
    const l = location(mem, CELIMYN_TUEK)!;
    const ctx = makeCtx(loadCondit(read(join(GD, "CONDIT.HSQ"))), mem, () => "");
    const entered = enterAt(ctx, map, mem.u16(l.ds + 2), mem.u8(l.ds + 4));
    ok("…landing on it walks into its first room (loc_04002: DS:4 = look 3, room 1)", entered?.n === CELIMYN_TUEK && mem.u16(4) === 0x301, `DS:4 ${mem.u16(4).toString(16)}`);
  } else skip("landing on it", "needs MAP.HSQ, TABLAT.BIN and CONDIT.HSQ");
} else skip("on a save", "needs SampleSave.SAV, ModMe.SAV or Stilgar.SAV");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exit(1);
