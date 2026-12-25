/**
 * The repo's packs/ as the dev server lists them (`npm run dev` only; a
 * production build has none), shared by the profile bar and the Game tab, and
 * saving a profile into one (vite.config.ts writes it, see game/packFiles.ts).
 */
import { useSyncExternalStore } from "react";
import type { Profile } from "../game/profiles";
import type { PackFileIn } from "../game/packFiles";

export interface RepoPack {
  /** The folder under packs/. */
  name: string;
  /** The name in its REDUNE-PROFILE.JSON. */
  title?: string;
  files: { path: string; size: number }[];
}

interface State {
  /** The dev server answers (so packs can be loaded and saved). */
  available: boolean;
  packs: RepoPack[];
}

let state: State = { available: false, packs: [] };
const subs = new Set<() => void>();
let started = false;

export async function refreshRepoPacks(): Promise<void> {
  try {
    const r = await fetch("packs/__index.json", { cache: "no-store" });
    const list = r.ok && (r.headers.get("content-type") || "").includes("json") ? ((await r.json()) as RepoPack[]) : null;
    state = list ? { available: true, packs: list } : { available: false, packs: [] };
  } catch {
    state = { available: false, packs: [] };
  }
  subs.forEach((f) => f());
}

/** (`ask` false: there is no dev server to ask, src/player/) */
export function useRepoPacks(ask = true): State {
  if (ask && !started) {
    started = true;
    void refreshRepoPacks();
  }
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => state,
  );
}

function toBase64(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

export interface PackSaved {
  dir: string;
  created: boolean;
  written: string[];
  removed: string[];
  untouched: string[];
}

/** Write a profile's files into packs/<folder>/ (replacing what an earlier save put there). */
export async function saveToRepoPack(p: Profile, folder: string): Promise<PackSaved> {
  const files: PackFileIn[] = [];
  for (const f of p.files) files.push({ path: f.path.replace(/\\/g, "/"), from: f.from, updated: f.updated, data: toBase64(new Uint8Array(await f.blob.arrayBuffer())) });
  const r = await fetch("packs/__save", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ pack: folder, name: p.name, files }),
  });
  const out = await r.json().catch(() => ({ error: `HTTP ${r.status}` }));
  if (!r.ok) throw new Error(out.error || `HTTP ${r.status}`);
  void refreshRepoPacks();
  return out as PackSaved;
}
