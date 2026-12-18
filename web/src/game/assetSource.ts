/**
 * Find a game file by name for the studio tabs, from what the player already
 * gave the Game tab, so a tab can open the right sprite sheet on its own:
 *
 *   1. the active profile's changed files (what the game would use),
 *   2. the Game tab's remembered files, loose,
 *   3. inside the remembered DUNE.DAT (only the index and that entry are read),
 *   4. an optional fallback (the dev server's repo gamedata/).
 *
 * Nothing here writes; everything stays in the browser.
 */
import { DAT_HEADER_SIZE, parseDat } from "../codecs/dat";
import { keyOf, type GameFileSet } from "./files";
import { ORIGINAL, profileOverrides } from "./profiles";
import { loadGameFiles, loadProfiles } from "./store";

export interface FoundAsset {
  bytes: Uint8Array;
  /** where it came from, for the UI */
  source: string;
}

const PROFILE_KEY = "redune.game.profile";

function activeProfileId(): string {
  try {
    const v = localStorage.getItem(PROFILE_KEY);
    return v ? (JSON.parse(v).id as string) || ORIGINAL : ORIGINAL;
  } catch {
    return ORIGINAL;
  }
}

const bytesOf = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

export interface AssetSource {
  find(name: string): Promise<FoundAsset | null>;
}

/**
 * A source that reads the stores once and remembers them (make a new one when
 * the files may have changed, e.g. each time a tab opens).
 */
export function createAssetSource(fallback?: (name: string) => Promise<Uint8Array | null>): AssetSource {
  return assetSourceOver(async () => {
    const id = activeProfileId();
    let profile: GameFileSet = new Map();
    let profileName = "";
    if (id !== ORIGINAL) {
      const p = (await loadProfiles().catch(() => [])).find((x) => x.id === id);
      if (p) {
        profile = profileOverrides(p);
        profileName = p.name;
      }
    }
    const base = await loadGameFiles().catch(() => null);
    return { profile, profileName, base };
  }, fallback);
}

interface Stores {
  profile: GameFileSet;
  profileName: string;
  base: GameFileSet | null;
}

/**
 * The same lookup over file sets the caller already has in memory (the Game
 * tab's own files and its active profile), read once.
 */
export function assetSourceOver(load: () => Promise<Stores> | Stores, fallback?: (name: string) => Promise<Uint8Array | null>): AssetSource {
  let ready: Promise<Stores> | null = null;
  let datIndex: Promise<Map<string, { offset: number; size: number }> | null> | null = null;
  const stores = () => (ready ??= Promise.resolve(load()));

  const index = (dat: Blob) =>
    (datIndex ??= (async () => {
      try {
        const head = await bytesOf(dat.slice(0, DAT_HEADER_SIZE));
        const parsed = parseDat(head);
        return new Map(parsed.entries.map((e) => [keyOf(e.name), { offset: e.offset, size: e.size }]));
      } catch {
        return null;
      }
    })());

  return {
    async find(name) {
      const key = keyOf(name);
      const { profile, profileName, base } = await stores();
      const mod = profile.get(key);
      if (mod) return { bytes: await bytesOf(mod.blob), source: `profile “${profileName}”` };
      const loose = base?.get(key);
      if (loose) return { bytes: await bytesOf(loose.blob), source: "your game files" };
      const dat = base?.get("DUNE.DAT");
      if (dat) {
        const e = (await index(dat.blob))?.get(key);
        if (e && e.size > 0) return { bytes: await bytesOf(dat.blob.slice(e.offset, e.offset + e.size)), source: "your DUNE.DAT" };
      }
      const b = fallback ? await fallback(name).catch(() => null) : null;
      if (b) return { bytes: b, source: "repo gamedata" };
      return null;
    },
  };
}
