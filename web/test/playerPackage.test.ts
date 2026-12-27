/**
 * The player package (tools/package.ts, src/player/): the pack made smaller,
 * nothing of Dune's own in it, the .zip, its built-in profile, and the game's
 * files as the live part sees them.
 *
 * Run: npm test   (from web/)
 */
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

import { createAssetSource } from "../src/game/assetSource";
import { collectGameFiles, checkGameFiles, type GameFileSet, keepSaves, readZip } from "../src/game/files";
import { findGame, type Folder, folderOf } from "../src/game/folder";
import { DAT_RESOURCES } from "../src/game/resources";
import { hdMime } from "../src/game/hdOverlay";
import { importProfileEntries, MANIFEST, newProfile, ORIGINAL } from "../src/game/profiles";
import { activeProfileId, loadProfiles, putProfile, setBundledProfile } from "../src/game/store";
import { readMe, shrinkPack, TARGETS, type Target, zipFor } from "../tools/package";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
let passed = 0;
let failed = 0;
function ok(name: string, cond: boolean, detail = "") {
  if (cond) passed++;
  else failed++;
  (cond ? console.log : console.error)(`  ${cond ? "✓" : "✗ FAIL:"} ${name}${detail ? `  (${detail})` : ""}`);
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
const tmp = mkdtempSync(join(tmpdir(), "redune-package-"));

console.log("The pictures, smaller:");
{
  const w = 320;
  const h = 200;
  // a grainy picture with a see-through corner
  const px = Buffer.alloc(w * h * 4);
  for (let i = 0, r = 7; i < w * h; i++) {
    r = (r * 1103515245 + 12345) & 0x7fffffff;
    const x = i % w;
    const y = (i / w) | 0;
    px.set([80 + (x >> 1) + ((r >> 8) & 15), 60 + (y >> 1) + ((r >> 12) & 15), 40, x < 40 && y < 40 ? 0 : 255], i * 4);
  }
  const png = new Uint8Array(await sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer());
  const spots = new TextEncoder().encode('{"spots":[]}');
  const files = [
    { path: "HD/CHAR/0X05.png", data: png },
    { path: "HD/ROOM/PALACE/0X61.JSON", data: spots },
    { path: MANIFEST, data: spots },
    { path: "README.md", data: spots },
  ];
  const out = await shrinkPack(files, join(tmp, "cache"));
  ok("a PNG goes in as WebP under the same name; settings as they are; the manifest and notes stay out", out.map((f) => f.path).join() === "HD/CHAR/0X05.WEBP,HD/ROOM/PALACE/0X61.JSON" && same(out[1].data, spots), out.map((f) => `${f.path} ${f.data.length}`).join(", "));
  const back = await sharp(Buffer.from(out[0].data)).raw().ensureAlpha().toBuffer({ resolveWithObject: true });
  let far = 0;
  let clear = true;
  for (let i = 0; i < w * h; i++) {
    clear &&= back.data[i * 4 + 3] === px[i * 4 + 3];
    if (px[i * 4 + 3]) for (let c = 0; c < 3; c++) far += (back.data[i * 4 + c] - px[i * 4 + c]) ** 2;
  }
  ok("at its own size, as see-through as before, and close to it", back.info.width === w && back.info.height === h && clear && Math.sqrt(far / (w * h * 3)) < 6, `${out[0].data.length} of ${png.length} bytes, ${Math.sqrt(far / (w * h * 3)).toFixed(1)}/255 off`);
  ok("the second time it isn't made again", same((await shrinkPack(files, join(tmp, "cache")))[0].data, out[0].data) && readdirSync(join(tmp, "cache")).length === 1);
  ok("the browser is told what it is", hdMime(out[0].path) === "image/webp");
  const refused: string[] = [];
  for (const path of ["POR.HSQ", "DUNE.DAT", "DNCDPRG.EXE", "PA/PA190I.VOC", "DUNE37S1.SAV"]) await shrinkPack([{ path, data: spots }], join(tmp, "cache")).catch(() => refused.push(path));
  ok("Dune's own files are refused, whatever pack they're in", refused.length === 5, refused.join(", "));
}

console.log("The Remaster pack:");
{
  const dir = join(ROOT, "packs", "remaster");
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [relative(dir, join(d, e.name)).replace(/\\/g, "/")]));
  const names = walk(dir).filter((f) => f !== MANIFEST).map((f) => f.toUpperCase().replace(/\.(PNG|JPE?G)$/, ".WEBP"));
  const p = await importProfileEntries(names.map((path) => ({ path, blob: new Blob([new Uint8Array(1)]) })), "x");
  ok("every file of it is one the game page knows, also as WebP, and no two become one", p.skipped.length === 0 && p.files.length === names.length && new Set(names).size === names.length, `${names.length} files; ${p.skipped.join(", ") || "none left out"}`);
}

console.log("The .zip and what's said in it:");
{
  const data = new Uint8Array(5000).map((_, i) => (i * i) & 255);
  const zip = zipFor([{ name: "ReDune", data, program: true }, { name: "READ ME FIRST.txt", data: Buffer.from("hello") }]);
  const back = await readZip(new Blob([new Uint8Array(zip)]));
  ok("it opens, byte for byte", back.length === 2 && back[0].path === "ReDune" && same(new Uint8Array(await back[0].blob.arrayBuffer()), data) && (await back[1].blob.text()) === "hello");
  const at = zip.indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
  ok("the program can be started once it's unpacked (Mac, Linux)", zip[at + 5] === 3 && zip.readUInt32LE(at + 38) >>> 16 === 0o100755);
  const texts = (Object.keys(TARGETS) as Target[]).map((t) => [t, readMe(t, "test build")] as const);
  ok(
    "the read-me: what to bring, how to start, F8; nothing of how it's made",
    texts.every(([, s]) => s.includes("DNCDPRG.EXE") && s.includes("DUNE.DAT") && s.includes("F8") && /START\r?\n\r?\n1\. /.test(s) && !/profile|gamedata|github|npm|studio/i.test(s)),
  );
  ok("Windows' line ends for Windows", !/[^\r]\n/.test(texts.find(([t]) => t === "windows")![1]) && !texts.find(([t]) => t === "mac")![1].includes("\r"));
}

console.log("Dune in a folder with thousands of other files:");
{
  let read = 0;
  // a folder as a tree of names: a string is a file (its text), an object a folder
  type Tree = { [name: string]: string | Tree };
  const folder = (name: string, t: Tree): Folder => ({
    name,
    list: async () => ({
      files: Object.entries(t).flatMap(([n, v]) => (typeof v === "string" ? [{ name: n, file: () => (read++, new File([v], n, { lastModified: 5 })) }] : [])),
      folders: Object.entries(t).flatMap(([n, v]) => (typeof v === "string" ? [] : [folder(n, v)])),
    }),
  });
  const many = (n: number, ext: string): Tree => Object.fromEntries(Array.from({ length: n }, (_, i) => [`X${i}.${ext}`, "x"]));
  const names = async (t: Tree, lean = false) => (await findGame(folder("top", t), lean))?.map((f) => f.path).sort().join(" ") ?? null;
  const dune: Tree = { "DNCDPRG.EXE": "exe", "Dune.dat": "dat", "DUNE37S1.SAV": "save", "DUNECD.BAT": "bat", "POR.HSQ": "por", ...many(3000, "PNG"), PA: { "PA190I.VOC": "voice", "notes.txt": "x" }, extracted: many(2000, "HSQ") };
  const lean = await names(dune, true);
  ok("the package takes the game, its data and the saves, and reads nothing else", lean === "DNCDPRG.EXE DUNE37S1.SAV Dune.dat" && read === 3, `${read} files read of 5007`);
  ok("the studio also takes the loose files the game would use, voices in their folder", (await names(dune)) === "DNCDPRG.EXE DUNE37S1.SAV DUNECD.BAT Dune.dat PA/PA190I.VOC POR.HSQ");
  ok("the folder above it will do, past folders that can't have it", (await names({ node_modules: { "DNCDPRG.EXE": "no", "DUNE.DAT": "no" }, Games: { ...many(500, "TXT"), Dune: dune } }, true)) === lean);
  ok("the game on the disk, its data on the CD: one from each", (await names({ C: { "DNCDPRG.EXE": "exe", "DUNE37S2.SAV": "s" }, D: { "DUNE.DAT": "dat", "README.TXT": "x" } }, true)) === "DNCDPRG.EXE DUNE.DAT DUNE37S2.SAV");
  const out = Object.fromEntries([...new Set(DAT_RESOURCES)].map((n) => [n, "x"]));
  const loose = (await findGame(folder("top", { game: { "DNCDPRG.EXE": "exe", ...out, ...many(900, "WAV") }, other: { "DUNE.DAT": "dat" } }), true))!;
  ok("taken out of DUNE.DAT: all of it, from the one folder", loose.length === Object.keys(out).length + 1 && checkGameFiles(collectGameFiles(loose)).mode === "loose");
  ok("only one of the two: that one; neither: it says so", (await names({ "DUNE.DAT": "dat" }, true)) === "DUNE.DAT" && (await names(many(50, "TXT"), true)) === null);
  // a folder that can't be read, and the old box's list
  const locked: Folder = { name: "top", list: async () => ({ files: [], folders: [{ name: "locked", list: () => Promise.reject(new Error("no")) }, folder("Dune", dune)] }) };
  ok("a folder that can't be read is passed over", (await findGame(locked, true))?.length === 3);
  const box = ["Dune/DNCDPRG.EXE", "Dune/DUNE.DAT", "Dune/art/a.png"].map((p) => Object.defineProperty(new File(["x"], p.split("/").pop()!), "webkitRelativePath", { value: p }));
  ok("the same from the old folder box (Firefox, Safari)", (await findGame(folderOf(box), true))?.map((f) => f.path).join(" ") === "DNCDPRG.EXE DUNE.DAT");

  const at = (path: string, text: string, modified: number) => ({ path, blob: new Blob([text]), modified });
  const set = (...l: ReturnType<typeof at>[]): GameFileSet => new Map(l.map((f) => [f.path, f]));
  const kept = keepSaves(set(at("DUNE.DAT", "new", 9), at("DUNE37S1.SAV", "older", 3), at("DUNE37S2.SAV", "later", 8)), set(at("DUNE.DAT", "old", 1), at("DUNE37S1.SAV", "played", 7), at("DUNE37S2.SAV", "old", 2), at("DUNE37S3.SAV", "mine", 4)));
  const said = await Promise.all([...kept.entries()].map(async ([k, f]) => `${k} ${await f.blob.text()}`));
  ok("choosing the folder again keeps the saves made since", said.join(", ") === "DUNE.DAT new, DUNE37S1.SAV played, DUNE37S2.SAV later, DUNE37S3.SAV mine", said.join(", "));
}

console.log("One built-in profile, and the game's files:");
{
  const file = (path: string, text: string) => ({ path, blob: new Blob([text]) });
  const pack = { ...newProfile("Remaster", [{ ...file("HD/VIEW/DS1@09.WEBP", "x"), updated: 1 }]), id: "bundled" };
  ok("without a package: no profile", activeProfileId() === ORIGINAL);
  setBundledProfile(pack);
  ok("in the package: that one, in use, and nothing written to the browser", activeProfileId() === "bundled" && (await loadProfiles()).map((p) => p.name).join() === "Remaster" && (await putProfile(pack)));
  // the live part's source: made anew when the files change (it used to keep the empty first look)
  let files: GameFileSet = new Map();
  const before = await createAssetSource(undefined, () => files).find("MAP.HSQ");
  files = new Map([["MAP.HSQ", file("MAP.HSQ", "the map")]]);
  const after = await createAssetSource(undefined, () => files).find("map.hsq");
  ok("files picked just now are found (the map, the fonts), not only the ones kept from last time", before === null && !!after && new TextDecoder().decode(after.bytes) === "the map", after?.source);
  ok("and the pack's own", !!(await createAssetSource(undefined, () => files).find("HD/VIEW/DS1@09.WEBP")));
  setBundledProfile(null);
}

rmSync(tmp, { recursive: true, force: true });
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
