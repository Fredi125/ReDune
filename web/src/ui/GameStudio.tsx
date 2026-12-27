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
import { Panel, Tag, downloadBytes, fetchGame } from "./shared";
import { useRepoPacks } from "./repoPacks";
import { SaveToPack } from "./SaveToPack";
import { useIncoming, useOpenIn } from "./routing";
import { useProfiles } from "./ProfileContext";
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
  hideDatEntries,
  isGameResource,
  fromFileList,
  keepSaves,
  keyOf,
  readZip,
  sha256Hex,
  modifiedOf,
  saveClock,
  type GameFile,
  type GameFileSet,
} from "../game/files";
import { canPickFolder, dropped, findGame, type Folder, folderOf, pickFolder } from "../game/folder";
import { bootDos, findFiles } from "../game/emulator";
import { catchWorkers, type MemLink } from "../game/memLink";
import { isVoicePath } from "../game/resources";
import { FILTERS, GameRenderer, type FilterId } from "../game/renderer";
import { HdFrames, STILL_MS } from "../game/hdFrames";
import { isHdPath, ROOM_W, SCREEN_H } from "../game/hdOverlay";
import { hdPictures, loadHdRooms, type HdRoomsLoaded } from "../game/hdRooms";
import { lookKey, NEW_LOOK, type StationLook } from "../game/hdStation";
import { StationSet } from "../game/stationSet";
import { skyName } from "../game/hdSky";
import { assetSourceOver, createAssetSource } from "../game/assetSource";
import { DosAudio } from "../game/audio";
import { clearGameFiles, deleteGameFile, loadGameFiles, putGameFiles, saveGameFiles } from "../game/store";
import { isWorldFile, MANIFEST, ORIGINAL, profileOverrides } from "../game/profiles";
import { type FramePatch, GameLive } from "./GameLive";
import { FrameTrail } from "../game/frameTrail";
import { gameLog, watchErrors } from "../game/gameLog";
import { type LiveSave, readLiveSave } from "../game/liveSave";
import { type BuildInfo, describeSaves, localStamp, newestSaves, ourStorage, packReport, type ProblemReport as Report, REPORT_FORMAT, REPORT_VERSION, reportName } from "../game/problemReport";
import { PlayerStart } from "../player/PlayerStart";
import { ProblemReport, type ReportMoment, type ReportWords } from "./ProblemReport";
import { framePng, stageShot } from "./stageShot";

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
/** whether the profile's list of changed files is unfolded (folded by default) */
const PROFILE_FILES_KEY = "redune.game.profileFiles";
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
const storageOf = (): Storage | null => {
  try {
    return localStorage;
  } catch {
    return null;
  }
};
function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* private mode */
  }
}

const NO_ROOMS: HdRoomsLoaded["rooms"] = [];
/** The key that switches HD pictures on and off while playing (the one left of 1). */
const HD_KEY = "Backquote";
const HD_KEY_LABEL = "`";
/** The key that reports a problem while playing. */
const REPORT_KEY = "F8";
const isSave = (p: string) => /\.SAV$/i.test(p) && !p.includes("/");
const baseName = (p: string) => p.replace(/\\/g, "/").split("/").pop() || p;

/** Screenshots: as shown, or the game's own 320×200 pixels (a reference for an HD repaint). */
function ScreenshotMenu(props: { disabled: boolean; onShot: (original: boolean) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const shot = (original: boolean) => {
    setOpen(false);
    props.onShot(original);
  };
  return (
    <div className="menu-wrap" ref={box}>
      <button className="btn" data-testid="game-shot" disabled={props.disabled} onClick={() => setOpen((o) => !o)} title={props.disabled ? "Start the game to take a screenshot" : "Take a screenshot"}>
        📷 ▾
      </button>
      {open && !props.disabled && (
        <div className="menu-pop">
          <button className="btn" data-testid="game-shot-shown" onClick={() => shot(false)} title="What you see, with the upscaling filter and HD pictures">
            📷 as shown
          </button>
          <button className="btn" data-testid="game-shot-original" onClick={() => shot(true)} title="The game's own frame, pixel for pixel: send it as a reference for an HD repaint">
            🖼 the game's 320×200 pixels
          </button>
        </div>
      )}
    </div>
  );
}

/** Four corners pointing out. */
/**
 * When a save was written (date and time on this computer) and the game's own
 * clock in it (day and hour, the file's first word DS:2).
 */
function SaveWhen({ file }: { file: GameFile }) {
  const [clock, setClock] = useState<{ day: number; hour: number } | null>(null);
  useEffect(() => {
    let live = true;
    saveClock(file.blob)
      .then((c) => live && setClock(c))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [file.blob]);
  const at = modifiedOf(file);
  const when = at ? new Date(at) : null;
  return (
    <span className="small" data-testid="save-when" style={{ whiteSpace: "nowrap" }}>
      {when ? (
        <span title={when.toLocaleString()}>{when.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>
      ) : (
        <span className="muted" title="Kept before saves had dates: the date shows from the next time the game writes this save.">
          date unknown
        </span>
      )}
      {clock && (
        <span className="muted" title="The game's clock in this save">
          {" "}
          · day {clock.day}, hour {clock.hour}
        </span>
      )}
    </span>
  );
}

function FullscreenIcon() {
  return (
    <svg className="icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1.5 5.5v-4h4M10.5 1.5h4v4M14.5 10.5v4h-4M5.5 14.5h-4v-4" />
    </svg>
  );
}

/** What's kept when a report is begun, besides what the box shows. */
interface Kept extends ReportMoment {
  at: Date;
  frame: Promise<Uint8Array | null>;
  live: Promise<{ save: LiveSave | null; why: string }>;
  tell: Record<string, unknown> | null;
  hd: Record<string, unknown>;
  run: RunState;
  /** the game went on until then: it goes on again afterwards */
  resume: boolean;
}
/** Which ReDune this is (vite.config.ts, from git); null when it can't say. */
const buildInfo = (): Promise<BuildInfo | null> =>
  fetch("redune-build.json", { cache: "no-store" })
    .then((r) => (r.ok && (r.headers.get("content-type") || "").includes("json") ? (r.json() as Promise<BuildInfo>) : null))
    .catch(() => null);

/** The player package (src/player/): the game alone, with one built-in profile and nothing of the studio. */
export interface PlayerSetup {
  /** the player's Dune, when it's next to the program (tools/launcher) */
  local: { name: string; size: number; modified?: number; url: string }[];
}

export function GameStudio(props: { active?: boolean; player?: PlayerSetup }) {
  const active = props.active ?? true;
  const player = props.player;
  const openIn = useOpenIn();
  const [files, setFiles] = useState<GameFileSet>(new Map());
  // Profiles are shared with the profile bar at the top of the app.
  const pf = useProfiles();
  const profiles = pf.profiles;
  const profileId = pf.activeId;
  const profileNote = pf.note;
  const setProfileNote = pf.setNote;
  const [nameDraft, setNameDraft] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [packSave, setPackSave] = useState(false);
  const repoPacks = useRepoPacks(!player);
  // On unless the player turned it off: the files only ever live in this browser.
  const [remember, setRemember] = useState<boolean>(() => readLocal(REMEMBER_KEY, { on: true }).on);
  const [profileFilesOpen, setProfileFilesOpen] = useState<boolean>(() => readLocal(PROFILE_FILES_KEY, { open: false }).open);
  const toggleProfileFiles = () =>
    setProfileFilesOpen((v) => {
      writeLocal(PROFILE_FILES_KEY, { open: !v });
      return !v;
    });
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
  // The live link into the running game's memory (GameLive: mini-map, meetings).
  const [link, setLink] = useState<MemLink | null>(null);
  const [meetingOpen, setMeetingOpen] = useState(false);
  const audioRef = useRef<DosAudio | null>(null);
  const keysDown = useRef<Set<number>>(new Set());
  const frames = useRef(0);
  // HD pictures: which go over each frame (read by the frame callback, which outlives renders).
  const hdRef = useRef<HdFrames | null>(null);
  hdRef.current ??= new HdFrames();
  const hd = hdRef.current;
  /** pushes the last frame again when the game's picture has stopped changing */
  const stillTimer = useRef(0);
  /** what goes into the game's frames before they're shown (GameLive: the station's figure on the map) */
  const patchRef = useRef<FramePatch | null>(null);
  const patched = useRef<Uint8Array | null>(null);
  const [patchRev, setPatchRev] = useState(0);
  const lastFrame = useRef<{ w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null>(null);
  // For a problem report (game/problemReport.ts): the last frames, what the live link knows, the report being written.
  const trail = useRef<FrameTrail | null>(null);
  const tellRef = useRef<(() => Record<string, unknown>) | null>(null);
  const [report, setReport] = useState<Kept | null>(null);
  useEffect(() => watchErrors(), []);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);
  const profileZipInput = useRef<HTMLInputElement>(null);

  const profile = pf.active;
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
  // (the live part needs the map, the fonts…: also from files picked just now)
  const liveSource = useMemo(() => createAssetSource(player ? undefined : fetchGame, () => filesRef.current), [baseSig]); // eslint-disable-line react-hooks/exhaustive-deps
  const [hdBusy, setHdBusy] = useState(false);
  useEffect(() => {
    if (!hdFiles.length) {
      setHdRooms(null);
      return;
    }
    let live = true;
    setHdBusy(true);
    const source = assetSourceOver(() => ({ profile: overrides, profileName: profile?.name || "", base: filesRef.current }));
    loadHdRooms(hdFiles, source)
      .then((r) => {
        if (live) setHdRooms(r);
      })
      .finally(() => live && setHdBusy(false));
    return () => {
      live = false;
    };
  }, [hdFiles, overrides, baseSig]); // eslint-disable-line react-hooks/exhaustive-deps
  // The old testing station (engine/station.ts) has pictures of its own, over
  // the caves and views the game draws there: read once it's on your map, used
  // instead of the profile's while the live link says it's what you see. A cave
  // stands for several rooms there, so the set follows the room you're in
  // (game/stationSet.ts).
  const [stationNow, setStationNow] = useState<{ found: boolean; inView: boolean; look: StationLook }>({ found: false, inView: false, look: NEW_LOOK });
  const [stationRooms, setStationRooms] = useState<HdRoomsLoaded["rooms"] | null>(null);
  const profileAtlas = hdRooms?.charAtlas ?? null;
  const stationSet = useMemo(() => {
    if (!stationNow.found || !hdFiles.length || !hdRooms) return null;
    const source = assetSourceOver(() => ({ profile: overrides, profileName: profile?.name || "", base: filesRef.current }));
    return new StationSet(hdFiles, source, { charAtlas: profileAtlas });
  }, [stationNow.found, hdRooms]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!stationSet) {
      setStationRooms(null);
      return;
    }
    let live = true;
    const { look } = stationNow;
    stationSet.load(look).then(
      (rooms) => {
        if (!live) return;
        setStationRooms(rooms);
        void stationSet.ahead(look, () => live).catch(() => {});
      },
      () => live && setStationRooms(null),
    );
    return () => {
      live = false;
    };
  }, [stationSet, lookKey(stationNow.look)]); // eslint-disable-line react-hooks/exhaustive-deps
  hd.on = settings.hd;
  const hdList = (stationNow.inView ? stationRooms : hdRooms?.rooms) || NO_ROOMS;
  hd.setRooms(hdList);
  // (which rooms look alike: worked out once per set, ahead of the first step)
  useEffect(() => {
    const t = window.setTimeout(() => hd.warm(), 0);
    return () => window.clearTimeout(t);
  }, [hdList, hd]);

  const update = (patch: Partial<Settings>) =>
    setSettings((s) => {
      const n = { ...s, ...patch };
      writeLocal(SETTINGS_KEY, n);
      return n;
    });

  // ---- file loading -------------------------------------------------------
  useEffect(() => {
    (remember ? loadGameFiles() : Promise.resolve(null)).then((set) => {
      if (set && set.size) {
        // Anything added meanwhile (e.g. a save sent from the Save editor) wins.
        setFiles((prev) => new Map([...set, ...prev]));
        setStatus(player ? "" : `Loaded ${set.size} game files saved on this device.`);
      }
      if (player?.local.length && !(set && checkGameFiles(set).ready)) void loadLocal(player.local);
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
    if (player) return;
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

  /** The player's Dune next to the program: no need to ask for it. */
  const loadLocal = async (local: PlayerSetup["local"]) => {
    setBusy(true);
    try {
      const out: GameFile[] = [];
      for (const f of local) {
        setStatus(`Found your Dune next to ReDune: reading ${f.name} (${formatSize(f.size)})…`);
        const r = await fetch(f.url);
        if (!r.ok) throw new Error(`${f.name}: HTTP ${r.status}`);
        out.push({ path: f.name, blob: await r.blob(), modified: f.modified });
      }
      await addEntries(out, "Found your Dune next to ReDune");
    } catch (e) {
      setStatus(`Found your Dune next to ReDune, but couldn't read it (${e instanceof Error ? e.message : e}). Choose its folder instead.`);
    } finally {
      setBusy(false);
    }
  };

  // ---- profiles -------------------------------------------------------------
  // Named sets of changed files over your own (never-changed) game files; the
  // store is shared with the profile bar (ProfileContext.tsx).
  const inbox = useRef<{ files: GameFile[]; from?: TabId } | null>(null);
  const selectProfile = (id: string) => pf.select(id);
  useEffect(() => setConfirmDelete(false), [profileId]);
  // Switching profiles mid-game would leave the running game on the old files.
  useEffect(() => {
    pf.setLocked(run === "idle" ? null : "Stop the game to switch profiles");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  useEffect(() => {
    setNameDraft(profile?.name || "");
  }, [profile?.id, profile?.name]);

  /** Store changed files in the active profile (a new one when on "Original game"). */
  const addToProfile = async (list: GameFile[], from?: TabId) => {
    const r = await pf.addFiles(list, from);
    if (!r) return;
    const names = list.map((f) => f.path).join(", ");
    const hdOnly = list.every((f) => isHdPath(f.path));
    setProfileNote(
      `${names} saved in “${r.profile.name}”${r.created ? ", a new profile, so “Original game” stays untouched" : ""}. ` +
        (hdOnly
          ? "HD pictures show right away."
          : runRef.current !== "idle"
            ? "Stop and start the game to use it."
            : "The game uses it every time it starts, until you pick another profile."),
    );
  };

  /** Is this picked file a change to one of the game's own files? */
  const isChange = (path: string) =>
    isGameResource(path) && (filesRef.current.has(keyOf(path)) || filesRef.current.has("DUNE.DAT"));

  const createProfile = () => pf.create();
  const duplicateProfile = () => pf.duplicate();
  const renameProfile = () => {
    if (!profile) return;
    const name = nameDraft.trim().slice(0, 60);
    if (!name || name === profile.name) {
      setNameDraft(profile.name);
      return;
    }
    pf.rename(name);
  };
  const deleteCurrentProfile = () => {
    if (!profile) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    pf.removeActive();
  };
  const revertProfileFile = (key: string) => pf.revert(key);
  const editProfileFile = async (f: { path: string; blob: Blob; from?: string }) => {
    const bytes = new Uint8Array(await f.blob.arrayBuffer());
    const tab = detectAssetType(f.path, bytes) || (f.from as TabId | undefined);
    if (tab && tab !== "game") openIn(tab, f.path, bytes);
    else setProfileNote(`No Studio tab edits ${f.path}.`);
  };
  const shareProfile = () => pf.share();
  const importProfile = (zip: Blob, fileName: string) => pf.importZip(zip, fileName);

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

  /** (a player isn't told about extracted files) */
  const missing = (join: string, list = check.missing) => list.map((m) => (player ? m.replace(/ \(or .*$/, "") : m)).join(join);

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
        next = keepSaves(set, filesRef.current); // a whole install (EXE + DUNE.DAT or extracted files): replace
        setFiles(next);
        if (remember)
          saveGameFiles(next).then((ok) => {
            if (!ok) setStatus("This browser couldn't keep the files for next time (storage full or private mode).");
          });
      } else {
        next = new Map([...files, ...set]);
        addFiles([...set.values()]);
      }
      const c = checkGameFiles(new Map([...next, ...overrides]));
      setStatus(
        `${from}: ${set.size} file${set.size === 1 ? "" : "s"}.` +
          (c.ready ? " Ready to play." : ` Still missing: ${missing(", ", c.missing)}.`),
      );
    } catch (e) {
      setStatus(`Couldn't read the files: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };

  /** Dune's own files out of a folder that may hold thousands of others. */
  const addFolder = async (folder: Folder) => {
    setBusy(true);
    setStatus("Looking for Dune in that folder…");
    try {
      const found = await findGame(folder, !!player);
      if (found) await addEntries(found, folder.name ? `“${folder.name}”` : "Folder");
      else setStatus("Neither DNCDPRG.EXE nor DUNE.DAT is in that folder. Choose the one they're in.");
    } catch (e) {
      setStatus(`Couldn't read the folder: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(false);
    }
  };
  /** Ask for the folder; the old box only where the browser has nothing better. */
  const chooseFolder = async () => {
    if (!canPickFolder()) return folderInput.current?.click();
    try {
      const folder = await pickFolder();
      if (folder) await addFolder(folder);
    } catch {
      folderInput.current?.click();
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
      addFiles([{ path, blob, modified: Date.now() }]);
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
  /** Show a frame of the game, with what we put into it (a copy: the emulator may reuse its buffer). */
  const showFrame = (r: GameRenderer, f: { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null }, again = false) => {
    let { rgb, rgba } = f;
    const src = rgba ?? rgb;
    const patch = patchRef.current;
    if (patch && src && f.w === ROOM_W && f.h === SCREEN_H) {
      if (patched.current?.length !== src.length) patched.current = new Uint8Array(src.length);
      patched.current.set(src);
      if (patch(patched.current, src, rgba ? 4 : 3)) {
        if (rgba) rgba = patched.current;
        else rgb = patched.current;
      }
    }
    const { overlay, old } = hd.push(src, f.rgba ? 4 : 3, f.w, f.h, performance.now());
    trail.current?.add(src, f.rgba ? 4 : 3, f.w, f.h, performance.now(), `${overlay?.key ?? ""}${old ? "+old" : ""}`);
    r.pushFrame(f.w, f.h, rgb, rgba, overlay, old);
    // The game sends a frame only when its screen changes: once none has come
    // for a moment, what's left of the picture before goes, and a room that
    // looked half drawn is looked at again (once).
    window.clearTimeout(stillTimer.current);
    if (old || (hd.unsettled && !again))
      stillTimer.current = window.setTimeout(() => {
        if (lastFrame.current && rendererRef.current === r) showFrame(r, lastFrame.current, true);
      }, STILL_MS + 30);
  };

  // Upload the pictures to the GPU as soon as they're loaded, not on first sight.
  useEffect(() => {
    rendererRef.current?.preloadOverlays([...hdPictures(hdRooms?.rooms || []), ...hdPictures(stationRooms || [])]);
    rendererRef.current?.setCharAtlas(hdRooms?.charAtlas ?? null);
    hd.charAtlas = hdRooms?.charAtlas ?? null;
  }, [hdRooms, stationRooms]);

  // A picture added, or the box ticked, shows at once: the game only sends a
  // frame when its screen changes, so redo the last one.
  useEffect(() => {
    const f = lastFrame.current;
    const r = rendererRef.current;
    if (!f || !r || runRef.current === "idle") return;
    showFrame(r, f);
  }, [hdRooms, stationRooms, stationNow.inView, settings.hd, patchRev]); // eslint-disable-line react-hooks/exhaustive-deps

  // The player package starts once its pictures are ready: the first room is a new one too.
  const waiting = !!player && hdBusy && settings.hd;
  const start = async () => {
    if (!check.ready || run !== "idle" || argsError || waiting) return;
    // Create the audio context inside the click so browsers allow sound.
    const audio = new DosAudio(44100);
    audio.setVolume(settings.volume);
    audio.resume();
    audioRef.current = audio;
    setRun("booting");
    setStatus("");
    trail.current = new FrameTrail();
    gameLog.note(`started (${args}, ${settings.cycles} cycles, ${profile ? `profile “${profile.name}”` : "original game"})`);
    try {
      const conf = buildDosboxConf({ args, cycles: settings.cycles, rate: 44100 });
      // HD pictures are drawn by the browser, not the game, and WORLD/ files are
      // the rebuilt game's (Play tab): keep them off its drive.
      let list = [...merged.values()].filter((f) => !isHdPath(f.path) && !isWorldFile(f.path));
      if (check.dat && check.loose.length) {
        // Loose game files win over their DUNE.DAT copies: hide those entries
        // in the archive index (no rebuild; the rest of the archive is as-is).
        setProgress("Preparing your loose files…");
        const datFile = check.dat;
        const { blob, hidden } = await hideDatEntries(datFile.blob, check.loose.map((f) => f.path));
        if (hidden.length) list = list.map((f) => (f === datFile ? { path: f.path, blob } : f));
      }
      // The live link can answer before the boot is over (then it waits for it) or long after.
      let booted: CommandInterface | null = null;
      let early: MemLink | null = null;
      const ci = await catchWorkers(
        () =>
          bootDos(list, conf, (p) => {
            if (p.stage === "loading-emulator") setProgress("Loading the DOS emulator…");
            else if (p.stage === "reading-files") setProgress(`Reading game files… ${formatSize(p.done || 0)} / ${formatSize(p.total || 0)}`);
            else setProgress("Starting DOSBox…");
          }),
        (l) => {
          if (!booted) early = l;
          else if (ciRef.current === booted) setLink(l);
        },
      );
      booted = ci;
      ciRef.current = ci;
      if (early) setLink(early);
      const r = rendererRef.current!;
      ci.events().onFrame((rgb, rgba) => {
        frames.current++;
        const w = ci.width();
        const h = ci.height();
        lastFrame.current = { w, h, rgb, rgba };
        showFrame(r, { w, h, rgb, rgba });
      });
      ci.events().onSoundPush((s) => audioRef.current?.push(s));
      ci.events().onExit(() => {
        ciRef.current = null;
        setLink(null);
        setMeetingOpen(false);
        setRun("idle");
        gameLog.note("the emulator ended");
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
      gameLog.note(`the emulator didn't start: ${e instanceof Error ? e.message : e}`, true);
    }
  };

  /**
   * Copy the game's .SAV files out of the emulator into your game files (and
   * the browser cache). Runs every few seconds while the game is on, when the
   * page is hidden or closed, and on Stop, so a refresh doesn't lose a save.
   */
  const syncing = useRef<Promise<string[]> | null>(null);
  /** the save the game wrote last while running here */
  const lastSave = useRef<string | null>(null);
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
        changed.push({ path: name, blob: new Blob([bytes.slice().buffer]), modified: Date.now() });
        lastSave.current = name;
      }
      if (changed.length) {
        // Update the ref at once so the next tick doesn't copy them again.
        const next = new Map(filesRef.current);
        for (const f of changed) next.set(keyOf(f.path), f);
        filesRef.current = next;
        addFiles(changed);
        gameLog.note(`saved: ${changed.map((f) => f.path).join(", ")}`);
      }
      return changed.map((f) => f.path);
    } catch (e) {
      if (ciRef.current === ci) {
        setStatus(`Couldn't read saves from the emulator: ${e instanceof Error ? e.message : e}`);
        gameLog.note(`couldn't read the saves: ${e instanceof Error ? e.message : e}`, true);
      }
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
    gameLog.note("stopped by the player");
    const n = (await syncSaves()).length;
    for (const k of keysDown.current) ci.sendKeyEvent(k, false);
    keysDown.current.clear();
    ciRef.current = null;
    setLink(null);
    setMeetingOpen(false);
    await ci.exit().catch(() => {});
    audioRef.current?.close();
    audioRef.current = null;
    setRun("idle");
    setStatus(n ? `Stopped. ${n} save file${n === 1 ? "" : "s"} copied into your game files.` : "Stopped.");
  };

  /**
   * Carry on in the Play tab (the rebuilt game: the desert mini-map, meetings,
   * new places): the save the game wrote last here, else the one furthest in
   * game time (its first word, DS:2). The game is paused, not stopped.
   */
  const continueInPlay = async () => {
    if (run === "running" || run === "paused") await syncSaves();
    const saves = [...filesRef.current.values()].filter((f) => isSave(keyOf(f.path)));
    let pick = saves.find((f) => keyOf(f.path) === keyOf(lastSave.current ?? "")) ?? null;
    if (!pick && saves.length) {
      const times = await Promise.all(saves.map(async (f) => new DataView(await f.blob.slice(0, 2).arrayBuffer()).getUint16(0, true)));
      pick = saves[times.indexOf(Math.max(...times))];
    }
    if (!pick) {
      setStatus("No save yet: save in the game first (Others… → SAVE GAME), then press 🚶 Continue in Play tab again.");
      return;
    }
    if (run === "running") togglePause();
    const bytes = new Uint8Array(await pick.blob.arrayBuffer());
    openIn("play", pick.path, bytes);
  };

  /** Pause / resume for a meeting in the desert (GameLive); no-ops when already so. */
  const pauseGame = () => {
    const ci = ciRef.current;
    if (!ci) return;
    ci.pause();
    audioRef.current?.ctx.suspend();
    setRun((r) => (r === "running" ? "paused" : r));
  };
  const resumeGame = () => {
    const ci = ciRef.current;
    if (!ci) return;
    ci.resume();
    audioRef.current?.ctx.resume();
    setRun((r) => (r === "paused" ? "running" : r));
    stageRef.current?.focus();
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

  // ---- a problem report --------------------------------------------------
  /** Keep this moment (the screen, the last frames, the memory) and ask what went wrong. */
  const beginReport = () => {
    const stage = stageRef.current;
    const r = rendererRef.current;
    if (!stage || !r || report) return;
    const live = runRef.current === "running";
    // the screen first, before anything on it changes
    r.draw();
    const f = lastFrame.current;
    const px = f?.rgba ?? f?.rgb;
    const on = runRef.current !== "idle";
    const kept: Kept = {
      t: performance.now(),
      at: new Date(),
      trail: trail.current?.copy() ?? { w: ROOM_W, h: SCREEN_H, shots: [], data: [] },
      screen: stageShot(stage, r.canvas).catch(() => null),
      frame: on && f && px ? framePng(px.slice(), f.w, f.h).catch(() => null) : Promise.resolve(null),
      tell: tellRef.current?.() ?? null,
      hd: {
        on: settings.hd,
        shown: r.overlayKey || "the game's own picture",
        "station's pictures": stationNow.inView,
        look: stationNow.found ? stationNow.look : undefined,
        rooms: hdList.map((x) => ({ id: x.id, key: x.key, path: x.path })),
        problems: hdRooms?.problems.length ? hdRooms.problems : undefined,
      },
      live: Promise.resolve({ save: null, why: "" }),
      run: runRef.current,
      resume: live,
    };
    if (live) pauseGame();
    kept.live = (async () => {
      if (!on) return { save: null, why: "the game wasn't running" };
      if (!link) return { save: null, why: "no live link to the game" };
      const last = newestSaves(filesRef.current.values())[0];
      const save = await readLiveSave(link, last ? new Uint8Array(await last.blob.arrayBuffer()) : null);
      return { save, why: save ? "" : `the game's memory couldn't be read (${link.reason || "it's gone"})` };
    })().catch((e) => ({ save: null, why: `the game's memory couldn't be read: ${e instanceof Error ? e.message : e}` }));
    setReport(kept);
  };
  const endReport = () => {
    const was = report;
    setReport(null);
    if (was?.resume && ciRef.current) resumeGame();
    else stageRef.current?.focus();
  };
  const saveReport = async (kept: Kept, words: ReportWords): Promise<{ name: string; size: number }> => {
    if (kept.run !== "idle") await syncSaves();
    const [screen, frame, live, build] = await Promise.all([kept.screen, kept.frame, kept.live, buildInfo()]);
    const saves = newestSaves(filesRef.current.values());
    const gl = rendererRef.current?.graphics();
    const kinds = [...filesRef.current.keys()];
    const full: Report = {
      format: REPORT_FORMAT,
      version: REPORT_VERSION,
      at: kept.at.toISOString(),
      local: localStamp(kept.at),
      clock: kept.t,
      text: words.text,
      moment: words.moment,
      build,
      browser: { agent: navigator.userAgent, graphics: gl ?? "no WebGL2", screen: `${screen ? "" : "(no picture) "}${window.innerWidth}×${window.innerHeight} at ${window.devicePixelRatio}`, full: !!document.fullscreenElement },
      game: {
        state: kept.run,
        exe: exeInfo ? (exeInfo.version ?? `unknown (sha256 ${exeInfo.hash})`) : "none",
        arguments: args,
        files: `${kinds.length}${filesRef.current.has("DUNE.DAT") ? `, DUNE.DAT ${filesRef.current.get("DUNE.DAT")!.blob.size} bytes` : ", no DUNE.DAT"}${kinds.some(isVoicePath) ? ", voices" : ""}`,
        size: lastFrame.current ? `${lastFrame.current.w}×${lastFrame.current.h}` : undefined,
        status: status || undefined,
      },
      settings: { ...settings },
      profile: profile ? { name: profile.name, files: profile.files.map((x) => ({ path: x.path, size: x.blob.size })) } : null,
      hd: kept.hd,
      live: kept.tell,
      now: live.save ? { map: live.save.map, book: live.save.book } : null,
      saves: await describeSaves(saves),
      storage: ourStorage(storageOf()),
      log: gameLog.lines(),
      missing: [...(screen ? [] : ["SCREEN.PNG: the browser wouldn't make it"]), ...(live.save ? [] : [`NOW.SAV: ${live.why}`]), ...(kept.trail.shots.length ? [] : ["FRAMES.BIN: no frame of the game yet"]), ...(build ? [] : ["which ReDune it is"])],
    };
    const zip = await packReport(full, { screen, game: frame, trail: kept.trail, live: live.save, saves, profile: profile?.files ?? [] });
    const name = reportName(full);
    downloadBytes(name, new Uint8Array(await zip.arrayBuffer()));
    return { name, size: zip.size };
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
  const toggleHd = () => update({ hd: !hd.on });
  const onKey = (e: React.KeyboardEvent, pressed: boolean) => {
    // Our own key: switch between the HD pictures and the original graphics (never sent to the game).
    if (e.code === HD_KEY) {
      e.preventDefault();
      if (pressed && !e.repeat) toggleHd();
      return;
    }
    if (e.code === REPORT_KEY) {
      e.preventDefault();
      if (pressed && !e.repeat) beginReport();
      return;
    }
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
            {!player && (
              <span className="small muted" title="The profile the game starts with (see Profile below)">
                {profile ? <Tag color="var(--purple)">{profile.name}</Tag> : <Tag color="var(--dim)">original game</Tag>}
              </span>
            )}
            {hdList.length > 0 && (
              <button
                className={"btn hd-switch" + (settings.hd ? " on" : "")}
                onClick={toggleHd}
                title={
                  settings.hd
                    ? `Your HD pictures are on: click (or key ${HD_KEY_LABEL} while playing) for the original graphics${stats.hd ? `. Showing: ${stats.hd}` : ""}`
                    : `HD pictures are off, the original graphics are shown: click (or key ${HD_KEY_LABEL} while playing) to turn them on`
                }
              >
                {settings.hd ? (run !== "idle" && stats.hd ? "🖼 HD · on screen" : "🖼 HD on") : "🖼 HD off"}
              </button>
            )}
            {run === "idle" || run === "booting" ? (
              <button className="btn primary" disabled={!check.ready || run === "booting" || !!argsError || waiting} onClick={start}>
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
            {!player && <button
              className="btn"
              data-testid="game-to-play"
              onClick={continueInPlay}
              title="Open your latest save in the Play tab, the rebuilt game, which has the desert mini-map, the meetings in the desert and new places (save in the game first: Others… → SAVE GAME). The game here is paused."
            >
              🚶 Continue in Play tab
            </button>}
            <ScreenshotMenu disabled={run === "idle"} onShot={screenshot} />
            <button
              className="btn"
              data-testid="game-report"
              onClick={beginReport}
              title={`Something went wrong? Keep this moment (the screen, the last seconds, the game's state) in a file you can send to whoever is fixing it (key ${REPORT_KEY} while playing)`}
            >
              🐞 Report a problem
            </button>
            <button className="btn game-fullscreen" data-testid="game-fullscreen" onClick={fullscreen} title="Play full screen (Esc to leave)">
              <FullscreenIcon /> Full screen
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
          onDragOver={player && ((e) => (e.preventDefault(), setOver(true)))}
          onDragLeave={player && (() => setOver(false))}
          onDrop={
            player &&
            ((e) => {
              e.preventDefault();
              setOver(false);
              if (run === "idle") dropped(e.dataTransfer, !!player).then((list) => addEntries(list, "Dropped"));
            })
          }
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
                <button className="btn primary big" disabled={!!argsError || waiting} onClick={start}>
                  {waiting ? "Getting the pictures ready…" : "▶ Start Dune"}
                </button>
              ) : player ? (
                <PlayerStart
                  busy={busy}
                  over={over}
                  status={status}
                  exe={!!check.exe}
                  data={!!check.mode}
                  onFolder={() => void chooseFolder()}
                  onFiles={() => filesInput.current?.click()}
                />
              ) : (
                <div className="col" style={{ alignItems: "center", textAlign: "center" }}>
                  <button className="btn primary big" onClick={() => void chooseFolder()}>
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
          {run === "paused" && !meetingOpen && !report && (
            <div className="game-overlay">
              <button className="btn primary big" onClick={togglePause}>
                ▶ Resume
              </button>
            </div>
          )}
          {live && !focused && <div className="game-hint">Click the game to use the keyboard</div>}
          {run !== "idle" && hdList.length > 0 && (
            <button
              className={"game-hd-toggle" + (settings.hd ? " on" : "")}
              onClick={(e) => {
                e.stopPropagation();
                toggleHd();
                stageRef.current?.focus();
              }}
              title={settings.hd ? `HD pictures on: click for the original graphics (key ${HD_KEY_LABEL})` : `HD pictures off: click to turn them on (key ${HD_KEY_LABEL})`}
            >
              {settings.hd ? "HD on" : "HD off"}
            </button>
          )}
          {/* (full screen has no buttons above the game) */}
          {run !== "idle" && !report && (
            <button className="game-report-fs" data-testid="game-report-fs" onClick={(e) => (e.stopPropagation(), beginReport())} title={`Report a problem (key ${REPORT_KEY})`}>
              🐞
            </button>
          )}
          {report && <ProblemReport moment={report} onSave={(w) => saveReport(report, w)} onClose={endReport} />}
        </div>

        <GameLive
          link={link}
          on={run === "running" || run === "paused"}
          pause={pauseGame}
          resume={resumeGame}
          overlayHost={stageRef.current}
          onMeeting={setMeetingOpen}
          onStation={setStationNow}
          onFramePatch={(p) => {
            if (p === patchRef.current) return;
            patchRef.current = p;
            setPatchRev((n) => n + 1);
          }}
          hdOn={settings.hd}
          drawn={() => !hd.unsettled}
          view={() => {
            const r = rendererRef.current;
            return r ? { ...r.view, frameH: r.frameH || 200 } : null;
          }}
          frame={() => lastFrame.current}
          tell={tellRef}
          quiet={!!player}
          source={liveSource}
        />
        {!player && <div className="small muted" style={{ marginTop: 6 }} data-testid="game-play-note">
          The desert mini-map and the meetings in the desert work here, read from the game's memory (Live, above). New
          places are only in the <b>Play tab</b> (the rebuilt game): save in the game (Others… → SAVE GAME), then{" "}
          <b>🚶 Continue in Play tab</b>.
        </div>}
        <div className="row small muted" style={{ marginTop: 8 }}>
          {player && check.ready && status && <span>{status}</span>}
          {!player && run !== "idle" && (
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
              {SOUND_PRESETS.filter((p) => !player || p.id !== "custom").map((p) => (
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
            HD pictures{player ? "" : hdFiles.length ? ` (${hdList.length} in this profile)` : profile ? " (none in this profile)" : " (none: “Original game” has no changes)"}
          </label>
        </div>

        {!player && <div className="small muted" style={{ marginTop: 10, lineHeight: 1.6 }}>
          The mouse moves the game's own cursor; left and right click work as on a PC. Click the picture once so the
          keyboard goes to the game. The game runs in DOSBox (WebAssembly, from the GPL-2.0 js-dos project), exactly as
          it shipped. HD room pictures added from the Rooms tab (🖼 HD picture…) replace a room's walls, floor and
          furniture on screen, while characters, the cursor and the menu stay drawn by the game; see{" "}
          <code>docs/hd_asset_overrides.md</code>.
        </div>}
      </Panel>

      {!player && <div id="game-profile" />}
      {!player && <Panel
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
              {repoPacks.available && (
                <button
                  className={"btn" + (packSave ? " primary" : "")}
                  onClick={() => setPackSave((v) => !v)}
                  title="Write this profile into a folder of the repo's packs/, to commit with git (npm run dev only)"
                >
                  📦 Save to packs/…
                </button>
              )}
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
        {profile && packSave && repoPacks.available && (
          <div style={{ marginTop: 8 }}>
            <SaveToPack />
          </div>
        )}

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
            {profile.files.length > 0 &&
              (() => {
                // the folded line: how many files of each kind, their size, and any HD picture not used
                const hdN = profile.files.filter((f) => isHdPath(f.path)).length;
                const worldN = profile.files.filter((f) => isWorldFile(f.path)).length;
                const gameN = profile.files.length - hdN - worldN;
                const bytes = profile.files.reduce((n, f) => n + f.blob.size, 0);
                const unused = hdRooms ? profile.files.filter((f) => isHdPath(f.path) && hdRooms.problems.some((r) => r.path === f.path)).length : 0;
                const last = Math.max(...profile.files.map((f) => f.updated));
                const parts = [
                  gameN && `${gameN} game file${gameN === 1 ? "" : "s"}`,
                  hdN && `${hdN} HD picture${hdN === 1 ? "" : "s"}`,
                  worldN && `${worldN} world file${worldN === 1 ? "" : "s"}`,
                ].filter(Boolean);
                return (
                  <div className="row small" style={{ marginTop: 8, gap: 8 }}>
                    <button
                      className="btn"
                      onClick={toggleProfileFiles}
                      aria-expanded={profileFilesOpen}
                      data-testid="profile-files-toggle"
                      title={profileFilesOpen ? "Fold the list of changed files" : "Show every changed file (edit, download or put back the original)"}
                    >
                      {profileFilesOpen ? "▾ Hide" : "▸ Show"} the {profile.files.length} changed file{profile.files.length === 1 ? "" : "s"}
                    </button>
                    <span className="muted">
                      {parts.join(", ")} · {formatSize(bytes)} · last change{" "}
                      {new Date(last).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" })}
                    </span>
                    {unused > 0 && (
                      <span className="warn">
                        {unused} HD picture{unused === 1 ? "" : "s"} not used{profileFilesOpen ? "" : ": show the files to see why"}
                      </span>
                    )}
                  </div>
                );
              })()}
            {profile.files.length ? (
              profileFilesOpen && (
                <table style={{ marginTop: 8 }} data-testid="profile-files">
                <tbody>
                  {profile.files.map((f) => {
                    const k = keyOf(f.path);
                    const hd = isHdPath(f.path);
                    const hdRoom = hd ? hdRooms?.rooms.find((r) => r.path === f.path || r.sky?.keys.some((k) => k.path === f.path)) : undefined;
                    const hdKey = hdRoom?.sky?.keys.find((k) => k.path === f.path);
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
                                  HD picture for {hdRoom.id}
                                  {hdKey ? `, painted for the ${skyName(hdKey.sky)}` : ""} ({(hdKey?.image ?? hdRoom.image).width}×{(hdKey?.image ?? hdRoom.image).height})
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
              )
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
      </Panel>}

      <Panel
        title={player ? "Your Dune and your saves" : "Your game files"}
        right={
          check.ready ? (
            <Tag color="var(--green)">ready</Tag>
          ) : (
            <Tag color="var(--red)">{files.size || (merged.size && !player) ? `missing ${missing(" + ")}` : player ? "not chosen yet" : "no files yet"}</Tag>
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
            dropped(e.dataTransfer, !!player).then((list) => addEntries(list, "Dropped"));
          }}
        >
          <button className="btn primary" disabled={busy} onClick={() => void chooseFolder()}>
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
              if (e.target.files?.length) void addFolder(folderOf([...e.target.files]));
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
            {player ? "or drop your Dune folder on the picture above. You need" : "or drop your Dune folder here. You need"} <code>DNCDPRG.EXE</code> (CD version) plus{player ? "" : " either"}{" "}
            <code>DUNE.DAT</code>{player ? "" : " or the files extracted from it"}. Nothing is uploaded.
          </span>
        </div>

        {files.size > 0 && (
          <table style={{ marginTop: 10 }}>
            <tbody>
              {shownRows.map(([k, f]) => (
                <tr key={k}>
                  <td className="mono">{f.path}</td>
                  <td className="muted">{formatSize(f.blob.size)}</td>
                  <td>{isSave(k) && <SaveWhen file={f} />}</td>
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
                        {!player && <button
                          className="btn"
                          title="Open this save in the Save editor"
                          onClick={() => f.blob.arrayBuffer().then((ab) => openIn("save", f.path, new Uint8Array(ab)))}
                        >
                          ⚔ edit
                        </button>}{" "}
                        {!player && <button
                          className="btn"
                          title="Walk around and talk in this save with the rebuilt game logic (Play tab)"
                          onClick={() => f.blob.arrayBuffer().then((ab) => openIn("play", f.path, new Uint8Array(ab)))}
                        >
                          🚶
                        </button>}{" "}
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
              {otherCount > 0 && !player && (
                <tr>
                  <td className="muted small" colSpan={5}>
                    + {otherCount.toLocaleString()} other file{otherCount === 1 ? "" : "s"}
                    {voiceRows ? ` (${voiceRows.toLocaleString()} voices)` : ""}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}

        {baseCheck.mode && !player && (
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
          {status && !player && <span className="small muted">{status}</span>}
        </div>
        {!player && <div className="small muted" style={{ marginTop: 6 }}>
          Your own files are never changed. To change the game, edit a file in any Studio tab and press “▶ Use in game”
          (or drop an edited file here): it goes into your profile above, and DUNE.DAT is never rebuilt. To play an edited
          save: “▶ Play this save” in the <b>Save editor</b>.
        </div>}
      </Panel>
    </div>
  );
}
