/**
 * Open a problem report from the Game tab (src/game/problemReport.ts):
 *
 *   npm run report -- <redune-report-….zip> [folder] [--from S] [--to S] [--every N] [--no-replay]
 *
 * Prints what the player wrote and where they were, writes the report's files
 * into `folder` (default: next to the .zip, its name without .zip), the
 * frames round the moment it went wrong on one sheet (FRAMES.PNG, numbered),
 * and puts all of its frames through the HD matcher as it is now: which
 * picture it shows for each, and where that's another answer than the player
 * got. NOW.SAV can be opened in the Play tab, the Save editor or the game.
 *
 * `--from` / `--to`: seconds before the report (the sheet's frames; default
 * the moment pointed at, ± 1.5 s, else the last 3 s). `--every N`: each Nth.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "node:zlib";

import { crc32 } from "../src/game/files";
import { playTrail, readTrail, type TrailCopy } from "../src/game/frameTrail";
import { HdFrames } from "../src/game/hdFrames";
import { loadHdRooms } from "../src/game/hdRooms";
import { openReport, type ProblemReport, reportText } from "../src/game/problemReport";

const GD = join(resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."), "gamedata");

/** An RGB picture as a PNG file. */
export function png(px: Uint8Array, w: number, h: number): Uint8Array {
  const raw = new Uint8Array(h * (w * 3 + 1));
  for (let y = 0; y < h; y++) raw.set(px.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const head = new Uint8Array(13);
  const v = new DataView(head.buffer);
  v.setUint32(0, w);
  v.setUint32(4, h);
  head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array(0))]);
}

const DIGITS = ["111101101101111", "010110010010111", "111001111100111", "111001111001111", "101101111001001", "111100111001111", "111100111101111", "111001010010010", "111101111101111", "111101111001111"];
/** Frames `list` side by side, each with its number; those with an HD picture framed in green, the game's own in red. */
export function sheet(c: TrailCopy, list: readonly number[], cols = 5): { px: Uint8Array; w: number; h: number } {
  const [cw, ch] = [c.w + 6, c.h + 6];
  const w = cw * Math.min(cols, Math.max(1, list.length));
  const h = ch * Math.ceil(Math.max(1, list.length) / cols);
  const px = new Uint8Array(w * h * 3).fill(24);
  const want = new Map(list.map((n, k) => [n, k]));
  playTrail(c, (f, s, n) => {
    const k = want.get(n);
    if (k === undefined) return;
    const [ox, oy] = [(k % cols) * cw + 3, Math.floor(k / cols) * ch + 3];
    const dot = (x: number, y: number, rgb: readonly number[]) => px.set(rgb, (y * w + x) * 3);
    const edge = s.shown ? (s.shown.endsWith("+old") ? [220, 200, 40] : [40, 180, 70]) : [200, 50, 40];
    for (let x = -2; x < c.w + 2; x++) for (const y of [-2, -1, c.h, c.h + 1]) dot(ox + x, oy + y, edge);
    for (let y = -2; y < c.h + 2; y++) for (const x of [-2, -1, c.w, c.w + 1]) dot(ox + x, oy + y, edge);
    for (let y = 0; y < c.h; y++) px.set(f.subarray(y * c.w * 3, (y + 1) * c.w * 3), ((oy + y) * w + ox) * 3);
    [...String(n)].forEach((d, i) => {
      for (let y = -1; y < 11; y++) for (let x = -1; x < 7; x++) dot(ox + 3 + i * 8 + x, oy + 3 + y, [0, 0, 0]);
      [...DIGITS[Number(d)]].forEach((on, j) => {
        if (on === "1") for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) dot(ox + 3 + i * 8 + (j % 3) * 2 + a, oy + 3 + Math.floor(j / 3) * 2 + b, [255, 255, 255]);
      });
    });
  });
  return { px, w, h };
}

/** The report's frames through the matcher as it is now, with the pictures the player had (their paths; any image will do). */
export async function replay(r: ProblemReport, c: TrailCopy): Promise<{ shown: string[]; rooms: number; problems: string[] }> {
  (globalThis as { createImageBitmap?: unknown }).createImageBitmap ??= async () => ({ width: 1920, height: 912, close() {} });
  const cache = new Map<string, { bytes: Uint8Array; path: string } | null>();
  const source = {
    find: async (n: string) => {
      const k = n.toUpperCase();
      if (!cache.has(k)) cache.set(k, existsSync(join(GD, k)) ? { bytes: new Uint8Array(readFileSync(join(GD, k))), path: k } : null);
      return cache.get(k)!;
    },
  };
  const rooms = (r.hd.rooms ?? []) as { id: string; key?: string; path: string }[];
  const station = rooms.some((x) => x.key?.startsWith("station/"));
  const loaded = await loadHdRooms(rooms.map((x) => ({ path: x.path, blob: new Blob([]) })) as never, source as never, (station ? { ownRooms: true, prefix: "station/" } : {}) as never);
  // (each under the name it had there)
  const byPath = new Map(rooms.map((x) => [x.path, x.key]));
  const list = loaded.rooms.map((x) => (byPath.get(x.path) ? { ...x, key: byPath.get(x.path) } : x));
  const hd = new HdFrames();
  hd.setRooms(list);
  const shown: string[] = [];
  playTrail(c, (f, s) => {
    const { overlay, old } = hd.push(f, 3, c.w, c.h, s.t);
    shown.push(`${overlay?.key ?? ""}${old ? "+old" : ""}`);
  });
  return { shown, rooms: list.length, problems: loaded.problems.map((p) => JSON.stringify(p)) };
}

/** Which frames the sheet shows. */
export function pick(r: ProblemReport, c: TrailCopy, end: number, o: { from?: number; to?: number; every?: number } = {}): number[] {
  const mid = r.moment ? r.moment.before / 1000 : null;
  const from = o.from ?? (mid !== null ? mid + 1.5 : 3);
  const to = o.to ?? (mid !== null ? mid - 1.5 : 0);
  const list = c.shots.flatMap((s, n) => ((end - s.t) / 1000 <= from && (end - s.t) / 1000 >= to ? [n] : []));
  const step = o.every ?? Math.max(1, Math.ceil(list.length / 60));
  return list.filter((n, i) => i % step === 0 || n === r.moment?.frame);
}

async function main(argv: string[]): Promise<void> {
  const num = (name: string) => {
    const i = argv.indexOf(name);
    return i < 0 ? undefined : Number(argv.splice(i, 2)[1]);
  };
  const [from, to, every] = [num("--from"), num("--to"), num("--every")];
  const no = argv.indexOf("--no-replay");
  if (no >= 0) argv.splice(no, 1);
  const [file, folder] = argv;
  if (!file) {
    console.log("npm run report -- <redune-report-….zip> [folder] [--from S] [--to S] [--every N] [--no-replay]");
    process.exit(1);
  }
  const { report, files } = await openReport(new Blob([readFileSync(file)]));
  const out = folder ?? join(dirname(file), basename(file).replace(/\.zip$/i, ""));
  for (const [name, data] of files) {
    // (a name can't lead out of the folder)
    const at = resolve(out, name);
    if (!at.startsWith(resolve(out))) continue;
    mkdirSync(dirname(at), { recursive: true });
    writeFileSync(at, data);
  }
  console.log(reportText(report));
  const bin = files.get("FRAMES.BIN");
  if (bin) {
    const c = readTrail(bin);
    const last = c.shots[c.shots.length - 1];
    const end = report.clock;
    const list = pick(report, c, end, { from, to, every });
    if (list.length) {
      const s = sheet(c, list);
      writeFileSync(join(out, "FRAMES.PNG"), png(s.px, s.w, s.h));
    }
    const say = (n: number, words: string) => `  ${String(n).padStart(4)}  ${((c.shots[n].t - end) / 1000).toFixed(2).padStart(7)} s  ${words}`;
    const runs = (of: (n: number) => string) => {
      const rows: string[] = [];
      for (let n = 0; n < c.shots.length; n++) if (n === 0 || of(n) !== of(n - 1)) rows.push(say(n, of(n)));
      return rows;
    };
    console.log(`Frames: ${c.shots.length} over ${((last.t - c.shots[0].t) / 1000).toFixed(1)} s. What was shown, where it changed:`);
    console.log(runs((n) => c.shots[n].shown || "the game's own picture").join("\n"));
    if (no < 0 && Array.isArray(report.hd.rooms) && report.hd.rooms.length) {
      const now = await replay(report, c);
      const other = now.shown.flatMap((s, n) => (s === c.shots[n].shown ? [] : [n]));
      console.log(`\nThrough the matcher as it is now (${now.rooms} pictures): ${other.length ? `${other.length} frames get another answer` : "the same for every frame"}.`);
      if (other.length) console.log(runs((n) => (now.shown[n] === c.shots[n].shown ? "the same" : `${now.shown[n] || "the game's own picture"} (was ${c.shots[n].shown || "the game's own picture"})`)).join("\n"));
      if (other.length && report.hd["station's pictures"]) console.log("  (in the old station it only knows the rooms round the last one)");
      for (const p of now.problems) console.log(`  ${p}`);
    }
  }
  console.log(`\nIn ${out}: ${[...files.keys(), ...(bin ? ["FRAMES.PNG"] : [])].join(", ")}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
