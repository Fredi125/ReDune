/**
 * The Game tab's live panel: our additions on top of the original game, read
 * from (and written into) its memory while it runs (game/memLink.ts).
 *
 * - Where you are, the day and hour, the chapter.
 * - Out in the desert on foot: the mini-map (DesertMiniMap) with your trail,
 *   recorded from the game's DS:4 / DS:6 as you walk, the place you came
 *   from (DS:0x1150), the nearest places and the meetings' quests.
 * - Meetings in the desert (the profile's WORLD/EVENTS.JSON, as in the Play
 *   tab): after each step the game counts (DS:0x4735), one may come; the
 *   game is paused, the choice shown over it, and what it changes (a
 *   troop's population) written into the game's memory before it goes on.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GAME_STAGES } from "../codecs/constants";
import { decodeMap } from "../codecs/map";
import { compass, onFoot } from "../engine/desert";
import {
  acceptJoin,
  rollEncounter,
  DEFAULT_EVENTS,
  type Encounter,
  EVENTS_PATH,
  eventRulesJson,
  type EventRules,
  giveWater,
  meetText,
  newEventState,
  parseEventRules,
  questMarks,
  refuseJoin,
  walkOn,
} from "../engine/encounters";
import type { GameMemory } from "../engine/memory";
import { WorldMap } from "../engine/travel";
import { gameTime, location, place } from "../engine/world";
import { createAssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import type { MemLink } from "../game/memLink";
import { cameFrom, DesertMiniMap } from "./DesertMiniMap";
import { EventsEditor } from "./PlayDesert";
import { useProfiles } from "./ProfileContext";
import { fetchGame, hex } from "./shared";

/** DS:0x4735: the steps since you left a place (not saved; @0x3F49). */
const STEPS_DS = 0x4735;
const POLL_MS = 250;
const FIND_MS = 1500;
const HUD_KEY = "redune.game.hudMap";

type Status = { kind: "off" } | { kind: "looking"; reason: string } | { kind: "linked"; ds: number };

/** A meeting under way: what happened so far, and what you can do now. */
interface Meeting {
  e: Encounter;
  lines: string[];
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
}) {
  const { link, on } = props;
  const profiles = useProfiles();
  const [status, setStatus] = useState<Status>({ kind: "off" });
  const [snap, setSnap] = useState<{ mem: GameMemory; steps: number; rev: number } | null>(null);
  const trail = useRef<{ dx: number; bx: number }[]>([]);
  const lastSteps = useRef(-1);
  const eventState = useRef(newEventState());
  const [meeting, setMeeting] = useState<Meeting | null>(null);
  const meetingRef = useRef<Meeting | null>(null);
  meetingRef.current = meeting;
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
      trail.current = [];
      lastSteps.current = -1;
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

  /** Each reading: the trail while on foot, and a meeting after a new step. */
  const observe = (mem: GameMemory, steps: number) => {
    if (!onFoot(mem)) {
      trail.current = [];
      lastSteps.current = -1;
      return;
    }
    const t = trail.current;
    if (!t.length) {
      const from = cameFrom(mem);
      if (from) t.push({ dx: mem.u16(from.ds + 2), bx: mem.u16(from.ds + 4) & 0xff });
    }
    const dx = mem.u16(4);
    const bx = mem.u16(6);
    const last = t[t.length - 1];
    if (!last || last.dx !== dx || last.bx !== bx) t.push({ dx, bx });
    if (t.length > 4096) t.splice(1, t.length - 4096);
    const prev = lastSteps.current;
    lastSteps.current = steps;
    const map = mapRef.current;
    if (prev < 0 || steps <= prev || meetingRef.current || !map) return;
    // The sun comes at steps 20, 36, 52 and the collapse at 68 (the game's own scenes): no meeting then.
    const k = (68 - steps) / 16;
    const sun = Number.isInteger(k) && k >= 0 && k <= 3 ? 4 - k : 0;
    const e = rollEncounter(mem, { entered: null, sun, rescued: null, steps, notes: [] }, rulesRef.current, eventState.current, map);
    if (!e) return;
    props.pause();
    setMeeting({ e, lines: [meetText(e, rulesRef.current)] });
    props.onMeeting(true);
  };
  const observeRef = useRef(observe);
  observeRef.current = observe;

  /** A choice in a meeting: on the game's memory read now (the game is paused), written back after. */
  const choose = async (what: "water" | "accept" | "refuse" | "walk" | "mark" | "close") => {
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
      setMeeting({ ...m, lines: [...m.lines, "The game's memory can't be read right now: nothing was changed."] });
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
    } else if (what === "mark") {
      e.stage = "done";
      lines.push(`You note where they lead: ${compass(e.heading)}, ${e.cells} cell${e.cells === 1 ? "" : "s"} away. The mini-map shows the way (the magenta ?).`);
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
  const foot = mem ? onFoot(mem) : false;
  const flying = mem ? !!(mem.u8(0x11c9) & 3) : false;
  const here = mem && p?.inside ? location(mem, p.location) : null;
  if (mem && map) map.mark(mem);
  const quests = mem && map && foot ? questMarks(mem, map, events.rules, eventState.current) : [];

  const overlay =
    meeting && props.overlayHost
      ? createPortal(
          <div className="game-meeting" data-testid="game-meeting" onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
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
                    👣 NOTE THE WAY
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
          </div>,
          props.overlayHost,
        )
      : null;

  const hudBox =
    mem && map && foot && props.overlayHost && !meeting
      ? createPortal(
          hud ? (
            <DesertMiniMap mem={mem} map={map} rev={snap!.rev} trail={trail.current} quests={quests} compact={{ onHide: () => setHud(false) }} />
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

  return (
    <div className="panel small" style={{ marginTop: 8 }} data-testid="game-live">
      {overlay}
      {hudBox}
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "baseline" }}>
        <b>Live</b>
        <span className="muted">(read from the running game: not in the original)</span>
        <span data-testid="game-live-status">
          {!link
            ? "this emulator has no live link"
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
          ) : foot ? (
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
      {mem && map && foot && (
        <div style={{ marginTop: 6, maxWidth: 352 }}>
          <DesertMiniMap mem={mem} map={map} rev={snap!.rev} trail={trail.current} quests={quests} />
        </div>
      )}
      {mem && !map && foot && <div className="muted">MAP.HSQ or TABLAT.BIN isn't in your game files: no mini-map.</div>}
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
