/**
 * The player's game files: collected from a folder pick, loose files or a zip,
 * checked for what DNCDPRG.EXE needs, and handed to the emulator.
 *
 * Files are kept as Blobs so a multi-hundred-MB DUNE.DAT is never copied until
 * the emulator boots.
 */
import { GAME_DAT, GAME_EXE, KNOWN_EXE_HASHES } from "./config";
import { DAT_RESOURCES, DAT_VOICE_COUNT, isVoicePath } from "./resources";

export interface GameFile {
  /** Path inside the game folder, e.g. "DNCDPRG.EXE" or "SUB/FILE.DAT". */
  path: string;
  blob: Blob;
  /**
   * When the file was last written (ms since 1970), if known: a picked
   * file's own date, a zip entry's, or, for a save, when it was copied out of
   * the running game (within 2 s of the game writing it: the emulator's drive
   * keeps no dates).
   */
  modified?: number;
}

/** When a game file was last written, if known (`modified`, else a picked File's own date). */
export function modifiedOf(f: GameFile): number | undefined {
  if (f.modified) return f.modified;
  return typeof File !== "undefined" && f.blob instanceof File && f.blob.lastModified ? f.blob.lastModified : undefined;
}

/** The game clock in a save file: its first word is DS:2 (hour = t & 15, day = (t + 3) >> 4, as the Save editor shows). */
export async function saveClock(blob: Blob): Promise<{ day: number; hour: number } | null> {
  if (blob.size < 2) return null;
  const b = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const t = b[0] | (b[1] << 8);
  return { day: (t + 3) >> 4, hour: t & 15 };
}

/** A zip entry's MS-DOS date and time (local time, 2 s steps); 0 = none. */
export function dosDateTime(date: number, time: number): number | undefined {
  if (!date) return undefined;
  const d = new Date(((date >> 9) & 0x7f) + 1980, ((date >> 5) & 0x0f) - 1, date & 0x1f, time >> 11, (time >> 5) & 0x3f, (time & 0x1f) * 2);
  return Number.isNaN(d.getTime()) ? undefined : d.getTime();
}

export type GameFileSet = Map<string, GameFile>;

export const keyOf = (path: string) => path.replace(/\\/g, "/").toUpperCase();
const baseOf = (path: string) => path.replace(/\\/g, "/").split("/").pop() || path;

/**
 * Turn picked files (with their folder-relative paths) into a game file set
 * rooted at the folder that holds DNCDPRG.EXE (or DUNE.DAT). Picking a parent
 * folder, or a zip with a top-level folder, therefore still works.
 */
export function collectGameFiles(entries: GameFile[]): GameFileSet {
  const norm = entries.map((e) => ({ ...e, path: e.path.replace(/\\/g, "/").replace(/^\/+/, "") }));
  const marker =
    norm.find((e) => baseOf(e.path).toUpperCase() === GAME_EXE) || norm.find((e) => baseOf(e.path).toUpperCase() === GAME_DAT);
  let root = "";
  if (marker) {
    const i = marker.path.lastIndexOf("/");
    root = i >= 0 ? marker.path.slice(0, i + 1) : "";
  }
  const out: GameFileSet = new Map();
  for (const e of norm) {
    if (root && !e.path.toUpperCase().startsWith(root.toUpperCase())) continue;
    const rel = e.path.slice(root.length);
    if (!rel || rel.endsWith("/")) continue;
    out.set(keyOf(rel), e.modified ? { path: rel, blob: e.blob, modified: e.modified } : { path: rel, blob: e.blob });
  }
  return out;
}

const RESOURCE_SET = new Set(DAT_RESOURCES);

/** Is this path one of the game's own resource files (or a voice)? */
export const isGameResource = (path: string) => RESOURCE_SET.has(keyOf(path)) || isVoicePath(path);

export interface GameCheck {
  exe: GameFile | null;
  dat: GameFile | null;
  saves: GameFile[];
  /**
   * "archive": DUNE.DAT is present (loose game files, if any, are used instead
   * of their archive copies). "loose": no DUNE.DAT, the extracted files are
   * read directly, which the game supports natively.
   */
  mode: "archive" | "loose" | null;
  /** Loose copies of the game's own resources (and voices). */
  loose: GameFile[];
  resources: number;
  resourcesTotal: number;
  missingResources: string[];
  voices: number;
  voicesTotal: number;
  missing: string[];
  ready: boolean;
}

export function checkGameFiles(set: GameFileSet): GameCheck {
  const exe = set.get(GAME_EXE) || null;
  const dat = set.get(GAME_DAT) || null;
  const all = [...set.values()];
  const saves = all.filter((f) => /\.SAV$/i.test(f.path) && !f.path.includes("/"));
  const loose = all.filter((f) => isGameResource(f.path));
  const voices = loose.filter((f) => isVoicePath(f.path)).length;
  const resources = loose.length - voices;
  const mode = dat ? "archive" : resources > 0 ? "loose" : null;
  const missingResources = mode === "loose" ? DAT_RESOURCES.filter((n) => !set.has(n)) : [];
  const missing = [!exe && GAME_EXE, !mode && `${GAME_DAT} (or the extracted game files)`].filter(Boolean) as string[];
  return {
    exe,
    dat,
    saves,
    mode,
    loose,
    resources,
    resourcesTotal: DAT_RESOURCES.length,
    missingResources,
    voices,
    voicesTotal: DAT_VOICE_COUNT,
    missing,
    ready: missing.length === 0,
  };
}

// ---------------------------------------------------------------------------
// Loose files over DUNE.DAT without rebuilding it.
//
// The game looks every resource up in the DUNE.DAT index first and only opens
// a loose file when the name isn't there (open_res_or_file @0xF1FB). Index
// entries whose name doesn't resolve are skipped when the index is read
// (@0xE6D4). So renaming an entry in the 64 KB index hides it, and the game
// then loads the loose file instead; the rest of the archive is passed through
// untouched (a lazy Blob slice, never copied or rebuilt here).

const DAT_INDEX_SIZE = 0x10000;
const DAT_ENTRY = 25;

/** Hide the named entries of a DUNE.DAT so same-named loose files win. */
export async function hideDatEntries(dat: Blob, paths: Iterable<string>): Promise<{ blob: Blob; hidden: string[] }> {
  const want = new Set([...paths].map((p) => p.replace(/\//g, "\\").toUpperCase()));
  const head = new Uint8Array(await dat.slice(0, DAT_INDEX_SIZE).arrayBuffer());
  const hidden: string[] = [];
  for (let pos = 2; pos + DAT_ENTRY <= head.length && head[pos] !== 0; pos += DAT_ENTRY) {
    let name = "";
    for (let i = 0; i < 16 && head[pos + i]; i++) name += String.fromCharCode(head[pos + i]);
    if (!want.has(name.toUpperCase())) continue;
    // Voices ("PA\PA190I.VOC") are matched by the "\P" at offset 2, other
    // names exactly; spoil the character each lookup depends on.
    head[pos + (name.slice(2, 4) === "\\P" ? 3 : 0)] = 0x7e; // "~"
    hidden.push(name);
  }
  if (!hidden.length) return { blob: dat, hidden };
  return { blob: new Blob([head, dat.slice(head.length)]), hidden };
}

export async function sha256Hex(blob: Blob): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** "Dune CD v3.7", or null for an unknown build. */
export function exeVersion(hash: string): string | null {
  return KNOWN_EXE_HASHES[hash] || null;
}

// ---------------------------------------------------------------------------
// Minimal zip reader (stored + deflate). Data stays a lazy Blob slice for
// stored entries; deflated ones go through the browser's DecompressionStream.

const u16 = (d: DataView, o: number) => d.getUint16(o, true);
const u32 = (d: DataView, o: number) => d.getUint32(o, true);

export async function readZip(zip: Blob): Promise<GameFile[]> {
  const tailLen = Math.min(zip.size, 65536 + 22);
  const tail = new DataView(await zip.slice(zip.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("Not a zip file (no end-of-directory record).");
  const count = u16(tail, eocd + 10);
  const cdSize = u32(tail, eocd + 12);
  const cdOffset = u32(tail, eocd + 16);
  if (cdOffset === 0xffffffff || count === 0xffff) throw new Error("Zip64 archives aren't supported; unzip it and pick the folder.");
  const cd = new DataView(await zip.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  const out: GameFile[] = [];
  let p = 0;
  for (let n = 0; n < count; n++) {
    if (u32(cd, p) !== 0x02014b50) throw new Error("Corrupt zip directory.");
    const flags = u16(cd, p + 8);
    const method = u16(cd, p + 10);
    const modified = dosDateTime(u16(cd, p + 14), u16(cd, p + 12));
    const compSize = u32(cd, p + 20);
    const size = u32(cd, p + 24);
    const nameLen = u16(cd, p + 28);
    const extraLen = u16(cd, p + 30);
    const commentLen = u16(cd, p + 32);
    const local = u32(cd, p + 42);
    const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith("/")) continue;
    if (flags & 1) throw new Error(`"${name}" is encrypted; use an unencrypted zip.`);
    const lh = new DataView(await zip.slice(local, local + 30).arrayBuffer());
    if (u32(lh, 0) !== 0x04034b50) throw new Error("Corrupt zip entry header.");
    const start = local + 30 + u16(lh, 26) + u16(lh, 28);
    const raw = zip.slice(start, start + compSize);
    let blob: Blob;
    if (method === 0) blob = raw;
    else if (method === 8) blob = await new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob();
    else throw new Error(`"${name}" uses an unsupported zip compression (method ${method}).`);
    if (blob.size !== size) throw new Error(`"${name}" unpacked to the wrong size.`);
    out.push(modified ? { path: name, blob, modified } : { path: name, blob });
  }
  return out;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Minimal zip writer (stored entries, UTF-8 names): enough for sharing profiles. */
export function writeZip(entries: { path: string; data: Uint8Array }[]): Blob {
  return zipOf(entries.map((e) => ({ path: e.path, body: e.data, crc: crc32(e.data), size: e.data.length, method: 0 })));
}

/** The same with every entry packed (deflate, where the browser can and it helps). */
export async function writeZipPacked(entries: { path: string; data: Uint8Array }[]): Promise<Blob> {
  const parts = await Promise.all(
    entries.map(async (e) => {
      const plain = { path: e.path, body: e.data, crc: crc32(e.data), size: e.data.length, method: 0 };
      if (typeof CompressionStream === "undefined" || e.data.length < 64) return plain;
      try {
        const packed = new Uint8Array(await new Response(new Blob([e.data as Uint8Array<ArrayBuffer>]).stream().pipeThrough(new CompressionStream("deflate-raw"))).arrayBuffer());
        return packed.length < e.data.length ? { ...plain, body: packed, method: 8 } : plain;
      } catch {
        return plain;
      }
    }),
  );
  return zipOf(parts);
}

function zipOf(entries: { path: string; body: Uint8Array; crc: number; size: number; method: number }[]): Blob {
  const enc = new TextEncoder();
  const parts: BlobPart[] = [];
  const central: BlobPart[] = [];
  let off = 0;
  let cdSize = 0;
  for (const e of entries) {
    const name = enc.encode(e.path);
    const lh = new DataView(new ArrayBuffer(30));
    lh.setUint32(0, 0x04034b50, true);
    lh.setUint16(4, 20, true);
    lh.setUint16(6, 0x0800, true); // UTF-8 names
    lh.setUint16(8, e.method, true);
    lh.setUint32(14, e.crc, true);
    lh.setUint32(18, e.body.length, true);
    lh.setUint32(22, e.size, true);
    lh.setUint16(26, name.length, true);
    const ch = new DataView(new ArrayBuffer(46));
    ch.setUint32(0, 0x02014b50, true);
    ch.setUint16(4, 20, true);
    ch.setUint16(6, 20, true);
    ch.setUint16(8, 0x0800, true);
    ch.setUint16(10, e.method, true);
    ch.setUint32(16, e.crc, true);
    ch.setUint32(20, e.body.length, true);
    ch.setUint32(24, e.size, true);
    ch.setUint16(28, name.length, true);
    ch.setUint32(42, off, true);
    parts.push(lh.buffer, name, e.body as Uint8Array<ArrayBuffer>);
    central.push(ch.buffer, name);
    off += 30 + name.length + e.body.length;
    cdSize += 46 + name.length;
  }
  const eocd = new DataView(new ArrayBuffer(22));
  eocd.setUint32(0, 0x06054b50, true);
  eocd.setUint16(8, entries.length, true);
  eocd.setUint16(10, entries.length, true);
  eocd.setUint32(12, cdSize, true);
  eocd.setUint32(16, off, true);
  return new Blob([...parts, ...central, eocd.buffer], { type: "application/zip" });
}

/** Files from <input type=file webkitdirectory> / multiple picks. */
export function fromFileList(list: FileList | File[]): GameFile[] {
  return [...list].map((f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, blob: f, modified: f.lastModified || undefined }));
}

/** Files from a drag-and-drop, walking dropped folders. */
export async function fromDataTransfer(dt: DataTransfer): Promise<GameFile[]> {
  type Entry = {
    isFile: boolean;
    isDirectory: boolean;
    name: string;
    fullPath: string;
    file?: (ok: (f: File) => void, err: (e: unknown) => void) => void;
    createReader?: () => { readEntries: (ok: (es: Entry[]) => void, err: (e: unknown) => void) => void };
  };
  const roots: Entry[] = [];
  for (const item of [...dt.items]) {
    const e = (item as DataTransferItem & { webkitGetAsEntry?: () => Entry | null }).webkitGetAsEntry?.();
    if (e) roots.push(e);
  }
  if (!roots.length) return fromFileList(dt.files);
  const out: GameFile[] = [];
  const walk = async (e: Entry): Promise<void> => {
    if (e.isFile && e.file) {
      const f = await new Promise<File>((ok, err) => e.file!(ok, err));
      out.push({ path: e.fullPath.replace(/^\//, ""), blob: f, modified: f.lastModified || undefined });
    } else if (e.isDirectory && e.createReader) {
      const reader = e.createReader();
      for (;;) {
        const batch = await new Promise<Entry[]>((ok, err) => reader.readEntries(ok, err));
        if (!batch.length) break;
        for (const c of batch) await walk(c);
      }
    }
  };
  for (const r of roots) await walk(r);
  return out;
}

export function formatSize(n: number): string {
  if (n >= 1 << 20) return `${(n / (1 << 20)).toFixed(1)} MB`;
  if (n >= 1 << 10) return `${(n / (1 << 10)).toFixed(1)} KB`;
  return `${n} B`;
}
