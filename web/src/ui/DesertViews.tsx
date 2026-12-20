/**
 * Rooms tab → 🏜 Desert views: the views of the desert on foot (engine/
 * desert.ts desertView: the open dunes DN20–DN38, the green desert
 * VG01–VG10, chosen by where you are), each with HD pictures like a place's
 * view from outside: `HD/VIEW/DN24@09.PNG`, painted for one light and
 * recoloured for the others (keyframes for more lights), used by the Play
 * tab and recognised in the Game tab.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { skyPalette, skyPaletteId } from "../codecs/sky";
import { decodeSprite, loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { SalSection } from "../codecs/sal";
import type { AssetSource } from "../game/assetSource";
import { hdViewId, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { lightTime, skyName } from "../game/hdSky";
import { desertViewPrompt } from "../game/hdPrompts";
import { renderRoomIndexed, type RoomRender } from "../game/roomRender";
import { HdPictureControls, hdTarget, useHdPictures, useHdShown } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { hdIdsOf } from "./RoomPlaces";

/** The views on foot: the dunes (res 0x42–0x54), then the green desert (0x88–0x91). */
export const DESERT_VIEWS: { name: string; green: boolean }[] = [
  ...Array.from({ length: 19 }, (_, i) => ({ name: `DN${20 + i}`, green: false })),
  ...Array.from({ length: 10 }, (_, i) => ({ name: `VG${String(i + 1).padStart(2, "0")}`, green: true })),
];

/** How many of the desert views a profile has a picture of. */
export function desertViewsDone(ids: Set<string>): number {
  return DESERT_VIEWS.filter((v) => ids.has(hdViewId(v.name))).length;
}

const EMPTY_SECTION = { index: 0, offset: 0, size: 0, spriteSlots: 0, commands: [] } as unknown as SalSection;
const SCALE = 2;

type Got<T> = T | "missing" | null;

/** The view's pixels in a palette (undrawn = colour 0, black), into a canvas `w` wide. */
function paint(c: HTMLCanvasElement, render: RoomRender, palette: Map<number, RGB>, w: number) {
  const small = document.createElement("canvas");
  small.width = ROOM_W;
  small.height = ROOM_H;
  const sctx = small.getContext("2d")!;
  const img = sctx.createImageData(ROOM_W, ROOM_H);
  for (let i = 0; i < ROOM_W * ROOM_H; i++) {
    const c = palette.get(render.drawn[i] ? render.index[i] : 0) ?? [0, 0, 0];
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  sctx.putImageData(img, 0, 0);
  c.width = w;
  c.height = Math.round((w * ROOM_H) / ROOM_W);
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = w < ROOM_W;
  ctx.drawImage(small, 0, 0, c.width, c.height);
}

function ViewCanvas(props: { render: RoomRender | null; palette: Map<number, RGB> | null; width: number; testid?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (ref.current && props.render && props.palette) paint(ref.current, props.render, props.palette, props.width);
  }, [props.render, props.palette, props.width]);
  return <canvas ref={ref} data-testid={props.testid} style={{ display: "block", width: props.width, height: Math.round((props.width * ROOM_H) / ROOM_W), background: "#000" }} />;
}

export function DesertViews(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const [sky, setSky] = useState<Got<SpriteFile>>(null);
  const [base, setBase] = useState<Map<number, RGB> | null>(null);
  const [views, setViews] = useState<Map<string, SpriteFile | "missing">>(new Map());
  const [sel, setSel] = useState(DESERT_VIEWS[0].name);
  const [hour, setHour] = useState(6);
  const [day, setDay] = useState(0);
  const [hdPreview, setHdPreview] = useState({ on: true, opacity: 1 });
  const [promptMsg, setPromptMsg] = useState<{ view: string; text: string; copied: boolean } | null>(null);
  const copyPrompt = () => {
    const text = desertViewPrompt(sel);
    const done = (copied: boolean) => setPromptMsg({ view: sel, text, copied });
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
    else done(false);
  };

  // The sky's colours, what stays in the DAC (colour 0, the characters'), and the 29 views (small files).
  useEffect(() => {
    let live = true;
    (async () => {
      const read = async (n: string) => {
        const f = await source.find(n).catch(() => null);
        try {
          return f ? loadSpriteFile(f.bytes) : null;
        } catch {
          return null;
        }
      };
      const [s, pers] = await Promise.all([read("SKYDN.HSQ"), read("PERS.HSQ")]);
      if (!live) return;
      setSky(s ?? "missing");
      const b = new Map<number, RGB>([[0, [0, 0, 0]]]);
      pers?.palette.forEach((v, k) => b.set(k, v));
      setBase(b);
      const got = new Map<string, SpriteFile | "missing">();
      for (const v of DESERT_VIEWS) got.set(v.name, (await read(`${v.name}.HSQ`)) ?? "missing");
      if (live) setViews(got);
    })();
    return () => {
      live = false;
    };
  }, [source, pf.activeId]);

  const backdropOf = (name: string): Sprite | null => {
    const f = views.get(name);
    if (!f || f === "missing" || !f.count) return null;
    try {
      const s = decodeSprite(f.data, 0);
      return s.depth === 8 && s.width && s.height ? s : null;
    } catch {
      return null;
    }
  };
  const renders = useMemo(() => {
    const m = new Map<string, RoomRender>();
    for (const v of DESERT_VIEWS) {
      const b = backdropOf(v.name);
      if (b) m.set(v.name, renderRoomIndexed(EMPTY_SECTION, null, undefined, b));
    }
    return m;
  }, [views]); // eslint-disable-line react-hooks/exhaustive-deps
  const paletteOf = useCallback(
    (name: string, l: number): Map<number, RGB> | null => {
      if (!sky || sky === "missing" || !base) return null;
      const m = new Map(base);
      skyPalette(sky, l, "SKYDN.HSQ")?.forEach((v, k) => m.set(k, v));
      const f = views.get(name);
      if (f && f !== "missing") f.palette.forEach((v, k) => m.set(k, v));
      return m;
    },
    [sky, base, views],
  );
  const light = skyPaletteId(hour, day);
  const render = renders.get(sel) ?? null;
  const paletteAt = useCallback((l: number) => paletteOf(sel, l), [paletteOf, sel]);
  const palette = useMemo(() => paletteAt(light), [paletteAt, light]);
  const thumbPal = useMemo(() => new Map(DESERT_VIEWS.map((v) => [v.name, paletteOf(v.name, light)])), [paletteOf, light]);
  const target = useMemo(() => hdTarget("", 0, sel, true), [sel]);
  const pics = useHdPictures(target);
  const shown = useHdShown(pics, target, light, render, paletteAt, hdPreview.on);
  const ids = useMemo(() => hdIdsOf(pf.active?.files), [pf.active]);
  const missing = DESERT_VIEWS.filter((v) => views.get(v.name) === "missing").map((v) => v.name);
  const selInfo = DESERT_VIEWS.find((v) => v.name === sel)!;

  return (
    <div className="panel" data-testid="desert-views" style={{ padding: 12 }}>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <b>🏜 Desert views</b>
        <span className="muted small">
          {desertViewsDone(ids)} of {DESERT_VIEWS.length} painted
        </span>
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        What you see on foot in the desert: away from any place, each square shows one of the 19 dune views (DN20–DN38), or one of the 10 green
        ones (VG01–VG10) once the Fremen's work has turned the desert there green; it depends on where you are. Each takes an HD picture like a
        place's view from outside: paint it for one light, it's recoloured for every other hour (more pictures for other lights are keyframes).
        The Play tab shows them, the Game tab puts them over the game.
      </div>
      {sky === "missing" && <div className="small" style={{ marginTop: 6 }}>SKYDN.HSQ (the sky's colours) isn't in your game files: add them in the 🕹 Game tab.</div>}
      {missing.length > 0 && missing.length < DESERT_VIEWS.length && <div className="small muted">Not in your game files: {missing.join(", ")}.</div>}
      {missing.length === DESERT_VIEWS.length && <div className="small" style={{ marginTop: 6 }}>The desert views (DN20–DN38, VG01–VG10) aren't in your game files: add them in the 🕹 Game tab.</div>}
      {(["dunes", "green"] as const).map((g) => (
        <div key={g} style={{ marginTop: 10 }}>
          <div className="small muted" style={{ marginBottom: 4 }}>
            {g === "dunes" ? "The open dunes (DN20–DN38)" : "The green desert (VG01–VG10)"}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {DESERT_VIEWS.filter((v) => v.green === (g === "green")).map((v) => {
              const done = ids.has(hdViewId(v.name));
              return (
                <button
                  key={v.name}
                  className={"btn tiny" + (v.name === sel ? " primary" : "")}
                  style={{ padding: 3, display: "flex", flexDirection: "column", alignItems: "center", gap: 2 }}
                  data-testid={`desert-view-${v.name}`}
                  onClick={() => setSel(v.name)}
                  title={`${v.name}${done ? ": has an HD picture" : ""}`}
                >
                  <ViewCanvas render={renders.get(v.name) ?? null} palette={thumbPal.get(v.name) ?? null} width={80} />
                  <span>
                    {v.name}
                    {done ? <span style={{ color: "var(--green, #7c7)" }}> ✓</span> : null}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
      <div className="row" style={{ gap: 12, marginTop: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
        <div style={{ position: "relative", lineHeight: 0 }}>
          <ViewCanvas render={render} palette={palette} width={ROOM_W * SCALE} testid="desert-view-canvas" />
          {shown && hdPreview.on && (
            <img
              src={shown.url}
              alt="HD picture"
              data-testid="desert-view-hd"
              title={shown.recoloured ? "Your HD picture, recoloured for this light as the game shows it" : "Your HD picture"}
              style={{ position: "absolute", left: 0, top: 0, width: ROOM_W * SCALE, height: ROOM_H * SCALE, opacity: hdPreview.opacity, pointerEvents: "none" }}
            />
          )}
        </div>
        <div className="col small" style={{ gap: 6, flex: "1 1 260px", minWidth: 240 }}>
          <div>
            <b>{sel}</b> <span className="muted">· {selInfo.green ? "the green desert" : "the open dunes"}</span>
          </div>
          <div className="row" style={{ gap: 4 }}>
            <span className="muted" title="The views take their colours from SKYDN.HSQ, picked by the time of day.">
              light:
            </span>
            <select value={hour} onChange={(e) => setHour(+e.target.value)} title="Game hour (0–15)" data-testid="desert-view-hour">
              {Array.from({ length: 16 }, (_, h) => (
                <option key={h} value={h}>
                  hour {h}
                </option>
              ))}
            </select>
            <select value={day} onChange={(e) => setDay(+e.target.value)} title="The sky palette also changes over an 8-day cycle.">
              {Array.from({ length: 8 }, (_, d) => (
                <option key={d} value={d}>
                  day {d + 1}
                </option>
              ))}
            </select>
            <span className="muted">{skyName(light)}</span>
          </div>
          <div className="row" style={{ gap: 6, alignItems: "baseline", flexWrap: "wrap" }}>
            <button
              className="btn small"
              data-testid="desert-view-prompt"
              onClick={copyPrompt}
              title="Copy a prompt for an image generator: attach the ⤓ template with it (and, for the style, a view you've already painted)."
            >
              📋 prompt
            </button>
            {promptMsg?.view === sel && promptMsg.copied && (
              <span className="muted" data-testid="desert-view-prompt-note">
                Copied ({selInfo.green ? "green desert" : "open dunes"}): attach the ⤓ template with it, and a view you've already painted for the style.
              </span>
            )}
          </div>
          {promptMsg?.view === sel && !promptMsg.copied && (
            <textarea readOnly value={promptMsg.text} rows={10} style={{ width: "100%", fontSize: 11 }} data-testid="desert-view-prompt-text" onFocus={(e) => e.currentTarget.select()} />
          )}
          {render && sky && sky !== "missing" && (
            <HdPictureControls
              target={target}
              roomLabel={`desert view ${sel}`}
              render={render}
              palette={palette}
              light={light}
              pics={pics}
              shown={shown}
              preview={hdPreview}
              onPreview={setHdPreview}
              paletteAt={paletteAt}
              onLight={(l) => {
                const t = lightTime(l);
                setHour(t.hour);
                setDay(t.day);
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
