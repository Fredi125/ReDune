/**
 * The old station's status board (engine/stationBoard.ts, drawn by
 * game/boardRender.ts): it says what the rooms' own pages say, only of rooms
 * you've been in, changes nothing, and everything on it fits.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { dncharFonts, gameCodes, textWidth } from "../src/codecs/font";
import { DuneSave } from "../src/codecs/save";
import { GameMemory } from "../src/engine/memory";
import { SLOT, SLOT_DS } from "../src/engine/spareSlot";
import { DEFAULT_STATION, ensureStation, ROOM, roomPage, STATION_KIND, stationState } from "../src/engine/station";
import { type BoardItem, roomLit, stationBoard } from "../src/engine/stationBoard";
import { later } from "../src/engine/stationHelp";
import { at, F_BLOOM, F_POWER, F_SEEKER, F_SHUTTER, F2_MAIN, F2_PIPE, F2_PRESS, isWestRoom, MACHINE, PUMP_AT, raise, raise2, raiseWest, setPick, setWalked, STATION_ROOMS, W_AIR, W_BEDS, W_GUNS, W_HALL, W_LINE, W_MASTS, W_TOWER, WEATHER_AT } from "../src/engine/stationLayout";
import * as Layout from "../src/engine/stationLayout";
import { BOARD_W, boardLineAt, boardStep, drawBoard, drawLamp, drawStrip, LAMP_WORDS, SIGN_W, layoutBoard, layoutStrip, wrap } from "../src/game/boardRender";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}

const save = ["Stilgar.SAV", "SampleSave.SAV", "ModMe.SAV"].map((f) => join(ROOT, f)).find(existsSync);
console.log("The old station's status board:");
if (!save) console.warn("  ⊘ skip: no sample save");
else {
  const R = DEFAULT_STATION;
  const bytes = new Uint8Array(readFileSync(save));
  /** A new station, Paul in one of its rooms, the rooms named walked through. */
  const inside = (room: number, ...been: number[]) => {
    const mem = new GameMemory(new DuneSave(bytes).data);
    ensureStation(mem, R);
    mem.set16(4, (STATION_KIND << 8) | room);
    mem.set16(6, (SLOT << 8) | 0x80);
    mem.set8(SLOT_DS + 0x0a, mem.u8(SLOT_DS + 0x0a) & 0x7f);
    for (const r of [room, ...been]) setWalked(mem, r);
    return mem;
  };
  const snapshot = (mem: GameMemory) => Array.from({ length: 0xc000 }, (_, i) => (mem.has(i, 1) ? mem.u8(i) : -1)).join();
  const EVERY = Array.from({ length: STATION_ROOMS - 1 }, (_, i) => i + 2);
  const items = (mem: GameMemory) => stationBoard(mem, R)!.parts.flatMap((p) => p.rooms.flatMap((r) => r.items.map((i) => ({ ...i, room: r.room }))));
  const one = (mem: GameMemory, id: string) => items(mem).find((i) => i.id === id)!;
  const is = (i: BoardItem | undefined, lamp: string, state?: RegExp) => i?.lamp === lamp && (!state || state.test(i.state));

  {
    const mem = inside(ROOM.gate);
    const b = stationBoard(mem, R)!;
    ok("coming in: the power is off, the hall is full of sand, that's what comes next, and nothing you haven't seen is on it", b.power.length === 1 && is(b.power[0], "off", /dead/) && items(mem).map((i) => i.id).join() === "sand" && is(one(mem, "sand"), "off", /roof/) && b.trails.length === 1 && b.next?.room === ROOM.gate && b.known === 1 && b.here === ROOM.gate, JSON.stringify(b.power));
    setWalked(mem, ROOM.hangar);
    const rooms = stationBoard(mem, R)!.parts.flatMap((p) => p.rooms.map((r) => r.room));
    ok("the hangar seen: only its instruments, and no word of what the power is for", rooms.join() === [ROOM.gate, ROOM.hangar].join() && !items(mem).some((i) => /main|press/.test(i.id)));
    mem.set16(6, 0x180);
    ok("outside the station there's no board", stationBoard(mem, R) === null);
  }
  {
    // one source: whatever is ready can be done, whatever isn't says why
    const bad: string[] = [];
    let seen = 0;
    let changed = 0;
    const steps: [string, (m: GameMemory) => void][] = [
      ["as found", () => {}],
      ["power", (m) => raise(m, F_POWER)],
      ["people", (m) => (raise(m, F_SEEKER), troopHere(m, 40, 20, 12))],
      ["main", (m) => raise2(m, F2_MAIN)],
      ["opened", (m) => (raise(m, F_SHUTTER), raiseWest(m, W_HALL | W_TOWER | W_GUNS | W_MASTS | W_BEDS | W_AIR))],
      ["pipe and press", (m) => (raise2(m, F2_PIPE), raise2(m, F2_PRESS))],
      ["days", (m) => (later(m, PUMP_AT, 2), later(m, WEATHER_AT, 3))],
      ["west line", (m) => raiseWestLine(m)],
      ["bloom", (m) => (m.set8(at(Layout.COUNTS), R.waterings), raise(m, F_BLOOM))],
      ["broken", (m) => setPick(m, MACHINE, 3)],
    ];
    const mem = inside(ROOM.gate, ...EVERY);
    const labels = new Map<string, Set<string>>();
    for (const [step, go] of steps) {
      go(mem);
      const before = snapshot(mem);
      const b = stationBoard(mem, R)!;
      if (snapshot(mem) !== before) changed++;
      for (const p of b.parts)
        for (const r of p.rooms) {
          if (!r.items.length) bad.push(`${step}: ${r.name} has nothing`);
          for (const i of r.items) {
            seen++;
            (labels.get(i.id) ?? labels.set(i.id, new Set()).get(i.id)!).add(`${i.lamp}:${i.state}`);
            if (!i.name || !i.state || /undefined|NaN|null|\[object/.test(`${i.name} ${i.state} ${i.about}`)) bad.push(`${step}: ${JSON.stringify(i)}`);
            if (i.lamp === "wait" && !/day|tomorrow|jam|awake|out/.test(i.state)) bad.push(`${step}: ${i.id} waits for ${i.state}`);
          }
          const page = roomPage(mem, R, r.room);
          const can = (page?.choices ?? []).some((c) => !c.blocked && !/^(look|find)-/.test(c.id));
          // (the sanded passage's own page is the same from the other side)
          if (r.items.some((i) => i.lamp === "ready") && !can && r.room !== ROOM.sanded) bad.push(`${step}: ${r.name} says ready, its page offers nothing`);
        }
      if (b.ready !== items(mem).filter((i) => i.lamp === "ready").length) bad.push(`${step}: ready ${b.ready}`);
    }
    ok("at every stage each instrument has a lamp, words and a reason, and what's ready is on the room's own page", seen > 250 && !bad.length, bad.slice(0, 4).join(" | ") || `${seen} instruments`);
    ok("asking for it changes nothing in the game's memory", changed === 0);
    ok("the instruments change as the station does", ["generator", "main", "press", "pump", "pipe3", "masts", "beds", "garden", "air", "guns", "machine", "signal"].every((id) => (labels.get(id)?.size ?? 0) > 1), [...labels].filter(([, s]) => s.size < 2).map(([k]) => k).join());
  }
  {
    const mem = inside(ROOM.cistern, ...EVERY);
    const dark = is(one(mem, "pump"), "off", /no current/) && is(one(mem, "generator"), one(mem, "generator").lamp) && stationBoard(mem, R)!.power[0].lamp === "off";
    raise(mem, F_POWER);
    raiseWest(mem, W_MASTS);
    later(mem, PUMP_AT, 2);
    const waits = is(one(mem, "pump"), "wait", /2 days/) && one(mem, "generator").lamp === "on" && stationBoard(mem, R)!.power[0].lamp === "on";
    mem.set16(2, mem.u16(2) + 40);
    ok("the pump: no current, then the days it needs, then it's no longer waiting", dark && waits && one(mem, "pump").lamp !== "wait", JSON.stringify(one(mem, "pump")));
    later(mem, WEATHER_AT, 1);
    ok("the masts by tomorrow, and dead for good once the machine is broken", is(one(mem, "masts"), "wait", /tomorrow/) && (setPick(mem, MACHINE, 3), is(one(mem, "masts"), "gone", /dead/) && is(one(mem, "machine"), "gone", /broken/)));
  }
  {
    const mem = inside(ROOM.gate, ...EVERY);
    const lit = () => EVERY.filter((r) => roomLit(mem, r)).length;
    const a = lit();
    raise(mem, F_POWER);
    const b = lit();
    raise2(mem, F2_MAIN);
    const c = lit();
    raiseWestLine(mem);
    const s = stationState(mem)!;
    ok("the lamps come on line by line: the upper level, below, the west wing", a === 0 && b > 3 && c > b && lit() > c && s.west && EVERY.filter((r) => roomLit(mem, r)).some((r) => isWestRoom(r)), `${a}, ${b}, ${c}, ${lit()}`);
    ok("rooms no lamp was ever put in say so", roomLit(mem, ROOM.sanded) === null && roomLit(mem, ROOM.machine) === null && roomLit(mem, ROOM.darkPassage) === null);
  }

  const dn = join(ROOT, "gamedata", "DNCHAR.BIN");
  if (!existsSync(dn)) console.warn("  ⊘ skip: DNCHAR.BIN not in gamedata/");
  else {
    const f = dncharFonts(new Uint8Array(readFileSync(dn))).small;
    const w = (s: string) => textWidth(f, gameCodes(s));
    const wide: string[] = [];
    const out: string[] = [];
    let tall = 0;
    for (const stage of [0, 1, 2, 3, 4]) {
      const mem = inside(ROOM.hangar, ...EVERY);
      if (stage > 0) raise(mem, F_POWER);
      if (stage > 1) (raise2(mem, F2_MAIN), raise2(mem, F2_PIPE), raise2(mem, F2_PRESS), raise(mem, F_SEEKER), raise(mem, F_SHUTTER));
      if (stage > 2) (raiseWestLine(mem), mem.set8(at(Layout.USED), 0xff));
      if (stage > 3) raiseWest(mem, W_HALL | W_TOWER | W_GUNS | W_MASTS | W_BEDS | W_AIR);
      const b = stationBoard(mem, R)!;
      const p = layoutBoard(b, f);
      tall = Math.max(tall, p.h);
      for (const l of p.lines) {
        if (w(l.text) + (l.state ? w(l.state) + 6 : 0) + (l.lamp ? 8 : l.kind === "room" ? 8 : l.trail ? SIGN_W : 0) > l.w) wide.push(`${l.text} | ${l.state}`);
        if (wrap(f, l.about, p.foot!.w).length > p.foot!.rows + 1) out.push(`${wrap(f, l.about, p.foot!.w).length} rows: ${l.about}`);
      }
      const px = new Map<number, number>();
      let off = 0;
      const put = (x: number, y: number, c: number) => (x < 0 || y < 0 || x >= p.w || y >= p.h ? off++ : px.set(y * p.w + x, c));
      drawBoard(b, p, f, null, put);
      const plain = new Map(px);
      const l = p.lines.find((x) => x.kind === "item")!;
      drawBoard(b, p, f, l, put);
      const strip = layoutStrip(b, f, false);
      let offStrip = 0;
      drawStrip(b, strip, f, (x, y) => (x < 0 || y < 0 || x >= strip.w || y >= strip.h ? offStrip++ : 0));
      if (stage === 4) {
        ok("the board and the strip are drawn inside their frames", off === 0 && offStrip === 0 && px.size === p.w * p.h && p.w === BOARD_W, `${off}, ${offStrip}`);
        ok("pointing at a line lights it and says what it's about", boardLineAt(p, f, l.x + 20, l.y + 2)?.id === l.id && boardLineAt(p, f, l.x + 20, p.h - 3) === null && [...px].some(([k, c]) => plain.get(k) !== c && Math.floor(k / p.w) >= p.foot!.y));
        ok("the strip: this room's instruments and what comes next, or the first line alone", strip.lines.length === b.parts.flatMap((x) => x.rooms).find((r) => r.room === ROOM.hangar)!.items.length + 1 && strip.lines.at(-1)!.trail === b.next && layoutStrip(b, f, true).lines.length === 0 && layoutStrip(b, f, true).h < strip.h);
      }
    }
    ok("every line fits its column at every stage", !wide.length, wide.slice(0, 5).join(" ; "));
    ok("…what's said at the foot fits too", !out.length, out.slice(0, 3).join(" ; "));
    ok("…and the board fits the room's picture at twice its size", tall * 2 <= 456, `${tall} rows, a line every ${boardStep(f)}`);
    const shapes = (Object.keys(LAMP_WORDS) as (keyof typeof LAMP_WORDS)[]).map((l) => {
      const s: string[] = [];
      const c = new Map<number, number>();
      drawLamp(l, 2, 2, (x, y, n) => (s.push(`${x},${y},${c.size && c.has(n) ? c.get(n) : (c.set(n, c.size), c.size - 1)}`), 0));
      return s.join(" ");
    });
    ok("the lamps differ by more than colour where it matters", new Set([shapes[0], shapes[1], shapes[4]]).size === 3);
  }
  /** a troop of yours there: its men, its army and ecology training */
  function troopHere(m: GameMemory, men: number, army: number, ecology: number) {
    const t = 0x8aa;
    ([[0, 1], [1, 0], [3, 0], [0x10, m.u8(t + 0x10) & 0x7f], [0x17, army], [0x18, ecology], [0x19, 0], [0x1a, men]] as const).forEach(([i, v]) => m.set8(t + i, v));
    m.set16(t + 4, SLOT_DS);
    m.set8(SLOT_DS + 9, 1);
  }
  function raiseWestLine(m: GameMemory) {
    Layout.raiseWest(m, W_LINE);
  }
}

console.log(`\n${passed} passed, ${failed} failed, 0 skipped`);
if (failed) process.exit(1);
