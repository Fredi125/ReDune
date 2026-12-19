/**
 * The Play tab's panel for the desert on foot: a mini-map around you (not in
 * the original: a help to find your way) with your trail since you left, the
 * place you came from (an arrow at the edge when it's off the map), the
 * places you know, and the meetings' quests (tracks you've seen, places you
 * sense); how long you can still walk, the profile's walking rules
 * (WORLD/DESERT.JSON: the original's, or longer walks) and its meetings
 * (WORLD/EVENTS.JSON).
 */
import { useEffect, useRef, useState } from "react";
import { planetColor } from "../codecs/map";
import {
  cellsTo,
  compass,
  type DesertRules,
  type DesertWalk,
  isOriginalDesert,
  MAX_CELLS_PER_STEP,
  MAX_COLLAPSE,
  nearestPlaces,
  ORIGINAL_DESERT,
  position,
} from "../engine/desert";
import { EVENTS_PATH, type EventRules, type EventState, questMarks, withEvent } from "../engine/encounters";
import type { GameMemory } from "../engine/memory";
import { headingTo, type WorldMap } from "../engine/travel";
import { location, locations, LOCATION_BASE, LOCATION_SIZE, type LocationRec } from "../engine/world";
import { kindOf } from "./PlayMap";

/** A radio or checkbox with its text beside it, wrapping beside it in the narrow panel. */
const CHOICE: React.CSSProperties = { display: "flex", gap: 6, alignItems: "flex-start", margin: "3px 0" };

const COLS = 41;
const ROWS = 21;
const PX = 8;
const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

/** The mini-map's colours: your trail, steps towards a quest, a quest's cell. */
export const TRAIL = "#ffffff";
export const TO_QUEST = "#ffe14d";
export const QUEST = "#ff5fd2";

/** The place you left (DS:0x1150). */
function cameFrom(mem: GameMemory): LocationRec | null {
  const di = mem.u16(0x1150);
  const n = (di - LOCATION_BASE) / LOCATION_SIZE;
  return di && Number.isInteger(n) ? location(mem, n) : null;
}

export function DesertPanel(props: {
  mem: GameMemory;
  map: WorldMap;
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = nearestPlaces(mem, map, 3);
  const quests = questMarks(mem, map, props.events, props.eventState);
  const from = cameFrom(mem);
  const here = position(mem);
  const back = from ? { cells: cellsTo(mem, map, from, here.lon, here.lat), heading: headingTo(here.lon, here.lat, mem.u16(from.ds + 2), s16(mem.u16(from.ds + 4))) } : null;

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    const W = COLS * PX;
    const H = ROWS * PX;
    g.clearRect(0, 0, W, H);
    const lon = mem.u16(4);
    const bx = mem.u16(6);
    const lat = s8(bx);
    const cells = map.area(lon, lat, ROWS, COLS);
    const top = Math.max(-98, lat - (ROWS >> 1));
    const where = new Map<number, number>();
    cells.forEach((q, i) => {
      where.set(q.cell, i);
      const [r, gr, b] = planetColor(q.value & ~0x40);
      g.fillStyle = `rgb(${r},${gr},${b})`;
      g.fillRect((i % COLS) * PX, Math.floor(i / COLS) * PX, PX, PX);
    });
    /** A position (DS:4 longitude, DS:6 latitude row | fraction << 8) on the mini-map, also off it. */
    const at = (dx: number, b: number): [number, number] => {
      const row = s8(b);
      const len = map.rowLength(row);
      let d = (dx * len) / 0x10000 - map.locate(lon, row).column;
      d = ((((d + len / 2) % len) + len) % len) - len / 2;
      return [((COLS >> 1) + 0.5 + d) * PX, (row - top + 0.5 + ((b >> 8) & 0xff) / 256) * PX];
    };
    const placeAt = (l: LocationRec) => {
      const i = where.get(mem.u16(l.ds + 6));
      return i === undefined ? at(mem.u16(l.ds + 2), mem.u16(l.ds + 4) & 0xff) : ([(i % COLS) * PX + PX / 2, Math.floor(i / COLS) * PX + PX / 2] as [number, number]);
    };
    const inside = ([x, y]: [number, number]) => x >= 0 && y >= 0 && x < W && y < H;
    const you = at(lon, bx);
    /** An arrow on the edge towards a point off the map. */
    const edge = (p: [number, number], color: string) => {
      const dx = p[0] - you[0];
      const dy = p[1] - you[1];
      const m = 7;
      const k = Math.min(dx ? Math.abs((dx > 0 ? W - m - you[0] : you[0] - m) / dx) : Infinity, dy ? Math.abs((dy > 0 ? H - m - you[1] : you[1] - m) / dy) : Infinity);
      const ex = you[0] + dx * k;
      const ey = you[1] + dy * k;
      const a = Math.atan2(dy, dx);
      g.fillStyle = color;
      g.strokeStyle = "#000";
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(ex + Math.cos(a) * 6, ey + Math.sin(a) * 6);
      g.lineTo(ex + Math.cos(a + 2.4) * 6, ey + Math.sin(a + 2.4) * 6);
      g.lineTo(ex + Math.cos(a - 2.4) * 6, ey + Math.sin(a - 2.4) * 6);
      g.closePath();
      g.fill();
      g.stroke();
    };
    const line = (a: [number, number], b: [number, number], color: string, dash: number[], width: number) => {
      g.strokeStyle = color;
      g.setLineDash(dash);
      g.lineWidth = width;
      g.beginPath();
      g.moveTo(a[0], a[1]);
      g.lineTo(b[0], b[1]);
      g.stroke();
      g.setLineDash([]);
    };
    // the way to the nearest place
    const first = near[0];
    if (first) {
      const s = placeAt(first.place);
      if (inside(s)) line(you, s, "rgba(255,255,255,0.7)", [3, 3], 1);
    }
    // the tracks you've seen: where you found them → where they lead
    const targets = quests.map((q) => ({ q, p: placeAt(q.place) }));
    for (const { q, p } of targets) if (q.tracks) line(at(q.tracks.dx, q.tracks.bx), p, TO_QUEST, [4, 3], 1.5);
    // your trail: white, and yellow where a step went towards a quest
    const trail = [...props.walk.trail.map((t) => at(t.dx, t.bx)), you];
    g.lineCap = "round";
    for (let i = 1; i < trail.length; i++) {
      const [a, b] = [trail[i - 1], trail[i]];
      const vx = b[0] - a[0];
      const vy = b[1] - a[1];
      const len = Math.hypot(vx, vy);
      if (len < 0.01) continue;
      const toward = targets.some(({ p }) => {
        const wx = p[0] - a[0];
        const wy = p[1] - a[1];
        const wl = Math.hypot(wx, wy);
        return wl > 0 && (vx * wx + vy * wy) / (len * wl) >= Math.SQRT1_2;
      });
      line(a, b, toward ? TO_QUEST : TRAIL, [], 2);
    }
    g.lineCap = "butt";
    // the places you know; the one you came from ringed
    for (const l of locations(mem)) {
      if (l.status & 0x80) continue;
      const s = placeAt(l);
      if (!inside(s)) continue;
      g.fillStyle = kindOf(l).color;
      g.strokeStyle = "#000";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(s[0], s[1], PX / 2 + 1, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    // the quests' cells
    for (const { q, p } of targets) {
      if (!inside(p)) {
        if (q.tracks) edge(p, QUEST);
        continue;
      }
      g.strokeStyle = QUEST;
      g.lineWidth = 2;
      g.setLineDash(q.tracks ? [] : [2, 2]);
      g.strokeRect(p[0] - PX / 2 - 1, p[1] - PX / 2 - 1, PX + 2, PX + 2);
      g.setLineDash([]);
      g.fillStyle = QUEST;
      g.font = "bold 9px monospace";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("?", p[0], p[1] + 0.5);
    }
    if (from) {
      const s = placeAt(from);
      if (inside(s)) {
        g.strokeStyle = TRAIL;
        g.lineWidth = 2;
        g.beginPath();
        g.arc(s[0], s[1], PX / 2 + 4, 0, Math.PI * 2);
        g.stroke();
      } else edge(s, kindOf(from).color);
    }
    g.fillStyle = "#fff";
    g.strokeStyle = "#000";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(you[0], you[1], 3.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }, [mem, map, rev, near, quests, from, props.walk]);

  const end = rules.collapseAfter;
  const left = end === null ? null : end - steps;
  const nextSun = end === null ? null : [end - 48, end - 32, end - 16, end].find((n) => n > steps && n > 0) ?? null;

  return (
    <div className="panel small" data-testid="desert-panel" style={{ width: COLS * PX + 24, boxSizing: "border-box" }}>
      <div className="row" style={{ gap: 6, marginBottom: 4 }}>
        <b>Around you</b>
        <span className="muted">(not in the original: to find your way back)</span>
      </div>
      <canvas ref={canvas} width={COLS * PX} height={ROWS * PX} data-testid="desert-minimap" style={{ display: "block", imageRendering: "pixelated" }} />
      <div className="row muted" style={{ gap: 10, flexWrap: "wrap", marginTop: 4 }} data-testid="desert-legend">
        <span>
          <span style={{ color: TRAIL }}>━</span> your steps
        </span>
        <span>
          <span style={{ color: TO_QUEST }}>━</span> towards a quest
        </span>
        <span>
          <span style={{ color: QUEST }}>▢?</span> a quest
        </span>
        <span>◯ where you came from</span>
      </div>
      {from && back && (
        <div style={{ marginTop: 6 }} data-testid="desert-from">
          <span style={{ color: kindOf(from).color }}>◉</span> you came from <b>{from.name}</b>:{" "}
          {back.cells === 0 ? "right here" : `${back.cells} cell${back.cells === 1 ? "" : "s"} ${compass(back.heading)}`}
          {isOriginalDesert(rules) && steps > 0 && <span className="muted"> (as in the original, your steps stay inside its cell)</span>}
        </div>
      )}
      {quests.length > 0 && (
        <div style={{ marginTop: 4 }} data-testid="desert-quests">
          {quests.map((q) => (
            <div key={q.place.n}>
              <span style={{ color: QUEST }}>?</span>{" "}
              {q.tracks ? "the tracks you found lead" : "you sense something"}{" "}
              {q.cells === 0 ? "right here" : `${compass(q.heading)}, ${q.cells} cell${q.cells === 1 ? "" : "s"} away`}
            </div>
          ))}
        </div>
      )}
      <div style={{ marginTop: 6 }} data-testid="desert-nearest">
        {near.map((n) => (
          <div key={n.place.n}>
            <span style={{ color: kindOf(n.place).color }}>●</span> {n.place.name}:{" "}
            {n.cells === 0 ? "right here" : `${n.cells} cell${n.cells === 1 ? "" : "s"} ${compass(n.heading)}`}
          </div>
        ))}
      </div>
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

/** WORLD/EVENTS.JSON: who you may meet out there (rebuilt game only). */
function EventsEditor({ events, onEvents }: { events: EventRules; onEvents: (r: EventRules) => void }) {
  const often = (r: { chance: number; after: number; everyHours: number }) => {
    const oneIn = r.chance > 0 ? Math.round(1 / r.chance) : null;
    return `${oneIn === 1 ? "every step" : oneIn ? `about 1 step in ${oneIn}` : "never (chance 0)"}, from step ${r.after} out, at most once every ${r.everyHours} hours${r.everyHours === 16 ? " (a day)" : ""}`;
  };
  const s = events.strayFremen;
  const t = events.tracks;
  return (
    <div style={{ marginTop: 8, borderTop: "1px solid var(--line)", paddingTop: 6 }} data-testid="desert-events">
      <div>
        <b>Meetings</b> <span className="muted">(rebuilt game only, saved in your profile as {EVENTS_PATH})</span>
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
          {often(t)}; following them takes {t.hoursPerCell === 0.25 ? "a quarter of an hour" : `${t.hoursPerCell} hours`} a cell
          {t.sense > 0 ? `; the mini-map senses such a place ${t.sense} cell${t.sense === 1 ? "" : "s"} away` : ""}
        </div>
      )}
    </div>
  );
}
