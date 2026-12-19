/**
 * Play tab: walk and talk, rebuilt. The first slice of the game's logic
 * running in our own code (src/engine/) instead of the original program:
 * load a save, walk through the rooms, see the characters where the story
 * put them, talk to them with the game's own dialogue table, conditions and
 * phrases, and save back in the game's own format.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { loadCondit, conditionExpr, type ConditFile } from "../codecs/condit";
import { loadTextTable, type TextTable } from "../codecs/text";
import { DuneSave } from "../codecs/save";
import { GAME_STAGES } from "../codecs/constants";
import { DIRS, type Dir } from "../codecs/roomGraph";
import { createAssetSource } from "../game/assetSource";
import { loadGameFiles } from "../game/store";
import { EXTRA_DS, EXTRA_FIRST, GameMemory } from "../engine/memory";
import { decodeMap } from "../codecs/map";
import { canTakeOrnithopter, type Flight, isPackPlace, WorldMap } from "../engine/travel";
import { installPlaces, parsePlaces, PLACES_PATH } from "../engine/places";
import { roomEvent } from "../engine/events";
import { makeCtx } from "../engine/talk";
import { keyOf } from "../game/files";
import { useProfiles } from "./ProfileContext";
import { TravelMap } from "./PlayMap";
import { characters, gameTime, inRoom, location, place, roomInfo, type Way } from "../engine/world";
import { ACTION_NAMES, bookPages, conditionHolds, DIALOGUE_ENTRIES, entryPtr, ITEMS, kg, phraseIndex, SMUGGLER, smugglers, Talk, type Effect, type Line } from "../engine/talk";
import { tryWalk, type RoomEvent } from "../engine/events";
import { renderScene, renderView, sceneRgba, SceneFiles, type Scene } from "../engine/scene";
import { harvesterShown } from "../engine/vehicles";
import { hdTargetOf, indexPlayHd, placePicturePath, PlayHd, type HdFrame } from "../game/playHd";
import { drawEventPicture, EVENT_MAX_W, eventFiles, eventHeight, eventTint } from "../game/hdEvents";
import { browserQuestStore } from "../game/questStore";
import { hdRoomPath, hdViewPath } from "../game/hdOverlay";
import {
  canCallWorm,
  COLLAPSE_VIDEO,
  DESERT_PATH,
  DIR_NUMBER,
  desertRulesJson,
  desertView,
  type DesertRules,
  type DesertStep,
  hasStillsuits,
  isOriginalDesert,
  newDesertWalk,
  onFoot,
  parseDesertRules,
  STILLSUITS_STAGE,
  stepOut,
  SUN_PICTURE,
  telepathy,
  drankWaterOfLife,
  waitCommand,
  waitFor,
  walkDesert,
} from "../engine/desert";
import { framebufToRGBA, HnmFile } from "../codecs/hnm";
import { DesertPanel } from "./PlayDesert";
import {
  acceptJoin,
  FIND_INFO,
  isFind,
  takeFind,
  DEFAULT_EVENTS,
  type Encounter,
  EVENTS_PATH,
  eventRulesJson,
  type EventRules,
  followTracks,
  giveWater,
  meetText,
  newEventState,
  parseEventRules,
  pathEncounter,
  pathKinds,
  refuseJoin,
  rollEncounter,
  type EventKind,
  walkOn,
} from "../engine/encounters";
import { FootMaps, footStepTo, trailClue, type TrailClue } from "../engine/footMap";
import { drawTrailClue, hdTrailPath, trailFiles, trailInfo, trailKey } from "../game/trailClues";
import { formatString } from "../engine/text";
import { downloadBytes, fetchGame, hex, Panel, Tag } from "./shared";
import { useIncoming, useOpenIn } from "./routing";

const LANGUAGES: [number, string][] = [
  [1, "English"],
  [2, "Français"],
  [3, "Deutsch"],
  [4, "English (2)"],
  [5, "Italiano"],
  [6, "Español"],
  [7, "Français (2)"],
];
const ARROW: Record<Dir, string> = { up: "↑", right: "→", down: "↓", left: "←" };
const KEY_DIR: Record<string, Dir> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
const ROOM_ROWS = 152;

interface Said {
  who: string;
  text: string;
  line?: Line;
  /** what saying the line did (actions, book pages) */
  effects?: Effect[];
  /** said as you tried to leave / on arrival */
  when?: "leave" | "arrive";
  /** Paul's answer */
  you?: boolean;
  note?: string;
}

interface Texts {
  cf: ConditFile | null;
  command: TextTable | null;
  phrase: { 1: TextTable | null; 2: TextTable | null };
  missing: string[];
}

function wayTitle(w: Way): string {
  if (w.kind === "room") return `to room ${w.room}`;
  if (w.kind === "locked") return `room ${w.room}: a door the story opens later`;
  if (w.kind === "outside") return "out into the desert on foot";
  return "";
}

export function PlayRuntime({ active = true }: { active?: boolean }) {
  const sendTo = useOpenIn();
  const source = useMemo(() => createAssetSource(fetchGame), []);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const [lang, setLang] = useState(1);
  const [texts, setTexts] = useState<Texts | null>(null);
  const [save, setSave] = useState<{ sav: DuneSave; name: string; mem: GameMemory } | null>(null);
  const [rev, setRev] = useState(0);
  const [scene, setScene] = useState<Scene | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [talk, setTalk] = useState<Talk | null>(null);
  const [log, setLog] = useState<Said[]>([]);
  const [script, setScript] = useState<number | null>(null);
  const [gameSaves, setGameSaves] = useState<{ path: string; blob: Blob }[]>([]);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const hdCanvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const bump = () => setRev((r) => r + 1);
  const profiles = useProfiles();
  const [world, setWorld] = useState<{ map: Uint8Array; tablat: Uint8Array } | null | "missing">(null);
  const [placesText, setPlacesText] = useState<string | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [desertText, setDesertText] = useState<string | null>(null);
  /** DS:0x4735, which the game doesn't save: steps since you left a place */
  const walkRef = useRef(newDesertWalk());
  /** the sun (QSUN.HSQ) on screen for a moment, how strong */
  const [sun, setSun] = useState(0);
  const [sunScene, setSunScene] = useState<Scene | null>(null);
  /** the collapse: DEAD3.HNM's frames, and the one shown */
  const [cut, setCut] = useState<ImageData[] | null>(null);
  const [cutAt, setCutAt] = useState(0);
  const timers = useRef<number[]>([]);
  const [eventsText, setEventsText] = useState<string | null>(null);
  /** the meetings' memory (not saved), and the one happening now */
  const eventRef = useRef(newEventState());
  const [meeting, setMeeting] = useState<Encounter | null>(null);
  /** your map on foot, one square a step (with the original's steps) */
  const footMaps = useRef(new FootMaps<EventKind>(browserQuestStore));

  // The map: MAP.HSQ and TABLAT.BIN.
  useEffect(() => {
    let live = true;
    (async () => {
      const m = (await source.find("MAP.HSQ"))?.bytes;
      const t = (await source.find("TABLAT.BIN"))?.bytes;
      if (!live) return;
      try {
        setWorld(m && t ? { map: decodeMap(m), tablat: t } : "missing");
      } catch {
        setWorld("missing");
      }
    })();
    return () => {
      live = false;
    };
  }, [source]);

  // New places from the active profile (WORLD/PLACES.JSON).
  const placesFile = profiles.active?.files.find((f) => keyOf(f.path) === PLACES_PATH) ?? null;
  useEffect(() => {
    let live = true;
    if (!placesFile) setPlacesText(null);
    else placesFile.blob.text().then((t) => live && setPlacesText(t));
    return () => {
      live = false;
    };
  }, [placesFile]);

  // How walking in the desert goes, from the active profile (WORLD/DESERT.JSON).
  const desertFile = profiles.active?.files.find((f) => keyOf(f.path) === DESERT_PATH) ?? null;
  useEffect(() => {
    let live = true;
    if (!desertFile) setDesertText(null);
    else desertFile.blob.text().then((t) => live && setDesertText(t));
    return () => {
      live = false;
    };
  }, [desertFile]);
  const desert = useMemo(() => (desertText ? parseDesertRules(desertText) : { rules: { cellsPerStep: 0, collapseAfter: 68 } as DesertRules, problems: [] }), [desertText]);
  const rules = desert.rules;

  // Who you may meet in the desert, from the active profile (WORLD/EVENTS.JSON; rebuilt game only).
  const eventsFile = profiles.active?.files.find((f) => keyOf(f.path) === EVENTS_PATH) ?? null;
  useEffect(() => {
    let live = true;
    if (!eventsFile) setEventsText(null);
    else eventsFile.blob.text().then((t) => live && setEventsText(t));
    return () => {
      live = false;
    };
  }, [eventsFile]);
  const events = useMemo(() => (eventsText ? parseEventRules(eventsText) : { rules: DEFAULT_EVENTS, problems: [] as string[] }), [eventsText]);

  // The game's own text files, from the player's game files (or the repo's gamedata under npm run dev).
  useEffect(() => {
    let live = true;
    const get = async (n: string) => (await source.find(n))?.bytes ?? null;
    (async () => {
      const missing: string[] = [];
      const table = async (n: string) => {
        const b = await get(n);
        if (!b) missing.push(n);
        try {
          return b ? loadTextTable(b) : null;
        } catch {
          return null;
        }
      };
      const c = await get("CONDIT.HSQ");
      if (!c) missing.push("CONDIT.HSQ");
      const t: Texts = {
        cf: c ? loadCondit(c) : null,
        command: await table(`COMMAND${lang}.HSQ`),
        phrase: { 1: await table(`PHRASE${lang}1.HSQ`), 2: await table(`PHRASE${lang}2.HSQ`) },
        missing,
      };
      if (live) setTexts(t);
    })();
    return () => {
      live = false;
    };
  }, [source, lang]);

  // Saves the Game tab holds.
  useEffect(() => {
    loadGameFiles()
      .then((set) => setGameSaves(set ? [...set.values()].filter((f) => /\.SAV$/i.test(f.path) && !f.path.includes("/")) : []))
      .catch(() => {});
  }, []);

  const open = (name: string, bytes: Uint8Array) => {
    try {
      const sav = new DuneSave(bytes);
      const mem = new GameMemory(sav.data);
      setSave({ sav, name, mem });
      setTalk(null);
      setLog([]);
      setScript(null);
      setShowMap(false);
      walkRef.current = newDesertWalk();
      eventRef.current = newEventState();
      footMaps.current = new FootMaps<EventKind>(browserQuestStore);
      setMeeting(null);
      clearTimers();
      setSun(0);
      setCut(null);
      setError(place(mem).inside ? "" : onFoot(mem) ? "This save was made out in the desert: walk with the arrow keys." : "This save was made on the way somewhere: the map shows where.");
      bump();
    } catch (e) {
      setError("Couldn't read that save: " + e);
    }
  };
  useIncoming("play", (n, b) => {
    if (/\.SAV$/i.test(n)) open(n, b);
  });

  const mem = save?.mem ?? null;

  // The map for this save, with the profile's places on it.
  const travel = useMemo(() => {
    if (!mem || !world || world === "missing") return null;
    const map = new WorldMap(world.map, world.tablat);
    map.mark(mem);
    const parsed = placesText ? parsePlaces(placesText) : { places: [], problems: [] };
    const problems = [...parsed.problems, ...installPlaces(mem, map, parsed.places)];
    return { map, problems };
  }, [mem, world, placesText]);

  // The room, or out in the desert the picture you see there (loc_0380C),
  // with a quest path's clue when you're on its trail (not in the original).
  const [clue, setClue] = useState<{ clue: TrailClue; open: boolean } | null>(null);
  useEffect(() => {
    if (!mem) return;
    let live = true;
    const out = !place(mem).inside && onFoot(mem) && travel;
    const dv = out ? desertView(mem, travel.map, rules) : null;
    const fm = dv && isOriginalDesert(rules) ? footMapOf(mem) : null;
    const c = fm && !meeting ? trailClue(fm, dv!.green) : null;
    const harvester = dv && !meeting ? harvesterShown(mem, dv, isOriginalDesert(rules)) : null;
    const job = dv ? renderView(mem, files, dv.file, meeting?.figures ?? [], { harvester }) : renderScene(mem, files);
    job.then((s) => {
      if (!live) return;
      setScene(s);
      setClue(c ? { clue: c, open: !dv!.place } : null);
    });
    return () => {
      live = false;
    };
  }, [mem, rev, files, travel, rules, meeting]);
  useEffect(() => {
    if (!mem || !sun) return;
    let live = true;
    renderView(mem, files, SUN_PICTURE).then((s) => live && setSunScene(s));
    return () => {
      live = false;
    };
  }, [mem, sun, files]);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    if (cut) {
      ctx.putImageData(cut[Math.min(cutAt, cut.length - 1)], 0, 0);
      return;
    }
    const sunny = sun && sunScene && !sunScene.missing.includes(SUN_PICTURE);
    const s = sunny ? sunScene : scene;
    if (!s) return;
    const rgba = sceneRgba(s, ROOM_ROWS);
    ctx.putImageData(new ImageData(rgba, 320, ROOM_ROWS), 0, 0);
    // the trail's clue, sharp on the game's pixels
    if (clue && !sunny) drawTrailClue(ctx, 320, ROOM_ROWS, clue.clue, { data: rgba, width: 320, height: ROOM_ROWS });
  }, [scene, sunScene, sun, cut, cutAt, showMap, clue]);

  // HD pictures from the profile (game/playHd.ts): the room as the scene
  // says, figures at their spots. The last picture stays up until the next
  // one is drawn, so walking between HD rooms never shows the original.
  const [hdOn, setHdOn] = useState(() => {
    try {
      return localStorage.getItem("redune.play.hd") !== "0";
    } catch {
      return true;
    }
  });
  const toggleHd = () =>
    setHdOn((v) => {
      try {
        localStorage.setItem("redune.play.hd", v ? "0" : "1");
      } catch {
        /* private window */
      }
      return !v;
    });
  const hdIndex = useMemo(() => indexPlayHd(profiles.active?.files ?? []), [profiles.active?.files]);
  const [hd, setHd] = useState<PlayHd | null>(null);
  useEffect(() => {
    if (!hdIndex.pictures.size) {
      setHd(null);
      return;
    }
    let live = true;
    Promise.all(["PERS.HSQ", "ORNY.HSQ", "MOIS.HSQ"].map((n) => files.sheet(n))).then(
      ([p, orny, mois]) => live && setHd(new PlayHd(hdIndex, p?.file ?? null, new Map([["ORNY.HSQ", orny?.file ?? null], ["MOIS.HSQ", mois?.file ?? null]]))),
    );
    return () => {
      live = false;
    };
  }, [hdIndex, files]);
  const showing = cut ? null : sun && sunScene && !sunScene.missing.includes(SUN_PICTURE) ? sunScene : scene;
  const [hdFrame, setHdFrame] = useState<{ frame: HdFrame; scene: Scene } | null>(null);
  const [hdBusy, setHdBusy] = useState(false);
  // In a new place, its own pictures (HD/PLACE/<folder>/) come first.
  const hdFolder = mem && showing?.location != null && showing.location >= EXTRA_FIRST ? mem.extraArt[showing.location - EXTRA_FIRST] ?? null : null;
  useEffect(() => {
    if (!hd || !hdOn || !showing || !hd.has(showing, hdFolder)) {
      setHdFrame(null);
      return;
    }
    let live = true;
    setHdBusy(true);
    hd.compose(showing, hdFolder)
      .then((f) => live && setHdFrame(f ? { frame: f, scene: showing } : null))
      .catch(() => live && setHdFrame(null))
      .finally(() => live && setHdBusy(false));
    return () => {
      live = false;
    };
  }, [hd, hdOn, showing, hdFolder]);
  // A meeting in the desert with its own picture (HD/EVENT/, game/hdEvents.ts):
  // shown whole in place of the view while the meeting is on, recoloured to the hour.
  const eventPics = useMemo(() => eventFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  const eventPic = meeting ? eventPics.get(meeting.kind) ?? null : null;
  const [eventFrame, setEventFrame] = useState<{ canvas: HTMLCanvasElement; path: string } | null>(null);
  useEffect(() => {
    if (!eventPic || !hdOn || !showing || cut) {
      setEventFrame(null);
      return;
    }
    let live = true;
    createImageBitmap(eventPic.blob)
      .then((bmp) => {
        if (!live) return;
        const w = Math.min(EVENT_MAX_W, bmp.width);
        setEventFrame({ canvas: drawEventPicture(bmp, w, eventHeight(w), eventTint(showing)), path: eventPic.path });
        bmp.close?.();
      })
      .catch(() => live && setEventFrame(null));
    return () => {
      live = false;
    };
  }, [eventPic, hdOn, showing, cut]);
  // On a quest's trail out in the open desert: the clue's own picture (HD/TRAIL/, game/trailClues.ts), recoloured to the hour.
  const trailPics = useMemo(() => trailFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  const trailPic = clue?.open && !sun ? trailPics.get(trailKey(clue.clue.phase, clue.clue.kind)) ?? null : null;
  const [trailFrame, setTrailFrame] = useState<{ canvas: HTMLCanvasElement; path: string } | null>(null);
  useEffect(() => {
    if (!trailPic || !hdOn || !showing || cut || eventPic) {
      setTrailFrame(null);
      return;
    }
    let live = true;
    createImageBitmap(trailPic.blob)
      .then((bmp) => {
        if (!live) return;
        const w = Math.min(EVENT_MAX_W, bmp.width);
        setTrailFrame({ canvas: drawEventPicture(bmp, w, eventHeight(w), eventTint(showing)), path: trailPic.path });
        bmp.close?.();
      })
      .catch(() => live && setTrailFrame(null));
    return () => {
      live = false;
    };
  }, [trailPic, hdOn, showing, cut, eventPic]);
  const hdShown = (!!hdFrame || !!eventFrame || !!trailFrame) && hdOn && !cut;
  useEffect(() => {
    const c = hdCanvas.current;
    const f = eventFrame ?? trailFrame ?? hdFrame?.frame;
    if (!c || !f) return;
    if (c.width !== f.canvas.width) c.width = f.canvas.width;
    if (c.height !== f.canvas.height) c.height = f.canvas.height;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(f.canvas as CanvasImageSource, 0, 0);
    // over an HD view (no picture of the clue itself): the clue drawn at the picture's size, from its sand
    if (clue && !eventFrame && !trailFrame && hdFrame && hdFrame.scene === showing && !sun) {
      const under = ctx.getImageData(0, 0, c.width, c.height);
      drawTrailClue(ctx, c.width, c.height, clue.clue, { data: under.data, width: c.width, height: c.height });
    }
  }, [hdFrame, eventFrame, trailFrame, hdShown, clue]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  useEffect(() => clearTimers, []);
  /** loc_00E77: DEAD3.HNM, a frame at a time (the original fades between them). */
  const playCollapse = async () => {
    const b = (await source.find(COLLAPSE_VIDEO))?.bytes;
    if (!b) return;
    try {
      const h = new HnmFile(b);
      const fb = new Uint8Array(64000);
      const pal = h.palette.slice();
      const frames: ImageData[] = [];
      for (let i = 0; i < h.frameCount; i++) {
        h.decodeFrame(i, fb, pal);
        frames.push(new ImageData(framebufToRGBA(fb, pal).slice(0, 320 * ROOM_ROWS * 4), 320, ROOM_ROWS));
      }
      setCutAt(0);
      setCut(frames);
      frames.forEach((_, i) => later(700 * (i + 1), () => (i + 1 < frames.length ? setCutAt(i + 1) : setCut(null))));
    } catch {
      /* the video doesn't decode: straight to the room */
    }
  };
  const busy = sun > 0 || !!cut || (!!meeting && meeting.stage !== "done");

  const phraseText = (line: Line) => {
    const t = texts?.phrase[line.part] ?? null;
    const e = t?.entries[phraseIndex(line)];
    return e ? formatString(e.raw, mem, { command: texts?.command, phrase: t }) : `(phrase ${line.phrase} of PHRASE${lang}${line.part}.HSQ)`;
  };
  const nameOf = (id: number) => characters(mem!).find((c) => c.id === id)?.name ?? `character ${id}`;
  /** A COMMAND string (menu words, the book's headings) in the chosen language. */
  const cmd = (i: number, fallback: string) =>
    (texts?.command?.entries[i]?.text ?? fallback).replace(/\{0D\}/g, " ").replace(/\|$/, "").replace(/^"\s*|\s*"$/g, "").trim() || fallback;
  const said = (l: Line, when?: Said["when"]): Said => ({ who: nameOf(l.id), text: l.text ?? phraseText(l), line: l, effects: l.effects, when });

  const say = (t: Talk) => {
    if (t.asking) return;
    const l = t.step();
    if (l) setLog((g) => [...g, t.done ? { ...said(l), note: "the conversation ends" } : said(l)]);
    else if (!t.asking) setLog((g) => [...g, { who: nameOf(t.id), text: "", note: "nothing more to say" }]);
    if (t.done) setTalk(null);
    bump();
  };
  const startTalk = (id: number) => {
    if (!mem || !texts?.cf) return;
    const t = new Talk(texts.cf, mem, id, { format: phraseText });
    setTalk(t);
    setScript(id);
    setLog(t.met ? [{ who: nameOf(id), text: "", note: "you meet him: his village's setup runs first, as on walking in (loc_02318)" }] : []);
    say(t);
  };
  /** ACCEPT / REFUSE / ARGUE (actions 4 and 5): DS:0x9F, then the talk goes on. */
  const answer = (t: Talk, n: 1 | 2 | 3) => {
    const effects = t.choose(n);
    setLog((g) => [...g, { who: "Paul", text: [cmd(0xee, "ACCEPT"), cmd(0xef, "REFUSE"), cmd(0xf0, "ARGUE")][n - 1], you: true, effects }]);
    say(t);
  };
  /** "Come with me" / "Stay here" (the talk menu's commands): their answer, then whether they follow you. */
  const ask = (id: number, follow: boolean) => {
    if (!mem || !texts?.cf) return;
    if (talk?.asking) return;
    const t = talk?.id === id ? talk : new Talk(texts.cf, mem, id, { format: phraseText });
    if (t !== talk) {
      setLog([]);
      setTalk(null);
    }
    setScript(id);
    const r = follow ? t.follow() : t.stay();
    const who = nameOf(t.id);
    const result = follow ? (r.yes ? `${who} comes with you` : `${who} stays`) : r.yes ? `${who} stays here` : `${who} keeps following you`;
    setLog((g) => [
      ...g,
      { who: "Paul", text: follow ? cmd(0x90, "COME WITH ME") : cmd(0x91, "STAY HERE"), you: true },
      ...(r.line ? [said(r.line)] : []),
      { who, text: "", note: [result, r.note].filter(Boolean).join(" · ") },
    ]);
    bump();
  };
  /** Your map for where you are on foot (the path laid for the meetings that can come now). */
  const footMapOf = (m: GameMemory) => {
    if (!travel) return null;
    const ev = events.rules;
    return footMaps.current.at(m, pathKinds(m, ev, travel.map), ev.quests, travel.map ?? undefined);
  };
  /** After a step out there (loc_035AD): the sun, a collapse, walking in, whoever is with you speaking. */
  const desertStep = (r: DesertStep | null, out: boolean, intro: Said[] = []) => {
    if (!r || !mem || !texts?.cf) return;
    setHover(null);
    setShowMap(false);
    setMeeting(null);
    const lines: Said[] = [...intro];
    if (out) lines.push({ who: "Paul", text: "", you: true, note: "you walk out into the desert" });
    if (r.entered) lines.push({ who: "Paul", text: "", you: true, note: `you walk into ${r.entered.name}`, effects: r.notes });
    if (r.rescued)
      lines.push({
        who: "Paul",
        text: "",
        you: true,
        note: `the sun is too much after ${r.steps} steps: you collapse, and ${r.rescued.hours} hours later you wake up in ${r.rescued.at.name}, room ${r.rescued.room}`,
        effects: r.notes,
      });
    else if (r.sun) lines.push({ who: "Paul", text: "", you: true, note: `☀ the sun (step ${r.steps})` });
    mem.set8(0x1a, 1);
    const e = roomEvent(texts.cf, mem, phraseText);
    if (e) {
      lines.push(said(e.line, "arrive"));
      setTalk(e.talk);
      setScript(e.id);
    } else setTalk(null);
    // the profile's meetings (rebuilt game only), when nobody is talking: at a path's end
    // with the original's steps (your map), else now and then (rollEncounter)
    let m: Encounter | null = null;
    if (travel && onFoot(mem)) {
      const fm = isOriginalDesert(rules) ? footMapOf(mem) : null;
      if (fm) {
        if (footStepTo(fm, mem.u16(4), mem.u16(6), out) && fm.path && !e) {
          fm.met = true;
          m = pathEncounter(mem, fm.path.kind, events.rules, eventRef.current, travel.map, undefined, undefined, fm.place);
        }
      } else if (!e) m = rollEncounter(mem, r, events.rules, eventRef.current, travel.map);
    }
    if (m) {
      lines.push({ who: m.kind === "strayFremen" || m.kind === "scouts" ? "In the dunes" : "In the sand", text: meetText(m, events.rules), note: "(a meeting from your profile, not in the original)" });
      setMeeting(m);
    }
    setLog(lines);
    if (r.sun) {
      setSun(r.sun);
      later(450 * r.sun, () => {
        setSun(0);
        if (r.rescued) playCollapse();
      });
    }
    bump();
  };
  const wait = () => {
    if (!mem) return;
    const w = waitCommand(mem);
    const r = waitFor(mem, w.to);
    setLog([{ who: "Paul", text: "", you: true, note: `${cmd(w.cmd, w.to === "evening" ? "WAIT FOR EVENING" : "WAIT FOR MORNING").toLowerCase()}: ${r.hours} hour${r.hours === 1 ? "" : "s"}`, effects: r.notes }]);
    setTalk(null);
    bump();
  };
  const go = (d: Dir) => {
    if (!mem || !texts?.cf || busy) return;
    const ctx = () => makeCtx(texts.cf!, mem, phraseText);
    if (!place(mem).inside) {
      if (onFoot(mem) && travel) desertStep(walkDesert(ctx(), travel.map, DIR_NUMBER[d], walkRef.current, rules), false);
      return;
    }
    const way = roomInfo(mem)?.ways[d];
    if (way?.kind === "outside") {
      if (travel) desertStep(stepOut(ctx(), travel.map, way.exit, walkRef.current, rules), true);
      return;
    }
    const r = tryWalk(texts.cf, mem, d, phraseText);
    if (!r) return;
    setHover(null);
    const out: Said[] = [];
    const event = (e: RoomEvent | null, when: Said["when"]) => e && out.push(said(e.line, when));
    event(r.leave, "leave");
    if (!r.moved) {
      out.push({ who: "Paul", text: "", note: "you stay in the room" });
      setTalk(r.leave?.talk ?? null);
    } else {
      event(r.arrive, "arrive");
      setTalk(r.arrive?.talk ?? null);
    }
    const speaker = r.moved ? r.arrive : r.leave;
    if (speaker) setScript(speaker.id);
    setLog(out);
    bump();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || !mem || (e.target as HTMLElement)?.closest?.("input,select,textarea")) return;
      const d = KEY_DIR[e.key];
      if (d) {
        e.preventDefault();
        go(d);
      } else if ((e.key === " " || e.key === "Enter") && talk) {
        e.preventDefault();
        say(talk);
      } else if (e.key === "`" && hd) {
        e.preventDefault();
        toggleHd();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * 320);
    const y = Math.floor(((e.clientY - r.top) / r.height) * ROOM_ROWS);
    const o = (hdShown && hdFrame && !eventFrame ? hdFrame.frame.owner : scene?.owner)?.[y * 320 + x] ?? -1;
    return o >= 0 && mem ? characters(mem)[o] : null;
  };

  const p = mem ? place(mem) : null;
  const info = mem ? roomInfo(mem) : null;
  const here = mem ? inRoom(mem) : null;
  const time = mem ? gameTime(mem) : null;
  const loc = mem && p ? location(mem, p.location) : null;
  const stage = mem?.u8(0x2a) ?? 0;
  const stageName = GAME_STAGES[stage] ?? Object.entries(GAME_STAGES).filter(([k]) => +k <= stage).pop()?.[1];
  const can = mem ? canTakeOrnithopter(mem) : null;
  const flyingTo = mem && !p?.inside && mem.u8(0x11c9) & 3 ? location(mem, (mem.u16(0x11c5) - 0xe4) / 28) : null;
  /** at, or on the way to, a place only the rebuilt game has */
  const atPack = !!mem && !!p && (p.inside ? p.location >= EXTRA_FIRST : mem.u16(0x11c5) >= EXTRA_DS);
  const packPlaces = useMemo(() => (placesText ? parsePlaces(placesText).places : []), [placesText]);
  const savePlaces = (list: typeof packPlaces) => {
    const blob = new Blob([JSON.stringify({ places: list }, null, 2) + "\n"], { type: "application/json" });
    profiles.addFiles([{ path: PLACES_PATH, blob }], "play");
  };
  const onLanded = (flight: Flight) => {
    if (!mem) return;
    setShowMap(false);
    const l = location(mem, place(mem).location);
    const hours = Math.floor(flight.steps / 16);
    const out: Said[] = [
      { who: "Paul", text: "", you: true, note: `you land at ${l?.name ?? "?"} (${flight.steps} steps, ${hours} hour${hours === 1 ? "" : "s"})`, effects: flight.notes },
    ];
    if (texts?.cf) {
      const e = roomEvent(texts.cf, mem, phraseText);
      if (e) {
        out.push(said(e.line, "arrive"));
        setTalk(e.talk);
        setScript(e.id);
      }
    }
    setLog(out);
    bump();
  };
  const foot = !!mem && !!p && !p.inside && onFoot(mem);
  const mapOpen = !!p && (showMap || (!p.inside && !foot));
  // with the original's steps: your map (a save made out there starts it where you stand)
  const footNow = foot && mem && isOriginalDesert(rules) ? footMapOf(mem) : null;
  if (footNow && mem && !footNow.walked.size) footStepTo(footNow, mem.u16(4), mem.u16(6));
  const saveRules = (r: DesertRules) => {
    profiles.addFiles([{ path: DESERT_PATH, blob: new Blob([desertRulesJson(r)], { type: "application/json" }) }], "play");
  };
  const saveEvents = (r: EventRules) => {
    profiles.addFiles([{ path: EVENTS_PATH, blob: new Blob([eventRulesJson(r)], { type: "application/json" }) }], "play");
  };
  /** The meeting's choices: water or walk on, then ACCEPT or REFUSE; or follow the tracks. */
  const meetingChoice = (c: "water" | "walk" | "accept" | "refuse" | "follow" | "take") => {
    if (!mem || !meeting || !travel || !texts?.cf) return;
    const ev = events.rules;
    const add: Said[] = [];
    if (c === "walk") add.push({ who: "Paul", text: "", you: true, note: walkOn(meeting, ev) });
    else if (isFind(meeting)) {
      if (c !== "take") return;
      add.push({ who: "Paul", text: "", you: true, note: FIND_INFO[meeting.kind].action.toLowerCase() }, { who: "Paul", text: "", you: true, note: takeFind(mem, travel.map, meeting, ev).replace(/\.$/, "") + " (the save keeps it)." });
    } else if (meeting.kind === "tracks") {
      if (c !== "follow") return;
      const r = followTracks(makeCtx(texts.cf, mem, phraseText), meeting, ev, walkRef.current);
      if (!r) return;
      const found = mem.u8(meeting.place.ds + 0x0a) & 0x80 ? "" : `; ${meeting.place.name} is on your map now${isPackPlace(meeting.place) ? " (a pack place: until you reopen the save)" : ", and the save keeps it"}`;
      desertStep({ entered: meeting.place, sun: 0, rescued: null, steps: 0, notes: r.notes }, false, [
        ...log,
        { who: "Paul", text: "", you: true, note: "you follow the tracks" },
        { who: "Paul", text: "", you: true, note: r.text + found },
      ]);
      return;
    } else if (c === "water") {
      const thanks = giveWater(mem, travel.map, meeting, ev);
      add.push({ who: "Paul", text: "", you: true, note: "you give them water" }, { who: "Fremen", text: thanks });
    } else if (c === "accept") {
      const t = meeting.troop;
      const r = acceptJoin(mem, meeting, ev);
      add.push({ who: "Paul", text: cmd(0xee, "ACCEPT"), you: true });
      if (r && t)
        add.push({
          who: "Fremen",
          text: "",
          note: r.text,
          effects: [
            { text: `troop ${t.id}'s population (+0x1A) ${r.before} → ${r.after}${r.added < meeting.bonus ? ` (${meeting.bonus} came, a troop holds 255 at most)` : ""}; DS:0xAA = ${mem.u16(0xaa)}; the save keeps it`, rebuilt: true },
          ],
        });
    } else if (c === "refuse") add.push({ who: "Paul", text: cmd(0xef, "REFUSE"), you: true }, { who: "Fremen", text: "", note: refuseJoin(meeting, ev) });
    setLog((g) => [...g, ...add]);
    if (meeting.stage === "done") setMeeting(null);
    else setMeeting({ ...meeting });
    bump();
  };
  const waitCmd = mem ? waitCommand(mem) : null;

  return (
    <div className="col walk-talk">
      <input
        ref={picker}
        type="file"
        accept=".SAV,.sav"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) f.arrayBuffer().then((b) => open(f.name, new Uint8Array(b)));
          e.target.value = "";
        }}
      />
      <Panel
        title="Walk & talk — the game's logic, rebuilt"
        accent="var(--green)"
        right={
          <div className="row small" style={{ gap: 6 }}>
            <label className="muted">text</label>
            <select value={lang} onChange={(e) => setLang(+e.target.value)}>
              {LANGUAGES.map(([n, l]) => (
                <option key={n} value={n}>{l}</option>
              ))}
            </select>
          </div>
        }
      >
        <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
          <button className="btn primary" onClick={() => picker.current?.click()}>📂 Open a save…</button>
          {gameSaves.map((f) => (
            <button key={f.path} className="btn" title="A save from the Game tab" onClick={() => f.blob.arrayBuffer().then((b) => open(f.path, new Uint8Array(b)))}>
              💾 {f.path}
            </button>
          ))}
          {save && (
            <>
              <span className="grow" />
              <button
                className="btn"
                title={atPack ? "You're at (or flying to) a place from your profile: the original game can't open the save there" : "Download the save with what happened here; the original game loads it"}
                onClick={() => (!atPack || confirm("You're at, or flying to, a place only the rebuilt game has. The original game can't open the save there. Download anyway?")) && downloadBytes(save.name, save.sav.serialize())}
              >
                ⤓ {save.name}
              </button>
              <button className="btn" disabled={atPack} title={atPack ? "Fly back to one of the game's own places first: the original can't open this save" : ""} onClick={() => sendTo("game", save.name, save.sav.serialize())}>
                ▶ Play this save in the game
              </button>
              <button className="btn" onClick={() => sendTo("save", save.name, save.sav.serialize())}>⚔ Save editor</button>
            </>
          )}
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>
          {!save
            ? "Open a save made inside the palace, a sietch or a fortress. Your game files come from the Game tab (or the repo's gamedata/ under npm run dev)."
            : "Arrow keys walk, click someone to talk, Space or Enter for the next line. Everything happens to the save: download it or play it in the original game."}
        </div>
        {texts && texts.missing.length > 0 && (
          <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>Not found in your game files: {texts.missing.join(", ")}.</div>
        )}
        {error && <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>{error}</div>}
      </Panel>

      {mem && p && (info || !p.inside) && (
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="col" style={{ flex: "0 0 auto" }}>
            <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
              {p.inside ? (
                <>
                  <b>{loc?.name ?? `location ${p.location}`}</b>
                  <span className="muted">room {p.room}</span>
                </>
              ) : (
                <b>{flyingTo ? `On the way to ${flyingTo.name}` : "In the desert"}</b>
              )}
              {time && <span className="muted">day {time.day}, hour {time.hour}</span>}
              <span className="muted" title={`GameStage ${hex(stage)}`}>{stageName}</span>
              <span className="grow" />
              {(hd || eventPics.size > 0) && (
                <button
                  className={"btn small" + (hdOn ? " primary" : "")}
                  data-testid="play-hd"
                  onClick={(e) => (e.currentTarget.blur(), toggleHd())}
                  title={`${hdOn ? "showing the profile's HD pictures" : "showing the original pictures"} (\` key)`}
                >
                  🖼 {hdOn ? "HD on" : "HD off"}
                </button>
              )}
              {p.inside && (
                <>
                  <button
                    className={"btn small" + (can?.ok ? " primary" : "")}
                    data-testid="take-orni"
                    disabled={!can?.ok || !travel || !texts?.cf}
                    title={can && !can.ok ? can.why : "the map, to choose where to fly"}
                    onClick={() => setShowMap(true)}
                  >
                    🚁 {cmd(166, "TAKE AN ORNITHOPTER")}
                  </button>
                  <button className="btn small" data-testid="show-map" onClick={() => setShowMap((m) => !m)} disabled={!travel}>
                    🗺 {mapOpen ? "back to the room" : cmd(151, "SEE DUNE MAP")}
                  </button>
                </>
              )}
              {foot && (
                <>
                  <button className="btn small" data-testid="show-map" onClick={() => setShowMap((m) => !m)} disabled={!travel || busy}>
                    🗺 {mapOpen ? "back to the desert" : cmd(151, "SEE DUNE MAP")}
                  </button>
                  <button className="btn small" disabled title={canCallWorm(mem) ? "riding a worm isn't rebuilt yet" : "offered from GameStage 0x4F"}>
                    🪱 {cmd(167, "CALL A WORM")}
                  </button>
                  {waitCmd && (
                    <button className="btn small" data-testid="desert-wait" disabled={busy} onClick={wait} title={waitCmd.to === "evening" ? "to hour 12 (@0x0F48)" : "to hour 0 of the next day (@0x0F67)"}>
                      ⏳ {cmd(waitCmd.cmd, waitCmd.to === "evening" ? "WAIT FOR EVENING" : "WAIT FOR MORNING")}
                    </button>
                  )}
                </>
              )}
            </div>
            {mapOpen ? (
              <div style={{ width: 960, maxWidth: "100%" }}>
                {travel && texts?.cf ? (
                  <TravelMap
                    mem={mem}
                    map={travel.map}
                    rev={rev}
                    ctx={() => makeCtx(texts.cf!, mem, phraseText)}
                    cmd={cmd}
                    problems={travel.problems}
                    onChange={bump}
                    onLanded={onLanded}
                    onClose={p.inside ? () => setShowMap(false) : undefined}
                    places={packPlaces}
                    savePlaces={savePlaces}
                    files={files}
                  />
                ) : (
                  <div className="small muted">{world === "missing" ? "MAP.HSQ or TABLAT.BIN isn't in your game files." : !texts?.cf ? "CONDIT.HSQ isn't in your game files." : "Loading the map…"}</div>
                )}
              </div>
            ) : (
            <div style={{ position: "relative", width: 960, maxWidth: "100%" }}>
              <canvas
                ref={canvas}
                width={320}
                height={ROOM_ROWS}
                data-testid="walk-canvas"
                style={{ width: "100%", imageRendering: "pixelated", display: hdShown ? "none" : "block", cursor: hover ? "pointer" : "default", background: "#000" }}
                onMouseMove={(e) => setHover(at(e)?.name ?? null)}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  const c = at(e);
                  if (c) startTalk(c.id);
                }}
              />
              <canvas
                ref={hdCanvas}
                data-testid="walk-hd"
                data-path={eventFrame?.path ?? trailFrame?.path ?? hdFrame?.frame.path ?? ""}
                data-clue={clue ? `${clue.clue.phase}/${clue.clue.kind}` : ""}
                style={{ width: "100%", aspectRatio: "320 / 152", display: hdShown ? "block" : "none", cursor: hover ? "pointer" : "default", background: "#000" }}
                onMouseMove={(e) => setHover(at(e)?.name ?? null)}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  const c = at(e);
                  if (c) startTalk(c.id);
                }}
              />
              {hover && (
                <div className="small" style={{ position: "absolute", left: 8, top: 8, background: "#000a", padding: "2px 6px", borderRadius: 4 }}>
                  talk to {hover}
                </div>
              )}
              {info && DIRS.map((d) => {
                const w = info.ways[d];
                const pos: React.CSSProperties =
                  d === "up" ? { top: 4, left: "50%", transform: "translateX(-50%)" } : d === "down" ? { bottom: 4, left: "50%", transform: "translateX(-50%)" } : d === "left" ? { left: 4, top: "50%", transform: "translateY(-50%)" } : { right: 4, top: "50%", transform: "translateY(-50%)" };
                const open = w.kind === "room" || w.kind === "outside";
                return w.kind === "none" ? null : (
                  <button
                    key={d}
                    className={"btn" + (open ? " primary" : "")}
                    disabled={!open || busy}
                    title={wayTitle(w)}
                    data-testid={w.kind === "outside" ? "walk-out" : undefined}
                    style={{ position: "absolute", ...pos, opacity: open ? 0.85 : 0.45 }}
                    onClick={() => go(d)}
                  >
                    {ARROW[d]}
                    {w.kind === "locked" ? " 🔒" : w.kind === "outside" ? " ☀" : ""}
                  </button>
                );
              })}
              {foot &&
                DIRS.map((d) => {
                  const pos: React.CSSProperties =
                    d === "up" ? { top: 4, left: "50%", transform: "translateX(-50%)" } : d === "down" ? { bottom: 4, left: "50%", transform: "translateX(-50%)" } : d === "left" ? { left: 4, top: "50%", transform: "translateY(-50%)" } : { right: 4, top: "50%", transform: "translateY(-50%)" };
                  return (
                    <button key={d} className="btn primary" data-testid={`desert-${d}`} disabled={busy} title={["north", "east", "south", "west"][DIR_NUMBER[d] - 1]} style={{ position: "absolute", ...pos, opacity: 0.85 }} onClick={() => go(d)}>
                      {ARROW[d]}
                    </button>
                  );
                })}
              {sun > 0 && sunScene?.missing.includes(SUN_PICTURE) && (
                <div style={{ position: "absolute", inset: 0, background: "rgba(255, 244, 214, 0.75)", display: "grid", placeItems: "center", fontSize: 48 }} title="QSUN.HSQ isn't in your game files">
                  ☀
                </div>
              )}
              {cut && (
                <button className="btn small" style={{ position: "absolute", right: 8, bottom: 8 }} onClick={() => (clearTimers(), setCut(null))}>
                  skip ⏭
                </button>
              )}
            </div>
            )}
            <div className="panel" style={{ minHeight: 92, width: 960, maxWidth: "100%", boxSizing: "border-box" }} data-testid="walk-dialogue">
              {log.length === 0 ? (
                <div className="small muted">{here && here.drawn ? "Click someone to talk." : "Nobody to talk to here."}</div>
              ) : (
                log.map((s, i) => (
                  <div key={i} style={{ marginBottom: 6 }}>
                    <b style={{ color: s.you ? "var(--blue)" : "var(--amber)" }}>{s.who}</b>
                    {s.when === "leave" && <span className="small muted"> (as you try to leave)</span>}
                    {s.when === "arrive" && <span className="small muted"> (as you walk in)</span>}
                    {s.text && <span>: {s.text}</span>}
                    {s.note && <span className="small muted"> — {s.note}</span>}
                    {s.effects?.map((e, k) => (
                      <div key={k} className="small" style={{ marginLeft: 16, color: e.rebuilt ? "var(--green)" : "var(--dim)" }} data-testid="walk-effect">
                        {e.rebuilt ? "✓ " : "… "}
                        {e.text}
                        {!e.rebuilt && <span className="muted"> (not rebuilt yet)</span>}
                      </div>
                    ))}
                  </div>
                ))
              )}
              {meeting && meeting.stage !== "done" && (
                <div className="row small" style={{ gap: 6, flexWrap: "wrap" }} data-testid="meeting">
                  {isFind(meeting) ? (
                    <>
                      <button className="btn primary" onClick={() => meetingChoice("take")} data-testid="meeting-take">
                        {FIND_INFO[meeting.kind].action}
                      </button>
                      <button className="btn" onClick={() => meetingChoice("walk")} data-testid="meeting-walk">
                        WALK ON
                      </button>
                    </>
                  ) : meeting.kind === "tracks" ? (
                    <>
                      <button
                        className="btn primary"
                        onClick={() => meetingChoice("follow")}
                        data-testid="meeting-follow"
                        title={`about ${meeting.hours === 1 ? "an hour" : `${meeting.hours} hours`} (${meeting.cells} map cells)`}
                      >
                        👣 FOLLOW THE TRACKS
                      </button>
                      <button className="btn" onClick={() => meetingChoice("walk")} data-testid="meeting-walk">
                        WALK ON
                      </button>
                    </>
                  ) : meeting.stage === "met" ? (
                    <>
                      <button className="btn primary" onClick={() => meetingChoice("water")} data-testid="meeting-water">
                        💧 GIVE THEM WATER
                      </button>
                      <button className="btn" onClick={() => meetingChoice("walk")} data-testid="meeting-walk">
                        WALK ON
                      </button>
                    </>
                  ) : (
                    <>
                      <button className="btn primary" onClick={() => meetingChoice("accept")} data-testid="meeting-accept">
                        {cmd(0xee, "ACCEPT")}
                      </button>
                      <button className="btn" onClick={() => meetingChoice("refuse")} data-testid="meeting-refuse">
                        {cmd(0xef, "REFUSE")}
                      </button>
                    </>
                  )}
                </div>
              )}
              {talk && (
                <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
                  {talk.asking ? (
                    <>
                      <button className="btn primary" onClick={() => answer(talk, 1)}>{cmd(0xee, "ACCEPT")}</button>
                      <button className="btn" onClick={() => answer(talk, 2)}>{cmd(0xef, "REFUSE")}</button>
                      <button className="btn" onClick={() => answer(talk, 3)}>{cmd(0xf0, "ARGUE")}</button>
                    </>
                  ) : (
                    <button className="btn primary" onClick={() => say(talk)}>▶ next</button>
                  )}
                  <button className="btn" onClick={() => setTalk(null)}>✕ stop</button>
                </div>
              )}
            </div>
          </div>

          <div className="col grow" style={{ minWidth: 260 }}>
            {foot && travel && (
              <DesertPanel
                mem={mem}
                map={travel.map}
                foot={footNow}
                questsDone={footMaps.current.done}
                onForgetQuests={() => {
                  footMaps.current.clear();
                  setRev((r) => r + 1);
                }}
                rev={rev}
                rules={rules}
                problems={desert.problems}
                walk={walkRef.current}
                onRules={saveRules}
                events={events.rules}
                eventState={eventRef.current}
                eventProblems={events.problems}
                onEvents={saveEvents}
              />
            )}
            <Panel title="Here" accent="var(--amber)">
              <div data-testid="walk-here">
              {here && here.list.length ? (
                here.list.map((c) => {
                  const following = !(here.drawn & (1 << c.id));
                  const shown = scene?.shown.includes(c.index);
                  return (
                    <div key={c.index} className="row small" style={{ gap: 6, marginBottom: 4 }}>
                      <button className="btn" onClick={() => startTalk(c.id)} disabled={!texts?.cf}>💬</button>
                      <span className="grow">{c.name}</span>
                      {following ? <Tag color="var(--blue)">with you</Tag> : !shown && <Tag color="var(--dim)">no place to stand</Tag>}
                      {c.flags & 0x40 ? (
                        <button className="btn small" title={`"${cmd(0x91, "STAY HERE")}": their answer is dialogue entry ${c.id * 8 + 6}`} onClick={() => ask(c.id, false)} disabled={!texts?.cf}>✋</button>
                      ) : (
                        <button className="btn small" title={`"${cmd(0x90, "COME WITH ME")}": their answer is dialogue entry ${c.id * 8 + 5}`} onClick={() => ask(c.id, true)} disabled={!texts?.cf}>🚶</button>
                      )}
                      <button className="btn small" title="Their lines and conditions" onClick={() => setScript(c.id)}>📜</button>
                    </div>
                  );
                })
              ) : (
                <div className="small muted">Nobody.</div>
              )}
              </div>
            </Panel>
            <SmugglerPanel mem={mem} rev={rev} cmd={cmd} here={!!here?.list.some((c) => c.id === SMUGGLER)} />
            <BookPanel mem={mem} rev={rev} cmd={cmd} text={(l) => phraseText(l)} />
            {script !== null && texts?.cf && <ScriptPanel id={script} mem={mem} cf={texts.cf} text={(l) => phraseText(l)} name={nameOf(script)} rev={rev} />}
            <Panel title="Game state" accent="var(--purple)">
              <div className="field">
                <label>GameStage ({hex(stage)})</label>
                <select
                  value={stage}
                  onChange={(e) => {
                    mem.set8(0x2a, +e.target.value);
                    bump();
                  }}
                >
                  {!(stage in GAME_STAGES) && <option value={stage}>{hex(stage)}</option>}
                  {Object.entries(GAME_STAGES).map(([v, n]) => (
                    <option key={v} value={v}>{hex(+v)} — {n}</option>
                  ))}
                </select>
              </div>
              <div className="small muted" style={{ marginTop: 4 }} data-testid="play-suits">
                stillsuits: {hasStillsuits(mem) ? "yes" : `not yet (from ${hex(STILLSUITS_STAGE)}): no meetings in the desert`}
              </div>
              <label className="row small" style={{ gap: 6, marginTop: 4 }} title="DS:0x1176, how far Paul's mind reaches (1 at the start; Jessica's first lines make it 30). From 2 he reaches sietches from afar, and the desert maps hint at what's near.">
                <input
                  type="checkbox"
                  data-testid="play-powers"
                  checked={telepathy(mem)}
                  onChange={(e) => {
                    mem.set16(0x1176, e.target.checked ? 30 : 1);
                    bump();
                  }}
                />
                Paul's powers (DS:0x1176 = {mem.u16(0x1176)})
              </label>
              <label className="row small" style={{ gap: 6, marginTop: 2 }} title="DS:0x0A bit 1: Paul drank the Water of Life and lived (loc_02CCF). Your desert map shows where quests start from afar from then on.">
                <input
                  type="checkbox"
                  data-testid="play-water"
                  checked={drankWaterOfLife(mem)}
                  onChange={(e) => {
                    mem.set8(0x0a, e.target.checked ? mem.u8(0x0a) | 2 : mem.u8(0x0a) & ~2);
                    bump();
                  }}
                />
                drank the Water of Life (DS:0x0A bit 1)
              </label>
              {time && (
                <div className="row small" style={{ gap: 6, marginTop: 6 }}>
                  <label className="muted">hour</label>
                  <input
                    type="range"
                    min={0}
                    max={15}
                    value={time.hour}
                    onChange={(e) => {
                      mem.set16(2, (time.raw & ~15) | +e.target.value);
                      bump();
                    }}
                  />
                  <span>{time.hour}</span>
                </div>
              )}
              <div className="small muted" style={{ marginTop: 6 }}>
                {scene ? `${scene.salFile} room ${scene.salSection}${scene.sheet ? ` + ${scene.sheet}` : ""}${scene.backdrop ? ` · ${scene.backdrop}` : ""}${scene.sky !== null ? ` · sky ${scene.sky}` : ""}` : ""}
                {scene?.missing.length ? ` · missing ${scene.missing.join(", ")}` : ""}
              </div>
              {(hd || eventFrame || trailFrame) && showing && (
                <div className="small muted" style={{ marginTop: 4 }} data-testid="play-hd-status">
                  {eventFrame && hdOn
                    ? `HD: ${eventFrame.path}, the meeting's picture (recoloured to the hour)`
                    : trailFrame && hdOn
                      ? `HD: ${trailFrame.path}, the trail's picture (recoloured to the hour)`
                      : hdLine(showing, hdOn, hdFrame?.scene === showing ? hdFrame.frame : null, hdBusy, hdFolder)}
                </div>
              )}
              {clue && (
                <div className="small muted" style={{ marginTop: 4 }} data-testid="play-trail-clue">
                  On the trail (square {clue.clue.index + 1} of the path): {trailInfo(clue.clue.phase, clue.clue.kind).name.toLowerCase()}
                  {!clue.open
                    ? " (drawn over the place's view)"
                    : trailPic
                      ? ` · shown from ${trailPic.path}`
                      : ` · a picture ${hdTrailPath(clue.clue.phase, clue.clue.kind)} would replace this view (Rooms tab → 🏜 Desert meetings → 👣 Quest trails)`}
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/** What the HD switch is doing in this scene, and the file name a picture of it takes. */
function hdLine(scene: Scene, on: boolean, frame: HdFrame | null, busy: boolean, folder: string | null): string {
  const t = hdTargetOf(scene);
  const base = !t
    ? null
    : scene.sheet && scene.sectionByte !== null
      ? hdRoomPath(scene.salFile, scene.sectionByte, "PNG", t.skyLit ? 9 : null)
      : scene.backdrop
        ? hdViewPath(scene.backdrop, 9)
        : null;
  const name = folder && t && scene.roomNo !== null ? `${placePicturePath(folder, scene.roomNo, "PNG", t.skyLit ? 9 : null)}, or ${base} for every place like it` : base;
  if (!on) return "HD: off, the original pictures";
  if (frame) {
    const figs = frame.hdFigures ? ` · ${frame.hdFigures} character${frame.hdFigures > 1 ? "s" : ""} in HD` : "";
    return `HD: ${frame.path}${frame.tinted !== null ? ` (painted for sky ${frame.tinted}, recoloured to the hour)` : ""}${figs}`;
  }
  if (busy) return "HD: drawing…";
  return name ? `HD: no picture for this ${scene.sheet ? "room" : "view"} in the profile (it would be ${name})` : "HD: this picture can't be replaced";
}

const ENTRY_ROLE: Record<number, string> = { 4: " (walk in / leave)", 5: " (come with me)", 6: " (stay here)" };

/** The book (CS:0xAA in the save): a page for each line that adds one, under its chapter. */
function BookPanel(props: { mem: GameMemory; rev: number; cmd: (i: number, fallback: string) => string; text: (l: Line) => string }) {
  const pages = bookPages(props.mem);
  const [openBook, setOpenBook] = useState(false);
  return (
    <Panel
      title={`📖 Book · ${pages.length} page${pages.length === 1 ? "" : "s"}`}
      accent="var(--purple)"
      right={<button className="btn small" onClick={() => setOpenBook((o) => !o)}>{openBook ? "hide" : "read"}</button>}
    >
      {!openBook && (
        <div className="small muted">
          {[1, 2, 3].map((c) => `${props.cmd(0x102 + c, `Chapter ${c}`)}: ${pages.filter((p) => p.chapter === c).length}`).join(" · ")}
        </div>
      )}
      {openBook && (
        <div className="scroll small" style={{ maxHeight: 320 }} data-testid="walk-book">
          {pages.map((pg, i) => (
            <div key={pg.n} style={{ padding: "3px 0", borderBottom: "1px solid #1e1a14" }}>
              {(i === 0 || pages[i - 1].chapter !== pg.chapter) && <div style={{ color: "var(--purple)", marginTop: 4 }}>{props.cmd(0x102 + pg.chapter, `Chapter ${pg.chapter}`)}</div>}
              <span className="muted">{pg.n}.</span> <i>{props.cmd(0xf2 + pg.id, "")}</i> {props.text({ phrase: pg.phrase, part: pg.part } as Line)}
            </div>
          ))}
          {!pages.length && <span className="muted">No pages yet.</span>}
        </div>
      )}
    </Panel>
  );
}

/**
 * The smugglers (engine/smuggler.ts): what the one you're dealing with
 * offers, every smuggler's stock and prices, and what you owe them.
 */
function SmugglerPanel(props: { mem: GameMemory; rev: number; cmd: (i: number, fallback: string) => string; here: boolean }) {
  const { mem, cmd } = props;
  const list = smugglers(mem);
  const [open, setOpen] = useState(false);
  if (!list.length) return null;
  const cur = list.find((s) => s.ds === mem.u16(0x10b4));
  const kinds = mem.u8(0x1141);
  const item = (mem.u16(0x11f1) - 0xe8) & 0xff;
  const name = (i: number) => cmd(0xe7 + i, ITEMS[i]);
  const owed = list.filter((s) => s.bill);
  const show = open || props.here;
  return (
    <Panel
      title={`🛒 Smugglers${owed.length ? ` · you owe ${owed.length}` : ""}`}
      accent="var(--amber)"
      right={!props.here && <button className="btn small" onClick={() => setOpen((o) => !o)}>{open ? "hide" : "show"}</button>}
    >
      <div className="small" data-testid="walk-shop">
        <div className="muted">
          Your spice: {kg(mem.u16(0xa0))} · unpaid bills: {mem.u8(0x22)}
          {mem.u16(0x1172) ? ` · paid today: ${kg(mem.u16(0x1172))}` : ""}
        </div>
        {cur && (
          <div style={{ margin: "4px 0" }} data-testid="walk-offer">
            Dealing with the smuggler of <b>{cur.village}</b>:{" "}
            {mem.u8(0x9d) ? (
              <>
                <b style={{ color: "var(--amber)" }}>{name(item)}</b> for <b>{kg(mem.u8(0x9d))}</b>
                <span className="muted"> · answers {mem.u8(0x1a)} of his patience {cur.patience}{mem.u8(0x9e) & 0x10 ? " · insisting" : ""}</span>
              </>
            ) : (
              <span className="muted">no offer on the table</span>
            )}
          </div>
        )}
        {show &&
          list.map((s) => (
            <div key={s.ds} style={{ padding: "3px 0", borderTop: "1px solid #1e1a14" }}>
              <div>
                <b>{s.village}</b>
                <span className="muted"> · patience {s.patience}{s.flags & 8 ? "" : " · not met yet"}</span>
                {s.bill > 0 && (
                  <>
                    {" "}
                    <Tag color="var(--red, #d66)">owes {kg(s.bill)}</Tag>
                    {s.flags & 0x20 ? <Tag color="var(--dim)">put off</Tag> : null}
                    {s.flags & 0x40 ? <Tag color="var(--dim)">refused</Tag> : null}
                  </>
                )}
              </div>
              <div className="muted">
                {s.stock.map((n, i) => (
                  <span key={i} style={{ marginRight: 8, opacity: i < kinds ? 1 : 0.45 }} title={i < kinds ? (s.restocks[i] ? "restocked every day" : "") : "not sold yet: a later chapter adds it"}>
                    {name(i)} {n}×{kg(s.prices[i])}
                  </span>
                ))}
              </div>
            </div>
          ))}
      </div>
    </Panel>
  );
}

/** A character's eight dialogue entries: each line, said or not, and whether its condition holds now. */
function ScriptPanel(props: { id: number; mem: GameMemory; cf: ConditFile; name: string; text: (l: Line) => string; rev: number }) {
  const { id, mem, cf } = props;
  const rows: { entry: number; si: number; b: number[]; n: number; ok: boolean; part: 1 | 2 }[] = [];
  for (let k = id * 8; k < id * 8 + 8 && k < DIALOGUE_ENTRIES; k++) {
    const start = entryPtr(mem, k);
    if (start === 0xff) continue;
    const part = start < entryPtr(mem, 48) ? 1 : 2;
    for (let si = start; mem.has(si, 4) && mem.u16(si) !== 0xffff; si += 4) {
      const b = [0, 1, 2, 3].map((i) => mem.u8(si + i));
      const n = ((b[2] >> 6) << 8) | b[1];
      rows.push({ entry: k, si, b, n, ok: conditionHolds(cf, mem, n), part });
    }
  }
  return (
    <Panel title={`${props.name}'s lines`} accent="var(--blue)">
      <div className="scroll small" style={{ maxHeight: 320 }}>
        {rows.map((r) => {
          const said = !!(r.b[0] & 0x80);
          const line = { phrase: ((r.b[2] & 3) << 8) | r.b[3], part: r.part } as Line;
          return (
            <div key={r.si} style={{ padding: "3px 0", borderBottom: "1px solid #1e1a14", opacity: r.ok ? 1 : 0.5 }}>
              <span className="muted">#{r.entry}{ENTRY_ROLE[r.entry & 7] ?? ""}</span>{" "}
              {r.ok ? <Tag color="var(--green)">✓</Tag> : <Tag color="var(--dim)">✗</Tag>}
              {said && <Tag color="var(--dim)">said</Tag>}
              {!!(r.b[0] & 0x40) && <Tag color="var(--blue)">repeats</Tag>}
              {!!(r.b[0] & 0x0f) && <Tag color="var(--amber)">{ACTION_NAMES[r.b[0] & 0x0f] ?? `action ${r.b[0] & 0x0f}`}</Tag>}
              {!!(r.b[2] & 0x0c) && <Tag color="var(--purple)">📖 page</Tag>}{" "}
              {props.text(line)}
              <div className="muted mono" title="CONDIT condition">if {conditionExpr(cf, r.n - 1) || "(always)"}</div>
            </div>
          );
        })}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        Talking says the first line of entries {id * 8}–{id * 8 + 3} not said yet whose condition holds. Entry {id * 8 + 4} is said when you walk in or try to
        leave, {id * 8 + 5} answers "come with me", {id * 8 + 6} "stay here"; the game uses {id * 8 + 7} elsewhere (not rebuilt yet).
      </div>
    </Panel>
  );
}
