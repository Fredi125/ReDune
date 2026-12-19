/**
 * A new place's own pictures (rebuilt game only), on the Play tab's map: one
 * per room of the layout it borrows, `HD/PLACE/<FOLDER>/ROOM<n>.PNG` (the
 * view from outside lit by the sky: `ROOM1@09.PNG`). Each room has a
 * template (the room as the engine draws it, empty, at daytime), a prompt
 * for an image generator, and add / replace / remove. Rooms without a
 * picture of their own show the borrowed room's (game/playHd.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { LAYOUTS, roomName } from "../codecs/roomGraph";
import type { GameMemory } from "../engine/memory";
import { placeFolder, type PackPlace } from "../engine/places";
import { emptyRoomAt, renderScene, sceneRgba, type Scene, type SceneFiles } from "../engine/scene";
import { location } from "../engine/world";
import { keyOf } from "../game/files";
import { hdTargetOf, indexPlayHd, placeId, placePicturePath } from "../game/playHd";
import { HD_TEMPLATE } from "./HdPicture";
import { useProfiles } from "./ProfileContext";
import { downloadBytes } from "./shared";

interface RoomRow {
  room: number;
  name: string;
  scene: Scene | null;
  skyLit: boolean;
  /** The picture id it borrows (the game's room or view). */
  base: string | null;
}

const KIND_WORDS = (sal: string, outside: boolean) =>
  outside
    ? "seen from outside, out in the deep desert of Arrakis under the sky"
    : sal === "SIET.SAL"
      ? "a Fremen sietch: a cave dwelling carved inside the rock"
      : sal === "PALACE.SAL"
        ? "a room of the Atreides palace in Arrakeen"
        : sal === "VILG.SAL"
          ? "a room of a desert village"
          : "a room of a Harkonnen fortress";

/** A prompt for an image generator, for one room of a new place. */
export function placePrompt(place: PackPlace, row: RoomRow, sal: string): string {
  const outside = row.room === 1 && row.skyLit;
  return `Paint the attached picture again as a high-resolution painting of a new place called "${place.name}", from the 1992 Dune video game: ${KIND_WORDS(sal, outside)}.

Use the attached picture as the layout: keep the camera, the perspective, the horizon or floor line and where the openings are, so the game's characters still stand on the floor where they stood. Everything else can change to make this place its own: the rock, the materials, the light, the details.

Style: detailed painted concept art in the spirit of the original game. Leave the floor clear: no people, no animals, because the game draws its characters in this picture. No text, frame, border, logo or interface. The bottom edge must stay ${outside ? "sand" : "floor"}: the game's menu bar sits right below it.${outside ? " Paint it in daylight: the game recolours it for mornings, sunsets and nights." : ""}

Output the same wide landscape format as the attachment (${HD_TEMPLATE.w}×${HD_TEMPLATE.h}, about 1.75:1), with nothing cropped.`;
}

async function templateBlob(scene: Scene): Promise<Blob | null> {
  const small = document.createElement("canvas");
  small.width = 320;
  small.height = 152;
  const sctx = small.getContext("2d");
  if (!sctx) return null;
  sctx.putImageData(new ImageData(sceneRgba(scene, 152), 320, 152), 0, 0);
  const big = document.createElement("canvas");
  big.width = HD_TEMPLATE.w;
  big.height = HD_TEMPLATE.h;
  const bctx = big.getContext("2d");
  if (!bctx) return null;
  bctx.imageSmoothingEnabled = false;
  bctx.drawImage(small, 0, 0, big.width, big.height);
  return new Promise((res) => big.toBlob(res, "image/png"));
}

export function PlacePictures(props: { mem: GameMemory; files: SceneFiles; place: PackPlace; n: number | null }) {
  const { mem, files, place, n } = props;
  const profiles = useProfiles();
  const folder = placeFolder(place);
  const loc = n !== null ? location(mem, n) : null;
  const layout = loc ? LAYOUTS.find((l) => l.types.includes(loc.kind)) : undefined;
  const [rows, setRows] = useState<RoomRow[] | null>(null);
  const [note, setNote] = useState("");
  const pick = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<RoomRow | null>(null);
  const hdFiles = profiles.active?.files;
  const index = useMemo(() => indexPlayHd(hdFiles ?? []), [hdFiles]);

  // Each room drawn empty at daytime: its template, and what it borrows.
  useEffect(() => {
    if (!layout || n === null) {
      setRows(null);
      return;
    }
    let live = true;
    (async () => {
      const out: RoomRow[] = [];
      for (const r of layout.rooms) {
        const m = emptyRoomAt(mem, n, r.room);
        const scene = m ? await renderScene(m, files) : null;
        const t = scene ? hdTargetOf(scene) : null;
        out.push({ room: r.room, name: roomName(layout, r), scene, skyLit: !!t?.skyLit, base: t?.id ?? null });
      }
      if (live) setRows(out);
    })();
    return () => {
      live = false;
    };
  }, [layout, n, mem, files, place.like, place.kind, place.region]);

  // Thumbnails of the place's own pictures.
  const own = useMemo(() => {
    const m = new Map<number, { path: string; url: string }>();
    for (const r of rows ?? []) {
      const g = index.pictures.get(placeId(folder, r.room));
      if (g?.length) m.set(r.room, { path: g[0].file.path, url: URL.createObjectURL(g[0].file.blob) });
    }
    return m;
  }, [rows, index, folder]);
  useEffect(() => () => own.forEach((o) => URL.revokeObjectURL(o.url)), [own]);

  if (n === null || !loc) return <div className="small muted">Place it on the map first (it isn't in the game yet).</div>;
  if (!layout) return <div className="small muted">No rooms for kind {loc.kind}.</div>;

  const add = async (row: RoomRow, file: File) => {
    const ext = (/\.(png|jpe?g|webp)$/i.exec(file.name)?.[1] ?? "png").toUpperCase();
    const path = placePicturePath(folder, row.room, ext, row.skyLit ? 9 : null);
    // One picture per room: an older one in another format goes.
    const old = own.get(row.room);
    if (old && keyOf(old.path) !== keyOf(path)) profiles.revert(keyOf(old.path));
    const r = await profiles.addFiles([{ path, blob: file }], "play");
    setNote(r ? `${path} added to “${r.profile.name}”${r.created ? " (a new profile)" : ""}.` : "");
  };

  return (
    <div className="small" data-testid="place-pictures" style={{ marginTop: 4, padding: 6, border: "1px solid var(--line)", borderRadius: 4 }}>
      <div className="muted">
        Pictures of its own, in <code>HD/PLACE/{folder}/</code>: one per room of the {layout.salFile.replace(".SAL", "").toLowerCase()} layout it's like.
        Rooms without one show the HD picture of the room they borrow, else the original. Only the Play tab draws them.
      </div>
      <input
        ref={pick}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f && target) add(target, f);
        }}
      />
      {!rows && <div className="muted">drawing the rooms…</div>}
      {rows?.map((row) => {
        const mine = own.get(row.room);
        const borrowed = row.base && index.pictures.has(row.base);
        return (
          <div key={row.room} className="row" style={{ gap: 6, marginTop: 4, alignItems: "center", flexWrap: "wrap" }} data-testid={`place-room-${row.room}`}>
            <span style={{ width: 150 }}>
              room {row.room} · {row.name}
              {row.skyLit ? " ☀" : ""}
            </span>
            {mine ? (
              <img src={mine.url} alt="" style={{ width: 96, height: 46, objectFit: "fill", borderRadius: 2 }} title={mine.path} />
            ) : (
              <span className="muted" style={{ width: 96 }}>{borrowed ? "borrowed HD" : "original"}</span>
            )}
            <button
              className="btn small"
              disabled={!row.scene}
              title={`The room as the engine draws it, empty, at daytime (${HD_TEMPLATE.w}×${HD_TEMPLATE.h})`}
              onClick={async () => {
                const b = row.scene && (await templateBlob(row.scene));
                if (b) downloadBytes(`${folder}_ROOM${row.room}_${HD_TEMPLATE.w}x${HD_TEMPLATE.h}.png`, new Uint8Array(await b.arrayBuffer()));
              }}
            >
              ⤓ template
            </button>
            <button
              className="btn small"
              title="Copy a prompt for an image generator (attach the template with it)"
              onClick={() => {
                const text = placePrompt(place, row, layout.salFile);
                navigator.clipboard?.writeText(text).then(
                  () => setNote(`Prompt for room ${row.room} copied.`),
                  () => setNote(text),
                );
              }}
            >
              📋 prompt
            </button>
            <button
              className={"btn small" + (mine ? "" : " primary")}
              data-testid={`place-room-${row.room}-add`}
              onClick={() => {
                setTarget(row);
                pick.current?.click();
              }}
            >
              🖼 {mine ? "replace" : "add picture"}
            </button>
            {mine && (
              <button className="btn small" title={`Remove ${mine.path}`} onClick={() => profiles.revert(keyOf(mine.path))}>
                ✕
              </button>
            )}
          </div>
        );
      })}
      {note && <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{note}</div>}
    </div>
  );
}
