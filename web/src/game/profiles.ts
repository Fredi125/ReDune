/**
 * Game profiles: named sets of changed game files layered over the player's
 * own files when the game starts. "Original game" is no profile at all, so it
 * always plays the files exactly as they are; switching back to it is the
 * revert. A profile can be shared as a .zip (only its changed files plus a
 * small manifest), and imported back the same way.
 */
import { isGameResource, keyOf, readZip, writeZip, type GameFileSet } from "./files";
import { parseHdPath, pictureLight } from "./hdOverlay";
import { parseCharPath, parseSpotsPath } from "./hdChars";
import { isVoicePath } from "./resources";

export const ORIGINAL = "original";
export const MANIFEST = "REDUNE-PROFILE.JSON";

export interface ProfileFile {
  path: string;
  blob: Blob;
  /** Studio tab it came from (for "edit again"), if known. */
  from?: string;
  updated: number;
}

export interface Profile {
  id: string;
  name: string;
  created: number;
  updated: number;
  files: ProfileFile[];
}

let seq = 0;
export function newProfile(name: string, files: ProfileFile[] = [], now = Date.now()): Profile {
  const id = `p${now.toString(36)}${(seq++).toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return { id, name, created: now, updated: now, files: sortFiles(files) };
}

const sortFiles = (files: ProfileFile[]) => [...files].sort((a, b) => keyOf(a.path).localeCompare(keyOf(b.path)));

/** The files a profile puts over the player's own (none for Original game). */
export function profileOverrides(p: Profile | null | undefined): GameFileSet {
  return new Map((p?.files || []).map((f) => [keyOf(f.path), { path: f.path, blob: f.blob }]));
}

/** Add or replace files (by name, case-insensitive). Returns a new profile. */
export function upsertFiles(p: Profile, files: ProfileFile[], now = Date.now()): Profile {
  const byKey = new Map(p.files.map((f) => [keyOf(f.path), f]));
  for (const f of files) {
    // A room has one HD picture (per light, for views from outside): a new one
    // replaces it whatever its format (.PNG/.WEBP/.JPG).
    const hd = parseHdPath(f.path);
    if (hd)
      for (const [k, old] of byKey) {
        const o = parseHdPath(old.path);
        if (o && o.id === hd.id && pictureLight(o) === pictureLight(hd)) byKey.delete(k);
      }
    // Same for a character's picture.
    const look = parseCharPath(f.path);
    if (look !== null) for (const [k, old] of byKey) if (parseCharPath(old.path) === look) byKey.delete(k);
    byKey.set(keyOf(f.path), f);
  }
  return { ...p, updated: now, files: sortFiles([...byKey.values()]) };
}

/** Drop one changed file, so the original is used again. */
export function revertFile(p: Profile, key: string, now = Date.now()): Profile {
  return { ...p, updated: now, files: p.files.filter((f) => keyOf(f.path) !== key) };
}

/** "My changes", "My changes 2", … avoiding names already taken. */
export function uniqueName(taken: string[], wanted: string): string {
  const low = new Set(taken.map((n) => n.trim().toLowerCase()));
  const base = wanted.trim() || "My profile";
  if (!low.has(base.toLowerCase())) return base;
  for (let i = 2; ; i++) if (!low.has(`${base} ${i}`.toLowerCase())) return `${base} ${i}`;
}

/** A file name that is safe on every OS. */
export const safeFileName = (s: string) => s.replace(/[^\w .()-]+/g, "_").trim().slice(0, 60) || "profile";

/** Pack a profile's changed files (and a manifest) into a .zip. */
export async function exportProfileZip(p: Profile): Promise<Blob> {
  const manifest = {
    format: "redune-profile",
    version: 1,
    name: p.name,
    files: p.files.map((f) => ({ path: f.path, from: f.from, updated: new Date(f.updated).toISOString() })),
  };
  const entries = [{ path: MANIFEST, data: new TextEncoder().encode(JSON.stringify(manifest, null, 2)) }];
  for (const f of p.files) entries.push({ path: f.path.replace(/\\/g, "/"), data: new Uint8Array(await f.blob.arrayBuffer()) });
  return writeZip(entries);
}

export interface ImportedProfile {
  name: string;
  files: ProfileFile[];
  /** Entries that aren't game files (ignored). */
  skipped: string[];
  /** True when the zip carried a ReDune profile manifest. */
  hasManifest: boolean;
}

/**
 * Read a profile .zip: the manifest (if any) gives the name and where each
 * file came from; every entry named like one of the game's own files is
 * taken (a top-level folder is fine), anything else is skipped.
 */
export async function importProfileZip(zip: Blob, fallbackName: string, now = Date.now()): Promise<ImportedProfile> {
  return importProfileEntries(await readZip(zip), fallbackName, now);
}

/**
 * The rebuilt game's own files (Play tab only, never on the game's drive):
 * new places (engine/places.ts), walking in the desert (engine/desert.ts),
 * meetings out there (engine/encounters.ts).
 */
export const WORLD_FILES = ["WORLD/PLACES.JSON", "WORLD/DESERT.JSON", "WORLD/EVENTS.JSON"];
export const isWorldFile = (path: string) => WORLD_FILES.includes(keyOf(path));

/**
 * The other HD folders' files, by the names their own modules read:
 * EVENT (a desert meeting, `BOTANISTS3` for a camp's look: hdEvents.ts),
 * TRAIL (trailClues.ts), VEHICLE (hdVehicles.ts), VILLAGE (a square's picture
 * and its people's spots) and QUEST (the people: hdVillage.ts), PLACE (a new
 * place's rooms: playHd.ts), STATION and CREW (the old testing station
 * and who lives there: hdStation.ts, hdCrew.ts).
 * A kind missing here is lost when a pack is loaded or shared: the test
 * "Packs keep every HD file" builds one of each.
 */
const HD_FOLDER_FILES: RegExp[] = [
  /^HD\/EVENT\/[A-Z]+\d*\.(PNG|JPE?G|WEBP)$/,
  /^HD\/TRAIL\/[A-Z]+_[A-Z]+\.(PNG|JPE?G|WEBP)$/,
  /^HD\/VEHICLE\/(ORNY|HARVESTER)\.(PNG|JPE?G|WEBP)$/,
  /^HD\/VILLAGE\/[A-Z]+\d+\.(PNG|JPE?G|WEBP|JSON)$/,
  /^HD\/QUEST\/[A-Z0-9_]+\.(PNG|JPE?G|WEBP)$/,
  /^HD\/CREW\/[A-Z]+\.(PNG|JPE?G|WEBP)$/,
  /^HD\/PLACE\/[A-Z0-9_]+\/ROOM\d{1,2}(@[0-9A-F]{1,2})?\.(PNG|JPE?G|WEBP|JSON)$/,
  /^HD\/STATION\/[A-Z0-9]+(@[0-9A-F]{1,2})?\.(PNG|JPE?G|WEBP|JSON)$/,
];
/** An HD file the studio uses: a room or view picture, a room's character spots, a character picture, or one of the folders above. */
export const isHdFile = (path: string) =>
  parseHdPath(path) !== null || parseSpotsPath(path) !== null || parseCharPath(path) !== null || HD_FOLDER_FILES.some((re) => re.test(keyOf(path)));

/** The same for files already unpacked (a pack folder picked in the browser, or the repo's packs/). */
export async function importProfileEntries(entries: { path: string; blob: Blob }[], fallbackName: string, now = Date.now()): Promise<ImportedProfile> {
  const man = entries.find((e) => e.path.replace(/\\/g, "/").split("/").pop()!.toUpperCase() === MANIFEST);
  let meta: { name?: string; files?: { path?: string; from?: string }[] } = {};
  if (man) {
    try {
      meta = JSON.parse(await man.blob.text());
    } catch {
      meta = {};
    }
  }
  const fromOf = new Map((meta.files || []).filter((f) => f.path).map((f) => [keyOf(f.path!), f.from]));
  const files: ProfileFile[] = [];
  const skipped: string[] = [];
  for (const e of entries) {
    if (e === man || e.path.endsWith("/")) continue;
    const parts = e.path.replace(/\\/g, "/").split("/").filter(Boolean);
    const last2 = parts.slice(-2).join("/");
    // HD files keep their HD/<FOLDER>/ (ROOM/<SAL>, VIEW, CHAR, PLACE/<NAME>, EVENT, …).
    const hdAt = parts.findIndex((p, i) => p.toUpperCase() === "HD" && isHdFile(parts.slice(i).join("/")));
    // ... and the rebuilt game's files their WORLD/ folder.
    const worldAt = parts.length >= 2 && isWorldFile(last2) ? parts.length - 2 : -1;
    const keepAt = hdAt >= 0 ? hdAt : worldAt;
    const rel = keepAt >= 0 ? parts.slice(keepAt).join("/") : parts.length >= 2 && isVoicePath(last2) ? last2 : parts[parts.length - 1] || "";
    if (keepAt < 0 && !isGameResource(rel)) {
      skipped.push(e.path);
      continue;
    }
    const path = rel.toUpperCase();
    files.push({ path, blob: e.blob, from: fromOf.get(keyOf(path)), updated: now });
  }
  const name = (typeof meta.name === "string" && meta.name.trim()) || fallbackName;
  return { name: name.slice(0, 60), files: sortFiles(files), skipped, hasManifest: !!man };
}
