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
 *   changes (a troop's population, a place on your map) written into the
 *   game's memory before it goes on.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GAME_STAGES } from "../codecs/constants";
import { decodeMap } from "../codecs/map";
import { onFoot } from "../engine/desert";
import {
  acceptJoin,
  anyMeetingOn,
  FIND_INFO,
  isFind,
  takeFind,
  DEFAULT_EVENTS,
  type Encounter,
  type EventKind,
  EVENTS_PATH,
  eventRulesJson,
  type EventRules,
  giveWater,
  meetText,
  newEventState,
  parseEventRules,
  pathEncounter,
  pathKinds,
  refuseJoin,
  revealPlace,
  seenText,
  storyPlace,
  walkOn,
} from "../engine/encounters";
import { type FootMap, FootMaps, footStepTo } from "../engine/footMap";
import type { GameMemory } from "../engine/memory";
import { WorldMap } from "../engine/travel";
import { gameTime, location, place } from "../engine/world";
import { createAssetSource } from "../game/assetSource";
import { browserQuestStore } from "../game/questStore";
import { SceneFiles } from "../engine/scene";
import { drawEventPicture, EVENT_MAX_W, eventFiles, eventHeight, eventScene, eventTint } from "../game/hdEvents";
import { ROOM_H } from "../game/hdOverlay";
import { keyOf } from "../game/files";
import { emulatorsBase } from "../game/emulator";
import { type MemLink, whyNoLink } from "../game/memLink";
import { FootMapView, QuestsNow } from "./FootMapView";
import { EventsEditor } from "./PlayDesert";
import { useProfiles } from "./ProfileContext";
import { fetchGame, hex } from "./shared";

/** DS:0x4735: the steps since you left a place (not saved; @0x3F49). */
const STEPS_DS = 0x4735;
const POLL_MS = 250;
const FIND_MS = 1500;
const HUD_KEY = "redune.game.hudMap";
/** How long the game runs before the screen says the link isn't there. */
const LINK_GRACE_MS = 8000;

type Status = { kind: "off" } | { kind: "looking"; reason: string } | { kind: "linked"; ds: number };

/** A meeting under way: what happened so far, and what you can do now. */
interface Meeting {
  e: Encounter;
  lines: string[];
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
  /** HD pictures are on (the meetings' own pictures are shown then) */
  hdOn?: boolean;
  /** where the game's picture is in the overlay host (CSS pixels) and the frame's height, for the meeting's picture */
  view?: () => { x: number; y: number; w: number; h: number; frameH: number } | null;
}) {
  const { link, on } = props;
  const profiles = useProfiles();
  const [status, setStatus] = useState<Status>({ kind: "off" });
  const [snap, setSnap] = useState<{ mem: GameMemory; steps: number; rev: number } | null>(null);
  const snapRef = useRef(snap);
  snapRef.current = snap;
  const footMaps = useRef(new FootMaps<EventKind>(browserQuestStore));
  const foot = useRef<FootMap<EventKind> | null>(null);
  const eventState = useRef(newEventState());
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const meetingRef = useRef<Meeting | null>(null);
  meetingRef.current = meeting;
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

  // The world map, from the same files the other tabs use.
  const source = useMemo(() => createAssetSource(fetchGame), []);
  const [map, setMap] = useState<WorldMap | null>(null);
  useEffect(() => {
    let live = true;
    (async () => {
      const m = (await source.find("MAP.HSQ"))?.bytes;
      const t = (await source.find("TABLAT.BIN"))?.bytes;
      if (!live || !m || !t) return;
      try {
        setMap(new WorldMap(decodeMap(m), t));
      } catch {
        /* no mini-map without them */
      }
    })();
    return () => {
      live = false;
    };
  }, [source]);
  const mapRef = useRef(map);
  mapRef.current = map;

  // A meeting's own picture (HD/EVENT/, game/hdEvents.ts) over the game's
  // screen while the game is paused for it, recoloured to the game's hour.
  const sceneFiles = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const eventPics = useMemo(() => eventFiles(profiles.active?.files ?? []), [profiles.active?.files]);
  const meetingKind = meeting?.e.kind ?? null;
  const eventPic = meetingKind && props.hdOn !== false ? eventPics.get(meetingKind) ?? null : null;
  const [eventCanvas, setEventCanvas] = useState<HTMLCanvasElement | null>(null);
  useEffect(() => {
    const mem = snapRef.current?.mem;
    if (!eventPic || !meetingKind || !mem) {
      setEventCanvas(null);
      return;
    }
    let live = true;
    (async () => {
      const scene = await eventScene(mem, sceneFiles, meetingKind);
      const bmp = await createImageBitmap(eventPic.blob);
      if (!live) return;
      const w = Math.min(EVENT_MAX_W, bmp.width);
      setEventCanvas(drawEventPicture(bmp, w, eventHeight(w), scene.missing.length ? null : eventTint(scene)));
      bmp.close?.();
    })().catch(() => live && setEventCanvas(null));
    return () => {
      live = false;
    };
  }, [eventPic, meetingKind, sceneFiles]);
  // Follow the game picture's place on the stage (window resizes, full screen).
  const [, setViewRev] = useState(0);
  useEffect(() => {
    const host = props.overlayHost;
    if (!eventCanvas || !host || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setViewRev((v) => v + 1));
    ro.observe(host);
    const t = window.setTimeout(() => setViewRev((v) => v + 1), 50);
    return () => {
      ro.disconnect();
      clearTimeout(t);
    };
  }, [eventCanvas, props.overlayHost]);

  // The meetings, from the active profile (as in the Play tab).
  const eventsFile = profiles.active?.files.find((f) => keyOf(f.path) === EVENTS_PATH) ?? null;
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
  const saveEvents = (r: EventRules) => {
    profiles.addFiles([{ path: EVENTS_PATH, blob: new Blob([eventRulesJson(r)], { type: "application/json" }) }], "game");
  };

  // Find the game in memory, then read it a few times a second.
  useEffect(() => {
    if (!link || !on) {
      setStatus({ kind: "off" });
      setSnap(null);
      foot.current = null;
      return;
    }
    let stop = false;
    let timer = 0;
    let rev = 0;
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
      const got = await link.snapshot([[STEPS_DS, 1]]);
      if (stop) return;
      if (!got) {
        timer = window.setTimeout(tick, POLL_MS);
        return;
      }
      const mem = got.mem;
      const steps = got.extra[0][0];
      observeRef.current(mem, steps);
      setSnap({ mem, steps, rev: ++rev });
      timer = window.setTimeout(tick, POLL_MS);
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
      return;
    }
    const rules = rulesRef.current;
    const map = mapRef.current ?? undefined;
    // tracks can't lead to the sietch that moves the story on: only the game itself can do that
    const skip = (l: Parameters<typeof storyPlace>[1]) => storyPlace(mem, l);
    const kinds = pathKinds(mem, rules, map, skip);
    const fm = footMaps.current.at(mem, kinds, rules.quests, map);
    foot.current = fm;
    if (!fm || !footStepTo(fm, mem.u16(4), mem.u16(6)) || meetingRef.current || !fm.path) return;
    fm.met = true;
    if (map) map.mark(mem);
    const e = pathEncounter(mem, fm.path.kind, rules, eventState.current, map, undefined, skip, fm.place);
    if (!e) return;
    props.pause();
    setMeeting({ e, lines: [meetText(e, rules)] });
    props.onMeeting(true);
  };
  const observeRef = useRef(observe);
  observeRef.current = observe;

  /** A choice in a meeting: on the game's memory read now (the game is paused), written back after. */
  const choose = async (what: "water" | "accept" | "refuse" | "walk" | "mark" | "take" | "close") => {
    const m = meeting;
    if (!m) return;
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
      if (what === "water") lines.push(giveWater(mem, map, e, rules));
      else if (what === "accept") {
        const before = mem.clone();
        const r = acceptJoin(mem, e, rules);
        if (r) {
          const n = await link.writeChanges(before, mem);
          lines.push(n < 0 ? "The game's memory couldn't be written: they didn't join." : r.text);
        }
      } else if (what === "refuse") lines.push(refuseJoin(e, rules));
      else lines.push(walkOn(e, rules));
    } else if (isFind(e)) {
      if (what === "take") {
        const before = mem.clone();
        const text = takeFind(mem, map, e, rules);
        const n = await link.writeChanges(before, mem);
        lines.push(n < 0 ? "The game's memory couldn't be written: nothing was changed." : text);
      } else lines.push(walkOn(e, rules));
    } else if (what === "mark") {
      e.stage = "done";
      const before = mem.clone();
      if (!revealPlace(mem, e.place)) lines.push(`${e.place.name} is already on your map.`);
      else {
        const n = await link.writeChanges(before, mem);
        lines.push(n < 0 ? "The game's memory couldn't be written: the place isn't on your map." : seenText(e, rules));
      }
    } else {
      eventState.current.seen = eventState.current.seen.filter((s) => s.place !== e.place.n);
      lines.push(walkOn(e, rules));
    }
    setMeeting({ e: { ...e } as Encounter, lines });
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
          <div
            className={"game-meeting" + (eventCanvas && v ? " with-picture" : "")}
            data-testid="game-meeting"
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {meeting.lines.map((l, i) => (
              <p key={i}>{l}</p>
            ))}
            <div className="row" style={{ gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
              {meeting.e.kind === "strayFremen" && meeting.e.stage === "met" && (
                <>
                  <button className="btn primary" data-testid="meet-water" onClick={() => choose("water")}>
                    💧 GIVE THEM WATER
                  </button>
                  <button className="btn" data-testid="meet-walk" onClick={() => choose("walk")}>
                    WALK ON
                  </button>
                </>
              )}
              {meeting.e.kind === "strayFremen" && meeting.e.stage === "offer" && (
                <>
                  <button className="btn primary" data-testid="meet-accept" onClick={() => choose("accept")}>
                    ACCEPT
                  </button>
                  <button className="btn" data-testid="meet-refuse" onClick={() => choose("refuse")}>
                    REFUSE
                  </button>
                </>
              )}
              {meeting.e.kind === "tracks" && meeting.e.stage === "met" && (
                <>
                  <button className="btn primary" data-testid="meet-mark" onClick={() => choose("mark")}>
                    👣 CLIMB A DUNE AND LOOK
                  </button>
                  <button className="btn" data-testid="meet-walk" onClick={() => choose("walk")}>
                    WALK ON
                  </button>
                </>
              )}
              {isFind(meeting.e) && meeting.e.stage === "met" && (
                <>
                  <button className="btn primary" data-testid="meet-take" onClick={() => choose("take")}>
                    {FIND_INFO[meeting.e.kind].action}
                  </button>
                  <button className="btn" data-testid="meet-walk" onClick={() => choose("walk")}>
                    WALK ON
                  </button>
                </>
              )}
              {meeting.e.stage === "done" && (
                <button className="btn primary" data-testid="meet-close" onClick={() => choose("close")}>
                  ▶ Back to the game
                </button>
              )}
            </div>
          </div>
          </>,
          props.overlayHost,
        )
      : null;

  const hudBox =
    mem && fm && props.overlayHost && !meeting
      ? createPortal(
          hud ? (
            <FootMapView fm={fm} rev={snap!.rev} meetingsOn={meetingsOn} compact={{ onHide: () => setHud(false) }} />
          ) : (
            <button
              className="btn tiny game-hud-show"
              data-testid="game-hud-show"
              title="Show the mini-map over the game"
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                e.stopPropagation();
                setHud(true);
              }}
            >
              🗺 map
            </button>
          ),
          props.overlayHost,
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

  return (
    <div className="panel small" style={{ marginTop: 8 }} data-testid="game-live">
      {overlay}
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
              In <b>{here?.name ?? `location ${p.location}`}</b>, room {p.room}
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
      {mem && walking && !map && meetingsOn && <div className="muted">MAP.HSQ or TABLAT.BIN isn't in your game files: tracks can't lead anywhere.</div>}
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
