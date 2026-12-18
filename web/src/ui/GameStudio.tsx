/**
 * Game tab: runs the player's own copy of Dune (CD v3.7) in the browser.
 *
 * DOSBox (WebAssembly, js-dos core) runs DNCDPRG.EXE in a worker; frames go
 * through our WebGL renderer (upscaling filters), audio through a small
 * WebAudio ring buffer, and keyboard/mouse back into the emulator.
 *
 * The player's own files are never changed. Edited files from the Studio go
 * into a profile (profiles.ts) that is layered over them at every start;
 * "Original game" plays the files as they are.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CommandInterface } from "emulators";
import { Panel, Tag, downloadBytes } from "./shared";
import { useIncoming, useOpenIn } from "./routing";
import { detectAssetType, TAB_LABELS, type TabId } from "./detect";
import {
  KEY_CODES,
  SOUND_PRESETS,
  buildDosboxConf,
  checkArgs,
  mouseButton,
  pointerToDos,
  type AspectMode,
  type CyclesSetting,
} from "../game/config";
import {
  checkGameFiles,
  collectGameFiles,
  exeVersion,
  formatSize,
  fromDataTransfer,
  hideDatEntries,
  isGameResource,
  fromFileList,
  keyOf,
  readZip,
  sha256Hex,
  type GameFile,
  type GameFileSet,
} from "../game/files";
import { bootDos, findFiles } from "../game/emulator";
import { isVoicePath } from "../game/resources";
import { FILTERS, GameRenderer, type FilterId, type FrameOverlay } from "../game/renderer";
import { buildMask, findRoom, isHdPath, ROOM_H, ROOM_W, SCREEN_H, type Plate } from "../game/hdOverlay";
import { loadHdRooms, type HdRoomsLoaded } from "../game/hdRooms";
import { assetSourceOver } from "../game/assetSource";
import { DosAudio } from "../game/audio";
import {
  clearGameFiles,
  deleteGameFile,
  deleteProfile,
  loadGameFiles,
  loadProfiles,
  putGameFiles,
  putProfile,
  saveGameFiles,
} from "../game/store";
import {
  MANIFEST,
  ORIGINAL,
  exportProfileZip,
  importProfileZip,
  newProfile,
  profileOverrides,
  revertFile,
  safeFileName,
  uniqueName,
  upsertFiles,
  type Profile,
} from "../game/profiles";

type RunState = "idle" | "booting" | "running" | "paused";

interface Settings {
  filter: FilterId;
  aspect: AspectMode;
  integer: boolean;
  sound: string;
  customArgs: string;
  cycles: CyclesSetting;
  volume: number;
  /** Show the active profile's HD room pictures. */
  hd: boolean;
}

const DEFAULTS: Settings = {
  filter: "sharp",
  aspect: "4:3",
  integer: false,
  sound: "adp",
  customArgs: "ADP330 SBP2227",
  cycles: 20000,
  volume: 0.8,
  hd: true,
};
const SETTINGS_KEY = "redune.game.settings";
const REMEMBER_KEY = "redune.game.remember";
const PROFILE_KEY = "redune.game.profile";
const CYCLE_OPTIONS: { v: CyclesSetting; label: string }[] = [
  { v: 10000, label: "10 000 (slow PC)" },
  { v: 20000, label: "20 000 (recommended)" },
  { v: 40000, label: "40 000 (fast)" },
  { v: "max", label: "max (as fast as possible)" },
  { v: "auto", label: "auto (DOSBox decides)" },
];

function readLocal<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...fallback, ...JSON.parse(v) } : fallback;
  } catch {
    return fallback;
  }
}
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode */
  }
}

const NO_ROOMS: HdRoomsLoaded["rooms"] = [];
const isSave = (p: string) => /\.SAV$/i.test(p) && !p.includes("/");
const baseName = (p: string) => p.replace(/\\/g, "/").split("/").pop() || p;

export function GameStudio(props: { active?: boolean }) {
  const active = props.active ?? true;
  const openIn = useOpenIn();
  const [files, setFiles] = useState<GameFileSet>(new Map());
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [profileId, setProfileId] = useState<string>(() => readLocal(PROFILE_KEY, { id: ORIGINAL }).id);
  const [profileNote, setProfileNote] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  // On unless the player turned it off: the files only ever live in this browser.
  const [remember, setRemember] = useState<boolean>(() => readLocal(REMEMBER_KEY, { on: true }).on);
  const [settings, setSettings] = useState<Settings>(() => readLocal(SETTINGS_KEY, DEFAULTS));
  const [exeInfo, setExeInfo] = useState<{ hash: string; version: string | null } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [run, setRun] = useState<RunState>("idle");
  const [progress, setProgress] = useState("");
  const [stats, setStats] = useState({ fps: 0, w: 0, h: 0, peak: 0, hd: "" });
  const [hdRooms, setHdRooms] = useState<HdRoomsLoaded | null>(null);
  const [focused, setFocused] = useState(false);
  const [repoData, setRepoData] = useState<{ name: string; size: number }[] | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GameRenderer | null>(null);
  const ciRef = useRef<CommandInterface | null>(null);
  const audioRef = useRef<DosAudio | null>(null);
  const keysDown = useRef<Set<number>>(new Set());
  const frames = useRef(0);
  // HD pictures, read by the frame callback (it outlives renders).
  const hdRef = useRef<{ on: boolean; rooms: HdRoomsLoaded["rooms"]; plates: Plate[]; last: Plate | null; mask: Uint8Array }>({
    on: true,
    rooms: [],
    plates: [],
    last: null,
    mask: new Uint8Array(ROOM_W * SCREEN_H),
  });
  const lastFrame = useRef<{ w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const profileZipInput = useRef<HTMLInputElement>(null);

  const profile = profiles.find((p) => p.id === profileId) || null;
  const overrides = useMemo(() => profileOverrides(profile), [profile]);
  const merged = useMemo(() => new Map([...files, ...overrides]), [files, overrides]);
  const baseCheck = useMemo(() => checkGameFiles(files), [files]);
  // The save sync runs on a timer, so it reads the latest files through a ref.
  const filesRef = useRef(files);
  filesRef.current = files;
  const rememberRef = useRef(remember);
  rememberRef.current = remember;
  const keptSize = useMemo(() => [...files.values()].reduce((n, f) => n + f.blob.size, 0), [files]);
  const check = useMemo(() => checkGameFiles(merged), [merged]);
  const preset = SOUND_PRESETS.find((p) => p.id === settings.sound) || SOUND_PRESETS[0];
  const args = preset.id === "custom" ? settings.customArgs : preset.args;
  const argsError = checkArgs(args);

  // HD pictures in the active profile, matched against the rooms as the game
  // will draw them (this profile's SAL/sheet changes over your own files).
  const hdFiles = useMemo(() => (profile?.files || []).filter((f) => isHdPath(f.path)), [profile]);
  // Saves change every few seconds while playing; only the game's own files matter here.
  const baseSig = useMemo(
    () =>
      [...files.entries()]
        .filter(([k]) => !isSave(k))
        .map(([k, f]) => `${k}:${f.blob.size}`)
        .join("|"),
    [files],
  );
  useEffect(() => {
    if (!hdFiles.length) {
      setHdRooms(null);
      return;
    }
    let live = true;
    const source = assetSourceOver(() => ({ profile: overrides, profileName: profile?.name || "", base: filesRef.current }));
    loadHdRooms(hdFiles, source).then((r) => {
      if (live) setHdRooms(r);
    });
    return () => {
      live = false;
    };
  }, [hdFiles, overrides, baseSig]); // eslint-disable-line react-hooks/exhaustive-deps
  hdRef.current.on = settings.hd;
  const hdList = hdRooms?.rooms || NO_ROOMS;
  if (hdRef.current.rooms !== hdList) {
    hdRef.current.rooms = hdList;
    hdRef.current.plates = hdList.map((x) => x.plate);
    hdRef.current.last = null;
  }

  const update = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const n = { ...s, ...patch };
      writeLocal(SETTINGS_KEY, n);
      return n;
    });

  // ---- file loading -------------------------------------------------------
  useEffect(() => {
    if (!remember) return;
    loadGameFiles().then((set) => {
      if (set && set.size) {
        // Anything added meanwhile (e.g. a save sent from the Save editor) wins.
        setFiles((prev) => new Map([...set, ...prev]));
        setStatus(`Loaded ${set.size} game files saved on this device.`);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exe = check.exe;
  useEffect(() => {
    setExeInfo(null);
    if (!exe) return;
    let live = true;
    sha256Hex(exe.blob)
      .then((hash) => live && setExeInfo({ hash, version: exeVersion(hash) }))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [exe]);

  // Under `npm run dev` the repo's gamedata/ is served at game/; offer it.
  useEffect(() => {
    fetch("game/__index.json")
      .then((r) => (r.ok && (r.headers.get("content-type") || "").includes("json") ? r.json() : null))
      .then((list: { name: string; size: number }[] | null) => {
        const usable = (list || []).filter((f) => isGameResource(f.name) || /^DNCDPRG\.EXE$|\.SAV$/i.test(f.name));
        setRepoData(usable.length ? usable : null);
      })
      .catch(() => setRepoData(null));
  }, []);

  const loadRepoData = async () => {
    if (!repoData) return;
    setBusy(true);
    try {
      const out: GameFile[] = [];
      let done = 0;
      const total = repoData.reduce((n, f) => n + f.size, 0);
      for (const f of repoData) {
        setStatus(`Loading gamedata/… ${formatSize(done)} / ${formatSize(total)}`);
        const r = await fetch(`game/${f.name.split("/").map(encodeURIComponent).join("/")}`);
        if (!r.ok) throw new Error(`${f.name}: HTTP ${r.status}`);
        out.push({ path: f.name, blob: await r.blob() });
        done += f.size;
      }
      setBusy(false);
      await addEntries(out, "gamedata/");
    } catch (e) {
      setStatus(`Couldn't load gamedata/: ${e instanceof Error ? e.message : e}`);
      setBusy(false);
    }
  };

  // ---- profiles -------------------------------------------------------------
  // Named sets of changed files over your own (never-changed) game files.
  // Saved in IndexedDB whatever the "keep my files" box says: they are your work.
  const profilesRef = useRef(profiles);
  profilesRef.current = profiles;
  const profileIdRef = useRef(profileId);
  profileIdRef.current = profileId;
  const profilesReady = useRef<Promise<void> | null>(null);
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  const inbox = useRef<{ files: GameFile[]; from?: TabId } | null>(null);

  const commitProfiles = (all: Profile[]) => {
    profilesRef.current = all;
    setProfiles(all);
  };
  const selectProfile = (id: string) => {
    profileIdRef.current = id;
    setProfileId(id);
    writeLocal(PROFILE_KEY, { id });
    setConfirmDelete(false);
  };
  /** Writes go one after another, so a later version can't be overtaken. */
  const persistProfile = (p: Profile) => {
    saveChain.current = saveChain.current
      .then(() => putProfile(p))
      .then((ok) => {
        if (!ok) setProfileNote("This browser couldn't store the profile (storage full or private mode); it lasts until you close the page.");
      });
  };
  const forgetProfile = (id: string) => {
    saveChain.current = saveChain.current.then(() => deleteProfile(id));
  };

  useEffect(() => {
    profilesReady.current = loadProfiles().then((list) => {
      const known = new Set(list.map((p) => p.id));
      commitProfiles([...list, ...profilesRef.current.filter((p) => !known.has(p.id))]);
      if (profileIdRef.current !== ORIGINAL && !profilesRef.current.some((p) => p.id === profileIdRef.current)) selectProfile(ORIGINAL);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setNameDraft(profile?.name || "");
  }, [profile?.id, profile?.name]);

  const takenNames = () => profilesRef.current.map((p) => p.name);

  /** Store changed files in the active profile (a new one when on "Original game"). */
  const addToProfile = async (list: GameFile[], from?: TabId) => {
    if (!list.length) return;
    await profilesReady.current;
    const now = Date.now();
    let p = profilesRef.current.find((x) => x.id === profileIdRef.current) || null;
    const created = !p;
    if (!p) p = newProfile(uniqueName(takenNames(), "My changes"), [], now);
    const next = upsertFiles(p, list.map((f) => ({ path: f.path.replace(/\\/g, "/").toUpperCase(), blob: f.blob, from, updated: now })), now);
    commitProfiles(created ? [...profilesRef.current, next] : profilesRef.current.map((x) => (x.id === next.id ? next : x)));
    if (created) selectProfile(next.id);
    persistProfile(next);
    const names = list.map((f) => f.path).join(", ");
    setProfileNote(
      `${names} saved in “${next.name}”${created ? ", a new profile, so “Original game” stays untouched" : ""}. ` +
        (runRef.current !== "idle"
          ? "Stop and start the game to use it."
          : "The game uses it every time it starts, until you pick another profile."),
    );
  };

  /** Is this picked file a change to one of the game's own files? */
  const isChange = (path: string) =>
    isGameResource(path) && (filesRef.current.has(keyOf(path)) || filesRef.current.has("DUNE.DAT"));

  const createProfile = () => {
    const p = newProfile(uniqueName(takenNames(), "My profile"));
    commitProfiles([...profilesRef.current, p]);
    selectProfile(p.id);
    persistProfile(p);
    setProfileNote(`Created “${p.name}”. Files you send with “▶ Use in game” go into it.`);
  };
  const duplicateProfile = () => {
    if (!profile) return;
    const p = newProfile(uniqueName(takenNames(), `${profile.name} copy`), profile.files);
    commitProfiles([...profilesRef.current, p]);
    selectProfile(p.id);
    persistProfile(p);
    setProfileNote(`“${p.name}” is a copy of “${profile.name}”; change it without touching the original profile.`);
  };
  const renameProfile = () => {
    if (!profile) return;
    const name = nameDraft.trim().slice(0, 60);
    if (!name || name === profile.name) {
      setNameDraft(profile.name);
      return;
    }
    const p = { ...profile, name: uniqueName(takenNames().filter((n) => n !== profile.name), name), updated: Date.now() };
    commitProfiles(profilesRef.current.map((x) => (x.id === p.id ? p : x)));
    persistProfile(p);
  };
  const deleteCurrentProfile = () => {
    if (!profile) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    commitProfiles(profilesRef.current.filter((x) => x.id !== profile.id));
    forgetProfile(profile.id);
    selectProfile(ORIGINAL);
    setProfileNote(`Deleted “${profile.name}”. You're on the original game.`);
  };
  const revertProfileFile = (key: string) => {
    if (!profile) return;
    const f = profile.files.find((x) => keyOf(x.path) === key);
    const p = revertFile(profile, key);
    commitProfiles(profilesRef.current.map((x) => (x.id === p.id ? p : x)));
    persistProfile(p);
    setProfileNote(`${f?.path || key} is back to the original in “${p.name}”.`);
  };
  const editProfileFile = async (f: { path: string; blob: Blob; from?: string }) => {
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    const tab = detectAssetType(f.path, bytes) || (f.from as TabId | undefined);
    if (tab && tab !== "game") openIn(tab, f.path, bytes);
    else setProfileNote(`No Studio tab edits ${f.path}.`);
  };
  const shareProfile = async () => {
    if (!profile) return;
    const zip = await exportProfileZip(profile);
    downloadBytes(`${safeFileName(profile.name)}.zip`, new Uint8Array(await zip.arrayBuffer()));
  };
  const importProfile = async (zip: Blob, fileName: string) => {
    try {
      await profilesReady.current;
      const imp = await importProfileZip(zip, fileName.replace(/\.zip$/i, ""));
      const skipped = imp.skipped.length ? ` (${imp.skipped.length} file${imp.skipped.length === 1 ? "" : "s"} that aren't game files skipped)` : "";
      if (!imp.files.length) {
        setProfileNote(`${fileName} has no game files in it${skipped}.`);
        return;
      }
      const p = newProfile(uniqueName(takenNames(), imp.name), imp.files);
      commitProfiles([...profilesRef.current, p]);
      selectProfile(p.id);
      persistProfile(p);
      setProfileNote(`Imported “${p.name}”: ${p.files.length} changed file${p.files.length === 1 ? "" : "s"}${skipped}.`);
    } catch (e) {
      setProfileNote(`Couldn't read ${fileName}: ${e instanceof Error ? e.message : e}`);
    }
  };

  /** Add or replace single files (and keep the on-device copy in step). */
  const addFiles = (list: GameFile[]) => {
    setFiles((prev) => {
      const next = new Map(prev);
      for (const f of list) next.set(keyOf(f.path), f);
      return next;
    });
    if (rememberRef.current)
      putGameFiles(list).then((ok) => {
        if (!ok) setStatus("This browser couldn't keep the files for next time (storage full or private mode).");
      });
  };

  const addEntries = async (entries: GameFile[], from: string) => {
    if (!entries.length) return;
    setBusy(true);
    try {
      let list = entries;
      const zips = entries.filter((e) => /\.zip$/i.test(e.path));
      if (zips.length === 1 && entries.length === 1) {
        setStatus(`Reading ${baseName(zips[0].path)}…`);
        list = await readZip(zips[0].blob);
        // A shared profile rather than a game install.
        if (list.some((e) => baseName(e.path).toUpperCase() === MANIFEST)) {
          setStatus("");
          await importProfile(zips[0].blob, baseName(zips[0].path));
          return;
        }
      }
      const set = collectGameFiles(list);
      const fresh = checkGameFiles(set);
      let next: GameFileSet;
      // Picked files that replace one of the game's own files are changes:
      // they go into the profile, never over the player's originals.
      const changes = fresh.exe && fresh.mode ? [] : [...set.values()].filter((f) => isChange(f.path));
      if (changes.length) {
        for (const f of changes) set.delete(keyOf(f.path));
        addToProfile(changes, undefined);
        if (!set.size) return;
      }
      if (fresh.exe && fresh.mode) {
        next = set; // a whole install (EXE + DUNE.DAT or extracted files): replace
        setFiles(set);
        if (remember)
          saveGameFiles(set).then((ok) => {
            if (!ok) setStatus("This browser couldn't keep the files for next time (storage full or private mode).");
          });
      } else {
        next = new Map([...files, ...set]);
        addFiles([...set.values()]);
      }
      const c = checkGameFiles(new Map([...next, ...overrides]));
      setStatus(
        `${from}: ${set.size} file${set.size === 1 ? "" : "s"}.` +
          (c.ready ? " Ready to play." : ` Still missing: ${c.missing.join(", ")}.`),
      );
    } catch (e) {
      setStatus(`Couldn't read the files: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  useIncoming("game", (name, bytes, from) => {
    const blob = new Blob([bytes.slice().buffer]);
    const slashed = name.replace(/\\/g, "/");
    // Voices keep their speaker folder ("PA/PA190I.VOC"); anything else goes in the game folder.
    // HD pictures keep their folder too ("HD/ROOM/PALACE/0X61.PNG").
    const path = (isVoicePath(slashed) || isHdPath(slashed) ? slashed : baseName(name)).toUpperCase();
    if (/\.ZIP$/.test(path)) {
      addEntries([{ path, blob }], path);
    } else if (isSave(path) || path === "DNCDPRG.EXE") {
      addFiles([{ path, blob }]);
      setStatus(
        isSave(path)
          ? `${path} added to your game files. Start Dune and load it from the game's own load menu.`
          : `${path} added to your game files.`,
      );
    } else {
      // Several files can arrive at once (Archive tab): collect, then save together.
      if (!inbox.current) {
        inbox.current = { files: [], from };
        setTimeout(() => {
          const b = inbox.current;
          inbox.current = null;
          if (b) addToProfile(b.files, b.from);
        }, 0);
      }
      inbox.current.files.push({ path, blob });
    }
  });

  const removeFile = (key: string) => {
    setFiles((prev) => {
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
    if (remember) deleteGameFile(key);
  };

  const toggleRemember = async (on: boolean) => {
    setRemember(on);
    writeLocal(REMEMBER_KEY, { on });
    if (on) {
      const ok = await saveGameFiles(files);
      setStatus(ok ? "Your game files are saved in this browser for next time." : "This browser refused to store the files (storage full or private mode).");
    } else {
      await clearGameFiles();
      setStatus("Removed the game files from this browser.");
    }
  };

  // ---- renderer -----------------------------------------------------------
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const r = new GameRenderer(c);
    rendererRef.current = r;
    const ro = new ResizeObserver(() => r.redraw());
    ro.observe(c);
    r.redraw();
    (window as unknown as { __redune_game?: unknown }).__redune_game = {
      ci: () => ciRef.current,
      renderer: r,
      audio: () => audioRef.current,
    };
    return () => {
      ro.disconnect();
      r.dispose();
    };
  }, []);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    r.filter = settings.filter;
    r.aspect = settings.aspect;
    r.integer = settings.integer;
    r.redraw();
  }, [settings.filter, settings.aspect, settings.integer]);

  useEffect(() => {
    audioRef.current?.setVolume(settings.volume);
  }, [settings.volume]);

  useEffect(() => {
    const onFs = () => rendererRef.current?.redraw();
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  // Stats + stop the emulator when leaving the tab.
  useEffect(() => {
    const t = setInterval(() => {
      const r = rendererRef.current;
      setStats({ fps: frames.current * 2, w: r?.frameW || 0, h: r?.frameH || 0, peak: audioRef.current?.peak || 0, hd: r?.overlayKey || "" });
      frames.current = 0;
    }, 500);
    return () => {
      clearInterval(t);
      ciRef.current?.exit().catch(() => {});
      audioRef.current?.close();
    };
  }, []);

  // ---- run control ------------------------------------------------------
  /** The HD picture for this frame, if it shows a room that has one. */
  const hdOverlayFor = (frame: Uint8Array | null, stride: number, w: number, h: number): FrameOverlay | null => {
    const hd = hdRef.current;
    if (!hd.on || !hd.rooms.length || !frame || w !== ROOM_W || h !== SCREEN_H) return null;
    const found = findRoom(frame, stride, w, h, hd.plates, hd.last);
    if (!found) {
      hd.last = null;
      return null;
    }
    hd.last = found.plate;
    const room = hd.rooms.find((x) => x.plate === found.plate)!;
    return {
      key: room.id,
      image: room.image,
      rect: { x: 0, y: 0, w: ROOM_W, h: ROOM_H },
      mask: buildMask(frame, stride, found.plate, found.match.gain, hd.mask),
      gain: found.match.gain,
    };
  };

  // A picture added, or the box ticked, shows at once: the game only sends a
  // frame when its screen changes, so redo the last one.
  useEffect(() => {
    const f = lastFrame.current;
    const r = rendererRef.current;
    if (!f || !r || runRef.current === "idle") return;
    r.pushFrame(f.w, f.h, f.rgb, f.rgba, hdOverlayFor(f.rgba ?? f.rgb, f.rgba ? 4 : 3, f.w, f.h));
  }, [hdRooms, settings.hd]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = async () => {
    if (!check.ready || run !== "idle" || argsError) return;
    // Create the audio context inside the click so browsers allow sound.
    const audio = new DosAudio(44100);
    audio.setVolume(settings.volume);
    audio.resume();
    audioRef.current = audio;
    setRun("booting");
    setStatus("");
    try {
      const conf = buildDosboxConf({ args, cycles: settings.cycles, rate: 44100 });
      // HD pictures are drawn by the browser, not the game: keep them off its drive.
      let list = [...merged.values()].filter((f) => !isHdPath(f.path));
      if (check.dat && check.loose.length) {
        // Loose game files win over their DUNE.DAT copies: hide those entries
        // in the archive index (no rebuild; the rest of the archive is as-is).
        setProgress("Preparing your loose files…");
        const datFile = check.dat;
        const { blob, hidden } = await hideDatEntries(datFile.blob, check.loose.map((f) => f.path));
        if (hidden.length) list = list.map((f) => (f === datFile ? { path: f.path, blob } : f));
      }
      const ci = await bootDos(list, conf, (p) => {
        if (p.stage === "loading-emulator") setProgress("Loading the DOS emulator…");
        else if (p.stage === "reading-files") setProgress(`Reading game files… ${formatSize(p.done || 0)} / ${formatSize(p.total || 0)}`);
        else setProgress("Starting DOSBox…");
      });
      ciRef.current = ci;
      const r = rendererRef.current!;
      ci.events().onFrame((rgb, rgba) => {
        frames.current++;
        const w = ci.width();
        const h = ci.height();
        lastFrame.current = { w, h, rgb, rgba };
        r.pushFrame(w, h, rgb, rgba, hdOverlayFor(rgba ?? rgb, rgba ? 4 : 3, w, h));
      });
      ci.events().onSoundPush((s) => audioRef.current?.push(s));
      ci.events().onExit(() => {
        ciRef.current = null;
        setRun("idle");
      });
      const freq = ci.soundFrequency();
      if (freq && freq !== audio.ctx.sampleRate) {
        audio.close();
        const a2 = new DosAudio(freq);
        a2.setVolume(settings.volume);
        a2.resume();
        audioRef.current = a2;
      }
      setRun("running");
      setProgress("");
      stageRef.current?.focus();
    } catch (e) {
      audio.close();
      audioRef.current = null;
      setRun("idle");
      setProgress("");
      setStatus(`The emulator didn't start: ${e instanceof Error ? e.message : e}`);
    }
  };

  /**
   * Copy the game's .SAV files out of the emulator into your game files (and
   * the browser cache). Runs every few seconds while the game is on, when the
   * page is hidden or closed, and on Stop, so a refresh doesn't lose a save.
   */
  const syncing = useRef<Promise<string[]> | null>(null);
  const syncSaves = (): Promise<string[]> => {
    if (syncing.current) return syncing.current.then(() => syncSaves());
    const ci = ciRef.current;
    if (!ci) return Promise.resolve([]);
    const job = readSaves(ci).finally(() => {
      syncing.current = null;
    });
    syncing.current = job;
    return job;
  };
  const readSaves = async (ci: CommandInterface): Promise<string[]> => {
    try {
      const paths = await findFiles(ci, /\.SAV$/i);
      const changed: GameFile[] = [];
      for (const p of paths) {
        const bytes = await ci.fsReadFile(p);
        const name = baseName(p).toUpperCase();
        const prev = filesRef.current.get(keyOf(name));
        if (prev && prev.blob.size === bytes.length) {
          const old = new Uint8Array(await prev.blob.arrayBuffer());
          if (old.every((b, i) => b === bytes[i])) continue;
        }
        changed.push({ path: name, blob: new Blob([bytes.slice().buffer]) });
      }
      if (changed.length) {
        // Update the ref at once so the next tick doesn't copy them again.
        const next = new Map(filesRef.current);
        for (const f of changed) next.set(keyOf(f.path), f);
        filesRef.current = next;
        addFiles(changed);
      }
      return changed.map((f) => f.path);
    } catch (e) {
      if (ciRef.current === ci) setStatus(`Couldn't read saves from the emulator: ${e instanceof Error ? e.message : e}`);
      return [];
    }
  };

  useEffect(() => {
    if (run !== "running" && run !== "paused") return;
    const tick = () =>
      syncSaves().then((names) => {
        if (names.length)
          setStatus(`${names.join(", ")} copied into your game files${rememberRef.current ? " and kept in this browser" : ""}.`);
      });
    const t = setInterval(tick, 2000);
    const onHide = () => {
      if (document.visibilityState === "hidden") tick();
    };
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  const stop = async () => {
    const ci = ciRef.current;
    if (!ci) return;
    const n = (await syncSaves()).length;
    for (const k of keysDown.current) ci.sendKeyEvent(k, false);
    keysDown.current.clear();
    ciRef.current = null;
    await ci.exit().catch(() => {});
    audioRef.current?.close();
    audioRef.current = null;
    setRun("idle");
    setStatus(n ? `Stopped. ${n} save file${n === 1 ? "" : "s"} copied into your game files.` : "Stopped.");
  };

  const togglePause = () => {
    const ci = ciRef.current;
    if (!ci) return;
    if (run === "running") {
      ci.pause();
      audioRef.current?.ctx.suspend();
      setRun("paused");
    } else if (run === "paused") {
      ci.resume();
      audioRef.current?.ctx.resume();
      setRun("running");
      stageRef.current?.focus();
    }
  };

  const fullscreen = () => {
    const s = stageRef.current;
    if (!s) return;
    if (document.fullscreenElement) document.exitFullscreen();
    else s.requestFullscreen?.().then(() => s.focus()).catch(() => {});
  };

  const screenshot = (original: boolean) => {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
    if (original) {
      const ci = ciRef.current;
      if (!ci) return;
      ci.screenshot().then((img) => {
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        c.getContext("2d")!.putImageData(img, 0, 0);
        c.toBlob((b) => b && b.arrayBuffer().then((ab) => downloadBytes(`dune-${stamp}-${img.width}x${img.height}.png`, new Uint8Array(ab))));
      });
      return;
    }
    const r = rendererRef.current;
    if (!r) return;
    r.draw();
    r.canvas.toBlob((b) => b && b.arrayBuffer().then((ab) => downloadBytes(`dune-${stamp}-${settings.filter}.png`, new Uint8Array(ab))));
  };

  // Pause while another tab is open (the game keeps its state).
  const runRef = useRef(run);
  runRef.current = run;
  useEffect(() => {
    if (!active && runRef.current === "running" && ciRef.current) {
      ciRef.current.pause();
      audioRef.current?.ctx.suspend();
      setRun("paused");
      setStatus("Paused while you were in another tab.");
    }
    if (active) rendererRef.current?.redraw();
  }, [active]);

  // ---- input ------------------------------------------------------------
  const live = run === "running";
  const onKey = (e: React.KeyboardEvent, pressed: boolean) => {
    const ci = ciRef.current;
    const code = KEY_CODES[e.code];
    if (!ci || !live || code === undefined) return;
    if (e.code !== "F11" && e.code !== "F12") e.preventDefault();
    if (pressed) {
      if (e.repeat || keysDown.current.has(code)) return;
      keysDown.current.add(code);
    } else {
      if (!keysDown.current.has(code)) return;
      keysDown.current.delete(code);
    }
    ci.sendKeyEvent(code, pressed);
  };
  const releaseKeys = () => {
    const ci = ciRef.current;
    if (ci) for (const k of keysDown.current) ci.sendKeyEvent(k, false);
    keysDown.current.clear();
    setFocused(false);
  };
  const moveMouse = (e: React.PointerEvent) => {
    const ci = ciRef.current;
    const r = rendererRef.current;
    if (!ci || !r || !live) return;
    const rect = r.canvas.getBoundingClientRect();
    const p = pointerToDos(e.clientX - rect.left, e.clientY - rect.top, r.view);
    ci.sendMouseMotion(p.x, p.y);
  };

  // ---- view ---------------------------------------------------------------
  const fileRows = [...files.entries()].sort((a, b) => {
    const rank = (k: string) => (k === "DNCDPRG.EXE" ? 0 : k === "DUNE.DAT" ? 1 : isSave(k) ? 3 : 2);
    return rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]);
  });
  const shownRows = fileRows.filter(([k]) => k === "DNCDPRG.EXE" || k === "DUNE.DAT" || isSave(k));
  const otherCount = fileRows.length - shownRows.length;
  const voiceRows = fileRows.filter(([k]) => isVoicePath(k)).length;

  return (
    <div className="col">

      <Panel
        title="Dune"
        accent="var(--green)"
        right={
          <div className="row">
            <span className="small muted" title="The profile the game starts with (see Profile below)">
              {profile ? <Tag color="var(--purple)">{profile.name}</Tag> : <Tag color="var(--dim)">original game</Tag>}
            </span>
            {run !== "idle" && stats.hd && settings.hd && (
              <span title={`Your HD picture for ${stats.hd} is shown`}>
                <Tag color="var(--green)">HD picture on</Tag>
              </span>
            )}
            {run === "idle" || run === "booting" ? (
              <button className="btn primary" disabled={!check.ready || run === "booting" || !!argsError} onClick={start}>
                {run === "booting" ? "Starting…" : "▶ Start Dune"}
              </button>
            ) : (
              <>
                <button className="btn" onClick={togglePause}>
                  {run === "paused" ? "▶ Resume" : "⏸ Pause"}
                </button>
                <button className="btn" onClick={stop} title="Stop the game; its saves are copied into your game files first">
                  ■ Stop
                </button>
              </>
            )}
            <button className="btn" onClick={fullscreen} title="Fullscreen (Esc to leave)">
              ⛶
            </button>
            <button className="btn" disabled={run === "idle"} onClick={() => screenshot(false)} title="Screenshot as shown (with the filter)">
              📷
            </button>
            <button className="btn" disabled={run === "idle"} onClick={() => screenshot(true)} title="Screenshot at the game's own resolution (320×200), e.g. as a reference for an HD repaint">
              📷 320×200
            </button>
          </div>
        }
      >
        <div
          ref={stageRef}
          className={"game-stage" + (focused ? " focused" : "")}
          tabIndex={0}
          onKeyDown={(e) => onKey(e, true)}
          onKeyUp={(e) => onKey(e, false)}
          onFocus={() => setFocused(true)}
          onBlur={releaseKeys}
        >
          <canvas
            ref={canvasRef}
            className={"game-canvas" + (live ? " live" : "")}
            onPointerMove={moveMouse}
            onPointerDown={(e) => {
              stageRef.current?.focus();
              const ci = ciRef.current;
              if (!ci || !live) return;
              (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
              moveMouse(e);
              ci.sendMouseButton(mouseButton(e.button), true);
            }}
            onPointerUp={(e) => {
              const ci = ciRef.current;
              if (!ci || !live) return;
              moveMouse(e);
              ci.sendMouseButton(mouseButton(e.button), false);
            }}
            onContextMenu={(e) => e.preventDefault()}
          />
          {run === "idle" && (
            <div className="game-overlay">
              {check.ready ? (
                <button className="btn primary big" disabled={!!argsError} onClick={start}>
                  ▶ Start Dune
                </button>
              ) : (
                <div className="col" style={{ alignItems: "center", textAlign: "center" }}>
                  <button className="btn primary big" onClick={() => folderInput.current?.click()}>
                    📁 Choose your Dune folder
                  </button>
                  <span className="muted small">
                    {merged.size ? `Still missing: ${check.missing.join(" + ")}.` : "Or drop it on “Your game files” below."}
                  </span>
                </div>
              )}
            </div>
          )}
          {run === "booting" && <div className="game-overlay muted">{progress || "Starting…"}</div>}
          {run === "paused" && (
            <div className="game-overlay">
              <button className="btn primary big" onClick={togglePause}>
                ▶ Resume
              </button>
            </div>
          )}
          {live && !focused && <div className="game-hint">Click the game to use the keyboard</div>}
        </div>

        <div className="row small muted" style={{ marginTop: 8 }}>
          {run !== "idle" && (
            <>
              <span>
                {stats.w}×{stats.h}
              </span>
              <span title="The emulator only sends a picture when the screen changes">{stats.fps} screen updates/s</span>
              {settings.hd && (
                <span title="Rooms with an HD picture in the active profile are recognised on screen">
                  {stats.hd ? (
                    <Tag color="var(--green)">HD {stats.hd}</Tag>
                  ) : !profile ? (
                    <span className="warn">HD: you're on “Original game”, which has no HD pictures</span>
                  ) : !hdFiles.length ? (
                    <span>HD: no pictures in “{profile.name}” yet (Rooms tab → 🖼 add HD picture…)</span>
                  ) : !hdList.length ? (
                    <span className="warn">HD: this profile's picture can't be used (see Profile below)</span>
                  ) : (
                    <span>HD: this screen isn't a room with a picture</span>
                  )}
                </span>
              )}
              <span className="row" style={{ gap: 4 }}>
                sound
                <span className="meter">
                  <span style={{ width: `${Math.min(100, stats.peak * 140)}%` }} />
                </span>
              </span>
            </>
          )}
          <span className="grow" />
          {rendererRef.current && !rendererRef.current.webgl && <span className="warn">WebGL2 unavailable: basic scaling only</span>}
        </div>

        <div className="tune-grid" style={{ marginTop: 10 }}>
          <label className="field">
            <span className="small muted">Upscaling filter</span>
            <select value={settings.filter} onChange={(e) => update({ filter: e.target.value as FilterId })}>
              {FILTERS.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Picture shape</span>
            <select value={settings.aspect} onChange={(e) => update({ aspect: e.target.value as AspectMode })}>
              <option value="4:3">4:3, like the original monitor</option>
              <option value="square">Square pixels (320×200 as-is)</option>
            </select>
          </label>
          <label className="field">
            <span className="small muted">Volume {Math.round(settings.volume * 100)}%</span>
            <input type="range" min={0} max={1} step={0.05} value={settings.volume} onChange={(e) => update({ volume: Number(e.target.value) })} />
          </label>
          <label className="field">
            <span className="small muted">Emulated CPU speed (cycles)</span>
            <select
              value={String(settings.cycles)}
              disabled={run !== "idle"}
              onChange={(e) => {
                const v = e.target.value;
                update({ cycles: v === "max" || v === "auto" ? v : Number(v) });
              }}
            >
              {CYCLE_OPTIONS.map((o) => (
                <option key={String(o.v)} value={String(o.v)}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span className="small muted">Sound</span>
            <select value={settings.sound} disabled={run !== "idle"} onChange={(e) => update({ sound: e.target.value })}>
              {SOUND_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>
          {preset.id === "custom" && (
            <label className="field">
              <span className="small muted">DNCDPRG.EXE arguments</span>
              <input type="text" value={settings.customArgs} disabled={run !== "idle"} onChange={(e) => update({ customArgs: e.target.value })} />
              {argsError && <span className="small warn">{argsError}</span>}
            </label>
          )}
          <label className="row small" style={{ gap: 6, alignSelf: "end", flexWrap: "nowrap" }}>
            <input type="checkbox" checked={settings.integer} onChange={(e) => update({ integer: e.target.checked })} />
            Whole-number scaling only (crisper, smaller)
          </label>
          <label
            className="row small"
            style={{ gap: 6, alignSelf: "end", flexWrap: "nowrap" }}
            title="Rooms with an HD picture in the active profile show it; characters, the cursor and the menu stay drawn by the game"
          >
            <input type="checkbox" checked={settings.hd} onChange={(e) => update({ hd: e.target.checked })} />
            HD pictures{hdFiles.length ? ` (${hdList.length} in this profile)` : profile ? " (none in this profile)" : " (none: “Original game” has no changes)"}
          </label>
        </div>

        <div className="small muted" style={{ marginTop: 10, lineHeight: 1.6 }}>
          The mouse moves the game's own cursor; left and right click work as on a PC. Click the picture once so the
          keyboard goes to the game. The game runs in DOSBox (WebAssembly, from the GPL-2.0 js-dos project), exactly as
          it shipped. HD room pictures added from the Rooms tab (🖼 HD picture…) replace a room's walls, floor and
          furniture on screen, while characters, the cursor and the menu stay drawn by the game; see{" "}
          <code>docs/hd_asset_overrides.md</code>.
        </div>
      </Panel>

      <Panel
        title="Profile"
        accent="var(--purple)"
        right={
          profile ? (
            <Tag color="var(--purple)">
              {profile.files.length} changed file{profile.files.length === 1 ? "" : "s"}
            </Tag>
          ) : (
            <Tag color="var(--dim)">original game</Tag>
          )
        }
      >
        <div className="row">
          <select
            value={profile ? profile.id : ORIGINAL}
            disabled={run !== "idle"}
            title={run !== "idle" ? "Stop the game to switch profiles" : "The changes the game starts with"}
            onChange={(e) => selectProfile(e.target.value)}
          >
            <option value={ORIGINAL}>Original game (your files, unchanged)</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.files.length} changed file{p.files.length === 1 ? "" : "s"})
              </option>
            ))}
          </select>
          <button className="btn" onClick={createProfile} title="Start a new, empty profile">
            ＋ New
          </button>
          {profile && (
            <>
              <button className="btn" onClick={duplicateProfile} title="Copy this profile to try changes without losing it">
                ⧉ Duplicate
              </button>
              <button className="btn" onClick={shareProfile} title="Download this profile's changed files as a .zip to share or keep">
                ⤓ Share .zip
              </button>
              <button
                className={"btn" + (confirmDelete ? " danger" : "")}
                onClick={deleteCurrentProfile}
                onBlur={() => setConfirmDelete(false)}
                title="Delete this profile (your own game files are not affected)"
              >
                {confirmDelete ? "Really delete?" : "🗑 Delete"}
              </button>
            </>
          )}
          <button className="btn" onClick={() => profileZipInput.current?.click()} title="Add a profile someone shared as a .zip">
            ⤒ Import .zip
          </button>
          <input
            ref={profileZipInput}
            type="file"
            accept=".zip"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) importProfile(f, f.name);
              e.target.value = "";
            }}
          />
        </div>

        {profile ? (
          <>
            <div className="row small" style={{ marginTop: 10 }}>
              <span className="muted">Name</span>
              <input
                value={nameDraft}
                maxLength={60}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={renameProfile}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") setNameDraft(profile.name);
                }}
              />
              <span className="grow" />
              <button className="btn" disabled={run !== "idle"} onClick={() => selectProfile(ORIGINAL)} title="Play without this profile's changes (it is kept)">
                ↺ Back to original game
              </button>
            </div>
            {profile.files.length ? (
              <table style={{ marginTop: 8 }}>
                <tbody>
                  {profile.files.map((f) => {
                    const k = keyOf(f.path);
                    const hd = isHdPath(f.path);
                    const hdRoom = hd ? hdRooms?.rooms.find((r) => r.path === f.path) : undefined;
                    const hdProblem = hd ? hdRooms?.problems.find((r) => r.path === f.path) : undefined;
                    return (
                      <tr key={k}>
                        <td className="mono">{f.path}</td>
                        <td className="muted">{formatSize(f.blob.size)}</td>
                        <td className="muted small">
                          {f.from && f.from in TAB_LABELS ? `from ${TAB_LABELS[f.from as TabId]}` : "added by hand"} ·{" "}
                          {new Date(f.updated).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                          {hd && (
                            <div>
                              {hdRoom ? (
                                <span className="ok">
                                  HD picture for {hdRoom.id} ({hdRoom.image.width}×{hdRoom.image.height})
                                </span>
                              ) : hdProblem ? (
                                <span className="warn">HD picture not used: {hdProblem.reason}</span>
                              ) : (
                                <span>HD picture</span>
                              )}
                            </div>
                          )}
                        </td>
                        <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                          {!hd && (
                            <>
                              <button className="btn" title="Open it in its Studio tab to change it again" onClick={() => editProfileFile(f)}>
                                ✎ edit
                              </button>{" "}
                            </>
                          )}
                          <button className="btn" title="Download" onClick={() => f.blob.arrayBuffer().then((ab) => downloadBytes(f.path, new Uint8Array(ab)))}>
                            ⤓
                          </button>{" "}
                          <button className="btn" title="Use the original file again" onClick={() => revertProfileFile(k)}>
                            ↺ original
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            ) : (
              <div className="small muted" style={{ marginTop: 8 }}>
                No changes yet. Edit something in a Studio tab (Text, Sprites, Rooms, Music, …) and press “▶ Use in game”.
              </div>
            )}
          </>
        ) : (
          <div className="small muted" style={{ marginTop: 8 }}>
            The game exactly as your files are. Changes you send with “▶ Use in game” go into a profile, so this one always
            stays original: pick it any time to play without them.
          </div>
        )}
        {profileNote && (
          <div className="small" style={{ marginTop: 8 }}>
            {profileNote}
          </div>
        )}
      </Panel>

      <Panel
        title="Your game files"
        right={
          check.ready ? (
            <Tag color="var(--green)">ready</Tag>
          ) : (
            <Tag color="var(--red)">{merged.size ? `missing ${check.missing.join(" + ")}` : "no files yet"}</Tag>
          )
        }
      >
        <div
          className={"dropzone" + (over ? " over" : "")}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setOver(false);
            fromDataTransfer(e.dataTransfer).then((list) => addEntries(list, "Dropped"));
          }}
        >
          <button className="btn primary" disabled={busy} onClick={() => folderInput.current?.click()}>
            Choose game folder…
          </button>
          <button className="btn" disabled={busy} onClick={() => filesInput.current?.click()}>
            Choose files…
          </button>
          <button className="btn" disabled={busy} onClick={() => zipInput.current?.click()}>
            Load .zip…
          </button>
          {repoData && (
            <button
              className="btn"
              disabled={busy}
              title="Development server only: load the extracted files in the repo's gamedata/ folder (add DNCDPRG.EXE yourself)"
              onClick={loadRepoData}
            >
              Load repo gamedata/ ({repoData.length} files)
            </button>
          )}
          <input
            ref={folderInput}
            type="file"
            multiple
            style={{ display: "none" }}
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            onChange={(e) => {
              if (e.target.files) addEntries(fromFileList(e.target.files), "Folder");
              e.target.value = "";
            }}
          />
          <input
            ref={filesInput}
            type="file"
            multiple
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files) addEntries(fromFileList(e.target.files), "Files");
              e.target.value = "";
            }}
          />
          <input
            ref={zipInput}
            type="file"
            accept=".zip"
            style={{ display: "none" }}
            onChange={(e) => {
              if (e.target.files?.[0]) addEntries(fromFileList([e.target.files[0]]), "Zip");
              e.target.value = "";
            }}
          />
          <span className="small muted">
            or drop your Dune folder here. You need <code>DNCDPRG.EXE</code> (CD version) plus either{" "}
            <code>DUNE.DAT</code> or the files extracted from it. Nothing is uploaded.
          </span>
        </div>

        {files.size > 0 && (
          <table style={{ marginTop: 10 }}>
            <tbody>
              {shownRows.map(([k, f]) => (
                <tr key={k}>
                  <td className="mono">{f.path}</td>
                  <td className="muted">{formatSize(f.blob.size)}</td>
                  <td>
                    {k === "DNCDPRG.EXE" &&
                      (exeInfo ? (
                        exeInfo.version ? (
                          <Tag color="var(--green)">{exeInfo.version} ✓</Tag>
                        ) : (
                          <Tag color="var(--amber)">unknown version: may not run</Tag>
                        )
                      ) : (
                        <Tag color="var(--dim)">checking…</Tag>
                      ))}
                    {isSave(k) && <Tag color="var(--blue)">save</Tag>}
                  </td>
                  <td style={{ textAlign: "right", whiteSpace: "nowrap" }}>
                    {isSave(k) && (
                      <>
                        <button
                          className="btn"
                          title="Open this save in the Save editor"
                          onClick={() => f.blob.arrayBuffer().then((ab) => openIn("save", f.path, new Uint8Array(ab)))}
                        >
                          ⚔ edit
                        </button>{" "}
                        <button className="btn" title="Download" onClick={() => f.blob.arrayBuffer().then((ab) => downloadBytes(f.path, new Uint8Array(ab)))}>
                          ⤓
                        </button>{" "}
                      </>
                    )}
                    {isSave(k) && (
                      <button className="btn" disabled={run !== "idle"} title="Remove this save" onClick={() => removeFile(k)}>
                        ✕
                      </button>
                    )}
                  </td>
                </tr>
              ))}
              {otherCount > 0 && (
                <tr>
                  <td className="muted small" colSpan={4}>
                    + {otherCount.toLocaleString()} other file{otherCount === 1 ? "" : "s"}
                    {voiceRows ? ` (${voiceRows.toLocaleString()} voices)` : ""}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {baseCheck.mode && (
          <div className="row small" style={{ marginTop: 8 }}>
            {baseCheck.mode === "archive" ? (
              <>
                <Tag color="var(--blue)">DUNE.DAT archive</Tag>
                {baseCheck.loose.length > 0 && (
                  <span className="muted">
                    {baseCheck.loose.length} loose game file{baseCheck.loose.length === 1 ? "" : "s"} will be used instead of
                    {baseCheck.loose.length === 1 ? " its" : " their"} DUNE.DAT cop{baseCheck.loose.length === 1 ? "y" : "ies"} (the
                    archive isn't rebuilt).
                  </span>
                )}
              </>
            ) : (
              <>
                <Tag color="var(--green)">extracted files</Tag>
                <span className="muted">
                  {baseCheck.resources} of {baseCheck.resourcesTotal} game files
                  {baseCheck.missingResources.length > 0 && (
                    <span className="warn" title={baseCheck.missingResources.join(", ")}>
                      {" "}
                      ({baseCheck.missingResources.length} missing: the game stops with “file not found” if it needs one)
                    </span>
                  )}
                  , voices {baseCheck.voices.toLocaleString()} of {baseCheck.voicesTotal.toLocaleString()}
                  {baseCheck.voices === 0 ? " (speech will be silent; subtitles still show)" : ""}. No DUNE.DAT needed: the
                  game reads loose files directly.
                </span>
              </>
            )}
          </div>
        )}

        <div className="row" style={{ marginTop: 10 }}>
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={remember} onChange={(e) => toggleRemember(e.target.checked)} />
            Keep my game files and saves in this browser for next time
            {remember && files.size > 0 && <span className="muted">({formatSize(keptSize)} kept)</span>}
          </label>
          <span className="grow" />
          {status && <span className="small muted">{status}</span>}
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>
          Your own files are never changed. To change the game, edit a file in any Studio tab and press “▶ Use in game”
          (or drop an edited file here): it goes into your profile above, and DUNE.DAT is never rebuilt. To play an edited
          save: “▶ Play this save” in the <b>Save editor</b>.
        </div>
      </Panel>
    </div>
  );
}
