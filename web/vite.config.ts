import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { resolve, basename, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { PACK_MANIFEST, PACK_MAX_DEPTH, PACK_NAME_RE, planPackSave } from "./src/game/packFiles";

// The repo's gamedata lives one level up from web/. Serve it at /game/<name>
// during `vite dev` so the "Load sample" buttons work in any clone (no symlink).
const here = fileURLToPath(new URL(".", import.meta.url));
const gamedataDir = resolve(here, "..", "gamedata");

function serveGamedata() {
  return {
    name: "redune-serve-gamedata",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = req.url || "";
        if (!url.startsWith("/game/")) return next();
        // Listing for the Game tab's "load the repo's gamedata/" button.
        if (url.split("?")[0] === "/game/__index.json") {
          // Top-level files plus one folder level (voices live in PA/, PB/, …).
          const list: { name: string; size: number }[] = [];
          if (existsSync(gamedataDir)) {
            for (const n of readdirSync(gamedataDir)) {
              const st = statSync(resolve(gamedataDir, n));
              if (st.isFile()) list.push({ name: n, size: st.size });
              else if (st.isDirectory() && /^\w+$/.test(n)) {
                for (const m of readdirSync(resolve(gamedataDir, n))) {
                  const sub = statSync(resolve(gamedataDir, n, m));
                  if (sub.isFile()) list.push({ name: `${n}/${m}`, size: sub.size });
                }
              }
            }
          }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(list));
          return;
        }
        const rel = decodeURIComponent(url.slice("/game/".length).split("?")[0]);
        // A plain name, or one folder level ("PA/PA190I.VOC"); nothing else.
        const name = /^\w+\/[^/\\]+$/.test(rel) ? rel : basename(rel);
        const file = resolve(gamedataDir, name);
        // Only serve real files inside gamedata/ (no path traversal).
        if (!file.startsWith(gamedataDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain");
          res.end("not found");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
  };
}

// The repo's profile packs (packs/<name>/: REDUNE-PROFILE.JSON + files), listed
// at /packs/__index.json and served at /packs/<name>/<path> during `vite dev`,
// so the profile bar can load them in one click. POST /packs/__save writes a
// profile into packs/<folder>/ (the profile bar's "⤓ Save ▾ → packs/"), ready
// to commit; only from this page (same origin, JSON).
const packsDir = resolve(here, "..", "packs");

function listPackFiles(dir: string, prefix = "", depth = 0): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = [];
  for (const n of readdirSync(dir)) {
    if (n.startsWith(".")) continue;
    const full = resolve(dir, n);
    const st = statSync(full);
    if (st.isFile()) out.push({ path: prefix + n, size: st.size });
    else if (st.isDirectory() && depth < PACK_MAX_DEPTH - 1) out.push(...listPackFiles(full, `${prefix}${n}/`, depth + 1));
  }
  return out;
}

function packTitleOf(dir: string): string | undefined {
  try {
    const m = JSON.parse(readFileSync(resolve(dir, PACK_MANIFEST), "utf8"));
    return typeof m.name === "string" ? m.name : undefined;
  } catch {
    return undefined;
  }
}

const json = (res: any, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
};

/** Write a profile into packs/<folder>/ (see src/game/packFiles.ts for what is written and removed). */
function savePack(req: any, res: any) {
  const origin = req.headers.origin;
  if (
    req.method !== "POST" ||
    !String(req.headers["content-type"] || "").includes("application/json") ||
    (origin && origin !== `http://${req.headers.host}` && origin !== `https://${req.headers.host}`) ||
    req.headers["sec-fetch-site"] === "cross-site"
  )
    return json(res, 403, { error: "only from the Studio page itself" });
  const chunks: Buffer[] = [];
  let size = 0;
  req.on("data", (c: Buffer) => {
    size += c.length;
    if (size > 1 << 30) req.destroy();
    else chunks.push(c);
  });
  req.on("end", () => {
    try {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      if (typeof body?.pack !== "string" || !PACK_NAME_RE.test(body.pack)) return json(res, 400, { error: "folder name: letters, digits, _ . - only" });
      const dir = resolve(packsDir, body.pack);
      if (!dir.startsWith(packsDir + sep)) return json(res, 400, { error: "bad folder" });
      const existed = existsSync(dir);
      const existing = existed ? listPackFiles(dir).map((f) => f.path) : [];
      const manifestPath = resolve(dir, PACK_MANIFEST);
      const plan = planPackSave(body, existsSync(manifestPath) ? readFileSync(manifestPath, "utf8") : null, existing);
      if ("error" in plan) return json(res, 400, plan);
      const inDir = (p: string) => {
        const f = resolve(dir, p);
        if (!f.startsWith(dir + sep)) throw new Error(`bad path ${p}`);
        return f;
      };
      for (const w of plan.write) {
        const f = inDir(w.path);
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, Buffer.from(w.data, "base64"));
      }
      for (const p of plan.remove) {
        const f = inDir(p);
        if (existsSync(f)) unlinkSync(f);
        // Drop folders the removal left empty, up to the pack's own.
        for (let d = dirname(f); d.startsWith(dir + sep) && readdirSync(d).length === 0; d = dirname(d)) rmdirSync(d);
      }
      mkdirSync(dir, { recursive: true });
      writeFileSync(manifestPath, plan.manifest);
      json(res, 200, { dir: `packs/${body.pack}`, created: !existed, written: plan.write.map((w) => w.path), removed: plan.remove, untouched: plan.untouched });
    } catch (e) {
      json(res, 500, { error: e instanceof Error ? e.message : String(e) });
    }
  });
}

function servePacks() {
  return {
    name: "redune-serve-packs",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = (req.url || "").split("?")[0];
        if (!url.startsWith("/packs/")) return next();
        if (url === "/packs/__save") return savePack(req, res);
        if (url === "/packs/__index.json") {
          const packs: { name: string; title?: string; files: { path: string; size: number }[] }[] = [];
          if (existsSync(packsDir))
            for (const n of readdirSync(packsDir)) {
              const d = resolve(packsDir, n);
              if (PACK_NAME_RE.test(n) && statSync(d).isDirectory()) packs.push({ name: n, title: packTitleOf(d), files: listPackFiles(d) });
            }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(packs));
          return;
        }
        const rel = decodeURIComponent(url.slice("/packs/".length));
        const file = resolve(packsDir, rel);
        // View pictures have an @ in their name (HD/VIEW/DS1@09.PNG).
        if (!/^[\w.-]+(\/[\w@().-]+)+$/.test(rel) || !file.startsWith(packsDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.setHeader("Content-Type", "text/plain");
          res.end("not found");
          return;
        }
        res.statusCode = 200;
        res.setHeader("Content-Type", "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
  };
}

// The Game tab runs DOSBox (WebAssembly) from the `emulators` package (js-dos
// core, GPL-2.0). Its loader script, worker and wasm must be plain files next
// to the page, so serve them from node_modules in dev and copy them into the
// build under emulators/.
const emulatorsDir = resolve(here, "node_modules", "emulators", "dist");
const EMULATOR_FILES = ["emulators.js", "wdosbox.js", "wdosbox.wasm", "wlibzip.js", "wlibzip.wasm"];
/** The emulator's worker gets our live link to the game's memory (src/game/memLinkWorker.js) appended. */
const MEM_LINK = resolve(here, "src", "game", "memLinkWorker.js");
function emulatorFile(name: string): Buffer {
  const bytes = readFileSync(resolve(emulatorsDir, name));
  return name === "wdosbox.js" ? Buffer.concat([bytes, Buffer.from("\n;\n"), readFileSync(MEM_LINK)]) : bytes;
}

export function serveEmulators() {
  return {
    name: "redune-emulators",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = (req.url || "").split("?")[0];
        const m = /\/emulators\/([\w.-]+)$/.exec(url);
        if (!m || !EMULATOR_FILES.includes(m[1])) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", m[1].endsWith(".wasm") ? "application/wasm" : "text/javascript");
        // always the latest (the worker carries our live link: an old copy has none)
        res.setHeader("Cache-Control", "no-cache");
        if (m[1] === "wdosbox.js") res.end(emulatorFile(m[1]));
        else createReadStream(resolve(emulatorsDir, m[1])).pipe(res);
      });
    },
    generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: Uint8Array }) => void }) {
      for (const f of EMULATOR_FILES) {
        this.emitFile({ type: "asset", fileName: `emulators/${f}`, source: emulatorFile(f) });
      }
    },
  };
}

// Which ReDune this is, for a problem report (src/game/problemReport.ts):
// redune-build.json, from git. Asked again each time under `vite dev`, so it's
// right after a git pull without a restart.
const BUILD_FILE = "redune-build.json";
export function buildInfo(): Record<string, unknown> | null {
  const git = (...args: string[]) => execFileSync("git", args, { cwd: here, encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    const [commit, date] = git("log", "-1", "--format=%h|%cI").split("|");
    return { commit, date, branch: git("rev-parse", "--abbrev-ref", "HEAD"), changed: git("status", "--porcelain", "--untracked-files=no", "--", ".").split("\n").filter(Boolean).length };
  } catch {
    return null; // not from a git clone
  }
}
function serveBuildInfo() {
  return {
    name: "redune-build-info",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        if (!(req.url || "").split("?")[0].endsWith(`/${BUILD_FILE}`)) return next();
        const info = buildInfo();
        json(res, info ? 200 : 404, info);
      });
    },
    generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: string }) => void }) {
      const info = buildInfo();
      if (info) this.emitFile({ type: "asset", fileName: BUILD_FILE, source: JSON.stringify(info) });
    },
  };
}

// Relative base so the built app can be served from any sub-path.
export default defineConfig({
  base: "./",
  plugins: [react(), serveGamedata(), servePacks(), serveEmulators(), serveBuildInfo()],
});
