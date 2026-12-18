/**
 * On-device storage for the Game tab (IndexedDB): the player's game files
 * (optional, so the next visit can start without picking the folder again)
 * and their profiles (named sets of changed files, see profiles.ts). Every
 * call fails soft: the game works without storage.
 */
import type { GameFile, GameFileSet } from "./files";
import { keyOf } from "./files";
import type { Profile } from "./profiles";

const DB = "redune-game";
const FILES = "files";
const PROFILES = "profiles";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, err) => {
    const req = indexedDB.open(DB, 2);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FILES)) db.createObjectStore(FILES, { keyPath: "key" });
      if (!db.objectStoreNames.contains(PROFILES)) db.createObjectStore(PROFILES, { keyPath: "id" });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => err(req.error);
  });
}

function tx<T>(store: string, mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((ok, err) => {
        const t = db.transaction(store, mode);
        const req = run(t.objectStore(store));
        t.oncomplete = () => {
          db.close();
          ok(req ? req.result : undefined);
        };
        t.onerror = t.onabort = () => {
          db.close();
          err(t.error);
        };
      }),
  );
}

let askedPersist = false;
/** Ask once that the browser not evict the cache when space runs low. */
function askPersist() {
  if (askedPersist) return;
  askedPersist = true;
  navigator.storage?.persist?.().catch(() => {});
}

// ---- game files ------------------------------------------------------------

/** Replace the whole cache with this set. */
export async function saveGameFiles(set: GameFileSet): Promise<boolean> {
  askPersist();
  try {
    await tx(FILES, "readwrite", (s) => {
      s.clear();
      for (const f of set.values()) s.put({ key: keyOf(f.path), path: f.path, blob: f.blob });
    });
    return true;
  } catch {
    return false;
  }
}

/** Add or replace files in the cache (one transaction for the whole list). */
export async function putGameFiles(list: GameFile[]): Promise<boolean> {
  if (!list.length) return true;
  askPersist();
  try {
    await tx(FILES, "readwrite", (s) => {
      for (const f of list) s.put({ key: keyOf(f.path), path: f.path, blob: f.blob });
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteGameFile(key: string): Promise<void> {
  try {
    await tx(FILES, "readwrite", (s) => {
      s.delete(key);
    });
  } catch {
    /* not cached */
  }
}

export async function loadGameFiles(): Promise<GameFileSet | null> {
  try {
    const rows = (await tx<{ key: string; path: string; blob: Blob }[]>(FILES, "readonly", (s) => s.getAll())) || [];
    if (!rows.length) return null;
    return new Map(rows.map((r) => [r.key, { path: r.path, blob: r.blob }]));
  } catch {
    return null;
  }
}

export async function clearGameFiles(): Promise<void> {
  try {
    await tx(FILES, "readwrite", (s) => {
      s.clear();
    });
  } catch {
    /* nothing cached */
  }
}

// ---- profiles --------------------------------------------------------------

export async function loadProfiles(): Promise<Profile[]> {
  try {
    const rows = (await tx<Profile[]>(PROFILES, "readonly", (s) => s.getAll())) || [];
    return rows.sort((a, b) => a.created - b.created);
  } catch {
    return [];
  }
}

export async function putProfile(p: Profile): Promise<boolean> {
  askPersist();
  try {
    await tx(PROFILES, "readwrite", (s) => {
      s.put(p);
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteProfile(id: string): Promise<void> {
  try {
    await tx(PROFILES, "readwrite", (s) => {
      s.delete(id);
    });
  } catch {
    /* already gone */
  }
}
