/**
 * Phrase voices (engine/voice.ts): the names the game builds for its lines,
 * checked against the 2,284 voices DUNE.DAT lists (gamedata/manifest.txt),
 * and the VOC reading (lip-sync block, FREQ.HSQ's length).
 *
 * Run: npm test   (from web/)
 */
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { hsqDecompress } from "../src/codecs/compression";
import { DuneSave } from "../src/codecs/save";
import { loadTextTable } from "../src/codecs/text";
import { entryPtr, lineAt, type Line } from "../src/engine/lines";
import { GameMemory } from "../src/engine/memory";
import { DEFAULT_LIP_STEP_S, lineVoice, lipAt, lipStep, phrasePages, promptVoice, readVoiceFile, TROOP_LEADER_SPEAKER, voiceBases, voiceNames, voicePlace, voiceVariant } from "../src/engine/voice";
import { decodeMap } from "../src/codecs/map";
import { loadCondit } from "../src/codecs/condit";
import { WorldMap } from "../src/engine/travel";
import { makeCtx, phraseIndex } from "../src/engine/talk";
import { formatString } from "../src/engine/text";
import { askMore, contactTroop, endContact } from "../src/engine/troopTalk";
import { voiceMouth } from "../src/ui/useLineVoice";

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

/** A VOC like the game's voices: 26-byte header, a type-5 lip-sync block, 8-bit PCM. */
function makeVoc(lips: number[], samples: number, rateByte = 0xd3, header = "Creative Voice File\x1a"): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < 20; i++) out.push(header.charCodeAt(i) & 0xff);
  out.push(0x1a, 0x00, 0x0a, 0x01, 0x29, 0x11);
  const lip = [0, 0, ...lips, 0xff];
  out.push(5, lip.length & 0xff, (lip.length >> 8) & 0xff, 0, ...lip);
  const n = samples + 2;
  out.push(1, n & 0xff, (n >> 8) & 0xff, n >> 16, rateByte, 0);
  for (let i = 0; i < samples; i++) out.push(0x80 + ((i & 1) ? 20 : -20));
  out.push(0);
  return Uint8Array.from(out);
}

console.log("Phrase voices (engine/voice.ts):");

// --- the file -------------------------------------------------------------
{
  const v = readVoiceFile(makeVoc([0, 3, 3, 5, 0], 2222))!;
  ok("a voice's type-5 block is its lip-sync bytes (from the third, up to 0xFF)", !!v.lips && [...v.lips].join() === "0,3,3,5,0", v.lips ? [...v.lips].join() : "none");
  ok("its PCM block: 8-bit samples, the rate from its byte (0xD3 = 22,222 Hz)", v.samples.length === 2222 && v.sampleRate === 22222 && Math.abs(v.seconds - 0.1) < 1e-3);
  const odd = readVoiceFile(makeVoc([1], 100, 0xd3, "Sample test to calc "))!;
  ok("the header's text doesn't matter (the game skips 26 bytes)", !!odd && odd.samples.length === 100 && odd.lips?.length === 1);
  ok("not a voice: null", readVoiceFile(new Uint8Array(10)) === null);
  ok("lip-sync value by time: a step each 1/32 of FREQ", lipAt(v.lips, 0) === 0 && lipAt(v.lips, DEFAULT_LIP_STEP_S * 1.5) === 3 && lipAt(v.lips, DEFAULT_LIP_STEP_S * 3.2) === 5 && lipAt(v.lips, 1) === null);
}
if (existsSync(join(GD, "FREQ.HSQ"))) {
  const f = hsqDecompress(read(join(GD, "FREQ.HSQ")));
  const v = readVoiceFile(f)!;
  ok("FREQ.HSQ: the game's test sound, 28,224 samples at 22,222 Hz", v.samples.length === 28224 && v.sampleRate === 22222, `${v.samples.length} @ ${v.sampleRate}`);
  ok("the lip-sync step: FREQ's length / 32 (about 40 ms)", Math.abs(lipStep(f) - DEFAULT_LIP_STEP_S) < 1e-6 && Math.abs(lipStep(f) - 0.0397) < 1e-3, lipStep(f).toFixed(4));
} else skip("FREQ.HSQ", "needs gamedata");

// --- the mouth ------------------------------------------------------------
{
  const step = DEFAULT_LIP_STEP_S;
  const lips = Uint8Array.from([0, 2, 2, 4, 0]);
  const track = { pages: [{ name: "PA/PA001I.VOC", seconds: 5 * step, lips, at: 0 }], startedAt: 1000, ms: 5 * step * 1000, lipStep: step };
  const at = (k: number, prev: ReturnType<typeof voiceMouth>) => voiceMouth(track, 1000 + (k + 0.5) * step * 1000, 4, prev);
  const a0 = at(0, { frame: -1, lip: null });
  const a1 = at(1, a0);
  const a2 = at(2, a1);
  const a3 = at(3, a2);
  const a4 = at(4, a3);
  ok("the mouth rests on 0, takes a frame when the byte changes, keeps it while it doesn't", a0?.frame === -1 && a1?.frame === 0 && a2?.frame === 0 && a3?.frame === 1 && a4?.frame === -1, [a0, a1, a2, a3, a4].map((x) => x?.frame).join());
  ok("after the voice: null (the head rests)", voiceMouth(track, 1000 + track.ms + 1, 4, a4) === null);
  const plain = { ...track, pages: [{ ...track.pages[0], lips: null }] };
  ok("no lip-sync bytes: the frames run in turn for the voice's length", voiceMouth(plain, 1000 + 150, 4, null)?.frame === 1);
}

// --- the names ------------------------------------------------------------
const MANIFEST = join(GD, "manifest.txt");
const SAVE = join(ROOT, "Stilgar.SAV");
if (existsSync(MANIFEST) && existsSync(SAVE) && existsSync(join(GD, "PHRASE11.HSQ"))) {
  const voices = new Set(
    readFileSync(MANIFEST, "latin1")
      .split(/\r?\n/)
      .filter((l) => /\.VOC$/i.test(l) && /^P[A-Z]\\/i.test(l))
      .map((l) => l.toUpperCase().replace(/\\/g, "/")),
  );
  ok("manifest: 2,284 voices", voices.size === 2284, `${voices.size}`);
  const mem = new GameMemory(new DuneSave(read(SAVE)).data);
  const bases = voiceBases(mem);
  ok(
    "DS:0xD7F4 (loc_0CFB9): each character's first phrase − 1, empty entries skipped",
    bases.join(" ") === "0 49 136 201 286 381 0 20 94 139 146 155 173 186 210 242 437",
    bases.join(" "),
  );
  ok("names: P<speaker>\\P<speaker><nnn><I|O>.VOC, the other letter next", voiceNames(bases, 1, 50, "I").join() === "PB/PB001I.VOC,PB/PB001O.VOC" && voiceNames(bases, 0, 1, "O")[0] === "PA/PA001O.VOC");
  ok("the troop leaders (15) share the Fremen's folder and base", voiceNames(bases, 15, 211, "I")[0] === "PO/PO001I.VOC");
  ok("a page or variant adds a letter (page 2 → B, variant 2 on page 2 → D)", voiceNames(bases, 1, 50, "I", 0, 1)[0] === "PB/PB001IB.VOC" && voiceNames(bases, 1, 50, "I", 2, 1)[0] === "PB/PB001ID.VOC");

  const part = { 1: loadTextTable(read(join(GD, "PHRASE11.HSQ"))), 2: loadTextTable(read(join(GD, "PHRASE12.HSQ"))) };
  const command = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
  let lines = 0;
  let found = 0;
  let multi = 0;
  let multiFound = 0;
  let marked = 0;
  let randomFound = 0;
  const missing: string[] = [];
  for (let e = 0; e < 128; e++) {
    const start = entryPtr(mem, e);
    for (let si = start; mem.has(si, 4) && mem.u16(si) !== 0xffff; si += 4) {
      const l = lineAt(mem, e >> 3, e, start, si, false);
      const raw = part[l.part].entries[l.phrase - 1]?.raw ?? null;
      const strings = { command, phrase: part[l.part] };
      lines++;
      const v = lineVoice(mem, l, raw, strings, bases, () => 0);
      // the plain recording (the variant depends on what the line inserts at the time)
      if (voiceNames(bases, l.id, l.phrase, "I").some((n) => voices.has(n))) found++;
      else missing.push(`${e}:${l.phrase}`);
      if (v && v.pages.length > 1) {
        multi++;
        if (v.pages.every((p) => p.some((n) => voices.has(n)))) multiFound++;
      }
      if (l.bytes[0] & 0x10 && raw) {
        marked++;
        // the random pick (no insertion picks): its recordings are there
        const r = voiceVariant(raw, mem, strings, l.bytes[0], () => 3);
        if (r !== 3 || voiceNames(bases, l.id, l.phrase, "I", 3).some((n) => voices.has(n))) randomFound++;
      }
    }
  }
  ok("every character's lines (0–15) have a voice in DUNE.DAT, but the Emperor's first two", found === lines - 2 && missing.join(" ") === "91:156 91:157", `${found}/${lines}; missing ${missing.join(" ")}`);
  ok("lines of several pages: a voice for each page (B, C…)", multi === 38 && multiFound === multi, `${multiFound}/${multi}`);
  ok("lines with byte 0 bit 4 (59): most have recordings B–D for the random pick", marked === 59 && randomFound >= 49, `${randomFound}/${marked}`);
  const demand = part[1].entries[256].raw;
  ok("a number inserted picks the recording: 'in Ï days' from DS:0xCF", voiceVariant(demand, mem, { command, phrase: part[1] }, 0x10, () => 3) === Math.min(8, mem.u8(0xcf)), `${mem.u8(0xcf)}`);
  // "My troop is settled in -. We've been doing <0x84>, <0x85>.": the occupation's string picks (loc_08A3B)
  const m3 = new GameMemory(mem.data.slice());
  const settled = part[2].entries[282].raw;
  const picks = [0x48, 0x1c, 0x1d, 0x20, 0x21, 0x22].map((id) => {
    m3.set16(0x11eb + 2 * 4, id);
    return voiceVariant(settled, m3, { command, phrase: part[2] }, 0x10, () => 3);
  });
  const files = picks.map((v) => voiceNames(bases, 15, 283, "I", v)[0]);
  ok("an occupation inserted (0x84) picks its recording: PO049I, IE, IF, II, IJ, IK", picks.join() === "0,4,5,8,9,10" && files.every((f) => voices.has(f)), files.join(" "));
  ok("a phrase with no codes: one page", phrasePages(Uint8Array.from([0x41, 0x42, 0xff])) === 1 && phrasePages(Uint8Array.from([0x41, 0xfe, 0x42, 0xff])) === 2);

  // inside / outside (@0xA8E1)
  const m2 = new GameMemory(mem.data.slice());
  m2.set8(0xea, 0xff);
  m2.set8(6, 0x80);
  m2.set8(4, 2);
  const inside = voicePlace(m2);
  m2.set8(4, 1);
  const room1 = voicePlace(m2);
  m2.set8(4, 2);
  m2.set8(0xea, 3);
  const visitor = voicePlace(m2);
  m2.set8(0xea, 0xff);
  m2.set8(6, 0x40);
  const out = voicePlace(m2);
  ok("I inside a building (DS:6 = 0x80, not room 1, nobody visiting), else O", inside === "I" && room1 === "O" && visitor === "O" && out === "O", [inside, room1, visitor, out].join(""));

  // the troop leaders on the map screen
  const pr = [0x54, 0x55].map((s) => promptVoice(mem, s, bases));
  ok(
    "map: MOVE TROOP's prompts (COMMAND 0x54 / 0x55) numbered 0x10A + DS:0xD810 past the string (@0x8110): PO15E, PO15F",
    pr.every((v) => v && v.speaker === TROOP_LEADER_SPEAKER && v.pages.length === 1 && voices.has(v.pages[0][0])) && pr[0]!.pages[0][0] === "PO/PO15E" + voicePlace(mem) + ".VOC" && pr[1]!.pages[0][0].startsWith("PO/PO15F"),
    pr.map((v) => v?.pages[0].join("|")).join(" "),
  );
  ok("map: no prompt, no voice", promptVoice(mem, 0, bases) === null);
  if (["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].every((f) => existsSync(join(GD, f)))) {
    const sav = new DuneSave(read(SAVE));
    const m4 = new GameMemory(sav.data);
    const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
    map.mark(m4);
    const numbers = new Map<number, number>();
    const ctx = makeCtx(loadCondit(read(join(GD, "CONDIT.HSQ"))), m4, (l) => formatString(part[l.part].entries[phraseIndex(l)].raw, m4, { command, phrase: part[l.part], numbers }));
    const b4 = voiceBases(m4);
    const said = new Set<string>();
    let voiced = 0;
    let total = 0;
    // each line's voice made as it's said (its variant reads the talk's variables then)
    const voiceOf = (l: Line | null) => {
      if (!l?.text) return;
      total++;
      const v = lineVoice(m4, l, part[l.part].entries[phraseIndex(l)]?.raw ?? null, { command, phrase: part[l.part] }, b4);
      if (l.id === TROOP_LEADER_SPEAKER && v && v.pages.every((p) => voices.has(p[0]))) voiced++;
      if (v) said.add(v.pages.map((p) => p[0].slice(3, -4)).join("+"));
    };
    for (let id = 0; id < 68; id++) {
      const c = contactTroop(ctx, map, id, null, numbers);
      if (!c) continue;
      voiceOf(c.line);
      const more = askMore(ctx, map, c, numbers);
      voiceOf(more.line);
      endContact(ctx, more);
    }
    ok("map: what the troop leaders say in their box (DIALOGUE lines of character 15, \"too far\" too) has its PO voice", total >= 20 && voiced === total && said.size >= 6, `${voiced}/${total}: ${[...said].join(" ")}`);
  } else skip("map: the troop leaders' lines", "needs MAP.HSQ, TABLAT.BIN and CONDIT.HSQ");
} else skip("voice names", "needs gamedata/manifest.txt, Stilgar.SAV and the PHRASE files");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
assert.equal(failed, 0, `${failed} voice test(s) failed`);
console.log("All voice tests passed.\n");
