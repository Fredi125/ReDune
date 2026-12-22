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
import { parsePortrait, portraitImage } from "../codecs/portrait";
import { loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import {
  belowCut,
  CHAR_LOOKS,
  LOOK_SHEET,
  charTemplate,
  charTemplateSize,
  encodeSpots,
  hdCharPath,
  fitCharPicture,
  fitWidePicture,
  wideBox,
  keyBackground,
  lookOutline,
  lookImage,
  lookSize,
  parseCharPath,
  coveredAt,
  slotCovers,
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
  type CharFit,
  type CharStamp,
  type Outline,
  type SpotPlace,
  type Spots,
} from "../game/hdChars";
import { hdRoomId, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { charPrompt, CHAR_INFO } from "../game/hdPrompts";
import { parseQuestCharPath } from "../game/hdVillage";
import { questChar } from "../engine/villages";
import { renderRoomIndexed } from "../game/roomRender";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";

/** The figures shown at the spots when "everyone" is picked: one each, in turn. */
const MIX = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16];
const PREVIEW_LOOKS = CHAR_LOOKS.map((l) => l.look);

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
  /**
   * Per slot: the preview figure as the game draws it there (`image`), where
   * the furniture in front covers its box (`cover`, alpha), and its HD
   * picture if the profile has one.
   */
  figures: ({ stamp: CharStamp; image: HTMLCanvasElement; cover: HTMLCanvasElement; pic: CharPicture | null } | null)[];
  /** The characters' sprites (PERS.HSQ) and the room's colours, for templates. */
  pers: SpriteFile;
  /** Where the game files are found (the close-ups, LETO.HSQ …). */
  source: AssetSource;
  palette: Map<number, RGB> | null;
  /**
   * A look's own colours for its template and thumbnail: the room's, with the
   * sheet it needs on top (the green Fremen's robe: SIET1.HSQ, `LOOK_SHEET`).
   */
  lookPalette(look: number): Map<number, RGB> | null;
  /** The characters' HD pictures in the active profile, by look. */
  pics: Map<number, CharPicture>;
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
  /** Put this character first in the mix (the picture just added). */
  setLead(look: number): void;
  status: string;
  /** Unsaved changes in this room. */
  dirty: boolean;
  /** Other rooms with unsaved changes (ids). */
  otherDrafts: string[];
  /** The saved spots are loaded (editing waits for them). */
  ready: boolean;
}

/**
 * A spots file's draft (the Rooms tab's placement editors): what's saved in
 * the active profile, the draft on top (kept per profile and file, with
 * undo, until Save or Cancel), and the changes. `keys`: the spots' keys in
 * the file, in the order the editor numbers them.
 */
export function useSpotsDraft(id: string, path: string, keys: string[]) {
  const pf = useProfiles();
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
  const placeOf = useCallback((i: number) => (keys[i] ? spots[keys[i]] ?? NO_PLACE : NO_PLACE), [keys, spots]);
  const update = useCallback(
    (i: number, f: (p: SpotPlace) => SpotPlace) =>
      change((cur) => {
        const out = { ...cur };
        const targets = moveAll ? keys.map((_, k) => k) : [i];
        const was = cur[keys[i]] ?? NO_PLACE;
        const base = f(was);
        for (const k of targets) {
          const key = keys[k];
          const p = cur[key] ?? NO_PLACE;
          // Moving everyone: the same step for each; sizes and cuts stay each spot's own.
          out[key] = k === i ? base : { ...p, dx: p.dx + base.dx - was.dx, dy: p.dy + base.dy - was.dy };
        }
        return out;
      }),
    [change, keys, moveAll],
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

  return {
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
    status,
    dirty,
    otherDrafts,
    ready,
  };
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

  // The sheets some looks take colours from (LOOK_SHEET), loaded once.
  const [lookSheets, setLookSheets] = useState<Map<string, Map<number, RGB>>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    for (const name of new Set(Object.values(LOOK_SHEET))) {
      if (!name || lookSheets.has(name)) continue;
      source
        .find(name)
        .then((f) => f && live && setLookSheets((m) => new Map(m).set(name, loadSpriteFile(f.bytes).palette)))
        .catch(() => undefined);
    }
    return () => {
      live = false;
    };
  }, [enabled, source, lookSheets]);
  const lookPalette = useCallback(
    (look: number) => {
      const extra = LOOK_SHEET[look] ? lookSheets.get(LOOK_SHEET[look]!) : null;
      if (!extra) return palette;
      const m = new Map(palette ?? pers?.palette ?? []);
      extra.forEach((v, k) => m.set(k, v));
      return m;
    },
    [palette, pers, lookSheets],
  );

  const slots = useMemo(() => (section ? slotsOf(section) : []), [section]);
  const owner = useMemo(() => (enabled && section ? renderRoomIndexed(section, sprites).owner : null), [enabled, section, sprites]);
  const covers = useMemo(() => (owner ? slotCovers(owner, slots) : null), [owner, slots]);
  const [previewLook, setPreviewLook] = useState(-1);
  const [lead, setLead] = useState(-1);
  const pics = useCharPictures(pers, enabled);
  // The mix: the last picture added, the other painted characters, then everyone else.
  const mix = useMemo(() => {
    const painted = CHAR_LOOKS.map((l) => l.look).filter((l) => pics.has(l));
    return [...new Set([...(pics.has(lead) ? [lead] : []), ...painted, ...MIX])];
  }, [pics, lead]);
  const figures = useMemo(() => {
    if (!pers || !palette || !owner) return [];
    return slots.map((slot, i) => {
      const look = previewLook >= 0 ? previewLook : mix[i % mix.length];
      const stamp = makeStamp(look, lookSprites(pers, look), palette, slot, owner);
      const img = stamp && stampImage(stamp);
      if (!stamp || !img) return null;
      const c = document.createElement("canvas");
      c.width = img.width;
      c.height = img.height;
      c.getContext("2d")?.putImageData(img, 0, 0);
      return { stamp, image: c, cover: coverCanvas(stamp, covers!), pic: pics.get(look) ?? null };
    });
  }, [pers, palette, owner, covers, slots, previewLook, pics, mix]);

  const keys = useMemo(() => slots.map(spotKey), [slots]);
  const d = useSpotsDraft(id, path, keys);

  if (!enabled || !id || !slots.length || pers === undefined) return null;
  if (pers === null) return null;
  return {
    id,
    path,
    slots,
    figures,
    pers,
    source,
    palette,
    lookPalette,
    pics,
    ...d,
    previewLook,
    setPreviewLook,
    setLead,
  };
}

const r2 = (v: number) => Math.round(v * 4) / 4;

/** Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Ctrl+S, in the picture and the panel. True when handled. */
/** A figure over the picture in a placement editor: where the game draws it, its game pixels and its HD picture. */
export interface LayerFigure {
  stamp: Pick<CharStamp, "rect" | "mirror" | "flipY">;
  image: HTMLCanvasElement;
  /** Where something in front hides it (alpha 255), as big as its box. */
  cover: HTMLCanvasElement;
  pic: { image: HTMLCanvasElement; wide?: boolean } | null;
}
/** What SpotsLayer needs of an editor (a room's, or a village square's). */
export type SpotsLayerEd = Pick<SpotsEditor, "placeOf" | "sel" | "select" | "update" | "undo" | "redo" | "save"> & { figures: (LayerFigure | null)[] };

function spotsShortcut(ed: Pick<SpotsEditor, "undo" | "redo" | "save">, e: KeyboardEvent<HTMLElement>): boolean {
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
export function SpotsLayer(props: { ed: SpotsLayerEd; width: number; height: number; left: number; top: number }) {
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
      const wb = f.pic?.wide ? wideBox(b) : b;
      const cutY = (x: number) => p.cut! + ((p.tilt ?? 0) * (x - b.x)) / b.w;
      ctx.save();
      if (p.cut !== undefined) {
        ctx.beginPath();
        ctx.moveTo((wb.x - 1) * sx, -1);
        ctx.lineTo((wb.x - 1) * sx, cutY(wb.x - 1) * sy);
        ctx.lineTo((wb.x + wb.w + 1) * sx, cutY(wb.x + wb.w + 1) * sy);
        ctx.lineTo((wb.x + wb.w + 1) * sx, -1);
        ctx.closePath();
        ctx.clip();
      }
      if (f.pic) drawPicture(ctx, f, wb, sx, sy, dpr);
      else ctx.drawImage(f.image, b.x * sx, b.y * sy, b.w * sx, b.h * sy);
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
            <select
              value={ed.previewLook}
              onChange={(e) => ed.setPreviewLook(+e.target.value)}
              title="Only for this preview: the game puts whoever is in the room there"
              data-testid="spots-preview-look"
            >
              <option value={-1}>a mix (painted ones first)</option>
              {PREVIEW_LOOKS.map((l) => (
                <option key={l} value={l}>
                  {lookName(l)} at every spot
                </option>
              ))}
            </select>
          </div>
          {ed.previewLook >= 0 && (
            <div className="muted" style={{ marginTop: 4, lineHeight: 1.5 }} data-testid="spots-preview-note">
              Only in this preview: {lookName(ed.previewLook)} stands at every spot, to line them all up. In the game each spot shows whoever
              the story puts there.{" "}
              <button className="btn" style={{ padding: "0 6px" }} onClick={() => ed.setPreviewLook(-1)}>
                show a mix
              </button>
            </div>
          )}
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
      <CharPictures
        ed={ed}
        onPreview={(look) => {
          ed.setPreviewLook(look);
          if (!on) props.onToggle(true);
        }}
        onAdded={(look) => {
          ed.setLead(look);
          ed.setPreviewLook(-1);
          if (!on) props.onToggle(true);
        }}
      />
    </div>
  );
}

// ---- HD pictures of the characters ----------------------------------------

export interface CharPicture {
  look: number;
  path: string;
  /** Background already taken out (hdChars.ts keyBackground), as the Game tab draws it. */
  image: HTMLCanvasElement;
  /** The file as added (to download it unchanged). */
  blob: Blob;
  /** Drawn over the widened box (hdChars.ts wideBox: a village's person). */
  wide?: boolean;
}

/** Where the furniture hides the figure in its box (hdChars.ts slotCovers, as the Game tab does): alpha 255 there. */
function coverCanvas(st: CharStamp, covers: Uint8Array): HTMLCanvasElement {
  const { x, y, w, h } = st.rect;
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = c.getContext("2d");
  if (!ctx || w <= 0 || h <= 0) return c;
  const img = ctx.createImageData(w, h);
  for (let yy = 0; yy < h; yy++)
    for (let xx = 0; xx < w; xx++) {
      const rx = x + xx;
      const ry = y + yy;
      if (rx < 0 || ry < 0 || rx >= ROOM_W || ry >= ROOM_H) continue;
      if (coveredAt(covers, st.slot.index, ry * ROOM_W + rx)) img.data[(yy * w + xx) * 4 + 3] = 255;
    }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** A figure's HD picture in its placed box, mirrored like the slot, with the furniture in front cut out (softly). */
function drawPicture(
  ctx: CanvasRenderingContext2D,
  f: LayerFigure,
  b: { x: number; y: number; w: number; h: number },
  sx: number,
  sy: number,
  dpr: number,
) {
  const bw = Math.max(1, Math.round(b.w * sx * dpr));
  const bh = Math.max(1, Math.round(b.h * sy * dpr));
  const tmp = document.createElement("canvas");
  tmp.width = bw;
  tmp.height = bh;
  const t = tmp.getContext("2d");
  if (!t || !f.pic) return;
  t.imageSmoothingEnabled = true;
  t.imageSmoothingQuality = "high";
  t.save();
  if (f.stamp.mirror) {
    t.translate(bw, 0);
    t.scale(-1, 1);
  }
  if (f.stamp.flipY) {
    t.translate(0, bh);
    t.scale(1, -1);
  }
  t.drawImage(f.pic.image, 0, 0, bw, bh);
  t.restore();
  t.globalCompositeOperation = "destination-out";
  t.drawImage(f.cover, 0, 0, bw, bh);
  ctx.drawImage(tmp, b.x * sx, b.y * sy, b.w * sx, b.h * sy);
}

/**
 * Decode a picture, take a plain background out and, if it isn't the
 * template's shape, lay it over the figure by its outline (as the Game tab
 * does: hdChars.ts keyBackground, fitCharPicture).
 */
async function readPicture(
  blob: Blob,
  outline: Outline | null,
  fitTo: (img: ImageData, outline: Outline) => CharFit | null = fitCharPicture,
): Promise<{ canvas: HTMLCanvasElement; picture: HTMLCanvasElement; keyed: number; fit: CharFit | null; size: { w: number; h: number } }> {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement("canvas");
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const keyed = keyBackground(img);
  if (keyed > 0) ctx.putImageData(img, 0, 0);
  const fit = outline ? fitTo(img, outline) : null;
  const size = { w: c.width, h: c.height };
  if (!fit) return { canvas: c, picture: c, keyed, fit, size };
  const out = document.createElement("canvas");
  out.width = fit.width;
  out.height = fit.height;
  const octx = out.getContext("2d")!;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = "high";
  octx.drawImage(c, fit.sx, fit.sy, fit.sw, fit.sh, fit.dx, fit.dy, fit.dw, fit.dh);
  return { canvas: out, picture: c, keyed, fit, size };
}

const picCache = new WeakMap<Blob, Promise<HTMLCanvasElement | null>>();

/** The characters' HD pictures in the active profile (HD/CHAR/0XNN.PNG), decoded. */
export function useCharPictures(pers: SpriteFile | null | undefined, enabled = true): Map<number, CharPicture> {
  const pf = useProfiles();
  const files = useMemo(() => (pf.active?.files ?? []).filter((f) => parseCharPath(f.path) !== null), [pf.active]);
  const [pics, setPics] = useState<Map<number, CharPicture>>(new Map());
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    Promise.all(
      files.map(async (f) => {
        let p = picCache.get(f.blob);
        if (!p) {
          const look = parseCharPath(f.path)!;
          p = readPicture(f.blob, pers ? lookOutline(lookSprites(pers, look)) : null)
            .then((r) => r.canvas)
            .catch(() => null);
          picCache.set(f.blob, p);
        }
        const image = await p;
        return image ? { look: parseCharPath(f.path)!, path: f.path, image, blob: f.blob } : null;
      }),
    ).then((list) => {
      if (live) setPics(new Map(list.filter((x): x is CharPicture => !!x).map((x) => [x.look, x])));
    });
    return () => {
      live = false;
    };
  }, [files, enabled, pers]);
  return pics;
}

/**
 * The village people's HD pictures in the active profile
 * (HD/QUEST/<ID>.PNG, game/hdVillage.ts), decoded and fitted by the outline
 * of the look they stand in for, as the Play and Game tabs draw them.
 */
export function useQuestPictures(pers: SpriteFile | null | undefined): Map<string, CharPicture> {
  const pf = useProfiles();
  const files = useMemo(() => (pf.active?.files ?? []).filter((f) => parseQuestCharPath(f.path) !== null), [pf.active]);
  const [pics, setPics] = useState<Map<string, CharPicture>>(new Map());
  useEffect(() => {
    if (!pers) return;
    let live = true;
    Promise.all(
      files.map(async (f) => {
        const id = parseQuestCharPath(f.path)!;
        const look = questChar(id)!.look;
        let p = questPicCache.get(f.blob);
        if (!p) {
          p = readPicture(f.blob, lookOutline(lookSprites(pers, look)), fitWidePicture)
            .then((r) => r.canvas)
            .catch(() => null);
          questPicCache.set(f.blob, p);
        }
        const image = await p;
        return image ? ([id, { look, path: f.path, image, blob: f.blob, wide: true }] as [string, CharPicture]) : null;
      }),
    ).then((list) => {
      if (live) setPics(new Map(list.filter((x): x is [string, CharPicture] => !!x)));
    });
    return () => {
      live = false;
    };
  }, [files, pers]);
  return pics;
}
const questPicCache = new WeakMap<Blob, Promise<HTMLCanvasElement | null>>();

/** How much the close-up is blown up (sharp pixels): 148×152 → 592×608 for Leto. */
const CLOSE_UP_SCALE = 4;

const fileStem = (look: number) => `CHAR_${look.toString(16).toUpperCase().padStart(2, "0")}_${lookName(look).replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "")}`;

function toPng(img: { width: number; height: number; data: Uint8ClampedArray }): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  const id = ctx.createImageData(img.width, img.height);
  id.data.set(img.data);
  ctx.putImageData(id, 0, 0);
  return new Promise((res) => c.toBlob(res, "image/png"));
}

const saveBlob = async (name: string, b: Blob | null) => {
  if (b) downloadBytes(name, new Uint8Array(await b.arrayBuffer()));
};

/** The original figure, small and sharp, for the list. */
function LookThumb(props: { pers: SpriteFile; palette: Map<number, RGB> | null; look: number; pic: CharPicture | undefined; height: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { pers, palette, look, pic, height } = props;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const src = pic ? null : palette ? lookImage(lookSprites(pers, look), palette) : null;
    const w = pic ? pic.image.width : src?.width ?? 1;
    const h = pic ? pic.image.height : (src?.height ?? 1) * 1.2;
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.max(1, Math.round((height * w) / h));
    c.width = cw * dpr;
    c.height = height * dpr;
    c.style.width = `${cw}px`;
    c.style.height = `${height}px`;
    ctx.clearRect(0, 0, c.width, c.height);
    if (pic) {
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(pic.image, 0, 0, c.width, c.height);
    } else if (src) {
      const t = document.createElement("canvas");
      t.width = src.width;
      t.height = src.height;
      const id = t.getContext("2d")!.createImageData(src.width, src.height);
      id.data.set(src.data);
      t.getContext("2d")!.putImageData(id, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(t, 0, 0, c.width, c.height);
    }
  }, [pers, palette, look, pic, height]);
  return <canvas ref={ref} style={{ background: "repeating-conic-gradient(#2a2a2a 0 25%, #1c1c1c 0 50%) 0 0 / 8px 8px", borderRadius: 2 }} />;
}

/**
 * The characters' HD pictures: one per look (the pose a character is drawn
 * with), each a template to paint over, add / replace, download, remove.
 */
export function CharPictures(props: { ed: SpotsEditor; onPreview: (look: number) => void; onAdded: (look: number) => void }) {
  const { ed } = props;
  const pf = useProfiles();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const forLook = useRef(0);
  const done = CHAR_LOOKS.filter((l) => ed.pics.has(l.look)).length;

  const template = async (look: number) => {
    const pal = ed.lookPalette(look);
    if (!pal) return;
    const sprites = lookSprites(ed.pers, look);
    const t = charTemplate(sprites, pal);
    if (!t) return;
    await saveBlob(`${fileStem(look)}_${t.width}x${t.height}.png`, await toPng(t));
  };
  /** The character's close-up (the talking head at rest), blown up sharp, to attach with the template. */
  const closeUp = async (look: number) => {
    const info = CHAR_INFO[look];
    if (!info) return;
    const found = await ed.source.find(info.portrait).catch(() => null);
    if (!found) {
      setMsg(`${info.portrait} isn't in your game files: add them in the 🕹 Game tab.`);
      return;
    }
    const file = loadSpriteFile(found.bytes);
    const p = parsePortrait(file);
    if (!p) {
      setMsg(`${info.portrait} has no close-up in it.`);
      return;
    }
    const img = portraitImage(file, p);
    const k = CLOSE_UP_SCALE;
    const big = { width: img.width * k, height: img.height * k, data: new Uint8ClampedArray(img.width * k * img.height * k * 4) };
    for (let y = 0; y < big.height; y++)
      for (let x = 0; x < big.width; x++) {
        const o = (y * big.width + x) * 4;
        const i = (Math.floor(y / k) * img.width + Math.floor(x / k)) * 4;
        big.data[o] = img.data[i];
        big.data[o + 1] = img.data[i + 1];
        big.data[o + 2] = img.data[i + 2];
        big.data[o + 3] = img.data[i + 3];
      }
    await saveBlob(`${fileStem(look)}_closeup_${info.portrait.replace(/\.HSQ$/i, "")}.png`, await toPng(big));
  };
  const prompt = (look: number) => {
    const text = charPrompt(look);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for ${lookName(look)} copied. Attach the ⤓ template first, then the ⤓ close-up.`),
      () => setMsg(text),
    );
  };
  const add = async (look: number, file: File) => {
    setBusy(look);
    setMsg("");
    try {
      const sprites = lookSprites(ed.pers, look);
      const { picture, keyed, fit, size } = await readPicture(file, lookOutline(sprites));
      const want = charTemplateSize(lookSize(sprites));
      const ext = /\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png";
      // A background taken out is kept as a PNG (with its transparency).
      // (The shape is fitted again on every load, so the file stays as painted.)
      const blob = keyed > 0 ? await new Promise<Blob | null>((res) => picture.toBlob(res, "image/png")) : file;
      if (!blob) throw new Error("couldn't encode the picture");
      const path = hdCharPath(look, keyed > 0 ? "PNG" : ext);
      const saved = await pf.addFiles([{ path, blob }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      const notes = [
        keyed > 0 ? `its plain background was taken out (${Math.round(keyed * 100)} % of the picture)` : "",
        keyed === 0 && !hasClearEdge(picture) ? "it has no transparent background, so the whole rectangle covers the room" : "",
        fit
          ? `it isn't the template's shape (${size.w}×${size.h}, the template is ${want.width}×${want.height}), so it's laid over the figure by its outline: head to feet, centred, not stretched${
              fit.clipped > 0.02 ? `; ${Math.round(fit.clipped * 100)} % of its width is outside the figure's box and is cut off` : ""
            }`
          : "",
      ].filter(Boolean);
      setMsg(`Added ${lookName(look)} to “${saved.profile.name}” as ${path}.${notes.length ? ` Note: ${notes.join("; ")}.` : ""} The Game tab draws it in every room with an HD picture.`);
      props.onAdded(look);
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (look: number) => {
    const p = ed.pics.get(look);
    if (!p) return;
    await pf.revert(keyOf(p.path));
    setMsg(`Removed ${p.path}: ${lookName(look)} is the game's own figure again.`);
  };

  return (
    <details style={{ marginTop: 8 }} data-testid="char-pictures">
      <summary style={{ cursor: "pointer" }}>
        <b>🖼 HD pictures of the characters</b>{" "}
        <span className="muted">
          {done} of {CHAR_LOOKS.length} painted
        </span>
      </summary>
      <div className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
        One picture per look (the pose a character is drawn with). Paint over the template: the whole figure at full size, facing the same
        way, on a transparent background (a plain one is taken out). The Game tab draws it wherever the game shows that character in a room
        with an HD picture: shrunk with distance, mirrored, behind the same furniture, at your spots. To make a figure look like the
        character's close-up (the face shown while you talk), give an image generator <b>📋 prompt</b> with the <b>⤓ template</b> and
        the <b>⤓ close-up</b> attached.
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="char-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(forLook.current, f);
        }}
      />
      <div style={{ marginTop: 6, display: "grid", gap: 4 }}>
        {CHAR_LOOKS.map((l) => {
          const pic = ed.pics.get(l.look);
          return (
            <div key={l.look} className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }} data-testid={`char-look-${l.look}`}>
              <button className="btn" style={{ padding: 2, lineHeight: 0 }} title="Preview this character at every spot (only here)" onClick={() => props.onPreview(l.look)}>
                <LookThumb pers={ed.pers} palette={ed.lookPalette(l.look)} look={l.look} pic={pic} height={36} />
              </button>
              <span style={{ minWidth: 0, flex: "1 1 120px" }}>
                {l.name}
                {pic ? <span style={{ color: "var(--green, #7c7)" }}> ✓</span> : null}
              </span>
              <button className="btn" style={{ padding: "1px 6px" }} onClick={() => void template(l.look)} title="The original figure blown up to the size to paint at">
                ⤓ template
              </button>
              {CHAR_INFO[l.look] && (
                <>
                  <button
                    className="btn"
                    style={{ padding: "1px 6px" }}
                    data-testid={`char-closeup-${l.look}`}
                    onClick={() => void closeUp(l.look)}
                    title={`The character's close-up from the game (${CHAR_INFO[l.look].portrait}), to attach with the template: the face, hair and clothes to give the figure`}
                  >
                    ⤓ close-up
                  </button>
                  <button
                    className="btn"
                    style={{ padding: "1px 6px" }}
                    data-testid={`char-prompt-${l.look}`}
                    onClick={() => prompt(l.look)}
                    title="Copy a prompt for an image generator: the figure, made to look like its close-up (attach the template, then the close-up)"
                  >
                    📋 prompt
                  </button>
                </>
              )}
              <button
                className="btn"
                style={{ padding: "1px 6px" }}
                disabled={busy !== null}
                onClick={() => {
                  forLook.current = l.look;
                  input.current?.click();
                }}
              >
                {busy === l.look ? "adding…" : pic ? "🖼 replace…" : "🖼 add…"}
              </button>
              {pic && (
                <>
                  <button className="btn" style={{ padding: "1px 6px" }} title={`Download ${pic.path}`} onClick={() => void saveBlob(`${fileStem(l.look)}.${pic.path.split(".").pop()!.toLowerCase()}`, pic.blob)}>
                    ⤓
                  </button>
                  <button className="btn" style={{ padding: "1px 6px" }} title="Remove it: the game's own figure again" onClick={() => void remove(l.look)}>
                    ✕
                  </button>
                </>
              )}
            </div>
          );
        })}
      </div>
      {msg && (
        <div className="muted" style={{ marginTop: 6 }} data-testid="char-pictures-status">
          {msg}
        </div>
      )}
    </details>
  );
}

function hasClearEdge(c: HTMLCanvasElement): boolean {
  const ctx = c.getContext("2d");
  if (!ctx) return false;
  const d = ctx.getImageData(0, 0, c.width, 1).data;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 250) return true;
  return false;
}
