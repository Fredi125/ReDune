/**
 * The HD pictures while the game changes its picture (game/hdFrames.ts,
 * game/hdTransitions.ts, game/ornyFlight.ts): the driver's effects acted out
 * on the game's own pictures, counting where the original would show.
 *
 * Run: npm test   (from web/)
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { decodeSprite, loadSpriteFile, type SpriteFile } from "../src/codecs/sprite";
import { REF_SKY } from "../src/game/hdSky";
import { HdFrames, type HdShown, ringIn, STILL_MS } from "../src/game/hdFrames";
import { loadHdRooms, type HdRoom } from "../src/game/hdRooms";
import { MOSAIC_OFFSETS } from "../src/game/hdOverlay";
import { FLIP_HEIGHT, FLIP_STEPS, flipRows, ring, RING_COUNT } from "../src/game/hdTransitions";
import { findVehicles, flightStamps, ornyAnchors, vehicleArtOf, vehicleInfo, vehicleTemplate } from "../src/game/hdVehicles";
import { BODY_KEY, clearWhiteGaps, LAST_POSE, leftWingKey, legPose, nearGap, ornyFlight, poseKeys, posePieces, poseShift, rightWingKey } from "../src/game/ornyFlight";
import { blitSprite } from "../src/game/roomRender";

const GD = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "gamedata");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const W = 320;
const N = W * 152;
const read = (n: string) => new Uint8Array(readFileSync(join(GD, n)));
const pack = (r: number, g: number, b: number) => (r << 12) | (g << 6) | b;

console.log("The flip and the rings (DN386 @0x3025, @0x2646):");
{
  let good = FLIP_STEPS === 8;
  for (let s = 0; s < FLIP_STEPS; s++) {
    const r = flipRows(s);
    const rows = [...r].filter((v) => v >= 0);
    // one block of rows in the middle, in order, each a row of the picture
    const first = r.findIndex((v) => v >= 0);
    if (rows.some((v, i) => i && v <= rows[i - 1]) || rows.length !== Math.round(FLIP_HEIGHT[s] * 152) || r[first + rows.length - 1] < 0 || (s && FLIP_HEIGHT[s] >= FLIP_HEIGHT[s - 1])) good = false;
  }
  ok("the flip: 8 steps, each lower than the one before, the rows in order round the middle", good, FLIP_HEIGHT.map((h) => h.toFixed(2)).join(" "));
  let inside = true;
  for (let k = 1; k <= RING_COUNT; k++) for (const [x, y] of ring(k)) if (x < 0 || x >= W || y < 71 || y >= 149) inside = false;
  const wide = (k: number) => Math.max(...ring(k).map((b) => b[0])) - Math.min(...ring(k).map((b) => b[0]));
  ok("the pool's rings: 65, on the water only (rows 71–148), 16 pixels wider each time", inside && RING_COUNT === 65 && wide(5) === 80 && wide(6) === 96, `${wide(5)}, ${wide(6)}`);
}

const need = ["PALACE.SAL", "SIET.SAL", "POR.HSQ", "SIET1.HSQ", "COMM.HSQ", "DS0.HSQ", "DP1.HSQ", "SKYDN.HSQ", "PERS.HSQ", "ORNY.HSQ", "ORNYTK.HSQ", "BOOK.HSQ", "VIS.HSQ"];
if (!need.every((n) => existsSync(join(GD, n)))) console.warn(`  ⊘ skip: needs ${need.join(", ")} in gamedata/`);
else {
  const parked = loadSpriteFile(read("ORNY.HSQ"));
  const flying = loadSpriteFile(read("ORNYTK.HSQ"));
  const art = vehicleArtOf("ORNY", parked)!;
  const ORNY = vehicleInfo("ORNY").key;

  // ---- the ornithopter's painting, cut and put together ----
  console.log("\nThe ornithopter taking off, from its painting (loc_047FB):");
  const files = ["HD/ROOM/PALACE/0X61.PNG", "HD/ROOM/PALACE/0X26.PNG", "HD/ROOM/SIET/0X73.PNG", "HD/ROOM/SIET/0X78.PNG", "HD/ROOM/SIET/0X7D.PNG", "HD/VIEW/DS0@09.PNG", "HD/VIEW/DP1@09.PNG", "HD/CHAR/0X01.PNG", "HD/VEHICLE/ORNY.PNG"].map((path) => ({ path, blob: new Blob([new Uint8Array(1)]) }));
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap = async () => ({ width: 1920, height: 912, close() {} });
  const cache = new Map<string, { bytes: Uint8Array; path: string } | null>();
  const source = {
    find: async (n: string) => {
      const k = n.toUpperCase();
      if (!cache.has(k)) cache.set(k, existsSync(join(GD, k)) ? { bytes: read(k), path: k } : null);
      return cache.get(k)!;
    },
  };
  const spot = { x: 0, y: 0, w: 0.1, h: 0.1 };
  const day = new Map([...loadSpriteFile(read("SKYDN.HSQ")).palette, ...loadSpriteFile(read("DS0.HSQ")).palette]);
  void day;
  // any painting will do: the game's own machine blown up, in made-up colours per palette index
  const colours = new Map(Array.from({ length: 256 }, (_, i) => [i, [40 + ((i * 53) % 170), 30 + ((i * 97) % 170), 20 + ((i * 31) % 170)] as [number, number, number]]));
  const painting = vehicleTemplate(art, colours);
  const clean = painting.data.slice();
  {
    const gap = nearGap(art.frames[0], art.box.w, art.box.h);
    ok("white gaps: a painting without any stays as it is", clearWhiteGaps(painting, gap) === 0 && painting.data.every((v, i) => v === clean[i]));
    // closed-in paper white under the tail, and a white panel in the middle of the hull
    const fill = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = Math.round(y0 * 7.2); y < y1 * 7.2; y++) for (let x = x0 * 6; x < x1 * 6; x++) painting.data.set([253, 253, 252, 255], (y * painting.width + x) * 4);
    };
    fill(120, 60, 140, 70);
    fill(44, 24, 54, 29);
    const n = clearWhiteGaps(painting, gap);
    const at = (x: number, y: number) => painting.data[(Math.round(y * 7.2) * painting.width + x * 6) * 4 + 3];
    ok("white gaps: paper white where the machine has nothing is taken out, a white panel on it isn't", n > 5000 && at(130, 65) === 0 && at(49, 26) === 255, `${n} pixels`);
    painting.data.set(clean);
  }
  const t0 = performance.now();
  const pieces = ornyFlight(painting, art.box, parked, flying);
  const took = performance.now() - t0;
  const byKey = new Map(pieces.map((p) => [p.key, p]));
  ok(
    "its pieces: the hull, six leg poses, the right wing in 14, the left one once it's out",
    byKey.has(BODY_KEY) && poseKeys(0x20).every((k) => byKey.has(k)) && byKey.has(rightWingKey(1)) && !byKey.has(leftWingKey(1)) && byKey.has(leftWingKey(8)) && pieces.length > 28,
    `${pieces.length} pieces, ${took.toFixed(0)} ms`,
  );
  ok("poses: legs fold from 16 on; it moves from 15 on, left and up taking off, from the right landing", legPose(15) === 0 && legPose(16) === 1 && legPose(33) === 5 && poseShift(14, false).x === 0 && poseShift(16, false).x === -10 && poseShift(16, false).y === -2 && poseShift(16, true).x === 10 && poseShift(LAST_POSE, true).y === -180);
  {
    // Each pose put together from the pieces covers the game's own drawing of it.
    const worst: string[] = [];
    let least = 1;
    for (const pose of [2, 6, 10, 14, 17, 20]) {
      const box = { x: -90, y: -14, w: 300, h: 110 };
      const has = new Uint8Array(box.w * box.h);
      for (const k of poseKeys(pose)) {
        const p = byKey.get(k);
        if (!p) continue;
        for (let y = 0; y < box.h; y++)
          for (let x = 0; x < box.w; x++) {
            const u = Math.floor(((x + 0.5 + box.x - p.box.x) / p.box.w) * p.image.width);
            const v = Math.floor(((y + 0.5 + box.y - p.box.y) / p.box.h) * p.image.height);
            if (u >= 0 && v >= 0 && u < p.image.width && v < p.image.height && p.image.data[(v * p.image.width + u) * 4 + 3] > 100) has[y * box.w + x] = 1;
          }
      }
      let all = 0;
      let hit = 0;
      for (const q of posePieces(pose))
        blitSprite(decodeSprite(flying.data, q.sprite), q.x, q.y, 0, 0, (X, Y) => {
          const x = X - box.x;
          const y = Y - box.y;
          if (x < 1 || y < 1 || x >= box.w - 1 || y >= box.h - 1) return;
          all++;
          for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) if (has[(y + b) * box.w + x + a]) return void hit++;
        });
      if (hit / all < least) least = hit / all;
      worst.push(`${pose}: ${((100 * hit) / all).toFixed(0)}%`);
    }
    ok("each pose covers the game's own drawing of it (but its thinnest rods)", least > 0.93, worst.join(", "));
  }

  // ---- the frames ----
  const keys = [...Array.from({ length: 0x13 }, (_, i) => i), ORNY, ...pieces.map((p) => p.key)];
  const charAtlas = { key: "test", image: {} as TexImageSource, width: 1, height: 1, rects: new Map(keys.map((k) => [k, spot])), paths: new Map([[1, files[6].path], [ORNY, files[7].path]]), boxes: new Map(pieces.map((p) => [p.key, p.box])) };
  const loaded = await loadHdRooms(files as never, source as never, { charAtlas } as never);
  const roomOf = (id: string) => loaded.rooms.find((r) => r.id === id)!;
  ok("the test's six rooms and views load", ["room/PALACE/0x61", "room/PALACE/0x26", "room/SIET/0x73", "room/SIET/0x7D", "view/DS0", "view/DP1"].every((id) => !!roomOf(id)), loaded.rooms.map((r) => r.id).join(" "));

  interface Pic {
    id: string;
    px: Int32Array;
    /** pixels of people */
    people: Uint8Array;
  }
  const roomPic = (id: string, people = 0): Pic => {
    const r: HdRoom = roomOf(id);
    const p = r.plate;
    const px = new Int32Array(N);
    const who = new Uint8Array(N);
    for (let i = 0; i < N; i++) if (p.valid[i]) px[i] = pack(p.rgb6[i * 3], p.rgb6[i * 3 + 1], p.rgb6[i * 3 + 2]);
    const slots = new Set<unknown>();
    for (const s of people ? (r.chars?.stamps ?? []) : []) {
      if (slots.size >= people || slots.has(s.slot) || s.pix.length < 400) continue;
      slots.add(s.slot);
      s.pix.forEach((i, k) => {
        px[i] = s.col[k];
        who[i] = 1;
      });
    }
    return { id, px, people: who };
  };
  const picture = (name: string): Pic => {
    const sf: SpriteFile = loadSpriteFile(read(name));
    const s = decodeSprite(sf.data, 0);
    const px = new Int32Array(N);
    for (let y = 0; y < Math.min(152, s.height); y++)
      for (let x = 0; x < Math.min(W, s.width); x++) {
        const c = sf.palette.get(s.pixels[y * s.width + x]);
        if (c) px[y * W + x] = pack(Math.floor((c[0] * 63) / 255), Math.floor((c[1] * 63) / 255), Math.floor((c[2] * 63) / 255));
      }
    return { id: "", px, people: new Uint8Array(N) };
  };
  const paint = (px: Int32Array) => {
    const f = new Uint8Array(W * 200 * 4).fill(255);
    for (let i = 0; i < N; i++) {
      const c = [px[i] >> 12, (px[i] >> 6) & 63, px[i] & 63];
      for (let k = 0; k < 3; k++) f[i * 4 + k] = (c[k] << 2) | (c[k] >> 4);
    }
    return f;
  };
  const push = (hd: HdFrames, px: Int32Array, now: number) => hd.push(paint(px), 4, W, 200, now);
  const start = (a: Int32Array, rooms: readonly HdRoom[] = loaded.rooms) => {
    const hd = new HdFrames();
    hd.charAtlas = charAtlas;
    hd.setRooms(rooms);
    push(hd, a, 0);
    push(hd, a, 300);
    return hd;
  };
  /** The room an overlay's picture is of: its key without the light and without the set's mark ("next/", below). */
  const idOf = (key: string | undefined) => key?.replace(/@..$/, "").replace(/^next\//, "");
  /** Which HD picture a screen pixel shows: a room's id, "old", or "" (the game's own). */
  const shows = (s: HdShown, i: number): string => {
    const y = (i / W) | 0;
    const row = (squash: number | undefined) => (squash ? flipRows(FLIP_HEIGHT.indexOf(squash))[y] : y);
    const a = s.overlay ? row(s.overlay.squash) : -1;
    if (s.overlay && a >= 0 && s.overlay.mask[a * W + (i % W)] === 0) return idOf(s.overlay.key)!;
    const b = s.old ? row(s.old.squash) : -1;
    return s.old && b >= 0 && (!s.old.mask || s.old.mask[b * W + (i % W)]) ? "old" : "";
  };
  /** One frame of a change: per pixel which picture it shows (0 none, 1 the old, 2 the new) and which of its pixels. */
  type Step = (i: number) => readonly [0 | 1 | 2, number];
  /** Play a change; the share of original art in the worst frame, over the rooms' pixels and their people's. */
  const play = (a: Pic, b: Pic, steps: Step[], before?: Pic, setAt?: { frame: number; rooms: readonly HdRoom[]; first: readonly HdRoom[] }) => {
    const hd = start((before ?? a).px, setAt?.first);
    let now = 320;
    if (before) {
      push(hd, a.px, now);
      push(hd, a.px, (now += 300));
    }
    let worst = 0;
    let people = 0;
    steps.forEach((step, f) => {
      if (setAt?.frame === f) hd.setRooms(setAt.rooms);
      const px = new Int32Array(N);
      const from = new Uint8Array(N);
      const src = new Int32Array(N);
      for (let i = 0; i < N; i++) {
        const [w, q] = step(i);
        from[i] = w;
        src[i] = q;
        px[i] = w === 1 ? a.px[q] : w === 2 ? b.px[q] : 0;
      }
      const s = push(hd, px, (now += 15));
      let all = 0, bad = 0, pAll = 0, pBad = 0;
      for (let i = 0; i < N; i++) {
        const pic = from[i] === 1 ? a : from[i] === 2 ? b : null;
        if (!pic?.id) continue;
        const at = shows(s, i);
        const hdHere = at === pic.id || (at === "old" && from[i] === 1);
        if (pic.people[src[i]]) {
          pAll++;
          if (!at) pBad++;
        } else {
          all++;
          if (!hdHere) bad++;
        }
      }
      if (all > 200) worst = Math.max(worst, bad / N);
      if (pAll > 200) people = Math.max(people, pBad / pAll);
    });
    push(hd, b.px, (now += 15));
    const end = push(hd, b.px, now + STILL_MS + 40);
    const done = !end.old && (b.id ? idOf(end.overlay?.key) === b.id : !end.overlay);
    return { worst, people, done, key: end.overlay?.key ?? "" };
  };
  const pct = (r: { worst: number; people: number; done: boolean }) => `original ${(100 * r.worst).toFixed(1)}%, people ${(100 * r.people).toFixed(1)}%${r.done ? "" : ", didn't settle"}`;

  const throne = roomPic("room/PALACE/0x61", 1);
  const cave = roomPic("room/SIET/0x73", 2);
  const comm = roomPic("room/PALACE/0x26", 2);
  const outside = roomPic("view/DS0");
  const book = picture("BOOK.HSQ");
  const vision = picture("VIS.HSQ");

  console.log("\nThe HD pictures through the game's transitions:");
  // 0x10 / 0x34: 16 passes to black, 16 passes in (any order of the 4×4 square does)
  const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const turnOf = (i: number) => ORDER[(((i / W) | 0) & 3) * 4 + ((i % W) & 3)];
  const dissolve: Step[] = [...Array.from({ length: 16 }, (_, k): Step => (i) => (turnOf(i) <= k ? [0, i] : [1, i])), ...Array.from({ length: 16 }, (_, k): Step => (i) => (turnOf(i) <= k ? [2, i] : [0, i]))];
  for (const [what, a, b] of [["a cave to outside", cave, outside], ["outside to the throne room", outside, throne], ["the throne room to the book", throne, book], ["the book to a cave", book, cave]] as const) {
    const r = play(a, b, dissolve);
    ok(`dissolve, ${what}: no original art, people too`, r.worst < 0.01 && r.people < 0.12 && r.done, pct(r));
  }
  {
    const later = loaded.rooms.filter((x) => x.id !== "view/DS0");
    const r = play(outside, throne, dissolve, undefined, { frame: 3, first: loaded.rooms.filter((x) => x.id !== throne.id), rooms: later });
    ok("dissolve while another set of pictures comes in (the old station's door): the old picture stays to the end", r.worst < 0.01 && r.done, pct(r));
    // a step inside the station: the same caves with other pictures on some of them (stationSet.ts)
    const step = loaded.rooms.map((x) => ({ ...x, key: `next/${x.id}` }));
    const inside = [3, 12, 20].map((frame) => play(cave, throne, dissolve, undefined, { frame, first: loaded.rooms, rooms: step }));
    ok("dissolve while only the pictures change (a step inside it): followed as if nothing had", inside.every((x) => x.worst < 0.01 && x.people < 0.12 && x.done && x.key === `next/${throne.id}`), inside.map(pct).join(" "));
  }
  {
    // the room before had no HD picture (still loading, say), and the new one has black parts; then the game is paused
    const dark = roomPic("room/SIET/0x78");
    const hd = start(cave.px, loaded.rooms.filter((x) => x.id !== cave.id));
    let now = 320;
    for (const step of dissolve) {
      const px = new Int32Array(N);
      for (let i = 0; i < N; i++) {
        const [w, q] = step(i);
        px[i] = w === 1 ? cave.px[q] : w === 2 ? dark.px[q] : 0;
      }
      push(hd, px, (now += 60));
    }
    const own = (s: HdShown) => (s.overlay ? s.overlay.mask.subarray(0, N).reduce((n, v) => n + (v ? 1 : 0), 0) / N : 1);
    const last = own(push(hd, dark.px, (now += 60)));
    const asks = hd.unsettled;
    const after = own(push(hd, dark.px, now + STILL_MS + 30));
    ok("a room with black in it dissolved in over one without HD, then nothing more: its last frame is looked at again, and it's whole", (last < 0.01 || asks) && after < 0.01 && !hd.unsettled, `${(100 * last).toFixed(1)}% the game's own, then ${(100 * after).toFixed(1)}%`);
  }
  // 0x04: the flip (Paul's mirror)
  const flip = (which: 1 | 2, order: number[]): Step[] => order.map((s): Step => (i) => { const y = flipRows(s)[(i / W) | 0]; return y < 0 ? [0, i] : [which, y * W + (i % W)]; });
  const mirror: Step[] = [...flip(1, [0, 1, 2, 3, 4, 5, 6, 7]), (i) => [0, i], ...flip(2, [7, 6, 5, 4, 3, 2, 1, 0])];
  for (const [what, a, b] of [["the throne room to the mirror", throne, book], ["the mirror to the throne room", book, throne], ["outside to the mirror", outside, book], ["the mirror to outside", book, outside]] as const) {
    const r = play(a, b, mirror);
    ok(`the flip, ${what}: squeezed in HD`, r.worst < 0.01 && r.people < 0.12 && r.done, pct(r));
  }
  // 0x08 / 0x3C: pixels one by one, in place
  const rnd = Float32Array.from({ length: N }, (_, i) => ((Math.imul(i + 1, 0x9e3779b1) >>> 7) & 0xffff) / 0x10000);
  const fizzle: Step[] = Array.from({ length: 30 }, (_, k): Step => (i) => (rnd[i] < (k + 1) / 30 ? [2, i] : [1, i]));
  for (const [what, a, b] of [["the comm room to a message", comm, book], ["a message to the comm room", book, comm], ["a video to a cave", book, cave]] as const) {
    const r = play(a, b, fizzle);
    ok(`pixel by pixel, ${what}`, r.worst < 0.045 && r.people < 0.12 && r.done, pct(r));
  }
  // 0x02: the map over the room, blocks growing from the middle
  {
    const grow: Step[] = Array.from({ length: 20 }, (_, k): Step => (i) => (Math.abs((i % W) - 160) < 8 * (k + 1) && Math.abs(((i / W) | 0) - 76) < 4 * (k + 1) ? [2, i] : [1, i]));
    const r = play(cave, book, grow);
    ok("the map opening over a cave: the cave stays HD round it", r.worst < 0.045 && r.people < 0.12 && r.done, pct(r));
  }
  // 0x06: Paul's vision comes and goes in blocks of 2, 4, 8 pixels
  {
    // each block in the colour of one of its pixels, another one each pass (MOSAIC_OFFSETS)
    let pass = 0;
    const blocks = (which: 1 | 2, n: 2 | 4 | 8): Step => {
      const at = MOSAIC_OFFSETS[n];
      const [ox, oy] = at[pass++ % at.length];
      return (i) => [which, (((i / W) | 0) - (((i / W) | 0) % n) + oy) * W + (i % W) - ((i % W) % n) + ox];
    };
    const there = ([2, 2, 4, 4, 8, 8] as const).map((n) => blocks(1, n));
    const and = ([8, 8, 4, 4, 2, 2] as const).map((n) => blocks(2, n));
    for (const [what, room] of [["the throne room", throne], ["a cave", cave], ["outside", outside]] as const) {
      const a = play(room, vision, [...there, ...and]);
      const b = play(vision, room, [...there, ...and], room);
      ok(`Paul's vision, ${what} and back: HD blocks both ways`, a.worst < 0.03 && b.worst < 0.03 && b.people < 0.2 && b.done, `${pct(a)}; back: ${pct(b)}`);
    }
  }
  // a frame caught half copied
  {
    const half: Step[] = [(i) => (i < 76 * W ? [2, i] : [1, i])];
    const r = play(outside, cave, half);
    ok("a frame half copied: both pictures at once", r.worst < 0.03 && r.done, pct(r));
  }
  // somebody's face over the room, talking
  {
    const hd = start(throne.px);
    let holes = 0;
    let room = 0;
    for (let k = 0; k < 20; k++) {
      const px = throne.px.slice();
      for (let y = 20; y < 120; y++) for (let x = 20; x < 130; x++) px[y * W + x] = y > 80 && y < 96 ? book.px[(y + (k % 5)) * W + x] : book.px[y * W + x];
      const s = push(hd, px, 320 + k * 55);
      for (let i = 0; i < N; i++) {
        const face = (i % W) >= 20 && (i % W) < 130 && i >= 20 * W && i < 120 * W;
        if (face && shows(s, i)) holes++;
        if (!face && !shows(s, i)) room++;
      }
    }
    ok("a face talking over the room: no holes in it, the room stays HD", holes < 20 * 110 * 100 * 0.01 && room < 20 * 100, `${holes} / ${room}`);
  }
  // the pool's rings
  {
    const pool = roomPic("room/SIET/0x7D");
    const plate = roomOf("room/SIET/0x7D").plate;
    const hd = start(pool.px);
    let left = 0;
    const seen: number[] = [];
    for (const k of [6, 12, 20, 30]) {
      const px = pool.px.slice();
      for (const [x, y] of ring(k)) {
        if (x > W - 4 || plate.index[y * W + x] >= 0xf0) continue;
        let bright = true;
        for (let d = 0; d < 16; d++) if (plate.index[(y + (d >> 2)) * W + x + (d & 3)] < 0x80) bright = false;
        if (bright) for (let d = 0; d < 16; d++) px[(y + (d >> 2)) * W + x + (d & 3)] = pool.px[y * W + x];
      }
      if (ringIn(px, plate) !== k) left += 1e6;
      const s = push(hd, px, 400 + k * 60);
      seen.push(s.overlay?.ring ?? 0);
      for (let i = 0; i < N; i++) if (!shows(s, i)) left++;
    }
    ok("a sietch's pool: the coarse rings off the picture, their number to the renderer", left < 400 && seen.join() === "6,12,20,30", `rings ${seen.join(" ")}, ${left} pixels`);
  }
  // taking off and landing
  for (const [id, sietch, count] of [["view/DS0", true, 1], ["view/DS0", true, 3], ["view/DP1", false, 1]] as const)
    for (const landing of [false, true]) {
      const view = roomPic(id);
      const pal = roomOf(id).sky!.pals.get(REF_SKY)!;
      const at = ornyAnchors(sietch, count);
      const scene = (sheet: SpriteFile, pose: number) => {
        const px = view.px.slice();
        const own = new Uint8Array(N);
        const put = (p: number, x: number, y: number) => {
          for (const q of posePieces(p))
            blitSprite(decodeSprite(sheet.data, q.sprite), x + q.x, y + q.y, 0, 0, (X, Y, v) => {
              if (X < 0 || Y < 0 || X >= W || Y >= 152) return;
              px[Y * W + X] = pal[v & 0xff];
              own[Y * W + X] = 1;
            });
        };
        const d = poseShift(pose, landing);
        put(pose, at[0].x + d.x, at[0].y + d.y);
        for (const q of at.slice(1)) put(0, q.x, q.y);
        return { px, own };
      };
      const hd = start(landing ? view.px : scene(parked, 0).px);
      let worst = 0;
      let flown = 0;
      for (let k = 0; k <= LAST_POSE; k++) {
        const f = scene(flying, landing ? LAST_POSE - k : k);
        const s = push(hd, f.px, 400 + k * 100);
        let bad = 0;
        for (let i = 0; i < N; i++) if (!shows(s, i)) bad++;
        worst = Math.max(worst, bad / N);
        if ((s.overlay?.chars?.list.length ?? 0) > count) flown++;
      }
      ok(`${landing ? "landing" : "taking off"} at ${id}${count > 1 ? `, ${count - 1} more parked` : ""}: every pose in HD`, worst < 0.004 && flown >= 20, `worst ${(100 * worst).toFixed(2)}%, ${flown} poses in pieces`);
    }
  {
    // parked wings over the narrow bands of the sky: its colours stay the light's
    const view = roomPic("view/DS0", 2);
    const pal = roomOf("view/DS0").sky!.pals.get(REF_SKY)!;
    const px = view.px.slice();
    const under = new Uint8Array(N);
    for (const a of ornyAnchors(true, 2))
      for (const q of posePieces(0))
        blitSprite(decodeSprite(parked.data, q.sprite), a.x + q.x, a.y + q.y, 0, 0, (X, Y, v) => {
          if (X < 0 || Y < 0 || X >= W || Y >= 152) return;
          px[Y * W + X] = pal[v & 0xff];
          under[Y * W + X] = 1;
        });
    const alone = start(view.px);
    const plain = push(alone, view.px, 400).overlay!.tint!.coeffs.slice();
    const hd = start(px);
    const s = push(hd, px, 400);
    const c = s.overlay!.tint!.coeffs;
    let off = 0;
    for (let i = 0; i < c.length; i++) off = Math.max(off, Math.abs(c[i] - plain[i]));
    ok("two machines parked: the sky behind their wings keeps its colours", off < 1e-6, `colour map off by ${off.toFixed(4)} at most`);
    let bare = 0;
    for (let i = 0; i < N; i++) if (view.people[i] && !under[i] && !shows(s, i)) bare++;
    const seen = view.people.reduce((n, v, i) => n + (v && !under[i] ? 1 : 0), 0);
    ok("people half hidden behind a machine are still in HD", seen > 200 && bare < seen * 0.05, `${bare} of ${seen} pixels left`);
  }
  {
    // without its pieces (no ORNYTK.HSQ): the game's own machine stays
    const none = flightStamps(flying, ORNY, ornyAnchors(true, 1), new Map());
    ok("no painted pieces, no flight: such a pose brings none to draw", none.filter((s) => s.pieces).every((s) => !s.pieces!.length) && findVehicles(paint(outside.px), 4, none).length === 0);
  }
  {
    const hd = start(throne.px);
    hd.on = false;
    const s = push(hd, throne.px, 400);
    hd.on = true;
    const t = push(hd, throne.px, 420);
    ok("HD off and on again: nothing, then the room at once", !s.overlay && !s.old && t.overlay?.key === throne.id);
  }
}
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
