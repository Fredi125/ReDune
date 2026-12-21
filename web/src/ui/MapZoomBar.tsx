/**
 * Ours: the Play tab map screen's zoom (game/mapWide.ts): the game's own
 * picture ("Game") or our sharper map at 1×, 1.5×, 2×, 3× the area or the
 * whole of Dune. Kept in the browser (localStorage).
 */
import { useState } from "react";
import { WIDE_ZOOMS, type WideZoom } from "../game/mapWide";

const KEY = "redune.mapZoom";
/** "game" or a zoom's label */
const DEFAULT = "2×";

function stored(): string {
  try {
    return localStorage.getItem(KEY) ?? DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/** The zoom picked, null for the game's own picture. */
export function useMapZoom(): [WideZoom | null, (z: WideZoom | null) => void] {
  const [label, setLabel] = useState(stored);
  const zoom = label === "game" ? null : (WIDE_ZOOMS.find((z) => z.label === label) ?? WIDE_ZOOMS.find((z) => z.label === DEFAULT)!);
  const set = (z: WideZoom | null) => {
    const v = z ? z.label : "game";
    setLabel(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      /* private mode */
    }
  };
  return [zoom, set];
}

/** One step wider (+1) or closer (−1); from the game's picture, closer gives it back. */
export function stepZoom(z: WideZoom | null, dir: 1 | -1): WideZoom | null {
  if (!z) return dir > 0 ? WIDE_ZOOMS[1] : null;
  const i = WIDE_ZOOMS.indexOf(z) + dir;
  if (i < 0) return null;
  return WIDE_ZOOMS[Math.min(WIDE_ZOOMS.length - 1, i)];
}

export function MapZoomBar(props: { zoom: WideZoom | null; onZoom: (z: WideZoom | null) => void }) {
  const btn = (on: boolean): React.CSSProperties => ({
    padding: "1px 6px",
    fontSize: 11,
    lineHeight: "16px",
    background: on ? "#c9a04a" : "#000a",
    color: on ? "#000" : "#e8d6a8",
    border: "1px solid #c9a04a88",
    borderRadius: 3,
    cursor: "pointer",
  });
  return (
    <div
      data-testid="play-map-zoom"
      title="Ours: the map sharper and wider (- / + keys). Game = the original picture."
      style={{ position: "absolute", right: 8, top: 4, display: "flex", gap: 3, alignItems: "center" }}
      onClick={(e) => e.stopPropagation()}
    >
      <button type="button" style={btn(!props.zoom)} onClick={() => props.onZoom(null)} data-zoom="game">
        Game
      </button>
      {WIDE_ZOOMS.map((z) => (
        <button key={z.label} type="button" style={btn(props.zoom === z)} onClick={() => props.onZoom(z)} data-zoom={z.label}>
          {z.label}
        </button>
      ))}
    </div>
  );
}
