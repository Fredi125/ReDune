/**
 * Game tab: runs the player's own copy of Dune (CD v3.7) in the browser.
 *
 * DOSBox (WebAssembly, js-dos core) runs DNCDPRG.EXE in a worker; frames go
 * through our WebGL renderer (upscaling filters), audio through a small
 * WebAudio ring buffer, and keyboard/mouse back into the emulator. Files from
 * the Studio (a rebuilt DUNE.DAT, an edited save) can be dropped in as mods.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { CommandInterface } from "emulators";
import { Panel, Tag, downloadBytes } from "./shared";
import { useIncoming, useOpenIn } from "./routing";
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
import { FILTERS, GameRenderer, type FilterId } from "../game/renderer";
import { DosAudio } from "../game/audio";
import { clearGameFiles, deleteGameFile, loadGameFiles, putGameFiles, saveGameFiles } from "../game/store";

type RunState = "idle" | "booting" | "running" | "paused";

interface Settings {
  filter: FilterId;
  aspect: AspectMode;
  integer: boolean;
  sound: string;
  customArgs: string;
  cycles: CyclesSetting;
  volume: number;
}

const DEFAULTS: Settings = {
  filter: "sharp",
  aspect: "4:3",
  integer: false,
  sound: "adp",
  customArgs: "ADP330 SBP2227",
  cycles: 20000,
  volume: 0.8,
};
const SETTINGS_KEY = "redune.game.settings";
const REMEMBER_KEY = "redune.game.remember";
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

const isSave = (p: string) => /\.SAV$/i.test(p) && !p.includes("/");
const baseName = (p: string) => p.replace(/\\/g, "/").split("/").pop() || p;

export function GameStudio(props: { active?: boolean }) {
  const active = props.active ?? true;
  const openIn = useOpenIn();
  const [files, setFiles] = useState<GameFileSet>(new Map());
  const [mods, setMods] = useState<GameFileSet>(new Map());
  // On unless the player turned it off: the files only ever live in this browser.
  const [remember, setRemember] = useState<boolean>(() => readLocal(REMEMBER_KEY, { on: true }).on);
  const [settings, setSettings] = useState<Settings>(() => readLocal(SETTINGS_KEY, DEFAULTS));
  const [exeInfo, setExeInfo] = useState<{ hash: string; version: string | null } | null>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [run, setRun] = useState<RunState>("idle");
  const [progress, setProgress] = useState("");
  const [stats, setStats] = useState({ fps: 0, w: 0, h: 0, peak: 0 });
  const [focused, setFocused] = useState(false);
  const [repoData, setRepoData] = useState<{ name: string; size: number }[] | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<GameRenderer | null>(null);
  const ciRef = useRef<CommandInterface | null>(null);
  const audioRef = useRef<DosAudio | null>(null);
  const keysDown = useRef<Set<number>>(new Set());
  const frames = useRef(0);
  const folderInput = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const zipInput = useRef<HTMLInputElement>(null);

  const merged = useMemo(() => new Map([...files, ...mods]), [files, mods]);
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
      }
      const set = collectGameFiles(list);
      const fresh = checkGameFiles(set);
      let next: GameFileSet;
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
      const c = checkGameFiles(new Map([...next, ...mods]));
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

  useIncoming("game", (name, bytes) => {
    const blob = new Blob([bytes.slice().buffer]);
    const slashed = name.replace(/\\/g, "/");
    // Voices keep their speaker folder ("PA/PA190I.VOC"); anything else goes in the game folder.
    const path = (isVoicePath(slashed) ? slashed : baseName(name)).toUpperCase();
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
      setMods((m) => new Map(m).set(keyOf(path), { path, blob }));
      setStatus("Files from the Studio are used instead of your originals for this session (DUNE.DAT isn't rebuilt).");
    }
  });

  const removeFile = (key: string) => {
    if (mods.has(key)) {
      const m = new Map(mods);
      m.delete(key);
      setMods(m);
      return;
    }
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
      setStats({ fps: frames.current * 2, w: r?.frameW || 0, h: r?.frameH || 0, peak: audioRef.current?.peak || 0 });
      frames.current = 0;
    }, 500);
    return () => {
      clearInterval(t);
      ciRef.current?.exit().catch(() => {});
      audioRef.current?.close();
    };
  }, []);

  // ---- run control ------------------------------------------------------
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
      let list = [...merged.values()];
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
        r.pushFrame(ci.width(), ci.height(), rgb, rgba);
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
  const fileRows = [...merged.entries()].sort((a, b) => {
    const rank = (k: string) => (k === "DNCDPRG.EXE" ? 0 : k === "DUNE.DAT" ? 1 : isSave(k) ? 3 : 2);
    return rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0]);
  });
  const shownRows = fileRows.filter(([k]) => k === "DNCDPRG.EXE" || k === "DUNE.DAT" || isSave(k) || mods.has(k));
  const otherCount = fileRows.length - shownRows.length;
  const voiceRows = fileRows.filter(([k]) => isVoicePath(k)).length;

  return (
    <div className="col">

      <Panel
        title="Dune"
        accent="var(--green)"
        right={
          <div className="row">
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
        </div>

        <div className="small muted" style={{ marginTop: 10, lineHeight: 1.6 }}>
          The mouse moves the game's own cursor; left and right click work as on a PC. Click the picture once so the
          keyboard goes to the game. The game runs in DOSBox (WebAssembly, from the GPL-2.0 js-dos project), exactly as
          it shipped. Swapping in new HD artwork for rooms and characters is planned for the next stage; see{" "}
          <code>docs/hd_asset_overrides.md</code>.
        </div>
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

        {merged.size > 0 && (
          <table style={{ marginTop: 10 }}>
            <tbody>
              {shownRows.map(([k, f]) => (
                <tr key={k}>
                  <td className="mono">{f.path}</td>
                  <td className="muted">{formatSize(f.blob.size)}</td>
                  <td>
                    {mods.has(k) && <Tag color="var(--purple)">from Studio</Tag>}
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
                    {(mods.has(k) || isSave(k)) && (
                      <button className="btn" disabled={run !== "idle"} title={mods.has(k) ? "Go back to your original file" : "Remove this save"} onClick={() => removeFile(k)}>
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

        {check.mode && (
          <div className="row small" style={{ marginTop: 8 }}>
            {check.mode === "archive" ? (
              <>
                <Tag color="var(--blue)">DUNE.DAT archive</Tag>
                {check.loose.length > 0 && (
                  <span className="muted">
                    {check.loose.length} loose game file{check.loose.length === 1 ? "" : "s"} will be used instead of
                    {check.loose.length === 1 ? " its" : " their"} DUNE.DAT cop{check.loose.length === 1 ? "y" : "ies"} (the
                    archive isn't rebuilt).
                  </span>
                )}
              </>
            ) : (
              <>
                <Tag color="var(--green)">extracted files</Tag>
                <span className="muted">
                  {check.resources} of {check.resourcesTotal} game files
                  {check.missingResources.length > 0 && (
                    <span className="warn" title={check.missingResources.join(", ")}>
                      {" "}
                      ({check.missingResources.length} missing: the game stops with “file not found” if it needs one)
                    </span>
                  )}
                  , voices {check.voices.toLocaleString()} of {check.voicesTotal.toLocaleString()}
                  {check.voices === 0 ? " (speech will be silent; subtitles still show)" : ""}. No DUNE.DAT needed: the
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
          To play a mod: drop the edited file here (e.g. an exported <code>PHRASE11.HSQ</code>), or replace it in the{" "}
          <b>Archive</b> tab and press “▶ Play in Game tab”. Either way only that file changes; DUNE.DAT is never rebuilt.
          To play an edited save: “▶ Play this save” in the <b>Save editor</b>.
        </div>
      </Panel>
    </div>
  );
}
