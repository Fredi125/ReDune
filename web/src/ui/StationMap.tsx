/**
 * Rooms tab → 🏚 Old station: its rooms as they lie to each other, drawn like
 * the Location map (RoomMiniMap.tsx): each with its picture as the station
 * shows it, its number, an HD badge once it's painted, the ways between them,
 * doors that open later dashed, and the ways out into the desert. The four
 * steps back from the door follow it, below the gate hall. A click leads to
 * the room's card.
 */

import { useState, type ReactElement } from "react";
import { DIR_DELTA, DIRS } from "../codecs/roomGraph";
import { opensLater, STATION_NEW_ROOMS, STATION_PLAN } from "../engine/stationLayout";
import { STATION_MAIN, STATION_SLOTS, type StationSlot, type StationSlotInfo } from "../game/hdStation";
import { CH, CW, GAP, MiniRoom, PAD, sidePoint, WayOut } from "./RoomMiniMap";

/** How much bigger than the Location map, with room for it. */
const ZOOM = 1.75;

interface Cell {
  id: string;
  num: string;
  name: string;
  where: string;
  slots: StationSlotInfo[];
  x: number;
  y: number;
}

const upper = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
const DOOR = STATION_PLAN[1];
const CELLS: Cell[] = [
  ...Object.entries(STATION_PLAN).map(([n, [x, y]]) => {
    // (the garden has three looks)
    const slots = STATION_SLOTS.filter((s) => s.room === +n && !s.step && (!s.later || "growing" in s.later));
    return { id: n, num: n, name: upper(slots[0].name.replace(/,.*/, "")), where: slots[0].where, slots, x, y };
  }),
  // (from the door you walk back into the desert: the steps run on to the right, where the plan has nothing)
  ...STATION_MAIN.filter((s) => s.step).map((s) => ({ id: `s${s.step}`, num: `S${s.step}`, name: s.name, where: s.where, slots: [s], x: DOOR[0] + s.step! - 1, y: DOOR[1] + 1 })),
];
const X0 = Math.min(...CELLS.map((c) => c.x));
const Y0 = Math.min(...CELLS.map((c) => c.y));
const W = PAD * 2 + (Math.max(...CELLS.map((c) => c.x)) - X0 + 1) * (CW + GAP) - GAP;
const H = PAD * 2 + (Math.max(...CELLS.map((c) => c.y)) - Y0 + 1) * (CH + GAP) - GAP;
const at = (c: { x: number; y: number }): [number, number] => [PAD + (c.x - X0) * (CW + GAP), PAD + (c.y - Y0) * (CH + GAP)];
const byRoom = new Map(CELLS.filter((c) => !c.slots[0].step).map((c) => [+c.id, c]));

/** The ways between the rooms, each once: which side they leave, shut at first, only one way. */
const WAYS = [...byRoom].flatMap(([room, c]) =>
  DIRS.flatMap((d, k) => {
    const to = STATION_NEW_ROOMS[room - 1][k + 1];
    const other = byRoom.get(to);
    if (!other || to === room) return [];
    const back = STATION_NEW_ROOMS[to - 1].slice(1).includes(room);
    return back && to < room ? [] : [{ room, to, d, a: at(c), b: at(other), shut: opensLater(room, to), oneWay: !back }];
  }),
);
/** The ways out into the desert (exits 0xFC–0xFF); the one from the door is where the steps are. */
const OUTS = [...byRoom].flatMap(([room, c]) => DIRS.flatMap((d, k) => (STATION_NEW_ROOMS[room - 1][k + 1] >= 0xfc && !(room === 1 && d === "down") ? [{ room, d, p: at(c) }] : [])));

export function StationMap(props: {
  painted: (slot: StationSlot) => boolean;
  /** What a room without a picture of its own shows instead, in words. */
  instead: (slot: StationSlotInfo) => string;
  thumbs: ReadonlyMap<StationSlot, string>;
  current: StationSlot | null;
  onPick: (slot: StationSlot) => void;
}) {
  const [over, setOver] = useState<string | null>(null);
  const done = (c: Cell) => c.slots.filter((s) => props.painted(s.slot));
  const cells = CELLS.map((c) => {
    const [x, y] = at(c);
    const n = done(c).length;
    const all = n === c.slots.length;
    const first = done(c)[0] ?? c.slots[0];
    return (
      <MiniRoom
        key={c.id}
        x={x}
        y={y}
        num={c.num}
        label={`${c.num}. ${c.name}`}
        title={`${c.num}. ${c.name}${all ? " — painted" : n ? ` — ${n} of its ${c.slots.length} pictures painted` : ""}`}
        thumb={props.thumbs.get(first.slot)}
        sel={c.slots.some((s) => s.slot === props.current)}
        hd={all ? "HD" : n ? `${n}/${c.slots.length}` : undefined}
        part={!all}
        faded={!n}
        testid={`station-plan-${c.id}`}
        // (what's still to paint first)
        onPick={() => props.onPick((c.slots.find((s) => !props.painted(s.slot)) ?? c.slots[0]).slot)}
        onOver={(v) => setOver((o) => (v ? c.id : o === c.id ? null : o))}
      />
    );
  });
  const lines: ReactElement[] = WAYS.map((w) => {
    const [x1, y1] = sidePoint(...w.a, w.d);
    const [dx, dy] = DIR_DELTA[w.d];
    const [x2, y2] = [x1 + dx * GAP, y1 + dy * GAP];
    return (
      <g key={`${w.room}-${w.to}`}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} className={w.shut ? "minimap-door locked" : "minimap-door"} data-way={`${w.room}-${w.to}`}>
          <title>{w.shut ? "A door that opens later" : w.oneWay ? "Only this way" : "Door"}</title>
        </line>
        {w.oneWay && <path d={`M${x2} ${y2} l${-dx * 5 - dy * 3} ${-dy * 5 - dx * 3} l${dy * 6} ${dx * 6} z`} className="minimap-arrow" />}
      </g>
    );
  });
  const steps = CELLS.filter((c) => c.slots[0].step);
  const info = CELLS.find((c) => c.id === over) ?? CELLS.find((c) => c.slots.some((s) => s.slot === props.current));
  return (
    <div data-testid="station-plan" style={{ marginTop: 10 }}>
      <div style={{ overflowX: "auto" }}>
        <svg className="minimap" viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", minWidth: W * 0.9, maxWidth: W * ZOOM }} role="group" aria-label="The station's rooms">
          {OUTS.map((o) => (
            <WayOut key={`${o.room}${o.d}`} x={o.p[0]} y={o.p[1]} d={o.d} />
          ))}
          {lines}
          <g className="minimap-out">
            <title>Back into the desert, step by step</title>
            {steps.map((c, i) => {
              const [x1, y1] = i ? sidePoint(...at(steps[i - 1]), "right") : sidePoint(...at(byRoom.get(1)!), "down");
              return <line key={c.id} x1={x1} y1={y1} x2={i ? x1 + GAP : x1} y2={i ? y1 : y1 + GAP} />;
            })}
          </g>
          {cells}
        </svg>
      </div>
      <div className="small muted" data-testid="station-plan-info" style={{ textAlign: "center", minHeight: "1.4em", marginTop: 4 }}>
        {info ? (
          <>
            <b style={{ color: "var(--text)" }}>
              {info.num}. {info.name}
            </b>{" "}
            · {info.where} · {done(info).length === info.slots.length ? "painted" : done(info).length ? `${done(info).length} of its ${info.slots.length} pictures painted` : props.instead(info.slots[0])}
          </>
        ) : (
          "HD: painted. Without it, a room takes another picture until you paint it. Dashed: a door that opens later. Click a room to get to its card."
        )}
      </div>
    </div>
  );
}
