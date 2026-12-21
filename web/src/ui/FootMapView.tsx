/**
 * The map you draw as you walk in the desert (engine/footMap.ts), square by
 * square, one square a step:
 *
 *     XXXXXXX     X  a square you've walked on
 *     XXBSXXX     S  the place you left
 *     X--XXXX     B  where a quest's path starts (shown once you're out)
 *     X----QX     -  the path, Q its end (a meeting)
 *                 F  the botanists' camp, M the Reverend Mothers' cave,
 *                 *  a spice blow's field, C a cistern (they stay once found)
 *                 V  a village's square, just south of it (market day, ...)
 *
 * You're the white ring. The view keeps you, S and a quest's B in it while
 * they fit, then you and S, else follows you, with an arrow on the edge
 * towards S.
 */
import { type ReactNode, useEffect, useRef } from "react";
import type { GameMemory } from "../engine/memory";
import { hasStillsuits } from "../engine/desert";
import type { WorldMap } from "../engine/travel";
import { footHint, gameDay as gameDayOf, knownSquares, type FootMap, type QuestRules, type QuestsDone, questsUp, type Square, type SquareKind, wayBack } from "../engine/footMap";

/** The squares' colours (the letters are drawn on them). */
export const SQUARE_COLOURS: Record<SquareKind, { fill: string; text: string }> = {
  S: { fill: "#e0a040", text: "#1a1006" },
  X: { fill: "#5a4a32", text: "#a8936b" },
  B: { fill: "#ffe14d", text: "#2a2000" },
  "-": { fill: "#c9a92a", text: "#2a2000" },
  Q: { fill: "#ff5fd2", text: "#2a0020" },
  F: { fill: "#5fd36b", text: "#052a0b" },
  M: { fill: "#b48cff", text: "#1a0a33" },
  "*": { fill: "#ff7a1a", text: "#2a0e00" },
  C: { fill: "#4fb6ff", text: "#03192a" },
  V: { fill: "#f2b6a0", text: "#3a1408" },
};

const LETTER: Record<SquareKind, string> = { S: "S", X: "X", B: "B", "-": "–", Q: "Q", F: "F", M: "M", "*": "*", C: "C", V: "V" };
/** What each square is, for the legend. */
const SQUARE_NAMES: Record<SquareKind, string> = {
  S: "where you left",
  X: "walked",
  B: "a path starts",
  "-": "the path",
  Q: "its end: a meeting",
  F: "the botanists' camp",
  M: "the Reverend Mothers",
  "*": "a spice blow",
  C: "a cistern",
  V: "the village square",
};

/** A quest that doesn't wait (FootMap.ends): its B, path and Q in orange. */
export const TIMED_COLOURS: Partial<Record<SquareKind, { fill: string; text: string }>> = {
  B: { fill: "#ff9a3c", text: "#2a1000" },
  "-": { fill: "#d9772a", text: "#2a1000" },
  Q: { fill: "#ff5a2a", text: "#2a0800" },
};
/** A square's colours on this map. */
export const squareColours = (fm: FootMap, k: SquareKind) => (fm.ends !== null && !fm.met ? TIMED_COLOURS[k] : undefined) ?? SQUARE_COLOURS[k];

/** Where the view starts (its top-left square) for a view w×h squares wide. */
export function footView(fm: FootMap, w: number, h: number): { x0: number; y0: number } {
  const box = (pts: Square[]) => {
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    // a square's margin all round
    return x2 - x1 <= w - 3 && y2 - y1 <= h - 3 ? { cx: Math.round((x1 + x2) / 2), cy: Math.round((y1 + y2) / 2) } : null;
  };
  const s = { x: 0, y: 0 };
  // B is kept in view once it shows (not before: the view would give it away)
  const b = fm.path && !fm.met && fm.shown.has(0) ? [fm.path.squares[0]] : [];
  const c = box([s, fm.you, ...b]) ?? box([s, fm.you]) ?? { cx: fm.you.x, cy: fm.you.y };
  return { x0: c.cx - (w >> 1), y0: c.cy - (h >> 1) };
}

/** The sietches on your map with a quest waiting, nearest first (the Live panel and the Play tab). */
export function QuestsNow(props: {
  mem: GameMemory;
  rules: QuestRules;
  done: QuestsDone & { size?: number };
  map?: WorldMap | null;
  max?: number;
  /** forget the quests done (they're kept in this browser) */
  onForget?: () => void;
}) {
  const up = questsUp(props.mem, props.rules, props.done, props.map ?? undefined);
  const max = props.max ?? 6;
  const kept = props.done.size ?? 0;
  return (
    <div className="muted" style={{ marginTop: 4 }} data-testid="quests-now">
      {up.length ? (
        <>
          Quests waiting at:{" "}
          {up.slice(0, max).map((o, i) => (
            <span key={o.place.n}>
              {i ? ", " : ""}
              <b style={{ color: "var(--fg)" }}>{o.place.name}</b>
              {o.cells === 0 ? " (here)" : o.cells !== null ? ` (${o.cells} cell${o.cells === 1 ? "" : "s"})` : ""}
              {o.ends !== null && <span style={{ color: TIMED_COLOURS.Q!.fill }}>{gameDayOf(props.mem) >= o.ends - 1 ? " gone after today" : ` gone in ${o.ends - gameDayOf(props.mem)} days`}</span>}
            </span>
          ))}
          {up.length > max ? `, and ${up.length - max} more` : ""}. Walk out of one to find its path.
        </>
      ) : !hasStillsuits(props.mem) ? (
        "No quests yet: the desert's meetings come once you have stillsuits (from the stillsuit maker, chapter 0x04)."
      ) : (
        "No sietch on your map has a quest waiting now."
      )}
      {kept > 0 && props.onForget && (
        <>
          {" "}
          <span title="The quests you've been to the end of are remembered in this browser, for the Game and Play tabs (a save from before one brings it back).">
            ({kept} done, remembered ·{" "}
            <button className="btn tiny" data-testid="quests-forget" onClick={props.onForget}>
              forget
            </button>
            )
          </span>
        </>
      )}
    </div>
  );
}

export function FootMapView(props: {
  fm: FootMap;
  /** changes whenever you've moved */
  rev: number;
  /** any meeting is on (else there's never a path) */
  meetingsOn: boolean;
  /** squares across and down */
  w?: number;
  h?: number;
  /** pixels a square */
  px?: number;
  /** over the game screen (smaller, no legend); `onHide` puts it away, `tabs` go in its header */
  compact?: { onHide: () => void; tabs?: ReactNode };
}) {
  const { fm, rev } = props;
  const w = props.w ?? (props.compact ? 13 : 21);
  const h = props.h ?? (props.compact ? 9 : 13);
  const px = props.px ?? 16;
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const c = canvas.current;
    const g = c?.getContext("2d");
    if (!c || !g) return;
    const { x0, y0 } = footView(fm, w, h);
    g.fillStyle = "#0b0805";
    g.fillRect(0, 0, c.width, c.height);
    // the grid you haven't walked yet: faint dots
    g.fillStyle = "#3a2e1e";
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) g.fillRect(i * px + (px >> 1) - 1, j * px + (px >> 1) - 1, 2, 2);
    g.font = `bold ${Math.round(px * 0.72)}px ui-monospace, Menlo, Consolas, monospace`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    for (const { s, k } of knownSquares(fm)) {
      const i = s.x - x0;
      const j = s.y - y0;
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const col = squareColours(fm, k);
      g.fillStyle = col.fill;
      g.fillRect(i * px + 1, j * px + 1, px - 2, px - 2);
      g.fillStyle = col.text;
      g.fillText(LETTER[k], i * px + px / 2, j * px + px / 2 + 1);
    }
    // you
    const yi = fm.you.x - x0;
    const yj = fm.you.y - y0;
    g.strokeStyle = "#ffffff";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(yi * px + px / 2, yj * px + px / 2, px / 2 - 1, 0, Math.PI * 2);
    g.stroke();
    // S off the view: an arrow on the edge, towards it
    const si = -x0;
    const sj = -y0;
    if (si < 0 || sj < 0 || si >= w || sj >= h) {
      const cx = (w * px) / 2;
      const cy = (h * px) / 2;
      const dx = si * px + px / 2 - cx;
      const dy = sj * px + px / 2 - cy;
      const t = Math.min((cx - px * 0.6) / Math.abs(dx || 1e-9), (cy - px * 0.6) / Math.abs(dy || 1e-9));
      const ax = cx + dx * t;
      const ay = cy + dy * t;
      const a = Math.atan2(dy, dx);
      g.fillStyle = SQUARE_COLOURS.S.fill;
      g.beginPath();
      g.moveTo(ax + Math.cos(a) * px * 0.55, ay + Math.sin(a) * px * 0.55);
      g.lineTo(ax + Math.cos(a + 2.5) * px * 0.5, ay + Math.sin(a + 2.5) * px * 0.5);
      g.lineTo(ax + Math.cos(a - 2.5) * px * 0.5, ay + Math.sin(a - 2.5) * px * 0.5);
      g.closePath();
      g.fill();
    }
  }, [fm, rev, w, h, px]);

  const back = wayBack(fm);
  const hint = footHint(fm, props.meetingsOn);
  const map = (
    <canvas
      ref={canvas}
      width={w * px}
      height={h * px}
      data-testid="foot-map"
      data-you={`${fm.you.x},${fm.you.y}`}
      data-seen={fm.shown.size}
      data-trail={fm.lost ? "lost" : fm.followed}
      data-spots={fm.spots.map((c) => `${c.kind}@${c.s.x},${c.s.y}:${c.state.found ? "found" : c.seen ? "seen" : "hidden"}:${c.state.stage}:${c.state.ready ? "ready" : "busy"}`).join(" ")}
      style={{ display: "block", width: "100%", height: "auto", imageRendering: "pixelated" }}
    />
  );

  if (props.compact) {
    return (
      <div
        className="game-hud-map"
        data-testid="game-hud-map"
        onPointerDown={(e) => e.stopPropagation()}
        // keep the keyboard with the game: a click here doesn't take the focus
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ gap: 4, alignItems: "center", marginBottom: 2 }}>
          {props.compact.tabs}
          <span style={{ flex: props.compact.tabs ? "0 1 auto" : 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={fm.place.name}>
            S = {fm.place.name}
          </span>
          <button className="btn tiny" title="Hide the map (it stays under the game)" data-testid="game-hud-hide" onClick={props.compact.onHide}>
            ✕
          </button>
        </div>
        {map}
        <div className={"game-hud-line" + (back === "here" ? " wrap" : "")} data-testid="game-hud-line">
          {back === "here" ? hint : `back to S: ${back}`}
        </div>
        {back !== "here" && <div className="game-hud-line wrap muted">{hint}</div>}
      </div>
    );
  }

  return (
    <div data-testid="foot-map-panel">
      <div className="row" style={{ gap: 6, marginBottom: 4, alignItems: "baseline" }}>
        <b>Your map</b>
        <span className="muted">(one square a step, not in the original)</span>
      </div>
      {map}
      <div style={{ marginTop: 4 }} data-testid="foot-map-back">
        S = <b>{fm.place.name}</b>
        {back === "here" ? "" : <> · back to S: {back}</>}
      </div>
      <div className="muted" data-testid="foot-map-hint">
        {hint}
      </div>
      {!fm.waiting && (
        <div className="muted" data-testid="foot-map-sense">
          {fm.far
            ? "Paul has drunk the Water of Life: B shows from afar, as soon as you're out, and the path's next square when you're on the one before."
            : fm.sense
              ? "Paul's powers: he senses what's next to him, so B shows when you're next to it and the path's next square when you're on the one before. After the Water of Life, B shows from afar."
              : "Paul has no powers yet: you see only the squares you stand on. Once Jessica tells him he can reach the Fremen from afar, B and the path's next square show when you're next to them."}
          {fm.path && !fm.met && " The path goes one way: cut across a bend and the trail is lost until you're back at B."}
        </div>
      )}
      <div className="row muted" style={{ gap: 10, flexWrap: "wrap", marginTop: 4 }} data-testid="foot-map-legend">
        {(["S", "X", "B", "-", "Q", ...new Set(knownSquares(fm).map((q) => q.k).filter((k) => k === "F" || k === "M" || k === "*" || k === "C" || k === "V"))] as SquareKind[]).map((k) => (
          <span key={k} className="row" style={{ gap: 4, alignItems: "center" }}>
            <span
              style={{
                display: "inline-block",
                width: 14,
                height: 14,
                lineHeight: "14px",
                textAlign: "center",
                fontWeight: "bold",
                fontSize: 10,
                background: SQUARE_COLOURS[k].fill,
                color: SQUARE_COLOURS[k].text,
              }}
            >
              {LETTER[k]}
            </span>
            {SQUARE_NAMES[k]}
          </span>
        ))}
        <span className="row" style={{ gap: 4, alignItems: "center" }}>
          <span style={{ display: "inline-block", width: 14, height: 14, background: TIMED_COLOURS.B!.fill }} />
          <span style={{ display: "inline-block", width: 14, height: 14, background: TIMED_COLOURS.Q!.fill, marginLeft: -2 }} />
          a quest that won't wait
        </span>
        <span className="row" style={{ gap: 4, alignItems: "center" }}>
          <span style={{ display: "inline-block", width: 12, height: 12, borderRadius: "50%", border: "2px solid #fff" }} />
          you
        </span>
      </div>
    </div>
  );
}
