/**
 * Validates the TypeScript codec ports against the Python reference
 * implementation, using the real game files in ../gamedata.
 *
 * Run: npm test   (from web/)
 */
import { strict as assert } from "node:assert";
import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve, join, basename } from "node:path";

import { hsqDecompress, hsqCompress, f7Decompress, f7Compress, isHsq, savDecode, savEncode } from "../src/codecs/compression";
import { loadCondit, conditEntries, compileExpr, bytesToHex } from "../src/codecs/condit";
import { DuneSave } from "../src/codecs/save";
import { loadSpriteFile, decodeSprite, looksLikeSprite, encodeSpriteFile, spriteBody, detectAnimations } from "../src/codecs/sprite";
import { loadSal, encodeSal } from "../src/codecs/sal";
import { blitSprite, fillPolygon, renderRoomIndexed, OWNER_NONE, OWNER_BACKDROP } from "../src/game/roomRender";
import {
  CHAR_LOOKS,
  belowCut,
  fitCharPicture,
  fitWidePicture,
  WIDE,
  wideBox,
  lookOutline,
  charTemplate,
  encodeSpots,
  findCharacters,
  hdCharPath,
  hdSpotsPath,
  keyBackground,
  lookImage,
  lookSprites,
  makeStamps,
  NO_PLACE,
  slotCovers,
  coveredAt,
  packAtlas,
  parseCharPath,
  parseSpots,
  parseSpotsPath,
  placeCharacters,
  slotsOf,
  viewSlots,
  viewSlotSource,
  spotKey,
  lookName,
  LOOK_SHEET,
} from "../src/game/hdChars";
import { loadTextTable, encodeTextTable, exportTextHsq, bytesToEditable, editableToBytes } from "../src/codecs/text";
import { loadDialogue, encodeDialogue, conditEntry, phrasePart, phraseRef, phraseSibling } from "../src/codecs/dialogue";
import { GameMemory } from "../src/engine/memory";
import { parsePortrait, portraitImage } from "../src/codecs/portrait";
import { charBackground, CHAR_INFO, charPrompt, desertViewPrompt, portraitOf } from "../src/game/hdPrompts";
import { EVENT_PICTURES, EVENT_TINT, softenTint, eventFiles, eventKey, eventPictureFor, eventPrompt, eventScene, eventSlots, eventTint, hdEventPath, memoryAt, parseEventFile, parseEventPath } from "../src/game/hdEvents";
import { MemLink } from "../src/game/memLink";
import { characters, fremenLook, inRoom, location, locations, markPresent, place, roomRecord, roomSeating, troopLook, walk } from "../src/engine/world";
import {
  cellsTo,
  compass,
  DESERT_PATH,
  desertView,
  footStep,
  nearestPlaces,
  newDesertWalk,
  onFoot,
  parseDesertRules,
  position,
  hasStillsuits,
  STILLSUITS_STAGE,
  telepathy,
  stepOut,
  waitCommand,
  waitFor,
  walkDesert,
} from "../src/engine/desert";
import {
  acceptJoin,
  type Encounter,
  EVENTS_PATH,
  eventRulesJson,
  giveWater,
  meetText,
  nearestFremenTroop,
  newEventState,
  parseEventRules,
  refreshPopulations,
  refuseJoin,
  rollEncounter,
  type StrayEncounter,
  strayFigures,
  walkOn,
  pathEncounter,
  pathKinds,
  type EventKind,
  isFind,
  FIND_INFO,
  lootText,
  rollLoot,
  DEFAULT_WRECK_LOOT,
  nearestHarkonnenTroop,
  takeFind,
  DEFAULT_EVENTS,
  EVENT_KINDS,
  RETIRED_KINDS,
  homeSietch,
  greenAround,
  nearestWindtrap,
  traderDeal,
  canPay,
  WATER,
  WATER_MAX,
  TRADE_ITEMS,
  DEFAULT_TRADER_OFFERS,
  campSpot,
  campEncounter,
  campBusyText,
  campSquare,
  footMapNow,
  CAMP_LOOKS,
  type FindChoice,
  type FindEncounter,
  findChoices,
  scoutFigures,
  patrolRules,
  crashFigures,
  CRASH_ORNI,
  mothersFigures,
  MOTHERS_VIEW,
  TRIAL_QUESTIONS,
  MAX_ANSWER,
  MIN_POWER,
  WORM_STAGE,
  freeOrnis,
  sendOrnis,
  strayOrniChoice,
  DENSITY,
  DENSITY_MAX,
  TRAIN_MAX,
  questMeeting,
  spotMeeting,
  spotUse,
  spotsNow,
  spotOpen,
  DEFAULT_SPOTS,
  DENSITY_LEVEL,
  spotEvery,
  afterWaterLabel,
  villageMeeting,
  villageUsed,
  nearestSietch,
  KRYS_KG,
} from "../src/engine/encounters";
import { isVillage, QUEST_CHARS, questChar, questCharKey, questCharOfKey, VILLAGE_TILES, VILLAGE_VIEWS, villageKey, villageNow, villageStart, villageTileId, villageTileView, villageView } from "../src/engine/villages";
import { parseQuestCharPath, parseVillagePath, questCharPath, tileFigures, villageSpotsPath, villageTilePath, villageTilePrompt } from "../src/game/hdVillage";
import { fightOdds, squadAt } from "../src/engine/patrol";
import {
  DEFAULT_QUESTS,
  FootMaps,
  footHint,
  type FootPath,
  footStepTo,
  gameDay,
  isSietch,
  knownSquares,
  layPath,
  newFootMap,
  questKind,
  questsUp,
  questTime,
  squareAt,
  pathBecameSpot,
  stepSquare,
  SQUARE_DIRS,
  trailClue,
  TRAIL_CLUES,
  type TrailClue,
  wayBack,
  MAX_QUESTS_DONE,
  QuestLog,
  spotState,
  spotShown,
  spotHere,
  leftPlace,
  parseSpotKey,
  spotKey as questSpotKey,
  type Spot,
  dayOfTime,
  dayStart,
  villageHere,
  questNow,
  toldKey,
} from "../src/engine/footMap";
import { migrateDayLog } from "../src/game/questStore";
import { CAMP_SEED, campPieces } from "../src/game/campDraw";
import { addPopulation, allTroops, troopsAt } from "../src/engine/troops";
import * as MV from "../src/game/mapViews";
import { canTakeOrnithopter, destinations, enterAt, enterPlace, fly, headingTo, headingVector, mapPosition, mapXY, moveTo, takeOff, WorldMap } from "../src/engine/travel";
import { artFolder, installPlaces, parsePlaces, PLACES_PATH } from "../src/engine/places";
import { bookPages, entryPtr, makeCtx, phraseIndex, Talk } from "../src/engine/talk";
import { sayLine } from "../src/engine/lines";
import { addNews, setGamePhase } from "../src/engine/story";
import { NEWS_ENTRY, newsDue, newsList, tellNews } from "../src/engine/news";
import { tryWalk } from "../src/engine/events";
import { GameRandom, random, setSeed } from "../src/engine/random";
import { emperorOptions, smugglers } from "../src/engine/smuggler";
import { characterLook, characterSlots, emptyRoomAt, figureRecord, renderScene, renderView, SceneFiles, OWNER_FIGURE } from "../src/engine/scene";
import { chooseLight, figurePicKey, hdOwnerMap, hdPicturesFor, hdTargetOf, indexPlayHd, parsePlacePath, peopleMap, placeFigures, placePicturePath, roomImage } from "../src/game/playHd";
import { formatString } from "../src/engine/text";
import { decodeDnchar, encodeDnchar } from "../src/codecs/font";
import { parseDat, extractFile, buildDat, rebuildDat } from "../src/codecs/dat";
import { loadGradientTables, loadGlobe } from "../src/codecs/globdata";
import { parseTablat } from "../src/codecs/tablat";
import { HnmFile } from "../src/codecs/hnm";
import { loadHerad, parseTrackEvents, parseHerad, encodeHerad, writeInstrument, parseInstruments, heradMidiTempo, type HeradInfo, type HeradInstrument } from "../src/codecs/herad";
import { OPL2, HeradStream, programChannel, noteOn, renderHeradOpl2, heradSongSeconds, DEFAULT_SYNTH_PARAMS } from "../src/audio/opl2";
import { HeradDriver, bendPitchRegs, notePitchRegs } from "../src/audio/heradDriver";
import { decodeVoc, encodeVoc, vocToWav, wavToSamples } from "../src/codecs/voc";
import { heatmapColor, detectMapWidth, planetColor, planetPaletteIndex, decodeMap } from "../src/codecs/map";
import { parseLop, encodeLop, decodePackbits, encodePackbits } from "../src/codecs/lop";
import { hsqDecompress as hsqDec } from "../src/codecs/compression";
import { detectAssetType } from "../src/ui/detect";
import { detectCycleRanges, rotatePalette, ENGINE_CYCLE_RANGE, engineCycleRange, to6bit, from6bit, snapToVga, setPaletteColors, applyPaletteEdits, recolorSpriteData, adjustColor, spriteColorIndices } from "../src/codecs/palette";
import type { RGB } from "../src/codecs/sprite";
import { evalExpr, evalCondit, type VarStore } from "../src/codecs/conditVM";
import { buildDosboxConf, checkArgs, fitRect, KEY_CODES, mouseButton, pointerToDos } from "../src/game/config";
import { buildPlate, buildMask, drawnTest, findRoom, matchFrame, ENTER, hdRoomId, hdRoomPath, parseHdRoomPath, isHdPath, hdViewPath, parseHdPath, pictureLight, skyFileOfRef, transitionMatch, ROOM_W, ROOM_H, SCREEN_H, hdViewId, MOSAIC_BANDS, MOSAIC_OFFSETS, mosaicMask, mosaicMatch, mosaicSource, type Mosaic, type MosaicBands, type Plate } from "../src/game/hdOverlay";
import { bandTransfer, colourTransfer, coloursImage, findRoomLit, frameVotes, lightOf, packPalette, pickKey, refImage, refStats, relightPlate, skyLitPalette, SKY_IDS, tintPicture, indexHistogram } from "../src/game/hdSky";
import { checkGameFiles, collectGameFiles, hideDatEntries, modifiedOf, readZip, saveClock, writeZip } from "../src/game/files";
import {
  MANIFEST,
  exportProfileZip,
  importProfileZip,
  newProfile,
  profileOverrides,
  revertFile,
  uniqueName,
  upsertFiles,
  importProfileEntries,
  isHdFile,
  WORLD_FILES,
} from "../src/game/profiles";
import { defaultPackFolder, packPathOk, planPackSave, PACK_MANIFEST } from "../src/game/packFiles";
import { decodeExit, DIRS, drawnOverSky, LAYOUTS, layoutsFor, mapLayout, OPPOSITE, roomForSection, roomLooks, roomName, roomView, skyFileOf } from "../src/codecs/roomGraph";
import { DAT_RESOURCES } from "../src/game/resources";
import { hdDone, hdIdsOf, placeInfo } from "../src/ui/RoomPlaces";
import { DESERT_VIEWS, desertViewsDone } from "../src/ui/DesertViews";
import { cluePlace, hdTrailPath, parseTrailPath, TRAIL_PICTURES, trailFiles, trailPrompt } from "../src/game/trailClues";
import { FLAT_H, FLAT_W, insideView, MAP_W, markAt, miniView } from "../src/ui/desertMapView";
import { roomSky, sectionSky, skyPalette, skyPaletteId, skyTiles, SKY_H } from "../src/codecs/sky";
import { deflateRawSync, crc32 } from "node:zlib";
import { dripsHere, FADE_SECONDS, musicFor, PLAYLIST, SFX, SONGS, SOUNDS, songFile } from "../src/engine/music";
import { compass as panelCompass, dayLabel, followerFaces, menuPage, MIXER_MENU, sunMoon, talkMenu, walkMenu, type MenuEntry } from "../src/engine/panel";
import { drawPanel, PanelArt, panelHit, panelPalette, PANEL_TOP, type PanelView } from "../src/game/panelRender";
import { closeUpImage, speakingMs, talkingFrames, wrapText } from "../src/ui/PlayScreen";
import { dncharFonts, gameCodes, textWidth } from "../src/codecs/font";
import { drawMapView, GameTablat, GLOBE_PASS_CALLS, GlobeDrawer, GlobeView } from "../src/game/globeRender";
import {
  controlledAreas,
  digitsEnd,
  GLOBE_CONTROLS,
  globeCursor,
  globeMenu,
  globePick,
  MAP_CONTROLS,
  MAP_INFO_STRING,
  mapInfoCodes,
  mapMarkers,
  mapMenu,
  mapViewAt,
  resultCodes,
  scrollMapView,
  seeResults,
  titleCodes,
  turnTowards,
  writeNumber3,
  writeNumber5,
  countHolders,
} from "../src/engine/globe";
import { CHARISMA_MAX, gameStatus, reachText, shownCharisma, WATER_OF_LIFE_CHARISMA } from "../src/engine/status";
import { CHANI, DEFAULT_DEEDS, DUNCAN, GURNEY, HARAH, JESSICA, STILGAR, THUFIR } from "../src/engine/deeds";
import { drawMapInfo, drawMapScreen, GlobeScreen, globePalette, printCodes, SheetArt } from "../src/game/globeScreen";
import { drawDensityWindow, MapFigures, xorOutline } from "../src/game/globeScreen";
import { densityRows, drawDensity, patternLine, ROWS_STRIDE } from "../src/game/globeRender";
import {
  clampDensityView,
  clampDensityWindow,
  DENSITY_MAX_LAT,
  densityPart,
  densityShade,
  densityTable,
  mainViewBox,
  nearestPlace,
  occupationPattern,
  openDensity,
  placeTypeCode,
  regionsWon,
  routeLines,
  spiceRows,
  troopCounts,
  troopPickMarker,
} from "../src/engine/density";
import { ANIMS, troopAnim, troopMarkers } from "../src/engine/mapTroops";
import { viewPos } from "../src/engine/globe";
import {
  askMore,
  contactPick,
  contactTroop,
  endContact,
  equipmentLayout,
  equipmentRow,
  findProspectors,
  lastTroop,
  motivation,
  nextTroop,
  pickedTroop,
  talkBox,
  troopDistance,
  troopDs,
  troopForce,
  troopMenu,
} from "../src/engine/troopTalk";
import { withNumber } from "../src/engine/text";
import {
  addDestination,
  clearRoute,
  closeEquipment,
  equipmentPanels,
  equipmentRanges,
  giveBack,
  itemAt,
  moveAnswer,
  moveMenu,
  occupationMenu,
  openEquipment,
  orderMove,
  rowByte,
  searchForEquipment,
  setJob,
  startMove,
  takeFrom,
  troopStep,
} from "../src/engine/troopOrders";
import { applyJob, disc, GONE, greenDrift, joinPlace, leavePlace, newLog, placeName, PROSPECTORS_DS, recruitTroop, removeTroop, sendTroop } from "../src/engine/troopWork";
import { councilPast, councilUsed, DEFAULT_AFTER_WATER, fedaykinPlan, raisePlan, sightPlan, tauPlan, trainable, trainTroops } from "../src/engine/council";
import { bindWorld, harkonnensGrow, passHours, reportText, roomsStillThere } from "../src/engine/hourly";
import { closeMessage, emperorHour, gameDay as emperorDay, messageList, moodLevel, readMessage, sendShipment, shipmentDue, shipmentsCanStart, startShipments } from "../src/engine/emperor";
import { clearEnd, endCommand, gameEnd } from "../src/engine/ending";
import { raidHour, raidTarget } from "../src/engine/raids";
import { emperorForecast, gameBox, gameBoxKind, harkonnenHeld, inHours, INTEL_HOURS, intelNow, intelOf, mapInfo, noteIntel, placeKind, raidForecast } from "../src/engine/mapInfo";
import { cardLines, DIRECT, drawCard, drawSpotMarks, drawTag, Layer, menText, placeCard, SPOT_RGB } from "../src/game/mapCard";
import { comingLines, questLine, spotMarksAt, stripLines } from "../src/ui/MapInfoLayer";
const s16v = (v: number) => ((v & 0xffff) ^ 0x8000) - 0x8000;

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

function read(file: string): Uint8Array {
  return new Uint8Array(readFileSync(file));
}
function eq(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function py(script: string): void {
  execFileSync("python3", ["-c", script], { cwd: ROOT, maxBuffer: 1 << 28 });
}
function havePython(): boolean {
  try {
    execFileSync("python3", ["--version"], { cwd: ROOT });
    return true;
  } catch {
    return false;
  }
}

const PY = havePython();
const HAS_GD = existsSync(GD);

console.log(`ReDune codec tests  (root=${ROOT}, python=${PY}, gamedata=${HAS_GD})\n`);

// ---------------------------------------------------------------------------
// HSQ
// ---------------------------------------------------------------------------
console.log("HSQ compression:");
for (const f of ["CONDIT.HSQ", "DIALOGUE.HSQ", "CHAN.HSQ"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`HSQ ${f}`, "file missing");
    continue;
  }
  const raw = read(path);
  let dec: Uint8Array;
  try {
    dec = hsqDecompress(raw);
  } catch (e) {
    ok(`HSQ decode ${f}`, false, String(e));
    continue;
  }

  // self-consistency: re-compress, decode again -> identical
  const rec = hsqCompress(dec);
  const dec2 = hsqDecompress(rec);
  ok(`HSQ ${f} re-compress roundtrip`, eq(dec, dec2), `${dec.length}B`);

  // cross-check vs Python reference
  if (PY) {
    try {
      const ref = "/tmp/redune_ref_hsq.bin";
      py(
        `import sys;sys.path.insert(0,'lib')\nfrom compression import hsq_decompress\nopen(${JSON.stringify(ref)},'wb').write(bytes(hsq_decompress(open(${JSON.stringify(path)},'rb').read())))`,
      );
      ok(`HSQ ${f} matches Python decode`, eq(dec, read(ref)));
    } catch (e) {
      skip(`HSQ ${f} vs Python`, String(e));
    }
  } else {
    skip(`HSQ ${f} vs Python`, "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// F7 (save files)
// ---------------------------------------------------------------------------
console.log("\nF7 RLE (save files):");
{
  const candidates = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f));
  const savePath = candidates.find((p) => existsSync(p));
  if (!savePath) {
    skip("F7 decode", "no .SAV present");
  } else {
    const raw = read(savePath);
    const dec = f7Decompress(raw);
    const recomp = f7Compress(dec);
    const dec2 = f7Decompress(recomp);
    ok("F7 decompress/compress roundtrip", eq(dec, dec2), `${dec.length}B`);

    if (PY) {
      try {
        const refD = "/tmp/redune_ref_f7d.bin";
        const refC = "/tmp/redune_ref_f7c.bin";
        py(
          `import sys;sys.path.insert(0,'lib')\nfrom compression import f7_decompress,f7_compress\nraw=open(${JSON.stringify(savePath)},'rb').read()\nd=f7_decompress(raw)\nopen(${JSON.stringify(refD)},'wb').write(bytes(d))\nopen(${JSON.stringify(refC)},'wb').write(bytes(f7_compress(d)))`,
        );
        ok("F7 decompress matches Python", eq(dec, read(refD)));
        ok("F7 compress matches Python", eq(recomp, read(refC)));
      } catch (e) {
        skip("F7 vs Python", String(e));
      }
    } else {
      skip("F7 vs Python", "python3 unavailable");
    }
  }
}

// ---------------------------------------------------------------------------
// Save parsing
// ---------------------------------------------------------------------------
console.log("\nSave files, as the game writes them:");
{
  const saves = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  if (!saves.length) skip("save codec", "no .SAV present");
  for (const p of saves) {
    const raw = read(p);
    const dec = savDecode(raw);
    ok(`${basename(p)}: decodes to the game's memory image`, dec.length === 6 + 0x567a, `${dec.length} B`);
    ok(`${basename(p)}: re-encodes byte for byte`, eq(savEncode(dec), raw), `${raw.length} B`);
    if (PY) {
      try {
        py(
          `import sys;sys.path.insert(0,'.')\nfrom lib.compression import sav_decode,sav_encode\nraw=open(${JSON.stringify(p)},'rb').read()\nd=sav_decode(raw)\nopen('/tmp/redune_sav_d.bin','wb').write(bytes(d))\nopen('/tmp/redune_sav_e.bin','wb').write(sav_encode(d))`,
        );
        ok(`${basename(p)}: decode and encode match Python`, eq(dec, read("/tmp/redune_sav_d.bin")) && eq(savEncode(dec), read("/tmp/redune_sav_e.bin")));
      } catch (e) {
        skip("save codec vs Python", String(e));
      }
    }
  }
  // An edit is written so the game reads it back (the header length counts the stream).
  if (saves.length) {
    const sav = new DuneSave(read(saves[0]));
    sav.gameStage = 0x2c;
    const out = sav.serialize();
    const len = out[4] | (out[5] << 8);
    ok("edited save: header length covers the stream", out[2] === 0xf7 && 2 + len === out.length);
    ok("edited save: time word is DS:2", (out[0] | (out[1] << 8)) === sav.datetimeRaw);
  }
  const broken = join(ROOT, "Stilgar_patched.SAV");
  if (existsSync(broken)) {
    const fixed = savEncode(savDecode(read(broken)));
    ok("a save from the old ReDune editor is read and written properly again", savDecode(fixed).length === 6 + 0x567a && fixed[2] === 0xf7 && 2 + (fixed[4] | (fixed[5] << 8)) === fixed.length);
  }
}

console.log("\nSave parsing:");
{
  const savePath = ["SampleSave.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f)).find((p) => existsSync(p));
  if (!savePath) {
    skip("save parse", "no .SAV present");
  } else {
    const sav = new DuneSave(read(savePath));
    ok("save parses globals", sav.gameStage >= 0 && sav.gameStage <= 0xff, `stage=0x${sav.gameStage.toString(16)}, day=${sav.day}, spice=${sav.spice}`);
    // edit roundtrip: changing a value and re-serializing then re-reading
    const origSpice = sav.spice;
    sav.spice = (origSpice + 123) & 0xffff;
    const sav2 = new DuneSave(sav.serialize());
    ok("save edit survives re-serialize", sav2.spice === ((origSpice + 123) & 0xffff));

    if (PY) {
      try {
        py(
          `import sys,json;sys.path.insert(0,'.')\nsys.path.insert(0,'tools')\nfrom lib.compression import sav_decode\nimport struct\nd=sav_decode(open(${JSON.stringify(savePath)},'rb').read())\nfrom lib.constants import SAVE_OFFSETS as O\nj={'stage':d[O['game_stage']],'spice':struct.unpack_from('<H',d,O['spice'])[0],'dt':struct.unpack_from('<H',d,O['datetime'])[0]}\njson.dump(j,open('/tmp/redune_save.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_save.json", "utf8"));
        const sav0 = new DuneSave(read(savePath));
        ok("save globals match Python", sav0.gameStage === ref.stage && sav0.spice === ref.spice && sav0.datetimeRaw === ref.dt);
      } catch (e) {
        skip("save vs Python", String(e));
      }
    } else {
      skip("save vs Python", "python3 unavailable");
    }
  }
}

// ---------------------------------------------------------------------------
// CONDIT decompiler + recompiler
// ---------------------------------------------------------------------------
console.log("\nCONDIT decompiler/recompiler:");
{
  const path = join(GD, "CONDIT.HSQ");
  if (!existsSync(path)) {
    skip("CONDIT", "CONDIT.HSQ missing");
  } else {
    const cf = loadCondit(read(path));
    ok("CONDIT entry count", cf.entryCount === 713, `${cf.entryCount} entries`);

    const entries = conditEntries(cf, false).filter((e) => !e.empty);

    // Recompiler roundtrip: byte-exact for every entry once the op-byte is
    // read as (b & 0x1F) >> 1 and word vars are emitted as 0x02 (was 63.7%).
    let rtPass = 0;
    let rtTotal = 0;
    for (const e of entries) {
      const original = cf.data.subarray(e.offset, e.offset + e.sizeExec);
      rtTotal++;
      try {
        const recompiled = compileExpr(e.expr);
        if (eq(recompiled, original)) rtPass++;
      } catch {
        /* counts as fail */
      }
    }
    const rate = rtPass / rtTotal;
    ok("CONDIT recompiler roundtrip rate == 100%", rtPass === rtTotal, `${(rate * 100).toFixed(1)}% (${rtPass}/${rtTotal})`);

    // Every operator now decodes to a real symbol (no "?N" unknown ops left).
    const unknownOps = conditEntries(cf, true).filter((e) => !e.empty && /\?\d/.test(e.expr)).length;
    ok("CONDIT has no unknown (?N) operators", unknownOps === 0, `${unknownOps} entries with ?N`);

    if (PY) {
      try {
        py(
          `import json,sys,struct\nsys.path.insert(0,'.')\nsys.path.insert(0,'tools')\nfrom lib.compression import hsq_decompress\nfrom condit_decompiler import decompile_entry\nd=hsq_decompress(open(${JSON.stringify(path)},'rb').read())\nn=struct.unpack_from('<H',d,0)[0]//2\noffs=[struct.unpack_from('<H',d,i*2)[0] for i in range(n)]\nres=[]\nfor i in range(n):\n off=offs[i]; te=offs[i+1] if i+1<n else len(d)\n if all(b==0 for b in d[off:te]): continue\n expr,end=decompile_entry(d,off,False)\n res.append([i,expr])\njson.dump(res,open('/tmp/redune_condit.json','w'))`,
        );
        const ref: [number, string][] = JSON.parse(readFileSync("/tmp/redune_condit.json", "utf8"));
        const tsMap = new Map(conditEntries(cf, false).filter((e) => !e.empty).map((e) => [e.index, e.expr]));
        let mism = 0;
        for (const [idx, expr] of ref) {
          if (tsMap.get(idx) !== expr) {
            if (mism < 3) console.error(`     mismatch @${idx}: py='${expr}' ts='${tsMap.get(idx)}'`);
            mism++;
          }
        }
        ok("CONDIT decompile matches Python (all entries)", mism === 0, `${ref.length} entries, ${mism} mismatch`);
      } catch (e) {
        skip("CONDIT vs Python", String(e));
      }
    } else {
      skip("CONDIT vs Python", "python3 unavailable");
    }

    // a known compile example
    const bc = compileExpr("byte[GameStage] == 0x50");
    ok("CONDIT compile example", bytesToHex(bc) === "01 2A 00 80 50 FF", bytesToHex(bc));
  }
}

// ---------------------------------------------------------------------------
// Sprite decoding
// ---------------------------------------------------------------------------
console.log("\nSprite decoding:");
{
  const path = ["CHAN.HSQ", "MAP2.HSQ", "PERS.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (!path) {
    skip("sprite", "no sprite HSQ present");
  } else {
    const sf = loadSpriteFile(read(path));
    ok("sprite file parses", sf.count > 0, `${sf.count} sprites, ${sf.palette.size} colors`);
    const s0 = decodeSprite(sf.data, 0);
    let sum = 0;
    for (const p of s0.pixels) sum += p;

    if (PY) {
      try {
        py(
          `import json,sys\nsys.path.insert(0,'tools')\nimport sprite_decoder as S\nd=S.hsq_decompress(open(${JSON.stringify(path)},'rb').read())\nn=S.count_sprites(d)\nspr=S.decode_sprite(d,0)\njson.dump({'n':n,'w':spr['width'],'h':spr['height'],'len':len(spr['pixels']),'sum':int(sum(spr['pixels']))},open('/tmp/redune_sprite.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_sprite.json", "utf8"));
        ok(
          "sprite 0 matches Python",
          sf.count === ref.n && s0.width === ref.w && s0.height === ref.h && s0.pixels.length === ref.len && sum === ref.sum,
          `${s0.width}x${s0.height}, sum=${sum}`,
        );
      } catch (e) {
        skip("sprite vs Python", String(e));
      }
    } else {
      skip("sprite vs Python", "python3 unavailable");
    }
  }
}

// 8-bit scene backgrounds (palOffset 0xFE/0xFF): 256-colour full images, decoded
// one byte/pixel. Verify depth=8, full decode, and Python parity.
{
  const bgPath = ["INT02.HSQ", "PALAIS.HSQ", "DN20.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (!bgPath) {
    skip("scene background 8-bit", "no scene bg present");
  } else {
    const sf = loadSpriteFile(read(bgPath));
    const s0 = decodeSprite(sf.data, 0);
    let sum = 0;
    let maxIdx = 0;
    for (const p of s0.pixels) {
      sum += p;
      if (p > maxIdx) maxIdx = p;
    }
    ok(
      "scene bg decodes as 8-bit full image",
      s0.depth === 8 && s0.width === 320 && s0.height === 152 && s0.pixels.length === 320 * 152 && maxIdx > 0x1f,
      `${basename(bgPath)} ${s0.width}x${s0.height} depth=${s0.depth} maxIdx=${maxIdx}`,
    );
    if (PY) {
      try {
        py(
          `import json,sys\nsys.path.insert(0,'tools')\nimport sprite_decoder as S\nd=S.hsq_decompress(open(${JSON.stringify(bgPath)},'rb').read())\nspr=S.decode_sprite(d,0)\njson.dump({'w':spr['width'],'h':spr['height'],'len':len(spr['pixels']),'sum':int(sum(spr['pixels'])),'depth':spr.get('depth',4)},open('/tmp/redune_bg.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_bg.json", "utf8"));
        ok(
          "scene bg 8-bit matches Python",
          s0.width === ref.w && s0.height === ref.h && s0.pixels.length === ref.len && sum === ref.sum && ref.depth === 8,
          `sum=${sum} vs ${ref.sum}`,
        );
      } catch (e) {
        skip("scene bg vs Python", String(e));
      }
    } else {
      skip("scene bg vs Python", "python3 unavailable");
    }
  }
}

// ---------------------------------------------------------------------------
// SAL room layout: decode -> encode must be byte-identical (all 4 files)
// ---------------------------------------------------------------------------
console.log("\nSAL room layouts:");
for (const f of ["SIET.SAL", "PALACE.SAL", "VILG.SAL", "HARK.SAL"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`SAL ${f}`, "file missing");
    continue;
  }
  const orig = read(path);
  const sal = loadSal(orig);
  const re = encodeSal(sal.sections);
  ok(`SAL ${f} byte-identical round-trip`, eq(orig, re), `${sal.sectionCount} sections, ${orig.length}B`);
}

// ---------------------------------------------------------------------------
// String tables (PHRASE / COMMAND): lossless edit form + round-trip
// ---------------------------------------------------------------------------
console.log("\nString tables (PHRASE / COMMAND):");
for (const f of ["PHRASE11.HSQ", "COMMAND1.HSQ"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`text ${f}`, "file missing");
    continue;
  }
  const raw = read(path);
  const decompressed = hsqDec(raw);
  const tbl = loadTextTable(raw);

  // editable text form is lossless per entry
  const lossless = tbl.entries.every((e) => eq(editableToBytes(bytesToEditable(e.raw)), e.raw));
  ok(`${f} editable form is lossless`, lossless, `${tbl.count} strings`);

  // rebuild decompressed bytes from unedited entries -> byte-identical
  ok(`${f} table rebuild byte-identical`, eq(encodeTextTable(tbl.entries), decompressed));

  // full pipeline: edit-export -> decompress -> identical to original
  ok(`${f} export+decompress round-trip`, eq(hsqDec(exportTextHsq(tbl.entries)), decompressed));
}

// ---------------------------------------------------------------------------
// File-type detection (sprite vs CONDIT) — prevents the CONDIT studio from
// silently decoding a sprite sheet (e.g. BARO.HSQ) as bytecode.
// ---------------------------------------------------------------------------
console.log("\nFile-type detection:");
{
  const baro = join(GD, "BARO.HSQ");
  const condit = join(GD, "CONDIT.HSQ");
  if (existsSync(baro)) ok("BARO.HSQ detected as sprite", looksLikeSprite(hsqDec(read(baro))));
  else skip("BARO sprite detect", "BARO.HSQ missing");
  if (existsSync(condit)) ok("CONDIT.HSQ NOT detected as sprite", !looksLikeSprite(hsqDec(read(condit))));
  else skip("CONDIT non-sprite detect", "CONDIT.HSQ missing");
}

// ---------------------------------------------------------------------------
// DIALOGUE table: entry + record counts must match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nDIALOGUE table:");
{
  const path = join(GD, "DIALOGUE.HSQ");
  if (!existsSync(path)) skip("DIALOGUE", "DIALOGUE.HSQ missing");
  else {
    const df = loadDialogue(read(path));
    const totalRecords = df.entries.reduce((n, e) => n + e.records.length, 0);
    ok("DIALOGUE parses", df.entryCount > 0 && totalRecords > 0, `${df.entryCount} entries, ${totalRecords} records`);
    ok("DIALOGUE re-encode byte-identical", eq(encodeDialogue(df.entries), hsqDec(read(path))), `${df.data.length}B`);
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'.');sys.path.insert(0,'tools')\nfrom dialogue_decompiler import load_dialogue,to_json_obj\nd,c,o=load_dialogue(${JSON.stringify(path)})\nobj=to_json_obj(d,o,'x')\njson.dump({'entries':obj['entry_count'],'records':len(obj['records'])},open('/tmp/redune_dlg.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_dlg.json", "utf8"));
        ok("DIALOGUE matches Python", df.entryCount === ref.entries && totalRecords === ref.records, `${df.entryCount}/${totalRecords}`);
      } catch (e) {
        skip("DIALOGUE vs Python", String(e));
      }
    } else skip("DIALOGUE vs Python", "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// VOC sound: sample rate + sample count must match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nVOC sound:");
{
  const cand = ["SN1.HSQ", "SN2.HSQ", "SNA.HSQ", "SN5.VOC"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (!cand) skip("VOC", "no SN* sound file present");
  else {
    const v = decodeVoc(read(cand));
    ok("VOC decodes", v.samples.length > 0 && v.sampleRate > 0, `${v.sampleRate}Hz, ${v.samples.length} samples, ${v.duration.toFixed(2)}s`);
    // encode round-trip: re-encode the decoded samples and decode again
    const v2 = decodeVoc(encodeVoc(v.samples, v.sampleRate));
    ok("VOC encode round-trip", eq(v2.samples, v.samples) && v2.sampleRate === v.sampleRate, `${v2.sampleRate}Hz`);
    // WAV import round-trip: VOC -> WAV -> samples
    const w = wavToSamples(vocToWav(v));
    ok("WAV import round-trip", eq(w.samples, v.samples) && w.sampleRate === v.sampleRate);
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'.');sys.path.insert(0,'tools')\nfrom lib.compression import hsq_decompress\nfrom sound_decoder import parse_voc, VOC_MAGIC\nraw=open(${JSON.stringify(cand)},'rb').read()\nd=raw if raw[:20]==VOC_MAGIC else hsq_decompress(raw)\ni=parse_voc(bytes(d))\njson.dump({'sr':i['sample_rate'],'total':i['total_samples']},open('/tmp/redune_voc.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_voc.json", "utf8"));
        ok("VOC matches Python", v.sampleRate === ref.sr && v.samples.length === ref.total, `sr=${v.sampleRate} n=${v.samples.length}`);
      } catch (e) {
        skip("VOC vs Python", String(e));
      }
    } else skip("VOC vs Python", "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// DNCHAR font: glyph widths + bitmaps must match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nDNCHAR font:");
{
  const path = join(GD, "DNCHAR.BIN");
  if (!existsSync(path)) skip("font", "DNCHAR.BIN missing");
  else {
    const glyphs = decodeDnchar(read(path));
    ok("font decodes 256 glyphs", glyphs.length === 256);
    ok("font re-encode byte-identical", eq(encodeDnchar(glyphs, read(path)), read(path)));
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'tools')\nfrom bin_decoder import decode_dnchar\ng=decode_dnchar(open(${JSON.stringify(path)},'rb').read())\njson.dump([[c['width'],list(c['rows'])] for c in g],open('/tmp/redune_font.json','w'))`,
        );
        const ref: [number, number[]][] = JSON.parse(readFileSync("/tmp/redune_font.json", "utf8"));
        let mism = 0;
        for (let i = 0; i < 256; i++) {
          if (glyphs[i].width !== ref[i][0] || glyphs[i].rows.join(",") !== ref[i][1].join(",")) mism++;
        }
        ok("font matches Python (256 glyphs)", mism === 0, `${mism} mismatch`);
      } catch (e) {
        skip("font vs Python", String(e));
      }
    } else skip("font vs Python", "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// LOP animation: byte-identical reassembly + PackBits round-trip + Python parity
// ---------------------------------------------------------------------------
console.log("\nLOP animation:");
{
  const lopFiles = ["SIET.LOP", "PALACE.LOP", "MNT1.LOP"].map((f) => join(GD, f)).filter((p) => existsSync(p));
  for (const path of lopFiles) {
    const f = path.split("/").pop()!;
    const raw = read(path);
    const lop = parseLop(raw);
    const rebuilt = encodeLop(lop);
    ok(`LOP ${f} re-encode byte-identical`, eq(rebuilt, lop.data), `${lop.data.length}B, ${lop.sections.length} sections`);
    let pkOk = true;
    for (const s of lop.sections) {
      const px = decodePackbits(s.pixelData, s.width, s.height);
      const round = decodePackbits(encodePackbits(px), s.width, s.height);
      if (!eq(round, px)) pkOk = false;
    }
    ok(`LOP ${f} PackBits round-trips`, pkOk);
  }
  if (lopFiles.length === 0) skip("LOP", "no .LOP files present");
  else if (PY) {
    // first decoded section's pixel checksum must match the Python decoder
    try {
      const path = lopFiles[0];
      const lop = parseLop(read(path));
      const s = lop.sections[0];
      const px = decodePackbits(s.pixelData, s.width, s.height);
      let sum = 0;
      for (const v of px) sum = (sum + v) & 0xffffffff;
      py(
        `import json,sys;sys.path.insert(0,'tools')\nfrom lop_decoder import parse_lop_header, parse_section, decode_packbits, FILE_HEADER_SIZE, SECTION_COUNT\nd=open(${JSON.stringify(path)},'rb').read()\nh=parse_lop_header(d)\nnxt=h['section_offsets'][1] if SECTION_COUNT>1 else None\ns=parse_section(d,FILE_HEADER_SIZE,h['section_offsets'][0],nxt,len(d))\npx=decode_packbits(s['pixel_data'],s['width'],s['height'],s['mode'])\njson.dump({'sum':sum(px)&0xffffffff,'len':len(px)},open('/tmp/redune_lop.json','w'))`,
      );
      const ref = JSON.parse(readFileSync("/tmp/redune_lop.json", "utf8"));
      ok("LOP section 0 pixels match Python", ref.sum === sum && ref.len === px.length, `sum ${sum}`);
    } catch (e) {
      skip("LOP vs Python", String(e));
    }
  }
}

// ---------------------------------------------------------------------------
// MAP / GLOBDATA recompiler: editing works on the decompressed grid, and
// re-export (hsqCompress) decodes back to that grid losslessly. HSQ is a
// non-unique compressor so the bytes aren't identical to the original, but the
// re-exported file is a valid replacement that decodes to the edited content.
// ---------------------------------------------------------------------------
console.log("\nData-format recompile (HSQ round-trip):");
for (const f of ["MAP.HSQ", "MAP2.HSQ", "GLOBDATA.HSQ"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`${f} recompile`, "missing");
    continue;
  }
  const grid = decodeMap(read(path)); // = hsqDecompress
  // unedited export decodes back to the same grid
  ok(`${f} re-export decodes to same grid`, eq(hsqDecompress(hsqCompress(grid)), grid), `${grid.length}B grid`);
  // an edit survives the export→reload round-trip
  const edited = grid.slice();
  edited[edited.length >> 1] ^= 0x55;
  ok(`${f} edited grid round-trips`, eq(hsqDecompress(hsqCompress(edited)), edited));
}

// ---------------------------------------------------------------------------
// MAP heatmap: gradient + width detection match the Python renderer
// ---------------------------------------------------------------------------
console.log("\nMAP heatmap:");
{
  ok("map width detect (50681)", detectMapWidth(50681) === 320, `${detectMapWidth(50681)}`);
  const anchors: [number, [number, number, number]][] = [
    [0x00, [0, 0, 0]],
    [0x3f, [0, 0, 255]],
    [0x7f, [0, 255, 0]],
    [0xbf, [255, 255, 0]],
    [0xff, [255, 255, 255]],
  ];
  const good = anchors.every(([v, c]) => {
    const r = heatmapColor(v);
    return r[0] === c[0] && r[1] === c[1] && r[2] === c[2];
  });
  ok("map heatmap gradient anchors", good);

  // Globe palette: VERIFIED engine index map (DN386 sphere-fill @0x1D1E) is
  // 0x10 + (val&0x0F), with a +0x0C special case when (val&0x30)==0x10 and
  // (val&0x0F)<8 — i.e. the planet disc uses palette bank 0x10–0x23.
  {
    const allValid = Array.from({ length: 256 }, (_, v) => planetColor(v)).every((c) => c.every((ch) => ch >= 0 && ch <= 255));
    const idxOk =
      planetPaletteIndex(0x00) === 0x10 &&
      planetPaletteIndex(0x0f) === 0x1f &&
      planetPaletteIndex(0x80) === 0x10 && // bank bits clear → low nibble only
      planetPaletteIndex(0x10) === 0x1c && // special case: 0 → +0xC → +0x10
      planetPaletteIndex(0x18) === 0x18; // AL≥8 → no special case
    const inBank = Array.from({ length: 256 }, (_, v) => planetPaletteIndex(v)).every((x) => x >= 0x10 && x <= 0x23);
    const lo = planetColor(0x00); // shade 0 → shadowed rock
    const hi = planetColor(0x0f); // top of the bank → pale highland
    const stopsOk = lo[0] === 45 && lo[1] === 30 && lo[2] === 20;
    const brighter = hi[0] + hi[1] + hi[2] > lo[0] + lo[1] + lo[2];
    ok("globe palette = verified bank 0x10–0x23 + valid RGB", allValid && idxOk && inBank && stopsOk && brighter);
  }
  if (PY) {
    try {
      py(
        `import json,sys;sys.path.insert(0,'tools')\nfrom map_decoder import map_heatmap_color\njson.dump([list(map_heatmap_color(v)) for v in range(256)],open('/tmp/redune_map.json','w'))`,
      );
      const ref: [number, number, number][] = JSON.parse(readFileSync("/tmp/redune_map.json", "utf8"));
      let mism = 0;
      for (let v = 0; v < 256; v++) {
        const r = heatmapColor(v);
        if (r[0] !== ref[v][0] || r[1] !== ref[v][1] || r[2] !== ref[v][2]) mism++;
      }
      ok("map heatmap matches Python (256 values)", mism === 0, `${mism} mismatch`);
    } catch (e) {
      skip("map vs Python", String(e));
    }
  } else skip("map vs Python", "python3 unavailable");
}

// ---------------------------------------------------------------------------
// GLOBDATA gradient tables (SAL polygon shading) — match the Python parser
// ---------------------------------------------------------------------------
console.log("\nGLOBDATA gradient tables:");
{
  const path = join(GD, "GLOBDATA.HSQ");
  if (!existsSync(path)) skip("globdata", "GLOBDATA.HSQ missing");
  else {
    const tables = loadGradientTables(read(path));
    ok("gradient tables parse", tables.length === 55, `${tables.length} tables`);
    const globe = loadGlobe(read(path));
    ok("globe scanlines parse", globe.length === 64, `${globe.length} latitude blocks`);
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'tools')\nfrom globdata_decoder import parse_gradient_tables, parse_globe_scanlines\nfrom compression import hsq_decompress\nraw=open(${JSON.stringify(path)},'rb').read()\nd=hsq_decompress(raw) if (sum(raw[:6])&0xFF)==0xAB else raw\n_,gs=parse_gradient_tables(d)\nsl=parse_globe_scanlines(d,gs)\njson.dump([[s['ramp_max'], s['ramp']] for s in sl],open('/tmp/redune_globe.json','w'))`,
        );
        const ref: [number, number[]][] = JSON.parse(readFileSync("/tmp/redune_globe.json", "utf8"));
        const gok = ref.length === globe.length && globe.every((s, i) => s.rampMax === ref[i][0] && s.ramp.join(",") === ref[i][1].join(","));
        ok("globe scanlines match Python", gok, `${ref.length} blocks`);
      } catch (e) {
        skip("globe vs Python", String(e));
      }
    }
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'tools')\nfrom globdata_decoder import parse_gradient_tables\nfrom compression import hsq_decompress\nraw=open(${JSON.stringify(path)},'rb').read()\nd=hsq_decompress(raw) if (sum(raw[:6])&0xFF)==0xAB else raw\nt,_=parse_gradient_tables(d)\nr=[x for x in t if x['length']>0]\njson.dump([x['values'] for x in r],open('/tmp/redune_grad.json','w'))`,
        );
        const ref: number[][] = JSON.parse(readFileSync("/tmp/redune_grad.json", "utf8"));
        let mism = 0;
        for (let i = 0; i < Math.min(ref.length, tables.length); i++) {
          if (tables[i].values.join(",") !== ref[i].join(",")) mism++;
        }
        ok("gradient tables match Python", mism === 0 && ref.length === tables.length, `${mism} mismatch`);
      } catch (e) {
        skip("globdata vs Python", String(e));
      }
    } else skip("globdata vs Python", "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// TABLAT globe latitude table — match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nTABLAT latitude table:");
{
  const path = join(GD, "TABLAT.BIN");
  if (!existsSync(path)) skip("tablat", "TABLAT.BIN missing");
  else {
    const recs = parseTablat(read(path));
    ok("TABLAT parses 99 records", recs.length === 99);
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'tools')\nfrom bin_decoder import decode_tablat\nr=decode_tablat(open(${JSON.stringify(path)},'rb').read())\njson.dump([[x['scale'],x['secondary'],x['lat_angle']] for x in r],open('/tmp/redune_tablat.json','w'))`,
        );
        const ref: number[][] = JSON.parse(readFileSync("/tmp/redune_tablat.json", "utf8"));
        const tok = ref.length === recs.length && recs.every((r, i) => r.scale === ref[i][0] && r.secondary === ref[i][1] && r.latAngle === ref[i][2]);
        ok("TABLAT matches Python", tok);
      } catch (e) {
        skip("TABLAT vs Python", String(e));
      }
    }
  }
}

// ---------------------------------------------------------------------------
// DUNE.DAT archive: parse / extract / build (byte-identical vs Python) / replace
// (validated against a synthetic archive since the real DUNE.DAT isn't shipped)
// ---------------------------------------------------------------------------
console.log("\nDUNE.DAT archive:");
{
  const srcs = ["CONDIT.HSQ", "PALACE.SAL", "DNCHAR.BIN"].map((f) => join(GD, f));
  if (!PY) skip("DAT", "python3 unavailable");
  else if (!srcs.every(existsSync)) skip("DAT", "source files missing");
  else {
    try {
      py(
        `import sys;sys.path.insert(0,'.');sys.path.insert(0,'tools')\nfrom dat_decoder import build_dat\nbuild_dat([('CONDIT.HSQ','gamedata/CONDIT.HSQ',0),('PALACE.SAL','gamedata/PALACE.SAL',1),('DNCHAR.BIN','gamedata/DNCHAR.BIN',0)],'/tmp/redune_test.dat')`,
      );
      const datBytes = read("/tmp/redune_test.dat");
      const dat = parseDat(datBytes);
      ok("DAT parses entries", dat.entries.length === 3 && dat.entries[0].name === "CONDIT.HSQ" && dat.entries[1].flag === 1, `${dat.entries.length} files`);

      const condit = read(srcs[0]);
      ok("DAT extract matches source", eq(extractFile(dat, dat.entries[0]), condit));

      const files = [
        { name: "CONDIT.HSQ", data: read(srcs[0]), flag: 0 },
        { name: "PALACE.SAL", data: read(srcs[1]), flag: 1 },
        { name: "DNCHAR.BIN", data: read(srcs[2]), flag: 0 },
      ];
      ok("DAT build byte-identical to Python", eq(buildDat(files), datBytes), `${datBytes.length}B`);

      const repl = new Map([["PALACE.SAL", Uint8Array.from([1, 2, 3, 4, 5])]]);
      const rebuilt = parseDat(rebuildDat(dat, repl));
      const pal = rebuilt.entries.find((e) => e.name === "PALACE.SAL")!;
      ok(
        "DAT replace round-trips",
        eq(extractFile(rebuilt, pal), Uint8Array.from([1, 2, 3, 4, 5])) && eq(extractFile(rebuilt, rebuilt.entries[0]), condit),
      );
    } catch (e) {
      ok("DAT", false, String(e));
    }
  }
}

// ---------------------------------------------------------------------------
// HNM video: per-frame framebuffer checksums must match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nHNM video:");
{
  const path = ["FORT.HNM", "CRYO2.HNM", "DEAD3.HNM"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (!path) skip("HNM", "no .HNM present");
  else {
    const h = new HnmFile(read(path));
    const fb = new Uint8Array(64000);
    const pal = h.palette.slice();
    const N = Math.min(h.frameCount, 40);
    const sums: number[] = [];
    for (let i = 0; i < N; i++) {
      h.decodeFrame(i, fb, pal);
      let s = 0;
      for (let k = 0; k < fb.length; k++) s += fb[k];
      sums.push(s);
    }
    ok("HNM decodes frames", h.frameCount > 0 && sums.some((s) => s > 0), `${h.frameCount} frames`);
    if (PY) {
      try {
        py(
          `import json,sys;sys.path.insert(0,'tools')\nfrom hnm_decoder import HnmFile\nh=HnmFile(open(${JSON.stringify(path)},'rb').read())\nfb=bytearray(64000); pal=bytearray(h.palette)\nN=min(h.frame_count,40); s=[]\nfor i in range(N):\n h.decode_frame(i,fb,pal); s.append(sum(fb))\njson.dump({'frames':h.frame_count,'sums':s},open('/tmp/redune_hnm.json','w'))`,
        );
        const ref = JSON.parse(readFileSync("/tmp/redune_hnm.json", "utf8"));
        const match = h.frameCount === ref.frames && sums.length === ref.sums.length && sums.every((s, i) => s === ref.sums[i]);
        ok("HNM matches Python (framebuffer checksums)", match, `${N} frames checked`);
      } catch (e) {
        skip("HNM vs Python", String(e));
      }
    } else skip("HNM vs Python", "python3 unavailable");
  }
}

// ---------------------------------------------------------------------------
// HERAD music: MIDI export must be byte-identical to the Python converter
// (OPL2 / AGD / M32 variants)
// ---------------------------------------------------------------------------
console.log("\nHERAD music -> MIDI:");
for (const f of ["ARRAKIS.HSQ", "ARRAKIS.AGD", "ARRAKIS.M32"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`HERAD ${f}`, "file missing");
    continue;
  }
  const { info, midi, instruments } = loadHerad(read(path), f);
  ok(`HERAD ${f} decodes`, midi.length > 0 && midi[0] === 0x4d, `${info.format}, ${info.tracks.length} tracks, ${midi.length}B MIDI`);
  if (f.endsWith(".HSQ")) {
    const instOk = instruments.length > 0 && instruments.every((x) => x.modWave <= 3 && x.carWave <= 3 && x.modMul <= 15 && x.carMul <= 15 && x.modOut <= 63 && x.carOut <= 63);
    ok(`HERAD ${f} instruments parse`, instOk, `${instruments.length} FM patches`);
  }
  if (PY) {
    try {
      const ref = "/tmp/redune_herad.mid";
      py(
        `import sys;sys.path.insert(0,'tools')\nfrom herad_decoder import export_midi\nfrom compression import hsq_decompress\nraw=open(${JSON.stringify(path)},'rb').read()\nd=hsq_decompress(raw) if (len(raw)>=6 and (sum(raw[:6])&0xFF)==0xAB) else raw\nexport_midi(${JSON.stringify(path)}, bytes(d), ${JSON.stringify(ref)})`,
      );
      ok(`HERAD ${f} MIDI matches Python`, eq(midi, read(ref)));
    } catch (e) {
      skip(`HERAD ${f} vs Python`, String(e));
    }
  } else skip(`HERAD ${f} vs Python`, "python3 unavailable");
}

// HERAD re-encoder: byte-identical rebuild across all variants + instrument patch
console.log("\nHERAD re-encoder:");
for (const f of ["ARRAKIS.HSQ", "ARRAKIS.AGD", "ARRAKIS.M32", "WATER.HSQ", "SIETCHM.AGD"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`HERAD encode ${f}`, "file missing");
    continue;
  }
  const raw = read(path);
  const data = isHsq(raw) ? hsqDecompress(raw) : raw;
  const info = parseHerad(data, f);
  const rebuilt = encodeHerad(data, info);
  ok(`HERAD ${f} re-encode byte-identical`, eq(rebuilt, data), `${data.length}B`);

  // Instrument patch: writing parsed instruments back is a no-op; one edited
  // field changes exactly its bits and re-parses to the new value.
  if (info.instOffset > 0 && info.instOffset < data.length) {
    const block = data.slice(info.instOffset);
    const insts = parseInstruments(data, info.instOffset);
    if (insts.length > 0) {
      const same = writeInstrument(block, 0, insts[0]);
      ok(`HERAD ${f} instrument write is lossless`, eq(same, block));
      const edited = { ...insts[0], modMul: (insts[0].modMul + 1) & 0x0f };
      const patched = writeInstrument(block, 0, edited);
      const newMul = patched[3] & 0x0f; // o+3 low nibble = modMul
      const carOutKept = (patched[23] & 0x3f) === insts[0].carOut; // other field untouched
      const onlyExpectedBytesChanged = patched.every((v, i) => i === 3 || v === block[i]);
      ok(`HERAD ${f} instrument edit round-trips`, newMul === edited.modMul && carOutKept && onlyExpectedBytesChanged, `modMul ${insts[0].modMul}→${newMul}`);
    }
  }
}

// A plain sine patch (carrier only; modulator attack rate 0 so it never sounds —
// at the chip's real FM depth even TL 63 leaves audible sidebands) for synth/driver tests.
const BASE_INST: HeradInstrument = {
  index: 0, mode: 0, voice: 0, modKsl: 0, modMul: 1, feedback: 0, modA: 0, modS: 0, modEgType: true, modD: 0, modR: 5,
  modOut: 63, modAm: false, modVib: false, modKsr: false, con: 1, carKsl: 0, carMul: 1, panning: 0, carA: 15, carS: 0,
  carEgType: true, carD: 0, carR: 5, carOut: 0, carAm: false, carVib: false, carKsr: false, fbAftertouch: 0,
  modWave: 0, carWave: 0, modOutVel: 0, carOutVel: 0, fbVel: 0, slideCoarse: 0, transpose: 0, slideDur: 0,
  slideRange: 0, modLvlAT: 0, carLvlAT: 0,
};

// HERAD container + event model (driver-faithful). The three songs the old
// parser left unbalanced must balance; tracks open with a program change (track
// offsets are relative to file+2, so track 0 no longer swallows the speed word).
console.log("\nHERAD container + driver:");
for (const f of ["ARRAKIS.HSQ", "ARRAKIS.AGD", "SEKENCE.HSQ", "WORMINTR.HSQ", "WORMSUIT.HSQ"]) {
  const path = join(GD, f);
  if (!existsSync(path)) {
    skip(`HERAD ${f} note balance`, "file missing");
    continue;
  }
  const L = loadHerad(read(path), f);
  let on = 0;
  let off = 0;
  let progFirst = 0;
  for (const t of L.info.tracks) {
    const ev = parseTrackEvents(t.data, L.info.format);
    if (ev[0]?.type === "PROG_CHG") progFirst++;
    for (const e of ev) {
      if (e.type === "NOTE_ON") on++;
      else if (e.type === "NOTE_OFF") off++;
    }
  }
  ok(`HERAD ${f} note on/off balanced`, on === off && on > 1000, `on=${on} off=${off}`);
  ok(`HERAD ${f} tracks open with a program change`, progFirst >= L.info.tracks.length - 1, `${progFirst}/${L.info.tracks.length}`);
}
{
  const path = join(GD, "ARRAKIS.HSQ");
  if (existsSync(path)) {
    const L = loadHerad(read(path), "ARRAKIS.HSQ");
    const i = L.midi.findIndex((_, k) => L.midi[k] === 0xff && L.midi[k + 1] === 0x51 && L.midi[k + 2] === 0x03);
    const us = i >= 0 ? (L.midi[i + 3] << 16) | (L.midi[i + 4] << 8) | L.midi[i + 5] : 0;
    ok("HERAD header tempo + loop fields", L.info.speed === 1067 && Math.abs(L.info.ticksPerSecond - 48.06) < 0.01 && L.info.loopStart === 13 && L.info.loopEnd === 87 && L.info.loopCount === 2, `speed ${L.info.speed} → ${L.info.ticksPerSecond.toFixed(2)} ticks/s, loop bars ${L.info.loopStart}-${L.info.loopEnd} ×${L.info.loopCount}`);
    ok("HERAD MIDI carries the real tempo", us === heradMidiTempo(1067) && Math.abs(60e6 / us - 120.14) < 0.05, `${us} µs/quarter = ${(60e6 / us).toFixed(2)} BPM`);
    const withLoop = heradSongSeconds(L.info, L.instruments);
    const noLoop = heradSongSeconds(L.info, L.instruments, { ...DEFAULT_SYNTH_PARAMS, loops: false });
    ok("HERAD driver song length (bar loop)", Math.abs(withLoop - 337.6) < 1 && Math.abs(noLoop - 189.8) < 1, `${withLoop.toFixed(1)}s with loop, ${noLoop.toFixed(1)}s without`);
  } else skip("HERAD tempo/loop", "ARRAKIS.HSQ missing");
}
{
  // Driver pitch: (note − 24) → octave/key → F-number; bends step whole semitones
  // at 32 units (fine) / 5 units (coarse), crossing octaves correctly.
  const reg = notePitchRegs(69);
  ok("driver pitch mapping (note − 24)", (reg & 0x3ff) === 579 && ((reg >> 10) & 7) === 3, `note 69 → fnum ${reg & 0x3ff} block ${(reg >> 10) & 7}`);
  const fine = bendPitchRegs(69, 0x5f, false) === notePitchRegs(70) && bendPitchRegs(69, 0x20, false) === notePitchRegs(68) && bendPitchRegs(71, 0x5f, false) === notePitchRegs(72);
  ok("driver fine bend = ±1 semitone at ±32", fine);
  const coarse = bendPitchRegs(69, 0x45, true) === notePitchRegs(70) && bendPitchRegs(69, 0x3b, true) === notePitchRegs(68);
  ok("driver coarse bend = ±1 semitone at ±5", coarse);

  // One-note synthetic song: transpose macro, velocity → carrier level, note-off timing.
  const data = Uint8Array.from([0x00, 0xc0, 0x00, 0x00, 0x90, 60, 64, 0x0a, 0x80, 60, 0, 0x00, 0xff, 0x00]);
  const info: HeradInfo = { format: "OPL2", fileSize: data.length, instOffset: 0, trackOffsets: [0], tracks: [{ index: 0, offset: 0, size: data.length, data }], loopStart: 0, loopEnd: 0, loopCount: 0, speed: 1067, ticksPerSecond: 48 };
  const patch: HeradInstrument = { ...BASE_INST, transpose: 12, carOutVel: 2, carOut: 0 };
  const writes: { tick: number; reg: number; val: number }[] = [];
  const drv: HeradDriver = new HeradDriver(info, [patch], { write: (reg, val) => writes.push({ tick: drv.tick, reg, val }) });
  drv.open();
  for (let k = 0; k < 2000 && !drv.done; k++) drv.irq();
  const keyOn = writes.find((w) => w.reg === 0xb0 && w.val & 0x20);
  const keyOff = writes.find((w) => w.reg === 0xb0 && !(w.val & 0x20) && w.tick > 0);
  const carTl = writes.filter((w) => w.reg === 0x43).pop();
  ok("driver applies the instrument transpose", keyOn?.val === 0x31 && writes.some((w) => w.reg === 0xa0 && w.val === 0x57), `B0=0x${keyOn ? keyOn.val.toString(16) : "-"} (note 60+12 → fnum 343, block 4)`);
  ok("driver velocity → carrier level", carTl?.val === 16, `vel 64, sens 2 → TL +${carTl?.val}`);
  ok("driver note-off after the delay", !!keyOn && !!keyOff && keyOff.tick - keyOn.tick === 10 && drv.done, `on@${keyOn?.tick} off@${keyOff?.tick}`);
}

// ---------------------------------------------------------------------------
// OPL2 core: driver pitch with the literal carrier MULT, feedback, KSL, envelopes,
// streamed rendering
// ---------------------------------------------------------------------------
console.log("\nOPL2 synth:");
{
  const SR = 44100;
  const mkInst = (over: Partial<HeradInstrument>): HeradInstrument => ({ ...BASE_INST, ...over });
  const renderNote = (it: HeradInstrument, note: number, fmDepth = 1) => {
    const opl = new OPL2(SR);
    opl.fmDepth = fmDepth;
    programChannel(opl, 0, it);
    noteOn(opl, 0, note);
    const n = Math.floor(SR * 0.4);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = opl.generate();
    return out.subarray(Math.floor(n * 0.3));
  };
  const f0 = (b: Float32Array) => {
    let best = 0, lag0 = 1;
    for (let lag = Math.floor(SR / 2000); lag <= Math.floor(SR / 80); lag++) {
      let s = 0;
      for (let i = 0; i < b.length - lag; i++) s += b[i] * b[i + lag];
      if (s > best) { best = s; lag0 = lag; }
    }
    return SR / lag0;
  };
  const bright = (b: Float32Array) => {
    let d = 0;
    for (let i = 1; i < b.length; i++) d += (b[i] - b[i - 1]) ** 2;
    return Math.sqrt(d / b.length);
  };
  const a3 = renderNote(mkInst({}), 69);
  let rms = 0;
  for (const v of a3) rms += v * v;
  rms = Math.sqrt(rms / a3.length);
  ok("OPL2 driver pitch: note 69 @ MULT 1 ≈ 220 Hz", rms > 0.05 && Math.abs(f0(a3) - 220) < 6, `f0=${f0(a3).toFixed(1)}Hz rms=${rms.toFixed(2)}`);
  const a4 = renderNote(mkInst({}), 81);
  ok("OPL2 octave ratio == 2", Math.abs(f0(a4) / f0(a3) - 2) < 0.05, `${f0(a3).toFixed(0)} → ${f0(a4).toFixed(0)} Hz`);
  const m2 = renderNote(mkInst({ carMul: 2 }), 69);
  ok("OPL2 carrier MULT applied literally (×2)", Math.abs(f0(m2) - 440) < 12, `carMul 2 → f0=${f0(m2).toFixed(1)}Hz`);
  // EG-type: with the key held, a percussive voice decays to silence; a sustaining one holds.
  const tailRms = (b: Float32Array) => {
    let s = 0;
    const st = Math.floor(b.length * 0.85);
    for (let i = st; i < b.length; i++) s += b[i] * b[i];
    return Math.sqrt(s / (b.length - st));
  };
  const renderHeld = (it: HeradInstrument, egMode: "faithful" | "sustain" | "pluck" = "faithful", envScale = 1, secs = 2) => {
    const opl = new OPL2(SR);
    opl.envScale = envScale;
    programChannel(opl, 0, it, egMode);
    noteOn(opl, 0, 81);
    const n = Math.floor(SR * secs);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = opl.generate(); // key never released
    return out;
  };
  const egp = { modOut: 63, carD: 6, carS: 4, carR: 6 };
  const perc = tailRms(renderHeld(mkInst({ ...egp, carEgType: false })));
  const sust = tailRms(renderHeld(mkInst({ ...egp, carEgType: true })));
  ok("OPL2 EG-type: percussive decays, sustaining holds", perc < sust * 0.5, `perc tail=${perc.toFixed(4)} sust tail=${sust.toFixed(4)}`);
  const forcedPluck = tailRms(renderHeld(mkInst({ ...egp, carEgType: true }), "pluck"));
  ok("OPL2 egMode 'pluck' overrides a sustaining patch", forcedPluck < sust * 0.5, `pluck=${forcedPluck.toFixed(4)} faithful=${sust.toFixed(4)}`);
  const envShort = tailRms(renderHeld(mkInst({ ...egp, carEgType: false }), "faithful", 1));
  const envLong = tailRms(renderHeld(mkInst({ ...egp, carEgType: false }), "faithful", 4));
  ok("OPL2 envScale stretches the envelope", envLong > envShort * 2 + 1e-4, `1x=${envShort.toFixed(4)} 4x=${envLong.toFixed(4)}`);
  // Decay timing follows the Yamaha table: DR 6 + key-scale offset 2 = effective
  // rate 26 → 96 dB in 39.28 s·2^(−22/4) ≈ 0.87 s, so 0.3 s in is ≈ 33 dB down
  // (a 2× rate error would read ≈ 16 or ≈ 66 dB).
  const dec = renderHeld(mkInst({ carD: 6, carS: 15, carEgType: false }), "faithful", 1, 1.6);
  const rmsAt = (t: number) => {
    const a = dec.subarray(Math.floor(t * SR) - 1000, Math.floor(t * SR) + 1000);
    let s = 0;
    for (const v of a) s += v * v;
    return Math.sqrt(s / a.length);
  };
  const dbAt03 = 20 * Math.log10(rmsAt(0.3) / Math.SQRT1_2);
  ok("OPL2 decay timing (Yamaha rate table)", dbAt03 < -25 && dbAt03 > -45 && rmsAt(1.4) < 1e-4, `−${(-dbAt03).toFixed(1)} dB at 0.3 s, silent by 1.4 s`);
  const noFb = bright(renderNote(mkInst({ modOut: 0, modA: 15, feedback: 0 }), 69));
  const fb7 = bright(renderNote(mkInst({ modOut: 0, modA: 15, feedback: 7 }), 69));
  ok("OPL2 feedback brightens timbre", fb7 > noFb * 1.3, `no-fb=${noFb.toFixed(2)} fb7=${fb7.toFixed(2)}`);
  const fm0 = bright(renderNote(mkInst({ modOut: 0, modA: 15 }), 69, 0));
  const fm1 = bright(renderNote(mkInst({ modOut: 0, modA: 15 }), 69, 1));
  ok("OPL2 FM depth scales modulation", fm1 > fm0 * 1.5, `depth0=${fm0.toFixed(2)} depth1=${fm1.toFixed(2)}`);
  const ksl0 = bright(renderNote(mkInst({ modOut: 0, modA: 15, modKsl: 0 }), 93));
  const ksl3 = bright(renderNote(mkInst({ modOut: 0, modA: 15, modKsl: 3 }), 93));
  ok("OPL2 key-scale level softens high notes", ksl3 < ksl0 * 0.8, `KSL0=${ksl0.toFixed(2)} KSL3=${ksl3.toFixed(2)}`);

  // Real songs: full render, seek window, and streamed chunks == offline render.
  const songPath = ["ARRAKIS.HSQ", "WATER.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (songPath) {
    const L = loadHerad(read(songPath), basename(songPath));
    const rmsOf = (b: Float32Array) => { let s = 0; for (const v of b) s += v * v; return Math.sqrt(s / Math.max(1, b.length)); };
    const buf = renderHeradOpl2(L.info, L.instruments, SR, 8);
    ok("OPL2 renders a real HERAD song", buf.length >= SR * 7.9 && rmsOf(buf) > 0.02 && buf.every((v) => Math.abs(v) <= 1), `${(buf.length / SR).toFixed(1)}s, rms=${rmsOf(buf).toFixed(3)}`);
    const sk = renderHeradOpl2(L.info, L.instruments, SR, 3, undefined, 30);
    ok("OPL2 seek window renders mid-song", Math.abs(sk.length / SR - 3) < 0.05 && rmsOf(sk) > 0.02, `${(sk.length / SR).toFixed(2)}s from 30 s, rms=${rmsOf(sk).toFixed(3)}`);
    const stream = new HeradStream(L.info, L.instruments, SR, DEFAULT_SYNTH_PARAMS, 0, 3);
    const parts: Float32Array[] = [];
    while (!stream.done) parts.push(stream.next(0.37));
    const joined = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { joined.set(p, o); o += p.length; }
    const whole = renderHeradOpl2(L.info, L.instruments, SR, 3);
    ok("OPL2 streamed chunks == offline render", joined.length === whole.length && joined.every((v, k) => v === whole[k]), `${parts.length} chunks, ${joined.length} samples`);
  } else {
    skip("OPL2 song render", "no HERAD file present");
  }
}

// ---------------------------------------------------------------------------
// NPC / smuggler save data: TS offsets must match the Python decoder
// ---------------------------------------------------------------------------
console.log("\nNPC / smuggler save data:");
{
  const savePath = ["SampleSave.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f)).find((p) => existsSync(p));
  if (!savePath) skip("npc/smuggler", "no .SAV present");
  else if (!PY) skip("npc/smuggler", "python3 unavailable");
  else {
    try {
      py(
        `import json,sys;sys.path.insert(0,'.')\nfrom lib.compression import sav_decode\nfrom lib.constants import SAVE_OFFSETS as O\nd=sav_decode(open(${JSON.stringify(savePath)},'rb').read())\nN=O['npc_data'];S=O['smuggler_data']\nnpc=[[d[N+i*16+14],d[N+i*16],d[N+i*16+3]] for i in range(16)]\nsm=[[d[S+i*17+4],d[S+i*17+9]] for i in range(6)]\njson.dump({'npc':npc,'sm':sm},open('/tmp/redune_ns.json','w'))`,
      );
      const ref = JSON.parse(readFileSync("/tmp/redune_ns.json", "utf8"));
      const sav = new DuneSave(read(savePath));
      const npcs = sav.allNpcs();
      const sm = sav.allSmugglers();
      const npcOk = ref.npc.every((p: number[], i: number) => npcs[i].id === p[0] && npcs[i].room === p[1] && npcs[i].location === p[2]);
      const smOk = ref.sm.every((p: number[], i: number) => sm[i].harvesters === p[0] && sm[i].priceHarvesters === p[1]);
      ok("NPC/smuggler offsets match Python", npcOk && smOk);
    } catch (e) {
      skip("npc/smuggler vs Python", String(e));
    }
  }
}

// ---------------------------------------------------------------------------
// Sprite encoder: re-encode (raw) must decode back to identical sprites
// ---------------------------------------------------------------------------
console.log("\nSprite encoder (round-trip):");
{
  const path = ["CHAN.HSQ", "BARO.HSQ", "PERS.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (!path) skip("sprite encode", "no sprite HSQ present");
  else {
    const sf = loadSpriteFile(read(path));
    const sprites = [];
    for (let i = 0; i < sf.count; i++) {
      const s = decodeSprite(sf.data, i);
      sprites.push({ width: s.width, height: s.height, paletteOffset: s.paletteOffset, pixels: s.pixels });
    }
    const encoded = encodeSpriteFile({ paletteBytes: sf.paletteBytes, sprites });
    const sf2 = loadSpriteFile(encoded, true);
    let okAll = sf2.count === sf.count && sf2.palette.size === sf.palette.size;
    for (let i = 0; i < sf.count && okAll; i++) {
      const a = decodeSprite(sf.data, i);
      const b = decodeSprite(sf2.data, i);
      if (a.width !== b.width || a.height !== b.height || a.paletteOffset !== b.paletteOffset || !eq(a.pixels, b.pixels)) okAll = false;
    }
    ok("sprite re-encode decodes identically", okAll, `${sf.count} sprites`);

    // Verbatim passthrough → byte-identical round-trip for unedited sprites.
    const verb = [];
    for (let i = 0; i < sf.count; i++) verb.push({ width: 0, height: 0, paletteOffset: 0, pixels: new Uint8Array(0), raw: spriteBody(sf, i) });
    const exact = encodeSpriteFile({ paletteBytes: sf.paletteBytes, sprites: verb });
    ok("sprite re-encode byte-identical (verbatim)", eq(exact, sf.data), `${sf.data.length}B, ${sf.count} sprites`);
  }

  // Animation detection: consecutive same-size frame runs are valid & in-bounds.
  const cpath = ["CHAN.HSQ", "STIL.HSQ", "FEYD.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (cpath) {
    const sf = loadSpriteFile(read(cpath));
    const anims = detectAnimations(sf);
    const valid = anims.every((a) => a.count >= 2 && a.start >= 0 && a.start + a.count <= sf.count && a.width > 0 && a.height > 0);
    ok("detectAnimations finds in-bounds runs", anims.length > 0 && valid, `${anims.length} runs, longest ${Math.max(0, ...anims.map((a) => a.count))}f`);
  } else {
    skip("detectAnimations", "no character sheet present");
  }
}

// ---------------------------------------------------------------------------
console.log("\nAsset auto-detect (routing):");
{
  // Name/extension routing (content-independent — uses a dummy buffer).
  const dummy = new Uint8Array([0, 0, 0, 0]);
  const nameCases: [string, string][] = [
    ["DUNE37S1.SAV", "save"],
    ["PALACE.SAL", "rooms"],
    ["CRYO2.HNM", "video"],
    ["DUNE.DAT", "archive"],
    ["ARRAKIS.AGD", "music"],
    ["ARRAKIS.M32", "music"],
    ["ARRAKIS.HSQ", "music"],
    ["DNCHAR.BIN", "font"],
    ["TABLAT.BIN", "map"],
    ["MAP.HSQ", "map"],
    ["GLOBDATA.HSQ", "map"],
    ["CONDIT.HSQ", "condit"],
    ["DIALOGUE.HSQ", "story"],
    ["PHRASE11.HSQ", "text"],
    ["COMMAND1.HSQ", "text"],
    ["SN1.HSQ", "audio"],
  ];
  let nameOk = true;
  for (const [n, want] of nameCases) {
    const got = detectAssetType(n, dummy);
    if (got !== want) {
      nameOk = false;
      console.error(`    ${n}: got ${got}, want ${want}`);
    }
  }
  ok("auto-detect name routing", nameOk, `${nameCases.length} cases`);

  // Content-sniffed routing for files whose name gives no hint (real game files).
  const contentCases: [string, string][] = [
    ["CHAN.HSQ", "sprites"],
    ["BARO.HSQ", "sprites"],
    ["PERS.HSQ", "sprites"],
  ];
  for (const [n, want] of contentCases) {
    const p = join(GD, n);
    if (!existsSync(p)) {
      skip(`auto-detect ${n}`, "file missing");
      continue;
    }
    ok(`auto-detect ${n} (content) -> ${want}`, detectAssetType(n, read(p)) === want);
  }
}

// ---------------------------------------------------------------------------
console.log("\nPalette colour-cycling:");
{
  // A smooth 4-entry ramp at 10..13, an isolated colour at 20, another ramp 30..33.
  const pal = new Map<number, RGB>();
  for (let i = 0; i < 4; i++) pal.set(10 + i, [i * 30, i * 30, i * 30]);
  pal.set(20, [255, 0, 0]);
  for (let i = 0; i < 4; i++) pal.set(30 + i, [10 + i * 25, 0, 0]);
  const ranges = detectCycleRanges(pal);
  const hasRamp = (s: number, e: number) => ranges.some((r) => r.start === s && r.end === e);
  ok("detectCycleRanges finds both ramps", ranges.length === 2 && hasRamp(10, 13) && hasRamp(30, 33), `${ranges.length} ranges`);

  const rot = rotatePalette(pal, [{ start: 10, end: 13 }], 1);
  const okRot =
    rot.get(10)![0] === 30 && rot.get(13)![0] === 0 && // ramp rotated by one (wraps)
    rot.get(20)![0] === 255; // untouched index preserved
  ok("rotatePalette rotates a range and leaves others intact", okRot);
  ok("rotatePalette identity at step 0", rotatePalette(pal, ranges, 0) === pal);

  // Verified engine cycle band (0x80–0xBF) from the DNVGA/DN386 disasm.
  ok("ENGINE_CYCLE_RANGE is 0x80–0xBF", ENGINE_CYCLE_RANGE.start === 0x80 && ENGINE_CYCLE_RANGE.end === 0xbf);
  const engPal = new Map<number, RGB>();
  for (let i = 0x80; i <= 0xbf; i++) engPal.set(i, [i, 0, 0]);
  engPal.set(0x10, [1, 2, 3]); // outside the band
  const eng = engineCycleRange(engPal);
  ok("engineCycleRange clamps to present band indices", !!eng && eng.start === 0x80 && eng.end === 0xbf);
  ok("engineCycleRange is null when palette misses the band", engineCycleRange(new Map([[0x10, [1, 2, 3] as RGB]])) === null);

  // Real sprite palette: ramps should be found, and rotation must never change
  // the set of indices present.
  const sp = ["SUNRS.HSQ", "STARS.HSQ", "CHAN.HSQ"].map((f) => join(GD, f)).find((p) => existsSync(p));
  if (sp) {
    const f = loadSpriteFile(read(sp));
    const rr = detectCycleRanges(f.palette);
    const rotated = rotatePalette(f.palette, rr, 3);
    const sameKeys = rotated.size === f.palette.size && [...f.palette.keys()].every((k) => rotated.has(k));
    ok("detectCycleRanges finds ramps in a real sprite palette", rr.length > 0, `${rr.length} ramps in ${f.palette.size} colors`);
    ok("rotatePalette preserves palette index set on a real sprite", sameKeys);
  } else {
    skip("palette cycle on real sprite", "no sprite present");
  }
}

// ---------------------------------------------------------------------------
console.log("\nCONDIT VM evaluator:");
{
  const store = (o: Record<number, number>): VarStore => new Map(Object.entries(o).map(([k, v]) => [+k, v]));
  // GameStage is DS var 0x2A; SietchBitfield1 is 0x10.
  ok("EQ true/false", evalExpr("byte[GameStage] == 0x50", store({ 0x2a: 0x50 })) && !evalExpr("byte[GameStage] == 0x50", store({ 0x2a: 0x10 })));
  ok("unsigned GT", evalExpr("byte[GameStage] >u 0x14", store({ 0x2a: 0x20 })) && !evalExpr("byte[GameStage] >u 0x14", store({ 0x2a: 0x05 })));
  ok("NE", evalExpr("word[SietchBitfield1] != 0x00", store({ 0x10: 4 })) && !evalExpr("word[SietchBitfield1] != 0x00", store({ 0x10: 0 })));
  // Logical AND: both clauses must hold.
  const andExpr = "(byte[GameStage] == 0x50) & (word[SietchBitfield1] != 0x00)";
  ok("AND gating", evalExpr(andExpr, store({ 0x2a: 0x50, 0x10: 4 })) && !evalExpr(andExpr, store({ 0x2a: 0x50, 0x10: 0 })) && !evalExpr(andExpr, store({ 0x2a: 0x10, 0x10: 4 })));
  // Range check via subtraction (entry #16 pattern): (GameStage - 0x1C) <u 0x05.
  const rng = "byte[GameStage] - 0x1C <u 0x05";
  ok("arithmetic range check", evalExpr(rng, store({ 0x2a: 0x1e })) && !evalExpr(rng, store({ 0x2a: 0x30 })));

  // Real CONDIT file: empty entry is always true; every entry evaluates without
  // throwing; and gating actually responds to GameStage.
  const cpath = join(GD, "CONDIT.HSQ");
  if (existsSync(cpath)) {
    const cf = loadCondit(read(cpath));
    let threw = 0;
    let responds = 0;
    for (let i = 0; i < cf.offsets.length; i++) {
      try {
        const a = evalCondit(cf, i, store({ 0x2a: 0x00 }));
        const b = evalCondit(cf, i, store({ 0x2a: 0x50 }));
        if (a !== b) responds++;
      } catch {
        threw++;
      }
    }
    ok("VM evaluates all 713 entries without error", threw === 0, `${threw} threw`);
    ok("some entries gate on GameStage", responds > 0, `${responds} entries change with GameStage`);
  } else {
    skip("CONDIT VM on real file", "CONDIT.HSQ missing");
  }
}


// ---------------------------------------------------------------------------
console.log("\nGame tab (DOSBox config, input, file loading):");
{
  const conf = buildDosboxConf({ args: "ADP330 SBP2227", cycles: 20000 });
  ok("autoexec runs the game with the sound arguments", /\[autoexec\][\s\S]*mount c \.\nc:\nDNCDPRG\.EXE ADP330 SBP2227\n/.test(conf));
  ok("fixed cycles + SB16 at 220/IRQ 7", conf.includes("cycles=fixed 20000") && conf.includes("sbbase=220") && conf.includes("irq=7"));
  ok("max/auto cycles pass through", buildDosboxConf({ args: "", cycles: "max" }).includes("cycles=max\n"));
  ok("unsafe arguments are rejected", checkArgs("ADP330 & DEL *.*") !== null && checkArgs("ADP330 SBP2227") === null);
  ok("unsafe arguments never reach autoexec", !buildDosboxConf({ args: "X\r\nDEL *.*", cycles: 1 }).includes("DEL"));
  ok(
    "key codes follow the js-dos (GLFW) numbering",
    KEY_CODES.KeyA === 65 && KEY_CODES.Digit0 === 48 && KEY_CODES.Escape === 256 && KEY_CODES.Enter === 257 &&
      KEY_CODES.ArrowLeft === 263 && KEY_CODES.F1 === 290 && KEY_CODES.F12 === 301 && KEY_CODES.Numpad0 === 320 &&
      KEY_CODES.ShiftLeft === 340,
  );
  ok("mouse buttons map left/right/middle", mouseButton(0) === 0 && mouseButton(2) === 1 && mouseButton(1) === 2);
  const r = fitRect(320, 200, 1000, 600, "4:3");
  ok("4:3 picture fills the height and is centred", r.h === 600 && r.w === 800 && r.x === 100 && r.y === 0, JSON.stringify(r));
  const sq = fitRect(320, 200, 1000, 1000, "square");
  ok("square pixels keep 16:10", sq.w === 1000 && sq.h === 625, JSON.stringify(sq));
  ok("whole-number scaling snaps down", fitRect(320, 200, 1000, 700, "4:3", true).h === 600);
  const m = pointerToDos(500, 300, r);
  ok("pointer maps to normalized mouse coords", Math.abs(m.x - 0.5) < 1e-9 && Math.abs(m.y - 0.5) < 1e-9 && pointerToDos(0, 0, r).x === 0);

  const blob = (s: string) => new Blob([s]);
  const set = collectGameFiles([
    { path: "Games/Dune/DNCDPRG.EXE", blob: blob("exe") },
    { path: "Games/Dune/DUNE.DAT", blob: blob("dat") },
    { path: "Games/Dune/dune37s1.sav", blob: blob("sav") },
    { path: "Games/other.txt", blob: blob("x") },
  ]);
  const c = checkGameFiles(set);
  ok("game folder found inside a parent folder", c.ready && set.size === 3 && !set.has("OTHER.TXT"), [...set.keys()].join(","));
  ok("saves are recognised", c.saves.length === 1 && c.saves[0].path === "dune37s1.sav");
  ok("missing files are reported", checkGameFiles(collectGameFiles([{ path: "DUNE.DAT", blob: blob("d") }])).missing.join() === "DNCDPRG.EXE");

  // A zip with one stored and one deflated entry under a top-level folder.
  const enc = new TextEncoder();
  const entries = [
    { name: "Dune/DNCDPRG.EXE", data: enc.encode("MZ fake exe"), method: 0 },
    { name: "Dune/DUNE.DAT", data: enc.encode("dat ".repeat(500)), method: 8 },
  ];
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let off = 0;
  for (const e of entries) {
    const body = e.method === 8 ? new Uint8Array(deflateRawSync(e.data)) : e.data;
    const name = enc.encode(e.name);
    const crc = crc32(e.data);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true); lh.setUint16(8, e.method, true); lh.setUint32(14, crc, true);
    lh.setUint32(18, body.length, true); lh.setUint32(22, e.data.length, true); lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true); ch.setUint16(10, e.method, true); ch.setUint32(16, crc, true);
    ch.setUint32(20, body.length, true); ch.setUint32(24, e.data.length, true); ch.setUint16(28, name.length, true);
    ch.setUint32(42, off, true);
    // the EXE dated 21 Dec 2026, 14:32:10 (MS-DOS date and time), the archive undated
    if (e.method === 0) ch.setUint16(12, (14 << 11) | (32 << 5) | 5, true), ch.setUint16(14, (46 << 9) | (12 << 5) | 21, true);
    parts.push(new Uint8Array(lh.buffer), name, body);
    central.push(new Uint8Array(ch.buffer), name);
    off += 30 + name.length + body.length;
  }
  const cdSize = central.reduce((n, p) => n + p.length, 0);
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true); eocd.setUint16(8, entries.length, true); eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true); eocd.setUint32(16, off, true);
  const zipped = await readZip(new Blob([...parts, ...central, new Uint8Array(eocd.buffer)] as BlobPart[]));
  const zset = collectGameFiles(zipped);
  const datText = await zset.get("DUNE.DAT")?.blob.text();
  ok("zip: stored + deflated entries read back", checkGameFiles(zset).ready && datText === "dat ".repeat(500), `${zipped.length} entries`);
  ok(
    "zip: an entry's date is kept (MS-DOS date/time, local), none when it has none",
    zset.get("DNCDPRG.EXE")?.modified === new Date(2026, 11, 21, 14, 32, 10).getTime() && zset.get("DUNE.DAT")?.modified === undefined,
  );
  {
    const picked = new File(["x"], "DUNE37S1.SAV", { lastModified: 1766327530000 });
    const g = { path: "DUNE37S1.SAV", blob: picked as Blob };
    ok("a picked file's date: modified, else the File's own; a plain Blob has none", modifiedOf(g) === 1766327530000 && modifiedOf({ path: "A", blob: blob("a") }) === undefined && modifiedOf({ path: "A", blob: blob("a"), modified: 5 }) === 5);
    const stilgarSav = join(ROOT, "Stilgar.SAV");
    if (existsSync(stilgarSav)) {
      const bytes = readFileSync(stilgarSav);
      const c = await saveClock(new Blob([bytes]));
      const sv = new DuneSave(new Uint8Array(bytes));
      ok("a save's clock from its first word (DS:2), as the Save editor reads it", !!c && c.day === sv.day && c.hour === sv.hour, `day ${c?.day}, hour ${c?.hour}`);
    }
  }
  let zipErr = "";
  try {
    await readZip(new Blob(["not a zip at all"]));
  } catch (e) {
    zipErr = String(e);
  }
  ok("zip: non-zip input gives a clear error", zipErr.includes("Not a zip"));

  // Extracted files instead of DUNE.DAT (the game opens loose files itself).
  const loose = checkGameFiles(
    collectGameFiles([
      { path: "Dune/DNCDPRG.EXE", blob: blob("exe") },
      { path: "Dune/ARRAKIS.HSQ", blob: blob("a") },
      { path: "Dune/PA/PA190I.VOC", blob: blob("v") },
      { path: "Dune/readme.txt", blob: blob("r") },
    ]),
  );
  ok(
    "extracted files boot without DUNE.DAT",
    loose.ready && loose.mode === "loose" && loose.resources === 1 && loose.voices === 1 &&
      loose.missingResources.length === loose.resourcesTotal - 1 && !loose.missingResources.includes("ARRAKIS.HSQ"),
    `${loose.resources}/${loose.resourcesTotal}, ${loose.voices} voices`,
  );
  const both = checkGameFiles(
    collectGameFiles([
      { path: "DNCDPRG.EXE", blob: blob("exe") },
      { path: "DUNE.DAT", blob: blob("d") },
      { path: "PHRASE11.HSQ", blob: blob("p") },
    ]),
  );
  ok("loose files next to DUNE.DAT are overrides", both.mode === "archive" && both.loose.length === 1 && both.missingResources.length === 0);
  ok("an EXE alone is not ready", !checkGameFiles(collectGameFiles([{ path: "DNCDPRG.EXE", blob: blob("e") }])).ready);

  // A DUNE.DAT index with three entries, then a data area that must pass through untouched.
  const datIndex = new Uint8Array(0x10000);
  new DataView(datIndex.buffer).setUint16(0, 0x0a3d, true);
  ["ARRAKIS.HSQ", "PA\\PA190I.VOC", "CONDIT.HSQ"].forEach((n, i) => {
    for (let k = 0; k < n.length; k++) datIndex[2 + i * 25 + k] = n.charCodeAt(k);
  });
  const datBody = enc.encode("payload ".repeat(64));
  const datBlob = new Blob([datIndex, datBody] as BlobPart[]);
  const hid = await hideDatEntries(datBlob, ["arrakis.hsq", "PA/PA190I.VOC", "NOTTHERE.HSQ"]);
  const hb = new Uint8Array(await hid.blob.arrayBuffer());
  const nameAt = (i: number) => String.fromCharCode(...hb.slice(2 + i * 25, 2 + i * 25 + 16)).replace(/\0.*$/, "");
  ok(
    "hiding DUNE.DAT entries renames only those index names",
    hid.hidden.length === 2 && nameAt(0) === "~RRAKIS.HSQ" && nameAt(1) === "PA\\~A190I.VOC" && nameAt(2) === "CONDIT.HSQ",
    [0, 1, 2].map(nameAt).join(","),
  );
  ok(
    "the archive data is passed through, same size",
    hb.length === datBlob.size && new TextDecoder().decode(hb.slice(0x10000)) === "payload ".repeat(64),
  );
  ok("nothing to hide returns the archive as is", (await hideDatEntries(datBlob, ["NOTTHERE.HSQ"])).blob === datBlob);

  // Profiles: changed files layered over the player's own ones.
  const pf = (path: string, text: string) => ({ path, blob: blob(text), updated: 1 });
  let prof = newProfile("My changes", [pf("PHRASE11.HSQ", "p1")], 1);
  prof = upsertFiles(prof, [pf("command1.hsq", "c1"), pf("PHRASE11.HSQ", "p2")], 2);
  const over = profileOverrides(prof);
  ok(
    "a profile replaces files by name, case-insensitively",
    prof.files.length === 2 && over.size === 2 && (await over.get("PHRASE11.HSQ")!.blob.text()) === "p2" && over.has("COMMAND1.HSQ"),
    prof.files.map((f) => f.path).join(","),
  );
  ok("reverting a file drops it from the profile", revertFile(prof, "COMMAND1.HSQ").files.length === 1 && prof.files.length === 2);
  const hdProf = upsertFiles(upsertFiles(prof, [pf("HD/ROOM/PALACE/0X61.WEBP", "old"), pf("HD/ROOM/PALACE/0X62.PNG", "other")], 3), [pf("HD/ROOM/PALACE/0X61.PNG", "new")], 4);
  ok(
    "a room's new HD picture replaces its old one in another format",
    hdProf.files.map((f) => f.path).join(",") === "COMMAND1.HSQ,HD/ROOM/PALACE/0X61.PNG,HD/ROOM/PALACE/0X62.PNG,PHRASE11.HSQ" ||
      (hdProf.files.length === 4 && !hdProf.files.some((f) => f.path.endsWith("0X61.WEBP"))),
    hdProf.files.map((f) => f.path).join(","),
  );
  ok("“Original game” has no overrides", profileOverrides(null).size === 0);
  ok(
    "profile names don't repeat",
    uniqueName(["My changes", "my changes 2"], "My changes") === "My changes 3" && uniqueName([], "  ") === "My profile",
  );

  // Zip writer + reader round trip, and profile share/import.
  const zw = writeZip([
    { path: "A.TXT", data: enc.encode("hello") },
    { path: "PA/PA190I.VOC", data: new Uint8Array([1, 2, 3]) },
  ]);
  const zr = await readZip(zw);
  ok("zip writer output reads back", zr.length === 2 && (await zr[0].blob.text()) === "hello" && zr[1].path === "PA/PA190I.VOC" && zr[1].blob.size === 3);
  const shareProf = upsertFiles(prof, [{ path: "PA/PA190I.VOC", blob: blob("voice"), from: "audio", updated: 3 }], 3);
  const shared = await exportProfileZip(shareProf);
  const imported = await importProfileZip(shared, "fallback", 9);
  ok(
    "a shared profile imports with its name, files and sources",
    imported.hasManifest && imported.name === "My changes" && imported.files.length === 3 &&
      imported.files.some((f) => f.path === "PA/PA190I.VOC" && f.from === "audio") &&
      (await imported.files.find((f) => f.path === "COMMAND1.HSQ")!.blob.text()) === "c1",
    imported.files.map((f) => f.path).join(","),
  );
  const plainZip = await importProfileZip(
    writeZip([
      { path: "MyMod/phrase12.hsq", data: enc.encode("x") },
      { path: "MyMod/readme.txt", data: enc.encode("hi") },
    ]),
    "MyMod",
  );
  ok(
    "a plain zip of game files imports too (folder and other files ignored)",
    !plainZip.hasManifest && plainZip.name === "MyMod" && plainZip.files.length === 1 && plainZip.files[0].path === "PHRASE12.HSQ" &&
      plainZip.skipped.length === 1,
  );
  const hdZip = await importProfileZip(
    await exportProfileZip(upsertFiles(prof, [{ path: "HD/ROOM/PALACE/0X61.PNG", blob: blob("png"), from: "rooms", updated: 4 }], 4)),
    "x",
  );
  const hdPlain = await importProfileZip(writeZip([{ path: "Pack/hd/room/palace/0x61.png", data: enc.encode("p") }]), "Pack");
  ok(
    "HD pictures keep their HD/ROOM/<SAL>/ folder in shared profiles",
    hdZip.files.some((f) => f.path === "HD/ROOM/PALACE/0X61.PNG" && f.from === "rooms") && hdPlain.files.length === 1 && hdPlain.files[0].path === "HD/ROOM/PALACE/0X61.PNG",
    [...hdZip.files, ...hdPlain.files].map((f) => f.path).join(","),
  );
  const hdOthers = await importProfileEntries(
    ["remastered/HD/ROOM/PALACE/0X26.JSON", "remastered/HD/CHAR/0X05.PNG", "remastered/HD/CHAR/0X13.PNG", "remastered/HD/NOTES.JSON", "remastered/hd/event/spicecache.png", "remastered/HD/EVENT/NOTES.TXT"].map((path) => ({ path, blob: blob("x") })),
    "remastered",
  );
  ok(
    "packs keep their character spots, character pictures and meeting pictures (not other HD files)",
    hdOthers.files.map((f) => f.path).join(",") === "HD/CHAR/0X05.PNG,HD/EVENT/SPICECACHE.PNG,HD/ROOM/PALACE/0X26.JSON" && hdOthers.skipped.length === 3,
    hdOthers.files.map((f) => f.path).join(",") + " | skipped " + hdOthers.skipped.join(","),
  );
  ok("the manifest name is reserved", MANIFEST === "REDUNE-PROFILE.JSON" && PACK_MANIFEST === MANIFEST);
  const worldZip = await importProfileZip(
    await exportProfileZip(
      upsertFiles(
        prof,
        [PLACES_PATH, DESERT_PATH, EVENTS_PATH].map((path) => ({ path, blob: blob("{}"), from: "play", updated: 5 })),
        5,
      ),
    ),
    "x",
  );
  const worldPack = await importProfileEntries(
    ["mypack/WORLD/events.json", "mypack/world/places.json", "mypack/WORLD/NOTES.JSON", "mypack/events.json"].map((path) => ({ path, blob: blob("{}") })),
    "mypack",
  );
  ok(
    "the rebuilt game's WORLD/ files (places, desert, meetings) keep their folder in shared profiles and packs, other names don't",
    [PLACES_PATH, DESERT_PATH, EVENTS_PATH].every((p) => WORLD_FILES.includes(p) && worldZip.files.some((f) => f.path === p && f.from === "play")) &&
      worldPack.files.map((f) => f.path).join(",") === "WORLD/EVENTS.JSON,WORLD/PLACES.JSON" && worldPack.skipped.length === 2,
    worldPack.files.map((f) => f.path).join(",") + " | skipped " + worldPack.skipped.join(","),
  );

  // Saving a profile into the repo's packs/<folder>/ (dev server, vite.config.ts).
  const b64 = (t: string) => Buffer.from(t).toString("base64");
  ok(
    "pack paths: plain relative paths only (view pictures' @ allowed)",
    packPathOk("HD/VIEW/DP1@09.PNG") && packPathOk("PHRASE12.HSQ") && packPathOk("PA/PA190I.VOC") &&
      !packPathOk("../x.png") && !packPathOk("HD/../../x") && !packPathOk("/etc/passwd") && !packPathOk("a\\b") &&
      !packPathOk("REDUNE-PROFILE.JSON") && !packPathOk("a/b/c/d/e/f.png") && !packPathOk(""),
  );
  const oldMan = JSON.stringify({ name: "Remastered", files: [{ path: "HD/ROOM/PALACE/0X61.WEBP", note: "the throne room" }, { path: "HD/ROOM/PALACE/0X62.PNG" }] });
  const plan = planPackSave(
    {
      pack: "remastered",
      name: "Remastered 2",
      files: [
        { path: "HD/ROOM/PALACE/0X61.WEBP", from: "rooms", updated: 5, data: b64("hall") },
        { path: "HD/VIEW/DP1@09.PNG", from: "rooms", updated: 6, data: b64("view") },
      ],
    },
    oldMan,
    ["REDUNE-PROFILE.JSON", "HD/ROOM/PALACE/0X61.WEBP", "HD/ROOM/PALACE/0X62.PNG", "HD/VIEW/DP1@09.WEBP", "README.md"],
  );
  const man = "error" in plan ? null : JSON.parse(plan.manifest);
  ok(
    "saving into a pack replaces what an earlier save put there and leaves other files alone",
    !("error" in plan) && plan.write.length === 2 &&
      plan.remove.join(",") === "HD/ROOM/PALACE/0X62.PNG,HD/VIEW/DP1@09.WEBP" && plan.untouched.join(",") === "README.md",
    "error" in plan ? plan.error : `remove ${plan.remove} · untouched ${plan.untouched}`,
  );
  ok(
    "the pack's manifest keeps the name (without the “ 2” of a second load) and old notes",
    !!man && man.name === "Remastered" && man.files.length === 2 && man.files[0].note === "the throne room" && man.files[0].from === "rooms" &&
      man.files[1].path === "HD/VIEW/DP1@09.PNG" && !man.files[1].note && man.files[1].updated === new Date(6).toISOString(),
  );
  ok(
    "bad saves are refused",
    "error" in planPackSave({ pack: "../x", name: "x", files: [{ path: "A.HSQ", data: "" }] }, null, []) &&
      "error" in planPackSave({ pack: "x", name: "x", files: [] }, null, []) &&
      "error" in planPackSave({ pack: "x", name: "x", files: [{ path: "../A.HSQ", data: "" }] }, null, []) &&
      "error" in planPackSave({ pack: "x", name: "x", files: [{ path: "A.HSQ", data: "" }, { path: "a.hsq", data: "" }] }, null, []),
  );
  if (!("error" in plan)) {
    const back = await importProfileEntries(
      [
        { path: `remastered/${PACK_MANIFEST}`, blob: new Blob([plan.manifest]) },
        ...plan.write.map((w) => ({ path: `remastered/${w.path}`, blob: new Blob([Buffer.from(w.data, "base64")]) })),
      ],
      "remastered",
    );
    ok(
      "a saved pack loads back as the same profile",
      back.name === "Remastered" && back.files.map((f) => f.path).join(",") === "HD/ROOM/PALACE/0X61.WEBP,HD/VIEW/DP1@09.PNG" &&
        back.files.every((f) => f.from === "rooms") && (await back.files[1].blob.text()) === "view",
      back.files.map((f) => f.path).join(","),
    );
  }
  ok(
    "the folder suggested for a profile is the pack it came from, else made from its name",
    defaultPackFolder("Remastered 2", [{ name: "remastered", title: "Remastered" }]) === "remastered" &&
      defaultPackFolder("My changes", []) === "my-changes" && defaultPackFolder("Arrakis: night & day!", []) === "arrakis-night--day" &&
      defaultPackFolder("Season 2", []) === "season-2",
  );
  const fresh = planPackSave({ pack: "season-2", name: "Season 2", files: [{ path: "A.HSQ", data: "" }] }, null, []);
  ok("a profile's own number stays in a new pack's name", !("error" in fresh) && JSON.parse(fresh.manifest).name === "Season 2");
}
console.log("\nRoom rendering (draw_SAL sprite placement):");
{
  // A 3×2 4-bit sprite with palette offset 0x40: nibble 0 must stay transparent.
  const sp = { width: 3, height: 2, paletteOffset: 0x40, compressed: false, pixels: new Uint8Array([0x41, 0x40, 0x42, 0x43, 0x44, 0x40]) };
  const got = new Map<string, number>();
  const put = (x: number, y: number, v: number) => got.set(`${x},${y}`, v);
  blitSprite(sp, 10, 5, 0, 0, put);
  ok("nibble 0 of a 4-bit sprite is transparent", got.size === 4 && !got.has("11,5") && got.get("10,5") === 0x41);
  got.clear();
  blitSprite(sp, 10, 5, 0x10, 0, put);
  ok("flag 0x10 mirrors left-right", got.get("10,5") === 0x42 && got.get("12,5") === 0x41 && got.get("12,6") === 0x43);
  got.clear();
  blitSprite(sp, 0, 0, 0, 0x80, put);
  ok("a placement palette byte replaces the sprite's offset", got.get("0,0") === 0x81 && got.get("2,0") === 0x82);
  const big = { width: 40, height: 20, paletteOffset: 0, compressed: false, pixels: new Uint8Array(800).fill(1) };
  got.clear();
  blitSprite(big, 0, 0, 6, 0, put); // ÷2
  ok("scale level 6 halves the sprite (table @DS:0x2774)", got.size === 20 * 10 && got.has("19,9") && !got.has("20,0"));

  // The polygon dither (DN386 span loop @0x38FD, seeded by SAL_polygon @0x3C91).
  const square = (polyType: number) => ({ polyType, polySubtype: 0x90, xOffset: 0, yOffset: 0, initX: 0, initY: 0, verticesPass1: [[20, 0], [20, 20]] as [number, number][], verticesPass2: [[0, 0], [0, 20]] as [number, number][] });
  const seen = (polyType: number) => {
    const s = new Set<number>();
    fillPolygon(square(polyType), (_x, _y, c) => s.add(c));
    return [...s].sort((a, b) => a - b);
  };
  ok("flat polygon (polyType & 0x3E = 0) fills with colour − 1 only", JSON.stringify(seen(0x80)) === JSON.stringify([0x8f]), seen(0x80).map((c) => c.toString(16)).join(","));
  const dith = seen(0x82);
  ok("dithered polygon stipples over colour − 1 … + 2", dith.length >= 2 && dith.every((c) => c >= 0x8f && c <= 0x92), dith.map((c) => c.toString(16)).join(","));

  if (HAS_GD) {
    // The first scene: the throne room = PALACE.SAL section 0 with the POR furniture sheet.
    const sal = loadSal(new Uint8Array(readFileSync(join(GD, "PALACE.SAL"))));
    const por = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "POR.HSQ"))));
    const sprites = Array.from({ length: por.count }, (_, i) => {
      try {
        return decodeSprite(por.data, i);
      } catch {
        return null;
      }
    });
    const r = renderRoomIndexed(sal.sections[0], sprites);
    const filled = r.drawn.slice(0, 320 * 152).reduce((n, v) => n + v, 0) / (320 * 152);
    ok("the throne room (PALACE.SAL section 0 + POR.HSQ) fills the room area", filled > 0.99, `${(100 * filled).toFixed(1)}% drawn`);
    // In-game 320×200 frame: the flat upper-wall polygons (subtypes 0x82, 0x83)
    // show as indices 0x81 / 0x82 (LFSR seeded 0 → every pixel gets −1).
    const wall = [new Set<number>(), new Set<number>()];
    r.owner.forEach((o, i) => o === 0 || o === 1 ? wall[o].add(r.index[i]) : 0);
    ok("flat wall polygons draw their colour − 1, as in the game frame", [...wall[0]].join() === "129" && [...wall[1]].join() === "130", `${[...wall[0]].map((c) => c.toString(16))} / ${[...wall[1]].map((c) => c.toString(16))}`);
    // Each sprite placed twice, plainly and with flag 0x10, mirrors around one centre line.
    const placed = sal.sections[0].commands.filter((c) => c.type === "sprite" && c.spriteIndex > 0) as {
      spriteIndex: number; x: number; y: number; flags: number;
    }[];
    const centres: number[] = [];
    for (const p of placed)
      for (const q of placed)
        if (p.spriteIndex === q.spriteIndex && p.y === q.y && !(p.flags & 0x10) && q.flags & 0x10)
          centres.push((p.x + q.x + (sprites[p.spriteIndex]?.width || 0)) / 2);
    ok(
      "mirrored placements share one centre line (flag 0x10 = mirror)",
      centres.length >= 8 && Math.max(...centres) - Math.min(...centres) <= 1,
      `${centres.length} pairs, centre x ${Math.min(...centres)}–${Math.max(...centres)}`,
    );
  } else skip("throne room render", "needs gamedata");
}

console.log("\nColour editing (sprite-sheet palettes, 6-bit VGA):");
{
  let rt = true;
  for (let v = 0; v < 64; v++) if (to6bit(from6bit(v)) !== v) rt = false;
  ok("6-bit levels survive expand → snap (all 64)", rt);
  ok("snapToVga keeps colours the card can show", JSON.stringify(snapToVga([52, 8, 4])) === "[52,8,4]" && JSON.stringify(snapToVga([255, 0, 128])) === JSON.stringify([255, 0, from6bit(to6bit(128))]));
  const near = (a: RGB, b: RGB) => a.every((v, i) => Math.abs(v - b[i]) <= 1);
  ok("adjustColor with no shift keeps the colour", near(adjustColor([182, 40, 9], 0, 1, 1), [182, 40, 9]) && near(adjustColor([12, 200, 99], 360, 1, 1), [12, 200, 99]));
  const rot = adjustColor([255, 0, 0], 120, 1, 1);
  ok("adjustColor hue +120° turns red green", near(rot, [0, 255, 0]), rot.join(","));
  ok("adjustColor lightness 0 → black, 2 → white", JSON.stringify(adjustColor([90, 60, 30], 0, 1, 0)) === "[0,0,0]" && JSON.stringify(adjustColor([90, 60, 30], 0, 1, 2)) === "[255,255,255]");
  const sp = { paletteOffset: 0x40, pixels: new Uint8Array([0x40, 0x41, 0x4f, 0x41]) };
  ok("spriteColorIndices skips see-through nibble 0", JSON.stringify([...spriteColorIndices(sp)].sort()) === JSON.stringify([0x41, 0x4f]));
  ok("spriteColorIndices follows a placement's palette byte", JSON.stringify([...spriteColorIndices(sp, 0x9e)].sort((a, b) => a - b)) === JSON.stringify([0x9f, 0xad]));
  // A tiny hand-made palette: [start 0x10, count 2, rgb, rgb] + 0xFFFF.
  const pb = new Uint8Array([0x10, 2, 1, 2, 3, 4, 5, 6, 0xff, 0xff]);
  const pb2 = setPaletteColors(pb, new Map<number, RGB>([[0x11, [255, 0, 0]], [0x30, [9, 9, 9]]]));
  ok("setPaletteColors patches only the edited entry, same length", pb2.length === pb.length && JSON.stringify([...pb2]) === JSON.stringify([0x10, 2, 1, 2, 3, 63, 0, 0, 0xff, 0xff]));

  if (HAS_GD) {
    const raw = new Uint8Array(readFileSync(join(GD, "POR.HSQ")));
    const por = loadSpriteFile(raw);
    ok("no colour edits = the palette bytes unchanged", JSON.stringify([...setPaletteColors(por.paletteBytes, new Map())]) === JSON.stringify([...por.paletteBytes]));
    // Recolour the green banners (sprite #2, placed with palette byte 0x9e) blue.
    const banner = decodeSprite(por.data, 2);
    const used = [...spriteColorIndices(banner, 0x9e)].filter((i) => por.palette.has(i));
    const edits = new Map<number, RGB>(used.map((i) => [i, adjustColor(por.palette.get(i)!, 120, 1, 1)]));
    const re = recolorSpriteData(por.data, por.palEnd, edits);
    const back = loadSpriteFile(hsqCompress(re));
    let same = back.count === por.count && back.palEnd === por.palEnd && re.length === por.data.length;
    for (let i = 0; i < por.count && same; i++) {
      try {
        const a = decodeSprite(por.data, i);
        const b = decodeSprite(back.data, i);
        if (a.width !== b.width || a.height !== b.height || a.pixels.some((v, k) => v !== b.pixels[k])) same = false;
      } catch {
        /* undecodable in both */
      }
    }
    ok("recoloured POR.HSQ keeps every sprite and offset", same, `${por.count} sprites`);
    const want = applyPaletteEdits(por.palette, edits);
    const colOk = [...por.palette.keys()].every((k) => JSON.stringify(back.palette.get(k)) === JSON.stringify(want.get(k)));
    const changed = [...back.palette.keys()].filter((k) => JSON.stringify(back.palette.get(k)) !== JSON.stringify(por.palette.get(k))).length;
    ok("recoloured POR.HSQ decodes to the edited colours, the rest unchanged", colOk && changed > 0 && changed <= used.length, `${changed} of ${por.palette.size} colours changed`);
    const diff = [...re].filter((v, i) => v !== por.data[i]).length;
    ok("recolouring only touches palette bytes", [...re.subarray(por.palEnd)].every((v, i) => v === por.data[por.palEnd + i]) && diff <= used.length * 3, `${diff} bytes differ`);

    // Click-to-pick: every drawn pixel knows which command drew it.
    const sal = loadSal(new Uint8Array(readFileSync(join(GD, "PALACE.SAL"))));
    const sprites = Array.from({ length: por.count }, (_, i) => {
      try {
        return decodeSprite(por.data, i);
      } catch {
        return null;
      }
    });
    const sec = sal.sections[0];
    const r = renderRoomIndexed(sec, sprites);
    let consistent = true;
    const seen = new Set<number>();
    for (let i = 0; i < r.owner.length; i++) {
      if ((r.drawn[i] === 1) !== (r.owner[i] !== OWNER_NONE) || r.owner[i] === OWNER_BACKDROP) consistent = false;
      if (r.owner[i] >= 0) {
        const c = sec.commands[r.owner[i]];
        if (c.type === "sprite") seen.add(c.spriteIndex);
      }
    }
    ok("pick map: drawn pixels have an owner, empty ones none", consistent);
    ok("pick map: throne room pixels point at the bull's head (#22), banners (#2), pillars (#1)", seen.has(22) && seen.has(2) && seen.has(1), `${seen.size} sprites visible`);
  } else skip("colour editing on POR.HSQ", "needs gamedata");
}

console.log("\nRoom graph (exit table DS:0x1225, layouts DS:0x13C4):");
{
  ok("exit bytes decode", decodeExit(0).kind === "none" && decodeExit(0xfe).kind === "outside" && JSON.stringify(decodeExit(0x8b)) === JSON.stringify({ kind: "room", room: 11, locked: true }));
  ok("section byte → SAL section + sheet (draw_SAL)", JSON.stringify(roomView(0x61)) === JSON.stringify({ salSection: 0, sheet: "POR.HSQ" }) && roomView(0x01).sheet === null && roomView(0xcf).sheet === "SERRE.HSQ");
  const types = LAYOUTS.flatMap((l) => l.types).sort((a, b) => a - b);
  ok("49 location types 0x00–0x30, 24 distinct layouts", types.length === 49 && types[48] === 0x30 && LAYOUTS.length === 24);
  let asym = 0;
  let bad = 0;
  const salSections: Record<string, number> = { "SIET.SAL": 14, "PALACE.SAL": 15, "VILG.SAL": 11, "HARK.SAL": 8 };
  for (const l of LAYOUTS)
    for (const r of l.rooms) {
      for (const b of roomLooks(r)) {
        const v = roomView(b);
        if (v.salSection >= salSections[l.salFile] || (v.sheet && !DAT_RESOURCES.includes(v.sheet))) bad++;
      }
      for (const d of DIRS) {
        const e = r.exits[d];
        if (e.kind !== "room") continue;
        const back = l.rooms[e.room - 1]?.exits[OPPOSITE[d]];
        if (!back || back.kind !== "room" || back.room !== r.room) asym++;
      }
    }
  ok("every door leads back the opposite way", asym === 0, `${asym} one-way exits`);
  ok("every room's section exists in its SAL file and its sheet in DUNE.DAT", bad === 0, `${bad} bad`);
  const palace = layoutsFor("PALACE.SAL")[0];
  const throne = roomForSection(palace, 0);
  ok("palace: 12 rooms, room 10 is the throne room (section 0, POR.HSQ)", palace.rooms.length === 12 && throne?.room.room === 10 && throne.room.sheet === "POR.HSQ" && roomName(palace, throne.room) === "Throne room");
  const used = new Set(palace.rooms.flatMap((r) => roomLooks(r).map((b) => roomView(b).salSection)));
  ok("palace rooms and their later looks use all 15 PALACE.SAL sections", used.size === 15);
  const locked = palace.rooms.flatMap((r) => DIRS.map((d) => r.exits[d])).filter((e) => e.kind === "room" && e.locked).length;
  // 2→12, 7→11, 7↔8 and 11→3 (the greenhouse): the intro clears these bits one by one.
  ok("palace: 5 door sides open later in the story", locked === 5, `${locked}`);
  let overlaps = 0;
  for (const l of LAYOUTS) {
    const cells = [...mapLayout(l.rooms).values()].map((p) => p.join(","));
    if (cells.length !== l.rooms.length || new Set(cells).size !== cells.length) overlaps++;
  }
  const pp = [...mapLayout(palace.rooms).values()];
  const span = (k: 0 | 1) => Math.max(...pp.map((p) => p[k])) - Math.min(...pp.map((p) => p[k])) + 1;
  ok("mini map places every room in its own cell (palace on a 4×6 grid)", overlaps === 0 && span(0) === 4 && span(1) === 6);
  ok("sky palette id = table[hour] + 4·(day & 7) (DS:0x2280)", skyPaletteId(0, 0) === 8 && skyPaletteId(4, 0) === 9 && skyPaletteId(15, 7) === 39);
  if (HAS_GD) {
    const sky = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "SKYDN.HSQ"))));
    const pal = skyPalette(sky, skyPaletteId(4, 0));
    const ds0 = decodeSprite(loadSpriteFile(new Uint8Array(readFileSync(join(GD, "DS0.HSQ")))).data, 0);
    const covered = ds0.pixels.filter((v) => v === 0 || pal?.has(v)).length;
    ok("SKYDN palette 9 fills colours 73–223 and 240–255", pal?.size === 151 + 16 && pal.has(73) && pal.has(223) && pal.has(255) && !pal.has(224));
    ok("the sietch outside view (DS0) only uses sky colours", covered === ds0.pixels.length, `${covered}/${ds0.pixels.length}`);
  } else skip("sky palette", "needs gamedata");
}
console.log("\nRooms drawn over the sky (loc_039EC: the balcony and the garden):");
{
  ok("roomSky: 0x2005 the balcony (SKYDN.HSQ), 0x1005 a sietch's garden (SKY.HSQ), nothing else", roomSky(0x20, 5) === "SKYDN.HSQ" && roomSky(0x10, 5) === "SKY.HSQ" && roomSky(0x10, 4) === null && roomSky(0x11, 5) === null && roomSky(0x20, 1) === null);
  ok("sectionSky: PALACE 0x4B and SIET 0xDE", sectionSky("PALACE.SAL", 0x4b) === "SKYDN.HSQ" && sectionSky("siet", 0xde) === "SKY.HSQ" && sectionSky("SIET", 0xdd) === null && sectionSky("PALACE", 0xde) === null);
  const over = LAYOUTS.flatMap((l) => l.rooms.filter((r) => drawnOverSky(l, r)).map((r) => `${l.salFile}#${r.room}:${r.sectionByte.toString(16)}:${skyFileOf(l, r)}`));
  const usersOfDE = LAYOUTS.flatMap((l) => (l.salFile === "SIET.SAL" ? l.rooms.filter((r) => roomLooks(r).includes(0xde)) : []));
  ok("drawn over the sky: the balcony and one garden (the only room drawing SIET 0xDE)", over.join(" ") === "SIET.SAL#5:de:SKY.HSQ PALACE.SAL#5:4b:SKYDN.HSQ" && usersOfDE.length === 1, over.join(" "));
  const gref = parseHdPath("HD/ROOM/SIET/0XDE.PNG")!;
  ok("an untagged garden picture is lit by SKY.HSQ, painted for daytime (light 9)", pictureLight(gref) === 9 && skyFileOfRef(gref) === "SKY.HSQ" && skyFileOfRef(parseHdPath("HD/ROOM/PALACE/0X4B@0B.PNG")!) === "SKYDN.HSQ");
  const need = ["SKY.HSQ", "SIET.SAL", "BOTA.HSQ", "PERS.HSQ"];
  if (need.every((n) => existsSync(join(GD, n)))) {
    const load = (n: string) => loadSpriteFile(new Uint8Array(readFileSync(join(GD, n))));
    const skyf = load("SKY.HSQ");
    const pal = skyPalette(skyf, 9, "SKY.HSQ");
    ok("SKY palette 9 fills colours 128–207 and 240–255 (291-byte entries: 255 from the next one)", pal?.size === 80 + 16 && pal.has(128) && pal.has(207) && !pal.has(208) && pal.has(240) && pal.has(255) && !pal.has(73));
    const lights = new Set(Array.from({ length: 32 }, (_, i) => JSON.stringify([...skyPalette(skyf, 8 + i, "SKY.HSQ")!])));
    ok("SKY.HSQ has its own light for most hours and days (30 different of 32)", lights.size === 30, `${lights.size}`);
    const tiles = skyTiles(skyf);
    ok("draw_sky: 320×78 from SKY.HSQ's sprites 0–3 tiled every 40 px, colours 0x80–0xAF", tiles?.width === 320 && tiles.height === SKY_H && tiles.pixels.every((v) => v >= 0x80 && v <= 0xaf) && tiles.pixels[0] === tiles.pixels[40] && tiles.pixels[21 * 320 + 3] === tiles.pixels[21 * 320 + 283]);
    const siet = loadSal(new Uint8Array(readFileSync(join(GD, "SIET.SAL"))));
    const bota = load("BOTA.HSQ");
    const sprites = Array.from({ length: bota.count }, (_, i) => {
      try {
        const sp = decodeSprite(bota.data, i);
        return sp.width && sp.height ? sp : null;
      } catch {
        return null;
      }
    });
    const sec = siet.sections[roomView(0xde).salSection];
    const bare = renderRoomIndexed(sec, sprites);
    const full = renderRoomIndexed(sec, sprites, undefined, tiles);
    const holes = (r: typeof bare) => r.drawn.subarray(0, ROOM_W * ROOM_H).reduce((n, d) => n + (d ? 0 : 1), 0);
    let holesLow = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) if (!bare.drawn[i] && i >= 73 * ROOM_W) holesLow++;
    ok("the garden leaves its top rows undrawn (the sky); draw_sky fills all of them", holes(bare) > 13000 && holesLow === 0 && holes(full) === 0, `${holes(bare)} → ${holes(full)}`);
    const base = new Map<number, RGB>([[0, [0, 0, 0]], ...load("PERS.HSQ").palette]);
    const gpal = skyLitPalette(skyf, 9, base, bota.palette, "SKY.HSQ");
    let undefinedColours = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) if (!gpal.has(full.index[i])) undefinedColours++;
    ok("every colour the garden shows is in SKY.HSQ or BOTA.HSQ", undefinedColours === 0, `${undefinedColours}`);
    // The Play tab draws it the same way, from a save.
    const sample = join(ROOT, "SampleSave.SAV");
    if (existsSync(sample)) {
      const mem = new GameMemory(new DuneSave(read(sample)).data);
      const g = locations(mem).find((l) => l.kind === 0x10);
      const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
      const sc = g ? await renderScene(emptyRoomAt(mem, g.n, 5)!, files) : null;
      let same = 0;
      if (sc) for (let i = 0; i < ROOM_W * ROOM_H; i++) if (sc.roomDrawn[i] && sc.room[i] === full.index[i]) same++;
      const t = sc ? hdTargetOf(sc) : null;
      ok("Play tab: a sietch's garden is drawn over the sky, lit by SKY.HSQ, and its HD picture is sky-lit", !!sc && sc.skyLit && sc.sectionByte === 0xde && same === ROOM_W * ROOM_H && !!sc.paletteAt && t?.id === "room/SIET/0xDE" && t.skyLit, sc ? `${same} px, missing ${sc.missing.join(",")}` : "no garden");
    }
  } else skip("the garden over the sky", "needs gamedata");
}
// ---------------------------------------------------------------------------
console.log("\nHD room pictures (Game tab overlay):");
{
  ok("HD path ⇄ room ID", hdRoomPath("PALACE.SAL", 0x61) === "HD/ROOM/PALACE/0X61.PNG" && hdRoomId("palace", 0x61) === "room/PALACE/0x61");
  const ref = parseHdRoomPath("hd/room/palace/0x61.webp");
  ok("parse an HD path (any case, PNG/JPG/WebP only)", ref?.sal === "PALACE" && ref.sectionByte === 0x61 && parseHdRoomPath("HD/ROOM/PALACE/0X61.TXT") === null && parseHdRoomPath("POR.HSQ") === null);
  ok("HD files are told apart from game files", isHdPath("HD/ROOM/PALACE/0X61.PNG") && !isHdPath("POR.HSQ") && !isHdPath("PA/PA190I.VOC"));
  if (HAS_GD) {
    const sal = loadSal(new Uint8Array(readFileSync(join(GD, "PALACE.SAL"))));
    const por = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "POR.HSQ"))));
    const sprites = Array.from({ length: por.count }, (_, i) => {
      try {
        const sp = decodeSprite(por.data, i);
        return sp.width && sp.height ? sp : null;
      } catch {
        return null;
      }
    });
    // 8-bit pictures: palette byte 0xFE is opaque, 0xFF skips colour 0 (DN386 @0x0E2D).
    const balc = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "BALCON.HSQ"))));
    const balcSprites = [0, 1, 2].map((i) => decodeSprite(balc.data, i));
    const balcony = renderRoomIndexed(sal.sections[10], balcSprites);
    let undrawn = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) if (!balcony.drawn[i]) undrawn++;
    const railZeros = balcSprites[1].pixels.filter((v) => v === 0).length;
    const railOnly = renderRoomIndexed({ ...sal.sections[10], commands: sal.sections[10].commands.filter((c) => c.type !== "sprite" || c.spriteIndex === 1) }, balcSprites);
    let railDrawn = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) if (railOnly.drawn[i]) railDrawn++;
    ok(
      "8-bit pictures: the balcony's 0xFE picture is opaque (colour 0 drawn), its 0xFF railing skips colour 0",
      balcSprites[2].paletteOffset === 0xfe && balcSprites[1].paletteOffset === 0xff && undrawn === 0 && railDrawn === 212 * 50 - railZeros,
      `${undrawn} undrawn, railing ${railDrawn}/${212 * 50 - railZeros}`,
    );
    const throne = buildPlate("room/PALACE/0x61", sal.sections[0], sprites, por.palette);
    const other = buildPlate("room/PALACE/0x62", sal.sections[1], sprites, por.palette);
    // A frame as DOSBox sends it: each 6-bit DAC level v expanded to v<<2 | v>>4.
    const frameOf = (gain: number) => {
      const f = new Uint8Array(ROOM_W * SCREEN_H * 4);
      for (let i = 0; i < ROOM_W * SCREEN_H; i++) {
        const p = i < ROOM_W * ROOM_H && throne.valid[i] ? i * 3 : -1;
        for (let c = 0; c < 3; c++) {
          const v = p < 0 ? 20 : Math.round(throne.rgb6[p + c] * gain);
          f[i * 4 + c] = (v << 2) | (v >> 4);
        }
        f[i * 4 + 3] = 255;
      }
      return f;
    };
    const paint = (f: Uint8Array, x0: number, y0: number, w: number, h: number, rgb: number[]) => {
      for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f.set(rgb, (y * ROOM_W + x) * 4);
    };
    const frame = frameOf(1);
    paint(frame, 186, 53, 25, 67, [252, 0, 252]); // a character where Leto stands
    paint(frame, 316, 0, 4, 13, [0, 0, 0]); // the cursor at the top-right edge
    const found = findRoom(frame, 4, ROOM_W, SCREEN_H, [other, throne], null);
    ok("the throne room is recognised with a character and the cursor on it", found?.plate === throne && found.match.gain === 1 && found.match.score > 0.95, `${found?.plate.id} ${found?.match.score.toFixed(3)}`);
    ok("another room's empty picture doesn't match it", matchFrame(frame, 4, ROOM_W, SCREEN_H, other).score < 0.5);
    const mask = buildMask(frame, 4, throne, found!.match);
    const at = (x: number, y: number) => mask[y * ROOM_W + x];
    let bgShown = 0;
    let bgTotal = 0;
    for (let y = 0; y < ROOM_H; y++)
      for (let x = 0; x < ROOM_W; x++) {
        const near = (x >= 186 && x <= 210 && y >= 53 && y <= 119) || (x >= 316 && y <= 12);
        if (near || !throne.valid[y * ROOM_W + x]) continue;
        bgTotal++;
        if (at(x, y) === 0) bgShown++;
      }
    ok("mask: the character, the cursor and the panel stay the game's, the room shows the picture", at(198, 80) === 255 && at(318, 5) === 255 && at(160, 170) === 255 && bgShown === bgTotal, `${bgShown}/${bgTotal}`);
    ok("mask: the character's outline is exact (no ring of old room colour)", at(186, 80) === 255 && at(185, 80) === 0 && at(210, 80) === 255 && at(211, 80) === 0);
    // A character pixel that happens to match the room behind it stays the game's.
    const holed = frame.slice();
    const hole = (120 * 0 + 80) * ROOM_W + 198;
    holed.set([(throne.rgb6[hole * 3] << 2) | (throne.rgb6[hole * 3] >> 4), (throne.rgb6[hole * 3 + 1] << 2) | (throne.rgb6[hole * 3 + 1] >> 4), (throne.rgb6[hole * 3 + 2] << 2) | (throne.rgb6[hole * 3 + 2] >> 4)], hole * 4);
    const hm = buildMask(holed, 4, throne, { score: 1, gain: 1, mode: "exact" });
    ok("mask: a pixel inside a character that matches the room stays the game's", hm[hole] === 255 && hm[80 * ROOM_W + 185] === 0);
    const faded = frameOf(0.5);
    const ff = findRoom(faded, 4, ROOM_W, SCREEN_H, [throne], null);
    const fm = ff ? buildMask(faded, 4, throne, ff.match) : null;
    let fadedShown = 0;
    if (fm) for (let i = 0; i < ROOM_W * ROOM_H; i++) if (throne.valid[i] && fm[i] === 0) fadedShown++;
    ok("a room fading in is recognised with its brightness", !!ff && Math.abs(ff.match.gain - 0.5) < 0.03 && fadedShown > 0.9 * bgTotal, `gain ${ff?.match.gain.toFixed(3)}, ${fadedShown}`);
    ok("a black screen matches nothing", findRoom(new Uint8Array(ROOM_W * SCREEN_H * 4), 4, ROOM_W, SCREEN_H, [throne], null) === null);
    // The game's own palette fade (DN386 @0x09D1): each DAC component steps
    // towards the room's palette, cur += trunc((target − cur) / stepsLeft).
    const pal6 = (m: Map<number, RGB>) => {
      const p = new Int32Array(768);
      m.forEach((c, i) => {
        for (let k = 0; k < 3; k++) p[i * 3 + k] = Math.round((c[k] * 63) / 255);
      });
      return p;
    };
    const target = pal6(por.palette);
    const idxImg = renderRoomIndexed(sal.sections[0], sprites).index;
    const frameOfPal = (p: Int32Array, img = idxImg) => {
      const f = new Uint8Array(ROOM_W * SCREEN_H * 4);
      for (let i = 0; i < ROOM_W * SCREEN_H; i++) {
        const ix = i < ROOM_W * ROOM_H ? img[i] : 0x40;
        for (let k = 0; k < 3; k++) f[i * 4 + k] = (p[ix * 3 + k] << 2) | (p[ix * 3 + k] >> 4);
        f[i * 4 + 3] = 255;
      }
      paint(f, 186, 53, 25, 67, [200, 30, 30]);
      return f;
    };
    const fadeTo = (from: Int32Array, steps: number) => {
      const cur = Int32Array.from(from);
      const out: Int32Array[] = [];
      for (let k = steps; k >= 1; k--) {
        for (let j = 0; j < 768; j++) cur[j] += Math.trunc((target[j] - cur[j]) / k);
        out.push(Int32Array.from(cur));
      }
      return out;
    };
    const fromBlack = fadeTo(new Int32Array(768), 16).map((p) => matchFrame(frameOfPal(p), 4, ROOM_W, SCREEN_H, throne));
    const first = fromBlack.findIndex((m) => m.score >= ENTER);
    ok(
      "recognised during the game's fade in from black (once the room is ~15% bright)",
      first >= 0 && first <= 4 && fromBlack.slice(first).every((m) => m.score >= ENTER) && fromBlack[first].gain < 0.3,
      fromBlack.map((m) => m.score.toFixed(2)).join(" "),
    );
    const corrPal = pal6(loadSpriteFile(new Uint8Array(readFileSync(join(GD, "CORR.HSQ")))).palette);
    const fromCorr = fadeTo(corrPal, 16).map((p) => matchFrame(frameOfPal(p), 4, ROOM_W, SCREEN_H, throne));
    ok("recognised from the first step of a fade from another room's colours", fromCorr.every((m) => m.score >= ENTER));
    const midFade = frameOfPal(fadeTo(corrPal, 16)[3]);
    const mm = buildMask(midFade, 4, throne, matchFrame(midFade, 4, ROOM_W, SCREEN_H, throne));
    let mmShown = 0;
    let mmWant = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) {
      const x = i % ROOM_W;
      const y = (i / ROOM_W) | 0;
      if (!throne.valid[i] || (x >= 186 && x <= 210 && y >= 53 && y <= 119)) continue;
      mmWant++;
      if (!mm[i]) mmShown++;
    }
    ok("mid-fade the mask still keeps the character and shows the picture elsewhere", mm[80 * ROOM_W + 198] === 255 && mmShown === mmWant, `${mmShown}/${mmWant}`);
    // The game's room change (effect 0x10/0x34 → DN386 @0x2CB1): dissolve the
    // old picture to colour 0, then the new one in, one pixel of every 4×4
    // square per pass in the order at @0x2EC8.
    const ORDER = [321, 960, 643, 2, 320, 962, 0, 641, 3, 961, 322, 963, 642, 1, 323, 640];
    const pass = new Uint8Array(ROOM_W * SCREEN_H);
    for (let i = 0; i < pass.length; i++) pass[i] = ORDER.indexOf((((i / ROOM_W) | 0) & 3) * 320 + ((i % ROOM_W) & 3));
    const dissolve = (from: Uint8Array, to: Uint8Array) =>
      Array.from({ length: 16 }, (_, k) => {
        const f = from.slice();
        for (let i = 0; i < pass.length; i++) if (pass[i] <= k) f.set(to.subarray(i * 4, i * 4 + 4), i * 4);
        return f;
      });
    const wipe = (from: Uint8Array, to: Uint8Array) =>
      Array.from({ length: Math.ceil(SCREEN_H / 6) }, (_, k) => {
        const f = from.slice();
        f.set(to.subarray(0, Math.min((k + 1) * 6, SCREEN_H) * ROOM_W * 4));
        return f;
      });
    const blackFrame = new Uint8Array(ROOM_W * SCREEN_H * 4);
    // Frames through findRoom with `last` and the previous frame carried over, as in the Game tab.
    const play = (frames: Uint8Array[], plates: Plate[], start: Plate | null = null) => {
      let last = start;
      let prev: Uint8Array | null = null;
      return frames.map((f) => {
        const r = findRoom(f, 4, ROOM_W, SCREEN_H, plates, last, { prev });
        last = r?.plate ?? null;
        prev = f;
        return r;
      });
    };
    const throneFrame = frameOfPal(target);
    const dIn = dissolve(blackFrame, throneFrame);
    const rIn = play(dIn, [throne]);
    let wrongPx = 0;
    rIn.forEach((r, k) => {
      if (!r || k === 15) return;
      const m = buildMask(dIn[k], 4, throne, r.match);
      for (let i = 0; i < ROOM_W * ROOM_H; i++) {
        const x = i % ROOM_W;
        const y = (i / ROOM_W) | 0;
        if (!throne.valid[i] || (x >= 186 && x <= 210 && y >= 53 && y <= 119)) continue;
        if (m[i] !== (pass[i] <= k ? 0 : 255)) wrongPx++;
      }
    });
    ok(
      "the game's dissolve in: recognised from the first pass, the picture follows the drawn pixels exactly",
      rIn.every((r) => r?.plate === throne) && wrongPx === 0,
      `${rIn.map((r) => (r ? r.match.mode[0] : "-")).join("")}, ${wrongPx} wrong pixels`,
    );
    const rOut = play(dissolve(throneFrame, blackFrame), [throne], throne);

    ok("the game's dissolve out: the picture stays on the pixels not yet cleared", rOut.slice(0, 15).every((r) => r?.plate === throne) && rOut[15] === null, rOut.map((r) => (r ? r.match.mode[0] : "-")).join(""));
    const corrSheet = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "CORR.HSQ"))));
    const corrSprites = Array.from({ length: corrSheet.count }, (_, i) => {
      try {
        const sp = decodeSprite(corrSheet.data, i);
        return sp.width && sp.height ? sp : null;
      } catch {
        return null;
      }
    });
    const corrRoom = frameOfPal(target, renderRoomIndexed(sal.sections[1], corrSprites).index);
    const rCross = play(dissolve(corrRoom, throneFrame), [throne]);
    ok("a dissolve straight from another picture: recognised from the second pass", rCross.slice(1).every((r) => r?.plate === throne), rCross.map((r) => (r ? r.match.mode[0] : "-")).join(""));

    // Paul's visions (loc_02B2A → effects 0x28 / 0x26): DN386 mosaics the
    // room it shows, N×N blocks each taking one pixel's colour. The Game tab
    // finds the mosaic against the last plain frame and mosaics the picture.
    {
      const bandOf = (i: number) => ((i / ROOM_W) | 0) >> 3;
      // A pass over the frame; `torn`: rows from `from` on still show `rest` (the frame caught the driver part-way).
      const mosaicOf = (src: Uint8Array, m: Mosaic | MosaicBands, torn?: { at: number; rest: Uint8Array }) => {
        const f = src.slice();
        for (let i = 0; i < ROOM_W * ROOM_H; i++) {
          if (torn && i >= torn.at) {
            f.set(torn.rest.subarray(i * 4, i * 4 + 4), i * 4);
            continue;
          }
          const mm = Array.isArray(m) ? m[bandOf(i)] : (m as Mosaic);
          if (!mm) continue;
          const j = mosaicSource(i, mm) * 4;
          f.set(src.subarray(j, j + 4), i * 4);
        }
        return f;
      };
      const sameFrame = (a: Uint8Array, b: Uint8Array) => {
        for (let i = 0; i < ROOM_W * ROOM_H * 4; i++) if (a[i] !== b[i]) return false;
        return true;
      };
      // The last plain frame has the cursor (hidden during the effect).
      const clean = throneFrame.slice();
      paint(clean, 100, 60, 8, 12, [255, 255, 255]);
      const cleanMask = buildMask(clean, 4, throne, matchFrame(clean, 4, ROOM_W, SCREEN_H, throne));
      let found = 0;
      let total = 0;
      const wrong: string[] = [];
      for (const size of [2, 4, 8] as const)
        for (const [ox, oy] of MOSAIC_OFFSETS[size]) {
          const want: Mosaic = { n: size, ox, oy };
          const f = mosaicOf(throneFrame, want);
          const got = mosaicMatch(f, 4, clean);
          total++;
          // Every band has the pass's block size, and draws the same frame
          // (offsets over a flat area can't be told apart; flat bands may stay plain).
          if (got && got.every((m) => !m || m.n === size) && got.filter(Boolean).length >= MOSAIC_BANDS - 2 && sameFrame(mosaicOf(throneFrame, got), f)) found++;
          else if (wrong.length < 4) wrong.push(`${size}@${ox},${oy}: ${got ? got.map((m) => (m ? m.n : "-")).join("") : "none"}`);
        }
      ok(`mosaics: every pass of the driver's 2×2, 4×4 and 8×8 mosaics is found, block size and offset (${total})`, found === total, `${found} found ${wrong.join(" | ")}`);
      // Torn frames: the pass part-way down the room over the last pass, or the stage before.
      const last = mosaicOf(throneFrame, { n: 2, ox: 1, oy: 0 });
      const tornAt = (60 * ROOM_W + 150); // in band 7, at x 150
      const torn = mosaicOf(throneFrame, { n: 4, ox: 3, oy: 2 }, { at: tornAt, rest: last });
      const gt = mosaicMatch(torn, 4, clean);
      let tornOk = !!gt;
      if (gt)
        for (let b = 0; b < MOSAIC_BANDS; b++) {
          const m = gt[b];
          if (b < 7 && !(m && m.n === 4)) tornOk = false;
          if (b > 7 && !(m && m.n === 2)) tornOk = false;
        }
      ok("mosaics: a frame caught part-way through a pass: each band gets the pass it shows", tornOk, gt ? gt.map((m) => (m ? m.n : "-")).join("") : "none");
      const startTorn = mosaicOf(throneFrame, { n: 2, ox: 0, oy: 0 }, { at: 40 * ROOM_W, rest: throneFrame });
      const gs = mosaicMatch(startTorn, 4, clean);
      ok("mosaics: the first pass part-way: the drawn bands mosaic, the rest stay plain", !!gs && gs.slice(0, 5).every((m) => m?.n === 2) && gs.slice(5).every((m) => !m), gs ? gs.map((m) => (m ? m.n : "-")).join("") : "none");
      const notMosaic = [throneFrame, clean, ...dissolve(blackFrame, throneFrame).slice(0, 15), corrRoom];
      const moved = throneFrame.slice();
      paint(moved, 150, 53, 25, 67, [200, 30, 30]); // the figure somewhere else
      notMosaic.push(moved);
      const bad = notMosaic.map((f, k) => (mosaicMatch(f, 4, clean) ? k : -1)).filter((k) => k >= 0);
      ok("mosaics: plain frames, dissolve passes, another room and a moved figure aren't taken for one", bad.length === 0, `taken: ${bad.join(",")}`);
      const m4: Mosaic = { n: 4, ox: 1, oy: 2 };
      const f4 = mosaicOf(throneFrame, m4);
      const b4 = mosaicMatch(f4, 4, clean)!;
      const mm4 = mosaicMask(f4, 4, clean, cleanMask, b4, new Uint8Array(ROOM_W * SCREEN_H));
      let fig = 0;
      let figWant = 0;
      let cursorShown = true;
      let roomShown = 0;
      let roomWant = 0;
      for (let i = 0; i < ROOM_W * ROOM_H; i++) {
        const bm = b4[bandOf(i)];
        if (!bm) continue;
        const s = mosaicSource(i, bm);
        const sx = s % ROOM_W;
        const sy = (s / ROOM_W) | 0;
        const x = i % ROOM_W;
        const y = (i / ROOM_W) | 0;
        if (sx >= 186 && sx < 211 && sy >= 53 && sy < 120) {
          figWant++;
          if (mm4[i] === 255) fig++;
        } else if (sx >= 100 && sx < 108 && sy >= 60 && sy < 72) {
          if (mm4[i] !== 0) cursorShown = false;
        } else if (throne.valid[s] && !cleanMask[s] && !(x >= 186 && x < 211 && y >= 53 && y < 120)) {
          roomWant++;
          if (mm4[i] === 0) roomShown++;
        }
      }
      ok("mosaics: the mask keeps the figure's blocks, shows the picture where the cursor was and everywhere else", fig === figWant && figWant > 0 && cursorShown && roomShown === roomWant, `figure ${fig}/${figWant}, room ${roomShown}/${roomWant}`);
      let blocky = true;
      for (let y = 0; y < ROOM_H && blocky; y++) {
        if (!b4[y >> 3]) continue;
        for (let x = 0; x < ROOM_W; x++)
          if (mm4[y * ROOM_W + x] !== mm4[(y - (y % 4)) * ROOM_W + (x - (x % 4))]) {
            blocky = false;
            break;
          }
      }
      ok("mosaics: the mask is one value per block, like the game's", blocky && mm4.subarray(ROOM_W * ROOM_H).every((v, i) => v === cleanMask[ROOM_W * ROOM_H + i]));
    }
    const rWipe = play(wipe(blackFrame, throneFrame), [throne]);
    const firstWipe = rWipe.findIndex(Boolean);
    ok("a wipe from black: recognised once ~1/8 of the room is drawn", firstWipe >= 0 && firstWipe <= 3 && rWipe.slice(firstWipe).every((r) => r?.plate === throne), rWipe.map((r) => (r ? r.match.mode[0] : "-")).join(""));
    let worst = 0;
    let lookalike = 0;
    let sequences = 0;
    for (const sheet of ["POR.HSQ", "PROUGE.HSQ", "CORR.HSQ", "EQUI.HSQ"]) {
      const sf = loadSpriteFile(new Uint8Array(readFileSync(join(GD, sheet))));
      const sps = Array.from({ length: sf.count }, (_, i) => {
        try {
          const sp = decodeSprite(sf.data, i);
          return sp.width && sp.height ? sp : null;
        } catch {
          return null;
        }
      });
      sal.sections.forEach((sec, k) => {
        if (k === 0 && sheet === "POR.HSQ") return;
        const img = renderRoomIndexed(sec, sps).index;
        for (const p of [pal6(sf.palette), target]) {
          const f = frameOfPal(p, img);
          worst = Math.max(worst, matchFrame(f, 4, ROOM_W, SCREEN_H, throne).score);
          for (const seq of [[f, f.slice()], dissolve(blackFrame, f), dissolve(f, blackFrame), dissolve(corrRoom, f), wipe(blackFrame, f)]) {
            sequences++;
            if (play(seq, [throne]).some(Boolean)) lookalike++;
          }
        }
      });
    }
    ok("no other palace room matches the throne room (any sheet, any palette)", worst < 0.4, worst.toFixed(3));
    ok("no other palace room is taken for it while still, dissolving or wiping", lookalike === 0, `${lookalike} of ${sequences} sequences`);
  } else skip("HD overlay on the throne room", "needs gamedata");
}
// ---------------------------------------------------------------------------
console.log("\nPalette-less sheets (no extra header bytes):");
{
  let fits = 0;
  let total = 0;
  let raw = 0;
  let rawFits = 0;
  const sheetsSeen: string[] = [];
  for (const f of existsSync(GD) ? readdirSync(GD).filter((n) => /\.HSQ$/.test(n)) : []) {
    let d: Uint8Array = new Uint8Array(readFileSync(join(GD, f)));
    try {
      if (isHsq(d)) d = hsqDecompress(d);
    } catch {
      continue;
    }
    if (d.length < 8 || (d[0] | (d[1] << 8)) !== 2) continue;
    const first = d[2] | (d[3] << 8);
    if (first < 2 || first % 2 || 2 + first > d.length) continue;
    const offs = Array.from({ length: first / 2 }, (_, i) => 2 + (d[2 + 2 * i] | (d[3 + 2 * i] << 8)));
    const sorted = [...offs].sort((a, b) => a - b);
    let any = false;
    for (const p of offs) {
      const end = sorted.find((o) => o > p) ?? d.length;
      const W = d[p] | ((d[p + 1] & 0x7f) << 8);
      const H = d[p + 2];
      const eight = d[p + 3] >= 0xfe;
      if (!W || !H) continue;
      any = true;
      if (!(d[p + 1] & 0x80)) {
        raw++;
        if (end - p === 4 + (eight ? W * H : H * Math.ceil(W / 4) * 2)) rawFits++;
        continue;
      }
      // Walk the RLE stream from right after the 4-byte header.
      let pos = p + 4;
      let px = 0;
      let rows = 0;
      while (pos < end && (eight ? px < W * H : rows < H)) {
        let r = d[pos++];
        if (r >= 128) r -= 256;
        const k = r < 0 ? -r + 1 : r + 1;
        pos += r < 0 ? 1 : k;
        px += eight ? k : 2 * k;
        if (!eight && px >= W) {
          px = 0;
          rows++;
        }
      }
      total++;
      if (pos === end) fits++;
    }
    if (any) sheetsSeen.push(f);
  }
  if (total) {
    ok(`every compressed sprite's data ends where the next begins (${sheetsSeen.length} sheets)`, fits >= total - 1, `${fits}/${total}`);
    ok("every raw sprite is its 4-byte header and pixels", raw > 0 && rawFits === raw, `${rawFits}/${raw}`);
    const balc = loadSpriteFile(new Uint8Array(readFileSync(join(GD, "BALCON.HSQ"))));
    const pic = decodeSprite(balc.data, 2);
    // The right edge must not continue into the next row's left edge (the old 2-byte skip wrapped it by 370 pixels).
    let wrapDiff = 0;
    for (let y = 1; y < pic.height - 1; y++) wrapDiff += Math.abs(pic.pixels[y * pic.width + pic.width - 1] - pic.pixels[(y + 1) * pic.width]);
    ok("the balcony picture starts at its left edge", wrapDiff / (pic.height - 2) > 20, (wrapDiff / (pic.height - 2)).toFixed(1));
  } else skip("palette-less sheets", "needs gamedata");
}
console.log("\nHD pictures in every place (palace, sietches, fortresses):");
{
  const info = (n: string) => placeInfo(n);
  ok("places: the palace has 13 indoor pictures (10 rooms, 3 later looks)", info("PALACE.SAL").interior.length === 13, String(info("PALACE.SAL").interior.length));
  ok("places: the sietches share 12 indoor pictures over 17 layouts, and the garden is lit by the sky", info("SIET.SAL").interior.length === 12 && info("SIET.SAL").layouts === 17 && info("SIET.SAL").outsideIds.includes("room/SIET/0xDE"));
  ok("places: villages are outside views only (VIL1–6 close up, DV1–4 from afar)", info("VILG.SAL").interior.length === 0 && info("VILG.SAL").outside === 10, String(info("VILG.SAL").outside));
  ok("places: the fortresses share 3 bunker rooms over 5 layouts", info("HARK.SAL").interior.length === 3 && info("HARK.SAL").layouts === 5);
  const ids = hdIdsOf([{ path: "HD/ROOM/PALACE/0X61.WEBP" }, { path: "HD/ROOM/SIET/0X72.PNG" }, { path: "COMMAND1.HSQ" }]);
  ok("places: HD progress counts a profile's pictures per place", hdDone("PALACE.SAL", ids) === 1 && hdDone("SIET.SAL", ids) === 1 && hdDone("HARK.SAL", ids) === 0);

  const need = ["PALACE.SAL", "SIET.SAL", "HARK.SAL", "SIET1.HSQ", "BOTA.HSQ", "BUNK.HSQ", "POR.HSQ", "COMM.HSQ", "EQUI.HSQ", "CORR.HSQ", "PROUGE.HSQ", "SERRE.HSQ"];
  if (need.every((n) => existsSync(join(GD, n)))) {
    const sheetCache = new Map<string, { sprites: (ReturnType<typeof decodeSprite> | null)[]; palette: Map<number, RGB> }>();
    const sheetOf = (n: string) => {
      if (!sheetCache.has(n)) {
        const sf = loadSpriteFile(new Uint8Array(readFileSync(join(GD, n))));
        const sprites = Array.from({ length: sf.count }, (_, i) => {
          try {
            const sp = decodeSprite(sf.data, i);
            return sp.width && sp.height ? sp : null;
          } catch {
            return null;
          }
        });
        sheetCache.set(n, { sprites, palette: sf.palette });
      }
      return sheetCache.get(n)!;
    };
    const sals = new Map<string, ReturnType<typeof loadSal>>();
    const rooms: { plate: Plate; frame: Uint8Array }[] = [];
    for (const name of ["PALACE.SAL", "SIET.SAL", "HARK.SAL"]) {
      sals.set(name, loadSal(new Uint8Array(readFileSync(join(GD, name)))));
      for (const b of placeInfo(name).interior) {
        const v = roomView(b);
        const sh = sheetOf(v.sheet!);
        const sec = sals.get(name)!.sections[v.salSection];
        const plate = buildPlate(hdRoomId(name.replace(".SAL", ""), b), sec, sh.sprites, sh.palette);
        if (plate.samples.length < 100) continue; // the balcony: sky-lit
        const img = renderRoomIndexed(sec, sh.sprites).index;
        const frame = new Uint8Array(ROOM_W * SCREEN_H * 4);
        for (let i = 0; i < ROOM_W * ROOM_H; i++) {
          const c = sh.palette.get(img[i]);
          if (c) for (let k = 0; k < 3; k++) frame[i * 4 + k] = ((Math.round((c[k] * 63) / 255) << 2) | (Math.round((c[k] * 63) / 255) >> 4));
          frame[i * 4 + 3] = 255;
        }
        rooms.push({ plate, frame });
      }
    }
    const plates = rooms.map((r) => r.plate);
    const wrong = rooms.filter((r) => findRoom(r.frame, 4, ROOM_W, SCREEN_H, plates, null)?.plate !== r.plate).map((r) => r.plate.id);
    ok(`every indoor room is recognised as itself among all ${rooms.length}`, rooms.length === 28 && wrong.length === 0, wrong.join(" ") || `${rooms.length} rooms`);
    // A look-alike shown last must give way to the room now on screen.
    let sticky: string[] = [];
    for (const a of rooms)
      for (const b of rooms) {
        if (a === b) continue;
        const got = findRoom(a.frame, 4, ROOM_W, SCREEN_H, plates, b.plate)?.plate;
        if (got !== a.plate) sticky.push(`${b.plate.id}→${a.plate.id}`);
      }
    ok("walking from any room to any other switches to the new room's picture", sticky.length === 0, sticky.slice(0, 6).join(" ") || `${rooms.length * (rooms.length - 1)} pairs`);
    // A room whose picture is missing from the profile never borrows a far-off look-alike.
    const cave3 = rooms.find((r) => r.plate.id === "room/SIET/0x73")!;
    const cave4 = rooms.find((r) => r.plate.id === "room/SIET/0x74")!;
    ok("a sietch cave isn't taken for its look-alike when only one has a picture", findRoom(cave4.frame, 4, ROOM_W, SCREEN_H, [cave3.plate], null) === null);
  } else skip("HD pictures in every place", "needs gamedata");
}
console.log("\nHD views from outside (lit by the sky):");
{
  ok("sky HD: a view's picture is named after its backdrop and light", hdViewPath("DS1.HSQ", 9) === "HD/VIEW/DS1@09.PNG" && hdViewPath("dv2", 0x1f, "webp") === "HD/VIEW/DV2@1F.WEBP");
  const v = parseHdPath("HD/VIEW/DS1@0A.PNG");
  const b = parseHdPath(hdRoomPath("PALACE.SAL", 0x4b, "png", 11));
  const plain = parseHdPath("HD/VIEW/DS1.PNG")!;
  ok("sky HD: paths parse back (views, the balcony)", v?.id === "view/DS1" && v.sky === 10 && b?.id === "room/PALACE/0x4B" && b.sky === 11 && plain.sky === null);
  ok("sky HD: an untagged view is painted for daytime; indoor rooms have no light", pictureLight(plain) === 9 && pictureLight(parseHdPath("HD/ROOM/PALACE/0X61.PNG")!) === null);
  const f = (path: string) => ({ path, blob: new Blob([path]), updated: 0 });
  let pr = upsertFiles(newProfile("t", [f("HD/VIEW/DS1@09.PNG"), f("HD/ROOM/PALACE/0X61.WEBP")]), [f("HD/VIEW/DS1@0B.WEBP")]);
  ok("sky HD: a picture for another light is kept beside the first (a keyframe)", pr.files.length === 3);
  pr = upsertFiles(pr, [f("HD/VIEW/DS1.JPG"), f("HD/ROOM/PALACE/0X61.PNG")]);
  const paths = pr.files.map((x) => x.path).sort().join(",");
  ok("sky HD: a new picture for the same light, or the same indoor room, replaces it", paths === "HD/ROOM/PALACE/0X61.PNG,HD/VIEW/DS1.JPG,HD/VIEW/DS1@0B.WEBP", paths);
  ok("sky HD: place progress counts views", hdIdsOf([{ path: "HD/VIEW/DS1@09.PNG" }]).has("view/DS1"));

  const VIEWS = ["DS0", "DS1", "DS2", "DS3", "DS4", "DP0", "DP1", "DP2", "DP3", "VIL1", "VIL2", "VIL3", "VIL4", "VIL5", "VIL6", "DV1", "DV2", "DV3", "DV4", "DF1", "DF2", "DF3", "DF4", "DH0", "DH1", "DH2", "DH3"];
  const need = ["SKYDN.HSQ", "PERS.HSQ", "PALACE.SAL", "BALCON.HSQ", "POR.HSQ", ...VIEWS.map((x) => x + ".HSQ")];
  if (need.every((n) => existsSync(join(GD, n)))) {
    const load = (n: string) => loadSpriteFile(new Uint8Array(readFileSync(join(GD, n))));
    const spritesOf = (n: string) => {
      const sf = load(n);
      return Array.from({ length: sf.count }, (_, i) => {
        try {
          const sp = decodeSprite(sf.data, i);
          return sp.width && sp.height ? sp : null;
        } catch {
          return null;
        }
      });
    };
    const sky = load("SKYDN.HSQ");
    const base = new Map<number, RGB>([[0, [0, 0, 0]], ...load("PERS.HSQ").palette]);
    const EMPTY = { index: 0, offset: 0, size: 0, spriteSlots: 0, commands: [] } as unknown as Parameters<typeof buildPlate>[1];
    type SkyRoom = { plate: Plate; img: Uint8Array; pals: Map<number, Int32Array>; hist: Uint32Array };
    const skyRooms: SkyRoom[] = [];
    const add = (id: string, sec: Parameters<typeof buildPlate>[1], sprites: ReturnType<typeof spritesOf> | null, sheet: Map<number, RGB> | null, bd: ReturnType<typeof decodeSprite> | null, lit = sky, file: "SKYDN.HSQ" | "SKY.HSQ" = "SKYDN.HSQ") => {
      const plate = buildPlate(id, sec, sprites, skyLitPalette(lit, 9, base, sheet, file), bd);
      const pals = new Map(SKY_IDS.map((l) => [l, packPalette(skyLitPalette(lit, l, base, sheet, file))] as const));
      skyRooms.push({ plate, img: renderRoomIndexed(sec, sprites, undefined, bd).index, pals, hist: indexHistogram(plate) });
    };
    for (const name of VIEWS) add(`view/${name}`, EMPTY, null, null, spritesOf(name + ".HSQ")[0]);
    // A view's characters (a village's smuggler, a fortress's men): the slots
    // of the room 1 drawn on it (VILG.SAL section 0, HARK.SAL 0–3, 4 for 0x30).
    {
      const src = (v: string) => {
        const r = viewSlotSource(v);
        return r ? `${r.sal}:${r.sections.join(",")}` : "none";
      };
      const got = ["VIL3", "DV1", "DS0", "DF2", "DH0", "DP1", "VG01"].map(src).join(" ");
      ok("HD chars: a view takes the slots of the room 1 drawn on it", got === "VILG.SAL:0 VILG.SAL:0 SIET.SAL:0 HARK.SAL:0,1,2,3 HARK.SAL:4 PALACE.SAL: none", got);
      if (existsSync(join(GD, "VILG.SAL"))) {
        const vilg = loadSal(new Uint8Array(readFileSync(join(GD, "VILG.SAL"))));
        const vslots = viewSlots(vilg, viewSlotSource("VIL3")!.sections);
        const vr = skyRooms[VIEWS.indexOf("VIL3")];
        const persF = load("PERS.HSQ");
        const pal = skyLitPalette(sky, 9, base, null, "SKYDN.HSQ");
        const looks = CHAR_LOOKS.map((l) => ({ look: l.look, sprites: lookSprites(persF, l.look) })).filter((l) => l.sprites.length);
        const vstamps = makeStamps(looks, pal, vslots, vr.plate.owner);
        const ix = vr.img.slice(0, ROOM_W * ROOM_H);
        const sl = vslots[2];
        for (const sp of lookSprites(persF, 13))
          blitSprite(sp, sl.x, sl.y, sl.flags, 0, (x, y, c) => {
            if (x >= 0 && x < ROOM_W && y >= 0 && y < ROOM_H) ix[y * ROOM_W + x] = c;
          });
        const fr = new Uint8Array(ROOM_W * SCREEN_H * 3);
        for (let i = 0; i < ROOM_W * ROOM_H; i++) {
          const c = pal.get(ix[i]) ?? [0, 0, 0];
          for (let k = 0; k < 3; k++) {
            const v6 = Math.round((c[k] * 63) / 255);
            fr[i * 3 + k] = (v6 << 2) | (v6 >> 4);
          }
        }
        const hs = findCharacters(fr, 3, vstamps, 1);
        const which = hs.map((h) => `${vslots.indexOf(h.stamp.slot)}:${h.stamp.look}`).join(" ");
        ok("HD chars: the smuggler in front of a village is found at his slot", vslots.length === 4 && which === "2:13", `${vslots.length} slots, ${which}`);
        const empty = vr.img.slice(0, ROOM_W * ROOM_H);
        const fe = new Uint8Array(ROOM_W * SCREEN_H * 3);
        for (let i = 0; i < ROOM_W * ROOM_H; i++) {
          const c = pal.get(empty[i]) ?? [0, 0, 0];
          for (let k = 0; k < 3; k++) {
            const v6 = Math.round((c[k] * 63) / 255);
            fe[i * 3 + k] = (v6 << 2) | (v6 >> 4);
          }
        }
        ok("HD chars: nobody in front of an empty village", findCharacters(fe, 3, vstamps, 1).length === 0);
      }
    }
    const palace = loadSal(new Uint8Array(readFileSync(join(GD, "PALACE.SAL"))));
    const balcon = load("BALCON.HSQ");
    add("room/PALACE/0x4B", palace.sections[10], spritesOf("BALCON.HSQ"), balcon.palette, null);
    // The garden: SIET 0xDE over SKY.HSQ's sky, in SKY.HSQ's colours.
    const garden = ["SKY.HSQ", "SIET.SAL", "BOTA.HSQ"].every((n) => existsSync(join(GD, n)));
    if (garden) {
      const skyf = load("SKY.HSQ");
      const siet = loadSal(new Uint8Array(readFileSync(join(GD, "SIET.SAL"))));
      add("room/SIET/0xDE", siet.sections[roomView(0xde).salSection], spritesOf("BOTA.HSQ"), load("BOTA.HSQ").palette, skyTiles(skyf), skyf, "SKY.HSQ");
    }
    // An indoor room too, so a view isn't taken for it (or it for a view).
    const por = load("POR.HSQ");
    const throne = buildPlate("room/PALACE/0x61", palace.sections[0], spritesOf("POR.HSQ"), por.palette);
    const plates = [throne, ...skyRooms.map((r) => r.plate)];
    const frameAt = (r: SkyRoom, light: number, drawn?: (x: number, y: number) => boolean) => {
      const pal = r.pals.get(light)!;
      const fr = new Uint8Array(ROOM_W * SCREEN_H * 4);
      for (let i = 0; i < ROOM_W * ROOM_H; i++) {
        const x = i % ROOM_W;
        const y = (i / ROOM_W) | 0;
        const c = drawn && !drawn(x, y) ? 0 : pal[r.img[i]] < 0 ? 0 : pal[r.img[i]];
        fr[i * 4] = ((c >> 12) << 2) | ((c >> 12) >> 4);
        fr[i * 4 + 1] = ((((c >> 6) & 63) << 2) | (((c >> 6) & 63) >> 4));
        fr[i * 4 + 2] = (((c & 63) << 2) | ((c & 63) >> 4));
        fr[i * 4 + 3] = 255;
      }
      return fr;
    };
    let wrong = 0;
    let lightWrong = 0;
    let tested = 0;
    const votes = new Int32Array(256);
    for (const r of skyRooms)
      for (const light of SKY_IDS) {
        const fr = frameAt(r, light);
        tested++;
        const got = findRoom(fr, 4, ROOM_W, SCREEN_H, plates, null);
        if (got?.plate !== r.plate) wrong++;
        const l = lightOf(frameVotes(fr, 4, r.plate, votes), r.hist, r.pals);
        if (l === null || r.pals.get(l)!.some((c, i) => r.hist[i] > 0 && c !== r.pals.get(light)![i])) lightWrong++;
      }
    ok(`sky HD: all ${skyRooms.length} sky-lit pictures (${VIEWS.length} views, the balcony${garden ? ", the garden" : ""}) recognised in every light (${tested} frames)`, wrong === 0, `${wrong} wrong`);
    ok("sky HD: the light each frame shows is found", lightWrong === 0, `${lightWrong} wrong`);
    if (garden) {
      // Someone in the garden in the evening: only its sky changed colour (BOTA's
      // stay), and the figure covers some of the rest, so ~70 % matches exactly.
      const g = skyRooms.find((r) => r.plate.id === "room/SIET/0xDE")!;
      const fr = frameAt(g, 27);
      for (let y = 85; y < 140; y++)
        for (let x = 35; x < 55; x++) {
          const o = (y * ROOM_W + x) * 4;
          fr[o] = 200;
          fr[o + 1] = 20;
          fr[o + 2] = 200;
        }
      const m = matchFrame(fr, 4, ROOM_W, SCREEN_H, g.plate);
      const got = findRoom(fr, 4, ROOM_W, SCREEN_H, plates, null);
      ok("sky HD: the garden in the evening, someone in it, is recognised (the sky's colours mapped)", got?.plate === g.plate && m.mode === "mapped" && m.score >= ENTER, `${m.mode} ${m.score.toFixed(3)}`);
    }

    // A dissolve in at night: 6 of the 16 passes drawn, the rest still black.
    const NIGHT = 31;
    const blackFrameSky = new Uint8Array(ROOM_W * SCREEN_H * 4);
    const order = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
    const part = (x: number, y: number) => order.indexOf((y & 3) * 4 + (x & 3)) < 6;
    const r1 = skyRooms[1];
    const dissolving = frameAt(r1, NIGHT, part);
    const before = transitionMatch(dissolving, 4, r1.plate, null);
    for (const r of skyRooms) relightPlate(r.plate, r.pals.get(NIGHT)!);
    const after = findRoom(dissolving, 4, ROOM_W, SCREEN_H, plates, null);
    ok("sky HD: once the night is known, a view's dissolve is followed from its first passes", !before && after?.plate === r1.plate && after.match.mode === "reveal");
    ok("sky HD: relit plates match the view exactly", matchFrame(frameAt(r1, NIGHT), 4, ROOM_W, SCREEN_H, r1.plate).mode === "exact");
    for (const r of skyRooms) relightPlate(r.plate, r.pals.get(9)!);

    // Going out after the light changed indoors (loc_02DFB: the room
    // dissolved to colour 0, the view's palette set, the view dissolved in):
    // the plates are coloured for the last light seen. findRoomLit, as the
    // Game tab runs it, finds the new light from the pixels drawn so far.
    {
      const lit = skyRooms.map((r) => ({ plate: r.plate, sky: { hist: r.hist, pals: r.pals } }));
      const LIGHTS = [12, 22, 35, 9, 31]; // a morning, a sunset, a night, day, another night
      let frames = 0;
      let lost = 0;
      let wrongLight = 0;
      const lostAt: string[] = [];
      let light = 9;
      for (const r of skyRooms)
        for (const L of LIGHTS) {
          let last: Plate | null = null;
          let prev: Uint8Array | null = blackFrameSky;
          for (let k = 0; k < 16; k++) {
            const f = frameAt(r, L, (x, y) => order.indexOf((y & 3) * 4 + (x & 3)) <= k);
            const res = findRoomLit(f, 4, lit, plates, last, light, prev);
            light = res.light;
            last = res.found?.plate ?? null;
            prev = f;
            frames++;
            if (res.found?.plate !== r.plate) {
              lost++;
              if (lostAt.length < 6) lostAt.push(`${r.plate.id}@${L} pass ${k + 1}`);
            }
          }
          if (r.pals.get(light)!.some((c, i) => r.hist[i] > 0 && c !== r.pals.get(L)![i])) wrongLight++;
        }
      ok(`sky HD: going out in a new light, every view is followed from the dissolve's first pass (${frames} frames)`, lost === 0, `${lost} lost: ${lostAt.join(", ")}`);
      ok("sky HD: …and the plates end up coloured for the light shown", wrongLight === 0, `${wrongLight} wrong`);
      // Something else part black (another screen): nothing is relit.
      const noise = new Uint8Array(ROOM_W * SCREEN_H * 4);
      let seed = 7;
      for (let i = 0; i < ROOM_W * ROOM_H; i++) {
        if (i % 3 === 0) continue;
        for (let c = 0; c < 3; c++) noise[i * 4 + c] = (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24;
        noise[i * 4 + 3] = 255;
      }
      const before = light;
      const res = findRoomLit(noise, 4, lit, plates, null, light, null);
      ok("sky HD: a part-black frame of something else relights nothing", !res.found && res.light === before && matchFrame(frameAt(skyRooms[0], before), 4, ROOM_W, SCREEN_H, skyRooms[0].plate).mode === "exact");
      for (const r of skyRooms) relightPlate(r.plate, r.pals.get(9)!);
    }

    // Recolouring: the view at daylight, upscaled ×2 as a stand-in for an HD
    // picture, recoloured to other lights ≈ the game's own view in that light.
    const W = ROOM_W * 2;
    const H = ROOM_H * 2;
    const refDay = refImage(r1.plate, r1.pals.get(9)!);
    const up = (rgba: Uint8Array) => {
      const o = new Uint8Array(W * H * 4);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const q = ((y >> 1) * ROOM_W + (x >> 1)) * 4;
          o.set(rgba.subarray(q, q + 4), (y * W + x) * 4);
        }
      return o;
    };
    const hd = up(refDay);
    const err = (a: ArrayLike<number>, b: ArrayLike<number>) => {
      let e = 0;
      for (let i = 0; i < a.length; i++) if ((i & 3) !== 3) e += Math.abs(a[i] - b[i]);
      return e / ((a.length / 4) * 3);
    };
    // A repaint is rarely exactly on the original's pixels: the same picture 2 pixels right, 1 down.
    const shift = (a: Uint8Array) => {
      const o = new Uint8Array(a.length);
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const q = (Math.max(0, y - 2) * W + Math.max(0, x - 4)) * 4;
          o.set(a.subarray(q, q + 4), (y * W + x) * 4);
        }
      return o;
    };
    // The share of pixels off by more than 40 of 255 in a channel: fringes.
    const fringe = (a: ArrayLike<number>, b: ArrayLike<number>) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 40) n++;
      return n / (a.length / 4);
    };
    const stats = refStats(refDay);
    const same = tintPicture(hd, W, H, colourTransfer(stats, refDay, refDay));
    const lights = [10, 11, NIGHT, 8];
    const res = lights.map((l) => {
      const cur = coloursImage(r1.plate, r1.pals.get(l)!, new Uint8Array(ROOM_W * ROOM_H * 4));
      const map = colourTransfer(stats, refDay, cur);
      const off = tintPicture(shift(hd), W, H, map);
      return { e: err(tintPicture(hd, W, H, map), up(cur)), off: err(off, shift(up(cur))), fringe: fringe(off, shift(up(cur))) };
    });
    ok("sky HD: at its own light a picture shows as painted", err(same, hd) < 0.5, err(same, hd).toFixed(2));
    ok("sky HD: recoloured to sunset / night / another night / morning ≈ the game's view (mean error < 4 of 255)", res.every((r) => r.e < 4), res.map((r) => r.e.toFixed(1)).join(" / "));
    ok(
      "sky HD: a picture 2 pixels off is recoloured as well, without fringes (< 0.5 % of pixels off by > 40)",
      res.every((r) => r.off < 4 && r.fringe < 0.005),
      res.map((r) => `${r.off.toFixed(1)}, ${(r.fringe * 100).toFixed(2)} %`).join(" / "),
    );
    const t0 = performance.now();
    for (let k = 0; k < 5; k++) colourTransfer(stats, refDay, refDay);
    const ms = (performance.now() - t0) / 5;
    ok("sky HD: working out the colour map takes a few milliseconds (< 25 ms)", ms < 25, `${ms.toFixed(1)} ms`);

    const keys = [9, 11].map((l) => ({ sky: l, pal: r1.pals.get(l)! }));
    const pick = (l: number) => pickKey(keys, r1.pals.get(l)!, r1.hist).sky;
    ok("sky HD: the keyframe nearest the game's light is used", pick(9) === 9 && pick(11) === 11 && pick(NIGHT) === 11 && pick(13) === 9);
  } else skip("HD views from outside", "needs gamedata");

  // Characters in an HD room: found in the frame, moved to the picture's spots.
  if (["PALACE.SAL", "COMM.HSQ", "PERS.HSQ"].every((n) => existsSync(join(GD, n)))) {
    const load = (n: string) => loadSpriteFile(new Uint8Array(readFileSync(join(GD, n))));
    const sheetSprites = (sf: ReturnType<typeof load>) =>
      Array.from({ length: sf.count }, (_, i) => {
        try {
          const sp = decodeSprite(sf.data, i);
          return sp.width && sp.height ? sp : null;
        } catch {
          return null;
        }
      });
    const comm = load("COMM.HSQ");
    const persF = load("PERS.HSQ");
    const v = roomView(0x26);
    const sec = loadSal(new Uint8Array(readFileSync(join(GD, "PALACE.SAL")))).sections[v.salSection];
    const plate = buildPlate("room/PALACE/0x26", sec, sheetSprites(comm), comm.palette);
    const palette = new Map<number, RGB>([[0, [0, 0, 0]], ...persF.palette, ...comm.palette]);
    const looks = CHAR_LOOKS.map((l) => ({ look: l.look, sprites: lookSprites(persF, l.look) })).filter((l) => l.sprites.length);
    const slots = slotsOf(sec);
    const stamps = makeStamps(looks, palette, slots, plate.owner);
    ok("HD chars: the conference room has 12 character slots", slots.length === 12, `${slots.length}`);
    // The game's frame: the room, then each figure at its slot, under the furniture drawn after it.
    const room = renderRoomIndexed(sec, sheetSprites(comm));
    const frameWith = (who: Map<number, number>, cursor = false) => {
      const ix = room.index.slice(0, ROOM_W * ROOM_H);
      const dr = room.drawn.slice(0, ROOM_W * ROOM_H);
      for (const [si, look] of who) {
        const sl = slots[si];
        for (const sp of lookSprites(persF, look))
          blitSprite(sp, sl.x, sl.y, sl.flags, 0, (x, y, c) => {
            if (x < 0 || x >= ROOM_W || y < 0 || y >= ROOM_H) return;
            const i = y * ROOM_W + x;
            if (plate.owner[i] > sl.order) return;
            ix[i] = c;
            dr[i] = 1;
          });
      }
      const fr = new Uint8Array(ROOM_W * SCREEN_H * 3);
      for (let i = 0; i < ROOM_W * ROOM_H; i++) {
        const c = palette.get(dr[i] ? ix[i] : 0) ?? [0, 0, 0];
        for (let k = 0; k < 3; k++) {
          const v6 = Math.round((c[k] * 63) / 255);
          fr[i * 3 + k] = (v6 << 2) | (v6 >> 4);
        }
      }
      if (cursor) {
        const sl = slots[[...who.keys()][0]];
        for (let y = sl.y + 4; y < sl.y + 14; y++) for (let x = sl.x + 2; x < sl.x + 4 + (y - sl.y - 4); x++) fr.fill(255, (y * ROOM_W + x) * 3, (y * ROOM_W + x) * 3 + 3);
      }
      return fr;
    };
    const who = new Map([
      [0, 2], // Thufir
      [5, 4], // Gurney
      [8, 1], // Jessica
      [11, 3], // Duncan
    ]);
    const fr = frameWith(who, true);
    const found = findRoom(fr, 3, ROOM_W, SCREEN_H, [plate], null);
    ok("HD chars: the room with four people in it is still the conference room", found?.plate === plate);
    const hits = findCharacters(fr, 3, stamps, 1);
    const got = hits.map((h) => `${slots.findIndex((s) => s === h.stamp.slot)}:${h.stamp.look}`).sort().join(" ");
    const want = [...who].map(([s, l]) => `${s}:${l}`).sort().join(" ");
    ok("HD chars: each figure found at its slot, with its look (the cursor over one)", got === want, `${got} vs ${want}`);
    ok("HD chars: an empty room has nobody in it", findCharacters(frameWith(new Map()), 3, stamps, 1).length === 0);
    const order = hits.map((h) => h.stamp.slot.order);
    ok("HD chars: figures come in the game's drawing order", order.every((o, i) => !i || o > order[i - 1]), order.join(","));
    const faded = fr.map((c) => Math.round((c >> 2) * 0.5) << 2);
    ok("HD chars: found while the room fades too", findCharacters(faded, 3, stamps, 0.5).length === 4);
    // The same look at several slots (a troop's 2nd and 3rd leaders, two
    // Fremen in brown): every one of them is found, not only the best.
    {
      const same = new Map([
        [0, 4],
        [5, 4],
        [11, 4],
      ]);
      const hs = findCharacters(frameWith(same), 3, stamps, 1);
      const got = hs.map((h) => `${slots.findIndex((x) => x === h.stamp.slot)}:${h.stamp.look}`).sort().join(" ");
      ok("HD chars: the same look at three slots is found three times", got === "0:4 11:4 5:4", got);
    }
    // Mid-dissolve (DN386 @0x2CB1, one pixel of every 4×4 square a pass in
    // the order @0x2EC8, the rest black): found from the pixels drawn so far.
    {
      const DORDER = [321, 960, 643, 2, 320, 962, 0, 641, 3, 961, 322, 963, 642, 1, 323, 640];
      const phaseOf = (i: number) => DORDER.indexOf((((i / ROOM_W) | 0) & 3) * 320 + ((i % ROOM_W) & 3));
      const dissolved = (src: Uint8Array, passes: number) => {
        const out = new Uint8Array(src.length);
        for (let i = 0; i < ROOM_W * ROOM_H; i++) if (phaseOf(i) < passes) out.set(src.subarray(i * 3, i * 3 + 3), i * 3);
        return out;
      };
      const full = frameWith(who);
      const log: string[] = [];
      let first = 99;
      let wrong = 0;
      let ghosts = 0;
      let phasesRight = true;
      for (let p = 1; p < 16; p++) {
        const f = dissolved(full, p);
        const m = transitionMatch(f, 3, plate, null);
        if (!m) {
          log.push(`${p}:-`);
          continue;
        }
        const d = m.drawn;
        if (!d || d.by !== "phase" || d.groups.some((g, k) => g !== (DORDER.indexOf((k >> 2) * 320 + (k & 3)) < p ? 1 : 0))) phasesRight = false;
        const hs = findCharacters(f, 3, stamps, 1, drawnTest(m));
        const g = hs.map((h) => `${slots.findIndex((s) => s === h.stamp.slot)}:${h.stamp.look}`).sort().join(" ");
        log.push(`${p}:${hs.length}`);
        if (g === want) first = Math.min(first, p);
        else if (hs.length) wrong++;
        const e = dissolved(frameWith(new Map()), p);
        const em = transitionMatch(e, 3, plate, null);
        if (em) ghosts += findCharacters(e, 3, stamps, 1, drawnTest(em)).length;
      }
      ok("HD chars: a dissolve's drawn phases are the passes drawn so far", phasesRight, log.join(" "));
      ok("HD chars: mid-dissolve every figure is found from the first passes, never a wrong one", first <= 2 && wrong === 0, `first ${first}, wrong ${wrong}: ${log.join(" ")}`);
      ok("HD chars: mid-dissolve an empty room has nobody in it", ghosts === 0, `${ghosts}`);
      const hs = findCharacters(dissolved(full, 3), 3, stamps, 1, drawnTest(transitionMatch(dissolved(full, 3), 3, plate, null)!));
      ok("HD chars: mid-dissolve only drawn pixels are taken off the game's layer", hs.length === 4 && hs.every((h) => h.seen.every((v, j) => !v || phaseOf(h.stamp.pix[j]) < 3)));
    }

    // Spots: one figure moved, resized and cut; the others where the game puts them.
    const raw = new Uint8Array(ROOM_W * ROOM_H);
    const mask = buildMask(fr, 3, plate, found!.match, undefined, raw);
    const gurney = slots[5];
    const spots = parseSpots(encodeSpots("room/PALACE/0x26", { [spotKey(gurney)]: { dx: 1.5, dy: -3, scale: 1.1, cut: 80, tilt: 2 }, "1,2,3": { dx: 0, dy: 0, scale: 1 } }));
    ok("HD chars: a spots file keeps moved spots only", Object.keys(spots).join() === spotKey(gurney) && spots[spotKey(gurney)].scale === 1.1 && spots[spotKey(gurney)].tilt === 2);
    ok("HD chars: spots paths", hdSpotsPath("PALACE.SAL", 0x26) === "HD/ROOM/PALACE/0X26.JSON" && parseSpotsPath("hd/room/palace/0x26.json") === "room/PALACE/0x26" && parseHdPath("HD/ROOM/PALACE/0X26.JSON") === null);
    ok("HD chars: a broken spots file reads as no spots", Object.keys(parseSpots("{oops")).length === 0 && Object.keys(parseSpots('{"spots":{"9,9,9":{"dx":"x"}}}')).join() === "9,9,9");
    const layer = placeCharacters(mask, raw, hits, spots, { idx: new Uint8Array(ROOM_W * ROOM_H), list: [] });
    const gi = hits.findIndex((h) => h.stamp.slot === gurney);
    const g = layer.list[gi];
    const r = hits[gi].stamp.rect;
    ok(
      "HD chars: the moved figure's box grows around its feet and moves",
      Math.abs(g.dst.x + g.dst.w / 2 - (r.x + r.w / 2 + 1.5)) < 1e-9 && Math.abs(g.dst.y + g.dst.h - (r.y + r.h - 3)) < 1e-9 && Math.abs(g.dst.w - r.w * 1.1) < 1e-9 && g.cut === 80 && g.tilt === 2,
    );
    ok("HD chars: unmoved figures keep their box", layer.list.every((c, i) => i === gi || (c.dst.x === c.src.x && c.dst.y === c.src.y && c.cut === Infinity)));
    let own = 0;
    let shownOwn = 0;
    for (let j = 0; j < hits[gi].stamp.pix.length; j++)
      if (hits[gi].seen[j]) {
        own++;
        if (layer.idx[hits[gi].stamp.pix[j]] === gi + 1 && mask[hits[gi].stamp.pix[j]] === 0) shownOwn++;
      }
    ok("HD chars: a figure's own pixels go to the renderer (the picture shows where it stood)", own > 100 && own === shownOwn, `${shownOwn}/${own}`);
    let cursorKept = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) if (fr[i * 3] === 255 && fr[i * 3 + 1] === 255 && fr[i * 3 + 2] === 255 && mask[i] === 255) cursorKept++;
    ok("HD chars: the cursor over a figure stays the game's", cursorKept > 20, `${cursorKept}`);
    ok("HD chars: below the cut is hidden", belowCut(spots[spotKey(gurney)], g.dst, g.dst.x, 80) && !belowCut(spots[spotKey(gurney)], g.dst, g.dst.x + g.dst.w, 81) && !belowCut(NO_PLACE, g.dst, 0, 1000));

    // HD pictures of the characters (HD/CHAR/0XNN.PNG).
    const pics = new Map([[4, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 }]]);
    const lp = placeCharacters(mask, raw, hits, spots, { idx: new Uint8Array(ROOM_W * ROOM_H), list: [] }, pics);
    ok(
      "HD chars: a look with a picture gets its place in the atlas, the others keep the game's pixels",
      lp.list[gi].pic === pics.get(4) && lp.list.filter((c) => c.pic).length === 1 && lp.list[gi].order === gurney.order && lp.list[gi].mirror === ((gurney.flags & 0x10) !== 0),
    );
    const covers = slotCovers(plate.owner, slots);
    let coverOk = true;
    let front = 0;
    let added = 0;
    for (let i = 0; i < ROOM_W * ROOM_H; i++) {
      const inFront = plate.owner[i] > gurney.order;
      const c = coveredAt(covers, gurney.index, i);
      if (inFront && !c) coverOk = false;
      if (inFront) front++;
      else if (c) added++;
    }
    ok("HD chars: a picture is hidden wherever the game hides the figure (and a little more)", coverOk && front > 0 && added < front * 0.1, `${front} px in front of spot 6, ${added} more`);
    // A gap of one pixel between two pieces, and a small hole among them, are closed; open space isn't.
    const synOwn = new Int16Array(ROOM_W * ROOM_H).fill(-1);
    for (let y = 60; y < 90; y++) for (let x = 90; x < 140; x++) if (x !== 110 && !(y >= 70 && y < 74 && x >= 120 && x < 124)) synOwn[y * ROOM_W + x] = 9;
    const syn = slotCovers(synOwn, [{ x: 95, y: 40, flags: 0, order: 5, index: 3 }]);
    const at = (x: number, y: number) => coveredAt(syn, 3, y * ROOM_W + x);
    ok("HD chars: one-pixel gaps between furniture pieces and small holes don't show the figure", at(110, 75) && at(121, 71) && at(100, 75) && !at(100, 50) && !at(150, 75) && !coveredAt(syn, 2, 75 * ROOM_W + 100));
    const stil = lookSprites(persF, 5);
    const tpl = charTemplate(stil, palette)!;
    const small = lookImage(stil, palette)!;
    let tplOk = tpl.width === 252 && tpl.height === 547 && tpl.data[3] === 0;
    for (let y = 0; y < small.height && tplOk; y += 7)
      for (let x = 0; x < small.width; x += 5) {
        const so = (y * small.width + x) * 4;
        const to = (Math.floor(y * 7.2 + 3) * tpl.width + x * 6 + 2) * 4;
        for (let k = 0; k < 4; k++) if (small.data[so + k] !== tpl.data[to + k]) tplOk = false;
      }
    ok("HD chars: a template is the whole figure blown up 6 × 7.2, sharp, on transparency", tplOk, `${tpl.width}×${tpl.height}`);
    // A generated picture of another shape is laid over the figure by its outline.
    const out = lookOutline(stil)!;
    const gen = { width: 1024, height: 1536, data: new Uint8ClampedArray(1024 * 1536 * 4) };
    for (let y = 200; y < 1400; y++) for (let x = 380; x < 700; x++) gen.data[(y * 1024 + x) * 4 + 3] = 255;
    const fit = fitCharPicture(gen, out)!;
    const k = fit.height / out.boxH;
    ok(
      "HD chars: a picture of another shape is fitted head to feet on the figure, centred, not stretched",
      !!fit &&
        fit.sx === 380 && fit.sy === 200 && fit.sw === 320 && fit.sh === 1200 &&
        Math.abs(fit.width / fit.height - tpl.width / tpl.height) < 0.01 &&
        Math.abs(fit.dy - out.y * k) < 1 && Math.abs(fit.dy + fit.dh - (out.y + out.h) * k) < 1 &&
        Math.abs(fit.dx + fit.dw / 2 - ((out.x + out.w / 2) * fit.width) / out.boxW) < 1 &&
        Math.abs(fit.dw / fit.dh - 320 / 1200) < 1e-9 && fit.height <= 1024,
      `${fit?.width}×${fit?.height}, figure ${out.x},${out.y} ${out.w}×${out.h} in ${out.boxW}×${out.boxH}`,
    );
    const tplFit = fitCharPicture({ width: tpl.width, height: tpl.height, data: tpl.data }, out);
    ok("HD chars: a picture with the template's shape is used as it is", tplFit === null && out.w <= out.boxW && out.h <= out.boxH && out.h > out.boxH * 0.8);
    ok(
      "HD chars: picture paths",
      hdCharPath(5) === "HD/CHAR/0X05.PNG" && hdCharPath(0x11, "jpeg") === "HD/CHAR/0X11.JPG" && parseCharPath("hd/char/0x05.webp") === 5 && parseCharPath("HD/CHAR/0X10.PNG") === 0x10 && parseCharPath("HD/CHAR/0X13.PNG") === null && parseCharPath("HD/CHAR/0X05.JSON") === null,
    );
    // The green Fremen (look 0x10): PERS 0x20 + 0x21, his robe in 0xD7–0xDF, which only SIET1.HSQ sets.
    const green = lookSprites(persF, 0x10);
    const siet1 = existsSync(join(GD, "SIET1.HSQ")) ? load("SIET1.HSQ") : null;
    if (siet1) {
      const own = lookImage(green, new Map([[0, [0, 0, 0] as RGB], ...persF.palette]));
      const lit = (im: typeof own) => {
        let n = 0;
        let g = 0;
        for (let i = 0; i < (im?.data.length ?? 0); i += 4)
          if (im!.data[i + 3]) {
            n++;
            if (im!.data[i + 1] > im!.data[i] + 40 && im!.data[i + 1] > im!.data[i + 2] + 40) g++;
          }
        return { n, g };
      };
      const withSiet = lookImage(green, new Map([[0, [0, 0, 0] as RGB], ...persF.palette, ...siet1.palette]));
      const a = lit(own);
      const b = lit(withSiet);
      ok(
        "HD chars: look 0x10 is PERS sprites 0x20/0x21 (33×76); PERS alone leaves his robe uncoloured, SIET1.HSQ's colours (LOOK_SHEET) make it green",
        CHAR_LOOKS.some((l) => l.look === 0x10) && LOOK_SHEET[0x10] === "SIET1.HSQ" && green.length === 2 && green[0].width === 33 && (green[0].height & 0xff) === 76 && green[0].paletteOffset === 0xd7 && b.n > a.n * 2 && b.g > b.n * 0.5,
        `lit ${a.n} → ${b.n}, green ${b.g}`,
      );
    }
  } else skip("HD characters", "needs gamedata");
}
{
  // The parts of HD character pictures that don't need the game's files.
  const items = CHAR_LOOKS.map((l, i) => ({ key: l.look, w: 150 + i * 13, h: i % 3 ? 540 : 300 }));
  const at = packAtlas(items, 1024, 512, 8);
  const rs = [...at.rects.values()];
  let overlap = false;
  for (let i = 0; i < rs.length; i++)
    for (let j = i + 1; j < rs.length; j++) {
      const a = rs[i];
      const b = rs[j];
      if (a.x < b.x + b.w + 8 && b.x < a.x + a.w + 8 && a.y < b.y + b.h + 8 && b.y < a.y + a.h + 8) overlap = true;
    }
  ok(
    "HD chars: the atlas holds every picture apart, inside, at most 512 tall, aspect kept",
    rs.length === items.length && !overlap && rs.every((r) => r.x >= 8 && r.x + r.w <= 1024 - 8 && r.y + r.h <= at.height - 8 && r.h <= 512) && Math.abs(at.rects.get(1)!.w / at.rects.get(1)!.h - 163 / 540) < 0.01,
    `${at.width}×${at.height}`,
  );
  const W = 40;
  const H = 60;
  const pic = (bg: (x: number, y: number) => boolean) => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const o = (y * W + x) * 4;
        const n = ((x * 7 + y * 13) % 11) - 5; // a little noise, like a generated picture
        const c = bg(x, y) ? [30 + n, 200 + n, 60 + n] : [150, 40, 40];
        data.set([...c, 255], o);
      }
    return { width: W, height: H, data };
  };
  // A figure with a hole of background colour inside it (not joined to the edge: kept).
  const fig = (x: number, y: number) => !(x >= 10 && x < 30 && y >= 8 && y < 52);
  const img = pic((x, y) => fig(x, y) || (x >= 18 && x < 22 && y >= 20 && y < 24));
  const share = keyBackground(img);
  const a = (x: number, y: number) => img.data[(y * W + x) * 4 + 3];
  ok(
    "HD chars: a plain background is taken out, the figure (and a hole inside it) kept",
    share > 0.5 && a(0, 0) === 0 && a(39, 59) === 0 && a(20, 30) === 255 && a(19, 21) === 255 && a(5, 30) === 0 && a(9, 30) === 0 && a(10, 30) === 255,
    `${Math.round(share * 100)} %`,
  );
  const clear = pic(fig);
  for (let x = 0; x < W; x++) clear.data[x * 4 + 3] = 0;
  const before = clear.data.slice();
  ok("HD chars: a picture with transparency at its edge is left alone", keyBackground(clear) === 0 && clear.data.every((v, i) => v === before[i]));
  ok("HD chars: a picture that is all background is left alone", keyBackground(pic(() => true)) === 0);
  const base = upsertFiles(newProfile("p", [{ path: "HD/CHAR/0X05.PNG", blob: new Blob(["a"]), updated: 1 }], 1), [{ path: "HD/CHAR/0X05.WEBP", blob: new Blob(["b"]), updated: 2 }], 2);
  ok("HD chars: a new picture of a look replaces the old one in another format", base.files.map((f) => f.path).join() === "HD/CHAR/0X05.WEBP");
}
// ---------------------------------------------------------------------------
// Walk & talk: the game's logic rebuilt (src/engine/)
// ---------------------------------------------------------------------------
console.log("\nWalk & talk engine:");
{
  // Shrunk sprites (DN386 entry 35 @0x0C5D) are mirrored after shrinking.
  const sp = { width: 9, height: 2, paletteOffset: 0x10, depth: 4, pixels: Uint8Array.from({ length: 18 }, (_, i) => 0x11 + (i % 9)) } as unknown as Parameters<typeof blitSprite>[0];
  const row: number[] = [];
  blitSprite(sp, 0, 0, 0x11, 0, (x, y, v) => y === 0 && (row[x] = v - 0x10));
  ok("shrunk + mirrored sprite: the game's column order (drops the far source column)", row.join(",") === "8,7,6,5,4,3,2,1", row.join(","));

  const stil = join(ROOT, "Stilgar.SAV");
  const haveFiles = existsSync(join(GD, "CONDIT.HSQ")) && existsSync(join(GD, "PHRASE12.HSQ")) && existsSync(join(GD, "COMMAND1.HSQ"));
  if (existsSync(stil) && haveFiles) {
    const sav = new DuneSave(read(stil));
    const mem = new GameMemory(sav.data);
    const p = place(mem);
    ok("place: Stilgar.SAV is in room 2 of location 22, Habbanya-Tabr", p.inside && p.room === 2 && p.location === 22 && location(mem, 22)?.name === "Habbanya-Tabr", JSON.stringify(p));
    const here = inRoom(mem);
    ok(
      "characters: Stilgar and Harah follow you, the troop leader is drawn",
      here.list.map((c) => c.id).sort((a, b) => a - b).join(",") === "5,8,15" && here.drawn === 1 << 15,
      here.list.map((c) => c.name).join(", "),
    );
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const ph2 = loadTextTable(read(join(GD, "PHRASE12.HSQ")));
    const cmd = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const t = new Talk(cf, mem, 15);
    const l = t.step()!;
    const text = formatString(ph2.entries[phraseIndex(l)].raw, mem, { command: cmd, phrase: ph2 });
    ok("talk: the troop leader's first line, names filled in from the save", l.part === 2 && text === "My troop is settled in Habbanya-Tabr, awaiting your orders.", text);
    ok("talk: the line is marked said in the game's memory", (mem.u8(l.ds) & 0x80) !== 0 && mem.u8(0x19) === 0xff);
    const back = new GameMemory(new DuneSave(sav.serialize()).data);
    ok("talk: what was said survives saving", back.u8(l.ds) === mem.u8(l.ds));
    const later = new Talk(cf, back, 15).step();
    ok("talk: a said line is skipped next time unless it may repeat", !!later && (l.bytes[0] & 0x40 ? later.ds === l.ds : later.ds !== l.ds), l.bytes[0] & 0x40 ? "this one repeats" : "");
    const st = new Talk(cf, back, 5);
    const s1 = st.step();
    const s2 = new Talk(cf, back, 5).step();
    ok("talk: Stilgar doesn't say a non-repeating line twice", !!s1 && (!s2 || s2.ds !== s1.ds || (s1.bytes[0] & 0x40) !== 0));
    const before = mem.u8(4);
    ok("walk: up from room 2 leads to room 3", walk(mem, "up") && mem.u8(4) === 3 && mem.u8(0x0b) === 3 && mem.u8(0x0d) === before);
    ok("walk: a wall doesn't move you", !walk(mem, "right") && mem.u8(4) === 3);
    ok("walk: Stilgar and Harah come along", inRoom(mem).list.map((c) => c.id).sort((a, b) => a - b).join(",") === "5,8" && inRoom(mem).drawn === 0);

    // Line actions (table @0xA107), the book, room events, follow / stay.
    const fresh = (f = stil) => new GameMemory(new DuneSave(read(f)).data);
    const ma = fresh();
    const tl = new Talk(cf, ma, 15);
    const l1 = tl.step()!;
    const l2 = tl.step()!;
    ok("action 6: the troop leader's report ends the conversation", l1.action === 0 && l2.action === 6 && tl.done && tl.step() === null, `${l1.action} ${l2.action}`);

    const pages = bookPages(ma);
    ok("book: 18 pages in Stilgar.SAV (CS:0xAA list up to DS:0x11BD)", pages.length === 18 && ma.u16(0x11bd) === 0xce && pages[0].id === 0x10 && pages[0].chapter === 1, `${pages.length}`);
    const pg = pages.find((x) => x.id === 0 && x.part === 1)!;
    ma.set8(pg.ds, ma.u8(pg.ds) & 0x7f);
    const said = sayLine(makeCtx(cf, ma), 0, 0, entryPtr(ma, 0), pg.ds, false);
    const after = bookPages(ma);
    ok(
      "book: saying a line with a chapter for the first time adds its page",
      after.length === 19 && ma.u16(0x11bd) === 0xd0 && after[18].ds === pg.ds && after[18].chapter === pg.chapter && said.effects.some((e) => e.text.includes("book")),
      `${after.length} ${ma.u16(0x11bd).toString(16)}`,
    );
    const again = sayLine(makeCtx(cf, ma), 0, 0, entryPtr(ma, 0), pg.ds, false);
    ok("book: saying it again adds nothing", bookPages(ma).length === 19 && !again.effects.length);

    const mp = fresh();
    const msgs = mp.u8(0xc8);
    setGamePhase(makeCtx(cf, mp), 0x30);
    ok("story: stage 0x2C → 0x30 runs its chapter (message 0x1409 joins the list at DS:0x1179)", mp.u8(0x2a) === 0x30 && mp.u8(0xff) === 0 && mp.u8(0xc8) === msgs + 1 && mp.u16(0x1179 + 2 * msgs) === 0x1409, `${mp.u8(0xc8)} ${mp.u16(0x1179 + 2 * msgs).toString(16)}`);
    setGamePhase(makeCtx(cf, mp), 0x2c);
    ok("story: the stage never goes back", mp.u8(0x2a) === 0x30);

    // Stilgar's Water of Life: a question (action 4), then his answer to it (action 8).
    for (const choice of [1, 2] as const) {
      const mw = fresh();
      mw.set8(4, 4);
      mw.set8(0x0b, 4);
      mw.set8(0xfd8 + 16 * 5, 4);
      const tw = new Talk(cf, mw, 5);
      let asked = false;
      let answerLine: ReturnType<Talk["step"]> = null;
      for (let i = 0; i < 6 && !answerLine; i++) {
        const l = tw.step();
        if (l?.action === 4) asked = tw.asking;
        else if (!l && tw.asking) tw.choose(choice);
        else if (l && asked) answerLine = l;
      }
      ok(
        `question: Stilgar offers the Water of Life, you ${choice === 1 ? "ACCEPT" : "REFUSE"} (DS:0x9F = ${choice})`,
        asked && !!answerLine && answerLine.action === 8 && answerLine.condition === (choice === 1 ? 301 : 300) && mw.u8(0x9f) === choice && (mw.u8(0x0a) & 8) !== 0,
        answerLine ? `c${answerLine.condition}` : "no answer",
      );
    }

    // Leaving: at the start, Leto stops you at the door to room 4 until you've talked to him (condition 28).
    const throne = () => {
      const m = fresh(join(ROOT, "SampleSave.SAV"));
      m.set16(4, 0x200a);
      m.set16(6, 0x0180);
      m.set8(0x2a, 0);
      m.set16(0xfd8, 0x200a);
      m.set16(0xfda, 0x0180);
      for (let i = 1; i < 16; i++) m.set16(0xfd8 + 16 * i + 2, 0);
      m.set16(0x10, 0);
      m.set16(0x0e, 0);
      m.set16(0x14, 0);
      return m;
    };
    const mt = throne();
    const stop = tryWalk(cf, mt, "down")!;
    ok("leaving: Leto stops you (\"Where are you going so fast?\", action 2) and you stay", !stop.moved && stop.leave?.id === 0 && stop.leave.line.entry === 4 && stop.leave.line.action === 2 && mt.u8(4) === 0x0a && mt.u8(0x23) === 0 && !!stop.leave.talk);
    const go9 = tryWalk(cf, throne(), "up")!;
    ok("leaving: another door lets you through", go9.moved && !go9.leave);
    const mt2 = throne();
    new Talk(cf, mt2, 0).step();
    const go4 = tryWalk(cf, mt2, "down")!;
    ok("leaving: once you've talked to Leto he lets you go to room 4", go4.moved && mt2.u8(4) === 4 && mt2.u8(0x23) === 5);

    // Stay here / come with me (entries +6 / +5): flag 0x40 and DS:0x10.
    const mf = fresh();
    const stil5 = 0xfd8 + 16 * 5;
    const st5 = new Talk(cf, mf, 5).stay();
    ok("stay here: Stilgar stops following you (flag 0x40, DS:0x10 bit 5)", st5.yes && !(mf.u8(stil5 + 0x0f) & 0x40) && !(mf.u16(0x10) & 0x20) && mf.u16(stil5 + 0x0a) === mf.u16(2));
    const fo5 = new Talk(cf, mf, 5).follow();
    ok("come with me: and follows you again", fo5.yes && (mf.u8(stil5 + 0x0f) & 0x40) !== 0 && (mf.u16(0x10) & 0x20) !== 0);

    // The smuggler's shop (engine/smuggler.ts), in Sihaya-Pyons (location 66, the patient smuggler of region 11).
    const r = new GameRandom(1);
    const rs = [0, 1, 2, 3].map(() => r.masked(0xffff));
    const r2 = new GameRandom(0, 0x1234).rand();
    ok("random: rand_masked @0xE3B7 and rand @0xE3CC, the game's sequences", rs.join(",") === [0xe5, 0x9d15, 0x929f, 0xfc2a].join(",") && r2 === 0x7e18, rs.map((v) => v.toString(16)).join(","));
    const village = (loc = 66) => {
      const m = fresh();
      m.set16(4, 0x2101);
      m.set16(6, 0x80 | (loc << 8));
      m.set16(0x114e, 0xe4 + 28 * loc);
      m.set16(0x10a8, 0x2101);
      m.set16(0x10aa, 0x80 | (loc << 8));
      return m;
    };
    const SIHAYA = 0x112d;
    /** Talk to the smuggler until he asks (or is done); the lines said. */
    const toOffer = (t: Talk) => {
      const said: number[] = [];
      for (let i = 0; i < 12 && !t.asking && !t.done; i++) {
        const l = t.step();
        if (l) said.push(l.condition);
      }
      return said;
    };
    const mv = village();
    const tv = new Talk(cf, mv, 13);
    ok(
      "smuggler: walking in meets him (loc_02318): DS:0x10B4, met flag, first visit, his patience, no offer",
      tv.met && mv.u16(0x10b4) === SIHAYA && (mv.u8(SIHAYA + 2) & 8) !== 0 && mv.u8(0x1e) === 1 && mv.u8(0x1d) === 6 && mv.u8(0x9d) === 0 && mv.u16(0x11f1) === 0xe8 + ((mv.u16(0) & 7) % 3),
    );
    setSeed(1);
    const offered = toOffer(tv);
    const it = mv.u16(0x11f1) - 0xe8;
    ok(
      "smuggler: \"let me see\" (action 8, loc_02388) offers the next item he has, at its price, and the story reaches 0x3C",
      offered.join(",") === "1,447,448" && tv.asking && it === 1 && mv.u8(0x9d) === (mv.u8(SIHAYA + 9 + 1) & 0x7f) << 1 && mv.u8(0x2a) === 0x3c && mv.u8(SIHAYA + 3) === mv.u16(2) >> 4,
      offered.join(","),
    );
    const p0 = mv.u8(0x9d);
    const argue: { p: number; mood: number; said: number }[] = [];
    for (let i = 0; i < 3 && tv.asking; i++) {
      tv.choose(3);
      const l = tv.step();
      argue.push({ p: mv.u8(0x9d), mood: mv.u8(0x9e), said: l?.condition ?? 0 });
    }
    let pp = p0;
    const argueOk = argue.every((a) => {
      const ok1 = a.mood & 0x10 ? a.p === pp && a.said === 453 : a.p === pp - (pp >> 3) && a.said === 449 + a.mood;
      pp = a.p;
      return ok1;
    });
    ok("smuggler: ARGUE takes 1/8 off (or he insists, \"of the highest quality\"), and his next line follows his mood", argueOk && argue.length === 3, JSON.stringify(argue));
    const price = mv.u8(0x9d);
    const stock = mv.u8(SIHAYA + 4 + it);
    const atLoc = mv.u8(0xe4 + 28 * 66 + 0x14 + it);
    const buyFx = tv.choose(1);
    const deal = tv.step();
    ok(
      "smuggler: ACCEPT buys it: on your bill with him, one less in his stock, one more at the location",
      mv.u16(SIHAYA + 0x0e) === price && mv.u16(0x20) === price && mv.u8(0x22) === 1 && mv.u8(SIHAYA + 4 + it) === stock - 1 && mv.u8(0xe4 + 28 * 66 + 0x14 + it) === atLoc + 1 && mv.u8(0x9d) === 0 && buyFx.length === 2 && !!deal && [455, 456, 457].includes(deal.condition) && tv.done,
      deal?.condition + "",
    );
    const dealText = deal ? formatString(ph2.entries[phraseIndex(deal)].raw, mv, { command: cmd, phrase: ph2 }) : "";
    ok("text: a page break (0xFE) goes on with the next page instead of cutting the line", /isn't it\?|bargain\./.test(dealText) && /It's yours now/.test(dealText), dealText.slice(0, 120));
    // REFUSE: one time in 8 he insists (DS:0x9F = 3), otherwise he takes the offer back.
    const refused = new Set<number>();
    for (let seed = 0; seed < 40; seed++) {
      const m = village();
      setSeed(seed);
      const t = new Talk(cf, m, 13);
      toOffer(t);
      if (!t.asking) continue;
      const p1 = m.u8(0x9d);
      t.choose(2);
      const a = m.u8(0x9f);
      if (a === 2 && m.u8(0x9d) === 0) refused.add(2);
      else if (a === 3 && m.u8(0x9d) === p1 && m.u8(0x9e) & 0x10) refused.add(3);
      else refused.add(-1);
    }
    ok("smuggler: REFUSE takes the offer back, or now and then he insists", refused.has(2) && refused.has(3) && !refused.has(-1), [...refused].join(","));
    const ma0 = village(10);
    setSeed(5);
    const ta0 = new Talk(cf, ma0, 13);
    toOffer(ta0);
    let never = 0;
    for (let i = 0; i < 4 && ta0.asking; i++) {
      ta0.choose(3);
      const l = ta0.step();
      if (l?.condition === 454) never++;
    }
    ok("smuggler: Arrakeen's smuggler (patience 0) never haggles", never === 1 && ta0.done && ma0.u8(0x9d) === 0);

    // Duncan brings up the bill (action 8, loc_02239) and pays it (action 9, loc_024EE).
    const spice = mv.u16(0xa0);
    const dn = new Talk(cf, mv, 3);
    const dsaid: number[] = [];
    for (let i = 0; i < 20 && !dn.asking && !dn.done; i++) dsaid.push(dn.step()?.condition ?? 0);
    ok("Duncan: finds the smuggler's bill and asks whether to pay it (an offer, action 5)", dn.asking && dsaid.includes(198) && dsaid[dsaid.length - 1] === 203 && mv.u16(0x20) === price && mv.u16(0x11f7) === 11, dsaid.join(","));
    dn.choose(1);
    const paid = dn.step();
    ok(
      "Duncan: ACCEPT pays it from your spice",
      paid?.condition === 204 && mv.u16(0xa0) === spice - price && mv.u16(SIHAYA + 0x0e) === 0 && mv.u8(0x22) === 0 && mv.u16(0x1172) === price,
      `${paid?.condition} ${mv.u16(0xa0)}`,
    );
    for (const [ans, flag, line] of [[3, 0x20, 206], [2, 0x40, 205]] as const) {
      const m = village();
      m.set16(SIHAYA + 0x0e, 50);
      m.set8(SIHAYA + 0x10, m.u16(2) >> 4);
      m.set8(0x22, 1);
      const d = new Talk(cf, m, 3);
      for (let i = 0; i < 20 && !d.asking && !d.done; i++) d.step();
      d.choose(ans);
      const l = d.step();
      ok(`Duncan: ${ans === 3 ? "ARGUE puts the bill off" : "REFUSE refuses to pay"} (flag 0x${flag.toString(16)})`, l?.condition === line && (m.u8(SIHAYA + 2) & 0x60) === flag && m.u16(SIHAYA + 0x0e) === 50, `${l?.condition}`);
    }
    const opt = (bx: number, ax: number) => {
      const m = fresh();
      m.set16(0xbc, bx);
      const o = emperorOptions(m, ax);
      return o.join(",") + "/" + ((m.u8(0xbf) >> 1) & 3);
    };
    ok(
      "Emperor's options (loc_022B1): the demand, all your stock, and amounts in between or beyond",
      opt(100, 80) === "80,60,40,20/0" && opt(100, 120) === "100,120,90,60/1" && opt(100, 180) === "100,180,135,150/2" && opt(100, 300) === "100,300,150,200/3",
      [opt(100, 80), opt(100, 120), opt(100, 180), opt(100, 300)].join(" "),
    );
    const me = fresh();
    me.set8(0xbf, me.u8(0xbf) | 0x30);
    const de = new Talk(cf, me, 3);
    const esaid: number[] = [];
    for (let i = 0; i < 30 && !de.done; i++) {
      if (de.asking) {
        de.choose(esaid.filter((c) => c >= 179 && c <= 190).length < 3 ? 3 : 1);
        continue;
      }
      esaid.push(de.step()?.condition ?? 0);
    }
    ok(
      "Duncan: the Emperor's shipment, ACCEPT after two ARGUEs picks the third amount (DS:0xC0)",
      esaid.includes(176) && esaid.includes(193) && me.u16(0xc0) === me.u16(0xb8) && me.u16(0xc0) > 0 && me.u16(0x1158) === 0xffff && smugglers(me).length === 6,
      esaid.join(","),
    );

    // The throne room at the start: Leto in the slot the game puts him in.
    const pal = join(GD, "PALACE.SAL");
    if (existsSync(pal) && existsSync(join(GD, "POR.HSQ")) && existsSync(join(GD, "PERS.HSQ"))) {
      const m2 = new GameMemory(new DuneSave(read(stil)).data);
      m2.set16(4, 0x200a);
      m2.set16(6, 0x0180);
      m2.set16(0xfd8, 0x200a);
      m2.set16(0xfda, 0x0180);
      for (let i = 1; i < 16; i++) m2.set16(0xfd8 + 16 * i + 2, 0);
      m2.set16(0x10, 0);
      m2.set8(0xc5, 0);
      markPresent(m2);
      const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
      const sc = (await renderScene(m2, files))!;
      const xs: number[] = [];
      for (let i = 0; i < 320 * 152; i++) if (sc.owner[i] === 0) xs.push(i % 320);
      ok("scene: Leto stands right of the throne (slot 0, x 186–211)", sc.shown.join() === "0" && Math.min(...xs) >= 186 && Math.max(...xs) <= 211, `x ${Math.min(...xs)}–${Math.max(...xs)}`);
      const room = renderRoomIndexed(loadSal(read(pal)).sections[0], (await files.sheet("POR.HSQ"))!.sprites);
      let same = 0;
      let total = 0;
      for (let i = 0; i < 320 * 152; i++) if (sc.owner[i] !== 0) (total++, sc.index[i] === room.index[i] && same++);
      ok("scene: everything but Leto is the room as before", same === total, `${same}/${total}`);
    }

    // The Fremen in a sietch (loc_03127's seating, loc_09123's looks).
    const ms = new GameMemory(new DuneSave(read(stil)).data);
    const seat1 = roomSeating(ms);
    ok(
      "seating: Stilgar.SAV's room seats troop 7 as its troop leader (7 % 3 = 1: brown, 0x0F), no chief, no captain",
      seat1.chief === null && seat1.captain === null && seat1.leaders.length === 1 && ms.u8(seat1.leaders[0]) === 7 && fremenLook(ms, 0x0f, seat1) === 0x0f && characterLook(ms, 0x0f).look === 0x0f,
      JSON.stringify(seat1),
    );
    ok("Fremen looks: 0x0E + troop id % 3 (3 blue, 1 brown, 2 green)", troopLook(3) === 0x0e && troopLook(1) === 0x0f && troopLook(2) === 0x10 && troopLook(26) === 0x10 && troopLook(30) === 0x0e);
    // A second troop of yours there: troop 11 (Oxtyn-Timin's, not yours yet) put to work and linked after troop 7.
    const m3 = ms.clone();
    const t11 = 0x8aa + 27 * 10;
    m3.set8(t11 + 3, 0x02);
    m3.set8(t11 + 1, 0);
    m3.set8(seat1.leaders[0] + 1, 11);
    const s3 = roomSeating(m3);
    const slots3 = characterSlots(m3, 6);
    ok(
      "seating: a second troop leader (troop 11, green 0x10) is the game's id 0x10, given a slot after the characters (sal_read_position_markers @0x3DD4)",
      s3.leaders.length === 2 && m3.u8(s3.leaders[1]) === 11 && fremenLook(m3, 0x10, s3) === 0x10 && characterLook(m3, 0x10).look === 0x10 && slots3.includes(0x10) && slots3.includes(15) && figureRecord(0x10) === 15,
      `${slots3.join(",")}`,
    );
    const m4 = m3.clone();
    m4.set8(0x2a, 0xc8);
    ok("Fremen looks: at the end (GameStage 0xC8) the troop leaders keep 0x0F, the chief his own", fremenLook(m4, 0x10) === 0x0f && fremenLook(m4, 0x0f) === 0x0f);
    // A chief: troop 11 at its own sietch, not yours yet.
    const m5 = ms.clone();
    const oxtyn = locations(ms).find((l) => l.name === "Oxtyn-Timin")!;
    m5.set16(4, (oxtyn.kind << 8) | 2);
    m5.set16(6, (oxtyn.n << 8) | 0x80);
    m5.set16(0x114e, oxtyn.ds);
    const s5 = roomSeating(m5);
    ok("seating: a troop not yours yet (+3 ≥ 0x80) is the Fremen chief, drawn by its troop (11: green)", s5.chief === t11 && !s5.leaders.length && fremenLook(m5, 0x0e, s5) === 0x10 && characterLook(m5, 0x0e).look === 0x10);
    // Entering the room seats them (characters 12–15), the way loc_03093 does before DS:0x12.
    m5.set16(0x10b8 + 2, 0);
    m5.set16(0x10c8 + 2, 0x1234);
    markPresent(m5);
    ok(
      "seating: entering puts the chief (14) in your room, the others out of the way (+2 = 0x7F80); DS:0x12 has him",
      m5.u16(0x10b8) === m5.u16(4) && m5.u16(0x10ba) === m5.u16(6) && m5.u16(0x10ca) === 0x7f80 && m5.u16(0x109a) === 0x7f80 && !!(m5.u16(0x12) & (1 << 14)),
      `${m5.u16(0x10b8).toString(16)} ${m5.u16(0x10ba).toString(16)} DS:0x12 ${m5.u16(0x12).toString(16)}`,
    );
    if (existsSync(join(GD, "SIET.SAL")) && existsSync(join(GD, "SIET1.HSQ")) && existsSync(join(GD, "PERS.HSQ"))) {
      const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
      markPresent(m3);
      const sc = (await renderScene(m3, files))!;
      const looks = sc.figures.map((f) => f.look).sort((a, b) => a - b);
      const green = sc.figures.find((f) => f.look === 0x10);
      let greens = 0;
      for (const i of green?.pix ?? []) {
        const c = sc.palette.get(sc.index[i]) ?? [0, 0, 0];
        if (c[1] > c[0] + 40 && c[1] > c[2] + 40) greens++;
      }
      ok(
        "scene: both troop leaders stand in the sietch room, the second in green (PERS 0x20/0x21 in SIET1.HSQ's greens)",
        looks.join() === "15,16" && !!green && green.owner === 0x10 && greens > (green?.pix.length ?? 0) * 0.5,
        `looks ${looks.join()} green pixels ${greens}/${green?.pix.length}`,
      );
    }
  } else skip("walk & talk", "needs Stilgar.SAV and gamedata");

  // Dialogue numbering: conditions and phrases count from 1; entries from 48 speak from PHRASE…2.
  const dlgPath = join(GD, "DIALOGUE.HSQ");
  if (existsSync(dlgPath)) {
    const dlg = loadDialogue(read(dlgPath));
    const r = dlg.entries[1].records[0];
    ok("dialogue: entry 1 line 0 is condition 1, phrase 1 of PHRASE…1", conditEntry(r) === 0 && phraseRef(dlg, 1, r).part === 1 && phraseRef(dlg, 1, r).index === 0);
    ok("dialogue: entry 122 speaks from PHRASE…2", phrasePart(dlg, 122) === 2 && phraseSibling("PHRASE31.HSQ") === "PHRASE32.HSQ");
  }
  const fake = new Uint8Array(6 + 0x567a);
  const m = new GameMemory(fake);
  m.set16(0x11eb + 2, 2);
  m.set8(0x3c, 42);
  const strs = { command: { entries: [{ raw: Uint8Array.from([0x41, 0xff]) }, { raw: Uint8Array.from([0x42, 0x43, 0xff]) }] } };
  const txt = formatString(Uint8Array.from([0x20, 0x81, 0x2d, 0x91, 0x3c, 0x80, 0x00, 0x01, 0xa5, 0xd2, 0x07, 0x21, 0xff]), m, strs);
  ok("text: codes 0x80/0x81/0x91 filled in, font codes skipped", txt === "BC-42A!", txt);
}

// Map and travel (engine/travel.ts): the map lookup, steering and flying, and pack places.
console.log("\nMap and travel:");
{
  const mapPath = join(GD, "MAP.HSQ");
  const tabPath = join(GD, "TABLAT.BIN");
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  if (existsSync(mapPath) && existsSync(tabPath) && existsSync(join(GD, "CONDIT.HSQ")) && savs.length) {
    const mapBytes = decodeMap(read(mapPath));
    const tab = read(tabPath);
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      return { mem, map, ctx: makeCtx(cf, mem) };
    };
    let cells = 0;
    let snapped = 0;
    let total = 0;
    for (const f of savs) {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const map = new WorldMap(mapBytes, tab);
      for (const l of locations(mem)) {
        total++;
        if (map.cell(mem.u16(l.ds + 2), mem.u16(l.ds + 4)) === mem.u16(l.ds + 6)) cells++;
        if (map.snap(mem.u16(l.ds + 2), mem.u16(l.ds + 4)) === mem.u16(l.ds + 2)) snapped++;
      }
    }
    ok("map_func: every location's +6 is the map cell of its +2/+4 (210 in 3 saves)", cells === total && total === 70 * savs.length, `${cells}/${total}`);
    ok("loc_0B5C5: every location's longitude is its cell's start, as start-up leaves it", snapped === total, `${snapped}/${total}`);
    const wm = new WorldMap(mapBytes, tab);
    ok("step table DS:0x4880: 0x10000 / row length, rounded (165 at the equator, 10923 at ±98)", wm.stepTable.length === 99 && wm.stepTable[0] === 165 && wm.stepTable[98] === 10923, `${wm.stepTable[0]} ${wm.stepTable[98]}`);
    ok(
      "loc_05133: heading east 0x40, west 0xC0, south 0x80, north 0, none when there",
      headingTo(0, 0, 1000, 0) === 0x40 && headingTo(0, 0, 0xfc18, 0) === 0xc0 && headingTo(0, 0, 0, 10) === 0x80 && headingTo(0, 0, 0, -10) === 0 && headingTo(5, 5, 5, 5) === null,
    );
    let vec = 0;
    for (let a = 0; a < 256; a++) {
      const v = headingVector(a);
      const back = headingTo(0, 0, v.dx * 256, v.bx);
      if ((Math.abs(v.dx) === 32 || Math.abs(v.bx) === 32) && Math.abs(v.dx) <= 32 && Math.abs(v.bx) <= 32 && back !== null && Math.abs(((back - a + 128) & 0xff) - 128) <= 1) vec++;
    }
    ok("loc_05198: every heading's direction points back along it", vec === 256, `${vec}/256`);

    // Fly from the sample save's location to every place on the map.
    let arrived = 0;
    let right = 0;
    let tries = 0;
    for (const f of savs)
    for (const d of destinations(fresh(f).mem)) {
      tries++;
      const { mem, map, ctx } = fresh(f);
      const from = location(mem, place(mem).location)!;
      const oFrom = mem.u8(from.ds + 0x15);
      const oTo = mem.u8(d.ds + 0x15);
      const t0 = mem.u16(2);
      mem.set8(0xfd8 + 0x0f, mem.u8(0xfd8 + 0x0f) | 0x40);
      const fl = takeOff(ctx, map, location(mem, d.n)!);
      if (d.kind >= 0x28 && !(d.status & 8)) {
        // a Harkonnen fortress: they warn you over their zone and shoot you down (loc_04182), or shoot you at the door
        for (let k = 0; k < 40 && !gameEnd(mem) && !fl.arrived; k++) fly(ctx, map, fl, 400);
        if (gameEnd(mem) === 2 || gameEnd(mem) === 4) {
          arrived++;
          right++;
        }
        continue;
      }
      if (!fly(ctx, map, fl, 400)) continue;
      arrived++;
      const p = place(mem);
      // companions along may spot a place on the way and take you there (loc_04101)
      const to = fl.spotted.at(-1) ?? d;
      if (to !== d) {
        if (p.location === to.n && p.room === 1) right++;
        continue;
      }
      // troops the hourly update brought in meanwhile bring their ornithopters (loc_07F5F)
      const brought = (ds: number) =>
        (fl.events ?? []).filter((e) => e.kind === "settled" && e.place === ds && mem.u8(troopDs(e.troop) + 0x19) & 0x40).length;
      if (
        p.inside && p.room === 1 && p.location === d.n && p.kind === mem.u8(d.ds + 8) && mem.u8(8) === p.kind && mem.u8(9) === d.n &&
        mem.u8(from.ds + 0x15) === oFrom - 1 + brought(from.ds) && mem.u8(d.ds + 0x15) === oTo + 1 + brought(d.ds) && mem.u16(2) - t0 === Math.floor(fl.steps / 16) &&
        mem.u16(0xfd8) === mem.u16(4) && mem.u16(0xfda) === mem.u16(6) && mem.u8(0x11c9) === 0 && mem.u16(0x114e) === d.ds
      )
        right++;
    }
    ok("flying: from each save's location, every place on its map is reached", arrived === tries && tries > 20, `${arrived}/${tries}`);
    ok("landing: room 1 of the place, DS:8/9, an hour every 16 steps, the ornithopter moves, followers come along", right === tries, `${right}/${tries}`);

    {
      const { mem } = fresh(savs[0]);
      const here = location(mem, place(mem).location)!;
      const yes = canTakeOrnithopter(mem).ok;
      mem.set8(here.ds + 0x15, 0);
      const no = canTakeOrnithopter(mem);
      ok("TAKE AN ORNITHOPTER: offered with a free ornithopter, not without", yes && !no.ok);
    }
    {
      // With someone along, an undiscovered place ahead is spotted and flown to (loc_04101).
      const { mem, map, ctx } = fresh(savs[0]);
      const hidden = locations(mem).find((l) => l.status & 0x80 && l.kind < 0x28);
      if (hidden) {
        mem.set8(hidden.ds + 0x0b, 0);
        mem.set16(0x10, 1);
        const fl = takeOff(ctx, map, hidden);
        const done = fly(ctx, map, fl, 600);
        ok(`spotting: flying with someone, ${hidden.name} is found and reached`, done && !(mem.u8(hidden.ds + 0x0a) & 0x80) && place(mem).location === hidden.n && fl.notes.some((n) => n.text.includes("spot")));
      } else skip("spotting", "no hidden place in the save");
    }
    {
      // Places from a pack: on the map, flown to, walked into; the save is untouched.
      const { mem, map, ctx } = fresh(savs[0]);
      const sav = new DuneSave(read(savs[0]));
      const here = location(mem, place(mem).location)!;
      const lon = mem.u16(here.ds + 2);
      const lat = (mem.u16(here.ds + 4) << 16) >> 16;
      const parsed = parsePlaces(
        JSON.stringify({ places: [{ name: "Oasis", lon: lon + 4000, lat: lat + 6, like: here.name, found: "start", ornithopters: 2 }, { name: "Clash", lon, lat }, { name: "Bad" }] }),
      );
      const problems = [...parsed.problems, ...installPlaces(mem, map, parsed.places)];
      const oasis = locations(mem).find((l) => l.name === "Oasis");
      ok("pack places: installed as location 160, a clash and a missing position reported", !!oasis && oasis.n === 160 && problems.length === 2 && destinations(mem).some((l) => l.n === 160), problems.join("; "));
      if (oasis) {
        const fl = takeOff(ctx, map, oasis);
        const done = fly(ctx, map, fl, 400);
        const p = place(mem);
        ok("pack places: flown to and entered like the location they copy", done && p.location === 160 && p.room === 1 && p.kind === here.kind && mem.u8(oasis.ds + 0x15) === 3);
      }
      const m3 = new GameMemory(sav.data);
      installPlaces(m3, new WorldMap(mapBytes, tab), parsed.places);
      ok("pack places: not written to the save", eq(sav.serialize(), read(savs[0])));
      ok("pack places: bad JSON is reported", parsePlaces("{").problems.length === 1 && parsePlaces("{}").problems.length === 1);
    }
  } else skip("map and travel", "needs MAP.HSQ, TABLAT.BIN, CONDIT.HSQ and a save");
}

// The desert on foot (engine/desert.ts): out of a place, walking, the sun, collapsing, waiting.
console.log("\nThe desert on foot:");
{
  const mapPath = join(GD, "MAP.HSQ");
  const tabPath = join(GD, "TABLAT.BIN");
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  if (existsSync(mapPath) && existsSync(tabPath) && existsSync(join(GD, "CONDIT.HSQ")) && savs.length) {
    const mapBytes = decodeMap(read(mapPath));
    const tab = read(tabPath);
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      return { mem, map, ctx: makeCtx(cf, mem) };
    };
    /** stand in location `l`'s first room */
    const standAt = (mem: GameMemory, l: { n: number; ds: number }) => {
      mem.set16(4, (mem.u8(l.ds + 8) << 8) | 1);
      mem.set16(6, (l.n << 8) | 0x80);
      mem.set16(0x114e, l.ds);
      mem.set16(0x1150, l.ds);
      mem.set8(8, mem.u8(l.ds + 8));
      mem.set8(9, l.n);
    };
    const opposite = { 1: 3, 2: 4, 3: 1, 4: 2 } as const;

    // loc_0B5CF: the fraction carries into the latitude, the longitude moves by one.
    const f1 = footStep(1000, 10, 0x0100);
    const f2 = footStep(1000, 10, 0xff00);
    const f3 = footStep(1000, 0xff00 | 9, 0x0100);
    const f4 = footStep(1000, 0xff00 | 0x61, 0x0100);
    const f5 = footStep(0, 10, 0x00ff);
    ok(
      "loc_0B5CF: south adds to the fraction, north from 0 is a row up at 0xFF, the fraction carries, ±0x61 holds, west wraps",
      f1.bx === 0x010a && f1.dx === 1000 && f2.bx === 0xff09 && f3.bx === 10 && f4.bx === (0xff00 | 0x61) && f5.dx === 0xffff && footStep(1000, 10, 1).dx === 1001,
    );

    // Out through every first room's desert exit of every place, and back the way you came.
    let tries = 0;
    let back = 0;
    let outside = 0;
    for (const f of savs) {
      const { mem, map, ctx } = fresh(f);
      for (const l of locations(mem)) {
        const rec = roomRecord(mem, mem.u8(l.ds + 8), 1);
        if (!rec) continue;
        for (let d = 1; d <= 4; d++) {
          const exit = rec[d];
          if (exit < 0xfc) continue;
          standAt(mem, l);
          const w = newDesertWalk();
          const out = stepOut(ctx, map, exit, w);
          tries++;
          if (out && !out.entered && onFoot(mem) && mem.u8(8) === 0xff && mem.u16(0x114e) === 0) outside++;
          const dir = (-exit & 0xff) as 1 | 2 | 3 | 4;
          const r = walkDesert(ctx, map, opposite[dir], w);
          const p = place(mem);
          if (r?.entered?.n === l.n && p.inside && p.location === l.n && p.room === 1 && mem.u16(0x1150) === l.ds) back++;
        }
      }
    }
    ok("loc_03FD2: every desert exit of every first room takes you out on foot", tries > 0 && outside === tries, `${outside}/${tries}`);
    ok("loc_04002: one step back the way you came and you're in the place's first room again", back === tries, `${back}/${tries}`);

    // What you see (loc_0380C): the sietch further and further away going south, then dunes.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const sietch = locations(mem).find((l) => l.kind < 0x20 && roomRecord(mem, l.kind, 1)?.[3] === 0xfd)!;
      standAt(mem, sietch);
      const w = newDesertWalk();
      stepOut(ctx, map, 0xfd, w);
      const views = [desertView(mem, map).file];
      for (let i = 0; i < 4; i++) {
        walkDesert(ctx, map, 3, w);
        views.push(desertView(mem, map).file);
      }
      ok("loc_0380C: walking south from a sietch shows DS1..DS4, then dunes", views.slice(0, 4).join() === "DS1.HSQ,DS2.HSQ,DS3.HSQ,DS4.HSQ" && /^DN\d\d\.HSQ$/.test(views[4]), views.join(" "));
      walkDesert(ctx, map, 2, w);
      const bx = mem.u16(6);
      const key = (((((bx & 0xff) << 8) | (bx >> 8)) ^ mem.u16(4)) + 1) & 0xffff;
      const plain = desertView(mem, map);
      mem.set8(sietch.ds + 0x0a, mem.u8(sietch.ds + 0x0a) | 1);
      const green = desertView(mem, map);
      ok(
        "loc_0384A: dunes DN20 + key mod 19, green VG01 + key mod 10 when the last place is green",
        plain.file === `DN${20 + (key % 19)}.HSQ` && green.green && green.file === `VG${String(1 + (key % 10)).padStart(2, "0")}.HSQ`,
        `${plain.file} ${green.file}`,
      );
    }

    // The sun from step 20, every 16 steps; at 68 you collapse and wake up in the last place.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const here = location(mem, place(mem).location)!;
      standAt(mem, here);
      const w = newDesertWalk();
      const t0 = mem.u16(2);
      stepOut(ctx, map, 0xfe, w);
      const suns: string[] = [];
      let r = null;
      let tired = 0;
      for (let i = 0; i < 80 && !r?.rescued; i++) {
        r = walkDesert(ctx, map, 2, w)!;
        if (r.sun) suns.push(`${r.steps}:${r.sun}`);
        if (!r.rescued) tired = Math.max(tired, mem.u8(0xf4));
      }
      const p = place(mem);
      ok("loc_03723: the sun at steps 20, 36, 52 and 68, a little longer each time", suns.join() === "20:1,36:2,52:3,68:4", suns.join());
      ok(
        "@0x3757: at step 68 you collapse, five hours pass, you wake up in the sietch's room 2 (DS:0xE7 = 1)",
        !!r?.rescued && r.rescued.at.n === here.n && r.rescued.room === 2 && p.inside && p.location === here.n && p.room === 2 && mem.u16(2) === t0 + 5 && mem.u8(0xe7) === 1 && w.steps === 0,
        `${p.location} room ${p.room}`,
      );
      ok("@0x3F59: every step outside counts in DS:0xF4, up to 0x14; the collapse's five hours rest it away (loc_01B23: − 1 an hour, 0 under 0x10)", tired === 0x14 && mem.u8(0xf4) === 0, `${tired} → ${mem.u8(0xf4)}`);
      const palace = location(mem, 1)!;
      standAt(mem, palace);
      mem.set16(4, 0x1234);
      mem.set16(6, 5);
      w.steps = 67;
      const pr = walkDesert(ctx, map, 2, w);
      ok("@0x3788: collapsing after leaving the palace, you wake up in its room 10", pr?.rescued?.room === 10 && place(mem).location === 1 && place(mem).room === 10);
    }

    // Followers walk with you; a save made out there opens out there.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const here = location(mem, place(mem).location)!;
      standAt(mem, here);
      const c = 0xfd8 + 16 * 2;
      mem.set8(c + 0x0f, mem.u8(c + 0x0f) | 0x40);
      const w = newDesertWalk();
      stepOut(ctx, map, 0xfd, w);
      walkDesert(ctx, map, 3, w);
      ok("loc_040C3: whoever follows you walks with you", mem.u16(c) === mem.u16(4) && mem.u16(c + 2) === mem.u16(6) && mem.u16(6) >> 8 === 2);
      const again = new GameMemory(new DuneSave(new DuneSave(read(savs[0])).serialize()).data);
      const sav = new DuneSave(read(savs[0]));
      sav.data.set(mem.data);
      const re = new GameMemory(new DuneSave(sav.serialize()).data);
      ok("a save made in the desert opens in the desert, at the same spot", onFoot(re) && re.u16(4) === mem.u16(4) && re.u16(6) === mem.u16(6) && !onFoot(again));
    }

    // Waiting (@0x0F48, @0x0F67).
    {
      const { mem, ctx } = fresh(savs[0]);
      mem.set16(2, 0x45);
      const cmdA = waitCommand(mem).cmd;
      const ev = waitFor(ctx, "evening");
      const evening = mem.u16(2);
      mem.set16(2, 0x4d);
      const cmdB = waitCommand(mem).cmd;
      const mo = waitFor(ctx, "morning");
      ok(
        "WAIT FOR EVENING before hour 11 (to hour 12), WAIT FOR MORNING from then (to hour 0 of the next day)",
        cmdA === 164 && ev.hours === 7 && evening === 0x4c && cmdB === 165 && mo.hours === 3 && mem.u16(2) === 0x50,
      );
    }

    // Longer walks (rebuilt game only): a cell a step, to the next place.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const here = location(mem, place(mem).location)!;
      standAt(mem, here);
      const rules = parseDesertRules('{"cellsPerStep": 1, "collapseAfter": 400}');
      const w = newDesertWalk();
      stepOut(ctx, map, 0xfe, w, rules.rules);
      const target = nearestPlaces(mem, map, 3).find((n) => n.place.n !== here.n)!;
      let entered = null;
      for (let i = 0; i < 200 && !entered; i++) {
        const n = nearestPlaces(mem, map, 70).find((x) => x.place.n === target.place.n)!;
        const dir = ((Math.round((n.heading ?? 0) / 64) & 3) + 1) as 1 | 2 | 3 | 4;
        entered = walkDesert(ctx, map, dir, w, rules.rules)?.entered ?? null;
      }
      ok("WORLD/DESERT.JSON: a cell a step walks you to the next place", rules.problems.length === 0 && entered?.n === target.place.n && place(mem).location === target.place.n, `${target.place.name} ${target.cells} cells ${compass(target.heading)}`);
      const bad = parseDesertRules('{"cellsPerStep": 99, "collapseAfter": "soon"}');
      ok("WORLD/DESERT.JSON: bad values are reported, the original's kept", bad.problems.length === 2 && bad.rules.cellsPerStep === 0 && bad.rules.collapseAfter === 68 && parseDesertRules('{"collapseAfter": null}').rules.collapseAfter === null);
    }
  } else skip("the desert on foot", "needs MAP.HSQ, TABLAT.BIN, CONDIT.HSQ and a save");
}

// The Save editor's troops (codecs/save.ts, tools/save_editor.py): the real layout at DS:0x8AA.
console.log("\nSave editor troops:");
{
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  if (!savs.length) skip("save editor troops", "no .SAV present");
  else {
    // The same troops as the engine reads them, every location's chain included.
    let same = 0;
    let differ = 0;
    for (const f of savs) {
      const sav = new DuneSave(read(f));
      const mem = new GameMemory(sav.data);
      const byId = new Map(allTroops(mem).map((t) => [t.id, t]));
      for (const t of sav.allTroops()) {
        const e = byId.get(t.troop_id);
        if (!e) continue;
        if (e.population === t.population && e.harkonnen === t.harkonnen && e.yours === t.yours && e.location?.n === t.location && e.occupation === t.occupation) same++;
        else differ++;
      }
    }
    ok("Save editor: troops read where the game keeps them (as the engine reads them, every chained troop)", same > 150 && differ === 0, `${same} troops`);
    const s0 = new DuneSave(read(savs[0]));
    const t1 = s0.troop(0);
    ok(
      "Save editor: troop 1 of SampleSave.SAV is the Carthag-Tuek troop, 190 Fremen mining spice; the Harkonnen troops are 27 on, with job 12",
      t1.troop_id === 1 && t1.location_name === "Carthag-Tuek" && t1.population === 190 && t1.job_name === "Spice Mining" && t1.yours &&
        s0.allTroops().filter((t) => t.harkonnen).every((t) => t.troop_id >= 27 && t.job === 12),
      `${t1.location_name} ${t1.population} ${t1.job_name}`,
    );
    // Editing writes the right bytes: population at +0x1A (a byte), job only the low 4 bits of +3.
    const s1 = new DuneSave(read(savs[0]));
    const before = s1.data.slice();
    const harkIdx = s1.allTroops().find((t) => t.harkonnen)!.index;
    s1.setTroopField(0, "population", 222);
    s1.setTroopField(harkIdx, "job", 4);
    s1.setTroopField(0, "equipment", 0x80);
    const changed = [...s1.data.keys()].filter((i) => s1.data[i] !== before[i]);
    const off0 = s1.troopOffset(0);
    const offH = s1.troopOffset(harkIdx);
    const back = new DuneSave(s1.serialize());
    ok(
      "Save editor: an edit changes only its byte (population +0x1A, job keeps the occupation's flags, equipment +0x19), and the save reads back",
      off0 === 0x441f + 0x8aa && changed.length === 3 && changed.includes(off0 + 0x1a) && changed.includes(off0 + 0x19) && changed.includes(offH + 3) &&
        back.troop(0).population === 222 && back.troop(0).equipment_str === "Harvesters" && back.troop(harkIdx).occupation === 0x84,
      changed.map((i) => "0x" + i.toString(16)).join(" "),
    );
    if (PY) {
      try {
        const out = "/tmp/redune_troops.json";
        py(
          `import sys,json,io,contextlib;sys.path.insert(0,'tools')\nfrom save_editor import DuneSave\nr={}\nfor f in ${JSON.stringify(savs)}:\n  with contextlib.redirect_stdout(io.StringIO()): s=DuneSave(f)\n  r[f]=[s.troop(i) for i in range(68)]\nopen(${JSON.stringify(out)},'w').write(json.dumps(r))`,
        );
        const pyT = JSON.parse(new TextDecoder().decode(read(out))) as Record<string, Record<string, unknown>[]>;
        const bad: string[] = [];
        for (const f of savs) {
          const ts = new DuneSave(read(f)).allTroops();
          pyT[f].forEach((p, i) => {
            const t = ts[i] as unknown as Record<string, unknown>;
            const keys = new Set([...Object.keys(p), ...Object.keys(t)]);
            for (const k of keys) if (JSON.stringify(p[k]) !== JSON.stringify(t[k])) bad.push(`${basename(f)} #${i}.${k}: py ${JSON.stringify(p[k])} ts ${JSON.stringify(t[k])}`);
          });
        }
        ok("Save editor: troops match tools/save_editor.py field for field", bad.length === 0, bad.slice(0, 3).join(" | ") || `${savs.length} saves × 68`);
      } catch (e) {
        skip("save editor troops vs Python", String(e));
      }
    }
  }
}

// Meetings in the desert (engine/encounters.ts, rebuilt game only): stray Fremen join the nearest Fremen troop.
console.log("\nMeetings in the desert:");
{
  const mapPath = join(GD, "MAP.HSQ");
  const tabPath = join(GD, "TABLAT.BIN");
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  if (existsSync(mapPath) && existsSync(tabPath) && existsSync(join(GD, "CONDIT.HSQ")) && savs.length) {
    const mapBytes = decodeMap(read(mapPath));
    const tab = read(tabPath);
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = (f: string) => {
      const sav = new DuneSave(read(f));
      const mem = new GameMemory(sav.data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      return { sav, mem, map, ctx: makeCtx(cf, mem) };
    };
    // charisma and companions are tested apart (deeds.ts)
    const ON = parseEventRules('{"strayFremen": {"on": true, "chance": 1, "after": 0}, "charisma": {"water": 0, "passBy": 0}, "companions": false}').rules;
    /** a plain step out there */
    const plain = (steps: number) => ({ entered: null, sun: 0, rescued: null, steps, notes: [] });

    // The troop chains: a location's +9, then +1; each troop's +4 is its location.
    let links = 0;
    let wrong = 0;
    for (const f of savs) {
      const { mem } = fresh(f);
      for (const l of locations(mem)) for (const t of troopsAt(mem, l)) mem.u16(t.ds + 4) === l.ds ? links++ : wrong++;
    }
    ok("troops: every troop in a location's chain points back at it (+4)", links > 150 && wrong === 0, `${links} troops`);

    // DS:0xAA / 0xAC as the game adds them up.
    const totals = savs.map((f) => {
      const { mem } = fresh(f);
      const saved = [mem.u16(0xaa), mem.u16(0xac)];
      const r = refreshPopulations(mem);
      return { f: basename(f), saved, now: [r.yours, r.harkonnen] };
    });
    const exact = totals.filter((t) => t.saved[0] === t.now[0] && t.saved[1] === t.now[1]).length;
    ok("troops: DS:0xAA / DS:0xAC = the results screen's sums (Stilgar.SAV's is stale by the troop that joined since)", exact >= 2 && totals.every((t) => t.saved[1] === t.now[1]), totals.map((t) => `${t.f} ${t.saved}→${t.now}`).join(", "));

    // WORLD/EVENTS.JSON
    const def = parseEventRules("{}");
    const on = parseEventRules('{"strayFremen": {"on": true}}');
    const back = parseEventRules(eventRulesJson(ON));
    const bad = parseEventRules('{"strayFremen": {"on": "yes", "chance": 2, "troops": [80, 20], "colour": 1, "text": {"meet": "", "hello": "x"}}, "worms": {}}');
    ok(
      "WORLD/EVENTS.JSON: on unless turned off, defaults filled in, written back the same, bad values reported (and left at the default)",
      def.rules.strayFremen.on && !parseEventRules('{"strayFremen": {"on": false}}').rules.strayFremen.on && on.rules.strayFremen.on && on.rules.strayFremen.troops[0] === 25 && on.rules.strayFremen.troops[1] === 75 &&
        JSON.stringify(back.rules) === JSON.stringify(ON) && back.problems.length === 0 && bad.problems.length === 7 && bad.rules.strayFremen.on,
      bad.problems.join(" | "),
    );

    // When you meet them.
    {
      const { mem } = fresh(savs[0]);
      setSeed(7);
      const st = newEventState();
      const off = rollEncounter(mem, plain(30), parseEventRules("{}").rules, st);
      const later = parseEventRules('{"strayFremen": {"on": true, "chance": 1, "after": 10}}').rules;
      const early = rollEncounter(mem, plain(9), later, st);
      const sun = rollEncounter(mem, { ...plain(20), sun: 1 }, later, st);
      const met = rollEncounter(mem, plain(10), later, st);
      const again = rollEncounter(mem, plain(11), later, st);
      mem.set16(2, mem.u16(2) + 16);
      const nextDay = rollEncounter(mem, plain(12), later, newEventState());
      const st2 = { lastMet: { strayFremen: mem.u16(2) - 16 }, seen: [] };
      const dayLater = rollEncounter(mem, plain(12), later, st2);
      ok(
        "meetings: off by default, not before the `after`-th step, not with the sun, once a day",
        off === null && early === null && sun === null && met?.stage === "met" && again === null && nextDay !== null && dayLater !== null,
      );
      // How many join, and how often: chance 0.05 over many steps.
      const bonuses: number[] = [];
      for (let i = 0; i < 3000; i++) {
        const e = rollEncounter(mem, plain(50), ON, newEventState());
        if (e?.kind === "strayFremen") bonuses.push(e.bonus);
      }
      let hits = 0;
      const five = parseEventRules('{"strayFremen": {"on": true, "chance": 0.05, "after": 0}}').rules;
      for (let i = 0; i < 4000; i++) if (rollEncounter(mem, plain(50), five, newEventState())) hits++;
      ok(
        "meetings: 25 to 75 join (both ends reached), a 0.05 chance meets about 1 step in 20, 2 to 4 figures",
        Math.min(...bonuses) === 25 && Math.max(...bonuses) === 75 && hits > 120 && hits < 300 &&
          strayFigures(25).length === 2 && strayFigures(50).length === 3 && strayFigures(75).length === 4 &&
          [25, 50, 75].every((b) => new Set(strayFigures(b).map((f) => f.look)).size === 2),
        `${hits} of 4000`,
      );
    }

    // Out of a place, meet them, give water, ACCEPT: the nearest Fremen troop grows, and the save keeps it.
    {
      const { sav, mem, map, ctx } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      const w = newDesertWalk();
      const s1 = stepOut(ctx, map, 0xfe, w)!;
      const e = rollEncounter(mem, { ...s1, steps: 12 }, ON, newEventState()) as StrayEncounter;
      const pick = nearestFremenTroop(mem, map)!;
      const thanks = giveWater(mem, map, e, ON);
      const before = mem.u8(pick.troop.ds + 0x1a);
      const r = acceptJoin(mem, e, ON)!;
      const reread = new GameMemory(new DuneSave(sav.serialize()).data);
      const pos = position(mem);
      const all = allTroops(mem).filter((t) => !t.harkonnen && !(t.occupation & 0x20) && t.population < 255 && t.location!.kind < 0x20 && !(t.location!.status & 0x80));
      ok(
        "stray Fremen: they name the nearest found sietch with a Fremen troop, ACCEPT adds them, the save keeps it, DS:0xAA follows",
        e.stage === "done" && pick.named && thanks.includes(pick.troop.location!.name) && r.before === before && r.added === Math.min(e.bonus, 255 - before) &&
          reread.u8(pick.troop.ds + 0x1a) === r.after && reread.u16(0xaa) === refreshPopulations(reread).yours &&
          all.every((t) => t.id === pick.troop.id || cellsTo(mem, map, t.location!, pos.lon, pos.lat) >= pick.cells),
        `${home.name} → ${pick.troop.location!.name} troop ${pick.troop.id}: ${r.before} → ${r.after} · ${r.text}`,
      );
    }

    // A troop can't grow past 255: a full one is passed over; refusing or walking on changes nothing.
    {
      const { mem, map } = fresh(savs[0]);
      const first = nearestFremenTroop(mem, map)!;
      addPopulation(mem, first.troop, 255);
      const second = nearestFremenTroop(mem, map)!;
      mem.set8(second.troop.ds + 0x1a, 250);
      const e: Encounter = { kind: "strayFremen", stage: "met", bonus: 60, figures: [], troop: null, named: false };
      giveWater(mem, map, e, ON);
      const r = acceptJoin(mem, e, ON)!;
      const snapshot = mem.data.slice();
      const e2: Encounter = { ...e, stage: "met", troop: null };
      giveWater(mem, map, e2, ON);
      const refused = refuseJoin(e2, ON);
      const e3: Encounter = { ...e, stage: "met", troop: null };
      const left = walkOn(e3, ON);
      ok(
        "stray Fremen: a full troop is passed over, at most 255, REFUSE and walking on change nothing",
        second.troop.id !== first.troop.id && e.troop?.id === second.troop.id && r.added === 5 && r.after === 255 &&
          !!refused && !!left && e2.stage === "done" && e3.stage === "done" && mem.data.every((b, i) => b === snapshot[i]),
      );
    }

    // SEND ORNITHOPTERS: two free ones at the sietch you left (one once Paul rides worms), half as many Fremen again.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      stepOut(ctx, map, 0xfe, newDesertWalk());
      const from = leftPlace(mem)!;
      const setOrnis = (n: number) => mem.set8(from.ds + 0x15, n + (mem.u8(from.ds + 0x15) - freeOrnis(mem, from)));
      const mk = (): StrayEncounter => ({ kind: "strayFremen", stage: "met", bonus: 40, figures: [], troop: null, named: false });
      const stage = mem.u8(0x2a);
      mem.set8(0x2a, WORM_STAGE - 1);
      setOrnis(1);
      const one = strayOrniChoice(mem, mk());
      const e1 = mk();
      const no = sendOrnis(mem, map, e1, ON);
      setOrnis(2);
      const two = strayOrniChoice(mem, mk());
      const e2 = mk();
      const said = sendOrnis(mem, map, e2, ON)!;
      const ornisAfter = freeOrnis(mem, from);
      mem.set8(0x2a, WORM_STAGE);
      setOrnis(1);
      const worm = strayOrniChoice(mem, mk());
      mem.set8(0x2a, stage);
      ok(
        `stray Fremen: SEND TWO ORNITHOPTERS needs two free at ${from.name} (one from worm riding), finds half as many again (40 → 60), gives them water, the ornithopters come back`,
        !!one.blocked && one.blocked.includes("only one") && no === null && e1.stage === "met" && e1.bonus === 40 &&
          !two.blocked && two.action === "SEND TWO ORNITHOPTERS" && e2.bonus === 60 && e2.ornis === true && (e2.stage === "offer" || e2.stage === "done") && said.includes("20 more") &&
          ornisAfter === 2 && !worm.blocked && worm.action === "SEND AN ORNITHOPTER",
        `${one.blocked} | ${said}`,
      );
    }

    // The meeting pictures' night colours are softened: EVENT_TINT of the way from the painted pixel to the recoloured one.
    {
      const painted = new Uint8ClampedArray([200, 100, 50, 255, 0, 0, 0, 255]);
      const tinted = new Uint8ClampedArray([100, 0, 150, 255, 255, 255, 255, 255]);
      softenTint(painted, tinted, 0.6);
      const full = new Uint8ClampedArray([1, 2, 3, 255]);
      softenTint(new Uint8ClampedArray([9, 9, 9, 255]), full, 1);
      ok(
        `meeting pictures: the hour's colours softened to ${EVENT_TINT * 100} % (painted + k · (recoloured − painted)), alpha kept; k = 1 leaves them`,
        EVENT_TINT > 0 && EVENT_TINT < 1 && [...tinted].join() === "140,40,110,255,153,153,153,255" && [...full].join() === "1,2,3,255",
        [...tinted].join(),
      );
    }

    // No Fremen troop left anywhere: they thank you and go home.
    {
      const { mem, map } = fresh(savs[0]);
      for (const t of allTroops(mem)) if (!t.harkonnen) mem.set8(t.ds + 0x1a, 255);
      const e: Encounter = { kind: "strayFremen", stage: "met", bonus: 30, figures: [], troop: null, named: false };
      const t = giveWater(mem, map, e, ON);
      ok("stray Fremen: with no troop to join they just thank you", e.stage === "done" && e.troop === null && t === ON.strayFremen.text.thanksAlone && acceptJoin(mem, e, ON) === null);
    }

    // The tracks in the sand and the trader's return are gone: a file that still names them loads without complaint.
    {
      const old = parseEventRules('{"strayFremen": {"on": true}, "tracks": {"on": true, "range": 20}, "traderReturns": {"on": true}, "quests": {"weights": {"tracks": 2, "spiceCache": 0.5}}}');
      const out = JSON.parse(eventRulesJson(old.rules));
      ok(
        "retired meetings (tracks in the sand, the trader's return): ignored in WORLD/EVENTS.JSON and its weights, never written back, not among the meetings",
        old.problems.length === 0 && old.rules.strayFremen.on && old.rules.quests.weights?.spiceCache === 0.5 && !("tracks" in old.rules) && !("traderReturns" in old.rules) &&
          !("tracks" in (old.rules.quests.weights ?? {})) && !("tracks" in out) && !("traderReturns" in out) &&
          RETIRED_KINDS.every((k) => !(EVENT_KINDS as string[]).includes(k)),
        old.problems.join(" | "),
      );
    }
    // The rules' ground truth: the stillsuit maker's line after the stillsuits moves the chapter on (to 0x04), Leto thanks
    // you from 0x04; Paul's reach is 1 at the start (no remote contact) and 30 once Jessica has spoken.
    {
      const dlg = loadDialogue(read(join(GD, "DIALOGUE.HSQ")));
      const maker = dlg.entries[113].records;
      const ph = loadTextTable(read(join(GD, "PHRASE12.HSQ")));
      const said = phraseRef(dlg, 113, maker[2]);
      const reach = savs.map((p) => fresh(p).mem.u16(0x1176));
      const stages = savs.map((p) => fresh(p).mem.u8(0x2a));
      ok(
        "stillsuits from chapter 0x04 (the stillsuit maker: \"Here's some stillsuits\", then action 12, the next chapter); Paul's powers: DS:0x1176 1 → 30",
        STILLSUITS_STAGE === 4 && said.part === 2 && /Here's some stillsuits/.test(ph.entries[said.index]?.text ?? "") && maker[3].actionCode === 12 &&
          reach.every((r, i) => (r >= 2) === telepathy(fresh(savs[i]).mem)) && reach.includes(1) && reach.includes(30) && stages.every((st) => st >= 4) &&
          savs.every((p) => hasStillsuits(fresh(p).mem)),
        `reach ${reach}, stages ${stages.map((x) => x.toString(16))}`,
      );
    }

    // The walk's trail: the place you left, then each step; walking in ends it, stepping out starts a new one.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      const longer = parseDesertRules('{"cellsPerStep": 1, "collapseAfter": 400}').rules;
      const w = newDesertWalk();
      stepOut(ctx, map, 0xfe, w, longer);
      const first = w.trail.slice();
      for (let i = 0; i < 4; i++) walkDesert(ctx, map, 2, w, longer);
      const four = w.trail.length;
      const last = w.trail[w.trail.length - 1];
      ok(
        "desert trail: starts at the place you left, one point a step, the last where you are",
        first.length === 2 && first[0].dx === mem.u16(home.ds + 2) && (first[0].bx & 0xff) === (mem.u16(home.ds + 4) & 0xff) && four === 6 &&
          last.dx === mem.u16(4) && last.bx === mem.u16(6),
        `${four} points`,
      );
    }

    // The mini-map's zooms: you in the middle; the place you left drops off the close view 30 cells away but not the others; all of Dune is the flat map.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      stepOut(ctx, map, 0xfe, newDesertWalk());
      const at0 = miniView(0, mem, map).placeAt(home);
      const near0 = insideView(miniView(0, mem, map), at0);
      const lat = (mem.u16(home.ds + 4) << 16) >> 16;
      moveTo(mem, (mem.u16(home.ds + 2) + Math.round((30 * 0x10000) / map.rowLength(lat))) & 0xffff, lat & 0xff);
      const views = ([0, 1, 2] as const).map((z) => miniView(z, mem, map));
      const you = views.map((v) => v.at(mem.u16(4), mem.u16(6)));
      const homeIn = views.map((v) => insideView(v, v.placeAt(home)));
      // Dune: every known place where the travel map has it, turned so you're in the middle.
      const v2 = views[2];
      const k = MAP_W / FLAT_W;
      let worst = 0;
      for (const l of locations(mem)) {
        const q = mapXY(mem.u16(l.ds + 2), mem.u16(l.ds + 4));
        const [x, y] = v2.placeAt(l);
        const dx = (((q.x * FLAT_W - (mem.u16(4) / 0x10000) * FLAT_W + FLAT_W / 2) % FLAT_W) + FLAT_W) % FLAT_W;
        worst = Math.max(worst, Math.abs(x - dx * k), Math.abs(y - q.y * FLAT_H * k));
      }
      const marks = [
        { p: [10, 10] as [number, number], r: 3, text: "a" },
        { p: [14, 10] as [number, number], r: 3, text: "b" },
      ];
      ok(
        "desert mini-map zooms: you in the middle at every zoom; 30 cells from where you came from it's off the close view only; all of Dune = the travel map's positions",
        near0 && Math.abs(you[0][0] - MAP_W / 2) <= 4 && Math.abs(you[1][0] - MAP_W / 2) < 1e-9 && Math.abs(you[2][0] - MAP_W / 2) < 1e-9 &&
          !homeIn[0] && homeIn[1] && homeIn[2] && v2.height === Math.round(FLAT_H * k) && views[1].height === 168 && worst < 1e-6 &&
          markAt(marks, 13, 10)?.text === "b" && markAt(marks, 9, 11)?.text === "a" && markAt(marks, 40, 40) === null,
        `you at x ${you.map((p) => p[0].toFixed(1))}, home on the map ${homeIn}, Dune ${v2.width}×${v2.height}, off by ${worst.toExponential(1)}`,
      );
    }

    // A pack place found only on foot: never spotted from the air, found by walking onto its cell.
    {
      const flightTo = (onFoot: boolean) => {
        const { mem, map, ctx } = fresh(savs[0]);
        const here = location(mem, place(mem).location)!;
        const lon = mem.u16(here.ds + 2);
        const lat = (mem.u16(here.ds + 4) << 16) >> 16;
        const parsed = parsePlaces(
          JSON.stringify({
            places: [
              { name: "Hidden Oasis", lon: lon + 1500, lat: lat + 2, like: here.name, found: 0, onFoot },
              { name: "Far Oasis", lon: lon + 6000, lat: lat + 8, like: here.name, found: "start" },
            ],
          }),
        );
        installPlaces(mem, map, parsed.places);
        const hidden = locations(mem).find((l) => l.name === "Hidden Oasis")!;
        const far = locations(mem).find((l) => l.name === "Far Oasis")!;
        mem.set16(0x10, 1); // someone with you, who spots places
        const fl = takeOff(ctx, map, far);
        fly(ctx, map, fl, 600);
        return { mem, map, ctx, hidden, spotted: !(mem.u8(hidden.ds + 0x0a) & 0x80) };
      };
      const air = flightTo(false);
      const foot = flightTo(true);
      // Then on foot next to it.
      const { mem, map, ctx, hidden } = foot;
      enterPlace(ctx, locations(mem).find((l) => l.name === "Far Oasis")!);
      moveTo(mem, mem.u16(hidden.ds + 2) - 300, ((mem.u16(hidden.ds + 4) << 16) >> 16) & 0xff);
      const hiddenBefore = !!(mem.u8(hidden.ds + 0x0a) & 0x80);
      const walked = enterAt(ctx, map, mem.u16(hidden.ds + 2), mem.u16(hidden.ds + 4));
      ok(
        "a pack place marked onFoot isn't spotted from the air (the same place is without it); walking onto its cell walks you in and puts it on the map",
        air.spotted && !foot.spotted && foot.mem.extraOnFoot.has(hidden.n) && hiddenBefore && walked?.n === hidden.n && !(mem.u8(hidden.ds + 0x0a) & 0x80) && place(mem).location === hidden.n,
        `from the air: ${air.spotted} / ${foot.spotted}; walked into ${walked?.name}`,
      );
    }

    // Your map on foot (engine/footMap.ts): one square a step, a path from B next to S to a meeting at Q.
    {
      // A step is one square: east +x, south +y, across the latitude's fraction too.
      const lon0 = 0x1234;
      const lat0 = 5;
      const one = [1, 2, 3, 4].map((d) => {
        const r = footStep(lon0, lat0 & 0xff, [0, 0xff00, 0x0001, 0x0100, 0x00ff][d]);
        return stepSquare(r.dx, r.bx, lon0, lat0);
      });
      let at = { dx: lon0, bx: lat0 & 0xff };
      for (let i = 0; i < 300; i++) at = footStep(at.dx, at.bx, 0xff00);
      const north300 = stepSquare(at.dx, at.bx, lon0, lat0);
      ok(
        "your map: a step on foot (loc_0B5CF) is one square, north/east/south/west as SQUARE_DIRS, 300 steps north are 300 squares (the fraction carries)",
        one.every((q, i) => q.x === SQUARE_DIRS[i].x && q.y === SQUARE_DIRS[i].y) && north300.x === 0 && north300.y === -300,
        JSON.stringify(one),
      );

      // Quests: some sietches have them, a new one every few days (each its own pace), never at a village or fortress.
      const Q = { sietches: 0.5, every: [2, 4] as [number, number], near: 4, length: [6, 12] as [number, number], timed: 0, lasts: [1, 2] as [number, number] };
      let withQuests = 0;
      let paceBad = 0;
      const paces = new Set<number>();
      for (let n = 1; n <= 400; n++) {
        let last = questTime({ n, kind: 0 }, 0, Q);
        if (!last) continue;
        withQuests++;
        let from = -1;
        for (let day = 1; day <= 60; day++) {
          const q = questTime({ n, kind: 0 }, day, Q)!;
          if (q.k !== last.k) {
            if (q.k !== last.k + 1 || day !== last.next) paceBad++;
            if (from >= 0) paces.add(day - from);
            from = day;
          } else if (q.next !== last.next) paceBad++;
          if (q.next <= day || q.next - day > 4) paceBad++;
          last = q;
        }
      }
      ok(
        "quests: about half the sietches have them, a new one every 2–4 days (each sietch its own pace), none at a village or fortress",
        withQuests > 400 * 0.4 && withQuests < 400 * 0.6 && paceBad === 0 && paces.size === 3 && [...paces].every((p) => p >= 2 && p <= 4) && questTime({ n: 5, kind: 0x21 }, 3, { ...Q, sietches: 1 }) === null,
        `${withQuests} of 400 sietches have quests, paces ${[...paces].sort()}`,
      );

      // Their paths: B at most `near` squares from S in any direction, then on away from S a square a step.
      let bad = 0;
      let far = 0;
      const lengths = new Set<number>();
      const starts = new Set<string>();
      for (let place = 1; place <= 70; place++)
        for (let k = 0; k < 20; k++) {
          const p = layPath(place, k, ["strayFremen", "cistern"], Q);
          const again = layPath(place, k, ["cistern"], Q);
          if (!p || !again || JSON.stringify(p.squares) !== JSON.stringify(again.squares)) {
            bad++;
            continue;
          }
          lengths.add(p.squares.length);
          const keys = new Set(p.squares.map((q) => `${q.x},${q.y}`));
          const b = p.squares[0];
          const off = Math.max(Math.abs(b.x), Math.abs(b.y));
          starts.add(`${b.x},${b.y}`);
          if (off > 2) far++;
          const steps = p.squares.every((q, i) => i === 0 || Math.abs(q.x - p.squares[i - 1].x) + Math.abs(q.y - p.squares[i - 1].y) === 1);
          if (off > 4 || keys.size !== p.squares.length || keys.has("0,0") || !steps || p.squares.length < 6 || p.squares.length > 12) bad++;
        }
      const none = layPath(3, 4, [], Q);
      const close = layPath(3, 4, ["cistern"], { ...Q, near: 1, length: [3, 3] });
      ok(
        "quests: B at most 4 squares from the sietch, any direction (all 80 squares round it), the path a square a step away from it, never crossing itself, 6–12 long, the same whichever meetings are on",
        bad === 0 && lengths.size === 7 && starts.size === 80 && far > 0 && none === null && close?.squares.length === 3 && Math.max(Math.abs(close.squares[0].x), Math.abs(close.squares[0].y)) === 1 && close.kind === "cistern",
        `${starts.size} starting squares, lengths ${[...lengths].sort((a, b) => a - b)}`,
      );
      // which meeting: by weight (the spice cache rarer), never the one before at the same sietch, the same every time it's asked
      {
        const early = ["strayFremen", "cistern", "spiceCache", "wreck", "scouts", "trader", "deserters"] as const;
        const n: Record<string, number> = {};
        let repeats = 0;
        let tot = 0;
        let same = true;
        for (let place = 0; place < 70; place++) {
          let prev = "";
          for (let k = 0; k < 40; k++) {
            const kind = questKind(place, k, early, DEFAULT_QUESTS)!;
            if (kind === prev) repeats++;
            if (questKind(place, k, early, DEFAULT_QUESTS) !== kind || layPath(place, k, early, DEFAULT_QUESTS)?.kind !== kind) same = false;
            n[kind] = (n[kind] ?? 0) + 1;
            tot++;
            prev = kind;
          }
        }
        const share = (k: string) => (n[k] ?? 0) / tot;
        const others = early.filter((k) => k !== "spiceCache").map(share);
        const off = questKind(3, 5, ["spiceCache", "cistern"], { weights: { spiceCache: 0 } });
        const only = questKind(3, 5, ["spiceCache"], DEFAULT_QUESTS);
        ok(
          "quests: the meeting by weight (the spice cache 0.4, about half as often as each other one), never the same twice running at a sietch, the same each time; weight 0 = never",
          repeats === 0 && same && share("spiceCache") > 0.04 && share("spiceCache") < 0.1 && others.every((x) => x > 0.12 && x < 0.2) && off === "cistern" && only === "spiceCache",
          `${Object.entries(n).map(([k, v]) => `${k} ${((100 * v) / tot).toFixed(1)}%`).join(", ")} repeats ${repeats}`,
        );
      }

      // The three levels: no powers (only the squares you stand on), powers (B and the next square when next to them), the Water of Life (B from afar).
      {
        const { mem } = fresh(savs[0]);
        const home = location(mem, place(mem).location)!;
        const path: FootPath<"strayFremen"> = { kind: "strayFremen", squares: [{ x: -1, y: 0 }, { x: -2, y: 0 }, { x: -2, y: 1 }, { x: -3, y: 1 }] };
        const bxOf = (y: number) => ((10 + Math.floor(y / 256)) & 0xff) | ((((y % 256) + 256) % 256) << 8);
        const walker = (sense: boolean, far: boolean) => {
          const fm = newFootMap(home, 1000, 10, 1, path, undefined, sense, far);
          return { fm, go: (x: number, y: number) => footStepTo(fm, (1000 + x) & 0xffff, bxOf(y)) };
        };
        // no powers
        {
          const { fm, go } = walker(false, false);
          go(1, 0);
          const atStart = fm.shown.size;
          go(1, 1);
          go(0, 1);
          go(-1, 1); // next to B and to the third square
          const beside = [squareAt(fm, { x: -1, y: 0 }), squareAt(fm, { x: -2, y: 1 })];
          go(-1, 0); // on B
          const onB = [squareAt(fm, { x: -1, y: 0 }), squareAt(fm, { x: -2, y: 0 })];
          go(-2, 0);
          go(-2, 1);
          const atQ = go(-3, 1);
          ok(
            "your map without Paul's powers: nothing shows of the path until you stand on it (B, each square, Q), the hints say so",
            atStart === 0 && beside[0] === null && beside[1] === null && onB[0] === "B" && onB[1] === null && atQ && squareAt(fm, { x: -3, y: 1 }) === "Q" &&
              fm.shown.size === 4 && footHint(walker(false, false).fm, true).includes("within 4 squares") && footHint(walker(false, false).fm, true).includes("can't sense"),
            `${beside} / ${onB}`,
          );
        }
        // with the powers: X where you've been, B once you're next to it, then each next square from the one before, Q once
        {
          const { fm, go } = walker(true, false);
          go(1, 0);
          go(1, 1);
          const before = knownSquares(fm).map((k) => k.k).sort().join("");
          const hint0 = footHint(fm, true);
          go(0, 1);
          const farB = squareAt(fm, { x: -1, y: 0 });
          go(-1, 1); // next to B and to the path's third square (not the next one: it stays hidden)
          const beside = [squareAt(fm, { x: -1, y: 0 }), squareAt(fm, { x: -2, y: 0 }), squareAt(fm, { x: -2, y: 1 })];
          go(-1, 0); // B
          const onB = [squareAt(fm, { x: -1, y: 0 }), squareAt(fm, { x: -2, y: 0 }), squareAt(fm, { x: -2, y: 1 })];
          go(-2, 0);
          const hint1 = footHint(fm, true);
          const atQ = [go(-2, 1), go(-3, 1)];
          fm.met = true;
          go(-3, 0);
          const backAgain = go(-3, 1);
          ok(
            "your map with Paul's powers: walked squares are X, B shows once you're next to it, the path's next square from the one before (not other path squares next to you), Q comes once; the way back",
            before === "SXX" && hint0.includes("senses B when he's next to it") && farB === null && beside[0] === "B" && beside[1] === null && beside[2] === null &&
              onB[0] === "B" && onB[1] === "-" && onB[2] === null && hint1.includes("Follow") && !atQ[0] && atQ[1] && !backAgain &&
              squareAt(fm, { x: -3, y: 1 }) === "Q" && squareAt(fm, { x: 1, y: 1 }) === "X" && wayBack(fm) === "1 north, 3 east" && footHint(fm, true).includes("done"),
            `${before} / ${beside} / ${onB} / ${atQ} / ${wayBack(fm)}`,
          );
        }
        // after the Water of Life: B from the start
        {
          const { fm } = walker(true, true);
          ok("your map after the Water of Life: B shows from afar, as soon as you're out", fm.shown.has(0) && fm.shown.size === 1 && footHint(fm, true).includes("starts at B"));
        }

        // One way: cutting across a bend loses the trail (no clue, no meeting) until you're back at B.
        {
          // a U: B (1,0), (1,1), (2,1), (2,0) next to B, Q (3,0)
          const u: FootPath<"strayFremen"> = { kind: "strayFremen", squares: [{ x: 1, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 1 }, { x: 2, y: 0 }, { x: 3, y: 0 }] };
          const fm = newFootMap(home, 1000, 10, 1, u, undefined, true);
          const go = (x: number, y: number) => footStepTo(fm, (1000 + x) & 0xffff, bxOf(y));
          go(0, 0);
          go(1, 0); // B
          const clueB = trailClue(fm, false);
          const cut = go(2, 0); // the fourth square, straight from B
          const cutState = [fm.lost, fm.on, squareAt(fm, { x: 2, y: 0 }), trailClue(fm, false)];
          const lostHint = footHint(fm, true);
          go(2, 1); // the third, still lost
          const stillLost = [fm.lost, trailClue(fm, false)];
          go(2, 0);
          const noMeeting = go(3, 0); // Q, off the trail: no meeting
          go(2, 0);
          go(1, 0); // back at B: on the trail again
          const again = [fm.lost, fm.followed] as const;
          go(1, 1);
          const clue1 = trailClue(fm, false);
          go(0, 1); // off the path, onto plain desert: the trail waits
          go(1, 1);
          go(2, 1);
          go(2, 0);
          const meeting = go(3, 0);
          ok(
            "a quest's path goes one way: cutting across a bend loses the trail (plain desert, no clue, no meeting at Q, the hint says go back to B) until you're back at B; stepping off and back on is fine",
            !!clueB && clueB.index === 0 && !cut && cutState[0] === true && cutState[1] === -1 && cutState[2] === "X" && cutState[3] === null && lostHint.includes("lost the trail") &&
              stillLost[0] === true && stillLost[1] === null && !noMeeting && again[0] === false && again[1] >= 0 && clue1?.index === 1 && meeting && fm.on === 4,
            `${cutState} / ${stillLost} / ${again}`,
          );
        }

        // Readings far apart (the Game tab): the squares between are filled in, the way that keeps you on the trail.
        {
          const p2: FootPath<"strayFremen"> = { kind: "strayFremen", squares: [{ x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 1 }] };
          const fm = newFootMap(home, 1000, 10, 1, p2, undefined, true);
          const at = (x: number, y: number, out = false) => footStepTo(fm, (1000 + x) & 0xffff, bxOf(y), out);
          at(2, 0, true); // out of S, first read two squares out: B and the next square
          const first = [fm.walked.has("1,0"), fm.walked.has("2,0"), fm.followed] as const;
          const q = at(3, 1); // two squares on: through (3,0), not (2,1)
          const viaPath = fm.walked.has("3,0") && !fm.walked.has("2,1");
          at(3, 4); // three straight on
          const straight = fm.walked.has("3,2") && fm.walked.has("3,3");
          at(0, -1, true); // out again (back in and out of S): from S, no line across the map
          const fromS = fm.walked.has("0,-1") && !fm.walked.has("2,4") && !fm.walked.has("0,4") && fm.you.x === 0 && fm.you.y === -1;
          ok(
            "your map: steps missed between two readings are filled in (along the path when there is one, straight lines as they are), a walk out starts from S",
            first[0] && first[1] && first[2] === 1 && q && viaPath && straight && fromS && fm.walked.size === 8,
            `${first} / ${[...fm.walked].join(" ")}`,
          );
        }

        // The clues along a path: one per square, the phase's own kinds, neighbours never the same, the same each visit.
        {
          const line: FootPath<"strayFremen"> = { kind: "strayFremen", squares: Array.from({ length: 13 }, (_, i) => ({ x: i + 1, y: 0 })) };
          const walkAlong = (green: boolean, k: number) => {
            const fm = newFootMap(home, 1000, 10, 1, line, { k, next: 2 }, true);
            const got: (TrailClue | null)[] = [];
            for (let x = 0; x <= 13; x++) {
              footStepTo(fm, (1000 + x) & 0xffff, bxOf(0));
              got.push(trailClue(fm, green));
            }
            return got;
          };
          const runs = [0, 1, 2, 3, 4, 5].flatMap((k) => [walkAlong(false, k), walkAlong(true, k)].map((g, i) => ({ green: i === 1, k, g })));
          let wrongKind = 0;
          let sameNext = 0;
          const seen = { dunes: new Set<string>(), green: new Set<string>() };
          for (const r of runs) {
            const clues = r.g.slice(1, 13);
            for (const c of clues) {
              if (!c || c.phase !== (r.green ? "green" : "dunes") || !(TRAIL_CLUES[c.phase] as readonly string[]).includes(c.kind)) wrongKind++;
              else seen[c.phase].add(c.kind);
            }
            for (let i = 1; i < clues.length; i++) if (clues[i]?.kind === clues[i - 1]?.kind) sameNext++;
          }
          const again = walkAlong(false, 2);
          const same = runs.find((r) => !r.green && r.k === 2)!.g.every((c, i) => JSON.stringify(c) === JSON.stringify(again[i]));
          const ends = runs.every((r) => r.g[0] === null && r.g[13] === null && r.g[1]?.index === 0);
          ok(
            "trail clues: each path square has one (none on S or Q), of the dunes' or the green desert's kinds, never twice the same in a row, the same on every visit; every kind turns up",
            wrongKind === 0 && sameNext === 0 && same && ends && seen.dunes.size === TRAIL_CLUES.dunes.length && seen.green.size === TRAIL_CLUES.green.length,
            `${wrongKind} wrong, ${sameNext} repeats, dunes ${[...seen.dunes]}, green ${[...seen.green]}`,
          );
          // where it lies: in the foreground, on the evenest sand among its tries, away from green
          const flat = { data: new Uint8ClampedArray(320 * 152 * 4).fill(200), width: 320, height: 152 };
          for (let y = 0; y < 152; y++) for (let x = 0; x < 160; x++) flat.data.set([30, 150, 40, 255], (y * 320 + x) * 4);
          const places = runs.flatMap((r) => r.g.filter((c): c is TrailClue => !!c)).map((c) => cluePlace(c, flat));
          ok(
            "trail clues: placed in the foreground (rows 118–142, x 64–256), on sand rather than plants, the same spot each time",
            places.every((p) => p.y >= 118 && p.y <= 142 && p.x >= 64 && p.x <= 256 && p.scale > 0.7 && p.scale < 1.3) &&
              places.filter((p) => p.x >= 160 + 22).length > places.length * 0.9 &&
              JSON.stringify(cluePlace(runs[0].g[1]!, flat)) === JSON.stringify(cluePlace(runs[0].g[1]!, flat)),
            `${places.filter((p) => p.x >= 182).length} of ${places.length} on sand`,
          );
        }
      }
    }

    // In a save: out of a sietch, round to B, along its path to Q, the meeting there; done until the next quest comes.
    {
      type Sq = { x: number; y: number };
      const key = (s: Sq) => `${s.x},${s.y}`;
      const routeTo = (from: Sq, to: Sq, blocked: (s: Sq) => boolean): Sq[] => {
        const prev = new Map<string, Sq | null>([[key(from), null]]);
        const queue = [from];
        while (queue.length) {
          const a = queue.shift()!;
          if (a.x === to.x && a.y === to.y) break;
          for (const d of SQUARE_DIRS) {
            const b = { x: a.x + d.x, y: a.y + d.y };
            if (Math.abs(b.x) > 8 || Math.abs(b.y) > 8 || prev.has(key(b)) || (blocked(b) && key(b) !== key(to))) continue;
            prev.set(key(b), a);
            queue.push(b);
          }
        }
        const out: Sq[] = [];
        for (let s: Sq | null | undefined = to; s && key(s) !== key(from); s = prev.get(key(s))) out.unshift(s);
        return out;
      };
      const dirOf = (a: Sq, b: Sq) => (SQUARE_DIRS.findIndex((d) => d.x === b.x - a.x && d.y === b.y - a.y) + 1) as 1 | 2 | 3 | 4;
      const { mem, map, ctx } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      // only the stray Fremen on (which meeting a quest has is questKind's: tested above)
      const offs = EVENT_KINDS.filter((k) => k !== "strayFremen").map((k) => `"${k}": {"on": false}`).join(", ");
      const R = parseEventRules(`{${offs}, "quests": {"sietches": 1, "length": [5, 5], "timed": 0}}`).rules;
      const st = newEventState();
      const maps = new FootMaps<EventKind>();
      const kinds = pathKinds(mem, R, map);
      const outside = maps.at(mem, kinds, R.quests, map);
      const w = newDesertWalk();
      stepOut(ctx, map, 0xff, w);
      const fm = maps.at(mem, kinds, R.quests, map)!;
      footStepTo(fm, mem.u16(4), mem.u16(6));
      const sq = fm.path!.squares;
      const b = sq[0];
      const route = routeTo(fm.you, b, (s) => (!s.x && !s.y) || sq.slice(1).some((q) => q.x === s.x && q.y === s.y));
      const arrived: boolean[] = [];
      let at: Sq = fm.you;
      for (const s of [...route, ...sq.slice(1)]) {
        walkDesert(ctx, map, dirOf(at, s), w);
        arrived.push(footStepTo(fm, mem.u16(4), mem.u16(6)));
        at = s;
      }
      fm.met = true;
      const e = pathEncounter(mem, fm.path!.kind, R, st, map);
      const sameDay = maps.at(mem, kinds, R.quests, map);
      // an hour earlier (a save from before the meeting): not done, its map drawn again; back to now: done
      const t0 = mem.u16(2);
      mem.set16(2, (t0 - 1) & 0xffff);
      const hourBefore = maps.at(mem, kinds, R.quests, map);
      const doneHourBefore = maps.done.hasBy(`${home.n}:${fm.quest!.k}`, mem.u16(2));
      const metHourBefore = !!hourBefore?.met; // (the same map is marked met again once back)
      mem.set16(2, t0);
      const backNow = maps.at(mem, kinds, R.quests, map);
      const q = fm.quest!;
      const day = gameDay(mem);
      const shiftDays = (n: number) => mem.set16(2, (mem.u16(2) + 16 * n) & 0xffff);
      let doneNextDay: boolean | null = null;
      if (q.next - day > 1) {
        shiftDays(1);
        doneNextDay = maps.at(mem, kinds, R.quests, map)!.met;
        shiftDays(-1);
      }
      shiftDays(q.next - day);
      const next = maps.at(mem, kinds, R.quests, map)!;
      ok(
        `your map in a save: out of ${home.name}, round to B (${b.x},${b.y}), along the path, Q on the last step, stray Fremen there; done (also the next day; not in a save from an hour before) until the next quest comes, with a new path`,
        outside === null && fm.place.n === home.n && Math.max(Math.abs(b.x), Math.abs(b.y)) <= 4 && arrived.slice(0, -1).every((a) => !a) && arrived[arrived.length - 1] &&
          e?.kind === "strayFremen" && sameDay === fm && maps.done.hasBy(`${home.n}:${q.k}`, mem.u16(2)) && !doneHourBefore && hourBefore !== fm && !metHourBefore && !!backNow?.met && footHint(fm, true).includes("done") && doneNextDay !== false &&
          next !== fm && next.quest?.k === q.k + 1 && !next.met && !!next.path && JSON.stringify(next.path.squares) !== JSON.stringify(sq),
        `route ${route.map(key).join(" ")} then ${sq.slice(1).map(key).join(" ")}; arrived ${arrived}; quest ${q.k} until day ${q.next} (now ${day})`,
      );

      // Ticking a meeting while out there lays the quest's path.
      const f3 = fresh(savs[0]);
      stepOut(f3.ctx, f3.map, 0xfe, newDesertWalk());
      const m3 = new FootMaps<EventKind>();
      const off = m3.at(f3.mem, [], R.quests, f3.map)!;
      const hadNone = off.path === null && !!off.quest && footHint(off, false).includes("No meetings are on");
      const laidNow = m3.at(f3.mem, ["strayFremen"], R.quests, f3.map)!;
      // SampleSave: Paul's reach is still 1 (no powers), so B doesn't show until you stand on it; with the powers, when you're next to it;
      // after the Water of Life (DS:0x0A bit 1), from afar.
      const hiddenB = !telepathy(f3.mem) && !!laidNow.path && !laidNow.shown.has(0) && !laidNow.sense && footHint(laidNow, true).includes("can't sense");
      f3.mem.set16(0x1176, 30);
      const sensing = m3.at(f3.mem, ["strayFremen"], R.quests, f3.map)!;
      const bNear = Math.abs(sensing.path!.squares[0].x - sensing.you.x) + Math.abs(sensing.path!.squares[0].y - sensing.you.y) <= 1;
      const sensedB = sensing.shown.has(0) === bNear && footHint(sensing, true).includes(bNear ? "starts at B" : "senses B when he's next to it");
      f3.mem.set8(0x0a, f3.mem.u8(0x0a) | 2);
      const water = m3.at(f3.mem, ["strayFremen"], R.quests, f3.map)!;
      ok(
        "your map: no path while no meeting is on; ticking one lays the quest's path; B hidden without Paul's powers, with them only when you're next to it, from afar after the Water of Life (same map)",
        hadNone && laidNow === off && hiddenB && sensing === off && sensing.sense && sensedB && water === off && water.far && water.shown.has(0) && footHint(water, true).includes("starts at B"),
      );

      // No quests before the stillsuits (chapter 0x04): the map is there, with nothing on it; from 0x04 on the quest comes.
      {
        const f4 = fresh(savs[0]);
        const out50 = { entered: null, sun: 0, rescued: null, steps: 50, notes: [] };
        f4.mem.set8(0x2a, STILLSUITS_STAGE - 1);
        stepOut(f4.ctx, f4.map, 0xfe, newDesertWalk());
        const m4 = new FootMaps<EventKind>();
        const early = m4.at(f4.mem, ["strayFremen"], R.quests, f4.map)!;
        const list = questsUp(f4.mem, R.quests);
        const rolled = rollEncounter(f4.mem, out50, parseEventRules('{"strayFremen": {"chance": 1, "after": 0}}').rules, newEventState());
        f4.mem.set8(0x2a, STILLSUITS_STAGE);
        const now = m4.at(f4.mem, ["strayFremen"], R.quests, f4.map)!;
        const rolledNow = rollEncounter(f4.mem, out50, parseEventRules('{"strayFremen": {"chance": 1, "after": 0}}').rules, newEventState());
        ok(
          "no meetings before the stillsuits: no quest or path (the map says why), none listed, none by chance; from chapter 0x04 the quest and the meetings come",
          early.waiting && early.path === null && early.quest === null && footHint(early, true).includes("stillsuits") && list.length === 0 && rolled === null &&
            now !== early && !now.waiting && !!now.path && rolledNow?.kind === "strayFremen" && questsUp(f4.mem, R.quests).length > 0,
        );
      }

      // Out of a place without quests: the map says so and names the nearest sietch on your map that has one.
      const f2 = fresh(savs[0]);
      stepOut(f2.ctx, f2.map, 0xff, newDesertWalk());
      const fort = locations(f2.mem).find((l) => !isSietch(l) && !(l.status & 0x80))!;
      f2.mem.set16(0x1150, fort.ds);
      const m2 = new FootMaps<EventKind>();
      const plain = m2.at(f2.mem, ["strayFremen"], R.quests, f2.map)!;
      const up = questsUp(f2.mem, R.quests, m2.done, f2.map);
      const known = locations(f2.mem).filter((l) => isSietch(l) && !(l.status & 0x80));
      ok(
        `your map: out of ${fort.name} (no quests) the map names the nearest sietch with one (${plain.nearest}); the list has every sietch on your map, nearest first`,
        plain.quest === null && plain.path === null && plain.nearest === home.name && footHint(plain, true).includes("has no quests") && footHint(plain, true).includes(home.name) &&
          up.length === known.length && up[0].place.n === home.n && up.every((o, i) => i === 0 || o.cells! >= up[i - 1].cells!),
        `${up.map((o) => `${o.place.name} ${o.cells}`).join(", ")}`,
      );
    }
    {
      const p = parseEventRules('{"quests": {"sietches": 0.25, "every": [3, 5], "near": 2, "length": [3, 8]}}');
      const back = parseEventRules(eventRulesJson(p.rules));
      const bad = parseEventRules('{"quests": {"sietches": 2, "every": [5, 3], "near": 0, "length": [9, 3], "wide": 1}}');
      const legacy = parseEventRules('{"paths": {"chance": 0.5, "length": [4, 9]}}');
      const plain = parseEventRules("{}").rules;
      ok(
        "WORLD/EVENTS.JSON quests: read, written back the same, bad values reported and left at the defaults; an older file's paths length still read; meetings on unless turned off",
        p.rules.quests.sietches === 0.25 && p.rules.quests.every.join() === "3,5" && p.rules.quests.near === 2 && p.rules.quests.length.join() === "3,8" &&
          JSON.stringify(back.rules.quests) === JSON.stringify(p.rules.quests) && back.problems.length === 0 && bad.problems.length === 5 &&
          JSON.stringify(bad.rules.quests) === JSON.stringify(DEFAULT_QUESTS) && legacy.problems.length === 0 && legacy.rules.quests.length.join() === "4,9" &&
          plain.strayFremen.on,
        bad.problems.join(" | "),
      );
      const w = parseEventRules('{"quests": {"weights": {"spiceCache": 0, "cistern": 2.5}}}');
      const wBad = parseEventRules('{"quests": {"weights": {"spiceCache": -1, "dragons": 1}}}');
      const wBack = parseEventRules(eventRulesJson(w.rules));
      ok(
        "WORLD/EVENTS.JSON quests.weights: read (others kept at their defaults), written back, bad ones reported (a negative weight, an unknown meeting)",
        w.problems.length === 0 && w.rules.quests.weights?.spiceCache === 0 && w.rules.quests.weights?.cistern === 2.5 && wBad.problems.length === 2 && wBad.rules.quests.weights?.spiceCache === 0.4 &&
          JSON.stringify(wBack.rules.quests.weights) === JSON.stringify(w.rules.quests.weights) && plain.quests.weights?.spiceCache === 0.4,
        wBad.problems.join(" | "),
      );
    }

    // The finds at a quest's end: a spice cache, a wreck's laser guns, a Harkonnen patrol.
    {
      const { mem, map } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      const R = parseEventRules("{}").rules;
      const st = newEventState();
      setSeed(11);
      const all = pathKinds(mem, R, map);
      const meet = (k: EventKind) => pathEncounter(mem, k, R, st, map, undefined, home);
      // spice: to your stock (DS:0xA0, tens of kg), a whole number of tens; none past 0xFFFF
      const cache = meet("spiceCache")!;
      const spice0 = mem.u16(0xa0);
      const cacheText = isFind(cache) ? takeFind(mem, map, cache, R) : "";
      const spice1 = mem.u16(0xa0);
      const amount = isFind(cache) ? cache.amount : 0;
      mem.set16(0xa0, 0xffff);
      const full = meet("spiceCache")!;
      const fullText = isFind(full) ? takeFind(mem, map, full, R) : "";
      const stillFull = mem.u16(0xa0) === 0xffff;
      mem.set16(0xa0, spice1);
      // the wreck: laser guns and krys knives (items 3 and 2, +0x14 + item) at the sietch you left
      const wreck = meet("wreck")!;
      const guns0 = mem.u8(home.ds + 0x17);
      const krys0 = mem.u8(home.ds + 0x16);
      const wreckText = isFind(wreck) ? takeFind(mem, map, wreck, R) : "";
      const guns1 = mem.u8(home.ds + 0x17);
      const krys1 = mem.u8(home.ds + 0x16);
      // the patrol: from the nearest Harkonnen troop (its choices: the patrol block below)
      const target = nearestHarkonnenTroop(mem, map)!;
      const scouts = meet("scouts")!;
      const walked = meet("wreck")!;
      const walkText = walkOn(walked, R);
      ok(
        `finds: a spice cache (+${amount} kg: ${spice0 * 10} → ${spice1 * 10} kg), a wreck's weapons at ${home.name} (laser guns ${guns0} → ${guns1}, krys knives ${krys0} → ${krys1}), a patrol from the troop at ${target.troop.location?.name}; all three can come, the botanists too (tracks only with a place to lead to)`,
        all.includes("strayFremen") && (["spiceCache", "wreck", "scouts"] as const).every((k) => all.includes(k)) && all.includes("botanists") && isFind(cache) && amount >= 250 && amount <= 750 && amount % 10 === 0 && spice1 === spice0 + amount / 10 &&
          cacheText.includes(`${amount} kg`) && fullText === R.spiceCache.text.nothing && stillFull && isFind(wreck) && wreck.place?.n === home.n &&
          guns1 === guns0 + wreck.amount && krys1 === krys0 + (wreck.krys ?? 0) && wreck.amount + (wreck.krys ?? 0) >= 1 && wreck.amount <= 2 && (wreck.krys ?? 0) <= 2 &&
          wreckText.includes(home.name) && isFind(scouts) && scouts.patrol?.troop === target.troop.id && scouts.amount === scouts.patrol.men &&
          walked.stage === "done" && walkText === R.wreck.text.left && mem.u8(home.ds + 0x17) === guns1,
        `${all} | ${cacheText} | ${wreckText}`,
      );
      // No Harkonnen troop of 21 or more: no patrols.
      const f2 = fresh(savs[0]);
      for (const t of allTroops(f2.mem)) if (t.harkonnen) f2.mem.set8(t.ds + 0x1a, 20);
      const kinds2 = pathKinds(f2.mem, R, f2.map);
      const late = pathEncounter(f2.mem, "scouts", R, st, f2.map, undefined, home);
      const p = parseEventRules('{"spiceCache": {"on": false, "kg": [100, 200]}, "wreck": {"guns": [2, 2], "text": {"left": "Bye."}}, "scouts": {"share": [5, 9]}}');
      const back = parseEventRules(eventRulesJson(p.rules));
      const bad = parseEventRules('{"spiceCache": {"kg": [5, 1]}, "wreck": {"on": 1, "guns": [0, 2], "colour": 1}, "scouts": {"text": {"hi": "x"}}}');
      ok(
        "finds: with no Harkonnen troop over 20 there are no patrols; WORLD/EVENTS.JSON reads and writes them, bad values reported",
        !kinds2.includes("scouts") && kinds2.includes("wreck") && late === null &&
          !p.rules.spiceCache.on && p.rules.spiceCache.amount.join() === "100,200" && p.rules.wreck.amount.join() === "2,2" && p.rules.wreck.text.left === "Bye." &&
          JSON.stringify(p.rules.wreck.loot) === '[{"lasers":2,"krys":0,"percent":100}]' &&
          p.rules.scouts.amount.join() === "5,9" && p.problems.length === 0 && JSON.stringify(back.rules) === JSON.stringify(p.rules) && back.problems.length === 0 &&
          bad.problems.length === 5 && bad.rules.wreck.on && bad.rules.spiceCache.amount.join() === "250,750",
        bad.problems.join(" | "),
      );
      // The Harkonnen patrol: a share of the nearest Harkonnen troop (at most a fifth), three choices, risks and rewards.
      {
        setSeed(5);
        const P = fresh(savs[0]);
        const R2 = parseEventRules('{"companions": false}').rules;
        const at = location(P.mem, place(P.mem).location)!;
        const g = nearestHarkonnenTroop(P.mem, P.map)!.troop;
        const meetP = (m = P) => pathEncounter(m.mem, "scouts", R2, newEventState(), m.map, undefined, at) as FindEncounter;
        const sizes = Array.from({ length: 300 }, () => meetP().patrol!.men);
        const lo = Math.round((g.population * 8) / 100);
        const hi = Math.floor((g.population * 20) / 100);
        ok(
          `the patrol: ${Math.min(...sizes)}–${Math.max(...sizes)} of the ${g.population} at the nearest Harkonnen troop (8–20 %, never above a fifth)`,
          sizes.every((n) => n >= lo && n <= hi) && Math.min(...sizes) <= lo + 2 && Math.max(...sizes) >= hi - 2,
        );
        // SampleSave: troop 1 at Carthag-Tuek (190, army skill 10 = On trial), Paul's powers 1 (not woken)
        const e = meetP();
        const cs = findChoices(P.mem, e, R2);
        const before = P.mem.clone();
        const blockedText = takeFind(P.mem, P.map, e, R2, "powers");
        ok(
          "the patrol's choices: SEND YOUR FREMEN (the troop at the sietch, its skill and the risk), BEND A SOLDIER'S MIND (blocked: no powers yet), STEAL THEIR LASER GUNS; a blocked one changes nothing",
          cs.map((c) => c.id).join() === "fremen,powers,steal" && !cs[0].blocked && cs[0].info.includes("190 Fremen") && cs[0].info.includes("On trial") && cs[0].info.includes("50 %") &&
            !!cs[1].blocked?.includes("haven't woken") && !cs[2].blocked && blockedText.includes("haven't woken") && e.stage === "met" && before.data.every((b, i) => b === P.mem.data[i]),
          cs.map((c) => `${c.action}: ${c.blocked ?? c.info}`).join(" | "),
        );
        // no troop of yours at the sietch: SEND YOUR FREMEN can't be chosen, and says why
        const N = fresh(savs[0]);
        for (const t of troopsAt(N.mem, at)) N.mem.set8(t.ds + 3, N.mem.u8(t.ds + 3) | 0x80);
        const ne = meetP(N);
        const nc = findChoices(N.mem, ne, R2);
        const nt = takeFind(N.mem, N.map, ne, R2, "fremen");
        ok("without a troop of yours at the sietch the Fremen can't be sent (the reason shown)", !!nc[0].blocked?.includes(`no troop of yours at ${at.name}`) && nt.includes(nc[0].blocked!) && ne.stage === "met");
        // the risks: at worst (On trial) 50 % to lose up to half what they lost, half that at Novice, none from Average
        const fights = (skill: number, men: number, n: number) => {
          let lost = 0;
          let most = 0;
          let maxLoss = 0;
          let hurt = 0;
          for (let k = 0; k < n; k++) {
            const m = fresh(savs[0]);
            const t = squadAt(m.mem, at)!;
            m.mem.set8(t.ds + 0x17, skill);
            const ee = meetP(m);
            ee.patrol!.men = men;
            const odds = fightOdds(m.mem, t, ee.patrol!, patrolRules(R2.scouts));
            most = odds.most;
            hurt = odds.hurt;
            const p0 = t.population;
            takeFind(m.mem, m.map, ee, R2, "fremen");
            const d = p0 - m.mem.u8(t.ds + 0x1a);
            if (d > 0) lost++;
            maxLoss = Math.max(maxLoss, d);
          }
          return { rate: lost / n, most, maxLoss, hurt };
        };
        const w0 = fights(10, 30, 300);
        const w1 = fights(20, 30, 300);
        const w2 = fights(40, 30, 100);
        ok(
          `your Fremen's losses: On trial ${Math.round(w0.rate * 100)} % (up to ${w0.maxLoss}, at most ${w0.most} = half of ${w0.hurt}), Novice ${Math.round(w1.rate * 100)} % (up to ${w1.maxLoss} of ${w1.most}), Average ${Math.round(w2.rate * 100)} %`,
          Math.abs(w0.rate - 0.5) < 0.08 && w0.most === 15 && w0.maxLoss <= 15 && w0.maxLoss >= 10 && Math.abs(w1.rate - 0.25) < 0.08 && w1.most === 7 && w1.maxLoss <= 7 && w2.rate === 0 && w2.most === 0,
        );
        // a small troop against a big patrol hurts fewer, and the patrol may hold
        {
          const m = fresh(savs[0]);
          const t = squadAt(m.mem, at)!;
          m.mem.set8(t.ds + 0x1a, 4);
          m.mem.set8(t.ds + 0x17, 0);
          t.population = 4;
          const ee = meetP(m);
          ee.patrol!.men = 30;
          const odds = fightOdds(m.mem, t, ee.patrol!, patrolRules(R2.scouts));
          const info = findChoices(m.mem, ee, R2)[0].info;
          ok(`4 untrained Fremen against 30: ${odds.hurt} hurt, ${odds.breaks} % it breaks, they risk up to ${odds.most} (one always stays)`, odds.hurt === 8 && odds.breaks === 53 && odds.most === 3 && info.includes("They'd hurt 8 of the 30 (53 % it breaks)"));
        }
        // Paul's powers: 0.8 · power/100 of the patrol, ×0.5–1.25, 1 at least, 80 % at most; the Water of Life: 40–80 %
        const sab = (power: number, men: number, n: number) => {
          const out: number[] = [];
          let broke = 0;
          for (let k = 0; k < n; k++) {
            const m = fresh(savs[0]);
            m.mem.set16(0x1176, power);
            const ee = meetP(m);
            ee.patrol!.men = men;
            const txt = takeFind(m.mem, m.map, ee, R2, "powers");
            out.push(Number(/: (\d+) of the/.exec(txt)?.[1] ?? -1));
            if (txt.includes(R2.scouts.text.broke)) broke++;
          }
          return { lo: Math.min(...out), hi: Math.max(...out), broke: broke / n };
        };
        const s30 = sab(30, 40, 200);
        const wol = sab(0xffe2, 40, 200);
        ok(
          `a soldier's mind bent: power 30 hurts ${s30.lo}–${s30.hi} of 40 (broke ${Math.round(s30.broke * 100)} %), after the Water of Life ${wol.lo}–${wol.hi} (broke ${Math.round(wol.broke * 100)} %)`,
          s30.lo >= 5 && s30.hi <= 12 && s30.lo <= 6 && s30.hi >= 11 && wol.lo >= 16 && wol.hi === 32 && wol.broke > 0.9 && s30.broke > 0.2 && s30.broke < 0.8,
        );
        // stealing: 1 or 2 laser guns for the sietch, a sentry sees you 20 % of the time
        {
          let seen = 0;
          const got = new Set<number>();
          for (let k = 0; k < 400; k++) {
            const m = fresh(savs[0]);
            const g0 = m.mem.u8(at.ds + 0x17);
            const txt = takeFind(m.mem, m.map, meetP(m), R2, "steal");
            const d = m.mem.u8(at.ds + 0x17) - g0;
            if (txt === R2.scouts.text.seen) seen++;
            else got.add(d);
          }
          ok(`stealing their laser guns: seen ${Math.round((seen / 4))} % of the time, else ${[...got].sort().join(" or ")} guns`, Math.abs(seen / 400 - 0.2) < 0.06 && [...got].sort().join() === "1,2");
        }
        // a broken patrol's camp: laser guns 25 %, spice 25 %, its ornithopter 15 %, their garrison 25 %, nothing 10 %
        {
          const counts: Record<string, number> = {};
          let garrisonOk = true;
          let untouched = true;
          const n = 600;
          for (let k = 0; k < n; k++) {
            const m = fresh(savs[0]);
            const gg = allTroops(m.mem).find((t) => t.id === g.id)!;
            const p0 = gg.population;
            const ee = meetP(m);
            const txt = takeFind(m.mem, m.map, ee, R2, "fremen");
            const T = R2.scouts.text;
            const kind = txt.includes("laser gun") ? "lasers" : txt.includes("kg of spice") ? "spice" : txt.includes("ornithopter is yours") ? "orni" : txt.includes("men fewer") ? "fortress" : txt.includes(T.none) ? "nothing" : "?";
            counts[kind] = (counts[kind] ?? 0) + 1;
            const p1 = m.mem.u8(gg.ds + 0x1a);
            if (kind === "fortress") garrisonOk &&= p1 === Math.max(10, p0 - ee.patrol!.men) && txt.includes(`${p0} → ${p1}`) && m.mem.u16(0xac) === refreshPopulations(m.mem).harkonnen;
            else untouched &&= p1 === p0;
          }
          const pct = (k: string) => Math.round(((counts[k] ?? 0) * 100) / n);
          ok(
            `a broken patrol's camp: laser guns ${pct("lasers")} %, spice ${pct("spice")} %, the ornithopter ${pct("orni")} %, their garrison ${pct("fortress")} %, nothing ${pct("nothing")} %; the garrison only loses men in that case`,
            Math.abs(pct("lasers") - 25) <= 6 && Math.abs(pct("spice") - 25) <= 6 && Math.abs(pct("orni") - 15) <= 5 && Math.abs(pct("fortress") - 25) <= 6 && Math.abs(pct("nothing") - 10) <= 4 && !counts["?"] && garrisonOk && untouched,
            JSON.stringify(counts),
          );
        }
        // EVENTS.JSON: share, safeAt, risk, seen, rewards; an older file's "men" is reported
        const pj = parseEventRules('{"scouts": {"share": [10, 15], "safeAt": 3, "risk": [40, 30], "seen": 5, "rewards": {"orni": 50, "nothing": 50}, "text": {"done": "Old line."}}}');
        const pback = parseEventRules(eventRulesJson(pj.rules));
        const old = parseEventRules('{"scouts": {"men": [10, 30]}}');
        const badp = parseEventRules('{"scouts": {"share": [5, 30], "safeAt": 9, "risk": [50], "seen": 120, "rewards": {"gold": 10}}}');
        ok(
          "the patrol's settings in WORLD/EVENTS.JSON (read, written back; an older file's men reported, bad values reported)",
          pj.problems.length === 0 && pj.rules.scouts.amount.join() === "10,15" && pj.rules.scouts.safeAt === 3 && pj.rules.scouts.risk.join() === "40,30" && pj.rules.scouts.seen === 5 &&
            JSON.stringify(pj.rules.scouts.rewards) === '{"lasers":0,"spice":0,"orni":50,"fortress":0,"nothing":50}' && pj.rules.scouts.text.fremen === "Old line." &&
            JSON.stringify(pback.rules.scouts) === JSON.stringify(pj.rules.scouts) && pback.problems.length === 0 &&
            old.problems.length === 1 && old.problems[0].includes("no longer used") && old.rules.scouts.amount.join() === "8,20" && badp.problems.length === 5,
          [...old.problems, ...badp.problems].join(" | "),
        );
      }
      // The crashed trader: once Paul can ride a worm; an ornithopter of the sietch you left for 2000–2500 kg, or its Fremen mend his for 500 kg.
      {
        setSeed(9);
        const R3 = parseEventRules("{}").rules;
        const C = fresh(savs[0]);
        const at = location(C.mem, place(C.mem).location)!;
        const stage0 = C.mem.u8(0x2a);
        const before0 = pathKinds(C.mem, R3, C.map).includes("crashedTrader");
        C.mem.set8(0x2a, WORM_STAGE);
        const after0 = pathKinds(C.mem, R3, C.map).includes("crashedTrader");
        const meetC = (m = C) => pathEncounter(m.mem, "crashedTrader", R3, newEventState(), m.map, undefined, at) as FindEncounter;
        const offers = Array.from({ length: 300 }, () => meetC().amount);
        const e = meetC();
        ok(
          `the crashed trader: only from GameStage 0x4F (Paul rides worms; this save is at 0x${stage0.toString(16)}), offers ${Math.min(...offers)}–${Math.max(...offers)} kg in tens, the trader beside his ornithopter`,
          !before0 && after0 && stage0 < WORM_STAGE && offers.every((n) => n >= 2000 && n <= 2500 && n % 10 === 0) && Math.min(...offers) <= 2020 && Math.max(...offers) >= 2480 &&
            e.place?.n === at.n && e.figures.length === 1 && e.figures[0].look === 0x0d && e.ornis?.length === 1 && e.ornis[0].x === CRASH_ORNI.x && meetText(e, R3).includes(`${e.amount.toLocaleString("en")} kg of spice`),
          meetText(e, R3),
        );
        // the choices: an ornithopter only if one at the sietch is free of its troops; the repair only with a troop of yours there
        const t = squadAt(C.mem, at)!;
        C.mem.set8(at.ds + 0x15, 0);
        const none = findChoices(C.mem, e, R3);
        C.mem.set8(at.ds + 0x15, 1);
        C.mem.set8(t.ds + 0x19, C.mem.u8(t.ds + 0x19) | 0x40);
        const used = findChoices(C.mem, e, R3);
        const usedFree = freeOrnis(C.mem, at);
        C.mem.set8(at.ds + 0x15, 3);
        const ok3 = findChoices(C.mem, e, R3);
        const spice0 = C.mem.u16(0xa0);
        const blockedRepair = (() => {
          const N = fresh(savs[0]);
          for (const tr of troopsAt(N.mem, at)) N.mem.set8(tr.ds + 3, N.mem.u8(tr.ds + 3) | 0x80);
          return findChoices(N.mem, meetC(N), R3)[1];
        })();
        const text = takeFind(C.mem, C.map, e, R3, "orni");
        ok(
          `the trader's choices: ${none[0].blocked} · ${used[0].blocked} · ${ok3[0].info}; ${blockedRepair.blocked}; giving one: +0x15 3 → ${C.mem.u8(at.ds + 0x15)}, spice ${spice0 * 10} → ${C.mem.u16(0xa0) * 10} kg`,
          none.map((c) => c.id).join() === "orni,repair" && none[0].blocked === `no ornithopter at ${at.name}` && !!used[0].blocked?.includes("used by its troops") && usedFree === 0 &&
            !ok3[0].blocked && ok3[0].info.includes("one of the 2 free") && !ok3[1].blocked && ok3[1].info.includes("500 kg") && blockedRepair.blocked === `no troop of yours at ${at.name} to send` &&
            C.mem.u8(at.ds + 0x15) === 2 && C.mem.u16(0xa0) === spice0 + e.amount / 10 && e.stage === "done" && text.includes(`${at.name} (3 → 2 there)`) && text.includes(`${e.amount.toLocaleString("en")} kg`),
          text,
        );
        // the repair: 500 kg, no ornithopter given; a full stock takes what fits
        const M = fresh(savs[0]);
        M.mem.set8(0x2a, WORM_STAGE);
        const em = meetC(M);
        const o0 = M.mem.u8(at.ds + 0x15);
        const s0 = M.mem.u16(0xa0);
        const rt = takeFind(M.mem, M.map, em, R3, "repair");
        const F = fresh(savs[0]);
        F.mem.set8(at.ds + 0x15, 1);
        F.mem.set16(0xa0, 0xffff - 10);
        const ef = meetC(F);
        const ft = takeFind(F.mem, F.map, ef, R3, "orni");
        const cj = parseEventRules('{"crashedTrader": {"spice": [1000, 1200], "repair": 300, "text": {"left": "Bye."}}}');
        const cback = parseEventRules(eventRulesJson(cj.rules));
        const cbad = parseEventRules('{"crashedTrader": {"spice": [0, 1], "repair": 5, "wings": 2}}');
        ok(
          `the repair: ${rt} · a full stock: ${ft} · WORLD/EVENTS.JSON spice/repair read and written back, bad values reported`,
          M.mem.u8(at.ds + 0x15) === o0 && M.mem.u16(0xa0) === s0 + 50 && rt.includes("500 kg") && em.stage === "done" &&
            F.mem.u16(0xa0) === 0xffff && ft.includes("100 kg") && F.mem.u8(at.ds + 0x15) === 0 &&
            cj.problems.length === 0 && cj.rules.crashedTrader.amount.join() === "1000,1200" && cj.rules.crashedTrader.repair === 300 && cj.rules.crashedTrader.text.left === "Bye." &&
            JSON.stringify(cback.rules.crashedTrader) === JSON.stringify(cj.rules.crashedTrader) && cbad.problems.length === 3,
          cbad.problems.join(" | "),
        );
      }
      // The Reverend Mothers' test: once Paul's powers have woken; a question of Fremen lore, power ± 1–10 (never below 2).
      {
        setSeed(13);
        const R4 = parseEventRules("{}").rules;
        const T = fresh(savs[0]);
        const at = location(T.mem, place(T.mem).location)!;
        const noPowers = pathKinds(T.mem, R4, T.map).includes("reverendMothers");
        T.mem.set16(0x1176, 30);
        const withPowers = pathKinds(T.mem, R4, T.map).includes("reverendMothers");
        const meetT = (m = T) => pathEncounter(m.mem, "reverendMothers", R4, newEventState(), m.map, undefined, at) as FindEncounter;
        const e = meetT();
        const first = findChoices(T.mem, e, R4);
        const snap = T.mem.clone();
        const asked = takeFind(T.mem, T.map, e, R4, "test");
        const answers = findChoices(T.mem, e, R4);
        const unchanged = snap.data.every((b, i) => b === T.mem.data[i]);
        const p0 = T.mem.u16(0x1176);
        const said = takeFind(T.mem, T.map, e, R4, `answer${e.trial!.right}` as never);
        const p1 = T.mem.u16(0x1176);
        ok(
          `the Reverend Mothers: only with Paul's powers (${noPowers} → ${withPowers}), in the cave (${e.view}), three women; FACE THEIR TEST / REFUSE, then "${e.trial!.q}" ${answers.map((c) => c.action).join(" / ")}; right: power ${p0} → ${p1}`,
          !noPowers && withPowers && e.view === MOTHERS_VIEW && e.figures.length === 3 && e.figures.every((f) => f.look === 0x08) &&
            first.map((c) => c.id).join() === "test,decline" && first[0].info.includes("power 30") && e.stage === "done" && unchanged && asked.includes(e.trial!.q) &&
            answers.length === 3 && answers.every((c, i) => c.id === `answer${i}` && c.action === e.trial!.answers[i].toUpperCase()) &&
            p1 > p0 && p1 <= p0 + 10 && said.includes(`${p0} → ${p1}`),
          asked,
        );
        // refusing changes nothing; a wrong answer costs 1–10, never below 2; both ways 1–10 (a profile can change it)
        const R0 = fresh(savs[0]);
        R0.mem.set16(0x1176, 30);
        const er = meetT(R0);
        const rs = R0.mem.clone();
        const rt = takeFind(R0.mem, R0.map, er, R4, "decline");
        const gains = new Set<number>();
        const losses = new Set<number>();
        let floor = true;
        const where = [0, 0, 0, 0];
        for (let k = 0; k < 400; k++) {
          const m = fresh(savs[0]);
          const start = k % 2 ? 30 : 5;
          m.mem.set16(0x1176, start);
          const ee = meetT(m);
          where[ee.trial!.right]++;
          takeFind(m.mem, m.map, ee, R4, "test");
          const pick = k % 2 ? ee.trial!.right : (ee.trial!.right + 1) % ee.trial!.answers.length;
          takeFind(m.mem, m.map, ee, R4, `answer${pick}` as never);
          const d = m.mem.u16(0x1176) - start;
          if (k % 2) gains.add(d);
          else {
            losses.add(d);
            floor &&= m.mem.u16(0x1176) >= MIN_POWER;
          }
        }
        const W = fresh(savs[0]);
        W.mem.set16(0x1176, 0xfffa);
        const ew = meetT(W);
        takeFind(W.mem, W.map, ew, R4, "test");
        takeFind(W.mem, W.map, ew, R4, `answer${ew.trial!.right}` as never);
        ok(
          `refusing: "${rt}" (nothing changes); right answers +${Math.min(...gains)}…+${Math.max(...gains)}, wrong ones ${Math.min(...losses)}…${Math.max(...losses)} (from 5: never below ${MIN_POWER}); the right answer first/second/third ${where.slice(0, 3).join("/")}; capped at 0xFFFF`,
          rt === R4.reverendMothers.text.refused && er.stage === "done" && !er.taken && rs.data.every((b, i) => b === R0.mem.data[i]) &&
            Math.min(...gains) === 1 && Math.max(...gains) === 10 && Math.max(...losses) <= -1 && Math.min(...losses) >= -3 && floor && where.slice(0, 3).every((n) => n > 40) && W.mem.u16(0x1176) === 0xffff,
        );
        // the questions: every answer a short menu line; EVENTS.JSON can replace them
        const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
        const widest = Math.max(...TRIAL_QUESTIONS.flatMap((q) => [q.right, ...q.wrong]).map((a) => textWidth(fonts.small, gameCodes(a.toUpperCase()))));
        const qj = parseEventRules('{"reverendMothers": {"power": [2, 5], "questions": [{"q": "What is fear?", "right": "the mind-killer", "wrong": ["a friend"]}]}}');
        const qback = parseEventRules(eventRulesJson(qj.rules));
        const defJson = JSON.parse(eventRulesJson(DEFAULT_EVENTS)).reverendMothers;
        const qbad = parseEventRules('{"reverendMothers": {"power": [0, 5], "questions": [{"q": "Long?", "right": "an answer far too long for a menu line", "wrong": ["no"]}]}}');
        const Q = fresh(savs[0]);
        Q.mem.set16(0x1176, 30);
        const eq = pathEncounter(Q.mem, "reverendMothers", qj.rules, newEventState(), Q.map, undefined, at) as FindEncounter;
        takeFind(Q.mem, Q.map, eq, qj.rules, "test");
        takeFind(Q.mem, Q.map, eq, qj.rules, `answer${1 - eq.trial!.right}` as never);
        ok(
          `the ${TRIAL_QUESTIONS.length} questions: answers at most ${MAX_ANSWER} characters, the widest ${widest} px of the menu's 130; WORLD/EVENTS.JSON questions read, written back (not the default ones), a wrong one's "why" defaults to the answer`,
          TRIAL_QUESTIONS.every((q) => [q.right, ...q.wrong].every((a) => a.length <= MAX_ANSWER) && q.why) && widest <= 125 &&
            qj.problems.length === 0 && qj.rules.reverendMothers.questions.length === 1 && qj.rules.reverendMothers.amount.join() === "2,5" &&
            JSON.stringify(qback.rules.reverendMothers) === JSON.stringify(qj.rules.reverendMothers) && defJson.questions === undefined && defJson.power.join() === "1,10" &&
            eq.trial!.answers.length === 2 && eq.trial!.why === "The answer is the mind-killer." && qbad.problems.length === 2 && qbad.rules.reverendMothers.questions.length === TRIAL_QUESTIONS.length,
          qbad.problems.join(" | "),
        );
      }
      // The Reverend Mothers after the Water of Life (council.ts): no test; RAISE A NEW TROOP once the sietch has a wind-trap,
      // TRAIN THE FREMEN; one a visit, every 2 days. A raised troop is hired through the chief's routine (loc_066CE).
      if (savs[1]) {
        const RC = parseEventRules("{}").rules;
        const drink = (m: ReturnType<typeof fresh>) => {
          m.mem.set8(0x0a, m.mem.u8(0x0a) | 2);
          m.mem.set16(0x1176, 30);
          return m;
        };
        const homeOf = (m: ReturnType<typeof fresh>) => location(m.mem, place(m.mem).location)!;
        const meetC = (m: ReturnType<typeof fresh>, r = RC) => pathEncounter(m.mem, "reverendMothers", r, newEventState(), m.map, undefined, homeOf(m)) as FindEncounter;
        const windtrap = (m: ReturnType<typeof fresh>, on: boolean) => {
          const h = homeOf(m);
          m.mem.set8(h.ds + 0x0a, on ? m.mem.u8(h.ds + 0x0a) | 0x20 : m.mem.u8(h.ds + 0x0a) & ~0x20);
        };
        /** every troop in exactly one place's list, its +4 that place; the gone ones in none */
        const chains = (m: ReturnType<typeof fresh>) => {
          const seen = new Map<number, number>();
          let wrongPlace = 0;
          for (const l of locations(m.mem))
            for (const t of troopsAt(m.mem, l)) {
              seen.set(t.ds, (seen.get(t.ds) ?? 0) + 1);
              if (m.mem.u16(t.ds + 4) !== l.ds) wrongPlace++;
            }
          // the table itself (allTroops reads the lists): records 1–67 with their id, not removed, not on the move (in no list)
          let live = 0;
          for (let id = 1; id <= 67; id++) {
            const t = 0x8aa + 27 * (id - 1);
            if (m.mem.u8(t) === id && m.mem.u16(t + 4) !== GONE && !(m.mem.u8(t + 3) & 0x40)) live++;
          }
          return { listed: seen.size, live, ok: wrongPlace === 0 && [...seen.values()].every((n) => n === 1) && seen.size === live };
        };
        const isHark = (m: ReturnType<typeof fresh>, t: number) => (m.mem.u8(t + 0x10) & 0x80) !== 0;

        // the meeting: no test, two services; without a wind-trap RAISE is dimmed and changes nothing
        setSeed(21);
        const A = drink(fresh(savs[1]));
        const home = homeOf(A);
        windtrap(A, false);
        const ea = meetC(A);
        const ca = findChoices(A.mem, ea, RC);
        const sa = A.mem.clone();
        const ta = takeFind(A.mem, A.map, ea, RC, "raise");
        const plain = drink(fresh(savs[1]));
        plain.mem.set8(0x0a, plain.mem.u8(0x0a) & ~2);
        const before = meetC(plain);
        ok(
          `the Reverend Mothers after the Water of Life at ${home.name}: no test (before it: ${before.trial ? "the test" : "?"}), every service listed: ${ca.map((c) => c.action + (c.blocked ? " (dimmed)" : "")).join(" / ")}; without a wind-trap: "${ta}"`,
          !!ea.council && !ea.trial && ea.view === MOTHERS_VIEW && ea.figures.length === 3 && !!before.trial && !before.council &&
            ca.map((c) => c.id).join() === "raise,train,fedaykin,tau,sight" && !!ca[0].blocked?.includes("wind-trap") && !ca[1].blocked && ca[1].info.includes("army skill") &&
            ta.startsWith("RAISE A NEW TROOP:") && ea.stage === "met" && !ea.taken && sa.data.every((b, i) => b === A.mem.data[i]) &&
            meetText(ea, RC).includes("We test you no more"),
          ca[0].blocked ?? "",
        );

        // a free record (a Harkonnen troop removed): a new Fremen troop at the sietch, hired like the chief's (loc_066CE)
        const B = drink(fresh(savs[1]));
        windtrap(B, true);
        const hk = allTroops(B.mem).find((t) => isHark(B, t.ds) && t.ds !== PROSPECTORS_DS)!;
        removeTroop(B.mem, hk.ds);
        const eb = meetC(B);
        const stilgar = !!eb.council?.stilgar;
        const cb = findChoices(B.mem, eb, RC);
        const n28 = B.mem.u8(0x28);
        const ch = B.mem.u8(0x29);
        const tb = takeFind(B.mem, B.map, eb, RC, "raise");
        const nt = hk.ds;
        const hb = homeOf(B);
        const [lo, hi] = stilgar ? DEFAULT_AFTER_WATER.men.map((n) => Math.min(255, Math.round(n * 1.25))) : DEFAULT_AFTER_WATER.men;
        const chB = chains(B);
        const again = takeFind(B.mem, B.map, eb, RC, "train");
        ok(
          `a free record: troop ${B.mem.u8(nt)} raised at ${hb.name} (${B.mem.u8(nt + 0x1a)} Fremen, ${lo}–${hi}${stilgar ? " with Stilgar" : ""}), job ${B.mem.u8(nt + 3) & 15}; troops working for you ${n28} → ${B.mem.u8(0x28)}, charisma ${ch} → ${B.mem.u8(0x29)}; chains ${chB.listed}/${chB.live}; "${tb}"`,
          !cb[0].blocked && cb[0].info.includes("a new troop") && eb.stage === "done" && !!eb.taken && again === "" &&
            B.mem.u16(nt + 4) === hb.ds && troopsAt(B.mem, hb).some((t) => t.ds === nt) && B.mem.u8(nt + 3) === 2 && !isHark(B, nt) &&
            B.mem.u16(nt + 6) === B.mem.u16(hb.ds + 2) && B.mem.u16(nt + 8) === B.mem.u16(hb.ds + 4) &&
            B.mem.u8(nt + 0x1a) >= lo && B.mem.u8(nt + 0x1a) <= hi && B.mem.u8(nt + 0x19) === 0 &&
            B.mem.u8(nt + 0x15) >= 0x14 && B.mem.u8(nt + 0x15) <= 0x23 && B.mem.u8(nt + 0x17) >= 0x0a && B.mem.u8(nt + 0x17) <= 0x29 &&
            B.mem.u8(0x28) === n28 + 1 && B.mem.u8(0x29) === Math.min(0xff, ch + 1) && chB.ok && tb.includes(`troop ${B.mem.u8(nt)}`),
          tb,
        );

        // a lost troop elsewhere is gathered again at the sietch; with no free record, a troop on your map not working
        // for you yet is called where it is; with none, the Fremen who come join your troop there
        const C = drink(fresh(savs[1]));
        windtrap(C, true);
        const hc = homeOf(C);
        const lostT = allTroops(C.mem).find(
          (t) => !isHark(C, t.ds) && t.ds !== PROSPECTORS_DS && C.mem.u16(t.ds + 4) !== hc.ds && !(C.mem.u8(t.ds + 3) & 0xe0),
        )!;
        C.mem.set8(lostT.ds + 3, C.mem.u8(lostT.ds + 3) | 0x20);
        const pc = raisePlan(C.mem, hc, RC.reverendMothers.afterWater).plan;
        const ec = meetC(C);
        takeFind(C.mem, C.map, ec, RC, "raise");
        const chC = chains(C);

        const D = drink(fresh(savs[1]));
        windtrap(D, true);
        const waiting = locations(D.mem).find((l) => l.kind < 0x28 && l.status & 0x80 && troopsAt(D.mem, l).some((t) => !isHark(D, t.ds) && (D.mem.u8(t.ds + 3) & 0xe0) === 0x80))!;
        const wt = troopsAt(D.mem, waiting).find((t) => !isHark(D, t.ds) && (D.mem.u8(t.ds + 3) & 0xe0) === 0x80)!;
        const reinf = raisePlan(D.mem, homeOf(D), RC.reverendMothers.afterWater).plan;
        const reinfT = reinf ? reinf.t : 0;
        const popBefore = reinf ? D.mem.u8(reinfT + 0x1a) : 0;
        D.mem.set8(waiting.ds + 0x0a, D.mem.u8(waiting.ds + 0x0a) & 0x7f);
        const pd = raisePlan(D.mem, homeOf(D), RC.reverendMothers.afterWater).plan;
        const pop = D.mem.u8(wt.ds + 0x1a);
        const n28d = D.mem.u8(0x28);
        const ed = meetC(D);
        const td = takeFind(D.mem, D.map, ed, RC, "raise");

        const E = drink(fresh(savs[1]));
        windtrap(E, true);
        const ee = meetC(E);
        const te = takeFind(E.mem, E.map, ee, RC, "raise");
        ok(
          `lost troop ${C.mem.u8(lostT.ds)} gathered again at ${hc.name} (${pc?.how}); a waiting troop at ${waiting.name} once found: ${pd?.how}, hired there (${pop} Fremen, troops ${n28d} → ${D.mem.u8(0x28)}); none free: ${reinf?.how}, troop ${reinf ? E.mem.u8(reinfT) : "?"} ${popBefore} → ${E.mem.u8(reinfT + 0x1a)}`,
          pc?.how === "lost" && pc.t === lostT.ds && C.mem.u16(lostT.ds + 4) === hc.ds && C.mem.u8(lostT.ds + 3) === 2 && chC.ok &&
            reinf?.how === "reinforce" && pd?.how === "called" && pd.t === wt.ds && D.mem.u16(wt.ds + 4) === waiting.ds && (D.mem.u8(wt.ds + 3) & 0xef) === 2 &&
            D.mem.u8(wt.ds + 0x1a) === pop && D.mem.u8(0x28) === n28d + 1 && td.includes(waiting.name) &&
            E.mem.u8(reinfT + 0x1a) > popBefore && E.mem.u8(reinfT + 0x1a) <= 255 && E.mem.u8(0x28) === D.mem.u8(0x28) - 1 && te.includes(`${popBefore} → ${E.mem.u8(reinfT + 0x1a)}`),
          te,
        );

        // training: army skill + 4–10 for each of your troops there; nobody to train: dimmed
        const F = drink(fresh(savs[1]));
        const hf = homeOf(F);
        const ts = trainable(F.mem, hf);
        const sk = ts.map((t) => F.mem.u8(t + 0x17));
        const ef = meetC(F);
        const tf = takeFind(F.mem, F.map, ef, RC, "train");
        const gain = ts.map((t, i) => F.mem.u8(t + 0x17) - sk[i]);
        const pg = new Set<number>();
        for (let k = 0; k < 30; k++) {
          const G = drink(fresh(savs[1]));
          const t0 = trainable(G.mem, homeOf(G))[0];
          G.mem.set8(t0 + 0x17, 0x10);
          const out = trainTroops(G.mem, homeOf(G), RC.reverendMothers.afterWater);
          pg.add(out[0].after - out[0].before);
        }
        const H = drink(fresh(savs[1]));
        for (const t of trainable(H.mem, homeOf(H))) H.mem.set8(t + 3, H.mem.u8(t + 3) | 0x40);
        const ch2 = findChoices(H.mem, meetC(H), RC);
        ok(
          `TRAIN THE FREMEN at ${hf.name}: troops ${ts.map((t) => F.mem.u8(t)).join(", ")} +${gain.join(", +")}; 30 times +${Math.min(...pg)}…+${Math.max(...pg)}; nobody there: "${ch2[1].blocked}"`,
          ts.length > 0 && gain.every((g, i) => (g >= 4 && g <= 10) || F.mem.u8(ts[i] + 0x17) === 0xff) && ef.stage === "done" && tf.includes("army skill") &&
            Math.min(...pg) >= 4 && Math.max(...pg) <= 10 && pg.size > 3 &&
            !!ch2[1].blocked?.includes("no troop of yours"),
        );

        // the three rites, at the cave found from this sietch (a spot in the quest log): each on its own clock,
        // dimmed with the reason, the closest place taken (after the Water of Life Paul reaches all of Dune)
        {
          const W = drink(fresh(savs[1]));
          const { mem, map } = W;
          const hw = homeOf(W);
          mem.set8(hw.ds + 0x1b, 100);
          mem.set16(0xa0, 100); // 1,000 kg
          const maps = new FootMaps<EventKind>();
          stepOut(W.ctx, map, 0xff, newDesertWalk());
          const lon = (mem.u16(hw.ds + 2) + 3) & 0xffff;
          const latF = (((mem.u16(hw.ds + 4) & 0xff) << 24) >> 24) * 256 + 2;
          const key = `spot|reverendMothers|${hw.n}|${hw.region}|${lon}|${latF}`;
          maps.done.addAt(key, mem.u16(2));
          const visit = () => {
            const fm = footMapNow(maps, mem, RC, map)!;
            const c = fm.spots.find((x) => x.kind === "reverendMothers")!;
            const got = spotMeeting(mem, map, RC, fm, c);
            const list = got.e ? findChoices(mem, got.e, RC) : [];
            const of = (id: string) => list.find((x) => x.id === id)!;
            const take = (id: FindChoice["id"]) => {
              const text = takeFind(mem, map, got.e!, RC, id);
              spotUse(maps, fm, mem, got.e!);
              return text;
            };
            return { e: got.e, busy: got.busy, of, take };
          };
          const days = (n: number) => mem.set16(2, mem.u16(2) + 16 * n);

          // Fedaykin: only a troop the Sayyadinas trained, for 40 water, skill and motivation to the top
          const v1 = visit();
          const untrained = v1.of("fedaykin").blocked;
          v1.take("train");
          const shut = visit().busy;
          days(2);
          const ids = trainable(mem, hw).map((t) => mem.u8(t));
          mem.set8(hw.ds + 0x1b, 39);
          const thirsty = visit().of("fedaykin").blocked;
          mem.set8(hw.ds + 0x1b, 100);
          const v2 = visit();
          const pf = fedaykinPlan(mem, hw, RC.reverendMothers.afterWater, v2.e!.council!.past).plan!;
          const best = Math.max(...trainable(mem, hw).map((t) => mem.u8(t + 0x17)));
          const infoF = v2.of("fedaykin").info;
          const tf2 = v2.take("fedaykin");
          const sworn = councilPast(mem, maps.done, RC.reverendMothers.afterWater);
          ok(
            `SWEAR IN FEDAYKIN: untrained "${untrained}"; 39 water "${thirsty}"; troop ${pf.id} (${pf.army} → ${mem.u8(pf.t + 0x17)}, motivation ${pf.motivation} → ${mem.u8(pf.t + 0x15)}), water 100 → ${mem.u8(hw.ds + 0x1b)}; "${tf2}"`,
            !!untrained?.includes("TRAIN THE FREMEN first") && !!shut?.includes("in 2 days") && !!thirsty?.includes("takes 40") && thirsty.includes("has 39") &&
              pf.army === best && infoF.includes("3 oaths left") && mem.u8(pf.t + 0x17) === 0x5f && mem.u8(pf.t + 0x15) === 100 && mem.u8(hw.ds + 0x1b) === 60 &&
              sworn.trained.join() === [...ids].sort((a, b) => a - b).join() && sworn.sworn.join() === `${pf.id}` && tf2.includes("Fedaykin") && tf2.includes("(100 → 60)"),
            infoF,
          );
          const three = { ...sworn, sworn: [1, 2, 3] };
          const full = fedaykinPlan(mem, hw, RC.reverendMothers.afterWater, three).blocked;

          // the tau: the closest sietch or fortress with a troop it can lift, 300–600 kg, then 5 days
          days(2);
          const v3 = visit();
          const yours = locations(mem).filter((l) => !(l.status & 0x80) && trainable(mem, l).length > 0);
          const here = trainable(mem, hw);
          for (const t of here) mem.set8(t + 0x15, Math.min(mem.u8(t + 0x15), 60));
          const pt = tauPlan(mem, hw, RC.reverendMothers.afterWater, v3.e!.council!.past).plan!;
          const mot = pt.troops.map((t) => mem.u8(t + 0x15));
          const tt = v3.take("tau");
          const gained = pt.troops.map((t, i) => mem.u8(t + 0x15) - mot[i]);
          const cost = 1000 - mem.u16(0xa0) * 10;
          for (const t of here) mem.set8(t + 0x15, 100);
          const elsewhere = tauPlan(mem, hw, RC.reverendMothers.afterWater, sworn);
          mem.set16(0xa0, 5);
          for (const t of here) mem.set8(t + 0x15, 10);
          const poor = tauPlan(mem, hw, RC.reverendMothers.afterWater, sworn).blocked;
          mem.set16(0xa0, 100);
          days(2);
          const v4 = visit();
          const wait = v4.of("tau").blocked;
          ok(
            `SHARE THE TAU at ${pt.at.name}: ${pt.troops.length} troop(s) +${gained.join(", +")} for ${cost} kg; then "${wait}"; with ${hw.name} full: ${elsewhere.plan?.at.name ?? elsewhere.blocked} (${yours.length} places with your troops); 50 kg: "${poor}"; all sworn: "${full}"`,
            pt.at.ds === hw.ds && cost === pt.spice && cost >= 300 && cost <= 600 && gained.every((g, i) => (g >= 20 && g <= 40) || mot[i] + g === 100) &&
              new Set(gained).size === 1 && tt.includes("Motivation: troop") && !!wait?.includes("again in 3 days") && !!poor?.includes("your stock has 50") &&
              (elsewhere.plan ? elsewhere.plan.at.ds !== hw.ds : yours.length === 1) && !!full?.includes("3 troops of Fedaykin"),
            tt,
          );

          // the sight: the closest Harkonnen fortress on the map not known yet; its hidden troops brought to light; 4 days
          const held = locations(mem).filter((l) => harkonnenHeld(mem, l));
          const past = v4.e!.council!.past;
          for (const l of held) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) | 0x80);
          const none = sightPlan(mem, hw, past);
          for (const l of held.slice(0, 2)) mem.set8(l.ds + 0x0a, mem.u8(l.ds + 0x0a) & 0x7f);
          const far = (l: (typeof held)[number]) => cellsTo(mem, map, l, mem.u16(hw.ds + 2), ((mem.u16(hw.ds + 4) & 0xff) << 24) >> 24);
          const [near, other] = held.slice(0, 2).sort((a, b) => far(a) - far(b));
          const guard = troopsAt(mem, near).filter((t) => t.harkonnen);
          for (const t of guard) mem.set8(t.ds + 0x10, mem.u8(t.ds + 0x10) | 0x10);
          const v5 = visit();
          const infoS = v5.of("sight").info;
          const unknown = intelOf(mem, near, maps.done);
          const ts2 = v5.take("sight");
          const known = intelOf(mem, near, maps.done);
          const seenMen = guard.filter((t) => !(t.occupation & 0x20)).reduce((n, t) => n + t.population, 0);
          const p5 = councilPast(mem, maps.done, RC.reverendMothers.afterWater);
          const next = sightPlan(mem, hw, { ...p5, wait: { tau: 0, sight: 0 } }).plan;
          const hour = mem.u16(2);
          mem.set16(2, hour - 1);
          const earlier = councilPast(mem, maps.done, RC.reverendMothers.afterWater);
          const earlierIntel = intelOf(mem, near, maps.done);
          mem.set16(2, hour);
          days(2);
          const waitS = visit().of("sight").blocked;
          ok(
            `LOOK INTO A FORTRESS: ${near.name} (${far(near)} cells, ${other?.name} ${other ? far(other) : "?"}), intel ${unknown} → ${known}, ${guard.length} troop(s) brought to light; next ${next?.name}; "${waitS}"; none on the map: "${none.blocked}"; an hour earlier: not seen yet`,
            infoS.includes(near.name) && unknown === 0 && known === 3 && guard.length > 0 && guard.every((t) => !(mem.u8(t.ds + 0x10) & 0x10)) &&
              ts2.includes(near.name) && ts2.includes(`${seenMen.toLocaleString("en")} men`) && next?.ds === other?.ds && !!waitS?.includes("again in 2 days") &&
              !!none.blocked?.includes("no Harkonnen fortress on your map") && earlier.wait.sight === 0 && earlierIntel === 0 && p5.wait.sight === 4,
            ts2,
          );

          // the rites' own switches and numbers in EVENTS.JSON
          const few = parseEventRules('{"reverendMothers": {"afterWater": {"fedaykin": {"max": 1, "water": 10}, "tau": {"on": false}, "sight": {"every": 9}}}}');
          const fewBack = parseEventRules(eventRulesJson(few.rules)).rules.reverendMothers.afterWater;
          const wrong = parseEventRules('{"reverendMothers": {"afterWater": {"fedaykin": {"max": 0}, "tau": {"spice": [600, 300], "price": 1}, "sight": 4}}}');
          const listed = findChoices(mem, visit().e ?? meetC(W, few.rules), few.rules).map((c) => c.id);
          councilUsed(mem, maps.done, { trained: [], tau: true });
          ok(
            `EVENTS.JSON: the tau off leaves ${listed.join(", ")}; read and written back; ${wrong.problems.length} problems: ${wrong.problems.join(" | ")}`,
            few.problems.length === 0 && fewBack.fedaykin.max === 1 && fewBack.fedaykin.water === 10 && !fewBack.tau.on && fewBack.sight.every === 9 &&
              listed.join() === "raise,train,fedaykin,sight" && wrong.problems.length === 4 && JSON.stringify(wrong.rules.reverendMothers.afterWater) === JSON.stringify(DEFAULT_AFTER_WATER) &&
              DEFAULT_AFTER_WATER.tau.on && councilPast(mem, maps.done, RC.reverendMothers.afterWater).wait.tau === 5,
          );
        }

        // every 2 days after the Water of Life (the spot's own days before); afterWater.on false: the test goes on;
        // EVENTS.JSON reads, writes back and reports bad values
        const off = parseEventRules('{"reverendMothers": {"afterWater": {"on": false}}}');
        const O = drink(fresh(savs[1]));
        const eo = meetC(O, off.rules);
        const custom = parseEventRules('{"reverendMothers": {"afterWater": {"every": 3, "men": [50, 60], "train": [1, 2]}}}');
        const back = parseEventRules(eventRulesJson(custom.rules));
        const bad = parseEventRules('{"reverendMothers": {"afterWater": {"every": 0, "men": [5, 900], "when": 1}}}');
        ok(
          `every ${spotEvery(RC, "reverendMothers", A.mem)} days after the Water of Life (${spotEvery(RC, "reverendMothers", plain.mem)} before, ${spotEvery(off.rules, "reverendMothers", O.mem)} with it off: the test); EVENTS.JSON afterWater read and written back; ${bad.problems.length} problems: ${bad.problems.join(" | ")}`,
          spotEvery(RC, "reverendMothers", A.mem) === 2 && spotEvery(RC, "reverendMothers", plain.mem) === RC.spots.reverendMothers.every &&
            spotEvery(off.rules, "reverendMothers", O.mem) === RC.spots.reverendMothers.every && !!eo.trial && !eo.council && off.problems.length === 0 &&
            custom.problems.length === 0 && custom.rules.reverendMothers.afterWater.every === 3 && custom.rules.reverendMothers.afterWater.men.join() === "50,60" &&
            JSON.stringify(back.rules.reverendMothers.afterWater) === JSON.stringify(custom.rules.reverendMothers.afterWater) &&
            JSON.stringify(DEFAULT_EVENTS.reverendMothers.afterWater) === JSON.stringify(DEFAULT_AFTER_WATER) &&
            bad.problems.length === 3 && bad.rules.reverendMothers.afterWater.every === 2 && afterWaterLabel(DEFAULT_AFTER_WATER).includes("every 2 days"),
        );

        // the chief's recruit (loc_066CE) on its own: only a troop not working for you yet; the story's count; an unclaimed place claimed
        const R = fresh(savs[1]);
        const w = allTroops(R.mem).find((t) => !isHark(R, t.ds) && (R.mem.u8(t.ds + 3) & 0xe0) === 0x80)!;
        const wl = R.mem.u16(w.ds + 4);
        R.mem.set8(wl + 0x0b, 0);
        R.mem.set8(0x1178, R.mem.u8(0x28) + 1);
        const mine = allTroops(R.mem).find((t) => !isHark(R, t.ds) && !(R.mem.u8(t.ds + 3) & 0xe0))!;
        const hark = allTroops(R.mem).find((t) => isHark(R, t.ds))!;
        const rs = R.mem.clone();
        const r1 = recruitTroop(R.mem, R.map, mine.ds);
        const r2 = recruitTroop(R.mem, R.map, hark.ds);
        const same = rs.data.every((b, i) => b === R.mem.data[i]);
        const r3 = recruitTroop(R.mem, R.map, w.ds);
        ok(
          `recruitTroop: yours already ${r1.joined}, a Harkonnen troop ${r2.joined} (nothing changes: ${same}); troop ${w.id} joins: ${r3.joined}, the story's count reached ${r3.story}, job ${R.mem.u8(w.ds + 3) & 15}, its place's area claimed (+0x0B ${R.mem.u8(wl + 0x0b)}), day ${R.mem.u8(w.ds + 0x14)}`,
          !r1.joined && !r2.joined && same && r3.joined && r3.story && (R.mem.u8(w.ds + 3) & 0xef) === 2 && R.mem.u8(wl + 0x0b) === 2 &&
            R.mem.u8(w.ds + 0x14) === ((R.mem.u16(2) >> 4) & 0xff),
        );
      }
      // The wreck's loot: a laser gun 40%, two 10%, two krys knives 30%, a knife and a gun 20% (the default); a profile can change it.
      {
        setSeed(7);
        const n = 20000;
        const seen = new Map<string, number>();
        for (let k = 0; k < n; k++) {
          const l = rollLoot(DEFAULT_WRECK_LOOT, random);
          const key = `${l.lasers}/${l.krys}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }
        const pct = (key: string) => ((seen.get(key) ?? 0) * 100) / n;
        const custom = parseEventRules('{"wreck": {"loot": [{"lasers": 3, "percent": 25}, {"krys": 1, "percent": 75}]}}');
        const badLoot = parseEventRules('{"wreck": {"loot": [{"lasers": 0, "percent": 50}]}}');
        const again = parseEventRules(eventRulesJson(custom.rules));
        ok(
          "the wreck's loot: 1 laser gun 40%, 2 laser guns 10%, 2 krys knives 30%, a krys knife and a laser gun 20% (within 1.5 points over 20,000 wrecks); a profile's own loot read and written back, a row with nothing in it reported",
          Math.abs(pct("1/0") - 40) < 1.5 && Math.abs(pct("2/0") - 10) < 1.5 && Math.abs(pct("0/2") - 30) < 1.5 && Math.abs(pct("1/1") - 20) < 1.5 && seen.size === 4 &&
            custom.problems.length === 0 && custom.rules.wreck.loot.length === 2 && custom.rules.wreck.loot[1].krys === 1 && custom.rules.wreck.amount.join() === "0,3" &&
            JSON.stringify(again.rules.wreck) === JSON.stringify(custom.rules.wreck) && badLoot.problems.length === 1 && badLoot.rules.wreck.loot.length === 4 &&
            lootText({ lasers: 1, krys: 1 }) === "a krys knife and a laser gun" && lootText({ lasers: 2, krys: 0 }) === "2 laser guns" &&
            FIND_INFO.wreck.label(DEFAULT_EVENTS.wreck).includes("a laser gun 40%"),
          [...seen].map(([k, v]) => `${k} ${((v * 100) / n).toFixed(1)}%`).join(", "),
        );
      }
    }

    // Deeds and companions (deeds.ts): charisma through the game's own routines, help from the characters following you.
    {
      const R = parseEventRules("{}").rules;
      const follow = (mem: GameMemory, id: number) => {
        for (const c of characters(mem)) if (c.id === id) mem.set8(c.ds + 0x0f, c.flags | 0x40);
      };
      const nobody = (mem: GameMemory) => {
        for (const c of characters(mem)) mem.set8(c.ds + 0x0f, c.flags & ~0x40);
      };
      type Stray = Extract<Encounter, { kind: "strayFremen" }>;
      // charisma: water +2, walking past −2, walking on after the water nothing; every 4 points move your troops' motivation
      {
        const { mem, map } = fresh(savs[0]);
        mem.set8(0x29, 6);
        const mine = allTroops(mem).filter((t) => !(mem.u8(t.ds + 3) & 0xa0));
        const mot0 = mine.map((t) => mem.u8(t.ds + 0x15));
        const e: Stray = { kind: "strayFremen", stage: "met", bonus: 30, figures: [], troop: null, named: false };
        const said = giveWater(mem, map, e, R);
        const c1 = mem.u8(0x29);
        const mot1 = mine.map((t) => mem.u8(t.ds + 0x15));
        const passed = walkOn({ ...e, stage: "met", troop: null }, R, mem);
        const c2 = mem.u8(0x29);
        const mot2 = mine.map((t) => mem.u8(t.ds + 0x15));
        walkOn({ ...e, stage: "offer", troop: null }, R, mem);
        const c3 = mem.u8(0x29);
        mem.set8(0x29, 0xc8);
        const top = giveWater(mem, map, { ...e, stage: "met", troop: null }, R);
        ok(
          `charisma: giving water +2 (6 → ${c1}: "${said.slice(-36)}"), walking past −2 (→ ${c2}: "${passed.slice(-36)}"), walking on after the water nothing; crossing 8 moves your ${mine.length} troops' motivation by 1; at the top (0xC8) no note`,
          c1 === 8 && said.endsWith("charisma 3 → 4.") && mot1.every((m, i) => m === Math.min(100, mot0[i] + 1)) && c2 === 6 && passed.endsWith("charisma 4 → 3.") &&
            mot2.every((m, i) => m === Math.max(4, mot1[i] - 1)) && c3 === 6 && mem.u8(0x29) === 0xc8 && !top.includes("charisma") && mine.length > 0,
        );
        const custom = parseEventRules('{"charisma": {"water": 5, "test": 0}, "companions": false}');
        const back = parseEventRules(eventRulesJson(custom.rules));
        const bad = parseEventRules('{"charisma": {"water": 50, "hugs": 1}, "companions": "yes"}');
        ok(
          "charisma amounts and the companions switch read from WORLD/EVENTS.JSON and written back; bad ones reported and left at the default",
          custom.problems.length === 0 && custom.rules.charisma.water === 5 && custom.rules.charisma.test === 0 && custom.rules.charisma.passBy === DEFAULT_DEEDS.passBy && !custom.rules.companions &&
            JSON.stringify(back.rules.charisma) === JSON.stringify(custom.rules.charisma) && back.rules.companions === false && bad.problems.length === 3 && bad.rules.charisma.water === 2 && bad.rules.companions,
          bad.problems.join(" | "),
        );
      }
      // Stilgar: half as many stray Fremen again; Harah: half as much cistern water again
      {
        const S = fresh(savs[0]);
        nobody(S.mem);
        setSeed(21);
        const plain = pathEncounter(S.mem, "strayFremen", R, newEventState(), S.map, random) as Stray;
        follow(S.mem, STILGAR);
        setSeed(21);
        const helped = pathEncounter(S.mem, "strayFremen", R, newEventState(), S.map, random) as Stray;
        const home = location(S.mem, place(S.mem).location)!;
        setSeed(22);
        const c0 = pathEncounter(S.mem, "cistern", R, newEventState(), S.map, random, home) as FindEncounter;
        follow(S.mem, HARAH);
        setSeed(22);
        const c1 = pathEncounter(S.mem, "cistern", R, newEventState(), S.map, random, home) as FindEncounter;
        const off = parseEventRules('{"companions": false}').rules;
        setSeed(22);
        const c2 = pathEncounter(S.mem, "cistern", off, newEventState(), S.map, random, home) as FindEncounter;
        ok(
          `companions: Stilgar brings half as many stray Fremen again (${plain.bonus} → ${helped.bonus}), Harah half as much cistern water (${c0.amount} → ${c1.amount}); with companions off, nothing (${c2.amount})`,
          helped.bonus === Math.round(plain.bonus * 1.5) && meetText(helped, R).includes("Stilgar is with you") && !meetText(plain, R).includes("Stilgar") &&
            c1.amount === Math.round(c0.amount * 1.5) && meetText(c1, R).includes("Harah knows") && c2.amount === c0.amount && !c2.aid,
          meetText(c1, R),
        );
      }
      // Duncan: a quarter more from the traders
      {
        const D = fresh(savs[0]);
        nobody(D.mem);
        const RT = parseEventRules('{"trader": {"offers": [{"krys": 2, "water": 24}]}}').rules;
        const tw = nearestWindtrap(D.mem, D.map, (l) => D.mem.u8(l.ds + WATER) < WATER_MAX)!;
        D.mem.set8(tw.place.ds + 0x16, 3);
        D.mem.set8(tw.place.ds + WATER, 100);
        setSeed(23);
        const t0 = pathEncounter(D.mem, "trader", RT, newEventState(), D.map, random, tw.place) as FindEncounter;
        const at = location(D.mem, place(D.mem).location)!;
        D.mem.set8(0x2a, WORM_STAGE);
        setSeed(24);
        const k0 = pathEncounter(D.mem, "crashedTrader", R, newEventState(), D.map, undefined, at) as FindEncounter;
        follow(D.mem, DUNCAN);
        setSeed(23);
        const t1 = pathEncounter(D.mem, "trader", RT, newEventState(), D.map, random, tw.place) as FindEncounter;
        setSeed(24);
        const k1 = pathEncounter(D.mem, "crashedTrader", R, newEventState(), D.map, undefined, at) as FindEncounter;
        const repair = findChoices(D.mem, k1, R).find((c) => c.id === "repair")!;
        ok(
          `companions: Duncan never leaves the palace, so even marked as following he changes nothing: the water trader ${t0.offer?.water} → ${t1.offer?.water} measures, the crashed trader ${k0.amount} → ${k1.amount} kg (repair ${k0.repair} → ${k1.repair} kg)`,
          t0.offer?.water === 24 && t1.offer?.water === 24 && t1.amount === 24 && !t1.aid && !meetText(t1, RT).includes("Duncan") &&
            k0.repair === 500 && k1.repair === 500 && k1.amount === k0.amount && k1.amount % 10 === 0 && (repair.blocked !== null || repair.info.includes("500 kg")) && !meetText(k1, R).includes("Duncan"),
          meetText(k1, R),
        );
      }
      // Chani strikes out a wrong answer; Jessica (who never leaves the palace) changes nothing
      {
        const M = fresh(savs[0]);
        nobody(M.mem);
        M.mem.set16(0x1176, 30);
        const at = location(M.mem, place(M.mem).location)!;
        follow(M.mem, CHANI);
        setSeed(25);
        const e = pathEncounter(M.mem, "reverendMothers", R, newEventState(), M.map, undefined, at) as FindEncounter;
        const q = TRIAL_QUESTIONS.find((x) => x.q === e.trial!.q)!;
        const asked = takeFind(M.mem, M.map, e, R, "test");
        const answers = findChoices(M.mem, e, R);
        const wrongAt = (x: FindEncounter) => (x.trial!.right + 1) % x.trial!.answers.length;
        const lose = (withJessica: boolean) => {
          const J = fresh(savs[0]);
          nobody(J.mem);
          if (withJessica) follow(J.mem, JESSICA);
          J.mem.set16(0x1176, 30);
          setSeed(26);
          const ej = pathEncounter(J.mem, "reverendMothers", R, newEventState(), J.map, undefined, at) as FindEncounter;
          takeFind(J.mem, J.map, ej, R, "test");
          const said = takeFind(J.mem, J.map, ej, R, `answer${wrongAt(ej)}` as never);
          return { lost: 30 - J.mem.u16(0x1176), said, aid: meetText(ej, R) };
        };
        const a = lose(false);
        const b = lose(true);
        ok(
          `companions: with Chani the test shows ${answers.length} answers, "${e.trial!.struck}" struck out (${asked.slice(-40)}); Jessica marked as following: a wrong answer still costs ${b.lost} (alone ${a.lost})`,
          answers.length === 2 && e.trial!.answers[e.trial!.right] === q.right && q.wrong.includes(e.trial!.struck!) && !e.trial!.answers.includes(e.trial!.struck!) &&
            asked.includes(`Not ${e.trial!.struck!.toLowerCase()}`) && b.lost === a.lost && a.lost > 0 && !b.said.includes("Jessica") && !b.aid.includes("Jessica") && !a.said.includes("Jessica"),
          `${a.said} | ${b.said}`,
        );
      }
      // Gurney and Stilgar lead the patrol fight one level better each; Thufir halves the sentries' chance
      {
        const P = fresh(savs[0]);
        nobody(P.mem);
        const at = location(P.mem, place(P.mem).location)!;
        setSeed(27);
        const e = pathEncounter(P.mem, "scouts", R, newEventState(), P.map, random, at) as FindEncounter;
        const info = () => findChoices(P.mem, e, R).map((c) => c.info);
        const [f0, , s0] = info();
        follow(P.mem, GURNEY);
        const [f1] = info();
        follow(P.mem, STILGAR);
        follow(P.mem, THUFIR);
        const [f2, , s2] = info();
        const quiet = findChoices(P.mem, e, parseEventRules('{"companions": false}').rules);
        ok(
          `companions at a patrol: ${f1.split(" — ")[1]?.split(".")[0]} · ${f2.split(" — ")[1]?.split(".")[0]}; stealing: ${s2.split("; ")[1]}`,
          !f0.includes("leads") && f1.includes("Gurney leads them: they fight as Novice") && f2.includes("Gurney and Stilgar lead them: they fight as Average") && f2.includes("no risk to them") &&
            s0.includes("20 %") && s2.includes("10 %") && s2.includes("Thufir times") && !quiet[0].info.includes("lead") && quiet[2].info.includes("20 %"),
          f2,
        );
        // breaking the patrol: +2 charisma
        P.mem.set8(0x29, 20);
        let broke = "";
        for (let k = 0; k < 30 && !broke; k++) {
          const m = fresh(savs[0]);
          m.mem.set8(0x29, 20);
          setSeed(40 + k);
          const ee = pathEncounter(m.mem, "scouts", R, newEventState(), m.map, random, at) as FindEncounter;
          const txt = takeFind(m.mem, m.map, ee, R, "fremen");
          if (txt.includes("The patrol is broken")) broke = `${txt.slice(-34)} (${m.mem.u8(0x29)})`;
        }
        ok("charisma: breaking a patrol +2 (shown +1)", broke.includes("charisma 10 → 11.") && broke.endsWith("(22)"), broke);
      }
    }

    // The spice blow (from worm riding): a harvester raises the sietch's field, the worm may take it; gathering by hand.
    {
      const blowRules = (worm: number) => parseEventRules(`{"spiceBlow": {"worm": ${worm}, "density": [40, 40], "spice": [200, 200]}, "companions": false, "charisma": {"water": 0}}`).rules;
      const meet = (worm: number, harv: number, orni: number, density = 100) => {
        const B = fresh(savs[0]);
        const at = location(B.mem, place(B.mem).location)!;
        B.mem.set8(at.ds + 0x14, harv);
        B.mem.set8(at.ds + 0x15, orni);
        B.mem.set8(at.ds + DENSITY, density);
        B.mem.set8(0x2a, WORM_STAGE);
        const rules = blowRules(worm);
        setSeed(31);
        const e = pathEncounter(B.mem, "spiceBlow", rules, newEventState(), B.map, random, at) as FindEncounter;
        return { ...B, at, e, rules };
      };
      const before = fresh(savs[0]);
      before.mem.set8(0x2a, WORM_STAGE - 1);
      const early = pathKinds(before.mem, DEFAULT_EVENTS, before.map).includes("spiceBlow");
      before.mem.set8(0x2a, WORM_STAGE);
      const later = pathKinds(before.mem, DEFAULT_EVENTS, before.map).includes("spiceBlow");
      const calm = meet(0, 2, 0);
      const said0 = takeFind(calm.mem, calm.map, calm.e, calm.rules, "harvest");
      const eaten = meet(100, 2, 0);
      const said1 = takeFind(eaten.mem, eaten.map, eaten.e, eaten.rules, "harvest");
      const lifted = meet(100, 2, 4);
      const free = freeOrnis(lifted.mem, lifted.at);
      const said2 = takeFind(lifted.mem, lifted.map, lifted.e, lifted.rules, "harvest");
      const none = meet(0, 0, 0);
      const blocked = findChoices(none.mem, none.e, none.rules).find((c) => c.id === "harvest")!;
      const top = meet(0, 1, 0, 230);
      takeFind(top.mem, top.map, top.e, top.rules, "harvest");
      const gather = meet(0, 0, 0);
      const k0 = gather.mem.u16(0xa0);
      const said3 = takeFind(gather.mem, gather.map, gather.e, gather.rules, "gather");
      ok(
        `the spice blow: only from worm riding (${early} → ${later}); a harvester raises ${calm.at.name}'s density 100 → ${calm.mem.u8(calm.at.ds + DENSITY)}; the worm takes it (2 → ${eaten.mem.u8(eaten.at.ds + 0x14)}) unless a free ornithopter lifts it (${free} free: ${lifted.mem.u8(lifted.at.ds + 0x14)} kept); never past ${DENSITY_MAX}; no harvester: "${blocked.blocked}"; by hand: +${(gather.mem.u16(0xa0) - k0) * 10} kg`,
          !early && later && calm.mem.u8(calm.at.ds + DENSITY) === 140 && calm.mem.u8(calm.at.ds + 0x14) === 2 && !said0.includes("wormsign") &&
            eaten.mem.u8(eaten.at.ds + DENSITY) === 140 && eaten.mem.u8(eaten.at.ds + 0x14) === 1 && said1.includes("the worm takes the harvester (2 → 1") &&
            free > 0 && lifted.mem.u8(lifted.at.ds + 0x14) === 2 && said2.includes("lifts the harvester clear") &&
            blocked.blocked === `no harvester at ${none.at.name}` && top.mem.u8(top.at.ds + DENSITY) === DENSITY_MAX && gather.mem.u16(0xa0) - k0 === 20 && said3.includes("200 kg of spice"),
        `${said1} | ${said2}`,
      );
      // Stilgar halves the worm's chance; gathering risks half of it
      const S = fresh(savs[0]);
      const at = location(S.mem, place(S.mem).location)!;
      S.mem.set8(0x2a, WORM_STAGE);
      for (const c of characters(S.mem)) if (c.id === STILGAR) S.mem.set8(c.ds + 0x0f, c.flags | 0x40);
      const R40 = parseEventRules('{"spiceBlow": {"worm": 40}}').rules;
      const es = pathEncounter(S.mem, "spiceBlow", R40, newEventState(), S.map, random, at) as FindEncounter;
      const gch = findChoices(S.mem, es, R40).find((c) => c.id === "gather")!;
      ok(`the spice blow with Stilgar: the worm comes ${es.blow!.worm}% of the time (40 without him), gathering ${gch.info.split("; ")[1]}`, es.blow!.worm === 20 && gch.info.includes("10% of the time") && meetText(es, R40).includes("Stilgar posts watchers"));
    }
    // Harkonnen deserters: they leave their garrison, join the nearest Fremen troop and teach it; a spy's raid; Paul or Thufir can tell.
    {
      const desRules = (spies: number, more = "") =>
        parseEventRules(`{"deserters": {"spies": ${spies}, "men": [10, 10], "train": [8, 8], "raid": [20, 20]}, "companions": ${more ? "true" : "false"}, "charisma": {"deserters": 2}}`).rules;
      const meet = (spies: number, power = 0, thufir = false) => {
        const D = fresh(savs[0]);
        for (const c of characters(D.mem)) D.mem.set8(c.ds + 0x0f, (c.flags & ~0x40) | (thufir && c.id === THUFIR ? 0x40 : 0));
        D.mem.set16(0x1176, power);
        D.mem.set8(0x29, 20);
        const rules = desRules(spies, thufir ? "thufir" : "");
        setSeed(33);
        const e = pathEncounter(D.mem, "deserters", rules, newEventState(), D.map, random) as FindEncounter;
        const hk = allTroops(D.mem).find((t) => t.id === e.deserters!.harkonnen)!;
        const fr = allTroops(D.mem).find((t) => t.id === e.deserters!.troop)!;
        return { ...D, e, rules, hk, fr, hk0: hk.population, fr0: fr.population, s0: D.mem.u8(fr.ds + 0x17), aa0: refreshPopulations(D.mem.clone()).yours };
      };
      const honest = meet(0);
      const said0 = takeFind(honest.mem, honest.map, honest.e, honest.rules, "take");
      const pop = (m: GameMemory, id: number) => allTroops(m).find((t) => t.id === id)!.population;
      const spy = meet(100);
      const choices1 = findChoices(spy.mem, spy.e, spy.rules);
      const said1 = takeFind(spy.mem, spy.map, spy.e, spy.rules, "take");
      const lost = spy.fr0 - pop(spy.mem, spy.fr.id);
      ok(
        `deserters: ${honest.e.amount} leave the garrison at ${honest.e.deserters!.from} (${honest.hk0} → ${pop(honest.mem, honest.hk.id)}) and join troop ${honest.fr.id} (${honest.fr0} → ${pop(honest.mem, honest.fr.id)}), army skill ${honest.s0} → ${honest.mem.u8(honest.fr.ds + 0x17)}, charisma ${20 >> 1} → ${honest.mem.u8(0x29) >> 1}; with a spy unknown, his raid costs the troop ${lost} men and no drill is taught; without Paul's powers or Thufir: "${choices1[1].blocked}"`,
        pop(honest.mem, honest.hk.id) === honest.hk0 - 10 && pop(honest.mem, honest.fr.id) === Math.min(255, honest.fr0 + 10) && honest.mem.u8(honest.fr.ds + 0x17) === Math.min(TRAIN_MAX, Math.max(honest.s0, honest.s0 + 8)) &&
          said0.includes("charisma 10 → 11") && honest.mem.u16(0xaa) === honest.aa0 + 10 &&
          lost === Math.round((spy.fr0 * 20) / 100) && spy.mem.u8(spy.fr.ds + 0x17) === spy.s0 && said1.includes("slips away") && !said1.includes("charisma") &&
          choices1[1].blocked === "Paul's powers haven't woken, and Thufir isn't with you" && pop(spy.mem, spy.hk.id) === spy.hk0 - 10,
        `${said0} | ${said1}`,
      );
      const read = meet(100, 30);
      const probe = findChoices(read.mem, read.e, read.rules).find((c) => c.id === "probe")!;
      const said2 = takeFind(read.mem, read.map, read.e, read.rules, "probe");
      const after = findChoices(read.mem, read.e, read.rules);
      const said3 = takeFind(read.mem, read.map, read.e, read.rules, "others");
      const thufir = meet(0, 0, true);
      const tprobe = findChoices(thufir.mem, thufir.e, thufir.rules).find((c) => c.id === "probe")!;
      const said4 = takeFind(thufir.mem, thufir.map, thufir.e, thufir.rules, "probe");
      const safe = findChoices(thufir.mem, thufir.e, thufir.rules).map((c) => c.id).join(",");
      const away = meet(100);
      const snap = away.mem.clone();
      const said5 = takeFind(away.mem, away.map, away.e, away.rules, "decline");
      ok(
        `deserters found out: ${probe.action} → "${said2.slice(0, 60)}…", then ${after.map((c) => c.action).join(" / ")}: ${read.e.amount - 1} join safely (${read.fr0} → ${pop(read.mem, read.fr.id)}); ${tprobe.action} → ${safe}; SEND THEM AWAY changes nothing`,
        probe.action === "READ THEIR MINDS" && !probe.blocked && said2.includes("spy") && read.e.stage === "done" && after.map((c) => c.id).join(",") === "others,decline" &&
          pop(read.mem, read.fr.id) === Math.min(255, read.fr0 + 9) && said3.includes("The spy is held") && read.mem.u8(read.fr.ds + 0x17) > read.s0 - 1 &&
          tprobe.action === "LET THUFIR QUESTION THEM" && said4.includes("Thufir questions them") && safe === "take,decline" && said5.includes("You send them away") &&
          away.mem.data.every((b, i) => b === snap.data[i]),
        said3,
      );
      const custom = parseEventRules('{"spiceBlow": {"density": [10, 20], "spice": [50, 60], "worm": 5}, "deserters": {"men": [2, 3], "spies": 0, "raid": [5, 6], "train": [1, 2]}}');
      const back = parseEventRules(eventRulesJson(custom.rules));
      const bad = parseEventRules('{"spiceBlow": {"worm": 120, "spice": [5, 1]}, "deserters": {"train": [0, 200], "spies": -1, "raid": "lots"}}');
      ok(
        "the spice blow's and the deserters' settings read from WORLD/EVENTS.JSON and written back; bad ones reported",
        custom.problems.length === 0 && JSON.stringify(back.rules.spiceBlow) === JSON.stringify(custom.rules.spiceBlow) && JSON.stringify(back.rules.deserters) === JSON.stringify(custom.rules.deserters) &&
          back.rules.deserters.train[1] === 2 && bad.problems.length === 5 && bad.rules.spiceBlow.worm === 35 && bad.rules.deserters.spies === 35,
        bad.problems.join(" | "),
      );
    }

    // Quests that don't wait, and meetings that come back (follow-ups), at a sietch's later quest.
    {
      const QT = { ...DEFAULT_QUESTS, sietches: 1, timed: 1, lasts: [1, 1] as [number, number] };
      const Q0 = { ...QT, timed: 0 };
      let same = true;
      let timedSeen = 0;
      let waits = 0;
      for (let n = 1; n <= 60; n++)
        for (let day = 0; day < 30; day++) {
          const a = questTime({ n, kind: 0 }, day, QT)!;
          const b = questTime({ n, kind: 0 }, day, Q0)!;
          if (a.k !== b.k || a.next !== b.next || a.start !== b.start || b.ends !== null) same = false;
          if (a.ends !== null) {
            timedSeen++;
            if (a.ends !== a.start! + 1 || a.ends >= a.next) same = false;
          } else if (a.next - a.start! > 1) same = false;
          else waits++;
        }
      ok(`quests that don't wait: the schedule stays the same; with "timed": 1 every quest with time to spare goes after "lasts" days (${timedSeen} days of such quests, ${waits} of quests a day long that wait)`, same && timedSeen > 0);
      // out of a sietch on its quest's first day: orange and "it won't wait"; the next day it's gone
      const T = fresh(savs[0]);
      const home = location(T.mem, place(T.mem).location)!;
      const R = parseEventRules('{"quests": {"sietches": 1, "timed": 1, "lasts": [1, 1], "every": [3, 3]}}').rules;
      stepOut(T.ctx, T.map, 0xff, newDesertWalk());
      let q = questTime(home, gameDay(T.mem), R.quests)!;
      T.mem.set16(2, (T.mem.u16(2) + 16 * (q.start! - gameDay(T.mem) + 3)) & 0xffff);
      q = questTime(home, gameDay(T.mem), R.quests)!;
      const shift = q.start! - gameDay(T.mem);
      T.mem.set16(2, (T.mem.u16(2) + 16 * shift) & 0xffff);
      const tm = new FootMaps<EventKind>();
      const first = footMapNow(tm, T.mem, R, T.map)!;
      T.mem.set16(2, (T.mem.u16(2) + 16) & 0xffff);
      const second = footMapNow(tm, T.mem, R, T.map)!;
      ok(
        `a quest that doesn't wait: out of ${home.name} on its first day (day ${first.day}) its path is laid, gone after today; the next day it's gone (${footHint(second, true).slice(0, 60)}…) and it isn't listed`,
        !!first.path && first.ends === first.day + 1 && footHint(first, true).includes("It won't wait: it's gone after today") && second.gone && second.path === null &&
          footHint(second, true).includes("didn't wait") && !questsUp(T.mem, R.quests, tm.done).some((o) => o.place.n === home.n),
        footHint(first, true),
      );

      const custom = parseEventRules('{"quests": {"timed": 0.5, "lasts": [2, 3]}}');
      const backR = parseEventRules(eventRulesJson(custom.rules));
      const bad = parseEventRules('{"quests": {"timed": 2, "lasts": [0, 1]}}');
      ok(
        "quests' timed / lasts read from WORLD/EVENTS.JSON and written back; bad ones reported",
        custom.problems.length === 0 && backR.rules.quests.timed === 0.5 && backR.rules.quests.lasts.join() === "2,3" && bad.problems.length === 2,
        bad.problems.join(" | "),
      );
    }

    // The cistern (only where it's green): water for the nearest wind-trap (+0x1B, 250 at most); the water trader: only by a sietch with a wind-trap, for that one.
    {
      const { mem, map } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      const R = parseEventRules("{}").rules;
      mem.set16(0x1150, home.ds);
      const dry = !greenAround(mem, map, home.ds) && !pathKinds(mem, R, map).includes("cistern");
      mem.set8(home.ds + 0x0a, mem.u8(home.ds + 0x0a) | 1);
      const green = pathKinds(mem, R, map);
      const w = nearestWindtrap(mem, map)!;
      setSeed(5);
      const c = pathEncounter(mem, "cistern", R, newEventState(), map, random, home) as FindEncounter;
      const w0 = mem.u8(c.place!.ds + WATER);
      const cText = takeFind(mem, map, c, R);
      const w1 = mem.u8(c.place!.ds + WATER);
      // full: the water stops at 250, and a cistern then finds no wind-trap with room
      mem.set8(c.place!.ds + WATER, WATER_MAX - 3);
      const c2 = pathEncounter(mem, "cistern", R, newEventState(), map, random, home) as FindEncounter;
      const capped = takeFind(mem, map, c2, R);
      const atMax = mem.u8(c.place!.ds + WATER) === WATER_MAX;
      ok(
        `the cistern: none while the desert round ${home.name} is dry; green, it comes, its water (${c.amount}) goes to the nearest wind-trap, ${c.place?.name} (${w0} → ${w1}), never past 250`,
        dry && green.includes("cistern") && c.place?.n === w.place.n && c.amount >= 20 && c.amount <= 50 && w1 === Math.min(WATER_MAX, w0 + c.amount) &&
          cText.includes(c.place!.name) && cText.includes(`${w0} → ${w1}`) && atMax && (c2.place?.n !== c.place?.n || capped.includes(`→ ${WATER_MAX}`)),
        `${cText} | ${capped}`,
      );
      // The trader: only by the sietch the quest is at, when it has a wind-trap with room; an offer it (or your stock, for spice) can pay; paid, the water goes in.
      const f = fresh(savs[0]);
      const RT = parseEventRules('{"trader": {"offers": [{"krys": 2, "water": 25}]}}').rules;
      const tw = nearestWindtrap(f.mem, f.map, (l) => f.mem.u8(l.ds + WATER) < WATER_MAX)!;
      const dryOne = locations(f.mem).find((l) => isSietch(l) && !(l.status & 0x80) && !(f.mem.u8(l.ds + 0x0a) & 0x20));
      // by a sietch without a wind-trap: never (not even with one close by)
      let noTrap = true;
      if (dryOne) {
        f.mem.set16(0x1150, dryOne.ds);
        noTrap = homeSietch(f.mem)?.n === dryOne.n && !pathKinds(f.mem, RT, f.map).includes("trader") && pathEncounter(f.mem, "trader", RT, newEventState(), f.map, random, dryOne) === null;
      }
      f.mem.set16(0x1150, tw.place.ds);
      f.mem.set8(tw.place.ds + 0x16, 0);
      const noKnives = traderDeal(f.mem, tw.place, RT.trader, random) === null && !pathKinds(f.mem, RT, f.map).includes("trader");
      f.mem.set8(tw.place.ds + 0x16, 3);
      f.mem.set8(tw.place.ds + WATER, WATER_MAX);
      const full = !pathKinds(f.mem, RT, f.map).includes("trader");
      f.mem.set8(tw.place.ds + WATER, 100);
      const kinds = pathKinds(f.mem, RT, f.map);
      const t = pathEncounter(f.mem, "trader", RT, newEventState(), f.map, random, tw.place) as FindEncounter;
      const meet = meetText(t, RT);
      const tText = takeFind(f.mem, f.map, t, RT);
      const krys = f.mem.u8(tw.place.ds + 0x16);
      const water = f.mem.u8(tw.place.ds + WATER);
      // spice from your stock (DS:0xA0, tens of kg)
      const RS = parseEventRules('{"trader": {"offers": [{"spice": 300, "water": 30}]}}').rules;
      const a0 = f.mem.u16(0xa0);
      const s1 = pathEncounter(f.mem, "trader", RS, newEventState(), f.map, random, tw.place) as FindEncounter;
      takeFind(f.mem, f.map, s1, RS);
      const back = parseEventRules(eventRulesJson(RT));
      const bad = parseEventRules('{"trader": {"offers": [{"krys": 2, "lasers": 1, "water": 5}, {"spice": 300, "water": 0}, {"water": 9}]}}');
      ok(
        `the water trader: never by a sietch without a wind-trap (${dryOne?.name ?? "none in this save"}) or with its wind-trap full; no deal while ${tw.place.name} has no krys knives; with 3, 2 knives for 25 water (3 → ${krys}, water 100 → ${water}); 300 kg of your spice (${a0 * 10} → ${f.mem.u16(0xa0) * 10} kg); offers read, written back, bad rows reported`,
        noTrap && full && kinds.includes("trader") && noKnives && t.offer?.item === "krys" && t.place?.n === tw.place.n && meet.includes("2 krys knives") && meet.includes(tw.place.name) && krys === 1 && water === 125 && t.taken === true &&
          tText.includes("100 → 125") && f.mem.u16(0xa0) === a0 - 30 && s1.taken === true && canPay(f.mem, tw.place, { item: "lasers", n: 0, water: 1 }) &&
          JSON.stringify(back.rules.trader.offers) === JSON.stringify(RT.trader.offers) && back.problems.length === 0 && bad.problems.length === 1 && JSON.stringify(bad.rules.trader.offers) === JSON.stringify(DEFAULT_TRADER_OFFERS) &&
          JSON.stringify(parseEventRules("{}").rules.trader.offers) === JSON.stringify(DEFAULT_TRADER_OFFERS) && TRADE_ITEMS.weirding.off === 0x18,
        `${meet} | ${tText} | ${bad.problems.join(" | ")}`,
      );
    }

    // The botanists' camp: a fixed square near its sietch, F on your map once found, a trade every few days, the camp growing.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const home = location(mem, place(mem).location)!;
      const R = parseEventRules(`{"botanists": {"place": ${JSON.stringify(home.name)}, "square": [2, 1], "every": 3, "water": [20, 20], "spice": [400, 400], "harvester": 0}}`).rules;
      const spot = campSpot(mem, R.botanists)!;
      const store = new Map<string, number>();
      const maps = new FootMaps<EventKind>({ load: () => [...store], save: (e) => (store.clear(), e.forEach(([k, v]) => store.set(k, v))) });
      const w = newDesertWalk();
      stepOut(ctx, map, 0xff, w);
      let fm = footMapNow(maps, mem, R, map)!;
      footStepTo(fm, mem.u16(4), mem.u16(6));
      const campOf = (m: typeof fm) => m.spots.find((c) => c.kind === "botanists") ?? null;
      const c0 = campOf(fm);
      const hiddenAtFirst = !!c0 && c0.s.x === 2 && c0.s.y === 1 && !spotShown(c0) && squareAt(fm, c0.s) !== "F" && !fm.path?.squares.some((q) => q.x === 2 && q.y === 1);
      // walk there: east twice, south once (each a square)
      const dirTo = (dx: number, dy: number) => (SQUARE_DIRS.findIndex((d) => d.x === dx && d.y === dy) + 1) as 1 | 2 | 3 | 4;
      const startAt = { ...fm.you };
      const go = (dx: number, dy: number) => {
        walkDesert(ctx, map, dirTo(dx, dy), w);
        footStepTo(fm, mem.u16(4), mem.u16(6));
      };
      const moves: [number, number][] = [];
      for (let x = startAt.x; x < 2; x++) moves.push([1, 0]);
      for (let x = startAt.x; x > 2; x--) moves.push([-1, 0]);
      for (let y = startAt.y; y < 1; y++) moves.push([0, 1]);
      for (let y = startAt.y; y > 1; y--) moves.push([0, -1]);
      for (const [dx, dy] of moves) go(dx, dy);
      const arrived = fm.atSpot?.kind === "botanists" && spotHere(fm)?.key === fm.atSpot.key;
      maps.spotArrived(fm);
      const e1 = campEncounter(mem, map, R, fm)!;
      const water = nearestWindtrap(mem, map, (l) => mem.u8(l.ds + WATER) >= 20);
      if (water) mem.set8(water.place.ds + WATER, 60);
      const e = campEncounter(mem, map, R, fm)!;
      const meet = meetText(e, R);
      const a0 = mem.u16(0xa0);
      const text = takeFind(mem, map, e, R);
      maps.spotUsed(fm, e.spot!.key);
      const after = { stage: campOf(fm)!.state.stage, ready: campOf(fm)!.state.ready, next: campOf(fm)!.state.next };
      const busy = campEncounter(mem, map, R, fm) === null && campBusyText(fm, R).includes("in 3 days");
      // the F square stays, the next day too, and after reloading the page (the store)
      const shiftDays = (n: number) => mem.set16(2, (mem.u16(2) + 16 * n) & 0xffff);
      shiftDays(1);
      const maps2 = new FootMaps<EventKind>({ load: () => [...store], save: () => {} });
      const later = footMapNow(maps2, mem, R, map)!;
      const fShown = spotShown(campOf(later)!) && knownSquares(later).some((k) => k.k === "F" && k.s.x === 2 && k.s.y === 1) && !campOf(later)!.state.ready;
      shiftDays(2);
      const again = footMapNow(maps2, mem, R, map)!;
      const e2 = campEncounter(mem, map, R, again)!;
      const grown = e2.camp!.stage === 2 && e2.amount === 25 && e2.camp!.spice === 500;
      // an older save (a day before the trade) brings the camp back unfound
      shiftDays(-4);
      const older = footMapNow(new FootMaps<EventKind>({ load: () => [...store], save: () => {} }), mem, R, map)!;
      ok(
        `the botanists' camp near ${home.name} at (2, 1): not on your map until you find it; there, they ask 20 water (from ${e.place?.name}) for 400 kg of spice (${a0 * 10} → ${mem.u16(0xa0) * 10} kg); then busy 3 days, F stays (also after a reload); next time look 2 asks 25 for 500; an older save forgets it`,
        !!spot && hiddenAtFirst && arrived && !!e1 && e.kind === "botanists" && e.camp?.stage === 1 && meet.includes(CAMP_LOOKS[0]) && e.amount === 20 &&
          (!water || (mem.u8(water.place.ds + WATER) === 40 && text.includes("60 → 40"))) && mem.u16(0xa0) === a0 + 40 && e.taken === true && text.includes(CAMP_LOOKS[1]) &&
          after.stage === 2 && !after.ready && after.next === fm.day + 3 && busy && fShown && grown && campOf(again)!.state.found && !campOf(older)?.state.found && campOf(older)?.state.stage === 1,
        `${meet} | ${text} | stage ${after.stage} next ${after.next} (day ${fm.day})`,
      );
      // Not enough water anywhere: they wait; no wind-trap: they say so. A harvester once the camp has grown.
      const dryRules = parseEventRules(`{"botanists": {"place": ${JSON.stringify(home.name)}, "square": [2, 1], "water": [200, 200], "harvester": 100}}`).rules;
      const st = spotState(new QuestLog(), "camp:x", 10, 3);
      const fake = { ...fm, atSpot: null, spots: [{ ...campOf(fm)!, state: { found: true, trades: 1, stage: 2, ready: true, next: null } }] };
      for (const l of locations(mem)) if (l.kind < 0x20) mem.set8(l.ds + WATER, Math.min(mem.u8(l.ds + WATER), 100));
      const hv = campEncounter(mem, map, dryRules, fake)!;
      const tooLittle = takeFind(mem, map, { ...hv }, dryRules);
      const harv = campEncounter(mem, map, { ...dryRules, botanists: { ...dryRules.botanists, amount: [10, 10] } }, fake)!;
      const h0 = harv.place ? mem.u8(harv.place.ds + 0x14) : -1;
      const hText = takeFind(mem, map, harv, dryRules);
      const squares = Array.from({ length: 50 }, (_, n) => campSquare(n));
      ok(
        "the botanists: with too little water they wait; once the camp has grown they can give a spare harvester (+0x14 at the wind-trap's sietch); their square, when not given, is 5 to 7 squares from the sietch",
        !st.found && st.stage === 1 && st.ready && hv.camp?.gift === "harvester" && tooLittle.includes("hasn't the water to spare") && harv.camp?.gift === "harvester" &&
          (!harv.place || mem.u8(harv.place.ds + 0x14) === h0 + 1) && hText.includes("harvester") &&
          squares.every(([x, y]) => Math.max(Math.abs(x), Math.abs(y)) >= 5 && Math.max(Math.abs(x), Math.abs(y)) <= 7) && new Set(squares.map(String)).size > 20,
        `${tooLittle} | ${hText}`,
      );
      const p = parseEventRules('{"botanists": {"place": 3, "square": [4, -2], "every": 5, "water": [10, 30], "spice": [100, 900], "harvester": 40}}');
      const back = parseEventRules(eventRulesJson(p.rules));
      const bad = parseEventRules('{"botanists": {"place": true, "square": [99, 0], "every": 0, "spice": [9, 1], "harvester": 101}}');
      ok(
        "WORLD/EVENTS.JSON botanists: place (name or number), square, every, water, spice, harvester read and written back; bad values reported; off by switch",
        p.problems.length === 0 && p.rules.botanists.place === 3 && p.rules.botanists.square?.join() === "4,-2" && p.rules.botanists.every === 5 &&
          JSON.stringify(back.rules.botanists) === JSON.stringify(p.rules.botanists) && bad.problems.length === 5 &&
          campSpot(mem, parseEventRules('{"botanists": {"on": false}}').rules.botanists) === null,
        bad.problems.join(" | "),
      );
    }

    // Village squares: the market west of a village and the houses east (V), always there; market day and a sick child by the village's own days; done until a later hour.
    {
      const { mem, map, ctx } = fresh(savs[0]);
      const vil = locations(mem).find((l) => isVillage(l))!;
      mem.set8(vil.ds + 0x0a, mem.u8(vil.ds + 0x0a) & 0x7f);
      for (let i = 0; i < 16; i++) mem.set8(0xfd8 + i * 16 + 0x0f, mem.u8(0xfd8 + i * 16 + 0x0f) & ~0x40);
      // a wind-trap with room near by, and spice to pay with
      const trap = nearestSietch(mem, map, (l) => mem.has(l.ds + 0x1b))!;
      mem.set8(trap.place.ds + 0x0a, mem.u8(trap.place.ds + 0x0a) | 0x20);
      mem.set8(trap.place.ds + WATER, 100);
      mem.set16(0xa0, 1000);
      enterPlace(ctx, vil);
      const R = parseEventRules('{"sickChild": {"on": false}, "market": {"every": 1, "lasts": 1}, "quests": {"on": false}, "spots": {"on": false}}').rules;
      const store = new Map<string, number>();
      const maps = new FootMaps<EventKind>({ load: () => [...store], save: (e) => (store.clear(), e.forEach(([k, v]) => store.set(k, v))) });
      const w = newDesertWalk();
      // before the stillsuits: the squares are there, quiet
      const stage0 = mem.u8(0x2a);
      mem.set8(0x2a, 0x02);
      stepOut(ctx, map, 0xff, w);
      const early = footMapNow(maps, mem, R, map)!;
      const quietEarly = early.villages.length === 2 && early.villages.every((v) => v.kind === null) && squareAt(early, { x: -1, y: 0 }) === "V" && squareAt(early, { x: 1, y: 0 }) === "V";
      mem.set8(0x2a, Math.max(stage0, 0x04));
      let fm = footMapNow(maps, mem, R, map)!;
      footStepTo(fm, mem.u16(4), mem.u16(6));
      const marks = fm.villages.map((v) => `${v.tile}@${v.s.x},${v.s.y}:${v.kind}`).join(" ");
      const shown =
        marks === "market@-1,0:market homes@1,0:null" && fm.villages.every((v) => v.view === villageView(vil)) && knownSquares(fm).filter((k) => k.k === "V").length === 2;
      // walk onto the market square (round S: stepping on the village's own cell takes you in)
      const dirTo = (dx: number, dy: number) => (SQUARE_DIRS.findIndex((d) => d.x === dx && d.y === dy) + 1) as 1 | 2 | 3 | 4;
      const walkTo = (to: { x: number; y: number }) => {
        for (let n = 0; n < 40 && (fm.you.x !== to.x || fm.you.y !== to.y); n++) {
          const { x, y } = fm.you;
          // go round S on the row below it
          const dx = Math.sign(to.x - x);
          const dy = Math.sign(to.y - y);
          let step = dx && !(x + dx === 0 && y === 0) ? { x: dx, y: 0 } : dy && !(x === 0 && y + dy === 0) ? { x: 0, y: dy } : { x: 0, y: 1 };
          if (step.x === 0 && step.y === 0) step = { x: 0, y: 1 };
          walkDesert(ctx, map, dirTo(step.x, step.y), w);
          footStepTo(fm, mem.u16(4), mem.u16(6));
        }
      };
      const start = { ...fm.you };
      walkTo({ x: -1, y: 1 });
      walkTo({ x: -1, y: 0 });
      const onMarket = fm.atVillage?.tile === "market" && villageHere(fm)?.tile === "market" && fm.you.x === -1 && fm.you.y === 0;
      const zero = { rand: () => 0 };
      const met = villageMeeting(mem, map, R, maps, fm, zero);
      const e = met.e!;
      const sm = smugglers(mem).find((x) => x.region === vil.region);
      const base = sm?.prices[2] ? sm.prices[2] * 10 : KRYS_KG;
      const price = Math.max(10, Math.round((base * 0.7) / 10) * 10);
      // Duncan never leaves the palace: marked as following, the price is the same
      const duncan = characters(mem).findIndex((c) => c.id === DUNCAN);
      if (duncan >= 0) mem.set8(0xfd8 + duncan * 16 + 0x0f, mem.u8(0xfd8 + duncan * 16 + 0x0f) | 0x40);
      const withDuncan = villageMeeting(mem, map, R, maps, fm, zero).e!;
      if (duncan >= 0) mem.set8(0xfd8 + duncan * 16 + 0x0f, mem.u8(0xfd8 + duncan * 16 + 0x0f) & ~0x40);
      const noDuncan = withDuncan.market?.krys === price && !withDuncan.aid;
      const choices = findChoices(mem, e, R);
      const kTo = e.market?.krysTo;
      const k0 = kTo ? mem.u8(kTo.ds + 0x16) : -1;
      const a0 = mem.u16(0xa0);
      const kText = takeFind(mem, map, e, R, "buyKrys");
      const bought = !!kTo && mem.u8(kTo.ds + 0x16) === k0 + 1 && mem.u16(0xa0) === a0 - price / 10 && e.taken === true;
      villageUsed(maps, fm, mem, R, e);
      const after = villageMeeting(mem, map, R, maps, fm, zero);
      const doneToday = fm.atVillage?.kind === null && fm.atVillage.next?.days === 1 && after.e === null && !!after.busy?.includes("tomorrow");
      // the houses on a quiet day: a line, no meeting
      const homes = fm.villages.find((v) => v.tile === "homes")!;
      const quietHomes = villageMeeting(mem, map, R, maps, { ...fm, atVillage: homes }, zero);
      // the next day: market again; no spice, no water deal; then 20 measures for 150 kg
      const t0 = mem.u16(2);
      mem.set16(2, t0 + 16);
      fm = footMapNow(maps, mem, R, map)!;
      fm.atVillage = fm.villages.find((v) => v.tile === "market")!;
      const e2 = villageMeeting(mem, map, R, maps, fm, zero).e!;
      mem.set16(0xa0, 0);
      const poor = findChoices(mem, e2, R).every((c) => !!c.blocked && c.blocked.includes("it costs"));
      mem.set16(0xa0, 1000);
      const w0 = e2.place ? mem.u8(e2.place.ds + WATER) : -1;
      const wText = takeFind(mem, map, e2, R, "buyWater");
      const watered = e2.amount === 20 && e2.market?.waterPrice === 150 && !!e2.place && mem.u8(e2.place.ds + WATER) === Math.min(WATER_MAX, w0 + 20) && mem.u16(0xa0) === 1000 - 15;
      // an older save (an hour before the first deal) has the first market back
      mem.set16(2, t0 - 1);
      const older = footMapNow(new FootMaps<EventKind>({ load: () => [...store], save: () => {} }), mem, R, map)!;
      mem.set16(2, t0);
      const same = footMapNow(new FootMaps<EventKind>({ load: () => [...store], save: () => {} }), mem, R, map)!;
      const mOf = (m: typeof fm) => m.villages.find((v) => v.tile === "market")!;
      ok(
        `village squares: the market west of ${vil.name} and the houses east (view VIL${villageView(vil)}), there before the stillsuits too (quiet); market day: a krys knife for ${price} kg (70 % of ${base}, Duncan marked as following changes nothing) to ${kTo?.name} (${k0} → ${k0 + 1}), done for the day; the houses quiet; next day 20 water for 150 kg (blocked with no spice); an older save has the market back`,
        quietEarly && shown && onMarket && e.kind === "market" && e.view === `VIL${villageView(vil)}.HSQ` && e.village?.tile === "market" && e.market?.krys === price && noDuncan &&
          choices.map((c) => c.id).join() === "buyKrys,buyWater" && choices.every((c) => !c.blocked) && bought && kText.includes(kTo!.name) && doneToday &&
          quietHomes.e === null && !!quietHomes.busy && e2.kind === "market" && e2.village!.key !== e.village!.key && poor && watered && wText.includes(e2.place!.name) &&
          mOf(older).kind === "market" && mOf(older).key === e.village!.key && mOf(same).kind === null,
        `${marks} | ${kText} | ${wText} | ${after.busy} | ${quietHomes.busy} | start ${start.x},${start.y}`,
      );

      // The sick child, at the houses: water from the nearest wind-trap, charisma, Paul's power a little, a quest at a sietch near by; Chani halves the water, Jessica (in the palace) changes nothing; turned away, charisma −2 raw.
      const RC = parseEventRules('{"market": {"on": false}, "sickChild": {"every": 1, "lasts": 1}}').rules;
      fm = footMapNow(maps, mem, RC, map)!;
      fm.atVillage = fm.villages.find((v) => v.tile === "homes")!;
      const hi = { rand: () => 1e9 };
      mem.set16(0x1176, 5);
      const c1 = villageMeeting(mem, map, RC, maps, fm, zero).e!;
      const c0 = mem.u8(0x29);
      const wb = c1.place ? mem.u8(c1.place.ds + WATER) : -1;
      const cText = takeFind(mem, map, c1, RC);
      const toldAt = c1.tellAt != null ? location(mem, c1.tellAt) : null;
      villageUsed(maps, fm, mem, RC, c1);
      const toldQ = toldAt ? questNow(toldAt, gameDay(mem), mem.u16(2), RC.quests, maps.done) : null;
      const given =
        c1.kind === "sickChild" && c1.village?.tile === "homes" && c1.amount === 5 && !!c1.place && mem.u8(c1.place.ds + WATER) === wb - 5 && mem.u8(0x29) > c0 &&
        mem.u16(0x1176) === 5 + DEFAULT_EVENTS.sickChild.power && !!toldAt && c1.rumour === toldAt.name && cText.includes(toldAt.name) && c1.told === true &&
        !!toldQ && (toldQ.told === true || questTime(toldAt, gameDay(mem), RC.quests) !== null) && maps.done.hasBy(toldKey(toldAt.n, mem.u16(2)), mem.u16(2)) &&
        c1.figures.map((f) => f.quest).join() === "MOTHER,NEIGHBOUR";
      // a later day: Chani halves it, Jessica marked as following doesn't
      mem.set16(2, mem.u16(2) + 16);
      fm = footMapNow(maps, mem, RC, map)!;
      fm.atVillage = fm.villages.find((v) => v.tile === "homes")!;
      const flag = (id: number, on: boolean) => {
        const i = characters(mem).findIndex((c) => c.id === id);
        if (i >= 0) mem.set8(0xfd8 + i * 16 + 0x0f, on ? mem.u8(0xfd8 + i * 16 + 0x0f) | 0x40 : mem.u8(0xfd8 + i * 16 + 0x0f) & ~0x40);
        return i >= 0;
      };
      const hasJess = flag(JESSICA, true);
      const cJ = villageMeeting(mem, map, RC, maps, fm, { rand: () => 10 }).e!;
      flag(JESSICA, false);
      const hasChani = flag(CHANI, true);
      const cC = villageMeeting(mem, map, RC, maps, fm, { rand: () => 10 }).e!;
      flag(CHANI, false);
      const nurses = (!hasJess || (cJ.amount === 15 && !cJ.aid)) && (!hasChani || (cC.amount === 8 && !!cC.aid?.[0]?.includes("Half")));
      // no power before Paul has his powers (DS:0x1176 < 2)
      mem.set16(0x1176, 1);
      const cP = villageMeeting(mem, map, RC, maps, fm, zero).e!;
      takeFind(mem, map, cP, RC);
      const noPower = mem.u16(0x1176) === 1;
      villageUsed(maps, fm, mem, RC, cP);
      // turned away (WALK ON): charisma −2 raw (−1 shown), over for its time
      mem.set16(2, mem.u16(2) + 16);
      fm = footMapNow(maps, mem, RC, map)!;
      fm.atVillage = fm.villages.find((v) => v.tile === "homes")!;
      const cR = villageMeeting(mem, map, RC, maps, fm, zero).e!;
      const ch0 = mem.u8(0x29);
      const rText = walkOn(cR, RC, mem);
      const refused = mem.u8(0x29) === Math.max(0, ch0 - 2) && cR.stage === "done" && rText.length > 0;
      villageUsed(maps, fm, mem, RC, cR);
      const overR = fm.atVillage?.kind === null;
      // no wind-trap with that much: blocked, nothing taken
      mem.set16(2, mem.u16(2) + 16);
      fm = footMapNow(maps, mem, RC, map)!;
      fm.atVillage = fm.villages.find((v) => v.tile === "homes")!;
      for (const l of locations(mem)) if (l.kind < 0x20 && mem.has(l.ds + WATER)) mem.set8(l.ds + WATER, 2);
      const c3 = villageMeeting(mem, map, RC, maps, fm, hi).e!;
      const dry = findChoices(mem, c3, RC)[0];
      ok(
        `village squares: a sick child at the houses takes ${c1.amount} measures from ${c1.place?.name} (${wb} → ${wb - 5}), charisma ${c0} up, Paul's power 5 → ${5 + DEFAULT_EVENTS.sickChild.power} (none below 2), the mother names ${toldAt?.name}, whose quest is then up; Chani halves the water, Jessica changes nothing; turned away charisma ${ch0} → ${Math.max(0, ch0 - 2)}; with too little water the choice is dimmed`,
        given && nurses && noPower && refused && overR && c3.amount === 15 && !!dry.blocked && dry.blocked.includes(`${c3.amount} measures`),
        `${cText} | ${rText} | ${dry.blocked}`,
      );
      // the days: every village has its own, each square its own meeting, only every few days, never on a path
      const days = Array.from({ length: 30 }, (_, d) => villageNow(vil, d, d * 16, new QuestLog(), DEFAULT_EVENTS));
      const upDays = days.filter((v) => v.some((m) => m.kind === "market")).length;
      const childDays = days.filter((v) => v.some((m) => m.kind === "sickChild")).length;
      const always = days.every((v) => v.length === 2);
      const starts = [0, 1, 2, 3, 4, 5].map((n) => villageStart(n, "market", 10, 3));
      const notVillage = villageNow({ ...vil, kind: 0x10 }, 0, 0, new QuestLog(), DEFAULT_EVENTS).length === 0;
      ok(
        `village squares: both every day; market day 1 day in 3 (${upDays}/30), a sick child 2 days in 5 (${childDays}/30), each village on its own days; none at a sietch; never a quest's end`,
        always && upDays === 10 && childDays === 12 && starts.every((d) => d <= 10 && d > 7) && new Set(starts).size > 1 && notVillage &&
          !pathKinds(mem, DEFAULT_EVENTS, map).some((k) => k === "market" || k === "sickChild") && villageKey(3, "market", 12) === "village|3|market|12",
        `starts ${starts.join()}`,
      );
      const p = parseEventRules('{"market": {"every": 4, "lasts": 2, "krys": 50, "waterPrice": 90, "water": [10, 12]}, "sickChild": {"every": 6, "lasts": 1, "water": [3, 4], "power": 3}}');
      const back = parseEventRules(eventRulesJson(p.rules));
      const bad = parseEventRules('{"market": {"every": 0, "krys": 300, "waterPrice": -1}, "sickChild": {"lasts": 99, "power": 99}}');
      ok(
        "WORLD/EVENTS.JSON market and sickChild: every, lasts, krys %, water price, water, the child's power read and written back; bad values reported",
        p.problems.length === 0 && p.rules.market.every === 4 && p.rules.market.lasts === 2 && p.rules.market.krys === 50 && p.rules.market.waterPrice === 90 && p.rules.market.amount.join() === "10,12" &&
          p.rules.sickChild.every === 6 && p.rules.sickChild.amount.join() === "3,4" && p.rules.sickChild.power === 3 && JSON.stringify(back.rules.market) === JSON.stringify(p.rules.market) &&
          JSON.stringify(back.rules.sickChild) === JSON.stringify(p.rules.sickChild) && bad.problems.length === 5 && JSON.stringify(bad.rules.market) === JSON.stringify(DEFAULT_EVENTS.market),
        bad.problems.join(" | "),
      );
    }

    // The village squares' pictures and people: HD/VILLAGE/<TILE><n>.PNG per village view and square, HD/QUEST/<ID>.PNG per person, spots by person.
    {
      const paths = VILLAGE_VIEWS.flatMap((v) => VILLAGE_TILES.map((t) => villageTilePath(v.view, t.tile)));
      const parsed = paths.map((x) => parseVillagePath(x));
      const views = VILLAGE_TILES.map((t) => villageTileView(3, t.tile));
      const people = QUEST_CHARS.map((c) => questCharPath(c.id));
      const keys = QUEST_CHARS.map((c) => questCharKey(c.id));
      const spots = parseSpots(JSON.stringify({ room: villageTileId(2, "homes"), spots: { MOTHER: { dx: 4, dy: -2, scale: 1.2 }, "1,2,3": { dx: 0, dy: 0, scale: 1 }, "bad key": { dx: 1 } } }));
      const mother = tileFigures("homes")[0];
      ok(
        `village squares' pictures: ${paths.length} pictures (${paths[0]} …), their spots files, one per person (${people.join(", ")}); the houses use the village view mirrored until painted; spots keyed by person`,
        paths.length === 12 && paths[0] === "HD/VILLAGE/MARKET1.PNG" && paths[1] === "HD/VILLAGE/HOMES1.PNG" &&
          parsed.every((x, i) => !!x && !x.spots && x.view === VILLAGE_VIEWS[Math.floor(i / 2)].view && x.tile === VILLAGE_TILES[i % 2].tile) &&
          JSON.stringify(parseVillagePath(villageSpotsPath(4, "market"))) === JSON.stringify({ view: 4, tile: "market", spots: true }) && parseVillagePath("HD/VILLAGE/MARKET7.PNG") === null &&
          parseVillagePath("hd/village/homes6.webp")?.tile === "homes" && views[0].file === "VIL3.HSQ" && !views[0].mirror && views[1].mirror && views[1].hdId === "village/3/HOMES" &&
          people.every((x, i) => parseQuestCharPath(x) === QUEST_CHARS[i].id) && parseQuestCharPath("HD/QUEST/DRAGON.PNG") === null && parseQuestCharPath("HD/CHAR/0X08.PNG") === null &&
          keys.every((k, i) => questCharOfKey(k)?.id === QUEST_CHARS[i].id) && questCharOfKey(0x08) === null && new Set(keys).size === keys.length &&
          Object.keys(spots).sort().join() === "1,2,3,MOTHER" && spots.MOTHER.scale === 1.2 && mother.quest === "MOTHER" && tileFigures("market").every((f) => !!questChar(f.quest!)),
        Object.keys(spots).join(),
      );
      // a person's picture may be wider than the figure drawn in their place: nothing cut off, head and feet where the figure's are
      {
        const outline = { x: 3, y: 2, w: 30, h: 72, boxW: 36, boxH: 76 };
        const pic = (w: number, h: number, x0: number, x1: number) => {
          const data = new Uint8ClampedArray(w * h * 4);
          for (let y = 10; y < h - 10; y++) for (let x = x0; x < x1; x++) data[(y * w + x) * 4 + 3] = 255;
          return { width: w, height: h, data };
        };
        const broad = pic(700, 1000, 20, 680); // arms held out
        const narrow = fitCharPicture(broad, outline)!;
        const wide = fitWidePicture(broad, outline);
        const shaped = fitWidePicture(pic(360, 912, 40, 320), outline); // painted over the template
        const box = wideBox({ x: 100, y: 50, w: 36, h: 76 });
        ok(
          "village people: a picture up to twice as wide as the figure is drawn whole, its head and feet where the figure's are; one with the box's own shape lands in the middle",
          narrow.clipped > 0.1 && wide.clipped === 0 && wide.dy === narrow.dy && wide.dh === narrow.dh && wide.height === narrow.height && Math.abs(wide.width - narrow.width * (1 + 2 * WIDE)) <= 1 &&
            Math.abs(wide.dx + wide.dw / 2 - (narrow.dx + narrow.dw / 2 + narrow.width * WIDE)) < 0.5 && shaped.clipped === 0 && shaped.dw === 360 && Math.abs(shaped.dx + 180 - shaped.width / 2) <= 1 &&
            box.x === 82 && box.w === 72 && box.y === 50 && box.h === 76,
          `cut off before ${(narrow.clipped * 100).toFixed(0)} %, now ${wide.clipped}`,
        );
        // the hour's light on them: none by day, the ground's change softened by night (never black, never as dark as the ground)
        {
          const ground = new Uint8Array(ROOM_W * ROOM_H).fill(0x40);
          const scene = (now: [number, number, number]) =>
            ({ room: ground, roomDrawn: new Uint8Array(ROOM_W * ROOM_H).fill(1), palette: new Map([[0x40, now]]), paletteAt: () => new Map([[0x40, [200, 100, 60]]]) }) as unknown as Parameters<typeof peopleMap>[0];
          const night = peopleMap(scene([50, 25, 60]))!;
          const gain = [night[0], night[5], night[10]];
          ok(
            "village people: unchanged by day; at night they take part of the ground's light (softened)",
            peopleMap(scene([200, 100, 60])) === null && peopleMap({ ...scene([1, 1, 1]), paletteAt: null }) === null && Math.abs(gain[0] - 0.55) < 0.01 && Math.abs(gain[1] - 0.55) < 0.01 && Math.abs(gain[2] - 1) < 0.01,
            gain.map((x) => x.toFixed(2)).join(),
          );
        }
        // the smaller people stand further back: everybody's eyes at the horizon's height (a figure is about 76 rows tall, its eyes 7 % down)
        const DIV = [0x100, 0x120, 0x140, 0x160, 0x180, 0x1c0, 0x200, 0x280];
        const eyes = VILLAGE_TILES.map((t) => tileFigures(t.tile).map((f) => f.feet - 0.93 * 76 * (0x100 / DIV[f.flags & 7])));
        ok("village people: the smaller ones stand further back (all their eyes at one height)", eyes.every((e) => Math.max(...e) - Math.min(...e) < 1.5), eyes.map((e) => e.map((x) => x.toFixed(1)).join()).join(" | "));
        const prompts = VILLAGE_VIEWS.flatMap((v) => VILLAGE_TILES.map((t) => villageTilePrompt(v.view, t.tile, undefined, true)));
        ok(
          "village squares' prompts: a scene of its own for each of the twelve, the middle left open for the people, no writing, no open water",
          new Set(prompts).size === 12 && prompts.every((x) => /flat bare sand/.test(x) && /No writing/.test(x) && /No open or running water/.test(x) && !/undefined/.test(x)) && /the mother, a neighbour/.test(prompts[1]),
          prompts[0].length + " characters",
        );
        // the Remaster pack has all of them
        const pack = [...readdirSync(join(ROOT, "packs/remaster/HD/VILLAGE")).map((f) => `HD/VILLAGE/${f}`), ...readdirSync(join(ROOT, "packs/remaster/HD/QUEST")).map((f) => `HD/QUEST/${f}`)];
        ok("the Remaster pack has the twelve squares, the five people and the green Fremen", pack.filter((f) => parseVillagePath(f) && !parseVillagePath(f)!.spots).length === 12 && pack.filter((f) => parseQuestCharPath(f)).length === 5 && existsSync(join(ROOT, "packs/remaster/HD/CHAR/0X10.PNG")), String(pack.length));
      }
      // the picture a person is drawn from: their own (by quest key), else the nearest look's HD/CHAR picture, else none
      const fig = { look: 0x08, hdLook: questCharKey("MOTHER") } as Parameters<typeof figurePicKey>[0];
      ok(
        "village people: their own HD/QUEST picture first, else the look's HD/CHAR picture, else the game's pixels",
        figurePicKey(fig, new Set([questCharKey("MOTHER"), 0x08])) === questCharKey("MOTHER") && figurePicKey(fig, new Set([0x08])) === 0x08 && figurePicKey(fig, new Set()) === null && figurePicKey(fig, null) === null,
      );
    }

    // Permanent spots: a spice blow's quest end stays on the map (*), a harvester renews the field there two days later; caps, regions, the rules file.
    {
      type Sq = { x: number; y: number };
      const sk = (q: Sq) => `${q.x},${q.y}`;
      const routeTo = (from: Sq, to: Sq, blocked: (q: Sq) => boolean): Sq[] => {
        const prev = new Map<string, Sq | null>([[sk(from), null]]);
        const queue = [from];
        while (queue.length) {
          const a = queue.shift()!;
          if (a.x === to.x && a.y === to.y) break;
          for (const d of SQUARE_DIRS) {
            const b = { x: a.x + d.x, y: a.y + d.y };
            if (Math.abs(b.x) > 12 || Math.abs(b.y) > 12 || prev.has(sk(b)) || (blocked(b) && sk(b) !== sk(to))) continue;
            prev.set(sk(b), a);
            queue.push(b);
          }
        }
        const out: Sq[] = [];
        for (let q: Sq | null | undefined = to; q && sk(q) !== sk(from); q = prev.get(sk(q))) out.unshift(q);
        return out;
      };
      const dirOf = (a: Sq, b: Sq) => (SQUARE_DIRS.findIndex((d) => d.x === b.x - a.x && d.y === b.y - a.y) + 1) as 1 | 2 | 3 | 4;
      const { mem, map, ctx } = fresh(savs[0]);
      mem.set8(0x2a, WORM_STAGE + 1);
      const home = location(mem, place(mem).location)!;
      const offs = EVENT_KINDS.filter((k) => k !== "spiceBlow").map((k) => `"${k}": {"on": false}`).join(", ");
      const R = parseEventRules(`{${offs}, "quests": {"sietches": 1, "length": [5, 5], "timed": 0}}`).rules;
      const store = new Map<string, number>();
      const maps = new FootMaps<EventKind>({ load: () => [...store], save: (e) => (store.clear(), e.forEach(([k, v]) => store.set(k, v))) });
      const w = newDesertWalk();
      stepOut(ctx, map, 0xff, w);
      const fm = footMapNow(maps, mem, R, map)!;
      footStepTo(fm, mem.u16(4), mem.u16(6));
      const sq = fm.path!.squares;
      const q = sq[sq.length - 1];
      const walk = (path: Sq[]) => {
        let atQ = false;
        let at: Sq = fm.you;
        for (const s2 of path) {
          walkDesert(ctx, map, dirOf(at, s2), w);
          atQ = footStepTo(fm, mem.u16(4), mem.u16(6));
          at = s2;
        }
        return atQ;
      };
      const atQ = walk([...routeTo(fm.you, sq[0], (s2) => (!s2.x && !s2.y) || sq.slice(1).some((x) => x.x === s2.x && x.y === s2.y)), ...sq.slice(1)]);
      fm.met = true;
      const e = questMeeting(maps, fm, mem, R, newEventState(), map) as FindEncounter;
      const spot = fm.spots.find((c) => c.kind === "spiceBlow");
      const logged = [...store.keys()].find((k) => k.startsWith("spot|spiceBlow|"));
      const parsed = logged ? parseSpotKey(logged) : null;
      const star = squareAt(fm, q) === "*" && knownSquares(fm).some((k) => k.k === "*");
      // its path is over: walked squares, no B / - / Q (the spot stands on its own)
      const pathOver = pathBecameSpot(fm) && squareAt(fm, sq[0]) === "X" && !knownSquares(fm).some((k) => k.k === "B" || k.k === "-" || k.k === "Q");
      // one log for both tabs: a second set of maps on the same log has the spot too
      const other = new FootMaps<EventKind>(maps.done);
      const shared = other.done === maps.done && spotsNow(mem, R, other.done).some((c) => c.kind === "spiceBlow" && c.homeN === home.n);
      // gather it (a use: busy 2 days)
      const g = takeFind(mem, map, e, R, "gather", { rand: () => 99 });
      if (e.taken && e.spot) maps.spotUsed(fm, e.spot.key);
      const busyNow = spotMeeting(mem, map, R, fm, spot!).busy ?? "";
      // two days later, from the same sietch: step back onto the spot
      const shiftDays = (n: number) => mem.set16(2, (mem.u16(2) + 16 * n) & 0xffff);
      shiftDays(2);
      const fm2 = footMapNow(maps, mem, R, map)!;
      footStepTo(fm2, mem.u16(4), mem.u16(6));
      const sp2 = fm2.spots.find((c) => c.kind === "spiceBlow")!;
      const route2 = routeTo(fm2.you, sp2.s, () => false);
      let at2: Sq = fm2.you;
      for (const s2 of route2) {
        walkDesert(ctx, map, dirOf(at2, s2), w);
        footStepTo(fm2, mem.u16(4), mem.u16(6));
        at2 = s2;
      }
      const onIt = fm2.atSpot?.key === sp2.key;
      mem.set8(home.ds + 0x14, 0);
      const r0 = spotMeeting(mem, map, R, fm2, sp2);
      const blocked = r0.e ? findChoices(mem, r0.e, R)[0].blocked ?? "" : "";
      mem.set8(home.ds + 0x14, 2);
      mem.set8(home.ds + DENSITY, 100);
      const r = spotMeeting(mem, map, R, fm2, sp2);
      const ch = r.e ? findChoices(mem, r.e, R) : [];
      const renewText = r.e ? takeFind(mem, map, r.e, R, "harvest") : "";
      const d1 = mem.u8(home.ds + DENSITY);
      const h1 = mem.u8(home.ds + 0x14);
      ok(
        `permanent spots: a spice blow's quest end near ${home.name} becomes a spot (* at Q, kept in the quest log, shared by the tabs; its path over); gathered, busy 2 days; then a harvester renews ${home.name}'s field by ${r.e?.renew?.levels} levels (100 → ${d1}) and is worn out (2 → ${h1}); blocked without one`,
        atQ && e?.kind === "spiceBlow" && !!e.blow && e.spot?.kind === "spiceBlow" && !!spot && star && pathOver && shared && parsed?.kind === "spiceBlow" && parsed.homeN === home.n && parsed.region === home.region &&
          g.length > 0 && busyNow.includes("in 2 days") && onIt && r0.e?.renew != null && blocked.includes("no harvester") && r.e?.renew != null && ch[0].action === "SEND A HARVESTER" && !ch[0].blocked &&
          meetText(r.e, R).includes("old spice blow") && [2, 3].includes(r.e.renew!.levels) && d1 === 100 + r.e.renew!.levels * DENSITY_LEVEL && h1 === 1 && renewText.includes("wears the harvester out") && r.e.taken === true,
        `${g} | ${busyNow} | ${blocked} | ${renewText}`,
      );
      // caps: 4 spice blows a game, one per region; cisterns the same; the botanists 2, the Reverend Mothers 1
      const mk = (kind: Spot["kind"], region: number, n: number): Spot => ({ key: `k${kind}${n}`, kind, home: "x", homeN: n, region, lon: n, latF: 0, every: 2 });
      const blows = [mk("spiceBlow", 1, 1), mk("spiceBlow", 2, 2), mk("spiceBlow", 3, 3)];
      const caps =
        spotOpen("spiceBlow", blows, 4, R) && !spotOpen("spiceBlow", blows, 2, R) && !spotOpen("spiceBlow", [...blows, mk("spiceBlow", 4, 4)], 5, R) &&
        spotOpen("cistern", blows, 2, R) && !spotOpen("cistern", [mk("cistern", 2, 9)], 2, R) && spotOpen("cistern", [mk("cistern", 2, 9)], 3, R) &&
        spotOpen("botanists", [mk("botanists", 1, 5)], 1, R) && !spotOpen("botanists", [mk("botanists", 1, 5), mk("botanists", 2, 6)], 3, R) &&
        !spotOpen("reverendMothers", [mk("reverendMothers", 1, 7)], 2, R) && spotOpen("spiceCache", blows, 1, R);
      // a full game: no more spice blow quests (footMapNow leaves the kind out)
      const full = parseEventRules(`{${offs}, "quests": {"sietches": 1, "length": [5, 5], "timed": 0}, "spots": {"spiceBlow": {"max": 1}}}`).rules;
      const noMore = footMapNow(new FootMaps<EventKind>({ load: () => [...store], save: () => {} }), mem, full, map);
      // spots read back from the log, and an old camp key (found before camps came from quests)
      const log2 = new QuestLog();
      log2.addAt(logged!, dayStart(1));
      log2.addAt(`camp:${home.n}:found`, dayStart(1));
      const back = spotsNow(mem, { ...R, botanists: { ...R.botanists, on: true } }, log2, dayStart(5));
      const before = spotsNow(mem, R, log2, 0);
      ok(
        "permanent spots: at most 4 spice blows and 4 cisterns a game (one per region), 2 botanists' camps, 1 Reverend Mothers' cave; a game that has its share lays no more; the log's spots come back (an old camp too), not before their day",
        caps && !noMore?.path && back.some((c) => c.kind === "spiceBlow" && c.homeN === home.n && c.every === DEFAULT_SPOTS.spiceBlow.every) && back.some((c) => c.kind === "botanists" && c.key === `camp:${home.n}`) && before.length === 0 &&
          questSpotKey("cistern", 3, 2, -1, 5) === "spot|cistern|3|2|65535|5" && parseSpotKey("spot|nope|1|1|1|1") === null,
        `${back.map((c) => c.key).join(" ")}`,
      );
      // the rules file: spots read, written back, bad values reported
      const pr = parseEventRules('{"spots": {"spiceBlow": {"max": 2, "every": 4}, "botanists": {"max": 1}}}');
      const prBack = parseEventRules(eventRulesJson(pr.rules));
      const prBad = parseEventRules('{"spots": {"spiceBlow": {"max": 99, "when": 1}, "wreck": {"max": 1}, "botanists": {"every": 3}}}');
      ok(
        "WORLD/EVENTS.JSON spots: max and every read and written back; bad ones reported; the botanists met at quests' ends unless a pack pins their camp",
        pr.problems.length === 0 && pr.rules.spots.spiceBlow.max === 2 && pr.rules.spots.spiceBlow.every === 4 && pr.rules.spots.botanists.max === 1 &&
          JSON.stringify(prBack.rules.spots) === JSON.stringify(pr.rules.spots) && prBack.problems.length === 0 && prBad.problems.length === 4 && prBad.rules.spots.spiceBlow.max === DEFAULT_SPOTS.spiceBlow.max &&
          parseEventRules("{}").rules.botanists.place === "" && campSpot(mem, parseEventRules("{}").rules.botanists) === null && pathKinds(mem, parseEventRules("{}").rules, map).includes("botanists"),
        prBad.problems.join(" | "),
      );
      // the map: the spot shows over its sietch, its colour; its card line
      const info = mapInfo(mem, map, { spots: { spots: spotsNow(mem, R, maps.done), done: maps.done } });
      const hp = info.places.find((x) => x.place.ds === home.ds);
      const marks = spotMarksAt(info, (lon, lat) => ({ x: (lon >> 2) & 0xff, y: (lat & 0x7f) + 10 }));
      const layer = new Layer(320, 200);
      const mr = marks[0] ? drawSpotMarks(layer, marks[0].at, marks[0].spots) : null;
      const cols = new Set<number>();
      layer.px.forEach((c) => c >= DIRECT && cols.add(c & 0xffffff));
      const [cr, cg, cb] = SPOT_RGB.spiceBlow;
      const lines = hp ? cardLines(hp, info).map((l) => l.map((x) => (x.t === "text" ? x.s : x.t === "swatch" ? "■" : "")).join("")) : [];
      ok(
        `map: ${home.name}'s spice blow as an orange mark over it, and on its card`,
        info.spots.length === 1 && info.spots[0].homeDs === home.ds && marks.length === 1 && marks[0].home === home.name && marks[0].spots[0].kind === "spiceBlow" &&
          !!mr && cols.has((cr << 16) | (cg << 8) | cb) && lines.some((l) => l.startsWith("■") && l.includes("A spice blow's field")),
        lines.join(" | "),
      );
    }
  } else skip("meetings in the desert", "needs MAP.HSQ, TABLAT.BIN, CONDIT.HSQ and a save");
}

// HD pictures in the Play tab (game/playHd.ts): the scene says which picture, where the figures go.
console.log("\nHD in the Play tab:");
{
  const stil = join(ROOT, "Stilgar.SAV");
  const sample = join(ROOT, "SampleSave.SAV");
  const need = ["PALACE.SAL", "POR.HSQ", "PERS.HSQ", "SKYDN.HSQ"].every((f) => existsSync(join(GD, f)));
  if (existsSync(stil) && need) {
    const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
    const ix = indexPlayHd(
      ["HD/ROOM/PALACE/0X61.PNG", "HD/ROOM/PALACE/0X61.JSON", "HD/CHAR/0X00.PNG", "HD/VIEW/DS1@09.PNG", "HD/VIEW/DS1@0A.WEBP", "WORLD/PLACES.JSON", "DUNE37S1.SAV"].map((path) => ({
        path,
        blob: new Blob(["x"]),
      })),
    );
    ok(
      "play HD: a profile's files sorted into room/view pictures, spots and characters (other files ignored)",
      ix.pictures.get("room/PALACE/0x61")?.length === 1 && ix.pictures.get("view/DS1")?.length === 2 && ix.spots.has("room/PALACE/0x61") && ix.chars.has(0) && ix.pictures.size === 2,
      [...ix.pictures.keys()].join(", "),
    );

    // The throne room with Leto (as the walk & talk test sets it up).
    const m2 = new GameMemory(new DuneSave(read(stil)).data);
    m2.set16(4, 0x200a);
    m2.set16(6, 0x0180);
    m2.set16(0xfd8, 0x200a);
    m2.set16(0xfda, 0x0180);
    for (let i = 1; i < 16; i++) m2.set16(0xfd8 + 16 * i + 2, 0);
    m2.set16(0x10, 0);
    m2.set8(0xc5, 0);
    markPresent(m2);
    const sc = (await renderScene(m2, files))!;
    const t = hdTargetOf(sc);
    ok("play HD: the throne room asks for room/PALACE/0x61 (its section byte), not lit by the sky", t?.id === "room/PALACE/0x61" && !t.skyLit && sc.sectionByte === 0x61, `${t?.id} ${sc.sectionByte}`);
    const leto = sc.figures.find((f) => f.owner === 0)!;
    const section = loadSal(read(join(GD, "PALACE.SAL"))).sections[0];
    const room = renderRoomIndexed(section, (await files.sheet("POR.HSQ"))!.sprites);
    let same = 0;
    let cmdSame = 0;
    let total = 0;
    for (let i = 0; i < 320 * 152; i++) {
      if (!room.drawn[i]) continue;
      total++;
      if (sc.room[i] === room.index[i] && sc.roomDrawn[i]) same++;
      if (room.owner[i] < 0 || sc.cmdOwner![i] === room.owner[i]) cmdSame++;
    }
    ok("play HD: the scene keeps the empty room (Leto's pixels too) and which command drew each pixel, as the Rooms tab renders it", same === total && cmdSame === total, `${same}/${cmdSame}/${total}`);
    const vis = sc.owner.reduce((n, o) => n + (o === 0 ? 1 : 0), 0);
    ok(
      "play HD: Leto is a figure at the slot command that draws him, with his box and every pixel his sprites drew",
      !!leto && !!leto.slot && slotsOf(section).some((s) => s.order === leto.slot!.order && s.x === leto.box.x) && leto.box.x === 186 && leto.box.w > 10 && leto.pix.length >= vis && vis > 100 && leto.look === 0,
      `box ${JSON.stringify(leto?.box)} pix ${leto?.pix.length} visible ${vis}`,
    );
    const at = (m: Int16Array) => {
      const xs: number[] = [];
      const ys: number[] = [];
      for (let i = 0; i < 320 * 152; i++) if (m[i] === 0) (xs.push(i % 320), ys.push(Math.floor(i / 320)));
      return { n: xs.length, x0: Math.min(...xs), x1: Math.max(...xs), y1: Math.max(...ys) };
    };
    const still = at(hdOwnerMap(sc, placeFigures(sc, {}, null), null));
    const orig = at(sc.owner);
    ok("play HD: unmoved, Leto is clicked where the game draws him", still.n === orig.n && still.x0 === orig.x0 && still.x1 === orig.x1, JSON.stringify(still));
    const key = `${leto.slot!.x},${leto.slot!.y},${leto.slot!.flags}`;
    const moved = at(hdOwnerMap(sc, placeFigures(sc, { [key]: { dx: -40, dy: 0, scale: 1 } }, null), null));
    ok("play HD: moved 40 px left by the room's spots, he's clicked there", moved.x0 === orig.x0 - 40 && moved.x1 === orig.x1 - 40 && moved.n === orig.n, JSON.stringify(moved));
    const cutY = leto.box.y + Math.floor(leto.box.h / 2);
    const cutMap = at(hdOwnerMap(sc, placeFigures(sc, { [key]: { dx: 0, dy: 0, scale: 1, cut: cutY, tilt: 0 } }, null), null));
    ok("play HD: a cut line hides him below it", cutMap.y1 < cutY && cutMap.n < orig.n && cutMap.n > 0, `${cutMap.y1} < ${cutY}`);
    const big = placeFigures(sc, { [key]: { dx: 0, dy: 0, scale: 1.5 } }, new Set([0]))[0];
    const cover = slotCovers(sc.cmdOwner!, sc.slots);
    const pic = at(hdOwnerMap(sc, [big], cover));
    ok(
      "play HD: with his HD picture, 1.5× around his feet, he's clicked over the bigger box (feet in place)",
      big.pic && Math.abs(big.dst.y + big.dst.h - (leto.box.y + leto.box.h)) < 1e-9 && pic.n > orig.n * 1.8 && pic.x1 - pic.x0 > (orig.x1 - orig.x0) * 1.3,
      JSON.stringify(pic),
    );

    // A view from outside: lit by the sky, the picture painted for the closest light.
    if (existsSync(sample)) {
      const m3 = new GameMemory(new DuneSave(read(sample)).data);
      const view = (await renderScene(m3, files))!;
      const vt = hdTargetOf(view);
      ok("play HD: SampleSave starts outside Carthag-Tuek: a view lit by the sky, named after its backdrop", !!vt?.skyLit && vt.id === `view/${view.backdrop!.replace(/\.HSQ$/, "")}` && !!view.paletteAt, `${vt?.id}`);
      const day = (h: number) => {
        m3.set16(2, (m3.u16(2) & ~15) | h);
        return renderScene(m3, files);
      };
      const noon = (await day(6))!;
      const night = (await day(15))!;
      const atNoon = chooseLight(noon, [9])!;
      const atNight = chooseLight(night, [9])!;
      const both = chooseLight(night, [9, night.sky!])!;
      ok(
        "play HD: at daytime (sky 9, or 9 + 4·day: the same colours) a picture painted for light 9 shows as painted; at night it's recoloured, unless there's a night picture",
        ((noon.sky! - 8) & 3) === 1 && atNoon.same && !atNight.same && both.light === night.sky && both.same,
        `noon sky ${noon.sky}, night sky ${night.sky}`,
      );
      const ref = roomImage(night, atNight.pal);
      const now = roomImage(night, atNight.now);
      let differ = 0;
      for (let i = 0; i < ref.length; i += 4) if (ref[i + 3] && (ref[i] !== now[i] || ref[i + 2] !== now[i + 2])) differ++;
      ok("play HD: the view's daytime and night colours differ (what the recolouring maps between)", differ > 10000, `${differ} pixels`);
      // A new place's own view: recoloured by height only (bandTransfer).
      const band = bandTransfer(ref, now);
      const tinted = tintPicture(ref, 320, 152, band);
      let err = 0;
      let cnt = 0;
      let flat = true;
      for (let i = 0; i < 320 * 152; i++) {
        if (!now[i * 4 + 3]) continue;
        for (let c = 0; c < 3; c++) err += Math.abs(tinted[i * 4 + c] - now[i * 4 + c]);
        cnt += 3;
      }
      for (let y = 0; y < 152 && flat; y++) for (let k = 0; k < 4; k++) if (band[y * 320 * 4 + k] !== band[(y * 320 + 319) * 4 + k]) flat = false;
      ok("play HD: a new place's own view is recoloured by height only (the same map across each row), still close to the game's night", flat && err / cnt < 25, `mean error ${(err / cnt).toFixed(1)} of 255`);
      // The desert: a dune view with someone standing in it.
      const dune = await renderView(m3, files, "DN20.HSQ", [{ look: 14, x: 150, feet: 120, flags: 0 }]);
      const dt = hdTargetOf(dune);
      const f = dune.figures[0];
      ok(
        "play HD: a dune view takes HD/VIEW/DN20@LL pictures; a Fremen standing in it is a figure with its box (feet at 120)",
        dt?.id === "view/DN20" && dt.skyLit && f?.owner === OWNER_FIGURE && f.box.y + f.box.h === 120 && f.pix.length > 50,
        `${dt?.id} ${JSON.stringify(f?.box)}`,
      );
    }
    // A new place's own pictures: HD/PLACE/<folder>/ROOM<n>, else the borrowed room's.
    ok(
      "place pictures: HD/PLACE/<FOLDER>/ROOM<n>[@LL] names, folders made from names",
      placePicturePath("HIDDEN_OASIS", 1, "webp", 9) === "HD/PLACE/HIDDEN_OASIS/ROOM1@09.WEBP" &&
        parsePlacePath("hd/place/hidden_oasis/room3.png")?.room === 3 &&
        parsePlacePath("HD/PLACE/OASIS/ROOM2.JSON")?.spots === true &&
        parsePlacePath("HD/PLACE/OASIS/ROOM1@09.JSON") === null &&
        parseHdPath("HD/PLACE/OASIS/ROOM2.PNG") === null &&
        artFolder("Sietch d'Été  2") === "SIETCH_D_ETE_2" &&
        artFolder("!!!") === "PLACE",
      artFolder("Sietch d'Été  2"),
    );
    const mapPath = join(GD, "MAP.HSQ");
    if (existsSync(sample) && existsSync(mapPath) && existsSync(join(GD, "TABLAT.BIN"))) {
      const mem = new GameMemory(new DuneSave(read(sample)).data);
      const map = new WorldMap(decodeMap(read(mapPath)), read(join(GD, "TABLAT.BIN")));
      map.mark(mem);
      const here = location(mem, place(mem).location)!;
      const lon = mem.u16(here.ds + 2);
      const lat = (mem.u16(here.ds + 4) << 16) >> 16;
      const parsed = parsePlaces(
        JSON.stringify({ places: [{ name: "Oasis", lon: lon + 4000, lat: lat + 6, like: here.name, found: "start" }, { name: "Renamed", art: "Old name", lon: lon - 4000, lat: lat - 6, like: here.name, found: "start" }] }),
      );
      installPlaces(mem, map, parsed.places);
      ok("place pictures: each new place has a folder (its name, or \"art\" kept from before a rename)", mem.extraArt.join() === "OASIS,OLD_NAME", mem.extraArt.join());
      const e2 = emptyRoomAt(mem, 160, 2)!;
      const r2 = (await renderScene(e2, files))!;
      const r3 = (await renderScene(emptyRoomAt(mem, 160, 1)!, files))!; // room 1: the view from outside
      const base3 = hdViewPath(r3.backdrop!, 9);
      ok(
        "place pictures: a room drawn empty for its template (room 2 of the place, nobody there, the place unchanged)",
        r2.location === 160 && r2.roomNo === 2 && r2.figures.length === 0 && place(mem).location === here.n,
        `${r2.salFile} 0x${r2.sectionByte?.toString(16)}`,
      );
      const ix2 = indexPlayHd(["HD/PLACE/OASIS/ROOM2.PNG", "HD/PLACE/OASIS/ROOM2.JSON", base3, hdRoomPath(r2.salFile, r2.sectionByte!, "PNG")].map((path) => ({ path, blob: new Blob(["x"]) })));
      const own = hdPicturesFor(ix2, r2, "OASIS");
      const borrowed = hdPicturesFor(ix2, r3, "OASIS");
      const plain = hdPicturesFor(ix2, r2, null);
      ok(
        "place pictures: the place's own picture of a room wins (with its spots), other rooms borrow the room they copy, the copied place keeps its own",
        own?.id === "place/OASIS/2" && ix2.spots.has("place/OASIS/2") && borrowed?.id === hdTargetOf(r3)!.id && plain?.id === hdTargetOf(r2)!.id,
        `${own?.id} / ${borrowed?.id} / ${plain?.id}`,
      );
    }
  } else skip("HD in the Play tab", "needs Stilgar.SAV and gamedata");
}

// The live link to the original game (game/memLinkWorker.js in the emulator's
// worker, game/memLink.ts on the page): on a made-up emulator heap.
console.log("\nClose-ups, character prompts, meeting pictures, quests remembered:");
{
  // The talking heads: pieces + an animation block after the last sprite.
  const heads = ["LETO", "JESS", "HAWA", "IDAH", "GURN", "STIL", "KYNE", "CHAN", "HARA", "BARO", "FEYD", "EMPR", "HARK", "SMUG", "FRM1", "FRM2", "FRM3", "PAUL"];
  const have = heads.filter((n) => existsSync(join(GD, n + ".HSQ")));
  if (have.length === heads.length) {
    const got = heads.map((n) => {
      const f = loadSpriteFile(read(join(GD, n + ".HSQ")));
      const p = parsePortrait(f);
      if (!p) return { n, ok: false, why: "no block" };
      const bad = p.groups.flat().filter((q) => q.sprite !== 254 && (q.sprite < 0 || q.sprite >= f.count)).length;
      const framesOk = p.anims.length > 0 && p.anims.every((a) => a.length > 0 && a.every((fr) => fr.every((g) => g >= 0 && g < p.groups.length)));
      const img = portraitImage(f, p);
      let lit = 0;
      for (let i = 3; i < img.data.length; i += 4) if (img.data[i]) lit++;
      return { n, ok: !bad && framesOk && p.height === 152 && lit > img.width * img.height * 0.3, why: `${p.width}×${p.height} bad ${bad} lit ${lit}`, w: p.width };
    });
    ok("close-ups: all 18 talking heads parse (pieces, groups, animations), the character at rest covers most of its box", got.every((g) => g.ok), got.filter((g) => !g.ok).map((g) => `${g.n}: ${g.why}`).join("; ") || got.map((g) => `${g.n} ${g.w}`).join(" "));
    const leto = got.find((g) => g.n === "LETO")!;
    ok("close-ups: Leto's box is 148×152, Kynes's 256×152 (his mane)", leto.w === 148 && got.find((g) => g.n === "KYNE")!.w === 256);
    const notHeads = ["PERS", "CHANKISS"].filter((n) => existsSync(join(GD, n + ".HSQ"))).map((n) => parsePortrait(loadSpriteFile(read(join(GD, n + ".HSQ")))));
    ok("close-ups: sheets without an animation block (PERS, CHANKISS) have none", notHeads.every((p) => p === null));
  } else skip("close-ups", `needs ${heads.filter((n) => !have.includes(n)).join(", ")}`);

  const looks = CHAR_LOOKS.map((l) => l.look);
  const prompts = looks.map((l) => charPrompt(l));
  ok(
    "character prompts: every look has its close-up and a prompt naming the character, its quirks, the pose kept and a plain background",
    looks.every((l, i) => !!portraitOf(l) && prompts[i].includes(CHAR_INFO[l].quirks) && prompts[i].includes(CHAR_INFO[l].pose) && prompts[i].includes(charBackground(l)) && prompts[i].includes(lookName(l).replace(/,.*$/, ""))),
    `${looks.length} looks`,
  );
  ok(
    "character prompts: the three Fremen looks have their own close-ups (FRM1–FRM3), the green one asks for magenta, not green, behind him",
    portraitOf(0x0e) === "FRM1.HSQ" && portraitOf(0x0f) === "FRM2.HSQ" && portraitOf(0x10) === "FRM3.HSQ" && charBackground(0x10).includes("#FF00FF") && !charPrompt(0x10).includes("#00FF00") && charPrompt(0x0e).includes("#00FF00"),
  );
  ok("character prompts: Thufir keeps his sapho-stained lips, Duncan his horns of hair, the captain the figure's colours", /sapho/.test(charPrompt(2)) && /horn/.test(charPrompt(3)) && /lit purple/.test(charPrompt(0x0c)) && /Landscape/.test(charPrompt(0x11)));

  // Meeting pictures.
  const pictureKinds = EVENT_PICTURES.map((e) => e.kind);
  const paths = pictureKinds.map((k) => hdEventPath(k));
  ok(
    "meeting pictures: one path per meeting on foot (HD/EVENT/<KIND>.PNG; the village squares have their own), read back; other HD files aren't meeting pictures",
    pictureKinds.every((k, i) => parseEventPath(paths[i]) === k && parseEventPath(paths[i].replace(".PNG", ".webp")) === k) &&
      EVENT_KINDS.every((k) => pictureKinds.includes(k) === !(k === "market" || k === "sickChild")) &&
      parseEventPath("HD/ROOM/PALACE/0X61.PNG") === null && parseEventPath("HD/EVENT/NOTHING.PNG") === null && parseEventPath("HD/EVENT/TRACKS.PNG") === null && parseHdPath(paths[0]) === null,
    paths.join(" "),
  );
  const ef = eventFiles([{ path: "hd/event/wreck.jpg" }, { path: "HD/CHAR/0X00.PNG" }, { path: "HD/EVENT/SCOUTS.PNG" }]);
  ok("meeting pictures: a profile's files sorted by meeting", ef.size === 2 && ef.get("wreck")?.path === "hd/event/wreck.jpg" && ef.has("scouts"));
  {
    const camp = eventFiles([{ path: "HD/EVENT/BOTANISTS.PNG" }, { path: "HD/EVENT/BOTANISTS2.WEBP" }, { path: "HD/EVENT/BOTANISTS4.PNG" }, { path: "HD/EVENT/BOTANISTS9.PNG" }, { path: "HD/EVENT/WRECK2.PNG" }]);
    const pick = (n: number) => eventPictureFor(camp, "botanists", n)?.path;
    const pieces = (n: number) => campPieces(CAMP_SEED).filter((q) => q.from <= n && (q.until === undefined || n < q.until)).length;
    ok(
      "meeting pictures: the botanists' camp has a picture per look (HD/EVENT/BOTANISTS<n>), a look without one uses the look before, else the plain one; other meetings have no looks; the camp's pieces grow look by look",
      hdEventPath("botanists", "png", 3) === "HD/EVENT/BOTANISTS3.PNG" && parseEventFile("HD/EVENT/BOTANISTS3.PNG")?.stage === 3 && parseEventFile("HD/EVENT/BOTANISTS9.PNG") === null &&
        parseEventFile("HD/EVENT/WRECK2.PNG") === null && camp.size === 3 && camp.has(eventKey("botanists", 2)) &&
        pick(1) === "HD/EVENT/BOTANISTS.PNG" && pick(2) === "HD/EVENT/BOTANISTS2.WEBP" && pick(3) === "HD/EVENT/BOTANISTS2.WEBP" && pick(5) === "HD/EVENT/BOTANISTS4.PNG" &&
        eventSlots() === EVENT_PICTURES.length - 1 + CAMP_LOOKS.length && [1, 2, 3, 4].every((n) => pieces(n + 1) > pieces(n)) && pieces(1) >= 4,
      `${[1, 2, 3, 4, 5].map(pieces).join(" ")}`,
    );
    const p3 = eventPrompt("botanists", undefined, false, 3);
    ok(
      "meeting prompts: a look of the camp says what it is now, all five looks, and to keep it the same place; the cistern is in the green, the trader by his water tank",
      p3.includes(CAMP_LOOKS[2]) && p3.includes("look 3 of 5") && CAMP_LOOKS.every((l) => p3.includes(l)) && /everything of look 2/.test(p3) &&
        /green/.test(eventPrompt("cistern")) && /water tank/.test(eventPrompt("trader")) && eventPrompt("trader", undefined, true).includes(CHAR_INFO[0x0d].quirks),
    );
  }
  ok(
    "meeting pictures: a prompt for each, with its scene, daylight and the screen's shape",
    EVENT_PICTURES.length === EVENT_KINDS.length - 2 &&
      EVENT_PICTURES.every((e) => {
        const t = eventPrompt(e.kind);
        return e.scene.replace("{camp}", e.stages?.[0] ?? "").split("{place}").every((part) => t.includes(part)) && !t.includes("{camp}") && !t.includes("{place}") && t.includes("daylight") && t.includes("1920×1094");
      }),
  );
  {
    const people = EVENT_PICTURES.filter((e) => e.people).map((e) => `${e.kind}:${e.people!.looks.map((l) => l.look).join("+")}`).join(",");
    const fremen = eventPrompt("strayFremen", undefined, true);
    const patrol = eventPrompt("scouts", undefined, true);
    ok(
      "meeting prompts with the remaster's own people: stray Fremen keep the chief's and the troop leader's looks, the patrol the captain's; meetings without people don't change",
      people === "strayFremen:14+15,scouts:12,trader:13,botanists:14+15,crashedTrader:13,deserters:12" &&
        /already painted/.test(fremen) && /two kinds/.test(fremen) && fremen.includes(`the chief (${CHAR_INFO[0x0e].quirks}; a fitted blue stillsuit (with a huge ribbed blue collar))`) &&
        fremen.includes(CHAR_INFO[0x0f].quirks) && fremen.includes(CHAR_INFO[0x0f].clothes) && !fremen.includes("sand-coloured stillsuits") && !fremen.includes("in the close-up") &&
        !/two kinds/.test(patrol) &&
        /already painted/.test(patrol) && patrol.includes(CHAR_INFO[0x0c].clothes) && /Paint the people in/.test(patrol) &&
        eventPrompt("wreck", undefined, true) === eventPrompt("wreck") && eventPrompt("strayFremen") !== fremen,
      people,
    );
  }
  const need = [...new Set(EVENT_PICTURES.map((e) => e.view)), "PERS.HSQ", "SKYDN.HSQ"].every((f) => existsSync(join(GD, f)));
  if (need) {
    const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
    const day = await Promise.all(EVENT_PICTURES.map((e) => eventScene(memoryAt(6), files, e.kind, true)));
    ok(
      "meeting pictures: each template draws its desert view, the stray Fremen and the patrol with their figures (the crashed trader his ornithopter too)",
      day.every((sc, i) => !sc.missing.length && sc.figures.length === EVENT_PICTURES[i].figures.length + (EVENT_PICTURES[i].ornis?.length ?? 0)) && day[0].figures.length === 4 && day[EVENT_PICTURES.findIndex((e) => e.kind === "scouts")].figures.length === 3 &&
        day[EVENT_PICTURES.findIndex((e) => e.kind === "crashedTrader")].figures.length === 2,
      day.map((sc) => sc.figures.length).join(" "),
    );
    const noon = eventTint(day[0]);
    const night = await eventScene(memoryAt(14), files, "strayFremen");
    const tint = eventTint(night);
    // A daylight-painted picture (the view itself) recoloured for the night comes out like the game's own night view.
    const dayImg = roomImage(night, packPalette(night.paletteAt!(9)));
    const nightImg = roomImage(night, packPalette(night.palette));
    let before = 0;
    let after = 0;
    let n = 0;
    if (tint) {
      const out = tintPicture(dayImg, 320, 152, tint);
      for (let i = 0; i < 320 * 152; i++) {
        if (!dayImg[i * 4 + 3]) continue;
        n++;
        for (let c = 0; c < 3; c++) {
          before += Math.abs(dayImg[i * 4 + c] - nightImg[i * 4 + c]);
          after += Math.abs(out[i * 4 + c] - nightImg[i * 4 + c]);
        }
      }
    }
    ok(
      "meeting pictures: painted in daylight, recoloured by height for the night (nothing to do at noon)",
      noon === null && !!tint && n > 0 && after < before * 0.35,
      `mean error ${(before / n / 3).toFixed(1)} → ${(after / n / 3).toFixed(1)} of 255`,
    );
  } else skip("meeting picture templates", "needs the dune views, PERS.HSQ and SKYDN.HSQ");
  const scouts = scoutFigures();
  ok("the Harkonnen patrol is seen in the Play tab (three soldiers in the hollow)", scouts.length === 3 && scouts.every((f) => f.look === 0x0c));
  ok(
    "the crashed trader stands by his ornithopter (the smuggler's look), the Reverend Mother and two Sayyadinas at the cave's mouth (Harah's look, the two beside her smaller)",
    crashFigures().length === 1 && crashFigures()[0].look === 0x0d && crashFigures()[0].x > CRASH_ORNI.x + 100 &&
      mothersFigures().length === 3 && mothersFigures().every((f) => f.look === 0x08) && mothersFigures().slice(1).every((f) => (f.flags & 7) > (mothersFigures()[0].flags & 7)),
  );

  // Quests done, kept between visits.
  let kept: [string, number][] = [];
  const store = { load: () => kept, save: (e: [string, number][]) => (kept = e) };
  const a = new QuestLog(store);
  const t40 = dayStart(40) + 5; // day 40, 5 hours in
  a.addAt("12:3", t40);
  a.addAt("12:3", t40 + 20); // done before: stays at the first time
  a.addAt("7:1", dayStart(41));
  const b = new QuestLog(store);
  ok(
    "quests done: kept in the store and read back, stamped by the game hour (DS:2): a save from before brings the quest back, even an hour before on the same day",
    kept.length === 2 && b.hasBy("12:3", t40) && b.hasBy("12:3", dayStart(60)) && !b.hasBy("12:3", t40 - 1) && dayOfTime(t40 - 1) === 40 && b.dayOf("12:3") === 40 && b.timeOf("12:3") === t40 &&
      b.hasBy("7:1", dayStart(41)) && !b.hasBy("9:9", dayStart(50)) && b.size === 2,
    JSON.stringify(kept),
  );
  for (let i = 0; i < MAX_QUESTS_DONE + 20; i++) b.addAt(`x:${i}`, 1);
  const c = new QuestLog(store);
  ok("quests done: the latest kept (at most " + MAX_QUESTS_DONE + "), forget clears the store", c.size === MAX_QUESTS_DONE && c.hasBy(`x:${MAX_QUESTS_DONE + 19}`, 1) && !c.hasBy("12:3", dayStart(99)) && (c.clear(), kept.length === 0 && new QuestLog(store).size === 0));
  const broken = new QuestLog({ load: () => { throw new Error("no storage"); }, save: () => undefined });
  ok("quests done: no storage, nothing kept (no error)", broken.size === 0 && (broken.addAt("1:1", 2), broken.hasBy("1:1", 2)));
  // an old day-stamped log (before the hour stamps): each entry from the first hour of its day, so done as before
  const moved = migrateDayLog([["12:3", 40], ["follow|5|traderReturns|7|x", 10], ["0:0", 0]]);
  const ml = new QuestLog({ load: () => moved, save: () => undefined });
  ok(
    "quests done: an old log of days moves to hours, each done from the start of its day (dayOf as before)",
    ml.dayOf("12:3") === 40 && ml.hasBy("12:3", dayStart(40)) && !ml.hasBy("12:3", dayStart(40) - 1) && ml.dayOf("follow|5|traderReturns|7|x") === 10 && ml.dayOf("0:0") === 0 && ml.hasBy("0:0", 0),
    JSON.stringify(moved),
  );
}

console.log("\nLive link to the original game:");
{
  const savPath = join(ROOT, "SampleSave.SAV");
  if (existsSync(savPath)) {
    // A heap: DOS memory at 0x40000 (640 KB in the BIOS data area, the
    // interrupt table pointing into the BIOS), the game's data segment at
    // segment 0x1192, and two copies of the shrink table that aren't it.
    const heap = new Uint8Array(0x200000);
    const DOS = 0x40000;
    heap[DOS + 0x413] = 640 & 0xff;
    heap[DOS + 0x414] = 640 >> 8;
    for (let v = 0; v < 32; v++) heap.set([v, 0, 0x00, 0xf0], DOS + v * 4);
    const SEG = 0x1192;
    const ds = DOS + SEG * 16;
    const sig = [0x00, 0x01, 0x20, 0x01, 0x40, 0x01, 0x60, 0x01, 0x80, 0x01, 0xc0, 0x01, 0x00, 0x02, 0x80, 0x02];
    const mem = new GameMemory(new DuneSave(read(savPath)).data);
    heap.set(mem.liveImage(), ds);
    heap.set(sig, ds + 0x2774);
    heap.set(sig, 0x20000 + 0x2774); // below DOS memory (a file in the emulator's file system, say)
    heap.set(sig, 0x180000 + 0x2774); // far above it
    // The worker script in a made-up worker scope.
    type Listener = (e: { data: unknown; stopImmediatePropagation(): void }) => void;
    const listeners: Listener[] = [];
    const toPage: unknown[] = [];
    let pageListener: ((e: { data: unknown }) => void) | null = null;
    const scope = {
      Module: { HEAPU8: heap },
      addEventListener: (_: string, f: Listener) => listeners.push(f),
    };
    const post = (m: unknown) => {
      toPage.push(m);
      const l = pageListener;
      if (l) setTimeout(() => l({ data: m }), 0);
    };
    let stopped = 0;
    const toWorker = (m: unknown) => setTimeout(() => listeners.forEach((f) => f({ data: m, stopImmediatePropagation: () => stopped++ })), 0);
    new Function("self", "importScripts", "postMessage", readFileSync(join(here, "..", "src", "game", "memLinkWorker.js"), "utf8"))(scope, () => {}, post);
    ok("live link: the worker says hello at start, so the page knows it's the emulator's", (toPage[0] as { redune?: string })?.redune === "hello");
    const fakeWorker = {
      addEventListener: (_: string, f: (e: { data: unknown }) => void) => (pageListener = f),
      postMessage: (m: unknown) => toWorker(m),
    } as unknown as Worker;
    const link = new MemLink(fakeWorker);
    const found = await link.find();
    ok("live link: finds the game's data segment by its shrink table, only where DOS memory lies under it", found && link.ds === SEG, `ds ${link.ds?.toString(16)}`);
    ok("live link: its messages don't reach the emulator's own handler", stopped >= 1);
    const snap = await link.snapshot([[0x4735, 1]]);
    ok(
      "live link: a snapshot reads like the save (where you are, the time, the troops) plus bytes the save doesn't hold",
      !!snap && snap.mem.u16(4) === mem.u16(4) && snap.mem.u16(6) === mem.u16(6) && snap.mem.u16(2) === mem.u16(2) && eq(snap.mem.liveImage(), mem.liveImage()) && snap.extra[0].length === 1,
    );
    if (snap) {
      const before = snap.mem.clone();
      const after = snap.mem.clone();
      const pop = 0x8aa + 0x1a;
      after.set8(pop, (after.u8(pop) + 25) & 0xff);
      after.set8(pop + 27, (after.u8(pop + 27) + 1) & 0xff);
      const n = await link.writeChanges(before, after);
      ok("live link: an engine change is written back into the game's memory, only the bytes that changed", n === 2 && heap[ds + pop] === after.u8(pop) && heap[ds + pop + 27] === after.u8(pop + 27) && heap[ds + 4] === mem.u8(4), `${n} bytes`);
    }
    heap[ds + 0x2774 + 3] = 0x99; // the program has gone (another one where it was)
    const lost = await link.read([[0, 2]]);
    ok("live link: once the game is gone it says so, and has to be found again", lost === null && link.ds === null);
  } else skip("live link", "needs SampleSave.SAV");
}

console.log("\nTrail clue pictures and desert views:");
{
  const all = TRAIL_PICTURES.map((t) => [t.phase, t.kind] as const);
  const kinds = (["dunes", "green"] as const).flatMap((ph) => TRAIL_CLUES[ph].map((k) => [ph, k] as const));
  ok(
    "trail pictures: one per clue kind of each phase, each drawn from a view of its own phase",
    all.length === kinds.length && kinds.every(([ph, k]) => all.some(([p2, k2]) => p2 === ph && k2 === k)) &&
      TRAIL_PICTURES.every((t) => DESERT_VIEWS.some((v) => `${v.name}.HSQ` === t.view && v.green === (t.phase === "green"))),
  );
  const paths = TRAIL_PICTURES.map((t) => hdTrailPath(t.phase, t.kind));
  ok(
    "trail pictures: HD/TRAIL/<PHASE>_<KIND>.PNG, read back to the clue, kept as HD files (their folder stays in packs)",
    paths[0] === "HD/TRAIL/DUNES_FOOTPRINTS.PNG" && hdTrailPath("green", "dewtrap", "jpeg") === "HD/TRAIL/GREEN_DEWTRAP.JPG" &&
      TRAIL_PICTURES.every((t, i) => JSON.stringify(parseTrailPath(paths[i])) === JSON.stringify({ phase: t.phase, kind: t.kind })) &&
      parseTrailPath("HD/TRAIL/GREEN_DEBRIS.PNG") === null && parseTrailPath("hd/trail/dunes_cairn.webp")?.kind === "cairn" &&
      parseTrailPath("HD/TRAIL/DUNES_CAIRN.GIF") === null && paths.every((p) => isHdFile(p)) && !isHdFile("HD/TRAIL/NOTES.TXT"),
  );
  const tf = trailFiles([{ path: "HD/TRAIL/DUNES_CAIRN.WEBP" }, { path: "HD/TRAIL/DUNES_CAIRN.PNG" }, { path: "HD/EVENT/WRECK.PNG" }, { path: "HD/TRAIL/GREEN_SEEDLINGS.PNG" }]);
  ok("trail pictures: a profile's, one per clue", tf.size === 2 && tf.get("dunes/cairn")?.path === "HD/TRAIL/DUNES_CAIRN.WEBP" && tf.has("green/seedlings"));
  const pr = trailPrompt("green", "dewtrap");
  ok("trail pictures: the prompt asks for the template's size, daylight and the clue", pr.includes("1920") && pr.includes("1094") && /dew collector/.test(pr) && /green/.test(pr));
  ok(
    "desert views: the 19 dunes DN20–DN38 and the 10 green views VG01–VG10 (every view the walk on foot can show)",
    DESERT_VIEWS.length === 29 && DESERT_VIEWS[0].name === "DN20" && DESERT_VIEWS[18].name === "DN38" && DESERT_VIEWS[19].name === "VG01" && DESERT_VIEWS[28].name === "VG10" &&
      DESERT_VIEWS.filter((v) => v.green).length === 10 && desertViewsDone(new Set([hdViewId("DN24"), hdViewId("VG03"), hdViewId("VIL1")])) === 2,
  );
  if (HAS_GD) {
    let bad: string[] = [];
    let greenPal = 0;
    for (const v of DESERT_VIEWS) {
      const f = loadSpriteFile(read(join(GD, `${v.name}.HSQ`)));
      const sp = decodeSprite(f.data, 0);
      if (sp.width !== 320 || sp.height !== 152 || sp.depth !== 8) bad.push(v.name);
      if (v.green && f.palette.size > 0) greenPal++;
      if (!v.green && f.palette.size > 0) bad.push(`${v.name} has colours`);
    }
    ok("desert views: all decode as 320×152 8-bit pictures; the dunes take the sky's colours, the green views bring some of their own", bad.length === 0 && greenPal === 10, bad.join(", "));
  } else skip("desert view files", "needs gamedata");
}

console.log("\nVehicles (ornithopter, harvester):");
{
  const { hdVehiclePath, parseVehiclePath, vehicleFiles, vehicleArt, vehicleTemplateSize, vehicleTemplate, fitVehiclePicture, vehicleOutline, ornyAnchors, harvesterAnchor, viewVehicles, vehicleStamps, colourStamps, findVehicles, vehicleHistogram, vehicleColourMap, applyColourMap, vehicleRgba, vehiclePrompt, placeVehicles, VEHICLE_SLOT, harvesterPlume } = await import("../src/game/hdVehicles");
  const { parkedOrnithopters, harvesterShown, miningWithHarvester } = await import("../src/engine/vehicles");
  const { packPalette } = await import("../src/game/hdSky");
  const { sceneRgba } = await import("../src/engine/scene");
  const { currentRecord } = await import("../src/engine/travel");
  ok(
    "vehicle pictures: HD/VEHICLE/ORNY.PNG and HARVESTER.PNG, read back, kept as HD files; one per vehicle in a profile",
    hdVehiclePath("ORNY") === "HD/VEHICLE/ORNY.PNG" && hdVehiclePath("HARVESTER", "jpeg") === "HD/VEHICLE/HARVESTER.JPG" &&
      parseVehiclePath("hd/vehicle/orny.webp") === "ORNY" && parseVehiclePath("HD/VEHICLE/HARVESTER.PNG") === "HARVESTER" &&
      parseVehiclePath("HD/VEHICLE/ORNY.GIF") === null && parseVehiclePath("HD/VEHICLE/WORM.PNG") === null &&
      isHdFile("HD/VEHICLE/ORNY.PNG") && isHdFile("HD/VEHICLE/HARVESTER.WEBP") && !isHdFile("HD/VEHICLE/NOTES.TXT") &&
      vehicleFiles([{ path: "HD/VEHICLE/ORNY.WEBP" }, { path: "HD/VEHICLE/ORNY.PNG" }, { path: "HD/CHAR/0X00.PNG" }]).size === 1,
  );
  const a = ornyAnchors(true);
  const b = ornyAnchors(false, 2);
  ok(
    "ornithopters parked (get_orni_position @0x3A95): the first at (149, 57) at a sietch, (202, 73) elsewhere, each next one 70 right and 10 down, while it's on the screen",
    a[0].x === 149 && a[0].y === 57 && a[1].x === 219 && a[1].y === 67 && a.every((p) => p.x - 81 < 320) && b.length === 2 && b[0].x === 202 && b[0].y === 73,
  );
  ok(
    "harvester (loc_04D06): at x 5 + 4·steps, y 41; the place views it shows in (sietch, palace, village, fortress), not the open dunes",
    harvesterAnchor(0).x === 5 && harvesterAnchor(3).x === 17 && harvesterAnchor(2).y === 41 &&
      viewVehicles("DS2.HSQ").harvester === 2 && viewVehicles("VIL3.HSQ").harvester === 0 && viewVehicles("DV2.HSQ").harvester === 2 &&
      viewVehicles("DN24.HSQ").harvester === null && viewVehicles("DS0.HSQ").orny === "sietch" && viewVehicles("DF1.HSQ").orny === "other" && viewVehicles("DS2.HSQ").orny === null,
  );
  const pr = vehiclePrompt("HARVESTER", { width: 924, height: 540 });
  ok("vehicle prompts: the template's size, daylight, the game's quirks; the harvester's dust left to the game", pr.includes("924×540") && /daylight/.test(pr) && /quirks/.test(pr) && /dust/.test(pr) && !/dust/.test(vehiclePrompt("ORNY", { width: 1, height: 1 }).replace(/sand dust/g, "")));
  if (HAS_GD) {
    const ornyFile = loadSpriteFile(read(join(GD, "ORNY.HSQ")));
    const moisFile = loadSpriteFile(read(join(GD, "MOIS.HSQ")));
    const orny = vehicleArt("ORNY", ornyFile)!;
    const mois = vehicleArt("HARVESTER", moisFile)!;
    const mp = parsePortrait(moisFile);
    ok("MOIS.HSQ: its last piece group is read too (11 groups; group 10 = sprite 5, the plume's last puff)", mp?.groups.length === 11 && mp.groups[10]?.[0]?.sprite === 5, `${mp?.groups.length} groups`);
    ok(
      "vehicle art: the ornithopter = draw_orni's four pieces in one box, the harvester = its body (groups 1 and 3) without the plume",
      !!orny && !!mois && orny.frames.length === 1 && mois.frames.length === 2 && orny.box.w > 150 && orny.box.h > 80 && mois.box.w > 140 && mois.box.h > 60 &&
        !!harvesterPlume(moisFile),
      `orny ${JSON.stringify(orny?.box)} mois ${JSON.stringify(mois?.box)}`,
    );
    const ts = vehicleTemplateSize(orny);
    ok("vehicle template: its box at 6 × 7.2, a picture that shape is used as it is, another shape fitted into it whole", ts.width === Math.round(orny.box.w * 6) && ts.height === Math.round(orny.box.h * 7.2) &&
      fitVehiclePicture({ width: ts.width, height: ts.height, data: new Uint8ClampedArray(ts.width * ts.height * 4).fill(255) }, vehicleOutline(orny)) === null &&
      fitVehiclePicture({ width: 1024, height: 1024, data: new Uint8ClampedArray(1024 * 1024 * 4).fill(255) }, vehicleOutline(orny)) !== null);

    const sample = join(ROOT, "SampleSave.SAV");
    if (existsSync(sample)) {
      const files = new SceneFiles(async (n) => (existsSync(join(GD, n)) ? read(join(GD, n)) : null));
      const mem = new GameMemory(new DuneSave(read(sample)).data);
      const di = currentRecord(mem);
      mem.set16(4, (mem.u16(4) & 0xff00) | 1);
      mem.set8(di + 0x15, 3);
      const parked = parkedOrnithopters(mem);
      ok("parked ornithopters (loc_03A24): in a place's first room, one per ornithopter its troops don't use", !!parked && parked.count >= 3, JSON.stringify(parked));
      const tpl = vehicleTemplate(orny, (await renderView(memoryAt(6), files, "DS0.HSQ", [], { ornithopters: { count: 1, sietch: true } })).palette);
      ok("vehicle template: the ornithopter in daylight colours on a transparent background", tpl.width === ts.width && tpl.data.some((v, i) => (i & 3) === 3 && v === 0) && tpl.data.some((v, i) => (i & 3) === 3 && v === 255));
      const found: number[] = [];
      let errNight = 0;
      let dayIdentity = false;
      let emptyFinds = 0;
      for (const hour of [6, 12, 15]) {
        mem.set16(2, (mem.u16(2) & 0xfff0) | hour);
        const sc = (await renderScene(mem, files))!;
        const stamps = vehicleStamps(orny, 0x100, ornyAnchors(true));
        colourStamps(stamps, packPalette(sc.palette));
        const rgba = sceneRgba(sc, 152);
        const hits = findVehicles(new Uint8Array(rgba.buffer), 4, stamps);
        found.push(hits.filter((h) => h.score > 0.95).length);
        if (sc.paletteAt && hour !== 6) {
          // the light shown, with three ornithopters over a good part of the view (their pixels win some indices' votes)
          const hist = new Uint32Array(256);
          const cnt = new Int32Array(256);
          const col = new Int32Array(256);
          const pal = packPalette(sc.palette);
          for (let i = 0; i < 320 * 152; i++) {
            if (!sc.roomDrawn[i]) continue;
            const ix = sc.room[i];
            hist[ix]++;
            const c = pal[sc.drawn[i] ? sc.index[i] : 0];
            if (cnt[ix] === 0) {
              col[ix] = c;
              cnt[ix] = 1;
            } else cnt[ix] += col[ix] === c ? 1 : -1;
          }
          const votes = Int32Array.from(col, (c, ix) => (cnt[ix] > 0 ? c : -1));
          const pals = new Map(SKY_IDS.map((id) => [id, packPalette(sc.paletteAt!(id))] as const));
          const l = lightOf(votes, hist, pals);
          if (l === null || pals.get(l)!.some((c, ix) => hist[ix] > 0 && c !== packPalette(sc.palette)[ix])) found.push(-1000 - hour);
        }
        emptyFinds += findVehicles(new Uint8Array(sceneRgba(sc, 152, true).buffer), 4, stamps).length;
        // mid-dissolve: the same ornithopters from the pixels drawn so far (a pass a phase of every 4×4 square)
        for (const passes of [1, 2, 5, 11]) {
          const groups = new Uint8Array(16);
          const DORDER = [321, 960, 643, 2, 320, 962, 0, 641, 3, 961, 322, 963, 642, 1, 323, 640];
          for (let k = 0; k < 16; k++) groups[k] = DORDER.indexOf((k >> 2) * 320 + (k & 3)) < passes ? 1 : 0;
          const test = drawnTest({ score: 1, gain: 1, mode: "reveal", drawn: { by: "phase", groups } })!;
          const part = new Uint8Array(rgba.buffer.slice(0));
          for (let i = 0; i < 320 * 152; i++) if (!test(i)) part.fill(0, i * 4, i * 4 + 3);
          const ph = findVehicles(part, 4, stamps, 1, test);
          if (ph.length !== hits.length) found.push(-2000 - hour * 100 - passes);
          const pe = new Uint8Array(sceneRgba(sc, 152, true).buffer.slice(0));
          for (let i = 0; i < 320 * 152; i++) if (!test(i)) pe.fill(0, i * 4, i * 4 + 3);
          emptyFinds += findVehicles(pe, 4, stamps, 1, test).length;
        }
        if (hour === 6) {
          const figs = sc.figures.filter((f) => f.vehicle === "ORNY").length;
          if (figs !== Math.min(parked!.count, 3)) found.push(-figs);
          // placed as characters for the Game tab: slot 31 (nothing in front), the picture's key
          const layer = { idx: new Uint8Array(320 * 152), list: [] as unknown[] };
          const mask = new Uint8Array(320 * 152);
          const n = placeVehicles(mask, new Uint8Array(rgba.buffer), hits, layer as never, new Map([[0x100, { x: 0, y: 0, w: 10, h: 10 }]]) as never, new Map());
          if (!(n && (layer.list[0] as { slot: number }).slot === VEHICLE_SLOT)) found.push(-100);
        }
        if (sc.paletteAt) {
          const map = vehicleColourMap(vehicleHistogram(orny), sc.paletteAt(9), sc.palette);
          if (hour === 6) dayIdentity = map === null;
          const day = vehicleRgba(orny, sc.paletteAt(9));
          const now = vehicleRgba(orny, sc.palette);
          applyColourMap(day.data, map);
          let err = 0;
          let cnt = 0;
          for (let o = 0; o < day.data.length; o += 4)
            if (now.data[o + 3]) {
              for (let c = 0; c < 3; c++) err += Math.abs(day.data[o + c] - now.data[o + c]);
              cnt += 3;
            }
          if (hour === 15) errNight = err / Math.max(1, cnt);
        }
      }
      ok("ornithopters in the Game tab's frames: all three found at day, evening and night, none in the empty view; the light shown is still found with them over the view", found.join() === "3,3,3" && emptyFinds === 0, `${found} / empty ${emptyFinds}`);
      ok("vehicle recolour: daylight = as painted; the night's colours within 8/255 of the game's own (one colour map for the machine)", dayIdentity && errNight < 8, `night ${errNight.toFixed(2)}`);

      // the harvester: in the views near the place, mining when a troop there mines with one
      const pl = locations(mem).find((l) => l.ds === di)!;
      mem.set16(4, mem.u16(di + 2));
      mem.set16(6, (mem.u16(6) & 0xff00) | mem.u8(di + 4));
      mem.set8(di + 0x14, 2);
      const view = (k: number) => ({ file: `DS${k}.HSQ`, place: pl, distance: k, green: false });
      let id = mem.u8(di + 9);
      const chain: number[] = [];
      while (id && chain.length < 68) {
        chain.push(id);
        id = mem.u8(0x8aa + 27 * (id - 1) + 1);
      }
      for (const t of chain) mem.set8(0x8aa + 27 * (t - 1) + 0x19, mem.u8(0x8aa + 27 * (t - 1) + 0x19) & 0x7f);
      const idle = harvesterShown(mem, view(1));
      if (chain.length) {
        const si = 0x8aa + 27 * (chain[0] - 1);
        mem.set8(si + 3, 0);
        mem.set8(si + 0x19, mem.u8(si + 0x19) | 0x80);
      }
      const near = harvesterShown(mem, view(1));
      const far = harvesterShown(mem, view(3));
      ok(
        "harvester (loc_04E12): shown up to as many steps away as the place has harvesters, mining (its plume) within as many steps as troops mine with one",
        !!idle && idle.k === 1 && !idle.working && (!chain.length || (near?.working === true && miningWithHarvester(mem, di) === 1)) && far === null,
        `${JSON.stringify(idle)} ${JSON.stringify(near)} ${JSON.stringify(far)} chain ${chain.length}`,
      );
      const hv = await renderView(mem, files, "DS0.HSQ", [], { harvester: { k: 0, working: true } });
      const hs = vehicleStamps(mois, 0x101, [harvesterAnchor(0)], 100);
      colourStamps(hs, packPalette(hv.palette));
      const hh = findVehicles(new Uint8Array(sceneRgba(hv, 152).buffer), 4, hs);
      ok("harvester in a frame: drawn with its dust plume, found by its body (the plume is never replaced)", hh.length === 1 && hh[0].score > 0.95 && hv.figures.some((f) => f.vehicle === "HARVESTER") && hv.figures.some((f) => f.look === 0x102 && !f.vehicle));
    } else skip("vehicles in a save", "needs SampleSave.SAV");
  } else skip("vehicle sheets", "needs gamedata");
}

console.log("\nPlay tab screen, music and sounds:");
{
  // the situations of loc_0AA96 and their songs (DS:0x375C), on a save moved about
  const stil = join(ROOT, "Stilgar.SAV");
  if (existsSync(stil)) {
    const at = (dx: number, bx: number, f?: (m: GameMemory) => void) => {
      const m = new GameMemory(new DuneSave(read(stil)).data);
      m.set16(4, dx);
      m.set16(6, bx);
      f?.(m);
      return m;
    };
    const song = (m: GameMemory, ui = {}) => {
      const c = musicFor(m, ui);
      return `${c.situation}:${SONGS[c.song]}${c.soft ? "~" : ""}`;
    };
    const base = new GameMemory(new DuneSave(read(stil)).data);
    const cases: [string, string][] = [
      [song(base), "8:SIETCHM~"], // Habbanya-Tabr, sietch layout 5
      [song(at(0x0804, 0x1680)), "9:BAGDAD~"], // sietch layout 8
      [song(at(0x0804, 0x1680, (m) => m.set8(0x2a, 0x50))), "10:MORNING~"], // late in the story
      [song(at(0x200a, 0x0180)), "11:ARRAKIS~"], // the palace
      [song(at(0x2003, 0x0180)), "10:MORNING~"], // the palace, room 3
      [song(at(0x2802, 0x2580)), "12:WORMSUIT~"], // a fortress
      [song(at(0x0501, 0x1680)), "5:WORMINTR"], // outside: hard, the song playing finishes first
      [song(at(0x0501, 0x1600, (m) => m.set8(0x11c9, 1))), "6:WARSONG~"],
      [song(base, { map: true }), "2:SEKENCE"],
      [song(base, { book: true }), "3:WATER~"],
      [song(base, { visitor: true }), "4:WORMINTR~"],
      [song(base, { scene: true }), "0:WATER~"],
    ];
    const bad = cases.filter(([a, b]) => a !== b);
    ok("music (loc_0AA96 + DS:0x375C): each situation's song, soft (fade out over 300 ticks) or hard (finish first)", bad.length === 0, JSON.stringify(bad));
    ok(
      "music: songs are resources 0xA5…0xAE, the CD playlist plays 9 of them, a soft change fades over 1.5 s",
      songFile(9) === "ARRAKIS.HSQ" && songFile(1, "M32") === "SEKENCE.M32" && songFile(0) === "" && PLAYLIST.length === 9 && Math.abs(FADE_SECONDS - 1.498) < 0.01,
      `${FADE_SECONDS}`,
    );
    ok(
      "sounds: water drips only in sietch room 4 (room_frame_task @0xC0B6), files SN1…SNA",
      dripsHere(at(0x0804, 0x1680)) && !dripsHere(base) && !dripsHere(at(0x2004, 0x0180)) && !dripsHere(at(0x0804, 0x1600)) && SOUNDS[SFX.drip] === "SN4.HSQ" && SOUNDS[SFX.landing] === "SN7.VOC",
    );

    // the menu (loc_02EFB + loc_03090), the talk menu, the Mixer Panel, paging
    const strs = (l: MenuEntry[]) => l.map((e) => e.str.toString(16) + (e.disabled ? "-" : "")).join(" ");
    const room = walkMenu(base, { freeOrnithopters: 0 });
    const people = inRoom(base).list.map((c) => (0x78 + c.id).toString(16)).join(" ");
    ok("menu: in a sietch room, SEE DUNE MAP, Mixer Panel, then the people here (Stilgar, Harah, the troop leader)", strs(room) === "98 9e " + people && people.split(" ").sort().join() === "7d,80,87", strs(room));
    const outside = walkMenu(at(0x0501, 0x1680), { freeOrnithopters: 1 });
    const noOrni = walkMenu(at(0x0501, 0x1680), { freeOrnithopters: 0 });
    ok("menu: outside, TAKE AN ORNITHOPTER (dim when none is free)", strs(outside).startsWith("98 a7 9e") && strs(noOrni).startsWith("98 a7- 9e"), `${strs(outside)} | ${strs(noOrni)}`);
    const foot = (h: number, stage: number) =>
      strs(walkMenu(at(0x0501, 0x1600, (m) => { m.set16(2, (m.u16(2) & ~15) | h); m.set8(0x2a, stage); }), { freeOrnithopters: 0 }));
    ok(
      "menu: on foot, CALL A WORM (dim before GameStage 0x4F), WAIT FOR EVENING until hour 11, then FOR MORNING",
      foot(3, 0x2c).startsWith("98 a8- a5 9e") && foot(11, 0x2c).startsWith("98 a8- a6 9e") && foot(3, 0x50).startsWith("98 a8 a5 9e"),
      `${foot(3, 0x2c)} | ${foot(11, 0x2c)} | ${foot(3, 0x50)}`,
    );
    const fly = strs(walkMenu(at(0x0501, 0x1600, (m) => m.set8(0x11c9, 1)), { freeOrnithopters: 0 }));
    ok("menu: flying, SKIP TO DESTINATION and CHANGE DESTINATION (loc_02FD7)", fly.startsWith("a9 58"), fly);
    ok(
      "talk menu: TALK TO ME, then STAY HERE for someone following you, GIVE ORDERS for a troop leader, WHAT ?, STOP TALKING",
      strs(talkMenu(base, 5)) === "90 92 95 94" && strs(talkMenu(base, 0x0f)) === "90 93 95 94" && strs([...MIXER_MENU]) === "10e 10b 10a a1",
      `${strs(talkMenu(base, 5))} | ${strs(talkMenu(base, 0x0f))}`,
    );
    const seven = Array.from({ length: 7 }, (_, i): MenuEntry => ({ str: 0x78 + i, cmd: "person", who: i }));
    const p0 = menuPage(seven, 0);
    const p1 = menuPage(seven, 1);
    const p2 = menuPage(seven, 2);
    ok(
      "menu: more than five lines go four at a time with Others... (wrapping round)",
      p0.pages === 2 && strs(p0.lines) === "78 79 7a 7b a0" && strs(p1.lines) === "7c 7d 7e a0" && strs(p2.lines) === strs(p0.lines) && menuPage(seven.slice(0, 5), 0).lines.length === 5,
      `${strs(p0.lines)} | ${strs(p1.lines)}`,
    );

    // the compass, dial, day and faces
    const c2 = panelCompass(base);
    const c1 = panelCompass(at(0x0501, 0x1680));
    const cd = panelCompass(at(0x0501, 0x1600));
    ok(
      "compass (loc_03020): the room's exits (layout 5 room 2: up, down), all four outside and in the desert, its background by place",
      c2.sprite === 0x21 && c2.arrows.join() === "true,false,true,false" && c1.sprite === 0x22 && c1.arrows.every(Boolean) && cd.sprite === 0x23 && cd.arrows.every(Boolean),
      JSON.stringify([c2, c1, cd]),
    );
    const hour = (h: number) => at(0x0502, 0x1680, (m) => m.set16(2, (m.u16(2) & ~15) | h));
    const s3 = sunMoon(hour(3));
    const s13 = sunMoon(hour(13));
    const s0 = sunMoon(hour(0));
    ok(
      "dial (DS:0x1E7E): the sun at hour 3, the moon alone at 13, both at 0",
      s3.sun?.join() === "7,183" && !s3.moon && !s13.sun && s13.moon?.join() === "12,183" && !!s0.sun && !!s0.moon,
      JSON.stringify([s3, s13, s0]),
    );
    const day = dayLabel(base);
    const n = (((base.u16(2) + 3) >> 4) % 365) + 1;
    ok("day under the dial: (day mod 365) + 1, right-aligned in 3 places", day.text === String(n).padStart(3, " ") + " " && day.x === 11 - (n < 100 ? 2 : 0) - (n < 10 ? 2 : 0), JSON.stringify(day));
    const faces = followerFaces(at(0x0502, 0x1680, (m) => { m.set8(0x1152, 4); m.set8(0x1153, 0xff); }));
    ok("faces (DS:0x1152/0x1153): a follower's face, 0xFF = an empty box", faces[0] === 4 && faces[1] === null, JSON.stringify(faces));

    // the panel drawn from ICONES + DNCHAR
    if (existsSync(join(GD, "ICONES.HSQ")) && existsSync(join(GD, "DNCHAR.BIN"))) {
      const icones = loadSpriteFile(read(join(GD, "ICONES.HSQ")));
      const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
      const art = new PanelArt(icones, fonts.small);
      const view = (o: Partial<PanelView> = {}): PanelView => ({
        lines: [{ codes: gameCodes("SEE DUNE MAP") }, { codes: gameCodes("Mixer Panel"), disabled: true }],
        compass: c2,
        sun: s3.sun,
        moon: null,
        day,
        faces: [4, null],
        head: 10,
        ...o,
      });
      const draw = (v: PanelView) => {
        const index = new Uint8Array(320 * 200);
        const drawn = new Uint8Array(320 * 200);
        drawPanel(art, v, index, drawn);
        return { index, drawn };
      };
      const a = draw(view());
      let ground = 0;
      for (let y = 162; y < 193; y++) for (let x = 254; x < 296; x++) ground += a.drawn[y * 320 + x];
      let rows = 0;
      let top = 0;
      for (let i = (PANEL_TOP + 1) * 320; i < 200 * 320; i++) rows += a.drawn[i];
      for (let x = 0; x < 320; x++) top += a.drawn[PANEL_TOP * 320 + x];
      ok(
        "panel: rows 153–199 all drawn (row 152: the friezes' edge, black between), the compass on its 0xF0 ground (loc_0D741)",
        rows === 47 * 320 && top === 90 && ground === 42 * 31 && a.index[192 * 320 + 254] === 0xf0,
        `${rows} ${top} ${ground}`,
      );
      const box = (d: { index: Uint8Array }, x0: number, y0: number, w: number, h: number) => {
        const out: number[] = [];
        for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) out.push(d.index[y * 320 + x]);
        return out.join(",");
      };
      const night = draw(view({ sun: null, moon: s13.moon }));
      const openDay = draw(view({ frieze: "open" }));
      const openNight = draw(view({ frieze: "open", sun: null, moon: s13.moon }));
      ok(
        "panel: the dial shows the sun or moon with the closed book only (ui_set_and_draw_frieze_sides_closed_book @0xD75A)",
        box(a, 6, 181, 24, 9) !== box(night, 6, 181, 24, 9) && box(openDay, 6, 181, 24, 9) === box(openNight, 6, 181, 24, 9),
      );
      const empty = draw(view({ faces: [null, null] }));
      ok(
        "panel: a face box keeps its frame when empty (0x40, then 0x41 + id)",
        box(empty, 58, 182, 20, 15) === box(a, 58, 182, 20, 15) && box(empty, 35, 182, 20, 15) !== box(a, 35, 182, 20, 15) && box(empty, 35, 182, 20, 15) === box(empty, 58, 182, 20, 15),
      );
      const down = draw(view({ head: 0 }));
      let headDown = 0;
      for (let i = 137 * 320; i < 152 * 320; i++) headDown += down.drawn[i];
      ok("panel: Paul's head is always drawn (0x0F + 0x10 + DS:0xE8), lowered while someone talks", headDown > 0 && box(down, 150, 137, 20, 15) !== box(a, 150, 137, 20, 15), `${headDown}`);
      const lit = draw(view({ lines: [{ codes: gameCodes("SEE DUNE MAP"), lit: true }] }));
      ok("panel: the line under the pointer swaps ink and paper", box(lit, 93, 160, 60, 7) !== box(a, 93, 160, 60, 7) && lit.index[160 * 320 + 93] === 0xfa && a.index[160 * 320 + 93] === 0xf3);
      const v = view();
      const onMap = view({ frieze: "map" });
      const hits = [
        panelHit(v, 274, 166),
        panelHit(v, 274, 186),
        panelHit(v, 289, 177),
        panelHit(v, 120, 160),
        panelHit(v, 120, 168),
        panelHit(v, 120, 176),
        panelHit(v, 40, 186),
        panelHit(v, 60, 186),
        panelHit(view({ frieze: "open" }), 40, 186),
        panelHit(v, 30, 160),
        panelHit(onMap, 40, 186),
        panelHit(onMap, 30, 160),
      ];
      ok(
        "panel clicks (flag 0x80, @0xE00A): arrows where there's an exit, menu lines, faces with someone in the box, the book closed, the globe button on the map only",
        JSON.stringify(hits) ===
          JSON.stringify([{ kind: "arrow", dir: 0 }, { kind: "arrow", dir: 2 }, null, { kind: "line", n: 0 }, { kind: "line", n: 1 }, null, { kind: "face", n: 0 }, null, null, { kind: "book" }, { kind: "globe" }, null]),
        JSON.stringify(hits),
      );
      const pal = panelPalette(new Map([[0x10, [1, 2, 3]]]), new Map([[0xf0, [4, 5, 6]], [0x10, [7, 8, 9]]]));
      ok("panel colours: the scene's, the throne room's panel band where the scene has none", pal.get(0x10)?.join() === "1,2,3" && pal.get(0xf0)?.join() === "4,5,6");
    } else skip("panel drawing", "needs gamedata");
  } else skip("music and menus", "needs Stilgar.SAV");

  // close-ups and the speech box
  if (existsSync(join(GD, "LETO.HSQ")) && existsSync(join(GD, "DNCHAR.BIN"))) {
    const f = loadSpriteFile(read(join(GD, "LETO.HSQ")));
    const p = parsePortrait(f)!;
    const frames = talkingFrames(p);
    const img = closeUpImage({ file: f, portrait: p }, frames[5]);
    ok(
      "close-up: Leto's six animations (20, 14, 22, 10, 64, 14 frames), he talks with the fifth; each frame whole (the face, group 0, plus eyes and mouth)",
      p.anims.map((a) => a.length).join() === "20,14,22,10,64,14" && frames.length === 64 && frames.every((g) => g.includes(0) && g.length >= 2) && frames[0].join() === "2,0,1" && img.width === 148 && img.height === 152 && img.data.length === 148 * 152 * 4,
      `${frames.length} ${img.width}x${img.height}`,
    );
    const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
    const text = gameCodes("We've spotted three troops of Fremen around the palace and I've sent Gurney Halleck to meet them.");
    const lines = wrapText(fonts.tall, text, 150);
    const words = (c: number[]) => String.fromCharCode(...c).split(" ").filter(Boolean).join(" ");
    ok(
      "speech: the line wrapped by words to the box, nothing lost, in the tall font",
      lines.length === 4 && lines.every((l) => textWidth(fonts.tall, l) <= 150) && words(lines.flatMap((l) => [...l, 0x20])) === words(text) && fonts.tall.height === 9 && fonts.small.height === 7,
      lines.map((l) => textWidth(fonts.tall, l)).join(","),
    );
    ok("speech: shown 55 ms a character, 1.8–7 s", speakingMs("a") === 1800 && speakingMs("x".repeat(60)) === 3300 && speakingMs("x".repeat(1000)) === 7000);
  } else skip("close-ups", "needs gamedata");
}

// ---------------------------------------------------------------------------
console.log("\nGlobe and map screen (DN386 entries 23, 24, 29; SEE RESULTS):");
{
  const fnv = (b: Uint8Array) => {
    let h = 0x811c9dc5;
    for (const v of b) h = Math.imul(h ^ v, 0x01000193) >>> 0;
    return h;
  };
  const files = ["MAP.HSQ", "TABLAT.BIN", "GLOBDATA.HSQ"].map((f) => join(GD, f));
  if (files.every((f) => existsSync(f))) {
    const mapBytes = hsqDecompress(read(files[0]));
    const tablat = read(files[1]);
    const gd = hsqDecompress(read(files[2]));
    // what DN386 itself drew (the driver run in an x86 emulator; 303 cases, every one identical to ours): FNV-1a of
    // the 320×200 buffer, and of the centre columns entry 29 writes back to TABLAT (+4)
    const MAP_REF: [number, number, number, number][] = [
      [0x1915, 0, 0x47b5e10e, 0x37cb3b38],
      [0x8000, -75, 0xfafa146e, 0x46a14776],
      [0xffff, 75, 0xaf5f6ff7, 0x96d37df6],
      [0x4000, -18, 0x44af4225, 0x1dda739f],
      [0x0001, 17, 0x3b7e9208, 0xf9c70e23],
      [0xc000, -4, 0x345aa23d, 0xc866da10],
      [56342, -36, 0xee5618c5, 0],
      [62776, 57, 0x741cb9aa, 0],
      [63640, -1, 0x62acc883, 0],
      [6904, -50, 0x83583326, 0],
    ];
    const mapBad = MAP_REF.filter(([lon, lat, h, cols]) => {
      const tab = new GameTablat(tablat);
      const fb = new Uint8Array(64000);
      drawMapView(fb, mapBytes, tab, lon, lat - 18);
      const c = new Uint16Array(99);
      for (let k = 0; k < 99; k++) c[k] = tab.w[4 * k + 2];
      return fnv(fb) !== h || (cols !== 0 && fnv(new Uint8Array(c.buffer)) !== cols);
    });
    ok("map view (entry 29 @0x1E1E): 10 views pixel for pixel as DN386 draws them, each row's centre column written back", mapBad.length === 0, JSON.stringify(mapBad.map((b) => b.slice(0, 2))));
    const GLOBE_REF: [number, number, boolean, number][] = [
      [0x1915, 32, false, 0x2fcde5bf],
      [0x8000, -98, false, 0x86209b46],
      [0, 1, false, 0xdcbad9be],
      [0xffff, 60, false, 0xe8161867],
      [0x3333, -33, false, 0xf29389be],
      [27988, 90, true, 0xa88be893],
      [47740, 0, true, 0x84e28077],
      [42235, 6, true, 0x8eef35d4],
    ];
    const globeBad = GLOBE_REF.filter(([lon, lat, results, h]) => {
      const v = new GlobeView(new GameTablat(tablat));
      v.face(lon, lat);
      const fb = new Uint8Array(64000);
      new GlobeDrawer(gd).drawAll(fb, mapBytes, v, results);
      return fnv(fb) !== h;
    });
    ok("globe (entry 23 @0x1B8C): 8 globes, 3 in SEE RESULTS' colours, as DN386 draws them", globeBad.length === 0, JSON.stringify(globeBad.map((b) => b.slice(0, 3))));
    const TASK_REF: [number, number][] = [
      [-98, 0x1e170948],
      [0, 0xd6ebe24b],
      [97, 0x71476fb3],
    ];
    const taskBad = TASK_REF.filter(([t, h]) => {
      const v = new GlobeView(new GameTablat(tablat));
      v.face(0x2222, 40);
      v.tiltBy(t - v.tilt);
      const d = new GlobeDrawer(gd);
      const fb = new Uint8Array(64000);
      d.drawAll(fb, mapBytes, v, false);
      v.rotate(t < 0 ? -0x20 : 1);
      let calls = 1;
      while (!d.row(fb, mapBytes, v, false)) calls++;
      return fnv(fb) !== h || calls !== GLOBE_PASS_CALLS;
    });
    ok("globe frame task (entry 24 @0x1BDD): after a turn, redrawn a row a call, 110 calls a pass, as DN386", taskBad.length === 0, JSON.stringify(taskBad));

    // the game's side, on the sample saves
    const SAVES: [string, number[], number[], number[], number[], string, string][] = [
      ["SampleSave.SAV", [39645, 0, 692, 10344], [21, 2, 420, 49, 7441, 983], [3, 3, 3, 1, 1, 3], [11, 2, 27, 4, 30, 4], "Carthag (Atreides)@77,20|Carthag-Timin@153,20*|Carthag-Tuek@160,76|Tuono-Tabr@238,68*", "exitMaps orders density orni prospectors"],
      ["Stilgar.SAV", [37996, 0, 2354, 10331], [21, 6, 407, 287, 7561, 2136], [3, 1, 2, 1, 1, 1], [11, 4, 26, 18, 30, 9], "Habbanya-Tuek@159,24|Habbanya-Tabr@160,76", "exitMaps contact density orni prospectors"],
    ];
    const map = decodeMap(read(files[0]));
    for (const [name, bits, values, trends, bars, places, menu] of SAVES) {
      const path = join(ROOT, name);
      if (!existsSync(path)) {
        skip(`globe and map on ${name}`, `needs ${name}`);
        continue;
      }
      const mem = new GameMemory(new DuneSave(read(path)).data);
      const wm = new WorldMap(map, tablat);
      wm.mark(mem);
      wm.applySaved(mem.mapBits()!);
      const count = [0, 0, 0, 0];
      for (let i = 0; i < 0xc5f9; i++) count[(wm.cells[i] >> 4) & 3]++;
      ok(`${name}: the map's bits 0x30 come from the save (restore_from_save_memory @0xB473: 4 cells a byte)`, count.join() === bits.join(), count.join());
      const view = mapViewAt(mem);
      const marks = mapMarkers(mem, wm, view);
      const got = marks
        .filter((m) => m.place)
        .map((m) => `${m.place!.name}@${m.x},${m.y}${m.outOfReach ? "*" : ""}`)
        .sort()
        .join("|");
      const you = marks.find((m) => m.sheet === "ICONES");
      ok(`${name}: the places on the map (loc_05DCE; * = a sietch out of Paul's reach) and you (loc_06314) where you are`, got === places.split("|").sort().join("|") && you?.x === 147 && you.y === 76, got + " " + JSON.stringify(you));
      const m = mapMenu(mem)
        .map((e) => e.cmd + (e.disabled ? "-" : ""))
        .join(" ");
      ok(`${name}: the map's menu (loc_0878C)`, m === menu, m);
      const after = mem.clone();
      const r = seeResults(after, wm.cells);
      ok(
        `${name}: SEE RESULTS (loc_0BED7): areas held, spice, men, how they went, the bars' heights; written to DS:0xA2…0xAC like the game`,
        r.values.join() === values.join() && r.trends.join() === trends.join() && r.bars.join() === bars.join() && after.u16(0xa4) === values[0] && after.u16(0xaa) === values[5],
        JSON.stringify(r),
      );
      // the cursor on the globe and a click on it
      const gv = new GlobeView(new GameTablat(tablat));
      const pos = mapPosition(mem);
      gv.face(pos.lon, pos.lat);
      let steps = 0;
      while (turnTowards(gv, pos.lon, pos.lat) && steps < 50) steps++;
      const cur = globeCursor(gd, gv, pos.lon, pos.lat);
      const back = cur ? globePick(gd, gv, cur.x, cur.y) : null;
      let n = 0;
      let exact = 0;
      let none = 0;
      for (let y = 25; y < 134; y += 3)
        for (let x = 96; x < 224; x += 3) {
          const p = globePick(gd, gv, x, y);
          if (!p) continue;
          n++;
          const q = globeCursor(gd, gv, p.lon, p.lat);
          if (!q) none++;
          else if (q.x === x && q.y === y) exact++;
        }
      ok(
        `${name}: turned back to you, the cursor (loc_0BAF2) is in the middle and a click there (loc_0BD25) reads your position; elsewhere click and cursor agree`,
        !!cur && Math.abs(cur.x - 160) <= 1 && cur.y === 79 && !!back && back.lon === pos.lon && back.lat === pos.lat && exact / n > 0.6 && none / n < 0.2,
        `${JSON.stringify(cur)} ${JSON.stringify(back)} ${exact}/${n} none ${none}`,
      );
    }

    // the strings the screens write numbers into
    const w3 = (v: number) => {
      const c = [0x20, 0x20, 0x30];
      writeNumber3(c, 3, v);
      return String.fromCharCode(...c);
    };
    const w5 = (v: number) => {
      const c = [0x20, 0x20, 0x20, 0x20, 0x30];
      writeNumber5(c, 5, v);
      return String.fromCharCode(...c);
    };
    ok(
      "numbers (@0xE2E3, @0xE31C): 3 digits up to 999, 5 digits, leading zeros blank",
      [w3(0), w3(5), w3(42), w3(100), w3(1234)].join("|") === "  0|  5| 42|100|999" && [w5(0), w5(105), w5(1005), w5(12345), w5(65535)].join("|") === "    0|  105| 1005|12345|65535" && digitsEnd(gameCodes("ab 12x3")) === 5,
      [w3(0), w3(5), w3(42), w3(100), w3(1234), w5(0), w5(105), w5(1005), w5(12345), w5(65535)].join("|"),
    );
    const sample = join(ROOT, "SampleSave.SAV");
    if (existsSync(join(GD, "COMMAND1.HSQ")) && existsSync(sample)) {
      const table = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
      const raw = (s: number) => printCodes(table.entries[s - 1].raw);
      const str = (c: number[] | undefined) => String.fromCharCode(...(c ?? []));
      const mem = new GameMemory(new DuneSave(read(sample)).data);
      const day = (d: number, lang = 1) => {
        const m = mem.clone();
        m.set16(2, ((d - 1) << 4) - 3);
        return str(titleCodes(m, raw, lang).get(0xc2));
      };
      ok(
        "the day on the results (string_update_ordinal_suffix @0xBFA7): 1st 2nd 3rd 4th 11th 21st 22nd, French 1er but 21e",
        [1, 2, 3, 4, 11, 21, 22].map((d) => day(d).trim().split(" ")[0]).join(" ") === "1st 2nd 3rd 4th 11th 21st 22nd" && day(1, 2).startsWith("  1er") && day(21, 2).startsWith(" 21} "),
        [1, 2, 3, 4, 11, 21, 22].map((d) => day(d)).join("|"),
      );
      const wm = new WorldMap(map, tablat);
      wm.applySaved(mem.mapBits()!);
      const r = seeResults(mem.clone(), wm.cells);
      const t = resultCodes(r, raw);
      const tt = titleCodes(mem, raw, 1);
      ok(
        "the results' strings: per cent in 3 digits, spice and men in 5 and a 0 (shown ×10), the day and Paul's charisma (DS:0x29 / 2)",
        str(t.get(0xc4)) === " 21%" && str(t.get(0xc5)) === "  2%" && str(t.get(0xc7)) === "  4200 " && str(t.get(0xca)) === " 74410 " && str(tt.get(0xc2)) === "  5th day on DUNE" && str(tt.get(0xc3)) === "CHARISMA =   3",
        [...t.values(), ...tt.values()].map(str).join("|"),
      );
      ok("the map's box (string 0xE2): the number of rallied troops (DS:0x28) in it", str(mapInfoCodes(mem, raw(MAP_INFO_STRING))).endsWith(`=   ${mem.u8(0x28)}`) && str(raw(MAP_INFO_STRING)).includes("\r"), str(mapInfoCodes(mem, raw(MAP_INFO_STRING))));

      // the screens put together
      const sheet = (n: string) => new SheetArt(loadSpriteFile(read(join(GD, n))));
      if (["ONMAP.HSQ", "FRESK.HSQ", "ICONES.HSQ", "DNCHAR.BIN"].every((f) => existsSync(join(GD, f)))) {
        const onmap = sheet("ONMAP.HSQ");
        const fresk = sheet("FRESK.HSQ");
        const icones = sheet("ICONES.HSQ");
        const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
        const wm2 = new WorldMap(map, tablat);
        wm2.mark(mem);
        wm2.applySaved(mem.mapBits()!);
        const view = mapViewAt(mem);
        const fb = new Uint8Array(320 * 152);
        drawMapScreen(fb, { onmap, icones }, wm2.cells, new GameTablat(tablat), view, mapMarkers(mem, wm2, view));
        const used = new Set(fb);
        ok(
          "map screen: the frame's four outlines (loc_05B69), the view in the 0x10 band, the sietches (ONMAP 0x7A, 0x90…) and you (ICONES 0x4C, 3…0x0C) over it",
          fb[0] === 0xf6 && fb[3 * 320 + 3] === 0xfc && fb[151 * 320 + 319] === 0xf6 && fb[2 * 320 + 100] === 0xfa && [...used].some((c) => c >= 0x10 && c < 0x20) && used.has(0x9a) && [...used].some((c) => c >= 4 && c <= 0x0c),
          [...used].sort((a, b) => a - b).map((c) => c.toString(16)).join(" "),
        );
        const boxed = fb.slice();
        drawMapInfo(boxed, fonts.tall, mapInfoCodes(mem, raw(MAP_INFO_STRING)));
        let ink = 0;
        for (let y = 18; y < 60; y++) for (let x = 20; x < 180; x++) ink += boxed[y * 320 + x] === 0xf0 ? 1 : 0;
        ok("map screen: the box (loc_05BB0: filled 0xFB, edged 0xF5, three lines of the tall font in 0xF0)", boxed[10 * 320 + 10] === 0xf5 && boxed[63 * 320 + 189] === 0xf5 && boxed[12 * 320 + 12] === 0xfb && ink > 300, `${ink}`);
        const moved = scrollMapView(scrollMapView(view, 1), 0);
        ok("map screen: the compass scrolls by 4098 longitude units and 12 rows, the latitude kept within ±75", moved.lon === ((view.lon + 4098) & 0xffff) && moved.lat === view.lat - 12 && scrollMapView({ lon: 0, lat: 70 }, 2).lat === 75);

        // the globe screen and its timing
        const gv = new GlobeView(new GameTablat(tablat));
        gv.face(view.lon, view.lat);
        const gs = new GlobeScreen({ fresk, icones, tall: fonts.tall, small: fonts.small }, gd, wm2.cells, gv, () => mapPosition(mem));
        gs.open();
        const rot = gv.rotation;
        let ends: number[] = [];
        for (let t = 1; t <= 3 * GLOBE_PASS_CALLS; t++) if (gs.tick()) ends.push(t);
        ok(
          "globe screen (@0xB827, frame task loc_0B9AE): the frescoes either side, the planet redrawn a row a tick, shown and turned a column every 110 ticks, the cursor on you",
          gs.screen[0] !== 0xf0 && gs.screen[75 * 320 + 160] >= 0x10 && gs.screen[75 * 320 + 160] < 0x30 && ends.join() === "110,220,330" && gv.rotation === (rot + 3) % 398 && !!gs.cursor,
          `${ends} ${rot}→${gv.rotation} ${JSON.stringify(gs.cursor)}`,
        );
        const texts = resultCodes(r, raw);
        for (const [k, v] of tt) texts.set(k, v);
        for (const s of [0xc6, 0xc9, 0xcc, 0xaf, 0xb0]) texts.set(s, raw(s));
        const before = gs.screen.slice();
        const slide = [...gs.openResults(r, texts)];
        let barSteps = 0;
        while (gs.barsTick()) barSteps++;
        let changed = 0;
        for (let y = 0; y < 152; y++) for (let x = 0; x < 106; x++) changed += gs.screen[y * 320 + x] !== before[y * 320 + x] ? 1 : 0;
        const back = [...gs.closeResults()];
        const zoom = [...gs.zoom(160, 79)];
        ok(
          "SEE RESULTS (loc_0B96B): the frescoes slide 16 pixels a picture, 7 pictures out and 7 back; the bars grow a pixel a step to the tallest (30); leaving, the rectangle grows in 8 steps",
          slide.length === 7 && back.length === 7 && gs.fresco === 0 && !gs.results && barSteps === 30 && zoom.length === 8 && changed > 2000,
          `${slide.length} ${back.length} ${barSteps} ${zoom.length} fresco ${gs.fresco} results ${gs.results} changed ${changed}`,
        );
        const pal = globePalette({ onmap: onmap.file.palette, fresk: fresk.file.palette });
        ok("globe colours: the VGA defaults under the files' (0x10–0x13, the lowest ground, set by none), ONMAP's map band, FRESK's frescoes", pal.get(0x11)?.join() === "20,20,20" && pal.has(0x1f) && pal.has(0xf5) && pal.has(0x30), `${pal.get(0x11)}`);
      } else skip("map and globe screens", "needs ONMAP, FRESK, ICONES, DNCHAR");
    } else skip("results strings", "needs COMMAND1.HSQ and SampleSave.SAV");

    // the panel on these screens
    const pview = (frieze: "map" | "globe"): PanelView => ({
      lines: [],
      compass: { sprite: 0x21, arrows: [false, false, false, false], centre: false },
      sun: null,
      moon: null,
      day: { text: "", x: 0, y: 0 },
      faces: [null, null],
      head: 10,
      frieze,
      controls: frieze === "map" ? MAP_CONTROLS : GLOBE_CONTROLS,
    });
    const hits = [
      panelHit(pview("map"), 275, 166),
      panelHit(pview("map"), 290, 177),
      panelHit(pview("map"), 275, 177),
      panelHit(pview("map"), 44, 178),
      panelHit(pview("globe"), 275, 177),
      panelHit(pview("globe"), 44, 165),
      panelHit(pview("globe"), 46, 177),
      panelHit(pview("globe"), 28, 176),
      panelHit(pview("globe"), 100, 140),
    ].map((h) => (h ? (h.kind === "control" ? `${h.id}${h.hold ? "+" : ""}` : h.kind) : "-"));
    ok(
      "panel on the map (DS:0x1CCA) and the globe (DS:0x1DC6): arrows repeat while held, the centre comes back to you, the globe button opens the globe; on the globe, tilt / turn round its button, its middle turns back, EXIT GLOBE on the right",
      hits.join(" ") === "up+ right+ centre globe exit tiltUp+ home turnLeft+ -",
      hits.join(" "),
    );
    ok("the globe's menu (DS:0x204A): SEE RESULTS ⇄ STANDARD VISION", globeMenu(false)[1].str === 0xb1 && globeMenu(true)[1].str === 0xb2 && globeMenu(false).length === 5);
    ok("areas held (@0xBFE3): per cent of the 0xC472 cells, the Atreides' + 1", JSON.stringify(controlledAreas(new Uint8Array(0xc5f9))) === '{"harkonnen":0,"atreides":1}');
  } else skip("globe and map screen", "needs MAP.HSQ, TABLAT.BIN, GLOBDATA.HSQ");
}

// ---------------------------------------------------------------------------
console.log("\nSEE SPICE DENSITY and the troops on the map (loc_053F1, DN386 entry 42, loc_06715):");
{
  const fnv = (b: Uint8Array) => {
    let h = 0x811c9dc5;
    for (const v of b) h = Math.imul(h ^ v, 0x01000193) >>> 0;
    return h;
  };
  // loc_0586E's stripes
  const P = (spice: number, army: number, ecology: number) => occupationPattern({ spice, army, ecology });
  ok(
    "occupation pattern (loc_0586E): one kind a solid colour, two or three striped towards the one with more",
    P(0, 0, 0) === 0 && P(2, 0, 0) === 0x55 && P(0, 1, 0) === 0xaa && P(0, 0, 3) === 0xff && P(1, 1, 0) === 0x66 && P(1, 2, 0) === 0x9a && P(2, 1, 0) === 0x65 && P(1, 0, 2) === 0xdf && P(0, 2, 1) === 0xba && P(1, 2, 3) === 0xde && P(3, 2, 1) === 0x67,
  );
  ok("the legend's shade under the pointer (loc_05746): colour − 0x50 under 16", densityShade(0x50) === 0 && densityShade(0x5f) === 15 && densityShade(0x60) === null && densityShade(0x70) === null);
  ok("the window's corner when dragged (loc_059C1): x 5–145, y 5–29", JSON.stringify(clampDensityWindow(0, 200)) === '{"x":5,"y":29}' && JSON.stringify(clampDensityWindow(300, -5)) === '{"x":145,"y":5}');
  const w0 = { x: 75, y: 15 };
  ok(
    "what's under the pointer (loc_05944): the close box (left 10 of the title), the title, the view (160 × 89 from +5, +7), the caption strip",
    densityPart(w0, 76, 16) === "close" && densityPart(w0, 100, 16) === "title" && densityPart(w0, 80, 22) === "view" && densityPart(w0, 80, 15 + 7 + 89) === "caption" && densityPart(w0, 74, 20) === null && densityPart(w0, 75 + 170, 20) === null,
  );
  ok("the view's latitude is kept within ±42 (@0xB74A, written back)", DENSITY_MAX_LAT === 42 && clampDensityView({ lon: 5, lat: -70 }).lat === -42 && clampDensityView({ lon: 5, lat: 41 }).lat === 41);
  ok("the place's kind in the caption (get_location_type_string_offset + 0x44): Sietch, Palace, Village, Fort; 0x30 and over the palace's", [0x10, 0x20, 0x22, 0x28, 0x30].map(placeTypeCode).join() === "68,69,70,71,69");
  ok("the nearest place (loc_05E6D): x + y apart under 9, the first of equals", nearestPlace([{ x: 10, y: 10 }, { x: 14, y: 10 }], 12, 10)?.x === 10 && nearestPlace([{ x: 10, y: 10 }], 15, 14) === null);
  // patternLine: the pattern's top bit rolled out first, a pixel for each 1
  {
    const fb = new Uint8Array(320 * 10);
    patternLine(fb, 320, 0, 2, 7, 2, 0xfb, 0x5555, { x0: 0, y0: 0, x1: 320, y1: 10 });
    const row = Array.from(fb.subarray(640, 648)).map((v) => (v ? 1 : 0)).join("");
    ok("entry 19's dotted line (DS:0x2772 = 0x5555): every other pixel, starting with the second", row === "01010101", row);
  }
  {
    const fb = new Uint8Array(320 * 152);
    xorOutline(fb, 20, 20, 5, 7);
    const n = fb.reduce((k, v) => k + (v ? 1 : 0), 0);
    const twice = fb.slice();
    xorOutline(twice, 20, 20, 5, 7);
    ok("entry 43 (@0x3630): a w × h outline xor 0x0F (5 × 7: 20 pixels), the same twice undoes it", n === 20 && fb[20 * 320 + 20] === 0x0f && fb[26 * 320 + 24] === 0x0f && fb[23 * 320 + 22] === 0 && twice.every((v) => v === 0), `${n}`);
  }
  const files = ["MAP.HSQ", "MAP2.HSQ", "TABLAT.BIN"].map((f) => join(GD, f));
  const sample = join(ROOT, "SampleSave.SAV");
  if (files.every((f) => existsSync(f)) && existsSync(sample)) {
    const map = hsqDecompress(read(files[0]));
    const map2 = hsqDecompress(read(files[1]));
    const tablat = read(files[2]);
    const mem = new GameMemory(new DuneSave(read(sample)).data);
    ok("MAP2.HSQ: a spice field per cell (0–76), the same layout as MAP.HSQ", map2.length === map.length && Math.max(...map2) <= 76 && new Set(map2).size > 60, `${map2.length} ${Math.max(...map2)}`);
    // the table (loc_057E5)
    const t0 = densityTable(mem, "spice");
    const found = locations(mem).filter((l) => !(l.status & 0x80));
    const tableOk = found.every((l) => {
      const f = mem.u8(l.ds + 0x10);
      return t0[f] === (l.status & 0x40 ? 0x50 + (mem.u8(l.ds + 0x12) >> 4) : 0x75);
    });
    ok("SPICE DENSITY's colours (loc_057E5): a prospected place 0x50 + density / 16, one not prospected 0x75, the rest 0x70", tableOk && t0[0] === 0x70 && t0.filter((v) => v !== 0x70).length === found.length, `${found.length}`);
    const t1 = densityTable(mem, "troops");
    const carthag = found.find((l) => l.name === "Carthag-Tabr")!;
    ok(
      "TROOP OCCUPATION (loc_06639 + loc_05728): the sample's six places with a spice troop of yours striped 0x55, four with none 0x00",
      t1.filter((v) => v === 0x55).length === 6 && t1.filter((v) => v === 0).length === 4 && JSON.stringify(troopCounts(mem, carthag)) === '{"spice":1,"army":0,"ecology":0}',
    );
    // the rows and entry 42: FNV-1a of the 320×200 screen DN386 itself drew (run in an x86 emulator, the sample's
    // tables, window at (80, 22)): 118 random cases matched too
    const REF: [number, number, "spice" | "troops", number][] = [
      [9813, 10, "spice", 0xbd00dfca],
      [9813, 10, "troops", 0x0bc9338e],
      [32768, -42, "spice", 0xde97c1e1],
      [61440, 42, "troops", 0x43af2e71],
      [13911, 30, "spice", 0xa026a480],
    ];
    const bad = REF.filter(([lon, lat, mode, h]) => {
      const tab = new GameTablat(tablat);
      const buf = new Uint8Array(ROWS_STRIDE * 90);
      const r = densityRows(buf, map2, tab, lon, lat, 160, 89);
      const fb = new Uint8Array(64000);
      drawDensity(fb, buf, densityTable(mem, mode), mode === "troops", 80, 22, 160, 89, r.top);
      return fnv(fb) !== h;
    });
    ok("the density view (map_draw_zoomed_globe @0xB714 + DN386 entry 42) as the driver draws it, both modes, the poles' cut", bad.length === 0, bad.map((b) => b.slice(0, 3).join(" ")).join("; "));
    {
      const tab = new GameTablat(tablat);
      const buf = new Uint8Array(ROWS_STRIDE * 90);
      const r = densityRows(buf, map2, tab, 0, 80, 160, 89);
      ok("the rows: the latitude kept within ±42, the top row 44 above", r.lat === 42 && r.top === -2);
    }
    // the window
    const wm = new WorldMap(map, tablat);
    wm.mark(mem);
    wm.applySaved(mem.mapBits()!);
    const view = mapViewAt(mem);
    const w = openDensity(view);
    ok("opened (loc_05400): at (75, 15), SPICE DENSITY, its view on the map's centre", w.x === 75 && w.y === 15 && w.mode === "spice" && w.view.lon === view.lon && w.view.lat === view.lat);
    const centre = viewPos(wm, view, view.lon, view.lat, 0, 160, 66);
    ok("a cell a pixel in the window (loc_0B647, cl = 0): one row down is one pixel", centre.x === 160 && centre.y === 66 && viewPos(wm, view, view.lon, view.lat + 1, 0, 160, 66).y === 67);
    const box = mainViewBox(wm, w, view)!;
    ok("the dotted box of the map's view (loc_054AD): 80 × 40 round its centre, inside the window's view", box && box.x2 - box.x1 === 79 && box.y2 - box.y1 === 39 && box.x1 >= 80 && box.y1 >= 22, JSON.stringify(box));
    const far = mainViewBox(wm, w, { lon: (view.lon + 0x8000) & 0xffff, lat: view.lat });
    ok("…squashed to the view's edge when the map looks elsewhere, gone when flat", !far || far.x1 === far.x2 || far.x1 >= 80, JSON.stringify(far));
    const sheets = ["ONMAP.HSQ", "ICONES.HSQ", "DNCHAR.BIN"].map((f) => join(GD, f));
    if (sheets.every((f) => existsSync(f))) {
      const onmap = new SheetArt(loadSpriteFile(read(sheets[0])));
      const icones = new SheetArt(loadSpriteFile(read(sheets[1])));
      const fonts = dncharFonts(read(sheets[2]));
      const fb = new Uint8Array(320 * 152);
      const places = drawDensityWindow(fb, { onmap, icones, small: fonts.small, map2 }, new GameTablat(tablat), mem, wm, w, view, { kind: "title", codes: gameCodes("SPICE DENSITY"), inverted: false });
      const used = new Set(fb.subarray(0, 320 * 152));
      ok(
        "the window drawn: ONMAP 0x8D's frame, the view's colours (0x70, 0x75, the 0x50 ramp), the caption strip 0xF5, the dotted box 0xFB, the places in it",
        used.has(0x70) && used.has(0x75) && [...used].some((c) => c > 0x50 && c < 0x60) && fb[(15 + 0x63) * 320 + 75 + 8] !== 0 && used.has(0xf5) && used.has(0xfb) && places.length === 9,
        `${places.length} ${[...used].sort((a, b) => a - b).map((c) => c.toString(16)).join(" ")}`,
      );
      // the troops
      const marks = mapMarkers(mem, wm, view);
      const spots = marks.filter((m) => m.place).map((m) => ({ place: m.place!, x: m.x, y: m.y }));
      const tm = troopMarkers(mem, wm, view, spots);
      ok(
        "the troops on the map (loc_06715): the sample's miners digging at their slot (DS:0x16D6) and a harvester at work (DS:0x17BC)",
        tm.length === 2 && tm[0].anim === 0x16d6 && tm[1].anim === 0x17bc && tm.every((t) => t.start >= 0 && t.start < t.frames.length),
        tm.map((t) => `${t.troop.toString(16)}:${t.anim.toString(16)}@${t.x},${t.y}`).join(" "),
      );
      ok("every troop's figure is one of the game's animations (loc_06770)", allTroopsOk(mem));
      const figs = new MapFigures(onmap, tm);
      const before = figs.list.map((f) => f.sprite).join();
      const steps = [figs.tick(), figs.tick(), figs.tick(), figs.tick()];
      ok("the figures step on every fourth run of the map's task (loc_06B34)", steps.join() === "false,false,false,true" && figs.list.every((f, i) => f.next === ((tm[i].start % tm[i].frames.length) + 1)), before + " → " + figs.list.map((f) => f.sprite).join());
    } else skip("the density window drawn", "needs ONMAP.HSQ, ICONES.HSQ, DNCHAR.BIN");
    const rows = spiceRows(mem);
    ok(
      "our spice table: the sample's 10 places found, 7 prospected, 3 harvesters, the miners of Carthag-Tuek",
      rows.length === 10 && rows.filter((r) => r.prospected).length === 7 && rows.reduce((n, r) => n + r.harvesters, 0) === 3 && rows.find((r) => r.place.name === "Carthag-Tuek")!.miners === 190,
      rows.map((r) => `${r.place.name}:${r.density}/${r.harvesters}/${r.miners}`).join(" "),
    );
    // loc_05584: a region whose fortresses have all fallen gets its fields back
    {
      const m = mem.clone();
      const ls = locations(m);
      const fort = ls.find((l) => l.kind >= 0x28 && l.kind < 0x30 && m.u8(l.ds + 0x10))!;
      for (const l of ls) if (l.region === fort.region && l.kind >= 0x28) m.set8(l.ds + 0x0a, m.u8(l.ds + 0x0a) | 8);
      const cells = new Uint8Array(map2.length);
      const field = m.u8(fort.ds + 0x10);
      const marked: number[] = [];
      for (let i = 0; i < map2.length && marked.length < 12; i++) if (map2[i] === field) marked.push(i);
      for (const i of marked) cells[i] = 0x35;
      const other = map2.findIndex((f) => f !== 0 && f !== field && !ls.some((l) => l.region === fort.region && m.u8(l.ds + 0x10) === f));
      cells[other] = 0x35;
      m.set16(0x115a, 1 << (fort.region - 1));
      const won = regionsWon(m, cells, map2);
      const bits = m.mapBits()!;
      ok(
        "a region won back (loc_05584, DS:0x115A): its fields' Harkonnen cells (0x30) lose bit 0x10, in the save's map bits too; other fields stay; the bits are cleared",
        won.join() === String(fort.region) && marked.every((i) => cells[i] === 0x25 && ((bits[i >> 2] >> (6 - 2 * (i & 3))) & 3) === 2) && cells[other] === 0x35 && m.u16(0x115a) === 0,
        `${fort.name} ${won}`,
      );
      const m2 = mem.clone();
      m2.set16(0x115a, 1 << (fort.region - 1));
      const c2 = new Uint8Array(map2.length);
      for (const i of marked) c2[i] = 0x35;
      const anyFortLeft = ls.some((l) => l.region === fort.region && l.kind >= 0x28 && !(m2.u8(l.ds + 0x0a) & 8));
      ok("…not while one of its fortresses still holds", !anyFortLeft || (regionsWon(m2, c2, map2).length === 0 && marked.every((i) => c2[i] === 0x35)));
    }
  } else skip("spice density on the sample save", "needs MAP.HSQ, MAP2.HSQ, TABLAT.BIN and SampleSave.SAV");
  ok("the animations: three bytes a frame, every sprite an ONMAP figure (1–0x6F)", Object.values(ANIMS).every((a) => a.length > 0 && a.every(([sp]) => sp >= 0 && sp < 0x70)));
}

// ---------------------------------------------------------------------------
console.log("\nDesert view prompts (Rooms tab → 🌄 Desert views → 📋):");
{
  const dn = desertViewPrompt("DN20");
  const vg = desertViewPrompt("VG03");
  ok(
    "dunes and green views each get their own scene; both keep the layout (recoloured from the original at the same spot), a clear sky, empty sand, the 1.75:1 shape",
    dn.includes("open deep desert") && !dn.includes("twisted trunks") && vg.includes("twisted trunks") && [dn, vg].every((t) => t.includes("nothing may move") && t.includes("no clouds") && t.includes("no footprints") && t.includes("1920×1094, about 1.75:1") && t.includes("second picture")),
  );
}

/** Every troop of a save gets an animation the table has, or none. */
function allTroopsOk(mem: GameMemory): boolean {
  for (let t = 0x8aa; t < 0xfbb; t += 27) {
    const a = troopAnim(mem, t);
    if (a !== null && !ANIMS[a]) return false;
  }
  return true;
}

// FIND PROSPECTORS and talking to a troop on the map (engine/troopTalk.ts).
console.log("\nFind prospectors, troops on the map:");
{
  // string_replace_number_ending_at_es_si: the 3 places ending with the first number
  const days = Uint8Array.from([...Array.from("for 12 days", (c) => c.charCodeAt(0)), 0xff]);
  const txt = (b: Uint8Array) => String.fromCharCode(...Array.from(b).filter((c) => c < 0x80));
  ok("text: a string's number rewritten like the game's (leading zeros as spaces)", txt(withNumber(days, 3)) === "for  3 days" && txt(withNumber(days, 125)) === "for125 days" && txt(withNumber(days, 1500)) === "for999 days", txt(withNumber(days, 3)));
  ok("troops: the equipment byte as a row, bit 7 first (loc_07EFB)", equipmentRow(0x60).join("") === "0110000");
  const lay = equipmentLayout([0, 1, 1, 0, 0, 0, 0], (sp) => ({ w: sp === 0x68 ? 20 : 6, h: 12 }), 133, 50, 72);
  ok("troops: the equipment pictures side by side, one past each width (loc_07E1E)", JSON.stringify(lay) === JSON.stringify([{ sprite: 0x68, x: 133, y: 50 }, { sprite: 0x71, x: 154, y: 50 }]), JSON.stringify(lay));
  ok("troops: no equipment draws \"none\"", equipmentLayout([0, 0, 0, 0, 0, 0, 0], () => ({ w: 1, h: 1 }), 0, 0, 10) === null);
  const b1 = talkBox(0x60);
  const b2 = talkBox(0x20);
  ok("troops: the leader's box goes above a low figure, below a high one (loc_079EE)", b1.y0 === 5 && b2.y0 === 0x50 && b2.y1 === 0x93 && b2.face.x0 === 9 && b2.text.x === 0x4e && b2.text.width === 0x99);
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f));
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ", "PHRASE11.HSQ", "PHRASE12.HSQ", "COMMAND1.HSQ"].map((f) => join(GD, f));
  if ([...savs, ...need].every((f) => existsSync(f))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const command = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const phrase = [null, loadTextTable(read(join(GD, "PHRASE11.HSQ"))), loadTextTable(read(join(GD, "PHRASE12.HSQ")))];
    const fresh = (f: string) => {
      const sav = new DuneSave(read(join(ROOT, f)));
      const mem = new GameMemory(sav.data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      const numbers = new Map<number, number>();
      const ctx = makeCtx(cf, mem, (l) => formatString(phrase[l.part]!.entries[phraseIndex(l)].raw, mem, { command, phrase: phrase[l.part], numbers }));
      return { sav, mem, map, ctx, numbers };
    };
    const cmds = (m: { cmd: string; disabled?: boolean; str: number }[]) => m.map((e) => e.cmd + (e.disabled ? "-" : "")).join(" ");
    {
      // SampleSave: Paul's powers 1, the prospectors elsewhere
      const { mem, map, ctx, numbers } = fresh("SampleSave.SAV");
      const r = findProspectors(mem, false);
      ok("find prospectors: the map on troop 3 (+6 / +8), no contact out of Paul's reach (loc_05B1E)", r.centre.lon === 18038 && r.centre.lat === 8 && !r.contact && lastTroop(mem) === 3, JSON.stringify(r));
      ok("find prospectors: no contact while SEE SPICE DENSITY's window is open", !findProspectors(fresh("ModMe.SAV").mem, true).contact);
      const p = contactPick(mem, []);
      ok("contact: without the powers, your place's first troop and the map on you (loc_086B9)", p.centreOnYou && p.id === mem.u8(mem.u16(0x114e) + 9) && p.id === 1, JSON.stringify(p));
      const c = contactTroop(ctx, map, p.id, null, numbers)!;
      ok("contact: troop 1's leader, in reach, says where it is and since when (\"for 12 days\" rewritten)", !!c && !c.far && c.line?.text === "My troop is settled in Carthag-Tuek. We've been doing Spice Mining, for  3 days." && pickedTroop(mem) === 1, c?.line?.text);
      const t = troopDs(1);
      ok("contact: the talk's variables from the troop (loc_031F6)", mem.u8(0x2f) === (mem.u8(t + 3) & 0x0f) && mem.u16(0x11f3) === 0x18 + (mem.u8(t + 3) & 0x0f) && mem.u16(0x2c) === mem.u16(t + 4) && mem.u8(0x3c) === mem.u8(t + 0x1a) && mem.u16(0x11f5) === 0x73);
      ok("contact: its motivation and strength (loc_06EFD, loc_0342D)", motivation(mem, t) === mem.u8(0x36) && troopForce(mem, t) >= 1);
      ok("contact: the orders a mining troop can be given (loc_07847)", cmds(troopMenu(mem, map, t)) === "askInfo occupation equipment moveTroop noMoreOrders", cmds(troopMenu(mem, map, t)));
      const c2 = askMore(ctx, map, c, numbers);
      ok("ask for more information: the report, with the equipment row (action 7)", /^1900 men\. Motivation 29%\./.test(c2.line?.text ?? "") && !!c2.equipment && c2.equipment.join("") === equipmentRow(mem.u8(t + 0x19)).join(""), c2.line?.text);
      const c3 = askMore(ctx, map, c2, numbers);
      ok("ask for more information: then what it mines", /extracted 171 kgs of spice/.test(c3.line?.text ?? "") && c3.equipment === null, c3.line?.text);
      const day = (mem.u16(2) >> 4) & 0xff;
      mem.set8(t + 0x14, 0);
      endContact(ctx, c3);
      ok("cut contact: the troop notes today, the pick is let go (loc_07B58)", mem.u8(t + 0x14) === day && pickedTroop(mem) === 0 && mem.u8(0x4c) === 0);
    }
    {
      // Stilgar: the prospectors on the move, in reach
      const { mem, map, ctx, numbers } = fresh("Stilgar.SAV");
      const t = troopDs(3);
      const r = findProspectors(mem, false);
      ok("find prospectors: with the powers, a contact (Stilgar.SAV)", r.contact && troopDistance(mem, map, t) <= mem.u16(0x1176));
      const c = contactTroop(ctx, map, 3, null, numbers)!;
      ok("contact: a troop on the move says where it's going; its menu (DS:0x214A)", c.line?.text === "My troop of prospecters is currently going to Tuono-Timin." && cmds(troopMenu(mem, map, t)) === "changeDestination nextTroop cancelTroop", `${c.line?.text} · ${cmds(troopMenu(mem, map, t))}`);
      const figs = [3, 4, 6, 9].map((id) => ({ troop: troopDs(id) }));
      ok("next troop: the next figure's troop by id, then round again; none when it's the only one (loc_086FA)", nextTroop(mem, figs, 3) === 4 && nextTroop(mem, figs, 9) === 3 && nextTroop(mem, [{ troop: troopDs(3) }], 3) === 0);
    }
    {
      // ModMe: the prospectors out of reach, then in reach
      const { mem, map, ctx, numbers } = fresh("ModMe.SAV");
      const t = troopDs(3);
      const c = contactTroop(ctx, map, 3, null, numbers)!;
      ok("contact: out of reach, TOO FAR TO BE CONTACTED and only NEXT TROOP / NO MORE ORDERS", c.far && /^TOO FAR TO BE CONTACTED/.test(c.line?.text ?? "") && mem.u8(0x4c) === 0xff && cmds(troopMenu(mem, map, t)) === "nextTroop noMoreOrders", c.line?.text);
      endContact(ctx, c);
      mem.set16(0x1176, 200);
      const n = contactTroop(ctx, map, 3, null, numbers)!;
      ok("contact: the prospectors in reach tell how long they've been there", !n.far && /^We are the spice prospecters\. We've already been here in .+, for a few hours\.$/.test(n.line?.text ?? ""), n.line?.text);
      ok("contact: a prospecting troop can't change its work (loc_07847)", cmds(troopMenu(mem, map, t)) === "askInfo occupation- equipment moveTroop noMoreOrders", cmds(troopMenu(mem, map, t)));
      const m = askMore(ctx, map, n, numbers);
      ok("ask for more information: 400 men, the ornithopter and the knife", /^400 men\./.test(m.line?.text ?? "") && m.equipment?.join("") === "0110000", `${m.line?.text} ${m.equipment?.join("")}`);
      let k = m;
      const said: string[] = [];
      for (let i = 0; i < 4; i++) {
        k = askMore(ctx, map, k, numbers);
        said.push(k.line?.text ?? "");
      }
      ok("ask for more information: the lines go on, then start again", said[2].startsWith("Would you like me to repeat") && said[3] === n.line?.text, said.join(" | "));
    }
    {
      // the figures: the marker over the picked troop steps on every run
      const { mem, map } = fresh("Stilgar.SAV");
      const view = mapViewAt(mem);
      const spots = mapMarkers(mem, map, view)
        .filter((m) => m.place)
        .map((m) => ({ place: m.place!, x: m.x, y: m.y }));
      const marks = troopMarkers(mem, map, view, spots);
      const onmapPath = join(GD, "ONMAP.HSQ");
      if (marks.length && existsSync(onmapPath)) {
        const figs = new MapFigures(new SheetArt(loadSpriteFile(read(onmapPath))), marks);
        const id = marks[0].troop;
        const placed = figs.setMarker(id, [[0x85, 0, 0], [0x86, 0, 0]]);
        const before = figs.order().find((f) => f.marker)?.sprite;
        figs.tick();
        const after = figs.order().find((f) => f.marker)?.sprite;
        ok("map: the picked troop's marker, a figure of its own, stepped on every run (loc_0697C)", placed && before === 0x85 && after === 0x86 && figs.list.length === marks.length && !figs.at(-100, -100));
        ok("map: a troop without a figure gets no marker", !figs.setMarker(0x9999, [[0x85, 0, 0]]));
      } else skip("map: marker", "no troop figures or ONMAP.HSQ");
    }
  } else skip("find prospectors", "saves or game files missing");
}

// ---------------------------------------------------------------------------
// Troop orders on the map screen (engine/troopOrders.ts).
console.log("\nTroop orders:");
{
  // DN386 entry 19's other lines (@0x1944): from (x1, y1), the first point left out
  const fb = new Uint8Array(320 * 10);
  patternLine(fb, 320, 0, 0, 4, 2, 7, 0xffff, { x0: 0, y0: 0, x1: 320, y1: 10 });
  const lit = [...fb.keys()].filter((i) => fb[i]).map((i) => `${i % 320},${Math.floor(i / 320)}`);
  ok("lines: a slanting dotted line steps along its longer way (DN386 @0x1944)", lit.join(" ") === "1,1 2,1 3,2 4,2", lit.join(" "));
  ok("orders: the equipment row back as a byte, a count's bit 0 (loc_07F11)", rowByte([1, 1, 0, 0, 0, 0, 1]) === 0xc2 && rowByte([2, 0, 0, 0, 0, 0, 0]) === 0);
  const ranges = equipmentRanges([1, 0, 2, 0, 0, 0, 1], (sp) => (sp === 0x63 ? 20 : 6), 100);
  ok("orders: each item's place across its row, for the clicks (loc_07E3D / loc_07EE2)", JSON.stringify(ranges) === "[[100,121],null,[121,128],null,null,null,[128,135]]" && itemAt(ranges, 120) === 0 && itemAt(ranges, 121) === 2 && itemAt(ranges, 135) === null, JSON.stringify(ranges));
  const hi = equipmentPanels(talkBox(0x60));
  const lo = equipmentPanels(talkBox(0x20));
  ok("orders: MODIFY EQUIPMENT's panels round the leader's box, the place's above it when it'd run low (loc_07DD9)", hi.troop.x0 === 0x82 && hi.troop.y0 === 0x30 && hi.place.y0 === 0x49 && hi.place.y1 === 0x71 && hi.row.x === 0x85 && lo.place.y0 === 0x94 - 0x6d && lo.label.x === 0x3d, JSON.stringify([hi.troop, hi.place.y0, lo.place.y0]));
  const savs = ["SampleSave.SAV", "ModMe.SAV"].map((f) => join(ROOT, f));
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ", "PHRASE11.HSQ", "PHRASE12.HSQ", "COMMAND1.HSQ"].map((f) => join(GD, f));
  if ([...savs, ...need].every((f) => existsSync(f))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const command = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const phrase = [null, loadTextTable(read(join(GD, "PHRASE11.HSQ"))), loadTextTable(read(join(GD, "PHRASE12.HSQ")))];
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(join(ROOT, f))).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      mem.set16(0x1176, 200);
      const numbers = new Map<number, number>();
      const ctx = makeCtx(cf, mem, (l) => formatString(phrase[l.part]!.entries[phraseIndex(l)].raw, mem, { command, phrase: phrase[l.part], numbers }));
      return { mem, map, ctx, numbers };
    };
    const cmds = (m: { cmd: string; disabled?: boolean }[]) => m.map((e) => e.cmd + (e.disabled ? "-" : "")).join(" ");
    const placeNamed = (mem: GameMemory, n: string) => locations(mem).find((l) => l.name === n)!;
    {
      const { mem, map, ctx, numbers } = fresh("ModMe.SAV");
      const t = troopDs(1);
      ok("occupation: a mining troop's menu, ECOLOGY dimmed until DS:0x0A bit 0x20 (DS:0x216E)", cmds(occupationMenu(mem, t)) === "jobSearch jobArmy jobEcology- cancelOrder", cmds(occupationMenu(mem, t)));
      ok("occupation: the job it has already just closes the menu", setJob(ctx, t, 0, numbers) === null);
      mem.set16(t + 0x0a, 0);
      const a = setJob(ctx, t, 4, numbers)!;
      ok("occupation: ARMY, the leader agrees and the job starts now (loc_06A89, event 0x0A)", a.accepted && a.line?.text === "Ahh! There's nothing like military training." && mem.u8(t + 3) === 4 && mem.u16(t + 0x0a) === mem.u16(2), a.line?.text);
      ok("occupation: the army's menu, ESPIONAGE only with a fortress not found within 30 (DS:0x2182, DS:0xE2)", cmds(occupationMenu(mem, t)) === "jobSearch jobEspionage- jobSpice jobEcology- cancelOrder" && mem.u16(0xe2) >= 0x1e, cmds(occupationMenu(mem, t)));
      const s = searchForEquipment(ctx, map, t, numbers);
      ok(
        "search: an army troop goes for a krys at the nearest place that has one free (loc_07F90), its search noted, off it goes",
        s.kind === "sent" && s.to === placeNamed(mem, "Tuono-Clam").ds && s.answer.line?.text === "OK!" && mem.u8(t + 3) === 0x47 && mem.u16(t + 0x0e) === 0x2002 && mem.u16(t + 0x0c) === placeNamed(mem, "Carthag-Tuek").ds && s.moved?.steps === 7,
        `${s.kind} ${s.answer.line?.text} ${mem.u8(t + 3).toString(16)}`,
      );
      const e = setJob(ctx, troopDs(2), 8, numbers)!;
      ok("occupation: ECOLOGY without a wind-trap: it can't work yet (+3 bit 0x10, loc_06C15)", e.accepted && mem.u8(troopDs(2) + 3) === 0x18 && e.line?.text === "The first thing to do is construct a wind-trap to have water.", e.line?.text);
      const n = searchForEquipment(ctx, map, troopDs(2), numbers);
      ok("search: no bulb anywhere near, event 0x0E with the item's name (DS:0x1203)", n.kind === "none" && n.answer.line?.text === "I don't think I can find some bulbs available in all of the places around here." && mem.u16(0x1203) === 0xe8 + 6, n.answer.line?.text);
    }
    {
      const { mem, ctx, numbers } = fresh("SampleSave.SAV");
      const t = troopDs(1);
      const before = [mem.u8(t + 3), mem.u16(t + 0x12)];
      const a = setJob(ctx, t, 4, numbers)!;
      ok("occupation: a troop that won't fight says so and keeps its job (GameStage 0x10)", !a.accepted && a.line?.text === "I don't think my troop feels the necessity to fight for you." && mem.u8(t + 3) === before[0] && mem.u16(t + 0x12) === before[1], a.line?.text);
    }
    {
      const { mem, ctx, numbers } = fresh("ModMe.SAV");
      const t = troopDs(4);
      const sw = openEquipment(mem, t);
      ok("equipment: the troop's row and its place's unused one, DS:0x3D = before (loc_07CBB)", sw.troop.join("") === "1100000" && sw.place.every((n) => !n) && mem.u8(0x3d) === 0xc0);
      const g = giveBack(sw, 0)!;
      ok("equipment: an item clicked in the troop's row goes to the place, one taken only when it has none (loc_07E97 / loc_07EB8)", g.troop.join("") === "0100000" && g.place[0] === 1 && giveBack(g, 0) === null && takeFrom(g, 0)?.troop[0] === 1 && takeFrom(g, 1) === null);
      const a = closeEquipment(ctx, t, g, numbers);
      ok("equipment: Done writes the row back, DS:0x3D got / 0x3E gave, and the leader answers (loc_07D81, event 0x0C)", mem.u8(t + 0x19) === 0x40 && mem.u8(0x3d) === 0 && mem.u8(0x3e) === 0x80 && a.line?.text === "Without a harvester, it's going to be hard to mine spice.", a.line?.text);
    }
    {
      const { mem, map, ctx, numbers } = fresh("ModMe.SAV");
      const p3 = startMove(mem, troopDs(3));
      ok("move: the prospectors are asked for 3 sietches, their route so far from DS:0x11D3 (0x8064)", p3.prompt === 0x55 && p3.pick.prospectors && p3.pick.count === 1 && p3.pick.route[0] === placeNamed(mem, "Ergsun-Timin").ds);
      const fort = locations(mem).find((l) => l.kind >= 0x28 && !(mem.u8(l.ds + 0x0a) & 8))!;
      ok("move: the prospectors don't take a fortress not taken yet (loc_08256)", addDestination(mem, p3.pick, fort.ds) === null);
      let p = clearRoute(p3.pick);
      const goes: string[] = [];
      for (const n of ["Carthag-Tabr", "Carthag-Timin", "Carthag-Tuek", "Carthag-Harg"]) {
        const r = addDestination(mem, p, placeNamed(mem, n).ds)!;
        p = r.pick;
        goes.push(`${r.go ? "go" : p.count}${moveMenu(p)[0].disabled ? "-" : ""}`);
      }
      ok("move: three places in turn and they go; a fourth starts over; ADD A DESTINATION lit for 1–2 (DS:0x2136)", goes.join(" ") === "1 2 go- 1", goes.join(" "));
      const t = troopDs(1);
      const home = mem.u16(t + 4);
      const stay = moveAnswer(ctx, t, home, numbers);
      ok("move: its own place, the leader stays (event 0x10, a no: nothing moves)", !stay.accepted && stay.line?.text === "OK! We'll stay here.", stay.line?.text);
      const m = startMove(mem, t);
      ok("move: others are asked where (string 0x54) and go at the first click (DS:0x212E)", m.prompt === 0x54 && cmds(moveMenu(m.pick)) === "cancelOrder" && addDestination(mem, m.pick, home)?.go === true);
      const dest = placeNamed(mem, "Tuono-Tabr");
      const lists = mem.u8(home + 9);
      const r = orderMove(ctx, map, addDestination(mem, m.pick, dest.ds)!.pick, numbers)!;
      ok(
        "move: sent off (loc_084A6): on its way (+3 bit 0x40), +4 the place, out of its place's list, 7 steps a cell each",
        r.answer.accepted && r.answer.line?.text === "OK!" && mem.u8(t + 3) === 0x40 && mem.u16(t + 4) === dest.ds && lists === 1 && mem.u8(home + 9) !== 1 && mem.u8(t + 1) === 0 && r.moved?.steps === 7 && Math.round((mem.u16(t + 6) - mem.u16(home + 2)) / map.stepTable[8]) === 7,
        `${r.answer.line?.text} ${mem.u16(t + 6).toString(16)} ${JSON.stringify(r.moved)}`,
      );
      mem.set16(t + 6, mem.u16(dest.ds + 2) - 3 * map.stepTable[8]);
      ok("move: within 7 cells it's there (loc_08604)", troopStep(mem, map, t) === null);
      mem.set16(t + 6, mem.u16(home + 2) + 7 * map.stepTable[8]);
      const w = openDensity({ lon: mem.u16(t + 6), lat: mem.u16(t + 8) });
      const mk = troopPickMarker(mem, map, w, t);
      const lines = routeLines(mem, map, w, t, null);
      const at = viewPos(map, w.view, mem.u16(t + 6), mem.u16(t + 8), 0, 0, 0);
      ok("move: in the density window the troop is marked (ICONES 0x36) where it is, its dotted route to where it goes (loc_062F2, loc_0813E)", mk?.sprite === 0x36 && mk.sheet === "ICONES" && lines.length === 1 && lines[0].x1 === mk.x && lines[0].y1 === mk.y && lines[0].x2 > lines[0].x1 && lines[0].y2 === lines[0].y1 && at.x === 0, JSON.stringify([mk, lines]));
      const pr = routeLines(mem, map, w, troopDs(3), [placeNamed(mem, "Carthag-Tabr").ds, placeNamed(mem, "Carthag-Timin").ds, 0]);
      ok("move: the prospectors' route through the places picked", pr.length === 2 && pr[0].x2 === pr[1].x1 && pr[0].y2 === pr[1].y1);
    }
  } else skip("troop orders", "saves or game files missing");
}

// ---------------------------------------------------------------------------

// The hourly update (engine/hourly.ts, engine/troopWork.ts: loc_00FD9, loc_01B23, loc_06C6F).
console.log("\nThe hourly update:");
{
  // loc_064B2: the disc, a span per row and its mirror, centred and growing to the middle
  const shape = (r: number) => {
    const rows = new Map<number, { x: number; n: number }[]>();
    disc(r, (row, x, n) => rows.set(row, [...(rows.get(row) ?? []), { x, n }]));
    return rows;
  };
  let discOk = 0;
  for (let r = 3; r <= 12; r++) {
    const rows = shape(r);
    const keys = [...rows.keys()].sort((a, b) => a - b);
    const half = keys.map((k) => (rows.get(k)![0].n - 1) >> 1);
    const centred = [...rows.values()].every((v) => v.length === 1 && v[0].x === -((v[0].n - 1) >> 1) && v[0].n % 2 === 1);
    const full = keys.length === 2 * r && keys[0] === -r && keys[keys.length - 1] === r - 1;
    const mirror = keys.every((k) => rows.get(k)![0].n === rows.get(-1 - k)?.[0].n);
    const rounded = half.every((h, i) => i >= r || i === 0 || h >= half[i - 1]) && Math.max(...half) === r + 1;
    if (centred && full && mirror && rounded) discOk++;
  }
  ok("loc_064B2: radius 3–12 is 2r rows (−r…r−1), one span each centred on the place, mirrored, widest (r + 1 each way) in the middle", discOk === 10, `${discOk}/10`);
  const one = [...shape(1).entries()].map(([k, v]) => `${k}:${v.map((x) => `${x.x}+${x.n}`).join(",")}`).sort().join(" ");
  ok("loc_064B2: radius 1 runs its counters over (loop with CX = 0), as the routine does", one === "-1:-2+5,-2+5 -2:-2+5 0:-2+5,-2+5 1:-2+5", one);
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f));
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].map((f) => join(GD, f));
  if ([...savs, ...need].every((f) => existsSync(f))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(join(ROOT, f))).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      const bits = mem.mapBits();
      if (bits) map.applySaved(bits);
      bindWorld(mem, map);
      return { mem, map, ctx: makeCtx(cf, mem) };
    };
    const bitOf = (mem: GameMemory, c: number) => (mem.mapBits()![c >> 2] >> (6 - 2 * (c & 3))) & 3;
    {
      const { mem, ctx } = fresh("ModMe.SAV");
      const before = Uint8Array.from(mem.data);
      mem.live = true;
      const r = passHours(ctx, 5);
      const changed = [...mem.data.keys()].filter((i) => mem.data[i] !== before[i]).length;
      ok("live memory (the Game tab): only the clock moves, the original runs its own update", r.clockOnly && r.hours === 5 && changed <= 2 && mem.u16(2) === ((before[0x441f + 2] | (before[0x441f + 3] << 8)) + 5));
    }
    // a day of mining: DS:0xA0 grows by exactly what the troops mined (a tenth, the rest kept), the places' spice falls
    {
      const { mem, ctx } = fresh("SampleSave.SAV");
      const a0 = mem.u16(0xa0);
      const mining = locations(mem).filter((l) => [...Array(68).keys()].some((k) => mem.u8(troopDs(k + 1) + 3) === 0 && mem.u16(troopDs(k + 1) + 4) === l.ds));
      const dens = mining.map((l) => mem.u8(l.ds + 0x12));
      const r = passHours(ctx, 24);
      ok("loc_06FE5: a day of mining adds what the report says to DS:0xA0", r.spice > 0 && mem.u16(0xa0) === a0 + r.spice, `${a0} + ${r.spice} = ${mem.u16(0xa0)}`);
      ok("loc_06FE5: the places mined lose spice (+0x12 by production / +0x11)", mining.length > 0 && mining.every((l, i) => mem.u8(l.ds + 0x12) <= dens[i]) && mining.some((l, i) => mem.u8(l.ds + 0x12) < dens[i]));
      ok("the report: hours, the days, the spice", reportText(r).startsWith("24 hours pass: 2 new days; ") && r.days === 2 && reportText(r).includes(`${r.spice * 10} kg of spice mined`), reportText(r));
    }
    // a new day: the chapter's day count, yesterday's spice, DS:0x1174
    {
      const { mem, ctx } = fresh("Stilgar.SAV");
      const t = mem.u16(2);
      mem.set16(2, (t & 0xfff0) | 0x0f);
      mem.set16(0x1174, mem.u16(2));
      mem.set8(0xfe, mem.u8(0x2a));
      const ff = mem.u8(0xff);
      const r = passHours(ctx, 1);
      ok(
        "loc_01C46: a new day counts in DS:0xFF, keeps the spice held before the hour's mining (DS:0x1170), DS:0x1174 = the time",
        r.days === 1 && mem.u8(0xff) === ff + 1 && mem.u16(0x1170) === mem.u16(0xa0) - r.spice && mem.u16(0x1174) === mem.u16(2) && mem.u16(0x1172) === 0,
      );
      mem.set8(0xfe, 0);
      mem.set16(2, (mem.u16(2) & 0xfff0) | 0x0f);
      passHours(ctx, 1);
      ok("loc_01C46: a new chapter starts the count again (DS:0xFE / 0xFF)", mem.u8(0xff) === 1 && mem.u8(0xfe) === mem.u8(0x2a));
    }
    // wind-traps: + (green round them / 2 + 1) a day; the three saves show the +1 of bare sand
    {
      const { mem, ctx, map } = fresh("SampleSave.SAV");
      const traps = locations(mem).filter((l) => mem.u8(l.ds + 0x0a) & 0x20);
      const w0 = traps.map((l) => mem.u8(l.ds + 0x1b));
      const green = traps.map((l) => [-1, 0, 1, 2, 3, 4].filter((k) => (map.cells[mem.u16(l.ds + 6) + k] & 0x30) === 0x10).length);
      mem.set16(2, (mem.u16(2) & 0xfff0) | 0x0f);
      passHours(ctx, 1);
      const want = traps.map((_, i) => Math.min(0xfa, w0[i] + (green[i] >> 1) + 1));
      ok("map_func_qq: each wind-trap's water + (green cells / 2 + 1) a day, at most 250", traps.length > 5 && traps.every((l, i) => mem.u8(l.ds + 0x1b) === want[i]), traps.map((l, i) => `${mem.u8(l.ds + 0x1b)}/${want[i]}`).join(" "));
      const s1 = new GameMemory(new DuneSave(read(savs[0])).data);
      const s2 = new GameMemory(new DuneSave(read(savs[1])).data);
      const days = (s2.u16(2) >> 4) - (s1.u16(2) >> 4);
      const trap2 = traps.filter((l) => !(s1.u8(l.ds + 0x0a) & 1));
      ok("…as the saves show: SampleSave to Stilgar, every wind-trap's water + 1 a day", trap2.length > 5 && trap2.every((l) => s2.u8(l.ds + 0x1b) - s1.u8(l.ds + 0x1b) === days), `${days} days`);
    }
    // the green drift: green cells 0x7FF apart, picked by the shift register, back to the Fremen's sand
    {
      const { mem, map } = fresh("ModMe.SAV");
      const greenAll = (c: number) => (map.cells[c] = (map.cells[c] & 0xcf) | 0x10);
      for (let c = 0; c < 0xc5f9; c++) greenAll(c);
      const n = greenDrift(mem, map);
      const sand = [...Array(0xc5f9).keys()].filter((c) => (map.cells[c] & 0x30) === 0x20);
      ok("loc_065B6: 0x46 columns of cells 0x7FF apart go from green to the Fremen's, in the save's bits too", n === sand.length && n > 0x46 * 20 && sand.every((c) => bitOf(mem, c) === 2), `${n}`);
      const n2 = greenDrift(mem, map);
      ok("loc_065B6: the next day the register goes on (CS:0x65B4), other columns", n2 > 0 && n2 <= n + 0x46);
    }
    // hour 15: the Harkonnen troops grow on a coin
    {
      const { mem } = fresh("ModMe.SAV");
      // up to troop 66 (si < 0xFA0): the palace's troop 67 doesn't grow
      const hk = [...Array(66).keys()].map((k) => troopDs(k + 1)).filter((t) => mem.u8(t + 0x10) & 0x80);
      const t67 = mem.u8(troopDs(67) + 0x1a);
      mem.set8(hk[0] + 0x1a, 199);
      mem.set8(hk[1] + 0x1a, 200);
      mem.set8(hk[2] + 0x1a, 0);
      const p0 = hk.map((t) => mem.u8(t + 0x1a));
      mem.set16(0, 0x4000);
      const no = harkonnensGrow(mem);
      const same = hk.every((t, i) => mem.u8(t + 0x1a) === p0[i]);
      mem.set16(0, 0x8000);
      const yes = harkonnensGrow(mem);
      ok(
        "loc_01D10: on a coin (rol DS:0) every Harkonnen troop of 1–199 men grows by one",
        !no && same && yes && hk.every((t, i) => mem.u8(t + 0x1a) === (p0[i] >= 1 && p0[i] <= 199 ? p0[i] + 1 : p0[i])) && mem.u8(hk[0] + 0x1a) === 200 && mem.u8(troopDs(67) + 0x1a) === t67,
      );
    }
    // loc_01D66: someone in a room their place's layout doesn't have goes to room 1
    {
      const { mem } = fresh("ModMe.SAV");
      const si = 0xfd8 + 0x10 * 3;
      const at = locations(mem).find((l) => mem.u8(l.ds + 8) < 0x10)!;
      mem.set16(si + 2, (at.n << 8) | 0x80);
      mem.set16(si, (mem.u8(at.ds + 8) << 8) | 9);
      roomsStillThere(mem);
      ok("loc_01D66: a character in a room its sietch doesn't have goes to its first room", mem.u16(si) === ((mem.u8(at.ds + 8) << 8) | 1));
    }
    // a troop under 20 men joins another of yours there (loc_06D19)
    {
      const { mem, ctx } = fresh("ModMe.SAV");
      const t5 = troopDs(5);
      const t9 = troopDs(9);
      const p5 = mem.u8(t5 + 0x1a);
      const e5 = mem.u8(t5 + 0x19);
      leavePlace(mem, t9);
      mem.set16(t9 + 4, mem.u16(t5 + 4));
      joinPlace(mem, t9);
      mem.set8(t9 + 0x1a, 10);
      const e9 = mem.u8(t9 + 0x19);
      const r = passHours(ctx, 1);
      ok(
        "loc_06D19: a troop of 10 joins your other troop there (people, equipment, +0x12 bit 0x200) and is gone",
        mem.u8(t5 + 0x1a) === p5 + 10 && mem.u8(t5 + 0x19) === (e5 | e9) && !!(mem.u16(t5 + 0x12) & 0x200) && mem.u16(t9 + 4) === GONE && mem.u8(t9 + 3) === 0xa0 && r.events.some((e) => e.kind === "merged" && e.troop === 9),
      );
    }
    // sent off: on its way 4 steps an hour, then it settles (slot, list, equipment counted, its job again)
    {
      // the hours roll the game's dice (worms take harvesters): seeded, so other tests' rolls don't change this one
      setSeed(1);
      const { mem, ctx, map } = fresh("ModMe.SAV");
      const t = troopDs(1);
      const from = mem.u16(t + 4);
      const to = troopDs(5) && mem.u16(troopDs(5) + 4);
      const eqTo = mem.u8(to + 0x14);
      const sent = sendTroop(ctx, map, t, to)!;
      let hours = 0;
      while (mem.u8(t + 3) & 0x40 && hours < 200) {
        passHours(ctx, 1);
        hours++;
      }
      const chain: number[] = [];
      for (let id = mem.u8(to + 9), g = 0; id && g < 40; g++, id = mem.u8(troopDs(id) + 1)) chain.push(id);
      ok(
        "loc_08308 / loc_08357: a troop sent off moves on each hour and settles there: in its list with a slot, at the place, its job again",
        !sent.there && hours > 0 && hours < 200 && mem.u16(t + 4) === to && chain.includes(1) && mem.u8(t + 2) >= 1 && mem.u8(t + 2) <= 8 &&
          mem.u16(t + 6) === mem.u16(to + 2) && mem.u16(t + 8) === mem.u16(to + 4) && (mem.u8(t + 3) & 0x4f) === 0 && from !== to,
        `${hours} h, slot ${mem.u8(t + 2)}, occ ${mem.u8(t + 3).toString(16)}`,
      );
      ok("loc_07F5F: what it carries is counted at the place it settles", mem.u8(to + 0x14) === eqTo + (mem.u8(t + 0x19) & 0x80 ? 1 : 0));
    }
    // the prospectors finish a place and go on along their route (Stilgar.SAV)
    {
      const { mem, ctx } = fresh("Stilgar.SAV");
      const pr = troopDs(3);
      const first = mem.u16(0x11d3);
      const r = passHours(ctx, 12);
      const done = r.events.find((e) => e.kind === "prospected" && e.troop === 3);
      ok(
        "loc_070CC: the prospectors finish (+0x0A bit 0x40, spice skill + 2) and set off for the next place of their route (DS:0x11D3)",
        !!done && !!(mem.u8(done.place + 0x0a) & 0x40) && done.place === first && mem.u16(0x11d3) !== first && !!(mem.u8(pr + 3) & 0x40 || mem.u16(pr + 4) === mem.u16(0x11d3)),
        r.events.map((e) => e.text).join("; "),
      );
    }
    // ecology: the first hour starts the green round the place (loc_07693, loc_06515)
    {
      const { mem, ctx, map } = fresh("ModMe.SAV");
      const t = troopDs(5);
      const di = mem.u16(t + 4);
      mem.set8(t + 0x19, mem.u8(t + 0x19) | 2);
      applyJob(mem, t, 8);
      const cell = mem.u16(di + 6);
      passHours(ctx, 1);
      const len = map.rowLength(s16v(mem.u16(di + 4)));
      const round = [-2, -1, 0, 1, 2].flatMap((dy) => [-2, -1, 0, 1, 2].map((dx) => map.locate(mem.u16(di + 2), s16v(mem.u16(di + 4)) + dy).cell + dx));
      ok(
        "loc_07693: ecology starts the green: +0x0A bit 0, its spice gone, centre and radius 4, DS:0xFA = 0xFF",
        !!(mem.u8(di + 0x0a) & 1) && mem.u8(di + 0x12) === 0 && mem.u8(di + 0x0b) === 4 && mem.u16(di + 0x0c) === mem.u16(di + 2) && mem.u8(0xfa) === 0xff && len > 0,
      );
      ok(
        "loc_06515: the cells round it the Fremen's, one in four of the lower ones green, in the save's bits too",
        round.every((c) => [0x10, 0x20].includes(map.cells[c] & 0x30) && bitOf(mem, c) === (map.cells[c] & 0x30) >> 4) && round.some((c) => (map.cells[c] & 0x30) === 0x10) && (map.cells[cell] & 0x40) !== 0,
      );
    }
    // a fortress with no one left to fight is taken, and two days later it's a sietch
    {
      const { mem, ctx, map } = fresh("ModMe.SAV");
      const fort = locations(mem).find((l) => l.name === "Tsympo-Siet")!.ds;
      for (let id = mem.u8(fort + 9), g = 0; id && g < 40; g++, id = mem.u8(troopDs(id) + 1)) mem.set8(troopDs(id) + 3, mem.u8(troopDs(id) + 3) | 0x20);
      const t = troopDs(1);
      applyJob(mem, t, 6);
      sendTroop(ctx, map, t, fort);
      const cha = mem.u8(0x29);
      const sietches = mem.u8(0x27);
      let hours = 0;
      while (!(mem.u8(fort + 0x0a) & 8) && hours < 300) {
        passHours(ctx, 1);
        hours++;
      }
      const day = mem.u16(2) >> 4;
      const round = [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => map.locate(mem.u16(fort + 2), s16v(mem.u16(fort + 4)) + dy).cell + dx));
      ok(
        "loc_07443: the fortress is taken: +0x0A bit 8, +0x0B = the day + 2, charisma + 4, the area round it yours",
        !!(mem.u8(fort + 0x0a) & 8) && mem.u8(fort + 0x0b) === ((day + 2) & 0xff) && mem.u8(0x29) > cha && round.every((c) => [0x10, 0x20].includes(map.cells[c] & 0x30)),
        `${hours} h`,
      );
      ok("loc_075AF: your troop there trains as an army (job 4)", (mem.u8(t + 3) & 0x0f) === 4 && mem.u16(t + 4) === fort);
      const kind = mem.u8(fort + 8);
      passHours(ctx, 16 * 3);
      ok(
        "loc_06E20: two days on the fortress is a sietch (+8 & 7, DS:0x27 + 1, +0x0B = 5 and growing)",
        mem.u8(fort + 8) === (kind & 7) && mem.u8(0x27) === sietches + 1 && !(mem.u8(fort + 0x0a) & 8) && mem.u8(fort + 0x0b) >= 5 && mem.u8(fort + 0x0b) <= 12,
        `${mem.u8(fort + 8).toString(16)} ${mem.u8(fort + 0x0b)}`,
      );
    }
    // waiting and flying run the hours
    {
      const { mem, ctx } = fresh("SampleSave.SAV");
      mem.set16(2, (mem.u16(2) & 0xfff0) | 2);
      const a0 = mem.u16(0xa0);
      const w = waitFor(ctx, "evening");
      ok("WAIT FOR EVENING runs the hours: the spice is mined meanwhile, the notes say what happened", w.hours === 10 && mem.u16(0xa0) > a0 && w.notes[0].text.startsWith("10 hours pass") && w.notes[0].rebuilt, w.notes[0]?.text);
    }
    // the three saves, a week each: nothing breaks, the troop lists stay whole
    {
      let whole = 0;
      for (const f of ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"]) {
        const { mem, ctx } = fresh(f);
        passHours(ctx, 16 * 7);
        let bad = 0;
        for (const l of locations(mem)) {
          const seen = new Set<number>();
          for (let id = mem.u8(l.ds + 9), g = 0; id; g++, id = mem.u8(troopDs(id) + 1)) {
            if (g > 70 || seen.has(id) || mem.u16(troopDs(id) + 4) !== l.ds || mem.u8(troopDs(id) + 3) & 0x40) {
              bad++;
              break;
            }
            seen.add(id);
          }
        }
        if (!bad) whole++;
      }
      ok("a week on each save: every place's troop list stays whole (each once, pointing back, not on the move)", whole === 3, `${whole}/3`);
    }
  } else skip("the hourly update on the saves", "needs MAP.HSQ, TABLAT.BIN, CONDIT.HSQ and the saves");
}

// ---------------------------------------------------------------------------
// The Emperor's spice shipments (engine/emperor.ts, loc_020A4 / loc_02566 / loc_01071) and the comm room's messages.
{
  const savs = ["SampleSave.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f));
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ", "PHRASE12.HSQ", "COMMAND1.HSQ"].map((f) => join(GD, f));
  if ([...savs, ...need].every((f) => existsSync(f))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const ph2 = loadTextTable(read(join(GD, "PHRASE12.HSQ")));
    const cmd = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(join(ROOT, f))).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      bindWorld(mem, map);
      return { mem, ctx: makeCtx(cf, mem) };
    };
    const msgs = (mem: GameMemory) => [...Array(mem.u8(0xc8)).keys()].map((i) => mem.u16(0x1179 + 2 * i) & 0xff7f);
    // Stilgar.SAV: the shipments run (DS:0xBF 0xC1), mood 0xC0, 88 asked, one demand so far, the next on day 13
    {
      const { mem } = fresh("Stilgar.SAV");
      ok("Stilgar.SAV: the shipments run (DS:0xBF 0xC1, mood 0xC0, 880 kg asked, next demand day 13)", mem.u8(0xbf) === 0xc1 && mem.u8(0xbe) === 0xc0 && mem.u16(0xbc) === 88 && mem.u8(0xc3) === 1 && mem.u16(0x118d) === 13);
      ok("loc_024D2: the mood's level (thresholds 1, 0x40, 0x80, 0x90, 0xFF)", [0, 1, 0x3f, 0x40, 0x80, 0x8f, 0x90, 0xc0, 0xff].map((v) => (mem.set8(0xbe, v), moodLevel(mem))).join() === "5,4,4,3,2,2,1,1,0");
    }
    // hour 3 on the day: a new demand ((1·150 + 100) · (224…287) / 256), his message 0x20B
    {
      const { mem, ctx } = fresh("Stilgar.SAV");
      mem.set16(2, 13 * 16 + 2);
      mem.set16(0x1174, mem.u16(2));
      const n = mem.u8(0xc8);
      const r = passHours(ctx, 1);
      const bc = mem.u16(0xbc);
      ok("loc_020D2: the demand on its day: (n · 150 + 100) · (224…287) / 256 asked, DS:0xC3 + 1, DS:0xBF | 0x90, DS:0xCF = 0", bc >= 218 && bc <= 280 && mem.u8(0xc3) === 2 && (mem.u8(0xbf) & 0x90) === 0x90 && mem.u8(0xcf) === 0, `${bc}`);
      ok("loc_020D2: his message: 0x20B while he's pleased (mood ≥ 0x80), unread", msgs(mem).at(-1) === 0x20b && mem.u8(0xc8) === n + 1 && r.events.some((e) => e.kind === "emperor" && e.text.includes(`${(bc * 10).toLocaleString("en")} kg`)), reportText(r));
      // a day late, two days, three: lines 5 and 6 (mood 0xC0 = level 1), then the end
      passHours(ctx, 16);
      const one = msgs(mem).at(-1);
      passHours(ctx, 16);
      const two = msgs(mem).at(-1);
      ok("loc_02131: reminders on the days after (mood level 1: line 5, then 6)", one === 0x50b && two === 0x60b && !gameEnd(mem), `${one?.toString(16)} ${two?.toString(16)}`);
      const r3 = passHours(ctx, 16);
      ok("loc_02131 → loc_0215F: the third day late ends the game at hour 3 (DS:0x46D9 = 7)", gameEnd(mem) === 7 && r3.ended === 7 && (mem.u16(2) & 15) === 3 && passHours(ctx, 5).hours === 0, `${r3.hours}`);
      ok("the end's text: string 7 + 0xBA = COMMAND 192 (\"…my Sardaukars terror troops took control on the planet…\")", endCommand(7) === 192 && /Sardaukars terror troops/.test(cmd.entries[endCommand(7)]?.text ?? ""));
      clearEnd(mem);
      ok("RESTART forgets the end", gameEnd(mem) === 0);
    }
    // a happy Emperor (0xFF): lines 4, 5, 6 then the end; an unhappy one: line 6, then the end (and more asked)
    {
      const late = (mood: number) => {
        const { mem, ctx } = fresh("Stilgar.SAV");
        mem.set8(0xbe, mood);
        mem.set16(2, 13 * 16 + 2);
        mem.set16(0x1174, mem.u16(2));
        passHours(ctx, 1);
        const seen: string[] = [mem.u16(0xbc).toString()];
        for (let d = 0; d < 4 && !gameEnd(mem); d++) {
          passHours(ctx, 16);
          seen.push(gameEnd(mem) ? "end" : (msgs(mem).at(-1)! >> 8).toString());
        }
        return seen;
      };
      const happy = late(0xff);
      const cross = late(0x40);
      ok("loc_02131: pleased (0xFF): lines 4, 5, 6, the end on the fourth day", happy.slice(1).join() === "4,5,6,end", happy.join());
      ok("loc_02131: unhappy (0x40, level 3): line 6, then the end; he asks × (511 − 2·mood) / 256 more", cross.slice(1).join() === "6,end" && Number(cross[0]) >= Math.floor((218 * 383) / 256) && Number(cross[0]) <= Math.floor((280 * 383) / 256), cross.join());
    }
    // fooled before (DS:0x11BB): the next hour 3 ends the game
    {
      const { mem, ctx } = fresh("Stilgar.SAV");
      mem.set8(0x11bb, 1);
      mem.set16(2, 10 * 16 + 2);
      emperorHour(ctx);
      ok("loc_020A4: DS:0x11BB set and no demand waiting: the game ends", gameEnd(mem) === 7);
      const b = fresh("Stilgar.SAV");
      b.mem.set16(2, 10 * 16 + 3);
      emperorHour(b.ctx);
      ok("loc_020C6: before the day, DS:0xCF = the days left", b.mem.u8(0xcf) === 3 && !gameEnd(b.mem));
    }
    // the shipment (loc_02566): into room 8 with Duncan there and his choice waiting
    {
      const ship = (part: (bc: number) => number, hadShort = false) => {
        const { mem, ctx } = fresh("Stilgar.SAV");
        mem.set16(2, 13 * 16 + 2);
        mem.set16(0x1174, mem.u16(2));
        passHours(ctx, 1);
        const bc = mem.u16(0xbc);
        const amount = part(bc);
        mem.set16(0xa0, 5000);
        mem.set16(0xc0, amount);
        mem.set16(0x1158, 0xffff);
        mem.set8(0x0b, 8);
        mem.set8(0x11c9, 0);
        mem.set16(0x12, mem.u16(0x12) | 8);
        if (hadShort) mem.set8(0xbf, mem.u8(0xbf) | 8);
        const due = shipmentDue(mem);
        const d0 = mem.u16(0x118d);
        const s = sendShipment(ctx);
        return { mem, s, due, amount, d0 };
      };
      const exact = ship((bc) => bc);
      ok("loc_02566: what was asked leaves DS:0xA0 (into DS:0x1172), mood 0x80, DS:0xBF = 0x80, next demand 5–6 days on", exact.due && exact.s !== null && exact.mem.u16(0xa0) === 5000 - exact.amount && exact.mem.u8(0xbe) === 0x80 && exact.mem.u8(0xbf) === 0x80 && [5, 6].includes(exact.mem.u16(0x118d) - exact.d0) && exact.mem.u16(0x1158) === 0 && exact.mem.u8(0xcf) === ((exact.mem.u16(0x118d) - emperorDay(exact.mem)) & 0xff), `${exact.mem.u16(0x118d) - exact.d0}`);
      const double = ship((bc) => bc * 2);
      ok("loc_02566: twice as much: mood 0xFF, DS:0xBF 0xC0 (more than asked), 7–8 days", double.mem.u8(0xbe) === 0xff && double.mem.u8(0xbf) === 0xc0 && [7, 8].includes(double.mem.u16(0x118d) - double.d0));
      const half = ship((bc) => bc >> 1);
      ok("loc_02566: half: mood (256 · sent / asked) / 2 ≈ 0x40, DS:0xBF 0x88 (less), 4–5 days", half.mem.u8(0xbe) === Math.floor((half.amount * 256) / half.mem.u16(0xbc)) >> 1 && half.mem.u8(0xbe) >= 0x3f && half.mem.u8(0xbf) === 0x88 && [4, 5].includes(half.mem.u16(0x118d) - half.d0), half.mem.u8(0xbe).toString(16));
      const again = ship((bc) => bc >> 1, true);
      ok("loc_02566: less a second time: he's furious (mood 0)", again.mem.u8(0xbe) === 0);
      const { mem } = fresh("Stilgar.SAV");
      mem.set16(0xc0, 50);
      mem.set16(0x1158, 0xffff);
      mem.set8(0x0b, 8);
      mem.set16(0x12, mem.u16(0x12) & ~8);
      ok("loc_035AD: no shipment without Duncan in the room, or elsewhere than room 8", !shipmentDue(mem) && (mem.set16(0x12, 8), mem.set8(0x0b, 7), !shipmentDue(mem)) && (mem.set8(0x0b, 8), shipmentDue(mem)));
    }
    // the messages: newest first, read ones apart; reading one
    {
      const { mem, ctx } = fresh("Stilgar.SAV");
      const old = messageList(mem, true);
      ok("loc_0283E: seen messages newest first, each as sender + 0x78 (0x83 EMPEROR SHADDAM IV)", old.map((m) => m.line).join() === "8,2,1" && old.every((m) => m.str === 0x83 && m.sender === 0x0b) && messageList(mem, false).length === 0 && /EMPEROR SHADDAM IV/.test(cmd.entries[0x83 - 1]?.text ?? ""));
      mem.set16(2, 13 * 16 + 2);
      mem.set16(0x1174, mem.u16(2));
      passHours(ctx, 1);
      const fresh1 = messageList(mem, false);
      const unread = mem.u8(0xc9);
      const r = readMessage(ctx, fresh1[0]);
      const text = r.line ? ph2.entries[phraseIndex(r.line)]?.text ?? "" : "";
      ok("loc_0290B: reading the new demand: seen, DS:0xC9 − 1, DS:0xBF | 0x20, DS:0x24 = 2, he says entry 92's line for it", fresh1.length === 1 && fresh1[0].line === 2 && mem.u8(0xc9) === unread - 1 && (mem.u8(0xbf) & 0x20) !== 0 && mem.u8(0x24) === 2 && /shipment of spice today/i.test(text) && messageList(mem, true).length === 4, text.slice(0, 60));
      closeMessage(ctx, r);
      ok("loc_02999: Viewed: DS:0x24 back to 0, the game goes on", mem.u8(0x24) === 0 && !gameEnd(mem));
      // line 12, "This is the second time…": reading it ends the game
      mem.set16(0x1179 + 2 * mem.u8(0xc8), 0x0c0b);
      mem.set8(0xc8, mem.u8(0xc8) + 1);
      mem.set8(0xc9, mem.u8(0xc9) + 1);
      const r12 = readMessage(ctx, messageList(mem, false)[0]);
      const t12 = r12.line ? ph2.entries[phraseIndex(r12.line)]?.text ?? "" : "";
      closeMessage(ctx, r12);
      ok("loc_028E1: line 12 (\"This is the second time…\") ends the game once read", r12.ends && gameEnd(mem) === 7 && /second time/i.test(t12), t12.slice(0, 50));
    }
    // the start (loc_01071): chapter 0x14, alone on foot
    {
      const { mem, ctx } = fresh("SampleSave.SAV");
      mem.set8(0x2a, 0x14);
      mem.set16(0x10, 0);
      mem.set8(8, 0xff);
      mem.set8(0x11c9, 0);
      const can = shipmentsCanStart(mem);
      mem.set16(0x10, 8);
      const notAlone = shipmentsCanStart(mem);
      mem.set16(0x10, 0);
      const c3 = mem.u8(0xc3);
      startShipments(ctx);
      const news = [...Array(mem.u8(0x1190)).keys()].map((i) => mem.u16(0x1191 + 4 * i));
      ok("loc_02BA1: the shipments start in chapter 0x14 with nobody following you, out of a location", can && !notAlone);
      ok(
        "loc_01071: GameStage 0x15, Gurney at the palace (room 11), Jessica in room 10, the first demand today, news on, \"a message has arrived\"",
        mem.u8(0x2a) === 0x15 && mem.u16(0x1018) === 0x200b && mem.u16(0x101a) === 0x180 && mem.u8(0xfe8) === 0x0a && (mem.u8(0xbf) & 0x90) === 0x90 && mem.u16(0x118d) === emperorDay(mem) && mem.u8(0xc3) === c3 + 1 && msgs(mem).at(-1) === 0x20b && (mem.u8(0x0a) & 1) !== 0 && news.includes(1),
        news.map((n) => n.toString(16)).join(),
      );
    }
  } else skip("the Emperor's shipments", "needs MAP.HSQ, TABLAT.BIN, CONDIT.HSQ, PHRASE12.HSQ, COMMAND1.HSQ and the saves");
}

// ---------------------------------------------------------------------------
// Hour 4: the Harkonnens raid a sietch (engine/raids.ts, loc_01F64).
{
  const f = join(ROOT, "Stilgar.SAV");
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].map((x) => join(GD, x));
  if ([f, ...need].every((x) => existsSync(x))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = () => {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      bindWorld(mem, map);
      return { mem, map, ctx: makeCtx(cf, mem) };
    };
    const chainOf = (mem: GameMemory, di: number) => {
      const out: number[] = [];
      for (let n = mem.u8(di + 9), g = 0; n && g < 80; g++) {
        out.push(n);
        n = mem.u8(troopDs(n) + 1);
      }
      return out;
    };
    {
      const { mem } = fresh();
      const t = raidTarget(mem);
      ok("ui_comm: Stilgar.SAV's target: Carthag-Tabr, raided from Arrakeen-Tsymyn (a sietch of the first seven regions, your troops there, a fortress within 30)", t !== null && placeName(mem, t.sietch) === "Carthag-Tabr" && placeName(mem, t.fortress) === "Arrakeen-Tsymyn", t ? `${placeName(mem, t.sietch)} ← ${placeName(mem, t.fortress)}` : "none");
    }
    // the gates: 7 days after DS:0x1154 before chapter 0x3C, even days, DS:0x11BC skips one, a coin
    {
      const gate = (t: number, ds0: number, skip = 0, stage = -1) => {
        const { mem, map, ctx } = fresh();
        mem.set16(2, t);
        mem.set16(0, ds0);
        mem.set8(0x11bc, skip);
        if (stage >= 0) mem.set8(0x2a, stage);
        const log = newLog();
        const r = raidHour(ctx, map, log);
        return { r, mem };
      };
      const day16 = 16 * 16 + 4;
      ok("loc_01F64: not before 0x70 hours after DS:0x1154 (chapter under 0x3C)", gate(14 * 16 + 4, 0x8000).r === null && gate(14 * 16 + 4, 0x8000, 0, 0x3c).r !== null);
      ok("loc_01F64: not on odd days", gate(17 * 16 + 4, 0x8000).r === null);
      const skipped = gate(day16, 0x8000, 1);
      ok("loc_01F64: DS:0x11BC skips one (and is cleared)", skipped.r === null && skipped.mem.u8(0x11bc) === 0);
      ok("loc_01F64: a coin (rol DS:0): its top bit clear, no raid", gate(day16, 0x4000).r === null);
    }
    {
      const { mem, map, ctx } = fresh();
      mem.set16(2, 16 * 16 + 4);
      mem.set16(0, 0x8000);
      const t = raidTarget(mem)!;
      const before = chainOf(mem, t.fortress).filter((n) => mem.u8(troopDs(n) + 0x10) & 0x80);
      const c4 = mem.u8(0xc4);
      const n = ((t.sietch - 0x100) / 0x1c + 1) & 0xff;
      const there = [...Array(9).keys()].map((k) => 0xfd8 + 16 * k).filter((si) => mem.u16(si + 2) === ((n << 8) | 0x80));
      const log = newLog();
      const r = raidHour(ctx, map, log);
      const atSietch = chainOf(mem, t.sietch);
      const yoursThere = atSietch.filter((k) => !(mem.u8(troopDs(k) + 0x10) & 0x80) && !(mem.u8(troopDs(k) + 3) & 0x20));
      const news = [...Array(mem.u8(0x1190)).keys()].map((i) => [mem.u16(0x1191 + 4 * i), mem.u16(0x1193 + 4 * i)]);
      ok("loc_01F64: up to two of the fortress's Harkonnen troops march to the sietch and settle there (DS:0xC4 + 1)", r !== null && r.troops.length === Math.min(2, before.length) && r.troops.every((k) => atSietch.includes(k) && mem.u16(troopDs(k) + 4) === t.sietch && !(mem.u8(troopDs(k) + 3) & 0x40)) && mem.u8(0xc4) === c4 + 1, `${r?.troops} of ${before} → ${atSietch}`);
      ok("loc_01F64: the sietch is under attack (+0x0A bit 2), your troops there fight (job 6)", (mem.u8(t.sietch + 0x0a) & 2) !== 0 && yoursThere.length > 0 && yoursThere.every((k) => (mem.u8(troopDs(k) + 3) & 0x0f) === 6 || (mem.u8(troopDs(k) + 3) & 0x0f) === 2), yoursThere.map((k) => mem.u8(troopDs(k) + 3).toString(16)).join());
      ok("loc_040AE: the characters at the sietch go out to its first room", there.every((si) => mem.u16(si) === ((mem.u8(t.sietch + 8) << 8) | 1)) && r!.people.length === there.length, `${there.length}`);
      ok("loc_071B2: the troop leader's news \"The Harkonnens are attacking -!\" (0x0F0C or 0x0F0D with the prospectors there) for that sietch", news.some(([ax, di]) => (ax === 0x0f0c || ax === 0x0f0d) && di === t.sietch) && log.events.some((e) => e.kind === "raid" && e.place === t.sietch), JSON.stringify(news.map(([a, d]) => [a.toString(16), d.toString(16)])));
      ok("loc_01F64: you elsewhere, no battle round you", !r!.here && !mem.u8(0x2b));
      ok("ui_comm: a sietch under attack isn't raided again", raidTarget(mem)?.sietch !== t.sietch);
    }
    {
      const { mem, map, ctx } = fresh();
      mem.set16(2, 16 * 16 + 4);
      mem.set16(0, 0x8000);
      const t = raidTarget(mem)!;
      const n = ((t.sietch - 0x100) / 0x1c + 1) & 0xff;
      mem.set16(6, (n << 8) | 0x80);
      mem.set16(4, (mem.u8(t.sietch + 8) << 8) | 2);
      const log = newLog();
      const r = raidHour(ctx, map, log);
      ok("loc_01F64: you're there: out to the first room, DS:0x2B = 1, the battle's balance in DS:0xFD", r!.here && mem.u8(0x2b) === 1 && mem.u8(4) === 1 && mem.u8(0x0b) === 1 && (mem.u8(0xfd) & 1) === 1);
    }
  } else skip("the Harkonnens' raids", "needs Stilgar.SAV, MAP.HSQ, TABLAT.BIN, CONDIT.HSQ");
}

// ---------------------------------------------------------------------------
// News (engine/news.ts, loc_02B2A): told in person (loc_02AD8) or from afar (loc_02BD2), entry 132.
{
  const sav = join(ROOT, "Stilgar.SAV");
  const need = ["CONDIT.HSQ", "PHRASE12.HSQ", "COMMAND1.HSQ"].map((f) => join(GD, f));
  if ([sav, ...need].every((f) => existsSync(f))) {
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const ph2 = loadTextTable(read(join(GD, "PHRASE12.HSQ")));
    const cmd = loadTextTable(read(join(GD, "COMMAND1.HSQ")));
    const tell = (ax: number, di: number, here: boolean) => {
      const mem = new GameMemory(new DuneSave(read(sav)).data);
      const ctx = makeCtx(cf, mem);
      mem.set8(0x1190, 0);
      mem.set8(0x0a, mem.u8(0x0a) | 1);
      addNews(ctx, ax, di);
      const bit = 1 << (ax >> 8);
      mem.set16(0x12, here ? mem.u16(0x12) | bit : mem.u16(0x12) & ~bit);
      const listed = newsList(mem);
      const due = newsDue(mem);
      const t = tellNews(ctx);
      const text = t?.line ? formatString(ph2.entries[phraseIndex(t.line)].raw, mem, { command: cmd, phrase: ph2 }) : "";
      return { mem, listed, due, t, text };
    };
    const far = tell(0x030b, 0, false);
    ok("loc_02B2A: news waits (DS:0x1190), told from chapter 0x15 when not flying", far.due && far.listed.length === 1 && far.listed[0].kind === 0x0b && far.listed[0].speaker === 3);
    ok(
      "loc_02BD2: Duncan not with you: his face from afar, entry 132 with DS:0xEA = 0x0B (the shipments), the item dropped, DS:0xEA back to 0xFF",
      !!far.t && !far.t.inPerson && far.t.voice === 3 && far.t.line?.id === 3 && /spice shipments/.test(far.text) && far.mem.u8(0x1190) === 0 && far.mem.u8(0xea) === 0xff,
      far.text,
    );
    const near = tell(0x030b, 0, true);
    ok("loc_02AD8: Duncan with you: he says it in person, the talk goes on (DS:0xE7 = 0)", !!near.t && near.t.inPerson && near.text === far.text && near.mem.u8(0x1190) === 0 && near.mem.u8(0xe7) === 0);
    const chief = tell(0x0e01, 0, false);
    ok("loc_02BD2: a Fremen chief's news without a place is dropped unsaid", chief.t === null && chief.mem.u8(0x1190) === 0);
    const raid = tell(0x0f0c, 0x218, false);
    ok(
      "loc_02BD2: a troop's news (0x0F) about a place: the troop leader's face (0x0E), the place's name filled in",
      !!raid.t && raid.t.voice === 0x0e && /Harkonnens are attacking Carthag-Tabr/.test(raid.text),
      raid.text,
    );
    const msg = tell(0x0201, 0, false);
    ok("entry 132, kind 1: a message has arrived (DS:0xEB = 1)", NEWS_ENTRY === 132 && /message has arrived/.test(msg.text) && msg.mem.u8(0xeb) === 1, msg.text);
  }
}

// The Map tab's views (game/mapViews.ts): MAP.HSQ read by its real TABLAT rows.
console.log("\nMap tab views (MAP.HSQ by TABLAT rows):");
{
  const mapPath = join(GD, "MAP.HSQ");
  const map2Path = join(GD, "MAP2.HSQ");
  const tabPath = join(GD, "TABLAT.BIN");
  if (existsSync(mapPath) && existsSync(tabPath) && existsSync(map2Path)) {
    const cells = decodeMap(read(mapPath));
    const map2 = decodeMap(read(map2Path));
    const geo = new WorldMap(cells, read(tabPath));
    const index = MV.indexRows(geo);
    // every byte in at most one row; the 197 rows cover 50,282 of the 50,681 bytes
    let inRows = 0;
    let rowsOk = true;
    for (let lat = -98; lat <= 98; lat++) {
      const start = MV.rowStart(geo, lat);
      const len = geo.rowLength(lat);
      for (let c = 0; c < len; c++) {
        const cell = start + c;
        if (index.lat[cell] !== lat || index.column[cell] !== c) rowsOk = false;
        inRows++;
      }
    }
    ok("197 rows of 398 (equator) … 6 (poles) cells, each byte in one row", rowsOk && MV.WORLD_ROWS === 197 && geo.rowLength(0) === 398 && geo.rowLength(98) === 6, `${geo.rowLength(0)} ${geo.rowLength(98)}`);
    ok("rows cover 50,282 bytes, 399 lie between them", inRows === 50282 && index.inRows === 50282 && cells.length - inRows === 399, `${inRows} ${cells.length}`);
    // the row lookup agrees with map_func (WorldMap.locate) everywhere
    let locOk = true;
    for (let lat = -98; lat <= 98; lat += 7)
      for (let col = 0; col < geo.rowLength(lat); col += 5) {
        const lon = MV.columnLon(geo, lat, col);
        const at = geo.locate(lon, lat);
        if (at.column !== col || at.cell !== MV.rowStart(geo, lat) + col) locOk = false;
      }
    ok("a column's longitude locates back to that column (map_func @0xB58B)", locOk);
    // a position's marker lands inside its cell's rectangle
    let posOk = true;
    for (const view of ["world", "stored"] as const)
      for (let lat = -98; lat <= 98; lat += 9)
        for (let lon = 0; lon < 0x10000; lon += 0x0777) {
          const cell = geo.cell(lon, lat);
          if (index.lat[cell] !== lat) continue; // the rounding past the row's end (the game's own quirk)
          const r = MV.cellRect(geo, index, view, cell)!;
          const p = MV.positionXY(geo, view, lon, lat);
          // the world view's cells are whole pixels: a marker may sit less than a pixel before its first one
          const slack = view === "world" ? 1 : 1e-6;
          if (p.x < r.x - slack || p.x > r.x + r.w + 1e-6) posOk = false;
        }
    ok("a position's marker sits in its cell", posOk);
    // view pixels ↔ cells, both flat views
    let viewOk = true;
    for (const view of ["world", "stored"] as const)
      for (let y = 0; y < MV.WORLD_ROWS; y += 11)
        for (let x = 0; x < MV.WORLD_W; x += 13) {
          const cell = MV.viewCell(geo, view, x, y);
          if (cell === null) continue;
          const r = MV.cellRect(geo, index, view, cell);
          if (!r || y !== r.y || x < r.x || x >= r.x + r.w) viewOk = false;
        }
    ok("view pixel → cell → its rectangle holds the pixel (world + stored)", viewOk);
    ok("stored view: outside a polar row is no cell", MV.viewCell(geo, "stored", 0, 0) === null && MV.viewCell(geo, "stored", 199, 0) !== null);
    // the shipped file's counts
    const st = MV.mapStats(index, cells, map2);
    ok("zones: 39,836 desert, 0 green, 102 Fremen, 10,344 Harkonnen", st.zones.join(",") === "39836,0,102,10344", st.zones.join(","));
    ok("heights 4–15 only, 19,750 at 4", st.heights.slice(0, 4).every((n) => n === 0) && st.heights[4] === 19750, st.heights.join(","));
    ok("MAP2: 76 spice fields + no spice", st.fields.size === 77 && st.fields.has(0), `${st.fields.size}`);
    // painting: a brush, an undo, a redo, and the export reading back
    const work = cells.slice();
    const work2 = map2.slice();
    const brush = MV.brushCells(geo, "world", 200, 120, 3);
    const e = MV.paint(work, work2, brush, "zone", 1)!;
    const greened = brush.every((c) => (work[c] & 0x30) === 0x10 && (work[c] & 0xcf) === (cells[c] & 0xcf));
    ok("zone brush sets bits 0x30 only", !!e && e.target === "map" && greened && brush.length > 20, `${brush.length}`);
    const h = MV.paint(work, work2, brush, "height", 9)!;
    ok("height brush keeps the zone", brush.every((c) => (work[c] & 0x0f) === 9 && (work[c] & 0x30) === 0x10));
    MV.undoEdit(work, work2, h);
    MV.undoEdit(work, work2, e);
    ok("undo puts every byte back", eq(work, cells));
    MV.redoEdit(work, work2, e);
    ok("redo paints it again", brush.every((c) => (work[c] & 0x30) === 0x10));
    ok("a painted MAP.HSQ reads back the same", eq(decodeMap(hsqCompress(work)), work));
    const f = MV.paint(work, work2, brush, "field", 33)!;
    ok("field brush writes MAP2 only", f.target === "map2" && brush.every((c) => work2[c] === 33) && eq(decodeMap(hsqCompress(work2)), work2));
    // the world view wraps east–west
    const edge = MV.brushCells(geo, "world", 0, 98, 2);
    ok("world brush wraps past longitude 0", edge.some((c) => index.column[c] > 390), `${edge.length}`);
    // pictures: transparent outside the stored rows, opaque everywhere in the world view
    const w = MV.renderFlat(geo, "world", "height", { cells });
    const sv = MV.renderFlat(geo, "stored", "height", { cells });
    let wOpaque = true;
    for (let i = 3; i < w.length; i += 4) if (w[i] !== 255) wOpaque = false;
    ok("world view: every pixel a cell; stored view: the poles' corners empty", wOpaque && sv[3] === 0 && sv[(98 * MV.WORLD_W + 199) * 4 + 3] === 255);
    const info = MV.cellInfo(geo, index, cells, map2, MV.viewCell(geo, "world", 199, 98)!)!;
    ok("cell info at the equator's middle", info.lat === 0 && info.length === 398 && info.height === (cells[info.cell] & 15), JSON.stringify(info));
    // tools/map_decoder.py --world draws the same picture
    if (PY) {
      try {
        const out = "/tmp/redune_world.bin";
        py(
          `import sys;sys.path.insert(0,'tools')\nfrom map_decoder import world_rgb\nfrom compression import hsq_decompress\nd=hsq_decompress(open('gamedata/MAP.HSQ','rb').read())\nt=open('gamedata/TABLAT.BIN','rb').read()\nopen('${out}','wb').write(world_rgb(d,t)+world_rgb(d,t,True))`,
        );
        const ref = read(out);
        const n = MV.WORLD_W * MV.WORLD_ROWS;
        let mism = 0;
        for (let i = 0; i < n; i++) {
          for (let k = 0; k < 3; k++) if (w[4 * i + k] !== ref[3 * i + k]) mism++;
          if (sv[4 * i + 3]) for (let k = 0; k < 3; k++) if (sv[4 * i + k] !== ref[3 * (n + i) + k]) mism++;
        }
        ok("map_decoder.py --world / --stored match the Map tab pixel for pixel", ref.length === 6 * n && mism === 0, `${mism} mismatch`);
      } catch (e) {
        skip("world map vs Python", String(e));
      }
    } else skip("world map vs Python", "python3 unavailable");
    // a save's zones: unpacked like restore_from_save_memory @0xB473, packed back like create_save_in_memory @0xB427
    const saves = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
    let zonesOk = saves.length > 0;
    for (const f of saves) {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const bits = mem.mapBits()!;
      const z = MV.zonesFromBits(bits, cells.length);
      const wm = new WorldMap(cells, read(tabPath));
      wm.applySaved(bits);
      const before = bits.slice();
      MV.zonesToBits(z, bits);
      if (!eq(MV.withZones(cells, z), wm.cells) || !eq(bits, before)) zonesOk = false;
    }
    ok("a save's zones unpack like the game and pack back byte for byte", zonesOk, `${saves.length} saves`);
    // paint green near a place in a save, write it, load it again: the desert there is green
    const stil = join(ROOT, "Stilgar.SAV");
    if (existsSync(stil)) {
      const tab = read(tabPath);
      const sav = new DuneSave(read(stil));
      const mem = new GameMemory(sav.data);
      const zones = MV.zonesFromBits(mem.mapBits()!, cells.length);
      const viewAt = (m: GameMemory) => {
        const wm = new WorldMap(cells, tab);
        wm.applySaved(m.mapBits()!);
        return desertView(m, wm);
      };
      // standing on foot two rows north of a sietch with no green round it
      const spot = locations(mem).find((l) => {
        if (l.kind >= 0x20) return false;
        const lon = (mem.u16(l.ds + 2) + 0x0300) & 0xffff;
        const lat = s16v(mem.u16(l.ds + 4)) - 2;
        const c = geo.cell(lon, lat);
        for (let k = -6; k <= 6; k++) if ((zones[c + k] ?? 0) === 0x10) return false;
        return Math.abs(lat) < 90;
      });
      if (spot) {
        const lon = (mem.u16(spot.ds + 2) + 0x0300) & 0xffff;
        const lat = s16v(mem.u16(spot.ds + 4)) - 2;
        mem.set16(0x1150, spot.ds);
        mem.set16(4, lon);
        mem.set16(6, lat & 0xff);
        const was = viewAt(mem);
        const p = MV.positionXY(geo, "world", lon, lat);
        const e = MV.paint(zones, null, MV.brushCells(geo, "world", Math.floor(p.x), p.y, 3), "zone", 1)!;
        MV.zonesToBits(zones, mem.mapBits()!);
        const again = new GameMemory(new DuneSave(sav.serialize()).data);
        const now = viewAt(again);
        ok(
          `green painted next to ${spot.name} turns its desert view on foot green (${was.file} → ${now.file})`,
          !!e && !was.green && now.green && /^VG\d\d/.test(now.file) && /^DN\d\d/.test(was.file),
        );
      } else skip("painted green in the desert", "no sietch without green found");
    }
  } else skip("Map tab views", "MAP.HSQ / MAP2.HSQ / TABLAT.BIN missing");
}

// The status panel (engine/status.ts): numbers read from memory like the game keeps them.
{
  const f = join(ROOT, "SampleSave.SAV");
  const need = ["MAP.HSQ", "TABLAT.BIN"].map((x) => join(GD, x));
  if ([f, ...need].every((x) => existsSync(x))) {
    const mem = new GameMemory(new DuneSave(read(f)).data);
    const map = new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
    const st = gameStatus(mem, map);
    ok("status: spice and charisma straight from DS:0xA0 / DS:0x29, charisma shown halved like SEE RESULTS", st.spice === mem.u16(0xa0) && st.charisma === mem.u8(0x29) && shownCharisma(st.charisma) === mem.u8(0x29) >> 1);
    const check = new GameMemory(new DuneSave(read(f)).data);
    countHolders(check, new Uint8Array(0));
    ok("status: the men on each side are the ones SEE RESULTS counts (DS:0xAA yours, 0xAC the Harkonnens')", st.yours.men === check.u16(0xaa) && st.harkonnen.men === check.u16(0xac), `${st.yours.men}/${check.u16(0xaa)} ${st.harkonnen.men}/${check.u16(0xac)}`);
    ok("status: the jobs add up to your troops", st.yours.jobs.reduce((n, j) => n + j.troops, 0) === st.yours.troops && st.yours.jobs.reduce((n, j) => n + j.men, 0) === st.yours.men);
    ok("status: sietches found never more than there are, fortresses counted", st.sietches.found <= st.sietches.all && st.sietches.all > 0 && st.fortresses.all > 0 && st.fortresses.harkonnen <= st.fortresses.all, JSON.stringify([st.sietches, st.fortresses]));
    const followers = characters(mem).filter((c) => c.flags & 0x40).map((c) => c.name);
    ok("status: who follows you (flag 0x40)", JSON.stringify(st.followers) === JSON.stringify(followers), st.followers.join(", "));
    mem.set16(0x1176, 1);
    ok("status: Paul's powers hidden until they wake (DS:0x1176 under 2)", gameStatus(mem, map).reach === null && gameStatus(mem, map).inReach === null);
    mem.set16(0x1176, 30);
    const w = gameStatus(mem, map);
    ok("status: once woken, his reach and the sietches it reaches from here", w.reach === 30 && w.inReach !== null && w.inReach <= w.sietches.found && reachText(w) === "30 steps", `${w.inReach}`);
    mem.set16(0x1176, 0xffe2);
    mem.set8(0x0a, mem.u8(0x0a) | 2);
    const wol = gameStatus(mem, map);
    ok("status: after the Water of Life he reaches all of Dune", wol.waterOfLife && reachText(wol) === "all of Dune");
    ok("status: the Water of Life needs charisma 100 (shown 50, @0x2CEE), the top is 0xC8 (shown 100)", shownCharisma(WATER_OF_LIFE_CHARISMA) === 50 && shownCharisma(CHARISMA_MAX) === 100);
  } else skip("the status panel", "needs the sample save, MAP.HSQ and TABLAT.BIN");
}

// The map's info layer (engine/mapInfo.ts): what each place holds, where
// the troops on the move get to, Paul's reach, and the next hour 3 / hour 4.
{
  const savs = ["SampleSave.SAV", "Stilgar.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).filter((p) => existsSync(p));
  const need = ["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].map((x) => join(GD, x));
  if (savs.length && need.every((x) => existsSync(x))) {
    const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
    const tab = read(join(GD, "TABLAT.BIN"));
    const cf = loadCondit(read(join(GD, "CONDIT.HSQ")));
    const fresh = (f: string) => {
      const mem = new GameMemory(new DuneSave(read(f)).data);
      const map = new WorldMap(mapBytes, tab);
      map.mark(mem);
      bindWorld(mem, map);
      return { mem, map, ctx: makeCtx(cf, mem) };
    };
    const quests = { rules: DEFAULT_QUESTS, done: new QuestLog(), kinds: ["strayFremen"] };
    const chainAtTest = (mem: GameMemory, di: number) => {
      const out: number[] = [];
      for (let n = mem.u8(di + 9), g = 0; n && g < 80; g++) {
        out.push(troopDs(n));
        n = mem.u8(troopDs(n) + 1);
      }
      return out;
    };
    for (const f of savs) {
      const name = basename(f);
      const { mem, map } = fresh(f);
      const before = mem.data.slice();
      const info = mapInfo(mem, map, { quests });
      ok(`map info (${name}): memory left as it was (forecasts on a copy)`, before.every((b, i) => b === mem.data[i]));
      const found = locations(mem).filter((l) => !(l.status & 0x80));
      ok(`map info (${name}): one card per place found (+0x0A bit 7 clear)`, info.places.length === found.length && info.places.every((p, i) => p.place.ds === found[i].ds), `${info.places.length}/${found.length}`);
      const chain = (di: number) => {
        const out: number[] = [];
        for (let n = mem.u8(di + 9), g = 0; n && g < 80; g++) {
          out.push(n);
          n = mem.u8(troopDs(n) + 1);
        }
        return out;
      };
      // the troops the game hides (+0x10 bits 7 and 4: no figure on its map) aren't listed
      const seen = (di: number) => chain(di).filter((n) => (mem.u8(troopDs(n) + 0x10) & 0x90) !== 0x90);
      ok(
        `map info (${name}): troops are each place's list (+9, then +1) less the hidden ones, men at +0x1A, Harkonnens by +0x10 bit 7`,
        info.places.every((p) => JSON.stringify(p.troops.map((t) => t.id)) === JSON.stringify(seen(p.place.ds)) && p.harkonnenMen === p.troops.filter((t) => mem.u8(troopDs(t.id) + 0x10) & 0x80).reduce((n, t) => n + mem.u8(troopDs(t.id) + 0x1a), 0)),
      );
      ok(
        `map info (${name}): the game's box for each place (loc_06252): battles 1, Harkonnen-held or not visited 2, sietches 0, villages 1, the palace 2`,
        info.places.every((p) => {
          const st = mem.u8(p.place.ds + 0x0a);
          const k = mem.u8(p.place.ds + 8);
          const want = st & 2 ? 1 : harkonnenHeld(mem, p.place) || !(st & 0x10) ? 2 : k < 0x20 || (k >= 0x28 && k < 0x30) ? 0 : k > 0x20 && k < 0x28 ? 1 : 2;
          return p.box === want || (want === 2 && p.box === 1 && harkonnenHeld(mem, p.place));
        }),
      );
      ok(`map info (${name}): spice kept +0x11, density +0x12, wind-trap +0x0A bit 5`, info.places.every((p) => p.spice === mem.u8(p.place.ds + 0x11) && p.density === mem.u8(p.place.ds + 0x12) && p.windtrap === !!(mem.u8(p.place.ds + 0x0a) & 0x20)));
      ok(`map info (${name}): kinds like calc_SAL_index (<0x20 sietch, 0x20 palace, villages, 0x28–0x2F fortresses)`, info.places.every((p) => p.kind === placeKind(p.place.kind)) && placeKind(0x1f) === "sietch" && placeKind(0x20) === "palace" && placeKind(0x27) === "village" && placeKind(0x28) === "fortress" && placeKind(0x30) === "other");
      // the outline is the exact edge of contactDistance <= reach
      if (info.reach != null && !info.everywhere) {
        const o = info.reachOutline!;
        const w = s16v((info.you.lon - o[0].lon) & 0xffff);
        const ys = s16v(info.you.lat);
        const inside = (l: { ds: number }) => Math.abs(s16v((mem.u16(l.ds + 2) - info.you.lon) & 0xffff)) <= w && Math.abs(s16v((mem.u16(l.ds + 4) - info.you.lat) & 0xffff)) <= info.reach!;
        const sietches = info.places.filter((p) => p.kind === "sietch");
        ok(
          `map info (${name}): Paul's reach outline (${o.length} points) holds exactly the sietches in his reach`,
          sietches.every((p) => p.inReach === inside(p.place)) && o.every((pt) => pt.lat >= -98 && pt.lat <= 98 && Math.abs(pt.lat - ys) <= info.reach!),
          sietches.filter((p) => p.inReach !== inside(p.place)).map((p) => p.place.name).join(", "),
        );
      }
      // troops on the move: the hours given are the hours the hourly update takes
      for (const m of info.moving.filter((x) => x.hours != null && x.to)) {
        const g = fresh(f);
        const t = troopDs(m.id);
        let h = 0;
        while (h < m.hours! + 3 && g.mem.u8(t + 3) & 0x40 && g.mem.u16(t + 4) === m.to!.ds) {
          passHours(g.ctx, 1);
          h++;
        }
        // the next hour is exact; further out the coin the other troops use moves the route a row or so
        ok(
          `map info (${name}): troop ${m.id} to ${m.to!.name}: there in ${m.hours} h, the hourly update ${h} h (${m.hours! <= 1 ? "exact" : "within 2 h"})`,
          m.hours! <= 1 ? h === m.hours : Math.abs(h - m.hours!) <= 2,
          `${h}`,
        );
      }
    }

    // the Emperor: the next demand's day and amount, the days a waiting one leaves
    {
      const { mem } = fresh(join(ROOT, "Stilgar.SAV"));
      const e = emperorForecast(mem)!;
      ok("map info: Stilgar.SAV, next demand in 4 days, 218–280 (×10 kg: (224..287)·(150n + 100)/256)", e.kind === "demand" && e.days === 4 && e.amount[0] === 218 && e.amount[1] === 280, JSON.stringify(e));
      const asked: number[] = [];
      for (const mood of [0xff, 0x40, 0x00]) {
        for (const n of [0, 3]) {
          for (let run = 0; run < 12; run++) {
            const g = fresh(join(ROOT, "Stilgar.SAV"));
            g.mem.set8(0xbe, mood);
            g.mem.set8(0xc3, n);
            const fc = emperorForecast(g.mem)!;
            g.mem.set16(2, g.mem.u16(0x118d) * 16 + 3);
            emperorHour(g.ctx);
            const got = g.mem.u16(0xbc);
            if (got < fc.amount[0] || got > fc.amount[1]) asked.push(got);
          }
        }
      }
      ok("map info: the demand loc_020D2 makes is always in the forecast's range (moods 0xFF / 0x40 / 0, demands 1 and 4)", asked.length === 0, asked.join());
      const ends: string[] = [];
      for (const mood of [0xff, 0x40, 0x00]) {
        const g = fresh(join(ROOT, "Stilgar.SAV"));
        g.mem.set8(0xbe, mood);
        const due = g.mem.u16(0x118d);
        g.mem.set16(2, due * 16 + 3);
        emperorHour(g.ctx);
        g.mem.set16(2, (due + 1) * 16 + 3);
        const p = emperorForecast(g.mem)!;
        let d = 1;
        while (!gameEnd(g.mem) && d < 8) {
          emperorHour(g.ctx);
          if (gameEnd(g.mem)) break;
          d++;
          g.mem.set16(2, (due + d) * 16 + 3);
        }
        if (p.kind !== "pending" || p.days !== 1 || d - 1 !== p.daysToEnd) ends.push(`${mood.toString(16)}: ${p.kind} ${p.days} → end in ${p.daysToEnd}, game ${d - 1}`);
      }
      ok("map info: a waiting demand, the days left before loc_02131 ends the game (by the Emperor's mood)", ends.length === 0, ends.join("; "));
    }

    // raids: the hour given is the first hour 4 that gets to loc_01F64's coin, on the sietch ui_comm picks
    {
      const stil = join(ROOT, "Stilgar.SAV");
      const r = raidForecast(fresh(stil).mem)!;
      ok("map info: Stilgar.SAV, a raid can come in 116 hours (7 days and 4 hours) on Carthag-Tabr from Arrakeen-Tsymyn", r && r.hours === 116 && inHours(r.hours) === "in 7 days and 4 hours" && r.sietch?.name === "Carthag-Tabr" && r.fortress?.name === "Arrakeen-Tsymyn" && r.chance === 0.5, JSON.stringify(r && { h: r.hours, s: r.sietch?.name, f: r.fortress?.name }));
      const bad: string[] = [];
      for (const f of savs) {
        for (const skipFlag of [0, 1]) {
          const g = fresh(f);
          g.mem.set8(0x11bc, skipFlag);
          const fc = raidForecast(g.mem);
          if (!fc) continue;
          const now = g.mem.u16(2);
          let first = -1;
          for (let h = 1; h <= fc.hours && first < 0; h++) {
            g.mem.set16(2, (now + h) & 0xffff);
            if ((g.mem.u16(2) & 15) !== 4) continue;
            g.mem.set16(0, 0x8000); // the coin comes up
            const raid = raidHour(g.ctx, g.map, newLog());
            if (raid) first = h;
            if (raid && raid.sietch !== fc.sietch?.ds) bad.push(`${basename(f)}: raided ${raid.sietch.toString(16)}`);
          }
          if (first !== fc.hours) bad.push(`${basename(f)} skip ${skipFlag}: forecast ${fc.hours} h, first raid ${first}`);
        }
      }
      ok("map info: the raid forecast is loc_01F64's first hour past its gates (0x70 hours, even days, DS:0x11BC)", bad.length === 0, bad.join("; "));
    }

    {
      const { mem, map } = fresh(join(ROOT, "Stilgar.SAV"));
      const none = mapInfo(mem, map);
      ok("map info: no quests without the quest rules", none.quests === 0 && none.places.every((p) => !p.quest));
      const all = mapInfo(mem, map, { quests });
      const one = all.places.find((p) => p.quest)!;
      const done = new QuestLog();
      done.addAt(`${one.place.n}:${one.quest!.k}`, mem.u16(2));
      const less = mapInfo(mem, map, { quests: { ...quests, done } });
      ok("map info: quests up at sietches, a done one gone from the map", all.quests > 0 && less.quests === all.quests - 1 && !less.places.find((p) => p.place.ds === one.place.ds)!.quest, `${all.quests} → ${less.quests}`);
      const stage = mem.u8(0x2a);
      mem.set8(0x2a, 0x03);
      ok("map info: no quests before the stillsuits (GameStage under 0x04)", mapInfo(mem, map, { quests }).quests === 0);
      mem.set8(0x2a, stage);
      ok("map info: B shown only after the Water of Life", all.places.every((p) => !p.quest?.start));
      // only the quests you hear of: at the sietches Paul reaches, and where you are; the strip names them
      {
        const pw = mem.u16(0x1176);
        const hereN = place(mem).location;
        const at = (v: number) => {
          mem.set16(0x1176, v);
          return mapInfo(mem, map, { quests });
        };
        const small = at(2);
        const asleep = at(0);
        const wide = at(0x8000);
        mem.set16(0x1176, pw);
        const now = mapInfo(mem, map, { quests });
        const heard = (i: typeof small) => i.places.every((p) => !p.quest || p.inReach || p.place.n === hereN);
        const ql = questLine(small)?.text ?? "";
        const coming = comingLines(now);
        ok(
          `map info: quests only where Paul reaches or where you are (${asleep.quests} asleep, ${small.quests} at 2 steps, ${now.quests} at ${pw}, ${wide.quests} all of Dune); the strip counts them ("❗ 7 quests", no names), raids and troops on their way behind ➜`,
          heard(small) && heard(now) && asleep.places.every((p) => !p.quest || p.place.n === hereN) && asleep.quests <= small.quests && small.quests <= now.quests && now.quests <= wide.quests && now.quests === all.quests &&
            ql.startsWith(small.quests ? `❗ ${small.quests} quest${small.quests > 1 ? "s" : ""}` : "❗ no quest") && small.places.filter((p) => p.quest).every((p) => !ql.includes(p.place.name)) &&
            !stripLines(now).some((l) => l.key === "raid" || l.key.startsWith("moving")) && coming.some((l) => l.key === "raid") === !!now.raid && coming.filter((l) => l.key.startsWith("moving") || l.key.startsWith("hmoving")).length === now.moving.length,
          `${ql} | ${coming.map((l) => l.text).join(" | ")}`,
        );
      }
      mem.set8(0x0a, mem.u8(0x0a) | 2);
      const wol = mapInfo(mem, map, { quests });
      ok("map info: after the Water of Life, B for each quest and Paul reaches all of Dune (no outline)", wol.everywhere && wol.reachOutline === null && wol.places.filter((p) => p.quest).every((p) => p.quest!.start), `${wol.places.filter((p) => p.quest?.start).length}/${wol.quests}`);
      mem.set16(0x1176, 1);
      mem.set8(0x0a, mem.u8(0x0a) & ~2);
      const asleep = mapInfo(mem, map, { quests });
      ok("map info: Paul's powers asleep (DS:0x1176 under 2): no reach, no outline", asleep.reach === null && asleep.reachOutline === null && asleep.places.every((p) => p.inReach === null));
    }
    // the game's box and our card next to it
    {
      ok("the game's box (loc_05F25): 15 right of the place, back 0x82 from x 0xD2, centred, rows 4..0x94", JSON.stringify(gameBox(100, 76, 0)) === JSON.stringify({ x0: 115, y0: 32, x1: 221, y1: 120 }) && gameBox(200, 76, 2).x0 === 85 && gameBox(50, 6, 1).y0 === 4 && gameBox(50, 140, 1).y1 === 0x94 - 1 + 1 && gameBox(50, 140, 2).y0 === 0x94 - 0x1e);
      const view = { x0: 4, y0: 4, x1: 316, y1: 148 };
      const bad: string[] = [];
      const hit = (a: { x0: number; y0: number; x1: number; y1: number }, b: { x0: number; y0: number; x1: number; y1: number }) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
      for (let x = 10; x < 316; x += 11)
        for (let y = 8; y < 146; y += 9)
          for (const kind of [0, 1, 2] as const)
            for (const h of [30, 50, 70]) {
              const at = { x, y };
              const r = placeCard(at, kind, 106, h, { view });
              const inView = r.x0 >= view.x0 && r.y0 >= view.y0 && r.x1 <= view.x1 && r.y1 <= view.y1;
              if (!inView) bad.push(`free ${x},${y}`);
              const shown = gameBox(x, y, kind);
              const placeR = { x0: x - 12, y0: y - 10, x1: x + 12, y1: y + 10 };
              const d = placeCard(at, kind, 106, h, { view, shown, avoid: [shown, placeR] });
              if (!(d.x0 >= view.x0 && d.y0 >= view.y0 && d.x1 <= view.x1 && d.y1 <= view.y1)) bad.push(`docked out ${x},${y},${h}`);
              else if (hit(d, shown) && h <= 50) bad.push(`docked over the box ${x},${y},${kind},${h}`);
            }
      ok("our card: always inside the map view; docked, never over the game's box (cards up to 50 rows)", bad.length === 0, bad.slice(0, 6).join("; "));
    }

    // what you know of the Harkonnens: spies, fights, kept from day to day
    {
      const { mem, map } = fresh(join(ROOT, "Stilgar.SAV"));
      const forts = locations(mem).filter((l) => mem.u8(l.ds + 8) >= 0x28 && mem.u8(l.ds + 8) < 0x30 && harkonnenHeld(mem, l) && chainAtTest(mem, l.ds).some((t) => mem.u8(t + 0x10) & 0x80));
      const f = forts[0];
      mem.set8(f.ds + 0x0a, mem.u8(f.ds + 0x0a) & 0x7f); // found
      const hk = chainAtTest(mem, f.ds).filter((t) => mem.u8(t + 0x10) & 0x80);
      hk.forEach((t) => mem.set8(t + 0x10, mem.u8(t + 0x10) & ~0x10)); // none hidden
      mem.set8(hk[0] + 0x10, mem.u8(hk[0] + 0x10) | 0x10); // but the first
      const card = (m: GameMemory, log?: QuestLog) => mapInfo(m, map, { intel: log }).places.find((p) => p.place.ds === f.ds)!;
      const p0 = card(mem);
      ok(`intel: ${f.name}, nothing known (0): troops seen but not their men, its stock hidden, the hidden troop not listed`, p0.intel === 0 && p0.troops.every((t) => !t.harkonnen || (t.known === 0 && menText(t) === "?")) && !p0.troops.some((t) => t.id === mem.u8(hk[0])) && !cardLines(p0, mapInfo(mem, map)).some((l) => l.some((s) => s.t === "icon" && s.i === 0x72 && p0.equipment.length > 0)));
      // a troop of yours spies there (job 5 since n hours)
      const spy = troopDs(1);
      mem.set16(spy + 4, f.ds);
      mem.set8(spy + 1, mem.u8(f.ds + 9));
      mem.set8(f.ds + 9, 1);
      mem.set8(spy + 3, 5);
      mem.set8(spy + 0x10, mem.u8(spy + 0x10) & ~0xd0);
      mem.set8(spy + 0x17, 0); // untrained: the game's own steps after 20 / 40 hours
      const at = (h: number) => {
        mem.set16(spy + 0x0a, (mem.u16(2) - h) & 0xffff);
        return intelNow(mem, f);
      };
      ok("intel: spying 0 / 1 / 3 / 6 hours (INTEL_HOURS) gives 0 / 1 / 2 / 3", at(0) === 0 && at(INTEL_HOURS[0]) === 1 && at(INTEL_HOURS[1]) === 2 && at(INTEL_HOURS[2]) === 3, [0, 1, 3, 6].map(at).join());
      mem.set8(spy + 0x17, 0x50);
      ok("intel: a skilled spy (army skill 0x50) knows all at once (the game's steps, (0x50 − skill) / 4 hours)", at(1) === 3);
      mem.set8(spy + 0x17, 0);
      at(1);
      const p1 = card(mem);
      ok("intel 1: their men to 50 with a ?", p1.intel === 1 && p1.troops.filter((t) => t.harkonnen).every((t) => t.known === 1 && /^\d+\?$/.test(menText(t))));
      at(3);
      const p2 = card(mem);
      ok("intel 2: their men exactly, the place's stock not yet", p2.intel === 2 && p2.troops.filter((t) => t.harkonnen).every((t) => menText(t) === String(t.men)) && cardLines(p2, mapInfo(mem, map)).every((l) => !l.some((s) => s.t === "icon" && [0x63, 0x68, 0x71, 0x72, 0x73, 0x74, 0x77].includes(s.i))));
      // kept: the log remembers, an older day doesn't know it yet
      const log = new QuestLog();
      at(6);
      noteIntel(mem, log);
      mem.set8(spy + 3, 0); // the spy turns to mining
      ok("intel: what was learnt stays (the log), memory alone forgets", intelNow(mem, f) === 1 && intelOf(mem, f, log) === 3);
      const t2 = mem.u16(2);
      mem.set16(2, (t2 - 1) & 0xffff);
      ok("intel: a save from an hour before it was learnt doesn't know it", intelOf(mem, f, log) === 1);
      mem.set16(2, t2);
      mem.set8(spy + 3, 6);
      ok("intel: your troops attacking there see all (3)", intelNow(mem, f) === 3);
      mem.set8(spy + 3, 0);
      mem.set8(f.ds + 0x0a, mem.u8(f.ds + 0x0a) | 2);
      ok("intel: a battle there (+0x0A bit 1) shows all", intelNow(mem, f) === 3 && gameBoxKind(mem, f) === 1);
    }
    // our card drawn in the game's pixels
    if (["ONMAP.HSQ", "DNCHAR.BIN", "POR.HSQ"].every((x) => existsSync(join(GD, x)))) {
      const { mem, map } = fresh(join(ROOT, "Stilgar.SAV"));
      const onmap = new SheetArt(loadSpriteFile(read(join(GD, "ONMAP.HSQ"))));
      const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
      const art = { onmap, small: fonts.small, tall: fonts.tall, pal: globePalette({ por: loadSpriteFile(read(join(GD, "POR.HSQ"))).palette, onmap: onmap.file.palette }) };
      const info = mapInfo(mem, map);
      const p = info.places.find((x) => x.kind === "sietch" && x.prospected && x.troops.length)!;
      const layer = new Layer(320, 152);
      const view = { x0: 4, y0: 4, x1: 316, y1: 148 };
      const r = drawCard(layer, art, p, info, { x: 160, y: 76 }, { view });
      let outside = 0;
      const used = new Set<number>();
      layer.px.forEach((c, i) => {
        if (c < 0) return;
        used.add(c);
        const x = i % 320,
          y = Math.floor(i / 320);
        if (x < r.x0 || x >= r.x1 || y < r.y0 || y >= r.y1) outside++;
      });
      ok(
        `our card (${p.place.name}): at the game's box's spot (x 175), in its colours: the navy fill, the edges, the type in 0x9A, the name in 0x96, the spice and water icons`,
        r.x0 === 175 && outside === 0 && [0xf0, 0xf8, 0xf5, 0x9a, 0x96, 0x90].every((c) => used.has(c)) && r.x1 - r.x0 === 106,
        `${JSON.stringify(r)} outside ${outside} ${[...used].map((c) => c.toString(16)).join(" ")}`,
      );
      const docked = cardLines(p, info, true);
      ok("our card under the game's box: without the equipment it already shows", cardLines(p, info).length > docked.length || !p.equipment.length);
      const tl = new Layer(320, 152);
      const tr = drawTag(tl, art, p, { x: 100, y: 60 }, { spice: true, troops: true });
      const tagCols = new Set<number>();
      tl.px.forEach((c) => c >= 0 && tagCols.add(c));
      ok("a place's label: the density bar (its SEE SPICE DENSITY shade) and the men (ONMAP 0x82…)", !!tr && tagCols.has(0x50 + Math.min(15, p.density >> 4)) && [...tagCols].some((c) => c === 0x99 || c === 0x0c || c === 0xa1));
      ok("a place's label: with both lenses off only the warnings (quest, attack, raid) are drawn", drawTag(new Layer(320, 152), art, p, { x: 100, y: 60 }, { spice: false, troops: false }) === null || p.quest !== null || p.underAttack || p.raidTarget);
    }
    ok("map info: inHours counts 16-hour days", inHours(1) === "in 1 hour" && inHours(16) === "in 1 day" && inHours(37) === "in 2 days and 5 hours" && inHours(0) === "now" && inHours(26, true) === "in about 1 day and 10 hours" && inHours(1, true) === "in 1 hour");
  } else skip("the map's info layer", "needs the saves, MAP.HSQ, TABLAT.BIN and CONDIT.HSQ");
}

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
assert.equal(failed, 0, `${failed} codec test(s) failed`);
console.log("All codec tests passed.\n");
