/**
 * Load a profile's HD room pictures for the Game tab: for each picture, the
 * empty room it replaces (its plate, see hdOverlay.ts) and the decoded image.
 * The room's SAL file and furniture sheet come from the files the game will
 * use (the profile's changes over the player's own files), so a recoloured
 * sheet is matched as the game shows it.
 */
import { loadSal } from "../codecs/sal";
import { decodeSprite, loadSpriteFile, type Sprite } from "../codecs/sprite";
import { roomView } from "../codecs/roomGraph";
import type { AssetSource } from "./assetSource";
import { buildPlate, hdMime, hdRoomId, parseHdRoomPath, type Plate } from "./hdOverlay";

export interface HdRoom {
  id: string;
  path: string;
  plate: Plate;
  image: ImageBitmap;
}

export interface HdRoomsLoaded {
  rooms: HdRoom[];
  /** Pictures that can't be used, with the reason. */
  problems: { path: string; reason: string }[];
}

export async function loadHdRooms(files: { path: string; blob: Blob }[], source: AssetSource): Promise<HdRoomsLoaded> {
  const rooms: HdRoom[] = [];
  const problems: HdRoomsLoaded["problems"] = [];
  for (const f of files) {
    const ref = parseHdRoomPath(f.path);
    if (!ref) continue;
    const id = hdRoomId(ref.sal, ref.sectionByte);
    try {
      const view = roomView(ref.sectionByte);
      if (!view.sheet) {
        problems.push({ path: f.path, reason: "outside views (sky colours change with the time of day) aren't supported yet" });
        continue;
      }
      const salFile = await source.find(`${ref.sal}.SAL`);
      const sheetFile = await source.find(view.sheet);
      if (!salFile || !sheetFile) {
        problems.push({ path: f.path, reason: `${!salFile ? `${ref.sal}.SAL` : view.sheet} isn't in your game files` });
        continue;
      }
      const section = loadSal(salFile.bytes).sections[view.salSection];
      if (!section) {
        problems.push({ path: f.path, reason: `${ref.sal}.SAL has no section ${view.salSection}` });
        continue;
      }
      const sf = loadSpriteFile(sheetFile.bytes);
      const sprites: (Sprite | null)[] = [];
      for (let i = 0; i < sf.count; i++) {
        try {
          const s = decodeSprite(sf.data, i);
          sprites.push(s.width && s.height ? s : null);
        } catch {
          sprites.push(null);
        }
      }
      const plate = buildPlate(id, section, sprites, sf.palette);
      if (plate.samples.length < 100) {
        // The balcony: its sheet has no colours of its own, the sky lights it.
        problems.push({ path: f.path, reason: "this room takes the sky's colours (they change with the time of day), which isn't supported yet" });
        continue;
      }
      const image = await createImageBitmap(new Blob([f.blob], { type: hdMime(f.path) }));
      rooms.push({ id, path: f.path, plate, image });
    } catch (e) {
      problems.push({ path: f.path, reason: `couldn't be read (${e instanceof Error ? e.message : e})` });
    }
  }
  return { rooms, problems };
}
