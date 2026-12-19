/**
 * Rooms tab: where the characters stand in a room's HD picture.
 *
 * A repaint rarely keeps every table edge and chair where the original had
 * it, so the figures the game draws (cut off by the original furniture) can
 * look like they float. Here each character spot of the room (its SAL slot)
 * shows a figure exactly as the game draws it, over the picture: drag it to
 * where it should stand, resize it, or hide it below a line of the picture's
 * own furniture. Changes stay a draft (kept per room, with undo) until
 * Save writes them next to the picture (`HD/ROOM/PALACE/0X26.JSON`, see
 * game/hdChars.ts); the Game tab then draws the game's figures there. Cancel
 * goes back to what was saved.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { SalSection } from "../codecs/sal";
import { loadSpriteFile, type RGB, type Sprite } from "../codecs/sprite";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import {
  belowCut,
  encodeSpots,
  hdSpotsPath,
  isUnmoved,
  lookName,
  lookSprites,
  makeStamp,
  NO_PLACE,
  parseSpots,
  placeBox,
  slotsOf,
  spotKey,
  stampImage,
  type CharSlot,
  type CharStamp,
  type SpotPlace,
  type Spots,
} from "../game/hdChars";
import { hdRoomId, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { renderRoomIndexed } from "../game/roomRender";
import { useProfiles } from "./ProfileContext";

/** The figures shown at the spots when "everyone" is picked: one each, in turn. */
const MIX = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15];
const PREVIEW_LOOKS = Array.from({ length: 16 }, (_, i) => i);

/** Changes closer together than this are one undo step (a drag, a slide, a held key). */
const UNDO_GAP_MS = 600;
const UNDO_MAX = 100;

/**
 * Unsaved edits, per profile and room: kept while you look at other rooms or
 * tabs, until Save or Cancel. `base` = the saved spots they started from.
 */
interface Draft {
  spots: Spots;
  base: string;
  undo: Spots[];
  redo: Spots[];
  at: number;
}
const drafts = new Map<string, Draft>();
const draftSubs = new Set<() => void>();
const setDraft = (key: string, d: Draft | null) => {
  if (d) drafts.set(key, d);
  else drafts.delete(key);
  draftSubs.forEach((f) => f());
};
const roomOfDraft = (key: string) => key.slice(key.indexOf("|") + 1);
const isDirty = (id: string, d: Draft | undefined) => !!d && encodeSpots(id, d.spots) !== d.base;
let unloadGuard = false;
function guardUnload() {
  if (unloadGuard || typeof window === "undefined") return;
  unloadGuard = true;
  window.addEventListener("beforeunload", (e) => {
    for (const [k, d] of drafts)
      if (isDirty(roomOfDraft(k), d)) {
        e.preventDefault();
        e.returnValue = "";
        return;
      }
  });
}

export interface SpotsEditor {
  id: string;
  path: string;
  slots: CharSlot[];
  /** Per slot: the preview figure as the game draws it there, and its pixels. */
  figures: ({ stamp: CharStamp; image: HTMLCanvasElement } | null)[];
  /** What's shown and edited: the draft, or what's saved. */
  spots: Spots;
  /** What's saved in the active profile. */
  saved: Spots;
  placeOf(i: number): SpotPlace;
  sel: number | null;
  select(i: number | null): void;
  /** Change a spot (or, with `moveAll`, every spot by the same move). */
  update(i: number, f: (p: SpotPlace) => SpotPlace): void;
  moveAll: boolean;
  setMoveAll(v: boolean): void;
  /** Every spot back where the game puts it (a change like any other: Save to keep it). */
  resetAll(): void;
  /** Write the draft into the active profile (or remove the file when nothing is moved). */
  save(): Promise<void>;
  /** Drop the draft: back to what's saved. */
  cancel(): void;
  undo(): void;
  redo(): void;
  canUndo: boolean;
  canRedo: boolean;
  /** A look number, or -1 for everyone in turn. */
  previewLook: number;
  setPreviewLook(v: number): void;
  status: string;
  /** Unsaved changes in this room. */
  dirty: boolean;
  /** Other rooms with unsaved changes (ids). */
  otherDrafts: string[];
  /** The saved spots are loaded (editing waits for them). */
  ready: boolean;
}

/**
 * The spot editor's state for an indoor room with an HD picture (null
 * otherwise, or while PERS.HSQ loads).
 */
export function useSpotsEditor(opts: {
  sal: string;
  sectionByte: number | null;
  section: SalSection | null;
  sprites: (Sprite | null)[] | null;
  /** The room's palette as the game has it (the characters' colours, then the sheet's). */
  palette: Map<number, RGB> | null;
  source: AssetSource;
  enabled: boolean;
}): SpotsEditor | null {
  const pf = useProfiles();
  const { sal, sectionByte, section, sprites, palette, source, enabled } = opts;
  const id = sectionByte !== null && sal ? hdRoomId(sal, sectionByte) : "";
  const path = sectionByte !== null && sal ? hdSpotsPath(sal, sectionByte) : "";

  const [pers, setPers] = useState<ReturnType<typeof loadSpriteFile> | null | undefined>(undefined);
  useEffect(() => {
    if (!enabled || pers !== undefined) return;
    source
      .find("PERS.HSQ")
      .then((f) => setPers(f ? loadSpriteFile(f.bytes) : null))
      .catch(() => setPers(null));
  }, [enabled, pers, source]);

  const slots = useMemo(() => (section ? slotsOf(section) : []), [section]);
  const owner = useMemo(() => (enabled && section ? renderRoomIndexed(section, sprites).owner : null), [enabled, section, sprites]);
  const [previewLook, setPreviewLook] = useState(-1);
  const figures = useMemo(() => {
    if (!pers || !palette || !owner) return [];
    return slots.map((slot, i) => {
      const look = previewLook >= 0 ? previewLook : MIX[i % MIX.length];
      const stamp = makeStamp(look, lookSprites(pers, look), palette, slot, owner);
      const img = stamp && stampImage(stamp);
      if (!stamp || !img) return null;
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")?.putImageData(img, 0, 0);
      return { stamp, image: c };
    });
  }, [pers, palette, owner, slots, previewLook]);

  // The spots saved in the active profile, and the draft on top.
  const file = useMemo(() => (path ? (pf.active?.files ?? []).find((f) => keyOf(f.path) === keyOf(path)) ?? null : null), [pf.active, path]);
  const [saved, setSaved] = useState<{ id: string; spots: Spots } | null>(null);
  useEffect(() => {
    let live = true;
    if (!file) setSaved({ id, spots: {} });
    else file.blob.text().then((t) => live && setSaved({ id, spots: parseSpots(t) }));
    return () => {
      live = false;
    };
  }, [file, id]);
  const ready = saved?.id === id;
  const savedSpots = useMemo(() => (ready ? saved!.spots : {}), [ready, saved]);

  const [, setTick] = useState(0);
  useEffect(() => {
    guardUnload();
    const f = () => setTick((t) => t + 1);
    draftSubs.add(f);
    return () => {
      draftSubs.delete(f);
    };
  }, []);
  const dkey = `${pf.activeId}|${id}`;
  const draft = drafts.get(dkey);
  const spots = draft?.spots ?? savedSpots;
  const dirty = isDirty(id, draft);
  const [status, setStatus] = useState("");
  const [sel, setSel] = useState<number | null>(null);
  useEffect(() => {
    setSel(null);
    setStatus("");
  }, [id]);

  const change = useCallback(
    (next: (cur: Spots) => Spots) => {
      if (!ready) return;
      const d = drafts.get(dkey) ?? { spots: savedSpots, base: encodeSpots(id, savedSpots), undo: [], redo: [], at: 0 };
      const now = Date.now();
      const undo = now - d.at > UNDO_GAP_MS ? [...d.undo, d.spots].slice(-UNDO_MAX) : d.undo;
      setDraft(dkey, { ...d, spots: next(d.spots), undo, redo: [], at: now });
      setStatus("");
    },
    [ready, dkey, id, savedSpots],
  );

  const [moveAll, setMoveAll] = useState(false);
  const placeOf = useCallback((i: number) => (slots[i] ? spots[spotKey(slots[i])] ?? NO_PLACE : NO_PLACE), [slots, spots]);
  const update = useCallback(
    (i: number, f: (p: SpotPlace) => SpotPlace) =>
      change((cur) => {
        const out = { ...cur };
        const targets = moveAll ? slots.map((_, k) => k) : [i];
        const was = cur[spotKey(slots[i])] ?? NO_PLACE;
        const base = f(was);
        for (const k of targets) {
          const key = spotKey(slots[k]);
          const p = cur[key] ?? NO_PLACE;
          // Moving everyone: the same step for each; sizes and cuts stay each spot's own.
          out[key] = k === i ? base : { ...p, dx: p.dx + base.dx - was.dx, dy: p.dy + base.dy - was.dy };
        }
        return out;
      }),
    [change, slots, moveAll],
  );
  const resetAll = useCallback(() => change(() => ({})), [change]);

  const save = useCallback(async () => {
    const d = drafts.get(dkey);
    if (!d || !isDirty(id, d)) return;
    const next = d.spots;
    const moved = Object.values(next).some((p) => !isUnmoved(p));
    if (!moved) {
      if (file) await pf.revert(keyOf(path));
      setStatus(file ? `Saved: every figure is back where the game puts it (${path} removed from “${pf.active?.name ?? ""}”).` : "Nothing to save: every figure is where the game puts it.");
    } else {
      const done = await pf.addFiles([{ path, blob: new Blob([encodeSpots(id, next)], { type: "application/json" }) }], "rooms");
      if (!done) {
        setStatus("Couldn't save the placement in a profile.");
        return;
      }
      setStatus(`Saved in “${done.profile.name}” as ${path}. The Game tab uses it right away.`);
    }
    setSaved({ id, spots: moved ? next : {} });
    setDraft(dkey, null);
  }, [dkey, file, id, path, pf]);
  const cancel = useCallback(() => {
    setDraft(dkey, null);
    setStatus("Changes cancelled: back to the saved placement.");
  }, [dkey]);
  const undo = useCallback(() => {
    const d = drafts.get(dkey);
    if (!d?.undo.length) return;
    setDraft(dkey, { ...d, spots: d.undo[d.undo.length - 1], undo: d.undo.slice(0, -1), redo: [...d.redo, d.spots], at: 0 });
  }, [dkey]);
  const redo = useCallback(() => {
    const d = drafts.get(dkey);
    if (!d?.redo.length) return;
    setDraft(dkey, { ...d, spots: d.redo[d.redo.length - 1], redo: d.redo.slice(0, -1), undo: [...d.undo, d.spots], at: 0 });
  }, [dkey]);
  const otherDrafts = [...drafts.entries()]
    .filter(([k, d]) => k !== dkey && k.startsWith(`${pf.activeId}|`) && isDirty(roomOfDraft(k), d))
    .map(([k]) => roomOfDraft(k));

  if (!enabled || !id || !slots.length || pers === undefined) return null;
  if (pers === null) return null;
  return {
    id,
    path,
    slots,
    figures,
    spots,
    saved: savedSpots,
    placeOf,
    sel,
    select: setSel,
    update,
    moveAll,
    setMoveAll,
    resetAll,
    save,
    cancel,
    undo,
    redo,
    canUndo: !!draft?.undo.length,
    canRedo: !!draft?.redo.length,
    previewLook,
    setPreviewLook,
    status,
    dirty,
    otherDrafts,
    ready,
  };
}

const r2 = (v: number) => Math.round(v * 4) / 4;

/** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Ctrl+S, in the picture and the panel. True when handled. */
function spotsShortcut(ed: SpotsEditor, e: KeyboardEvent<HTMLElement>): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return false;
  const k = e.key.toLowerCase();
  if (k === "z" && !e.shiftKey) ed.undo();
  else if ((k === "z" && e.shiftKey) || k === "y") ed.redo();
  else if (k === "s") void ed.save();
  else return false;
  e.preventDefault();
  e.stopPropagation();
  return true;
}

/**
 * The figures over the HD picture, in the room preview (`width` × `height`
 * CSS pixels for the 320×152 room). Drag a figure to move it, drag the amber
 * line to move its cut; arrow keys nudge the selected one (shift: faster),
 * + and − resize it, Delete puts it back.
 */
export function SpotsLayer(props: { ed: SpotsEditor; width: number; height: number; left: number; top: number }) {
  const { ed, width, height } = props;
  const cv = useRef<HTMLCanvasElement>(null);
  const sx = width / ROOM_W;
  const sy = height / ROOM_H;
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(width * dpr);
    c.height = Math.round(height * dpr);
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = false;
    ed.figures.forEach((f, i) => {
      if (!f) return;
      const p = ed.placeOf(i);
      const b = placeBox(f.stamp.rect, p);
      ctx.save();
      if (p.cut !== undefined) {
        ctx.beginPath();
        ctx.moveTo((b.x - 1) * sx, -1);
        ctx.lineTo((b.x - 1) * sx, p.cut * sy);
        ctx.lineTo((b.x + b.w + 1) * sx, (p.cut + (p.tilt ?? 0) * ((b.w + 1) / b.w)) * sy);
        ctx.lineTo((b.x + b.w + 1) * sx, -1);
        ctx.closePath();
        ctx.clip();
      }
      ctx.drawImage(f.image, b.x * sx, b.y * sy, b.w * sx, b.h * sy);
      ctx.restore();
      const on = ed.sel === i;
      if (on || hover === i) {
        ctx.save();
        ctx.strokeStyle = on ? "#ffb000" : "rgba(255,255,255,0.6)";
        ctx.setLineDash(on ? [4, 3] : [2, 3]);
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x * sx + 0.5, b.y * sy + 0.5, b.w * sx - 1, b.h * sy - 1);
        ctx.restore();
      }
      if (on && p.cut !== undefined) {
        ctx.save();
        ctx.strokeStyle = "#ffb000";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo((b.x - 6) * sx, (p.cut - (p.tilt ?? 0) * (6 / b.w)) * sy);
        ctx.lineTo((b.x + b.w + 6) * sx, (p.cut + (p.tilt ?? 0) * ((b.w + 6) / b.w)) * sy);
        ctx.stroke();
        ctx.restore();
      }
    });
  }, [ed, width, height, sx, sy, hover]);

  const drag = useRef<{ i: number; what: "move" | "cut"; x: number; y: number; start: SpotPlace } | null>(null);
  const at = (e: PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: (e.clientX - r.left) / sx, y: (e.clientY - r.top) / sy };
  };
  const hit = (x: number, y: number): number | null => {
    for (let i = ed.figures.length - 1; i >= 0; i--) {
      const f = ed.figures[i];
      if (!f) continue;
      const p = ed.placeOf(i);
      const b = placeBox(f.stamp.rect, p);
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h && !belowCut(p, b, x, y)) return i;
    }
    return null;
  };
  const onCut = (i: number, x: number, y: number) => {
    const f = ed.figures[i];
    const p = ed.placeOf(i);
    if (!f || p.cut === undefined) return false;
    const b = placeBox(f.stamp.rect, p);
    if (x < b.x - 6 || x > b.x + b.w + 6) return false;
    const ly = p.cut + ((p.tilt ?? 0) * (x - b.x)) / b.w;
    return Math.abs(y - ly) * sy <= 5;
  };
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = at(e);
    e.currentTarget.focus();
    const i = ed.sel !== null && onCut(ed.sel, x, y) ? ed.sel : hit(x, y);
    ed.select(i);
    if (i === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { i, what: ed.sel === i && onCut(i, x, y) ? "cut" : "move", x, y, start: ed.placeOf(i) };
  };
  const move = (e: PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = at(e);
    const d = drag.current;
    if (!d) {
      setHover(hit(x, y));
      e.currentTarget.style.cursor = ed.sel !== null && onCut(ed.sel, x, y) ? "ns-resize" : hit(x, y) !== null ? "grab" : "default";
      return;
    }
    if (d.what === "cut") ed.update(d.i, (p) => ({ ...p, cut: r2(d.start.cut! + y - d.y) }));
    else ed.update(d.i, (p) => ({ ...p, dx: r2(d.start.dx + x - d.x), dy: r2(d.start.dy + y - d.y) }));
  };
  const up = () => {
    drag.current = null;
  };
  const key = (e: KeyboardEvent<HTMLCanvasElement>) => {
    if (spotsShortcut(ed, e)) return;
    const i = ed.sel;
    if (i === null) return;
    const step = e.shiftKey ? 2 : 0.25;
    const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    const m = moves[e.key];
    if (m) ed.update(i, (p) => ({ ...p, dx: p.dx + m[0], dy: p.dy + m[1] }));
    else if (e.key === "+" || e.key === "=") ed.update(i, (p) => ({ ...p, scale: Math.min(3, r2(p.scale * 100 + 2) / 100) }));
    else if (e.key === "-") ed.update(i, (p) => ({ ...p, scale: Math.max(0.3, r2(p.scale * 100 - 2) / 100) }));
    else if (e.key === "Delete" || e.key === "Backspace") ed.update(i, () => ({ ...NO_PLACE }));
    else if (e.key === "Escape") ed.select(null);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <canvas
      ref={cv}
      data-spots-layer
      data-testid="spots-layer"
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onPointerLeave={() => setHover(null)}
      onKeyDown={key}
      title="Drag a figure to where it stands in your picture. Arrow keys nudge it (shift: faster), + / − resize it, Delete puts it back. Ctrl+Z undo, Ctrl+S save."
      style={{ position: "absolute", left: props.left, top: props.top, width, height, outline: "none", touchAction: "none" }}
    />
  );
}

/** The spot editor's panel: show/hide, who to preview, the selected spot's size and cut, reset. */
export function SpotsControls(props: { ed: SpotsEditor | null; on: boolean; onToggle: (on: boolean) => void; havePicture: boolean }) {
  const { ed, on } = props;
  if (!props.havePicture) return null;
  if (!ed)
    return (
      <div className="small muted" style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
        👥 Characters: loading PERS.HSQ (the characters' sprites)…
      </div>
    );
  const i = ed.sel;
  const slot = i !== null ? ed.slots[i] : null;
  const p = i !== null ? ed.placeOf(i) : NO_PLACE;
  const fig = i !== null ? ed.figures[i] : null;
  const moved = ed.slots.filter((s) => !isUnmoved(ed.spots[spotKey(s)])).length;
  const savedMoved = ed.slots.filter((s) => !isUnmoved(ed.saved[spotKey(s)])).length;
  const box = fig ? placeBox(fig.stamp.rect, p) : null;
  const shortName = (id: string) => id.replace(/^room\//, "").replace("/", " ");
  const bar = (
    <div style={{ marginTop: 6, padding: 6, border: `1px solid ${ed.dirty ? "#ffb000" : "var(--border)"}`, borderRadius: 4 }} data-testid="spots-bar">
      <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn primary" onClick={() => void ed.save()} disabled={!ed.dirty} data-testid="spots-save" title="Keep these places (Ctrl+S): the Game tab uses them">
          💾 Save
        </button>
        <button className="btn" onClick={ed.cancel} disabled={!ed.dirty} data-testid="spots-cancel" title="Forget the changes: back to the saved places">
          ✕ Cancel
        </button>
        <button className="btn" onClick={ed.undo} disabled={!ed.canUndo} data-testid="spots-undo" title="Undo (Ctrl+Z)">
          ↶ Undo
        </button>
        <button className="btn" onClick={ed.redo} disabled={!ed.canRedo} title="Redo (Ctrl+Shift+Z)">
          ↷ Redo
        </button>
        <span className={ed.dirty ? "" : "muted"} style={ed.dirty ? { color: "#ffb000" } : undefined} data-testid="spots-state">
          {!ed.ready ? "loading…" : ed.dirty ? "● unsaved changes" : savedMoved ? `✓ saved (${savedMoved} moved)` : "where the game puts them"}
        </span>
      </div>
      {ed.status && (
        <div className="muted" style={{ marginTop: 4 }} data-testid="spots-status">
          {ed.status}
        </div>
      )}
      {ed.otherDrafts.length > 0 && (
        <div className="muted" style={{ marginTop: 4 }}>
          Also unsaved: {ed.otherDrafts.map(shortName).join(", ")} (open that room to save or cancel).
        </div>
      )}
    </div>
  );
  return (
    <div className="small" style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }} data-testid="spots-panel" onKeyDown={(e) => spotsShortcut(ed, e)}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
        <b>👥 Characters in the picture</b>
        <span className="muted">
          {ed.slots.length} spots{moved ? ` · ${moved} moved` : ""}
        </span>
      </div>
      <label className="row" style={{ gap: 4, marginTop: 6 }}>
        <input type="checkbox" checked={on} onChange={(e) => props.onToggle(e.target.checked)} data-testid="spots-on" /> show them on the picture
      </label>
      {(on || ed.dirty) && bar}
      {on && (
        <>
          <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: "wrap" }}>
            <span className="muted">standing there:</span>
            <select value={ed.previewLook} onChange={(e) => ed.setPreviewLook(+e.target.value)} title="Only for this preview: the game puts whoever is in the room there">
              <option value={-1}>everyone, in turn</option>
              {PREVIEW_LOOKS.map((l) => (
                <option key={l} value={l}>
                  {lookName(l)}
                </option>
              ))}
            </select>
          </div>
          <div className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
            Each figure is drawn as the game draws it, cut off by the original furniture. Drag one to where it stands in your picture; the
            Game tab moves the game's figures there.
          </div>
          <div className="row" style={{ gap: 3, marginTop: 6, flexWrap: "wrap" }}>
            {ed.slots.map((s, k) => (
              <button
                key={k}
                className={"btn" + (k === i ? " primary" : "")}
                style={{ padding: "1px 6px", minWidth: 26 }}
                onClick={() => ed.select(k === i ? null : k)}
                title={`Spot ${k + 1} at (${s.x}, ${s.y})${s.flags & 7 ? `, shrunk ${s.flags & 7}` : ""}${s.flags & 0x10 ? ", mirrored" : ""}`}
              >
                {k + 1}
                {!isUnmoved(ed.spots[spotKey(s)]) ? "•" : ""}
              </button>
            ))}
          </div>
          <label className="row" style={{ gap: 4, marginTop: 6 }}>
            <input type="checkbox" checked={ed.moveAll} onChange={(e) => ed.setMoveAll(e.target.checked)} /> move them all together
          </label>
          {slot && i !== null && (
            <div style={{ marginTop: 6, padding: 6, border: "1px solid var(--border)", borderRadius: 4 }} data-testid="spot-selected">
              <div>
                <b>Spot {i + 1}</b> <span className="muted">({slot.x}, {slot.y}){fig ? ` · ${lookName(fig.stamp.look)}` : ""}</span>
              </div>
              <div className="row" style={{ gap: 6, marginTop: 4, flexWrap: "wrap" }}>
                <span className="mono">
                  moved {p.dx >= 0 ? "+" : ""}
                  {p.dx}, {p.dy >= 0 ? "+" : ""}
                  {p.dy}
                </span>
                <button className="btn" onClick={() => ed.update(i, () => ({ ...NO_PLACE }))} disabled={isUnmoved(p)}>
                  ↺ back where the game puts it
                </button>
              </div>
              <label className="row" style={{ gap: 4, marginTop: 4 }}>
                <span className="muted" style={{ width: 36 }}>size</span>
                <input
                  type="range"
                  min={0.5}
                  max={2}
                  step={0.01}
                  value={p.scale}
                  onChange={(e) => ed.update(i, (q) => ({ ...q, scale: +e.target.value }))}
                  data-testid="spot-scale"
                />
                <span className="mono">×{p.scale.toFixed(2)}</span>
              </label>
              <label className="row" style={{ gap: 4, marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={p.cut !== undefined}
                  onChange={(e) =>
                    ed.update(i, (q) => {
                      if (!e.target.checked) {
                        const { cut: _c, tilt: _t, ...rest } = q;
                        return rest;
                      }
                      return { ...q, cut: box ? Math.round(box.y + box.h * 0.6) : 80, tilt: 0 };
                    })
                  }
                  data-testid="spot-cut-on"
                />
                hidden below a line of the picture (a table edge in front)
              </label>
              {p.cut !== undefined && (
                <>
                  <label className="row" style={{ gap: 4, marginTop: 4 }}>
                    <span className="muted" style={{ width: 36 }}>line</span>
                    <input type="range" min={0} max={ROOM_H} step={0.25} value={p.cut} onChange={(e) => ed.update(i, (q) => ({ ...q, cut: +e.target.value }))} />
                    <span className="mono">y {p.cut}</span>
                  </label>
                  <label className="row" style={{ gap: 4, marginTop: 4 }}>
                    <span className="muted" style={{ width: 36 }}>tilt</span>
                    <input type="range" min={-20} max={20} step={0.25} value={p.tilt ?? 0} onChange={(e) => ed.update(i, (q) => ({ ...q, tilt: +e.target.value }))} />
                    <span className="mono">{(p.tilt ?? 0) >= 0 ? "+" : ""}{p.tilt ?? 0}</span>
                  </label>
                  <div className="muted" style={{ marginTop: 2 }}>Or drag the amber line in the picture.</div>
                </>
              )}
            </div>
          )}
          <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
            <button className="btn" onClick={ed.resetAll} disabled={!moved} data-testid="spots-reset-all">
              ↺ all back where the game puts them
            </button>
          </div>
          <div className="muted" style={{ marginTop: 4, lineHeight: 1.5 }}>
            Click a figure, then arrow keys nudge it (shift: faster), + / − resize it, Delete puts it back. Nothing changes in the game until you
            press 💾 Save (Ctrl+S); ✕ Cancel goes back to what's saved, ↶ Undo (Ctrl+Z) one step. To remove this room's placement: ↺ all back,
            then Save.
          </div>
        </>
      )}
    </div>
  );
}
