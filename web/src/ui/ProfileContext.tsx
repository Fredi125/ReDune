/**
 * Game profiles for the whole app: the profile bar at the top of every tab and
 * the Game tab's Profile panel share this one store.
 *
 * A profile is a named set of changed files layered over the player's own
 * (never-changed) game files; "Original game" is no profile. Profiles live in
 * IndexedDB whatever the Game tab's "keep my files" box says: they are the
 * player's own work. The active one is remembered in localStorage, where the
 * studio tabs' asset lookup (game/assetSource.ts) also reads it.
 */
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { keyOf } from "../game/files";
import {
  ORIGINAL,
  exportProfileZip,
  importProfileEntries,
  importProfileZip,
  newProfile,
  revertFile,
  safeFileName,
  uniqueName,
  upsertFiles,
  type ImportedProfile,
  type Profile,
} from "../game/profiles";
import { deleteProfile, loadProfiles, putProfile } from "../game/store";
import { downloadBytes } from "./shared";

export const PROFILE_KEY = "redune.game.profile";

function readActive(): string {
  try {
    const v = localStorage.getItem(PROFILE_KEY);
    return v ? (JSON.parse(v).id as string) || ORIGINAL : ORIGINAL;
  } catch {
    return ORIGINAL;
  }
}
function writeActive(id: string) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ id }));
  } catch {
    /* private mode */
  }
}

export interface ProfileApi {
  profiles: Profile[];
  activeId: string;
  /** null = "Original game". */
  active: Profile | null;
  /** Changes whenever the active profile or its files change, so tabs re-read their files. */
  rev: number;
  /** The last thing that happened to profiles, for the Game tab's panel and the bar. */
  note: string;
  setNote(s: string): void;
  /** Why switching profiles is blocked right now (the game is running), or null. */
  locked: string | null;
  setLocked(reason: string | null): void;
  select(id: string): void;
  create(name?: string): Profile;
  duplicate(): Profile | null;
  rename(name: string): void;
  /** Delete the active profile (back to Original game). */
  removeActive(): void;
  /** Put files in the active profile, or in a new one when on Original game. */
  addFiles(list: { path: string; blob: Blob }[], from?: string): Promise<{ profile: Profile; created: boolean } | null>;
  revert(key: string): void;
  importZip(zip: Blob, fileName: string): Promise<Profile | null>;
  importEntries(entries: { path: string; blob: Blob }[], name: string): Promise<Profile | null>;
  share(): Promise<void>;
}

const Ctx = createContext<ProfileApi | null>(null);

export function useProfiles(): ProfileApi {
  const c = useContext(Ctx);
  if (!c) throw new Error("useProfiles outside ProfileProvider");
  return c;
}

export function ProfileProvider(props: { children: ReactNode }) {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeId, setActiveId] = useState<string>(readActive);
  const [rev, setRev] = useState(0);
  const [note, setNote] = useState("");
  const [locked, setLocked] = useState<string | null>(null);

  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const activeRef = useRef(activeId);
  activeRef.current = activeId;
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  const ready = useRef<Promise<void>>(Promise.resolve());

  const commit = (all: Profile[]) => {
    profilesRef.current = all;
    setProfiles(all);
    setRev((r) => r + 1);
  };
  const select = (id: string) => {
    activeRef.current = id;
    setActiveId(id);
    writeActive(id);
    setRev((r) => r + 1);
  };
  /** Writes go one after another, so a later version can't be overtaken. */
  const persist = (p: Profile) => {
    saveChain.current = saveChain.current
      .then(() => putProfile(p))
      .then((ok) => {
        if (!ok) setNote("This browser couldn't store the profile (storage full or private mode); it lasts until you close the page.");
      });
  };
  const forget = (id: string) => {
    saveChain.current = saveChain.current.then(() => deleteProfile(id));
  };
  const taken = () => profilesRef.current.map((p) => p.name);
  const current = () => profilesRef.current.find((x) => x.id === activeRef.current) || null;

  useEffect(() => {
    ready.current = loadProfiles()
      .catch(() => [] as Profile[])
      .then((list) => {
        const known = new Set(list.map((p) => p.id));
        commit([...list, ...profilesRef.current.filter((p) => !known.has(p.id))]);
        if (activeRef.current !== ORIGINAL && !profilesRef.current.some((p) => p.id === activeRef.current)) select(ORIGINAL);
      });
    // Another browser tab switched profiles: follow it.
    const onStorage = (e: StorageEvent) => {
      if (e.key === PROFILE_KEY) {
        const id = readActive();
        if (id !== activeRef.current) {
          activeRef.current = id;
          setActiveId(id);
          setRev((r) => r + 1);
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const adopt = (imp: ImportedProfile, label: string): Profile | null => {
    const skipped = imp.skipped.length ? ` (${imp.skipped.length} file${imp.skipped.length === 1 ? "" : "s"} that aren't game files skipped)` : "";
    if (!imp.files.length) {
      setNote(`${label} has no game files or HD pictures in it${skipped}.`);
      return null;
    }
    const p = newProfile(uniqueName(taken(), imp.name), imp.files);
    commit([...profilesRef.current, p]);
    select(p.id);
    persist(p);
    setNote(`Loaded “${p.name}”: ${p.files.length} changed file${p.files.length === 1 ? "" : "s"}${skipped}. It's now the active profile.`);
    return p;
  };

  const api: ProfileApi = {
    profiles,
    activeId,
    active: profiles.find((p) => p.id === activeId) || null,
    rev,
    note,
    setNote,
    locked,
    setLocked,
    select,
    create(name = "My profile") {
      const p = newProfile(uniqueName(taken(), name));
      commit([...profilesRef.current, p]);
      select(p.id);
      persist(p);
      setNote(`Created “${p.name}”. Files you send with “▶ Use in game” go into it.`);
      return p;
    },
    duplicate() {
      const cur = current();
      if (!cur) return null;
      const p = newProfile(uniqueName(taken(), `${cur.name} copy`), cur.files);
      commit([...profilesRef.current, p]);
      select(p.id);
      persist(p);
      setNote(`“${p.name}” is a copy of “${cur.name}”; change it without touching the original profile.`);
      return p;
    },
    rename(name) {
      const cur = current();
      const n = name.trim().slice(0, 60);
      if (!cur || !n || n === cur.name) return;
      const p = { ...cur, name: uniqueName(taken().filter((x) => x !== cur.name), n), updated: Date.now() };
      commit(profilesRef.current.map((x) => (x.id === p.id ? p : x)));
      persist(p);
    },
    removeActive() {
      const cur = current();
      if (!cur) return;
      commit(profilesRef.current.filter((x) => x.id !== cur.id));
      forget(cur.id);
      select(ORIGINAL);
      setNote(`Deleted “${cur.name}”. You're on the original game.`);
    },
    async addFiles(list, from) {
      if (!list.length) return null;
      await ready.current;
      const now = Date.now();
      let p = current();
      const created = !p;
      if (!p) p = newProfile(uniqueName(taken(), "My changes"), [], now);
      const next = upsertFiles(p, list.map((f) => ({ path: f.path.replace(/\\/g, "/").toUpperCase(), blob: f.blob, from, updated: now })), now);
      commit(created ? [...profilesRef.current, next] : profilesRef.current.map((x) => (x.id === next.id ? next : x)));
      if (created) select(next.id);
      persist(next);
      return { profile: next, created };
    },
    revert(key) {
      const cur = current();
      if (!cur) return;
      const f = cur.files.find((x) => keyOf(x.path) === key);
      const p = revertFile(cur, key);
      commit(profilesRef.current.map((x) => (x.id === p.id ? p : x)));
      persist(p);
      setNote(`${f?.path || key} is back to the original in “${p.name}”.`);
    },
    async importZip(zip, fileName) {
      try {
        await ready.current;
        return adopt(await importProfileZip(zip, fileName.replace(/\.zip$/i, "")), fileName);
      } catch (e) {
        setNote(`Couldn't read ${fileName}: ${e instanceof Error ? e.message : e}`);
        return null;
      }
    },
    async importEntries(entries, name) {
      try {
        await ready.current;
        return adopt(await importProfileEntries(entries, name), name);
      } catch (e) {
        setNote(`Couldn't load ${name}: ${e instanceof Error ? e.message : e}`);
        return null;
      }
    },
    async share() {
      const cur = current();
      if (!cur) return;
      const zip = await exportProfileZip(cur);
      downloadBytes(`${safeFileName(cur.name)}.zip`, new Uint8Array(await zip.arrayBuffer()));
    },
  };
  // The methods read the refs, so the memoised object stays right between changes.
  const value = useMemo(() => api, [profiles, activeId, rev, note, locked]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Ctx.Provider value={value}>{props.children}</Ctx.Provider>;
}
