/**
 * Palette (colour) editor shared by the Sprites and Rooms tabs.
 *
 * Shows a sheet's palette as the VGA card's 16×16 grid (only the rows it
 * defines), lets you select colours (click; shift = range; ctrl/⌘ = toggle),
 * set one exactly (picker / hex) or shift a group's hue, saturation and
 * lightness together, and reset. Edits are kept as a map index → colour; the
 * caller bakes them into the file with `setPaletteColors`.
 */
import { useEffect, useRef, useState } from "react";
import type { RGB } from "../codecs/sprite";
import { adjustColor, parseHex, rgbHex, snapToVga, to6bit } from "../codecs/palette";
import { hex } from "./shared";

export interface ColorGroup {
  label: string;
  indices: number[];
  title?: string;
}

const NEUTRAL = { hue: 0, sat: 100, light: 100 };

export function PaletteEditor(props: {
  /** The colours as loaded (what "reset" goes back to). */
  palette: Map<number, RGB>;
  edits: Map<number, RGB>;
  onEdits: (edits: Map<number, RGB>) => void;
  selected: Set<number>;
  onSelect: (sel: Set<number>) => void;
  /** Who uses a colour, for its tooltip (e.g. "sprites #1, #5"). */
  usage?: (idx: number) => string | undefined;
  /** Quick selections ("sprite #2's colours", "walls & floors"). */
  groups?: ColorGroup[];
  /** Colours to mark (e.g. the engine's colour-cycling band). */
  marked?: Set<number>;
  markedLabel?: string;
}) {
  const { palette, edits, selected } = props;
  const anchor = useRef<number | null>(null);
  const [adj, setAdj] = useState(NEUTRAL);
  // The colours the sliders shift from: taken at the first slider move after
  // the selection (or a colour) changed, so shifts never pile up.
  const snap = useRef<Map<number, RGB> | null>(null);
  const selKey = [...selected].sort((a, b) => a - b).join(",");
  useEffect(() => {
    setAdj(NEUTRAL);
    snap.current = null;
  }, [selKey, palette]);

  const defined = [...palette.keys()].sort((a, b) => a - b);
  const colour = (i: number): RGB => edits.get(i) ?? palette.get(i) ?? [0, 0, 0];
  const rows = [...new Set(defined.map((i) => i >> 4))];
  const sel = defined.filter((i) => selected.has(i));
  const one = sel.length === 1 ? sel[0] : null;

  const setEdits = (changes: Map<number, RGB | null>) => {
    const m = new Map(edits);
    for (const [k, v] of changes) {
      const orig = palette.get(k);
      if (!v || (orig && rgbHex(snapToVga(v)) === rgbHex(orig))) m.delete(k);
      else m.set(k, snapToVga(v));
    }
    props.onEdits(m);
  };

  const click = (i: number, ev: React.MouseEvent) => {
    if (ev.shiftKey && anchor.current !== null) {
      const [a, b] = [Math.min(anchor.current, i), Math.max(anchor.current, i)];
      const s = new Set(ev.ctrlKey || ev.metaKey ? selected : []);
      for (const k of defined) if (k >= a && k <= b) s.add(k);
      props.onSelect(s);
      return;
    }
    anchor.current = i;
    if (ev.ctrlKey || ev.metaKey) {
      const s = new Set(selected);
      if (s.has(i)) s.delete(i);
      else s.add(i);
      props.onSelect(s);
    } else props.onSelect(new Set([i]));
  };

  const slide = (k: keyof typeof NEUTRAL, v: number) => {
    const next = { ...adj, [k]: v };
    setAdj(next);
    if (!snap.current) snap.current = new Map(sel.map((i) => [i, colour(i)]));
    const ch = new Map<number, RGB>();
    for (const [i, c] of snap.current) ch.set(i, adjustColor(c, next.hue, next.sat / 100, next.light / 100));
    setEdits(ch);
  };

  const setOne = (c: RGB) => {
    if (one === null) return;
    snap.current = null;
    setAdj(NEUTRAL);
    setEdits(new Map([[one, c]]));
  };

  const resetSel = () => {
    snap.current = null;
    setAdj(NEUTRAL);
    setEdits(new Map(sel.map((i) => [i, null])));
  };

  const editedHere = sel.filter((i) => edits.has(i)).length;
  const [hexText, setHexText] = useState("");
  useEffect(() => {
    if (one !== null) setHexText(rgbHex(colour(one)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [one, edits]);

  return (
    <div className="paled">
      <div className="paled-grid" role="grid" aria-label="Palette">
        {rows.map((r) => (
          <div key={r} className="paled-row">
            <span className="paled-rowlabel">{hex(r << 4)}</span>
            {Array.from({ length: 16 }, (_, c) => {
              const i = (r << 4) | c;
              if (!palette.has(i)) return <span key={c} className="paled-cell empty" />;
              const [R, G, B] = colour(i);
              const u = props.usage?.(i);
              return (
                <button
                  key={c}
                  className={"paled-cell" + (selected.has(i) ? " sel" : "") + (edits.has(i) ? " edited" : "") + (props.marked?.has(i) ? " marked" : "")}
                  style={{ background: `rgb(${R},${G},${B})` }}
                  title={`${hex(i)} · ${R},${G},${B}${edits.has(i) ? ` (was ${palette.get(i)!.join(",")})` : ""}${u ? `\n${u}` : ""}${props.marked?.has(i) && props.markedLabel ? `\n${props.markedLabel}` : ""}`}
                  onClick={(e) => click(i, e)}
                />
              );
            })}
          </div>
        ))}
      </div>

      <div className="row small" style={{ gap: 4, flexWrap: "wrap", marginTop: 6 }}>
        <span className="muted">select:</span>
        {props.groups?.map((g) => (
          <button key={g.label} className="btn small" title={g.title} onClick={() => props.onSelect(new Set(g.indices.filter((i) => palette.has(i))))}>
            {g.label}
          </button>
        ))}
        {edits.size > 0 && (
          <button className="btn small" onClick={() => props.onSelect(new Set(edits.keys()))}>
            changed
          </button>
        )}
        <button className="btn small" onClick={() => props.onSelect(new Set(defined))}>
          all
        </button>
        {selected.size > 0 && (
          <button className="btn small" onClick={() => props.onSelect(new Set())}>
            none
          </button>
        )}
      </div>

      {sel.length === 0 ? (
        <div className="small muted" style={{ marginTop: 8 }}>
          Click a colour to change it (shift-click for a range, ctrl/⌘-click to add one).
        </div>
      ) : (
        <div className="paled-sel">
          <div className="small">
            {one !== null ? (
              <>
                <b>colour {hex(one)}</b>{" "}
                <span className="muted">
                  · VGA {colour(one).map(to6bit).join(",")} of 63
                  {edits.has(one) ? ` · was ${rgbHex(palette.get(one)!)}` : ""}
                </span>
                {props.usage?.(one) && <div className="muted">{props.usage(one)}</div>}
              </>
            ) : (
              <>
                <b>{sel.length} colours</b> <span className="muted">({sel.map((i) => hex(i)).slice(0, 6).join(" ")}{sel.length > 6 ? " …" : ""})</span>
              </>
            )}
          </div>
          {one !== null && (
            <div className="row small" style={{ gap: 6, marginTop: 6 }}>
              <input type="color" value={rgbHex(colour(one))} onChange={(e) => { const c = parseHex(e.target.value); if (c) setOne(c); }} title="Pick a colour" />
              <input
                type="text"
                value={hexText}
                onChange={(e) => setHexText(e.target.value)}
                onBlur={() => { const c = parseHex(hexText); if (c) setOne(c); else setHexText(rgbHex(colour(one))); }}
                onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                style={{ width: 76, fontFamily: "monospace" }}
                title="Type a colour as #rrggbb"
              />
            </div>
          )}
          <div className="paled-sliders">
            {(
              [
                ["hue", "hue", -180, 180, "°"],
                ["sat", "saturation", 0, 200, "%"],
                ["light", "lightness", 0, 200, "%"],
              ] as const
            ).map(([k, label, min, max, unit]) => (
              <label key={k} className="small muted" onDoubleClick={() => slide(k, NEUTRAL[k])} title="Shifts the selected colours together, keeping their shading. Double-click to undo the shift.">
                <span>{label}</span>
                <input type="range" min={min} max={max} value={adj[k]} onChange={(e) => slide(k, +e.target.value)} />
                <span className="paled-val">
                  {adj[k]}
                  {unit}
                </span>
              </label>
            ))}
          </div>
          <div className="row small" style={{ gap: 4, marginTop: 4 }}>
            {editedHere > 0 && (
              <button className="btn small" onClick={resetSel}>
                ↺ reset {sel.length === 1 ? "colour" : `${editedHere} selected`}
              </button>
            )}
            {edits.size > 0 && (
              <button className="btn small" onClick={() => { snap.current = null; setAdj(NEUTRAL); props.onEdits(new Map()); }}>
                ↺ reset all {edits.size}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
