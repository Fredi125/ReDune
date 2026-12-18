import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { resolve, basename, sep } from "node:path";
import { fileURLToPath } from "node:url";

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
// so the profile bar can load them in one click.
const packsDir = resolve(here, "..", "packs");

function listPackFiles(dir: string, prefix = "", depth = 0): { path: string; size: number }[] {
  const out: { path: string; size: number }[] = [];
  for (const n of readdirSync(dir)) {
    if (n.startsWith(".")) continue;
    const full = resolve(dir, n);
    const st = statSync(full);
    if (st.isFile()) out.push({ path: prefix + n, size: st.size });
    else if (st.isDirectory() && depth < 4) out.push(...listPackFiles(full, `${prefix}${n}/`, depth + 1));
  }
  return out;
}

function servePacks() {
  return {
    name: "redune-serve-packs",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = (req.url || "").split("?")[0];
        if (!url.startsWith("/packs/")) return next();
        if (url === "/packs/__index.json") {
          const packs: { name: string; files: { path: string; size: number }[] }[] = [];
          if (existsSync(packsDir))
            for (const n of readdirSync(packsDir)) {
              const d = resolve(packsDir, n);
              if (/^[\w.-]+$/.test(n) && statSync(d).isDirectory()) packs.push({ name: n, files: listPackFiles(d) });
            }
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(packs));
          return;
        }
        const rel = decodeURIComponent(url.slice("/packs/".length));
        const file = resolve(packsDir, rel);
        if (!/^[\w.-]+(\/[\w.-]+)+$/.test(rel) || !file.startsWith(packsDir + sep) || !existsSync(file) || !statSync(file).isFile()) {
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

function serveEmulators() {
  return {
    name: "redune-emulators",
    configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
      server.middlewares.use((req, res, next) => {
        const url: string = (req.url || "").split("?")[0];
        const m = /\/emulators\/([\w.-]+)$/.exec(url);
        if (!m || !EMULATOR_FILES.includes(m[1])) return next();
        res.statusCode = 200;
        res.setHeader("Content-Type", m[1].endsWith(".wasm") ? "application/wasm" : "text/javascript");
        createReadStream(resolve(emulatorsDir, m[1])).pipe(res);
      });
    },
    generateBundle(this: { emitFile: (f: { type: "asset"; fileName: string; source: Uint8Array }) => void }) {
      for (const f of EMULATOR_FILES) {
        this.emitFile({ type: "asset", fileName: `emulators/${f}`, source: readFileSync(resolve(emulatorsDir, f)) });
      }
    },
  };
}

// Relative base so the built app can be served from any sub-path.
export default defineConfig({
  base: "./",
  plugins: [react(), serveGamedata(), servePacks(), serveEmulators()],
});
