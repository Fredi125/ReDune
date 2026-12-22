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
import { DEEP_FROM, STATION_NEW_ROOMS } from "../engine/stationLayout";
import { DEFAULT_STATION } from "../engine/stationRules";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import { hdMime, ROOM_H, ROOM_W } from "../game/hdOverlay";
import {
  lookFor,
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
  type StationLook,
  type StationSlot,
  type StationSlotInfo,
} from "../game/hdStation";
import type { PlayHd } from "../game/playHd";
import { HOURS, PictureButtons } from "./EventPictures";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";
import { useEventRules } from "./useEventRules";
import { useStationHd } from "./useStationHd";

const PREVIEW_W = 480;

/** Where each room lies on the plan, from the ways that lead to it (up = one row up, down = one row down). */
const PLACES = (() => {
  const at = new Map<number, { x: number; y: number }>([[1, { x: 0, y: 0 }]]);
  const todo = [1];
  while (todo.length) {
    const room = todo.shift()!;
    const { x, y } = at.get(room)!;
    const [, up, right, , left] = STATION_NEW_ROOMS[room - 1];
    for (const [to, dx, dy] of [[up, 0, -1], [right, 1, 0], [left, -1, 0]] as const)
      if (to >= 1 && to <= STATION_NEW_ROOMS.length && !at.has(to)) {
        at.set(to, { x: x + dx, y: y + dy });
        todo.push(to);
      }
    // (a door that's still shut leads back into its own room: the way in from the other side tells where it is)
    STATION_NEW_ROOMS.forEach((r, i) => {
      const from = i + 1;
      if (at.has(from)) return;
      if (r[3] === room) at.set(from, { x, y: y - 1 });
      else if (r[4] === room) at.set(from, { x: x + 1, y });
      else if (r[2] === room) at.set(from, { x: x - 1, y });
      else if (r[1] === room) at.set(from, { x, y: y + 1 });
      else return;
      todo.push(from);
    });
  }
  return at;
})();

/** One slot for each of the looks the cards show (hdStation.ts `lookFor`): the rooms upstairs and below, and as they are later. */
const LOOKS = (["GATE", "SHAFT", "GATEON", "GALLERYON", "SHAFTON", "GATEOPEN", "MACHINEBROKEN", "ROBOTAWAKE", "ROBOTGONE"] as const).map((slot) => lookFor(stationSlot(slot)!));
const lookKey = (l: StationLook) => [l.machine, l.robot ?? false, !!l.power, !!l.main, !!l.deep].join();

/** The cards, in the order the player comes to see them. */
const GROUPS: { name: string; about: string; has: (s: StationSlotInfo) => boolean }[] = [
  { name: "As you find it", about: "", has: (s) => !s.later },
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
    name: "Later",
    about: "After the machine was used or broken, and with the robot awake or out. Optional: until you paint one, it's made from the picture you have of the room.",
    has: (s) => !!s.later && ("machine" in s.later || "robot" in s.later),
  },
];

const toBlob = (c: HTMLCanvasElement): Promise<Blob | null> => new Promise((res) => c.toBlob(res, "image/png"));
const extOf = (name: string) => /\.(jpe?g|webp)$/i.exec(name)?.[1] ?? "png";

export function StationPictures(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const all = useMemo(() => pf.active?.files ?? [], [pf.active?.files]);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const sets = LOOKS.map((look) => useStationHd(true, all, files, look)); // eslint-disable-line react-hooks/rules-of-hooks -- always the same looks
  const hdFor = (s: StationSlotInfo) => sets[LOOKS.findIndex((l) => lookKey(l) === lookKey(lookFor(s)))] ?? null;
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
    const lit = s.later && s.powered ? STATION_SLOTS.find((o) => o.lamps && o.later!.of === s.later!.of && picOf(o.slot)) : null;
    const other = s.later
      ? (lit ?? (picOf(s.later.of) ? stationSlot(s.later.of) : null))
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
          : `Template: ${stand ? "the room that stands in for it" : "the cave the game draws there"}, for its size and camera.${s.room > DEEP_FROM && (picOf("SHAFT") || picOf("WORMHALL")) ? ` Attach your ${picOf("WORMHALL") && s.slot !== "WORMHALL" ? "picture “Worm hall”" : "picture “Shaft”"} too (⤓ on its card): the metal down there is the same.` : door ? " Attach your picture “At the door” too (⤓ on its card): the inside is built of the same iron." : ""}`,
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
  const show = (slot: StationSlot) => {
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
    if (!s.later || ("robot" in s.later && s.later.robot === "away") || !pictureFor(all, s.slot, lookFor(s))) return null;
    return s.lamps ? "not painted: the room's picture with its lamps lit" : s.relit ? "not painted: the room's picture, a little brighter" : "not painted: made from the room's picture";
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
          in the Remaster pack. A room you haven't painted shows a room of your
          profile that has its shape, drained and rusted, and the game's cave without one. The views from outside are painted in daylight and
          recoloured for the hour; a step you haven't painted is cut out of your picture from further away. Click a room on the plan to get to
          its card.
        </div>
        <StationPlan painted={(slot) => !!picOf(slot)} onPick={show} />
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
                  <StationPreview files={files} hd={hdFor(s)} slot={s.slot} hour={s.views ? hour : 6} own={!!pic} made={pic ? null : madeFrom(s)} />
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
    </div>
  );
}

/** The station's rooms as they lie to each other, with what's painted (✓); the entrance is at the bottom. */
function StationPlan(props: { painted: (slot: StationSlot) => boolean; onPick: (slot: StationSlot) => void }) {
  const all = [...PLACES.values()];
  const [x0, y0] = [Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y))];
  // a column (row) per room and one between two for the way
  const col = (x: number) => (x - x0) * 2 + 1;
  const row = (y: number) => (y - y0) * 2 + 1;
  const mark = (slots: StationSlotInfo[]) => {
    const n = slots.filter((s) => props.painted(s.slot)).length;
    return n === slots.length ? " ✓" : slots.length > 1 ? ` ${n}/${slots.length}` : "";
  };
  const cell = (key: string, name: string, slots: StationSlotInfo[], gridColumn: number, gridRow: number) => {
    const done = slots.every((s) => props.painted(s.slot));
    const next = slots.find((s) => !props.painted(s.slot)) ?? slots[0];
    return (
      <button key={key} className="btn tiny" style={{ gridColumn, gridRow, width: "100%", opacity: done ? 1 : 0.85, borderStyle: done ? "solid" : "dashed", whiteSpace: "nowrap" }} data-testid={`station-plan-${key}`} title={next.where} onClick={() => props.onPick(next.slot)}>
        {name}
        {mark(slots)}
      </button>
    );
  };
  const line = (key: string, gridColumn: number, gridRow: number, across: boolean) => (
    <span key={key} style={{ gridColumn, gridRow, background: "currentColor", opacity: 0.4, alignSelf: "center", justifySelf: "center", width: across ? "100%" : 1, height: across ? 1 : "100%", minWidth: across ? 10 : 1, minHeight: across ? 1 : 10 }} />
  );
  const steps = STATION_MAIN.filter((s) => s.step);
  const door = PLACES.get(1)!;
  const rooms = [...PLACES].map(([room, p]) => {
    const slots = STATION_MAIN.filter((s) => s.room === room && !s.step);
    return cell(String(room), slots[0].name.replace(/,.*/, ""), slots, col(p.x), row(p.y));
  });
  const ways = [...PLACES].flatMap(([room, p]) =>
    [...PLACES]
      .filter(([to, q]) => (q.x === p.x + 1 && q.y === p.y) || (q.x === p.x && q.y === p.y + 1) ? linked(room, to) : false)
      .map(([to, q]) => line(`${room}-${to}`, q.x > p.x ? col(p.x) + 1 : col(p.x), q.x > p.x ? row(p.y) : row(p.y) + 1, q.x > p.x)),
  );
  return (
    <div style={{ overflowX: "auto", maxWidth: "100%" }}>
      <div className="small" data-testid="station-plan" style={{ display: "inline-grid", gridAutoColumns: "auto", justifyItems: "center", alignItems: "center" }}>
        {rooms}
        {ways}
        {line("1-steps", col(door.x), row(door.y) + 1, false)}
        {cell("steps", "1–4 steps back", steps, col(door.x), row(door.y) + 2)}
      </div>
    </div>
  );
}
/** A way leads from one room to the other, in either direction. */
const linked = (a: number, b: number) => STATION_NEW_ROOMS[a - 1].slice(1).includes(b) || STATION_NEW_ROOMS[b - 1].slice(1).includes(a);

/** What the station shows there at the hour: your picture, the room that stands in, or what the game draws. */
function StationPreview(props: { files: SceneFiles; hd: PlayHd | null; slot: StationSlot; hour: number; own: boolean; /** what it's made from instead */ made: string | null }) {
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
      setNote(own ? "your picture" : frame && made ? made : frame ? (outside ? "not painted: your sietch from there" : "not painted: a room that stands in") : outside ? "not painted: the game's sietch" : "not painted: the game's cave");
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
