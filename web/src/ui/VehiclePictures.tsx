/**
 * Rooms tab → 🚁 Vehicles: the HD pictures of the ornithopter (parked
 * outside a place, ORNY.HSQ) and the harvester (in the views near a place,
 * MOIS.HSQ), game/hdVehicles.ts. One picture each: a template (the game's
 * machine blown up), a prompt for an image generator, add / replace /
 * download / remove, and previews over the place views at any hour (your HD
 * view when the profile has one, the machine recoloured for that light).
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { renderView, sceneRgba, SceneFiles } from "../engine/scene";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import { keyBackground } from "../game/hdChars";
import { memoryAt } from "../game/hdEvents";
import { ROOM_H, ROOM_W } from "../game/hdOverlay";
import { hdVehiclePath, vehicleArtOf, vehicleFiles, vehicleInfo, vehiclePrompt, vehicleTemplate, vehicleTemplateSize, VEHICLES, type VehicleKind } from "../game/hdVehicles";
import { indexPlayHd, PlayHd } from "../game/playHd";
import { HOURS, PictureButtons } from "./EventPictures";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";

const PREVIEW_W = 480;

/** Where the ornithopters are previewed: a place's first view (where the game parks them). */
const ORNY_VIEWS = [
  { name: "sietch", view: "DS0.HSQ", sietch: true },
  { name: "palace", view: "DP1.HSQ", sietch: false },
  { name: "village", view: "VIL1.HSQ", sietch: false },
  { name: "fortress", view: "DF1.HSQ", sietch: false },
] as const;
/** The harvester at a sietch, close (the first view) and steps away. */
const HARVESTER_VIEWS = [0, 1, 2, 3].map((k) => ({ name: k === 0 ? "close" : `${k} step${k === 1 ? "" : "s"} away`, view: `DS${k}.HSQ`, k }));

type PreviewOpts = { view: string; ornithopters?: { count: number; sietch: boolean }; harvester?: { k: number; working: boolean } };

function canvasPng(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, "image/png"));
}

export function VehiclePictures(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const pics = useMemo(() => vehicleFiles(pf.active?.files ?? []), [pf.active?.files]);
  const [hour, setHour] = useState(6);
  const [ornyAt, setOrnyAt] = useState(0);
  const [ornyCount, setOrnyCount] = useState(1);
  const [harvAt, setHarvAt] = useState(0);
  const [working, setWorking] = useState(true);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<VehicleKind | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const forKind = useRef<VehicleKind>("ORNY");

  // The profile's HD pictures (views, vehicles), to draw the previews as the Play tab does.
  const hdIndex = useMemo(() => indexPlayHd(pf.active?.files ?? []), [pf.active?.files]);
  const [hd, setHd] = useState<PlayHd | null>(null);
  useEffect(() => {
    let live = true;
    if (!hdIndex.key) setHd(null);
    else
      void Promise.all(["PERS.HSQ", "ORNY.HSQ", "MOIS.HSQ"].map((n) => files.sheet(n))).then(
        ([pers, orny, mois]) =>
          live &&
          setHd(
            new PlayHd(
              hdIndex,
              pers?.file ?? null,
              new Map([
                ["ORNY.HSQ", orny?.file ?? null],
                ["MOIS.HSQ", mois?.file ?? null],
              ]),
            ),
          ),
      );
    return () => {
      live = false;
    };
  }, [hdIndex, files]);

  const artOf = async (kind: VehicleKind) => {
    const sheet = await files.sheet(vehicleInfo(kind).sheet);
    return sheet ? vehicleArtOf(kind, sheet.file) : null;
  };
  const template = async (kind: VehicleKind) => {
    const art = await artOf(kind);
    if (!art) {
      setMsg(`Not in your game files: ${vehicleInfo(kind).sheet}. Add them in the 🕹 Game tab.`);
      return;
    }
    // Its colours in daylight, as the game shows it at a sietch.
    const scene = await renderView(memoryAt(6), files, "DS0.HSQ", [], kind === "ORNY" ? { ornithopters: { count: 1, sietch: true } } : { harvester: { k: 0, working: false } });
    const t = vehicleTemplate(art, scene.palette);
    const c = document.createElement("canvas");
    c.width = t.width;
    c.height = t.height;
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(t.data), t.width, t.height), 0, 0);
    const b = await canvasPng(c);
    if (b) downloadBytes(`VEHICLE_${kind}_${t.width}x${t.height}.png`, new Uint8Array(await b.arrayBuffer()));
  };
  const prompt = async (kind: VehicleKind) => {
    const art = await artOf(kind);
    const size = art ? vehicleTemplateSize(art) : { width: 1024, height: 640 };
    const text = vehiclePrompt(kind, size);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for the ${vehicleInfo(kind).name.toLowerCase()} copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const add = async (kind: VehicleKind, file: File) => {
    setBusy(kind);
    setMsg("");
    try {
      // A plain background is taken out (kept as a PNG with its transparency), as for the characters.
      const bmp = await createImageBitmap(file);
      const c = document.createElement("canvas");
      c.width = bmp.width;
      c.height = bmp.height;
      const ctx = c.getContext("2d")!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close?.();
      const img = ctx.getImageData(0, 0, c.width, c.height);
      const keyed = keyBackground(img);
      if (keyed > 0) ctx.putImageData(img, 0, 0);
      const clear = keyed > 0 || img.data.some((v, i) => (i & 3) === 3 && v < 250);
      const blob = keyed > 0 ? await canvasPng(c) : file;
      if (!blob) throw new Error("couldn't encode the picture");
      const ext = keyed > 0 ? "png" : (/\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png");
      const path = hdVehiclePath(kind, ext);
      const old = pics.get(kind);
      const saved = await pf.addFiles([{ path, blob }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) await pf.revert(keyOf(old.path));
      const art = await artOf(kind);
      const want = art ? vehicleTemplateSize(art) : null;
      const notes = [
        keyed > 0 ? `its plain background was taken out (${Math.round(keyed * 100)} % of the picture)` : "",
        clear ? "" : "it has no transparent background, so the whole rectangle covers the view",
        want && Math.abs(c.width / c.height / (want.width / want.height) - 1) > 0.04
          ? `it isn't the template's shape (${c.width}×${c.height}, the template is ${want.width}×${want.height}), so it's fitted into the machine's box whole, standing on its bottom, not stretched`
          : "",
      ].filter(Boolean);
      setMsg(
        `Added the ${vehicleInfo(kind).name.toLowerCase()} to “${saved.profile.name}” as ${path}.${notes.length ? ` Note: ${notes.join("; ")}.` : ""} The Play tab draws it, and the Game tab swaps it in over your HD views, recoloured for the hour.`,
      );
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (kind: VehicleKind) => {
    const f = pics.get(kind);
    if (!f) return;
    await pf.revert(keyOf(f.path));
    setMsg(`Removed ${f.path}: the game's own ${vehicleInfo(kind).name.toLowerCase()} again.`);
  };

  const orny = ORNY_VIEWS[ornyAt];
  const harv = HARVESTER_VIEWS[harvAt];
  const previews: Record<VehicleKind, PreviewOpts> = {
    ORNY: { view: orny.view, ornithopters: { count: ornyCount, sietch: orny.sietch } },
    HARVESTER: { view: harv.view, harvester: { k: harv.k, working } },
  };

  return (
    <div className="panel" data-testid="vehicle-pictures" style={{ padding: 12 }}>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <b>🚁 Vehicles</b>
        <span className="muted small">
          {pics.size} of {VEHICLES.length} painted
        </span>
        <span className="grow" />
        <span className="small muted">preview at</span>
        {HOURS.map((h) => (
          <button key={h.hour} className={"btn tiny" + (hour === h.hour ? " primary" : "")} data-testid={`vehicle-hour-${h.name}`} onClick={() => setHour(h.hour)}>
            {h.name}
          </button>
        ))}
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        The game draws its machines over the place views: the <b>ornithopters</b> you can take parked in front of a place (one per
        ornithopter its troops don't use, side by side), the <b>harvester</b> at the bottom left of a place's views while one is there (its
        dust cloud rising while it mines). One picture each, painted in daylight: it's recoloured for every other hour, drawn where the
        game draws the machine (the Play tab), and swapped in over your HD views in the Game tab. The ornithopter&apos;s take-off and landing
        there (wings opening, legs folding) are made from the same picture. Get one with <b>📋 prompt</b> and the{" "}
        <b>⤓ template</b> attached; a plain background is taken out when you add it.
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="vehicle-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(forKind.current, f);
        }}
      />
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${Math.min(PREVIEW_W, 300)}px, 1fr))`, gap: 10, marginTop: 10 }}>
        {VEHICLES.map((v) => {
          const pic = pics.get(v.kind);
          const id = `vehicle-${v.kind.toLowerCase()}`;
          return (
            <div key={v.kind} className="col" style={{ gap: 4 }} data-testid={id}>
              <VehiclePreview files={files} hd={hd} kind={v.kind} hour={hour} opts={previews[v.kind]} />
              <div className="row small" style={{ gap: 4, flexWrap: "wrap", alignItems: "center" }}>
                {v.kind === "ORNY" ? (
                  <>
                    {ORNY_VIEWS.map((o, i) => (
                      <button key={o.name} className={"btn tiny" + (ornyAt === i ? " primary" : "")} data-testid={`${id}-at-${o.name}`} onClick={() => setOrnyAt(i)}>
                        {o.name}
                      </button>
                    ))}
                    <span className="grow" />
                    <span className="muted">parked</span>
                    {[1, 2, 3].map((n) => (
                      <button
                        key={n}
                        className={"btn tiny" + (ornyCount === n ? " primary" : "")}
                        data-testid={`${id}-count-${n}`}
                        title={`${n} ornithopter${n === 1 ? "" : "s"} parked: the game draws the same picture again 70 px right and 10 px down for each one more, in front of the one before`}
                        onClick={() => setOrnyCount(n)}
                      >
                        {n}
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    {HARVESTER_VIEWS.map((h, i) => (
                      <button key={h.name} className={"btn tiny" + (harvAt === i ? " primary" : "")} data-testid={`${id}-at-${h.k}`} onClick={() => setHarvAt(i)}>
                        {h.name}
                      </button>
                    ))}
                    <span className="grow" />
                    <label className="row" style={{ gap: 4, alignItems: "center" }} title="Mining: the game draws its dust cloud behind it">
                      <input type="checkbox" checked={working} onChange={(e) => setWorking(e.target.checked)} /> mining
                    </label>
                  </>
                )}
              </div>
              <div className="muted small">{v.where}</div>
              <PictureButtons
                name={v.name}
                id={id}
                path={pic?.path ?? null}
                busy={busy === v.kind}
                disabled={busy !== null}
                templateTitle={`The game's ${v.name.toLowerCase()} blown up (${v.sheet}), on a transparent background`}
                onTemplate={() => void template(v.kind)}
                onPrompt={() => void prompt(v.kind)}
                onAdd={() => {
                  forKind.current = v.kind;
                  input.current?.click();
                }}
                onDownload={async () => pic && downloadBytes(pic.path.split("/").pop()!, new Uint8Array(await pic.blob.arrayBuffer()))}
                onRemove={() => void remove(v.kind)}
              />
            </div>
          );
        })}
      </div>
      {msg && (
        <div className="small muted" style={{ marginTop: 8 }} data-testid="vehicle-pictures-status">
          {msg}
        </div>
      )}
    </div>
  );
}

/** The place view at the hour with the machine in it, drawn as the Play tab does (HD view and picture when the profile has them). */
function VehiclePreview(props: { files: SceneFiles; hd: PlayHd | null; kind: VehicleKind; hour: number; opts: PreviewOpts }) {
  const { files, hd, kind, hour } = props;
  const { view, ornithopters, harvester } = props.opts;
  const count = ornithopters?.count ?? 0;
  const sietch = ornithopters?.sietch ?? false;
  const k = harvester?.k ?? -1;
  const working = harvester?.working ?? false;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const scene = await renderView(memoryAt(hour), files, view, [], {
        ornithopters: count ? { count, sietch } : null,
        harvester: k >= 0 ? { k, working } : null,
      });
      const c = ref.current;
      if (!live || !c) return;
      const w = PREVIEW_W;
      const h = Math.round((w * ROOM_H) / ROOM_W);
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      if (scene.missing.length) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        setNote(`missing ${scene.missing.join(", ")}`);
        return;
      }
      const hdView = !!hd && hd.has(scene);
      let hdFigures = 0;
      if (hd && hdView) {
        const f = await hd.compose(scene);
        if (!live) return;
        if (f) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(f.canvas as CanvasImageSource, 0, 0, w, h);
          hdFigures = f.hdFigures;
        }
      } else {
        // The game's view, sharp; the machines on it (HD pictures where the profile has them).
        const small = document.createElement("canvas");
        small.width = ROOM_W;
        small.height = ROOM_H;
        small.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H, !!hd), ROOM_W, ROOM_H), 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, w, h);
        if (hd) hdFigures = (await hd.drawFigures(scene, ctx, w)).hdFigures;
      }
      if (!live) return;
      const what = kind === "ORNY" ? "ornithopter" : "harvester";
      setNote(`${hdView ? "your HD view" : "the game's view"}, ${hdFigures ? `your HD ${what}` : `the game's ${what}`}`);
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [files, hd, kind, hour, view, count, sietch, k, working]);
  return (
    <div style={{ position: "relative" }}>
      <canvas ref={ref} style={{ width: "100%", display: "block", borderRadius: 4, background: "#000" }} data-testid={`vehicle-preview-${kind.toLowerCase()}`} />
      {note && (
        <span className="small" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.8 }}>
          {note}
        </span>
      )}
    </div>
  );
}
