/**
 * The map you draw as you walk in the desert (engine/footMap.ts), square by
 * square, one square a step:
 *
 *     XXXXXXX     X  a square you've walked on
 *     XXBSXXX     S  the place you left
 *     X--XXXX     B  where a path starts (shown once you're out)
 *     X----QX     -  the path, Q its end (a meeting)
 *
 * You're the white ring. The view keeps you and S in it while they fit, else
 * follows you, with an arrow on the edge towards S.
 */
import { useEffect, useRef } from "react";
import { footHint, knownSquares, type FootMap, type SquareKind, wayBack } from "../engine/footMap";

/** The squares' colours (the letters are drawn on them). */
export const SQUARE_COLOURS: Record<SquareKind, { fill: string; text: string }> = {
  S: { fill: "#e0a040", text: "#1a1006" },
  X: { fill: "#5a4a32", text: "#a8936b" },
  B: { fill: "#ffe14d", text: "#2a2000" },
  "-": { fill: "#c9a92a", text: "#2a2000" },
  Q: { fill: "#ff5fd2", text: "#2a0020" },
};

const LETTER: Record<SquareKind, string> = { S: "S", X: "X", B: "B", "-": "–", Q: "Q" };

/** Where the view starts (its top-left square) for a view w×h squares wide. */
export function footView(fm: FootMap, w: number, h: number): { x0: number; y0: number } {
  const { x, y } = fm.you;
  // you and S both fit: centre the box that holds them
  const fits = Math.abs(x) <= w - 3 && Math.abs(y) <= h - 3;
  const cx = fits ? Math.round(x / 2) : x;
  const cy = fits ? Math.round(y / 2) : y;
  return { x0: cx - (w >> 1), y0: cy - (h >> 1) };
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
  /** over the game screen (smaller, no legend); `onHide` puts it away */
  compact?: { onHide: () => void };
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
      const col = SQUARE_COLOURS[k];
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
          <span style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={fm.place.name}>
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
      <div className="row muted" style={{ gap: 10, flexWrap: "wrap", marginTop: 4 }} data-testid="foot-map-legend">
        {(["S", "X", "B", "-", "Q"] as SquareKind[]).map((k) => (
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
            {k === "S" ? "where you left" : k === "X" ? "walked" : k === "B" ? "a path starts" : k === "-" ? "the path" : "its end: a meeting"}
          </span>
        ))}
        <span className="row" style={{ gap: 4, alignItems: "center" }}>
          <span style={{ display: "inline-block", width: 12, height: 12, borderRadius: "50%", border: "2px solid #fff" }} />
          you
        </span>
      </div>
    </div>
  );
}
