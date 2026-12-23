/**
 * A problem report from the Game tab (ui/ProblemReport.tsx): one .zip with
 * everything needed to see what went wrong and to be there again. It's made
 * on the player's own computer and saved there; nothing is sent anywhere.
 *
 *   REPORT.TXT     what the player wrote, where they were, what happened before
 *   REPORT.JSON    the same for a program (`ProblemReport`)
 *   SCREEN.PNG     the screen as it was, with everything we draw over the game
 *   GAME.PNG       the game's own 320×200 picture under it
 *   FRAMES.BIN     the game's last frames (frameTrail.ts), with what we showed
 *   NOW.SAV        the game's memory at that moment, as a save (liveSave.ts)
 *   MEMORY.BIN     its whole data segment
 *   SAVES/…        the newest saves
 *   PROFILE/…      the profile's small settings (WORLD/, character spots); its
 *                  pictures are only listed
 *
 * `npm run report -- <file.zip>` (tools/report.ts) opens one.
 */
import { type GameFile, keyOf, readZip, saveClock, writeZipPacked } from "./files";
import { type TrailCopy, writeTrail } from "./frameTrail";
import type { LiveSave } from "./liveSave";
import type { LogLine } from "./gameLog";

export const REPORT_FORMAT = "redune-report";
export const REPORT_VERSION = 1;
const JSON_NAME = "REPORT.JSON";
/** How many saves go in, and how big a settings file may be. */
export const REPORT_SAVES = 4;
const SETTINGS_MOST = 64 << 10;

/** Which ReDune it is: written by vite.config.ts from git, or null. */
export interface BuildInfo {
  commit: string;
  date?: string;
  branch?: string;
  /** files changed since that commit */
  changed?: number;
}

export interface ProblemReport {
  format: typeof REPORT_FORMAT;
  version: number;
  /** when (ISO, UTC), and the player's own clock */
  at: string;
  local: string;
  /** the same moment on the frames' clock (FRAMES.BIN's `t`) */
  clock: number;
  /** in the player's words */
  text: string;
  /** the frame they pointed at: its number in FRAMES.BIN, and how long before the report (ms); null: what was on the screen */
  moment: { frame: number; before: number } | null;
  build: BuildInfo | null;
  browser: Record<string, unknown>;
  /** the emulator: running or not, the EXE, its arguments, which files */
  game: Record<string, unknown>;
  settings: Record<string, unknown>;
  profile: { name: string; files: { path: string; size: number }[] } | null;
  /** which HD pictures were known and shown */
  hd: Record<string, unknown>;
  /** what the live link knew: where you are, what's open (GameLive) */
  live: Record<string, unknown> | null;
  /** NOW.SAV: where its map and its book are from */
  now: { map: LiveSave["map"]; book: LiveSave["book"] } | null;
  saves: { name: string; written: string | null; day?: number; hour?: number }[];
  /** the page's own notes in this browser (quests done, what's folded) */
  storage: Record<string, string>;
  log: LogLine[];
  /** what couldn't be had, and why */
  missing: string[];
}

/** What goes into a report besides the words. */
export interface ReportParts {
  screen: Uint8Array | null;
  game: Uint8Array | null;
  trail: TrailCopy;
  live: LiveSave | null;
  saves: GameFile[];
  profile: GameFile[];
}

/** The newest saves (by when they were written; undated ones last), at most REPORT_SAVES. */
export function newestSaves(files: Iterable<GameFile>): GameFile[] {
  return [...files]
    .filter((f) => /^[^/]+\.SAV$/i.test(f.path.replace(/\\/g, "/")))
    .sort((a, b) => (b.modified ?? 0) - (a.modified ?? 0) || a.path.localeCompare(b.path))
    .slice(0, REPORT_SAVES);
}
export async function describeSaves(saves: readonly GameFile[]): Promise<ProblemReport["saves"]> {
  return Promise.all(
    saves.map(async (f) => {
      const clock = await saveClock(f.blob).catch(() => null);
      return { name: keyOf(f.path), written: f.modified ? new Date(f.modified).toISOString() : null, ...(clock ?? {}) };
    }),
  );
}

/** The page's own notes: only ours, and none that's big (no saves, no pictures). */
export function ourStorage(store: Pick<Storage, "length" | "key" | "getItem"> | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!store) return out;
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (!k || !k.startsWith("redune.")) continue;
    const v = store.getItem(k) ?? "";
    out[k] = v.length > 20_000 ? `(${v.length} characters, left out)` : v;
  }
  return out;
}

const pad = (n: number) => String(n).padStart(2, "0");
/** "2026-12-23 14:05:09", on this computer's clock */
export const localStamp = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const reportName = (r: Pick<ProblemReport, "local">) => `redune-report-${r.local.replace(" ", "-").replace(/:/g, "")}.zip`;

const show = (v: unknown): string => (v === null || v === undefined ? "-" : typeof v === "string" ? v : JSON.stringify(v));
const lines = (o: Record<string, unknown> | null, skip: string[] = []) =>
  Object.entries(o ?? {})
    .filter(([k, v]) => !skip.includes(k) && v !== undefined)
    .map(([k, v]) => `  ${k}: ${show(v)}`);

const fromWords = (what: string, from: LiveSave["map"]) => (from === "memory" ? `${what} as it was` : from === "save" ? `${what} from the newest save` : `${what} couldn't be read (it's empty)`);

/** The report to read. */
export function reportText(r: ProblemReport): string {
  const at = Date.parse(r.at);
  const ago = (t: number) => {
    const s = Math.max(0, Math.round((at - t) / 1000));
    return s < 100 ? `${s} s before` : `${Math.round(s / 60)} min before`;
  };
  const b = r.build;
  return [
    `ReDune problem report, ${r.local}`,
    "",
    r.text.trim() || "(no words)",
    "",
    r.moment ? `It went wrong ${(r.moment.before / 1000).toFixed(1)} s before (frame ${r.moment.frame} of FRAMES.BIN).` : "It's what was on the screen (SCREEN.PNG).",
    b ? `ReDune ${b.commit}${b.branch ? ` (${b.branch})` : ""}${b.date ? `, ${b.date}` : ""}${b.changed ? `, ${b.changed} files changed since` : ""}` : "ReDune: version not known",
    "",
    "Where:",
    ...(r.live ? lines(r.live, ["page"]) : ["  no live link to the game"]),
    ...pageWords(r.live?.page),
    ...(r.now ? [`  NOW.SAV: ${fromWords("the map", r.now.map)}, ${fromWords("the book", r.now.book)}`] : []),
    "",
    "HD pictures:",
    ...lines(r.hd, ["rooms"]),
    `  profile: ${r.profile ? `${r.profile.name} (${r.profile.files.length} files)` : "original game"}`,
    "",
    "The game:",
    ...lines(r.game),
    ...lines(r.settings),
    `  saves: ${r.saves.map((s) => `${s.name}${s.day !== undefined ? ` day ${s.day}, hour ${s.hour}` : ""}`).join("; ") || "none"}`,
    "",
    "The browser:",
    ...lines(r.browser),
    ...(r.missing.length ? ["", "Couldn't be had:", ...r.missing.map((m) => `  ${m}`)] : []),
    "",
    "What happened before:",
    ...(r.log.length ? r.log.map((l) => `  ${ago(l.until ?? l.at)}${l.times ? ` (${l.times}×)` : ""}: ${l.bad ? "!! " : ""}${l.what}`) : ["  nothing noted"]),
    "",
  ].join("\n");
}

/** Our page that was open over the game: its last words and its choices. */
function pageWords(page: unknown): string[] {
  const p = page as { meeting?: string; station?: string; lines?: string[]; choices?: string[] } | null | undefined;
  if (!p) return [];
  return [`  open: ${p.station ? `the old station, ${p.station}` : `a meeting, ${p.meeting}`}`, ...(p.lines?.length ? [`    “${p.lines[p.lines.length - 1]}”`] : []), ...(p.choices ?? []).map((c) => `    - ${c}`)];
}

/** Small settings of the profile: what's in WORLD/ and the .JSON files next to its pictures. */
export const isProfileSetting = (path: string) => /^(WORLD\/.+|HD\/.+)\.JSON$/.test(keyOf(path));

export async function packReport(r: ProblemReport, p: ReportParts): Promise<Blob> {
  const enc = new TextEncoder();
  const bytes = async (f: GameFile) => new Uint8Array(await f.blob.arrayBuffer());
  const out: { path: string; data: Uint8Array }[] = [
    { path: "REPORT.TXT", data: enc.encode(reportText(r)) },
    { path: JSON_NAME, data: enc.encode(JSON.stringify(r, null, 1)) },
  ];
  if (p.screen) out.push({ path: "SCREEN.PNG", data: p.screen });
  if (p.game) out.push({ path: "GAME.PNG", data: p.game });
  if (p.trail.shots.length) out.push({ path: "FRAMES.BIN", data: writeTrail(p.trail) });
  if (p.live) out.push({ path: "NOW.SAV", data: p.live.save }, { path: "MEMORY.BIN", data: p.live.ds });
  for (const f of p.saves) out.push({ path: `SAVES/${keyOf(f.path)}`, data: await bytes(f) });
  for (const f of p.profile) if (isProfileSetting(f.path) && f.blob.size <= SETTINGS_MOST) out.push({ path: `PROFILE/${keyOf(f.path)}`, data: await bytes(f) });
  return writeZipPacked(out);
}

/** Open one: the report and its files by name. */
export async function openReport(zip: Blob): Promise<{ report: ProblemReport; files: Map<string, Uint8Array> }> {
  const files = new Map<string, Uint8Array>();
  for (const f of await readZip(zip)) files.set(keyOf(f.path), new Uint8Array(await f.blob.arrayBuffer()));
  const j = files.get(JSON_NAME);
  const report = j ? (JSON.parse(new TextDecoder().decode(j)) as ProblemReport) : null;
  if (report?.format !== REPORT_FORMAT) throw new Error("not a ReDune problem report");
  if (report.version > REPORT_VERSION) throw new Error(`this report is from a newer ReDune (version ${report.version})`);
  return { report, files };
}
