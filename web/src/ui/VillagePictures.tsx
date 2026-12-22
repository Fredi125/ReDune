/**
 * Rooms tab → 🏜 Desert meetings → 🏘 Village squares: the two squares
 * beside each village (engine/villages.ts: the market square to the west,
 * the houses to the east) and the people met there, edited apart
 * (game/hdVillage.ts):
 *
 * - a square's picture, one per village and square, painted with nobody at
 *   the people's spots (template, prompt, add / replace / download /
 *   remove), previewed recoloured for the hour;
 * - where its people stand on it (a spots file keyed by their ids, dragged
 *   over the picture with save / cancel / undo as for the rooms);
 * - each person's own picture (HD/QUEST/<ID>.PNG), the same in every
 *   village.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { RGB, SpriteFile } from "../codecs/sprite";
import type { EventKind, EventRules } from "../engine/encounters";
import type { Scene, SceneFiles } from "../engine/scene";
import { questChar, QUEST_CHARS, villageTile, villageTileId, VILLAGE_TILES, VILLAGE_VIEWS, type VillageTile } from "../engine/villages";
import { keyOf } from "../game/files";
import { charTemplate, isUnmoved, lookImage, lookName, lookSprites, NO_PLACE, placeBox } from "../game/hdChars";
import { memoryAt } from "../game/hdEvents";
import { ROOM_H, ROOM_W } from "../game/hdOverlay";
import {
  drawVillageTile,
  parseVillagePath,
  questCharPath,
  questCharPrompt,
  tileFigures,
  villageSpotsPath,
  villageTilePath,
  villageTilePrompt,
  villageTileScene,
} from "../game/hdVillage";
import { applyColourMap } from "../game/hdVehicles";
import { indexPlayHd, peopleMap, PlayHd } from "../game/playHd";
import { SpotsLayer, useCharPictures, useQuestPictures, useSpotsDraft, type LayerFigure, type SpotsLayerEd } from "./CharSpots";
import { PictureButtons } from "./EventPictures";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";

/** The preview's size (CSS pixels): the screen's shape, as the templates. */
const PREVIEW_W = 640;
const PREVIEW_H = Math.round((PREVIEW_W * HD_TEMPLATE.h) / HD_TEMPLATE.w);

const TILE_ICON: Record<VillageTile, string> = { market: "🏪", homes: "🏠" };
const SIDE: Record<VillageTile, string> = { market: "west", homes: "east" };

const toBlob = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise((res) => c.toBlob(res, "image/png"));
const download = async (name: string, b: Blob | null) => {
  if (b) downloadBytes(name, new Uint8Array(await b.arrayBuffer()));
};
const rgbaCanvas = (img: { width: number; height: number; data: Uint8ClampedArray | Uint8Array }) => {
  const c = document.createElement("canvas");
  c.width = img.width;
  c.height = img.height;
  const id = new ImageData(img.width, img.height);
  id.data.set(img.data);
  c.getContext("2d")!.putImageData(id, 0, 0);
  return c;
};

/** A figure's own game pixels, in its box. */
function figureCanvas(scene: Scene, owner: number, box: { x: number; y: number; w: number; h: number }): HTMLCanvasElement {
  const w = Math.max(1, box.w);
  const h = Math.max(1, box.h);
  const img = new ImageData(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const rx = box.x + x;
      const ry = box.y + y;
      if (rx < 0 || ry < 0 || rx >= ROOM_W || ry >= ROOM_H) continue;
      const i = ry * ROOM_W + rx;
      if (scene.owner[i] !== owner) continue;
      const c = scene.palette.get(scene.index[i]) ?? [0, 0, 0];
      const o = (y * w + x) * 4;
      img.data[o] = c[0];
      img.data[o + 1] = c[1];
      img.data[o + 2] = c[2];
      img.data[o + 3] = 255;
    }
  return rgbaCanvas(img);
}

export function VillagePictures(props: {
  files: SceneFiles;
  hour: number;
  rules: EventRules;
  isOn: (kind: EventKind) => boolean;
  toggle: (kind: EventKind, on: boolean) => void;
  setMsg: (m: string) => void;
}) {
  const { files, hour, rules, setMsg } = props;
  const pf = useProfiles();
  const all = useMemo(() => pf.active?.files ?? [], [pf.active?.files]);
  const [view, setView] = useState(1);
  const [tile, setTile] = useState<VillageTile>("market");
  const [people, setPeople] = useState(true);
  const info = villageTile(tile)!;
  const vname = VILLAGE_VIEWS.find((v) => v.view === view)?.name ?? `village ${view}`;

  // the squares' pictures in the profile, by `<tile><view>`
  const squarePics = useMemo(() => {
    const m = new Map<string, (typeof all)[number]>();
    for (const f of all) {
      const v = parseVillagePath(f.path);
      if (v && !v.spots) m.set(`${v.tile}${v.view}`, f);
    }
    return m;
  }, [all]);
  const squarePic = squarePics.get(`${tile}${view}`) ?? null;

  const [pers, setPers] = useState<SpriteFile | null>(null);
  useEffect(() => {
    let live = true;
    void files.sheet("PERS.HSQ").then((p) => live && setPers(p?.file ?? null));
    return () => {
      live = false;
    };
  }, [files]);
  // everything HD the previews use: the square's picture (or the village's view picture) recoloured for the hour
  const hd = useMemo(() => (pers ? new PlayHd(indexPlayHd(all), pers) : null), [all, pers]);
  const charPics = useCharPictures(pers);
  const questPics = useQuestPictures(pers);

  // the square, empty and with its people, at the hour
  const [scenes, setScenes] = useState<{ key: string; empty: Scene; full: Scene } | null>(null);
  const sceneKey = `${view}|${tile}|${hour}`;
  useEffect(() => {
    let live = true;
    const mem = memoryAt(hour);
    void Promise.all([villageTileScene(mem, files, view, tile, false), villageTileScene(mem, files, view, tile, true)]).then(
      ([empty, full]) => live && setScenes({ key: sceneKey, empty, full }),
    );
    return () => {
      live = false;
    };
  }, [files, view, tile, hour, sceneKey]);
  const scene = scenes?.key === sceneKey ? scenes : null;

  // the picture under the people
  const bg = useRef<HTMLCanvasElement>(null);
  const [bgNote, setBgNote] = useState("");
  useEffect(() => {
    let live = true;
    const c = bg.current;
    if (!c || !scene) return;
    if (scene.empty.missing.length) {
      setBgNote(`missing ${scene.empty.missing.join(", ")}`);
      return;
    }
    void drawVillageTile(scene.empty, hd).then((t) => {
      if (!live) return;
      const dpr = window.devicePixelRatio || 1;
      c.width = Math.round(PREVIEW_W * dpr);
      c.height = Math.round(PREVIEW_H * dpr);
      const ctx = c.getContext("2d")!;
      ctx.imageSmoothingEnabled = !!t.path;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(t.canvas, 0, 0, c.width, c.height);
      setBgNote(
        t.path && squarePic && keyOf(t.path) === keyOf(squarePic.path)
          ? ""
          : t.path
            ? `no picture of this square yet: ${vname}'s view picture${info.mirror ? ", mirrored" : ""}`
            : `no picture yet: the game's view${info.mirror ? ", mirrored" : ""}`,
      );
    });
    return () => {
      live = false;
    };
  }, [scene, hd, squarePic, vname, info.mirror]);

  // where the people stand: a draft over the saved spots file
  const keys = useMemo(() => tileFigures(tile).map((f) => f.quest ?? ""), [tile]);
  const id = villageTileId(view, tile);
  const spotsPath = villageSpotsPath(view, tile);
  const d = useSpotsDraft(id, spotsPath, keys);
  const figures = useMemo<(LayerFigure | null)[]>(() => {
    if (!scene || !people) return keys.map(() => null);
    const light = peopleMap(scene.full);
    return keys.map((k) => {
      const f = scene.full.figures.find((x) => x.spot === k);
      if (!f) return null;
      const own = questPics.get(k) ?? charPics.get(f.look) ?? null;
      const pic = own && light ? { ...own, image: inLight(own.image, light) } : own;
      const cover = document.createElement("canvas");
      cover.width = cover.height = 1;
      return { stamp: { rect: f.box, mirror: f.mirror, flipY: f.flipY }, image: figureCanvas(scene.full, f.owner, f.box), cover, pic };
    });
  }, [scene, people, keys, questPics, charPics]);
  const ed: SpotsLayerEd = { ...d, figures };
  const sel = d.sel;
  const selKey = sel !== null ? keys[sel] : null;
  const p = sel !== null ? d.placeOf(sel) : NO_PLACE;
  const selFig = sel !== null ? figures[sel] : null;
  const selBox = selFig ? placeBox(selFig.stamp.rect, p) : null;
  const moved = keys.filter((k) => !isUnmoved(d.spots[k])).length;
  const savedMoved = keys.filter((k) => !isUnmoved(d.saved[k])).length;

  // ---- the square's picture -------------------------------------------------
  const squareInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  /** The template: the village's view picture if the profile has one (else the game's view), mirrored for the houses, nobody in it. */
  const squareTemplate = async () => {
    if (!scene) return;
    if (scene.empty.missing.length) {
      setMsg(`Not in your game files: ${scene.empty.missing.join(", ")}. Add them in the 🕹 Game tab.`);
      return;
    }
    const others = pers ? new PlayHd(indexPlayHd(all.filter((f) => !parseVillagePath(f.path))), pers) : null;
    const t = await drawVillageTile(scene.empty, others);
    const c = document.createElement("canvas");
    c.width = HD_TEMPLATE.w;
    c.height = HD_TEMPLATE.h;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingEnabled = !!t.path;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(t.canvas, 0, 0, c.width, c.height);
    await download(`VILLAGE_${tile.toUpperCase()}${view}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`, await toBlob(c));
    setMsg(
      t.path
        ? `Template from your picture of ${vname}'s view${info.mirror ? " (mirrored)" : ""}: 📋 prompt asks to keep its look.`
        : `Template: ${vname}'s view in the game${info.mirror ? " (mirrored)" : ""}, blown up. With a picture of the village's view in the profile, the template starts from it.`,
    );
  };
  const squarePrompt = () => {
    const text = villageTilePrompt(view, tile, { width: HD_TEMPLATE.w, height: HD_TEMPLATE.h }, hasViewPicture(all, view));
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for ${info.where} of ${vname} copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const squareAdd = async (file: File) => {
    setBusy("square");
    setMsg("");
    try {
      const ext = /\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png";
      const path = villageTilePath(view, tile, ext);
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (squarePic && keyOf(squarePic.path) !== keyOf(path)) pf.revert(keyOf(squarePic.path));
      setMsg(
        `Added to “${saved.profile.name}” as ${path}. Out of ${vname}, ${info.where} shows it every time (Play tab; Game tab over the game), recoloured for the hour, with the people drawn over it: drag them to where they stand in it below.`,
      );
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy("");
    }
  };

  // ---- the people's pictures ------------------------------------------------
  const personInput = useRef<HTMLInputElement>(null);
  const forPerson = useRef("");
  const palette: Map<number, RGB> | null = scene?.full.palette ?? null;
  const personFile = (qid: string) => all.find((f) => keyOf(f.path).startsWith(`HD/QUEST/${qid}.`)) ?? null;
  const personTemplate = async (qid: string) => {
    const c = questChar(qid);
    const pal = (await villageTileScene(memoryAt(6), files, view, tile, true)).palette;
    const t = c && pers ? charTemplate(lookSprites(pers, c.look), pal) : null;
    if (!t) {
      setMsg("PERS.HSQ isn't in your game files: add them in the 🕹 Game tab.");
      return;
    }
    await download(`QUEST_${qid}_${t.width}x${t.height}.png`, await toBlob(rgbaCanvas(t)));
  };
  const personPrompt = (qid: string) => {
    const text = questCharPrompt(qid);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for ${questChar(qid)?.name} copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const personAdd = async (qid: string, file: File) => {
    setBusy(qid);
    setMsg("");
    try {
      const ext = /\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png";
      const old = personFile(qid);
      const path = questCharPath(qid, ext);
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) pf.revert(keyOf(old.path));
      setMsg(`Added to “${saved.profile.name}” as ${path}: ${questChar(qid)?.name} in every village, fitted head to feet over the game's figure, recoloured for the hour.`);
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy("");
    }
  };

  const painted = (t: VillageTile) => VILLAGE_VIEWS.filter((v) => squarePics.has(`${t}${v.view}`)).length;

  return (
    <div data-testid="village-pictures">
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
        <b>🏘 Village squares</b>
        <span className="muted small">
          {squarePics.size} of {VILLAGE_VIEWS.length * VILLAGE_TILES.length} squares painted ·{" "}
          {QUEST_CHARS.filter((c) => personFile(c.id)).length} of {QUEST_CHARS.length} people
        </span>
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        Out of a village, the square west of it is its market square and the one east its houses (V on your map, always there). On market
        day (every {rules.market.every} days) traders wait on the market square; every {rules.sickChild.every} days a mother with a sick child
        waits at the houses (once Paul has stillsuits). One picture per square, with nobody at the people's spots: they're drawn over it, from
        their own pictures below (the same in every village), where you put them on it. A square without a picture shows the village's view
        picture (mirrored for the houses), else the game's.
      </div>

      <div className="row" style={{ gap: 4, flexWrap: "wrap", marginTop: 8 }}>
        {VILLAGE_VIEWS.map((v) => {
          const n = VILLAGE_TILES.filter((t) => squarePics.has(`${t.tile}${v.view}`)).length;
          return (
            <button
              key={v.view}
              className={"btn tiny" + (view === v.view ? " primary" : "")}
              onClick={() => setView(v.view)}
              data-testid={`village-view-${v.view}`}
              title={`VIL${v.view}.HSQ: ${n} of ${VILLAGE_TILES.length} squares painted`}
            >
              {v.name}
              {n ? <span style={{ color: "var(--green, #7c7)" }}> {n === VILLAGE_TILES.length ? "✓" : "½"}</span> : null}
            </button>
          );
        })}
      </div>
      <div className="row" style={{ gap: 4, flexWrap: "wrap", marginTop: 6, alignItems: "center" }}>
        {VILLAGE_TILES.map((t) => (
          <button
            key={t.tile}
            className={"btn tiny" + (tile === t.tile ? " primary" : "")}
            onClick={() => setTile(t.tile)}
            data-testid={`village-tile-${t.tile}`}
            title={`${t.about} (${painted(t.tile)} of ${VILLAGE_VIEWS.length} villages painted)`}
          >
            {TILE_ICON[t.tile]} {t.where} ({SIDE[t.tile]})
          </button>
        ))}
        <label className="row small" style={{ gap: 6, alignItems: "center", marginLeft: 8 }} title="Whether this meeting happens at all (the Play and Game tabs; saved in the profile's WORLD/EVENTS.JSON). The square is there either way.">
          <input type="checkbox" checked={props.isOn(info.kind)} data-testid={`event-on-${info.kind}`} onChange={(e) => props.toggle(info.kind, e.currentTarget.checked)} />
          {info.kind === "market" ? "market day" : "the sick child"}: {props.isOn(info.kind) ? "on in the game" : <span className="muted">off, the square stays quiet</span>}
        </label>
      </div>

      <div className="row" style={{ gap: 12, flexWrap: "wrap", alignItems: "flex-start", marginTop: 8 }}>
        <div className="col" style={{ gap: 4, width: PREVIEW_W, maxWidth: "100%" }}>
          <div style={{ position: "relative", width: PREVIEW_W, height: PREVIEW_H, maxWidth: "100%", overflow: "hidden", borderRadius: 4, background: "#000" }}>
            <canvas ref={bg} style={{ position: "absolute", left: 0, top: 0, width: PREVIEW_W, height: PREVIEW_H, imageRendering: "auto" }} data-testid="village-preview" />
            {people && <SpotsLayer ed={ed} width={PREVIEW_W} height={PREVIEW_H} left={0} top={0} />}
            {bgNote && (
              <span className="small" data-testid="village-preview-note" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.85, pointerEvents: "none" }}>
                {bgNote}
              </span>
            )}
          </div>
          <input
            ref={squareInput}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            style={{ display: "none" }}
            data-testid="village-square-input"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void squareAdd(f);
            }}
          />
          <PictureButtons
            name={`${TILE_ICON[tile]} ${info.where} of ${vname}`}
            id="village-square"
            path={squarePic?.path ?? null}
            busy={busy === "square"}
            disabled={busy !== ""}
            templateTitle="The village's view (your picture of it if the profile has one, else the game's), mirrored for the houses, nobody in it, blown up"
            onTemplate={() => void squareTemplate()}
            onPrompt={squarePrompt}
            onAdd={() => squareInput.current?.click()}
            onDownload={() => squarePic && void download(squarePic.path.split("/").pop()!, squarePic.blob)}
            onRemove={() => {
              if (!squarePic) return;
              pf.revert(keyOf(squarePic.path));
              setMsg(`Removed ${squarePic.path}: ${info.where} of ${vname} shows the village's view again.`);
            }}
          />
        </div>

        <div className="col small" style={{ gap: 6, flex: "1 1 260px", minWidth: 240 }} data-testid="village-spots" onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void d.save();
          }
        }}>
          <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <b>👥 Who stands where</b>
            <label className="row" style={{ gap: 4 }}>
              <input type="checkbox" checked={people} onChange={(e) => setPeople(e.target.checked)} data-testid="village-people-on" /> show them
            </label>
          </div>
          <div style={{ padding: 6, border: `1px solid ${d.dirty ? "#ffb000" : "var(--border)"}`, borderRadius: 4 }}>
            <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <button className="btn primary" onClick={() => void d.save()} disabled={!d.dirty} data-testid="village-spots-save" title="Keep these places (Ctrl+S): the Play and Game tabs use them">
                💾 Save
              </button>
              <button className="btn" onClick={d.cancel} disabled={!d.dirty} title="Forget the changes: back to the saved places">
                ✕ Cancel
              </button>
              <button className="btn" onClick={d.undo} disabled={!d.canUndo} title="Undo (Ctrl+Z)">
                ↶
              </button>
              <button className="btn" onClick={d.redo} disabled={!d.canRedo} title="Redo (Ctrl+Shift+Z)">
                ↷
              </button>
              <span className={d.dirty ? "" : "muted"} style={d.dirty ? { color: "#ffb000" } : undefined} data-testid="village-spots-state">
                {!d.ready ? "loading…" : d.dirty ? "● unsaved" : savedMoved ? `✓ saved (${savedMoved} moved)` : "where the game would put them"}
              </span>
            </div>
            {d.status && <div className="muted" style={{ marginTop: 4 }}>{d.status}</div>}
          </div>
          <div className="row" style={{ gap: 3, flexWrap: "wrap" }}>
            {keys.map((k, i) => (
              <button
                key={k}
                className={"btn tiny" + (i === sel ? " primary" : "")}
                onClick={() => d.select(i === sel ? null : i)}
                data-testid={`village-spot-${k}`}
              >
                {questChar(k)?.name ?? k}
                {!isUnmoved(d.spots[k]) ? " •" : ""}
              </button>
            ))}
          </div>
          {sel !== null && selKey && (
            <div style={{ padding: 6, border: "1px solid var(--border)", borderRadius: 4 }}>
              <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <b>{questChar(selKey)?.name}</b>
                <span className="mono muted">
                  moved {p.dx >= 0 ? "+" : ""}
                  {p.dx}, {p.dy >= 0 ? "+" : ""}
                  {p.dy}
                </span>
                <button className="btn tiny" onClick={() => d.update(sel, () => ({ ...NO_PLACE }))} disabled={isUnmoved(p)}>
                  ↺ back
                </button>
              </div>
              <label className="row" style={{ gap: 4, marginTop: 4 }}>
                <span className="muted" style={{ width: 36 }}>size</span>
                <input type="range" min={0.4} max={3} step={0.01} value={p.scale} onChange={(e) => d.update(sel, (q) => ({ ...q, scale: +e.target.value }))} data-testid="village-spot-scale" />
                <span className="mono">×{p.scale.toFixed(2)}</span>
              </label>
              <label className="row" style={{ gap: 4, marginTop: 4 }}>
                <input
                  type="checkbox"
                  checked={p.cut !== undefined}
                  onChange={(e) =>
                    d.update(sel, (q) => {
                      if (!e.target.checked) {
                        const { cut: _c, tilt: _t, ...rest } = q;
                        return rest;
                      }
                      return { ...q, cut: selBox ? Math.round(selBox.y + selBox.h * 0.75) : 120, tilt: 0 };
                    })
                  }
                />
                hidden below a line (a stall or a wall in front)
              </label>
              {p.cut !== undefined && (
                <label className="row" style={{ gap: 4, marginTop: 4 }}>
                  <span className="muted" style={{ width: 36 }}>line</span>
                  <input type="range" min={0} max={ROOM_H} step={0.25} value={p.cut} onChange={(e) => d.update(sel, (q) => ({ ...q, cut: +e.target.value }))} />
                  <span className="mono">y {p.cut}</span>
                </label>
              )}
            </div>
          )}
          <button className="btn tiny" style={{ alignSelf: "flex-start" }} onClick={d.resetAll} disabled={!moved}>
            ↺ all back where the game would put them
          </button>
          <div className="muted" style={{ lineHeight: 1.5 }}>
            Drag a person to where they stand in this square's picture; arrow keys nudge (shift: faster), + / − resize, Delete puts them back.
            Each village's square keeps its own places ({spotsPath}).
          </div>
        </div>
      </div>

      <div className="row" style={{ alignItems: "baseline", gap: 8, marginTop: 12 }}>
        <b>🧕 The people</b>
        <span className="muted small">the same picture in every village, drawn where you put them on each square</span>
      </div>
      <input
        ref={personInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="quest-char-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && forPerson.current) void personAdd(forPerson.current, f);
        }}
      />
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 8, marginTop: 6 }}>
        {QUEST_CHARS.map((c) => {
          const f = personFile(c.id);
          const where = VILLAGE_TILES.filter((t) => tileFigures(t.tile).some((x) => x.quest === c.id)).map((t) => t.where);
          return (
            <div key={c.id} className="row small" style={{ gap: 8, alignItems: "center", padding: 4, border: "1px solid var(--border)", borderRadius: 4 }} data-testid={`quest-char-${c.id}`}>
              <PersonThumb pers={pers} palette={palette} look={c.look} pic={questPics.get(c.id)?.image ?? null} />
              <div className="col" style={{ gap: 2, flex: 1 }}>
                <PictureButtons
                  name={c.name}
                  id={`quest-char-${c.id}`}
                  path={f?.path ?? null}
                  busy={busy === c.id}
                  disabled={busy !== ""}
                  templateTitle={`The game's figure drawn in their place (${lookName(c.look)}), blown up`}
                  onTemplate={() => void personTemplate(c.id)}
                  onPrompt={() => personPrompt(c.id)}
                  onAdd={() => {
                    forPerson.current = c.id;
                    personInput.current?.click();
                  }}
                  onDownload={() => f && void download(f.path.split("/").pop()!, f.blob)}
                  onRemove={() => {
                    if (!f) return;
                    pf.revert(keyOf(f.path));
                    setMsg(`Removed ${f.path}: ${c.name} is drawn from ${lookName(c.look)}'s HD picture if the profile has one, else the game's figure.`);
                  }}
                />
                <span className="muted">
                  {where.join(", ")}
                  {!f && charPics.has(c.look) ? ` · for now: your ${lookName(c.look)} picture` : ""}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Does the profile have a picture of the village's own view (any light)? */
function hasViewPicture(files: readonly { path: string }[], view: number): boolean {
  const re = new RegExp(`^HD/VIEW/VIL${view}@`);
  return files.some((f) => re.test(keyOf(f.path).replace(/^\/+/, "")));
}

/** A person's picture in the hour's light, as the game draws them on a square (playHd.ts peopleMap). */
function inLight(src: HTMLCanvasElement, light: Float32Array): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  applyColourMap(img.data, light);
  ctx.putImageData(img, 0, 0);
  return c;
}

/** A person's picture, or the game's figure for them, small. */
function PersonThumb(props: { pers: SpriteFile | null; palette: Map<number, RGB> | null; look: number; pic: HTMLCanvasElement | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { pers, palette, look, pic } = props;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const src = pic ?? (pers && palette ? (() => {
      const img = lookImage(lookSprites(pers, look), palette);
      return img ? rgbaCanvas(img) : null;
    })() : null);
    const h = 56;
    const ratio = src ? (pic ? src.width / src.height : src.width / (src.height * 1.2)) : 0.5;
    const w = Math.max(1, Math.round(h * ratio));
    const dpr = window.devicePixelRatio || 1;
    c.width = w * dpr;
    c.height = h * dpr;
    c.style.width = `${w}px`;
    c.style.height = `${h}px`;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!src) return;
    ctx.imageSmoothingEnabled = !!pic;
    ctx.drawImage(src, 0, 0, c.width, c.height);
  }, [pers, palette, look, pic]);
  return <canvas ref={ref} style={{ background: "repeating-conic-gradient(#2a2a2a 0 25%, #1c1c1c 0 50%) 0 0 / 8px 8px", borderRadius: 2, flex: "none" }} />;
}
