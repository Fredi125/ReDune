/**
 * Rooms tab: give the current room, or view from outside, an HD picture for
 * the Game tab.
 *
 * Indoor rooms have one picture, `HD/ROOM/<SAL>/<0xNN>.PNG` (hdOverlay.ts).
 * In the game it replaces the room's walls, floor and furniture; characters,
 * the cursor and the menu stay drawn by the game.
 *
 * Views from outside (`HD/VIEW/DS1@09.PNG`) and the palace balcony are lit by
 * the sky: a picture is painted for one light (the hour and day picked here)
 * and the Game tab recolours it for every other hour, the way the game
 * recolours its own picture (hdSky.ts). More pictures of the same view for
 * other lights are keyframes: the closest one is used. The preview here is
 * recoloured the same way, on the CPU.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { RGB } from "../codecs/sprite";
import type { RoomRender } from "../game/roomRender";
import { hdMime, hdRoomId, hdRoomPath, hdViewId, hdViewPath, parseHdPath, pictureLight, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { canonicalLight, colourTransfer, packPalette, pickKey, refStats, skyName, tintPicture } from "../game/hdSky";
import { useProfiles } from "./ProfileContext";

/** What a picture replaces: an indoor room, or a sky-lit view (a backdrop, or the balcony). */
export interface HdTarget {
  id: string;
  /** Lit by the sky: one picture per light painted, recoloured for the others. */
  sky: boolean;
  /** The profile path for a picture of this type (and light, when sky-lit). */
  path(ext: string, light: number | null): string;
  /** Start of a template's file name. */
  stem: string;
}

/** The target for a room's look, or for the backdrop a location's outside view shows. */
export function hdTarget(sal: string, sectionByte: number, backdrop: string | null, skyLit: boolean): HdTarget {
  if (backdrop) {
    const b = backdrop.toUpperCase().replace(/\.HSQ$/, "");
    return { id: hdViewId(b), sky: true, path: (ext, light) => hdViewPath(b, light ?? 9, ext), stem: b };
  }
  return {
    id: hdRoomId(sal, sectionByte),
    sky: skyLit,
    path: (ext, light) => hdRoomPath(sal, sectionByte, ext, skyLit ? light ?? 9 : null),
    stem: `${sal}_${sectionByte.toString(16).toUpperCase()}`,
  };
}

export interface HdPreview {
  url: string;
  path: string;
  width: number;
  height: number;
  /** The light a sky-lit picture was painted for (null indoors). */
  sky: number | null;
  /** The profile it's in. */
  source: string;
}

/** The size we suggest: the room as a 1080p 4:3 screen shows it. */
export const HD_TEMPLATE = { w: 1920, h: 1094 };

/** The target's pictures in the active profile (one indoors; one per light painted for a view), daytime first. */
export function useHdPictures(target: HdTarget | null): HdPreview[] {
  const pf = useProfiles();
  const files = useMemo(
    () => (target ? (pf.active?.files ?? []).filter((f) => parseHdPath(f.path)?.id === target.id) : []),
    [pf.active, target?.id], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [pics, setPics] = useState<HdPreview[]>([]);
  useEffect(() => {
    let live = true;
    const urls: string[] = [];
    (async () => {
      const out: HdPreview[] = [];
      for (const f of files) {
        const blob = new Blob([f.blob], { type: hdMime(f.path) });
        const bmp = await createImageBitmap(blob).catch(() => null);
        if (!live) return;
        if (!bmp) continue;
        const url = URL.createObjectURL(blob);
        urls.push(url);
        out.push({ url, path: f.path, width: bmp.width, height: bmp.height, sky: pictureLight(parseHdPath(f.path)!), source: `profile “${pf.active?.name ?? ""}”` });
        bmp.close();
      }
      out.sort((a, b) => (a.sky ?? 0) - (b.sky ?? 0));
      if (live) setPics(out);
    })();
    return () => {
      live = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [files]); // eslint-disable-line react-hooks/exhaustive-deps
  return pics;
}

const to6 = (v: number) => Math.max(0, Math.min(63, Math.round((v * 63) / 255)));
const expand6 = (v: number) => (v << 2) | (v >> 4);

/** The room in a palette as RGBA 320×152, at the levels the game shows (undrawn pixels are colour 0). */
function paletteImage(render: RoomRender, palette: Map<number, RGB>): Uint8Array {
  const out = new Uint8Array(ROOM_W * ROOM_H * 4);
  for (let i = 0; i < ROOM_W * ROOM_H; i++) {
    const ix = render.drawn[i] ? render.index[i] : 0;
    const c = palette.get(ix) ?? (ix === 0 ? ([0, 0, 0] as RGB) : undefined);
    if (!c) continue;
    out[i * 4] = expand6(to6(c[0]));
    out[i * 4 + 1] = expand6(to6(c[1]));
    out[i * 4 + 2] = expand6(to6(c[2]));
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The widest preview recoloured on the CPU. */
const PREVIEW_W = 960;

/**
 * A sky-lit picture recoloured from the light it was painted for (`ref`) to
 * another (`now`), as a PNG at most `maxW` wide: what the Game tab shows.
 */
async function recolouredPng(url: string, render: RoomRender, ref: Map<number, RGB>, now: Map<number, RGB>, maxW = Infinity): Promise<Blob | null> {
  const img = await fetch(url)
    .then((r) => r.blob())
    .then((b) => createImageBitmap(b))
    .catch(() => null);
  if (!img) return null;
  const w = Math.min(maxW, img.width);
  const h = Math.max(1, Math.round((img.height * w) / img.width));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) {
    img.close();
    return null;
  }
  ctx.drawImage(img, 0, 0, w, h);
  img.close();
  const data = ctx.getImageData(0, 0, w, h);
  const refImg = paletteImage(render, ref);
  tintPicture(data.data, w, h, colourTransfer(refStats(refImg), refImg, paletteImage(render, now)), data.data);
  ctx.putImageData(data, 0, 0);
  return new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
}

function saveBlob(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * What the Game tab would show for this light: indoors the picture; for a
 * sky-lit view the keyframe closest to the light, recoloured to it.
 */
export function useHdShown(
  pics: HdPreview[],
  target: HdTarget | null,
  light: number | null,
  render: RoomRender | null,
  paletteAt: (light: number) => Map<number, RGB> | null,
  on: boolean,
): { url: string; pic: HdPreview; recoloured: boolean } | null {
  const pick = useMemo(() => {
    if (!pics.length) return null;
    if (!target?.sky || light === null || !render) return { pic: pics[0], recolour: false };
    const hist = new Uint32Array(256);
    for (let i = 0; i < ROOM_W * ROOM_H; i++) hist[render.drawn[i] ? render.index[i] : 0]++;
    const now = paletteAt(light);
    if (!now) return { pic: pics[0], recolour: false };
    const votes = packPalette(now);
    const keys = pics.map((p) => ({ p, pal: packPalette(paletteAt(p.sky ?? 9) ?? now) }));
    const k = pickKey(keys, votes, hist);
    const same = k.pal.every((c, i) => !hist[i] || c === votes[i]);
    return { pic: k.p, recolour: !same };
  }, [pics, target, light, render, paletteAt]);
  const [tinted, setTinted] = useState<{ key: string; url: string } | null>(null);
  const want = pick?.recolour && on && light !== null ? `${pick.pic.url}|${light}` : "";
  useEffect(() => {
    if (!want || !pick || !render || light === null) return;
    let live = true;
    let url = "";
    const timer = setTimeout(async () => {
      const ref = paletteAt(pick.pic.sky ?? 9);
      const now = paletteAt(light);
      if (!ref || !now) return;
      const blob = await recolouredPng(pick.pic.url, render, ref, now, PREVIEW_W);
      if (!blob || !live) return;
      url = URL.createObjectURL(blob);
      setTinted({ key: want, url });
    }, 60);
    return () => {
      live = false;
      clearTimeout(timer);
      if (url) URL.revokeObjectURL(url);
    };
  }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!pick) return null;
  if (!pick.recolour) return { url: pick.pic.url, pic: pick.pic, recoloured: false };
  return tinted?.key === want ? { url: tinted.url, pic: pick.pic, recoloured: true } : null;
}

/** The empty room as an RGBA PNG, upscaled (nearest) to the template size. */
async function templatePng(render: RoomRender, palette: Map<number, RGB>): Promise<Blob | null> {
  const small = document.createElement("canvas");
  small.width = ROOM_W;
  small.height = ROOM_H;
  const ctx = small.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(ROOM_W, ROOM_H);
  for (let i = 0; i < ROOM_W * ROOM_H; i++) {
    // Undrawn pixels are colour 0, black, as in the game (it clears the room first).
    const ix = render.drawn[i] ? render.index[i] : 0;
    const c = palette.get(ix) ?? (ix === 0 ? ([0, 0, 0] as RGB) : undefined);
    if (!c) continue;
    img.data[i * 4] = c[0];
    img.data[i * 4 + 1] = c[1];
    img.data[i * 4 + 2] = c[2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const big = document.createElement("canvas");
  big.width = HD_TEMPLATE.w;
  big.height = HD_TEMPLATE.h;
  const bctx = big.getContext("2d");
  if (!bctx) return null;
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(small, 0, 0, big.width, big.height);
  return new Promise((res) => big.toBlob(res, "image/png"));
}

const tag = (light: number) => `@${light.toString(16).toUpperCase().padStart(2, "0")}`;

export function HdPictureControls(props: {
  target: HdTarget;
  roomLabel: string;
  render: RoomRender | null;
  /** The room's palette now (at the light picked, when sky-lit). */
  palette: Map<number, RGB> | null;
  /** The light picked (a sky palette id), when sky-lit. */
  light: number | null;
  pics: HdPreview[];
  /** What the preview shows (see useHdShown). */
  shown: { pic: HdPreview; recoloured: boolean } | null;
  preview: { on: boolean; opacity: number };
  onPreview: (p: { on: boolean; opacity: number }) => void;
  /** Show the room in another light (a keyframe's). */
  onLight?: (light: number) => void;
  /** The room's palette at any light (sky-lit rooms), to download a picture recoloured. */
  paletteAt?: (light: number) => Map<number, RGB> | null;
}) {
  const pf = useProfiles();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const { target } = props;
  useEffect(() => setMsg(""), [target.id]);
  const sky = target.sky && props.light !== null;
  const light = sky ? canonicalLight(props.light!) : null;
  const mine = sky ? props.pics.find((p) => p.sky !== null && canonicalLight(p.sky) === light) : props.pics[0];

  const choose = async (file: File) => {
    const ext = (/\.(png|jpe?g|webp)$/i.exec(file.name)?.[1] || "").toUpperCase();
    if (!ext) {
      setMsg("Use a PNG, JPG or WebP picture.");
      return;
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const blob = new Blob([bytes], { type: file.type || hdMime(`x.${ext}`) });
    const bmp = await createImageBitmap(blob).catch(() => null);
    if (!bmp) {
      setMsg(`${file.name} couldn't be read as a picture.`);
      return;
    }
    const ratio = bmp.width / bmp.height;
    bmp.close();
    // Straight into the active profile (a new one on "Original game"); you stay here.
    const path = target.path(ext, light);
    const saved = await pf.addFiles([{ path, blob }], "rooms");
    if (!saved) {
      setMsg("Couldn't save the picture in a profile.");
      return;
    }
    props.onPreview({ ...props.preview, on: true });
    const want = HD_TEMPLATE.w / HD_TEMPLATE.h;
    setMsg(
      `Saved in “${saved.profile.name}”${saved.created ? " (a new profile, so “Original game” stays untouched)" : ""} as ${path}` +
        (sky ? `, painted for the ${skyName(light!)}` : "") +
        ". The Game tab shows it right away." +
        (Math.abs(ratio - want) > 0.03 && Math.abs(ratio - ROOM_W / ROOM_H) > 0.03
          ? ` Its shape (${ratio.toFixed(2)}:1) isn't the room's, so it will be stretched to ${want.toFixed(2)}:1.`
          : ""),
    );
  };

  const template = async () => {
    if (!props.render || !props.palette) return;
    const png = await templatePng(props.render, props.palette);
    if (png) saveBlob(png, `${target.stem}${sky ? tag(light!) : ""}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`);
  };

  // A picture's own file, exactly as it is in the profile, named after the room (PALACE_61.webp, DH0@09.png).
  const nameOf = (p: HdPreview, suffix = "") =>
    `${target.stem}${p.sky !== null ? tag(p.sky) : ""}${suffix}.${(/\.(\w+)$/.exec(p.path)?.[1] || "png").toLowerCase()}`;
  const download = async (p: HdPreview) => saveBlob(await fetch(p.url).then((r) => r.blob()), nameOf(p));
  // The one the preview shows: the picture for this light, or the keyframe in use.
  const current = mine ?? props.shown?.pic ?? props.pics[0];
  const [busy, setBusy] = useState(false);
  const downloadRecoloured = async () => {
    const pic = props.shown?.pic;
    if (!pic || !props.render || light === null || !props.paletteAt) return;
    const ref = props.paletteAt(pic.sky ?? 9);
    const now = props.paletteAt(props.light!);
    if (!ref || !now) return;
    setBusy(true);
    const png = await recolouredPng(pic.url, props.render, ref, now);
    setBusy(false);
    if (png) saveBlob(png, `${target.stem}${tag(light)}_from${tag(pic.sky ?? 9)}.png`);
  };

  const lightName = sky ? skyName(light!) : "";
  return (
    <div className="small" style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <b>🖼 HD picture</b>
        <span className="muted mono">{target.id}</span>
        {target.sky && <span className="muted">· lit by the sky</span>}
      </div>
      <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
        <button
          className="btn"
          title={
            sky
              ? `Pick this view repainted for the ${lightName} (PNG, JPG or WebP). The Game tab recolours it for every other hour, like the game does with its own picture.`
              : `Pick a repainted ${props.roomLabel} (PNG, JPG or WebP). It's saved in your game profile; in the Game tab it replaces this room's walls, floor and furniture, while characters, the cursor and the menu stay drawn by the game.`
          }
          onClick={() => input.current?.click()}
        >
          🖼 {mine ? "replace" : "add"} HD picture{sky ? (props.pics.length && !mine ? ` for the ${lightName}` : "") : ""}…
        </button>
        <button
          className="btn"
          disabled={!props.render || !props.palette}
          title={`The empty ${sky ? "view in this light" : "room"} upscaled to ${HD_TEMPLATE.w}×${HD_TEMPLATE.h} (its shape on a 4:3 screen), to paint over or give to an image generator`}
          onClick={template}
        >
          ⤓ template{sky ? ` (${lightName})` : ""}
        </button>
        {current && (
          <button
            className="btn"
            title={`Download ${current.path} as it is in profile “${pf.active?.name ?? ""}” (${current.width}×${current.height}), to keep editing it or share it`}
            onClick={() => download(current)}
          >
            ⤓ HD picture{sky && current.sky !== null && canonicalLight(current.sky) !== light ? ` (${skyName(current.sky)})` : ""}
          </button>
        )}
        {sky && props.shown?.recoloured && props.paletteAt && (
          <button
            className="btn"
            disabled={busy}
            title={`The ${skyName(props.shown.pic.sky ?? 9)} picture recoloured for the ${lightName}, at full size: what the Game tab shows at this hour. A starting point for a picture painted for this light.`}
            onClick={downloadRecoloured}
          >
            {busy ? "recolouring…" : `⤓ as recoloured (${lightName})`}
          </button>
        )}
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          style={{ display: "none" }}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) choose(f);
          }}
        />
      </div>
      {props.pics.length > 0 && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          <label className="muted">
            <input type="checkbox" checked={props.preview.on} onChange={(e) => props.onPreview({ ...props.preview, on: e.target.checked })} /> show over the{" "}
            {target.sky ? "view" : "room"}
          </label>
          {props.preview.on && (
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={props.preview.opacity}
              title={`Picture opacity ${Math.round(props.preview.opacity * 100)}%`}
              onChange={(e) => props.onPreview({ ...props.preview, opacity: +e.target.value })}
            />
          )}
        </div>
      )}
      {props.pics.length > 0 && (
        <div className="hd-keys">
          {props.pics.map((p) => {
            const used = props.shown?.pic.path === p.path;
            return (
              <div key={p.path} className={"hd-key" + (used ? " used" : "")}>
                <img src={p.url} alt="" />
                <div>
                  <div>
                    {p.sky !== null ? <b>{skyName(p.sky)}</b> : <b>{p.width}×{p.height}</b>}
                    {p.sky !== null && (
                      <span className="muted">
                        {" "}
                        · {p.width}×{p.height}
                      </span>
                    )}
                  </div>
                  <div className="muted">
                    {used && sky ? (props.shown!.recoloured ? `in use, recoloured for the ${lightName}` : "in use, as painted") : p.source}
                  </div>
                  <div className="row" style={{ gap: 4, marginTop: 2 }}>
                    <button className="btn small" onClick={() => download(p)} title={`Download ${p.path} (${p.width}×${p.height}) as it is in the profile`}>
                      ⤓
                    </button>
                    {p.sky !== null && props.onLight && canonicalLight(p.sky) !== light && (
                      <button className="btn small" onClick={() => props.onLight!(p.sky!)} title="Show the view in the light this picture was painted for">
                        show this light
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {msg && <div style={{ marginTop: 6 }}>{msg}</div>}
      <div className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
        {target.sky ? (
          <>
            One picture is enough: paint the view for one light (pick the hour above; daytime is the same every day) and the Game tab
            recolours it for every hour, from the game's own colours. If a light doesn't come out the way you want, add a picture
            painted for that light too: the closest one is used. Leave out people, they're drawn by the game on top.
          </>
        ) : (
          <>
            Paint the room empty: leave out people who come and go, they're drawn by the game on top. Furniture such as the guards
            is part of the room, so it can be repainted.
          </>
        )}{" "}
        Undo it in the Game tab's profile (↺ original), or pick “Original game” in the profile bar.
      </div>
    </div>
  );
}
