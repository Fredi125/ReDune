/**
 * What can be clicked in the pictures: the old station's rooms
 * (engine/stationSpots.ts, stationThings.ts) and the desert meetings
 * (engine/meetingSpots.ts). Every choice has its thing, every way on its
 * place, every thing something to say, at every stage.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dncharFonts } from "../src/codecs/font";
import { DuneSave } from "../src/codecs/save";
import { CAMP_STAGES, childFigures, type Encounter, EVENT_KINDS, type EventKind, marketFigures } from "../src/engine/encounters";
import { eventSpots, type MeetingSpot, meetingSpotAt, squareSpots } from "../src/engine/meetingSpots";
import { GameMemory } from "../src/engine/memory";
import { SLOT, SLOT_DS } from "../src/engine/spareSlot";
import { DEFAULT_STATION, ensureStation, ROOM, ROOM_NAMES, STATION_KIND, stationState, stationVisit } from "../src/engine/station";
import * as L from "../src/engine/stationLayout";
import { leadsOn, spotAt, spotRooms, stationSpots, type StationSpot, wayWords } from "../src/engine/stationSpots";
import { allTroops } from "../src/engine/troops";
import { isVillageKind } from "../src/engine/villages";
import { roomInfo } from "../src/engine/world";
import { notePages } from "../src/game/bubble";
import { slotNow } from "../src/game/hdStation";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const few = (bad: string[], fine = "") => (bad.length ? `${bad.length}: ${bad.slice(0, 8).join(" | ")}` : fine);

const charBin = join(ROOT, "gamedata", "DNCHAR.BIN");
const font = existsSync(charBin) ? dncharFonts(new Uint8Array(readFileSync(charBin))).tall : null;
const save = ["Stilgar.SAV", "SampleSave.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).find(existsSync);

console.log("Things to click in the old station's pictures:");
if (!save) console.warn("  ⊘ skip: no sample save");
else {
  const R = DEFAULT_STATION;
  const bytes = new Uint8Array(readFileSync(save));
  const station = () => {
    const mem = new GameMemory(new DuneSave(bytes).data);
    ensureStation(mem, R);
    mem.set16(4, (STATION_KIND << 8) | ROOM.gate);
    mem.set16(6, (SLOT << 8) | 0x80);
    mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) & 0x7f);
    return mem;
  };
  const EVERY = Array.from({ length: L.STATION_ROOMS - 1 }, (_, i) => i + 2);
  /** what's done, one thing after the other, as you'd do it */
  const steps: [string, (m: GameMemory) => void][] = [
    ["as found", () => {}],
    ["power", (m) => L.raise(m, L.F_POWER)],
    ["seeker", (m) => (L.raise(m, L.F_SEEKER), L.raise(m, L.F_SHUTTER))],
    ["vault", (m) => L.raise(m, L.F_DIAL)],
    ["main", (m) => (L.raise2(m, L.F2_MAIN), L.raise2(m, L.F2_STAIRS))],
    ["teeth", (m) => L.setPick(m, L.TEETH, 2)],
    ["pipe and press", (m) => (L.raise2(m, L.F2_PIPE), L.raise2(m, L.F2_PRESS))],
    ["west line", (m) => L.raiseWest(m, L.W_LINE)],
    ["tags", (m) => L.raiseWest(m, L.W_KEY)],
    ["Wen", (m) => (L.raiseWest(m, L.W_REST), L.raiseWest(m, L.W_CALL))],
    ["lamp", (m) => (L.raiseWest(m, L.W_LAMP), L.raiseWest(m, L.W_DUG), L.raiseWest(m, L.W_CRAWLER))],
    ["growing", (m) => m.set8(L.at(L.COUNTS), 1)],
    ["finds", (m) => { for (let n = 0; n < 30; n++) L.setFound(m, n); }],
    ["rooms in use", (m) => m.set8(L.at(L.USED), 0xff)],
    ["bloom", (m) => (m.set8(L.at(L.COUNTS), R.waterings), L.raise(m, L.F_BLOOM))],
    ["robot", (m) => m.set8(L.at(L.ROBOT), 7)],
    ["machine used", (m) => L.setPick(m, L.MACHINE, 1)],
    ["machine broken", (m) => L.setPick(m, L.MACHINE, 3)],
  ];
  /** each room at each stage */
  const walk = (f: (mem: GameMemory, room: number, step: string) => void) => {
    const mem = station();
    for (const [step, go] of steps) {
      go(mem);
      for (const room of EVERY) {
        mem.set8(4, room);
        f(mem, room, step);
      }
    }
  };

  const none = EVERY.filter((r) => !spotRooms().includes(r));
  ok("every room of the station has things to click", none.length === 0 && spotRooms().length === L.STATION_ROOMS, few(none.map((r) => ROOM_NAMES[r]), `${spotRooms().length} rooms`));

  {
    const bad: string[] = [];
    const things = new Set<string>();
    const looks = new Set<string>();
    let longest = 0;
    let n = 0;
    walk((mem, room, step) => {
      const v = stationVisit(mem, R);
      const at = `${step}, ${ROOM_NAMES[room]}`;
      const all = stationSpots(mem, v?.choices);
      const ids = new Set<string>();
      if (all.length < 2) bad.push(`${at}: only ${all.length}`);
      for (const s of all) {
        n++;
        things.add(`${room}/${s.id}`);
        if (s.look) looks.add(s.look);
        // (a stair and the hatch over it are the same way)
        if (ids.has(s.id) && !s.way) bad.push(`${at}: ${s.id} twice`);
        ids.add(s.id);
        if (!s.name || /undefined|\[object/.test(s.name + s.look)) bad.push(`${at}: ${s.id} is called “${s.name}”`);
        if (!s.areas.length || !s.areas.every(([x0, x1, y0, y1]) => x0 >= 0 && x1 <= 320 && y0 >= 0 && y1 < 152 && x1 - x0 > 5 && y1 - y0 > 5)) bad.push(`${at}: ${s.id}'s area`);
        if (!s.look && !s.act && !leadsOn(mem, s)) bad.push(`${at}: ${s.id} has nothing to say`);
        if (font && s.look) {
          const pages = notePages(font, s.look).length;
          longest = Math.max(longest, pages);
          if (pages > 3) bad.push(`${at}: ${s.id} takes ${pages} pages`);
        }
      }
    });
    ok("each says something at every stage, in a few pages of the bubble, and lies in the picture", !bad.length && things.size > 230, few(bad, `${things.size} things, ${looks.size} looks, ${n} checked, ${longest} pages at most`));
  }
  {
    // each thing can be reached: some point of it is its own
    const bad: string[] = [];
    walk((mem, room, step) => {
      const all = stationSpots(mem);
      const hit = new Set<StationSpot>();
      for (let y = 0; y < 152; y++) for (let x = 0; x < 320; x++) { const s = spotAt(all, x, y, 0); if (s) hit.add(s); }
      for (const s of all) if (!hit.has(s)) bad.push(`${step}, ${ROOM_NAMES[room]}: ${s.id} is all under others`);
    });
    ok("none is hidden under the others", !bad.length, few([...new Set(bad)]));
  }
  {
    const bad = new Set<string>();
    let choices = 0;
    // the hunter-seeker's three have nothing in the picture: you act, or it does
    const own = new Set(["still", "catch", "run"]);
    walk((mem, room) => {
      const v = stationVisit(mem, R);
      const all = stationSpots(mem, v?.choices);
      for (const c of v?.choices ?? []) {
        choices++;
        if (!own.has(c.id) && !all.some((s) => s.act === c.id || s.menu?.includes(c.id))) bad.add(`${ROOM_NAMES[room]}: ${c.action} (${c.id})`);
      }
    });
    ok("every choice of every room has its thing in the picture", !bad.size && choices > 500, few([...bad], `${choices} choices`));
  }
  {
    const bad = new Set<string>();
    const behind = new Set<string>();
    let ways = 0;
    walk((mem, room) => {
      const w = roomInfo(mem)!.ways;
      const all = stationSpots(mem);
      for (const s of all) if (s.way) { ways++; if (w[s.way].kind === "none") bad.add(`${ROOM_NAMES[room]}: ${s.name} goes nowhere`); }
      for (const d of ["up", "right", "down", "left"] as const) if (w[d].kind !== "none" && !all.some((s) => s.way === d)) (d === "down" ? behind : bad).add(`${ROOM_NAMES[room]}: ${d}`);
    });
    ok("every way on is in the picture, but for the ones behind you", !bad.size, few([...bad], `${ways} ways; behind you: ${behind.size} rooms`));
  }
  {
    // what a click does at once costs nothing but the thing itself
    const free = /^(look-|find-)|^(log|worklist|crates|plate|lift|knock|stone|stairs|shutter|tags|fuses|herbs|groove|prints|glass|marks|arrakeen|turn|hollow|places)$/;
    const bad = new Set<string>();
    walk((mem) => { for (const s of stationSpots(mem)) if (s.act && !free.test(s.act)) bad.add(s.act); });
    ok("a click never spends anything by itself: what costs something is in the menu", !bad.size, few([...bad]));
  }
  {
    const mem = station();
    mem.set8(4, ROOM.quarters);
    const plain = stationSpots(mem).find((s) => s.way === "right")!;
    L.setFound(mem, 11);
    const unseen = stationSpots(mem).find((s) => s.way === "right")!;
    const words = wayWords(mem, plain);
    L.setWalked(mem, ROOM.corridor);
    const known = stationSpots(mem).find((s) => s.way === "right")!;
    ok("with the plan in your hands a way says where it leads, once you've been there", !plain.name.includes(":") && unseen.name === plain.name && known.name === `${plain.name}: ${ROOM_NAMES[ROOM.corridor]}` && /haven't been/.test(words) && /way to the west corridor/.test(wayWords(mem, plain)), known.name);
    mem.set8(4, ROOM.lock);
    const out = stationSpots(mem).find((s) => s.way === "left")!;
    ok("…and the outer door says it's the desert", /desert/.test(out.name) && /desert/.test(wayWords(mem, out)));
  }
  {
    const mem = station();
    mem.set8(4, ROOM.kitchen);
    const tag = () => spotAt(stationSpots(mem), 295, 62)!;
    const before = tag();
    L.setFound(mem, 0);
    const after = tag();
    ok("a tag on its hook is taken with a click; after that the hook is bare", before.act === "find-casque" && !after.act && /Bare/.test(after.look));
    mem.set8(4, ROOM.wormHall);
    ok("the first rooms' things are as they were", spotAt(stationSpots(mem), 156, 80)?.id === "mouth");
  }
  {
    // the areas are the Remaster pack's: with it, every room at every stage shows its own picture
    const dir = join(ROOT, "packs", "remaster", "HD", "STATION");
    if (!existsSync(dir)) console.warn("  ⊘ skip: no Remaster pack");
    else {
      const files = readdirSync(dir).map((f) => ({ path: `HD/STATION/${f}` }));
      const bad = new Set<string>();
      walk((mem, room, step) => { if (!slotNow(files, mem)?.own) bad.add(`${step}: ${ROOM_NAMES[room]}`); });
      ok("with the Remaster pack they work in every room, whatever was done", !bad.size, few([...bad], `${EVERY.length} rooms, ${steps.length} stages`));
    }
  }
  {
    // people of yours in the rooms in use
    const mem = station();
    for (const [, go] of steps.slice(0, 14)) go(mem);
    const rooms = [ROOM.mess, ROOM.kitchen, ROOM.records, ROOM.crawler, ROOM.drying, ROOM.infirmary];
    const folk = () => rooms.map((r) => (mem.set8(4, r), stationSpots(mem).filter((x) => x.id.startsWith("folk")).length));
    const alone = folk();
    const nobody = !stationState(mem)!.people;
    // a troop of yours moves in (its record: housed there, spice miners)
    const t = allTroops(mem).find((x) => x.population > 20 && !(mem.u8(x.ds + 3) & 0xf0))!;
    mem.set8(SLOT_DS + 9, t.id);
    mem.set8(t.ds + 1, 0);
    mem.set16(t.ds + 4, SLOT_DS);
    const there = folk();
    ok("your people can be spoken to in the rooms in use, while there are any", nobody && alone.every((x) => x === 0) && stationState(mem)!.people && there.every((x) => x > 0), `nobody there ${alone}; troop ${t.id} there ${there}`);
  }
}

console.log("Things to click in the meetings' pictures:");
{
  /** everything there is to click: a name for it, its things */
  const all: [string, MeetingSpot[]][] = [];
  const spy = (n: number, probed?: "paul") => ({ kind: "deserters", stage: "met", amount: 9 + n, place: null, figures: [], deserters: { from: "Arsunt", harkonnen: 7, troop: 3, named: true, spy: true, probed, train: 5, raid: 30 } }) as unknown as Encounter;
  const e = (kind: EventKind, more: object = {}) => ({ kind, stage: "met", amount: 5, place: null, figures: [], ...more }) as unknown as Encounter;
  for (const k of EVENT_KINDS) {
    if (isVillageKind(k)) continue;
    if (k === "botanists") for (let n = 1; n <= CAMP_STAGES; n++) all.push([`${k} ${n}`, eventSpots(k, null, n)]);
    else all.push([k, eventSpots(k, e(k))], [`${k}, later`, eventSpots(k, e(k, { stage: "asked" }))]);
  }
  all.push(["the council", eventSpots("reverendMothers", e("reverendMothers", { council: {} }))], ["an old blow", eventSpots("spiceBlow", e("spiceBlow", { renew: { levels: 2 } }))], ["the patrol", eventSpots("scouts", e("scouts", { patrol: { men: 14 } }))]);
  all.push(["a spy", eventSpots("deserters", spy(0))], ["a spy found out", eventSpots("deserters", spy(0, "paul"))]);
  const market = e("market", { figures: marketFigures() });
  const child = e("sickChild", { figures: childFigures() });
  for (let v = 1; v <= 6; v++) all.push([`market ${v}`, squareSpots(v, "market", v % 2 ? market : null)], [`homes ${v}`, squareSpots(v, "homes", v % 2 ? child : null)]);

  const bad: string[] = [];
  let n = 0;
  let longest = 0;
  for (const [at, spots] of all) {
    if (spots.length < 4) bad.push(`${at}: only ${spots.length}`);
    if (new Set(spots.map((s) => s.id)).size !== spots.length) bad.push(`${at}: a name twice`);
    for (const s of spots) {
      n++;
      if (!s.name || (!s.look && !s.act) || /undefined|\[object|\{/.test(s.name + s.look)) bad.push(`${at}: ${s.id} says “${s.look}”`);
      if (s.figure === undefined && !s.areas.length) bad.push(`${at}: ${s.id} is nowhere`);
      if (!s.areas.every(([x0, x1, y0, y1]) => x0 >= 0 && x1 <= 320 && y0 >= 0 && y1 < 152 && x1 - x0 > 5 && y1 - y0 > 5)) bad.push(`${at}: ${s.id}'s area`);
      if (font && s.look) longest = Math.max(longest, notePages(font, s.look, 4).length);
    }
    const hit = new Set<MeetingSpot>();
    for (let y = 0; y < 152; y++) for (let x = 0; x < 320; x++) { const s = meetingSpotAt(spots, x, y, undefined, 0); if (s) hit.add(s); }
    for (const s of spots) if (s.figure === undefined && !hit.has(s)) bad.push(`${at}: ${s.id} is all under others`);
  }
  ok("each picture has its things, each says something, none is under the others", !bad.length && all.length > 40 && longest <= 3, few(bad, `${n} things in ${all.length} pictures, ${longest} pages at most`));

  const acts = all.flatMap(([at, spots]) => spots.filter((s) => s.act).map((s) => `${at.replace(", later", "")}:${s.act}`));
  ok("a click takes only what's lying there for the taking", [...new Set(acts)].sort().join() === "cistern:take,spiceCache:take,wreck:take", [...new Set(acts)].join());

  const honest = eventSpots("deserters", e("deserters", { deserters: { harkonnen: 7, spy: false } })).map((s) => s.look);
  const signs = [0, 1, 2].map((k) => eventSpots("deserters", spy(k)).filter((s) => !honest.includes(s.look)));
  ok("a spy among the deserters gives himself away to whoever looks closely: one of the three, never an honest one", signs.every((s) => s.length === 1) && new Set(signs.map((s) => s[0].id)).size === 3 && honest.every((l) => !/boots are new|used a knife/.test(l)));

  const people = squareSpots(1, "market", market);
  const figureAt = (x: number, y: number) => (x > 160 && x < 190 && y > 60 ? 0 : -1);
  ok("on a village's square the people come first, wherever they stand; without a meeting there's only the square", meetingSpotAt(people, 175, 100, figureAt)?.id === "merchant" && meetingSpotAt(people, 196, 100, figureAt)?.id === "merchant" && meetingSpotAt(people, 200, 100, figureAt)?.id === "crawler" && squareSpots(1, "market", null).every((s) => s.figure === undefined) && squareSpots(4, "homes", child).filter((s) => s.figure !== undefined).length === 2);
}

console.log(`\n${failed ? "✗" : "All"} spot tests ${failed ? `failed: ${failed}` : `passed (${passed}).`}`);
if (failed) process.exit(1);
