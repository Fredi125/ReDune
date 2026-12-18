/**
 * Optional on-device cache of the player's game files (IndexedDB), so the next
 * visit can start the game without picking the folder again. Purely a
 * convenience: every call fails soft and the game works without it.
 */
import type { GameFile, GameFileSet } from "./files";
import { keyOf } from "./files";

const DB = "redune-game";
const STORE = "files";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, err) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "key" });
    req.onsuccess = () => ok(req.result);
    req.onerror = () => err(req.error);
  });
}

function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return open().then(
    (db) =>
      new Promise<T | undefined>((ok, err) => {
        const t = db.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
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

/** Replace the whole cache with this set. */
export async function saveGameFiles(set: GameFileSet): Promise<boolean> {
  askPersist();
  try {
    await tx("readwrite", (s) => {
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
    await tx("readwrite", (s) => {
      for (const f of list) s.put({ key: keyOf(f.path), path: f.path, blob: f.blob });
    });
    return true;
  } catch {
    return false;
  }
}

export async function deleteGameFile(key: string): Promise<void> {
  try {
    await tx("readwrite", (s) => {
      s.delete(key);
    });
  } catch {
    /* not cached */
  }
}

export async function loadGameFiles(): Promise<GameFileSet | null> {
  try {
    const rows = (await tx<{ key: string; path: string; blob: Blob }[]>("readonly", (s) => s.getAll())) || [];
    if (!rows.length) return null;
    return new Map(rows.map((r) => [r.key, { path: r.path, blob: r.blob }]));
  } catch {
    return null;
  }
}

export async function clearGameFiles(): Promise<void> {
  try {
    await tx("readwrite", (s) => {
      s.clear();
    });
  } catch {
    /* nothing cached */
  }
}
