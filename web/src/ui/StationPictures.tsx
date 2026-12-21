/**
 * Rooms tab → 🏚 Old station: the pictures of the abandoned testing station
 * at Celimyn-Tuek (engine/station.ts, game/hdStation.ts; not in the
 * original). Its switch, its plan, and a card per room and view from
 * outside: a preview as the Play and Game tabs show it, a template, a
 * prompt, add / replace / download / remove.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { sceneRgba, SceneFiles } from "../engine/scene";
import { DEFAULT_STATION } from "../engine/stationRules";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import { hdMime, ROOM_H, ROOM_W } from "../game/hdOverlay";
import {
  standInPicture,
  standInSource,
  STATION_MAIN,
  STATION_SLOTS,
  stationPicture,
  stationPicturePath,
  stationPrompt,
  stationScene,
  stationSlot,
  type StationSlot,
} from "../game/hdStation";
import type { PlayHd } from "../game/playHd";
import { HOURS, PictureButtons } from "./EventPictures";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";
import { useEventRules } from "./useEventRules";
import { useStationHd } from "./useStationHd";

const PREVIEW_W = 480;

/** The way through it, as you walk it (stationLayout.ts STATION_NEW_ROOMS). */
const PLAN = `              The last room
                   │
               Worm hall
                   │
                 Shaft
                   │
  Cistern     Long gallery ── Seed vault
     │             │
  Quarters ─── Gate hall ──── Hangar ── Weather room ── Garden
                   │
              At the door
                   │
        1–2, then 3–4 steps south`;
/** A set per look the rooms take later, for those cards. */
const USED = { machine: 1 } as const;
const BROKEN = { machine: 3 } as const;

const toBlob = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise((res) => c.toBlob(res, "image/png"));
const extOf = (name: string) => /\.(jpe?g|webp)$/i.exec(name)?.[1] ?? "png";

export function StationPictures(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const all = useMemo(() => pf.active?.files ?? [], [pf.active?.files]);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const hd = useStationHd(true, all, files);
  const hdUsed = useStationHd(true, all, files, USED);
  const hdBroken = useStationHd(true, all, files, BROKEN);
  const events = useEventRules("rooms");
  const [pending, setPending] = useState<boolean | null>(null);
  const on = pending ?? events.rules.station.on;
  useEffect(() => {
    if (pending !== null && events.rules.station.on === pending) setPending(null);
  }, [events.rules, pending]);
  const [hour, setHour] = useState(6);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<StationSlot | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const forSlot = useRef<StationSlot>("GATE");
  const picOf = (slot: StationSlot) => stationPicture(all, slot);
  const done = STATION_MAIN.filter((s) => picOf(s.slot)).length;

  const toggle = async (v: boolean) => {
    setPending(v);
    const saved = await events.save({ ...events.rules, station: { ...events.rules.station, on: v } });
    if (!saved) setPending(null);
    setMsg(
      saved
        ? v
          ? `The old station is at Celimyn-Tuek again, in “${saved.profile.name}” (WORLD/EVENTS.JSON).`
          : `Celimyn-Tuek is the original's hidden sietch again, in “${saved.profile.name}” (WORLD/EVENTS.JSON). In a game where the station was already found, it goes once Paul isn't there.`
        : "Couldn't save the switch.",
    );
  };

  /** A later look: the picture of the room as it was. Outside: another picture of the station if there is one (the same building), else the game's view. Inside: the room that stands in, else the game's cave. */
  const template = async (slot: StationSlot) => {
    const s = stationSlot(slot)!;
    const c = document.createElement("canvas");
    c.width = HD_TEMPLATE.w;
    c.height = HD_TEMPLATE.h;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const other = s.later
      ? (picOf(s.later.of) ? stationSlot(s.later.of) : null)
      : s.views
        ? STATION_SLOTS.find((o) => o.views && o.slot !== slot && picOf(o.slot))
        : null;
    const stand = s.views || other ? null : standInSource(all, s.later?.of ?? slot);
    const pic = other ? picOf(other.slot) : null;
    const blob = pic ? new Blob([pic.blob], { type: hdMime(pic.path) }) : stand ? await standInPicture(stand, s.later?.of ?? slot) : null;
    if (blob) {
      const bmp = await createImageBitmap(blob);
      ctx.drawImage(bmp, 0, 0, c.width, c.height);
      bmp.close();
    } else {
      const scene = await stationScene(files, slot, 6);
      if (!scene || scene.missing.length) {
        setMsg(`Not in your game files: ${scene?.missing.join(", ") ?? "SIET.SAL"}. Add them in the 🕹 Game tab.`);
        return;
      }
      const small = document.createElement("canvas");
      small.width = ROOM_W;
      small.height = ROOM_H;
      small.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H), ROOM_W, ROOM_H), 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(small, 0, 0, c.width, c.height);
    }
    const b = await toBlob(c);
    if (b) downloadBytes(`STATION_${slot}_${c.width}x${c.height}.png`, new Uint8Array(await b.arrayBuffer()));
    const door = !s.views && picOf("DOOR");
    setMsg(
      s.later
        ? other
          ? `Template: your picture “${other.name}”: the prompt asks for the same picture with that one change.`
          : `“${stationSlot(s.later.of)!.name}” isn't painted yet: paint that one first, this is the same room later.`
        : other
        ? `Template: your picture “${other.name}”, so the generator paints the same building.`
        : s.views
          ? "Template: the game's own view from there, for its size and horizon."
          : `Template: ${stand ? "the room that stands in for it" : "the cave the game draws there"}, for its size and camera.${s.room >= 11 && picOf("SHAFT") ? " Attach your picture “Shaft” too (⤓ on its card): the metal down there is the same." : door ? " Attach your picture “At the door” too (⤓ on its card): the inside is built of the same iron." : ""}`,
    );
  };
  const prompt = (slot: StationSlot) => {
    const text = stationPrompt(slot, { width: HD_TEMPLATE.w, height: HD_TEMPLATE.h });
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for “${stationSlot(slot)!.name}” copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const add = async (slot: StationSlot, file: File) => {
    setBusy(slot);
    setMsg("");
    try {
      const old = picOf(slot);
      const path = stationPicturePath(slot, extOf(file.name));
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) pf.revert(keyOf(old.path));
      setMsg(`Added to “${saved.profile.name}” as ${path}: the Play and Game tabs show it at the station.`);
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="panel" data-testid="station-pictures" style={{ padding: 12 }}>
      <div className="row" style={{ alignItems: "center", flexWrap: "wrap", gap: 8 }}>
        <b>🏚 The old station at Celimyn-Tuek</b>
        <span className="muted small">
          {done} of {STATION_MAIN.length} painted
        </span>
        <label className="row small" style={{ gap: 6, alignItems: "center" }} title="Off: Celimyn-Tuek stays the hidden sietch of the original (saved in the profile's WORLD/EVENTS.JSON)">
          <input type="checkbox" checked={on} data-testid="station-on" onChange={(e) => void toggle(e.currentTarget.checked)} />
          {on ? "in the game" : <span className="muted">off: a hidden sietch, as in the original</span>}
        </label>
        <span className="grow" />
        <span className="small muted">outside, preview at</span>
        {HOURS.map((h) => (
          <button key={h.hour} className={"btn tiny" + (hour === h.hour ? " primary" : "")} data-testid={`station-hour-${h.name}`} onClick={() => setHour(h.hour)}>
            {h.name}
          </button>
        ))}
      </div>
      <div className="row" style={{ gap: 16, flexWrap: "wrap", alignItems: "flex-start", marginTop: 6 }}>
        <div className="muted small" style={{ flex: "1 1 320px", lineHeight: 1.5 }}>
          Celimyn-Tuek is on the original's map but nobody ever finds it. With this on, it's a botanical testing station from before the
          spice: spotted from the air or heard of in the desert from chapter 0x{(events.rules.station.from ?? DEFAULT_STATION.from).toString(16).toUpperCase()} on,
          then walked room by room like the palace. The ways on open as you work them out, and from the long gallery on they lead down. In
          the Play tab the things in the gate hall's, the gallery's, the shaft's and the worm hall's pictures can be clicked, where they are
          in the remastered pack. A room you haven't painted shows a room of your
          profile that has its shape, drained and rusted, and the game's cave without one. The views from outside are painted in daylight and
          recoloured for the hour.
        </div>
        <pre className="small" style={{ margin: 0, lineHeight: 1.25 }} data-testid="station-plan">
          {PLAN}
        </pre>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="station-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(forSlot.current, f);
        }}
      />
      {msg && (
        <div className="small" style={{ marginTop: 8 }} data-testid="station-pictures-status">
          {msg}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10, marginTop: 10 }}>
        {STATION_SLOTS.map((s) => {
          const pic = picOf(s.slot);
          const id = `station-pic-${s.slot.toLowerCase()}`;
          return (
            <div key={s.slot} className="col" style={{ gap: 4 }} data-testid={id}>
              <StationPreview files={files} hd={s.later ? (s.later.machine === 1 ? hdUsed : hdBroken) : hd} slot={s.slot} hour={s.views ? hour : 6} own={!!pic} made={!pic && !!s.later && !!standInSource(all, s.slot)} />
              <div className="muted small">
                {s.where}
                {s.later ? " (optional: until then it's made from the room's own picture)" : ""}
              </div>
              <PictureButtons
                name={s.name}
                id={id}
                path={pic?.path ?? null}
                busy={busy === s.slot}
                disabled={busy !== null}
                templateTitle={s.later ? "Your picture of the room as it was before" : s.views ? "Another picture of the station if you have one, else the game's view from there" : "The room that stands in for it, for the size and the camera"}
                onTemplate={() => void template(s.slot)}
                onPrompt={() => prompt(s.slot)}
                onAdd={() => {
                  forSlot.current = s.slot;
                  input.current?.click();
                }}
                onDownload={async () => pic && downloadBytes(pic.path.split("/").pop()!, new Uint8Array(await pic.blob.arrayBuffer()))}
                onRemove={() => {
                  if (!pic) return;
                  pf.revert(keyOf(pic.path));
                  setMsg(`Removed ${pic.path}.`);
                }}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** What the station shows there at the hour: your picture, the room that stands in, or what the game draws. */
function StationPreview(props: { files: SceneFiles; hd: PlayHd | null; slot: StationSlot; hour: number; own: boolean; made: boolean }) {
  const { files, hd, slot, hour, own, made } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const scene = await stationScene(files, slot, hour);
      if (!live) return;
      if (!scene || scene.missing.length) {
        setNote(`missing ${scene?.missing.join(", ") ?? "SIET.SAL"}`);
        return;
      }
      const frame = hd ? await hd.compose(scene) : null;
      const c = ref.current;
      if (!live || !c) return;
      c.width = PREVIEW_W;
      c.height = Math.round((PREVIEW_W * ROOM_H) / ROOM_W);
      const ctx = c.getContext("2d")!;
      if (frame) {
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(frame.canvas as CanvasImageSource, 0, 0, c.width, c.height);
      } else {
        const small = document.createElement("canvas");
        small.width = ROOM_W;
        small.height = ROOM_H;
        small.getContext("2d")!.putImageData(new ImageData(sceneRgba(scene, ROOM_H), ROOM_W, ROOM_H), 0, 0);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(small, 0, 0, c.width, c.height);
      }
      const outside = !!stationSlot(slot)!.views;
      setNote(own ? "your picture" : made ? "not painted: made from the room's picture" : frame ? (outside ? "not painted: your sietch from there" : "not painted: a room that stands in") : outside ? "not painted: the game's sietch" : "not painted: the game's cave");
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [files, hd, slot, hour, own, made]);
  return (
    <div style={{ position: "relative" }}>
      <canvas ref={ref} style={{ width: "100%", display: "block", borderRadius: 4, background: "#000", aspectRatio: `${ROOM_W} / ${ROOM_H}` }} data-testid={`station-preview-${slot.toLowerCase()}`} />
      {note && (
        <span className="small" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.85 }}>
          {note}
        </span>
      )}
    </div>
  );
}
