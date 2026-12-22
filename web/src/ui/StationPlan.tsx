/**
 * The old station's floor plan as you know it (engine/stationLayout.ts
 * `stationPlan`), once the plan from the records office is in your hands: the
 * rooms you've been in (brighter with their lamps on), the ways you've seen
 * and not taken, the shut doors.
 * Over the game's picture in both tabs, folded away with a click. What's
 * behind it can still be pointed at and clicked (`under`): the plan passes
 * it on, and fades while there's something there.
 */
import { useMemo } from "react";
import type { GameMemory } from "../engine/memory";
import { hasPlan, ROOM_NAMES, stationRoom } from "../engine/station";
import { roomLit } from "../engine/stationBoard";
import { isDeepRoom, STATION_PLAN, stationPlan } from "../engine/stationLayout";

/** A room's size, and from one to the next. */
const W = 20;
const H = 13;
const DX = 27;
const DY = 20;

export function StationPlan(props: { mem: GameMemory; rev: unknown; open: boolean; onOpen: (v: boolean) => void; at?: { left: number; top: number }; under?: { move: (e: React.MouseEvent) => void; click: (e: React.MouseEvent) => void; leave: () => void; /** there's something at the pointer */ over: boolean } }) {
  const { mem, open, onOpen, under } = props;
  const here = stationRoom(mem);
  const plan = useMemo(() => (here !== null && hasPlan(mem) ? stationPlan(mem) : null), [mem, props.rev, here]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!plan || here === null) return null;
  const stop = {
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onMouseDown: (e: React.MouseEvent) => e.preventDefault(),
  };
  if (!open)
    return (
      <button
        className="station-plan-show"
        style={props.at}
        data-testid="station-plan-show"
        title="Show the plan of the station"
        {...stop}
        onClick={(e) => {
          e.stopPropagation();
          onOpen(true);
        }}
      >
        ▦ plan
      </button>
    );
  const xs = plan.rooms.map((r) => r.x);
  const ys = plan.rooms.map((r) => r.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // (a margin wide enough for a door on every side)
  const [w, h] = [(x1 - x0) * DX + W + 16, (y1 - y0) * DY + H + 16];
  const at = (x: number, y: number) => ({ x: (x - x0) * DX + 8 + W / 2, y: (y - y0) * DY + 8 + H / 2 });
  const name = (n: number) => (ROOM_NAMES[n] ?? "").replace(/^(the|a) /, "");
  return (
    <div
      className="station-plan"
      data-testid="station-plan-view"
      style={{ ...props.at, ...(under?.over ? { opacity: 0.4, cursor: "pointer" } : null) }}
      {...stop}
      onMouseMove={under?.move}
      onMouseLeave={under?.leave}
      onClick={(e) => {
        e.stopPropagation();
        under?.click(e);
      }}
    >
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ display: "block", maxWidth: "100%" }}>
        {plan.ways.map((way) => {
          const [ax, ay] = STATION_PLAN[way.from];
          const [bx, by] = STATION_PLAN[way.to];
          const a = at(ax, ay);
          const [sx, sy] = [Math.sign(bx - ax), Math.sign(by - ay)];
          // from the edge of one room to the edge of the other; a shut door only a bar at the edge
          const p = { x: a.x + (sx * W) / 2, y: a.y + (sy * H) / 2 };
          const q = { x: a.x + sx * (DX - W / 2), y: a.y + sy * (DY - H / 2) };
          if (way.shut)
            return (
              <line key={`${way.from}-${way.to}`} data-testid={`plan-door-${way.from}-${way.to}`} x1={p.x + sx * 2 - sy * 4} y1={p.y + sy * 2 - sx * 4} x2={p.x + sx * 2 + sy * 4} y2={p.y + sy * 2 + sx * 4} stroke="#d2603a" strokeWidth={2}>
                <title>a shut door</title>
              </line>
            );
          return (
            <g key={`${way.from}-${way.to}`}>
              <line x1={p.x} y1={p.y} x2={q.x} y2={q.y} stroke="#b08a4a" strokeWidth={3} />
              {way.oneWay && <path d={`M ${q.x - sy * 4 - sx * 5} ${q.y - sx * 4 - sy * 5} L ${q.x} ${q.y} L ${q.x + sy * 4 - sx * 5} ${q.y + sx * 4 - sy * 5}`} fill="none" stroke="#ffd27a" strokeWidth={1.5} />}
            </g>
          );
        })}
        {plan.rooms.map((r) => {
          const c = at(r.x, r.y);
          const you = r.room === here;
          const lit = r.been && roomLit(mem, r.room) === true;
          return (
            <g key={r.room} data-testid={`plan-room-${r.room}`} data-been={r.been ? "yes" : "no"} data-lit={lit ? "yes" : "no"}>
              <title>{you ? `you: ${name(r.room)}` : r.been ? `${name(r.room)}${lit ? ", its lamps on" : ""}` : "you haven't been here"}</title>
              <rect
                x={c.x - W / 2}
                y={c.y - H / 2}
                width={W}
                height={H}
                rx={1.5}
                fill={!r.been ? "#1b140c" : r.room === 1 ? "#d9b46a" : isDeepRoom(r.room) ? (lit ? "#8fc3dc" : "#4f6b7d") : lit ? "#c9853a" : "#7c4a2c"}
                stroke={you ? "#fff" : r.been ? "#c99a5a" : "#8a6a3a"}
                strokeWidth={you ? 2 : 1}
                strokeDasharray={r.been ? undefined : "2 2"}
              />
              {!r.been && (
                <text x={c.x} y={c.y + 3.5} textAnchor="middle" fontSize={10} fill="#c9a058">
                  ?
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="station-plan-foot">
        <span data-testid="station-plan-here">{name(here)}</span>
        <button
          className="station-plan-hide"
          title="Fold the plan away"
          onClick={(e) => {
            e.stopPropagation();
            onOpen(false);
          }}
        >
          –
        </button>
      </div>
    </div>
  );
}

const KEY = "redune.station.plan";
/** Whether the plan is open, kept in this browser. */
export const planOpen = (): boolean => {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
};
export const keepPlanOpen = (v: boolean): void => {
  try {
    localStorage.setItem(KEY, v ? "1" : "0");
  } catch {
    /* private window */
  }
};
