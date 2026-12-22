/**
 * The people who stay at the old station for good (engine/stationCrews.ts):
 * who moves in after which job, out of which troop, what they're worth, what's
 * offered when nobody stayed, where it's saved, and where they're seen.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DuneSave } from "../src/codecs/save";
import { DEFAULT_EVENTS, eventRulesJson, parseEventRules } from "../src/engine/encounters";
import { GameMemory } from "../src/engine/memory";
import { SLOT, SLOT_DS } from "../src/engine/spareSlot";
import { roomsWork, U_HERBS } from "../src/engine/stationUse";
import { byRobotNow, hands, workers } from "../src/engine/stationHelp";
import { CREW_FIGURES, CREW_ROOMS, crewPicturePath, crewPrompt, parseCrewPath } from "../src/game/hdCrew";
import { menHere } from "../src/game/boardRender";
import { isHdFile } from "../src/game/profiles";
import { DEFAULT_STATION, ensureStation, ROOM, STATION_DS, STATION_KIND, STATION_VERSION, startStationOver, stationDo, stationVisit, type StationChoiceId } from "../src/engine/station";
import { stationBoard } from "../src/engine/stationBoard";
import { type CrewId, CREWS, crewsThere, daysWith, living, WORKERS, workersIn } from "../src/engine/stationCrews";
import * as L from "../src/engine/stationLayout";
import { stationSpots } from "../src/engine/stationSpots";
import { characters } from "../src/engine/world";
import { crewLook, lookKey, pictureFor, slotOf, stationLook, STATION_SLOTS, stationPicturePath, type StationFile } from "../src/game/hdStation";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const read = (f: string) => new Uint8Array(readFileSync(f));

console.log("Who lives at the old station:");
const R = DEFAULT_STATION;
const deeds = DEFAULT_EVENTS.charisma;
const save = join(ROOT, "Stilgar.SAV");
if (!existsSync(save)) console.warn("  ⊘ skip: Stilgar.SAV missing");
else {
  const bytes = read(save);
  /** a new station, Paul in one of its rooms */
  const inside = (room: number = ROOM.gate) => {
    const mem = new GameMemory(new DuneSave(bytes).data);
    ensureStation(mem, R, { rand: () => 1 });
    mem.set8(0x2a, R.from);
    mem.set8(SLOT_DS + 0x0a, 0);
    mem.set16(4, (STATION_KIND << 8) | room);
    mem.set16(6, (SLOT << 8) | 0x80);
    mem.set8(0x0b, room);
    mem.set8(0x0d, 1);
    // (nobody with Paul)
    for (const c of characters(mem)) mem.set8(c.ds + 0x0f, c.flags & ~0x40);
    L.setWalked(mem, room);
    return mem;
  };
  /** troop n (1…) in the station: men, its training, what it carries */
  const troop = (mem: GameMemory, n: number, men: number, army = 0, ecology = 0, equipment = 0) => {
    const t = 0x8aa + 27 * (n - 1);
    mem.set8(t, n);
    mem.set8(t + 1, 0);
    mem.set8(t + 3, 0);
    mem.set16(t + 4, SLOT_DS);
    mem.set8(t + 0x10, mem.u8(t + 0x10) & 0x7f);
    mem.set8(t + 0x15, 60);
    mem.set8(t + 0x16, 0);
    mem.set8(t + 0x17, army);
    mem.set8(t + 0x18, ecology);
    mem.set8(t + 0x19, equipment);
    mem.set8(t + 0x1a, men);
    mem.set8(SLOT_DS + 9, 0);
    let last = 0;
    for (const x of [...here.get(mem) ?? [], t]) {
      if (last) mem.set8(last + 1, mem.u8(x));
      else mem.set8(SLOT_DS + 9, mem.u8(x));
      last = x;
    }
    here.set(mem, [...(here.get(mem) ?? []), t]);
    return t;
  };
  const here = new WeakMap<GameMemory, number[]>();
  const act = (mem: GameMemory, id: StationChoiceId, v = 0, rules = R) => stationDo(mem, rules, id, deeds, { rand: () => v });
  const choices = (mem: GameMemory, rules = R) => stationVisit(mem, rules, deeds)!.choices;
  const choice = (mem: GameMemory, id: StationChoiceId, rules = R) => choices(mem, rules).find((c) => c.id === id);
  const men = (mem: GameMemory, t: number) => mem.u8(t + 0x1a);
  const total = CREWS.reduce((n, c) => n + R.crews[c.id], 0);
  /** each crew's job, about to be done, with a troop that can: the room, and what makes the job possible */
  const before: Record<CrewId, (m: GameMemory) => void> = {
    sweepers: () => {},
    mechanics: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL)),
    smiths: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL), L.raise2(m, L.F2_MAIN)),
    pumpmen: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL), L.raise2(m, L.F2_MAIN)),
    watchers: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL)),
    gardeners: (m) => (L.raise(m, L.F_POWER | L.F_SHUTTER), L.raiseWest(m, L.W_HALL | L.W_MASTS)),
    guards: (m) => (L.raiseWest(m, L.W_HALL), m.set8(4, ROOM.crossing)),
    sentries: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL), L.raise2(m, L.F2_MAIN)),
    cooks: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL | L.W_LINE)),
    healers: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL | L.W_LINE), m.set8(L.at(L.USED), U_HERBS)),
    masters: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL | L.W_LINE | L.W_CRAWLER)),
    teachers: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL | L.W_LINE)),
    readers: (m) => (L.raise(m, L.F_POWER), L.raiseWest(m, L.W_HALL | L.W_LINE)),
  };

  {
    // the rules
    const r = parseEventRules('{"station": {"crews": {"cooks": 5, "sooner": 0}}}');
    ok("rules: how many of each, and what they're worth, from a file; the rest as they were", !r.problems.length && r.rules.station.crews.cooks === 5 && r.rules.station.crews.sooner === 0 && r.rules.station.crews.guards === R.crews.guards);
    ok("rules: written and read back the same", JSON.stringify(parseEventRules(eventRulesJson(r.rules)).rules.station.crews) === JSON.stringify(r.rules.station.crews));
    ok("rules: wrong ones are reported", parseEventRules('{"station": {"crews": {"cooks": -1, "bakers": 2}}}').problems.length === 2);
  }

  {
    const bad: string[] = [];
    const lines: string[] = [];
    for (const c of CREWS) {
      const mem = inside(c.room);
      before[c.id](mem);
      const [t, small] = [troop(mem, 1, 120, 95, 95, 0xff), troop(mem, 2, 40, 0, 0)];
      mem.set16(0xa0, 900);
      mem.set8(SLOT_DS + 0x1a, 9);
      if (c.id === "readers") {
        act(mem, "sort");
        for (let d = 0; d < R.rooms.sort + 1; d++) {
          mem.set16(2, mem.u16(2) + 16);
          roomsWork(mem, R);
        }
      }
      const job = choice(mem, c.job as StationChoiceId);
      const n = R.crews[c.id];
      if (!job || job.blocked) {
        bad.push(`${c.id}: ${job ? job.blocked : `no ${c.job} among ${choices(mem).map((x) => x.id)}`}`);
        continue;
      }
      if (!job.info?.includes(`${n} men stay for good, to ${c.keep}`)) bad.push(`${c.id}: its choice says “${job.info}”`);
      const look0 = lookKey({ ...stationLook(mem), room: 0 });
      const said = act(mem, c.job as StationChoiceId, 0);
      lines.push(said);
      if (!c.done(mem)) bad.push(`${c.id}: not done: ${said}`);
      if (men(mem, t) !== 120 - n || men(mem, small) !== 40) bad.push(`${c.id}: ${men(mem, t)} and ${men(mem, small)} men left`);
      if (!said.includes(`(${n} men of troop 1 live here for good now: 120 → ${120 - n}`)) bad.push(`${c.id}: says ${said}`);
      if (crewsThere(mem) !== c.bit || living(mem, R) !== n || workers(mem, R) !== 160) bad.push(`${c.id}: ${crewsThere(mem)}, ${living(mem, R)}, ${workers(mem, R)}`);
      // (the tower is taken from the crossing before it)
      mem.set8(4, c.room);
      if (choice(mem, "stay")?.action.includes(c.names.toUpperCase())) bad.push(`${c.id}: asked for again`);
      if (!stationVisit(mem, R, deeds)!.text.includes(c.page(mem))) bad.push(`${c.id}: the page doesn't mention them`);
      if (lookKey({ ...stationLook(mem), room: 0 }) === look0) bad.push(`${c.id}: the pictures aren't made again`);
      if (!stationSpots(mem, choices(mem)).some((s) => s.id.startsWith("crew-"))) bad.push(`${c.id}: nobody to click`);
      if (/undefined|NaN|\bnull\b/.test(said + job.info)) bad.push(`${c.id}: ${said}`);
    }
    ok("thirteen jobs leave somebody behind: out of the troop that did it, said before and after, seen in the room and on its page", CREWS.length === 13 && !bad.length, bad.join(" | "));
    ok("each of them stays in words of its own", new Set(lines.map((l) => l.slice(-160))).size === 13);
  }
  {
    // too few to leave anybody, the robot, or done before there were crews
    const mem = inside(ROOM.gate);
    const t = troop(mem, 1, 30);
    const said = act(mem, "digHall", 0, { ...R, crews: { ...R.crews, sweepers: 30 } });
    ok("a job is never held up by it: a troop too small to leave anybody does it all the same", L.hasWest(mem, L.W_HALL) && men(mem, t) === 30 && !crewsThere(mem) && !/for good/.test(said));
    const later = choice(mem, "stay")!;
    ok("…and the room offers it from then on", !!later && !later.blocked && later.action === "LEAVE 4 SWEEPERS" && /4 men/.test(later.info ?? "") && /to keep the sand out/.test(later.info ?? ""), JSON.stringify(later));
    ok("the thing they'd look after stands for it in the picture", stationSpots(mem, choices(mem)).some((s) => s.menu?.includes("stay")));
    mem.set8(t + 0x1a, 4);
    ok("not out of a troop that would be gone: it says so", /4 men: too few/.test(choice(mem, "stay")!.blocked ?? "") && /too few/.test(act(mem, "stay")) && men(mem, t) === 4 && !crewsThere(mem), choice(mem, "stay")!.blocked ?? "");
    mem.set8(t + 3, 0x40);
    ok("…nor with no troop there", /no troop of yours is here/.test(choice(mem, "stay")!.blocked ?? ""));
    mem.set8(t + 3, 0);
    mem.set8(t + 0x1a, 80);
    act(mem, "stay");
    ok("done: they've moved in, and it's gone from the menu", men(mem, t) === 76 && crewsThere(mem) === 1 && !choice(mem, "stay"));
    const none = { ...R, crews: { ...R.crews, ...Object.fromEntries(CREWS.map((c) => [c.id, 0])) } };
    const m2 = inside(ROOM.gate);
    const t2 = troop(m2, 1, 60);
    act(m2, "digHall", 0, none);
    ok("with none of them in the rules nobody stays, and nobody's asked to", men(m2, t2) === 60 && !choice(m2, "stay", none));
  }
  {
    // hands: they count, and in the end it runs by itself
    const mem = inside(ROOM.cistern);
    L.raise(mem, L.F_POWER);
    L.raiseWest(mem, L.W_HALL);
    L.raise2(mem, L.F2_MAIN | L.F2_PIPE | L.F2_PRESS);
    mem.set8(SLOT_DS + 0x1a, 9);
    mem.set8(SLOT_DS + 0x14, 0);
    mem.set16(L.at(L.CREWS_AT), 8 | 2 | 4);
    const live = living(mem, R);
    ok("no troop there, and too few of them: the menu says how many live there", live === 15 && /it takes 30 men: 15 live here, and no troop of yours is with them/.test(choice(mem, "flood")!.blocked ?? ""), choice(mem, "flood")!.blocked ?? "");
    const t = troop(mem, 1, 15);
    ok("fifteen more do", !choice(mem, "flood")!.blocked);
    mem.set8(t + 3, 0x40);
    mem.set16(L.at(L.CREWS_AT), 0x1fff);
    ok("with everybody moved in the station works without a troop", living(mem, R) === total && total >= R.crew && !choice(mem, "flood")!.blocked && !hands(mem, R), `${total} live there`);
    ok("the crews aren't the robot's work", !byRobotNow(mem, R));
  }
  {
    // a day sooner
    const mem = inside(ROOM.cistern);
    const days = (id: CrewId, n: number) => daysWith(mem, R, id, n);
    const alone = days("pumpmen", R.pump);
    mem.set16(L.at(L.CREWS_AT), 8);
    ok("what they look after is ready a day sooner, but never at once", alone === R.pump && days("pumpmen", R.pump) === R.pump - 1 && days("pumpmen", 1) === 1 && days("smiths", 2) === 2);
  }
  {
    // where it's written, and started over
    const mem = inside(ROOM.gate);
    mem.set16(L.at(L.CREWS_AT), 0x1fff);
    ok("a word of the station's spare bytes, DS:0xBC2D", mem.u16(0xbc2d) === 0x1fff && L.at(L.CREWS_AT) === 0xbc2d && mem.u8(STATION_DS + 2) === STATION_VERSION);
    const b = stationBoard(mem, R)!;
    ok("the board: how many live there, and in which rooms, also those with nothing to switch on", b.living === total && b.parts.flatMap((p) => p.rooms).filter((r) => r.crew).length >= 1 && menHere(b) === `${total} live here`, menHere(b));
    for (let r = 1; r <= L.STATION_ROOMS; r++) L.setWalked(mem, r);
    const all = stationBoard(mem, R)!.parts.flatMap((p) => p.rooms).filter((r) => r.crew);
    ok("…every room of theirs, once you've been there", all.map((r) => r.room).sort((x, y) => x - y).join() === [...new Set(CREWS.map((c) => c.room))].sort((x, y) => x - y).join() && all.some((r) => r.crew === "6 mechanics and 4 smiths"), all.map((r) => r.crew).join(", "));
    startStationOver(mem, { rand: () => 1 });
    ok("started over, nobody lives there", crewsThere(mem) === 0);
  }

  {
    // the pictures
    const pics = [...new Set(WORKERS.map((w) => w.pic))];
    ok("a figure, a prompt and a place in the profile for each", pics.length === CREW_FIGURES.length && CREW_FIGURES.every((f) => pics.includes(f.pic) && parseCrewPath(crewPicturePath(f.pic)) === f.pic && isHdFile(crewPicturePath(f.pic, "webp")) && crewPrompt(f.pic).length > 900 && /No text, letters or signs/.test(crewPrompt(f.pic))) && CREW_ROOMS.length === 12);
    ok("only theirs: other names aren't taken", parseCrewPath("HD/CREW/PAUL.PNG") === null && parseCrewPath("HD/CHAR/SMITH.PNG") === null);
    const pack = join(ROOT, "packs/remaster");
    if (existsSync(join(pack, "HD/CREW"))) {
      const listed = new Set((JSON.parse(readFileSync(join(pack, "REDUNE-PROFILE.JSON"), "utf8")) as { files: { path: string }[] }).files.map((f) => f.path));
      const there = readdirSync(join(pack, "HD/CREW")).map((f) => `HD/CREW/${f}`);
      ok("the Remaster pack has all of them, and lists them", there.length === pics.length && new Set(there.map(parseCrewPath)).size === pics.length && there.every((f) => listed.has(f) && isHdFile(f)));
    }
    const blob = new Blob([]);
    const files: StationFile[] = [...STATION_SLOTS.filter((s) => !s.views && !s.later).map((s) => ({ path: stationPicturePath(s.slot), blob })), { path: "HD/CHAR/0X0E.PNG", blob }];
    const bad: string[] = [];
    for (const room of CREW_ROOMS) {
      const look = crewLook(room.room);
      for (const l of [look, { ...look, power: false, main: false, west: false }, { ...look, used: 0, people: true }]) {
        const slot = slotOf(files, { room: room.room }, l)!.slot;
        const empty = pictureFor(files, slot, { ...l, crews: 0 });
        const p = pictureFor(files, slot, l);
        const n = (x: typeof p) => (x?.how?.people ?? []).filter((q) => q.pic).length;
        if (!p || n(empty) || n(p) !== room.pics.filter((x) => x !== "CAMP").length) bad.push(`${room.room} ${slot}: ${n(p)} of ${room.pics.length}`);
        const own = [...files, ...room.pics.map((x) => ({ path: crewPicturePath(x), blob }))];
        const q = pictureFor(own, slot, l);
        if (n(q) !== workersIn(room.room, look.crews!).length) bad.push(`${room.room} ${slot}: ${n(q)} with their own pictures`);
        const near = q!.how!.people!.some((x, _i, a) => !x.pic && a.some((y) => y.pic && Math.abs(x.x - y.x) < 30));
        if (near) bad.push(`${room.room}: somebody of a troop stands on them`);
      }
    }
    ok("they're drawn into every look of their rooms, a Fremen where one isn't painted (a thing of theirs only when it is); a troop's people make room", !bad.length, bad.join(" | "));
    // (the strip lies over the bottom right corner: higher where a room has more to say)
    const STRIP_X = 203;
    const out = WORKERS.filter((w) => {
      const half = (w.h * w.wide) / 2;
      const strip = w.x + half > STRIP_X + 2 && w.feet > (CREWS.find((c) => c.id === w.crew)!.room === ROOM.hangar ? 105 : 124);
      return w.x - half < 0 || w.x + half > 320 || w.feet > 142 || w.feet - w.h < 0 || strip;
    });
    ok("nobody stands out of the picture, or behind the status strip", !out.length, out.map((w) => w.pic).join());
    const same = WORKERS.flatMap((w, i) => WORKERS.slice(i + 1).filter((o) => CREWS.find((c) => c.id === o.crew)!.room === CREWS.find((c) => c.id === w.crew)!.room && Math.abs(o.x - w.x) < 40).map((o) => `${w.pic}/${o.pic}`));
    ok("…or in front of each other", !same.length, same.join());
  }
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
