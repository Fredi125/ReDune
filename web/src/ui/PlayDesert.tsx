/**
 * The Play tab's panel for the desert on foot: a mini-map around you (not in
 * the original: a help to find your way) with your trail since you left, the
 * place you came from (an arrow at the edge when it's off the map), the
 * places you know, and the meetings' quests (tracks you've seen, places you
 * sense); how long you can still walk, the profile's walking rules
 * (WORLD/DESERT.JSON: the original's, or longer walks) and its meetings
 * (WORLD/EVENTS.JSON).
 */
import { useEffect, useState } from "react";
import { type DesertRules, type DesertWalk, isOriginalDesert, MAX_CELLS_PER_STEP, MAX_COLLAPSE, ORIGINAL_DESERT } from "../engine/desert";
import { anyMeetingOn, EVENTS_PATH, type EventRules, type EventState, FIND_INFO, FIND_KINDS, questMarks, withEvent } from "../engine/encounters";
import { type FootMap, NOTHING_DONE, type QuestsDone } from "../engine/footMap";
import type { GameMemory } from "../engine/memory";
import type { WorldMap } from "../engine/travel";
import { DesertMiniMap } from "./DesertMiniMap";
import { FootMapView, QuestsNow } from "./FootMapView";
import { MAP_W } from "./desertMapView";

/** A radio or checkbox with its text beside it, wrapping beside it in the narrow panel. */
const CHOICE: React.CSSProperties = { display: "flex", gap: 6, alignItems: "flex-start", margin: "3px 0" };


export function DesertPanel(props: {
  mem: GameMemory;
  map: WorldMap;
  /** your map, one square a step (with the original's steps; else the cell mini-map) */
  foot?: FootMap | null;
  /** the quests you've done (with your map) */
  questsDone?: QuestsDone & { size?: number };
  /** forget the quests done */
  onForgetQuests?: () => void;
  rev: number;
  rules: DesertRules;
  problems: string[];
  /** steps since you left (DS:0x4735), and where they took you */
  walk: DesertWalk;
  onRules: (r: DesertRules) => void;
  events: EventRules;
  eventState: EventState;
  eventProblems: string[];
  onEvents: (r: EventRules) => void;
}) {
  const { mem, map, rev, rules } = props;
  const steps = props.walk.steps;
  const quests = questMarks(mem, map, props.events, props.eventState);

  const end = rules.collapseAfter;
  const left = end === null ? null : end - steps;
  const nextSun = end === null ? null : [end - 48, end - 32, end - 16, end].find((n) => n > steps && n > 0) ?? null;

  return (
    <div className="panel small" data-testid="desert-panel" style={{ width: MAP_W + 24, boxSizing: "border-box" }}>
      {props.foot ? (
        <>
          <FootMapView fm={props.foot} rev={rev} meetingsOn={anyMeetingOn(props.events)} />
          {anyMeetingOn(props.events) && <QuestsNow mem={mem} rules={props.events.quests} done={props.questsDone ?? NOTHING_DONE} map={map} onForget={props.onForgetQuests} />}
        </>
      ) : (
        <DesertMiniMap
          mem={mem}
          map={map}
          rev={rev}
          trail={props.walk.trail}
          quests={quests}
          fromNote={isOriginalDesert(rules) && steps > 0 && <span className="muted"> (as in the original, your steps stay inside its cell)</span>}
        />
      )}
      <div style={{ marginTop: 6 }} data-testid="desert-steps">
        {steps} step{steps === 1 ? "" : "s"} since you left
        {left !== null && nextSun !== null && (
          <span className="muted">
            {" "}
            · {nextSun === end ? `you collapse at step ${end}` : `the sun at step ${nextSun}, you collapse at step ${end}`}
          </span>
        )}
        {end === null && <span className="muted"> · you never collapse (your profile's rules)</span>}
      </div>
      <DesertRulesEditor rules={rules} onRules={props.onRules} />
      <EventsEditor events={props.events} onEvents={props.onEvents} />
      {[...props.problems, ...props.eventProblems].map((p, i) => (
        <div key={i} style={{ color: "var(--red)" }}>
          {p}
        </div>
      ))}
    </div>
  );
}

/** WORLD/DESERT.JSON: the original's walking, or longer walks (rebuilt game only). */
function DesertRulesEditor({ rules, onRules }: { rules: DesertRules; onRules: (r: DesertRules) => void }) {
  const original = isOriginalDesert(rules);
  const [cells, setCells] = useState(String(rules.cellsPerStep || 1));
  const [end, setEnd] = useState(String(rules.collapseAfter ?? 400));
  useEffect(() => {
    setCells(String(rules.cellsPerStep || 1));
    setEnd(String(rules.collapseAfter ?? 400));
  }, [rules.cellsPerStep, rules.collapseAfter]);
  const commit = (patch: Partial<DesertRules>) => onRules({ ...rules, ...patch });
  const num = (s: string, lo: number, hi: number) => {
    const n = Math.round(+s);
    return Number.isFinite(n) && n >= lo && n <= hi ? n : null;
  };
  const enter = (e: React.KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && e.currentTarget.blur();
  return (
    <div style={{ marginTop: 8, borderTop: "1px solid var(--line)", paddingTop: 6 }} data-testid="desert-rules">
      <div>
        <b>Walking</b> <span className="muted">(saved in your profile as WORLD/DESERT.JSON)</span>
      </div>
      <label style={CHOICE}>
        <input type="radio" checked={original} onChange={(e) => (e.currentTarget.blur(), onRules({ ...ORIGINAL_DESERT }))} data-testid="desert-original" />
        as in the original: a step barely moves you, you collapse after 68
      </label>
      <label style={CHOICE}>
        <input type="radio" checked={!original} onChange={(e) => (e.currentTarget.blur(), !original || onRules({ cellsPerStep: 1, collapseAfter: 400 }))} data-testid="desert-longer" />
        longer walks (rebuilt game only)
      </label>
      {!original && (
        <div className="row" style={{ gap: 6, flexWrap: "wrap", marginLeft: 18 }}>
          <input
            type="number"
            min={1}
            max={MAX_CELLS_PER_STEP}
            value={cells}
            style={{ width: 48 }}
            data-testid="desert-cells"
            onChange={(e) => setCells(e.target.value)}
            onKeyDown={enter}
            onBlur={() => {
              const n = num(cells, 1, MAX_CELLS_PER_STEP);
              if (n === null) setCells(String(rules.cellsPerStep || 1));
              else if (n !== rules.cellsPerStep) commit({ cellsPerStep: n });
            }}
          />
          <span>map cell{cells === "1" ? "" : "s"} a step, you collapse after</span>
          <input
            type="number"
            min={1}
            max={MAX_COLLAPSE}
            value={end}
            disabled={rules.collapseAfter === null}
            style={{ width: 64 }}
            data-testid="desert-collapse"
            onChange={(e) => setEnd(e.target.value)}
            onKeyDown={enter}
            onBlur={() => {
              const n = num(end, 1, MAX_COLLAPSE);
              if (n === null) setEnd(String(rules.collapseAfter ?? 400));
              else if (n !== rules.collapseAfter) commit({ collapseAfter: n });
            }}
          />
          <span>steps</span>
          <label className="row" style={{ gap: 4 }}>
            <input type="checkbox" checked={rules.collapseAfter === null} onChange={(e) => (e.currentTarget.blur(), commit({ collapseAfter: e.target.checked ? null : num(end, 1, MAX_COLLAPSE) ?? 400 }))} />
            never
          </label>
        </div>
      )}
    </div>
  );
}

/** WORLD/EVENTS.JSON: who you may meet out there (the Play tab, and the Game tab through the game's memory). */
export function EventsEditor({ events, onEvents, where = "play" }: { events: EventRules; onEvents: (r: EventRules) => void; where?: "play" | "game" }) {
  const often = (r: { chance: number; after: number; everyHours: number }) => {
    if (where === "game") return `at most once every ${r.everyHours} hours${r.everyHours === 16 ? " (a day)" : ""}`;
    const oneIn = r.chance > 0 ? Math.round(1 / r.chance) : null;
    return `${oneIn === 1 ? "every step" : oneIn ? `about 1 step in ${oneIn}` : "never (chance 0)"}, from step ${r.after} out, at most once every ${r.everyHours} hours${r.everyHours === 16 ? " (a day)" : ""}`;
  };
  const s = events.strayFremen;
  const t = events.tracks;
  const q = events.quests;
  const span = (r: [number, number]) => (r[0] === r[1] ? `${r[0]}` : `${r[0]}–${r[1]}`);
  const pathNote =
    anyMeetingOn(events) ? (
      <div className="muted" style={{ marginTop: 2 }} data-testid="event-paths">
        {where === "play" ? "With the original's steps they're quests: " : "They're quests: "}
        {q.sietches >= 1 ? "every sietch has them" : `${Math.round(q.sietches * 100)}% of the sietches have them`}, a new one every {span(q.every)} days (it waits until
        you've done it). Its path starts at B, at most {q.near} square{q.near === 1 ? "" : "s"} from the sietch, and runs {span(q.length)} steps to the meeting at Q.
        {where === "play" ? " With longer walks they come by chance, as below." : ""} All of them come only once you have stillsuits (chapter 0x04), and
        the map hints at what's near (B and the path's next square when you're next to them) only once Paul's powers let him reach sietches from afar; B
        from afar only after the Water of Life. A path goes one way: cutting across a bend loses the trail until you're back at B.
      </div>
    ) : null;
  return (
    <div style={{ marginTop: 8, borderTop: "1px solid var(--line)", paddingTop: 6 }} data-testid="desert-events">
      <div>
        <b>Meetings</b>{" "}
        <span className="muted">
          ({where === "game" ? "not in the original: added through its memory" : "not in the original"}, saved in your profile as {EVENTS_PATH})
        </span>
      </div>
      <label style={CHOICE}>
        <input
          type="checkbox"
          checked={s.on}
          data-testid="event-stray-fremen"
          onChange={(e) => (e.currentTarget.blur(), onEvents(withEvent(events, "strayFremen", e.currentTarget.checked)))}
        />
        stray Fremen in need: give them water and {s.troops[0]}–{s.troops[1]} join your nearest Fremen troop
      </label>
      {s.on && (
        <div className="muted" style={{ marginLeft: 18 }}>
          {often(s)}
        </div>
      )}
      <label style={CHOICE}>
        <input type="checkbox" checked={t.on} data-testid="event-tracks" onChange={(e) => (e.currentTarget.blur(), onEvents(withEvent(events, "tracks", e.currentTarget.checked)))} />
        tracks in the sand: they lead to a place not on your map yet, up to {t.range} cells away (once its chapter has come)
      </label>
      {t.on && (
        <div className="muted" style={{ marginLeft: 18 }}>
          {often(t)}
          {where === "play" ? `; following them takes ${t.hoursPerCell === 0.25 ? "a quarter of an hour" : `${t.hoursPerCell} hours`} a cell` : "; from a dune you see where they lead, and it goes on your map"}
          {t.sense > 0 && where === "play" ? `; the mini-map senses such a place ${t.sense} cell${t.sense === 1 ? "" : "s"} away` : ""}
        </div>
      )}
      {FIND_KINDS.map((k) => (
        <label key={k} style={CHOICE}>
          <input
            type="checkbox"
            checked={events[k].on}
            data-testid={`event-${k}`}
            onChange={(e) => (e.currentTarget.blur(), onEvents(withEvent(events, k, e.currentTarget.checked)))}
          />
          {FIND_INFO[k].label(events[k])}
          {where === "play" ? (k === "botanists" ? " (with the original's steps: F on your map)" : " (quests only)") : ""}
        </label>
      ))}
      {pathNote}
    </div>
  );
}
