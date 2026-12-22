/**
 * Play tab: walk and talk, rebuilt. The first slice of the game's logic
 * running in our own code (src/engine/) instead of the original program:
 * load a save, walk through the rooms, see the characters where the story
 * put them, talk to them with the game's own dialogue table, conditions and
 * phrases, and save back in the game's own format.
 */
import { isGateChoice, shutWays } from "../engine/stationGates";
import { choiceLine, ensureStation, ROOM_NAMES, roomsWork, stationDo, stationFound, stationInView, stationRoom, stationRumour, stationSeen, stationVisit, stationWalked, TALKERS, type StationChoice, type StationVisit } from "../engine/station";
import { gatewayFrom, leadsOn, spotAt, stationSpots, type StationSpot } from "../engine/stationSpots";
import { eventSpots, type MeetingSpot, meetingSpotAt, squareSpots } from "../engine/meetingSpots";
import { keepFind, type StationWorld } from "../engine/robot";
import { NEW_LOOK, slotNow, slotOf, stationLook } from "../game/hdStation";
import { StationBoard, useBox } from "./StationBoard";
import { keepPlanOpen, planOpen, StationPlan } from "./StationPlan";
import { useStationHd } from "./useStationHd";
import { bindWorld, fightAllDay, reportText } from "../engine/hourly";
import { inBattle, massiveAttack } from "../engine/battle";
import { clearScene, pendingScene, SceneRun, type SceneShot } from "../engine/scenes";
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
import { type Bound, canCallWorm, canTakeOrnithopter, type Flight, fly, headingOnly, headingTo, land, mapPosition, nearestKnown, rideWorm, setCourse, takeOff, WorldMap, ZONE_STEPS } from "../engine/travel";
import { installPlaces, parsePlaces, PLACES_PATH } from "../engine/places";
import { roomEvent } from "../engine/events";
import { makeCtx } from "../engine/talk";
import { keyOf } from "../game/files";
import { useProfiles } from "./ProfileContext";
import { TravelMap } from "./PlayMap";
import { characters, gameTime, inRoom, location, locations, place, roomInfo } from "../engine/world";
import { ACTION_NAMES, bookPages, conditionHolds, DIALOGUE_ENTRIES, entryPtr, ITEMS, kg, phraseIndex, SMUGGLER, smugglers, Talk, type Effect, type Line } from "../engine/talk";
import { departure, tryWalk, type RoomEvent } from "../engine/events";
import { closeMessage, messageList, readMessage, shipmentsCanStart, startShipments, type Message, type ReadMessage } from "../engine/emperor";
import { clearEnd, endCommand, END_MENU, END_REASONS, END_TIME, END_VIDEO, EXIT_MENU, gameEnd, RESTART_VIDEO } from "../engine/ending";
import { BOOK_FILMS, BOOK_TOPICS, type BookPlace, openTopic, pageFilm, STR_CLOSE_BOOK, topicsOpen, turnPage } from "../engine/book";
import { LOG_FILES, LOG_STRINGS, logDay, logLine, type LogSlot, logTime, SAVED_TICKS, STR_SAVED, STR_SAVE_ERROR, STR_TIMES } from "../engine/logs";
import { messageNarrator, NARRATOR, narratorPages, placeNarrator, wayNarrator } from "../engine/voice";
import { BookArt, PAPER, PAPER_BACK, type PageText } from "../game/bookDraw";
import { browserLogs, PLAY_SLOTS, type PlayLog, type PlaySlot } from "../game/playLogs";
import type { Look } from "../game/fxRules";
import type { FxName } from "../game/screenFx";
import { newsDue, newsInPerson, tellNews, tripLine } from "../engine/news";
import { characterLook, emptyRoomAt, figureRecord, OWNER_FIGURE, portraitFace, renderScene, renderView, sceneRgba, SceneFiles, type Scene } from "../engine/scene";
import { harvesterShown } from "../engine/vehicles";
import { hdTargetOf, indexPlayHd, placePicturePath, PlayHd, type HdFrame } from "../game/playHd";
import { drawEventPicture, EVENT_MAX_W, eventFiles, eventHeight, eventPictureFor, eventTint } from "../game/hdEvents";
import { browserQuestLog } from "../game/questStore";
import { hdRoomPath, hdViewPath } from "../game/hdOverlay";
import {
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
  botanistFigures,
  findChoices,
  type FindChoice,
  footMapNow,
  isFind,
  takeFind,
  DEFAULT_EVENTS,
  type Encounter,
  EVENTS_PATH,
  eventRulesJson,
  type EventRules,
  giveWater,
  sendOrnis,
  strayOrniChoice,
  meetText,
  newEventState,
  parseEventRules,
  questMeeting,
  spotMeeting,
  spotUse,
  villageMeeting,
  villageUsed,
  refuseJoin,
  rollEncounter,
  type EventKind,
  walkOn,
} from "../engine/encounters";
import { FootMaps, footStepTo, spotHere, trailClue, villageHere, type TrailClue } from "../engine/footMap";
import { villageTileView } from "../engine/villages";
import { type CampLook, campLook, drawCamp, drawCampScene } from "../game/campDraw";
import { drawTrailClue, hdTrailPath, trailFiles, trailInfo, trailKey } from "../game/trailClues";
import { formatString } from "../engine/text";
import { GameAudio, type MusicMode } from "../audio/gameAudio";
import { useLineVoice, voiceMouth } from "./useLineVoice";
import { chooseTroopPerson, clearOrdersFromRoom, ordersFromRoom } from "../engine/roomTroops";
import { dripsHere, musicFor, SFX, SITUATION_NAMES, SOUND_NAMES } from "../engine/music";
import { compass as compassOf, dayLabel, followerFaces, HEAD_UP, MENU_LINES, MIXER_MENU, menuPage, STR_OTHERS, sunMoon, talkMenu, walkMenu, BOOK_CONTROLS, type MenuEntry } from "../engine/panel";
import { PANEL_HEAD_TOP, PANEL_TOP, PanelArt, panelPalette, type Frieze, type PanelHit } from "../game/panelRender";
import { dncharFonts, gameCodes, type GameFont } from "../codecs/font";
import type { RGB } from "../codecs/sprite";
import { portraitOf } from "../game/hdPrompts";
import { BUBBLE_TILE, bubbleCodes, drawBubble, drawBubbleText, linesOver, noteBubble, speechBubble } from "../game/bubble";
import { BubbleLabel, BubbleLayer, itemWords } from "./QuestScreen";
import { CloseUps, closeUpImage, drawCloseUp, PlayPanel, speakingMs, talkingFrames, textItem, type CloseUpImage, type MenuItem } from "./PlayScreen";
import { type GameScreen, PlayGlobe, useGlobeAssets } from "./PlayGlobe";
import { downloadBytes, fetchGame, hex, Panel, Tag } from "./shared";
import { StatusPanel } from "./StatusPanel";
import { FilmLayer } from "./FilmLayer";
import { BookLayer } from "./BookLayer";
import { ScreenFx } from "./ScreenFx";
import { BattleLayer, hourColours, skyColours, RideLayer, StillLayer, VisionLayer } from "./PlayShow";
import { useShowFiles } from "./showFiles";
import { type Film, flightFilm, sceneFilm, videoFilm } from "../game/films";
import { castFilm, endFilm, endStill, mirrorStill, type ShotArt, shotStill, type Still, visionFilm } from "../game/storyShots";
import { arrivalVideo, RIDE_VIDEOS } from "../game/videos";
import { drawPlaceWindow, PLACE_WINDOW } from "../game/rideDraw";
import { canSeePlan, drawPalacePlan } from "../game/palacePlan";
import { GameTablat } from "../game/globeRender";
import { drawMapScreen, drawText, globePalette, SheetArt, SMALL_STEP, viewRgba } from "../game/globeScreen";
import { mapMarkers, mapViewAt } from "../engine/globe";
import { showAnimation } from "../codecs/portrait";
import { infoOptions } from "./MapInfoLayer";
import { gameStatus } from "../engine/status";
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
const KEY_DIR: Record<string, Dir> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
const ROOM_ROWS = 152;
/** Who speaks a meeting's first line in the log. */
const MEETING_WHO: Partial<Record<EventKind, string>> = {
  strayFremen: "In the dunes",
  scouts: "In the dunes",
  trader: "On the dunes",
  cistern: "In the green",
  botanists: "The botanists",
  crashedTrader: "In the dunes",
  reverendMothers: "In the cave",
  spiceBlow: "In the dunes",
  deserters: "On the dunes",
  market: "In the village",
  sickChild: "In the village",
};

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

/** What the menu under the picture is showing. */
type MenuMode =
  | { kind: "walk" }
  | { kind: "talk"; id: number }
  | { kind: "mixer" }
  /** a room of the old testing station (engine/station.ts): what can be done there */
  | { kind: "station" }
  /** the comm room's list (VIEW NEW MESSAGES / Messages already seen) */
  | { kind: "messages"; seen: boolean }
  /** a message read: " Viewed" / " WHAT ? " */
  | { kind: "message"; id: number; read: ReadMessage }
  /** news seen from afar (loc_02BD2): the speaker's close-up over the vision (`afar`), a moment; or somebody's goodbye */
  | { kind: "news"; id: number; afar?: boolean }
  /** a scripted scene (engine/scenes.ts): Continue... / WHAT ? */
  | { kind: "scene" }
  /** on the way: whoever is with you has spotted a place (loc_04101) */
  | { kind: "spotted"; id: number }
  /** flying into the Harkonnens' zone (loc_04182): a companion's warning, or alone the one on the panel's screen */
  | { kind: "warning"; id: number | null }
  /** the mirror (loc_00ED0) */
  | { kind: "mirror" }
  /** the palace plan (ui_draw_palace_plan @0x18EE): the panel's middle */
  | { kind: "plan" }
  /** LOAD GAME (DS:0x208A), SAVE GAME (DS:0x207A; `kept`: the log just saved, or that it didn't work), EXIT GAME asks first (DS:0x20B6) */
  | { kind: "loadLog"; back: MenuMode }
  | { kind: "saveLog"; back: MenuMode; kept?: { slot: LogSlot; ok: boolean } }
  | { kind: "exit"; back: MenuMode }
  /** the end (DS:0x46D9): RESTART GAME / LOAD GAME / EXIT GAME */
  | { kind: "ended"; reason: number };

/** loc_02B2A: standing idle with news to come, in ticks: they tell it themselves (0x32), or two pulses of a vision (0x32, 0xFA) and it's told from afar (0x1C2). */
const ticksIn = (n: number) => (n / 200.299) * 1000;
const NEWS_IDLE_MS = ticksIn(0x32);
const NEWS_PULSES: readonly (readonly [FxName, number])[] = [
  ["pulse", ticksIn(0x32)],
  ["pulseMore", ticksIn(0xfa)],
];
const NEWS_AFAR_MS = ticksIn(0x1c2);
/** @0x2C60: a vision stays this long, or as long as the voice */
const VISION_MS = 5000;
/** a frame of the collapse and the 410 ticks it takes to become the next */
const COLLAPSE_MS = ticksIn(420);
/** a page turned (58 steps of 3 ticks), and a breath */
const BOOK_TURN_MS = ticksIn(190);
const START_IDLE_MS = 12000;

/** How many times the game's own pace the way goes (a step every 3.8 s there), unless you choose otherwise. */
const RIDE_PACE = 6;

/** Music and sound settings, kept in this browser. */
interface AudioPrefs {
  mode: MusicMode;
  music: number;
  sfx: number;
}
const AUDIO_KEY = "redune.play.audio";
function readAudioPrefs(): AudioPrefs {
  try {
    const v = JSON.parse(localStorage.getItem(AUDIO_KEY) ?? "null");
    if (v && (v.mode === "off" || v.mode === "game" || v.mode === "cd")) return { mode: v.mode, music: +v.music || 0, sfx: +v.sfx || 0 };
  } catch {
    /* private window */
  }
  return { mode: "game", music: 0.7, sfx: 0.8 };
}
function saveAudioPrefs(a: AudioPrefs) {
  try {
    localStorage.setItem(AUDIO_KEY, JSON.stringify(a));
  } catch {
    /* private window */
  }
}
/** A few menu words for when COMMAND isn't loaded. */
const STR_FALLBACK: Record<number, string> = {
  0x58: "CHANGE DESTINATION",
  0x9d: "Back to the room",
  0xa2: "Continue...",
  0xa3: "  Cancel",
  0xad: "GO TOWARDS THIS PLACE",
  0xae: "IGNORE WARNING",
  0xb3: "SAVE GAME",
  0xb4: "LOAD GAME",
  0xb8: "YES I WANT TO EXIT GAME",
  0xb9: "NO I WISH TO CONTINUE",
  0xba: "RESTART GAME",
  0xbb: "EXIT GAME",
  0xe3: "ALL TOPICS",
  0xe4: " Close book",
  0xe5: "TOPIC: PAUL ON DUNE",
  0xe6: "TOPIC: SPICE",
  0xe7: "TOPIC: THE FREMEN",
  0x111: "LAST ENTERING INTO A PLACE",
  0x112: "LAST ENTERING NEW SIETCH",
  0x113: " SAVE SUCCESSFUL",
  0x114: " *** SAVE ERROR ",
  0x90: "TALK TO ME",
  0x91: "COME WITH ME",
  0x92: "STAY HERE",
  0x93: "GIVE ORDERS",
  0x94: "STOP TALKING",
  0x95: "WHAT ?",
  0x96: "WORK FOR ME",
  0x97: "RALLY ME",
  0x98: "SEE DUNE MAP",
  0x99: "LOOK AT MIRROR",
  0x9a: "MASSIVE ATTACK",
  0x9b: "FIGHT FOR A WHOLE DAY",
  0x9e: "Mixer Panel",
  0xa0: "Others...",
  0xa1: "Done",
  0xa5: "WAIT FOR EVENING",
  0xa6: "WAIT FOR MORNING",
  0xa7: "TAKE AN ORNITHOPTER",
  0xa8: "CALL A WORM",
  0xa9: "SKIP TO DESTINATION",
  0xaa: "TOWARDS NEAREST PLACE",
  0xac: "BACK TO STARTING POINT",
  0xd7: "VIEW NEW MESSAGES",
  0xd8: "Messages already seen",
  0xef: "ACCEPT",
  0xf0: "REFUSE",
  0xf1: "ARGUE",
  0x10a: "MUSIC ON (CD-STYLE)",
  0x10b: "MUSIC ON (GAME RELATIVE)",
  0x10e: "MUSIC OFF",
};
/** The water dripping in sietch room 4 comes round with its colour cycle (12 ticks a step, 64 steps of the 200 Hz timer). */
const DRIP_MS = Math.round(((12 * 64) / (1193182 / 0x1745)) * 1000);


/** The saves kept in this browser. */
const SLOT_NAMES: Readonly<Record<PlaySlot, { name: string; what: string }>> = {
  now: { name: "Go on where you stopped", what: "kept by itself while you play" },
  0: { name: "Log 1", what: "SAVE GAME at the mirror or on the globe" },
  1: { name: "Log 2", what: "SAVE GAME at the mirror or on the globe" },
  2: { name: "Last entering a place", what: "the game saves by itself as you walk in from outside" },
  3: { name: "Last entering a new sietch", what: "the game saves by itself the first time you walk into a place" },
};

/** A flight's hours as one line ("3 hours pass: 120 kg of spice mined; …"), null when none passed. */
function flightReport(f: Flight): string | null {
  const hours = f.hours ?? 0;
  if (!hours) return null;
  return reportText({ hours, days: f.days ?? 0, spice: f.spice ?? 0, events: f.events ?? [], notRebuilt: [], clockOnly: false, ended: 0 });
}

export function PlayRuntime({ active = true }: { active?: boolean }) {
  const sendTo = useOpenIn();
  const source = useMemo(() => createAssetSource(fetchGame), []);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const [lang, setLang] = useState(1);
  const [texts, setTexts] = useState<Texts | null>(null);
  const [save, setSave] = useState<{ sav: DuneSave; name: string; mem: GameMemory; bytes: Uint8Array } | null>(null);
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
  /** what the flat map is choosing for: TAKE AN ORNITHOPTER or CALL A WORM */
  const [goBy, setGoBy] = useState<"orni" | "worm">("orni");
  /** what plays over the picture for a moment (game/films.ts), and what comes after it */
  const [film, setFilm] = useState<{ film: Film; name: string; then: () => void } | null>(null);
  /** on the way by ornithopter or worm (ui/PlayShow.tsx RideLayer), and how fast */
  const [trip, setTrip] = useState<Flight | null>(null);
  const [pace, setPace] = useState(RIDE_PACE);
  /** between two of these: a goodbye being said, a film being read, a massive attack */
  const [waiting, setWaiting] = useState<"" | "leaving" | "film" | "attack">("");
  /** a scripted scene being played; `shot` null: the line that started it is still up (`first`: who said it) */
  const [story, setStory] = useState<{ run: SceneRun; shot: SceneShot | null; first: number | null } | null>(null);
  /** a still picture over the room (the kiss, the mirror) */
  const [still, setStill] = useState<Still | null>(null);
  const memNow = useRef<GameMemory | null>(null);
  /** the game's map screen (SEE DUNE MAP) or its globe over the room, and whether the map's box shows (opened from the menu) */
  const [screen, setScreen] = useState<GameScreen>("room");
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
  const footMaps = useRef(new FootMaps<EventKind>(browserQuestLog()));
  /** the menu under the picture, its page ("Others..."), the book open over the picture */
  const [menu, setMenu] = useState<MenuMode>({ kind: "walk" });
  const [menuPageNo, setMenuPageNo] = useState(0);
  const [book, setBook] = useState<BookPlace | null>(null);
  const bookOpen = book !== null;
  const setBookOpen = (on: boolean) => setBook((b) => (on ? b ?? { at: "cover", topic: 0 } : null));
  /** the game's four logs and where you stopped, kept in this browser (game/playLogs.ts) */
  const logs = useMemo(browserLogs, []);
  const [logRev, setLogRev] = useState(0);
  /** the game's screen effects (ui/ScreenFx.tsx), unless they're off */
  const [fxOn, setFxOnState] = useState(() => {
    try {
      return localStorage.getItem("redune.play.fx") !== "0" && !(localStorage.getItem("redune.play.fx") === null && matchMedia("(prefers-reduced-motion: reduce)").matches);
    } catch {
      return true;
    }
  });
  const setFxOn = (on: boolean) => {
    setFxOnState(on);
    try {
      localStorage.setItem("redune.play.fx", on ? "1" : "0");
    } catch {
      /* private window */
    }
  };
  const stageBox = useRef<HTMLDivElement>(null);
  const [pulse, setPulse] = useState<{ n: number; fx: FxName }>({ n: 0, fx: "pulse" });
  /** the end being shown, once per game */
  const endShown = useRef<GameMemory | null>(null);

  // Music and sound effects (audio/gameAudio.ts): the game's songs on our OPL2, its VOC sounds.
  const audio = useMemo(() => new GameAudio((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const [, setAudioRev] = useState(0);
  const [audioPrefs, setAudioPrefs] = useState(readAudioPrefs);
  useEffect(() => {
    audio.onChange = () => setAudioRev((r) => r + 1);
    return () => {
      audio.onChange = null;
      audio.close();
    };
  }, [audio]);
  useEffect(() => {
    audio.setVolumes(audioPrefs.music, audioPrefs.sfx);
    audio.setMode(audioPrefs.mode);
    saveAudioPrefs(audioPrefs);
  }, [audio, audioPrefs]);
  useEffect(() => audio.setActive(active), [audio, active]);

  // The panel's pictures (ICONES.HSQ), the game's two fonts (DNCHAR.BIN) and the throne room's colours for the panel (POR.HSQ).
  const [panelArt, setPanelArt] = useState<{ art: PanelArt; tall: GameFont; por: Map<number, RGB> | null } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const ic = await files.sheet("ICONES.HSQ");
      const dn = (await source.find("DNCHAR.BIN"))?.bytes;
      const por = await files.sheet("POR.HSQ");
      if (!live || !ic || !dn) return;
      try {
        const fonts = dncharFonts(dn);
        setPanelArt({ art: new PanelArt(ic.file, fonts.small), tall: fonts.tall, por: por?.file.palette ?? null });
      } catch {
        /* no panel: the page's own controls still work */
      }
    })();
    return () => {
      live = false;
    };
  }, [files, source]);
  const closeUps = useMemo(() => new CloseUps((n) => files.sheet(n).then((s) => s?.file ?? null)), [files]);
  // The map screen's and the globe's files (ONMAP, FRESK, GLOBDATA, PERS's colours).
  const sheetFile = useMemo(() => (n: string) => files.sheet(n).then((s) => s?.file ?? null), [files]);
  const fileBytes = useMemo(() => (n: string) => source.find(n).then((f) => f?.bytes ?? null), [source]);
  /** the game's bubble and fonts, for what our quests say over the picture (ui/QuestScreen.tsx) */
  const questArt = useMemo(() => (panelArt?.art.small ? { panel: panelArt.art, tile: panelArt.art.sprite(BUBBLE_TILE), tall: panelArt.tall, small: panelArt.art.small } : null), [panelArt]);
  const [told, setTold] = useState<{ key: number; lines: string[] }>({ key: 0, lines: [] });
  /** Say it in the bubble, page by page (nothing: put it away). */
  const tell = (...lines: string[]) => setTold((t) => (lines.length || t.lines.length ? { key: t.key + 1, lines } : t));
  /** what the choice under the pointer takes, or why it can't be made */
  const [choiceWords, setChoiceWords] = useState<string | null>(null);
  const globePanel = useMemo(() => (panelArt ? { icones: panelArt.art.icones, tall: panelArt.tall, small: panelArt.art.small } : null), [panelArt]);
  const showFiles = useShowFiles(files, fileBytes);
  const globeAssets = useGlobeAssets(sheetFile, fileBytes, globePanel);
  const globeReady = !!globeAssets && !("missing" in globeAssets) ? globeAssets : null;
  /** the close-up of whoever you're talking to (their talking head), over the picture */
  const [closeUp, setCloseUp] = useState<{ id: number; name: string; face: number; shift: number; file: import("../codecs/sprite").SpriteFile; portrait: import("../codecs/portrait").Portrait } | null>(null);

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

  /** Nothing plays any more: another save, or none. */
  const stopShow = () => {
    setFilm(null);
    setTrip(null);
    setWaiting("");
    setStory(null);
    setStill(null);
    setGoBy("orni");
    endShown.current = null;
  };
  const open = (name: string, bytes: Uint8Array) => {
    try {
      const sav = new DuneSave(bytes);
      const mem = new GameMemory(sav.data);
      setSave({ sav, name, mem, bytes: Uint8Array.from(bytes) });
      setTalk(null);
      setLog([]);
      setScript(null);
      setShowMap(false);
      setScreen("room");
      walkRef.current = newDesertWalk();
      eventRef.current = newEventState();
      footMaps.current = new FootMaps<EventKind>(browserQuestLog());
      setMeeting(null);
      setMenu({ kind: "walk" });
      setMenuPageNo(0);
      setBookOpen(false);
      clearTimers();
      stopShow();
      setSun(0);
      setCut(null);
      setError(place(mem).inside ? "" : onFoot(mem) ? "This save was made out in the desert: walk with the arrow keys." : "This save was made on the way somewhere: you go on.");
      bump();
    } catch (e) {
      setError("Couldn't read that save: " + e);
    }
  };
  useIncoming("play", (n, b) => {
    if (/\.SAV$/i.test(n)) open(n, b);
  });

  const mem = save?.mem ?? null;
  memNow.current = mem;
  /** who stands in the room in a scripted scene (null: whoever is there), but the one whose close-up is up */
  const cast = useMemo(() => {
    const s = story?.shot;
    return s?.cast ? s.cast.map((id) => (id === s.who && !s.dissolve && id < 0x0e ? 0xff : id)) : null;
  }, [story?.shot]);

  // The map for this save, with the profile's places on it.
  const travel = useMemo(() => {
    if (!mem || !world || world === "missing") return null;
    const map = new WorldMap(world.map, world.tablat);
    map.mark(mem);
    // who holds each area and where it's green (bits 0x30), as the save has them
    // (restore_from_save_memory @0xB473); a live snapshot doesn't carry them
    const bits = mem.mapBits();
    if (bits) map.applySaved(bits);
    const parsed = placesText ? parsePlaces(placesText) : { places: [], problems: [] };
    const problems = [...parsed.problems, ...installPlaces(mem, map, parsed.places)];
    // the hours (waiting, flying, troops on the move) paint on this map
    bindWorld(mem, map);
    return { map, problems };
  }, [mem, world, placesText]);
  // Celimyn-Tuek is the old testing station (engine/station.ts; WORLD/EVENTS.JSON `station` turns it off).
  useEffect(() => {
    if (mem && ensureStation(mem, events.rules.station)) setRev((r) => r + 1);
  }, [mem, events.rules.station]);
  // (every room of it you set foot in goes onto its plan)
  // (…and as days pass its rooms in use do the troops there good)
  useEffect(() => {
    if (!mem) return;
    const walked = stationWalked(mem);
    if (roomsWork(mem, events.rules.station) || walked) setRev((r) => r + 1);
  });
  const [plan, setPlan] = useState(planOpen);
  const [stationBoardOpen, setStationBoardOpen] = useState(false);
  // the room's picture on the page (the status board goes over it, in whole pixels)
  const [pictureEl, setPictureEl] = useState<HTMLDivElement | null>(null);
  const pictureBox = useBox(pictureEl);
  /** a speech bubble is up: the plan makes room for it */
  const [speaking, setSpeaking] = useState(false);

  // The room, or out in the desert the picture you see there (loc_0380C),
  // with a quest path's clue when you're on its trail (not in the original).
  const [clue, setClue] = useState<{ clue: TrailClue; open: boolean } | null>(null);
  // Standing at the botanists' camp once it's found (not in the original): its look, drawn over the view.
  const [camp, setCamp] = useState<CampLook | null>(null);
  useEffect(() => {
    if (!mem) return;
    let live = true;
    const out = !place(mem).inside && onFoot(mem) && travel;
    const dv = out ? desertView(mem, travel.map, rules) : null;
    const fm = dv && isOriginalDesert(rules) ? footMapOf(mem) : null;
    const at = fm ? spotHere(fm) : null;
    const here = at?.kind === "botanists" ? at : null;
    // on a village's square (V): its own view, the same each time (the village's, mirrored for the houses), its people when they're there
    const vt = fm ? villageHere(fm) : null;
    const tile = vt ? villageTileView(vt.view, vt.tile) : null;
    const c = fm && !meeting && !here && !vt ? trailClue(fm, dv!.green) : null;
    const harvester = dv && !meeting && !here && !vt ? harvesterShown(mem, dv, isOriginalDesert(rules)) : null;
    // a meeting can bring its own view (the Reverend Mothers' rock) and ornithopters (the crashed trader's)
    const own = meeting && isFind(meeting) ? meeting : null;
    const job = dv
      ? renderView(mem, files, tile?.file ?? own?.view ?? dv.file, meeting?.figures ?? (here ? botanistFigures() : []), {
          harvester,
          orniAt: own?.ornis,
          mirror: tile?.mirror,
          hdId: tile?.hdId,
        })
      : renderScene(mem, files, cast);
    job.then((s) => {
      if (!live) return;
      if (harvester) audio.sound(SFX.harvester);
      setScene(s);
      setClue(c ? { clue: c, open: !dv!.place } : null);
      setCamp((old) => (here ? (old?.stage === here.state.stage ? old : campLook(here.state.stage)) : null));
    });
    return () => {
      live = false;
    };
  }, [mem, rev, files, travel, rules, meeting, cast]);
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
    // while someone's close-up is up, their figure leaves the room behind it
    const hide = closeUp && mem && !sunny ? characters(mem).findIndex((c) => c.id === closeUp.id) : -1;
    if (hide >= 0) {
      const empty = sceneRgba(s, ROOM_ROWS, true);
      for (let i = 0; i < 320 * ROOM_ROWS; i++) if (s.owner[i] === hide) rgba.set(empty.subarray(i * 4, i * 4 + 4), i * 4);
    }
    ctx.putImageData(new ImageData(rgba, 320, ROOM_ROWS), 0, 0);
    // the trail's clue, sharp on the game's pixels
    if (clue && !sunny) drawTrailClue(ctx, 320, ROOM_ROWS, clue.clue, { data: rgba, width: 320, height: ROOM_ROWS });
    // the botanists' camp, under the botanists
    if (camp && !sunny) drawCampScene(ctx, camp, sceneRgba(s, ROOM_ROWS, true), rgba, (i) => s.owner[i] <= OWNER_FIGURE);
  }, [scene, sunScene, sun, cut, cutAt, showMap, screen, clue, closeUp, camp]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // the status panel next to the screen (not in the original; remembered per browser)
  const [statusOn, setStatusOnState] = useState(() => {
    try {
      return localStorage.getItem("redune.play.status") === "1";
    } catch {
      return false;
    }
  });
  const setStatusOn = (on: boolean) => {
    setStatusOnState(on);
    try {
      localStorage.setItem("redune.play.status", on ? "1" : "0");
    } catch {
      /* private window */
    }
  };
  const hdIndex = useMemo(() => indexPlayHd(profiles.active?.files ?? []), [profiles.active?.files]);
  const [profileHd, setHd] = useState<PlayHd | null>(null);
  useEffect(() => {
    // (pictures of a village's people alone are enough: they're drawn over the game's view)
    if (!hdIndex.pictures.size && !hdIndex.chars.size) {
      setHd(null);
      return;
    }
    let live = true;
    Promise.all(["PERS.HSQ", "ORNY.HSQ", "MOIS.HSQ", "ORNYTK.HSQ"].map((n) => files.sheet(n))).then(
      ([p, orny, mois, tk]) => live && setHd(new PlayHd(hdIndex, p?.file ?? null, new Map([["ORNY.HSQ", orny?.file ?? null], ["MOIS.HSQ", mois?.file ?? null], ["ORNYTK.HSQ", tk?.file ?? null]]))),
    );
    return () => {
      live = false;
    };
  }, [hdIndex, files]);
  // At the old testing station its own pictures go over the caves and views the game has there (game/hdStation.ts).
  const stationFiles = useMemo(() => profiles.active?.files ?? [], [profiles.active?.files]);
  const stationLooks = mem ? stationLook(mem) : NEW_LOOK;
  const atStation = !!mem && stationInView(mem);
  const stationSet = useStationHd(!!mem && hdOn && stationFound(mem), stationFiles, files, stationLooks);
  const hd = atStation ? stationSet : profileHd;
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
    // at the camp, without a picture of it: the camp drawn over the HD view at its size, from its sand
    const under = camp ? (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, w: number, h: number) => drawCamp(ctx, w, h, camp, { data: ctx.getImageData(0, 0, w, h).data, width: w, height: h }) : undefined;
    hd.compose(showing, hdFolder, under)
      .then((f) => live && setHdFrame(f ? { frame: f, scene: showing } : null))
      .catch(() => live && setHdFrame(null))
      .finally(() => live && setHdBusy(false));
    return () => {
      live = false;
    };
  }, [hd, hdOn, showing, hdFolder, camp]);
  // A meeting in the desert with its own picture (HD/EVENT/, game/hdEvents.ts):
  // shown whole in place of the view while the meeting is on, recoloured to the hour.
  const eventPics = useMemo(() => eventFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  // at the botanists' camp: the picture of its look (or the look before), meeting or not
  const eventPic = camp
    ? eventPictureFor(eventPics, "botanists", camp.stage)
    : meeting && !(isFind(meeting) && meeting.village)
      ? eventPictureFor(eventPics, meeting.kind)
      : null;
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
  const stationWorld = (): StationWorld => ({ map: travel?.map ?? null, rules: events.rules, done: footMaps.current.done });
  // The things to click in the old station's pictures (engine/stationSpots.ts):
  // only where the profile's own picture of the room is what you see.
  const spots: StationSpot[] = (() => {
    if (!mem || !atStation || bookOpen || !hdShown || !hdFrame || hdFrame.scene !== showing || eventFrame || trailFrame || sun) return [];
    if (place(mem).inside) return slotNow(stationFiles, mem)?.own ? stationSpots(mem, stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld())?.choices) : [];
    const steps = +(/^view\/DS([1-4])$/.exec(hdTargetOf(hdFrame.scene)?.id ?? "")?.[1] ?? 0);
    return steps && slotOf(stationFiles, { steps }, stationLooks)?.own ? gatewayFrom(steps) : [];
  })();
  const [spotOver, setSpotOver] = useState<string | null>(null);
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
  }, [hdFrame, eventFrame, trailFrame, hdShown, showMap, screen, clue]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearTimers = () => {
    timers.current.forEach((t) => clearTimeout(t));
    timers.current = [];
  };
  const later = (ms: number, f: () => void) => timers.current.push(window.setTimeout(f, ms));
  useEffect(() => clearTimers, []);
  /** loc_00E77: DEAD3.HNM, a frame at a time, each fizzling into the next (effect 0x3C), to the stillsuits' song. */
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
      frames.forEach((_, i) => later((fxOn ? COLLAPSE_MS : 900) * (i + 1), () => (i + 1 < frames.length ? setCutAt(i + 1) : setCut(null))));
    } catch {
      /* the video doesn't decode: straight to the room */
    }
  };
  /** the screen is taken: a film, a scripted scene, a goodbye, an attack, the way somewhere */
  const taken = !!film || !!story || !!waiting || !!trip;
  const busy = taken || sun > 0 || !!cut || (!!meeting && meeting.stage !== "done") || (!!mem && gameEnd(mem) > 0);

  const phraseText = (line: Line, numbers?: ReadonlyMap<number, number>) => {
    const t = texts?.phrase[line.part] ?? null;
    const e = t?.entries[phraseIndex(line)];
    return e ? formatString(e.raw, mem, { command: texts?.command, phrase: t, numbers }) : `(phrase ${line.phrase} of PHRASE${lang}${line.part}.HSQ)`;
  };
  const nameOf = (id: number) => characters(mem!).find((c) => c.id === id)?.name ?? `character ${id}`;
  const commandRaw = (str: number) => texts?.command?.entries[str - 1]?.raw ?? null;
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
    if (t.state.vision) {
      t.state.vision = false;
      seeVision();
    }
    bump();
  };
  const startTalk = (id: number) => {
    if (!mem || !texts?.cf) return;
    const t = new Talk(texts.cf, mem, id, { format: phraseText });
    setMenu({ kind: "talk", id });
    setBookOpen(false);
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
    // the Fremen chief isn't asked along but to work for you, or to rally you (loc_090BD)
    const chief = follow && id === 0x0e;
    const asked = chief ? (mem.u8(0x0a) & 0x10 ? cmd(0x96, "RALLY ME") : cmd(0x95, "WORK FOR ME")) : follow ? cmd(0x90, "COME WITH ME") : cmd(0x91, "STAY HERE");
    const r = follow ? t.follow(travel?.map ?? null) : t.stay();
    const who = nameOf(t.id);
    const result = chief ? (r.yes ? "" : `${who} doesn't join you`) : follow ? (r.yes ? `${who} comes with you` : `${who} stays`) : r.yes ? `${who} stays here` : `${who} keeps following you`;
    setLog((g) => [
      ...g,
      { who: "Paul", text: asked, you: true },
      ...(r.line ? [said(r.line)] : []),
      { who, text: "", note: [result, r.note].filter(Boolean).join(" · ") },
    ]);
    bump();
  };
  /** Your map for where you are on foot (the path laid for the meetings that can come now). */
  const footMapOf = (m: GameMemory) => {
    if (!travel) return null;
    const ev = events.rules;
    return footMapNow(footMaps.current, m, ev, travel.map ?? undefined);
  };
  /** After a step out there (loc_035AD): the sun, a collapse, walking in, whoever is with you speaking. */
  const desertStep = (r: DesertStep | null, out: boolean, intro: Said[] = []) => {
    if (!r || !mem || !texts?.cf) return;
    setHover(null);
    setShowMap(false);
    setMeeting(null);
    const words1: string[] = [];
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
    setMenu(e ? { kind: "talk", id: e.id } : { kind: "walk" });
    setMenuPageNo(0);
    // the profile's meetings (rebuilt game only), when nobody is talking: at a path's end
    // with the original's steps (your map), else now and then (rollEncounter)
    let m: Encounter | null = null;
    if (travel && onFoot(mem)) {
      const fm = isOriginalDesert(rules) ? footMapOf(mem) : null;
      if (fm) {
        const atQ = footStepTo(fm, mem.u16(4), mem.u16(6), out);
        if (fm.atVillage && !e) {
          // the village square (V, south of a village): its people's meeting today, else a quiet day
          const got = villageMeeting(mem, travel.map, events.rules, footMaps.current, fm);
          m = got.e;
          if (!m && got.busy) {
            lines.push({ who: "In the village", text: got.busy, note: "(the village square, from your profile)" });
            words1.push(got.busy);
          }
        } else if (fm.atSpot && !e) {
          // a permanent spot (the botanists' camp, the Reverend Mothers, a spice blow, a cistern): its meeting unless it was used lately
          const kind = fm.atSpot.kind;
          footMaps.current.spotArrived(fm);
          const got = spotMeeting(mem, travel.map, events.rules, fm, fm.atSpot);
          m = got.e;
          if (!m && got.busy) {
            lines.push({ who: MEETING_WHO[kind] ?? "In the dunes", text: got.busy, note: "(a place you found, from your profile)" });
            words1.push(got.busy);
          }
        } else if (atQ && fm.path && !e) {
          fm.met = true;
          // a meeting that stays (the botanists, the Reverend Mothers, a spice blow, a cistern) makes Q a spot first
          m = questMeeting(footMaps.current, fm, mem, events.rules, eventRef.current, travel.map);
        }
      } else if (!e) m = rollEncounter(mem, r, events.rules, eventRef.current);
    }
    if (m) {
      const words = meetText(m, events.rules);
      lines.push({ who: MEETING_WHO[m.kind] ?? "In the sand", text: words, note: "(a meeting from your profile, not in the original)" });
      words1.push(words);
      setMeeting(m);
      setMenuPageNo(0);
    }
    setLog(lines);
    tell(...words1);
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
    if (!mem || !texts?.cf) return;
    const w = waitCommand(mem);
    const r = waitFor(makeCtx(texts.cf, mem, phraseText), w.to);
    setLog([{ who: "Paul", text: "", you: true, note: `${cmd(w.cmd, w.to === "evening" ? "WAIT FOR EVENING" : "WAIT FOR MORNING").toLowerCase()}: ${r.hours} hour${r.hours === 1 ? "" : "s"}`, effects: r.notes }]);
    setTalk(null);
    setMenu({ kind: "walk" });
    bump();
  };
  const roomTitle = (room: number) => (ROOM_NAMES[room] ?? "The old station").replace(/^./, (c) => c.toUpperCase());
  /** what the station's robot searches: the desert, the meetings' rules, the quest log */
  /** What the old station's room holds, as a line of the log (its page won't open by itself again). */
  const looked = (v: StationVisit): Said => {
    if (mem) stationSeen(mem, v.room);
    tell(v.text);
    return { who: roomTitle(v.room), text: v.text, note: v.first ? "(the old station, from your profile: not in the original)" : undefined };
  };
  const lookRound = () => {
    const v = mem && stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld());
    if (!v) return;
    setTalk(null);
    setLog([looked(v)]);
    setMenu({ kind: "station" });
    setMenuPageNo(0);
    bump();
  };
  const stationChoice = (c: StationChoice) => {
    if (!mem) return;
    const world = stationWorld();
    const text = stationDo(mem, events.rules.station, c.id, events.rules.charisma, undefined, world);
    keepFind(mem, world);
    setLog((g) => [...g, { who: "Paul", text: "", you: true, note: c.blocked ? `${c.action.toLowerCase()}: ${c.blocked}` : c.action.toLowerCase() }, ...(c.blocked ? [] : [{ who: roomTitle(place(mem).room), text }])]);
    if (!c.blocked) {
      tell(text);
      setMenuPageNo(0);
      if (c.id === "crates" || c.id === "seeds" || c.id === "pump") audio.sound(SFX.scene);
    }
    bump();
  };
  /** Keep the save as it is now as one of the logs. */
  const keepLog = (slot: PlaySlot): boolean => {
    if (!save) return false;
    const m = save.mem;
    const p = place(m);
    const where = p.inside ? location(m, p.location)?.name ?? "" : onFoot(m) ? "in the desert" : "on the way";
    const ok = logs.keep(slot, { name: slot === "now" ? save.name : LOG_FILES[slot], kept: new Date().toISOString(), time: m.u16(2), where, bytes: save.sav.serialize() });
    setLogRev((n) => n + 1);
    return ok;
  };
  /** Turn the book's page (its own halves on the panel, the arrow keys, a click on the page). */
  const turnBook = (by: 1 | -1) => {
    if (!mem || !book) return;
    const to = turnPage(mem, book, by);
    if (!to) return;
    audio.sound(SFX.page, true);
    setBook(to);
  };
  /** A topic picked (loc_0AF76): from a page the book goes back to its cover first. */
  const pickTopic = (topic: number) => {
    if (!mem || !book) return;
    const to = openTopic(mem, topic);
    if (!to) return;
    audio.sound(SFX.page, true);
    if (book.at === "cover" || !fxOn) return setBook(to);
    setBook({ at: "cover", topic });
    later(BOOK_TURN_MS, () => {
      audio.sound(SFX.page, true);
      setBook((b) => (b?.at === "cover" ? to : b));
    });
  };
  // Where you stopped (ours): kept a moment after each change, and as the page goes away.
  const keepNow = useRef(() => {});
  keepNow.current = () => {
    if (mem && !gameEnd(mem)) keepLog("now");
  };
  useEffect(() => {
    if (!mem || !rev) return;
    const id = window.setTimeout(() => keepNow.current(), 1500);
    return () => window.clearTimeout(id);
  }, [mem, rev]);
  useEffect(() => {
    const hide = () => document.visibilityState === "hidden" && keepNow.current();
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, []);
  const go = (d: Dir) => {
    if (!mem || !texts?.cf || busy) return;
    if (bookOpen) {
      if (d === "right" || d === "left") return turnBook(d === "right" ? 1 : -1);
      setBookOpen(false);
      audio.sound(SFX.page);
      return;
    }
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
    // a shut door of the old station: what's in the way, and what the room has for it
    const at = stationRoom(mem);
    const shut = at === null ? null : shutWays(mem, at).find((w) => w.way === d);
    if (shut) {
      const v = stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld());
      const words = `${shut.why.replace(/^./, (c) => c.toUpperCase())}.`;
      setTalk(null);
      setLog([{ who: `The way ${d}`, text: words }]);
      tell(words);
      setMenu(v?.choices.some((c) => isGateChoice(c.id)) ? { kind: "station" } : { kind: "walk" });
      setMenuPageNo(0);
      return;
    }
    const r = tryWalk(texts.cf, mem, d, phraseText, (slot) => keepLog(slot));
    if (!r) return;
    setHover(null);
    tell();
    if (menu.kind === "plan") setMenu({ kind: "walk" });
    const out: Said[] = [];
    if (r.shipment) {
      out.push({ who: "Duncan", text: "", note: r.shipment.text });
      audio.sound(SFX.scene);
    }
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
    // a room of the old station: what's there, by itself the first time (LOOK ROUND after that)
    const visit = speaker ? null : stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld());
    if (visit?.first) out.push(looked(visit));
    setMenu(speaker ? { kind: "talk", id: speaker.id } : visit?.first ? { kind: "station" } : { kind: "walk" });
    setMenuPageNo(0);
    setLog(out);
    bump();
  };

  // --- Films, journeys, scripted scenes, battles (what the original draws in place of the room).
  /** what the story's pictures are put together from: the room in HD while HD is on */
  const shotArt = (m: GameMemory): ShotArt => ({
    mem: m,
    files,
    head: (n) => (n ? closeUps.get(n) : Promise.resolve(null)),
    hd: hdOn && profileHd ? async (sc) => (await profileHd.compose({ ...sc, figures: cast && story ? sc.figures : [] }))?.canvas as CanvasImageSource ?? null : null,
  });
  /** Read a film, play it, then go on; without its files straight on. */
  const play = (name: string, make: () => Promise<Film | null>, then: () => void, sound = 0) => {
    const m = memNow.current;
    setWaiting("film");
    const go = (f: Film | null) => {
      if (memNow.current !== m) return;
      setWaiting("");
      if (!f) return then();
      if (sound) audio.sound(sound, true);
      setFilm({ film: f, name, then });
    };
    make().then(go, () => go(null));
  };
  const filmOver = () => {
    const f = film;
    setFilm(null);
    f?.then();
  };
  /** the pictures over a place's view: the old station's own, a new place's, else the profile's */
  const flightOver = async (m: GameMemory, n: number, landing: boolean): Promise<Film | null> => {
    const at = emptyRoomAt(m, n, 1, m.u16(2) & 15);
    const sc = at && (await renderScene(at, files));
    const { flying, parked } = showFiles;
    if (!at || !sc || !flying || !parked) return null;
    const over = !hdOn ? null : stationInView(at) && stationFound(at) ? stationSet : profileHd;
    return flightFilm({ scene: sc, sietch: at.u16(4) >> 8 < 0x20, landing, flying, parked, hd: over, folder: n >= EXTRA_FIRST ? (at.extraArt[n - EXTRA_FIRST] ?? null) : null });
  };
  /** The narrator (loc_0AB4F); how long he talks, in ms (0: he's silent, no file or no sound yet). */
  const narrate = (n: number): Promise<number> => audio.voice(narratorPages(n)).then((t) => t?.ms ?? 0, () => 0);
  /** loc_0456C: what he says of where you're going */
  const goingTo = (m: GameMemory, to: Bound): number => {
    if ("ds" in to) return placeNarrator(m.u8(to.ds), m.u8(to.ds + 1));
    // (an eighth of the circle, when it's nearly straight that way: @0x45B7)
    const at = mapPosition(m);
    const a = headingTo(at.lon, at.lat, to.lon, to.lat);
    return wayNarrator(a !== null && ((a + 3) & 0x1f) < 6 ? ((a + 3) >> 5) & 7 : null);
  };
  /** TAKE AN ORNITHOPTER / CALL A WORM (loc_04703): whoever is there says goodbye, you leave (loc_047CE, or VER.HNM), and you're on your way. */
  const leaveFor = (to: Bound, by: "orni" | "worm", say = false) => {
    if (!mem || !travel || !texts?.cf || taken) return;
    const m = mem;
    if (say) {
      // loc_04534: the narrator says where to, then you're off
      setWaiting("leaving");
      narrate(goingTo(m, to)).then((ms) =>
        later(ms, () => {
          if (memNow.current !== m) return;
          setWaiting("");
          leaveNow(to, by);
        }),
      );
      return;
    }
    leaveNow(to, by);
  };
  const leaveNow = (to: Bound, by: "orni" | "worm") => {
    if (!mem || !travel || !texts?.cf || memNow.current !== mem) return;
    const m = mem;
    const cf = texts.cf;
    const from = place(m).inside ? place(m).location : null;
    setShowMap(false);
    setScreen("room");
    setBookOpen(false);
    setTalk(null);
    setMeeting(null);
    setHover(null);
    tell();
    const bye = from !== null ? departure(cf, m, phraseText) : null;
    setLog(bye ? [said(bye.line, "leave")] : []);
    const off = () => {
      setMenu({ kind: "walk" });
      setMenuPageNo(0);
      play(
        by === "worm" ? "worm" : "takeOff",
        () => (by === "worm" ? videoFilm(showFiles.videos, "VER.HNM", hourColours(m, showFiles.skydn)) : from !== null ? flightOver(m, from, false) : Promise.resolve(null)),
        () => {
          const ctx = makeCtx(cf, m, phraseText);
          const f = by === "worm" ? rideWorm(ctx, travel.map, to) : takeOff(ctx, travel.map, to);
          setTrip(f);
          setLog((g) => [...g, { who: "Paul", text: "", you: true, note: `${by === "worm" ? "you ride a worm" : "you take off"}${"ds" in to ? ` for ${to.name}` : ", out over the desert"}`, effects: f.notes.slice() }]);
          bump();
        },
        by === "worm" ? SFX.wormRide : SFX.takeOff,
      );
    };
    if (!bye) return off();
    setMenu({ kind: "news", id: bye.id });
    setWaiting("leaving");
    later(Math.min(5000, 700 + speakingMs(bye.line.text ?? phraseText(bye.line))), () => (setWaiting(""), off()));
    bump();
  };
  /** Over the destination (loc_04FB0): you land, or get off the worm, and walk in. */
  const arrive = (f: Flight, down = false) => {
    if (!mem || !travel || !texts?.cf) return;
    const m = mem;
    if (!down) land(makeCtx(texts.cf, m, phraseText), travel.map, f);
    const l = place(m).inside ? location(m, place(m).location) : null;
    const worm = f.how === "worm";
    const own = !!l && (stationInView(m) || l.n >= EXTRA_FIRST);
    const v = l && !own ? arrivalVideo(l.kind) : null;
    const done = () => (setTrip(null), onLanded(f));
    if (!l || worm || inBattle(m) || gameEnd(m)) return done();
    play("arrival", () => (v ? videoFilm(showFiles.videos, RIDE_VIDEOS[v], hourColours(m, showFiles.skydn)) : flightOver(m, l.n, true)), done, SFX.landing);
  };
  /** The Harkonnens' zone (loc_04182): the warning, or they have shot you down. */
  const zoned = (z: "warn" | "shot") => {
    if (!mem || !texts?.cf) return;
    if (z === "shot") setLog((g) => [...g, { who: "The ornithopter", text: "", note: "shot down over the Harkonnens' zone" }]);
    else {
      const t = tripLine(makeCtx(texts.cf, mem, phraseText), 4);
      const note = `${ZONE_STEPS - 1} more steps over their zone and they shoot you down`;
      setLog((g) => [...g, t?.line ? { ...said(t.line), note } : { who: "The ornithopter", text: cmd(0xbe, "Warning: Harkonnen zone"), note }]);
      setTalk(null);
      setMenu({ kind: "warning", id: t?.line ? t.voice : null });
    }
    bump();
  };
  /** loc_04101: a companion has seen a place that wasn't on your map; you go there now. */
  const spottedOne = () => {
    if (!mem || !texts?.cf || !trip) return;
    const t = tripLine(makeCtx(texts.cf, mem, phraseText), 3);
    const l = trip.spotted[trip.spotted.length - 1];
    setLog((g) => [...g, ...(t?.line ? [said(t.line)] : []), { who: "Paul", text: "", you: true, note: `${l?.name ?? "a place"} is on your map now, and where you're going` }]);
    if (t?.line) {
      setTalk(null);
      setMenu({ kind: "spotted", id: t.voice });
    }
    bump();
  };
  /** SKIP TO DESTINATION (loc_04FFB). */
  const skipAhead = () => {
    if (!mem || !travel || !texts?.cf || !trip || headingOnly(mem)) return;
    if (fly(makeCtx(texts.cf, mem, phraseText), travel.map, trip, 4000)) return arrive(trip, true);
    if (trip.zone === "warn" || trip.zone === "shot") zoned(trip.zone);
    bump();
  };
  /** A new course on the way: a place, or a heading (loc_04944). */
  const changeCourse = (to: Bound) => {
    if (!mem) return;
    setCourse(mem, to);
    setShowMap(false);
    setMenu({ kind: "walk" });
    setLog((g) => [...g, { who: "Paul", text: "", you: true, note: "ds" in to ? `on to ${to.name}` : "on over the desert, that way" }]);
    bump();
  };
  /** On with the scripted scene (loc_01707), a click at a time. */
  const nextShot = (run: SceneRun) => {
    if (!mem) return;
    const m = mem;
    const hours = run.hours;
    const shot = run.next();
    const add: Said[] = [];
    if (run.hours > hours) add.push({ who: "Paul", text: "", you: true, note: "night falls" });
    if (run.done) {
      setStory(null);
      setStill(null);
      setMenu({ kind: "walk" });
      setMenuPageNo(0);
      if (m.u8(0x2a) === 0xc8) add.push({ who: "The end", text: "", note: "Dune is free, and the story is over. The save is as it is now: you can walk on in it." });
      setLog((g) => [...g, ...add]);
      return bump();
    }
    if (shot.line) add.push(said(shot.line));
    setStory({ run, shot, first: null });
    setMenu({ kind: "scene" });
    if (add.length) setLog((g) => [...g, ...add]);
    if (shot.picture === "theEnd") play("theEnd", () => endFilm(shotArt(m)), () => nextShot(run));
    else if (shot.picture === "cast")
      play("cast", () => castFilm(shotArt(m), { videos: showFiles.videos, font: panelArt?.tall ?? null, name: (str) => gameCodes(commandRaw(str) ?? new Uint8Array()) }), () => nextShot(run));
    bump();
  };
  // A line or a chapter has started one (loc_01771): the line stays up first, if there is one.
  const due = mem ? pendingScene(mem) : 0;
  useEffect(() => {
    if (!mem || !texts?.cf || !due || taken || busy || gameEnd(mem)) return;
    clearScene(mem);
    const run = new SceneRun(makeCtx(texts.cf, mem, phraseText), due);
    const first = menu.kind === "talk" && screen === "room" && !mapOpen ? menu.id : null;
    setTalk(null);
    setShowMap(false);
    setScreen("room");
    setBookOpen(false);
    tell();
    audio.sound(SFX.scene, true);
    if (first === null) return nextShot(run);
    setStory({ run, shot: null, first });
    setMenu({ kind: "scene" });
  }); // eslint-disable-line react-hooks/exhaustive-deps
  // The still pictures of a scene, and the map the prospectors' leader shows (@0x13A0).
  useEffect(() => {
    const shot = story?.shot;
    if (!mem || !shot || film) return;
    let live = true;
    const map = shot.voiceOnly && globeReady && travel && world && world !== "missing";
    if (map) {
      const view = mapViewAt(mem);
      const fb = new Uint8Array(320 * ROOM_ROWS);
      drawMapScreen(fb, globeReady, travel.map.cells, new GameTablat(world.tablat), view, mapMarkers(mem, travel.map, view));
      setStill({ name: "map", back: null, front: viewRgba(fb, globePalette({ por: panelArt?.por, pers: globeReady.pers, onmap: globeReady.onmap.file.palette })) });
      return;
    }
    if (shot.picture === "room" && !shot.dissolve) {
      setStill(null);
      return;
    }
    shotStill(shot, shotArt(mem)).then((x) => live && setStill(x), () => live && setStill(null));
    return () => {
      live = false;
    };
  }, [story?.shot, film]); // eslint-disable-line react-hooks/exhaustive-deps
  /** The Water of Life (@0x2CF5): what Paul sees, 3 hours long, then whoever is there speaks (DS:0x23 = 0x11). */
  const seeVision = () => {
    if (!mem || !texts?.cf) return;
    const m = mem;
    const cf = texts.cf;
    play("vision", () => visionFilm(shotArt(m)), () => {
      const e = roomEvent(cf, m, phraseText);
      m.set8(0x23, 0);
      setLog((g) => [...g, { who: "Paul", text: "", you: true, note: "you see what was, and what may be; three hours have gone by" }, ...(e ? [said(e.line)] : [])]);
      setTalk(e?.talk ?? null);
      if (e) {
        setMenu({ kind: "talk", id: e.id });
        setScript(e.id);
      } else setMenu({ kind: "walk" });
      bump();
    });
  };
  /** MASSIVE ATTACK (loc_07317): a while of it, then how it went. */
  const attack = () => {
    if (!mem || !texts?.cf || taken) return;
    const m = mem;
    const cf = texts.cf;
    setWaiting("attack");
    tell();
    audio.sound(SFX.attack, true);
    later(4200, () => {
      if (memNow.current !== m) return;
      setWaiting("");
      const r = massiveAttack(makeCtx(cf, m, phraseText), travel?.map ?? null);
      if (r) {
        const losses = [r.theirsLost && `the Harkonnens lose ${r.theirsLost}`, r.yoursLost && `you lose ${r.yoursLost}`].filter(Boolean).join(", ");
        const words = `${r.text.replace(/^./, (c) => c.toUpperCase())}.${losses ? ` In strength, ${losses}.` : ""}`;
        setLog((g) => [...g, { who: "The battle", text: words, note: "MASSIVE ATTACK" }]);
        if (!gameEnd(m)) tell(words);
      }
      setMenuPageNo(0);
      bump();
    });
  };
  /** FIGHT FOR A WHOLE DAY (@0x0FC5): 16 hours, or until it's decided. */
  const fightOn = () => {
    if (!mem || !texts?.cf || taken) return;
    const m = mem;
    const cf = texts.cf;
    setWaiting("attack");
    tell();
    audio.sound(SFX.attack, true);
    later(2600, () => {
      if (memNow.current !== m) return;
      setWaiting("");
      const r = fightAllDay(makeCtx(cf, m, phraseText), travel?.map ?? null);
      const words = `${reportText(r).replace(/^./, (c) => c.toUpperCase())}. ${gameEnd(m) ? "" : inBattle(m) ? "The battle goes on." : "The battle is over."}`.trim();
      setLog((g) => [...g, { who: "The battle", text: words, note: "FIGHT FOR A WHOLE DAY" }]);
      if (!gameEnd(m)) tell(words);
      setMenuPageNo(0);
      bump();
    });
  };
  const lookAtMirror = () => {
    if (!mem) return;
    const m = mem;
    setTalk(null);
    mirrorStill(shotArt(m)).then((x) => {
      if (!x || memNow.current !== m) return;
      setStill(x);
      setMenu({ kind: "mirror" });
      setMenuPageNo(0);
    });
  };
  const leaveMirror = () => {
    setStill(null);
    setMenu({ kind: "walk" });
  };
  // A save made on the way somewhere goes on from there.
  useEffect(() => {
    if (!mem || !travel || trip || film || waiting) return;
    const how = mem.u8(0x11c9) & 3;
    if (place(mem).inside || !how || !mem.u16(0x11c5) || gameEnd(mem)) return;
    setTrip({ steps: 0, path: [mapPosition(mem)], notes: [], arrived: false, from: mem.u16(0x1150), spotted: [], how: how === 2 ? "worm" : "orni", zone: "", danger: 0 });
  }, [mem, travel, rev, trip, film, waiting]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || !mem || (e.target as HTMLElement)?.closest?.("input,select,textarea")) return;
      if (globeShown || film) return; // the map screen and the globe have their own keys, a film too (skip)
      if (story && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        if (!waiting) nextShot(story.run);
        return;
      }
      const d = KEY_DIR[e.key];
      if (d) {
        e.preventDefault();
        audio.unlock();
        go(d);
      } else if ((e.key === " " || e.key === "Enter") && (talk || menu.kind === "talk") && !talk?.asking) {
        e.preventDefault();
        audio.unlock();
        if (talk) say(talk);
        else if (menu.kind === "talk") startTalk(menu.id);
      } else if (e.key === "Escape" && menu.kind === "mirror") leaveMirror();
      else if (e.key === "Escape" && !story && menu.kind !== "ended" && menu.kind !== "warning" && !waiting && (bookOpen || menu.kind !== "walk")) {
        e.preventDefault();
        if (menu.kind === "loadLog" || menu.kind === "saveLog" || menu.kind === "exit") return setMenu(menu.back);
        if (bookOpen) {
          setBookOpen(false);
          audio.sound(SFX.page);
        } else {
          setTalk(null);
          setMenu({ kind: "walk" });
        }
      } else if (e.key === "`" && hd) {
        e.preventDefault();
        toggleHd();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  /** the figure under (x, y): its owner (16, 17…: the 2nd, 3rd… troop leader, sal_read_position_markers) or -1 */
  const ownerXY = (x: number, y: number) => (bookOpen ? -1 : ((hdShown && hdFrame && !eventFrame ? hdFrame.frame.owner : scene?.owner)?.[y * 320 + x] ?? -1));
  const atXY = (x: number, y: number) => {
    const o = ownerXY(x, y);
    return o >= 0 && mem ? characters(mem)[figureRecord(o)] : null;
  };
  /** a click on a figure: talk to him; a Fremen chief with the troop of his figure (loc_0937E, as his menu line) */
  /** The pointer over the picture: who's there, else what. */
  const overXY = (x: number, y: number) => {
    const who = atXY(x, y)?.name ?? null;
    setHover(who);
    setSpotOver(who ? null : (spots.length ? spotAt(spots, x, y) : meetingSpotAt(meetSpots, x, y, figureXY))?.id ?? null);
  };
  /** which of the people met here is drawn at (x, y): their place in the meeting's figures, or -1 */
  const figureXY = (x: number, y: number) => {
    const n = eventFrame ? -1 : OWNER_FIGURE - ownerXY(x, y);
    return n >= 0 && n < 16 ? n : -1;
  };
  /** A click on something in a meeting's picture or on a village's square: what's lying there is taken, else a look at it. */
  const clickMeeting = (s: MeetingSpot) => {
    // (`busy` is about walking on: a meeting makes it true)
    if (!mem || sun || cut) return;
    const act = s.act && meeting && isFind(meeting) ? findChoices(mem, meeting, events.rules).find((c) => c.id === s.act) : undefined;
    if (act && !act.blocked) return meetingChoice(act.id);
    const words = act ? itemWords({ ...act, text: act.action })! : s.look;
    tell(words);
    setLog((g) => [...g, { who: "Paul", text: "", you: true, note: `looks at ${s.name}` }, { who: s.name.replace(/^./, (c) => c.toUpperCase()), text: words }]);
  };
  /** A click on something in the old station's picture: the way on when it's open, what it does or stands for, else a look at it. */
  const clickSpot = (s: StationSpot) => {
    if (!mem || talk?.asking || busy) return;
    if (s.way && leadsOn(mem, s)) return go(s.way);
    const v = stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld());
    const act = v?.choices.find((c) => c.id === s.act);
    if (act && !act.blocked) return stationChoice(act);
    setTalk(null);
    const words = act ? itemWords({ ...act, text: act.action })! : s.look;
    tell(words);
    setLog((g) => [...g, { who: "Paul", text: "", you: true, note: `looks at ${s.name}` }, { who: s.name.replace(/^./, (c) => c.toUpperCase()), text: words }]);
    if (s.menu) setMenu({ kind: "station" });
    setMenuPageNo(0);
  };
  const clickXY = (x: number, y: number) => {
    const o = ownerXY(x, y);
    const c = atXY(x, y);
    if (!c) {
      const s = spotAt(spots, x, y);
      const m = s ? null : meetingSpotAt(meetSpots, x, y, figureXY);
      if (s) clickSpot(s);
      else if (m) clickMeeting(m);
      return;
    }
    if (mem && (c.id === 0x0e || c.id === 0x0f)) chooseTroopPerson(mem, c.id, o > 15 ? o - 15 : 0, texts?.cf ? makeCtx(texts.cf, mem, phraseText) : undefined);
    startTalk(c.id);
  };
  const xyOf = (e: React.MouseEvent, on: Element = e.currentTarget) => {
    const r = on.getBoundingClientRect();
    return [Math.floor(((e.clientX - r.left) / r.width) * 320), Math.floor(((e.clientY - r.top) / r.height) * ROOM_ROWS)] as const;
  };

  /** the station's plan lies over part of the picture: what's behind it stays clickable */
  const behind = (f: (x: number, y: number) => void) => (e: React.MouseEvent) => {
    if (!pictureEl) return;
    const [x, y] = xyOf(e, pictureEl);
    if (y < ROOM_ROWS) f(x, y);
  };
  const underPlan = { move: behind((x, y) => overXY(x, y)), click: behind((x, y) => clickXY(x, y)), leave: () => (setHover(null), setSpotOver(null)), over: !!hover || !!spotOver };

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
    setMenu({ kind: "walk" });
    setMenuPageNo(0);
    setGoBy("orni");
    if (inBattle(mem)) audio.sound(SFX.attack, true);
    const l = place(mem).inside ? location(mem, place(mem).location) : null;
    const hours = Math.floor(flight.steps / 16);
    // what the hours of the flight did (the hourly update), then the flight's own notes
    const meanwhile = flightReport(flight);
    const out: Said[] = [
      {
        who: "Paul",
        text: "",
        you: true,
        note: `you ${flight.how === "worm" ? "get off the worm" : "land"} ${l ? `at ${l.name}` : "in the desert"} (${flight.steps} steps, ${hours} hour${hours === 1 ? "" : "s"})${inBattle(mem) ? ": there's a battle going on" : ""}`,
        effects: meanwhile ? [{ text: meanwhile, rebuilt: true }, ...flight.notes] : flight.notes,
      },
    ];
    if (texts?.cf && !gameEnd(mem)) {
      const e = roomEvent(texts.cf, mem, phraseText);
      if (e) {
        out.push(said(e.line, "arrive"));
        setTalk(e.talk);
        setScript(e.id);
        setMenu({ kind: "talk", id: e.id });
      }
    }
    setLog(out);
    bump();
  };
  const foot = !!mem && !!p && !p.inside && onFoot(mem);
  const mapOpen = !!p && (showMap || (!p.inside && !foot && !trip && !film && !waiting));
  /** the game's map screen or globe is up (PlayGlobe draws the screen and its panel) */
  const globeShown = screen !== "room" && !!globeReady && !!travel && !!world && world !== "missing" && !!panelArt;
  // with the original's steps: your map (a save made out there starts it where you stand)
  const footNow = foot && mem && isOriginalDesert(rules) ? footMapOf(mem) : null;
  if (footNow && mem && !footNow.walked.size) footStepTo(footNow, mem.u16(4), mem.u16(6));
  // The things to click in a meeting's own picture, at the botanists' camp and on
  // a village's square (engine/meetingSpots.ts): only where the profile's picture
  // of it is what you see; the people on a square are there without one, too.
  const meetSpots: MeetingSpot[] = (() => {
    if (!footNow || bookOpen || cut || sun || mapOpen) return [];
    const sq = villageHere(footNow);
    if (sq) {
      const own = hdShown && hdFrame?.scene === showing && hdFrame.frame.path.toUpperCase().startsWith("HD/VILLAGE/");
      return squareSpots(sq.view, sq.tile, meeting).filter((x) => own || x.figure !== undefined);
    }
    if (!eventFrame || !hdShown) return [];
    return camp ? eventSpots("botanists", meeting, camp.stage) : meeting ? eventSpots(meeting.kind, meeting) : [];
  })();
  const overSpot = spotOver ? spots.find((s) => s.id === spotOver) ?? meetSpots.find((s) => s.id === spotOver) ?? null : null;
  const saveRules = (r: DesertRules) => {
    profiles.addFiles([{ path: DESERT_PATH, blob: new Blob([desertRulesJson(r)], { type: "application/json" }) }], "play");
  };
  const saveEvents = (r: EventRules) => {
    profiles.addFiles([{ path: EVENTS_PATH, blob: new Blob([eventRulesJson(r)], { type: "application/json" }) }], "play");
  };
  /** The meeting's choices: water (or the sietch's ornithopters), then ACCEPT or REFUSE; a find's own, or walking on. */
  const meetingChoice = (c: "water" | "ornis" | "walk" | "accept" | "refuse" | FindChoice["id"]) => {
    if (!mem || !meeting || !travel || !texts?.cf) return;
    const ev = events.rules;
    const add: Said[] = [];
    const words: string[] = [];
    if (c === "walk") {
      const left = walkOn(meeting, ev, mem);
      words.push(left);
      add.push({ who: "Paul", text: "", you: true, note: left });
      // turning the sick child's mother away: that meeting is over for its time
      const vm = isFind(meeting) && meeting.village && meeting.taken ? footMapOf(mem) : null;
      if (vm && isFind(meeting)) villageUsed(footMaps.current, vm, mem, ev, meeting);
    } else if (isFind(meeting)) {
      const choice = findChoices(mem, meeting, ev).find((x) => x.id === c);
      if (!choice) return;
      if (choice.blocked) {
        // a choice that can't be made: say why, the meeting stays
        setLog((g) => [...g, { who: "Paul", text: "", you: true, note: `${choice.action.toLowerCase()}: ${choice.blocked}` }]);
        return;
      }
      const result = takeFind(mem, travel.map, meeting, ev, choice.id);
      words.push(result);
      // a use of a permanent spot (a trade at the camp: it grows): busy for a few days (kept in the browser, like the quests done)
      const fm = meeting.spot && meeting.taken ? footMapOf(mem) : null;
      if (fm) spotUse(footMaps.current, fm, mem, meeting);
      // a village meeting done: done for its time, the square shows what's next
      const vm = meeting.village && meeting.taken ? footMapOf(mem) : null;
      if (vm) villageUsed(footMaps.current, vm, mem, ev, meeting);
      // the botanists', the Reverend Mothers' and the deserters' lines change nothing until a trade / an answer / taking them in
      const kept = meeting.kind === "botanists" || meeting.kind === "reverendMothers" || meeting.kind === "deserters" ? !!meeting.taken : true;
      add.push(
        { who: "Paul", text: "", you: true, note: choice.action.toLowerCase() },
        meeting.kind === "reverendMothers"
          ? { who: "Reverend Mother", text: "", note: kept ? `${result.replace(/\.$/, "")} (the save keeps it).` : result }
          : { who: "Paul", text: "", you: true, note: result.replace(/\.$/, "") + (kept ? " (the save keeps it)." : ".") },
      );
    } else if (c === "water") {
      const thanks = giveWater(mem, travel.map, meeting, ev);
      words.push(thanks);
      add.push({ who: "Paul", text: "", you: true, note: "you give them water" }, { who: "Fremen", text: thanks });
    } else if (c === "ornis") {
      const o = strayOrniChoice(mem, meeting);
      if (o.blocked) {
        setLog((g) => [...g, { who: "Paul", text: "", you: true, note: `${o.action.toLowerCase()}: ${o.blocked}` }]);
        return;
      }
      const thanks = sendOrnis(mem, travel.map, meeting, ev);
      if (!thanks) return;
      words.push(thanks);
      add.push({ who: "Paul", text: "", you: true, note: `${o.action.toLowerCase()}, and give them water` }, { who: "Fremen", text: thanks });
    } else if (c === "accept") {
      const t = meeting.troop;
      const r = acceptJoin(mem, meeting, ev);
      add.push({ who: "Paul", text: cmd(0xee, "ACCEPT"), you: true });
      if (r) words.push(r.text);
      if (r && t)
        add.push({
          who: "Fremen",
          text: "",
          note: r.text,
          effects: [
            { text: `troop ${t.id}'s population (+0x1A) ${r.before} → ${r.after}${r.added < meeting.bonus ? ` (${meeting.bonus} came, a troop holds 255 at most)` : ""}; DS:0xAA = ${mem.u16(0xaa)}; the save keeps it`, rebuilt: true },
          ],
        });
    } else if (c === "refuse") {
      const gone = refuseJoin(meeting, ev);
      words.push(gone);
      add.push({ who: "Paul", text: cmd(0xef, "REFUSE"), you: true }, { who: "Fremen", text: "", note: gone });
    }
    // people met out there may have heard of the old station (engine/station.ts)
    if (meeting.stage === "done" && c !== "walk" && c !== "refuse" && TALKERS.has(meeting.kind)) {
      const heard = stationRumour(mem, events.rules.station);
      if (heard) {
        add.push({ who: MEETING_WHO[meeting.kind] ?? "In the sand", text: heard });
        words.push(heard);
      }
    }
    setLog((g) => [...g, ...add]);
    tell(...words);
    if (meeting.stage === "done") setMeeting(null);
    else setMeeting({ ...meeting });
    bump();
  };
  // The troop leaders' close-ups (FRM1–FRM3, by look) for the box on the map screen.
  const [leaderFaces, setLeaderFaces] = useState<Partial<Record<number, CloseUpImage>>>({});
  useEffect(() => {
    if (screen !== "map" || !mem) return;
    let live = true;
    for (const look of [0x0e, 0x0f, 0x10]) {
      const name = portraitOf(look);
      if (name) closeUps.get(name).then((c) => live && c && setLeaderFaces((f) => (f[look] ? f : { ...f, [look]: closeUpImage(c, null) })));
    }
    return () => {
      live = false;
    };
  }, [screen, mem, closeUps]);

  // --- The screen: the menu under the picture, the close-up while someone talks, the book.
  const shot = story?.shot ?? null;
  const talkId =
    menu.kind === "talk" || menu.kind === "message" || menu.kind === "news" || menu.kind === "spotted" || menu.kind === "warning"
      ? menu.id
      : menu.kind === "scene" && story
        ? shot
          ? shot.voiceOnly || shot.dissolve || shot.picture !== "room"
            ? null
            : shot.who
          : story.first
        : null;
  const talker = talkId !== null && mem && !mapOpen && !bookOpen && !cut && !sun && !film ? talkId : null;
  useEffect(() => {
    if (talker === null || !mem) {
      setCloseUp(null);
      return;
    }
    const name = portraitOf(characterLook(mem, talker).look);
    if (!name) {
      setCloseUp(null);
      return;
    }
    let live = true;
    const { face, shift } = portraitFace(mem, talker);
    closeUps.get(name).then((c) => live && setCloseUp((old) => (c ? (old && old.id === talker && old.name === name && old.face === face && old.shift === shift ? old : { id: talker, name, face, shift, ...c }) : null)));
    return () => {
      live = false;
    };
  }, [talker, mem, closeUps, rev]);
  /** the last line the one you're talking to said */
  const spoken = (() => {
    if (talker === null || (shot && !shot.line)) return null;
    for (let i = log.length - 1; i >= 0; i--) {
      const l = log[i].line;
      if (l && l.id === talker && log[i].text) return { i, text: log[i].text, line: l };
    }
    return null;
  })();
  /** words without a face: the prospectors' leader over the map */
  const voiceOver = shot?.voiceOnly && shot.line ? shot.line.text ?? phraseText(shot.line) : null;
  // the line's voice (engine/voice.ts): PA/PA001I.VOC… from the game's files, silent when they aren't there
  const linePhrase = (l: Line) => {
    const t = texts?.phrase[l.part] ?? null;
    return { raw: t?.entries[phraseIndex(l)]?.raw ?? null, strings: { command: texts?.command, phrase: t } };
  };
  const voice = useLineVoice(audio, mem, log, linePhrase);
  // their head moves while the line is up (its animations in turn), then rests;
  // while its voice speaks, as long as the voice and with its lip-sync bytes
  const [mouth, setMouth] = useState(-1);
  const heldUp = useMemo(() => (closeUp && spoken?.line.screen ? showAnimation(closeUp.portrait, closeUp.face) : null), [closeUp, spoken?.line.screen]); // eslint-disable-line react-hooks/exhaustive-deps
  const voiced = voice && spoken && voice.i === spoken.i && voice.text === spoken.text ? voice.track : null;
  useEffect(() => {
    if (!closeUp || !spoken) {
      setMouth(-1);
      return;
    }
    const n = headFrames(closeUp).length;
    if (heldUp) {
      // loc_0A25B: they hold something up, and keep it there while the line is up
      setMouth(0);
      const t = window.setInterval(() => setMouth((f) => Math.min(heldUp.length - 1, f + 1)), 100);
      return () => window.clearInterval(t);
    }
    if (voiced) {
      let at: { frame: number; lip: number | null } | null = { frame: -1, lip: null };
      const t = window.setInterval(() => {
        at = voiceMouth(voiced, performance.now(), n, at);
        setMouth(at ? at.frame : -1);
        if (!at) window.clearInterval(t);
      }, 40);
      return () => window.clearInterval(t);
    }
    const until = performance.now() + speakingMs(spoken.text);
    let f = 0;
    setMouth(0);
    const t = window.setInterval(() => {
      if (performance.now() > until) {
        setMouth(-1);
        window.clearInterval(t);
        return;
      }
      f = (f + 1) % n;
      setMouth(f);
    }, 100);
    return () => window.clearInterval(t);
  }, [closeUp, spoken?.i, spoken?.text, voiced, heldUp]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeUpImg = useMemo<CloseUpImage | null>(() => {
    if (!closeUp) return null;
    if (heldUp && mouth >= 0) return closeUpImage(closeUp, heldUp[Math.min(mouth, heldUp.length - 1)]);
    const frames = headFrames(closeUp);
    // (a file of faces has no one at rest: the first frame of the face that's his)
    return closeUpImage(closeUp, mouth >= 0 ? frames[mouth % frames.length] : closeUp.face || closeUp.shift ? frames[0] : null);
  }, [closeUp, mouth, heldUp]);
  const holding = heldUp && mouth >= heldUp.length - 1 ? spoken?.line.screen ?? null : null;
  // Paul's head sinks behind the menu while someone talks and rises after
  // (DS:0xE8, 10 = up; ui_head_animate_up @0x17E6 steps it every 8 ticks)
  const [head, setHead] = useState(HEAD_UP);
  const headTarget = closeUp ? 0 : HEAD_UP;
  useEffect(() => {
    if (head === headTarget) return;
    const t = window.setTimeout(() => setHead((h) => h + Math.sign(headTarget - h)), 40);
    return () => window.clearTimeout(t);
  }, [head, headTarget]);
  // the book's pictures (BOOK.HSQ), read when it's first opened
  const [bookArt, setBookArt] = useState<BookArt | null>(null);
  useEffect(() => {
    if (!bookOpen || bookArt) return;
    let live = true;
    files.sheet("BOOK.HSQ").then((b) => live && b && setBookArt(new BookArt(b.file)));
    return () => {
      live = false;
    };
  }, [bookOpen, bookArt, files]);
  /** the page it's open at, as it's drawn (loc_0B039) */
  const bookPage: PageText | "end" | null = (() => {
    if (!mem || !book || book.at === "cover") return null;
    if (book.at === "end") return "end";
    const pg = bookPages(mem)[book.at];
    if (!pg) return null;
    const codes = (str: number) => gameCodes(commandRaw(str) ?? new Uint8Array());
    return { heading: codes(0xf3 + pg.id), text: phraseText({ phrase: pg.phrase, part: pg.part } as Line), topic: pg.n > 1 ? codes(0x103 + pg.topic) : null, number: pg.n, film: pageFilm(pg) };
  })();
  /** a page's strip of film (loc_0B1EE) */
  const playScene = (n: number) => play(BOOK_FILMS[n], () => sceneFilm(showFiles.videos, BOOK_FILMS[n]), () => {});
  /** ours: the quests and the camp for the map's info layer */
  const mapInfoOpts = useMemo(() => (mem ? infoOptions(mem, events.rules, footMaps.current.done, travel?.map ?? null) : undefined), [mem, rev, events.rules, travel?.map]); // eslint-disable-line react-hooks/exhaustive-deps
  // (on the way there's no room: the last one's colours, the sky's of the hour over them)
  const lastPal = useRef<Map<number, RGB> | null>(null);
  const seen = showing?.palette ?? scene?.palette ?? null;
  if (seen) lastPal.current = seen;
  const hourNow = mem ? mem.u16(2) : 0;
  const gameOver = !!mem && gameEnd(mem) > 0;
  const keptPal = useRef<{ now: Map<number, RGB>; end?: Map<number, RGB> } | null>(null);
  const screenPal = useMemo(() => {
    // (the desert's views bring no colours for the faces: PERS.HSQ's under them)
    const base = new Map<number, RGB>([...(globeReady?.pers ?? []), ...(seen ?? lastPal.current ?? [])]);
    const over = seen || !trip || !mem ? null : hourColours(mem, showFiles.skydn);
    // (the open book brings its own; at the end there's no room any more: the last colours stay)
    // (its clock is set to a morning, DS:2 = 0x16C5 @0x0DBC: the panel in that light)
    if (gameOver) {
      if (keptPal.current?.end) return keptPal.current.end;
      const end = panelPalette(new Map([...base, ...(skyColours(END_TIME, showFiles.skydn) ?? [])]), panelArt?.por ?? null);
      keptPal.current = { now: end, end };
      return end;
    }
    const book = bookOpen ? bookArt?.palette : null;
    const now = panelPalette(over || book ? new Map([...base, ...(over ?? []), ...(book ?? [])]) : base, panelArt?.por ?? null);
    keptPal.current = { now };
    return now;
  }, [seen, panelArt, globeReady, trip, hourNow, showFiles.skydn, mem, gameOver, bookOpen, bookArt]);
  const overlay = useRef<HTMLCanvasElement>(null);
  /** the end's text (string reason + 0xBA) over the picture */
  const windowAt = spoken?.line.window ?? 0;
  const [planArt, setPlanArt] = useState<SheetArt | null>(null);
  useEffect(() => {
    if ((!windowAt && menu.kind !== "plan") || planArt) return;
    let live = true;
    sheetFile("PALPLAN.HSQ").then((f) => live && f && setPlanArt(new SheetArt(f)));
    return () => {
      live = false;
    };
  }, [windowAt, planArt, sheetFile, menu.kind]);
  /** the palace plan is up */
  const planUp = menu.kind === "plan" && !!planArt && !!mem && !bookOpen && !mapOpen;
  const endText = menu.kind === "ended" && !still ? cmd(endCommand(menu.reason), END_REASONS[menu.reason] ?? "The game is over.") : null;
  useEffect(() => {
    const c = overlay.current;
    if (!c) return;
    const rgba = new Uint8ClampedArray(320 * ROOM_ROWS * 4);
    const put = (x: number, y: number, n: number) => {
      if (x < 0 || y < 0 || x >= 320 || y >= ROOM_ROWS) return;
      rgba.set([...(screenPal.get(n) ?? [0, 0, 0]), 255], (y * 320 + x) * 4);
    };
    if (bookOpen) return c.getContext("2d")!.clearRect(0, 0, 320, ROOM_ROWS);
    if (endText && questArt) {
      const b = noteBubble(questArt.tall, bubbleCodes(endText));
      drawBubble(questArt.tile, b.rect, put);
      drawBubbleText(questArt.tall, b, put);
    } else if (closeUpImg) {
      // the bubble, the head over its left side, then the words
      const b = spoken && questArt ? speechBubble(questArt.tall, gameCodes(spoken.text), closeUp?.name) : null;
      if (b) drawBubble(questArt!.tile, b.rect, put);
      drawCloseUp(rgba, ROOM_ROWS, closeUpImg);
      if (b) drawBubbleText(questArt!.tall, b, put);
      if (holding && panelArt?.art.small) {
        // the number on the screen they hold up
        const fb = new Uint8Array(320 * ROOM_ROWS);
        drawText(fb, panelArt.art.small, gameCodes(heldText(holding.str)), holding.x, holding.y, 1, 2, SMALL_STEP);
        const own = closeUp?.file.palette;
        fb.forEach((v, i) => v && rgba.set([...(own?.get(v === 1 ? holding.ink : holding.ground) ?? [200, 200, 200]), 255], i * 4));
      }
      // loc_0A28E: the map round the place they talk about
      if (windowAt && planArt && globeReady && travel && world && world !== "missing" && mem)
        drawPlaceWindow(rgba, planArt, { mem, map: travel.map, tab: new GameTablat(world.tablat), art: globeReady, palette: globePalette({ por: panelArt?.por, pers: globeReady.pers, scene: showing?.palette, onmap: globeReady.onmap.file.palette }), place: windowAt, down: b ? Math.max(0, Math.min(ROOM_ROWS - PLACE_WINDOW.h, b.rect.y + b.rect.h - 5) - PLACE_WINDOW.y) : 0 });
    } else if (planUp) {
      drawPalacePlan(planArt!.file, mem!, put);
    } else if (voiceOver && questArt) {
      const b = noteBubble(questArt.tall, gameCodes(voiceOver));
      drawBubble(questArt.tile, b.rect, put);
      drawBubbleText(questArt.tall, b, put);
    }
    c.getContext("2d")!.putImageData(new ImageData(rgba, 320, ROOM_ROWS), 0, 0);
  }, [bookOpen, closeUpImg, spoken?.text, questArt, screenPal, mapOpen, endText, voiceOver, holding, windowAt, planArt, planUp, globeReady, showMap, screen]); // eslint-disable-line react-hooks/exhaustive-deps

  // Music (loc_0AA96: the situation picks the song) and the room's own sounds.
  const ended = mem ? gameEnd(mem) : 0;
  const music =
    mem && p
      ? musicFor(mem, { scene: !!story, gameOver: ended > 0, map: showMap || screen === "map", globe: screen === "globe", book: bookOpen, visitor: menu.kind === "news" })
      : null;

  // The idle task (loc_02B2A): on the walking menu, once nothing has happened for a
  // moment, the first news item is told; in chapter 0x14, alone out in the desert,
  // the Emperor's shipments start instead (loc_02BA1 → loc_01071).
  const idle = !!mem && !!texts?.cf && !ended && menu.kind === "walk" && !busy && !mapOpen && !bookOpen && screen === "room" && !inBattle(mem);
  /** the battle round you, in place of the view from outside (loc_06144) */
  const battle = !!mem && !!p?.inside && p.room === 1 && inBattle(mem) && !trip && !story && !!showFiles.attack;
  const riding = !!trip && !!travel && !!texts?.cf;
  /** the way's first picture is up */
  const [rideDrawn, setRideDrawn] = useState(false);
  useEffect(() => {
    if (!riding) setRideDrawn(false);
  }, [riding]);
  /** the small map on the way (loc_049A0) */
  const smallMap = useMemo(
    () => (globeReady && world && world !== "missing" ? { tab: new GameTablat(world.tablat), art: globeReady, palette: globePalette({ por: panelArt?.por, pers: globeReady.pers, onmap: globeReady.onmap.file.palette }) } : null),
    [globeReady, world, panelArt],
  );
  useEffect(() => {
    if (!idle || !mem || !texts?.cf) return;
    const cf = texts.cf;
    if (mem.u8(0x2a) === 0x14) {
      if (!shipmentsCanStart(mem)) return;
      const id = window.setTimeout(() => {
        if (!shipmentsCanStart(mem)) return;
        const ctx = makeCtx(cf, mem, phraseText);
        startShipments(ctx);
        setLog((g) => [...g, { who: "Paul", text: "", you: true, note: "alone in the desert, time goes by…", effects: ctx.effects }]);
        audio.sound(SFX.page);
        bump();
      }, START_IDLE_MS);
      return () => window.clearTimeout(id);
    }
    if (!newsDue(mem)) return;
    const afar = !newsInPerson(mem);
    // (from afar the picture blurs twice first: the vision coming)
    const pulses = afar && fxOn ? NEWS_PULSES.map(([fx, ms]) => window.setTimeout(() => setPulse((p) => ({ n: p.n + 1, fx })), ms)) : [];
    const id = window.setTimeout(() => {
      if (!newsDue(mem)) return;
      const told = tellNews(makeCtx(cf, mem, phraseText));
      if (told?.line) {
        setLog([said(told.line)]);
        setScript(told.voice);
        if (told.inPerson) {
          // loc_03542: they tell you, then the talk goes on with them
          setTalk(null);
          setMenu({ kind: "talk", id: told.voice });
        } else {
          // loc_02BD2: their face in a vision, for as long as they need
          setMenu({ kind: "news", id: told.voice, afar: true });
          later(Math.max(VISION_MS, speakingMs(told.line.text ?? phraseText(told.line)) + 1000), () => setMenu((m) => (m.kind === "news" ? { kind: "walk" } : m)));
        }
      }
      bump();
    }, afar ? NEWS_AFAR_MS : NEWS_IDLE_MS);
    return () => [id, ...pulses].forEach((t) => window.clearTimeout(t));
    // phraseText and said read the current texts; rev re-checks after each change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idle, mem, texts, rev, fxOn]);
  // The end (DS:0x46D9): its text (string reason + 0xBA), then RESTART GAME / EXIT GAME.
  useEffect(() => {
    if (!ended || menu.kind === "ended" || endShown.current === mem) return;
    if (film || waiting) return;
    const m = mem!;
    endShown.current = m;
    setTalk(null);
    setMeeting(null);
    setShowMap(false);
    setScreen("room");
    setBookOpen(false);
    setStory(null);
    setStill(null);
    const text = cmd(endCommand(ended), END_REASONS[ended] ?? "The game is over.");
    play("dead", () => videoFilm(showFiles.videos, END_VIDEO, null), () => {
      const up = (x: Still | null) => {
        if (memNow.current !== m) return;
        setStill(x);
        setMenu({ kind: "ended", reason: ended });
        setLog((g) => [...g, { who: "The end", text, note: "game over (DS:0x46D9)" }]);
      };
      if (!panelArt) return up(null);
      endStill(shotArt(m), showFiles.videos, ended, panelArt.tall, bubbleCodes(text), keptPal.current?.now ?? null).then(up, () => up(null));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended, menu.kind, film, waiting]);
  useEffect(() => {
    // the cast has the stillsuits' song (loc_0167C)
    // …and so has the collapse (loc_00E77)
    if (film?.name === "cast" || cut) audio.situation(3, true);
    else if (music) audio.situation(music.song, music.soft);
  }, [audio, music?.situation, music?.song, music?.soft, film?.name, !!cut]); // eslint-disable-line react-hooks/exhaustive-deps
  const drips = !!mem && !!p?.inside && dripsHere(mem) && !mapOpen;
  useEffect(() => {
    if (!drips || !active) return;
    const t = window.setInterval(() => audio.sound(SFX.drip), DRIP_MS);
    return () => window.clearInterval(t);
  }, [drips, active, audio]);
  const audioNow = audio.status();

  // The menu's lines and what they do.
  const strText = (e: MenuEntry) => cmd(e.str - 1, STR_FALLBACK[e.str] ?? `string ${hex(e.str)}`);
  const strItem = (e: MenuEntry, run: () => void): MenuItem => {
    const ent = texts?.command?.entries[e.str - 1];
    const text = strText(e);
    return { text, codes: ent ? gameCodes(ent.raw) : gameCodes(text), disabled: e.disabled, run };
  };
  const note = (text: string) => setLog((g) => [...g, { who: "Paul", text: "", you: true, note: text }]);
  const openPerson = (id: number, slot?: number) => {
    // loc_0937E / loc_09373: a Fremen chief or Fremen talks with his troop's variables
    if (mem) chooseTroopPerson(mem, id, slot ?? 0, texts?.cf ? makeCtx(texts.cf, mem, phraseText) : undefined);
    setMenu({ kind: "talk", id });
    setBookOpen(false);
    setScript(id);
  };
  const talkTo = (id: number) => {
    if (talk && talk.id === id && !talk.done) say(talk);
    else startTalk(id);
  };
  const again = (id: number) => {
    const last = [...log].reverse().find((x) => x.line && x.line.id === id && x.text);
    if (last) setLog((g) => [...g, { ...last, note: "again" }]);
    else note("nothing said yet");
  };
  const stopTalking = () => {
    setTalk(null);
    // someone spoke as you walked into a room of the old station: now what's there
    if (mem && stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld())?.first) return lookRound();
    setMenu({ kind: "walk" });
    setMenuPageNo(0);
  };
  // --- The communication room's messages (loc_0283A / loc_0290B), the news, the end.
  /** a message picked in the list: its sender says it (entry sender · 8 + 4) */
  const openMessage = (m: Message) => {
    if (!mem || !texts?.cf) return;
    const at = mem;
    const cf = texts.cf;
    setWaiting("leaving");
    setTalk(null);
    setLog([]);
    // @0x2967: the narrator says whose it is, then it comes on (@0x28AA waits for him)
    narrate(messageNarrator(m.sender)).then((ms) =>
      later(ms, () => {
        if (memNow.current !== at) return;
        setWaiting("");
        showMessage(cf, m);
      }),
    );
  };
  const showMessage = (cf: ConditFile, m: Message) => {
    if (!mem) return;
    const r = readMessage(makeCtx(cf, mem, phraseText), m);
    audio.sound(SFX.commOn);
    setLog(r.line ? [said(r.line)] : [{ who: nameOf(m.sender), text: "", note: "(the message's line isn't in the DIALOGUE table)" }]);
    setMenu({ kind: "message", id: m.sender, read: r });
    bump();
  };
  /** " Viewed" (loc_02999): back to the room; line 12 ends the game */
  const viewed = (r: ReadMessage) => {
    if (!mem || !texts?.cf) return;
    closeMessage(makeCtx(texts.cf, mem, phraseText), r);
    audio.sound(SFX.commOff);
    setMenu({ kind: "walk" });
    setMenuPageNo(0);
    bump();
  };
  /** " WHAT ? " (0x9ED5): the line again */
  const sayAgain = (r: ReadMessage) => (r.line ? setLog((g) => [...g, { ...said(r.line!), note: "again" }]) : note("nothing said"));
  /** Another game starts: after the end, the sand gives Paul back first (@0x0E51). */
  const startAnew = (name: string, bytes: Uint8Array) => {
    if (!ended) return open(name, bytes);
    play("again", () => videoFilm(showFiles.videos, RESTART_VIDEO, null), () => open(name, bytes));
  };
  /** RESTART GAME: the save as it was opened */
  const restart = () => {
    if (save) startAnew(save.name, save.bytes);
  };
  /** SAVE GAME into log 1 or 2 (loc_0B35A): it says how it went for a moment */
  const saveLog = (slot: LogSlot, back: MenuMode) => {
    const ok = keepLog(slot);
    setMenu({ kind: "saveLog", back, kept: { slot, ok } });
    later(ticksIn(SAVED_TICKS), () => setMenu((m) => (m.kind === "saveLog" && m.kept?.slot === slot ? back : m)));
  };
  /** LOAD GAME (loc_0B3B0) */
  const loadLog = (slot: PlaySlot) => {
    const l = logs.get(slot);
    if (l) startAnew(l.name, l.bytes);
  };
  /** EXIT GAME: the save is closed */
  const exitGame = () => {
    clearTimers();
    stopShow();
    if (mem) clearEnd(mem);
    setSave(null);
    setTalk(null);
    setLog([]);
    setMenu({ kind: "walk" });
    setScreen("room");
    setError("");
  };
  const setMusicMode = (m: MusicMode) => {
    audio.unlock();
    setAudioPrefs((a) => ({ ...a, mode: m }));
  };
  const runEntry = (e: MenuEntry) => {
    switch (e.cmd) {
      case "map":
        // SEE DUNE MAP: the game's map screen (the flat map when its files aren't there)
        if (globeReady && travel && world && world !== "missing") {
          setShowMap(false);
          setBookOpen(false);
          setScreen("map");
        } else setShowMap((m) => !m);
        return;
      case "orni":
        setGoBy("orni");
        setShowMap(true);
        narrate(NARRATOR.destination);
        return;
      case "worm": {
        const w = mem ? canCallWorm(mem) : null;
        if (!w?.ok) return note(w?.why ?? "not now");
        setGoBy("worm");
        setShowMap(true);
        narrate(NARRATOR.destination);
        return;
      }
      case "attack":
        attack();
        return;
      case "fight":
        fightOn();
        return;
      case "mirror":
        lookAtMirror();
        return;
      case "quit":
        setMenu({ kind: "exit", back: menu });
        return;
      case "waitEvening":
      case "waitMorning":
        wait();
        return;
      case "mixer":
        setMenu({ kind: "mixer" });
        return;
      case "others":
        setMenuPageNo((n) => n + 1);
        return;
      case "person":
        if (e.who !== undefined) openPerson(e.who, e.slot);
        return;
      case "orders":
        // 0x5A03, GIVE ORDERS TO TROOP: the talk ends, the map opens on you with the chief's troop picked
        if (!mem || !ordersFromRoom(mem)) return;
        if (!(globeReady && travel && world && world !== "missing")) {
          clearOrdersFromRoom(mem);
          note(`${strText(e).toLowerCase()}: the map screen's files aren't here`);
          return;
        }
        stopTalking();
        setShowMap(false);
        setBookOpen(false);
        setScreen("map");
        return;
      case "talk":
        if (talkId !== null) talkTo(talkId);
        return;
      case "work": // WORK FOR ME / RALLY ME (0x95C1): the chief's answer, and his troop
      case "follow":
      case "stay":
        if (talkId !== null) ask(talkId, e.cmd !== "stay");
        return;
      case "what":
        if (talkId !== null) again(talkId);
        return;
      case "stopTalking":
        stopTalking();
        return;
      case "musicOff":
        setMusicMode("off");
        return;
      case "musicGame":
        setMusicMode("game");
        return;
      case "musicCd":
        setMusicMode("cd");
        return;
      case "done":
        setMenu({ kind: "walk" });
        return;
      case "messages":
      case "oldMessages":
        setTalk(null);
        setLog([]);
        setMenu({ kind: "messages", seen: e.cmd === "oldMessages" });
        narrate(e.cmd === "oldMessages" ? NARRATOR.oldMessages : NARRATOR.newMessages);
        return;
      case "skip":
        skipAhead();
        return;
      case "back": {
        // @0x50A5: to the place you left
        const l = mem ? locations(mem).find((x) => x.ds === mem.u16(0x1150)) : null;
        if (l) changeCourse(l);
        return;
      }
      case "nearest": {
        // @0x50C4: to the closest place on your map (loc_05344)
        if (!mem) return;
        const at = mapPosition(mem);
        const l = locations(mem).find((x) => x.ds === nearestKnown(mem, at.lon, at.lat));
        if (l) changeCourse(l);
        return;
      }
      case "destination":
        setGoBy(trip?.how === "worm" ? "worm" : "orni");
        setShowMap(true);
        return;
      default:
        note(`${strText(e).toLowerCase()}: not here`);
    }
  };
  /** What the map screen and the globe leave to us. */
  const onGlobeCommand = (e: MenuEntry) => {
    if (e.cmd === "orni") {
      setScreen("room");
      setGoBy("orni");
      setShowMap(true);
      narrate(NARRATOR.destination);
    } else if ((e.cmd === "flyThere" || e.cmd === "wormThere") && e.place && mem) {
      // loc_0186B out of the map, then off from the first room (loc_04703)
      const to = locations(mem).find((l) => l.ds === e.place);
      const by = e.cmd === "wormThere" ? "worm" : "orni";
      const ok = by === "worm" ? canCallWorm(mem) : canTakeOrnithopter(mem);
      setScreen("room");
      if (!ok.ok) note(ok.why ?? "not now");
      else if (to) leaveFor(to, by);
    } else if (e.cmd === "save") setMenu({ kind: "saveLog", back: menu });
    else if (e.cmd === "load") setMenu({ kind: "loadLog", back: menu });
    else if (e.cmd === "quit") setMenu({ kind: "exit", back: menu });
    else runEntry(e);
  };
  /** a game string with its numbers filled in (what's on a screen someone holds up) */
  const heldText = (str: number) => {
    const raw = commandRaw(str);
    return raw ? formatString(raw, mem, { command: texts?.command, phrase: texts?.phrase[1] ?? null }) : "";
  };
  const meetingItems = (m: Encounter): MenuItem[] => {
    const walk = textItem("WALK ON", () => meetingChoice("walk"));
    if (isFind(m) && mem) return [...findChoices(mem, m, events.rules).map((c) => textItem(c.action, () => meetingChoice(c.id), !!c.blocked, itemWords({ ...c, text: c.action }))), walk];
    // the lost Fremen: water, or the sietch's ornithopters for the rest of the band too (no walking past them)
    if (m.kind === "strayFremen" && m.stage === "met") {
      const o = strayOrniChoice(mem!, m);
      return [textItem("GIVE THEM WATER", () => meetingChoice("water")), textItem(o.action, () => meetingChoice("ornis"), !!o.blocked, itemWords({ ...o, text: o.action }))];
    }
    return [strItem({ str: 0xef, cmd: "talk" }, () => meetingChoice("accept")), strItem({ str: 0xf0, cmd: "talk" }, () => meetingChoice("refuse"))];
  };
  /** A meeting with more choices than the menu's five lines: four and the game's own "Others...". */
  const pageItems = (items: MenuItem[]): MenuItem[] => {
    if (items.length <= MENU_LINES) return items;
    const per = MENU_LINES - 1;
    const p = menuPageNo % Math.ceil(items.length / per);
    return [...items.slice(p * per, p * per + per), strItem({ str: STR_OTHERS, cmd: "others" }, () => setMenuPageNo((n) => n + 1))];
  };
  /** the old station's room you're in (null: elsewhere, or at its door) */
  const station = mem ? stationVisit(mem, events.rules.station, events.rules.charisma, stationWorld()) : null;
  /** a log's line, with its day and time (loc_0B2CD); dim when there's none to load */
  const logItem = (slot: LogSlot, run: () => void, load: boolean): MenuItem => {
    const l = logRev >= 0 ? logs.get(slot) : null;
    const it = strItem({ str: LOG_STRINGS[slot], cmd: load ? "load" : "save", disabled: load && !l }, run);
    const raw = commandRaw(LOG_STRINGS[slot]);
    const times = commandRaw(STR_TIMES);
    if (slot > 1 || !l || !raw || !times) return it;
    const codes = logLine(gameCodes(raw), times, l.time);
    return { ...it, codes, text: String.fromCharCode(...codes) };
  };
  const closeBook = () => {
    setBookOpen(false);
    audio.sound(SFX.page, true);
  };
  const menuItems: MenuItem[] = !mem
    ? []
    : menu.kind === "loadLog"
      ? [...LOG_STRINGS.map((_, i) => logItem(i as LogSlot, () => loadLog(i as LogSlot), true)), strItem({ str: 0xa3, cmd: "done" }, () => setMenu(menu.back))]
    : menu.kind === "saveLog"
      ? menu.kept
        ? [0, 1].map((i) => (i === menu.kept!.slot ? strItem({ str: menu.kept!.ok ? STR_SAVED : STR_SAVE_ERROR, cmd: "done" }, () => {}) : logItem(i as LogSlot, () => {}, false)))
        : [...[0, 1].map((i) => logItem(i as LogSlot, () => saveLog(i as LogSlot, menu.back), false)), strItem({ str: 0xa3, cmd: "done" }, () => setMenu(menu.back))]
    : menu.kind === "exit"
      ? [strItem({ str: EXIT_MENU[0], cmd: "quit" }, exitGame), strItem({ str: EXIT_MENU[1], cmd: "done" }, () => setMenu(menu.back))]
    : bookOpen
      ? [
          ...BOOK_TOPICS.map((t, i) => ({ ...strItem({ str: t.str, cmd: "talk", disabled: !topicsOpen(mem)[i] }, () => pickTopic(t.topic)), lit: book.at !== "cover" && book.topic === t.topic })),
          strItem({ str: STR_CLOSE_BOOK, cmd: "done" }, closeBook),
        ]
    : menu.kind === "ended"
      ? END_MENU.map((str) => strItem({ str, cmd: "talk" }, () => (str === 0xba ? restart() : setMenu({ kind: str === 0xb4 ? "loadLog" : "exit", back: menu }))))
    : menu.kind === "messages"
      ? [
          ...messageList(mem, menu.seen).map((m) => strItem({ str: m.str, cmd: "talk" }, () => openMessage(m))),
          strItem({ str: 0xa3, cmd: "done" }, () => (setMenu({ kind: "walk" }), narrate(NARRATOR.messagesDone))),
        ]
    : menu.kind === "message"
      ? [strItem({ str: 0xd9, cmd: "talk" }, () => viewed(menu.read)), strItem({ str: 0x95, cmd: "what" }, () => sayAgain(menu.read))]
    : menu.kind === "news" || waiting || film
      ? []
    : menu.kind === "scene" && story
      ? [
          strItem({ str: 0xa2, cmd: "talk" }, () => nextShot(story.run)),
          ...(spoken || voiceOver ? [strItem({ str: 0x95, cmd: "what" }, () => (spoken ? setLog((g) => [...g, { ...log[spoken.i], note: "again" }]) : note("nothing said")))] : []),
        ]
    : menu.kind === "spotted"
      ? [strItem({ str: 0xad, cmd: "talk" }, () => setMenu({ kind: "walk" })), strItem({ str: 0x95, cmd: "what" }, () => again(menu.id))]
    : menu.kind === "warning"
      ? [strItem({ str: 0x58, cmd: "destination" }, () => runEntry({ str: 0x58, cmd: "destination" })), strItem({ str: 0xae, cmd: "done" }, () => setMenu({ kind: "walk" })), ...(menu.id !== null ? [strItem({ str: 0x95, cmd: "what" as const }, () => again(menu.id!))] : [])]
    : menu.kind === "plan"
      ? [strItem({ str: 0xa1, cmd: "done" }, () => setMenu({ kind: "walk" }))]
    : menu.kind === "mirror"
      ? [
          strItem({ str: 0xba, cmd: "talk" }, restart),
          strItem({ str: 0xb4, cmd: "load" }, () => setMenu({ kind: "loadLog", back: menu })),
          strItem({ str: 0xb3, cmd: "save" }, () => setMenu({ kind: "saveLog", back: menu })),
          strItem({ str: 0xbb, cmd: "quit" }, () => setMenu({ kind: "exit", back: menu })),
          strItem({ str: 0x9d, cmd: "done" }, leaveMirror),
        ]
    : meeting && meeting.stage !== "done"
      ? pageItems(meetingItems(meeting))
      : talk?.asking
        ? ([1, 2, 3] as const).map((n) => strItem({ str: 0xee + n, cmd: "talk" }, () => answer(talk, n)))
        : menu.kind === "talk"
          ? talkMenu(mem, menu.id).map((e) => strItem(e, () => runEntry(e)))
          : menu.kind === "station" && station
            ? pageItems([...station.choices.map((c) => textItem(choiceLine(c), () => stationChoice(c), !!c.blocked, itemWords({ ...c, text: c.action }))), textItem("LEAVE IT", () => setMenu({ kind: "walk" }))])
          : menu.kind === "mixer"
            ? MIXER_MENU.map((e) => strItem(e, () => runEntry(e)))
            : station
              ? pageItems([textItem("LOOK ROUND", lookRound), ...station.choices.filter((c) => isGateChoice(c.id) && c.id !== "callTroop").map((c) => textItem(choiceLine(c), () => stationChoice(c), !!c.blocked, itemWords({ ...c, text: c.action }))), ...walkMenu(mem, { freeOrnithopters: can?.ok ? 1 : 0 }).map((e) => strItem(e, () => runEntry(e)))])
              : menuPage(walkMenu(mem, { freeOrnithopters: can?.ok ? 1 : 0 }), menuPageNo).lines.map((e) => strItem(e, () => runEntry(e)));
  const panelView =
    mem && p
      ? {
          compass: compassOf(mem),
          ...sunMoon(mem),
          day: dayLabel(mem),
          faces: followerFaces(mem),
          head,
          frieze: (bookOpen ? "open" : showMap ? "map" : "closed") as Frieze,
          controls: bookOpen ? BOOK_CONTROLS : undefined,
        }
      : null;
  const onPanelHit = (h: PanelHit) => {
    if (!mem) return;
    if (taken && h.kind !== "face") return;
    if (h.kind === "control") return h.id === "bookBack" ? turnBook(-1) : h.id === "bookOn" ? turnBook(1) : closeBook();
    if (h.kind === "arrow") {
      if (!mapOpen) go(DIRS[h.dir]);
    } else if (h.kind === "face") {
      const id = followerFaces(mem)[h.n];
      if (id !== null) openPerson(id);
    } else if (h.kind === "book") {
      setBookOpen(!bookOpen);
      audio.sound(SFX.page);
    } else if (h.kind === "globe") {
      if (globeReady && travel) {
        setShowMap(false);
        setBookOpen(false);
        setScreen("globe");
      }
    } else if (h.kind === "centre" && canSeePlan(mem) && !busy) {
      if (menu.kind === "plan") return setMenu({ kind: "walk" });
      setTalk(null);
      setBookOpen(false);
      setMenu({ kind: "plan" });
    }
  };
  // What's on the screen, and whether it's drawn yet: the screen effects go from one to the next (ui/ScreenFx.tsx).
  const seeing = menu.kind === "news" && !!menu.afar;
  const look: Look = globeShown
    ? screen
    : mapOpen
      ? "flat"
      : film
        ? (BOOK_FILMS as readonly string[]).includes(film.name)
          ? "bookfilm"
          : "film"
        : cut
          ? `cut:${cutAt}`
          : book
            ? `book:${typeof book.at === "number" ? book.at + 1 : book.at}`
            : still?.name === "mirror"
              ? "mirror"
              : ended
                ? "end"
                : trip
                  ? "ride"
                  : story
                    ? "story"
                    : seeing
                      ? "vision"
                      : menu.kind === "message"
                        ? `message:${menu.id}`
                        : sun
                          ? "sun"
                          : battle
                            ? "battle"
                            : showing
                              ? `room:${showing.skyLit ? 1 : 0}`
                              : "loading";
  const hdDrawn = !hdOn || !hd || !showing || !hd.has(showing, hdFolder) || hdFrame?.scene === showing;
  const lookReady = /^(map|globe|cut|mirror|bookfilm)/.test(look) ? true : look === "ride" ? rideDrawn : book ? !!bookArt : seeing || menu.kind === "message" ? !!closeUp : !!showing && hdDrawn;
  const bookFold = useMemo(() => bookArt && PAPER.map((c) => [bookArt.palette.get(c) ?? [0, 0, 0], bookArt.palette.get(c + PAPER_BACK) ?? [0, 0, 0]] as const), [bookArt]);
  /** what's under the pointer, in a strip of the bubble at the top left of the picture */
  const pointed = (text: string, testid?: string) => {
    const at = { position: "absolute", left: 8, top: 8, pointerEvents: "none" } as const;
    return questArt ? (
      <BubbleLabel art={questArt} palette={screenPal} text={text} scale={2} style={at} testid={testid} />
    ) : (
      <div className="small" data-testid={testid} style={{ ...at, background: "#000a", padding: "2px 6px", borderRadius: 4 }}>
        {text}
      </div>
    );
  };
  /** the saves kept in this browser, for the page */
  const kept = useMemo(() => PLAY_SLOTS.flatMap((slot) => (slot === "now" && save ? [] : [{ slot, log: logs.get(slot) }])).filter((k): k is { slot: PlaySlot; log: PlayLog } => !!k.log), [logs, logRev, !!save]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeOf = (t: number) => {
    const times = commandRaw(STR_TIMES);
    return times ? String.fromCharCode(...logTime(times, t)).trim() : `hour ${t & 15}`;
  };
  const roomUnder = {
    move: overXY,
    leave: () => (setHover(null), setSpotOver(null)),
    click: clickXY,
  };

  return (
    <div className="col walk-talk" onPointerDown={() => audio.unlock()}>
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
        {kept.length > 0 && (
          <div className="row small" style={{ gap: 6, flexWrap: "wrap", marginTop: 6 }} data-testid="play-logs">
            {kept.map(({ slot, log: l }) => (
              <span key={slot} className="row" style={{ gap: 2 }}>
                <button
                  className={"btn small" + (slot === "now" && !save ? " primary" : "")}
                  data-testid={`play-log-${slot}`}
                  title={`${SLOT_NAMES[slot].what} · kept in this browser ${new Date(l.kept).toLocaleString()}`}
                  onClick={() => (!save || slot === "now" || confirm(`Load “${SLOT_NAMES[slot].name}”? What you did since is only in “Where you stopped”.`)) && loadLog(slot)}
                >
                  {slot === "now" ? "▶" : "📜"} {SLOT_NAMES[slot].name}: day {logDay(l.time)}, {timeOf(l.time)}
                  {l.where ? `, ${l.where}` : ""}
                </button>
                <button className="btn small" title={`Download it as ${slot === "now" ? l.name : LOG_FILES[slot]} (the original game loads it)`} onClick={() => downloadBytes(slot === "now" ? l.name : LOG_FILES[slot], l.bytes)}>
                  ⤓
                </button>
              </span>
            ))}
          </div>
        )}
        <div className="small muted" style={{ marginTop: 6 }}>
          {!save
            ? "Open a save made inside the palace, a sietch or a fortress. Your game files come from the Game tab (or the repo's gamedata/ under npm run dev)."
            : "The arrow keys or the compass walk; the menu under the picture does what the game's does (a name, then TALK TO ME); Space or Enter: the next line, Esc: stop talking. Everything happens to the save: download it or play it in the original game. LOOK AT MIRROR in Paul's room saves and loads, and the game saves by itself as you walk into places."}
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
                  <span className="muted">{atStation && ROOM_NAMES[p.room] ? ROOM_NAMES[p.room] : `room ${p.room}`}</span>
                </>
              ) : (
                <b>{trip && mem.u8(0x11cb) ? "On the way over the desert" : flyingTo ? `On the way to ${flyingTo.name}` : "In the desert"}</b>
              )}
              {time && <span className="muted">day {time.day}, hour {time.hour}</span>}
              <span className="muted" title={`GameStage ${hex(stage)}`}>{stageName}</span>
              <span className="grow" />
              {trip && (
                <label className="row small" style={{ gap: 4 }} title={`How fast the way goes: ${pace}× the original, where a step takes 3.8 seconds (SKIP TO DESTINATION in the menu: at once)`}>
                  ⏩ {pace}×
                  <input type="range" min={1} max={40} value={pace} style={{ width: 80 }} data-testid="play-pace" onChange={(e) => setPace(+e.target.value)} />
                </label>
              )}
              {p.inside && travel && !taken && (
                <button
                  className={"btn small" + (showMap ? " primary" : "")}
                  data-testid="play-flat-map"
                  onClick={(e) => (e.currentTarget.blur(), setScreen("room"), setGoBy("orni"), setShowMap((m) => !m))}
                  title="Our flat map of Dune: take-off and flying, and the profile's new places (📍). SEE DUNE MAP in the menu opens the game's own map screen."
                >
                  🗺 {showMap ? "close the flat map" : "flat map"}
                </button>
              )}
              <button
                className={"btn small" + (statusOn ? " primary" : "")}
                data-testid="play-status"
                onClick={(e) => (e.currentTarget.blur(), setStatusOn(!statusOn))}
                title="Spice, charisma, Paul's powers, troops (not in the original)"
              >
                📊 status
              </button>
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
              <button
                className={"btn small" + (fxOn ? " primary" : "")}
                data-testid="play-fx-switch"
                onClick={(e) => (e.currentTarget.blur(), setFxOn(!fxOn))}
                title={fxOn ? "The game's screen effects are on (dissolves, pages turning, visions). Click to switch them off." : "The game's screen effects are off: pictures change at once"}
              >
                ✨ effects {fxOn ? "on" : "off"}
              </button>
              <label className="row small" style={{ gap: 4 }} title="Music volume (the Mixer Panel in the menu switches it off, game-relative or CD-style)">
                ♪
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioPrefs.music}
                  style={{ width: 70 }}
                  data-testid="play-music-volume"
                  onChange={(e) => setAudioPrefs((a) => ({ ...a, music: +e.target.value }))}
                />
              </label>
              <label className="row small" style={{ gap: 4 }} title="Sound effects volume">
                🔊
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={audioPrefs.sfx}
                  style={{ width: 70 }}
                  data-testid="play-sfx-volume"
                  onChange={(e) => setAudioPrefs((a) => ({ ...a, sfx: +e.target.value }))}
                />
              </label>
            </div>
            <div ref={stageBox} style={{ position: "relative", width: 960, maxWidth: "100%" }}>
            {globeShown ? (
              <PlayGlobe
                menu={menu.kind === "loadLog" || menu.kind === "saveLog" || menu.kind === "exit" ? menuItems : null}
                screen={screen as "map" | "globe"}
                setScreen={setScreen}
                mem={mem}
                rev={rev}
                map={travel!.map}
                tablat={(world as { tablat: Uint8Array }).tablat}
                assets={globeReady!}
                panelArt={panelArt!.art}
                scenePal={showing?.palette ?? scene?.palette ?? null}
                porPal={panelArt!.por}
                strItem={strItem}
                raw={commandRaw}
                audio={audio}
                closeUps={closeUps}
                phraseOf={linePhrase}
                lang={lang}
                onCommand={onGlobeCommand}
                onChange={bump}
                talk={(numbers) => (texts?.cf ? makeCtx(texts.cf, mem, (l) => phraseText(l, numbers)) : null)}
                leaderFaces={leaderFaces}
                infoBox={screen === "map"}
                info={mapInfoOpts}
                active={active}
                disabled={sun > 0 || !!cut}
              />
            ) : mapOpen ? (
              <div style={{ width: 960, maxWidth: "100%" }}>
                {travel && texts?.cf ? (
                  <TravelMap
                    mem={mem}
                    map={travel.map}
                    rev={rev}
                    cmd={cmd}
                    problems={travel.problems}
                    by={goBy}
                    trip={trip}
                    onGo={(to) => (trip ? changeCourse(to) : leaveFor(to, goBy, true))}
                    onClose={p.inside || foot || trip ? () => setShowMap(false) : undefined}
                    places={packPlaces}
                    savePlaces={savePlaces}
                    files={files}
                  />
                ) : (
                  <div className="small muted">{world === "missing" ? "MAP.HSQ or TABLAT.BIN isn't in your game files." : !texts?.cf ? "CONDIT.HSQ isn't in your game files." : "Loading the map…"}</div>
                )}
              </div>
            ) : (
            <div ref={setPictureEl} style={{ position: "relative", width: 960, maxWidth: "100%" }}>
              <canvas
                ref={canvas}
                width={320}
                height={ROOM_ROWS}
                data-testid="walk-canvas"
                style={{ width: "100%", imageRendering: "pixelated", display: hdShown ? "none" : "block", cursor: hover || overSpot ? "pointer" : "default", background: "#000" }}
                onMouseMove={(e) => overXY(...xyOf(e))}
                onMouseLeave={() => (setHover(null), setSpotOver(null))}
                onClick={(e) => clickXY(...xyOf(e))}
              />
              <canvas
                ref={hdCanvas}
                data-testid="walk-hd"
                data-path={eventFrame?.path ?? trailFrame?.path ?? hdFrame?.frame.path ?? ""}
                data-clue={clue ? `${clue.clue.phase}/${clue.clue.kind}` : ""}
                style={{ width: "100%", aspectRatio: "320 / 152", display: hdShown ? "block" : "none", cursor: hover || overSpot ? "pointer" : "default", background: "#000" }}
                onMouseMove={(e) => overXY(...xyOf(e))}
                onMouseLeave={() => (setHover(null), setSpotOver(null))}
                onClick={(e) => clickXY(...xyOf(e))}
              />
              {hover && pointed(`talk to ${hover}`)}
              {overSpot && (
                <>
                  {overSpot.areas.map(([x0, x1, y0, y1], i) => (
                    <div
                      key={i}
                      data-testid="station-spot"
                      style={{
                        position: "absolute",
                        left: `${(x0 / 320) * 100}%`,
                        width: `${((x1 - x0 + 1) / 320) * 100}%`,
                        top: `${(y0 / ROOM_ROWS) * 100}%`,
                        height: `${((y1 - y0 + 1) / ROOM_ROWS) * 100}%`,
                        border: "1px solid #ffd27a99",
                        borderRadius: 6,
                        boxSizing: "border-box",
                        pointerEvents: "none",
                      }}
                    />
                  ))}
                  {pointed(overSpot.name, "station-spot-name")}
                </>
              )}
              {battle && !mapOpen && <BattleLayer sheet={showFiles.attack!} kind={p.kind} hard={waiting === "attack"} />}
              {riding && (
                <RideLayer
                  mem={mem}
                  map={travel!.map}
                  flight={trip!}
                  ctx={() => makeCtx(texts!.cf!, mem, phraseText)}
                  files={showFiles}
                  small={ended ? null : smallMap}
                  tall={panelArt?.tall ?? null}
                  pace={pace}
                  paused={menu.kind !== "walk" || !!film || !!waiting || ended > 0 || !active}
                  view={menu.kind === "warning" && menu.id === null ? "warning" : talker !== null ? "cabin" : "out"}
                  warning={gameCodes(commandRaw(0xbf) ?? new Uint8Array())}
                  onDrawn={() => setRideDrawn(true)}
                  onStep={bump}
                  onArrive={() => arrive(trip!)}
                  onZone={zoned}
                  onSpotted={spottedOne}
                />
              )}
              {still && <StillLayer still={still} />}
              {seeing && showFiles.vision && <VisionLayer file={showFiles.vision} />}
              {story && !film && (
                <div style={{ position: "absolute", inset: 0, cursor: "pointer" }} data-testid="play-scene" data-scene={story.run.name} data-at={story.run.progress.at} title="Click to go on" onClick={() => !waiting && nextShot(story.run)} />
              )}
              <canvas
                ref={overlay}
                width={320}
                height={ROOM_ROWS}
                data-testid="walk-overlay"
                data-closeup={closeUp ? closeUp.name : ""}
                data-book={bookOpen ? "open" : ""}
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", pointerEvents: "none", display: (closeUpImg || endText || voiceOver || planUp) && !bookOpen && !cut ? "block" : "none" }}
              />
              {questArt && !bookOpen && !closeUpImg && !endText && !voiceOver && !planUp && !cut && (
                <BubbleLayer key={told.key} art={questArt} palette={screenPal} lines={told.lines} most={linesOver(meeting?.figures)} info={choiceWords} rows={ROOM_ROWS} active={active} onShown={setSpeaking} />
              )}
              {mem && atStation && place(mem).inside && !taken && !battle && !speaking && !bookOpen && !closeUpImg && !cut && !endText && (
                <>
                  {!stationBoardOpen && <StationPlan mem={mem} rev={rev} open={plan} onOpen={(v) => (setPlan(v), keepPlanOpen(v))} under={underPlan} />}
                  <StationBoard mem={mem} rev={rev} rules={events.rules.station} font={questArt?.small ?? null} palette={screenPal} view={pictureBox} open={stationBoardOpen} onOpen={setStationBoardOpen} />
                </>
              )}
              {bookOpen && bookArt && panelArt && <BookLayer art={bookArt} tall={panelArt.tall} small={panelArt.art.small} page={bookPage} videos={showFiles.videos} onTurn={turnBook} onFilm={playScene} />}
              {film && <FilmLayer key={film.name} film={film.film} name={film.name} onDone={filmOver} audio={audio} />}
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
            {globeShown ? null : panelArt && panelView ? (
              <div style={{ width: 960, maxWidth: "100%" }}>
                <PlayPanel
                  art={panelArt.art}
                  palette={screenPal}
                  view={panelView}
                  items={menuItems}
                  onHit={onPanelHit}
                  onWords={setChoiceWords}
                  room={mapOpen || taken || battle || still ? undefined : roomUnder}
                  disabled={sun > 0 || !!cut || !!film || !!waiting}
                  top={mapOpen ? PANEL_TOP : PANEL_HEAD_TOP}
                />
              </div>
            ) : (
              // without ICONES.HSQ / DNCHAR.BIN: the same menu as buttons
              <div className="row small" style={{ gap: 6, flexWrap: "wrap", width: 960, maxWidth: "100%" }} data-testid="play-menu-plain">
                {menuItems.map((it, i) => (
                  <button key={i} className="btn" disabled={it.disabled || sun > 0 || !!cut} onClick={it.run}>
                    {it.text}
                  </button>
                ))}
                {DIRS.map((d) => (
                  <button key={d} className="btn" disabled={busy || mapOpen} onClick={() => go(d)}>
                    {{ up: "↑", right: "→", down: "↓", left: "←" }[d]}
                  </button>
                ))}
              </div>
            )}
            <ScreenFx
              stage={stageBox}
              look={look}
              ready={lookReady}
              on={fxOn && active}
              epoch={mem}
              pulse={pulse}
              fold={bookFold ?? undefined}
              band={globeReady?.onmap.file.palette.get(7)}
            />
            </div>
            <div className="small muted" style={{ width: 960, maxWidth: "100%" }} data-testid="play-audio-status">
              {audioPrefs.mode === "off"
                ? "♪ music off (Mixer Panel in the menu)"
                : audioNow.locked
                  ? "♪ click the screen to start the music and sounds"
                  : `♪ ${audioNow.name || (audioNow.pending ? "…" : "—")}${audioNow.fading ? " (fading out)" : ""}${music ? ` · ${SITUATION_NAMES[music.situation]}` : ""}${audioPrefs.mode === "cd" ? " · CD-style order" : ""}`}
              {audioNow.sound > 0 && <span data-testid="play-sound-now"> · 🔊 {SOUND_NAMES[audioNow.sound]}</span>}
              {audioNow.voice && <span data-testid="play-voice-now"> · 🗣 {audioNow.voice}</span>}
              {audioNow.missing.length > 0 && <span style={{ color: "var(--red)" }}> · missing {audioNow.missing.join(", ")}</span>}
            </div>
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
            </div>
          </div>

          <div className="col grow" style={{ minWidth: 260 }}>
            {statusOn && <StatusPanel status={gameStatus(mem, travel?.map)} />}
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

const ENTRY_ROLE: Record<number, string> = { 4: " (walk in / leave)", 5: " (come with me)", 6: " (stay here)", 7: " (a scene)" };
/** The frames a close-up talks with: its face, the captain in chains. */
const headFrames = (c: { portrait: import("../codecs/portrait").Portrait; face: number; shift: number }) => talkingFrames(c.portrait, c.face, c.shift);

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
        leave, {id * 8 + 5} answers "come with me", {id * 8 + 6} "stay here", and {id * 8 + 7} are the lines of the story's scenes.
      </div>
    </Panel>
  );
}
