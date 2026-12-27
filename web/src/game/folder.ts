/**
 * Find Dune in a folder the player points at, and take only the game's own
 * files from it. The folder can hold anything else (thousands of extracted
 * pictures, other games): those are neither read nor kept.
 *
 * Where the browser can (Edge, Chrome), `pickFolder` asks to *view* the folder;
 * the old folder box (`<input webkitdirectory>`) hands over every file in it,
 * and the browser then asks to "upload" them all.
 */
import { GAME_DAT, GAME_EXE } from "./config";
import { type GameFile, isGameResource } from "./files";
import { isVoicePath } from "./resources";

export interface FolderFile {
  name: string;
  /** read only when it's wanted */
  file(): Promise<File> | File;
}
export interface Folder {
  name: string;
  list(): Promise<{ files: FolderFile[]; folders: Folder[] }>;
}

/** How deep and how wide to look: enough for a parent folder, not for a whole disk. */
const DEEP = 4;
const MOST = 1500;
/** Folders nobody keeps Dune in. */
const NOT_IN = /^(\.|\$|node_modules$|windows$|system volume information$)/i;
/** This many of the game's own files and it's the whole game, taken out of DUNE.DAT. */
const EXTRACTED = 50;

type Listed = { files: FolderFile[]; folders: Folder[] };
const has = (l: Listed, name: string) => l.files.some((f) => f.name.toUpperCase() === name);

/**
 * The game's files in this folder, or in the nearest one inside it that has
 * them (DNCDPRG.EXE and DUNE.DAT may be in two different ones: the installed
 * game and the CD). null: neither is anywhere in it.
 *
 * `lean`: with DUNE.DAT there, only that, the game and its saves (the player
 * package); otherwise also the game's files that lie loose next to it, which
 * win over their copies in DUNE.DAT.
 */
export async function findGame(top: Folder, lean = false): Promise<GameFile[] | null> {
  let exeIn: Listed | null = null;
  let datIn: Listed | null = null;
  const queue: { folder: Folder; deep: number }[] = [{ folder: top, deep: 0 }];
  for (let seen = 0; queue.length && seen < MOST; seen++) {
    const { folder, deep } = queue.shift()!;
    const l = await folder.list().catch(() => null); // (one that can't be read)
    if (!l) continue;
    const exe = has(l, GAME_EXE);
    const dat = has(l, GAME_DAT);
    if (exe && (dat || l.files.filter((f) => isGameResource(f.name)).length >= EXTRACTED)) {
      exeIn = l;
      datIn = dat ? l : null;
      break;
    }
    if (exe) exeIn ??= l;
    if (dat) datIn ??= l;
    if (exeIn && datIn) break;
    if (deep < DEEP) for (const f of l.folders) if (!NOT_IN.test(f.name)) queue.push({ folder: f, deep: deep + 1 });
  }
  const from = exeIn ?? datIn;
  if (!from) return null;

  const want: { path: string; get: FolderFile }[] = [];
  const bare = lean && !!datIn;
  for (const f of from.files) {
    const up = f.name.toUpperCase();
    if (up === GAME_EXE || up === GAME_DAT || up.endsWith(".SAV") || (!bare && (isGameResource(up) || /\.(BAT|CFG|INI|COM)$/.test(up)))) want.push({ path: f.name, get: f });
  }
  if (datIn && datIn !== from) want.push(...datIn.files.filter((f) => f.name.toUpperCase() === GAME_DAT).map((f) => ({ path: f.name, get: f })));
  // the voices keep their folder: PA/PA190I.VOC
  if (!bare)
    for (const d of from.folders)
      if (/^P[A-Z]$/i.test(d.name)) {
        const l = await d.list().catch(() => null);
        for (const f of l?.files ?? []) if (isVoicePath(`${d.name}/${f.name}`)) want.push({ path: `${d.name}/${f.name}`, get: f });
      }
  return Promise.all(
    want.map(async ({ path, get }) => {
      const file = await get.file();
      return { path, blob: file, modified: file.lastModified || undefined };
    }),
  );
}

// ---- where a folder comes from ---------------------------------------------

type Handle = FileSystemDirectoryHandle & { values(): AsyncIterable<FileSystemDirectoryHandle | FileSystemFileHandle> };
type Picker = (o?: { id?: string; mode?: "read" }) => Promise<FileSystemDirectoryHandle>;
const picker = () => (typeof window === "undefined" ? undefined : (window as Window & { showDirectoryPicker?: Picker }).showDirectoryPicker);

/** The browser can show a folder to a page (Edge, Chrome). */
export const canPickFolder = () => !!picker();

/** A folder the player let this page view. */
export const viewedFolder = (h: FileSystemDirectoryHandle): Folder => ({
  name: h.name,
  async list() {
    const files: FolderFile[] = [];
    const folders: Folder[] = [];
    for await (const e of (h as Handle).values()) {
      if (e.kind === "file") files.push({ name: e.name, file: () => (e as FileSystemFileHandle).getFile() });
      else folders.push(viewedFolder(e as FileSystemDirectoryHandle));
    }
    return { files, folders };
  },
});

/** Ask for a folder. null: they changed their mind. Throws when the browser won't do it. */
export async function pickFolder(): Promise<Folder | null> {
  try {
    return viewedFolder(await picker()!({ id: "dune", mode: "read" }));
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") return null;
    throw e;
  }
}

/** The files of the old folder box, as the folder they came from. */
export function folderOf(list: Iterable<File>, name = ""): Folder {
  type Dir = { name: string; files: FolderFile[]; folders: Map<string, Dir> };
  const dir = (n: string): Dir => ({ name: n, files: [], folders: new Map() });
  const top = dir(name);
  for (const f of list) {
    const parts = ((f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name).split("/");
    let at = top;
    for (const p of parts.slice(0, -1)) {
      let d = at.folders.get(p);
      if (!d) at.folders.set(p, (d = dir(p)));
      at = d;
    }
    at.files.push({ name: parts[parts.length - 1], file: () => f });
  }
  const as = (d: Dir): Folder => ({ name: d.name, list: async () => ({ files: d.files, folders: [...d.folders.values()].map(as) }) });
  return as(top);
}

// ---- dropped on the page ---------------------------------------------------

type Entry = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath: string;
  file?: (ok: (f: File) => void, err: (e: unknown) => void) => void;
  createReader?: () => { readEntries: (ok: (es: Entry[]) => void, err: (e: unknown) => void) => void };
};
const entryFile = (e: Entry): FolderFile => ({ name: e.name, file: () => new Promise<File>((ok, err) => e.file!(ok, err)) });
const entryFolder = (name: string, inside: () => Promise<Entry[]>): Folder => ({
  name,
  async list() {
    const all = await inside();
    return { files: all.filter((e) => e.isFile).map(entryFile), folders: all.filter((e) => e.isDirectory).map((e) => entryFolder(e.name, () => readAll(e))) };
  },
});
async function readAll(e: Entry): Promise<Entry[]> {
  const reader = e.createReader!();
  const out: Entry[] = [];
  for (;;) {
    const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
    if (!batch.length) return out;
    out.push(...batch);
  }
}

/**
 * What was dropped: single files as they are; from a folder, Dune's own files
 * when it's in there, else everything (a pack's folder).
 */
export function dropped(dt: DataTransfer, lean = false): Promise<GameFile[]> {
  // (the list is gone once the event is over: read it at once)
  const roots = [...dt.items].map((i) => (i.webkitGetAsEntry?.() ?? null) as Entry | null).filter((e): e is Entry => !!e);
  const plain = [...dt.files].map((f) => ({ path: f.name, blob: f, modified: f.lastModified || undefined }));
  if (!roots.some((e) => e.isDirectory)) return Promise.resolve(plain);
  return (async () => {
    const found = await findGame(entryFolder("", async () => roots), lean);
    if (found) return found;
    const out: GameFile[] = [];
    const walk = async (e: Entry): Promise<void> => {
      if (e.isDirectory) for (const c of await readAll(e)) await walk(c);
      else {
        const f = await entryFile(e).file();
        out.push({ path: e.fullPath.replace(/^\//, ""), blob: f, modified: f.lastModified || undefined });
      }
    };
    for (const r of roots) await walk(r);
    return out;
  })();
}
