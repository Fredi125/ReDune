import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { encodeSal, loadSal, sectionCounts, type SalFile } from "../codecs/sal";
import { loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { skyPalette, skyPaletteId, skyTiles, type SkyFile } from "../codecs/sky";
import { loadGradientTables, type GradTable } from "../codecs/globdata";
import { recommendedDecoration, SAL_FURNITURE_SHEETS } from "../codecs/constants";
import {
  layoutLabel,
  layoutsFor,
  outsideBackdrops,
  roomForSection,
  roomLooks,
  roomName,
  roomView,
  SHEET_BY_NIBBLE,
  VIEW_LABELS,
  usesSkyPalette,
  skyFileOf,
  drawnOverSky,
  type Dir,
  type Layout,
} from "../codecs/roomGraph";
import { createAssetSource } from "../game/assetSource";
import { OWNER_BACKDROP, OWNER_NONE, renderRoomIndexed } from "../game/roomRender";
import { applyPaletteEdits, recolorSpriteData, rgbHex, spriteColorIndices } from "../codecs/palette";
import { hsqCompress } from "../codecs/compression";
import { downloadBytes, fetchGame, hex, LoadBar, NumberField, Panel, Tag } from "./shared";
import { useIncoming, useOpenIn } from "./routing";
import { PaletteEditor, type ColorGroup } from "./PaletteEditor";
import { buildSpriteCanvases, RoomCanvas } from "./RoomCanvas";
import { RoomMiniMap } from "./RoomMiniMap";
import { useTint } from "./tint";
import { UseInGame } from "./UseInGame";
import { HdPictureControls, hdTarget, useHdPictures, useHdShown } from "./HdPicture";
import { SpotsControls, SpotsLayer, useSpotsEditor } from "./CharSpots";
import { useProfiles } from "./ProfileContext";
import { hdDone, hdIdsOf, PlacePicker } from "./RoomPlaces";
import { EventPictures } from "./EventPictures";
import { VehiclePictures } from "./VehiclePictures";
import { StationPictures } from "./StationPictures";
import { STATION_SLOTS, stationPicture } from "../game/hdStation";
import { VEHICLES, vehicleFiles } from "../game/hdVehicles";
import { DESERT_VIEWS, DesertViews, desertViewsDone } from "./DesertViews";
import { eventFiles, eventSlots } from "../game/hdEvents";
import { hdRoomId, hdViewId } from "../game/hdOverlay";
import { lightTime } from "../game/hdSky";

/** A decoded sprite sheet, kept by file name. */
interface Sheet {
  sprites: (Sprite | null)[];
  palette: Map<number, RGB>;
  count: number;
  source: string;
  /** The file as found (sent on unchanged) and decoded (to recolour). */
  bytes: Uint8Array;
  file: SpriteFile;
}

const NO_EDITS: Map<number, RGB> = new Map();
const MAGENTA: RGB = [255, 0, 255];

/** `value`, but only after it stopped changing for `ms` (for slow redraws). */
function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
type SheetState = Sheet | "loading" | "missing";

const SHEET_CHOICES = [...new Set([...SHEET_BY_NIBBLE.filter((s): s is string => !!s), ...SAL_FURNITURE_SHEETS])];
const DIR_ARROW: Record<Dir, string> = { up: "↑", right: "→", down: "↓", left: "←" };
const baseName = (n: string) => (n.replace(/\\/g, "/").split("/").pop() || n).toUpperCase();

/** A room render as an image URL, cut to the 320×152 room area. */
/**
 * The room's palette as the game loads it: the sky's (for outside views), then
 * the room's sheet. Colours neither sets are what stays in the VGA DAC while
 * you play: colour 0 black and the character sheet PERS.HSQ (1–15, 224–239),
 * which the game loads to draw people (the balcony's picture uses some).
 */
function mergePalettes(sky: Map<number, RGB> | null, sheet: Map<number, RGB> | null | undefined, base: Map<number, RGB> | null = basePalette): Map<number, RGB> | null {
  if (!sky && !base) return sheet ?? null;
  const m = new Map(base ?? []);
  sky?.forEach((v, k) => m.set(k, v));
  sheet?.forEach((v, k) => m.set(k, v));
  return m;
}
let basePalette: Map<number, RGB> | null = null;

function thumbUrl(section: Parameters<typeof renderRoomIndexed>[0], sprites: (Sprite | null)[] | null, palette: Map<number, RGB> | null, backdrop: Sprite | null): string {
  const r = renderRoomIndexed(section, sprites, undefined, backdrop);
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 152;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(320, 152);
  for (let i = 0; i < 320 * 152; i++) {
    const v = r.index[i];
    const rgb = r.drawn[i] ? palette?.get(v) ?? [v, v, v] : [16, 16, 24];
    img.data[i * 4] = rgb[0];
    img.data[i * 4 + 1] = rgb[1];
    img.data[i * 4 + 2] = rgb[2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function RoomStudio(props: { active?: boolean } = {}) {
  const active = props.active ?? true;
  const tint = useTint();
  const [sal, setSal] = useState<SalFile | null>(null);
  const [salName, setSalName] = useState("");
  const [sel, setSel] = useState(0);
  const [, setRev] = useState(0);
  const rev = useRef(0);
  const bump = () => {
    rev.current++;
    setRev(rev.current);
  };

  const [sheetOverride, setSheetOverride] = useState("");
  const [sheets, setSheets] = useState<Map<string, SheetState>>(() => new Map());
  const requested = useRef(new Set<string>());
  const [srcGen, setSrcGen] = useState(0);
  const source = useMemo(() => createAssetSource(fetchGame), [srcGen]); // eslint-disable-line react-hooks/exhaustive-deps
  const [layoutIdx, setLayoutIdx] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  const [outsideIdx, setOutsideIdx] = useState(0);
  // The sky files: SKYDN.HSQ (views, balcony) and SKY.HSQ (the garden's colours and its sky).
  const [skies, setSkies] = useState<Partial<Record<SkyFile, SpriteFile | "missing">>>({});
  const [baseReady, setBaseReady] = useState(!!basePalette);
  const [hour, setHour] = useState(4);
  const [day, setDay] = useState(0);
  const [gradTables, setGradTables] = useState<GradTable[] | null>(null);
  const [gradName, setGradName] = useState("");

  const [scale, setScale] = useState(2);
  const [show, setShow] = useState({ sprites: true, polys: true, rects: true });
  // Undrawn pixels: the game clears rooms to colour 0 (black) first.
  const [bg, setBg] = useState("#000000");
  // Colour edits per sheet (file name → palette index → colour).
  const [colorEdits, setColorEdits] = useState<Map<string, Map<number, RGB>>>(() => new Map());
  const [colorSel, setColorSel] = useState<Set<number>>(() => new Set());
  const [pick, setPick] = useState<{ x: number; y: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [flashOn, setFlashOn] = useState(false);
  const openIn = useOpenIn();

  const loadSalFile = (n: string, bytes: Uint8Array) => {
    try {
      const s = loadSal(bytes);
      setSal(s);
      setSalName(n);
      setSel(0);
      setLayoutIdx(0);
      const first = layoutsFor(baseName(n))[0];
      setRoom(first ? roomForSection(first, 0)?.room.room ?? null : null);
      setOutsideIdx(0);
      bump();
    } catch (e) {
      alert("Not a SAL room file: " + e);
    }
  };

  const toSheet = (bytes: Uint8Array, from: string): Sheet => {
    const sf = loadSpriteFile(bytes);
    return { sprites: buildSpriteCanvases(sf), palette: sf.palette, count: sf.count, source: from, bytes, file: sf };
  };

  /** Ask for a sheet by name: from the files you gave the Game tab, or the repo. */
  const need = (name: string | null | undefined) => {
    if (!name) return;
    const k = baseName(name);
    if (requested.current.has(k)) return;
    requested.current.add(k);
    setSheets((m) => new Map(m).set(k, "loading"));
    source.find(k).then((found) => {
      let st: SheetState = "missing";
      if (found) {
        try {
          st = toSheet(found.bytes, found.source);
        } catch {
          st = "missing";
        }
      }
      setSheets((m) => new Map(m).set(k, st));
    });
  };

  const loadGrad = (n: string, bytes: Uint8Array) => {
    try {
      setGradTables(loadGradientTables(bytes));
      setGradName(n);
      bump();
    } catch (e) {
      alert("Not GLOBDATA.HSQ: " + e);
    }
  };

  useIncoming("rooms", loadSalFile);

  const section = sal && sel < sal.sections.length ? sal.sections[sel] : null;
  const layouts = useMemo(() => (salName ? layoutsFor(baseName(salName)) : []), [salName]);
  const layout: Layout | null = layouts[layoutIdx] ?? null;
  const roomRec = layout && room ? layout.rooms[room - 1] ?? null : null;
  // Which of the room's looks the selected section is (its own, or a story variant).
  const look = roomRec ? roomLooks(roomRec).find((b) => roomView(b).salSection === sel) ?? null : null;
  const inRoom = roomRec !== null && look !== null;
  const autoSheet = inRoom ? roomView(look!).sheet : salName ? recommendedDecoration(salName) ?? null : null;
  const sheetName = sheetOverride || autoSheet;
  const sheetState = sheetName ? sheets.get(baseName(sheetName)) : undefined;
  const sheet = sheetState && typeof sheetState === "object" ? sheetState : null;
  const backdrops = inRoom && layout ? outsideBackdrops(layout, roomRec!) : [];
  const backdropName = backdrops.length ? backdrops[Math.min(outsideIdx, backdrops.length - 1)] : null;
  const backdropState = backdropName ? sheets.get(backdropName) : undefined;
  const backdropSheet = backdropState && typeof backdropState === "object" ? backdropState : null;
  const backdrop = useMemo(() => {
    if (!backdropName || !backdropSheet) return null;
    const st = sheets.get(backdropName);
    return st && typeof st === "object" && st.sprites[0]?.depth === 8 ? st.sprites[0] : null;
  }, [backdropName, backdropSheet, sheets]);
  const tip = sheetName ?? undefined;
  const skyFile = inRoom && layout ? skyFileOf(layout, roomRec!) : null;
  const skyLit = skyFile !== null;
  const sky = skyFile ? skies[skyFile] ?? null : null;
  // The balcony and the garden are drawn over the sky (draw_sky @0x38B4: SKY.HSQ's tiles).
  const overSky = inRoom && layout ? drawnOverSky(layout, roomRec!) : false;
  const tilesFile = skies["SKY.HSQ"];
  const tiles = useMemo(() => (tilesFile && tilesFile !== "missing" ? skyTiles(tilesFile) : null), [tilesFile]);
  const behind = backdrop ?? (overSky ? tiles : null);
  // What an HD picture would replace here: the room's look, or the view from outside it shows.
  const hdT = useMemo(
    () => (inRoom && salName ? hdTarget(baseName(salName).replace(/\.SAL$/, ""), look!, skyLit && backdrops.length ? backdropName : null, skyLit) : null),
    [inRoom, salName, look, skyLit, backdrops.length, backdropName],
  );
  const hdPics = useHdPictures(hdT);
  const [hdPreview, setHdPreview] = useState({ on: false, opacity: 1 });
  const skyPal = useMemo(() => (sky && sky !== "missing" ? skyPalette(sky, skyPaletteId(hour, day), skyFile!) : null), [sky, skyFile, hour, day]);
  const sheetKey = sheetName ? baseName(sheetName) : "";
  const curEdits = colorEdits.get(sheetKey) ?? NO_EDITS;
  const sheetPal = useMemo(() => (sheet ? applyPaletteEdits(sheet.palette, curEdits) : null), [sheet, curEdits]);
  const roomPalette = useMemo(() => mergePalettes(skyLit ? skyPal : null, sheetPal), [skyLit, skyPal, sheetPal, baseReady]); // eslint-disable-line react-hooks/exhaustive-deps
  // A sky-lit room's palette in any light (for HD pictures painted for another one).
  const paletteAt = useCallback(
    (l: number) => (sky && sky !== "missing" ? mergePalettes(skyPalette(sky, l, skyFile!), sheetPal) : null),
    [sky, skyFile, sheetPal, baseReady], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const light = skyLit && sky && sky !== "missing" ? skyPaletteId(hour, day) : null;
  // "Show where": blink the selected colours in magenta.
  const shownPalette = useMemo(() => {
    if (!flashOn || !roomPalette) return roomPalette;
    const m = new Map(roomPalette);
    colorSel.forEach((i) => m.has(i) && m.set(i, MAGENTA));
    return m;
  }, [flashOn, roomPalette, colorSel]);
  const flash = () => {
    let n = 0;
    const t = setInterval(() => {
      n++;
      setFlashOn(n % 2 === 1);
      if (n >= 6) clearInterval(t);
    }, 220);
  };
  const thumbEdits = useDebounced(colorEdits, 300);

  // The tab stays open in the background: when you come back, the files may
  // have changed (another profile, a sheet saved from the Sprites tab), so
  // sheets are looked up again (except ones loaded here). Unsaved colour
  // changes are kept and laid over the new copy.
  // Re-read the sheets (from the active profile) when the tab is opened again
  // or another profile is picked in the profile bar.
  const refreshSources = () => {
    const keep = new Map<string, SheetState>();
    sheets.forEach((st, k) => {
      if (typeof st === "object" && st.source === "loaded here") keep.set(k, st);
    });
    requested.current = new Set(keep.keys());
    setSheets(keep);
    setSkies({});
    setSrcGen((g) => g + 1);
  };
  const wasActive = useRef(active);
  useEffect(() => {
    if (active && !wasActive.current) refreshSources();
    wasActive.current = active;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
  const pf = useProfiles();
  const lastProfile = useRef(pf.activeId);
  useEffect(() => {
    if (lastProfile.current !== pf.activeId) refreshSources();
    lastProfile.current = pf.activeId;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pf.activeId]);

  // One click per place: the room file comes from the files the game will use.
  const [placeBusy, setPlaceBusy] = useState("");
  /** A section open in place of a place's rooms (desert views, meetings, vehicles). */
  const [extra, setExtra] = useState<"desert" | "meetings" | "vehicles" | "station" | null>(null);
  const toggleExtra = (k: NonNullable<typeof extra>) => () => setExtra((v) => (v === k ? null : k));
  const meetingPics = useMemo(() => eventFiles(pf.active?.files ?? []).size, [pf.active?.files]);
  const vehiclePics = useMemo(() => vehicleFiles(pf.active?.files ?? []).size, [pf.active?.files]);
  const stationPics = useMemo(() => STATION_SLOTS.filter((s) => stationPicture(pf.active?.files ?? [], s.slot)).length, [pf.active?.files]);
  const [placeMsg, setPlaceMsg] = useState("");
  const openPlace = async (name: string) => {
    setPlaceBusy(name);
    setPlaceMsg(`Opening ${name}…`);
    const f = await source.find(name).catch(() => null);
    setPlaceBusy("");
    if (!f) {
      setPlaceMsg(`${name} isn't in your game files yet: add them once in the 🕹 Game tab (they're remembered), or load the file below.`);
      return;
    }
    loadSalFile(name, f.bytes);
    setPlaceMsg(`${name} from ${f.source}.`);
  };
  const salStem = salName ? baseName(salName).replace(/\.SAL$/, "") : "";
  const hdIds = useMemo(() => hdIdsOf(pf.active?.files), [pf.active]);
  const hdRoomsHere = useMemo(
    () =>
      new Set(
        (layout?.rooms ?? [])
          .filter((r) => roomLooks(r).some((b) => hdIds.has(hdRoomId(salStem, b))) || outsideBackdrops(layout!, r).some((b) => hdIds.has(hdViewId(b))))
          .map((r) => r.room),
      ),
    [layout, hdIds, salStem],
  );
  // The same cave or bunker is reused by several layouts: one picture covers them all.
  const sharedBy = useMemo(
    () => (look === null ? 0 : layouts.filter((l) => l.rooms.some((r) => roomLooks(r).includes(look))).length),
    [layouts, look],
  );

  // What stays in the DAC between rooms (see mergePalettes).
  useEffect(() => {
    if (!layout || basePalette) return;
    source.find("PERS.HSQ").then((f) => {
      const m = new Map<number, RGB>([[0, [0, 0, 0]]]);
      try {
        if (f) loadSpriteFile(f.bytes).palette.forEach((v, k) => m.set(k, v));
      } catch {
        // no PERS: colour 0 only
      }
      basePalette = m;
      setBaseReady(true);
    });
  }, [layout, source]);

  // The sky files this layout's rooms need: SKYDN.HSQ for its views (and the
  // balcony), SKY.HSQ for a garden.
  useEffect(() => {
    if (!layout) return;
    const want = new Set<SkyFile>();
    for (const r of layout.rooms) {
      const f = skyFileOf(layout, r);
      if (f) want.add(f);
      if (drawnOverSky(layout, r)) want.add("SKY.HSQ");
    }
    for (const name of want) {
      if (skies[name]) continue;
      source.find(name).then((f) => {
        let v: SpriteFile | "missing" = "missing";
        try {
          if (f) v = loadSpriteFile(f.bytes);
        } catch {
          /* keep "missing" */
        }
        setSkies((m) => (m[name] ? m : { ...m, [name]: v }));
      });
    }
  }, [layout, skies, source]);

  // Fetch what the current room needs, and every room's sheet for the map.
  useEffect(() => {
    need(sheetName);
    need(backdropName);
    if (layout)
      for (const r of layout.rooms) {
        need(r.sheet);
        need(outsideBackdrops(layout, r)[0]);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetName, backdropName, layout, source]);

  const sheetOf = (name: string | null | undefined): Sheet | null => {
    const st = name ? sheets.get(baseName(name)) : undefined;
    return st && typeof st === "object" ? st : null;
  };

  // Small pictures of every room for the mini map (redrawn when you edit).
  const thumbs = useMemo(() => {
    const out = new Map<number, string>();
    if (!sal || !layout) return out;
    for (const r of layout.rooms) {
      const b = r.room === room && look !== null ? look : r.sectionByte;
      const v = roomView(b);
      const sec = sal.sections[v.salSection];
      if (!sec) continue;
      const sh = r.room === room && sheetOverride ? sheetOf(sheetOverride) : sheetOf(v.sheet);
      const bdName = outsideBackdrops(layout, r)[r.room === room ? Math.min(outsideIdx, 9) : 0];
      const bd = sheetOf(bdName)?.sprites[0] ?? null;
      if (v.sheet && !sh) continue; // not loaded yet
      const shKey = baseName((r.room === room && sheetOverride) || v.sheet || "");
      const sf = skyFileOf(layout, r);
      const sfile = sf ? skies[sf] : undefined;
      const spal = sf && sfile && sfile !== "missing" ? skyPalette(sfile, skyPaletteId(hour, day), sf) : null;
      const pal = mergePalettes(spal, sh ? applyPaletteEdits(sh.palette, thumbEdits.get(shKey)) : null);
      const under = bd && bd.depth === 8 ? bd : drawnOverSky(layout, r) ? tiles : null;
      out.set(r.room, thumbUrl(sec, sh?.sprites ?? null, pal, under));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sal, layout, sheets, room, look, sheetOverride, outsideIdx, skies, tiles, hour, day, thumbEdits, rev.current, baseReady]);

  const goRoom = (n: number, sectionByte?: number) => {
    if (!layout) return;
    const r = layout.rooms[n - 1];
    if (!r) return;
    setRoom(n);
    setSel(roomView(sectionByte ?? r.sectionByte).salSection);
    setSheetOverride("");
    setOutsideIdx(0);
  };
  const exitTo = (d: Dir) => {
    const e = roomRec?.exits[d];
    return e && e.kind === "room" ? e : null;
  };

  // Which piece drew each pixel, for click-to-pick and the colours' "used by".
  const owners = useMemo(
    () => (section ? renderRoomIndexed(section, sheet?.sprites ?? null, show, behind) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [section, sheet, show, behind, rev.current],
  );
  const hdShown = useHdShown(hdPics, hdT, light, owners, paletteAt, hdPreview.on);
  // Where the characters stand in an indoor room's HD picture.
  const [spotsOn, setSpotsOn] = useState(false);
  const spotsEd = useSpotsEditor({
    sal: salName ? baseName(salName).replace(/\.SAL$/, "") : "",
    sectionByte: inRoom ? look : null,
    section,
    sprites: sheet?.sprites ?? null,
    palette: roomPalette,
    source,
    enabled: inRoom && !!hdT && !hdT.id.startsWith("view/") && hdPics.length > 0,
  });
  const pieceLabel = (ci: number): string => {
    if (ci === OWNER_BACKDROP) return backdropName ? `outside picture (${backdropName})` : "the sky (SKY.HSQ)";
    if (ci === OWNER_NONE || !section) return "nothing";
    const c = section.commands[ci];
    if (!c) return "nothing";
    if (c.type === "sprite") return `sprite #${c.spriteIndex}`;
    if (c.type === "polygon") return "wall/floor shape";
    if (c.type === "rect_fill") return "line";
    return c.type;
  };
  /** Colours each piece of this room shows, and the pieces each colour is in. */
  const roomUse = useMemo(() => {
    const byPiece = new Map<number, Set<number>>();
    const byColor = new Map<number, Set<string>>();
    if (!owners || !section) return { byPiece, byColor };
    const labels = new Map<number, string>();
    for (let i = 0; i < owners.owner.length; i++) {
      const o = owners.owner[i];
      if (o === OWNER_NONE) continue;
      const c = owners.index[i];
      (byPiece.get(o) ?? byPiece.set(o, new Set()).get(o)!).add(c);
      let l = labels.get(o);
      if (l === undefined) labels.set(o, (l = pieceLabel(o)));
      (byColor.get(c) ?? byColor.set(c, new Set()).get(c)!).add(l);
    }
    // Furniture: all of a sprite's colours, also those hidden behind others.
    section.commands.forEach((c, ci) => {
      if (c.type !== "sprite" || c.spriteIndex <= 0 || !show.sprites) return;
      const sp = sheet?.sprites[c.spriteIndex];
      if (!sp) return;
      const set = byPiece.get(ci) ?? byPiece.set(ci, new Set()).get(ci)!;
      spriteColorIndices(sp, c.paletteOffset).forEach((k) => set.add(k));
    });
    return { byPiece, byColor };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owners, section, sheet, show]);
  const pickAt = (p: { x: number; y: number } | null) => {
    if (!p || !owners) return null;
    const i = p.y * 320 + p.x;
    return { ...p, index: owners.index[i], owner: owners.owner[i], drawn: owners.drawn[i] === 1 };
  };
  const picked = pickAt(pick);
  const hovered = pickAt(hover);
  const onPick = (x: number, y: number, ev: React.MouseEvent) => {
    setPick({ x, y });
    const p = pickAt({ x, y });
    if (!p || !p.drawn || !sheet?.palette.has(p.index)) return;
    const add = ev.shiftKey || ev.ctrlKey || ev.metaKey;
    setColorSel((prev) => {
      const s2 = new Set(add ? prev : []);
      if (add && s2.has(p.index)) s2.delete(p.index);
      else s2.add(p.index);
      return s2;
    });
  };
  const colorGroups = useMemo((): ColorGroup[] => {
    const g: ColorGroup[] = [];
    if (!section) return g;
    if (picked && picked.owner !== OWNER_NONE) {
      const set = roomUse.byPiece.get(picked.owner);
      if (set?.size) g.push({ label: `this ${pieceLabel(picked.owner)}`, indices: [...set], title: "The colours of the piece you clicked" });
    }
    const walls = new Set<number>();
    const furniture = new Set<number>();
    roomUse.byPiece.forEach((set, ci) => {
      const c = section.commands[ci];
      if (!c) return;
      const into = c.type === "sprite" ? furniture : walls;
      set.forEach((k) => into.add(k));
    });
    if (walls.size) g.push({ label: "walls & floors", indices: [...walls], title: "The colours of this room's polygons and lines" });
    if (furniture.size) g.push({ label: "furniture", indices: [...furniture], title: "The colours of this room's sprites" });
    return g;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked?.owner, roomUse, section]);
  const colorUsage = (i: number): string | undefined => {
    const u = roomUse.byColor.get(i);
    return u ? `in this room: ${[...u].join(", ")}` : "not shown in this room";
  };
  const setCurEdits = (m: Map<number, RGB>) => setColorEdits((all) => new Map(all).set(sheetKey, m));
  /** The sheet with its colours changed (or as found, if unchanged). */
  const buildSheet = (): Uint8Array | null => {
    if (!sheet) return null;
    if (curEdits.size === 0) return sheet.bytes;
    return hsqCompress(recolorSpriteData(sheet.file.data, sheet.file.palEnd, curEdits));
  };
  const sharingRooms = layout && sheetName ? layout.rooms.filter((r) => roomLooks(r).some((b) => roomView(b).sheet === sheetName)) : [];
  // Selecting a placement in the list scrolls it into view.
  const cmdRefs = useRef(new Map<number, HTMLDivElement>());
  const pickedCmd = picked && picked.owner >= 0 ? picked.owner : null;
  useEffect(() => {
    if (pickedCmd !== null) cmdRefs.current.get(pickedCmd)?.scrollIntoView({ block: "nearest" });
  }, [pickedCmd, sel]);
  useEffect(() => setPick(null), [sel, sheetName]);

  // Arrow keys walk between rooms, as in the game (not while typing).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      if (!active) return; // the tab is hidden
      const t = ev.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      if (t?.closest?.("[data-spots-layer]")) return; // moving a character spot
      const d = ({ ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" } as Record<string, Dir>)[ev.key];
      if (!d || !roomRec) return;
      const e = roomRec.exits[d];
      if (e.kind !== "room") return;
      ev.preventDefault();
      goRoom(e.room);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const loadDeco = (n: string, bytes: Uint8Array) => {
    try {
      const k = baseName(n);
      const sh = toSheet(bytes, "loaded here");
      requested.current.add(k);
      setSheets((m) => new Map(m).set(k, sh));
      if (k !== (autoSheet ? baseName(autoSheet) : "")) setSheetOverride(k);
      bump();
    } catch (e) {
      alert("Not a sprite sheet: " + e);
    }
  };

  const editCmd = (ci: number, patch: Record<string, number>) => {
    if (!section) return;
    Object.assign(section.commands[ci], patch);
    bump();
  };
  const delCmd = (ci: number) => {
    if (!section) return;
    section.commands.splice(ci, 1);
    bump();
  };
  const addSprite = () => {
    if (!section) return;
    const ti = section.commands.findIndex((c) => c.type === "terminator");
    const ins = { type: "sprite" as const, spriteIndex: 0, x: 160, y: 100, paletteOffset: 0, flags: 0 };
    if (ti >= 0) section.commands.splice(ti, 0, ins);
    else section.commands.push(ins);
    bump();
  };

  return (
    <div className="col">
      <PlacePicker
        current={salName}
        hdIds={hdIds}
        busy={placeBusy}
        msg={placeMsg}
        onOpen={(n) => {
          setExtra(null);
          void openPlace(n);
        }}
        desert={{ done: desertViewsDone(hdIds), of: DESERT_VIEWS.length, open: extra === "desert", onToggle: toggleExtra("desert") }}
        meetings={{ done: meetingPics, of: eventSlots(), open: extra === "meetings", onToggle: toggleExtra("meetings") }}
        vehicles={{ done: vehiclePics, of: VEHICLES.length, open: extra === "vehicles", onToggle: toggleExtra("vehicles") }}
        station={{ done: stationPics, of: STATION_SLOTS.length, open: extra === "station", onToggle: toggleExtra("station") }}
      />
      {extra === "desert" ? (
        <DesertViews source={source} />
      ) : extra === "meetings" ? (
        <EventPictures source={source} />
      ) : extra === "vehicles" ? (
        <VehiclePictures source={source} />
      ) : extra === "station" ? (
        <StationPictures source={source} />
      ) : (
        <LoadBar accept=".SAL,.sal" hint="…or load any .SAL room file (a modded copy, say)." onLoad={loadSalFile} />
      )}

      {sal && !extra && (
        <>
          <div className="row">
            <div className="grow small muted">
              Furniture sheet:{" "}
              {sheetName ? <b>{sheetName}</b> : <b>none</b>}{" "}
              {!sheetName ? (
                <>(this room draws from its backdrop only)</>
              ) : sheetState === "loading" ? (
                <>loading…</>
              ) : sheetState === "missing" ? (
                <span style={{ color: "var(--amber)" }}>not found in your game files: load it below</span>
              ) : sheet ? (
                <>
                  ({sheet.count} sprites, from {sheet.source})
                </>
              ) : null}
              <label style={{ marginLeft: 10 }}>
                use:{" "}
                <select
                  value={sheetOverride}
                  onChange={(e) => setSheetOverride(e.target.value)}
                  title="The game picks each room's sheet itself (from the room's section number). Pick another to try it."
                >
                  <option value="">{inRoom ? `this room's own${autoSheet ? ` (${autoSheet})` : ""}` : `auto${autoSheet ? ` (${autoSheet})` : ""}`}</option>
                  {SHEET_CHOICES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <LoadBar
            accept=".HSQ,.hsq"
            sampleName={sheetState === "missing" ? tip : undefined}
            hint={
              sheetState === "missing"
                ? `Load ${tip} (or add your game files in the 🕹 Game tab, and every room's sheet is found by itself).`
                : "Rooms find their own sheets in the files you gave the 🕹 Game tab. Load any other sprite sheet here to try it."
            }
            onLoad={loadDeco}
          />
          <LoadBar
            accept=".HSQ,.hsq"
            sampleName="GLOBDATA.HSQ"
            hint={gradTables ? `${gradName} loaded ✓ — polygons shaded with real gradient ramps.` : "Optional: load GLOBDATA.HSQ for authentic polygon gradient shading."}
            onLoad={loadGrad}
          />

          <div className="row" style={{ alignItems: "flex-start" }}>
            {/* location map + sections */}
            <div className="col" style={{ width: 280, flexShrink: 0, gap: 8 }}>
              {layout && (
                <Panel title="Location map" accent="var(--amber)">
                  {layouts.length > 1 && (
                    <select
                      value={layoutIdx}
                      onChange={(e) => {
                        const i = +e.target.value;
                        setLayoutIdx(i);
                        setRoom(1);
                        setSel(layouts[i].rooms[0].salSection);
                        setSheetOverride("");
                        setOutsideIdx(0);
                      }}
                      style={{ width: "100%", marginBottom: 8 }}
                      title="Which location's rooms to show. The number is the location's appearance byte in the save (sietch record +0x09)."
                    >
                      {layouts.map((l, i) => {
                        const looks = [...new Set(l.rooms.filter((r) => !usesSkyPalette(l, r)).flatMap((r) => roomLooks(r)))];
                        const done = looks.length ? hdDone(salName, hdIds, looks) : 0;
                        return (
                          <option key={l.ptr} value={i}>
                            {layoutLabel(l, i)}
                            {done ? ` · HD ${done}/${looks.length}` : ""}
                          </option>
                        );
                      })}
                    </select>
                  )}
                  <RoomMiniMap layout={layout} current={inRoom ? room : null} thumbs={thumbs} hd={hdRoomsHere} onPick={(n) => goRoom(n)} />
                  <div className="small" style={{ marginTop: 6 }}>
                    {inRoom && roomRec ? (
                      <>
                        <b>
                          {roomRec.room}. {roomName(layout, roomRec)}
                        </b>{" "}
                        <span className="muted">
                          · section #{sel}
                          {autoSheet ? ` · ${autoSheet}` : ""}
                        </span>
                        {sharedBy > 1 && !skyLit && (
                          <div className="muted" style={{ marginTop: 2 }}>
                            This room is in {sharedBy} of the {layouts.length} layouts: one HD picture covers them all.
                          </div>
                        )}
                      </>
                    ) : (
                      <span className="muted">Section #{sel} isn't one of this location's rooms.</span>
                    )}
                  </div>
                  {inRoom && roomRec && roomRec.variants.length > 0 && (
                    <div className="row small" style={{ gap: 4, marginTop: 6, flexWrap: "wrap" }}>
                      <span className="muted">look:</span>
                      {roomLooks(roomRec).map((b, i) => (
                        <button
                          key={b}
                          className={"btn small" + (b === look ? " primary" : "")}
                          onClick={() => goRoom(roomRec.room, b)}
                          title={`Section #${roomView(b).salSection}${i ? " (the story changes the room to this later)" : " (the room's first look)"}`}
                        >
                          {i === 0 ? "first" : `later ${i}`}
                        </button>
                      ))}
                    </div>
                  )}
                  {skyLit && sky && sky !== "missing" && (
                    <div className="row small" style={{ gap: 4, marginTop: 6 }}>
                      <span className="muted" title={`This room takes its colours from ${skyFile}, picked by the time of day (the save's DateTime word).`}>
                        light:
                      </span>
                      <select value={hour} onChange={(e) => setHour(+e.target.value)} title="Game hour (0–15)">
                        {Array.from({ length: 16 }, (_, h) => (
                          <option key={h} value={h}>
                            hour {h}
                          </option>
                        ))}
                      </select>
                      <select value={day} onChange={(e) => setDay(+e.target.value)} title="The sky palette also changes over an 8-day cycle.">
                        {Array.from({ length: 8 }, (_, d) => (
                          <option key={d} value={d}>
                            day {d + 1}
                          </option>
                        ))}
                      </select>
                      <span className="muted">palette {skyPaletteId(hour, day)}</span>
                    </div>
                  )}
                  {backdrops.length > 1 && (
                    <div className="row small" style={{ gap: 4, marginTop: 6 }}>
                      <span className="muted">seen from:</span>
                      <select value={Math.min(outsideIdx, backdrops.length - 1)} onChange={(e) => setOutsideIdx(+e.target.value)} title={layout?.salFile === "VILG.SAL" ? "Each village has its own close view (VIL1–6, by its region); DV1–4 show a village from further away." : "The outside view depends on how far away you are."}>
                        {backdrops.map((b, i) => (
                          <option key={b} value={i}>
                            {b}
                            {VIEW_LABELS[b] ? ` · ${VIEW_LABELS[b]}` : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {inRoom && roomRec && hdT && !(skyLit && sky === "missing") && (
                    <HdPictureControls
                      target={hdT}
                      roomLabel={roomName(layout, roomRec).toLowerCase()}
                      render={owners}
                      palette={roomPalette}
                      light={light}
                      pics={hdPics}
                      shown={hdShown}
                      preview={hdPreview}
                      onPreview={setHdPreview}
                      paletteAt={paletteAt}
                      onLight={(l) => {
                        const t = lightTime(l);
                        setHour(t.hour);
                        setDay(t.day);
                      }}
                    />
                  )}
                  {inRoom && hdT && !hdT.id.startsWith("view/") && (
                    <SpotsControls
                      ed={spotsEd}
                      havePicture={hdPics.length > 0}
                      on={spotsOn}
                      onToggle={(v) => {
                        setSpotsOn(v);
                        if (v) setHdPreview((p) => ({ ...p, on: true }));
                      }}
                    />
                  )}
                  <div className="small muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
                    Click a room, or use the arrow keys. <span style={{ color: "var(--amber)" }}>Dashed</span>: a door the story opens later.{" "}
                    <span style={{ color: "var(--blue)" }}>Dots</span>: ways out into the desert.
                    {skyLit && sky === "missing" && (
                      <>
                        {" "}
                        This room takes its colours from {skyFile}, which isn't in your game files, so it shows in grey.
                      </>
                    )}
                  </div>
                </Panel>
              )}
              <Panel title={`${salName} — ${sal.sectionCount} sections`}>
                <div className="scroll" style={{ maxHeight: layout ? 240 : 460 }}>
                  {sal.sections.map((s) => {
                    const c = sectionCounts(s);
                    const used = layout ? roomForSection(layout, s.index) : null;
                    return (
                      <div
                        key={s.index}
                        className={"clickable" + (s.index === sel ? " sel" : "")}
                        style={{ padding: "5px 8px", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                        onClick={() => {
                          setSel(s.index);
                          setSheetOverride("");
                          if (used) setRoom(used.room.room);
                        }}
                      >
                        <b>#{s.index}</b>{" "}
                        {used && (
                          <span>
                            {roomName(layout!, used.room)}
                            {used.sectionByte !== used.room.sectionByte ? " (later)" : ""}{" "}
                          </span>
                        )}
                        <span className="muted">
                          · {c.sprites}spr {c.polys}ply {c.rects}rct
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            </div>

            {/* canvas */}
            <div className="grow">
              <Panel
                title={
                  section
                    ? inRoom && layout && roomRec
                      ? `${roomName(layout, roomRec)} — section #${section.index}`
                      : `Section #${section.index} (slots ${section.spriteSlots})`
                    : "Room"
                }
                right={
                  <div className="row small">
                    {inRoom && roomRec && (
                      <span className="dpad" title="Walk to the next room (arrow keys work too)">
                        {(["", "up", "", "left", "down", "right"] as const).map((d, i) =>
                          d ? (
                            <button
                              key={i}
                              className="btn small"
                              disabled={!exitTo(d)}
                              onClick={() => exitTo(d) && goRoom(exitTo(d)!.room)}
                              title={(() => {
                                const e = roomRec.exits[d];
                                if (e.kind === "room") return `${d}: ${e.room}. ${roomName(layout!, layout!.rooms[e.room - 1])}${e.locked ? " (the story opens this door later)" : ""}`;
                                if (e.kind === "outside") return `${d}: out into the desert`;
                                return `${d}: no way`;
                              })()}
                            >
                              {DIR_ARROW[d]}
                            </button>
                          ) : (
                            <span key={i} />
                          ),
                        )}
                      </span>
                    )}
                    <label className="muted">scale</label>
                    <input type="range" min={1} max={4} value={scale} onChange={(e) => setScale(+e.target.value)} />
                    {(["sprites", "polys", "rects"] as const).map((k) => (
                      <label key={k} className="muted">
                        <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} /> {k}
                      </label>
                    ))}
                    <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} title="background" />
                    <UseInGame name={salName || "SCENE.SAL"} from="rooms" build={() => (sal ? encodeSal(sal.sections) : null)} />
                    <button className="btn primary" onClick={() => sal && downloadBytes(salName || "SCENE.SAL", encodeSal(sal.sections))}>
                      ⤓ Export .SAL
                    </button>
                  </div>
                }
              >
                {section && (
                  <div style={{ position: "relative", display: "inline-block", lineHeight: 0 }}>
                    <RoomCanvas
                      section={section}
                      sprites={sheet?.sprites ?? null}
                      palette={shownPalette}
                      onPick={onPick}
                      onHover={setHover}
                      backdrop={behind}
                      gradTables={gradTables}
                      scale={scale}
                      show={show}
                      bg={bg}
                      rev={rev.current}
                      filter={tint.filter}
                    />
                    {hdShown && hdPreview.on && (
                      <img
                        src={hdShown.url}
                        alt="HD picture"
                        title={hdShown.recoloured ? "Your HD picture, recoloured for this light as the Game tab does it" : "Your HD picture (the room's own pixels are underneath)"}
                        style={{
                          position: "absolute",
                          left: 1,
                          top: 1,
                          width: 320 * scale - 2,
                          height: ((200 * scale - 2) * 152) / 200,
                          opacity: hdPreview.opacity,
                          pointerEvents: "none",
                        }}
                      />
                    )}
                    {spotsOn && spotsEd && <SpotsLayer ed={spotsEd} left={1} top={1} width={320 * scale - 2} height={((200 * scale - 2) * 152) / 200} />}
                  </div>
                )}
                <div className="small" style={{ marginTop: 4, minHeight: 16 }}>
                  {hovered ? (
                    <span className="muted">
                      ({hovered.x}, {hovered.y}){" "}
                      {hovered.drawn ? (
                        <>
                          · colour <b>{hex(hovered.index)}</b>{" "}
                          {roomPalette?.get(hovered.index) && <span className="swatch" style={{ width: 10, height: 10, verticalAlign: "middle", background: rgbHex(roomPalette.get(hovered.index)!) }} />} · {pieceLabel(hovered.owner)}
                        </>
                      ) : (
                        "· nothing drawn here"
                      )}
                    </span>
                  ) : (
                    <span className="muted">Click the room to pick a colour (shift-click adds it); its piece is highlighted in Layout commands.</span>
                  )}
                </div>
                <div style={{ marginTop: 8 }}>{tint.controls}</div>
                {(() => {
                  const spriteCmds = (section?.commands ?? []).filter((c) => c.type === "sprite") as { spriteIndex: number }[];
                  const have = sheet?.sprites.length ?? 0;
                  const decoName = sheetName ?? "";
                  const maxIdx = spriteCmds.reduce((m, c) => Math.max(m, c.spriteIndex), -1);
                  const skipped = have > 0 ? spriteCmds.filter((c) => c.spriteIndex >= have).length : 0;
                  return (
                    <div className="small" style={{ marginTop: 8 }}>
                      {have > 0 && skipped > 0 ? (
                        <span style={{ color: "var(--amber)" }}>
                          ⚠ {skipped}/{spriteCmds.length} room sprites skipped — needs ≥{maxIdx + 1} sprites, but {decoName} has {have}. Pick a different sheet above.
                        </span>
                      ) : (
                        <span className="muted">{have > 0 ? `All ${spriteCmds.length} room sprites in range (${decoName} has ${have}).` : sheetName ? `Waiting for ${sheetName} (idx 0 = NPC slot, drawn from PERS in-game).` : "Index 0 placements are NPC slots (drawn from PERS in-game), so the room shows empty."}</span>
                      )}{" "}
                      <span className="muted">Polygons fill with the engine's planar gradient and LFSR dither (flat ones draw their colour − 1, as the game does).</span>
                    </div>
                  );
                })()}
              </Panel>
              {sheet && sheetName && (
                <Panel
                  title={`Colours — ${sheetName}`}
                  accent="var(--purple)"
                  right={
                    <div className="row small">
                      {curEdits.size > 0 && <Tag color="var(--amber)">{curEdits.size} changed</Tag>}
                      <button className="btn small" disabled={colorSel.size === 0} onClick={flash} title="Blink the selected colours in magenta, to see where they are">
                        ◎ show where
                      </button>
                      <UseInGame name={sheetName} from="rooms" build={buildSheet} disabled={curEdits.size === 0} label={`▶ Use ${sheetName} in game`} />
                      <button className="btn small" disabled={curEdits.size === 0} onClick={() => { const b = buildSheet(); if (b) downloadBytes(sheetName, b); }}>
                        ⤓ .HSQ
                      </button>
                    </div>
                  }
                >
                  {picked && (
                    <div className="small" style={{ marginBottom: 8 }}>
                      Picked ({picked.x}, {picked.y}):{" "}
                      {!picked.drawn ? (
                        <span className="muted">nothing is drawn there.</span>
                      ) : (
                        <>
                          colour <b>{hex(picked.index)}</b> of the <b>{pieceLabel(picked.owner)}</b>
                          {picked.owner >= 0 && section?.commands[picked.owner]?.type === "sprite" && (
                            <>
                              {" "}
                              <button
                                className="btn small"
                                title={`Open ${sheetName} in the Sprites tab (with your colour changes) to redraw this sprite`}
                                onClick={() => { const b = buildSheet(); if (b) openIn("sprites", sheetName, b, undefined, "rooms"); }}
                              >
                                ✎ redraw in Sprites tab
                              </button>
                            </>
                          )}
                          {!sheet.palette.has(picked.index) && (
                            <div style={{ color: "var(--amber)", marginTop: 4 }}>
                              {skyLit && skyPal?.has(picked.index)
                                ? `This colour comes from the sky palette (${skyFile}), which changes with the time of day, so it can't be changed here.`
                                : `This colour isn't in ${sheetName}'s palette (the game takes it from another file), so it can't be changed here.`}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                  <PaletteEditor
                    palette={sheet.palette}
                    edits={curEdits}
                    onEdits={setCurEdits}
                    selected={colorSel}
                    onSelect={setColorSel}
                    usage={colorUsage}
                    groups={colorGroups}
                  />
                  <div className="small muted" style={{ marginTop: 8, lineHeight: 1.5 }}>
                    These are {sheetName}'s own colours. The game loads them whenever a room using {sheetName} is shown
                    {sharingRooms.length > 1 ? ` (here: rooms ${sharingRooms.map((r) => r.room).join(", ")})` : ""}, so a change shows in all of them, walls and floors included. The VGA card has 64 levels per channel, so colours snap to the nearest one. The tint sliders above only change the view; these change the file.
                  </div>
                </Panel>
              )}
            </div>

            {/* command editor */}
            <div style={{ width: 290, flexShrink: 0 }}>
              <Panel
                title="Layout commands"
                accent="var(--blue)"
                right={
                  <button className="btn small" onClick={addSprite}>
                    + sprite
                  </button>
                }
              >
                <div className="scroll" style={{ maxHeight: 440 }}>
                  {section?.commands.map((cmd, ci) => {
                    const refCb = (el: HTMLDivElement | null) => {
                      if (el) cmdRefs.current.set(ci, el);
                      else cmdRefs.current.delete(ci);
                    };
                    const pc = ci === pickedCmd ? "cmd-picked" : undefined;
                    if (cmd.type === "sprite") {
                      return (
                        <div key={ci} ref={refCb} className={pc} style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0" }}>
                          <div className="row small" style={{ justifyContent: "space-between" }}>
                            <Tag color="var(--amber)">sprite</Tag>
                            <button className="btn small" onClick={() => delCmd(ci)}>
                              ✕
                            </button>
                          </div>
                          <div className="row" style={{ gap: 4, marginTop: 4 }}>
                            <NumberField label="idx" value={cmd.spriteIndex} min={-1} max={511} onChange={(v) => editCmd(ci, { spriteIndex: v })} style={{ width: 58 }} />
                            <NumberField label="x" value={cmd.x} max={511} onChange={(v) => editCmd(ci, { x: v })} style={{ width: 58 }} />
                            <NumberField label="y" value={cmd.y} max={255} onChange={(v) => editCmd(ci, { y: v })} style={{ width: 58 }} />
                            <NumberField label="pal" value={cmd.paletteOffset} max={255} onChange={(v) => editCmd(ci, { paletteOffset: v })} style={{ width: 58 }} />
                          </div>
                        </div>
                      );
                    }
                    if (cmd.type === "rect_fill") {
                      return (
                        <div key={ci} ref={refCb} className={pc} style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0" }}>
                          <div className="row small" style={{ justifyContent: "space-between" }}>
                            <Tag color="var(--green)">rect {hex(cmd.header & 0xff)}</Tag>
                            <button className="btn small" onClick={() => delCmd(ci)}>
                              ✕
                            </button>
                          </div>
                          <div className="row" style={{ gap: 4, marginTop: 4 }}>
                            <NumberField label="x1" value={cmd.x1} onChange={(v) => editCmd(ci, { x1: v })} style={{ width: 58 }} />
                            <NumberField label="y1" value={cmd.y1} onChange={(v) => editCmd(ci, { y1: v })} style={{ width: 58 }} />
                            <NumberField label="x2" value={cmd.x2} onChange={(v) => editCmd(ci, { x2: v })} style={{ width: 58 }} />
                            <NumberField label="y2" value={cmd.y2} onChange={(v) => editCmd(ci, { y2: v })} style={{ width: 58 }} />
                          </div>
                        </div>
                      );
                    }
                    if (cmd.type === "polygon") {
                      return (
                        <div key={ci} ref={refCb} className={"small" + (pc ? " " + pc : "")} style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0", color: "var(--muted)" }}>
                          <Tag color="var(--purple)">poly {hex(cmd.polyType)}/{hex(cmd.polySubtype)}</Tag>{" "}
                          {cmd.verticesPass1.length + cmd.verticesPass2.length} verts · init ({cmd.initX},{cmd.initY})
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
