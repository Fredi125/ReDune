/**
 * Boots DOSBox (WebAssembly, `emulators` package = js-dos core, GPL-2.0) in a
 * web worker with the player's files. The loader script, worker and wasm are
 * served next to the page under emulators/ (see vite.config.ts).
 */
import type { CommandInterface, Emulators } from "emulators";
import type { GameFile } from "./files";

type FsNode = Awaited<ReturnType<CommandInterface["fsTree"]>>;

declare global {
  interface Window {
    emulators?: Emulators;
  }
}

let loading: Promise<Emulators> | null = null;

/** Base URL of the bundled emulator files. */
export function emulatorsBase(): string {
  return new URL("emulators/", document.baseURI).href;
}

export function loadEmulators(): Promise<Emulators> {
  if (loading) return loading;
  loading = new Promise<Emulators>((ok, err) => {
    const ready = () => {
      const em = window.emulators;
      if (!em) return err(new Error("The emulator script loaded but didn't initialise."));
      em.pathPrefix = emulatorsBase();
      ok(em);
    };
    if (window.emulators) return ready();
    const s = document.createElement("script");
    s.src = emulatorsBase() + "emulators.js";
    s.async = true;
    s.onload = ready;
    s.onerror = () => {
      loading = null;
      err(new Error(`Couldn't load the emulator from ${s.src}. Run the app with "npm run dev" or from a build.`));
    };
    document.head.appendChild(s);
  });
  return loading;
}

export interface BootProgress {
  stage: "loading-emulator" | "reading-files" | "starting";
  done?: number;
  total?: number;
}

/** Start DOSBox with the given files; resolves once the emulator is running. */
export async function bootDos(
  files: GameFile[],
  dosboxConf: string,
  onProgress?: (p: BootProgress) => void,
): Promise<CommandInterface> {
  onProgress?.({ stage: "loading-emulator" });
  const em = await loadEmulators();
  const total = files.reduce((n, f) => n + f.blob.size, 0);
  let done = 0;
  const init: (string | { path: string; contents: Uint8Array })[] = [dosboxConf];
  for (const f of files) {
    onProgress?.({ stage: "reading-files", done, total });
    init.push({ path: f.path, contents: new Uint8Array(await f.blob.arrayBuffer()) });
    done += f.blob.size;
  }
  onProgress?.({ stage: "starting", done: total, total });
  return em.dosboxWorker(init);
}

/** All files in the emulator's game folder whose name matches `re`. */
export async function findFiles(ci: CommandInterface, re: RegExp): Promise<string[]> {
  const root = await ci.fsTree();
  const out: string[] = [];
  const walk = (n: FsNode, prefix: string, depth: number) => {
    for (const c of n.nodes || []) {
      const p = prefix ? `${prefix}/${c.name}` : c.name;
      if (c.nodes) {
        if (depth < 1 && c.name !== ".jsdos") walk(c, p, depth + 1);
      } else if (re.test(c.name)) out.push(p);
    }
  };
  walk(root, "", 0);
  return out;
}
