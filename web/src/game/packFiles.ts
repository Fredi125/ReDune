/**
 * Saving a profile into the repo's packs/<folder>/ (under `npm run dev`): the
 * profile bar sends the files, the dev server (vite.config.ts) writes them.
 * This file holds the part both sides agree on, with no file-system access,
 * so the tests can check it: which names are allowed, which files are
 * written, which old ones go, and the new REDUNE-PROFILE.JSON.
 */

export const PACK_MANIFEST = "REDUNE-PROFILE.JSON";

/** A pack folder name: letters, digits, `_ . -`, not starting with a dot. */
export const PACK_NAME_RE = /^[A-Za-z0-9_][\w.-]{0,59}$/;

/** Deepest path a pack file may have (HD/ROOM/PALACE/0X61.PNG is 4). */
export const PACK_MAX_DEPTH = 5;

/** A relative path inside a pack: plain segments, no `..`, not the manifest. */
export function packPathOk(path: string): boolean {
  if (typeof path !== "string" || !path || path.length > 200) return false;
  const parts = path.split("/");
  if (parts.length > PACK_MAX_DEPTH) return false;
  if (!parts.every((p) => /^[\w@().-]+$/.test(p) && !/^\.+$/.test(p))) return false;
  return path.toUpperCase() !== PACK_MANIFEST;
}

export interface PackFileIn {
  path: string;
  from?: string;
  /** ms since 1970 or an ISO date. */
  updated?: number | string;
  /** The file's bytes, base64. */
  data: string;
}

export interface PackSaveRequest {
  pack: string;
  /** The profile's name, written into the manifest. */
  name: string;
  files: PackFileIn[];
}

export interface PackPlan {
  write: { path: string; data: string }[];
  /** Old files to delete: listed by the old manifest, or another format of a picture being written. */
  remove: string[];
  /** Files in the folder this save leaves alone (not ours, not replaced). */
  untouched: string[];
  manifest: string;
}

const key = (p: string) => p.toUpperCase();
const stem = (p: string) => key(p).replace(/\.[^./]*$/, "");

/** A profile loaded twice gets " 2", " 3"… (uniqueName): the name without it. */
const unnumbered = (name: string) => name.trim().replace(/ \d+$/, "");

/**
 * Work out a save. `oldManifest` is the folder's REDUNE-PROFILE.JSON (null if
 * none), `existing` the files in the folder now (relative paths). Notes the
 * old manifest had for files that stay are kept.
 */
export function planPackSave(req: unknown, oldManifest: string | null, existing: string[]): PackPlan | { error: string } {
  const r = req as Partial<PackSaveRequest> | null;
  if (!r || typeof r !== "object") return { error: "no request" };
  if (typeof r.pack !== "string" || !PACK_NAME_RE.test(r.pack)) return { error: "folder name: letters, digits, _ . - only" };
  if (!Array.isArray(r.files) || !r.files.length) return { error: "the profile has no files" };
  const seen = new Set<string>();
  for (const f of r.files) {
    if (!f || !packPathOk(f.path) || typeof f.data !== "string") return { error: `bad file ${f && f.path}` };
    if (seen.has(key(f.path))) return { error: `${f.path} twice` };
    seen.add(key(f.path));
  }
  let old: { name?: string; files?: { path?: string; note?: string }[] } = {};
  if (oldManifest)
    try {
      old = JSON.parse(oldManifest) || {};
    } catch {
      old = {};
    }
  const oldFiles = Array.isArray(old.files) ? old.files.filter((f) => f && typeof f.path === "string") : [];
  const listed = new Set(oldFiles.map((f) => key(f.path!)));
  const notes = new Map(oldFiles.filter((f) => typeof f.note === "string").map((f) => [key(f.path!), f.note!]));
  const stems = new Set(r.files.map((f) => stem(f.path)));
  const remove: string[] = [];
  const untouched: string[] = [];
  for (const p of existing) {
    if (key(p) === PACK_MANIFEST || seen.has(key(p))) continue;
    if (listed.has(key(p)) || stems.has(stem(p))) remove.push(p);
    else untouched.push(p);
  }
  const toIso = (u: number | string | undefined) => {
    const d = new Date(u ?? Date.now());
    return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
  };
  // The pack's own name stays when this profile is that pack loaded again ("Remastered 2").
  const asked = (typeof r.name === "string" && r.name.trim()) || r.pack;
  const oldName = typeof old.name === "string" ? old.name.trim() : "";
  const name = oldName && unnumbered(asked).toLowerCase() === oldName.toLowerCase() ? oldName : asked.trim();
  const manifest = {
    format: "redune-profile",
    version: 1,
    name,
    files: r.files.map((f) => ({
      path: f.path,
      ...(f.from ? { from: f.from } : {}),
      updated: toIso(f.updated),
      ...(notes.has(key(f.path)) ? { note: notes.get(key(f.path)) } : {}),
    })),
  };
  return {
    write: r.files.map((f) => ({ path: f.path, data: f.data })),
    remove,
    untouched,
    manifest: JSON.stringify(manifest, null, 2) + "\n",
  };
}

/** A folder name for a profile: the pack it was loaded from if one has its name, else made from the name. */
export function defaultPackFolder(profileName: string, packs: { name: string; title?: string }[]): string {
  const names = [profileName.trim().toLowerCase(), unnumbered(profileName).toLowerCase()];
  const same = names.map((t) => packs.find((p) => (p.title || "").trim().toLowerCase() === t || p.name.toLowerCase() === t)).find(Boolean);
  if (same) return same.name;
  const slug = names[0]
    .replace(/\s+/g, "-")
    .replace(/[^\w.-]+/g, "")
    .replace(/^[.-]+/, "")
    .slice(0, 60);
  return slug || "my-pack";
}
