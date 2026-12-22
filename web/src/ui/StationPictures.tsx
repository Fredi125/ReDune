/**
 * Rooms tab → 🏚 Old station: the pictures of the abandoned testing station
 * at Celimyn-Tuek (engine/station.ts, game/hdStation.ts; not in the
 * original). Its switch, its plan (drawn from the engine's own layout; a room
 * in it leads to its card), and a card per room and view from outside: a
 * preview as the Play and Game tabs show it, a template, a prompt, add /
 * replace / download / remove.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { sceneRgba, SceneFiles } from "../engine/scene";
import { isDeepRoom, isWestRoom } from "../engine/stationLayout";
import { DEFAULT_STATION } from "../engine/stationRules";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import { hdMime, ROOM_H, ROOM_W } from "../game/hdOverlay";
import {
  lookFor,
  parseStationPath,
  pictureFor,
  standInPicture,
  standInSource,
  STATION_MAIN,
  STATION_SLOTS,
  stationAddPrompt,
  stationPicture,
  stationPicturePath,
  stationPrompt,
  stationScene,
  stationSlot,
  stepSource,
  zoomRect,
  type StationFile,
  type StationLook,
  type StationSlot,
  type StationSlotInfo,
} from "../game/hdStation";
import type { PlayHd } from "../game/playHd";
import { CrewPictures } from "./CrewPictures";
import { HOURS, PictureButtons } from "./EventPictures";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";
import { StationMap } from "./StationMap";
import { useEventRules } from "./useEventRules";
import { useStationHd } from "./useStationHd";

const PREVIEW_W = 480;
/** A room on the plan, sharp on a dense screen too. */
const THUMB_W = 180;

/** What the views from outside look like (rooms are drawn from their pictures). */
const OUTSIDE: StationLook = { machine: 0, room: 1 };

/** The cards, in the order the player comes to see them. */
const GROUPS: { name: string; about: string; has: (s: StationSlotInfo) => boolean }[] = [
  { name: "As you find it", about: "Outside, the gate hall and what's right of it (the garden in its three looks: dead, beginning to grow, in flower), and the way down.", has: (s) => (!s.later || "growing" in s.later) && !isWestRoom(s.room) },
  {
    name: "Shut, and opened",
    about: "What the station looks like before and after your people have been at work: the sand dug out, the near tower taken, the guns in the shaft, the storm masts, the vault's mist, the garden's beds. Optional: until you paint one, the room looks as it does in its own picture.",
    has: (s) => !!s.later && ["clear", "sanded", "held", "armed", "asleep", "masts", "tended"].some((k) => k in s.later!),
  },
  {
    name: "The west wing",
    about: "The corridor to the quarters, the passages others are made from, and the big rooms: the ones worth painting first.",
    has: (s) => !s.later && isWestRoom(s.room) && !s.spare,
  },
  {
    name: "The west wing, what can wait",
    about: "Smaller rooms, and passages that are meant to look like the last one: until you paint them they take another room's picture, often mirrored and in another light.",
    has: (s) => !s.later && isWestRoom(s.room) && !!s.spare,
  },
  {
    name: "In use again",
    about: "Rooms your people put back into use, once a troop has lit the stove, cleared the tables, sorted the papers… Paint them empty: while a troop is there, your Fremen are drawn over them. Optional: until you paint one, it's made from the picture you have of the room.",
    has: (s) => !!s.later && "inUse" in s.later,
  },
  {
    name: "With the power on",
    about: "Once the generator runs. Optional: until you paint one, the lamps are lit in the picture you have of the room.",
    has: (s) => !!s.later && "power" in s.later,
  },
  {
    name: "With the main line coupled",
    about: "The way down and the rooms below, once a troop has coupled the main line in the hangar. Optional, as above.",
    has: (s) => !!s.later && "main" in s.later,
  },
  {
    name: "With the west line on",
    about: "Light in the west wing, once three fuses are in the tower's cabinet. Optional, as above.",
    has: (s) => !!s.later && "west" in s.later,
  },
  {
    name: "Later",
    about: "After something was done there: the machine used or broken, the robot awake or out, the lamp mended, the sand dug away. Optional: until you paint one, it's made from the picture you have of the room, or the room stays as it was.",
    has: (s) => !!s.later && !("power" in s.later || "main" in s.later || "west" in s.later || "inUse" in s.later || "growing" in s.later || ["clear", "sanded", "held", "armed", "asleep", "masts", "tended"].some((k) => k in s.later!)),
  },
];

const toBlob = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise((res) => c.toBlob(res, "image/png"));
const extOf = (name: string) => /\.(jpe?g|webp)$/i.exec(name)?.[1] ?? "png";

export function StationPictures(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const all = useMemo(() => pf.active?.files ?? [], [pf.active?.files]);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const outside = useStationHd(true, all, files, OUTSIDE);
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

  /** A later look: the picture of the room as it was. A step back: the view from there, cut out of the picture from further away. At the door: another picture of the station if there is one (the same building), else the game's view. Inside: the room that stands in, else the game's cave. */
  const template = async (slot: StationSlot) => {
    const s = stationSlot(slot)!;
    const c = document.createElement("canvas");
    c.width = HD_TEMPLATE.w;
    c.height = HD_TEMPLATE.h;
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    const step = s.step ? stepSource(all, s.step) : null;
    if (step) {
      const bmp = await createImageBitmap(new Blob([step.file.blob], { type: hdMime(step.file.path) }));
      const cut = zoomRect(bmp.width, bmp.height, step.zoom);
      ctx.drawImage(bmp, cut.x, cut.y, cut.w, cut.h, 0, 0, c.width, c.height);
      bmp.close();
      const b = await toBlob(c);
      if (b) downloadBytes(`STATION_${slot}_${c.width}x${c.height}.png`, new Uint8Array(await b.arrayBuffer()));
      const from = stationSlot(`STEP${step.step}`)!.name;
      setMsg(
        step.step === s.step
          ? `Template: your picture “${from}”.`
          : step.zoom > 1
            ? `Template: the view from here, cut out of your picture “${from}”: the doorway and the walls are where they'd be, and the prompt asks to paint it sharp.`
            : `Template: your picture “${from}”, which is from closer up: everything in the new one should be smaller.`,
      );
      return;
    }
    // (a later look: the room as it was, with its light on if it's on by then)
    // (in use again: the room without the crawler, or with its lamps on, if there's a picture of it)
    const lit = s.lived ? [s.lived.from, `${s.later!.of}ON` as StationSlot].filter((x) => x && picOf(x)).map((x) => stationSlot(x!)!)[0] : s.later && s.powered ? STATION_SLOTS.find((o) => o.lamps && o.later!.of === s.later!.of && picOf(o.slot)) : null;
    const other = s.later
      ? (lit ?? (s.base && picOf(s.base) ? stationSlot(s.base) : null) ?? (picOf(s.later.of) ? stationSlot(s.later.of) : null))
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
          ? `Template: your picture “${other.name}”: the prompt ${s.lived ? "says what your people have made of it" : "asks for the same picture with that one change"}.`
          : `“${stationSlot(s.later.of)!.name}” isn't painted yet: paint that one first, this is the same room later.`
        : other
        ? `Template: your picture “${other.name}”, so the generator paints the same building.`
        : s.views
          ? "Template: the game's own view from there, for its size and horizon."
          : `Template: ${stand ? "the room that stands in for it" : "the cave the game draws there"}, for its size and camera.${isDeepRoom(s.room) && s.slot !== "SHAFT" && (picOf("SHAFT") || picOf("WORMHALL")) ? ` Attach your ${picOf("WORMHALL") && s.slot !== "WORMHALL" ? "picture “Worm hall”" : "picture “Shaft”"} too (⤓ on its card): the metal down there is the same.` : door ? " Attach your picture “At the door” too (⤓ on its card): the inside is built of the same iron." : ""}`,
    );
  };
  const prompt = (slot: StationSlot) => {
    const text = stationPrompt(slot, { width: HD_TEMPLATE.w, height: HD_TEMPLATE.h });
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for “${stationSlot(slot)!.name}” copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const promptAdded = (s: StationSlotInfo) => {
    const text = stationAddPrompt(s.slot, { width: HD_TEMPLATE.w, height: HD_TEMPLATE.h })!;
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt copied: it adds the two new ways to your picture “${s.name}”. Attach that picture (⤓ on its card), not the template.`),
      () => setMsg(text),
    );
  };
  const cards = useRef(new Map<StationSlot, HTMLDivElement>());
  // the rooms on the plan: small copies of what the cards draw, a few at a time
  const [thumbs, setThumbs] = useState<ReadonlyMap<StationSlot, string>>(new Map());
  const drawn = useRef(new Map<StationSlot, string>());
  const flush = useRef(0);
  const onDrawn = (slot: StationSlot, preview: HTMLCanvasElement) => {
    const c = document.createElement("canvas");
    c.width = THUMB_W;
    c.height = Math.round((THUMB_W * ROOM_H) / ROOM_W);
    const ctx = c.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(preview, 0, 0, c.width, c.height);
    drawn.current.set(slot, c.toDataURL("image/jpeg", 0.85));
    if (!flush.current)
      flush.current = window.setTimeout(() => {
        flush.current = 0;
        setThumbs(new Map(drawn.current));
      }, 150);
  };
  useEffect(() => () => window.clearTimeout(flush.current), []);
  const [picked, setPicked] = useState<StationSlot | null>(null);
  const show = (slot: StationSlot) => {
    setPicked(slot);
    const el = cards.current.get(slot);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.animate?.([{ outline: "2px solid var(--accent, #e8a33d)", outlineOffset: "4px" }, { outline: "2px solid transparent", outlineOffset: "4px" }], { duration: 1600 });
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

  /** What a slot without a picture shows, when it's made from another picture of the station. */
  const madeFrom = (s: StationSlotInfo): string | null => {
    const step = s.step ? stepSource(all, s.step) : null;
    if (step) return step.zoom > 1 ? `not painted: cut out of “${stationSlot(`STEP${step.step}`)!.name}”` : `not painted: your picture “${stationSlot(`STEP${step.step}`)!.name}”`;
    // (the workshop without its robot is never made from the picture with the robot in it: a room stands in)
    const from = pictureFor(all, s.slot, lookFor(s));
    if (!from) return s.onlyPainted ? "not painted: the room stays as it was" : null;
    if (s.like && !s.later && from.how?.sharp) {
      const slot = parseStationPath(from.file.path)?.slot;
      return slot ? `not painted: “${stationSlot(slot)!.name}”${from.how.flip ? ", mirrored" : ""}` : null;
    }
    if (!s.later || ("robot" in s.later && s.later.robot === "away")) return null;
    if (s.lived) return "not painted: the room as it was, lived in";
    if ("growing" in s.later) return stationSlot("GARDEN") && parseStationPath(from.file.path)?.slot === "GARDEN" ? "not painted: the dead garden, a little greener" : parseStationPath(from.file.path) ? "not painted: the garden in flower, its colour gone" : null;
    return s.lamps ? "not painted: the room with its lamps lit" : s.relit ? "not painted: the room's picture, a little brighter" : "not painted: made from the room's picture";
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
          then walked room by room like the palace. The ways on open as you work them out: from the long gallery on they lead down, and left of
          the gate hall lies the west wing, a labyrinth of small finds. In
          the Play tab the things in the gate hall's, the gallery's, the shaft's and the worm hall's pictures can be clicked, where they are
          in the Remaster pack. A room you haven't painted shows a room of your
          profile that has its shape, drained and rusted, and the game's cave without one. The views from outside are painted in daylight and
          recoloured for the hour; a step you haven't painted is cut out of your picture from further away. Click a room on the plan to get to
          its card.
        </div>
      </div>
      <StationMap painted={(slot) => !!picOf(slot)} instead={(s) => madeFrom(s) ?? "not painted: a room that stands in"} thumbs={thumbs} current={picked} onPick={show} />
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
      {GROUPS.map((g) => (
        <section key={g.name} data-testid={`station-group-${g.name.split(" ").pop()!.toLowerCase()}`} style={{ marginTop: 14 }}>
          <b>{g.name}</b>{" "}
          <span className="muted small">
            {STATION_SLOTS.filter((s) => g.has(s) && picOf(s.slot)).length} of {STATION_SLOTS.filter(g.has).length} painted. {g.about}
          </span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10, marginTop: 6 }}>
            {STATION_SLOTS.filter(g.has).map((s) => {
              const pic = picOf(s.slot);
              const id = `station-pic-${s.slot.toLowerCase()}`;
              return (
                <div
                  key={s.slot}
                  className="col"
                  style={{ gap: 4 }}
                  data-testid={id}
                  ref={(el) => {
                    if (el) cards.current.set(s.slot, el);
                    else cards.current.delete(s.slot);
                  }}
                >
                  <StationPreview all={all} files={files} hd={outside} slot={s.slot} hour={s.views ? hour : 6} own={!!pic} made={pic ? null : madeFrom(s)} onDrawn={s.later && !("growing" in s.later) ? undefined : onDrawn} />
                  <div className="muted small">
                    {s.where}
                  </div>
                  <PictureButtons
                    name={s.name}
                    id={id}
                    path={pic?.path ?? null}
                    busy={busy === s.slot}
                    disabled={busy !== null}
                    templateTitle={s.later ? "Your picture of the room as it was before" : s.step ? "The station as it lies from here, cut out of your picture from further away" : s.views ? "Another picture of the station if you have one, else the game's view from there" : "The room that stands in for it, for the size and the camera"}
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
                  {pic && s.added && (
                    <div>
                      <button className="btn tiny" data-testid={`${id}-added`} onClick={() => promptAdded(s)} title="The way to the left and the way to the right are newer than the first prompt for this room: this one puts them into the picture you have">
                        📋 prompt: add the ways left and right
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      <CrewPictures />
    </div>
  );
}

/** (only the views from outside need the set) */
const isView = (slot: StationSlot) => !!stationSlot(slot)!.views;

/** What the station shows there at the hour: your picture, the room that stands in, or what the game draws. */
function StationPreview(props: { all: readonly StationFile[]; files: SceneFiles; hd: PlayHd | null; slot: StationSlot; hour: number; own: boolean; /** what it's made from instead */ made: string | null; onDrawn?: (slot: StationSlot, c: HTMLCanvasElement) => void }) {
  const { all, files, hd, slot, hour, own, made, onDrawn } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const info = stationSlot(slot)!;
      // a room: its picture, the one it takes, or the room that stands in
      const pic = info.views ? null : pictureFor(all, slot, lookFor(info)) ?? (info.later ? pictureFor(all, info.later.of) : null);
      const blob = pic && (pic.how ? await standInPicture(pic.file, slot, pic.how) : new Blob([pic.file.blob], { type: hdMime(pic.file.path) }));
      if (blob) {
        const bmp = await createImageBitmap(blob);
        const c = ref.current;
        if (live && c) {
          c.width = PREVIEW_W;
          c.height = Math.round((PREVIEW_W * ROOM_H) / ROOM_W);
          const ctx = c.getContext("2d")!;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(bmp, 0, 0, c.width, c.height);
          onDrawn?.(slot, c);
          setNote(own ? (pic.how?.people ? "your picture, with a troop there" : "your picture") : made ?? "not painted: a room that stands in");
        }
        bmp.close();
        return;
      }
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
      onDrawn?.(slot, c);
      const outside = !!stationSlot(slot)!.views;
      setNote(own ? "your picture" : frame && made ? made : frame ? (outside ? "not painted: your sietch from there" : "not painted: a room that stands in") : outside ? "not painted: the game's sietch" : "not painted: the game's cave");
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [all, files, isView(slot) ? hd : null, slot, hour, own, made]); // eslint-disable-line react-hooks/exhaustive-deps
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
