/**
 * The old testing station at Celimyn-Tuek (engine/station.ts): record 69 of
 * the original's table with rooms of its own, kept in the save. Checked on
 * the sample saves: the bytes it uses are free, the record and layout go in
 * and out cleanly, every room can be reached only through what you do, and
 * each choice changes what it says.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { hsqDecompress } from "../src/codecs/compression";
import { loadCondit } from "../src/codecs/condit";
import { decodeMap } from "../src/codecs/map";
import { type Dir, roomRecordPtr, staticRoomRecord } from "../src/codecs/roomGraph";
import { DuneSave } from "../src/codecs/save";
import { DEFAULT_EVENTS, eventRulesJson, nearestSietch, parseEventRules } from "../src/engine/encounters";
import { tryWalk } from "../src/engine/events";
import { isSietch } from "../src/engine/footMap";
import { GameMemory } from "../src/engine/memory";
import { available, HOME_RECORD, memoryStash, recordNow, recordOf, SLOT, SLOT_DS, slotPlaces } from "../src/engine/spareSlot";
import {
  BLOOM_SECTION,
  copyStation,
  DEFAULT_STATION,
  ensureStation,
  isStation,
  ROOM,
  SIGNS,
  STATION_DS,
  STATION_KIND,
  STATION_POINTER_DS,
  STATION_POINTER_WAS,
  STATION_SIZE,
  stationDo,
  stationFound,
  stationInView,
  stationRecord,
  stationRoom,
  stationRumour,
  stationSeen,
  stationStatus,
  stationVisit,
  type StationChoiceId,
} from "../src/engine/station";
import { makeCtx } from "../src/engine/talk";
import { enterAt, WorldMap } from "../src/engine/travel";
import { location, locations, roomInfo } from "../src/engine/world";
import { SceneFiles } from "../src/engine/scene";
import { hdCharPath, hdSpotsPath } from "../src/game/hdChars";
import { EVENT_KINDS } from "../src/engine/encounters";
import { QUEST_CHARS, VILLAGE_TILES } from "../src/engine/villages";
import { hdEventPath } from "../src/game/hdEvents";
import { hdRoomPath, hdViewPath, parseHdPath, REF_SKY } from "../src/game/hdOverlay";
import {
  agePixels,
  parseStationPath,
  standInSource,
  STATION_SLOTS,
  stationFilesKey,
  stationHdFiles,
  stationPicture,
  stationPicturePath,
  stationPrompt,
  stationScene,
} from "../src/game/hdStation";
import { hdVehiclePath, VEHICLES } from "../src/game/hdVehicles";
import { questCharPath, villageSpotsPath, villageTilePath } from "../src/game/hdVillage";
import { hdTargetOf, indexPlayHd, placePicturePath, placeSpotsPath } from "../src/game/playHd";
import { importProfileEntries, isHdFile } from "../src/game/profiles";
import { keepStation, STATION_POINTER, tellOfStation } from "../src/game/stationLive";
import { TRAIL_CLUES } from "../src/engine/footMap";
import { hdTrailPath } from "../src/game/trailClues";
import { cardLines, kindText } from "../src/game/mapCard";
import { mapInfo } from "../src/engine/mapInfo";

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

console.log("The old testing station (Celimyn-Tuek):");

const R = DEFAULT_STATION;
const deeds = DEFAULT_EVENTS.charisma;
/** always the same draw */
const rng = (v: number) => ({ rand: () => v });

{
  const back = parseEventRules(eventRulesJson(DEFAULT_EVENTS));
  ok("rules: written and read back the same", back.problems.length === 0 && JSON.stringify(back.rules.station) === JSON.stringify(R));
  const p = parseEventRules('{"station": {"on": false, "from": 16, "lasers": [1, 4], "vault": {"bulbs": 20}}}');
  ok("rules: a file's settings", p.problems.length === 0 && !p.rules.station.on && p.rules.station.from === 16 && p.rules.station.lasers[1] === 4 && p.rules.station.vault.bulbs === 20 && p.rules.station.vault.atomics === R.vault.atomics);
  const bad = parseEventRules('{"station": {"on": 1, "from": 255, "krys": [5, 2], "colour": 3, "vault": {"gold": 1}}}');
  ok("rules: wrong settings are reported and left alone", bad.problems.length === 5 && JSON.stringify(bad.rules.station) === JSON.stringify(R) && R.krys[1] === 3, `${bad.problems.length} problems`);
  ok("its layout kind is no place's: the word it uses is a spare one", roomRecordPtr(STATION_KIND, 1) === STATION_POINTER_WAS && STATION_POINTER_DS === 0x1402 && !!staticRoomRecord(STATION_POINTER_WAS));
}

const SAVES = ["Stilgar.SAV", "ModMe.SAV", "SampleSave.SAV", "Stilgar_patched.SAV"].map((f) => join(ROOT, f)).filter(existsSync);
if (existsSync(join(GD, "DIALOGUE.HSQ"))) {
  const len = hsqDecompress(read(join(GD, "DIALOGUE.HSQ"))).length;
  ok("the bytes it uses come after DIALOGUE.HSQ's own, inside what the game saves", 0xaa76 + len === STATION_DS && STATION_DS + STATION_SIZE === 0xaa76 + 0x11f8, `0x${len.toString(16)} bytes`);
} else skip("the bytes after DIALOGUE.HSQ", "DIALOGUE.HSQ not in gamedata/");

const stilgar = join(ROOT, "Stilgar.SAV");
if (!existsSync(stilgar) || !["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].every((f) => existsSync(join(GD, f)))) {
  skip("the station in a save", "Stilgar.SAV, MAP.HSQ, TABLAT.BIN or CONDIT.HSQ missing");
} else {
  const memOf = (f: string) => new GameMemory(new DuneSave(read(f)).data);
  const bytes = (mem: GameMemory) => Uint8Array.from({ length: STATION_SIZE }, (_, i) => mem.u8(STATION_DS + i));
  ok(
    "free in every sample save, and record 69 as the game starts it",
    SAVES.every((f) => {
      const m = memOf(f);
      // (one save has the stage gate changed by hand)
      return bytes(m).every((b) => b === 0) && recordNow(m).every((b, i) => i === 0x0b || b === HOME_RECORD[i]);
    }),
    `${SAVES.length} saves`,
  );

  {
    // in and out
    const sav = new DuneSave(read(stilgar));
    const before = sav.data.slice();
    const mem = new GameMemory(sav.data);
    const put = ensureStation(mem, R, rng(2));
    const again = ensureStation(mem, R, rng(1));
    const changed = [...sav.data.keys()].filter((i) => sav.data[i] !== before[i]);
    const allowed = (ds: number) => ds === SLOT_DS + 8 || ds === SLOT_DS + 0x0b || (ds >= SLOT_DS + 0x14 && ds < SLOT_DS + 0x1b) || (ds >= STATION_DS && ds < STATION_DS + STATION_SIZE);
    const mine = new Set<number>();
    {
      // which file offsets are its bytes: written apart
      const s2 = new DuneSave(read(stilgar));
      const m2 = new GameMemory(s2.data);
      const was = s2.data.slice();
      for (const ds of [SLOT_DS + 8, SLOT_DS + 0x0b, ...Array.from({ length: 7 }, (_, i) => SLOT_DS + 0x14 + i), ...Array.from({ length: STATION_SIZE }, (_, i) => STATION_DS + i)]) if (allowed(ds)) m2.set8(ds, m2.u8(ds) ^ 0xff);
      s2.data.forEach((b, i) => b !== was[i] && mine.add(i));
    }
    ok("switched on: only the record's kind, store and gate and the free bytes change", put && !again && isStation(mem) && !stationFound(mem) && changed.length > 20 && changed.every((i) => mine.has(i)), `${changed.length} bytes`);
    ok("its gate lets the game spot it from the air from the chapter in the rules", mem.u8(SLOT_DS + 0x0b) === R.from && mem.u8(SLOT_DS + 8) === STATION_KIND);
    const saved = new GameMemory(new DuneSave(sav.serialize()).data);
    ok("a save keeps it", isStation(saved) && Buffer.from(bytes(saved)).equals(Buffer.from(bytes(mem))));
    ensureStation(mem, { ...R, on: false });
    ok("switched off: Celimyn-Tuek as it was", Buffer.from(recordNow(mem)).equals(Buffer.from(HOME_RECORD)) && !isStation(mem));
    // the moving sietch lends the record and brings it back
    const m3 = memOf(stilgar);
    ensureStation(m3, R, rng(0));
    const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
    const home = slotPlaces(m3, map, null, [], (rec) => stationRecord(rec, R)).list[0];
    const plain = slotPlaces(m3, map, null, []).list[0];
    const stash = memoryStash();
    stash.put("home", m3.u16(2), HOME_RECORD);
    m3.set8(0x2a, R.from - 1);
    const early = available(m3, home, recordOf(home, stash, m3.u16(2)));
    m3.set8(0x2a, R.from);
    ok(
      "the moving sietch: its record comes back as the station, and can be spotted from its chapter on",
      recordOf(home, stash, m3.u16(2))[8] === STATION_KIND && !early && available(m3, home, recordOf(home, stash, m3.u16(2))) && !available(m3, plain, recordOf(plain, stash, m3.u16(2))),
    );
    // lent to another place: left alone
    const m4 = memOf(stilgar);
    m4.set8(SLOT_DS, 3);
    ok("a record lent to another place isn't touched", !ensureStation(m4, R) && m4.u8(SLOT_DS + 8) === HOME_RECORD[8] && !stationInView(m4));
    // the Harkonnens
    const m5 = memOf(stilgar);
    ensureStation(m5, R, rng(3));
    m5.set8(SLOT_DS + 0x0a, 0);
    m5.set8(STATION_DS + 3 + 45, 1); // the generator runs
    m5.set8(SLOT_DS + 8, 0x2f);
    const held = !ensureStation(m5, R) && !isStation(m5) && m5.u8(SLOT_DS + 8) === 0x2f;
    m5.set8(SLOT_DS + 8, 7);
    ok("taken by the Harkonnens it's their fortress; won back, the station as you left it", held && ensureStation(m5, R) && isStation(m5) && (m5.u8(STATION_DS + 3 + 45) & 1) === 1);
  }

  const condit = loadCondit(read(join(GD, "CONDIT.HSQ")));
  const freshMap = () => new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
  /** the station found and entered, with the vault's sign `sign` */
  const inside = (sign = 1) => {
    const mem = memOf(stilgar);
    ensureStation(mem, R, rng(sign));
    mem.set8(0x2a, R.from);
    const m = freshMap();
    m.mark(mem);
    const l = location(mem, SLOT)!;
    const ctx = makeCtx(condit, mem, () => "");
    enterAt(ctx, m, mem.u16(l.ds + 2), (mem.u16(l.ds + 4) << 16) >> 16);
    // nobody follows: their lines would hold the walk up
    return { mem, map: m };
  };
  const go = (mem: GameMemory, ...dirs: Dir[]) => {
    for (const d of dirs) tryWalk(condit, mem, d, () => "");
    return stationRoom(mem);
  };
  const act = (mem: GameMemory, id: StationChoiceId, v = 0) => stationDo(mem, R, id, deeds, rng(v));
  const visit = (mem: GameMemory) => stationVisit(mem, R)!;
  const choice = (mem: GameMemory, id: StationChoiceId) => visit(mem).choices.find((c) => c.id === id);
  const sum = (mem: GameMemory, off: number) => locations(mem).filter((l) => l.n !== SLOT).reduce((a, l) => a + mem.u8(l.ds + off), 0);

  {
    const { mem, map } = inside();
    ok("walked into from the desert: at its door, and on your map", stationRoom(mem) === 1 && stationFound(mem) && stationInView(mem) && stationVisit(mem, R) === null, `room ${stationRoom(mem)}`);
    ok("the gate hall is up from the door, as in a sietch", go(mem, "up") === ROOM.gate && visit(mem).first && /iron/.test(visit(mem).text));
    stationSeen(mem, ROOM.gate);
    ok("its page opens by itself only once", !visit(mem).first && !/testing stations/.test(visit(mem).text));
    // the closed doors
    ok("no power: the steel door leads back into the gate hall, with its arrow", go(mem, "up") === ROOM.gate && roomInfo(mem)!.ways.up.kind === "room");
    ok("the quarters are to the left, the cistern up from them, and back", go(mem, "left") === ROOM.quarters && go(mem, "up") === ROOM.cistern && go(mem, "down") === ROOM.quarters && go(mem, "right") === ROOM.gate);
    ok("the hangar is to the right, and back", go(mem, "right") === ROOM.hangar && go(mem, "left") === ROOM.gate);
    ok("down is out again", go(mem, "down") === ROOM.outside);
    ok("quests and gifts don't take it for a sietch", nearestSietch(mem, map, (l) => l.n === SLOT) === null && !isSietch(location(mem, SLOT)!));
  }

  {
    // the whole way through
    const { mem } = inside(1);
    const cell = (off: number) => sum(mem, off);
    go(mem, "up", "right");
    ok("in the hangar", stationRoom(mem) === ROOM.hangar);
    const near = locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT && !(l.status & 0x80));
    for (const l of near) mem.set8(l.ds + 0x14, 0);
    const noH = choice(mem, "harvester")!;
    ok("no harvester to spare: the choice says why", !!noH.blocked && /harvester to spare/.test(noH.blocked) && /spare/.test(act(mem, "harvester")) && !!choice(mem, "harvester"));
    for (const l of near) mem.set8(l.ds + 0x14, 9);
    const mended0 = choice(mem, "mend")!;
    const h0 = cell(0x14);
    const t = act(mem, "harvester");
    ok("a harvester's cell starts the generator: one harvester fewer, the steel door open", /generator/.test(t) && cell(0x14) === h0 - 1 && !choice(mem, "harvester") && !choice(mem, "orni") && !!mended0.blocked);
    mem.set16(0xa0, 49);
    const poor = !!choice(mem, "mend")!.blocked;
    mem.set16(0xa0, 60);
    act(mem, "mend");
    ok("the old ornithopter: 500 kg of parts, and it's parked outside", poor && mem.u16(0xa0) === 10 && mem.u8(SLOT_DS + 0x15) === 1 && !choice(mem, "mend"));
    stationSeen(mem, ROOM.hangar);
    // the quarters
    go(mem, "left", "left");
    const log = act(mem, "log");
    ok("the logbook's last page gives the vault's sign as a riddle", log.includes(SIGNS[1].log) && !/mouse/i.test(SIGNS[1].log));
    const [l0, k0] = [cell(0x17), cell(0x16)];
    act(mem, "crates");
    ok("the crates: laser guns and krys knives for the closest sietch, once", cell(0x17) - l0 === R.lasers[0] && cell(0x16) - k0 === R.krys[0] && !choice(mem, "crates"));
    // the cistern
    go(mem, "up");
    for (const l of near) mem.set8(l.ds + 0x1b, 0);
    const traps = near.filter((l) => l.status & 0x20);
    const pumped = act(mem, "pump");
    ok(
      "the pump: water for the two closest wind-traps, then it has to settle",
      traps.length >= 2 && near.reduce((a, l) => a + mem.u8(l.ds + 0x1b), 0) === 2 * R.water[0] && /→ 20/.test(pumped) && /again in 3 days/.test(choice(mem, "pump")!.blocked ?? "") && /settle/.test(choice(mem, "garden")!.blocked ?? ""),
      `${traps.length} wind-traps`,
    );
    mem.set16(2, mem.u16(2) + R.pump * 16);
    ok("the second pipe runs nowhere until the garden is found", !choice(mem, "pump")!.blocked && /wall/.test(choice(mem, "garden")!.blocked ?? ""));
    // the gallery
    ok("with power the gallery is up from the gate hall", go(mem, "down", "right", "up") === ROOM.gallery);
    ok("the hunter-seeker keeps both doors", go(mem, "up") === ROOM.gallery && go(mem, "right") === ROOM.gallery && visit(mem).choices.map((c) => c.id).join() === "still,catch,run");
    act(mem, "run");
    const awake = visit(mem).choices.every((c) => /tomorrow/.test(c.blocked ?? ""));
    mem.set16(2, mem.u16(2) + 16);
    const drank = mem.u8(0x0a) & 2;
    mem.set8(0x0a, mem.u8(0x0a) & ~2);
    act(mem, "catch", 0);
    const missed = !!visit(mem).choices[0].blocked;
    mem.set16(2, mem.u16(2) + 16);
    ok("running or a slow hand: it's awake until the next day", awake && missed && !visit(mem).choices[0].blocked);
    const c0 = mem.u8(0x29);
    const caught = act(mem, "catch", 0x100);
    ok("caught by hand: the way is open and the Fremen hear of it", /open/.test(caught) && mem.u8(0x29) === Math.min(0xc8, c0 + deeds.seeker) && visit(mem).choices.map((c) => c.id).join() === "hand,mouse,worm,thorn");
    if (drank) mem.set8(0x0a, mem.u8(0x0a) | 2);
    act(mem, "worm");
    const jammed = visit(mem).choices.every((c) => /jammed/.test(c.blocked ?? "")) && go(mem, "right") === ROOM.gallery;
    mem.set16(2, mem.u16(2) + R.jam * 16);
    act(mem, "mouse");
    ok("the vault: a wrong sign jams the dial for 2 days, the right one opens it", jammed && visit(mem).choices.length === 0 && go(mem, "right") === ROOM.vault);
    const b0 = cell(0x1a);
    act(mem, "bulbs");
    ok(
      "one crate only: then the vault shuts for good behind you",
      cell(0x1a) === b0 + R.vault.bulbs && visit(mem).choices.length === 0 && act(mem, "atomics") === "" && go(mem, "left") === ROOM.gallery && go(mem, "right") === ROOM.gallery,
    );
    // the weather room and the garden
    ok("the weather room is up from the gallery, its shutter down", go(mem, "up") === ROOM.weather && go(mem, "right") === ROOM.weather);
    act(mem, "shutter");
    ok("the shutter up, the garden is on the right", go(mem, "right") === ROOM.garden && roomInfo(mem)!.sectionByte === 0x76 && /0 of 3/.test(visit(mem).text));
    go(mem, "left", "down", "down", "left", "up");
    const g0 = mem.u8(0x29);
    for (let i = 0; i < R.waterings; i++) {
      act(mem, "garden");
      mem.set16(2, mem.u16(2) + R.pump * 16);
    }
    ok("three waterings and it blooms: another picture, and the Fremen hear of it", mem.u8(0x29) === Math.min(0xc8, g0 + deeds.garden) && /all the water/.test(choice(mem, "garden")!.blocked ?? ""));
    go(mem, "down", "right", "up", "up", "right");
    const s0 = cell(0x1a);
    act(mem, "seeds");
    ok("in flower: seedlings every 4 days", roomInfo(mem)!.sectionByte === BLOOM_SECTION && cell(0x1a) === s0 + R.bulbs[0] && /again in 4 days/.test(choice(mem, "seeds")!.blocked ?? ""));
    ok("the map's line says what's ready", stationStatus(mem, R) === "pump ready, weather room ready, seedlings in 4 days", stationStatus(mem, R) ?? "");
    // the weather room's two uses
    go(mem, "left");
    const f = locations(mem).find((l) => l.kind >= 0x28 && !(l.status & 0x88));
    const storm = choice(mem, "storm")!;
    if (f && !storm.blocked) {
      const before = mem.u16(0xac);
      const troops = () => Array.from({ length: 68 }, (_, i) => mem.u8(0x8aa + 27 * i + 0x1a)).reduce((a, b) => a + b, 0);
      const t0 = troops();
      const said = act(mem, "storm", 0);
      ok("a storm over the closest fortress buries a share of its men", troops() < t0 && /men\)/.test(said) && !!choice(mem, "sands")!.blocked, `${t0 - troops()} men, ${before}`);
    } else skip("a storm over a fortress", `no fortress on Stilgar.SAV's map (${storm.blocked})`);
    mem.set16(2, mem.u16(2) + R.weather * 16);
    for (const l of near.slice(0, 5)) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) & ~0x40);
    const un = () => locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT && !(l.status & 0xc0)).length;
    const u0 = un();
    act(mem, "sands");
    ok("reading the sands prospects the three closest sietches", u0 - un() === 3, `${u0} → ${un()}`);
    ok("every choice fits the game's menu", ["READ THE LOGBOOK", "PUMP IT TO THE SIETCHES", "MEND THE OLD ORNITHOPTER", "SNATCH IT OUT OF THE AIR"].every((x) => x.length <= 26));
  }

  {
    // every sign opens with its own riddle only
    let right = 0;
    for (let s = 0; s < 4; s++)
      for (const [i, sign] of SIGNS.entries()) {
        const { mem } = inside(s);
        go(mem, "up", "right");
        for (const l of locations(mem)) if (l.kind < 0x20 && l.n !== SLOT) mem.set8(l.ds + 0x14, 9);
        act(mem, "harvester");
        go(mem, "left", "up");
        act(mem, "still");
        act(mem, sign.id);
        if ((go(mem, "right") === ROOM.vault) === (i === s)) right++;
      }
    ok("the vault's sign is one of four, and only that one opens it", right === 16);
  }

  {
    const mem = memOf(stilgar);
    ensureStation(mem, R, rng(0));
    mem.set8(0x2a, R.from - 1);
    const early = stationRumour(mem, R);
    mem.set8(0x2a, R.from);
    const n0 = mem.u8(0x27);
    const told = stationRumour(mem, R);
    ok("people in the desert tell of it from its chapter on, once", early === "" && /rust/.test(told) && stationFound(mem) && mem.u8(0x27) === n0 + 1 && stationRumour(mem, R) === "" && stationStatus(mem, R) === "not explored yet");
    const quiet = memOf(stilgar);
    const off = copyStation(R);
    off.rumour = false;
    ensureStation(quiet, off, rng(0));
    quiet.set8(0x2a, 0xc8);
    ok("rumours off: only from the air or on foot", stationRumour(quiet, off) === "" && !stationFound(quiet));
  }
}

// ---- its pictures (game/hdStation.ts) -------------------------------------
{
  const blob = (n: number) => new Blob([new Uint8Array(n)]);
  const f = (path: string, n = 1) => ({ path, blob: blob(n) });
  ok(
    "a path for every picture, read back",
    STATION_SLOTS.length === 12 &&
      STATION_SLOTS.every((s) => ["PNG", "jpeg", "webp"].every((e) => {
        const p = parseStationPath(stationPicturePath(s.slot, e));
        return p?.slot === s.slot && !p.spots && p.sky === (s.views ? REF_SKY : null);
      })) &&
      parseStationPath("HD/STATION/ATTIC.PNG") === null &&
      parseStationPath("HD/STATION/GATE@09.PNG") === null,
  );
  // each room's picture goes over the cave its record names, and only one does
  const rooms = STATION_SLOTS.filter((s) => s.section !== null);
  ok("each indoor picture goes over a cave of its own", rooms.length === 9 && new Set(rooms.map((s) => s.section)).size === 9);
  ok(
    "every prompt says what the room shows and where its ways on are",
    STATION_SLOTS.every((s) => {
      const t = stationPrompt(s.slot);
      return t.includes(s.about) && t.includes(s.ways) && !/undefined|null/.test(t);
    }),
  );

  const own = [f("HD/STATION/DOOR@09.PNG", 11), f("HD/STATION/NEAR@09.PNG", 12), f("HD/STATION/GATE.PNG", 13)];
  const sietch = [f(hdViewPath("DS0", REF_SKY), 21), f(hdViewPath("DS3", REF_SKY), 22), f(hdViewPath("DN24", REF_SKY), 23), f(hdRoomPath("SIET", 0x73), 24), f(hdRoomPath("SIET", 0x72), 25), f(hdRoomPath("PALACE", 0x5e), 26), f(hdCharPath(3), 27)];
  const madeFrom: string[] = [];
  const set = await stationHdFiles([...own, ...sietch], async (src, slot) => {
    madeFrom.push(`${slot}<${src.path}`);
    return blob(99);
  });
  const sizeAt = (id: string) => set.filter((x) => parseHdPath(x.path)?.id === id).map((x) => x.blob.size).join();
  ok("its own pictures take the names the game knows: the door over DS0, close by over DS1 and DS2, the gate hall over its cave", sizeAt("view/DS0") === "11" && sizeAt("view/DS1") === "12" && sizeAt("view/DS2") === "12" && sizeAt("room/SIET/0x73") === "13");
  ok("not painted from afar: the profile's sietch from there", sizeAt("view/DS3") === "22" && sizeAt("view/DS4") === "");
  ok("a room not painted takes the room that stands in, never the sietch's cave", sizeAt("room/SIET/0x72") === "99" && madeFrom.join() === `QUARTERS<${hdRoomPath("PALACE", 0x5e)}`, madeFrom.join());
  ok("the desert, the characters stay; other rooms don't", sizeAt("view/DN24") === "23" && set.some((x) => x.path === hdCharPath(3)) && !set.some((x) => x.path.includes("PALACE")));
  ok("only its views are recoloured by height", set.filter((x) => x.band).map((x) => x.blob.size).sort().join() === "11,12,12");
  ok("the set is made again when a picture changes, not for other files", stationFilesKey([...own, ...sietch]) !== stationFilesKey([...sietch, f("HD/STATION/GATE.PNG", 14)]) && stationFilesKey(own) === stationFilesKey([...own, f("WORLD/EVENTS.JSON", 5)]));
  ok("a slot's own picture is found, its stand-in only when the profile has it", stationPicture(own, "GATE")?.blob.size === 13 && stationPicture(own, "VAULT") === null && standInSource(sietch, "VAULT") === null && standInSource(sietch, "QUARTERS")?.blob.size === 26);

  const px = new Uint8ClampedArray([200, 40, 40, 255, 40, 200, 40, 255]);
  agePixels(px, 2, 1, { colour: 0, light: 0.5, tint: [1, 1, 1] });
  ok("a stand-in is drained and darkened, its transparency kept", px[0] === px[1] && px[1] === px[2] && px[0] < 60 && px[3] === 255 && px[4] === px[5]);

  const sheets = ["SIET.SAL", "SIET1.HSQ", "PERS.HSQ", "SKYDN.HSQ", "DS0.HSQ", "DS1.HSQ", "DS3.HSQ"];
  if (!sheets.every((n) => existsSync(join(GD, n)))) skip("what the game draws at each slot", "gamedata not found");
  else {
    const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
    const ids: string[] = [];
    for (const s of STATION_SLOTS) {
      const scene = await stationScene(files, s.slot, 6);
      ids.push(scene && !scene.missing.length ? hdTargetOf(scene)!.id : "none");
    }
    const want = STATION_SLOTS.map((s) => (s.views ? `view/${s.views[0]}` : `room/SIET/0x${s.section!.toString(16).toUpperCase()}`));
    ok("in each room the game draws the cave the picture goes over", ids.join() === want.join(), ids.join(" "));
    const index = indexPlayHd(set);
    ok("the Play tab finds the door's picture, marked for the height recolour", !!index.pictures.get("view/DS0")?.some((g) => g.file.band));
  }
}

// ---- packs keep every HD file (game/profiles.ts) --------------------------
{
  const paths = [
    hdRoomPath("PALACE", 0x61),
    hdRoomPath("PALACE", 0x4b, "PNG", REF_SKY),
    hdSpotsPath("PALACE", 0x61),
    hdViewPath("DS1", REF_SKY),
    ...Array.from({ length: 19 }, (_, i) => hdCharPath(i)),
    ...EVENT_KINDS.map((k) => hdEventPath(k)),
    ...[1, 2, 3, 4, 5].map((n) => hdEventPath("botanists", "PNG", n)),
    ...(["dunes", "green"] as const).flatMap((ph) => TRAIL_CLUES[ph].map((k) => hdTrailPath(ph, k))),
    ...VEHICLES.map((v) => hdVehiclePath(v.kind)),
    ...VILLAGE_TILES.flatMap((t) => [1, 6].flatMap((n) => [villageTilePath(n, t.tile), villageSpotsPath(n, t.tile)])),
    ...QUEST_CHARS.map((c) => questCharPath(c.id)),
    placePicturePath("DEEP_WELL", 3),
    placePicturePath("DEEP_WELL", 1, "PNG", REF_SKY),
    placeSpotsPath("DEEP_WELL", 3),
    ...STATION_SLOTS.map((s) => stationPicturePath(s.slot)),
  ];
  const lost = paths.filter((p) => !isHdFile(p));
  ok("Packs keep every HD file: each kind the studio writes is known", !lost.length, lost.length ? `lost: ${lost.join(" ")}` : `${paths.length} paths`);
  ok("…and nothing else", ["HD/STATION/README.TXT", "HD/EVENT/NOTES.MD", "HD/OTHER/X.PNG", "SAL/PALACE.PNG"].every((p) => !isHdFile(p)));
  const pack = await importProfileEntries(paths.map((p) => ({ path: `mypack/${p}`, blob: new Blob(["x"]) })), "mypack");
  const kept = new Set(pack.files.map((x) => x.path.toUpperCase()));
  ok("a pack loaded from its folder has them all, under their folders", paths.every((p) => kept.has(p.toUpperCase())) && pack.files.length === paths.length, `${pack.files.length} of ${paths.length}`);
}

// ---- in the running original (game/stationLive.ts) ------------------------
{
  const save = join(ROOT, "Stilgar.SAV");
  if (!existsSync(save)) skip("the station in the running original", "Stilgar.SAV not found");
  else {
    const R = DEFAULT_STATION;
    const fresh = () => new GameMemory(new DuneSave(read(save)).data);
    /** A stand-in for the program's memory: what's written to it, in order. */
    const fake = (fail = -1) => {
      const wrote: [number, number][] = [];
      let n = 0;
      const put = (off: number, size: number) => {
        if (n++ === fail) return false;
        wrote.push([off, size]);
        return true;
      };
      return {
        wrote,
        write: async (off: number, b: Uint8Array) => put(off, b.length),
        writeDiff: async (_a: GameMemory, _b: GameMemory, off: number, size: number) => put(off, size),
        writeChanges: async () => (put(-1, 0) ? 1 : -1),
      };
    };
    const offs = (l: { wrote: [number, number][] }) => l.wrote.map((w) => w[0].toString(16)).join();
    const order = [STATION_DS, STATION_POINTER_DS, SLOT_DS].map((x) => x.toString(16)).join();
    {
      const l = fake();
      const mem = fresh();
      const v = await keepStation(l, mem, STATION_POINTER_WAS, R);
      ok("put in: the rooms, then the word that points at them, then the record", v.on && !v.found && !v.inView && v.off === null && offs(l) === order, offs(l));
      const again = fake();
      await keepStation(again, mem, STATION_POINTER, R);
      ok("nothing is written while it's as it should be", again.wrote.length === 0);
      const reloaded = fake();
      await keepStation(reloaded, mem, STATION_POINTER_WAS, R);
      ok("a save with the station in it, opened later: only the word", offs(reloaded) === STATION_POINTER_DS.toString(16));
      const gone = fake();
      const off = copyStation(R);
      off.on = false;
      const w = await keepStation(gone, mem, STATION_POINTER, off);
      ok("switched off: the record, then the original's word", !w.on && offs(gone) === [SLOT_DS, STATION_POINTER_DS].map((x) => x.toString(16)).join() && mem.u8(SLOT_DS + 8) === HOME_RECORD[8]);
    }
    {
      const l = fake();
      const mem = fresh();
      const v = await keepStation(l, mem, 0x1234, R);
      ok("another version of the game: nothing is written, and it says so", !v.on && l.wrote.length === 0 && /not this version/.test(v.off ?? "") && !isStation(mem));
    }
    {
      const l = fake(1);
      const v = await keepStation(l, fresh(), STATION_POINTER_WAS, R);
      ok("the word couldn't be written: the record isn't either, so nobody walks into missing rooms", !v.on && offs(l) === STATION_DS.toString(16));
    }
    {
      const mem = fresh();
      await keepStation(fake(), mem, STATION_POINTER_WAS, R);
      mem.set8(0x2a, R.from);
      const card = (station: string | null) => {
        const info = mapInfo(mem, null, { station });
        const p = info.places.find((x) => x.place.ds === SLOT_DS);
        return p ? { kind: kindText(p), text: cardLines(p, info).flatMap((l) => l.map((i) => (i as { s?: string }).s ?? "")).join("|") } : null;
      };
      const hidden = card(stationStatus(mem, R));
      ok("told of it in the desert: written, once", /rust/.test(await tellOfStation(fake(), mem, R)) && (await tellOfStation(fake(), mem, R)) === "");
      const shown = card(stationStatus(mem, R));
      ok("the map's card: nothing before it's found, then a station with what's ready there", hidden === null && shown?.kind === "station" && shown.text.includes("Not explored yet."), JSON.stringify(shown));
      ok("no other place is one", mapInfo(mem, null, { station: "x" }).places.filter((x) => x.station !== null).length === 1);
    }
  }
}

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
if (failed) process.exit(1);
