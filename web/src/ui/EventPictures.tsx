/**
 * Rooms tab → 🏜 Desert meetings: the HD pictures of the meetings in the
 * desert (game/hdEvents.ts), one per meeting: a template (the game's desert
 * with the figures the Play tab shows, from the profile's HD character
 * pictures when it has them), a prompt for an image generator, add /
 * replace / download / remove, and a preview recoloured for the hour.
 * Below, the same for the quest trails' clues (game/trailClues.ts): what a
 * path square shows, on the dunes and in the green desert.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { type EventKind, withEvent } from "../engine/encounters";
import type { TrailClue, TrailClueKind, TrailPhase } from "../engine/footMap";
import { renderView, sceneRgba, SceneFiles, type Scene } from "../engine/scene";
import type { AssetSource } from "../game/assetSource";
import { keyOf } from "../game/files";
import { lookName } from "../game/hdChars";
import { campLook } from "../game/campDraw";
import {
  drawEventPicture,
  drawEventTemplate,
  EVENT_PICTURES,
  eventFiles,
  eventInfo,
  type EventPictureInfo,
  eventKey,
  eventPrompt,
  eventScene,
  stageCount,
  eventSlots,
  eventTint,
  hdEventPath,
  memoryAt,
} from "../game/hdEvents";
import { indexPlayHd, PlayHd } from "../game/playHd";
import { ROOM_H, ROOM_W } from "../game/hdOverlay";
import { drawTrailClue, hdTrailPath, TRAIL_PICTURES, trailFiles, trailInfo, trailKey, trailPrompt } from "../game/trailClues";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";
import { useEventRules } from "./useEventRules";

/** The hours to preview at (day 1): their sky lights are daylight, the evening, the night and the morning. */
export const HOURS: { hour: number; name: string }[] = [
  { hour: 6, name: "day" },
  { hour: 11, name: "evening" },
  { hour: 14, name: "night" },
  { hour: 1, name: "morning" },
];

const PREVIEW_W = 480;

function toBlob(c: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, "image/png"));
}

/** A card: a meeting, one look of a place that grows (the botanists' camp), or a village meeting in one village. */
interface Slot {
  info: EventPictureInfo;
  stage: number | null;
}
const SLOTS: Slot[] = EVENT_PICTURES.flatMap((info): Slot[] => {
  const n = stageCount(info);
  return n ? Array.from({ length: n }, (_, i) => ({ info, stage: i + 1 })) : [{ info, stage: null }];
});
const DESERT_SLOTS = SLOTS.filter((s) => !s.info.places);
const VILLAGE_SLOTS = SLOTS.filter((s) => !!s.info.places);
const slotName = (s: Slot) => (s.stage ? (s.info.places ? `${s.info.name}: ${s.info.places[s.stage - 1].name}` : `${s.info.name}, look ${s.stage}`) : s.info.name);
/** The camp drawn into a template at a look (the botanists' only). */
const campOf = (info: EventPictureInfo, stage: number | null) => (info.stages && stage ? campLook(stage) : null);
const slotId = (kind: EventKind, stage: number | null) => (stage ? `${kind}${stage}` : kind);

export function EventPictures(props: { source: AssetSource }) {
  const { source } = props;
  const pf = useProfiles();
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const pics = useMemo(() => eventFiles(pf.active?.files ?? []), [pf.active?.files]);
  const [hour, setHour] = useState(6);
  // the meetings' on/off switches (the profile's WORLD/EVENTS.JSON, as in the Play and Game tabs)
  const events = useEventRules("rooms");
  // shown at once, while the profile saves
  const [pending, setPending] = useState<Partial<Record<EventKind, boolean>>>({});
  const isOn = (kind: EventKind) => pending[kind] ?? events.rules[kind].on;
  // a switch shown early is dropped once the profile's file says the same
  useEffect(() => {
    setPending((p) => {
      const left = Object.fromEntries(Object.entries(p).filter(([k, v]) => v !== undefined && events.rules[k as EventKind].on !== v));
      return Object.keys(left).length === Object.keys(p).length ? p : left;
    });
  }, [events.rules]);
  const toggle = async (kind: EventKind, on: boolean) => {
    setPending((p) => ({ ...p, [kind]: on }));
    const saved = await events.save(withEvent(events.rules, kind, on));
    if (!saved) setPending((p) => ({ ...p, [kind]: undefined }));
    setMsg(
      saved
        ? `${eventInfo(kind).name}: ${on ? "on" : "off"} in “${saved.profile.name}” (WORLD/EVENTS.JSON). The Play and Game tabs use it from their next meeting.`
        : "Couldn't save the switch.",
    );
  };
  // the Reverend Mothers after the Water of Life (council.ts): their own switch, saved the same way
  const [afterPending, setAfterPending] = useState<boolean | null>(null);
  const afterOn = afterPending ?? events.rules.reverendMothers.afterWater.on;
  useEffect(() => {
    if (afterPending !== null && events.rules.reverendMothers.afterWater.on === afterPending) setAfterPending(null);
  }, [events.rules, afterPending]);
  const toggleAfter = async (on: boolean) => {
    setAfterPending(on);
    const r = events.rules;
    const saved = await events.save({ ...r, reverendMothers: { ...r.reverendMothers, afterWater: { ...r.reverendMothers.afterWater, on } } });
    if (!saved) setAfterPending(null);
    setMsg(
      saved
        ? `The Reverend Mothers after the Water of Life: ${on ? "they raise troops and train your Fremen (no test)" : "the test goes on"}, in “${saved.profile.name}” (WORLD/EVENTS.JSON).`
        : "Couldn't save the switch.",
    );
  };
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const forKind = useRef<{ kind: EventKind; stage: number | null }>({ kind: "strayFremen", stage: null });
  /** a card's picture: its own (look 1 of a place that grows also shows a plain HD/EVENT/<KIND>.PNG; a village's stands alone) */
  const picOf = (kind: EventKind, stage: number | null) => pics.get(eventKey(kind, stage)) ?? (stage === 1 && !eventInfo(kind).places ? pics.get(kind) : undefined);
  // The profile's HD character pictures, to draw the meetings' people in the templates and previews.
  const hdIndex = useMemo(() => indexPlayHd(pf.active?.files ?? []), [pf.active?.files]);
  const [hd, setHd] = useState<PlayHd | null>(null);
  useEffect(() => {
    let live = true;
    if (!hdIndex.chars.size) setHd(null);
    else void files.sheet("PERS.HSQ").then((p) => live && setHd(new PlayHd(hdIndex, p?.file ?? null)));
    return () => {
      live = false;
    };
  }, [hdIndex, files]);
  /** The meeting's people that have an HD picture in the profile (their looks; none = the game's pixels). */
  const hdPeople = (kind: EventKind): number[] =>
    hd ? (eventInfo(kind).people?.looks ?? []).map((l) => l.look).filter((l) => hdIndex.chars.has(l)) : [];

  const template = async (kind: EventKind, stage: number | null) => {
    const scene = await eventScene(memoryAt(6), files, kind, true, stage);
    if (scene.missing.length) {
      setMsg(`Not in your game files: ${scene.missing.join(", ")}. Add them in the 🕹 Game tab.`);
      return;
    }
    const looks = hdPeople(kind);
    const { canvas, hdFigures } = await drawEventTemplate(scene, HD_TEMPLATE.w, HD_TEMPLATE.h, looks.length ? hd : null, campOf(eventInfo(kind), stage));
    const b = await toBlob(canvas);
    if (b) downloadBytes(`EVENT_${slotId(kind, stage).toUpperCase()}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`, new Uint8Array(await b.arrayBuffer()));
    if (hdFigures)
      setMsg(
        `Template with your HD ${looks.map(lookName).join(" and ")} picture${looks.length === 1 ? "" : "s"} (${hdFigures} figure${hdFigures === 1 ? "" : "s"}): 📋 prompt asks to keep ${looks.length === 1 ? "that look" : "each look"}.`,
      );
  };
  const prompt = (kind: EventKind, stage: number | null) => {
    const text = eventPrompt(kind, HD_TEMPLATE, hdPeople(kind).length > 0, stage);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for “${slotName({ info: eventInfo(kind), stage })}” copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const add = async (kind: EventKind, stage: number | null, file: File) => {
    setBusy(slotId(kind, stage));
    setMsg("");
    try {
      const ext = /\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png";
      const old = pics.get(eventKey(kind, stage));
      const path = hdEventPath(kind, ext, stage);
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) await pf.revert(keyOf(old.path));
      const bmp = await createImageBitmap(file);
      const shape = bmp.width / bmp.height;
      bmp.close?.();
      const want = HD_TEMPLATE.w / HD_TEMPLATE.h;
      setMsg(
        `Added to “${saved.profile.name}” as ${path}. The Play tab shows it ${
          stage ? (eventInfo(kind).places ? `during that meeting in ${eventInfo(kind).places![stage - 1].name}` : `at the camp while it has look ${stage}`) : "during that meeting"
        }, and the Game tab over the paused game, recoloured for the hour.${
          Math.abs(shape / want - 1) > 0.03 ? ` Note: it's ${shape.toFixed(2)}:1, the screen is ${want.toFixed(2)}:1, so it's stretched to fit.` : ""
        }`,
      );
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (kind: EventKind, stage: number | null) => {
    const f = picOf(kind, stage);
    if (!f) return;
    await pf.revert(keyOf(f.path));
    setMsg(
      `Removed ${f.path}: ${
        stage
          ? eventInfo(kind).places
            ? "that village shows the game's view with the people again (or a plain picture of the meeting)"
            : "that look shows the game's desert with the camp drawn in again (or an earlier look's picture)"
          : "that meeting shows the game's desert again"
      }.`,
    );
  };

  // The trails' clues: the same, one picture per clue.
  const trails = useMemo(() => trailFiles(pf.active?.files ?? []), [pf.active?.files]);
  const trailInput = useRef<HTMLInputElement>(null);
  const forTrail = useRef<{ phase: TrailPhase; kind: TrailClueKind }>({ phase: "dunes", kind: "footprints" });
  const [trailBusy, setTrailBusy] = useState("");
  const trailTemplate = async (phase: TrailPhase, kind: TrailClueKind) => {
    const scene = await renderView(memoryAt(6), files, trailInfo(phase, kind).view);
    if (scene.missing.length) {
      setMsg(`Not in your game files: ${scene.missing.join(", ")}. Add them in the 🕹 Game tab.`);
      return;
    }
    const c = drawTrailScene(scene, sampleClue(phase, kind), HD_TEMPLATE.w, HD_TEMPLATE.h);
    const b = await toBlob(c);
    if (b) downloadBytes(`TRAIL_${phase.toUpperCase()}_${kind.toUpperCase()}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`, new Uint8Array(await b.arrayBuffer()));
  };
  const trailCopy = (phase: TrailPhase, kind: TrailClueKind) => {
    const text = trailPrompt(phase, kind, HD_TEMPLATE);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for “${trailInfo(phase, kind).name}” copied: attach the ⤓ template with it.`),
      () => setMsg(text),
    );
  };
  const trailAdd = async (phase: TrailPhase, kind: TrailClueKind, file: File) => {
    const k = trailKey(phase, kind);
    setTrailBusy(k);
    setMsg("");
    try {
      const ext = /\.(jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png";
      const old = trails.get(k);
      const path = hdTrailPath(phase, kind, ext);
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) await pf.revert(keyOf(old.path));
      setMsg(
        `Added to “${saved.profile.name}” as ${path}. Out in the open desert, a path square with this clue shows it (Play tab; Game tab over the game), recoloured for the hour; near a place the clue is drawn over the place's view.`,
      );
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setTrailBusy("");
    }
  };
  const trailRemove = async (phase: TrailPhase, kind: TrailClueKind) => {
    const f = trails.get(trailKey(phase, kind));
    if (!f) return;
    await pf.revert(keyOf(f.path));
    setMsg(`Removed ${f.path}: the clue is drawn over the game's desert again.`);
  };

  const card = (sl: Slot) => {
          const e = sl.info;
          const id = slotId(e.kind, sl.stage);
          const pic = picOf(e.kind, sl.stage);
          return (
            <div key={id} className="col" style={{ gap: 4 }} data-testid={`event-${id}`}>
              <EventPreview
                files={files}
                kind={e.kind}
                stage={sl.stage}
                hour={hour}
                pic={(pic ?? (e.places ? pics.get(e.kind) : undefined))?.blob ?? null}
                hd={hdPeople(e.kind).length ? hd : null}
              />
              {sl.stage && e.stages && <div className="small muted">{e.stages[sl.stage - 1]}</div>}
              {sl.stage && e.places && <div className="small muted">{e.places[sl.stage - 1].text}</div>}
              {(sl.stage ?? 1) === 1 && (
                <label className="row small" style={{ gap: 6, alignItems: "center" }} title="Whether this meeting happens at all (the Play and Game tabs; saved in the profile's WORLD/EVENTS.JSON)">
                  <input
                    type="checkbox"
                    checked={isOn(e.kind)}
                    data-testid={`event-on-${e.kind}`}
                    onChange={(ev) => void toggle(e.kind, ev.currentTarget.checked)}
                  />
                  {isOn(e.kind) ? "on in the game" : <span className="muted">off: never met</span>}
                </label>
              )}
              {e.kind === "reverendMothers" && isOn(e.kind) && (
                <label
                  className="row small"
                  style={{ gap: 6, alignItems: "center" }}
                  title={`After Paul drinks the Water of Life the cave stops testing him: every ${events.rules.reverendMothers.afterWater.every} days it raises a new troop at its sietch (once that has a wind-trap) or trains your Fremen there`}
                >
                  <input type="checkbox" checked={afterOn} data-testid="event-after-water" onChange={(ev) => void toggleAfter(ev.currentTarget.checked)} />
                  {afterOn ? "after the Water of Life: troops raised, Fremen trained" : <span className="muted">after the Water of Life: the test goes on</span>}
                </label>
              )}
              <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: "1 1 120px" }}>
                  {slotName(sl)}
                  {pic ? <span style={{ color: "var(--green, #7c7)" }}> ✓</span> : null}
                </span>
                <button
                  className="btn tiny"
                  data-testid={`event-template-${id}`}
                  onClick={() => void template(e.kind, sl.stage)}
                  title={
                    sl.stage
                      ? e.places
                        ? "The game's view of this village with the figures the Play tab shows, blown up"
                        : "The game's desert there with the camp drawn in at this look and the figures the Play tab shows, blown up"
                      : "The game's desert at this meeting, blown up (with the figures the Play tab shows)"
                  }
                >
                  ⤓ template
                </button>
                <button className="btn tiny" data-testid={`event-prompt-${id}`} onClick={() => prompt(e.kind, sl.stage)} title="Copy a prompt for an image generator (attach the template with it)">
                  📋 prompt
                </button>
                <button
                  className={"btn tiny" + (pic ? "" : " primary")}
                  disabled={busy !== null}
                  data-testid={`event-add-${id}`}
                  onClick={() => {
                    forKind.current = { kind: e.kind, stage: sl.stage };
                    input.current?.click();
                  }}
                >
                  {busy === id ? "adding…" : pic ? "🖼 replace…" : "🖼 add…"}
                </button>
                {pic && (
                  <>
                    <button
                      className="btn tiny"
                      title={`Download ${pic.path}`}
                      onClick={async () => downloadBytes(pic.path.split("/").pop()!, new Uint8Array(await pic.blob.arrayBuffer()))}
                    >
                      ⤓
                    </button>
                    <button className="btn tiny" title="Remove it: the game's desert again" onClick={() => void remove(e.kind, sl.stage)}>
                      ✕
                    </button>
                  </>
                )}
              </div>
            </div>
          );
  };

  return (
    <div className="panel" data-testid="event-pictures" style={{ padding: 12 }}>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8 }}>
        <b>🏜 Desert meetings</b>
        <span className="muted small">
          {Math.min(pics.size, eventSlots())} of {eventSlots()} painted
        </span>
        <span className="grow" />
        <span className="small muted">preview at</span>
        {HOURS.map((h) => (
          <button key={h.hour} className={"btn tiny" + (hour === h.hour ? " primary" : "")} data-testid={`event-hour-${h.name}`} onClick={() => setHour(h.hour)}>
            {h.name}
          </button>
        ))}
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        One picture per meeting on foot in the desert, the people in it included: the Play tab shows it in place of the desert view while
        the meeting is on, the Game tab over the paused game. Paint it in daylight: it's recoloured for every other hour. Get a picture
        from an image generator with <b>📋 prompt</b> and the <b>⤓ template</b> attached (the game's desert there, with the figures the Play
        tab shows, painted from your HD character pictures when the profile has them). The botanists' camp grows each time you trade
        with them: one picture per look (the template draws the camp at that look); a look without its own picture uses the one before.
      </div>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="event-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(forKind.current.kind, forKind.current.stage, f);
        }}
      />
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${Math.min(PREVIEW_W, 300)}px, 1fr))`, gap: 10, marginTop: 10 }}>
        {DESERT_SLOTS.map(card)}
      </div>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
        <b>🏘 Village meetings</b>
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        Walk out of one of the six villages and the square just south of it (V on your map) is the village square: market day every{" "}
        {events.rules.market.every} days (a krys knife or water, cheaper than the smugglers), a sick child every {events.rules.sickChild.every}{" "}
        days (water for charisma, and word of a quest). One picture per village for each, painted over that village's own view (the
        template has it); a village without its own picture shows the game's view with the people.
      </div>
      <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${Math.min(PREVIEW_W, 300)}px, 1fr))`, gap: 10, marginTop: 10 }}>
        {VILLAGE_SLOTS.map(card)}
      </div>
      <div className="row" style={{ alignItems: "baseline", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
        <b>👣 Quest trails</b>
        <span className="muted small">
          {trails.size} of {TRAIL_PICTURES.length} painted
        </span>
      </div>
      <div className="muted small" style={{ marginTop: 6, lineHeight: 1.5 }}>
        What a quest's path square (B and the "-" squares of your desert map) shows while you follow it: the plain desert with one clue that
        someone passed this way, a few kinds on the dunes and a few in the green desert. Without a picture the clue is drawn over the game's view
        (as previewed here); with one, the picture is shown out in the open desert, recoloured for the hour.
      </div>
      <input
        ref={trailInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="trail-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void trailAdd(forTrail.current.phase, forTrail.current.kind, f);
        }}
      />
      {(["dunes", "green"] as const).map((phase) => (
        <div key={phase} style={{ marginTop: 10 }}>
          <div className="small muted" style={{ marginBottom: 4 }}>
            {phase === "dunes" ? "On the dunes" : "In the green desert"}
          </div>
          <div style={{ display: "grid", gridTemplateColumns: `repeat(auto-fill, minmax(${Math.min(PREVIEW_W, 300)}px, 1fr))`, gap: 10 }}>
            {TRAIL_PICTURES.filter((t) => t.phase === phase).map((t) => {
              const k = trailKey(t.phase, t.kind);
              const pic = trails.get(k);
              const id = `${t.phase}-${t.kind}`;
              return (
                <div key={k} className="col" style={{ gap: 4 }} data-testid={`trail-${id}`}>
                  <TrailPreview files={files} phase={t.phase} kind={t.kind} hour={hour} pic={pic?.blob ?? null} />
                  <PictureButtons
                    name={t.name}
                    id={`trail-${id}`}
                    path={pic?.path ?? null}
                    busy={trailBusy === k}
                    disabled={trailBusy !== ""}
                    templateTitle="The game's desert view there with the clue roughly drawn in, blown up"
                    onTemplate={() => void trailTemplate(t.phase, t.kind)}
                    onPrompt={() => trailCopy(t.phase, t.kind)}
                    onAdd={() => {
                      forTrail.current = { phase: t.phase, kind: t.kind };
                      trailInput.current?.click();
                    }}
                    onDownload={async () => pic && downloadBytes(pic.path.split("/").pop()!, new Uint8Array(await pic.blob.arrayBuffer()))}
                    onRemove={() => void trailRemove(t.phase, t.kind)}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {msg && (
        <div className="small muted" style={{ marginTop: 8 }} data-testid="event-pictures-status">
          {msg}
        </div>
      )}
    </div>
  );
}

/** The meeting's picture recoloured for the hour, or the game's own desert there (with the figures). */
function EventPreview(props: { files: SceneFiles; kind: EventKind; stage: number | null; hour: number; pic: Blob | null; hd: PlayHd | null }) {
  const { files, kind, stage, hour, pic, hd } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const scene = await eventScene(memoryAt(hour), files, kind, !pic, stage);
      const c = ref.current;
      if (!live || !c) return;
      const w = PREVIEW_W;
      const h = Math.round((w * HD_TEMPLATE.h) / HD_TEMPLATE.w);
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      if (pic) {
        const bmp = await createImageBitmap(pic);
        if (!live) return;
        ctx.drawImage(drawEventPicture(bmp, w, h, eventTint(scene)), 0, 0);
        bmp.close?.();
        setNote("");
      } else if (scene.missing.length) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        setNote(`missing ${scene.missing.join(", ")}`);
      } else {
        const info = eventInfo(kind);
        const t = await drawEventTemplate(scene, w, h, hd, campOf(info, stage));
        if (!live) return;
        ctx.drawImage(t.canvas, 0, 0);
        const what = info.places ? "the game's view" : stage ? "the game's desert, the camp drawn in" : "the game's desert";
        setNote(t.hdFigures ? `${what}, your HD characters (no picture yet)` : `${what} (no picture yet)`);
      }
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [files, kind, stage, hour, pic, hd]);
  return (
    <div style={{ position: "relative" }}>
      <canvas ref={ref} style={{ width: "100%", display: "block", borderRadius: 4, background: "#000" }} data-testid={`event-preview-${slotId(kind, stage)}`} />
      {note && (
        <span className="small" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.8 }}>
          {note}
        </span>
      )}
    </div>
  );
}

/** A card's name and buttons: template, prompt, add / replace, download, remove. */
export function PictureButtons(props: {
  name: string;
  id: string;
  path: string | null;
  busy: boolean;
  disabled: boolean;
  templateTitle: string;
  onTemplate: () => void;
  onPrompt: () => void;
  onAdd: () => void;
  onDownload: () => void;
  onRemove: () => void;
}) {
  const has = props.path !== null;
  return (
    <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
      <span style={{ flex: "1 1 120px" }}>
        {props.name}
        {has ? <span style={{ color: "var(--green, #7c7)" }}> ✓</span> : null}
      </span>
      <button className="btn tiny" data-testid={`${props.id}-template`} onClick={props.onTemplate} title={props.templateTitle}>
        ⤓ template
      </button>
      <button className="btn tiny" data-testid={`${props.id}-prompt`} onClick={props.onPrompt} title="Copy a prompt for an image generator (attach the template with it)">
        📋 prompt
      </button>
      <button className={"btn tiny" + (has ? "" : " primary")} disabled={props.disabled} data-testid={`${props.id}-add`} onClick={props.onAdd}>
        {props.busy ? "adding…" : has ? "🖼 replace…" : "🖼 add…"}
      </button>
      {has && (
        <>
          <button className="btn tiny" title={`Download ${props.path}`} onClick={props.onDownload}>
            ⤓
          </button>
          <button className="btn tiny" title="Remove it" onClick={props.onRemove}>
            ✕
          </button>
        </>
      )}
    </div>
  );
}

/** A clue to show in the previews and templates (where it lies, from a fixed seed per kind). */
function sampleClue(phase: TrailPhase, kind: TrailClueKind): TrailClue {
  let seed = 0x2f6b;
  for (const ch of `${phase}/${kind}`) seed = Math.imul(seed ^ ch.charCodeAt(0), 0x01000193) >>> 0;
  return { phase, kind, index: 1, seed };
}

/** The game's view (sharp) at `w`×`h` with the clue drawn smooth at that size, from the view's sand. */
function drawTrailScene(scene: Scene, clue: TrailClue, w: number, h: number): HTMLCanvasElement {
  const rgba = sceneRgba(scene, ROOM_H);
  const small = document.createElement("canvas");
  small.width = ROOM_W;
  small.height = ROOM_H;
  small.getContext("2d")!.putImageData(new ImageData(rgba, ROOM_W, ROOM_H), 0, 0);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, 0, 0, w, h);
  drawTrailClue(ctx, w, h, clue, { data: rgba, width: ROOM_W, height: ROOM_H });
  return c;
}

/** The trail's picture recoloured for the hour, or the game's view there with the clue drawn in. */
function TrailPreview(props: { files: SceneFiles; phase: TrailPhase; kind: TrailClueKind; hour: number; pic: Blob | null }) {
  const { files, phase, kind, hour, pic } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const scene = await renderView(memoryAt(hour), files, trailInfo(phase, kind).view);
      const c = ref.current;
      if (!live || !c) return;
      const w = PREVIEW_W;
      const h = Math.round((w * HD_TEMPLATE.h) / HD_TEMPLATE.w);
      c.width = w;
      c.height = h;
      const ctx = c.getContext("2d")!;
      if (pic) {
        const bmp = await createImageBitmap(pic);
        if (!live) return;
        ctx.drawImage(drawEventPicture(bmp, w, h, eventTint(scene)), 0, 0);
        bmp.close?.();
        setNote("");
      } else if (scene.missing.length) {
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, w, h);
        setNote(`missing ${scene.missing.join(", ")}`);
      } else {
        ctx.drawImage(drawTrailScene(scene, sampleClue(phase, kind), w, h), 0, 0);
        setNote("the game's desert, the clue drawn in (no picture yet)");
      }
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [files, phase, kind, hour, pic]);
  return (
    <div style={{ position: "relative" }}>
      <canvas ref={ref} style={{ width: "100%", display: "block", borderRadius: 4, background: "#000" }} data-testid={`trail-preview-${phase}-${kind}`} />
      {note && (
        <span className="small" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.8 }}>
          {note}
        </span>
      )}
    </div>
  );
}
