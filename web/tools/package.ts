/**
 * Make the package for somebody who only wants to play (docs/player_package.md):
 *
 *   npm run package                       → release/ReDune-Remaster-<date>-windows.zip
 *   npm run package -- --for windows,mac  (windows, mac, mac-intel, linux)
 *   npm run package -- --pack remaster    which folder of packs/
 *
 * One program (launcher/main.go, needs Go: https://go.dev/dl) with the game page
 * (src/player/) and the pack's pictures inside, as WebP at their full size. None
 * of Dune's own files are put in: the player brings those.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync, cpSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32 as crcOf, deflateRawSync } from "node:zlib";
import sharp from "sharp";
import { importProfileEntries, MANIFEST } from "../src/game/profiles";
import { DAT_RESOURCES, isVoicePath } from "../src/game/resources";
import { formatSize, writeZip } from "../src/game/files";
import { buildInfo } from "../vite.config";

const web = resolve(fileURLToPath(new URL("..", import.meta.url)));
const release = join(web, "release");

export const TARGETS = {
  windows: { os: "windows", arch: "amd64", program: "ReDune.exe" },
  mac: { os: "darwin", arch: "arm64", program: "ReDune" },
  "mac-intel": { os: "darwin", arch: "amd64", program: "ReDune" },
  linux: { os: "linux", arch: "amd64", program: "ReDune" },
} as const;
export type Target = keyof typeof TARGETS;

export interface PackFile {
  path: string;
  data: Uint8Array;
}

/** Every file of a folder, by its path in it. */
function filesOf(dir: string, at = dir): string[] {
  return readdirSync(at, { withFileTypes: true }).flatMap((e) => (e.name.startsWith(".") ? [] : e.isDirectory() ? filesOf(dir, join(at, e.name)) : [relative(dir, join(at, e.name)).replace(/\\/g, "/")]));
}

/** A picture as WebP at its own size (kept as it is when that's no smaller); made once, then remembered. */
async function toWebp(data: Buffer, cache: string): Promise<Uint8Array | null> {
  const f = join(cache, `${createHash("sha1").update("q88 e5").update(data).digest("hex")}.webp`);
  const out = existsSync(f) ? readFileSync(f) : await sharp(data).webp({ quality: 88, alphaQuality: 100, effort: 5, smartSubsample: true }).toBuffer();
  if (!existsSync(f)) writeFileSync(f, out);
  return out.length < data.length ? out : null;
}

/** A pack folder as the package has it: pictures as WebP, anything of Dune's own refused. */
export async function shrinkPack(files: PackFile[], cache: string): Promise<PackFile[]> {
  mkdirSync(cache, { recursive: true });
  const own = new Set(DAT_RESOURCES.map((n) => n.toUpperCase()));
  const out: PackFile[] = [];
  const todo = [...files];
  const work = async () => {
    for (let f = todo.pop(); f; f = todo.pop()) {
      const up = f.path.toUpperCase();
      if (up === MANIFEST || /\.(MD|TXT)$/.test(up)) continue;
      if (own.has(up) || isVoicePath(up) || /\.(EXE|DAT|SAV)$/.test(up)) throw new Error(`${f.path} is one of Dune's own files: a package can't have it`);
      const small = /\.(PNG|JPE?G)$/.test(up) ? await toWebp(Buffer.from(f.data), cache) : null;
      out.push(small ? { path: up.replace(/\.\w+$/, ".WEBP"), data: small } : { path: up, data: f.data });
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

/** A .zip that keeps which file is a program (Mac, Linux). */
export function zipFor(entries: { name: string; data: Uint8Array; program?: boolean }[], when = new Date()): Buffer {
  const time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
  const date = ((when.getFullYear() - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let at = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const packed = deflateRawSync(e.data, { level: 6 });
    const same = Buffer.alloc(26);
    same.writeUInt16LE(20, 0);
    same.writeUInt16LE(8, 4);
    same.writeUInt16LE(time, 6);
    same.writeUInt16LE(date, 8);
    same.writeUInt32LE(crcOf(e.data), 10);
    same.writeUInt32LE(packed.length, 14);
    same.writeUInt32LE(e.data.length, 18);
    same.writeUInt16LE(name.length, 22);
    const head = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), same, name]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE((((e.program ? 0o100755 : 0o100644) << 16) >>> 0) as number, 6);
    tail.writeUInt32LE(at, 10);
    // (made by: Unix 3, so the rights count)
    index.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 3]), same, tail, name]));
    parts.push(head, packed);
    at += head.length + packed.length;
  }
  const dir = Buffer.concat(index);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, dir, end]);
}

export function readMe(target: Target, build: string): string {
  const start: Record<Target, string> = {
    windows: `1. Unzip this file: right click it, "Extract All".
2. Double-click ReDune.exe.
   Windows doesn't know this program yet, so it may say "Windows protected
   your PC". Click "More info", then "Run anyway".`,
    mac: `1. Double-click the zip to unpack it, then double-click ReDune.
2. The Mac doesn't know who made it and will refuse the first time. Open
   System Settings, Privacy & Security, scroll down and click "Open Anyway".`,
    "mac-intel": "",
    linux: `1. Unzip this file.
2. Start ReDune (from a terminal: ./ReDune).`,
  };
  const text = `ReDune: Dune (1992), remastered
${build}


YOU NEED YOUR OWN COPY OF DUNE

This has new pictures, new quests and new places, but none of the original
game's files. You need the CD version of Dune (Cryo, 1992, version 3.7), with
these two files:

   DNCDPRG.EXE    the game
   DUNE.DAT       its data, the big one (often only on the CD)


START

${start[target === "mac-intel" ? "mac" : target]}
3. The game's window opens. Choose the folder your Dune is in, once, then
   press "Start Dune". The browser asks whether the page may view the folder:
   say yes. Only Dune's own files are read, and nothing leaves your computer.

Quicker still: put ReDune in the same folder as DNCDPRG.EXE and DUNE.DAT, and
it finds them by itself.

A second, small text window stays open next to the game. Leave it: it closes
by itself after the game's window. Edge or Chrome work best.


WHILE YOU PLAY

F8            something looks wrong? Press it right then, write what you
              expected, save, and send the file it makes to whoever gave you
              this. It holds your screen, the last seconds and your saves.
\`             (the key left of 1) new pictures on or off
Full screen   the button at the top right; Esc leaves it

Save in the game: Others..., SAVE GAME. Your saves stay in the browser, so
use the same one each time. Under the game you can download a copy.


Nothing is sent anywhere, and your Dune files are never changed.
`;
  return target === "windows" ? text.replace(/\n/g, "\r\n") : text;
}

function licences(target: Target): string {
  const read = (p: string) => readFileSync(join(web, "node_modules", p), "utf8").trim();
  const version = (p: string) => JSON.parse(read(`${p}/package.json`)).version;
  const goRoot = execFileSync("go", ["env", "GOROOT"], { encoding: "utf8" }).trim();
  const goText = ["LICENSE", "../LICENSE"].map((f) => join(goRoot, f)).find((f) => existsSync(f));
  const part = (title: string, text: string) => `${"=".repeat(76)}\n${title}\n${"=".repeat(76)}\n\n${text}\n\n`;
  const text =
    "Other people's work in this package.\n\nDune is Cryo Interactive's and its owners'. None of its files are in here.\n\n" +
    part(
      `emulators ${version("emulators")} (js-dos, DOSBox): GPL-2.0`,
      `The part that runs DOS programs. Its source: https://github.com/js-dos/emulators\nWe changed one of its files: emulators/wdosbox.js has our own part added at the\nend, in source form (start ReDune and open http://127.0.0.1:41992/emulators/wdosbox.js).\n\n${read("emulators/LICENSE")}`,
    ) +
    part(`React ${version("react")}: MIT`, read("react/LICENSE")) +
    part("The Go runtime: BSD", goText ? readFileSync(goText, "utf8").trim() : "https://go.dev/LICENSE");
  return target === "windows" ? text.replace(/\r?\n/g, "\r\n") : text;
}

async function main() {
  const arg = (name: string, or: string) => {
    const i = process.argv.indexOf(`--${name}`);
    return i > 0 ? process.argv[i + 1] : or;
  };
  const targets = arg("for", "windows").split(",") as Target[];
  for (const t of targets) if (!(t in TARGETS)) throw new Error(`--for ${t}: it's one of ${Object.keys(TARGETS).join(", ")}`);
  const packDir = resolve(web, "..", "packs", arg("pack", "remaster"));
  if (!existsSync(join(packDir, MANIFEST))) throw new Error(`${packDir} isn't a pack (no ${MANIFEST})`);
  try {
    execFileSync("go", ["version"], { stdio: "ignore" });
  } catch {
    throw new Error("this needs Go to make the program: get it at https://go.dev/dl, then run it again");
  }

  const now = new Date();
  const git = buildInfo();
  const day = now.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const build = `test build of ${day}, ${clock}${git ? ` (${git.commit}${git.changed ? "+" : ""})` : ""}`;

  // the page
  execFileSync(process.execPath, [join(web, "node_modules", "vite", "bin", "vite.js"), "build", "--config", "vite.player.config.ts", "--logLevel", "warn"], { cwd: web, stdio: "inherit" });
  const site = join(release, "site");
  renameSync(join(site, "player.html"), join(site, "index.html"));
  if (git) writeFileSync(join(site, "redune-build.json"), JSON.stringify({ ...git, branch: "player package" }));
  writeFileSync(join(site, "icon.png"), await sharp(join(web, "launcher", "icon.svg")).resize(128, 128).png().toBuffer());

  // the pictures
  const name = String(JSON.parse(readFileSync(join(packDir, MANIFEST), "utf8")).name || "Remaster");
  const from = filesOf(packDir).map((p) => ({ path: p, data: new Uint8Array(readFileSync(join(packDir, p))) }));
  const small = await shrinkPack(from, join(release, "cache"));
  const manifest = { path: MANIFEST, data: new TextEncoder().encode(JSON.stringify({ format: "redune-profile", version: 1, name, files: [] })) };
  const got = await importProfileEntries(small.map((f) => ({ path: f.path, blob: new Blob([f.data as Uint8Array<ArrayBuffer>]) })), name);
  if (got.skipped.length) throw new Error(`the game wouldn't read these: ${got.skipped.join(", ")}`);
  const pack = new Uint8Array(await writeZip([manifest, ...small]).arrayBuffer());
  writeFileSync(join(site, "pictures.bin"), pack);
  writeFileSync(join(site, "player.json"), JSON.stringify({ title: "Dune (1992), remastered", build, pack: { file: "pictures.bin", size: pack.length } }));
  const size = (list: PackFile[]) => list.reduce((n, f) => n + f.data.length, 0);
  console.log(`${name}: ${small.length} files, ${formatSize(size(from))} → ${formatSize(pack.length)}`);

  // the programs, side by side
  const launcher = join(web, "launcher");
  rmSync(join(launcher, "site"), { recursive: true, force: true });
  cpSync(site, join(launcher, "site"), { recursive: true });
  for (const t of targets) {
    const { os, arch, program } = TARGETS[t];
    const dir = join(release, t);
    mkdirSync(dir, { recursive: true });
    const exe = join(dir, program);
    execFileSync("go", ["build", "-trimpath", "-buildvcs=false", "-ldflags", `-s -w -X 'main.Build=${build}'`, "-o", exe, "."], {
      cwd: launcher,
      env: { ...process.env, GOOS: os, GOARCH: arch, CGO_ENABLED: "0" },
      stdio: "inherit",
    });
    const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const zip = join(release, `ReDune-${name.replace(/[^\w-]+/g, "-")}-${stamp}-${t}.zip`);
    writeFileSync(
      zip,
      zipFor([
        { name: program, data: readFileSync(exe), program: true },
        { name: "READ ME FIRST.txt", data: Buffer.from(readMe(t, build)) },
        { name: "LICENSES.txt", data: Buffer.from(licences(t)) },
      ], now),
    );
    console.log(`${relative(process.cwd(), zip)}  ${formatSize(statSync(zip).size)}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
