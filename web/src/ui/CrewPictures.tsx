/**
 * Rooms tab → 🏚 Old station → Who lives there: the people who stay at the
 * station for good once a troop has done a job (engine/stationCrews.ts), drawn
 * over the rooms they look after. Each room is shown with everybody in it; a
 * figure's picture (HD/CREW/<ID>, game/hdCrew.ts) can be added on its own, with
 * a prompt for it. The rooms' own pictures stay empty.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ROOM_NAMES } from "../engine/station";
import { keyOf } from "../game/files";
import { CREW_FIGURES, CREW_ROOMS, crewPicturePath, crewPrompt, parseCrewPath } from "../game/hdCrew";
import { hdMime, ROOM_H, ROOM_W } from "../game/hdOverlay";
import { crewLook, pictureFor, slotOf, standInPicture, type StationFile } from "../game/hdStation";
import { PictureButtons } from "./EventPictures";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";

const extOf = (name: string) => /\.(jpe?g|webp)$/i.exec(name)?.[1] ?? "png";
const PREVIEW_W = 480;

export function CrewPictures() {
  const pf = useProfiles();
  const all = useMemo(() => pf.active?.files ?? [], [pf.active?.files]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const forPic = useRef("");
  const picOf = (pic: string) => all.find((f) => parseCrewPath(f.path) === pic) ?? null;

  const add = async (pic: string, file: File) => {
    setBusy(pic);
    setMsg("");
    try {
      const old = picOf(pic);
      const path = crewPicturePath(pic, extOf(file.name));
      const saved = await pf.addFiles([{ path, blob: file }], "rooms");
      if (!saved) throw new Error("no profile to add it to");
      if (old && keyOf(old.path) !== keyOf(path)) pf.revert(keyOf(old.path));
      setMsg(`Added to “${saved.profile.name}” as ${path}.`);
    } catch (e) {
      setMsg(`Couldn't add the picture: ${e instanceof Error ? e.message : e}`);
    } finally {
      setBusy(null);
    }
  };
  const prompt = (pic: string, name: string) => {
    const text = crewPrompt(pic);
    navigator.clipboard?.writeText(text).then(
      () => setMsg(`Prompt for “${name}” copied. Attach two of your Fremen (👥 HD pictures of the characters → ⤓), then the ⤓ template: the room it's for.`),
      () => setMsg(text),
    );
  };
  /** The room without anybody in it. */
  const template = async (pic: string, room: number) => {
    const blob = await roomBlob(all, room, false);
    if (!blob) return setMsg("That room isn't painted yet: paint it first, so the figure can match it.");
    downloadBytes(`STATION_ROOM_FOR_${pic}.${blob.type === "image/png" ? "png" : blob.type === "image/webp" ? "webp" : "jpg"}`, new Uint8Array(await blob.arrayBuffer()));
    setMsg("Template: the room it's drawn into. Attach it last, after two of your Fremen.");
  };

  return (
    <section data-testid="station-group-crews" style={{ marginTop: 14 }}>
      <b>Who lives there</b>{" "}
      <span className="muted small">
        {CREW_FIGURES.filter((f) => picOf(f.pic)).length} of {CREW_FIGURES.length} painted. After most jobs a few men of the troop that did them stay for good and look after the room. They're drawn over your
        picture of it, so keep the rooms empty. Until one is painted, one of your Fremen stands there. A figure on a transparent background, or on one plain colour that's taken out.
      </span>
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        style={{ display: "none" }}
        data-testid="crew-picture-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void add(forPic.current, f);
        }}
      />
      {msg && (
        <div className="small" style={{ marginTop: 6 }} data-testid="crew-pictures-status">
          {msg}
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 10, marginTop: 6 }}>
        {CREW_ROOMS.map(({ room, pics }) => (
          <div key={room} className="col" style={{ gap: 4 }} data-testid={`crew-room-${room}`}>
            <CrewPreview all={all} room={room} />
            <div className="muted small">{ROOM_NAMES[room]}</div>
            {pics.map((pic) => {
              const f = CREW_FIGURES.find((x) => x.pic === pic)!;
              const file = picOf(pic);
              return (
                <PictureButtons
                  key={pic}
                  name={f.name}
                  id={`crew-${pic.toLowerCase()}`}
                  path={file?.path ?? null}
                  busy={busy === pic}
                  disabled={busy !== null}
                  templateTitle="The room it's drawn into, without anybody in it"
                  onTemplate={() => void template(pic, room)}
                  onPrompt={() => prompt(pic, f.name)}
                  onAdd={() => {
                    forPic.current = pic;
                    input.current?.click();
                  }}
                  onDownload={async () => file && downloadBytes(file.path.split("/").pop()!, new Uint8Array(await file.blob.arrayBuffer()))}
                  onRemove={() => {
                    if (!file) return;
                    pf.revert(keyOf(file.path));
                    setMsg(`Removed ${file.path}.`);
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

/** A room's picture with its crews at work in it, or empty; null when there's nothing to show. */
async function roomBlob(all: readonly StationFile[], room: number, people: boolean): Promise<Blob | null> {
  const look = { ...crewLook(room), ...(people ? {} : { crews: 0 }) };
  const at = slotOf(all, { room }, look);
  const pic = at && pictureFor(all, at.slot, look);
  if (!pic) return null;
  return pic.how ? standInPicture(pic.file, at.slot, pic.how) : new Blob([pic.file.blob], { type: hdMime(pic.file.path) });
}

function CrewPreview(props: { all: readonly StationFile[]; room: number }) {
  const { all, room } = props;
  const ref = useRef<HTMLCanvasElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    let live = true;
    (async () => {
      const blob = await roomBlob(all, room, true);
      if (!live) return;
      if (!blob) return setNote("not painted yet");
      const bmp = await createImageBitmap(blob);
      const c = ref.current;
      if (live && c) {
        c.width = PREVIEW_W;
        c.height = Math.round((PREVIEW_W * ROOM_H) / ROOM_W);
        const ctx = c.getContext("2d")!;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(bmp, 0, 0, c.width, c.height);
        setNote("");
      }
      bmp.close();
    })().catch(() => live && setNote("couldn't draw it"));
    return () => {
      live = false;
    };
  }, [all, room]);
  return (
    <div style={{ position: "relative" }}>
      <canvas ref={ref} style={{ width: "100%", display: "block", borderRadius: 4, background: "#000", aspectRatio: `${ROOM_W} / ${ROOM_H}` }} data-testid={`crew-preview-${room}`} data-drawn={note ? "no" : "yes"} />
      {note && (
        <span className="small" style={{ position: "absolute", left: 6, bottom: 4, color: "#fff", textShadow: "0 1px 2px #000", opacity: 0.85 }}>
          {note}
        </span>
      )}
    </div>
  );
}
