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
  STATION_VERSION,
  stationDo,
  stationFound,
  stationInView,
  stationRecord,
  stationRoom,
  stationRumour,
  stationSeen,
  stationState,
  stationStatus,
  hasPlan,
  stationVisit,
  stationWalked,
  type StationChoiceId,
} from "../src/engine/station";
import { dripsHere } from "../src/engine/music";
import { FINDS, MOUSE_WAY } from "../src/engine/stationWest";
import { keepFind, robotState, squaresTo, type StationWorld } from "../src/engine/robot";
import { type QuestLog as QuestLogType, parseSpotKey, QuestLog, spotShown } from "../src/engine/footMap";
import { footMapNow, spotsNow } from "../src/engine/encounters";
import { FootMaps } from "../src/engine/footMap";
import { isDeepRoom, isWestRoom, opensLater, F2_MAIN, raise2, raiseWest, roomsNextTo, STATION_NEW_ROOMS, STATION_PLAN, STATION_ROOMS, STATION_ROOMS_DS, STATION_ROOMS_FREE, stationPlan, stationRoomRecord, stationRoomTable, W_AIR, W_BEDS, W_GUNS, W_HALL, W_MASTS, W_TOWER } from "../src/engine/stationLayout";
import { trainable } from "../src/engine/council";
import { loadSpriteFile } from "../src/codecs/sprite";
import { mapMarkers, type MapMarker } from "../src/engine/globe";
import { STATION_FIGURE } from "../src/engine/stationLayout";
import { GameTablat, MAP_VIEW } from "../src/game/globeRender";
import { drawMapScreen, globePalette, SheetArt } from "../src/game/globeScreen";
import { putStationFigure } from "../src/game/stationFigure";
import { bindWorld, passHours } from "../src/engine/hourly";
import { applyJob, sendTroop } from "../src/engine/troopWork";
import { makeCtx } from "../src/engine/talk";
import { enterAt, WorldMap } from "../src/engine/travel";
import { location, locations, roomInfo, roomSeating } from "../src/engine/world";
import { SceneFiles } from "../src/engine/scene";
import { gatewayFrom, leadsOn, spotAt, stationSpots } from "../src/engine/stationSpots";
import { atlasKey, hdCharPath, hdSpotsPath, packAtlas, parseSpots, spotKey } from "../src/game/hdChars";
import { EVENT_KINDS } from "../src/engine/encounters";
import { QUEST_CHARS, VILLAGE_TILES } from "../src/engine/villages";
import { hdEventPath } from "../src/game/hdEvents";
import { hdRoomPath, hdViewPath, parseHdPath, REF_SKY } from "../src/game/hdOverlay";
import {
  agePixels,
  lightPixels,
  lookFor,
  NEW_LOOK,
  parseStationPath,
  slotNow,
  pictureFor,
  slotOf,
  slotShown,
  standInSource,
  stationAddPrompt,
  STATION_MAIN,
  STATION_SLOTS,
  stationFilesKey,
  stationHdFiles,
  stationPicture,
  stationPicturePath,
  stationPrompt,
  stationScene,
  stationSlot,
  stepSource,
  zoomRect,
  type StationFile,
  type StationLook,
  type StationSlotInfo,
} from "../src/game/hdStation";
import { hdVehiclePath, VEHICLES } from "../src/game/hdVehicles";
import { questCharPath, villageSpotsPath, villageTilePath } from "../src/game/hdVillage";
import { hdTargetOf, indexPlayHd, placePicturePath, placeSpotsPath } from "../src/game/playHd";
import { importProfileEntries, isHdFile } from "../src/game/profiles";
import { keepStation, openDoors, STATION_POINTER, STATION_RANGES, tellOfStation, workRooms } from "../src/game/stationLive";
import { roomsWork, U_DRILL, U_MESS } from "../src/engine/stationUse";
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
/** what people open: open here (test/stationGates.test.ts is about opening it) */
const GATES = W_HALL | W_TOWER | W_GUNS | W_MASTS | W_BEDS | W_AIR;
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
    ok("switched on: only the record's kind, store and gate and the free bytes change", put && !again && isStation(mem) && !stationFound(mem) && changed.length > 5 && changed.every((i) => mine.has(i)), `${changed.length} bytes`);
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
    m5.set8(STATION_DS + 3 + 80, 1); // the generator runs
    m5.set8(SLOT_DS + 8, 0x2f);
    const held = !ensureStation(m5, R) && !isStation(m5) && m5.u8(SLOT_DS + 8) === 0x2f;
    m5.set8(SLOT_DS + 8, 7);
    ok("taken by the Harkonnens it's their fortress; won back, the station as you left it", held && ensureStation(m5, R) && isStation(m5) && (m5.u8(STATION_DS + 3 + 80) & 1) === 1);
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
    raiseWest(mem, GATES);
    return { mem, map: m };
  };
  const go = (mem: GameMemory, ...dirs: Dir[]) => {
    for (const d of dirs) tryWalk(condit, mem, d, () => "");
    return stationRoom(mem);
  };
  /** the shortest way through the rooms that are open now */
  const walkTo = (mem: GameMemory, to: number) => {
    const from = stationRoom(mem)!;
    const ways = new Map<number, Dir[]>([[from, []]]);
    for (const room of ways.keys())
      (["up", "right", "down", "left"] as const).forEach((d, i) => {
        const next = stationRoomRecord(mem, room)![1 + i];
        if (next > 1 && next <= STATION_ROOMS && !ways.has(next)) ways.set(next, [...ways.get(room)!, d]);
      });
    const way = ways.get(to);
    return way ? go(mem, ...way) : null;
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
    ok("the corridor is to the left, the quarters at its end, and back", go(mem, "left") === ROOM.corridor && go(mem, "left") === ROOM.quarters && go(mem, "up") === ROOM.quarters && go(mem, "right", "right") === ROOM.gate);
    ok("the hangar is to the right, the cistern down from it, and back", go(mem, "right") === ROOM.hangar && go(mem, "down") === ROOM.cistern && go(mem, "up") === ROOM.hangar && go(mem, "left") === ROOM.gate);
    ok(
      "the game's rings and drips (its room 4) are over the cistern's water and nowhere else, its troops (room 2) in the quarters",
      Array.from({ length: STATION_ROOMS }, (_, i) => i + 1).every((r) => (mem.set8(4, r), dripsHere(mem) === (r === ROOM.cistern))) && (mem.set8(4, ROOM.gate), ROOM.quarters === 2) && roomInfo((mem.set8(4, ROOM.cistern), mem))!.sectionByte === 0x7d,
    );
    mem.set8(4, ROOM.gate);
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
    go(mem, "left", "left", "left");
    const log = act(mem, "log");
    ok("the logbook's last page gives the vault's sign as a riddle", log.includes(SIGNS[1].log) && !/mouse/i.test(SIGNS[1].log));
    const [l0, k0] = [cell(0x17), cell(0x16)];
    act(mem, "crates");
    ok("the crates: laser guns and krys knives for the closest sietch, once", cell(0x17) - l0 === R.lasers[0] && cell(0x16) - k0 === R.krys[0] && !choice(mem, "crates"));
    // the cistern
    walkTo(mem, ROOM.cistern);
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
    ok("with power the gallery is up from the gate hall", go(mem, "up", "left", "up") === ROOM.gallery);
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
    ok("caught by hand: the way is open and the Fremen hear of it", /open/.test(caught) && mem.u8(0x29) === Math.min(0xc8, c0 + deeds.seeker) && visit(mem).choices.map((c) => c.id).join() === "hand,mouse,worm,thorn,knock");
    if (drank) mem.set8(0x0a, mem.u8(0x0a) | 2);
    act(mem, "worm");
    const jammed = visit(mem).choices.slice(0, 4).every((c) => /jammed/.test(c.blocked ?? "")) && go(mem, "right") === ROOM.gallery;
    mem.set16(2, mem.u16(2) + R.jam * 16);
    act(mem, "mouse");
    ok("the vault: a wrong sign jams the dial for 2 days, the right one opens it", jammed && visit(mem).choices.map((c) => c.id).join() === "knock" && go(mem, "right") === ROOM.vault);
    const b0 = cell(0x1a);
    act(mem, "bulbs");
    ok(
      "one crate only: then the vault shuts for good behind you",
      cell(0x1a) === b0 + R.vault.bulbs && visit(mem).choices.length === 0 && act(mem, "atomics") === "" && go(mem, "left") === ROOM.gallery && go(mem, "right") === ROOM.gallery,
    );
    // the weather room and the garden
    ok("the weather room is up the stairs from the hangar, its shutter down", go(mem, "down", "right", "right") === ROOM.weather && go(mem, "right") === ROOM.weather);
    act(mem, "shutter");
    ok("the shutter up, the garden is on the right", go(mem, "right") === ROOM.garden && roomInfo(mem)!.sectionByte === 0x76 && /second pipe down in the cistern/.test(visit(mem).text));
    walkTo(mem, ROOM.cistern);
    const g0 = mem.u8(0x29);
    const grows = [stationState(mem)!];
    for (let i = 0; i < R.waterings; i++) {
      act(mem, "garden");
      mem.set16(2, mem.u16(2) + R.pump * 16);
      grows.push(stationState(mem)!);
    }
    ok("the garden between the first watering and the last: something's coming up", grows.map((s) => (s.bloom ? "flower" : s.growing ? "growing" : "dead")).join() === "dead,growing,growing,flower");
    ok("three waterings and it blooms: another picture, and the Fremen hear of it", mem.u8(0x29) === Math.min(0xc8, g0 + deeds.garden) && /all the water/.test(choice(mem, "garden")!.blocked ?? ""));
    walkTo(mem, ROOM.garden);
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
      ok("a storm over the closest fortress buries a share of its men", troops() < t0 && /of its \d+ Harkonnens/.test(said) && !!choice(mem, "sands")!.blocked, `${t0 - troops()} men, ${before}`);
    } else skip("a storm over a fortress", `no fortress on Stilgar.SAV's map (${storm.blocked})`);
    mem.set16(2, mem.u16(2) + R.weather * 16);
    for (const l of near.slice(0, 5)) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) & ~0x40);
    const un = () => locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT && !(l.status & 0xc0)).length;
    const u0 = un();
    act(mem, "sands");
    ok("reading the sands prospects the three closest sietches", u0 - un() === 3, `${u0} → ${un()}`);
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

  // ---- down the shaft ------------------------------------------------------
  /** the station opened as far as the gallery (the seeker gone), Paul in the gallery */
  /** the generator running, the seeker gone and, with `main`, the main line coupled: the way to the shaft */
  const deep = (main = true) => {
    const { mem, map } = inside(1);
    for (const l of locations(mem)) if (l.kind < 0x20 && l.n !== SLOT) mem.set8(l.ds + 0x14, 9);
    // nobody with him, before the Water of Life, unless a check says so
    for (let i = 0; i < 16; i++) mem.set8(0xfd8 + 16 * i + 0x0f, mem.u8(0xfd8 + 16 * i + 0x0f) & ~0x40);
    mem.set8(0x0a, mem.u8(0x0a) & ~2);
    go(mem, "up", "right");
    act(mem, "harvester");
    go(mem, "left", "up");
    act(mem, "still");
    if (main) raise2(mem, F2_MAIN);
    return { mem, map };
  };
  /** a character comes along (flag 0x40), or stays */
  const follow = (mem: GameMemory, id: number, on = true) => {
    for (let i = 0; i < 16; i++) {
      const c = 0xfd8 + 16 * i;
      if (mem.u8(c + 0x0e) === id) mem.set8(c + 0x0f, on ? mem.u8(c + 0x0f) | 0x40 : mem.u8(c + 0x0f) & ~0x40);
    }
  };
  const down = (mem: GameMemory) => {
    go(mem, "up");
    mem.set8(0x2a, Math.max(mem.u8(0x2a), R.climb));
    act(mem, "stairs");
    return go(mem, "up");
  };
  const ids = (mem: GameMemory) => visit(mem).choices.map((c) => c.id).join();
  const motivation = (mem: GameMemory) => Array.from({ length: 68 }, (_, i) => 0x8aa + 27 * i).filter((t) => !(mem.u8(t + 3) & 0xa0) && !(mem.u8(t + 0x10) & 0x80) && mem.u8(t + 0x1a) > 0);

  {
    // the first station's saves: nine rooms, the weather room up from the gallery
    const OLD_ROOMS = [
      [0x01, 2, 0xfe, 0xfd, 0xfc],
      [0x73, 6, 5, 1, 3],
      [0x72, 4, 2, 0, 0],
      [0x7d, 0, 0, 3, 0],
      [0x79, 0, 0, 0, 2],
      [0x77, 7, 6, 2, 0], // the seeker gone; the vault emptied: its door shut again
      [0x7b, 0, 9, 6, 0],
      [0x7a, 0, 0, 0, 6],
      [0x7c, 0, 0, 0, 7], // in flower
    ].flat();
    // flags: power, seeker, crates, logbook, dial, shutter, bloom; seen 2–9; the mouse; 3 waterings; pump in 2 days; bulbs taken
    const first = (mem: GameMemory, flags = 0xbf) => {
      ensureStation(mem, R, rng(1));
      for (let i = 0; i < STATION_SIZE; i++) mem.set8(STATION_DS + i, 0);
      [0x52, 0x53, 1, ...OLD_ROOMS].forEach((b, i) => mem.set8(STATION_DS + i, b));
      const pump = mem.u16(2) + 32;
      [flags, 0xfc, 0x03, 1, 3, 0, 0, 0, 0, pump & 0xff, pump >> 8, 0, 0, 0, 0, 1].forEach((b, i) => mem.set8(STATION_DS + 48 + i, b));
      mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) & 0x7f);
      return mem;
    };
    const mem = first(memOf(stilgar));
    mem.set16(4, (STATION_KIND << 8) | ROOM.weather);
    mem.set16(6, (SLOT << 8) | 0x80);
    const was = !isStation(mem);
    const up = ensureStation(mem, R, rng(3));
    ok("a save with the first station gets the new rooms, even with Paul in one of them", was && up && isStation(mem) && stationRoom(mem) === ROOM.weather && !ensureStation(mem, R, rng(3)));
    ok(
      "…and everything done there stays done",
      go(mem, "right") === ROOM.garden && roomInfo(mem)!.sectionByte === BLOOM_SECTION && go(mem, "left", "left") === ROOM.hangar && ids(mem) === "mend,main" && go(mem, "left", "left", "left") === ROOM.quarters && !choice(mem, "crates") &&
        walkTo(mem, ROOM.cistern) === ROOM.cistern && /again in 2 days/.test(choice(mem, "pump")!.blocked ?? "") && /all the water/.test(choice(mem, "garden")!.blocked ?? "") === false,
      stationStatus(mem, R) ?? "",
    );
    ok("…the vault it had emptied stays shut, and the way on leads to the shaft, once the main line is coupled", walkTo(mem, ROOM.gallery) === ROOM.gallery && go(mem, "right") === ROOM.gallery && !choice(mem, "mouse") && !visit(mem).first && go(mem, "up") === ROOM.gallery && (raise2(mem, F2_MAIN), go(mem, "up")) === ROOM.shaft && visit(mem).first);
    // the second station's: twelve rooms, its state a byte or word each
    const second = (mem: GameMemory) => {
      ensureStation(mem, R, rng(1));
      for (let i = 0; i < STATION_SIZE; i++) mem.set8(STATION_DS + i, 0);
      const rooms = [
        [0x01, 2, 0xfe, 0xfd, 0xfc],
        [0x73, 6, 5, 1, 3],
        [0x72, 4, 2, 0, 0],
        [0x7d, 0, 0, 3, 0],
        ...STATION_NEW_ROOMS.slice(4, 12).map((r) => [...r]),
      ];
      [rooms[4][4], rooms[5][3], rooms[10][2], rooms[10][4]] = [2, 2, 0, 0];
      [0x52, 0x53, 2, ...rooms.flat()].forEach((b, i) => mem.set8(STATION_DS + i, b));
      const [pump, ask, jam] = [32, 64, 16].map((h) => mem.u16(2) + h);
      // power, seeker, crates, logbook; seen 2–6 and 10–12; the thorn bush; 1 watering; the dial jammed; the stairs, the blue water; teeth taken; the machine used once
      [0x0f, 0x7c, 0x1c, 3, 1, jam & 0xff, jam >> 8, 0, 0, pump & 0xff, pump >> 8, 0, 0, 0, 0, 0, 3, 1, 1, 1, ask & 0xff, ask >> 8].forEach((b, i) => mem.set8(STATION_DS + 63 + i, b));
      mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) & 0x7f);
      mem.set16(4, (STATION_KIND << 8) | ROOM.machine);
      mem.set16(6, (SLOT << 8) | 0x80);
      return mem;
    };
    const two = second(memOf(stilgar));
    const upTwo = !isStation(two) && ensureStation(two, R, rng(0)) && isStation(two);
    const st = stationState(two)!;
    ok(
      "a save with the second station gets the rooms beside the worm hall, everything done there kept",
      upTwo && stationRoom(two) === ROOM.machine && st.power && st.seeker && st.stairs && st.blue && st.teeth === 1 && st.machine === 1 && st.robot === 0 && !st.met === false && /again in 4 days/.test(choice(two, "ask")!.blocked ?? "") &&
        go(two, "down", "left") === ROOM.smoothPassage && visit(two).first && go(two, "left") === ROOM.glass && visit(two).first && go(two, "right", "right", "down", "up", "up") === ROOM.machine && !visit(two).first,
      stationStatus(two, R) ?? "",
    );
    ok(
      "…the dial's jam and the sign too",
      go(two, "down", "down", "down") === ROOM.gallery && visit(two).choices.slice(0, 4).every((c) => /jammed/.test(c.blocked ?? "")) && (two.set16(2, two.u16(2) + 16), act(two, "thorn"), go(two, "right") === ROOM.vault),
    );
    // the third's: all the rooms, its state a byte or two further on
    const three = second(memOf(stilgar));
    ensureStation(three, R, rng(0));
    three.set8(STATION_DS + 2, 3);
    for (let i = 3; i < 23; i++) three.set8(STATION_DS + i, [0x01, 2, 0xfe, 0xfd, 0xfc, 0x73, 6, 5, 1, 3, 0x72, 4, 2, 0, 0, 0x7d, 0, 0, 3, 0][i - 3]);
    // Paul in its gate hall, room 2 then; Gurney left at the cistern, room 4
    three.set16(4, (STATION_KIND << 8) | 2);
    three.set8(0x0b, 4);
    const left = 0xfd8 + 16 * [...Array(16).keys()].find((i) => three.u8(0xfd8 + 16 * i + 0x0e) === 4)!;
    three.set16(left, (STATION_KIND << 8) | 4);
    three.set16(left + 2, (SLOT << 8) | 0x80);
    const [pump3, ask3] = [32, 64].map((h) => three.u16(2) + h);
    // power, seeker, crates, logbook; everything seen; the thorn bush, teeth taken, the machine used; 2 waterings; 3 victories; the stairs, the blue water, the satchel; the robot's heart and eye
    [0x0f, 0xff, 0xff, 0x03 | (1 << 4) | (1 << 6), 2, 3, 0, 0, pump3 & 0xff, pump3 >> 8, 0, 0, 0, 0, ask3 & 0xff, ask3 >> 8, 0x0b, 5, 0, 0, 0].forEach((b, i) => three.set8(STATION_DS + 83 + i, b));
    const oldThree = !isStation(three) && ensureStation(three, R, rng(0)) && isStation(three) && !ensureStation(three, R, rng(0));
    const s3 = stationState(three)!;
    ok(
      "a save with the third station keeps everything too, the robot's parts with it",
      oldThree && s3.power && s3.seeker && s3.stairs && s3.blue && s3.teeth === 1 && s3.machine === 1 && s3.robot === 2 && !s3.main && !s3.pipe && !s3.press && stationRoom(three) === ROOM.gate && three.u8(0x0b) === ROOM.cistern && three.u16(left) === ((STATION_KIND << 8) | ROOM.cistern) && !visit(three).first &&
        go(three, "up", "up", "up", "up") === ROOM.machine && /again in 4 days/.test(choice(three, "ask")!.blocked ?? "") && go(three, "down", "right", "right") === ROOM.robot && ids(three) === "arm",
      `${ids(three)} | ${stationStatus(three, R)}`,
    );
    // the fourth's: the same bytes, three rooms under other numbers
    for (const [was, now] of [[4, ROOM.gate], [3, ROOM.quarters], [2, ROOM.cistern], [6, ROOM.gallery]] as const) {
      const four = deep().mem;
      stationSeen(four, ROOM.quarters);
      const state = Array.from({ length: STATION_SIZE - 83 }, (_, i) => four.u8(STATION_DS + 83 + i));
      four.set8(STATION_DS + 2, 4);
      const rooms = [0x01, 4, 0xfe, 0xfd, 0xfc, 0x72, 0, 0, 3, 0, 0x7d, 2, 4, 0, 0, 0x73, 6, 5, 1, 3];
      rooms.forEach((b, i) => four.set8(STATION_DS + 3 + i, b));
      // read then: the cistern, the quarters, the hangar, the gallery (a bit each)
      four.set16(STATION_DS + 84, (1 << 2) | (1 << 3) | (1 << 5) | (1 << 6));
      four.set16(4, (STATION_KIND << 8) | was);
      four.set16(6, (SLOT << 8) | 0x80);
      const ok4 = !isStation(four) && ensureStation(four, R, rng(0)) && isStation(four) && !ensureStation(four, R, rng(0));
      const read = [2, 3, 4, 5, 6, 7].filter((r) => (four.set8(4, r), !visit(four).first));
      four.set8(4, now);
      ok(
        `a save with the fourth station, Paul in what was room ${was}: still there, everything kept`,
        ok4 && stationRoom(four) === now && state.every((b, i) => i === 1 || i === 2 || four.u8(STATION_DS + 83 + i) === b) && read.join() === [ROOM.quarters, ROOM.cistern, ROOM.hangar, ROOM.gallery].join() && walkTo(four, ROOM.shaft) === ROOM.shaft && walkTo(four, ROOM.cistern) === ROOM.cistern && walkTo(four, ROOM.quarters) === ROOM.quarters,
        read.join(),
      );
    }
    const held = first(memOf(stilgar));
    held.set8(SLOT_DS + 8, 0x2f);
    ok("held by the Harkonnens it's brought up to date too, for when it's won back", ensureStation(held, R) && !isStation(held) && held.u8(STATION_DS + 2) === STATION_VERSION && held.u8(SLOT_DS + 8) === 0x2f);
  }

  {
    const { mem } = deep();
    ok("the hatch over the hangar opens with the power, the gallery goes on down once the seeker's gone and the main line is on", go(mem, "up") === ROOM.shaft && go(mem, "down") === ROOM.gallery && go(mem, "down", "right", "right") === ROOM.weather && go(mem, "left") === ROOM.hangar);
    go(mem, "left");
    const plate = act(mem, "plate");
    const b0 = sum(mem, 0x1a);
    const under = act(mem, "lift");
    ok("the gate hall: the plate hums, the satchel under the wall plate holds seedlings and a warning, once", /hums/.test(plate) && !!choice(mem, "plate") && sum(mem, 0x1a) === b0 + R.satchel[0] && /knocking/.test(under) && !choice(mem, "lift"));
    go(mem, "up");
    const k = act(mem, "knock");
    ok("the gallery: something knocks back, once", /knocks twice/.test(k) && !choice(mem, "knock"));
    // the shaft
    go(mem, "up");
    mem.set8(0x2a, R.climb - 1);
    const why = choice(mem, "stairs")!.blocked ?? "";
    ok("the shaft: the stairs need someone who climbs worms, and it says so", /climbs worms/.test(why) && /climbs worms/.test(act(mem, "stairs")) && go(mem, "up") === ROOM.shaft && /Nobody hears it land/.test(act(mem, "stone")) && !!choice(mem, "stone"));
    follow(mem, 5);
    const stilgarCan = !choice(mem, "stairs")!.blocked;
    follow(mem, 5, false);
    follow(mem, 7);
    const chaniCan = !choice(mem, "stairs")!.blocked;
    follow(mem, 7, false);
    mem.set8(0x2a, R.climb);
    ok("…Stilgar, Chani, or Paul himself once he rides worms", stilgarCan && chaniCan && !choice(mem, "stairs")!.blocked);
    act(mem, "stairs");
    ok("the way down is open, and back", !choice(mem, "stairs") && go(mem, "up") === ROOM.wormHall && go(mem, "down") === ROOM.shaft && go(mem, "up") === ROOM.wormHall);
  }

  {
    // the west wing: how it lies
    const all = Array.from({ length: STATION_ROOMS }, (_, i) => i + 1);
    const D = [[0, -1], [1, 0], [0, 1], [-1, 0]];
    ok(
      "the plan and the ways agree: up, right, down and left lead to the room that lies there, and no two rooms lie on each other",
      all.every((n) => STATION_NEW_ROOMS[n - 1].slice(1).every((to, i) => to < 1 || to > STATION_ROOMS || (STATION_PLAN[to][0] === STATION_PLAN[n][0] + D[i][0] && STATION_PLAN[to][1] === STATION_PLAN[n][1] + D[i][1]))) &&
        new Set(all.map((n) => STATION_PLAN[n].join())).size === STATION_ROOMS && Object.keys(STATION_PLAN).length === STATION_ROOMS,
    );
    /** rooms you can get to from `from` with the doors as they are */
    const reach = (rec: (n: number) => ArrayLike<number>, from: number) => {
      const got = new Set([from]);
      for (const n of got) for (let i = 1; i < 5; i++) if (rec(n)[i] >= 1 && rec(n)[i] <= STATION_ROOMS) got.add(rec(n)[i]);
      return got;
    };
    const open = (n: number) => STATION_NEW_ROOMS[n - 1];
    ok("a corridor between the gate hall and the quarters, with a way up and a way down", open(ROOM.gate)[4] === ROOM.corridor && open(ROOM.corridor).slice(1).join() === [ROOM.mess, ROOM.gate, ROOM.outerPassage, ROOM.quarters].join() && ROOM.corridor === 3 && ROOM.quarters === 2 && open(ROOM.quarters).slice(1).join() === "0,3,0,0");
    ok("most of the station lies to the left of the gate hall", all.filter((n) => STATION_PLAN[n][0] < 0 && !isDeepRoom(n)).length === 28 && all.filter((n) => STATION_PLAN[n][0] > 0 && !isDeepRoom(n)).length === 5 && all.filter(isWestRoom).length === 27);
    const { mem } = inside();
    const now = (n: number) => stationRoomRecord(mem, n)!;
    const at0 = reach(now, ROOM.gate);
    ok("with everything open every room can be reached", reach(open, ROOM.outside).size === STATION_ROOMS);
    ok("wherever you get to, with every door shut or open, you get out again", [...at0].every((n) => reach(now, n).has(ROOM.outside)) && all.every((n) => reach(open, n).has(ROOM.outside)));
    ok("the hall dug out and the tower taken, the near half of the wing is open, dark: the steel door, the sand, the far tower's gate keep the rest", all.filter((n) => isWestRoom(n) && at0.has(n)).length === 17 && [ROOM.darkPassage, ROOM.lock, ROOM.lamp, ROOM.crawler, ROOM.stores].every((n) => !at0.has(n)), `${all.filter((n) => isWestRoom(n) && at0.has(n)).length} of 27 rooms`);
    const untouched = inside().mem;
    untouched.set16(STATION_DS + 17, 0);
    const shutNow = (n: number) => stationRoomRecord(untouched, n)!;
    ok(
      "the doors drawn dashed on the Rooms tab's plan are the ones a new station has shut",
      all.every((n) => open(n).slice(1).every((to, i) => to < 1 || to > STATION_ROOMS || opensLater(n, to) === (shutNow(n)[i + 1] !== to || (open(to).includes(n, 1) && shutNow(to)[1 + ((i + 2) % 4)] !== n)))) && all.some((n) => roomsNextTo(n).some((to) => opensLater(n, to))),
    );
    ok("it's a labyrinth: ways round, dead ends, and one way that only goes down", (() => {
      const west = all.filter(isWestRoom);
      const ways = west.flatMap((n) => open(n).slice(1).filter((to) => west.includes(to)).map((to) => [n, to]));
      const one = ways.filter(([a, b]) => !open(b).slice(1).includes(a));
      return one.length === 1 && one[0].join() === [ROOM.darkPassage, ROOM.crawler].join() && west.filter((n) => roomsNextTo(n).length === 1).length >= 5 && (ways.length - 1) / 2 + 1 - (west.length - 1) >= 6;
    })());
    ok("no room of it is the game's own: rings only over the cistern, seats only in the quarters", !isWestRoom(4) && !isWestRoom(2));
  }
  const USE_IDS = new Set<string>(["stove", "places", "meal", "herbs", "sickbay", "drill", "school", "sort", "charts"]);
  const wing = (set: (mem: GameMemory) => void = () => {}) => {
    const { mem } = inside();
    go(mem, "up", "left");
    set(mem);
    return mem;
  };
  const near = (mem: GameMemory) => locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT && !(l.status & 0x80));
  const take = (mem: GameMemory, room: number, ...what: StationChoiceId[]) => (walkTo(mem, room), what.map((id) => act(mem, id)));
  const POWER = (mem: GameMemory) => mem.set8(STATION_DS + 83, mem.u8(STATION_DS + 83) | 1);
  const FUSE_ROOMS = [[ROOM.wash, "find-fuse1"], [ROOM.records, "find-fuse2"], [ROOM.farCell, "find-fuse3"]] as const;
  const TAG_ROOMS = [[ROOM.kitchen, "casque"], [ROOM.wash, "maud"], [ROOM.signal, "iskan"], [ROOM.infirmary, "halloran"], [ROOM.tanks, "ferez"], [ROOM.crawler, "dorrin"], [ROOM.drying, "orsi"], [ROOM.lock, "anselm"]] as const;
  {
    // the fuses: light, and the steel door
    const mem = wing();
    ok("the corridor: up to the mess hall, down behind the wall, each with its page", stationRoom(mem) === ROOM.corridor && /quarters are at its left end/.test(visit(mem).text) && go(mem, "up") === ROOM.mess && /Nine are still laid/.test(visit(mem).text) && go(mem, "down", "down") === ROOM.outerPassage && go(mem, "up") === ROOM.corridor);
    walkTo(mem, ROOM.tower);
    const nothing = choice(mem, "fuses")!.blocked ?? "";
    POWER(mem);
    const none = choice(mem, "fuses")!.blocked ?? "";
    for (const [room, id] of FUSE_ROOMS.slice(0, 2)) take(mem, room, id);
    walkTo(mem, ROOM.tower);
    const two = choice(mem, "fuses")!.blocked ?? "";
    const shut = go(mem, "left") === ROOM.tower;
    const last = take(mem, ...FUSE_ROOMS[2])[0];
    walkTo(mem, ROOM.mess);
    const dark = choice(mem, "find-bench");
    walkTo(mem, ROOM.tower);
    const said = act(mem, "fuses");
    ok(
      "the west line: the generator, then three fuses from the rooms around, and the cabinet says what's missing",
      /generator/.test(nothing) && /you have none/.test(none) && /you have 2/.test(two) && shut && /3 of 3/.test(last) && /lit/.test(said) && !choice(mem, "fuses") && stationState(mem)!.west && go(mem, "left") === ROOM.darkPassage,
    );
    walkTo(mem, ROOM.mess);
    ok("with light there's more to see", !dark && !!choice(mem, "find-bench") && !!choice(mem, "look-names") && /Wen/.test(act(mem, "look-names")));
    // the chute, and the way out through the lock
    walkTo(mem, ROOM.darkPassage);
    ok("the chute only goes down", go(mem, "down") === ROOM.crawler && go(mem, "up") === ROOM.crawler && roomInfo(mem)!.ways.up.kind === "none" && go(mem, "left") === ROOM.filters);
    walkTo(mem, ROOM.lock);
    const out = roomInfo(mem)!.ways.left;
    ok("the sand lock lets you out into the desert, to the west", out.kind === "outside" && out.exit === 0xfc);
  }
  {
    // the second shift
    const mem = wing((m) => (POWER(m), m.set16(STATION_DS + 17, GATES | 1)));
    walkTo(mem, ROOM.farTower);
    const shut = go(mem, "up") === ROOM.farTower;
    walkTo(mem, ROOM.lockers);
    const none = choice(mem, "tags")!.blocked ?? "";
    ok("the roster says who worked where", TAG_ROOMS.every(([, id]) => act(mem, "look-roster").toLowerCase().includes(id)) && /did not come off/.test(act(mem, "look-roster")));
    const said = TAG_ROOMS.map(([room, id]) => take(mem, room, `find-${id}`)[0]);
    walkTo(mem, ROOM.lockers);
    const hung = act(mem, "tags");
    ok("eight tags, each where its owner worked, open the board, and the far tower", shut && /you have 0 of the 8/.test(none) && said.every((t, i) => t.toLowerCase().includes(TAG_ROOMS[i][1])) && /only Wen's is missing/.test(said[7]) && /Far tower/.test(hung) && !choice(mem, "tags") && walkTo(mem, ROOM.farTower) === ROOM.farTower && go(mem, "up") === ROOM.lamp);
    // the lamp
    const early = choice(mem, "lens")!.blocked ?? "";
    const c0 = mem.u8(0x29);
    const rest = act(mem, "layToRest");
    const noLens = choice(mem, "lens")!.blocked ?? "";
    ok("the lamp room: Wen first, then the lamp, which wants its lens", /Wen/.test(early) && /words|nights/.test(rest) && mem.u8(0x29) === Math.min(0xc8, c0 + deeds.wen) && !choice(mem, "layToRest") && /spare one in the stores/.test(noLens) && !stationState(mem)!.wen);
    take(mem, ROOM.stores, "find-lens");
    walkTo(mem, ROOM.lamp);
    stationSeen(mem, ROOM.lamp);
    const c1 = mem.u8(0x29);
    act(mem, "lens");
    const wait1 = choice(mem, "bringIn")!.blocked ?? "";
    mem.set16(2, mem.u16(2) + R.west.nights * 16);
    const men = () => Array.from({ length: 68 }, (_, i) => 0x8aa + 27 * i).filter((t) => !(mem.u8(t + 0x10) & 0x80)).reduce((n, t) => n + mem.u8(t + 0x1a), 0);
    const m0 = men();
    const came = act(mem, "bringIn");
    ok("the lamp lit: people come in out of the desert, every few nights", stationState(mem)!.lamp && mem.u8(0x29) === Math.min(0xc8, c1 + deeds.lamp) && /again in 4 days/.test(wait1) && men() === m0 + R.west.lamp[0] && /men\)/.test(came) && /again in 4 days/.test(choice(mem, "bringIn")!.blocked ?? ""), came.slice(-60));
    // the signal room
    walkTo(mem, ROOM.signal);
    const before = visit(mem).choices.map((c) => c.id).join();
    act(mem, "callOff");
    const v = motivation(mem).map((t) => mem.u8(t + 0x15));
    act(mem, "speak");
    const up = motivation(mem).every((t, i) => mem.u8(t + 0x15) === Math.min(100, v[i] + R.west.voice[0]));
    const rest2 = choice(mem, "listen")!.blocked ?? "";
    mem.set16(2, mem.u16(2) + R.west.signal * 16);
    const log = new QuestLog();
    const world = { map: null, rules: DEFAULT_EVENTS, done: log } as unknown as StationWorld;
    const l = stationVisit(mem, R, deeds, world)!.choices.find((c) => c.id === "listen")!;
    const heard = stationDo(mem, R, "listen", deeds, rng(0), world);
    mem.set16(2, mem.u16(2) + R.west.signal * 16);
    const l2 = stationVisit(mem, R, deeds, world)!.choices.find((c) => c.id === "listen")!;
    ok("the signal room: the old call off first; then Paul's voice in every sietch, or the Harkonnens' in his ear, a different place each time", before === "callOff" && up && /cool down/.test(rest2) && !l.blocked && /men in \d+ troop|one man in/.test(heard) && l2.info !== l.info, `${l.info} | ${heard.slice(80, 200)}`);
    ok("the map's card says when the set and the lamp have something", /signal room ready/.test(stationStatus(mem, R)!) && /somebody has seen the lamp/.test(stationStatus(mem, R)!), stationStatus(mem, R)!);
  }
  {
    // the mouse
    const mem = wing();
    const way = [ROOM.northPassage, ROOM.crossing, ROOM.records, ROOM.southCrossing, ROOM.wallPassage];
    walkTo(mem, ROOM.cell);
    stationSeen(mem, ROOM.cell);
    const out0 = /Whoever lives here is out/.test(stationVisit(wing((m) => m.set8(4, ROOM.cell)), R)!.text) && !choice(mem, "find-nest");
    walkTo(mem, ROOM.crossing);
    const notYet = !/mouse/.test(visit(mem).text);
    const met = way.map((room) => {
      walkTo(mem, room);
      stationSeen(mem, room);
      return room;
    });
    const again = way.map((room, i) => {
      const m = wing((x) => (x.set8(STATION_DS + 19, i), x.set8(4, room)));
      stationSeen(m, room);
      const gone = !/mouse/.test(visit(m).text);
      m.set8(STATION_DS + 19, i);
      const v = visit(m);
      return gone && v.first && /mouse/i.test(v.text);
    });
    walkTo(mem, ROOM.cell);
    mem.set16(0x1176, 9);
    const b0 = sum(mem, 0x1a);
    const nest = act(mem, "find-nest");
    ok("the mouse goes ahead from room to room, waits in the next one, and its page opens there by itself", out0 && notYet && met.length === 5 && again.every(Boolean), again.join());
    ok("…and at the end it's at home: seedlings, and Paul hears a little further", /Muad'Dib/.test(nest) && sum(mem, 0x1a) === b0 + 2 && mem.u16(0x1176) === 10 && !choice(mem, "find-nest"));
  }
  {
    // the tiny finds: each once, and it says what it was
    const mem = wing((m) => (POWER(m), m.set16(STATION_DS + 17, GATES | 0xff), m.set8(STATION_DS + 19, MOUSE_WAY.length)));
    for (const l of near(mem)) mem.set8(l.ds + 0x1b, 0);
    let n = 0;
    const wrong: string[] = [];
    const words: string[] = [];
    for (const room of Array.from({ length: STATION_ROOMS }, (_, i) => i + 1).filter(isWestRoom)) {
      mem.set8(4, room);
      const pages = [visit(mem).text];
      stationSeen(mem, room);
      pages.push(visit(mem).text);
      if (pages[0] === pages[1] || pages.some((t) => /undefined|NaN|\[object/.test(t))) wrong.push(`page ${room}`);
      for (const c of visit(mem).choices) {
        words.push(c.action);
        // (rooms to live in take a troop: tested below; so does whoever stays: stationCrews.test.ts)
        if (USE_IDS.has(c.id) || c.id === "stay") continue;
        if (c.blocked) wrong.push(`${c.id}: ${c.blocked}`);
        const said = act(mem, c.id);
        if (!said || /undefined|NaN|\[object|\bnull\b/.test(said)) wrong.push(`${c.id}: ${said}`);
        if (!c.id.startsWith("find-")) continue;
        n++;
        if (choice(mem, c.id)) wrong.push(`${c.id} again`);
      }
    }
    ok("thirty tiny finds, each once, each said in words", n === FINDS.length && n === 30 && wrong.length === 0 && new Set(FINDS.map((f) => f.n)).size === n && FINDS.every((f) => f.n < 64), `${n}: ${wrong.join("; ")}`);
    ok("their lines fit the game's menu", words.every((w) => w.length <= 26) && words.every((w) => w === w.toUpperCase()), words.filter((w) => w.length > 26).join());
    ok("nearly every room has something in it", Array.from({ length: STATION_ROOMS }, (_, i) => i + 1).filter(isWestRoom).filter((r) => !FINDS.some((f) => f.room === r)).length <= 7);
    const kgs = wing((m) => m.set16(0xa0, 0));
    take(kgs, ROOM.northPassage, "find-plate");
    take(kgs, ROOM.southCrossing, "find-corner");
    ok("a pouch of spice is a pouch of spice", kgs.u16(0xa0) === 10);
    const none = wing((m) => near(m).forEach((l) => m.set8(l.ds + 0x0a, m.u8(l.ds + 0x0a) | 0x80)));
    walkTo(none, ROOM.mess);
    ok("nowhere to send it: it stays where it is, and says why", /no sietch on your map/.test(choice(none, "find-knife")!.blocked ?? "") && /no sietch/.test(act(none, "find-knife")) && !!choice(none, "find-knife"));
  }
  {
    // rooms put back into use, and the good they do
    const crewIn = (mem: GameMemory, men: number) => {
      const from = locations(mem).find((l) => l.n !== SLOT && l.kind < 0x20 && trainable(mem, l)[0] === 0x8aa + 27 * (mem.u8(l.ds + 9) - 1))!;
      const id = mem.u8(from.ds + 9);
      const t = 0x8aa + 27 * (id - 1);
      mem.set8(from.ds + 9, mem.u8(t + 1));
      mem.set8(t + 1, 0);
      mem.set16(t + 4, SLOT_DS);
      mem.set8(SLOT_DS + 9, id);
      mem.set8(t + 0x1a, men);
      return t;
    };
    const why = (mem: GameMemory, id: StationChoiceId) => choice(mem, id)?.blocked ?? "";
    const day = (mem: GameMemory, n = 1) => (mem.set16(2, mem.u16(2) + 16 * n), roomsWork(mem, R));
    const mem = wing((m) => (POWER(m), m.set16(0xa0, 0)));
    walkTo(mem, ROOM.kitchen);
    const dark = why(mem, "stove");
    walkTo(mem, ROOM.mess);
    const dead = why(mem, "places");
    const before = visit(mem).text;
    mem.set16(STATION_DS + 17, GATES | 1 | 8);
    const cold = why(mem, "places");
    walkTo(mem, ROOM.kitchen);
    const alone = why(mem, "stove");
    mem.set8(STATION_DS + 101, 7 | 8); // the robot, awake and at home
    const robot = why(mem, "stove");
    mem.set8(STATION_DS + 101, 0);
    const t = crewIn(mem, R.crew);
    const poor = why(mem, "stove");
    mem.set16(0xa0, 100);
    const lit = act(mem, "stove");
    const paid = mem.u16(0xa0) === 100 - R.rooms.spice / 10;
    ok(
      "the mess hall: light, then second shift off, then a warm stove, which takes men (not the robot) and spice; each step says what's missing",
      /west line/.test(dark) && /nine people are still expected/.test(dead) && /stove in the kitchen is cold/.test(cold) && /no troop of yours is here/.test(alone) && /nobody would sit down/.test(robot) && /200 kg of spice/.test(poor) && /fire/.test(lit) && paid && !choice(mem, "stove") && /stove is lit/.test(visit(mem).text),
      [dark, dead, cold, alone, robot, poor].join(" | "),
    );
    walkTo(mem, ROOM.mess);
    mem.set8(t + 0x15, 30);
    mem.set8(0x29, 40);
    const others = motivation(mem).filter((x) => x !== t).map((x) => [x, mem.u8(x + 0x15)] as const);
    const opened = act(mem, "places");
    const page = visit(mem).text;
    ok(
      "…then it has two looks: nine dead places before, and after it every bench full; word gets round",
      /Nine are still laid|nine places laid/.test(before) && /shelf for them over the door/.test(opened) && /Every bench is full/.test(page) && new RegExp(`motivation: ${mem.u8(t + 0x15)} now`).test(page) && others.every(([x, v]) => mem.u8(x + 0x15) >= Math.min(100, v + R.rooms.word)) && mem.u8(0x29) === 40 + deeds.room && !choice(mem, "places") && !!choice(mem, "meal"),
      page,
    );
    mem.set8(t + 0x15, 30);
    const [m1, m2] = [day(mem), mem.u8(t + 0x15)];
    const same = !roomsWork(mem, R) && mem.u8(t + 0x15) === m2;
    day(mem, 2);
    const three = mem.u8(t + 0x15);
    day(mem, 40);
    ok("every day a troop is there its motivation goes up, once a day; days nobody counted are made up for, three at most", m1 && m2 === 30 + R.rooms.mess && same && three === 30 + 3 * R.rooms.mess && mem.u8(t + 0x15) === 30 + 6 * R.rooms.mess);
    const elsewhere = motivation(mem).find((x) => x !== t)!;
    const e0 = mem.u8(elsewhere + 0x15);
    day(mem);
    ok("…and only those who are there", mem.u8(elsewhere + 0x15) === e0);
    mem.set8(t + 0x15, 30);
    const meal = act(mem, "meal");
    const full = why(mem, "meal");
    day(mem, R.rooms.meals);
    const meal2 = act(mem, "meal", 1);
    ok("sitting down with them: “Usul” the first time, a story after that, and a word about what's still to find", /Usul/.test(meal) && /still something in the/.test(meal) && /again in 2 days/.test(full) && !/Usul/.test(meal2) && mem.u8(t + 0x15) >= 30 + 2 * R.rooms.meal[0], meal);
    // the infirmary
    walkTo(mem, ROOM.infirmary);
    const herbs = why(mem, "sickbay");
    walkTo(mem, ROOM.drying);
    act(mem, "herbs");
    mem.set8(t + 0x1a, R.rooms.full - 7);
    walkTo(mem, ROOM.infirmary);
    act(mem, "sickbay");
    // (two of them stayed as healers)
    const left = mem.u8(t + 0x1a);
    mem.set8(t + 0x1a, R.rooms.full - 7);
    day(mem);
    const men = mem.u8(t + 0x1a);
    day(mem);
    const men2 = mem.u8(t + 0x1a);
    day(mem);
    ok("the infirmary: medicines out of the drying room; men back on their feet until the troop has two hundred", /drying room/.test(herbs) && left === R.rooms.full - 7 - R.crews.healers && men === R.rooms.full - 7 + R.rooms.sick && men2 === R.rooms.full && mem.u8(t + 0x1a) === R.rooms.full && /two of them are taken/.test(visit(mem).text));
    // the three schools
    walkTo(mem, ROOM.crawler);
    const inTheWay = !choice(mem, "drill");
    act(mem, "crawler");
    mem.set8(SLOT_DS + 0x17, 0);
    for (const l of near(mem)) mem.set8(l.ds + 0x17, 0);
    const noGun = why(mem, "drill");
    mem.set8(SLOT_DS + 0x17, 1);
    act(mem, "drill");
    const gun = mem.u8(SLOT_DS + 0x17) === 0;
    walkTo(mem, ROOM.drying);
    mem.set8(SLOT_DS + 0x1a, R.rooms.seeds);
    act(mem, "school");
    walkTo(mem, ROOM.records);
    act(mem, "sort");
    const sorting = why(mem, "charts");
    stationSeen(mem, ROOM.records);
    const status = stationStatus(mem, R)!;
    day(mem, R.rooms.sort);
    act(mem, "charts");
    for (const k of [0, 1, 2]) mem.set8(t + 0x16 + k, 20);
    day(mem);
    const up = [0, 1, 2].map((k) => mem.u8(t + 0x16 + k));
    mem.set8(t + 0x17, R.rooms.top - 1);
    mem.set8(t + 0x18, 0x50);
    day(mem);
    ok(
      "a drill floor where the crawler stood, a seed school, a chart room after days of sorting: a skill each, up to where only fighting and the Mothers take it further",
      inTheWay && /laser gun to practise/.test(noGun) && gun && mem.u8(SLOT_DS + 0x1a) === 0 && /3 more days/.test(sorting) && up.join() === [20 + R.rooms.charts, 20 + R.rooms.drill, 20 + R.rooms.school].join() && mem.u8(t + 0x17) === R.rooms.top && mem.u8(t + 0x18) === 0x50,
      `${up.join()}, ${sorting}`,
    );
    ok("the map's card says what's in use", /in use: mess hall, infirmary, drill floor and seed school, the papers sorted in 3 days/.test(status), status);
    walkTo(mem, ROOM.quarters);
    const listed = wing((m) => (POWER(m), m.set16(STATION_DS + 17, GATES | 1)));
    walkTo(listed, ROOM.quarters);
    ok("the board in the quarters lists what could be lived in, until all of it is", /We could live here/.test(act(listed, "worklist")) && /mess hall, the infirmary/.test(act(listed, "worklist")) && !/We could live here/.test(act(mem, "worklist")));
    // nobody there, and nobody living there: the rooms are empty, and say so
    mem.set16(STATION_DS + 39, 0);
    mem.set8(t + 3, mem.u8(t + 3) | 0x40);
    walkTo(mem, ROOM.mess);
    ok("with the troop gone the mess hall is in use and empty", /no troop of yours here to sit down/.test(visit(mem).text) && /no troop/.test(why(mem, "meal")) && stationState(mem)!.used === 0xff && !stationState(mem)!.people);
    const pages: string[] = [];
    for (const people of [0, 0x40])
      for (const room of [ROOM.mess, ROOM.kitchen, ROOM.infirmary, ROOM.crawler, ROOM.drying, ROOM.records]) {
        mem.set8(t + 3, (mem.u8(t + 3) & ~0x40) | people);
        walkTo(mem, room);
        pages.push(visit(mem).text);
      }
    ok("every room in use has words of its own, with people and without", new Set(pages).size === 12 && pages.every((p) => !/undefined|NaN|null/.test(p)));
    // the running original: written while time passes, only what changed
    mem.set8(t + 3, mem.u8(t + 3) & ~0x40);
    mem.set8(t + 0x15, 20);
    mem.set16(2, mem.u16(2) + 16);
    const was = mem.clone();
    const wrote: number[] = [];
    const live = { writeChanges: async (a: GameMemory, b: GameMemory) => (Array.from({ length: 0x5000 }, (_, i) => i).forEach((i) => a.has(i) && a.u8(i) !== b.u8(i) && wrote.push(i)), 1) };
    const did = await workRooms(live as never, mem, R);
    const twice = await workRooms(live as never, mem, R);
    ok("in the running game the same is written into its memory, once a day, and nothing but the troop there", did && !twice && wrote.includes(t + 0x15) && wrote.every((i) => i >= t && i < t + 27) && was.u8(t + 0x15) === 20, wrote.map((i) => (i - t).toString(16)).join());
    const p = parseEventRules('{"station": {"rooms": {"mess": 7, "meal": [1, 2]}}}');
    const bad = parseEventRules('{"station": {"rooms": {"mess": -1, "meal": 3, "sauna": 1}}}');
    ok("rules: what the rooms do can be set", !p.problems.length && p.rules.station.rooms.mess === 7 && p.rules.station.rooms.meal[1] === 2 && p.rules.station.rooms.sick === R.rooms.sick && bad.problems.length === 3);
  }
  {
    // work for a troop, and the tanks
    const mem = wing((m) => (POWER(m), m.set16(STATION_DS + 17, GATES | 1)));
    const from = locations(mem).find((l) => l.n !== SLOT && l.kind < 0x20 && trainable(mem, l)[0] === 0x8aa + 27 * (mem.u8(l.ds + 9) - 1))!;
    const id = mem.u8(from.ds + 9);
    const t = 0x8aa + 27 * (id - 1);
    walkTo(mem, ROOM.crawler);
    const alone = choice(mem, "crawler")!.blocked ?? "";
    walkTo(mem, ROOM.sanded);
    const alone2 = choice(mem, "dig")!.blocked ?? "";
    const shut = go(mem, "left") === ROOM.sanded;
    mem.set8(from.ds + 9, mem.u8(t + 1));
    mem.set8(t + 1, 0);
    mem.set16(t + 4, SLOT_DS);
    mem.set8(SLOT_DS + 9, id);
    mem.set8(t + 0x1a, R.crew);
    act(mem, "dig");
    const through = go(mem, "left") === ROOM.buried && go(mem, "right") === ROOM.sanded && !choice(mem, "dig");
    const h0 = mem.u8(SLOT_DS + 0x14);
    take(mem, ROOM.crawler, "crawler");
    ok("the sand and the crawler are work for a troop there: a way through, and a harvester for the station", /no troop of yours/.test(alone) && /no troop of yours/.test(alone2) && shut && through && mem.u8(SLOT_DS + 0x14) === h0 + 1 && !choice(mem, "crawler") && stationState(mem)!.dug && stationState(mem)!.crawler);
    walkTo(mem, ROOM.tanks);
    const choked = choice(mem, "makers")!.blocked ?? "";
    mem.set8(STATION_DS + 100, mem.u8(STATION_DS + 100) | 0x20);
    mem.set8(SLOT_DS + 0x12, 40);
    act(mem, "makers");
    ok("the little makers go down the third pipe once it's clear: more spice under the station", /third pipe/.test(choked) && mem.u8(SLOT_DS + 0x12) === 40 + R.west.makers[0] && !choice(mem, "makers"));
    const men0 = mem.u8(t + 0x1a);
    take(mem, ROOM.infirmary, "find-medicine");
    ok("the infirmary's medicines put the sick of the troop there back on their feet", mem.u8(t + 0x1a) === men0 + R.west.sick[0]);
  }
  {
    // the plan
    const mem = wing((m) => stationWalked(m));
    ok("no plan before it's found", !hasPlan(mem));
    walkTo(mem, ROOM.records);
    act(mem, "find-plan");
    stationWalked(mem);
    const p = stationPlan(mem);
    const been = p.rooms.filter((x) => x.been).map((x) => x.room).sort((a, b) => a - b).join();
    ok(
      "the plan shows the rooms you've been in, the ways you haven't taken, no more",
      hasPlan(mem) && been === [ROOM.corridor, ROOM.records].join() && p.rooms.filter((x) => !x.been).map((x) => x.room).sort((a, b) => a - b).join() === [ROOM.quarters, ROOM.gate, ROOM.mess, ROOM.crossing, ROOM.outerPassage, ROOM.southCrossing].sort((a, b) => a - b).join(),
      been,
    );
    for (const room of [ROOM.tower, ROOM.darkPassage, ROOM.gate]) stationWalked((mem.set8(4, room), mem));
    const q = stationPlan(mem);
    const way = (a: number, b: number) => q.ways.find((w) => (w.from === a && w.to === b) || (w.from === b && w.to === a));
    ok("a shut door is a shut door, not what's behind it; the chute has one direction", way(ROOM.tower, ROOM.darkPassage)?.shut === true && way(ROOM.gate, ROOM.gallery)?.shut === true && !q.rooms.some((x) => x.room === ROOM.gallery) && way(ROOM.darkPassage, ROOM.crawler)?.oneWay === true && !way(ROOM.corridor, ROOM.mess)?.oneWay && new Set(q.ways.map((w) => [w.from, w.to].sort().join())).size === q.ways.length);
    // a save holds all of it
    const saved = new DuneSave(read(stilgar));
    const m2 = new GameMemory(saved.data);
    ensureStation(m2, R, rng(2));
    for (let i = 0; i < STATION_SIZE; i++) m2.set8(STATION_DS + i, mem.u8(STATION_DS + i));
    const back = new GameMemory(new DuneSave(saved.serialize()).data);
    ok("a save keeps what was found, and the plan with it", hasPlan(back) && stationPlan(back).rooms.length === q.rooms.length);
  }
  {
    // the fifth's: the gate hall was room 3 then
    for (const [was, now] of [[2, ROOM.quarters], [3, ROOM.gate], [4, ROOM.cistern], [13, ROOM.glass], [16, ROOM.robot]] as const) {
      const five = deep().mem;
      const state = Array.from({ length: STATION_SIZE - 83 }, (_, i) => five.u8(STATION_DS + 83 + i));
      for (let i = 3; i < 83; i++) five.set8(STATION_DS + i, i);
      five.set8(STATION_DS + 2, 5);
      // read then: the quarters, the gate hall, the cistern, the gallery, the workshop (bit 0)
      five.set16(STATION_DS + 84, (1 << 2) | (1 << 3) | (1 << 4) | (1 << 6) | 1);
      five.set16(4, (STATION_KIND << 8) | was);
      five.set16(6, (SLOT << 8) | 0x80);
      const done = !isStation(five) && ensureStation(five, R, rng(0)) && isStation(five) && !ensureStation(five, R, rng(0));
      const read = Array.from({ length: STATION_ROOMS - 1 }, (_, i) => i + 2).filter((n) => (five.set8(4, n), !visit(five).first));
      five.set8(4, now);
      ok(
        `a save with the fifth station, Paul in what was room ${was}: still there, everything kept, the west wing new`,
        done && stationRoom(five) === now && state.every((b, i) => i === 1 || i === 2 || five.u8(STATION_DS + 83 + i) === b) && read.join() === [ROOM.quarters, ROOM.cistern, ROOM.gallery, ROOM.robot, ROOM.gate].join() && stationPlan(five).rooms.filter((x) => x.been).length === 5 && !hasPlan(five) && (now === ROOM.quarters ? go(five, "right", "right") === ROOM.gate : true),
        read.join(),
      );
    }
  }

  {
    // the worm hall
    const a = deep().mem;
    ok("the worm hall: the last door waits for a choice about the teeth", down(a) === ROOM.wormHall && go(a, "up") === ROOM.wormHall && ids(a) === "teeth,rest,blue");
    const [k0, c0] = [sum(a, 0x16), a.u8(0x29)];
    const t = act(a, "teeth");
    ok("taking the teeth: krys knives, less charisma, and the door opens by itself", sum(a, 0x16) === k0 + R.teeth[0] && a.u8(0x29) === Math.max(1, c0 + deeds.wormTeeth) && /slides aside/.test(t) && !choice(a, "teeth") && !choice(a, "rest") && go(a, "up") === ROOM.machine);
    ok("the machine speaks of what he did with them", /You took the teeth/.test(visit(a).text));
    const b = deep().mem;
    down(b);
    const c1 = b.u8(0x29);
    act(b, "rest");
    ok("laying them to rest: more charisma, the door opens too", b.u8(0x29) === Math.min(0xc8, c1 + deeds.wormRest) && go(b, "up") === ROOM.machine && /laid the teeth to rest/.test(visit(b).text));
    follow(b, 5);
    follow(b, 7);
    ok("the Fremen with him stop at the door", /Stilgar and Chani stop at the door/.test(visit(b).text), visit(b).text.slice(0, 60));
    follow(b, 5, false);
    // the blue water
    go(b, "down");
    const withChani = !choice(b, "blue")!.blocked;
    follow(b, 7, false);
    const smell = /smells of death/.test(choice(b, "blue")!.blocked ?? "");
    b.set8(0x0a, b.u8(0x0a) | 2);
    const troops = motivation(b);
    for (const x of troops) b.set8(x + 0x15, 30);
    const said = act(b, "blue");
    const up = troops.filter((x) => b.u8(x + 0x15) === 30 + R.blue[0]).length;
    ok("the blue water: Chani or the Water of Life, then one sietch's troops share it, once", withChani && smell && up > 0 && up < troops.length && troops.every((x) => [30, 30 + R.blue[0]].includes(b.u8(x + 0x15))) && /motivation up by 20/.test(said) && !choice(b, "blue"), `${up} of ${troops.length} troops`);
  }

  {
    // the station's work: a troop of yours there, and what it brought
    const { mem } = deep(false);
    // (a troop moved there as the game does it: out of its sietch's list, into the station's, what it carries counted in the store)
    const from = locations(mem).find((l) => l.n !== SLOT && l.kind < 0x20 && trainable(mem, l)[0] === 0x8aa + 27 * (mem.u8(l.ds + 9) - 1))!;
    const id = mem.u8(from.ds + 9);
    const t = 0x8aa + 27 * (id - 1);
    const send = (men: number, ...items: number[]) => {
      if (mem.u8(SLOT_DS + 9) !== id) {
        mem.set8(from.ds + 9, mem.u8(t + 1));
        mem.set8(t + 1, 0);
        mem.set16(t + 4, SLOT_DS);
        mem.set8(SLOT_DS + 9, id);
      }
      mem.set8(t + 0x1a, men);
      mem.set8(t + 0x19, items.reduce((a, i) => a | (0x80 >> i), 0));
      for (let i = 0; i < 7; i++) mem.set8(SLOT_DS + 0x14 + i, items.includes(i) ? 1 : 0);
    };
    const store = (i: number) => mem.u8(SLOT_DS + 0x14 + i);
    const holds = (i: number) => !!(mem.u8(t + 0x19) & (0x80 >> i));
    for (let i = 0; i < 7; i++) mem.set8(SLOT_DS + 0x14 + i, 0);
    go(mem, "down", "left");
    const deepText = (room: number) => (mem.set8(4, room), stationSeen(mem, room), visit(mem).text);
    const dark = [ROOM.glass, ROOM.globe, ROOM.moulds].map(deepText);
    mem.set8(4, ROOM.quarters);
    ok("the quarters: a work list on the wall, once there's light", /third pipe/i.test(act(mem, "worklist")) && /a troop has to come here/.test(act(mem, "worklist")) && !!choice(mem, "worklist"));
    walkTo(mem, ROOM.cistern);
    ok("the cistern's third pipe waits for the main line", /main line/.test(choice(mem, "pipe")!.blocked ?? "") && !choice(mem, "flood"));
    walkTo(mem, ROOM.hangar);
    const nobody = choice(mem, "main")!.blocked ?? "";
    send(R.crew - 1, 0, 1);
    const few = choice(mem, "main")!.blocked ?? "";
    send(R.crew);
    const bare = choice(mem, "main")!.blocked ?? "";
    const seat = go(mem, "left", "left", "left") === ROOM.quarters && roomSeating(mem).leaders.length === 1 && /moved in/.test(visit(mem).text);
    ok("the troop's leader sits in the quarters, and he lets Paul through to the corridor and everywhere from there (he'd stop him on the way to a room above 3)", seat && go(mem, "right") === ROOM.corridor && !roomSeating(mem).leaders.length && go(mem, "up", "down", "right", "up", "down", "right", "down", "up") === ROOM.hangar);
    ok("the main line: no troop there, too few men, or none of the machines with them, and it says which", /no troop of yours is here/.test(nobody) && few.includes(`you have ${R.crew - 1} here`) && /haven't got a harvester or an ornithopter/.test(bare) && !choice(mem, "press"));
    send(R.crew, 0, 1);
    const line = act(mem, "main");
    ok("the troop's harvester and ornithopter go into it, out of its hands and the store", /lamps/.test(line) && !holds(0) && !holds(1) && !store(0) && !store(1) && stationState(mem)!.main && !choice(mem, "main") && ids(mem).includes("press"));
    ok("the ways down are lit from then on", go(mem, "left", "up") === ROOM.gallery && /Lamps burn/.test(visit(mem).text) && go(mem, "up") === ROOM.shaft && /rim are lit/.test(visit(mem).text) && walkTo(mem, ROOM.cistern) === ROOM.cistern);
    const lit = [ROOM.glass, ROOM.globe, ROOM.moulds].map(deepText);
    mem.set8(4, ROOM.cistern);
    ok("and the rooms below have woken up a little too", lit.every((t, i) => t !== dark[i] && t.startsWith(dark[i]) && /main line came on|main line on/.test(t)));
    const spice = () => [mem.u8(SLOT_DS + 0x11), mem.u8(SLOT_DS + 0x12)];
    act(mem, "pipe");
    const near = locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT);
    for (const l of near) mem.set8(l.ds + 0x1a, 0);
    const hungry = choice(mem, "flood")!.blocked ?? "";
    mem.set8(SLOT_DS + 0x1a, R.feed);
    const [size, d0] = spice();
    const flooded = act(mem, "flood", 99);
    const [size1, d1] = spice();
    ok(
      "the third pipe cleared: water and bulbs down it make spice, density up, the field bigger and prospected",
      /something living/.test(hungry) && d1 > d0 && d1 - d0 >= R.flood[0] && d1 - d0 <= R.flood[1] && size1 === size + R.field && !mem.u8(SLOT_DS + 0x1a) && !!(mem.u8(SLOT_DS + 0x0a) & 0x40) && flooded.includes(`${d0} → ${d1}`) && !/worm/.test(flooded),
      `${d0} → ${d1}, field ${size} → ${size1}`,
    );
    stationSeen(mem, ROOM.cistern);
    ok("…every few days, with the pump, a day sooner with somebody to look after it", /again in 2 days/.test(choice(mem, "flood")!.blocked ?? "") && /again in 2 days/.test(choice(mem, "pump")!.blocked ?? "") && R.pump === 3 && /spice density/.test(stationStatus(mem, R) ?? ""), `${choice(mem, "flood")!.blocked} | ${choice(mem, "pump")!.blocked} | ${stationStatus(mem, R)}`);
    const again = (...items: number[]) => {
      mem.set16(2, mem.u16(2) + R.pump * 16);
      send(R.crew, ...items);
      mem.set8(SLOT_DS + 0x1a, R.feed);
      return act(mem, "flood");
    };
    const [lost, lifted] = [again(0), again(0, 1)];
    ok("a worm may come: it takes the harvester there, unless an ornithopter is there to lift it", /The harvester doesn't/.test(lost) && /in the air before/.test(lifted) && holds(0) && store(0) === 1, `${lost.slice(-60)} | ${lifted.slice(-60)}`);
    mem.set8(SLOT_DS + 0x12, 250);
    mem.set16(2, mem.u16(2) + R.pump * 16);
    ok("it can't get richer than the game allows", /as rich as it gets/.test(choice(mem, "flood")!.blocked ?? ""));
    // the press
    walkTo(mem, ROOM.hangar);
    send(R.crew);
    const blunt = choice(mem, "press")!.blocked ?? "";
    send(R.crew, 3);
    act(mem, "press");
    ok("the press wants a laser gun for its cutting head", /nobody here has a laser gun/.test(blunt) && !holds(3) && !store(3) && ids(mem) === "mend,makeHarvester,makeOrni,makeLaser,makeWeirding");
    mem.set16(0xa0, 39);
    const poor = choice(mem, "makeHarvester")!.blocked ?? "";
    mem.set16(0xa0, 300);
    const made = act(mem, "makeHarvester");
    ok("it makes a harvester out of spice, for the station's store, then cools for 2 days, or one with the smiths there", /400 kg/.test(poor) && /a harvester/.test(made) && store(0) === 1 && mem.u16(0xa0) === 260 && /cooling, again (in 1 day|tomorrow)/.test(choice(mem, "makeOrni")!.blocked ?? ""), `${choice(mem, "makeOrni")!.blocked}; ` + poor);
    const next = (): void => mem.set16(2, mem.u16(2) + R.work * 16);
    next();
    const noKnife = choice(mem, "makeLaser")!.blocked ?? "";
    send(R.crew, 2);
    act(mem, "makeLaser");
    const gun = !store(2) && !holds(2) && store(3) === 1;
    next();
    const oneGun = choice(mem, "makeWeirding")!.blocked ?? "";
    mem.set8(SLOT_DS + 0x17, 2);
    act(mem, "makeWeirding");
    next();
    mem.set8(t + 3, mem.u8(t + 3) | 0x40);
    ok("a laser gun out of a krys knife, a weirding module out of two laser guns; none of it without the troop, those who live there are too few", /there are none here/.test(noKnife) && gun && /there is one here/.test(oneGun) && !store(3) && store(4) === 1 && /it takes 30 men: 15 live here, and no troop of yours is with them/.test(choice(mem, "makeOrni")!.blocked ?? ""), `${noKnife} | ${oneGun} | ${choice(mem, "makeOrni")!.blocked}`);
  }

  {
    // sent there with the game's own MOVE TROOP, and what it does there by the game's own hours
    const { mem, map } = deep(false);
    act((go(mem, "down"), mem), "plate");
    const ctx = makeCtx(condit, mem, () => "");
    bindWorld(mem, map);
    const station = location(mem, SLOT)!;
    const from = locations(mem).filter((l) => l.n !== SLOT && l.kind < 0x20 && trainable(mem, l).some((x) => mem.u8(x + 0x19) & 0x80 && mem.u8(x + 0x1a) >= R.crew))[0];
    const t = trainable(mem, from).find((x) => mem.u8(x + 0x19) & 0x80 && mem.u8(x + 0x1a) >= R.crew)!;
    // Paul waits outside, so nobody holds him up
    const sent = sendTroop(ctx, map, t, SLOT_DS);
    let hours = 0;
    while (hours < 400 && !trainable(mem, station).includes(t)) (passHours(ctx, 1), hours++);
    ok("a troop is sent there with MOVE TROOP, and arrives with its harvester", !!sent && trainable(mem, station).includes(t) && mem.u8(SLOT_DS + 0x14) >= 1 && mem.u8(t + 0x19) & 0x80 ? true : false, `from ${from.name}, ${hours} hours, store ${mem.u8(SLOT_DS + 0x14)}`);
    const visitAt = (room: number) => (mem.set8(4, room), visit(mem));
    mem.set16(6, (SLOT << 8) | 0x80);
    ok("…and can do the station's work", visitAt(ROOM.hangar).choices.some((c) => c.id === "main" && /ornithopter/.test(c.blocked ?? "") && !/harvester/.test(c.blocked ?? "")), visitAt(ROOM.hangar).choices.find((c) => c.id === "main")?.blocked ?? "");
    // it mines the field the station lies on, once it's prospected (flooding shows it)
    mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) | 0x40);
    applyJob(mem, t, 0);
    const [spice, density] = [mem.u16(0xa0), mem.u8(SLOT_DS + 0x12)];
    let mined = 0;
    for (let i = 0; i < 40; i++) mined += passHours(ctx, 1).spice ?? 0;
    ok("a troop mines the station's field by the game's own rules", mem.u8(SLOT_DS + 0x12) < density && mined > 0, `density ${density} → ${mem.u8(SLOT_DS + 0x12)}, ${mined * 10} kg in all, stock ${spice} → ${mem.u16(0xa0)}`);
  }

  {
    // beside the worm hall
    const { mem } = deep();
    down(mem);
    const looks = (...want: string[]) => {
      const was = Buffer.from(bytes(mem));
      const said = want.map((id) => act(mem, id as StationChoiceId));
      return ids(mem) === want.join() && said.every((t) => t.length > 60) && Buffer.from(bytes(mem)).equals(was);
    };
    ok("left of the worm hall: a passage, the glass hall, then the globe, and back, before anything is done about the teeth", go(mem, "left") === ROOM.smoothPassage && looks("groove", "prints") && /twenty-one/.test(act(mem, "prints")) && go(mem, "left") === ROOM.glass && looks("glass", "marks") && go(mem, "left") === ROOM.globe && looks("arrakeen", "turn") && go(mem, "left", "up") === ROOM.globe && go(mem, "right", "right", "right") === ROOM.wormHall);
    ok("right of it: the hall of moulds, then the workshop, and back", go(mem, "right") === ROOM.moulds && looks("hollow", "places") && go(mem, "right") === ROOM.robot && go(mem, "left", "left", "right", "right") === ROOM.robot);
    // the robot
    const near = locations(mem).filter((l) => l.kind < 0x20 && l.n !== SLOT);
    for (const l of near) for (const off of [0x14, 0x15, 0x17]) mem.set8(l.ds + off, 0);
    ok("the robot: nothing to spare for it, and it says so", visit(mem).first && ids(mem) === "heart,arm,eye" && visit(mem).choices.every((c) => /to spare/.test(c.blocked ?? "")) && act(mem, "eye").includes("to spare"));
    stationSeen(mem, ROOM.robot);
    for (const l of near) for (const off of [0x14, 0x15, 0x17]) mem.set8(l.ds + off, 9);
    mem.set8(0x29, 100);
    const [h0, o0, g0] = [0x14, 0x15, 0x17].map((o) => sum(mem, o));
    const heart = act(mem, "heart");
    const between = visit(mem);
    act(mem, "eye");
    const last = choice(mem, "arm")!;
    ok(
      "a harvester and a laser gun go into it, one each: what it has and what it wants",
      /tick/.test(heart) && /harvester's cell/.test(between.text) && /an arm and an eye/.test(between.text) && ids(mem) === "arm" && sum(mem, 0x14) === h0 - 1 && sum(mem, 0x17) === g0 - 1 && mem.u8(0x29) === 100 && /robot has 2 of 3 parts/.test(stationStatus(mem, R) ?? ""),
    );
    ok("the last part says what it will cost: 10 charisma as the game shows it", /the robot wakes, and it costs you 10 charisma/.test(last.info) && !/wakes/.test(between.choices[0].info), last.info);
    follow(mem, 5);
    const woke = act(mem, "arm");
    follow(mem, 5, false);
    ok("an ornithopter's joint, and it wakes: charisma 50 → 40", /Who won/.test(woke) && /Stilgar has a knife out/.test(woke) && /50 → 40/.test(woke) && mem.u8(0x29) === 100 + deeds.robotWoken && sum(mem, 0x15) === o0 - 1 && stationState(mem)!.robot === 3 && !/robot/.test(stationStatus(mem, R) ?? ""));
    const talk = () => act(mem, "talk");
    const one = talk();
    act((go(mem, "left", "left"), mem), "rest");
    go(mem, "up");
    stationSeen(mem, ROOM.machine);
    go(mem, "down", "right", "right");
    const met = talk();
    act((go(mem, "left", "left", "up"), mem), "seal");
    go(mem, "down", "right", "right");
    const after = talk();
    ok("awake it can be talked to, and it knows what became of the machine", ids(mem) === "search,fortress,carry,talk" && /behind the slab/.test(one) && /next door/.test(met) && /You shut it in/.test(after) && [one, met, after].every((t) => /what you want it to do/.test(t)));
  }

  {
    // the robot once it's awake (engine/robot.ts): its jobs
    const awake = () => {
      const { mem, map } = deep();
      down(mem);
      for (const l of locations(mem)) if (l.kind < 0x20) for (const off of [0x14, 0x15, 0x17]) mem.set8(l.ds + off, 9);
      go(mem, "right", "right");
      stationSeen(mem, ROOM.robot);
      for (const p of ["heart", "eye", "arm"] as const) act(mem, p);
      mem.set8(0x29, 100);
      return { mem, map };
    };
    const later = (mem: GameMemory, days: number) => mem.set16(2, mem.u16(2) + 16 * days);
    const FORT = (mem: GameMemory) => /at (.+);/.exec(choice(mem, "fortress")!.info)![1];
    {
      const { mem } = awake();
      const before = Buffer.from(bytes(mem));
      const off = act(mem, "carry");
      ok("sent with water: gone for two days, the workshop empty, nothing to ask of it", /back in two days/.test(off) && ids(mem) === "" && /workshop is empty/.test(visit(mem).text) && /in 2 days/.test(visit(mem).text) && /the robot back in 2 days/.test(stationStatus(mem, R) ?? "") && stationState(mem)!.robotAway && !stationState(mem)!.robotAwake, stationStatus(mem, R) ?? "");
      ok("…only its own bytes tell of it", bytes(mem).every((b, i) => b === before[i] || i >= 101) && !go(mem, "left") === false && !choice(mem, "walkMoulds"));
      go(mem, "right");
      later(mem, 1);
      const soon = visit(mem).text;
      later(mem, 1);
      ok("…back on its day, with what it has to tell", /back tomorrow/.test(soon) && /The robot is back/.test(visit(mem).text) && ids(mem) === "report" && /the robot is back/.test(stationStatus(mem, R) ?? "") && !stationState(mem)!.robotAway);
      const told = act(mem, "report");
      ok("…charisma 50 → 52, and it can be sent again", /threw stones/.test(told) && /50 → 52/.test(told) && mem.u8(0x29) === 104 && robotState(mem).trips === 1 && ids(mem) === "search,fortress,carry,talk", told);
      const said = new Set([told]);
      for (let i = 1; i < R.robot.trips; i++) {
        act(mem, "carry");
        later(mem, 2);
        said.add(act(mem, "report"));
      }
      ok("five trips win back what waking it cost, and no more; each has its own story", mem.u8(0x29) === 100 - deeds.robotWoken && said.size === R.robot.trips && /every village/.test(choice(mem, "carry")!.blocked ?? ""), `charisma ${mem.u8(0x29) >> 1}`);
      act(mem, "fortress");
      later(mem, 150);
      ok("left alone for months, it's still back", ids(mem) === "report");
    }
    {
      const { mem } = awake();
      const name = FORT(mem);
      const f = locations(mem).find((l) => l.name === name)!;
      for (const i of [0, 1, 2, 3, 4, 5]) mem.set8(f.ds + 0x14 + i, 6);
      const men = () => Array.from({ length: 68 }, (_, i) => mem.u8(0x8aa + 27 * i + 0x1a)).join();
      const m0 = men();
      const go4 = act(mem, "fortress");
      later(mem, 4);
      const got = act(mem, "report", 99);
      const left = [0, 1, 2, 3, 4, 5].map((i) => mem.u8(f.ds + 0x14 + i));
      ok("sent to the closest fortress: laser guns, ornithopters and harvesters broken there, nothing else, and no man hurt", go4.includes(name) && /four days/.test(go4) && /laser guns?, .*ornithopters? and .*harvesters?/i.test(got) && got.includes(name) && left[0] < 6 && left[1] < 6 && left[3] < 6 && left[2] === 6 && left[4] === 6 && left[5] === 6 && men() === m0 && !choice(mem, "arm"), got);
      ok("…what it says it broke is what's gone", (() => {
        const n = (w: string) => ["no", "one", "two", "three", "four"].indexOf((new RegExp(`(\\w+) ${w}`, "i").exec(got)?.[1] ?? "").toLowerCase());
        return n("harvesters?") === 6 - left[0] && n("ornithopters?") === 6 - left[1] && n("laser guns?") === 6 - left[3];
      })(), left.join());
      // a garrison that holds everything in its hands
      const t = 0x8aa + 27 * (mem.u8(f.ds + 9) - 1);
      mem.set8(t + 0x19, 0x90);
      for (const i of [0, 1, 3]) mem.set8(f.ds + 0x14 + i, i === 1 ? 0 : 1);
      act(mem, "fortress");
      later(mem, 5);
      const seen = act(mem, "report", 0);
      ok("…out of the garrison's hands too, when nothing lies about", /one laser gun/i.test(seen) && /one harvester/i.test(seen) && !/ornithopter/.test(seen) && mem.u8(t + 0x19) === 0 && [0, 1, 3].every((i) => mem.u8(f.ds + 0x14 + i) === 0), seen);
      const c0 = mem.u8(0x29);
      ok("…seen there: home without its arm, and it wants another before it goes anywhere", /arm is gone/.test(seen) && ids(mem) === "arm" && /Where its arm was/.test(visit(mem).text) && /wants an arm/.test(stationStatus(mem, R) ?? "") && !/wakes/.test(choice(mem, "arm")!.info), choice(mem, "arm")!.info);
      const again = act(mem, "arm");
      ok("…mended with one more ornithopter, and it costs no charisma this time", /more careful with this one/.test(again) && mem.u8(0x29) === c0 && ids(mem) === "search,fortress,carry,talk");
    }
    {
      // the search
      const { mem, map } = awake();
      mem.set8(0x2a, 0x60);
      const rules = DEFAULT_EVENTS;
      const world = (done: QuestLogType): StationWorld => ({ map, rules, done });
      const send = (m: GameMemory, w: StationWorld, v: number[]) => {
        let i = 0;
        const r = { rand: () => v[i++ % v.length] };
        stationDo(m, R, "search", deeds, r, w);
        later(m, 4);
        const text = stationDo(m, R, "report", deeds, r, w);
        keepFind(m, w);
        return text;
      };
      let bad = "";
      const kinds = new Set<string>();
      for (let i = 0; i < 60; i++) {
        const m = mem.clone();
        const w = world(new QuestLog());
        const n0 = spotsNow(m, rules, w.done).length;
        const text = send(m, w, [i, i * 7 + 1, i * 13 + 5]);
        const now = spotsNow(m, rules, w.done);
        const p = w.done.keys().map(parseSpotKey)[0];
        const home = p && locations(m).find((l) => l.n === p.homeN);
        if (now.length !== n0 + 1 || !p || !home) bad ||= `${i}: ${now.length - n0} found`;
        else {
          kinds.add(p.kind);
          const x = ((p.lon - m.u16(home.ds + 2)) << 16) >> 16;
          const y = p.latF - (((m.u16(home.ds + 4) & 0xff) << 24) >> 24) * 256;
          if (home.status & 0x80 || !text.includes(home.name) || !text.includes(squaresTo(x, y))) bad ||= `${i}: ${home.name} ${text}`;
          if (Math.abs(x) + Math.abs(y) < 3 || Math.abs(x) > 24 || Math.abs(y) > 24) bad ||= `${i}: ${x},${y}`;
          if (p.kind === "reverendMothers") bad ||= `${i}: the Mothers`;
        }
        // nothing on your map of Dune changed: no place shown
        if (locations(m).some((l, k) => (l.status & 0x80) !== (locations(mem)[k].status & 0x80))) bad ||= `${i}: a place shown`;
      }
      ok("the search: one spot not met before, by a sietch on your map, where it says; no place is ever shown", !bad && kinds.size >= 2, bad || [...kinds].join());
      const m = mem.clone();
      const w = world(new QuestLog());
      send(m, w, [2, 3, 4]);
      const p = w.done.keys().map(parseSpotKey)[0]!;
      const home = locations(m).find((l) => l.n === p.homeN)!;
      // out of that sietch on foot: it's on your map there
      m.set16(0x1150, home.ds);
      m.set16(6, 0);
      m.set8(0x11c9, 0);
      const fm = footMapNow(new FootMaps(w.done) as never, m, rules, map);
      ok("…it's on your map on foot from there, for good", !!fm && fm.spots.some((c) => c.kind === p.kind && spotShown(c)), fm ? fm.spots.map((c) => c.kind).join() : "not on foot here");
      let n = 0;
      for (; n < 30 && !stationVisit((later(mem, 4), mem), R, deeds, w)!.choices[0].blocked; n++) send(mem, w, [n, n + 1, n + 2]);
      const all = spotsNow(mem, rules, w.done);
      ok("…until there's nothing left to find: never more than a game has of each", n > 3 && n < 30 && /nothing round your sietches/.test(stationVisit(mem, R, deeds, w)!.choices[0].blocked ?? "") && (["cistern", "spiceBlow", "botanists"] as const).every((k) => all.filter((c) => c.kind === k).length <= rules.spots[k].max), `${n} searches`);
    }
    {
      // at home it does the men's work
      const { mem } = awake();
      mem.set8(STATION_DS + 100, mem.u8(STATION_DS + 100) & ~F2_MAIN); // (a main line somebody cut again)
      mem.set8(SLOT_DS + 0x14, 1);
      mem.set8(SLOT_DS + 0x15, 1);
      go(mem, "left", "left", "down", "down", "down", "right");
      const t = 0x8aa + 27 * 40;
      const can = !choice(mem, "main")!.blocked;
      const said = act(mem, "main");
      ok("the main line without a single man: the robot does it", stationRoom(mem) === ROOM.hangar && can && /The robot takes the two cells/.test(said) && /work of 30 men/.test(said) && !/motivation/.test(said) && stationState(mem)!.main, said.slice(0, 80));
      const id = mem.u8(t);
      const from = locations(mem).find((l) => l.kind < 0x20 && l.n !== SLOT && trainable(mem, l)[0] === 0x8aa + 27 * (mem.u8(l.ds + 9) - 1))!;
      const k = mem.u8(from.ds + 9);
      const x = 0x8aa + 27 * (k - 1);
      mem.set8(from.ds + 9, mem.u8(x + 1));
      mem.set8(x + 1, 0);
      mem.set16(x + 4, SLOT_DS);
      mem.set8(SLOT_DS + 9, k);
      mem.set8(x + 0x1a, 5);
      mem.set8(x + 0x19, 0);
      mem.set8(x + 0x15, 40);
      walkTo(mem, ROOM.cistern);
      const dug = act(mem, "pipe");
      ok("…with too few men there: it does it too, and they don't like it", id > 0 && stationRoom(mem) === ROOM.cistern && /The robot goes in head first/.test(dug) && /motivation down by 5/.test(dug) && mem.u8(x + 0x15) === 35, dug.slice(-120));
      mem.set8(x + 0x1a, R.crew);
      mem.set8(SLOT_DS + 0x1a, R.feed);
      const fed = act(mem, "flood", 99);
      ok("…with enough men it leaves it to them", !/robot/i.test(fed) && mem.u8(x + 0x15) === 35);
      mem.set8(x + 0x1a, 5);
      later(mem, 4);
      mem.set8(SLOT_DS + 0x1a, R.feed);
      walkTo(mem, ROOM.robot);
      const there = stationRoom(mem) === ROOM.robot;
      act(mem, "carry");
      walkTo(mem, ROOM.cistern);
      ok("…and while it's out the men are wanted again", there && stationRoom(mem) === ROOM.cistern && /it takes 30 men, and you have 5 here/.test(choice(mem, "flood")!.blocked ?? ""), choice(mem, "flood")!.blocked ?? "");
    }
    {
      // who won?
      const story = () => {
        const { mem } = awake();
        go(mem, "left");
        const moulds = act(mem, "walkMoulds");
        go(mem, "left", "left", "left");
        const glass = act(mem, "walkGlass");
        go(mem, "left");
        const offered = !!choice(mem, "walkGlobe");
        const globe = act(mem, "walkGlobe");
        const once = !choice(mem, "walkGlobe");
        go(mem, "right");
        go(mem, "right", "right");
        act(mem, "rest");
        go(mem, "right", "right");
        const shut = choice(mem, "sendIn")!.blocked ?? "";
        go(mem, "left", "left", "up");
        stationSeen(mem, ROOM.machine);
        go(mem, "down", "right", "right");
        return { mem, shut, said: [moulds, glass, globe], ok: offered && once && stationRoom(mem) === ROOM.robot };
      };
      const { mem: first } = awake();
      const asks = act(first, "talk");
      const a = story();
      ok("“Who won?”: it asks to be walked round, and each of the three rooms gives it something back, once", /the glass, the globe, the moulds/i.test(asks) && a.ok && /They slept here/.test(a.said[1]) && /drank all of this/.test(a.said[2]) && /I was the first/.test(a.said[0]) && /knows? what it wants now/.test(a.said[2]) && !/what it wants now/.test(a.said[0]), a.said[2].slice(-80));
      ok("then it knows what the machine wants, and what becomes of it is up to you", ids(a.mem) === "search,fortress,carry,wants,letGo,sendIn,talk" && /I'm the pattern/.test(act(a.mem, "wants")) && /stopped asking/.test(act(a.mem, "talk")) && visit(a.mem).choices.every((c) => !/hand/i.test(c.action)));
      // let go
      const b = a.mem.clone();
      b.set8(0x29, 100);
      const s0 = b.u8(SLOT_DS + 0x1a);
      const gone = act(b, "letGo");
      ok("let go: charisma 50 → 55, seedlings for the station, and it never comes back", /50 → 55/.test(gone) && b.u8(0x29) === 100 + deeds.robotFreed && b.u8(SLOT_DS + 0x1a) === s0 + R.robot.seeds && visit(b).choices.length === 0 && /they don't come back/.test(visit(b).text) && (later(b, 40), visit(b).choices.length === 0) && stationState(b)!.robotAway && !/robot/.test(stationStatus(b, R) ?? ""));
      // sent in
      const c = a.mem.clone();
      c.set8(0x29, 100);
      const broke = act(c, "sendIn");
      ok("sent in: the machine broken without an atomic, the robot with it", /laser gun/.test(broke) && stationState(c)!.machine === 3 && c.u8(0x29) === 100 + deeds.machineBroken && visit(c).choices.length === 0 && /nothing at all/.test(visit(c).text) && robotState(c).end === "broke");
      go(c, "left", "left", "up");
      ok("…the machine's room and the weather room as after the atomic", stationRoom(c) === ROOM.machine && visit(c).choices.length === 0 && go(c, "down", "down", "down", "down", "right", "right") === ROOM.weather && /dials are dead/.test(choice(c, "storm")!.blocked ?? ""));
      const d = a.mem.clone();
      go(d, "left", "left", "up");
      act(d, "seal");
      go(d, "down", "right", "right");
      ok("sealed in, the machine can't be reached any more, by it either; it can still be let go", stationState(d)!.machine === 2 && /behind the slab/.test(a.shut) && /shut for good/.test(choice(d, "sendIn")!.blocked ?? "") && !choice(d, "letGo")!.blocked);
      // Thufir
      const { mem: e } = awake();
      const without = !choice(e, "thufir");
      follow(e, 3);
      const him = Array.from({ length: 16 }, (_, i) => e.u8(0xfd8 + 16 * i + 0x0e)).indexOf(3);
      if (!choice(e, "thufir")) for (let i = 0; i < 16; i++) (follow(e, i), choice(e, "thufir") || follow(e, i, false));
      const asked = act(e, "thufir");
      ok("Thufir asks it once: one memory less to walk for", without && him >= 0 && /Mentat/.test(asked) && robotState(e).memories.join() === "glass" && !choice(e, "thufir") && (walkTo(e, ROOM.glass) === ROOM.glass && !choice(e, "walkGlass")));
      // kept in the save
      const data = a.mem.data ? new GameMemory(a.mem.clone().data) : a.mem.clone();
      ok("it's all in the save", JSON.stringify(robotState(data)) === JSON.stringify(robotState(a.mem)) && robotState(data).memories.length === 3);
    }
    {
      const p = parseEventRules('{"station": {"robot": {"search": [1, 2], "water": 1, "breaks": {"lasers": [0, 9]}, "seen": 0}}}').rules.station.robot;
      const bad = parseEventRules('{"station": {"robot": {"search": [3, 1], "trips": 8, "breaks": {"men": [1, 2]}, "colour": 1}}}');
      ok("its settings can be changed, and mistakes are named", p.search[1] === 2 && p.water === 1 && p.breaks.lasers[1] === 9 && p.seen === 0 && p.fortress[0] === R.robot.fortress[0] && bad.problems.length === 4 && JSON.stringify(bad.rules.station.robot) === JSON.stringify(R.robot), bad.problems.join("; "));
      ok("squares in words", squaresTo(5, -2) === "five squares east and two north" && squaresTo(-1, 0) === "one square west" && squaresTo(0, 3) === "three squares south");
    }
  }

  {
    // the machine
    const at = () => {
      const { mem } = deep();
      down(mem);
      act(mem, "rest");
      go(mem, "up");
      stationSeen(mem, ROOM.machine);
      return mem;
    };
    const harkonnens = (mem: GameMemory) => Array.from({ length: 68 }, (_, i) => 0x8aa + 27 * i).filter((t) => mem.u8(t + 0x10) & 0x80).reduce((n, t) => n + mem.u8(t + 0x1a), 0);
    const mem = at();
    const f = choice(mem, "ask")!;
    if (f.blocked) skip("the machine's victories", f.blocked);
    else {
      const c0 = (mem.set8(0x29, 100), 100);
      const [h0, words] = [harkonnens(mem), act(mem, "ask", 0)];
      const m = /(\d+) of (\d+) Harkonnens/.exec(words);
      ok("asked for a victory: a garrison marches out, and it costs charisma", !!m && h0 - harkonnens(mem) === +m[1] && +m[1] / +m[2] > 0.3 && mem.u8(0x29) === c0 + deeds.machineUsed, m?.[0]);
      ok("…again in 5 days; it can still be sealed or broken", /again in 5 days/.test(choice(mem, "ask")!.blocked ?? "") && !choice(mem, "seal")!.blocked);
      go(mem, "down", "down", "down", "down");
      ok("…and the plate in the gate hall stands open", stationRoom(mem) === ROOM.gate && /stands open/.test(act(mem, "plate")) && /plates stands open/.test((go(mem, "up"), visit(mem).text)));
      ok("the map's line has it", / the machine in 5 days/.test(stationStatus(mem, R) ?? ""), stationStatus(mem, R) ?? "");
      go(mem, "up", "up", "up");
      for (let i = 1; i < R.asks; i++) {
        mem.set16(2, mem.u16(2) + R.ask * 16);
        act(mem, "ask", 0);
      }
      ok("after the third it can't be sealed or broken any more", stationState(mem)!.machine === 1 && /not to you/.test(choice(mem, "seal")!.blocked ?? "") && /doors/.test(choice(mem, "break")!.blocked ?? ""));
      ok("…and leaving is still possible", go(mem, "down") === ROOM.wormHall);
    }
    const sealed = at();
    const c1 = sealed.u8(0x29);
    act(sealed, "seal");
    ok(
      "sealed: shut for good behind him, a little charisma, the weather room goes on working",
      visit(sealed).choices.length === 0 && sealed.u8(0x29) === Math.min(0xc8, c1 + deeds.machineSealed) && go(sealed, "down") === ROOM.wormHall && go(sealed, "up") === ROOM.wormHall && go(sealed, "down", "down", "down", "right", "right") === ROOM.weather && !/dead/.test(choice(sealed, "storm")!.blocked ?? "") && !/machine/.test(stationStatus(sealed, R) ?? ""),
    );
    const broken = at();
    for (const l of locations(broken)) broken.set8(l.ds + 0x19, 0);
    const none = /only an atomic/.test(choice(broken, "break")!.blocked ?? "");
    const home = nearestSietch(broken, freshMap(), (l) => !(l.status & 0x80) && l.kind < 0x20 && l.n !== SLOT)!.place;
    broken.set8(home.ds + 0x19, 1);
    const troops = motivation(broken);
    for (const x of troops) broken.set8(x + 0x15, 30);
    broken.set8(0x29, 100);
    act(broken, "break");
    const step = ((100 + deeds.machineBroken) >> 2) - (100 >> 2);
    ok("broken: it takes an atomic, every troop hears of it", none && broken.u8(home.ds + 0x19) === 0 && broken.u8(0x29) === 100 + deeds.machineBroken && troops.every((x) => broken.u8(x + 0x15) === 30 + step + R.morale), `${troops.length} troops`);
    ok(
      "…the room stays, dead; the weather room's storms and sands are over for good",
      visit(broken).choices.length === 0 && go(broken, "down", "up") === ROOM.machine && go(broken, "down", "down", "down", "down", "right", "right") === ROOM.weather && /dials are dead/.test(choice(broken, "storm")!.blocked ?? "") && /dials are dead/.test(choice(broken, "sands")!.blocked ?? "") && !/weather/.test(stationStatus(broken, R) ?? ""),
    );
  }

  {
    // the menu, and what can be clicked
    const { mem } = deep();
    const names = new Set<string>();
    const bad: string[] = [];
    let n = 0;
    const look = () => {
      const v = stationVisit(mem, R);
      for (const c of v?.choices ?? []) names.add(c.action);
      for (const s of stationSpots(mem)) {
        n++;
        const all = (v?.choices ?? []).map((c) => c.id as string);
        if (!s.areas.every(([x0, x1, y0, y1]) => x0 >= 0 && x1 <= 320 && y0 >= 0 && y1 < 152 && x0 < x1 && y0 < y1)) bad.push(`${s.id}: area`);
        if (s.act && !all.includes(s.act)) bad.push(`${s.id}: ${s.act} isn't a choice here`);
        if (s.menu && !s.menu.every((m) => all.includes(m))) bad.push(`${s.id}: menu`);
        if (!s.look && !s.act && !leadsOn(mem, s)) bad.push(`${s.id}: nothing to see`);
      }
    };
    const walk = (...dirs: Dir[]) => dirs.forEach((d) => (go(mem, d), look()));
    look();
    walk("down");
    act(mem, "lift");
    look();
    walk("up");
    const vault = spotAt(stationSpots(mem), 290, 70);
    act(mem, "mouse");
    look();
    act(mem, "knock");
    look();
    walk("up");
    mem.set8(0x2a, R.climb);
    const stairs = spotAt(stationSpots(mem), 300, 80);
    const first = stairs?.act === "stairs" && !leadsOn(mem, stairs);
    act(mem, "stairs");
    const then = leadsOn(mem, spotAt(stationSpots(mem), 300, 80)!);
    look();
    walk("up");
    act(mem, "teeth");
    mem.set8(0x0a, mem.u8(0x0a) | 2);
    act(mem, "blue");
    look();
    const sides = [spotAt(stationSpots(mem), 5, 60), spotAt(stationSpots(mem), 315, 60)].map((s) => s?.way).join();
    walk("left", "left", "right", "right", "right", "right");
    for (const l of locations(mem)) if (l.kind < 0x20 && l.n !== SLOT) for (const off of [0x14, 0x15, 0x17]) mem.set8(l.ds + off, 9);
    for (const id of ["heart", "arm", "eye"] as const) act(mem, id);
    look();
    walk("left", "left", "up");
    act(mem, "ask");
    walk("down", "down", "down", "right", "left", "down");
    ok("what the pictures' things do exists in each room, whatever was done", bad.length === 0 && n > 80, bad.join("; ") || `${n} looks`);
    ok("the worm hall's ways left and right are at its picture's edges, behind the winches", sides === "left,right", sides);
    ok("the vault's door opens the menu on its signs, the stairs are climbed, then lead down", vault?.id === "vault" && vault.menu?.length === 4 && first && then);
    ok("a small thing wins over the big one round it, and the bare wall is nothing", spotAt([{ id: "a", name: "", areas: [[0, 100, 0, 100]], look: "" }, { id: "b", name: "", areas: [[10, 20, 10, 20]], look: "" }], 15, 15)?.id === "b" && spotAt(stationSpots(mem), 200, 140) === null);
    ok("on foot the gateway in its picture leads back, near and far", gatewayFrom(2)[0].way === "up" && spotAt(gatewayFrom(2), 256, 72) !== null && spotAt(gatewayFrom(3), 243, 66) !== null && spotAt(gatewayFrom(4), 229, 68) !== null && spotAt(gatewayFrom(4), 243, 50) === null && gatewayFrom(5).length === 0 && gatewayFrom(0).length === 0);
    const tall = [1, 2, 3, 4].map((n) => gatewayFrom(n)[0].areas[0]).map(([, , a, b]) => b - a);
    ok("…and gets smaller with every step", tall.every((h, i) => !i || h < tall[i - 1]), tall.join(" "));
    for (const c of ["PUMP IT TO THE SIETCHES", "SNATCH IT OUT OF THE AIR", "MEND THE OLD ORNITHOPTER"]) names.add(c);
    ok("every choice fits the game's menu", [...names].every((x) => x.length <= 26) && names.size > 30, `${names.size} choices`);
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

// ---- its figure on the map screens (game/stationFigure.ts) ----------------
{
  const gd = (n: string) => read(join(GD, n));
  const onmapFile = loadSpriteFile(gd("ONMAP.HSQ"));
  const onmap = new SheetArt(onmapFile);
  const pal = globePalette({ por: loadSpriteFile(gd("POR.HSQ")).palette, onmap: onmapFile.palette });
  const art = { onmap, icones: new SheetArt(loadSpriteFile(gd("ICONES.HSQ"))) } as Parameters<typeof drawMapScreen>[1];
  const tab = new GameTablat(gd("TABLAT.BIN"));
  const mem = new GameMemory(new DuneSave(read(join(ROOT, "Stilgar.SAV"))).data);
  const map = new WorldMap(decodeMap(gd("MAP.HSQ")), gd("TABLAT.BIN"));
  map.mark(mem);
  ensureStation(mem, R, rng(1));
  const l = location(mem, SLOT)!;
  mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) & 0x7f);
  const view = { lon: mem.u16(l.ds + 2), lat: ((mem.u16(l.ds + 4) << 16) >> 16) };
  const W = 320;
  const shown = (m: GameMemory, reach = 0xffff, v = view): { rgb: Uint8Array; markers: MapMarker[] } => {
    m.set16(0x1176, reach);
    const markers = mapMarkers(m, map, v);
    const fb = new Uint8Array(W * 152);
    drawMapScreen(fb, art, map.cells, tab, v, markers);
    const rgb = new Uint8Array(W * 200 * 3);
    // (the screen has 6-bit colours, blown up as DOSBox does)
    fb.forEach((c, i) => (pal.get(c) ?? [0, 0, 0]).forEach((x, k) => { const six = Math.round((x * 63) / 255); rgb[i * 3 + k] = (six << 2) | (six >> 4); }));
    return { rgb, markers };
  };
  const mine = shown(mem);
  const mark = mine.markers.find((x) => x.place?.n === SLOT)!;
  ok("on the map it has a figure of its own, not the sietch's", mark?.sheet === "STATION" && mark.sprite === 0 && mine.markers.filter((x) => x.sheet === "STATION").length === 1 && shown(mem, 0).markers.find((x) => x.place?.n === SLOT)!.sprite === 1);
  const sietch = mem.clone();
  ensureStation(sietch, { ...R, on: false }, rng(1));
  const s0 = sietch.u8(l.ds + 8);
  if (s0 === STATION_KIND) sietch.set8(l.ds + 8, 5);
  const theirs = shown(sietch);
  ok("(without the station it's a sietch)", theirs.markers.find((x) => x.place?.n === SLOT)?.sheet === "ONMAP");
  const figArt = { sprite: (i: number) => onmap.sprite(i), pal };
  const at = { x: (mark.x << 16) >> 16, y: (mark.y << 16) >> 16 };
  const others = theirs.markers.filter((x) => x.place && x.place.n !== SLOT).map((x) => ({ x: (x.x << 16) >> 16, y: (x.y << 16) >> 16 }));
  const patch = (frame: Uint8Array, a = at, o = others) => {
    const out = frame.slice();
    const r = putStationFigure(out, frame, 3, figArt, a, MAP_VIEW, o);
    return { out, r };
  };
  const differ = (a: Uint8Array, b: Uint8Array, tol = 5) => {
    let n = 0;
    for (let i = 0; i < W * 152; i++) if ([0, 1, 2].some((k) => Math.abs(a[i * 3 + k] - b[i * 3 + k]) > tol)) n++;
    return n;
  };
  const full = patch(theirs.rgb);
  const [wrong, area] = [differ(full.out, mine.rgb), STATION_FIGURE.w * STATION_FIGURE.h];
  ok("the original's sietch in a frame becomes the station's figure, as the Play tab draws it (but for the sand where the sietch stuck out)", !!full.r && !full.r.far && differ(theirs.rgb, mine.rgb) > area * 0.6 && wrong < 60, `${wrong} pixels of sand differ, ${differ(theirs.rgb, mine.rgb)} without`);
  const farAway = patch(shown(sietch, 0).rgb);
  ok("…out of Paul's reach the darker one", farAway.r?.far === true && differ(farAway.out, shown(mem, 0).rgb) < 60);
  // a fade: every colour half as bright
  const dim = theirs.rgb.map((v) => v >> 1);
  const faded = patch(dim);
  ok("while the screen fades it fades with it", !!faded.r && differ(faded.out, mine.rgb.map((v) => v >> 1), 8) < 60, `${differ(faded.out, mine.rgb.map((v) => v >> 1), 8)}`);
  // the pointer over it, and a box over its right half
  const under = theirs.rgb.slice();
  const paint = (x0: number, y0: number, x1: number, y1: number, c: number[]) => { for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) c.forEach((v, k) => (under[(y * W + x) * 3 + k] = v)); };
  paint(at.x + 3, at.y - 20, at.x + 40, at.y + 20, [200, 120, 20]);
  const half = patch(under);
  let touched = 0;
  for (let y = at.y - 20; y < at.y + 20; y++) for (let x = at.x + 3; x < at.x + 40; x++) if (half.out[(y * W + x) * 3] !== 200) touched++;
  ok("a box or the pointer over it stays over it", !!half.r && touched === 0 && differ(half.out, under) > 100, `${touched} pixels of the box touched`);
  // you, standing at it (ICONES 0x4C, as the game draws you there): around the marker nothing of the sietch is left
  {
    const you = (m: GameMemory) => { m.set16(4, (m.u8(l.ds + 8) << 8) | 1); m.set16(6, (SLOT << 8) | 0x80); return m; };
    const [a, b] = [shown(you(sietch.clone())), shown(you(mem.clone()))];
    const p = patch(a.rgb);
    ok("with you standing there too, nothing of the sietch is left round your marker", !!p.r && a.markers.some((x) => x.sheet === "ICONES") && differ(a.rgb, b.rgb) > 150 && differ(p.out, b.rgb) < 25, `${differ(p.out, b.rgb)} pixels differ, ${differ(a.rgb, b.rgb)} without`);
  }
  // the map scrolled since its place was read; another place's sietch isn't taken for it; nothing there
  const moved = patch(theirs.rgb, { x: at.x + 8, y: at.y - 4 }, others.map((o) => ({ x: o.x + 8, y: o.y - 4 })));
  ok("a few steps behind a scrolling map it still finds it", moved.r?.x === at.x && moved.r.y === at.y);
  const empty = theirs.rgb.slice();
  empty.fill(0);
  ok("no sietch there: nothing is drawn", patch(empty).r === null && patch(theirs.rgb, { x: at.x, y: at.y + 60 }, others).r === null);
  const t0 = performance.now();
  for (let i = 0; i < 20; i++) patch(theirs.rgb);
  const t1 = performance.now();
  for (let i = 0; i < 5; i++) patch(empty);
  ok("quick enough for every frame", (t1 - t0) / 20 < 4 && (performance.now() - t1) / 5 < 25, `${((t1 - t0) / 20).toFixed(2)} ms, ${((performance.now() - t1) / 5).toFixed(2)} ms when it has to look for it`);
}

// ---- its pictures (game/hdStation.ts) -------------------------------------
{
  const blob = (n: number) => new Blob([new Uint8Array(n)]);
  const f = (path: string, n = 1) => ({ path, blob: blob(n) });
  ok(
    "a path for every picture, read back",
    STATION_MAIN.length === 21 + 27 + 1 && new Set(STATION_SLOTS.map((s) => s.slot)).size === STATION_SLOTS.length &&
      STATION_SLOTS.every((s) => ["PNG", "jpeg", "webp"].every((e) => {
        const p = parseStationPath(stationPicturePath(s.slot, e));
        return p?.slot === s.slot && !p.spots && p.sky === (s.views ? REF_SKY : null);
      })) &&
      parseStationPath("HD/STATION/ATTIC.PNG") === null &&
      parseStationPath("HD/STATION/NEAR@09.PNG")?.slot === "STEP1" &&
      parseStationPath("HD/STATION/FAR@09.PNG")?.slot === "STEP4" &&
      parseStationPath("HD/STATION/GATE@09.PNG") === null,
  );
  // each room's picture goes over the cave its record names
  const rooms = STATION_MAIN.filter((s) => s.section !== null);
  const cavesRound = (n: number) => [n, ...roomsNextTo(n)].map((x) => STATION_NEW_ROOMS[x - 1][0]);
  ok(
    "every room has a picture of its own (the garden two), over the cave its record names; a room and all those next to it have different caves",
    Array.from({ length: STATION_ROOMS - 1 }, (_, i) => i + 2).every((n) => rooms.filter((s) => s.room === n).length === (n === ROOM.garden ? 2 : 1) && rooms.some((s) => s.room === n && s.section === STATION_NEW_ROOMS[n - 1][0])) &&
      STATION_NEW_ROOMS.every((_, i) => new Set(cavesRound(i + 1)).size === cavesRound(i + 1).length) &&
      !cavesRound(ROOM.garden).includes(BLOOM_SECTION) && !cavesRound(ROOM.weather).includes(BLOOM_SECTION) &&
      STATION_NEW_ROOMS.every((x, i) => i === 0 || (x[0] >= 0x72 && x[0] <= 0x7d)),
    `${STATION_ROOMS} rooms, ${new Set(rooms.map((s) => s.section)).size} caves`,
  );
  {
    // the prompts and the plan of the rooms say the same: a way to the left or right is in the picture's description, and only then
    const wrong = rooms.filter((s) => s.room !== ROOM.shaft).flatMap((s) => {
      const [, up, right, , left] = STATION_NEW_ROOMS[s.room - 1];
      const says = (w: RegExp) => w.test(s.ways);
      return [
        !!left !== says(/on the left|left edge|left and on the right/) ? `${s.slot}: left` : "",
        !!right !== says(/on the right|right edge|vault door/) ? `${s.slot}: right` : "",
        up && !says(/far wall|back wall|dark end|stairway/) ? `${s.slot}: up` : "",
      ].filter(Boolean);
    });
    ok("every prompt's ways on are the ways its room has", wrong.length === 0, wrong.join("; "));
    const add = stationAddPrompt("WORMHALL")!;
    ok("the worm hall, painted before it had them, gets its two ways with a prompt of its own", /left edge/.test(add) && /right edge/.test(add) && /attached picture/.test(add) && STATION_SLOTS.filter((s) => stationAddPrompt(s.slot)).length === 1);
  }
  ok(
    "every prompt says what the room shows and where its ways on are",
    STATION_SLOTS.every((s) => {
      const t = stationPrompt(s.slot);
      return t.includes(s.about) && t.includes(s.ways) && !/undefined|null/.test(t);
    }),
  );

  ok(
    "a room you can only leave the way you came asks for no door, one that leads on for its ways; nothing keeps the middle clear",
    STATION_MAIN.filter((s) => s.section !== null).every((s) => /show no door/.test(stationPrompt(s.slot)) === ["MACHINE", "SIGNAL", "INFIRMARY", "LAMP"].includes(s.slot) && !/middle clear/.test(stationPrompt(s.slot))) && !/from outside is attached/.test(stationPrompt("MACHINE")),
  );

  const own = [f("HD/STATION/DOOR@09.PNG", 11), f("HD/STATION/NEAR@09.PNG", 12), f("HD/STATION/GATE.PNG", 13)];
  const sietch = [f(hdViewPath("DS0", REF_SKY), 21), f(hdViewPath("DS3", REF_SKY), 22), f(hdViewPath("DN24", REF_SKY), 23), f(hdRoomPath("SIET", 0x73), 24), f(hdRoomPath("SIET", 0x72), 25), f(hdRoomPath("PALACE", 0x5e), 26), f(hdCharPath(3), 27)];
  const madeFrom: string[] = [];
  const set = await stationHdFiles([...own, ...sietch], { machine: 0, room: ROOM.corridor }, async (src, slot) => {
    madeFrom.push(`${slot}<${src.path}`);
    return blob(99);
  });
  const sizeAt = (id: string) => set.filter((x) => parseHdPath(x.path)?.id === id).map((x) => x.blob.size).join();
  ok("its own pictures take the names the game knows: the door over DS0, a step back over DS1, the gate hall over its cave", sizeAt("view/DS0") === "11" && sizeAt("view/DS1") === "12" && sizeAt("room/SIET/0x73") === "13");
  ok("steps not painted, and nothing from further away: the closest picture as it is", ["DS2", "DS3", "DS4"].every((v) => sizeAt(`view/${v}`) === "12"));
  {
    const cut: string[] = [];
    const far = [f("HD/STATION/NEAR@09.PNG", 12), f("HD/STATION/FAR@09.PNG", 15), f("HD/STATION/STEP1@09.PNG", 16)];
    const out = await stationHdFiles(far, NEW_LOOK, async (src, slot) => (cut.push(`${slot}<${src.path}`), blob(88)));
    const at = (v: string) => out.filter((x) => parseHdPath(x.path)?.id === `view/${v}`).map((x) => x.blob.size).join();
    ok("2 and 3 steps back are cut out of the picture from 4, each its own; the new name goes before the old one", at("DS1") === "16" && at("DS4") === "15" && at("DS2") === "88" && at("DS3") === "88" && cut.sort().join() === "STEP2<HD/STATION/FAR@09.PNG,STEP3<HD/STATION/FAR@09.PNG", cut.join());
    const [two, three] = [stepSource(far, 2)!, stepSource(far, 3)!];
    const z = zoomRect(3200, 1520, two.zoom);
    ok("…closer by as much as the doorway grows, which stays where it is", two.zoom > three.zoom && three.zoom > 1.2 && two.zoom < 2 && Math.abs((2430 - z.x) / z.w - 0.7594) < 0.001 && z.x >= 0 && z.x + z.w <= 3200 && z.y >= 0 && z.y + z.h <= 1520, `${two.zoom.toFixed(2)} ${three.zoom.toFixed(2)}`);
    ok("the way back can be clicked on them, not on one that's from closer in", slotOf(far, { steps: 2 }, NEW_LOOK)?.own === true && slotOf(own, { steps: 3 }, NEW_LOOK)?.own === false);
    ok("only sietch views, and none of the station: the profile's sietch from there", (await stationHdFiles(sietch, NEW_LOOK, async () => null)).filter((x) => parseHdPath(x.path)?.view).map((x) => x.blob.size).join() === "23,21,22");
  }
  ok("a room not painted takes the room that stands in, never the sietch's cave", sizeAt("room/SIET/0x72") === "99" && madeFrom.sort().join() === `OUTER<HD/STATION/GATE.PNG,QUARTERS<${hdRoomPath("PALACE", 0x5e)}`, madeFrom.join());
  ok("the desert, the characters stay; other rooms don't", sizeAt("view/DN24") === "23" && set.some((x) => x.path === hdCharPath(3)) && !set.some((x) => x.path.includes("PALACE")) && set.filter((x) => x.path.includes("SIET")).length === 3);
  ok("only its views are recoloured by height", set.filter((x) => x.band).map((x) => x.blob.size).sort().join() === "11,12,12,12,12");
  ok("the set is made again when a picture changes, not for other files", stationFilesKey([...own, ...sietch]) !== stationFilesKey([...sietch, f("HD/STATION/GATE.PNG", 14)]) && stationFilesKey(own) === stationFilesKey([...own, f("WORLD/EVENTS.JSON", 5)]));
  ok("a slot's own picture is found, its stand-in only when the profile has it", stationPicture(own, "GATE")?.blob.size === 13 && stationPicture(own, "VAULT") === null && standInSource(sietch, "VAULT") === null && standInSource(sietch, "QUARTERS")?.blob.size === 26);

  // the looks rooms take later: the same cave, another file
  const later = [...own, f("HD/STATION/GATEOPEN.PNG", 31), f("HD/STATION/MACHINE.PNG", 32), f("HD/STATION/GATE.JSON", 33)];
  /** the set round a room: what's over its cave, what was made, whether people have spots there */
  const round = async (files: StationFile[], look: StationLook) => {
    const made: string[] = [];
    const out = await stationHdFiles(files, look, async (src, slot, how) => (made.push(`${slot}<${src.path.split("/").pop()}:${Object.keys(how ?? {}).filter((k) => how![k as keyof typeof how] && k !== "sharp").join("+")}`), blob(77)));
    const size = (room: number) => out.filter((x) => parseHdPath(x.path)?.id === parseHdPath(hdRoomPath("SIET", STATION_NEW_ROOMS[room - 1][0]))!.id).map((x) => x.blob.size).join();
    return { size, made: made.sort(), spots: out.filter((x) => /JSON$/.test(x.path)).length };
  };
  const gate = (machine: 0 | 1 | 2 | 3) => round(later, { machine, room: ROOM.gate });
  const [g0, g1, g3] = [await gate(0), await gate(1), await gate(3)];
  ok("the machine used: the gate hall's open plate, the people where they stood", g0.size(ROOM.gate) === "13" && g1.size(ROOM.gate) === "31" && g3.size(ROOM.gate) === "13" && g1.spots === 1);
  const [m0, m1, m3] = [await round(later, { machine: 0, room: ROOM.wormHall }), await round(later, { machine: 1, room: ROOM.wormHall }), await round(later, { machine: 3, room: ROOM.wormHall })];
  ok("the machine broken: its own picture darkened until there's another", m0.made.length === 0 && m1.size(ROOM.machine) === "32" && m3.made.join() === "MACHINEBROKEN<MACHINE.PNG:age" && m3.size(ROOM.machine) === "77", m3.made.join());
  const G = { room: ROOM.gate };
  ok("the set is made again when a room looks different, not otherwise", stationFilesKey(later, { machine: 0, ...G }) !== stationFilesKey(later, { machine: 1, ...G }) && stationFilesKey(sietch, { machine: 0, ...G }) === stationFilesKey(sietch, { machine: 1, ...G }) && stationFilesKey(later, { machine: 0, ...G }) === stationFilesKey(later, { machine: 2, ...G }));
  {
    // a cave stands for several rooms
    const both = [f("HD/STATION/GARDEN.PNG", 41), f("HD/STATION/GLASS.PNG", 42), f("HD/STATION/ROBOT.PNG", 43), f("HD/STATION/ROBOT.JSON", 44), f("HD/STATION/TOWER.PNG", 45), f(hdCharPath(3), 46)];
    const [up, below, west] = [await round(both, { machine: 0, room: ROOM.weather }), await round(both, { machine: 0, room: ROOM.smoothPassage }), await round(both, { machine: 0, room: ROOM.crossing })];
    ok("one cave, three rooms: the garden from the weather room, the glass hall from the passage to it, the tower from the crossing", up.size(ROOM.garden) === "41" && below.size(ROOM.glass) === "42" && west.size(ROOM.tower) === "45" && new Set([ROOM.garden, ROOM.glass, ROOM.tower].map((n) => STATION_NEW_ROOMS[n - 1][0])).size === 1);
    const awake = await round(both, { machine: 0, robot: true, room: ROOM.robot });
    ok("the robot awake: its own picture, else the workshop's a little brighter", awake.size(ROOM.robot) === "77" && awake.made.join() === "ROBOTAWAKE<ROBOT.PNG:age" && awake.spots === 1);
    const at = { machine: 0, room: ROOM.robot } as const;
    ok("the set is made again at every step, and when the robot wakes", new Set([{ machine: 0, room: ROOM.gate }, { machine: 0, room: ROOM.weather }, at, { ...at, robot: true }].map((l) => stationFilesKey(both, l as StationLook))).size === 4);
    const away: StationLook = { ...at, robot: "away" };
    ok(
      "the robot out: the empty workshop's picture, never the one it sits in",
      slotOf(both, { room: 16 }, away)?.slot === "ROBOTGONE" &&
        pictureFor([f("HD/STATION/ROBOT.PNG"), f("HD/STATION/ROBOTAWAKE.PNG")], "ROBOTGONE", away) === null &&
        pictureFor([f("HD/STATION/ROBOT.PNG"), f("HD/STATION/ROBOTGONE.PNG")], "ROBOTGONE", away)?.file.path === "HD/STATION/ROBOTGONE.PNG" &&
        stationFilesKey(both, away) !== stationFilesKey(both, { ...at, robot: true }),
    );
    ok("which of the rooms is on the screen follows from its number", slotOf(both, { room: 9 }, NEW_LOOK)?.slot === "GARDEN" && slotOf(both, { room: 13 }, NEW_LOOK)?.slot === "GLASS" && slotOf(both, { room: ROOM.tower }, NEW_LOOK)?.slot === "TOWER" && slotOf(both, { room: 16 }, { machine: 0, robot: true })?.slot === "ROBOTAWAKE");
  }
  {
    // the west wing: one picture for several rooms
    const pics = [f("HD/STATION/GATE.PNG", 13), f("HD/STATION/GALLERY.PNG", 14), f(hdRoomPath("HARK", 0xa7), 15), f(hdRoomPath("PALACE", 0x5e), 16)];
    const how = (files: StationFile[], slot: StationSlotInfo["slot"], look: StationLook = NEW_LOOK) => {
      const p = pictureFor(files, slot, look);
      return p && { from: p.file.path.split("/").pop()!, flip: !!p.how?.flip, lamps: p.how?.lamps?.lamps.length ?? 0, light: p.how?.age ? +p.how.age.light.toFixed(3) : 1 };
    };
    const [cross, dark, boots, wall, sand, stores, far] = (["CROSSING", "DARKWAY", "BOOTS", "WALLWAY", "SANDWAY", "STORES", "FARTOWER"] as const).map((x) => how(pics, x)!);
    ok(
      "nothing painted there: the gate hall mirrored for a crossing, and what's like the crossing mirrored back, in the dark",
      cross.from === "GATE.PNG" && cross.flip && dark.from === "GATE.PNG" && !dark.flip && dark.light < cross.light && !boots.flip && wall.from === "GATE.PNG" && !wall.flip && sand.flip && stores.from === "0X5E.PNG" && stores.flip && far.from === "0XA7.PNG" && far.flip,
      JSON.stringify({ cross, dark, sand, stores, far }),
    );
    const some = [...pics, f("HD/STATION/CROSSING.PNG", 21), f("HD/STATION/RECORDS.PNG", 22)];
    ok("a crossing painted goes for all of them, a room's own picture before it", how(some, "DARKWAY")!.from === "CROSSING.PNG" && how(some, "DARKWAY")!.flip && how(some, "SANDCROSS")!.from === "CROSSING.PNG" && how(some, "STORES")!.from === "RECORDS.PNG" && how([...some, f("HD/STATION/SANDCROSS.PNG", 23)], "SANDCROSS")!.light === 1 && pictureFor([...some, f("HD/STATION/SANDCROSS.PNG", 23)], "SANDCROSS")!.how === null);
    ok("shared pictures can't be clicked like the room's own", slotOf(some, { room: ROOM.crossing }, NEW_LOOK)?.own === true && slotOf(some, { room: ROOM.southCrossing }, NEW_LOOK)?.own === false);
    const west: StationLook = { machine: 0, power: true, west: true, room: ROOM.crossing };
    ok("the west line on: the lamps are lit in whatever picture a room has", slotShown(some, stationSlot("CROSSING")!, west).slot === "CROSSINGON" && how(some, "CROSSINGON", west)!.lamps === 1 && how(some, "PASSAGEON", west)!.from === "GALLERY.PNG" && how(some, "PASSAGEON", west)!.lamps === 3 && slotShown(some, stationSlot("CROSSING")!, { machine: 0, power: true }).slot === "CROSSING");
    ok("…in the dark passage they're smashed, and behind the wall it's day", ["DARKWAY", "OUTER", "WALLWAY", "SANDWAY", "BUTTRESS", "DEN"].every((x) => slotShown(some, stationSlot(x as "DEN")!, west).slot === x));
    ok(
      "what can't be made waits for its picture: the crawler gone, the sand dug away, the empty chair; the lamp lit can",
      pictureFor([f("HD/STATION/CRAWLER.PNG")], "CRAWLEROUT") === null && slotShown([f("HD/STATION/CRAWLER.PNG")], stationSlot("CRAWLER")!, { machine: 0, crawler: true }).slot === "CRAWLER" && slotShown([f("HD/STATION/CRAWLEROUT.PNG")], stationSlot("CRAWLER")!, { machine: 0, crawler: true, west: true }).slot === "CRAWLEROUT" &&
        slotShown([f("HD/STATION/LAMP.PNG")], stationSlot("LAMP")!, { machine: 0, lamp: "rest" }).slot === "LAMP" && slotShown([f("HD/STATION/LAMP.PNG")], stationSlot("LAMP")!, { machine: 0, lamp: "lit" }).slot === "LAMPON",
    );
    // the garden: dead, beginning to grow, in flower
    const garden = f(hdRoomPath("PALACE", 0xcf), 51);
    const green = (files: StationFile[], look: StationLook) => {
      const s = slotShown(files, stationSlot("GARDEN")!, look);
      const p = pictureFor(files, s.slot, look)!;
      return `${s.slot}<${p.file.path.split("/").pop()}${p.how?.age ? ` ${p.how.age.colour}` : ""}`;
    };
    const wet: StationLook = { machine: 0, power: true, growing: true, room: ROOM.garden };
    const gardens = [green([garden], NEW_LOOK), green([garden], wet), green([garden, f("HD/STATION/BLOOM.PNG", 52)], wet), green([f("HD/STATION/GARDEN.PNG", 53), f("HD/STATION/BLOOM.PNG", 52)], wet), green([f("HD/STATION/GARDEN.PNG", 53), f("HD/STATION/SPROUTING.PNG", 54)], wet)];
    ok("the garden has a look between dead and in flower: painted, or greener than the dead one, or the one in flower with its colour gone", gardens.join("; ") === "GARDEN<0XCF.PNG 0.22; SPROUTING<0XCF.PNG 0.52; SPROUTING<BLOOM.PNG 0.5; SPROUTING<GARDEN.PNG 1.35; SPROUTING<SPROUTING.PNG" && /pale green shoots/.test(stationPrompt("SPROUTING")) && /It shows the garden of an abandoned/.test(stationPrompt("SPROUTING")) && isHdFile(stationPicturePath("SPROUTING")), gardens.join("; "));
    // rooms in use again: a second look, and people in it
    const chars = [f("HD/CHAR/0X0E.PNG", 31), f("HD/CHAR/0X0F.PNG", 32)];
    const table = f(hdRoomPath("PALACE", 0x26), 33);
    const busy: StationLook = { ...west, used: U_MESS, people: true, room: ROOM.mess };
    const quiet: StationLook = { ...busy, people: false };
    const mess = stationSlot("MESS")!;
    const of = (files: StationFile[], look: StationLook) => {
      const s = slotShown(files, mess, look);
      const p = pictureFor(files, s.slot, look)!;
      return `${s.slot}<${p.file.path.split("/").pop()} people ${p.how?.people?.length ?? 0} lamps ${p.how?.lamps?.lamps.length ?? 0}`;
    };
    const looks = [of([...chars, table], west), of([...chars, table], quiet), of([...chars, table], busy), of([table], busy), of([...chars, table, f("HD/STATION/MESS.PNG", 34)], busy), of([...chars, f("HD/STATION/MESS.PNG", 34), f("HD/STATION/MESSON.PNG", 35)], busy), of([...chars, f("HD/STATION/MESS.PNG", 34), f("HD/STATION/MESSINUSE.PNG", 36)], busy), of([...chars, f("HD/STATION/MESS.PNG", 34), f("HD/STATION/MESSINUSE.PNG", 36)], quiet)];
    ok(
      "the mess hall has two looks: as it was, and in use, with Fremen in it while a troop is there; painted, or made from what there is",
      looks.join("; ") === ["MESSON<0X26.PNG people 0 lamps 3", "MESSINUSE<0X26.PNG people 0 lamps 3", "MESSINUSE<0X26.PNG people 3 lamps 3", "MESSINUSE<0X26.PNG people 0 lamps 3", "MESSINUSE<MESS.PNG people 3 lamps 3", "MESSINUSE<MESSON.PNG people 3 lamps 0", "MESSINUSE<MESSINUSE.PNG people 3 lamps 0", "MESSINUSE<MESSINUSE.PNG people 0 lamps 0"].join("; "),
      looks.join("; "),
    );
    ok("…a troop coming or going makes its picture again, elsewhere nothing changes", stationFilesKey([...chars, table], busy) !== stationFilesKey([...chars, table], quiet) && stationFilesKey([...chars, ...pics], { ...busy, room: ROOM.crossing, used: 0 }) === stationFilesKey([...chars, ...pics], { ...quiet, room: ROOM.crossing, used: 0 }));
    const drill = (files: StationFile[]) => { const p = pictureFor(files, "CRAWLERINUSE", { ...busy, used: U_DRILL, crawler: true }); return p?.file.path.split("/").pop(); };
    ok("the drill floor is never made from the picture with the crawler in it", drill([f("HD/STATION/CRAWLER.PNG", 41), f(hdRoomPath("HARK", 0xa7), 42)]) === "0XA7.PNG" && drill([f("HD/STATION/CRAWLER.PNG", 41), f("HD/STATION/CRAWLEROUT.PNG", 43)]) === "CRAWLEROUT.PNG");
    const used = STATION_SLOTS.filter((s) => s.later && "inUse" in s.later);
    ok(
      "six rooms have one: a file, a prompt that leaves the floor free for the people, and people inside the picture",
      used.length === 6 && used.every((s) => isHdFile(stationPicturePath(s.slot)) && parseStationPath(stationPicturePath(s.slot))!.slot === s.slot && /open floor in the foreground/.test(stationPrompt(s.slot)) && /No people/.test(stationPrompt(s.slot)) && !/abandoned place/.test(stationPrompt(s.slot)) && s.lived!.people.every((p) => p.x > 20 && p.x < 300 && p.feet < 150 && p.feet - p.h > 20)),
      used.map((s) => s.slot).join(),
    );
    const near = await round(pics, { machine: 0, room: ROOM.crossing });
    ok("only the rooms round you are made", near.made.map((m) => m.split("<")[0]).join() === "CROSSING,PASSAGE,RECORDS,TOWER", near.made.join(" "));
  }
  {
    // with the light on
    const from = async (files: StationFile[], look: StationLook) => {
      // (the gate hall and the gallery from the one, the quarters from the corridor)
      const [a, b] = [await round(files, { ...look, room: ROOM.gate }), await round(files, { ...look, room: ROOM.corridor })];
      const made = [...a.made, ...b.made.filter((m) => m.startsWith("QUARTERS"))].filter((m) => !m.startsWith("CORRIDOR"));
      return { made: made.sort().join(), size: (n: number) => (n === ROOM.quarters ? b : a).size(n), spots: a.spots };
    };
    const [gate, gallery, quarters] = [ROOM.gate, ROOM.gallery, ROOM.quarters];
    const own4 = [f("HD/STATION/GATE.PNG", 13), f("HD/STATION/GATE.JSON", 3), f("HD/STATION/GALLERY.PNG", 14), f(hdRoomPath("PALACE", 0x5e), 15)];
    const off = await from(own4, { machine: 0 });
    const on = await from(own4, { machine: 0, power: true });
    ok("the power on: the lamps are lit in the pictures of the rooms upstairs, the gallery stays dark, people keep their spots", off.made === "QUARTERS<0X5E.PNG:age" && on.made === "GATEON<GATE.PNG:lamps,QUARTERSON<0X5E.PNG:age+lamps" && on.size(gallery) === "14" && on.size(gate) === "77" && on.size(quarters) === "77" && on.spots === 1, on.made);
    const main = await from(own4, { machine: 0, power: true, main: true });
    ok("…and the gallery's with the main line", main.made === "GALLERYON<GALLERY.PNG:lamps,GATEON<GATE.PNG:lamps,QUARTERSON<0X5E.PNG:age+lamps", main.made);
    const painted = await from([...own4, f("HD/STATION/GATEON.PNG", 21), f("HD/STATION/GALLERYON.PNG", 22)], { machine: 0, power: true, main: true });
    ok("painted ones are used as they are", painted.size(gate) === "21" && painted.size(gallery) === "22" && painted.made === "QUARTERSON<0X5E.PNG:age+lamps", painted.made);
    const used = { machine: 1, power: true } as const;
    const plates = [await from(own4, used), await from(own4, { ...used, main: true }), await from([...own4, f("HD/STATION/GALLERYON.PNG", 22), f("HD/STATION/GATEON.PNG", 21)], { ...used, main: true }), await from([...own4, f("HD/STATION/GALLERYOPEN.PNG", 23), f("HD/STATION/GATEOPEN.PNG", 24)], { ...used, main: true })];
    const q = ",QUARTERSON<0X5E.PNG:age+lamps";
    ok(
      "a plate opened by the machine and the light go together, whichever of the two is painted",
      plates[0].made === `GALLERYOPEN<GALLERY.PNG:opens,GATEOPEN<GATE.PNG:lamps+opens${q}` && plates[1].made === `GALLERYOPEN<GALLERY.PNG:lamps+opens,GATEOPEN<GATE.PNG:lamps+opens${q}` &&
        plates[2].made === `GALLERYOPEN<GALLERYON.PNG:opens,GATEOPEN<GATEON.PNG:opens${q}` && plates[3].made === `GALLERYOPEN<GALLERYOPEN.PNG:lamps${q}` && plates[3].size(gate) === "24",
      plates.map((p) => p.made).join(" | "),
    );
    ok("the set is made again when the light comes on", new Set([{ machine: 0 }, { machine: 0, power: true }, { machine: 0, power: true, main: true }, used, { ...used, main: true }].map((l) => stationFilesKey(own4, { ...l, room: ROOM.gate } as StationLook))).size === 5);
    ok("every later look has a card's look that shows it", STATION_SLOTS.filter((s) => s.later).every((s) => slotShown([f(`HD/STATION/${s.slot}.PNG`)], stationSlot(s.later!.of)!, lookFor(s)).slot === s.slot));
    // the light itself
    const [w, h] = [320, 152];
    const grey = new Uint8ClampedArray(w * h * 4).fill(40);
    lightPixels(grey, w, h, { ambient: 1.1, lamps: [[160, 76, 40, 2, "warm", 2]] });
    const p = (x: number, y: number) => [0, 1, 2].map((c) => grey[(y * w + x) * 4 + c]);
    ok("a lamp shines, lights what's near it in its colour, and leaves the far corner as dark as it was", p(160, 76)[0] > 240 && p(180, 76)[0] > 90 && p(180, 76)[0] > p(180, 76)[2] * 1.3 && p(180, 76)[0] > p(200, 76)[0] && p(2, 2).every((v) => v === 44) && grey[3] === 40, `${p(160, 76)} ${p(180, 76)} ${p(2, 2)}`);
    const bright = new Uint8ClampedArray(w * h * 4).fill(230);
    lightPixels(bright, w, h, { ambient: 1.1, lamps: [[160, 76, 40, 3, "pale", 0]] });
    ok("what's bright already doesn't burn out to one flat white", bright[(76 * w + 160) * 4] <= 255 && bright[(76 * w + 100) * 4] < 252 && bright[(76 * w + 100) * 4] > 230);
    ok("each prompt says what changes and that the rest stays", STATION_SLOTS.filter((s) => s.lamps).every((s) => /power has come back/.test(stationPrompt(s.slot)) && /must match the attached picture exactly/.test(stationPrompt(s.slot))));
  }
  const opened: string[] = [];
  await stationHdFiles([f("HD/STATION/GATE.PNG", 13), f("HD/STATION/GALLERY.PNG", 14)], { machine: 1, room: ROOM.gate }, async (src, slot) => (slot === "CORRIDOR" || opened.push(`${slot}<${src.path}`), blob(5)));
  ok("not painted open: the plates are drawn open on the pictures of the rooms, and what's in them can still be clicked", opened.sort().join() === "GALLERYOPEN<HD/STATION/GALLERY.PNG,GATEOPEN<HD/STATION/GATE.PNG" && slotOf(own, { room: ROOM.gate }, { machine: 1 })?.own === true && slotOf(own, { room: 6 }, { machine: 1 })?.own === false, opened.join());
  ok(
    "which picture is on the screen, and whether it's the profile's own",
    slotOf(own, { room: ROOM.gate }, NEW_LOOK)?.own === true && slotOf(own, { room: 6 }, NEW_LOOK)?.own === false && slotOf(later, { room: ROOM.gate }, { machine: 1 })?.slot === "GATEOPEN" && slotOf(own, { room: 9, bloom: true }, NEW_LOOK)?.slot === "BLOOM" &&
      slotOf(own, { room: 1 }, NEW_LOOK)?.slot === "DOOR" && slotOf(own, { steps: 1 }, NEW_LOOK)?.own === true && slotOf(own, { steps: 2 }, NEW_LOOK)?.slot === "STEP2" && slotOf(own, { steps: 4 }, NEW_LOOK)?.slot === "STEP4" && slotNow(own, new GameMemory(new Uint8Array(0x20000))) === null,
  );

  const px = new Uint8ClampedArray([200, 40, 40, 255, 40, 200, 40, 255]);
  agePixels(px, 2, 1, { colour: 0, light: 0.5, tint: [1, 1, 1] });
  ok("a stand-in is drained and darkened, its transparency kept", px[0] === px[1] && px[1] === px[2] && px[0] < 60 && px[3] === 255 && px[4] === px[5]);

  const sheets = ["SIET.SAL", "SIET1.HSQ", "PERS.HSQ", "SKYDN.HSQ", "DS0.HSQ", "DS1.HSQ", "DS2.HSQ", "DS3.HSQ", "DS4.HSQ"];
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
    // the pack's places for people are for the slots those caves have
    const PACK = join(ROOT, "packs/remaster/HD/STATION");
    for (const s of STATION_MAIN.filter((x) => existsSync(join(PACK, `${x.slot}.JSON`)))) {
      const slots = (await stationScene(files, s.slot, 6))!.slots.map(spotKey).sort();
      const spots = parseSpots(readFileSync(join(PACK, `${s.slot}.JSON`), "utf8"));
      ok(`the pack places everyone who can stand in ${s.name.toLowerCase()}`, Object.keys(spots).sort().join() === slots.join() && existsSync(join(PACK, `${s.slot}.PNG`)), `${slots.length} spots`);
    }
    const index = indexPlayHd(set);
    ok("the Play tab finds the door's picture, marked for the height recolour", !!index.pictures.get("view/DS0")?.some((g) => g.file.band));
  }
}

// ---- the characters' texture (game/hdChars.ts) ------------------------------
{
  const pics = [{ look: 5, path: "HD/CHAR/0X05.PNG", size: 10 }, { look: 7, path: "HD/CHAR/0X07.PNG", size: 11 }];
  const a = packAtlas([{ key: 5, w: 300, h: 400 }, { key: 7, w: 200, h: 400 }]);
  const b = packAtlas([{ key: 5, w: 260, h: 400 }, { key: 7, w: 200, h: 400 }]);
  ok("the same pictures packed at other places are another texture", atlasKey(pics, a.rects) !== atlasKey(pics, b.rects) && atlasKey(pics, a.rects) === atlasKey(pics, packAtlas([{ key: 5, w: 300, h: 400 }, { key: 7, w: 200, h: 400 }]).rects));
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
        // (like the link's: nothing to write where nothing changed)
        writeDiff: async (a: GameMemory, b: GameMemory, off: number, size: number) => !Array.from({ length: size }, (_, i) => a.u8(off + i) !== b.u8(off + i)).some(Boolean) || put(off, size),
        writeChanges: async () => (put(-1, 0) ? 1 : -1),
      };
    };
    const offs = (l: { wrote: [number, number][] }) => l.wrote.map((w) => w[0].toString(16)).join();
    const word = (v: number) => Uint8Array.of(v & 0xff, v >> 8);
    const empty = new Uint8Array(STATION_ROOMS_FREE);
    /** the 256 bytes with our rooms in them */
    const filled = (mem: GameMemory) => (empty.slice().set(stationRoomTable(mem)), Uint8Array.from({ length: STATION_ROOMS_FREE }, (_, i) => stationRoomTable(mem)[i] ?? 0));
    const order = [STATION_DS, STATION_ROOMS_DS, STATION_POINTER_DS, SLOT_DS].map((x) => x.toString(16)).join();
    ok("the rooms go into 256 bytes the EXE has and never uses", STATION_ROOMS * 5 <= STATION_ROOMS_FREE && STATION_POINTER === 0x2306 && JSON.stringify(STATION_RANGES) === JSON.stringify([[0x1402, 2], [0x2306, 0x100]]));
    {
      const l = fake();
      const mem = fresh();
      const v = await keepStation(l, mem, word(STATION_POINTER_WAS), empty, R);
      ok("put in: what was done, the rooms, then the word that points at them, then the record", v.on && !v.found && !v.inView && v.off === null && offs(l) === order && l.wrote[1][1] === STATION_ROOMS * 5, offs(l));
      const again = fake();
      await keepStation(again, mem, word(STATION_POINTER), filled(mem), R);
      ok("nothing is written while it's as it should be", again.wrote.length === 0);
      const reloaded = fake();
      await keepStation(reloaded, mem, word(STATION_POINTER_WAS), empty, R);
      ok("a save with the station in it, opened later: the rooms and the word", offs(reloaded) === [STATION_ROOMS_DS, STATION_POINTER_DS].map((x) => x.toString(16)).join());
      // a door opens: the rooms change, and only they
      const was = filled(mem);
      mem.set8(STATION_DS + 83, mem.u8(STATION_DS + 83) | 1);
      const door = fake();
      await keepStation(door, mem, word(STATION_POINTER), was, R);
      const choice = fake();
      await openDoors(choice, mem);
      ok("a door opened: the rooms are written again, at once after a choice", offs(door) === STATION_ROOMS_DS.toString(16) && offs(choice) === STATION_ROOMS_DS.toString(16) && !was.every((b, i) => filled(mem)[i] === b));
      mem.set8(STATION_DS + 83, mem.u8(STATION_DS + 83) & ~1);
      const gone = fake();
      const off = copyStation(R);
      off.on = false;
      const w = await keepStation(gone, mem, word(STATION_POINTER), filled(mem), off);
      ok("switched off: the record, then the original's word", !w.on && offs(gone) === [SLOT_DS, STATION_POINTER_DS].map((x) => x.toString(16)).join() && mem.u8(SLOT_DS + 8) === HOME_RECORD[8]);
    }
    {
      const [l, l2] = [fake(), fake()];
      const [mem, mem2] = [fresh(), fresh()];
      const v = await keepStation(l, mem, word(0x1234), empty, R);
      const taken = empty.slice();
      taken[40] = 7;
      const v2 = await keepStation(l2, mem2, word(STATION_POINTER_WAS), taken, R);
      ok("another version of the game: nothing is written, and it says so", !v.on && l.wrote.length === 0 && /not this version/.test(v.off ?? "") && !isStation(mem) && !v2.on && l2.wrote.length === 0 && /isn't empty/.test(v2.off ?? "") && !isStation(mem2));
    }
    {
      const [l, l2] = [fake(1), fake(2)];
      const v = await keepStation(l, fresh(), word(STATION_POINTER_WAS), empty, R);
      const v2 = await keepStation(l2, fresh(), word(STATION_POINTER_WAS), empty, R);
      ok("the rooms or the word couldn't be written: the record isn't either, so nobody walks into missing rooms", !v.on && offs(l) === STATION_DS.toString(16) && !v2.on && offs(l2) === [STATION_DS, STATION_ROOMS_DS].map((x) => x.toString(16)).join());
    }
    {
      // inside: the room you're in goes onto the plan
      const mem = fresh();
      await keepStation(fake(), mem, word(STATION_POINTER_WAS), empty, R);
      mem.set16(4, (STATION_KIND << 8) | ROOM.gate);
      mem.set16(6, (SLOT << 8) | 0x80);
      const l = fake();
      const v = await keepStation(l, mem, word(STATION_POINTER), filled(mem), R);
      const l2 = fake();
      await keepStation(l2, mem, word(STATION_POINTER), filled(mem), R);
      ok("walking through it: the room is kept, once, and the pictures are of the rooms round it", offs(l) === STATION_DS.toString(16) && l2.wrote.length === 0 && v.look.room === ROOM.gate && stationPlan(mem).rooms.filter((x) => x.been).map((x) => x.room).join() === String(ROOM.gate));
    }
    {
      const mem = fresh();
      await keepStation(fake(), mem, word(STATION_POINTER_WAS), empty, R);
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
