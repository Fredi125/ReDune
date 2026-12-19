/**
 * The Play tab's panel for the desert on foot: a mini-map around you with the
 * nearest places (not in the original: a help to find your way back), how
 * long you can still walk, the profile's walking rules (WORLD/DESERT.JSON:
 * the original's, or longer walks) and its meetings (WORLD/EVENTS.JSON).
 */
import { useEffect, useRef, useState } from "react";
import { planetColor } from "../codecs/map";
import {
  compass,
  type DesertRules,
  isOriginalDesert,
  MAX_CELLS_PER_STEP,
  MAX_COLLAPSE,
  nearestPlaces,
  ORIGINAL_DESERT,
} from "../engine/desert";
import { EVENTS_PATH, type EventRules, withStrayFremen } from "../engine/encounters";
import type { GameMemory } from "../engine/memory";
import type { WorldMap } from "../engine/travel";
import { locations } from "../engine/world";
import { kindOf } from "./PlayMap";

/** A radio or checkbox with its text beside it, wrapping beside it in the narrow panel. */
const CHOICE: React.CSSProperties = { display: "flex", gap: 6, alignItems: "flex-start", margin: "3px 0" };

const COLS = 41;
const ROWS = 21;
const PX = 8;
const s8 = (v: number) => ((v & 0xff) << 24) >> 24;

export function DesertPanel(props: {
  mem: GameMemory;
  map: WorldMap;
  rev: number;
  rules: DesertRules;
  problems: string[];
  /** steps since you left (DS:0x4735) */
  steps: number;
  onRules: (r: DesertRules) => void;
  events: EventRules;
  eventProblems: string[];
  onEvents: (r: EventRules) => void;
}) {
  const { mem, map, rev, rules } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const near = nearestPlaces(mem, map, 3);

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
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
    // you: your cell, and where in it (the longitude within the cell, the latitude fraction)
    const len = map.rowLength(lat);
    const exact = (lon * len) / 0x10000;
    const { column } = map.locate(lon, lat);
    const off = exact - column;
    const youX = ((COLS >> 1) + 0.5 + off) * PX;
    const youY = (lat - top + 0.5 + ((bx >> 8) & 0xff) / 256) * PX;
    // the way to the nearest place
    const first = near[0];
    const spot = (cell: number) => {
      const i = where.get(cell);
      return i === undefined ? null : ([(i % COLS) * PX + PX / 2, Math.floor(i / COLS) * PX + PX / 2] as const);
    };
    if (first) {
      const s = spot(mem.u16(first.place.ds + 6));
      if (s) {
        g.strokeStyle = "#fff";
        g.setLineDash([3, 3]);
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(youX, youY);
        g.lineTo(s[0], s[1]);
        g.stroke();
        g.setLineDash([]);
      }
    }
    for (const l of locations(mem)) {
      if (l.status & 0x80) continue;
      const s = spot(mem.u16(l.ds + 6));
      if (!s) continue;
      g.fillStyle = kindOf(l).color;
      g.strokeStyle = "#000";
      g.lineWidth = 1.5;
      g.beginPath();
      g.arc(s[0], s[1], PX / 2 + 1, 0, Math.PI * 2);
      g.fill();
      g.stroke();
    }
    g.fillStyle = "#fff";
    g.strokeStyle = "#000";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(youX, youY, 3.5, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }, [mem, map, rev, near]);

  const end = rules.collapseAfter;
  const left = end === null ? null : end - props.steps;
  const nextSun = end === null ? null : [end - 48, end - 32, end - 16, end].find((n) => n > props.steps && n > 0) ?? null;

  return (
    <div className="panel small" data-testid="desert-panel" style={{ width: COLS * PX + 24, boxSizing: "border-box" }}>
      <div className="row" style={{ gap: 6, marginBottom: 4 }}>
        <b>Around you</b>
        <span className="muted">(not in the original: to find your way back)</span>
      </div>
      <canvas ref={canvas} width={COLS * PX} height={ROWS * PX} data-testid="desert-minimap" style={{ display: "block", imageRendering: "pixelated" }} />
      <div style={{ marginTop: 6 }} data-testid="desert-nearest">
        {near.map((n) => (
          <div key={n.place.n}>
            <span style={{ color: kindOf(n.place).color }}>●</span> {n.place.name}:{" "}
            {n.cells === 0 ? "right here" : `${n.cells} cell${n.cells === 1 ? "" : "s"} ${compass(n.heading)}`}
          </div>
        ))}
      </div>
      <div style={{ marginTop: 6 }} data-testid="desert-steps">
        {props.steps} step{props.steps === 1 ? "" : "s"} since you left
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
  const s = events.strayFremen;
  const oneIn = s.chance > 0 ? Math.round(1 / s.chance) : null;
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
          onChange={(e) => (e.currentTarget.blur(), onEvents(withStrayFremen(events, e.currentTarget.checked)))}
        />
        stray Fremen in need: give them water and {s.troops[0]}–{s.troops[1]} join your nearest Fremen troop
      </label>
      {s.on && (
        <div className="muted" style={{ marginLeft: 18 }}>
          {oneIn === 1 ? "every step" : oneIn ? `about 1 step in ${oneIn}` : "never (chance 0)"}, from step {s.after} out, at most once every {s.everyHours} hours
          {s.everyHours === 16 ? " (a day)" : ""}
        </div>
      )}
    </div>
  );
}
