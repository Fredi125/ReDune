/**
 * The old station's HD pictures for the Game tab (hdStation.ts says which
 * ones). The original draws one of twelve caves for every room there, so what
 * a cave means depends on where you are: this keeps **the caves** (how the
 * game draws them, and where people stand in them), read once, and hangs the
 * pictures of the room you're in and the rooms next to it on them, whose caves
 * are all different. The views from outside are the same everywhere.
 *
 * The caves' plates stay the same objects from one step to the next, so the
 * tab goes on following the frame through a door (hdFrames.ts setRooms).
 */
import { STATION_ROOM_SECTIONS } from "../engine/stationLayout";
import type { AssetSource } from "./assetSource";
import { parseSpots } from "./hdChars";
import { hdMime, hdRoomPath } from "./hdOverlay";
import { type HdRoom, type HdSetOptions, loadHdRooms } from "./hdRooms";
import { roomsAround, type StationFile, type StationLook, type StationRoomPicture, stationRoomPictures, stationViewFiles } from "./hdStation";

/** Pictures kept decoded: the rooms round the last few you were in. */
const KEEP = 24;
const PREFIX = "station/";

export class StationSet {
  private caves: Promise<Map<number, HdRoom>>;
  private views: Promise<HdRoom[]>;
  /** decoded pictures by their file, the last used last */
  private images = new Map<Blob, Promise<ImageBitmap>>();
  private ids = new WeakMap<Blob, number>();
  private count = 0;
  /** the room you came from: it's still on the screen as you arrive */
  private before = 1;
  private here = 1;

  constructor(
    private files: readonly StationFile[],
    source: AssetSource,
    options: HdSetOptions,
  ) {
    const set = { ...options, prefix: PREFIX, ownRooms: true };
    // (one pixel: only the cave under it is wanted)
    this.caves = blank().then(async (blob) => {
      const sections = [...new Set(STATION_ROOM_SECTIONS)].filter((s) => s !== 1);
      const chars = files.filter((f) => /^HD\/CHAR\//i.test(f.path));
      const { rooms } = await loadHdRooms([...chars, ...sections.map((s) => ({ path: hdRoomPath("SIET", s), blob }))], source, set);
      return new Map(sections.flatMap((s) => rooms.filter((r) => r.path === hdRoomPath("SIET", s)).map((r) => [s, r] as const)));
    });
    this.views = stationViewFiles(files).then((v) => loadHdRooms(v, source, set)).then((r) => r.rooms);
    this.caves.catch(() => {});
    this.views.catch(() => {});
  }

  private image(p: StationRoomPicture): Promise<ImageBitmap> {
    let i = this.images.get(p.blob);
    if (i) this.images.delete(p.blob);
    else i = createImageBitmap(new Blob([p.blob], { type: hdMime(p.path) }));
    this.images.set(p.blob, i);
    for (const b of this.images.keys()) {
      if (this.images.size <= KEEP) break;
      this.images.delete(b);
    }
    return i;
  }
  /** the renderer's name for a picture: rooms that share one share its texture */
  private key(p: StationRoomPicture): string {
    let id = this.ids.get(p.blob);
    if (!id) this.ids.set(p.blob, (id = ++this.count));
    return `${PREFIX}${id}`;
  }

  private async hang(p: StationRoomPicture): Promise<HdRoom | null> {
    const cave = (await this.caves).get(p.section);
    if (!cave) return null;
    const [image, spots] = await Promise.all([this.image(p), p.spots ? p.spots.text().then(parseSpots) : {}]);
    return { ...cave, key: this.key(p), path: p.path, image, chars: cave.chars && { ...cave.chars, spots, path: p.spots ? p.path : "" } };
  }

  /** The rooms to know by now: where you are, next to it, where you came from, and the views. */
  async load(look: StationLook): Promise<HdRoom[]> {
    const room = look.room ?? 1;
    if (room !== this.here) [this.before, this.here] = [this.here, room];
    const near = roomsAround(room);
    const pictures = (await Promise.all([...near, ...(near.includes(this.before) ? [] : [this.before])].map((n) => stationRoomPictures(this.files, n, look)))).flat();
    // (one picture a cave: the room you came from gives way)
    const taken = new Set<number>();
    const mine = pictures.filter((p) => !taken.has(p.section) && taken.add(p.section));
    const [views, ...rooms] = await Promise.all([this.views, ...mine.map((p) => this.hang(p))]);
    return [...rooms.filter((r): r is HdRoom => !!r), ...views];
  }

  /** Make the pictures one room further ready, one after the other (a stand-in takes a moment to draw). `on`: go on. */
  async ahead(look: StationLook, on: () => boolean): Promise<void> {
    const near = roomsAround(look.room);
    for (const n of new Set(near.flatMap((r) => roomsAround(r)))) {
      if (near.includes(n)) continue;
      await new Promise((r) => setTimeout(r, 60));
      if (!on()) return;
      for (const p of await stationRoomPictures(this.files, n, { ...look, room: n })) await this.image(p);
    }
  }
}

let one: Promise<Blob> | null = null;
function blank(): Promise<Blob> {
  return (one ??= new Promise((ok, no) => {
    const c = document.createElement("canvas");
    c.width = c.height = 1;
    c.toBlob((b) => (b ? ok(b) : no(new Error("no canvas"))), "image/png");
  }));
}
