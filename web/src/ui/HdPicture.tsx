/**
 * Rooms tab: give the current room an HD picture for the Game tab.
 *
 * The picture goes into the active game profile as `HD/ROOM/<SAL>/<0xNN>.PNG`
 * (hdOverlay.ts). In the game it replaces the room's walls, floor and
 * furniture; characters, the cursor and the menu stay drawn by the game.
 */
import { useEffect, useRef, useState } from "react";
import type { RGB } from "../codecs/sprite";
import type { RoomRender } from "../game/roomRender";
import { createAssetSource } from "../game/assetSource";
import { hdMime, hdRoomId, hdRoomPath, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { useProfiles } from "./ProfileContext";

export interface HdPreview {
  url: string;
  width: number;
  height: number;
  /** "picked here" or the profile it came from. */
  source: string;
}

/** Pictures picked in this browser tab, by room ID (until the profile has them). */
const picked = new Map<string, HdPreview>();
let pickedGen = -1;

/** The size we suggest: the room as a 1080p 4:3 screen shows it. */
export const HD_TEMPLATE = { w: 1920, h: 1094 };

const EXTS = ["PNG", "WEBP", "JPG"];

export function useHdPicture(sal: string, sectionByte: number | null, gen: number): HdPreview | null {
  const [pic, setPic] = useState<HdPreview | null>(null);
  const [bump, setBump] = useState(0);
  useEffect(() => {
    const onPick = () => setBump((b) => b + 1);
    window.addEventListener("redune-hd-picked", onPick);
    return () => window.removeEventListener("redune-hd-picked", onPick);
  }, []);
  useEffect(() => {
    if (!sal || sectionByte === null) {
      setPic(null);
      return;
    }
    const id = hdRoomId(sal, sectionByte);
    if (gen !== pickedGen) {
      // The tab was reopened: the profile is up to date now (and may have been reverted).
      picked.forEach((p) => URL.revokeObjectURL(p.url));
      picked.clear();
      pickedGen = gen;
    }
    const local = picked.get(id);
    if (local) {
      setPic(local);
      return;
    }
    let live = true;
    let url = "";
    (async () => {
      // The active profile only (no repo fallback: HD pictures are never game files).
      const src = createAssetSource();
      for (const e of EXTS) {
        const path = hdRoomPath(sal, sectionByte, e);
        const f = await src.find(path);
        if (!f || !live) continue;
        const blob = new Blob([f.bytes.slice().buffer], { type: hdMime(path) });
        const bmp = await createImageBitmap(blob).catch(() => null);
        if (!bmp || !live) return;
        url = URL.createObjectURL(blob);
        setPic({ url, width: bmp.width, height: bmp.height, source: f.source });
        bmp.close();
        return;
      }
      if (live) setPic(null);
    })();
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [sal, sectionByte, gen, bump]);
  return pic;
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

export function HdPictureControls(props: {
  sal: string;
  sectionByte: number;
  roomLabel: string;
  /** Outside views take the sky's colours, which change with the time of day. */
  outside: boolean;
  render: RoomRender | null;
  palette: Map<number, RGB> | null;
  pic: HdPreview | null;
  preview: { on: boolean; opacity: number };
  onPreview: (p: { on: boolean; opacity: number }) => void;
}) {
  const pf = useProfiles();
  const input = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState("");
  const id = hdRoomId(props.sal, props.sectionByte);
  useEffect(() => setMsg(""), [id]);

  if (props.outside) {
    return (
      <div className="small muted" style={{ marginTop: 6 }}>
        🖼 HD pictures: outside views aren't supported yet (their colours change with the time of day).
      </div>
    );
  }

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
    const size = { width: bmp.width, height: bmp.height };
    bmp.close();
    // Straight into the active profile (a new one on "Original game"); you stay here.
    const path = hdRoomPath(props.sal, props.sectionByte, ext);
    const saved = await pf.addFiles([{ path, blob }], "rooms");
    if (!saved) {
      setMsg("Couldn't save the picture in a profile.");
      return;
    }
    const prev = picked.get(id);
    if (prev) URL.revokeObjectURL(prev.url);
    picked.set(id, { url: URL.createObjectURL(blob), ...size, source: `profile “${saved.profile.name}”` });
    window.dispatchEvent(new Event("redune-hd-picked"));
    props.onPreview({ ...props.preview, on: true });
    const want = HD_TEMPLATE.w / HD_TEMPLATE.h;
    setMsg(
      `Saved in “${saved.profile.name}”${saved.created ? " (a new profile, so “Original game” stays untouched)" : ""} as ${path}. The Game tab shows it right away.` +
        (Math.abs(ratio - want) > 0.03 && Math.abs(ratio - ROOM_W / ROOM_H) > 0.03
          ? ` Its shape (${ratio.toFixed(2)}:1) isn't the room's, so it will be stretched to ${want.toFixed(2)}:1.`
          : ""),
    );
  };

  const template = async () => {
    if (!props.render || !props.palette) return;
    const png = await templatePng(props.render, props.palette);
    if (!png) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(png);
    a.download = `${props.sal}_${props.sectionByte.toString(16).toUpperCase()}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };

  return (
    <div className="small" style={{ marginTop: 8, borderTop: "1px solid var(--border)", paddingTop: 8 }}>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <b>🖼 HD picture</b>
        <span className="muted mono">{id}</span>
      </div>
      <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
        <button
          className="btn"
          title={`Pick a repainted ${props.roomLabel} (PNG, JPG or WebP). It's saved in your game profile; in the Game tab it replaces this room's walls, floor and furniture, while characters, the cursor and the menu stay drawn by the game.`}
          onClick={() => input.current?.click()}
        >
          🖼 {props.pic ? "replace" : "add"} HD picture…
        </button>
        <button
          className="btn"
          disabled={!props.render || !props.palette}
          title={`The empty room upscaled to ${HD_TEMPLATE.w}×${HD_TEMPLATE.h} (its shape on a 4:3 screen), to paint over or give to an image generator`}
          onClick={template}
        >
          ⤓ template
        </button>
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
      {props.pic && (
        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
          <img src={props.pic.url} alt="" style={{ width: 64, height: 30, objectFit: "cover", border: "1px solid var(--border)" }} />
          <span className="muted">
            {props.pic.width}×{props.pic.height} · {props.pic.source}
          </span>
          <label className="muted">
            <input type="checkbox" checked={props.preview.on} onChange={(e) => props.onPreview({ ...props.preview, on: e.target.checked })} /> show over the room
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
      {msg && <div style={{ marginTop: 6 }}>{msg}</div>}
      <div className="muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
        Paint the room empty: leave out people who come and go, they're drawn by the game on top. Furniture such as the
        guards is part of the room, so it can be repainted. Undo it in the Game tab's profile (↺ original), or pick “Original game” in the profile bar.
      </div>
    </div>
  );
}
