import { useMemo, type ReactElement } from "react";
import { DIR_DELTA, DIRS, mapLayout, roomName, type Dir, type Layout, type Room } from "../codecs/roomGraph";

const CW = 50; // cell (thumbnail) size, 320×152 room area
const CH = 24;
const GAP = 13;
const PAD = 12;

/** Where a line leaves a cell's side, toward a direction. */
function sidePoint(x: number, y: number, d: Dir): [number, number] {
  const cx = x + CW / 2;
  const cy = y + CH / 2;
  if (d === "up") return [cx, y];
  if (d === "down") return [cx, y + CH];
  if (d === "left") return [x, cy];
  return [x + CW, cy];
}

/**
 * Mini map of one location: every room in its place on a grid (walked from
 * the game's exit table), doors between them, doors the story opens later
 * dashed, and the ways out into the desert. Click a room to open it.
 */
export function RoomMiniMap(props: {
  layout: Layout;
  current: number | null;
  thumbs: Map<number, string>;
  /** Rooms with an HD picture in the active profile. */
  hd?: Set<number>;
  onPick: (room: number) => void;
}) {
  const { layout, current, thumbs, hd, onPick } = props;
  const pos = useMemo(() => mapLayout(layout.rooms), [layout]);
  const pts = [...pos.values()];
  const minX = Math.min(...pts.map((p) => p[0]));
  const minY = Math.min(...pts.map((p) => p[1]));
  const cols = Math.max(...pts.map((p) => p[0])) - minX + 1;
  const rows = Math.max(...pts.map((p) => p[1])) - minY + 1;
  const W = PAD * 2 + cols * CW + (cols - 1) * GAP;
  const H = PAD * 2 + rows * CH + (rows - 1) * GAP;
  const at = (room: number): [number, number] => {
    const [gx, gy] = pos.get(room)!;
    return [PAD + (gx - minX) * (CW + GAP), PAD + (gy - minY) * (CH + GAP)];
  };

  const lines: ReactElement[] = [];
  for (const r of layout.rooms) {
    const [x, y] = at(r.room);
    for (const d of DIRS) {
      const e = r.exits[d];
      if (e.kind === "outside") {
        const [sx, sy] = sidePoint(x, y, d);
        const [dx, dy] = DIR_DELTA[d];
        lines.push(
          <g key={`${r.room}${d}`} className="minimap-out">
            <title>Walk out into the desert</title>
            <line x1={sx} y1={sy} x2={sx + dx * (PAD - 3)} y2={sy + dy * (PAD - 3)} />
            <circle cx={sx + dx * (PAD - 2)} cy={sy + dy * (PAD - 2)} r={1.6} />
          </g>,
        );
        continue;
      }
      if (e.kind !== "room" || !pos.has(e.room)) continue;
      // Each door is listed from both sides; draw it once.
      const back = layout.rooms[e.room - 1]?.exits;
      const twin = back && DIRS.find((b) => back[b].kind === "room" && (back[b] as { room: number }).room === r.room);
      if (twin && e.room < r.room) continue;
      const [tx, ty] = at(e.room);
      const [x1, y1] = sidePoint(x, y, d);
      const [x2, y2] = sidePoint(tx, ty, twin ?? d);
      const locked = e.locked || (twin ? (back![twin] as { locked: boolean }).locked : false);
      lines.push(
        <line key={`${r.room}${d}`} x1={x1} y1={y1} x2={x2} y2={y2} className={locked ? "minimap-door locked" : "minimap-door"}>
          <title>{locked ? "A door the story opens later" : "Door"}</title>
        </line>,
      );
    }
  }

  const cell = (r: Room) => {
    const [x, y] = at(r.room);
    const name = roomName(layout, r);
    const sel = r.room === current;
    const thumb = thumbs.get(r.room);
    return (
      <g
        key={r.room}
        className={"minimap-room" + (sel ? " sel" : "")}
        onClick={() => onPick(r.room)}
        role="button"
        tabIndex={0}
        aria-label={`Room ${r.room}: ${name}`}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && onPick(r.room)}
      >
        <title>{`${r.room}. ${name} — section #${r.salSection}${r.sheet ? `, ${r.sheet}` : ""}${r.variants.length ? `, ${r.variants.length + 1} looks` : ""}${hd?.has(r.room) ? " — has an HD picture" : ""}`}</title>
        <rect x={x} y={y} width={CW} height={CH} rx={2} className="minimap-bg" />
        {thumb && <image href={thumb} x={x} y={y} width={CW} height={CH} preserveAspectRatio="none" />}
        <rect x={x} y={y} width={CW} height={CH} rx={2} className="minimap-frame" />
        <rect x={x + 1} y={y + 1} width={r.room > 9 ? 12 : 8} height={8} rx={1.5} className="minimap-badge" />
        <text x={x + (r.room > 9 ? 7 : 5)} y={y + 7.4} className="minimap-num">
          {r.room}
        </text>
        {hd?.has(r.room) && (
          <>
            <rect x={x + CW - 14} y={y + CH - 9} width={13} height={8} rx={1.5} className="minimap-hd" />
            <text x={x + CW - 7.5} y={y + CH - 2.6} className="minimap-hd-text">
              HD
            </text>
          </>
        )}
      </g>
    );
  };

  return (
    <svg className="minimap" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="group" aria-label="Rooms of this location">
      {lines}
      {layout.rooms.filter((r) => pos.has(r.room)).map(cell)}
    </svg>
  );
}
