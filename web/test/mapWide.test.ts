/**
 * Ours: the Play tab's sharper, wider map screen (game/mapWide.ts),
 * checked against the game's own map picture (DN386 entry 29, ported in
 * game/globeRender.ts) at 1×, and for what the wider views show.
 *
 * Run: npm test   (from web/)
 */
import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { decodeMap } from "../src/codecs/map";
import { DuneSave } from "../src/codecs/save";
import { loadSpriteFile } from "../src/codecs/sprite";
import { mainViewBox, openDensity } from "../src/engine/density";
import { mapMarkers, mapScreenPos, mapViewAt, type MapView } from "../src/engine/globe";
import { troopMarkers } from "../src/engine/mapTroops";
import { GameMemory } from "../src/engine/memory";
import { MAX_LAT, WorldMap } from "../src/engine/travel";
import { locations } from "../src/engine/world";
import { drawMapView, GameTablat, MAP_VIEW, MAP_VIEW_MAX_LAT } from "../src/game/globeRender";
import { drawMapInfo, globePalette, SheetArt, VIEW_H, VIEW_W } from "../src/game/globeScreen";
import { composeOverlay, overlayBases, WIDE_H, WIDE_S, WIDE_W, WIDE_ZOOMS, WideMap, wideClamp, wideMaxLat, wideScroll } from "../src/game/mapWide";
import { stepZoom } from "../src/ui/MapZoomBar";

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

console.log("\nThe wider map screen:");
const z1 = WIDE_ZOOMS[0];
const all = WIDE_ZOOMS[WIDE_ZOOMS.length - 1];
ok("the canvas: 3 pixels for each of the game's (960 × 456)", WIDE_S === 3 && WIDE_W === 960 && WIDE_H === 456);
ok("the centre stays within ±75 at 1× (map_draw_zoomed_globe), nearer the equator the wider it is, on it for the whole of Dune", wideMaxLat(1) === MAP_VIEW_MAX_LAT && wideMaxLat(2) === 57 && wideMaxLat(3) === 39 && wideMaxLat(6) === 0 && wideClamp({ lon: 5, lat: 80 }, 2).lat === 57);
ok("a scroll goes k times as far, from the centre shown", JSON.stringify(wideScroll({ lon: 0, lat: 70 }, 2, 2)) === JSON.stringify({ lon: 0, lat: 57 }) && wideScroll({ lon: 0, lat: 0 }, 1, 3).lon === 3 * 4098 && wideScroll({ lon: 0, lat: 0 }, 0, 1.5).lat === -18);
ok("- / + step through the zooms and back to the game's picture", stepZoom(null, 1) === WIDE_ZOOMS[1] && stepZoom(z1, -1) === null && stepZoom(all, 1) === all && stepZoom(WIDE_ZOOMS[2], -1) === WIDE_ZOOMS[1]);

{
  // the boxes: what's drawn the same over both bases goes over the map, the rest stays the map's
  const [a, b] = overlayBases();
  const pal = new Map<number, [number, number, number]>([
    [0xf6, [1, 2, 3]],
    [0x42, [200, 100, 50]],
  ]);
  for (const fb of [a, b]) for (let y = 20; y < 30; y++) fb.fill(0x42, y * VIEW_W + 50, y * VIEW_W + 60);
  const rgba = new Uint8ClampedArray(WIDE_W * WIDE_H * 4).fill(7);
  composeOverlay(rgba, a, b, pal);
  const px = (X: number, Y: number) => Array.from(rgba.slice((Y * WIDE_W + X) * 4, (Y * WIDE_W + X) * 4 + 3)).join(",");
  ok(
    "the boxes over the map: a box's pixels blown up 3×, the frame kept, the view between left to the map",
    px(150, 60) === "200,100,50" && px(179, 89) === "200,100,50" && px(180, 60) === "7,7,7" && px(0, 0) === "1,2,3" && px(100, 100) === "7,7,7",
    `${px(150, 60)} ${px(180, 60)} ${px(0, 0)} ${px(100, 100)}`,
  );
}

const files = ["MAP.HSQ", "TABLAT.BIN", "ONMAP.HSQ", "ICONES.HSQ"];
const saves = ["SampleSave.SAV", "Stilgar.SAV"].map((f) => join(ROOT, f));
if (files.every((f) => existsSync(join(GD, f))) && saves.every(existsSync)) {
  const mapBytes = decodeMap(read(join(GD, "MAP.HSQ")));
  const tablat = read(join(GD, "TABLAT.BIN"));
  const tab = new GameTablat(tablat);
  const onmap = new SheetArt(loadSpriteFile(read(join(GD, "ONMAP.HSQ"))));
  const icones = new SheetArt(loadSpriteFile(read(join(GD, "ICONES.HSQ"))));
  const pal = globePalette({ onmap: onmap.file.palette });

  let lowPlaces = 0;
  for (const f of saves) {
    const name = f.split("/").pop();
    const mem = new GameMemory(new DuneSave(read(f)).data);
    const map = new WorldMap(mapBytes, tablat);
    map.mark(mem);
    map.applySaved(mem.mapBits()!);
    const views: MapView[] = [mapViewAt(mem), { lon: 0x1234, lat: -40 }, { lon: 0xc000, lat: 60 }];
    // 1×: the middle of each 3 × 3 block against the game's own view (entry 29)
    let same = 0;
    let near = 0;
    let n = 0;
    for (const v of views) {
      const fb = new Uint8Array(VIEW_W * VIEW_H);
      drawMapView(fb, map.cells, tab, v.lon, v.lat - 18);
      const w = new WideMap(map, v, z1);
      for (let y = MAP_VIEW.y0; y < MAP_VIEW.y1; y++) {
        const at = w.rowHeights(3 * y + 1);
        for (let x = MAP_VIEW.x0; x < MAP_VIEW.x1; x++) {
          const h = at?.(3 * x + 1);
          const g = fb[y * VIEW_W + x];
          if (h == null || g < 0x10 || g >= 0x20) continue;
          const d = Math.abs(Math.round(h) - (g - 0x10));
          n++;
          if (d === 0) same++;
          if (d <= 1) near++;
        }
      }
    }
    ok(`${name}: at 1× the ground is the game's (entry 29) in the middle of each 3 × 3 block`, n > 100000 && same / n > 0.88 && near / n > 0.995, `${((100 * same) / n).toFixed(1)} % the same shade, ${((100 * near) / n).toFixed(2)} % within one, of ${n}`);

    // the places and you: where the game puts them (loc_0B647, 4 pixels a cell), to a pixel
    const v = mapViewAt(mem);
    const w1 = new WideMap(map, v, z1);
    const game = mapMarkers(mem, map, v).filter((m) => m.place || m.sheet === "ICONES");
    const ours = w1.markers(mem);
    const sx = (n: number) => ((n & 0xffff) << 16) >> 16;
    const off = game.map((m) => {
      const o = ours.find((k) => k.place?.ds === m.place?.ds && k.sheet === m.sheet);
      return o ? Math.max(Math.abs(sx(o.x) - sx(m.x)), Math.abs(sx(o.y) - sx(m.y))) : 99;
    });
    ok(`${name}: at 1× the places and you are where the game draws them (±1 pixel)`, game.length > 0 && ours.length >= game.length && off.every((d) => d <= 1), `${game.length} markers, off by ${Math.max(...off)}`);

    const gp = game.filter((m) => m.place).map((m) => {
      const q = w1.gamePos(mem.u16(m.place!.ds + 2), mem.u16(m.place!.ds + 4));
      const g = mapScreenPos(map, v, mem.u16(m.place!.ds + 2), mem.u16(m.place!.ds + 4));
      return Math.max(Math.abs(q.x - sx(g.x)), Math.abs(q.y - sx(g.y)));
    });
    ok(`${name}: at 1× gamePos (for layers over the canvas) is the game's screen position (under a pixel)`, gp.length > 0 && gp.every((d) => d < 1), `off by ${Math.max(...gp).toFixed(2)}`);

    // the troops' figures: the same troops round the same places at 1×
    const spots = (ms: typeof game) => ms.filter((m) => m.place).map((m) => ({ place: m.place!, x: m.x, y: m.y }));
    const gameFigs = troopMarkers(mem, map, v, spots(mapMarkers(mem, map, v)));
    const ourFigs = troopMarkers(mem, map, v, spots(ours), undefined, w1.proj);
    ok(`${name}: at 1× the same troops' figures (loc_06715)`, gameFigs.map((t) => t.troop).join(",") === ourFigs.map((t) => t.troop).join(",") && gameFigs.length > 0, `${gameFigs.length} figures`);

    // wider: more places, more troops; the whole of Dune shows every place you know
    const counts = WIDE_ZOOMS.map((z) => {
      const w = new WideMap(map, v, z);
      const ms = w.markers(mem);
      return { places: ms.filter((m) => m.place).length, troops: troopMarkers(mem, map, v, spots(ms), undefined, w.proj).length };
    });
    const known = locations(mem).filter((l) => !(l.status & 0x80)).length;
    ok(
      `${name}: the wider, the more places and troops; "All" shows every place you know`,
      counts.every((c, i) => i === 0 || (c.places >= counts[i - 1].places && c.troops >= counts[i - 1].troops)) && counts[counts.length - 1].places === known && counts[2].places > counts[0].places,
      counts.map((c) => `${c.places}/${c.troops}`).join(" ") + ` of ${known} places`,
    );

    // the whole of Dune: every row in view, nothing past the poles drawn
    const wa = new WideMap(map, v, all);
    const top = wa.pos(0, -MAX_LAT).y;
    const bottom = wa.pos(0, MAX_LAT).y;
    ok(`${name}: "All": rows −98 … 98 inside the view, black past them`, wa.view.lat === 0 && top > wa.clip.y0 && bottom < wa.clip.y1 && wa.rowHeights(wa.clip.y0) === null && wa.rowHeights(Math.round((top + bottom) / 2))?.(10) === null, `rows at y ${top.toFixed(0)} … ${bottom.toFixed(0)}`);
    const rgba = wa.terrain(pal, map.cells);
    wa.green(rgba, onmap, pal, map.cells);
    wa.drawMarkers(rgba, wa.markers(mem), { onmap, icones }, pal);
    const colours = new Set<string>();
    for (let i = 0; i < rgba.length; i += 4 * 97) colours.add(`${rgba[i]},${rgba[i + 1]},${rgba[i + 2]}`);
    ok(`${name}: "All" drawn (ground, green, places)`, colours.size > 20, `${colours.size} colours sampled`);

    // the troops' spots keep the game's offsets below row 256 of units (no y & 0xFF there)
    const w3 = new WideMap(map, v, all);
    const low = w3.markers(mem).filter((m) => m.place && ((m.y & 0xffff) << 16) >> 16 >= 256);
    const lowFigs = troopMarkers(mem, map, v, low.map((m) => ({ place: m.place!, x: m.x, y: m.y })), undefined, w3.proj).filter((t) => !(mem.u8(t.troop + 3) & 0x40));
    if (low.length) {
      lowPlaces += low.length;
      ok(`${name}: "All": the figures round a place low on the canvas stay by it`, lowFigs.every((t) => t.y >= 200), `${low.length} places, ${lowFigs.length} figures`);
    }
  }

  ok("some place is low enough on the canvas to check (no y & 0xFF on the wider map)", lowPlaces > 0, `${lowPlaces}`);

  // SEE SPICE DENSITY's dotted box grows with the zoom
  {
    const mem = new GameMemory(new DuneSave(read(saves[0])).data);
    const map = new WorldMap(mapBytes, tablat);
    const v = mapViewAt(mem);
    const d = openDensity(v, undefined);
    const b1 = mainViewBox(map, d, v)!;
    const b2 = mainViewBox(map, d, v, 1.5)!;
    ok("the density window's box of the map's view: 80 × 40 cells, 1.5 times that at 1.5× (loc_054AD)", b1.x2 - b1.x1 === 79 && b1.y2 - b1.y1 === 39 && b2.x2 - b2.x1 === 119 && b2.y2 - b2.y1 === 59, `${b1.x2 - b1.x1}×${b1.y2 - b1.y1}, ${b2.x2 - b2.x1}×${b2.y2 - b2.y1}`);
  }

  // the rallied-troops box over the map comes out whole
  if (existsSync(join(GD, "DNCHAR.BIN"))) {
    const { dncharFonts } = await import("../src/codecs/font");
    const fonts = dncharFonts(read(join(GD, "DNCHAR.BIN")));
    const [a, b] = overlayBases();
    for (const fb of [a, b]) drawMapInfo(fb, fonts.tall, [0x41, 0x42]);
    let box = 0;
    for (let y = 10; y < 64; y++) for (let x = 10; x < 190; x++) if (a[y * VIEW_W + x] === b[y * VIEW_W + x]) box++;
    ok("the rallied-troops box: all of it the same over both bases (drawn over the wider map)", box === 180 * 54, `${box} of ${180 * 54}`);
  } else skip("the rallied-troops box", "needs DNCHAR.BIN");
} else skip("the wider map against the game's", "needs MAP, TABLAT, ONMAP, ICONES in gamedata/ and the sample saves");

console.log(`\n${passed} passed, ${failed} failed, ${skipped} skipped`);
assert.equal(failed, 0, `${failed} wide map test(s) failed`);
console.log("All wide map tests passed.\n");
