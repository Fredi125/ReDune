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
import { type GameFileSet, readZip } from "../src/game/files";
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
