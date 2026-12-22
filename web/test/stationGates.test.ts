/**
 * What shuts the old station off, and who opens it (engine/stationGates.ts):
 * sand, power, fighters, people who know plants. Walked through on a sample
 * save in the order a player would, with the troops the save has: what's shut
 * and why, the odds and what a failure costs, a troop sent for, what comes
 * next, and a station from before the gates.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { loadCondit } from "../src/codecs/condit";
import { dncharFonts, gameCodes, textWidth } from "../src/codecs/font";
import { decodeMap } from "../src/codecs/map";
import type { Dir } from "../src/codecs/roomGraph";
import { DuneSave } from "../src/codecs/save";
import { DEFAULT_EVENTS, eventRulesJson, parseEventRules } from "../src/engine/encounters";
import { tryWalk } from "../src/engine/events";
import { bindWorld, passHours } from "../src/engine/hourly";
import { GameMemory } from "../src/engine/memory";
import { SLOT, SLOT_DS } from "../src/engine/spareSlot";
import { CHANI, GURNEY, STILGAR } from "../src/engine/deeds";
import { choiceLine, DEFAULT_STATION, ensureStation, hasStation, ROOM, STATION_DS, STATION_KIND, STATION_VERSION, startStationOver, stationDo, stationState, stationVisit, type StationChoiceId } from "../src/engine/station";
import { stationBoard } from "../src/engine/stationBoard";
import { CREWS } from "../src/engine/stationCrews";
import { bumped, gateTry, isGateChoice, shutText, shutWays, trails, troopFor, TRIES, type TryId } from "../src/engine/stationGates";
import { crew } from "../src/engine/stationHelp";
import * as L from "../src/engine/stationLayout";
import { spotAt, stationSpots } from "../src/engine/stationSpots";
import { makeCtx } from "../src/engine/talk";
import { WorldMap } from "../src/engine/travel";
import { characters } from "../src/engine/world";
import { BOARD_W, SIGN_W } from "../src/game/boardRender";
import { lookFor, NEW_LOOK, slotOf, stationLook, STATION_SLOTS, stationPicturePath, type StationFile } from "../src/game/hdStation";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const GD = join(ROOT, "gamedata");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const read = (f: string) => new Uint8Array(readFileSync(f));

console.log("The old station's gates:");
const R = DEFAULT_STATION;
const G = R.gates;
const deeds = DEFAULT_EVENTS.charisma;
/** how many stay for good once it's done */
const stays = (job: string) => R.crews[CREWS.find((c) => c.job === job)?.id ?? "sooner"] * (CREWS.some((c) => c.job === job) ? 1 : 0);
const save = join(ROOT, "Stilgar.SAV");
if (!existsSync(save) || !["MAP.HSQ", "TABLAT.BIN", "CONDIT.HSQ"].every((f) => existsSync(join(GD, f)))) console.warn("  ⊘ skip: Stilgar.SAV, MAP.HSQ, TABLAT.BIN or CONDIT.HSQ missing");
else {
  const bytes = read(save);
  const condit = loadCondit(read(join(GD, "CONDIT.HSQ")));
  const newMap = () => new WorldMap(decodeMap(read(join(GD, "MAP.HSQ"))), read(join(GD, "TABLAT.BIN")));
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
  const at = (mem: GameMemory, room: number) => (mem.set8(4, room), mem.set8(0x0d, mem.u8(0x0b)), mem.set8(0x0b, room), L.setWalked(mem, room), mem);
  const go = (mem: GameMemory, d: Dir) => (tryWalk(condit, mem, d, () => ""), L.setWalked(mem, mem.u8(4)), mem.u8(4));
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
  let mem2 = inside();
  const here = new WeakMap<GameMemory, number[]>();
  const rng = (v: number) => ({ rand: () => v });
  const act = (mem: GameMemory, id: StationChoiceId, v = 0) => stationDo(mem, R, id, deeds, rng(v));
  const choice = (mem: GameMemory, id: StationChoiceId) => stationVisit(mem, R, deeds)!.choices.find((c) => c.id === id);
  const shut = (mem: GameMemory, room: number) => shutWays(mem, room).map((w) => `${w.way}:${w.kind}`).join();

  {
    // the rules
    const r = parseEventRules('{"station": {"gates": {"tower": 0, "lost": [5, 6], "morale": 20}}}');
    ok("rules: a file's odds and losses, the rest as they were", !r.problems.length && r.rules.station.gates.tower === 0 && r.rules.station.gates.lost.join() === "5,6" && r.rules.station.gates.morale === 20 && r.rules.station.gates.air === G.air);
    const back = parseEventRules(eventRulesJson(r.rules));
    ok("rules: written and read back the same", JSON.stringify(back.rules.station.gates) === JSON.stringify(r.rules.station.gates));
    ok("rules: wrong ones are reported", parseEventRules('{"station": {"gates": {"tower": -3, "lost": [9, 2], "doors": 1}}}').problems.length === 3);
  }

  {
    // what you find
    const mem = inside();
    const open = new Set<number>([ROOM.gate]);
    for (const r of open) for (const n of L.stationRoomRecord(mem, r)!.slice(1, 5)) if (n >= 1 && n <= L.STATION_ROOMS) open.add(n);
    ok("at first: its door, the hall, the corridor and the quarters, of 44 rooms", [...open].sort((a, b) => a - b).join() === [ROOM.outside, ROOM.quarters, ROOM.corridor, ROOM.gate].sort((a, b) => a - b).join(), [...open].join());
    ok("the hall's shut ways: sand to the right, a steel door that wants power ahead; the corridor's two stairs are sand too", shut(mem, ROOM.gate) === "up:power,right:sand" && shut(mem, ROOM.corridor) === "up:sand,down:sand" && shut(mem, ROOM.quarters) === "");
    const room = go(mem, "right");
    ok("walking into the sand you stay where you are, and it says why", room === ROOM.gate && bumped(mem, room) && /^Up: a steel door that wants power\. Right: sand up to the roof, but a troop could dig it out\.$/.test(shutText(mem, room)));
    go(mem, "left");
    ok("…and not in the next room", mem.u8(4) === ROOM.corridor && !bumped(mem, ROOM.corridor));
    const page = stationVisit(at(mem, ROOM.gate), R, deeds)!;
    ok("the hall's page says there's sand, its first choice is to dig, and why not", /sand/i.test(page.text) && page.choices[0].id === "digHall" && page.choices[0].blocked === `it takes a troop of ${R.crew} men, and none of yours is here`);
    troop(mem, 1, R.crew - 1);
    const few = choice(mem, "digHall")!.blocked;
    troop(mem, 2, 1);
    ok("29 men can't, 30 can, of any training", few === `it takes ${R.crew} men, and you have ${R.crew - 1} here` && choice(mem, "digHall")!.blocked === null);
    const words = act(mem, "digHall");
    ok("dug out: the hangar and the corridor's stairs are open, the steel door isn't", /shovel/.test(words) && shut(mem, ROOM.gate) === "up:power" && shut(mem, ROOM.corridor) === "" && !choice(mem, "digHall") && go(mem, "right") === ROOM.hangar);
    ok("the page of the hall changes with it", !/sand, up to|full of sand/i.test(stationVisit(at(mem, ROOM.gate), R, deeds)!.text));
  }

  {
    // power, one line after the other
    const mem = inside();
    troop(mem, 1, 60, 0, 0, 0xc0);
    act(mem, "digHall");
    at(mem, ROOM.hangar);
    ok("the hangar's hatch wants power", shut(mem, ROOM.hangar) === "right:power");
    mem.set8(SLOT_DS + 0x15, 1);
    mem.set8(SLOT_DS + 0x14, 1);
    act(mem, "orni");
    ok("the generator: the gallery and the weather room are open, and nothing further down", stationState(mem)!.power && shut(mem, ROOM.gate) === "" && shut(mem, ROOM.hangar) === "" && shut(mem, ROOM.gallery) === "up:lock,right:lock" && shut(mem, ROOM.weather) === "right:plants");
    L.raise(mem, L.F_SEEKER);
    ok("the hunter-seeker gone: the gate at the gallery's end still wants the main line", shut(mem, ROOM.gallery) === "up:power,right:lock" && /main line/.test(shutText(mem, ROOM.gallery)));
    L.raise2(mem, L.F2_MAIN);
    ok("…and with it the shaft can be reached, not climbed down: two guns", go(at(mem, ROOM.gallery), "up") === ROOM.shaft && shut(mem, ROOM.shaft) === "up:fight");
    L.raise2(mem, L.F2_STAIRS);
    const old = inside();
    L.raise(old, L.F_SEEKER | L.F_POWER);
    L.raise2(old, L.F2_STAIRS);
    ok("somebody who has been down the stairs isn't shut out again", shut(old, ROOM.gallery) === "right:lock");
  }

  // ---- the tries ----
  const ready = (id: TryId) => {
    const mem = inside(TRIES[id].room);
    L.raise(mem, L.F_POWER | L.F_SEEKER | L.F_SHUTTER * (id === "beds" ? 1 : 0));
    L.raiseWest(mem, L.W_HALL);
    if (id === "guns") L.raise2(mem, L.F2_MAIN);
    if (id === "air") L.raise(mem, L.F_DIAL);
    return mem;
  };
  const ids = Object.keys(TRIES) as TryId[];
  {
    const bad: string[] = [];
    for (const id of ids) {
      const mem = ready(id);
      const skill = TRIES[id].skill;
      const s = G[TRIES[id].rule];
      const c0 = choice(mem, id);
      if (!c0?.blocked || !/no troop of yours is here/.test(c0.blocked)) bad.push(`${id}: nobody there: ${c0?.blocked}`);
      const t = troop(mem, 1, 100);
      if (!/(ever been in a fight|first thing about plants)/.test(choice(mem, id)!.blocked ?? "")) bad.push(`${id}: untrained: ${choice(mem, id)!.blocked}`);
      const chances = [1, Math.round(s / 2), s, 95].map((v) => (mem.set8(t + 0x16 + skill, v), gateTry(mem, R, id).chance));
      if (chances[0] < G.least || chances[0] > G.least + 5 || chances[1] <= chances[0] + 20 || chances[1] >= 90 || chances[2] !== 100 || chances[3] !== 100) bad.push(`${id}: ${chances}`);
      mem.set8(t + 0x16 + skill, Math.round(s / 2));
      const c = choice(mem, id)!;
      if (choiceLine(c) !== `${c.action}  ${chances[1]} %` || c.odds !== chances[1] || !c.info?.includes(`${chances[1]} %`) || !/If it goes wrong: 10–20 % of its men/.test(c.info)) bad.push(`${id}: says ${choiceLine(c)}: ${c.info}`);
      mem.set8(t + 0x1a, R.crew - 1);
      if (!/30 men in one troop/.test(choice(mem, id)!.blocked ?? "")) bad.push(`${id}: too few men`);
    }
    ok("each gate: nobody there, nobody trained or too few men says so; the odds go from about 25 % to a sure thing with the skill, and the menu has them", !bad.length, bad.join(" | "));
  }
  {
    const mem = ready("takeTower");
    const t = troop(mem, 1, 100, 8);
    const plain = gateTry(mem, R, "takeTower").chance;
    mem.set8(t + 0x19, 0x20 | 0x10 | 0x08);
    const armed = gateTry(mem, R, "takeTower");
    const t2 = troop(mem, 2, 40, 31);
    const best = gateTry(mem, R, "takeTower");
    const with2 = [GURNEY, STILGAR, CHANI].map((id) => {
      const m = ready("takeTower");
      troop(m, 1, 100, 8);
      const c = characters(m).find((x) => x.id === id)!;
      m.set8(c.ds + 0x0f, c.flags | 0x40);
      return gateTry(m, R, "takeTower").chance - plain;
    });
    ok("Gurney or Stilgar with Paul: 10 % more at a fight; not Chani, who knows about plants", with2.join() === "10,10,0", with2.join());
    ok("weapons help the fighters, and the best troop there goes", armed.chance === plain + 30 && armed.extras.length === 3 && best.troop === t2 && best.chance > armed.chance, `${plain}, ${armed.chance}, ${best.chance} %`);
    const b = ready("beds");
    const p = troop(b, 1, 100, 95, 12, 0x02);
    const with_ = gateTry(b, R, "beds").chance;
    b.set8(p + 0x19, 0x38);
    ok("bulbs help the planters, weapons and army training don't", with_ === gateTry(b, R, "beds").chance + 10);
  }
  {
    // it goes wrong, then right
    const bad: string[] = [];
    for (const id of ids) {
      const mem = ready(id);
      const skill = TRIES[id].skill;
      const [t, other] = [troop(mem, 1, 100, 10, 10), troop(mem, 2, 50, 0, 0)];
      const c = gateTry(mem, R, id).chance;
      const words = act(mem, id, c); // (100 … c: the first draw that fails)
      const men = mem.u8(t + 0x1a);
      if (men < 80 || men > 90 || mem.u8(other + 0x1a) !== 50) bad.push(`${id}: ${men} men left`);
      if (mem.u8(t + 0x15) !== 60 - G.morale || mem.u8(other + 0x15) !== 60 - G.morale) bad.push(`${id}: motivation ${mem.u8(t + 0x15)}, ${mem.u8(other + 0x15)}`);
      if (!words.includes(`(100 → ${men})`) || !words.includes(`motivation down by ${G.morale}`)) bad.push(`${id}: says ${words}`);
      if (mem.u16(SLOT_DS + 0x18) && 0) bad.push("");
      const again = choice(mem, id)!;
      if (!again.blocked || !/again tomorrow/.test(again.blocked) || again.odds !== undefined) bad.push(`${id}: again the same day: ${again.blocked}`);
      mem.set16(2, mem.u16(2) + 16 * G.rest);
      if (choice(mem, id)!.blocked) bad.push(`${id}: not the next day: ${choice(mem, id)!.blocked}`);
      const was = shut(mem, TRIES[id].room);
      act(mem, id, 0);
      if (choice(mem, id)) bad.push(`${id}: still there`);
      if (mem.u8(t + 0x16 + skill) !== 12 || mem.u8(t + 0x1a) !== men - stays(id)) bad.push(`${id}: it learnt ${mem.u8(t + 0x16 + skill) - 10}, ${mem.u8(t + 0x1a)} men`);
      if (id === "takeTower" && !(was === "left:fight" && shut(mem, ROOM.crossing) === "" && mem.u8(SLOT_DS + 0x17) >= 1)) bad.push(`tower: ${was} → ${shut(mem, ROOM.crossing)}, ${mem.u8(SLOT_DS + 0x17)} lasers`);
      if (id === "guns" && !(was === "up:fight" && shut(mem, ROOM.shaft) === "up:lock" && mem.u8(SLOT_DS + 0x17) === 2)) bad.push(`guns: ${was} → ${shut(mem, ROOM.shaft)}`);
      if (id === "masts" && !(was === "right:plants" && shut(mem, ROOM.weather) === "right:lock")) bad.push(`masts: ${was} → ${shut(mem, ROOM.weather)}`);
    }
    ok("a failure costs that troop 10–20 % of its men, every troop there 8 motivation, and the day; the next try works, opens the way and teaches them, and some of them stay", !bad.length, bad.join(" | "));
    const one = ready("takeTower");
    const t = troop(one, 1, R.crew, 1);
    for (let i = 0; i < 12; i++) (act(one, "takeTower", 99), one.set16(2, one.u16(2) + 16), one.set8(t + 0x1a, Math.max(one.u8(t + 0x1a), 30)));
    ok("nobody ever loses the last man, and the motivation stops where the game stops it", one.u8(t + 0x1a) >= 1 && one.u8(t + 0x15) === 4, `${one.u8(t + 0x1a)} men, motivation ${one.u8(t + 0x15)}, the game's own least`);
    const last = ready("takeTower");
    const u = troop(last, 1, 30, 1);
    act(last, "takeTower", 99);
    ok("a gate's choice that's shut does nothing", (() => { const men = last.u8(u + 0x1a); act(last, "takeTower", 99); return men < 30 && last.u8(u + 0x1a) === men; })());
  }
  {
    // what the opened gates let you do
    const w = ready("masts");
    const before = ["storm", "sands"].map((id) => choice(w, id as StationChoiceId)?.blocked ?? null);
    L.raiseWest(w, L.W_MASTS);
    const after = ["storm", "sands"].map((id) => choice(w, id as StationChoiceId)?.blocked ?? null);
    ok("the weather room does nothing before the masts are set", before.every((b) => b && /masts/.test(b)) && !after.some((b) => b && /masts/.test(b)), JSON.stringify([before, after]));
    const v = ready("air");
    const none = stationVisit(v, R, deeds)!.choices.map((c) => c.id);
    L.raiseWest(v, L.W_AIR);
    const crates = stationVisit(v, R, deeds)!.choices.map((c) => c.id);
    ok("the vault's crates can't be reached through the mist", !none.some((c) => crates.includes(c)) && crates.length === 3, `${none} → ${crates}`);
    const c = ready("beds");
    at(c, ROOM.garden);
    at(c, ROOM.cistern);
    const dry = choice(c, "garden")?.blocked;
    L.raiseWest(c, L.W_BEDS);
    ok("nor the garden watered before its beds are worked", /beds/.test(dry ?? "") && !choice(c, "garden")?.blocked, dry ?? "");
  }

  {
    // a troop sent for
    const map = newMap();
    const world = { map, rules: DEFAULT_EVENTS, done: {} } as never;
    const mem = inside();
    map.mark(mem);
    mem.set8(0x1176, 0xff); // (Paul reaches all of Dune)
    const c = stationVisit(mem, R, deeds, world)!.choices.find((x) => x.id === "callTroop");
    const call = troopFor(mem, R, "digHall", world);
    ok("nobody there: a troop can be sent for, with how many men, from where, and how long it takes", !!c && !c.blocked && !!call && !call.coming && /^troop \d+ \(\d+ men\), from .+: about \d+ (hours?|days?)$/.test(c.info ?? ""), c?.info);
    if (call) {
      const words = stationDo(mem, R, "callTroop", deeds, rng(0), world);
      const t = call.troop;
      ok("it leaves with the game's own order: on the move, to the station", mem.u16(t + 4) === SLOT_DS && (mem.u8(t + 3) & 0x40) === 0x40 && /on its way/.test(words), words);
      const c2 = stationVisit(mem, R, deeds, world)!.choices.find((x) => x.id === "callTroop");
      ok("on its way: the choice says when it'll be there, and nobody else is sent", !!c2?.blocked && /on its way/.test(c2.blocked) && c2.info!.includes(`troop ${mem.u8(t)} `), c2?.blocked ?? "");
      const ctx = makeCtx(condit, mem, () => "");
      bindWorld(mem, map);
      let hours = 0;
      while (!crew(mem).length && hours < 400) (passHours(ctx, 1), hours++);
      ok("it arrives, after about as long as it said, and can dig", crew(mem).includes(t) && hours <= call.hours + 3 && hours >= call.hours - 4 && choice(mem, "digHall")!.blocked === null, `${hours} hours, ${call.hours} said`);
    }
    // better trained people than the ones who are here
    const far = inside(ROOM.crossing);
    map.mark(far);
    far.set8(0x1176, 0xff);
    L.raiseWest(far, L.W_HALL);
    troop(far, 1, 60, 2);
    const now = gateTry(far, R, "takeTower").chance;
    const better = troopFor(far, R, "takeTower", world);
    const line = stationVisit(far, R, deeds, world)!.choices.map((x) => choiceLine(x));
    ok("somebody better at it can be sent for while your own could try; nobody worse", !!better && (better.chance > now ? line.some((l) => l === "SEND FOR FIGHTERS") : !line.some((l) => /SEND/.test(l))), `${line.join(", ")}; ${better?.chance} %`);
    far.set8(0x1176, 0);
    ok("only as far as Paul reaches", !stationVisit(far, R, deeds, world)!.choices.some((x) => x.id === "callTroop") && !choice(inside(), "callTroop"));
  }

  {
    // what comes next
    const mem = inside();
    const now = () => stationBoard(mem, R)!;
    const next = () => now().next!;
    const a = next();
    ok("coming in there's one thing to do: 30 men to dig", now().trails.length === 1 && a.kind === "sand" && !a.ready && a.done === 0 && a.next === "30 men to dig out the hall");
    troop(mem, 1, 200, 95, 95, 0xc0);
    ok("…and it can be done once they're there", next().ready && now().army === 95 && now().ecology === 95 && now().men === 200);
    const seen: string[] = [];
    const step = (id: StationChoiceId, room: number, before?: () => void) => {
      at(mem, room);
      seen.push(`${next().kind}: ${next().next}`);
      before?.();
      const c = choice(mem, id);
      if (!c || c.blocked) seen.push(`!! ${id}: ${c?.blocked ?? "not there"}`);
      else act(mem, id, 0);
    };
    const have = () => (mem.set8(SLOT_DS + 0x14, 5), mem.set8(SLOT_DS + 0x15, 5));
    step("digHall", ROOM.gate);
    step("harvester", ROOM.hangar, have);
    at(mem, ROOM.gallery);
    seen.push(`${next().kind}: ${next().next}`);
    L.raise(mem, L.F_SEEKER);
    step("main", ROOM.hangar, have);
    step("guns", ROOM.shaft);
    mem.set8(0x2a, 0x50);
    step("stairs", ROOM.shaft);
    at(mem, ROOM.wormHall);
    seen.push(`${next().kind}: ${next().next}`);
    ok("the way down, step by step to the worm hall: each one is what the room lets you do", !seen.some((s) => s.startsWith("!!")) && seen.length === 7, seen.join(" / "));
    at(mem, ROOM.weather);
    step("masts", ROOM.weather);
    step("shutter", ROOM.weather);
    step("beds", ROOM.garden);
    at(mem, ROOM.crossing);
    step("takeTower", ROOM.crossing);
    L.raise(mem, L.F_DIAL);
    step("air", ROOM.vault);
    ok("the garden's, the tower's and the vault's in turn", !seen.some((s) => s.startsWith("!!")), seen.slice(8).join(" / "));
    {
      const west = inside();
      at(west, ROOM.crossing);
      at(west, ROOM.mess);
      const there = stationBoard(west, R)!.next!.id;
      at(west, ROOM.gate);
      ok("in the west wing the strip shows the wing's next step, elsewhere the way down's", there === "west" && stationBoard(west, R)!.next!.id === "down");
    }
    if (existsSync(join(GD, "DNCHAR.BIN"))) {
      // whatever comes next, wherever things stand: its words fit the board's column
      const f = dncharFonts(read(join(GD, "DNCHAR.BIN"))).small;
      const words = new Set<string>();
      let seed = 7;
      const r = (n: number) => (seed = (seed * 75 + 74) % 65537) % n;
      for (let i = 0; i < 3000; i++) {
        const m = i % 50 ? mem2 : (mem2 = inside());
        m.set8(L.at(L.FLAGS), r(256));
        m.set8(L.at(L.FLAGS2), r(256));
        m.set16(L.at(L.WEST), r(0x4000));
        m.set8(L.at(L.COUNTS), r(4));
        L.setPick(m, L.TAKEN, r(2));
        L.setPick(m, L.TEETH, r(3));
        L.setPick(m, L.MACHINE, r(4));
        L.setWalked(m, 2 + r(L.STATION_ROOMS - 1));
        for (const t of trails(m, R, () => false)) words.add(t.next);
      }
      const wide = [...words].filter((w) => textWidth(f, gameCodes(w.replace(/^./, (c) => c.toUpperCase()))) > Math.floor((BOARD_W - 28) / 3) - SIGN_W);
      ok("whatever comes next, its words fit the board's column", words.size >= 25 && !wide.length, `${words.size} of them${wide.length ? `: ${wide.join("; ")}` : ""}`);
    }
    ok("four ways at most, none before you've seen its start", now().trails.length === 4 && trails(inside(), R, () => false).length === 1, now().trails.map((t) => `${t.id} ${t.done}/${t.of}`).join(", "));
  }

  {
    // the pictures and the things in them
    const files = STATION_SLOTS.map((s) => ({ path: stationPicturePath(s.slot), blob: new Blob(), size: 1, updated: 1 })) as unknown as StationFile[];
    const mem = inside();
    const shown = (room: number) => slotOf(files, { room }, stationLook(mem))!.slot;
    const says: string[] = [];
    const say = (room: number) => says.push(shown(room));
    say(ROOM.gate), say(ROOM.corridor), say(ROOM.crossing), say(ROOM.vault), say(ROOM.garden);
    L.raiseWest(mem, L.W_HALL | L.W_TOWER | L.W_AIR | L.W_BEDS);
    say(ROOM.gate), say(ROOM.corridor), say(ROOM.crossing), say(ROOM.vault), say(ROOM.garden);
    L.raise(mem, L.F_POWER);
    say(ROOM.gate);
    L.raise2(mem, L.F2_MAIN);
    say(ROOM.shaft);
    L.raiseWest(mem, L.W_GUNS | L.W_MASTS);
    say(ROOM.shaft), say(ROOM.weather);
    ok("each room's picture as it is: before, and once it's opened", says.join() === "GATE,CORRIDORSAND,CROSSINGHELD,VAULTSLEEP,GARDEN,GATECLEAR,CORRIDOR,CROSSING,VAULT,GARDENTENDED,GATEON,SHAFTGUNS,SHAFTON,CONTROLON", says.join());
    ok("a new save's look is a station nobody has touched", !NEW_LOOK.clear && STATION_SLOTS.every((s) => (s.later ? lookFor(s) !== null : true)));
    const bad: string[] = [];
    for (const id of ids) {
      const m = ready(id);
      troop(m, 1, 100, 10, 10);
      const spots = stationSpots(m, stationVisit(m, R, deeds)!.choices);
      if (!spots.some((s) => s.menu?.includes(id))) bad.push(`${id}: nothing in the picture`);
      for (const w of shutWays(m, TRIES[id].room)) {
        const s = spots.find((x) => x.way === w.way);
        if (!s || !(s.look || s.act)) bad.push(`${id}: the way ${w.way} says nothing`);
        else if (spotAt(spots, (s.areas[0][0] + s.areas[0][1]) >> 1, (s.areas[0][2] + s.areas[0][3]) >> 1) === null) bad.push(`${id}: ${w.way} can't be clicked`);
      }
    }
    ok("every gate has its thing in the picture, and every shut way says something", !bad.length, bad.join(" | "));
  }

  {
    // a station from before the gates
    const old = (set: (m: GameMemory) => void, room: number = ROOM.gate) => {
      const mem = inside(room);
      mem.set16(L.at(L.WEST), 0);
      mem.set16(L.at(L.TRY_AT), 0);
      set(mem);
      mem.set8(STATION_DS + 2, 6);
      ensureStation(mem, R);
      return mem;
    };
    const s = (m: GameMemory) => stationState(m)!;
    const none = old((m) => [ROOM.hangar, ROOM.cistern, ROOM.crossing, ROOM.tower].forEach((r) => L.setWalked(m, r)));
    ok("version 6, only walked through: shut, as a new one", none.u8(STATION_DS + 2) === STATION_VERSION && STATION_VERSION === 7 && !s(none).hall && shut(none, ROOM.gate) === "up:power,right:sand");
    const power = old((m) => L.raise(m, L.F_POWER | L.F_SEEKER));
    ok("…with the generator running: the hall is dug, the rest isn't", s(power).hall && !s(power).tower && !s(power).guns && !s(power).masts && shut(power, ROOM.gate) === "");
    const far = old((m) => (L.raise(m, L.F_POWER | L.F_SEEKER | L.F_SHUTTER | L.F_BLOOM | L.F_DIAL), L.raise2(m, L.F2_STAIRS | L.F2_MAIN), L.raiseWest(m, L.W_LINE), L.setPick(m, L.TAKEN, 1)));
    ok("…and everything somebody has done stays done", ["hall", "tower", "guns", "masts", "beds", "air"].every((k) => s(far)[k as "hall"]));
    const again = old(() => {}, ROOM.signal);
    const out = new Set([again.u8(4)]);
    for (const r of out) for (const n of L.stationRoomRecord(again, r)!.slice(1, 5)) if (n >= 1 && n <= L.STATION_ROOMS) out.add(n);
    ok("Paul standing behind a door that's shut now can walk out", !s(again).tower && out.has(ROOM.gate) && !out.has(ROOM.gallery), `${out.size} rooms from ${again.u8(4)}`);
  }
  {
    // started over
    for (const version of [7, 6]) {
      const mem = inside(ROOM.wormHall);
      L.raise(mem, 0xff);
      L.raise2(mem, 0xff);
      L.raiseWest(mem, 0xffff);
      L.setPick(mem, L.TAKEN, 2);
      const t = troop(mem, 3, 90, 5, 5, 0x80);
      mem.set8(SLOT_DS + 0x14, 2);
      const chani = characters(mem).find((c) => c.id === CHANI)!;
      mem.set16(chani.ds, (STATION_KIND << 8) | ROOM.garden);
      mem.set16(chani.ds + 2, (SLOT << 8) | 0x80);
      mem.set8(STATION_DS + 2, version);
      const had = hasStation(mem);
      const done = startStationOver(mem, { rand: () => 2 });
      const st = stationState(mem)!;
      ok(
        `version ${version} started over: nobody has touched it, Paul and Chani stand in the hall, the troop and the store stay`,
        had && done && mem.u8(STATION_DS + 2) === STATION_VERSION && !st.hall && !st.power && !st.seeker && shut(mem, ROOM.gate) === "up:power,right:sand" && stationVisit(mem, R, deeds)!.first && mem.u8(4) === ROOM.gate && mem.u8(chani.ds) === ROOM.gate && !L.walked(mem, ROOM.wormHall) && crew(mem).includes(t) && mem.u8(SLOT_DS + 0x14) === 2 && (mem.u8(SLOT_DS + 0x0a) & 0x80) === 0 && !ensureStation(mem, R),
      );
    }
    const none = new GameMemory(new DuneSave(bytes).data);
    ok("a save without the station has nothing to start over", !hasStation(none) && !startStationOver(none));
  }
  ok("only the gates' choices count as gates", isGateChoice("masts") && !isGateChoice("storm"));
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
