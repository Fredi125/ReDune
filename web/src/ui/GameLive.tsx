/**
 * The Game tab's live panel: our additions on top of the original game, read
 * from (and written into) its memory while it runs (game/memLink.ts).
 *
 * - Where you are, the day and hour, the chapter.
 * - Out in the desert on foot: your map (engine/footMap.ts, FootMapView),
 *   one square a step, read from the game's DS:4 / DS:6 as you walk, S the
 *   place you came from (DS:0x1150), over the game screen and below it.
 * - Meetings in the desert (the profile's WORLD/EVENTS.JSON): at the end of
 *   a path (Q) the game is paused, the choice shown over it, and what it
 *   changes (a troop's population, a place on your map, water, spice)
 *   written into the game's memory before it goes on.
 * - The old testing station (engine/station.ts, game/stationLive.ts): its
 *   rooms kept in the game's memory, and what's in the room you're in over
 *   the paused game, by itself the first time, then from 🔎 Look round.
 * - The botanists' camp: drawn over the game's view where it stands (the
 *   botanists in front), or its picture at that look; stepping onto it
 *   opens their trade unless they traded lately (a note says when).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GAME_STAGES } from "../codecs/constants";
import { decodeMap } from "../codecs/map";
import { desertView, onFoot } from "../engine/desert";
import {
  acceptJoin,
  anyMeetingOn,
  botanistFigures,
  findChoices,
  type FindChoice,
  footMapNow,
  isFind,
  takeFind,
  DEFAULT_EVENTS,
  type Encounter,
  type EventKind,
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
  refuseJoin,
  spotMeeting,
  spotUse,
  villageMeeting,
  villageUsed,
  walkOn,
} from "../engine/encounters";
import { type FootMap, FootMaps, footStepTo, spotHere, trailClue, villageHere, type TrailClue } from "../engine/footMap";
import { villageTileView, type VillageTile } from "../engine/villages";
import { drawVillageTile } from "../game/hdVillage";
import { indexPlayHd, PlayHd } from "../game/playHd";
import { type CampLook, campLook, drawCamp } from "../game/campDraw";
import type { GameMemory } from "../engine/memory";
import { WorldMap } from "../engine/travel";
import { gameTime, location, locations, place } from "../engine/world";
import type { AssetSource } from "../game/assetSource";
import { browserQuestLog } from "../game/questStore";
import { OWNER_FIGURE, renderView, sceneRgba, SceneFiles } from "../engine/scene";
import { drawEventPicture, EVENT_MAX_W, eventFiles, eventHeight, eventPictureFor, eventScene, eventTint } from "../game/hdEvents";
import { ROOM_H, ROOM_W } from "../game/hdOverlay";
import { drawTrailClue, trailFiles, trailKey } from "../game/trailClues";
import { keyOf } from "../game/files";
import { emulatorsBase } from "../game/emulator";
import { type MemLink, whyNoLink } from "../game/memLink";
import { FootMapView, QuestsNow } from "./FootMapView";
import { StationBoard } from "./StationBoard";
import { keepPlanOpen, planOpen, StationPlan } from "./StationPlan";
import { StatusPanel } from "./StatusPanel";
import { infoOptions, MapInfoLayer, useInfoSettings } from "./MapInfoLayer";
import { mapInfo, noteIntel } from "../engine/mapInfo";
import type { RGB } from "../codecs/sprite";
import type { CardArt } from "../game/mapCard";
import { BUBBLE_TILE, linesOver } from "../game/bubble";
import { PanelArt, panelPaletteOf } from "../game/panelRender";
import { BubbleLabel, itemWords, labelSize, type QuestArt, type QuestItem, QuestScreen } from "./QuestScreen";
import { dncharFonts } from "../codecs/font";
import { loadSpriteFile } from "../codecs/sprite";
import { globePalette, SheetArt } from "../game/globeScreen";
import { mapScreenPos } from "../engine/globe";
import { MAP_VIEW } from "../game/globeRender";
import { parsePlaces, PLACES_PATH, type PackPlace } from "../engine/places";
import { HOME_KEY, SLOT } from "../engine/spareSlot";
import { SpareLive, type SpareView } from "../game/spareLive";
import { bumped, shutText } from "../engine/stationGates";
import { choiceLine, ROOM_NAMES, stationDo, stationSeen, stationVisit, TALKERS, type StationChoice, type StationVisit } from "../engine/station";
import { keepFind, type StationWorld } from "../engine/robot";
import { leadsOn, spotAt, stationSpots, type StationSpot, wayWords } from "../engine/stationSpots";
import { eventSpots, type MeetingSpot, meetingSpotAt, squareSpots } from "../engine/meetingSpots";
import { lookKey, NEW_LOOK, slotNow, type StationLook } from "../game/hdStation";
import { putStationFigure } from "../game/stationFigure";
import { keepStation, openDoors, STATION_RANGES, type StationLiveView, tellOfStation, workRooms } from "../game/stationLive";
import { gameStatus } from "../engine/status";
import { gameLog } from "../game/gameLog";
import { EventsEditor } from "./PlayDesert";
import { useProfiles } from "./ProfileContext";
import { hex } from "./shared";

/** Changes a frame of the game before it's shown: `out` is a copy of `frame` (320×200, `stride` bytes a pixel). Whether it changed anything. */
export type FramePatch = (out: Uint8Array, frame: Uint8Array, stride: number) => boolean;

/** DS:0x4735: the steps since you left a place (not saved; @0x3F49). */
const STEPS_DS = 0x4735;
const POLL_MS = 250;
/** On foot: read often, so steps between two readings are rare (they're filled in when it happens). */
const FOOT_POLL_MS = 80;
const FIND_MS = 1500;
/**
 * The map screen, for the info layer (ours): DS:0x46EB (0x80 on the map
 * screen, loc_05A7E, cleared on leaving it, loc_05ADF; 0x40 SEE SPICE
 * DENSITY's window), the view's centre DS:0x197C / 0x197E, the troop
 * picked DS:0x1954 and the troop leader's box DS:0x46EF (his talk record
 * while the box is up: loc_07C02 sets it, loc_07B58 clears it). The picked
 * troop stays set after the box closes, until CUT CONTACT (loc_08751) or
 * leaving the map (loc_05ADF), for NEXT TROOP: so the labels follow the
 * box, not the pick. None of them is saved.
 */
const MAP_FLAG_DS = 0x46eb;
const MAP_VIEW_DS = 0x197c;
const PICKED_DS = 0x1954;
const LEADER_BOX_DS = 0x46ef;
/** The place whose box is up (loc_0600E keeps it, loc_05F79 clears it) and where the box is (DS:0x1668: x0, y0, x1, y1, loc_05F25). */
const BOX_PLACE_DS = 0x46f8;
const BOX_RECT_DS = 0x1668;
interface MapScreen {
  flag: number;
  lon: number;
  lat: number;
  picked: number;
  /** the troop leader's box is up (DS:0x46EF ≠ 0) */
  leader: boolean;
  /** the place whose box is up (0: none) and the box */
  box: number;
  boxRect: { x0: number; y0: number; x1: number; y1: number };
}
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
/** What the panel shows of the moving sietch, to update it only when that changes. */
const spareKey = (v: SpareView | null) =>
  v ? [v.hosted?.key, v.pins.join(), v.found.map((f) => f.p.key + (f.hosted ? "*" : "")).join(), v.note, v.off, v.list.length, v.problems.join()].join("|") : "";
const HUD_KEY = "redune.game.hudMap";
/** which page the box over the game shows: the map (on foot) or the status, and whether the status is open elsewhere */
const HUD_TAB_KEY = "redune.game.hudTab";
const HUD_STATUS_KEY = "redune.game.hudStatus";
/** How long the game runs before the screen says the link isn't there. */
const LINK_GRACE_MS = 8000;

type Status = { kind: "off" } | { kind: "looking"; reason: string } | { kind: "linked"; ds: number };

/** A meeting under way: what happened so far, and what you can do now. */
interface Meeting {
  e: Encounter;
  lines: string[];
  /** a find's choices, read from the game's memory when it came (the game is paused) */
  choices?: FindChoice[];
  /** the stray Fremen: sending the sietch's ornithopters for the rest of the band (read when they came) */
  orni?: ReturnType<typeof strayOrniChoice>;
}

/** How long you're in a room of the old station before its page opens (the game's dissolve is over by then). */
const STATION_WAIT_MS = 1500;
/** …and no longer than this for the game to finish drawing the room (a pause would keep it half drawn). */
const STATION_WAIT_MOST_MS = 5000;
/** The old station's page over the paused game: what's in the room, what came of your choices. */
interface StationPage {
  visit: StationVisit;
  /** things in the room's own picture there's only something to see of (engine/stationSpots.ts) */
  looks: StationSpot[];
  lines: string[];
}

/** A quest on the game's screen, in its style; without the game's own bubble and font, a plain box. */
function Quest(props: Omit<Parameters<typeof QuestScreen>[0], "art" | "palette"> & { art: QuestArt | null; palette: Map<number, RGB> | null }) {
  const { art, palette, ...rest } = props;
  if (art && palette) return <QuestScreen art={art} palette={palette} {...rest} />;
  return (
    <div className="game-meeting" data-testid={rest.testid} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {rest.lines.map((l, i) => (
        <p key={i}>{l}</p>
      ))}
      <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
        {rest.items.map((i) => (
          <button key={i.id} className="btn" disabled={!!i.blocked} title={itemWords(i) ?? undefined} onClick={i.run}>
            {i.text}
          </button>
        ))}
        {!rest.items.length && (
          <button className="btn primary" onClick={rest.onRead}>
            ▶ Back to the game
          </button>
        )}
      </div>
    </div>
  );
}
/** A few words over the running game, at the top left of its picture, in a strip of its bubble (else plain); with `onClick` a button. */
const noteScale = (view: { w: number }) => Math.max(1, (view.w / 320) * 0.75);
const NOTE_W = 250;
function Note(props: { art: QuestArt | null; palette: Map<number, RGB> | null; view: { x: number; y: number; w: number }; text: string; testid: string; title?: string; onClick?: () => void }) {
  const { art, palette, view, text, testid, title, onClick } = props;
  const style = { position: "absolute", left: view.x + 8, top: view.y + 8, zIndex: 4 } as const;
  if (art && palette) return <BubbleLabel art={art} palette={palette} text={text} scale={noteScale(view)} width={NOTE_W} style={style} testid={testid} title={title} onClick={onClick} />;
  return (
    <div className="game-camp-note" data-testid={testid} style={style} title={title} onClick={onClick}>
      {text}
    </div>
  );
}

/** Right under a Note with these words. */
function underNote(art: QuestArt | null, view: { x: number; y: number; w: number }, text: string) {
  const h = art ? labelSize(art.small, text, NOTE_W).h * noteScale(view) : 24;
  return { left: view.x + 8, top: Math.round(view.y + 8 + h + 5) };
}

/** A canvas drawn from another (the picture is made once, shown here). */
function CanvasCopy(props: { canvas: HTMLCanvasElement; style: React.CSSProperties; testid?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = props.canvas.width;
    c.height = props.canvas.height;
    c.getContext("2d")?.drawImage(props.canvas, 0, 0);
  }, [props.canvas]);
  return <canvas ref={ref} style={props.style} data-testid={props.testid} />;
}

/**
 * The trail's clue on a transparent layer over the game's picture, coloured
 * from the sand in the game's frame (read again a moment later, once the
 * game has drawn the new view). Sharp at the game's pixels with HD off,
 * smooth at 3× with it on.
 */
function TrailClueLayer(props: {
  clue: TrailClue;
  smooth: boolean;
  frame?: () => { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null;
  redrawKey: string;
  style: React.CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      const c = ref.current;
      const f = props.frame?.();
      if (!c || !f || f.w !== ROOM_W || f.h < ROOM_H) return;
      const data = f.rgba ?? f.rgb;
      if (!data) return;
      const scale = props.smooth ? 3 : 1;
      c.width = ROOM_W * scale;
      c.height = ROOM_H * scale;
      const ctx = c.getContext("2d")!;
      ctx.clearRect(0, 0, c.width, c.height);
      // the frame's first 152 rows are the view (the menu is below)
      drawTrailClue(ctx, c.width, c.height, props.clue, { data, width: ROOM_W, height: ROOM_H, channels: f.rgba ? 4 : 3 });
    };
    draw();
    const t = window.setTimeout(draw, 350);
    return () => clearTimeout(t);
  }, [props.redrawKey, props.smooth]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} data-testid="game-trail-clue" data-clue={`${props.clue.phase}/${props.clue.kind}`} style={{ ...props.style, imageRendering: props.smooth ? "auto" : "pixelated" }} />;
}

/**
 * The botanists' camp over the game's picture: drawn from the sand in the
 * game's frame (read again a moment later, once the game has drawn the
 * view), the botanists (`figures`: their pixels, transparent elsewhere)
 * in front. Sharp at the game's pixels with HD off, smooth at 3× with it on.
 */
function CampLayer(props: {
  look: CampLook;
  figures: Uint8ClampedArray | null;
  smooth: boolean;
  frame?: () => { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null;
  redrawKey: string;
  style: React.CSSProperties;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const draw = () => {
      const c = ref.current;
      const f = props.frame?.();
      if (!c || !f || f.w !== ROOM_W || f.h < ROOM_H) return;
      const data = f.rgba ?? f.rgb;
      if (!data) return;
      const scale = props.smooth ? 3 : 1;
      c.width = ROOM_W * scale;
      c.height = ROOM_H * scale;
      const ctx = c.getContext("2d")!;
      ctx.clearRect(0, 0, c.width, c.height);
      drawCamp(ctx, c.width, c.height, props.look, { data, width: ROOM_W, height: ROOM_H, channels: f.rgba ? 4 : 3 });
      if (props.figures) {
        const figs = document.createElement("canvas");
        figs.width = ROOM_W;
        figs.height = ROOM_H;
        figs.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(props.figures), ROOM_W, ROOM_H), 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(figs, 0, 0, c.width, c.height);
      }
    };
    draw();
    const t = window.setTimeout(draw, 350);
    return () => clearTimeout(t);
  }, [props.redrawKey, props.smooth, props.figures]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas ref={ref} data-testid="game-camp" data-stage={props.look.stage} style={{ ...props.style, imageRendering: props.smooth ? "auto" : "pixelated" }} />;
}

/** Where you are, in a line, for the log of a problem report. */
function whereWords(mem: GameMemory, steps: number, stationRoom: string | null, onMap: boolean): string {
  const p = place(mem);
  const t = gameTime(mem);
  const at = p.inside
    ? `${location(mem, p.location)?.name ?? `location ${p.location}`}, ${stationRoom ?? `room ${p.room}`}`
    : mem.u8(0x11c9) & 3
      ? "flying"
      : onFoot(mem)
        ? `on foot in the desert, ${steps} steps`
        : `outside (location ${p.location})`;
  return `${onMap ? "the map, " : ""}${at}; day ${t.day}, hour ${t.hour}, chapter ${hex(mem.u8(0x2a), 2)}`;
}
/** A meeting's choices as they stand. */
const meetingItemWords = (m: Meeting) => [...(m.choices ?? []).map((c) => `${c.action}${c.blocked ? ` (not now: ${c.blocked})` : ""}`), ...(m.orni ? [m.orni.action] : [])];

export function GameLive(props: {
  link: MemLink | null;
  /** the emulator is on (running or paused) */
  on: boolean;
  pause: () => void;
  resume: () => void;
  /** where the meeting's choice is shown: over the game */
  overlayHost: HTMLElement | null;
  /** a meeting is open (the Game tab then hides its own "paused" button) */
  onMeeting: (open: boolean) => void;
  /** the old station: on your map (its pictures are worth loading), and what you see now (they're used) */
  onStation?: (s: { found: boolean; inView: boolean; look: StationLook }) => void;
  /** what goes into each frame of the game before it's shown (the station's figure on the map screen; `out` is a copy of `frame`), or null */
  onFramePatch?: (patch: FramePatch | null) => void;
  /** HD pictures are on (the meetings' own pictures are shown then) */
  hdOn?: boolean;
  /** the room on the screen is all there: no dissolve under way */
  drawn?: () => boolean;
  /** where the game's picture is in the overlay host (CSS pixels) and the frame's height, for the meeting's picture */
  view?: () => { x: number; y: number; w: number; h: number; frameH: number } | null;
  /** the game's last frame (320×200, RGBA or RGB): the trail's clue takes its colours from the sand there */
  frame?: () => { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null;
  /** set to what tells a problem report where you are and what's open */
  tell?: { current: (() => Record<string, unknown>) | null };
  /** the game's files and the profile's: a new one when the files change */
  source: AssetSource;
  /** only what goes over the game: no panel under it (the player package, src/player/) */
  quiet?: boolean;
}) {
  const { link, on } = props;
  const profiles = useProfiles();
  const [status, setStatus] = useState<Status>({ kind: "off" });
  const [snap, setSnap] = useState<{ mem: GameMemory; steps: number; rev: number; screen?: MapScreen } | null>(null);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const footMaps = useRef(new FootMaps<EventKind>(browserQuestLog()));
  const foot = useRef<FootMap<EventKind> | null>(null);
  /** the last reading had you in a place (then the next one on foot is a walk out of it); null = not known yet */
  const wasInside = useRef<boolean | null>(null);
  const eventState = useRef(newEventState());
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const meetingRef = useRef<Meeting | null>(null);
  meetingRef.current = meeting;
  /** counts the meetings: each has a bubble of its own */
  const meetingNo = useRef(0);
  const meetingOpen = useRef(false);
  if (!!meeting !== meetingOpen.current) {
    meetingOpen.current = !!meeting;
    if (meeting) meetingNo.current++;
  }
  /** on a quest path's trail: its clue over the game (not in the original); `open`: the open desert, not a place's view */
  const [trail, setTrail] = useState<{ clue: TrailClue; open: boolean; view: string; key: string } | null>(null);
  const trailKeyRef = useRef("");
  const showTrail = (t: { clue: TrailClue; open: boolean; view: string } | null, hour: number) => {
    const key = t ? `${t.clue.phase}/${t.clue.kind}/${t.clue.seed}/${t.view}/${hour}` : "";
    if (key === trailKeyRef.current) return;
    trailKeyRef.current = key;
    setTrail(t ? { ...t, key } : null);
  };
  /** at the botanists' camp once it's found: its look over the game, and when they trade again if not now */
  const [camp, setCamp] = useState<{ look: CampLook; view: string; note: string | null; key: string } | null>(null);
  const campKeyRef = useRef("");
  const showCamp = (c: { stage: number; view: string; note: string | null } | null, hour: number) => {
    const key = c ? `${c.stage}/${c.view}/${hour}/${c.note ?? ""}` : "";
    if (key === campKeyRef.current) return;
    campKeyRef.current = key;
    setCamp(c ? { look: campLook(c.stage), view: c.view, note: c.note, key } : null);
  };
  /** at another permanent spot (the Reverend Mothers', a spice blow's field, a cistern) used lately: when it's ready again */
  const [spotNote, setSpotNote] = useState<string | null>(null);
  /** on a village's square (V): its own view over the game's desert, the same each time (ours: the game has nothing there) */
  const [tile, setTile] = useState<{ view: number; tile: VillageTile; key: string } | null>(null);
  const tileKeyRef = useRef("");
  const showTile = (t: { view: number; tile: VillageTile } | null, hour: number) => {
    const key = t ? `${t.view}/${t.tile}/${hour}` : "";
    if (key === tileKeyRef.current) return;
    tileKeyRef.current = key;
    setTile(t ? { ...t, key } : null);
  };
  // The old testing station: what the link found, the room you're in (and since when), its page.
  const [station, setStation] = useState<StationLiveView | null>(null);
  const [stationHere, setStationHere] = useState<{ room: number; name: string } | null>(null);
  const stationSince = useRef<{ room: number; at: number } | null>(null);
  const [stationPage, setStationPage] = useState<StationPage | null>(null);
  const [plan, setPlan] = useState(planOpen);
  const [boardOpen, setBoardOpen] = useState(false);
  const stationPageRef = useRef<StationPage | null>(null);
  stationPageRef.current = stationPage;
  const onStation = props.onStation;
  const stationFoundNow = !!station?.found;
  const stationInViewNow = !!station?.inView;
  const stationLookNow = station?.look ?? NEW_LOOK;
  useEffect(() => onStation?.({ found: stationFoundNow, inView: stationInViewNow, look: stationLookNow }), [stationFoundNow, stationInViewNow, lookKey(stationLookNow)]); // eslint-disable-line react-hooks/exhaustive-deps
  // the game has been on a while (then the screen says if the link isn't there)
  const lateRef = useRef(false);
  const [, setLate] = useState(false);
  const [chipHidden, setChipHidden] = useState(false);
  /** why there's no link, once the game has run a while without one */
  const [why, setWhy] = useState<string | null>(null);
  useEffect(() => {
    lateRef.current = false;
    setLate(false);
    setChipHidden(false);
    if (!on) return;
    const t = window.setTimeout(() => {
      lateRef.current = true;
      setLate(true);
    }, LINK_GRACE_MS);
    return () => clearTimeout(t);
  }, [on]);
  useEffect(() => {
    setWhy(null);
    if (!on || link || !lateRef.current) return;
    let live = true;
    whyNoLink(emulatorsBase()).then((w) => {
      if (!live) return;
      setWhy(w);
      console.warn(`[ReDune] no live link: ${w}`);
    });
    return () => {
      live = false;
    };
  }, [on, link, lateRef.current]); // eslint-disable-line react-hooks/exhaustive-deps
  // The mini-map over the game screen while on foot (remembered per browser).
  const [hud, setHudState] = useState(() => {
    try {
      return localStorage.getItem(HUD_KEY) !== "off";
    } catch {
      return true;
    }
  });
  const setHud = (on: boolean) => {
    setHudState(on);
    try {
      localStorage.setItem(HUD_KEY, on ? "on" : "off");
    } catch {
      /* not remembered */
    }
  };
  // the box's page on foot (map / status), and the status box away from the desert
  const remembered = (key: string, fallback: string) => {
    try {
      return localStorage.getItem(key) ?? fallback;
    } catch {
      return fallback;
    }
  };
  const remember = (key: string, v: string) => {
    try {
      localStorage.setItem(key, v);
    } catch {
      /* not remembered */
    }
  };
  const [hudTab, setHudTabState] = useState<"map" | "status">(() => (remembered(HUD_TAB_KEY, "map") === "status" ? "status" : "map"));
  const setHudTab = (t: "map" | "status") => (setHudTabState(t), remember(HUD_TAB_KEY, t));
  const [statusOn, setStatusOnState] = useState(() => remembered(HUD_STATUS_KEY, "off") === "on");
  const setStatusOn = (on: boolean) => (setStatusOnState(on), remember(HUD_STATUS_KEY, on ? "on" : "off"));

  // The world map, from the same files the game runs on.
  const { source } = props;
  const [map, setMap] = useState<WorldMap | null>(null);
  // MAP2.HSQ: the spice field under a place the moving sietch brings (engine/spareSlot.ts)
  const [map2, setMap2] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const m = (await source.find("MAP.HSQ"))?.bytes;
      const t = (await source.find("TABLAT.BIN"))?.bytes;
      const m2 = (await source.find("MAP2.HSQ"))?.bytes;
      if (!live || !m || !t) return;
      try {
        setMap(new WorldMap(decodeMap(m), t));
      } catch {
        /* no mini-map without them */
      }
      try {
        if (m2) setMap2(decodeMap(m2));
      } catch {
        /* the fields from the places they're like */
      }
    })();
    return () => {
      live = false;
    };
  }, [source]);
  const mapRef = useRef(map);
  mapRef.current = map;

  // the game's fonts, icons and colours, for the info layer's labels and card
  const [cardArt, setCardArt] = useState<CardArt | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [om, ch, por] = await Promise.all(["ONMAP.HSQ", "DNCHAR.BIN", "POR.HSQ"].map((n) => source.find(n)));
      if (!live || !om || !ch) return;
      try {
        const onmap = loadSpriteFile(om.bytes);
        const fonts = dncharFonts(ch.bytes);
        setCardArt({ onmap: new SheetArt(onmap), small: fonts.small, tall: fonts.tall, pal: globePalette({ por: por ? loadSpriteFile(por.bytes).palette : null, onmap: onmap.palette }) });
      } catch {
        /* the plain labels then */
      }
    })();
    return () => {
      live = false;
    };
  }, [source]);

  // the game's bubble, menu lines and fonts, for the quests (ui/QuestScreen.tsx)
  const [questArt, setQuestArt] = useState<{ art: QuestArt; por: Map<number, RGB> } | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const [ic, ch, por] = await Promise.all(["ICONES.HSQ", "DNCHAR.BIN", "POR.HSQ"].map((n) => source.find(n)));
      if (!live || !ic || !ch) return;
      try {
        const fonts = dncharFonts(ch.bytes);
        const panel = new PanelArt(loadSpriteFile(ic.bytes), fonts.small);
        setQuestArt({ art: { panel, tile: panel.sprite(BUBBLE_TILE), tall: fonts.tall, small: fonts.small }, por: por ? loadSpriteFile(por.bytes).palette : new Map() });
      } catch {
        /* the plain box then */
      }
    })();
    return () => {
      live = false;
    };
  }, [source]);

  // A meeting's own picture (HD/EVENT/, game/hdEvents.ts) over the game's
  // screen while the game is paused for it, recoloured to the game's hour.
  const sceneFiles = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const eventPics = useMemo(() => eventFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  // at the camp: the picture of its look (or the look before), meeting or not
  // (a village's meetings have none: their people are drawn over the square, below)
  const villageMeet = !!meeting && isFind(meeting.e) && !!meeting.e.village;
  const meetingKind: EventKind | null = villageMeet ? null : (meeting?.e.kind ?? (camp ? "botanists" : null));
  const eventPic =
    meetingKind && props.hdOn !== false
      ? eventPictureFor(eventPics, meetingKind, meetingKind === "botanists" ? (camp?.look.stage ?? (meeting && isFind(meeting.e) ? meeting.e.camp?.stage : null)) : null)
      : null;
  const [eventCanvas, setEventCanvas] = useState<HTMLCanvasElement | null>(null);
  // the botanists' pixels for the camp layer (the view where you stand, at the game's hour)
  const [campFigures, setCampFigures] = useState<Uint8ClampedArray | null>(null);
  useEffect(() => {
    const mem = snapRef.current?.mem;
    if (!camp || !mem) {
      setCampFigures(null);
      return;
    }
    let live = true;
    renderView(mem, sceneFiles, camp.view, botanistFigures())
      .then((sc) => {
        if (!live || sc.missing.length) return;
        const rgba = sceneRgba(sc, ROOM_H);
        for (let i = 0; i < ROOM_W * ROOM_H; i++) if (!(sc.owner[i] <= OWNER_FIGURE)) rgba[i * 4 + 3] = 0;
        setCampFigures(rgba);
      })
      .catch(() => live && setCampFigures(null));
    return () => {
      live = false;
    };
  }, [camp?.key, sceneFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const mem = snapRef.current?.mem;
    if (!eventPic || !meetingKind || !mem) {
      setEventCanvas(null);
      return;
    }
    let live = true;
    (async () => {
      const scene = await eventScene(mem, sceneFiles, meetingKind, false);
      const bmp = await createImageBitmap(eventPic.blob);
      if (!live) return;
      const w = Math.min(EVENT_MAX_W, bmp.width);
      setEventCanvas(drawEventPicture(bmp, w, eventHeight(w), scene.missing.length ? null : eventTint(scene)));
      bmp.close?.();
    })().catch(() => live && setEventCanvas(null));
    return () => {
      live = false;
    };
  }, [eventPic, meetingKind, sceneFiles, camp?.look.stage]); // eslint-disable-line react-hooks/exhaustive-deps
  // A trail's own picture (HD/TRAIL/, game/trailClues.ts) in the open desert, recoloured to the hour; else the clue alone is drawn.
  const trailPics = useMemo(() => trailFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  const trailPic = trail?.open && props.hdOn !== false && !meeting ? trailPics.get(trailKey(trail.clue.phase, trail.clue.kind)) ?? null : null;
  const [trailCanvas, setTrailCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const mem = snapRef.current?.mem;
    if (!trailPic || !trail || !mem) {
      setTrailCanvas(null);
      return;
    }
    let live = true;
    (async () => {
      const scene = await renderView(mem, sceneFiles, trail.view);
      const bmp = await createImageBitmap(trailPic.blob);
      if (!live) return;
      const w = Math.min(EVENT_MAX_W, bmp.width);
      setTrailCanvas(drawEventPicture(bmp, w, eventHeight(w), scene.missing.length ? null : eventTint(scene)));
      bmp.close?.();
    })().catch(() => live && setTrailCanvas(null));
    return () => {
      live = false;
    };
  }, [trailPic, trail?.key, sceneFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  // A village's square over the game (the game shows plain desert there): its
  // picture with HD on (else the village's view, mirrored for the houses), its
  // people at their spots while they're met there (game/hdVillage.ts).
  const hdIndex = useMemo(() => indexPlayHd(profiles.active?.files ?? []), [profiles.active?.files]);
  const [tileHd, setTileHd] = useState<PlayHd | null>(null);
  const onTile = !!tile;
  useEffect(() => {
    if (!onTile || (!hdIndex.pictures.size && !hdIndex.chars.size)) {
      setTileHd(null);
      return;
    }
    let live = true;
    void sceneFiles.sheet("PERS.HSQ").then((p) => live && setTileHd(new PlayHd(hdIndex, p?.file ?? null)));
    return () => {
      live = false;
    };
  }, [hdIndex, sceneFiles, onTile]);
  const tileMeeting = meeting && isFind(meeting.e) && meeting.e.village && tile && meeting.e.village.tile === tile.tile ? meeting.e : null;
  const [tileCanvas, setTileCanvas] = useState<{ canvas: HTMLCanvasElement; hd: boolean; path: string | null; owner: Int16Array } | null>(null);
  useEffect(() => {
    const mem = snapRef.current?.mem;
    if (!tile || !mem) {
      setTileCanvas(null);
      return;
    }
    let live = true;
    (async () => {
      const v = villageTileView(tile.view, tile.tile);
      const scene = await renderView(mem, sceneFiles, v.file, tileMeeting?.figures ?? [], { mirror: v.mirror, hdId: v.hdId });
      if (!live) return;
      if (scene.missing.length) {
        setTileCanvas(null);
        return;
      }
      const r = await drawVillageTile(scene, props.hdOn !== false ? tileHd : null);
      if (live) setTileCanvas(r);
    })().catch(() => live && setTileCanvas(null));
    return () => {
      live = false;
    };
  }, [tile?.key, tileHd, props.hdOn, tileMeeting, sceneFiles]); // eslint-disable-line react-hooks/exhaustive-deps
  // Follow the game picture's place on the stage (window resizes, full screen).
  const [, setViewRev] = useState(0);
  useEffect(() => {
    const host = props.overlayHost;
    if ((!eventCanvas && !trail && !camp && !tile) || !host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setViewRev((v) => v + 1));
    ro.observe(host);
    const t = window.setTimeout(() => setViewRev((v) => v + 1), 50);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [eventCanvas, !!trail, !!camp, !!tile, props.overlayHost]); // eslint-disable-line react-hooks/exhaustive-deps

  // The meetings, from the active profile (as in the Play tab).
  const eventsFile = profiles.active?.files.find((f) => keyOf(f.path) === EVENTS_PATH) ?? null;

  // The moving sietch: the profile's new places, brought one at a time into Celimyn-Tuek's record (game/spareLive.ts)
  const placesFile = profiles.active?.files.find((f) => keyOf(f.path) === PLACES_PATH) ?? null;
  const [packPlaces, setPackPlaces] = useState<PackPlace[]>([]);
  useEffect(() => {
    let live = true;
    if (!placesFile) setPackPlaces([]);
    else placesFile.blob.text().then((t) => live && setPackPlaces(parsePlaces(t).places), () => live && setPackPlaces([]));
    return () => {
      live = false;
    };
  }, [placesFile]);
  const spareRef = useRef<SpareLive | null>(null);
  spareRef.current ??= new SpareLive();
  const [spare, setSpare] = useState<SpareView | null>(null);
  /** the place pointed at on the map screen (its key), for the next reading */
  const spareHoverRef = useRef<string | null>(null);
  const [eventsText, setEventsText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!eventsFile) setEventsText(null);
    else eventsFile.blob.text().then((t) => live && setEventsText(t));
    return () => {
      live = false;
    };
  }, [eventsFile]);
  const events = useMemo(() => (eventsText ? parseEventRules(eventsText) : { rules: DEFAULT_EVENTS, problems: [] as string[] }), [eventsText]);
  const rulesRef = useRef(events.rules);
  rulesRef.current = events.rules;
  /** what the station's robot searches: the desert as it is, the meetings' rules, the quest log */
  const stationWorld = (): StationWorld => ({ map: mapRef.current, rules: rulesRef.current, done: footMaps.current.done });
  // (the profile's own rules may still be on their way: nothing about the station is decided before)
  const rulesReady = useRef(false);
  rulesReady.current = !eventsFile || eventsText !== null;
  spareRef.current.configure(packPlaces, map, map2, events.rules.station);
  const saveEvents = (r: EventRules) => {
    profiles.addFiles([{ path: EVENTS_PATH, blob: new Blob([eventRulesJson(r)], { type: "application/json" }) }], "game");
  };

  // Find the game in memory, then read it a few times a second.
  useEffect(() => {
    if (!link || !on) {
      setStatus({ kind: "off" });
      setSnap(null);
      setStation(null);
      setStationHere(null);
      setStationPage(null);
      foot.current = null;
      return;
    }
    let stop = false;
    let timer = 0;
    let rev = 0;
    // the panel updates when you've moved, else 4 times a second
    let shownAt = 0;
    let shownKey = "";
    wasInside.current = null;
    const tick = async () => {
      if (stop) return;
      if (link.ds === null) {
        setStatus({ kind: "looking", reason: link.reason });
        const ok = await link.find();
        if (stop) return;
        if (!ok) {
          setStatus({ kind: "looking", reason: link.reason });
          timer = window.setTimeout(tick, FIND_MS);
          return;
        }
        setStatus({ kind: "linked", ds: link.ds! });
      }
      const got = await link.snapshot([[STEPS_DS, 1], [MAP_FLAG_DS, 1], [MAP_VIEW_DS, 4], [PICKED_DS, 2], [BOX_PLACE_DS, 2], [BOX_RECT_DS, 8], [LEADER_BOX_DS, 2], ...STATION_RANGES]);
      if (stop) return;
      if (!got) {
        timer = window.setTimeout(tick, POLL_MS);
        return;
      }
      const mem = got.mem;
      const steps = got.extra[0][0];
      const [, fl, vw, pk, bp, br, lb, stationWord, stationRooms] = got.extra;
      const w = (a: Uint8Array, i: number) => s16(a[i] | (a[i + 1] << 8));
      const screen: MapScreen = {
        flag: fl[0],
        lon: vw[0] | (vw[1] << 8),
        lat: s16(vw[2] | (vw[3] << 8)),
        picked: pk[0] | (pk[1] << 8),
        leader: !!(lb[0] | lb[1]),
        box: bp[0] | (bp[1] << 8),
        boxRect: { x0: w(br, 0), y0: w(br, 2), x1: w(br, 4), y1: w(br, 6) },
      };
      // the old testing station in Celimyn-Tuek's record (before anything reads the places)
      if (rulesReady.current && !meetingRef.current && !stationPageRef.current) {
        const sv = await keepStation(link, mem, stationWord, stationRooms, rulesRef.current.station);
        if (sv.on) await workRooms(link, mem, rulesRef.current.station);
        if (stop) return;
        setStation((was) => (was && was.on === sv.on && was.found === sv.found && was.inView === sv.inView && lookKey(was.look) === lookKey(sv.look) && was.off === sv.off ? was : sv));
        stationRoomRef.current(mem, !!(screen.flag & 0x80));
      }
      observeRef.current(mem, steps);
      // what your spies learn, kept as it comes (the map's info layer)
      noteIntel(mem, footMaps.current.done);
      const walking = onFoot(mem);
      const onMap = !!(screen.flag & 0x80);
      // the moving sietch: to the place nearest you, or pointed at on the map screen (never during a meeting)
      if (!meetingRef.current && spareRef.current) {
        const sv = await spareRef.current.step(link, mem, { onMap, boxPlace: screen.box, prefer: onMap ? spareHoverRef.current : null });
        if (stop) return;
        setSpare((was) => (spareKey(was) === spareKey(sv) ? was : sv));
      }
      const key = `${mem.u16(4)}:${mem.u16(6)}:${mem.u8(0x0d)}:${steps}:${screen.flag}:${screen.lon}:${screen.lat}:${screen.picked}:${screen.leader}:${screen.box}`;
      const now = performance.now();
      if (key !== shownKey || now - shownAt >= POLL_MS) {
        shownKey = key;
        shownAt = now;
        setSnap({ mem, steps, rev: ++rev, screen });
      }
      timer = window.setTimeout(tick, walking || onMap ? FOOT_POLL_MS : POLL_MS);
    };
    tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [link, on]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Each reading: your square on the map while on foot, and the meeting when you come to a path's end. */
  const observe = (mem: GameMemory, _steps: number) => {
    if (!onFoot(mem)) {
      foot.current = null;
      wasInside.current = true;
      showTrail(null, 0);
      showCamp(null, 0);
      showTile(null, 0);
      setSpotNote(null);
      return;
    }
    const out = wasInside.current === true;
    wasInside.current = false;
    const rules = rulesRef.current;
    const map = mapRef.current ?? undefined;
    const fm = footMapNow(footMaps.current, mem, rules, map);
    foot.current = fm;
    const atQ = !!fm && footStepTo(fm, mem.u16(4), mem.u16(6), out);
    // a permanent spot (the botanists' camp, the Reverend Mothers, a spice blow, a cistern): its meeting unless it was used lately
    let busy: string | null = null;
    // the village square (V, south of a village): its people's meeting today, else a quiet day
    if (fm?.atVillage && !meetingRef.current) {
      const r = villageMeeting(mem, map, rules, footMaps.current, fm);
      if (r.e) {
        props.pause();
        setMeeting({ e: r.e, lines: [meetText(r.e, rules)], choices: findChoices(mem, r.e, rules) });
        props.onMeeting(true);
      } else busy = r.busy;
    } else if (fm?.atSpot && !meetingRef.current) {
      footMaps.current.spotArrived(fm);
      const r = spotMeeting(mem, map, rules, fm, fm.atSpot);
      if (r.e) {
        props.pause();
        setMeeting({ e: r.e, lines: [meetText(r.e, rules)], choices: findChoices(mem, r.e, rules) });
        props.onMeeting(true);
      } else busy = r.busy;
    }
    const hour = mem.u16(2) & 15;
    // the clue where you stand on the trail (the view the game shows there: loc_0380C)
    const dv = fm && map ? desertView(mem, map) : null;
    const at = fm && dv ? spotHere(fm) : null;
    const here = at?.kind === "botanists" ? at : null;
    if (here) showCamp({ stage: here.state.stage, view: dv!.file, note: busy ?? camp?.note ?? null }, hour);
    else showCamp(null, hour);
    // kept while you stand there (a reading that didn't step keeps the line)
    const vHere = fm ? villageHere(fm) : null;
    showTile(vHere && dv ? { view: vHere.view, tile: vHere.tile } : null, hour);
    setSpotNote((was) => ((at && !here) || vHere ? (busy ?? was) : null));
    const c = dv && !meetingRef.current && !here && !vHere ? trailClue(fm!, dv.green) : null;
    showTrail(c ? { clue: c, open: !dv!.place, view: dv!.file } : null, hour);
    if (!fm || !atQ || meetingRef.current || !fm.path) return;
    fm.met = true;
    if (map) map.mark(mem);
    // a meeting that stays (the botanists, the Reverend Mothers, a spice blow, a cistern) makes Q a spot first
    const e = questMeeting(footMaps.current, fm, mem, rules, eventState.current, map);
    if (!e) return;
    props.pause();
    setMeeting({ e, lines: [meetText(e, rules)], choices: isFind(e) ? findChoices(mem, e, rules) : undefined, orni: e.kind === "strayFremen" ? strayOrniChoice(mem, e) : undefined });
    props.onMeeting(true);
  };
  const observeRef = useRef(observe);
  observeRef.current = observe;

  /** Each reading in the old station: the room you're in; its page opens by itself the first time you're there. */
  const stationRoomNow = (mem: GameMemory, onMap: boolean) => {
    const v = onMap ? null : stationVisit(mem, rulesRef.current.station, rulesRef.current.charisma, stationWorld());
    setStationHere((was) => (was?.room === v?.room ? was : v ? { room: v.room, name: v.name } : null));
    if (!v) {
      stationSince.current = null;
      return;
    }
    const now = performance.now();
    if (stationSince.current?.room !== v.room) stationSince.current = { room: v.room, at: now };
    const here = now - stationSince.current.at;
    if (v.first && here >= STATION_WAIT_MS && (here >= STATION_WAIT_MOST_MS || (props.drawn?.() ?? true))) void openStation();
  };
  const stationRoomRef = useRef(stationRoomNow);
  stationRoomRef.current = stationRoomNow;
  /** What can be clicked in the room: only with the profile's own picture of it on the screen (a stand-in shows another). */
  const looksOf = (mem: GameMemory, v: StationVisit): StationSpot[] =>
    props.hdOn !== false && slotNow(profiles.active?.files ?? [], mem)?.own
      ? stationSpots(mem, v.choices).map((s) => (leadsOn(mem, s) ? { ...s, look: wayWords(mem, s), menu: undefined, act: undefined } : s))
      : [];
  /** A click on something in the room: what it does when that costs nothing, else a look at it (what costs something is a line of the menu). */
  const lookAtSpot = (s: StationSpot) => {
    const page = stationPage;
    if (!page) return;
    const act = page.visit.choices.find((c) => c.id === s.act);
    if (act && !act.blocked) return void chooseStation(act);
    setStationPage({ ...page, lines: [...page.lines, act ? itemWords({ ...act, text: act.action })! : s.look] });
  };
  /** Pause the game and show what's in the room. */
  const openStation = async () => {
    if (!link || meetingRef.current || stationPageRef.current) return;
    props.pause();
    const got = await link.snapshot();
    const v = got ? stationVisit(got.mem, rulesRef.current.station, rulesRef.current.charisma, stationWorld()) : null;
    if (!got || !v) {
      props.resume();
      return;
    }
    const before = got.mem.clone();
    stationSeen(got.mem, v.room);
    await link.writeChanges(before, got.mem);
    const page = { visit: v, looks: looksOf(got.mem, v), lines: [v.text] };
    stationPageRef.current = page;
    setStationPage(page);
    props.onMeeting(true);
  };
  const closeStation = () => {
    setStationPage(null);
    props.onMeeting(false);
    props.resume();
  };
  /** A choice there: on the game's memory read now (it's paused), written back after. */
  const chooseStation = async (c: StationChoice) => {
    const page = stationPage;
    if (!page || !link || c.blocked) return;
    gameLog.note(`station: chose ${c.action}`);
    const got = await link.snapshot();
    const now = got ? stationVisit(got.mem, rulesRef.current.station, rulesRef.current.charisma, stationWorld()) : null;
    if (!got || !now?.choices.some((x) => x.id === c.id && !x.blocked)) {
      setStationPage({ ...page, lines: [...page.lines, "The game's memory can't be read right now: nothing was changed."] });
      return;
    }
    const before = got.mem.clone();
    const world = stationWorld();
    const text = stationDo(got.mem, rulesRef.current.station, c.id, events.rules.charisma, undefined, world);
    const n = await link.writeChanges(before, got.mem);
    if (n > 0) await openDoors(link, got.mem);
    if (n >= 0) keepFind(got.mem, world);
    const after = n < 0 ? page.visit : stationVisit(got.mem, rulesRef.current.station, rulesRef.current.charisma, stationWorld()) ?? page.visit;
    setStationPage({ visit: after, looks: looksOf(got.mem, after), lines: [...page.lines, n < 0 ? "The game's memory couldn't be written: nothing was changed." : text] });
  };

  /** A choice in a meeting: on the game's memory read now (the game is paused), written back after. */
  const choose = async (what: "water" | "ornis" | "accept" | "refuse" | "walk" | "close" | FindChoice["id"]) => {
    const m = meeting;
    if (!m) return;
    gameLog.note(`meeting: chose ${what}`);
    const rules = events.rules;
    if (what === "close") {
      setMeeting(null);
      props.onMeeting(false);
      props.resume();
      return;
    }
    const got = link ? await link.snapshot() : null;
    const map = mapRef.current;
    if (!got || !map || !link) {
      setMeeting({ ...m, lines: [...m.lines, got && !map ? "MAP.HSQ or TABLAT.BIN isn't in your game files: nothing was changed." : "The game's memory can't be read right now: nothing was changed."] });
      return;
    }
    const mem = got.mem;
    map.mark(mem);
    const lines = [...m.lines];
    const e = m.e;
    if (e.kind === "strayFremen") {
      // water given (charisma), joining (the troop), walking past (charisma): all written back
      const before = mem.clone();
      const orni = what === "ornis" ? strayOrniChoice(mem, e) : null;
      const text =
        what === "water"
          ? giveWater(mem, map, e, rules)
          : what === "ornis"
            ? sendOrnis(mem, map, e, rules)
            : what === "accept"
              ? (acceptJoin(mem, e, rules)?.text ?? null)
              : what === "refuse"
                ? refuseJoin(e, rules)
                : walkOn(e, rules, mem);
      if (orni?.blocked) lines.push(`${orni.action}: ${orni.blocked}.`);
      else if (text !== null) {
        const n = await link.writeChanges(before, mem);
        lines.push(n < 0 ? (what === "accept" ? "The game's memory couldn't be written: they didn't join." : "The game's memory couldn't be written: nothing was changed.") : text);
      }
    } else if (isFind(e)) {
      const choice = what === "walk" ? null : findChoices(mem, e, rules).find((c) => c.id === what);
      if (choice?.blocked) lines.push(`${choice.action}: ${choice.blocked}.`);
      else if (choice) {
        const before = mem.clone();
        const text = takeFind(mem, map, e, rules, choice.id);
        const n = await link.writeChanges(before, mem);
        lines.push(n < 0 ? "The game's memory couldn't be written: nothing was changed." : text);
        // a use of a permanent spot (a trade at the camp: it grows): busy for a few days
        if (n >= 0 && foot.current) spotUse(footMaps.current, foot.current, mem, e);
        // a village meeting done: done for its time (the square shows what's next)
        if (n >= 0 && e.village && e.taken && foot.current) villageUsed(footMaps.current, foot.current, mem, rules, e);
      } else {
        // walking on (turning the sick child's mother away costs charisma: written back)
        const before = mem.clone();
        const text = walkOn(e, rules, mem);
        const n = await link.writeChanges(before, mem);
        lines.push(n < 0 ? "The game's memory couldn't be written: nothing was changed." : text);
        if (n >= 0 && e.village && e.taken && foot.current) villageUsed(footMaps.current, foot.current, mem, rules, e);
      }
    }
    // people met out there may have heard of the old station
    if (e.stage === "done" && what !== "walk" && what !== "refuse" && TALKERS.has(e.kind)) {
      const heard = await tellOfStation(link, mem, rules.station);
      if (heard) lines.push(heard);
    }
    setMeeting({ e: { ...e } as Encounter, lines, choices: isFind(e) && e.stage !== "done" ? findChoices(mem, e, rules) : undefined });
  };

  // ours: the info layer over the game's map screen (labels, Paul's reach, routes, what's coming)
  const onMapScreen = !!snap?.screen && !!(snap.screen.flag & 0x80) && status.kind === "linked";
  const mapInfoNow = useMemo(
    () => (onMapScreen && snap && map ? mapInfo(snap.mem, map, infoOptions(snap.mem, events.rules, footMaps.current.done, map)) : null),
    [onMapScreen, snap?.rev, map, events.rules], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [infoSettings, setInfoSettings] = useInfoSettings();
  const [infoHover, setInfoHover] = useState<{ x: number; y: number } | null>(null);
  const viewRef = useRef(props.view);
  viewRef.current = props.view;
  useEffect(() => {
    const host = props.overlayHost;
    if (!host || !onMapScreen) {
      setInfoHover(null);
      return;
    }
    const move = (e: PointerEvent) => {
      const v = viewRef.current?.();
      if (!v) return;
      const r = host.getBoundingClientRect();
      const x = Math.floor(((e.clientX - r.left - v.x) / v.w) * 320);
      const y = Math.floor(((e.clientY - r.top - v.y) / v.h) * (v.frameH || 200));
      setInfoHover((h) => (h && h.x === x && h.y === y ? h : { x, y }));
    };
    const leave = () => setInfoHover(null);
    host.addEventListener("pointermove", move);
    host.addEventListener("pointerleave", leave);
    return () => {
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerleave", leave);
    };
  }, [props.overlayHost, onMapScreen]);

  // the old station's own figure instead of the sietch the game draws for it: put into its frames
  const stationFigure = useMemo<FramePatch | null>(() => {
    const sc = snap?.screen;
    if (!onMapScreen || !sc || !map || !cardArt || !snap || !stationFoundNow) return null;
    const at = (l: { ds: number }) => {
      const q = mapScreenPos(map, { lon: sc.lon, lat: sc.lat }, snap.mem.u16(l.ds + 2), s16(snap.mem.u16(l.ds + 4)));
      return { x: s16(q.x), y: s16(q.y) };
    };
    const places = locations(snap.mem).filter((l) => !(l.status & 0x80));
    const here = places.find((l) => l.n === SLOT);
    if (!here) return null;
    const p = at(here);
    if (p.x < -20 || p.x > 340 || p.y < -20 || p.y > 180) return null;
    const others = places.filter((l) => l.n !== SLOT).map(at);
    const art = { sprite: (i: number) => cardArt.onmap.sprite(i), pal: cardArt.pal };
    return (out, frame, stride) => !!putStationFigure(out, frame, stride, art, p, MAP_VIEW, others);
  }, [onMapScreen, snap?.screen?.lon, snap?.screen?.lat, map, cardArt, stationFoundNow]); // eslint-disable-line react-hooks/exhaustive-deps
  const onFramePatch = props.onFramePatch;
  useEffect(() => onFramePatch?.(stationFigure), [stationFigure]); // eslint-disable-line react-hooks/exhaustive-deps

  // the moving sietch's places on the game's map screen: marks (the game draws only the one in the record, and only when the map opens)
  const spareMarks = useMemo(() => {
    const sc = snap?.screen;
    if (!spare || !onMapScreen || !sc || !map || sc.flag & 0x40 || sc.picked) return [];
    return spare.found
      .filter((f) => f.p.key !== HOME_KEY || f.hosted)
      .map((f) => {
        const q = mapScreenPos(map, { lon: sc.lon, lat: sc.lat }, f.p.lon, f.p.lat);
        return { ...f, x: s16(q.x), y: s16(q.y) };
      })
      .filter((m) => m.x >= MAP_VIEW.x0 && m.x < MAP_VIEW.x1 && m.y >= MAP_VIEW.y0 && m.y < MAP_VIEW.y1);
  }, [spare, onMapScreen, snap?.screen?.lon, snap?.screen?.lat, snap?.screen?.flag, snap?.screen?.picked, map]); // eslint-disable-line react-hooks/exhaustive-deps
  const spareHover = useMemo(() => {
    if (!infoHover) return null;
    let best: (typeof spareMarks)[number] | null = null;
    let d = 10;
    for (const m of spareMarks) {
      const e = Math.hypot(m.x - infoHover.x, m.y - infoHover.y);
      if (e <= d) (best = m), (d = e);
    }
    return best;
  }, [infoHover, spareMarks]);
  spareHoverRef.current = spareHover?.p.key ?? null;

  // (above the early return: a hook after it broke the panel once the game started)
  const linked = status.kind === "linked";
  const standing = useMemo(() => (snap?.mem && linked ? gameStatus(snap.mem, map) : null), [snap?.rev, map, linked]); // eslint-disable-line react-hooks/exhaustive-deps

  // the colours the game's panel has now, for what we draw in its style
  const questHour = snap?.mem ? snap.mem.u16(2) : 0;
  const questPal = useMemo(() => {
    if (!questArt) return null;
    const f = props.frame?.();
    const px = f?.rgba ?? f?.rgb;
    if (!f || !px || f.w !== 320 || f.h !== 200) return questArt.por;
    const n = f.rgba ? 4 : 3;
    return panelPaletteOf(questArt.art.panel, (x, y) => [px[(y * 320 + x) * n], px[(y * 320 + x) * n + 1], px[(y * 320 + x) * n + 2]], questArt.por);
  }, [questArt, !!meeting, !!stationPage, stationHere?.room, camp?.key, spotNote, questHour]); // eslint-disable-line react-hooks/exhaustive-deps

  // for a problem report: where you are, what's open, and what was said as it came
  const whereNow = snap?.mem && linked ? whereWords(snap.mem, snap.steps, stationHere?.name ?? null, onMapScreen) : "";
  useEffect(() => gameLog.state("where", whereNow), [whereNow]);
  const linkWords = !on ? "" : !link ? (why ? `none: ${why}` : "") : status.kind === "linked" ? `data segment ${hex(status.ds, 4)}` : status.kind === "looking" ? `looking (${status.reason})` : "";
  useEffect(() => gameLog.state("live link", linkWords), [linkWords]);
  const said = meeting?.lines[meeting.lines.length - 1] ?? stationPage?.lines[stationPage.lines.length - 1] ?? "";
  useEffect(() => {
    if (said) gameLog.note(`${meeting ? "meeting" : "station"}: ${said}`);
  }, [said]); // eslint-disable-line react-hooks/exhaustive-deps
  if (props.tell)
    props.tell.current = () => {
      const m = snap?.mem;
      const fm = foot.current;
      const page = meeting
        ? { meeting: meeting.e.kind, stage: meeting.e.stage, lines: meeting.lines, choices: meetingItemWords(meeting) }
        : stationPage
          ? { station: stationPage.visit.name, lines: stationPage.lines, choices: stationPage.visit.choices.map((c) => `${choiceLine(c)}${c.blocked ? ` (not now: ${c.blocked})` : ""}`) }
          : null;
      return {
        link: linkWords || "none",
        where: whereNow || "not known",
        ...(m ? { time: `DS:2 = ${hex(m.u16(2), 4)}`, place: `DS:4 = ${hex(m.u16(4), 4)}, DS:6 = ${hex(m.u16(6), 4)}, rooms ${m.u8(0x0d)} → ${m.u8(0x0b)}` } : {}),
        mapScreen: snap?.screen && onMapScreen ? snap.screen : undefined,
        station: station ? { on: station.on, found: station.found, inView: station.inView, off: station.off, room: stationHere?.room, look: station.look } : undefined,
        onFoot: fm ? { trail: trail?.key, camp: camp?.key, square: tile?.key, note: spotNote, met: fm.met, atSpot: fm.atSpot, atVillage: fm.atVillage } : undefined,
        movingSietch: spare ? { hosted: spare.hosted?.name, off: spare.off, note: spare.note } : undefined,
        ready: { map: !!map, cardArt: !!cardArt, questArt: !!questArt, rules: rulesReady.current },
        problems: events.problems.length ? events.problems : undefined,
        open: { plan, board: boardOpen, hud, hudTab, status: statusOn },
        page,
      };
    };

  if (!link && !on) return null;
  const mem = snap?.mem ?? null;
  const p = mem ? place(mem) : null;
  const time = mem ? gameTime(mem) : null;
  const stage = mem ? mem.u8(0x2a) : 0;
  const walking = mem ? onFoot(mem) : false;
  const flying = mem ? !!(mem.u8(0x11c9) & 3) : false;
  const here = mem && p?.inside ? location(mem, p.location) : null;
  const fm = walking ? foot.current : null;
  const meetingsOn = anyMeetingOn(events.rules);

  const v = eventCanvas ? props.view?.() ?? null : null;
  const meetingItems = (m: Meeting): QuestItem[] => {
    if (m.e.stage === "done") return [];
    if (isFind(m.e))
      return [
        ...(m.choices ?? []).map((c) => ({ id: c.id, text: c.action, info: c.info, blocked: c.blocked, run: () => void choose(c.id) })),
        { id: "walk", text: "WALK ON", run: () => void choose("walk") },
      ];
    if (m.e.stage === "met")
      return [
        { id: "water", text: "GIVE THEM WATER", run: () => void choose("water") },
        ...(m.orni ? [{ id: "ornis", text: m.orni.action, info: m.orni.info, blocked: m.orni.blocked, run: () => void choose("ornis") }] : []),
      ];
    return [
      { id: "accept", text: "ACCEPT", run: () => void choose("accept") },
      { id: "refuse", text: "REFUSE", run: () => void choose("refuse") },
    ];
  };
  /** What can be clicked in the meeting's picture (engine/meetingSpots.ts): the profile's own, or the people on a village's square. */
  const meetingLooks = (m: Meeting): { spots: MeetingSpot[]; at: (x: number, y: number) => MeetingSpot | null } => {
    const sq = isFind(m.e) ? m.e.village : undefined;
    const own = !!tileCanvas?.path?.toUpperCase().startsWith("HD/VILLAGE/");
    const spots = sq ? (tileCanvas ? squareSpots(sq.view, sq.tile, m.e).filter((s) => own || s.figure !== undefined) : []) : eventCanvas ? eventSpots(m.e.kind, m.e, isFind(m.e) ? m.e.camp?.stage : undefined) : [];
    const figure = (x: number, y: number) => {
      const n = sq && tileCanvas ? OWNER_FIGURE - tileCanvas.owner[y * 320 + x] : -1;
      return n >= 0 && n < 16 ? n : -1;
    };
    return { spots, at: (x, y) => meetingSpotAt(spots, x, y, figure) };
  };
  /** A click on one of them: what's lying there is taken, else a look at it. */
  const lookInMeeting = (m: Meeting, s: MeetingSpot) => {
    const act = s.act ? m.choices?.find((c) => c.id === s.act) : undefined;
    if (act && !act.blocked) return void choose(act.id);
    setMeeting({ ...m, lines: [...m.lines, act ? itemWords({ ...act, text: act.action })! : s.look] });
  };
  const looks = meeting && meeting.e.stage !== "done" ? meetingLooks(meeting) : null;
  const overlay =
    meeting && props.overlayHost
      ? createPortal(
          <>
          {eventCanvas && v && (
            <CanvasCopy
              canvas={eventCanvas}
              testid="game-meeting-picture"
              style={{ position: "absolute", left: v.x, top: v.y, width: v.w, height: (v.h * ROOM_H) / (v.frameH || 200), zIndex: 4, pointerEvents: "none" }}
            />
          )}
          <Quest
            key={meetingNo.current}
            art={questArt?.art ?? null}
            palette={questPal}
            view={() => props.view?.() ?? null}
            lines={meeting.lines}
            most={linesOver(meeting.e.figures)}
            items={meetingItems(meeting)}
            spots={looks?.spots.map((s) => ({ id: s.id, name: s.name, at: (x: number, y: number) => looks.at(x, y)?.id === s.id, run: () => lookInMeeting(meeting, s) }))}
            onRead={meeting.e.stage === "done" ? () => void choose("close") : undefined}
            onLeave={meeting.e.stage === "done" ? () => void choose("close") : isFind(meeting.e) ? () => void choose("walk") : undefined}
            testid="game-meeting"
          />
          </>,
          props.overlayHost,
        )
      : null;

  // The old station: its room's page over the paused game, else the button that opens it again.
  const lookAt = stationHere && !stationPage && !meeting ? props.view?.() ?? null : null;
  // (…and what's in the way when Paul has just walked into a shut door)
  const shutHere = snap && stationHere && bumped(snap.mem, stationHere.room) ? shutText(snap.mem, stationHere.room) : "";
  const lookText = stationHere ? `${shutHere ? `${shutHere} ` : ""}Look round ${stationHere.name}` : "";
  const stationBox = props.overlayHost
    ? stationPage
      ? createPortal(
          <Quest
            key={`station-${stationPage.visit.room}`}
            art={questArt?.art ?? null}
            palette={questPal}
            view={() => props.view?.() ?? null}
            lines={stationPage.lines}
            items={[
              ...stationPage.visit.choices.map((c) => ({ id: c.id, text: choiceLine(c), info: c.info, blocked: c.blocked, run: () => void chooseStation(c) })),
              { id: "close", text: "LEAVE IT", run: closeStation },
            ]}
            spots={stationPage.looks.map((s) => ({
              id: s.id,
              name: s.name,
              at: (x: number, y: number) => spotAt(stationPage.looks, x, y)?.id === s.id,
              run: () => lookAtSpot(s),
            }))}
            onLeave={closeStation}
            testid="game-station"
          />,
          props.overlayHost,
        )
      : lookAt && stationHere
        ? createPortal(
            <Note
              art={questArt?.art ?? null}
              palette={questPal}
              view={lookAt}
              testid="game-station-look"
              text={lookText}
              title={`See what's in ${stationHere.name} (the game pauses; not in the original)`}
              onClick={() => void openStation()}
            />,
            props.overlayHost,
          )
        : null
    : null;

  // The trail's clue over the game: its picture in the open desert (with HD on), else the clue alone, coloured from the game's sand.
  const tv = trail && !meeting ? props.view?.() ?? null : null;
  const trailBox =
    trail && !meeting && props.overlayHost && tv
      ? createPortal(
          trailCanvas ? (
            <CanvasCopy
              canvas={trailCanvas}
              testid="game-trail-picture"
              style={{ position: "absolute", left: tv.x, top: tv.y, width: tv.w, height: (tv.h * ROOM_H) / (tv.frameH || 200), zIndex: 3, pointerEvents: "none" }}
            />
          ) : (
            <TrailClueLayer
              clue={trail.clue}
              smooth={props.hdOn !== false}
              frame={props.frame}
              redrawKey={trail.key}
              style={{ position: "absolute", left: tv.x, top: tv.y, width: tv.w, height: (tv.h * ROOM_H) / (tv.frameH || 200), zIndex: 3, pointerEvents: "none" }}
            />
          ),
          props.overlayHost,
        )
      : null;

  // The botanists' camp over the game (under the meeting's box): its picture with HD on, else drawn over the game's view.
  const cv = camp ? props.view?.() ?? null : null;
  const campStyle = cv ? ({ position: "absolute", left: cv.x, top: cv.y, width: cv.w, height: (cv.h * ROOM_H) / (cv.frameH || 200), zIndex: 3, pointerEvents: "none" } as const) : null;
  const campBox =
    camp && props.overlayHost && campStyle && !(meeting && eventCanvas)
      ? createPortal(
          <>
            {eventCanvas ? (
              <CanvasCopy canvas={eventCanvas} testid="game-camp-picture" style={campStyle} />
            ) : (
              <CampLayer look={camp.look} figures={campFigures} smooth={props.hdOn !== false} frame={props.frame} redrawKey={camp.key} style={campStyle} />
            )}
            {camp.note && !meeting && (
              <Note art={questArt?.art ?? null} palette={questPal} view={cv!} testid="game-camp-note" text={camp.note} />
            )}
          </>,
          props.overlayHost,
        )
      : null;

  // on a village's square: its view over the game's desert (under a meeting's box)
  const tlv = tileCanvas ? props.view?.() ?? null : null;
  const tileBox =
    tileCanvas && props.overlayHost && tlv
      ? createPortal(
          <CanvasCopy
            canvas={tileCanvas.canvas}
            testid="game-village-tile"
            style={{
              position: "absolute",
              left: tlv.x,
              top: tlv.y,
              width: tlv.w,
              height: (tlv.h * ROOM_H) / (tlv.frameH || 200),
              zIndex: 3,
              pointerEvents: "none",
              imageRendering: tileCanvas.hd ? "auto" : "pixelated",
            }}
          />,
          props.overlayHost,
        )
      : null;

  // at another spot used lately: when it's ready again, over the game's view
  const sv = spotNote && !camp && !meeting ? props.view?.() ?? null : null;
  const spotBox =
    sv && props.overlayHost
      ? createPortal(
          <Note art={questArt?.art ?? null} palette={questPal} view={sv} testid="game-spot-note" text={spotNote!} />,
          props.overlayHost,
        )
      : null;

  // Over the game: on foot the map and the status (tabs), elsewhere the status alone (📊).
  const hudTabs = (
    <span className="game-hud-tabs">
      {fm && (
        <button className={"btn tiny" + (hudTab === "map" ? " primary" : "")} data-testid="game-hud-tab-map" onClick={() => setHudTab("map")} title="Your map on foot">
          🗺 map
        </button>
      )}
      <button
        className={"btn tiny" + (!fm || hudTab === "status" ? " primary" : "")}
        data-testid="game-hud-tab-status"
        onClick={() => setHudTab("status")}
        title="Spice, charisma, Paul's powers, troops (not in the original)"
      >
        📊 status
      </button>
    </span>
  );
  const showButton = (label: string, title: string, open: () => void) => (
    <button
      className="btn tiny game-hud-show"
      data-testid="game-hud-show"
      title={title}
      onPointerDown={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.preventDefault()}
      onClick={(e) => {
        e.stopPropagation();
        open();
      }}
    >
      {label}
    </button>
  );
  const hudBox =
    mem && props.overlayHost && !meeting && !stationPage && (fm || standing)
      ? createPortal(
          fm ? (
            hud ? (
              hudTab === "status" && standing ? (
                <StatusPanel status={standing} compact={{ tabs: hudTabs, onHide: () => setHud(false) }} />
              ) : (
                <FootMapView fm={fm} rev={snap!.rev} meetingsOn={meetingsOn} compact={{ tabs: hudTabs, onHide: () => setHud(false) }} />
              )
            ) : (
              showButton("🗺 map", "Show the mini-map and the status over the game", () => setHud(true))
            )
          ) : statusOn && standing ? (
            <StatusPanel status={standing} compact={{ onHide: () => setStatusOn(false) }} />
          ) : (
            showButton("📊", "Show the status over the game: spice, charisma, Paul's powers, troops (not in the original)", () => setStatusOn(true))
          ),
          props.overlayHost,
        )
      : null;

  // In the old station, once its plan was found: the rooms you know of, over the game.
  const inStation = !!mem && !!props.overlayHost && !!stationHere && !stationPage && !meeting && !onMapScreen;
  const planBox =
    inStation && !boardOpen
      ? createPortal(<StationPlan mem={mem!} rev={snap!.rev} open={plan} onOpen={(v) => (setPlan(v), keepPlanOpen(v))} at={lookAt ? underNote(questArt?.art ?? null, lookAt, lookText) : undefined} />, props.overlayHost!)
      : null;
  // …and its status board: a strip on the room's floor, the whole board on a click
  const boardAt = inStation ? props.view?.() ?? null : null;
  const boardBox =
    inStation && boardAt
      ? createPortal(
          <StationBoard mem={mem!} rev={snap!.rev} rules={events.rules.station} font={questArt?.art.small ?? null} palette={questPal} view={{ x: boardAt.x, y: boardAt.y, w: boardAt.w, h: (boardAt.h * 152) / 200 }} open={boardOpen} onOpen={setBoardOpen} />,
          props.overlayHost!,
        )
      : null;

  // On the game screen when the link isn't there after a while: without it there's no map.
  const linkChip =
    on && props.overlayHost && status.kind !== "linked" && lateRef.current && !chipHidden
      ? createPortal(
          <div
            className="game-link-chip"
            data-testid="game-link-chip"
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => e.stopPropagation()}
          >
            <span>
              {!link
                ? `No live link, so no desert map: ${why ?? "checking why…"}`
                : `Looking for the game in memory (${status.kind === "looking" ? status.reason : "not started"}): no desert map yet.`}
            </span>
            <button className="btn tiny" title="Hide" onClick={() => setChipHidden(true)}>
              ✕
            </button>
          </div>,
          props.overlayHost,
        )
      : null;

  const iv = mapInfoNow && props.overlayHost && !meeting ? props.view?.() ?? null : null;
  const infoBox =
    mapInfoNow && iv && snap?.screen
      ? createPortal(
          <div style={{ position: "absolute", left: iv.x, top: iv.y, width: iv.w, height: iv.h, pointerEvents: "none" }} data-testid="game-map-info-box">
            <MapInfoLayer
              info={mapInfoNow}
              pos={(lon, lat) => {
                const q = mapScreenPos(map!, { lon: snap.screen!.lon, lat: snap.screen!.lat }, lon, lat);
                return { x: s16(q.x), y: s16(q.y) };
              }}
              clip={MAP_VIEW}
              settings={infoSettings}
              onSettings={setInfoSettings}
              hover={infoHover}
              tags={!(snap.screen.flag & 0x40) && !snap.screen.leader}
              frameH={iv.frameH || 200}
              testid="game-map-info"
              art={cardArt}
              shownBox={snap.screen.box ? { ds: snap.screen.box, rect: snap.screen.boxRect } : null}
            />
          </div>,
          props.overlayHost!,
        )
      : null;

  const markView = spareMarks.length && props.overlayHost && !meeting ? props.view?.() ?? null : null;
  const spareBox =
    markView && spareMarks.length
      ? createPortal(
          <svg
            style={{ position: "absolute", left: markView.x, top: markView.y, width: markView.w, height: markView.h, pointerEvents: "none" }}
            viewBox={`0 0 320 ${markView.frameH || 200}`}
            preserveAspectRatio="none"
            data-testid="game-spare-marks"
          >
            {spareMarks.map((m) => (
              <g key={m.p.key} data-spare={m.p.key}>
                <circle cx={m.x + 0.5} cy={m.y + 0.5} r={3.2} fill={m.hosted ? "#f4d27a" : "none"} stroke="#000" strokeWidth={1.6} />
                <circle cx={m.x + 0.5} cy={m.y + 0.5} r={3.2} fill="none" stroke="#f4d27a" strokeWidth={0.8} />
                {(spareHover?.p === m.p || m.hosted) && (
                  <text x={m.x + 6} y={m.y + 3} fontSize={6.5} fontFamily="monospace" fill="#f4d27a" stroke="#000" strokeWidth={1.4} paintOrder="stroke">
                    {m.p.name}
                    {m.p.gameName !== m.p.name ? ` (${m.p.gameName})` : ""}
                  </text>
                )}
              </g>
            ))}
          </svg>,
          props.overlayHost!,
        )
      : null;

  return (
    <div className="panel small" style={{ marginTop: 8, display: props.quiet ? "none" : undefined }} data-testid="game-live">
      {overlay}
      {stationBox}
      {planBox}
      {boardBox}
      {infoBox}
      {spareBox}
      {trailBox}
      {campBox}
      {tileBox}
      {spotBox}
      {hudBox}
      {linkChip}
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <b>Live</b>
        <span className="muted">(read from the running game: not in the original)</span>
        <span data-testid="game-live-status">
          {!link
            ? lateRef.current
              ? `no live link: ${why ?? "checking why…"}`
              : "waiting for the emulator to answer…"
            : status.kind === "linked"
              ? `linked to the game (data segment ${hex(status.ds, 4)})`
              : status.kind === "looking"
                ? `looking for the game in memory… (${status.reason})`
                : "starts with the game"}
        </span>
      </div>
      {mem && (
        <div style={{ marginTop: 4 }} data-testid="game-live-where">
          {p?.inside ? (
            <>
              In <b>{here?.name ?? `location ${p.location}`}</b>, {station?.inView && ROOM_NAMES[p.room] ? ROOM_NAMES[p.room] : `room ${p.room}`}
            </>
          ) : flying ? (
            "Flying"
          ) : walking ? (
            <>
              In the desert, <b>{snap!.steps}</b> step{snap!.steps === 1 ? "" : "s"} since you left
            </>
          ) : (
            "Outside"
          )}
          {time && (
            <span className="muted">
              {" "}
              · day {time.day}, hour {time.hour} · chapter {hex(stage, 2)}
              {GAME_STAGES[stage] ? ` (${GAME_STAGES[stage]})` : ""}
            </span>
          )}
        </div>
      )}
      {mem && fm && (
        <div style={{ marginTop: 6, maxWidth: 352 }}>
          <FootMapView fm={fm} rev={snap!.rev} meetingsOn={meetingsOn} />
        </div>
      )}
      {mem && meetingsOn && <QuestsNow
          mem={mem}
          rules={events.rules.quests}
          done={footMaps.current.done}
          map={map}
          onForget={() => {
            footMaps.current.clear();
            setSnap((s) => (s ? { ...s, rev: s.rev + 1 } : s));
          }}
        />}
      {mem && walking && !fm && <div className="muted">You're on foot, but the place you left (DS:0x1150) isn't one of the game's locations: no map.</div>}
      {mem && walking && !map && meetingsOn && <div className="muted">MAP.HSQ or TABLAT.BIN isn't in your game files: the meetings that need the map (a patrol, the cistern, the trader…) can't come.</div>}
      {station?.off && events.rules.station.on && (
        <div className="muted" data-testid="game-station-off">
          The old station at Celimyn-Tuek can't be there: {station.off}.
        </div>
      )}
      {spare && (
        <div style={{ marginTop: 4 }} data-testid="game-spare">
          <b>Moving sietch</b>{" "}
          {spare.off ? (
            <span className="muted">off: {spare.off}</span>
          ) : (
            <>
              <span data-testid="game-spare-hosted">
                Celimyn-Tuek's record holds{" "}
                <b>{spare.hosted ? (spare.hosted.key === HOME_KEY ? "Celimyn-Tuek" : `${spare.hosted.name} (${spare.hosted.gameName})`) : "a place not in your WORLD/PLACES.JSON"}</b>
              </span>
              <span className="muted">
                {" "}
                · {spare.list.length - 1} new place{spare.list.length === 2 ? "" : "s"} for the original, {spare.found.filter((f) => f.p.key !== HOME_KEY).length} on your map
                {spare.pins.length ? ` · kept there: ${spare.pins.join(", ")}` : " · it goes to the one nearest you (on the map screen: the one you point at)"}
              </span>
            </>
          )}
          {spare.note && <div className="muted">{spare.note}</div>}
          {spare.problems.map((x, i) => (
            <div key={i} className="muted">
              {x}
            </div>
          ))}
        </div>
      )}
      {link && (
        <div style={{ maxWidth: 420 }}>
          <EventsEditor events={events.rules} onEvents={saveEvents} where="game" />
          {!profiles.active && <div className="muted">Ticking a meeting creates a profile for your changes.</div>}
          {events.problems.map((x, i) => (
            <div key={i} style={{ color: "var(--red)" }}>
              {x}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
