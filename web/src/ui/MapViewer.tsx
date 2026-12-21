import { useEffect, useMemo, useRef, useState } from "react";
import { decodeMap } from "../codecs/map";
import { hsqCompress, hsqDecompress } from "../codecs/compression";
import { loadSpriteFile } from "../codecs/sprite";
import { DuneSave } from "../codecs/save";
import { GameMemory } from "../engine/memory";
import { MAX_LAT, WorldMap } from "../engine/travel";
import { locations } from "../engine/world";
import { clampMapView, globeCursor, globePick, mapScreenPos, MAP_VIEW_ROWS_ABOVE, scrollMapView, type MapView } from "../engine/globe";
import { drawMapView, GameTablat, GlobeDrawer, GlobeView, MAP_VIEW, SCREEN_W } from "../game/globeRender";
import { globePalette } from "../game/globeScreen";
import { createAssetSource } from "../game/assetSource";
import { loadGameFiles } from "../game/store";
import {
  brushCells,
  cellColour,
  cellInfo,
  cellRect,
  degrees,
  fieldColour,
  HEIGHT_RAMP,
  indexRows,
  LAYER_NAMES,
  mapStats,
  paint,
  positionXY,
  redoEdit,
  renderFlat,
  undoEdit,
  viewCell,
  withZones,
  zonesFromBits,
  zonesToBits,
  WORLD_ROWS,
  WORLD_W,
  ZONE_COLOURS,
  ZONE_NAMES,
  type Edit,
  type FlatView,
  type Layer,
  type RGB,
  type Tool,
} from "../game/mapViews";
import { downloadBytes, fetchGame, Panel, Tag } from "./shared";
import { useTint } from "./tint";
import { useIncoming, useOpenIn } from "./routing";
import { UseInGame } from "./UseInGame";

type View = FlatView | "globe" | "screen";

const VIEW_NAMES: Record<View, string> = {
  world: "🗺 World",
  stored: "▤ As stored",
  globe: "🌍 Globe",
  screen: "▣ Map screen",
};
const VIEW_HINTS: Record<View, string> = {
  world: "Every row stretched to the equator's 398 cells: north at the top, a column is a longitude.",
  stored: "Every row at its real length, centred: one pixel a cell, in the file's order (north first).",
  globe: "The game's globe (DN386 entries 23/24, GLOBDATA.HSQ): drag to turn and tilt, click a spot to see it on the map screen.",
  screen: "The SEE DUNE MAP view (DN386 entry 29): 4 pixels a cell, arrows or drag to scroll.",
};

/** The globe's part of the 320×200 screen (the disc is x 96–223, y 25–133). */
const GLOBE_CROP = { x: 92, y: 21, w: 136, h: 117 };
const GLOBE_SCALE = 3;
/** VGA's 320×200 pixels are 1.2 times taller than wide on a 4:3 screen. */
const ASPECT = 1.2;
const SCREEN_CROP = { x: MAP_VIEW.x0, y: MAP_VIEW.y0, w: MAP_VIEW.x1 - MAP_VIEW.x0, h: MAP_VIEW.y1 - MAP_VIEW.y0 };
const SCREEN_SCALE = 2;

const KIND_NAMES = (kind: number) => (kind < 0x20 ? "sietch" : kind === 0x20 ? "palace" : kind < 0x28 ? "village" : "fortress");

interface Files {
  cells: Uint8Array;
  map2: Uint8Array | null;
  tablat: Uint8Array;
  globdata: Uint8Array | null;
  onmap: Map<number, RGB> | null;
  fresk: Map<number, RGB> | null;
}
type FileKey = "MAP.HSQ" | "MAP2.HSQ" | "TABLAT.BIN" | "GLOBDATA.HSQ" | "ONMAP.HSQ" | "FRESK.HSQ";
const FILES: readonly FileKey[] = ["MAP.HSQ", "MAP2.HSQ", "TABLAT.BIN", "GLOBDATA.HSQ", "ONMAP.HSQ", "FRESK.HSQ"];
const FILE_ROLE: Record<FileKey, string> = {
  "MAP.HSQ": "the cells (height, zone)",
  "MAP2.HSQ": "spice fields",
  "TABLAT.BIN": "the rows' lengths",
  "GLOBDATA.HSQ": "the globe",
  "ONMAP.HSQ": "the map's colours",
  "FRESK.HSQ": "SEE RESULTS colours",
};

interface Place {
  n: number;
  name: string;
  kind: number;
  lon: number;
  lat: number;
  cell: number;
  field: number;
  density: number;
}

/** Which of our files a name is (MAP2 before MAP). */
function fileKeyOf(name: string): FileKey | null {
  const u = name.toUpperCase().replace(/^.*[\\/]/, "");
  if (u.startsWith("MAP2")) return "MAP2.HSQ";
  if (u.startsWith("MAP")) return "MAP.HSQ";
  if (u.startsWith("TABLAT")) return "TABLAT.BIN";
  if (u.startsWith("GLOBDATA")) return "GLOBDATA.HSQ";
  if (u.startsWith("ONMAP")) return "ONMAP.HSQ";
  if (u.startsWith("FRESK")) return "FRESK.HSQ";
  return null;
}

const css = (c: RGB) => `rgb(${c[0]},${c[1]},${c[2]})`;
const hex = (v: number, n = 2) => "0x" + v.toString(16).toUpperCase().padStart(n, "0");
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

export function MapViewer() {
  const tint = useTint();
  const [raw, setRaw] = useState<Partial<Record<FileKey, { bytes: Uint8Array; from: string }>>>({});
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("world");
  const [layer, setLayer] = useState<Layer>("game");
  const [zoom, setZoom] = useState(2);
  const [rev, setRev] = useState(0);
  const bump = () => setRev((r) => r + 1);
  const [hover, setHover] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [pickedField, setPickedField] = useState<number | null>(null);
  const [showPlaces, setShowPlaces] = useState(true);
  const [save, setSave] = useState<{ name: string; sav: DuneSave; mem: GameMemory } | null>(null);
  /** the save's zones, a byte a cell (bits 0x30), painted on when shown */
  const [zones, setZones] = useState<Uint8Array | null>(null);
  const [saveZones, setSaveZones] = useState(true);
  const sendTo = useOpenIn();
  const [gameSaves, setGameSaves] = useState<{ path: string; blob: Blob }[]>([]);
  // editing
  const [editing, setEditing] = useState(false);
  const [tool, setTool] = useState<Tool>("height");
  const [value, setValue] = useState<Record<Tool, number>>({ height: 8, zone: 1, field: 1 });
  const [radius, setRadius] = useState(1);
  const undo = useRef<Edit[][]>([]);
  const redo = useRef<Edit[][]>([]);
  const stroke = useRef<Edit[] | null>(null);
  const [dirty, setDirty] = useState<{ map: boolean; map2: boolean; save: boolean }>({ map: false, map2: false, save: false });
  // globe + map screen
  const [spin, setSpin] = useState(false);
  const [results, setResults] = useState(false);
  const [screenView, setScreenView] = useState<MapView>({ lon: 0x8000, lat: 0 });
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);

  const flatRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLCanvasElement>(null);
  const globeRef = useRef<HTMLCanvasElement>(null);
  const screenRef = useRef<HTMLCanvasElement>(null);

  // --- Files: found like the other tabs (profile → Game tab → DUNE.DAT → the repo's gamedata), or opened here.
  const take = (key: FileKey, bytes: Uint8Array, from: string) => {
    setRaw((r) => ({ ...r, [key]: { bytes, from } }));
    if (key === "MAP.HSQ") setDirty((d) => ({ ...d, map: false }));
    if (key === "MAP2.HSQ") setDirty((d) => ({ ...d, map2: false }));
    if (key === "MAP.HSQ" || key === "MAP2.HSQ") {
      undo.current = [];
      redo.current = [];
    }
  };
  useEffect(() => {
    let live = true;
    const source = createAssetSource(fetchGame);
    (async () => {
      for (const k of FILES) {
        const f = await source.find(k).catch(() => null);
        if (live && f) setRaw((r) => (r[k] ? r : { ...r, [k]: { bytes: f.bytes, from: f.source } }));
      }
    })();
    loadGameFiles()
      .then((set) => live && setGameSaves(set ? [...set.values()].filter((f) => /\.SAV$/i.test(f.path) && !f.path.includes("/")) : []))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  const openSave = (name: string, bytes: Uint8Array) => {
    try {
      const sav = new DuneSave(bytes);
      const mem = new GameMemory(sav.data);
      const bits = mem.mapBits();
      setSave({ name, sav, mem });
      setZones(bits ? zonesFromBits(bits, 0xc5f9) : null);
      setSaveZones(true);
      setDirty((d) => ({ ...d, save: false }));
      // strokes on the last save's zones mean nothing for this one
      undo.current = undo.current.filter((st) => !st.some((e) => e.target === "save"));
      redo.current = redo.current.filter((st) => !st.some((e) => e.target === "save"));
      setError("");
    } catch (e) {
      setError(`Couldn't read ${name} as a save: ${e}`);
    }
  };
  const openNamed = (name: string, bytes: Uint8Array) => {
    if (/\.SAV$/i.test(name)) return openSave(name, bytes);
    const key = fileKeyOf(name) ?? (bytes.length > 40000 ? "MAP.HSQ" : null);
    if (!key) return setError(`${name}: the Map tab reads MAP.HSQ, MAP2.HSQ, TABLAT.BIN, GLOBDATA.HSQ, ONMAP.HSQ, FRESK.HSQ and saves.`);
    setError("");
    take(key, bytes, "opened here");
  };
  useIncoming("map", (n, b) => openNamed(n, b));

  // Decoded once per file.
  const files = useMemo<Files | null>(() => {
    try {
      const m = raw["MAP.HSQ"];
      const t = raw["TABLAT.BIN"];
      if (!m || !t) return null;
      const dec = (b?: { bytes: Uint8Array }) => {
        if (!b) return null;
        try {
          return decodeMap(b.bytes);
        } catch {
          return null;
        }
      };
      const pal = (k: FileKey) => {
        const b = raw[k];
        if (!b) return null;
        try {
          return loadSpriteFile(b.bytes).palette;
        } catch {
          return null;
        }
      };
      let globdata: Uint8Array | null = null;
      try {
        globdata = raw["GLOBDATA.HSQ"] ? hsqDecompress(raw["GLOBDATA.HSQ"].bytes) : null;
      } catch {
        globdata = null;
      }
      return { cells: decodeMap(m.bytes), map2: dec(raw["MAP2.HSQ"]), tablat: t.bytes, globdata, onmap: pal("ONMAP.HSQ"), fresk: pal("FRESK.HSQ") };
    } catch (e) {
      setError(String(e));
      return null;
    }
  }, [raw]);

  const geo = useMemo(() => (files ? new WorldMap(files.cells, files.tablat) : null), [files]);
  const index = useMemo(() => (geo ? indexRows(geo) : null), [geo]);
  const gamePal = useMemo(() => (files?.onmap ? globePalette({ onmap: files.onmap }) : null), [files]);
  const resultsPal = useMemo(() => (files?.onmap ? globePalette({ onmap: files.onmap, fresk: files.fresk }) : null), [files]);

  // A save's places (and its zones, `zones`: the game puts them over the map's, restore_from_save_memory @0xB473).
  const withSave = useMemo(() => {
    if (!files || !save) return null;
    const wm = new WorldMap(files.cells, files.tablat);
    const places: Place[] = locations(save.mem).map((l) => {
      const lon = save.mem.u16(l.ds + 2);
      const lat = s16(save.mem.u16(l.ds + 4));
      return { n: l.n, name: l.name, kind: l.kind, lon, lat, cell: wm.cell(lon, lat), field: save.mem.u8(l.ds + 0x10), density: save.mem.u8(l.ds + 0x12) };
    });
    return { places, hasBits: !!zones };
  }, [files, save, zones]);

  /** painting zones goes to the save while its zones are shown, else to MAP.HSQ */
  const onSave = !!(zones && saveZones);
  const shown = useMemo(() => (files ? (zones && saveZones ? withZones(files.cells, zones) : files.cells) : null), [files, zones, saveZones, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const density = useMemo(() => (withSave ? new Map(withSave.places.filter((p) => p.field).map((p) => [p.field, p.density] as const)) : null), [withSave]);
  const places = showPlaces ? (withSave?.places ?? []) : [];
  const inp = shown ? { cells: shown, map2: files?.map2, gamePal, resultsPal, pickedField, density } : null;
  const stats = useMemo(() => (index && files ? mapStats(index, files.cells, files.map2) : null), [index, files, rev]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- The flat views.
  useEffect(() => {
    if ((view !== "world" && view !== "stored") || !geo || !inp) return;
    const c = flatRef.current;
    if (!c) return;
    c.width = WORLD_W;
    c.height = WORLD_ROWS;
    c.getContext("2d")!.putImageData(new ImageData(renderFlat(geo, view, layer, inp), WORLD_W, WORLD_ROWS), 0, 0);
  }); // every render: cheap (78k cells), and painting changes the arrays in place
  // markers over it, at the zoom's resolution
  useEffect(() => {
    if ((view !== "world" && view !== "stored") || !geo || !index) return;
    const c = overRef.current;
    if (!c) return;
    const z = zoom;
    c.width = WORLD_W * z;
    c.height = WORLD_ROWS * z;
    const g = c.getContext("2d")!;
    g.clearRect(0, 0, c.width, c.height);
    for (const p of places) {
      const { x, y } = positionXY(geo, view, p.lon, p.lat);
      g.fillStyle = p.kind >= 0x28 ? "#ff5040" : p.kind >= 0x20 ? "#ffe070" : "#70c0ff";
      g.strokeStyle = "#000";
      g.lineWidth = 1;
      g.beginPath();
      g.arc(x * z, (y + 0.5) * z, Math.max(2, z * 0.9), 0, 2 * Math.PI);
      g.fill();
      g.stroke();
    }
    const box = (cell: number | null, colour: string) => {
      if (cell === null) return;
      const r = cellRect(geo, index, view, cell);
      if (!r) return;
      g.strokeStyle = colour;
      g.lineWidth = 1;
      g.strokeRect(r.x * z - 0.5, r.y * z - 0.5, r.w * z + 1, z + 1);
    };
    box(picked, "#ff40ff");
    box(hover, "#ffffff");
  }, [view, geo, index, zoom, places, hover, picked]);

  const flatCellAt = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!geo) return { cell: null, x: 0, y: 0 };
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * WORLD_W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * WORLD_ROWS);
    return { cell: viewCell(geo, view as FlatView, x, y), x, y };
  };
  const paintAt = (x: number, y: number) => {
    if (!files || !geo) return;
    const cells = brushCells(geo, view as FlatView, x, y, radius);
    const toSave = tool === "zone" && onSave && zones;
    const e = toSave ? paint(zones, null, cells, "zone", value.zone) : paint(files.cells, files.map2, cells, tool, value[tool]);
    if (!e) return;
    if (toSave) e.target = "save";
    (stroke.current ??= []).push(e);
    setDirty((d) => ({ ...d, [e.target]: true }));
    bump();
  };
  const endStroke = () => {
    if (stroke.current?.length) {
      undo.current.push(stroke.current);
      redo.current = [];
    }
    stroke.current = null;
  };
  const doUndo = () => {
    const s = undo.current.pop();
    if (!s || !files) return;
    for (let i = s.length - 1; i >= 0; i--) undoEdit(files.cells, files.map2, s[i], zones);
    redo.current.push(s);
    bump();
  };
  const doRedo = () => {
    const s = redo.current.pop();
    if (!s || !files) return;
    for (const e of s) redoEdit(files.cells, files.map2, e, zones);
    undo.current.push(s);
    bump();
  };
  const pickValue = (cell: number) => {
    if (!files || !shown) return;
    const b = shown[cell];
    setValue((v) => ({ ...v, height: b & 0x0f, zone: (b >> 4) & 3, field: files.map2?.[cell] ?? v.field }));
  };

  // --- The globe (the game's own drawing, its own TABLAT copy: the drawing writes into it).
  const globeTab = useMemo(() => (files ? new GameTablat(files.tablat) : null), [files]);
  const globe = useMemo(() => {
    if (!globeTab) return null;
    const v = new GlobeView(globeTab);
    v.face(0x8000, 0x20);
    return v;
  }, [globeTab]);
  const drawer = useMemo(() => (files?.globdata ? new GlobeDrawer(files.globdata) : null), [files]);
  const globeFb = useRef(new Uint8Array(SCREEN_W * 200));
  useEffect(() => {
    if (view !== "globe" || !globe || !drawer || !shown) return;
    const c = globeRef.current;
    if (!c) return;
    const fb = globeFb.current;
    fb.fill(0);
    drawer.drawAll(fb, shown, globe, results);
    const pal = (results ? resultsPal : gamePal) ?? null;
    const { x: cx, y: cy, w, h } = GLOBE_CROP;
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const v = fb[(cy + y) * SCREEN_W + cx + x];
        const o = (y * w + x) * 4;
        if (!v) continue;
        const col = pal?.get(v) ?? (v >= 0x20 ? [64, 160, 64] : HEIGHT_RAMP[(v - 0x10) & 15]);
        img.data[o] = col[0];
        img.data[o + 1] = col[1];
        img.data[o + 2] = col[2];
        img.data[o + 3] = 255;
      }
    for (const p of places) {
      const at = globeCursor(files!.globdata!, globe, p.lon, p.lat);
      if (!at) continue;
      const px = at.x - cx;
      const py = at.y - cy;
      for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]])
        if (px + dx >= 0 && py + dy >= 0 && px + dx < w && py + dy < h) {
          const o = ((py + dy) * w + px + dx) * 4;
          img.data.set(p.kind >= 0x28 ? [255, 70, 50, 255] : p.kind >= 0x20 ? [255, 255, 255, 255] : [80, 200, 255, 255], o);
        }
    }
    c.width = w;
    c.height = h;
    c.getContext("2d")!.putImageData(img, 0, 0);
  }, [view, globe, drawer, shown, results, gamePal, resultsPal, rev, places, files]);
  useEffect(() => {
    if (!spin || view !== "globe" || !globe) return;
    const id = window.setInterval(() => {
      globe.rotate(2);
      bump();
    }, 70);
    return () => window.clearInterval(id);
  }, [spin, view, globe]);
  const globeXY = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: GLOBE_CROP.x + Math.floor(((e.clientX - r.left) / r.width) * GLOBE_CROP.w), y: GLOBE_CROP.y + Math.floor(((e.clientY - r.top) / r.height) * GLOBE_CROP.h) };
  };
  const globeCell = (x: number, y: number) => {
    if (!files?.globdata || !globe || !geo) return null;
    const p = globePick(files.globdata, globe, x, y);
    return p ? { cell: geo.cell(p.lon, p.lat), pos: p } : null;
  };

  // --- The map screen (its own TABLAT copy too).
  const screenTab = useMemo(() => (files ? new GameTablat(files.tablat) : null), [files]);
  useEffect(() => {
    if (view !== "screen" || !screenTab || !shown || !geo) return;
    const c = screenRef.current;
    if (!c) return;
    const fb = new Uint8Array(SCREEN_W * 152);
    const v = clampMapView(screenView);
    drawMapView(fb, shown, screenTab, v.lon, v.lat - MAP_VIEW_ROWS_ABOVE);
    const { x: cx, y: cy, w, h } = SCREEN_CROP;
    const img = new ImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const idx = fb[(cy + y) * SCREEN_W + cx + x];
        const col = gamePal?.get(idx) ?? HEIGHT_RAMP[(idx - 0x10) & 15];
        img.data.set([col[0], col[1], col[2], 255], (y * w + x) * 4);
      }
    for (const p of places) {
      const at = mapScreenPos(geo, v, p.lon, p.lat);
      const px = s16(at.x) - cx;
      const py = s16(at.y) - cy;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++)
          if (px + dx >= 0 && py + dy >= 0 && px + dx < w && py + dy < h)
            img.data.set(Math.abs(dx) + Math.abs(dy) === 2 ? [0, 0, 0, 255] : p.kind >= 0x28 ? [255, 70, 50, 255] : p.kind >= 0x20 ? [255, 255, 255, 255] : [80, 200, 255, 255], ((py + dy) * w + px + dx) * 4);
    }
    c.width = w;
    c.height = h;
    c.getContext("2d")!.putImageData(img, 0, 0);
  }, [view, screenTab, shown, screenView, gamePal, geo, places, rev]);
  /** The cell under (x, y) of the map screen: 4 pixels a cell round the view's centre, 4 a row. */
  const screenCell = (x: number, y: number) => {
    if (!geo) return null;
    const v = clampMapView(screenView);
    const lat = v.lat - MAP_VIEW_ROWS_ABOVE + Math.floor((y - MAP_VIEW.y0) / 4);
    if (Math.abs(lat) > MAX_LAT) return null;
    const lon = (v.lon + Math.round(((x - MAP_VIEW.cx) / 4) * (0x10000 / geo.rowLength(lat)))) & 0xffff;
    return { cell: geo.cell(lon, lat), pos: { lon, lat } };
  };
  const screenXY = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: SCREEN_CROP.x + ((e.clientX - r.left) / r.width) * SCREEN_CROP.w, y: SCREEN_CROP.y + ((e.clientY - r.top) / r.height) * SCREEN_CROP.h };
  };

  /** Show a cell everywhere: picked, the globe facing it, the map screen round it. */
  const goTo = (cell: number) => {
    setPicked(cell);
    if (!geo || !index) return;
    const info = cellInfo(geo, index, files!.cells, files!.map2, cell);
    if (!info) return;
    globe?.face(info.lon, info.lat);
    setScreenView(clampMapView({ lon: info.lon, lat: info.lat }));
    bump();
  };

  const keys = (e: React.KeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
      e.preventDefault();
      if (e.shiftKey) doRedo();
      else doUndo();
      return;
    }
    const dir = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 }[e.key] as 0 | 1 | 2 | 3 | undefined;
    if (dir === undefined) return;
    if (view === "screen") {
      e.preventDefault();
      setScreenView((v) => scrollMapView(v, dir));
    } else if (view === "globe" && globe) {
      e.preventDefault();
      if (dir === 1 || dir === 3) globe.rotate(dir === 1 ? 8 : -8);
      else globe.tiltBy(dir === 0 ? -6 : 6);
      bump();
    }
  };

  const info = (() => {
    const c = hover ?? picked;
    return c !== null && geo && index && files ? cellInfo(geo, index, shown ?? files.cells, files.map2, c) : null;
  })();
  const placeHere = info ? (withSave?.places ?? []).filter((p) => p.cell === info.cell) : [];
  const fieldOwner = info?.field ? (withSave?.places ?? []).find((p) => p.field === info.field) : undefined;

  const exportPng = () => {
    const src = view === "globe" ? globeRef.current : view === "screen" ? screenRef.current : flatRef.current;
    if (!src) return;
    const s = view === "globe" ? GLOBE_SCALE : view === "screen" ? SCREEN_SCALE : zoom;
    const c = document.createElement("canvas");
    c.width = src.width * s;
    c.height = Math.round(src.height * s * (view === "globe" || view === "screen" ? ASPECT : 1));
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.drawImage(src, 0, 0, c.width, c.height);
    if (view === "world" || view === "stored") g.drawImage(overRef.current!, 0, 0, c.width, c.height);
    c.toBlob((b) => b && b.arrayBuffer().then((a) => downloadBytes(`DUNE-${view.toUpperCase()}-${layer.toUpperCase()}.PNG`, new Uint8Array(a))));
  };

  /** The save with the painted zones packed back in (create_save_in_memory @0xB427). */
  const savedBytes = () => {
    if (!save || !zones) return new Uint8Array();
    const bits = save.mem.mapBits();
    if (bits) zonesToBits(zones, bits);
    return save.sav.serialize();
  };

  const flat = view === "world" || view === "stored";
  const missingCore = !raw["MAP.HSQ"] || !raw["TABLAT.BIN"];

  return (
    <div className="col" onKeyDown={keys}>
      <Panel
        title="World map files"
        right={
          <div className="row small">
            <label className="btn" title="MAP.HSQ, MAP2.HSQ, TABLAT.BIN, GLOBDATA.HSQ, ONMAP.HSQ, FRESK.HSQ, or a .SAV for its places and zones">
              Open files…
              <input
                type="file"
                multiple
                hidden
                accept=".HSQ,.hsq,.BIN,.bin,.SAV,.sav"
                onChange={(e) => {
                  for (const f of Array.from(e.target.files ?? [])) f.arrayBuffer().then((a) => openNamed(f.name, new Uint8Array(a)));
                  e.target.value = "";
                }}
              />
            </label>
          </div>
        }
      >
        <div className="row small" style={{ flexWrap: "wrap", gap: 6 }} data-testid="map-files">
          {FILES.map((k) => (
            <span key={k} title={raw[k] ? `${FILE_ROLE[k]}: from ${raw[k]!.from}` : `${FILE_ROLE[k]}: not found`}>
              <Tag color={raw[k] ? "var(--green, #6c6)" : "var(--muted, #888)"}>
                {raw[k] ? "✓" : "–"} {k}
              </Tag>
            </span>
          ))}
          <span className="muted">·</span>
          <span className="muted">places and zones from a save:</span>
          {save ? (
            <>
              <Tag>{save.name}</Tag>
              <button className="btn" onClick={() => setSave(null)}>
                ✕
              </button>
            </>
          ) : (
            <>
              {gameSaves.map((s) => (
                <button key={s.path} className="btn" onClick={() => s.blob.arrayBuffer().then((a) => openSave(s.path, new Uint8Array(a)))}>
                  {s.path}
                </button>
              ))}
              <label className="btn">
                .SAV…
                <input
                  type="file"
                  hidden
                  accept=".SAV,.sav"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) f.arrayBuffer().then((a) => openSave(f.name, new Uint8Array(a)));
                    e.target.value = "";
                  }}
                />
              </label>
            </>
          )}
        </div>
        {missingCore && <div className="small muted">Looking for MAP.HSQ and TABLAT.BIN… (or open them here)</div>}
        {error && <div className="warn small">{error}</div>}
      </Panel>

      {files && geo && index && (
        <Panel
          title={`Dune — ${VIEW_NAMES[view].replace(/^\S+ /, "")}`}
          right={
            <div className="row small" style={{ flexWrap: "wrap" }}>
              {(Object.keys(VIEW_NAMES) as View[]).map((v) => (
                <button
                  key={v}
                  className={"btn" + (view === v ? " primary" : "")}
                  disabled={v === "globe" && !drawer}
                  title={v === "globe" && !drawer ? "needs GLOBDATA.HSQ" : VIEW_HINTS[v]}
                  onClick={() => setView(v)}
                  data-testid={`map-view-${v}`}
                >
                  {VIEW_NAMES[v]}
                </button>
              ))}
              <button className="btn" onClick={exportPng} title="This view as a PNG">
                ⤓ PNG
              </button>
            </div>
          }
        >
          <div className="row small" style={{ flexWrap: "wrap", gap: 10, marginBottom: 8 }}>
            {flat && (
              <>
                <label className="muted">colours</label>
                <select value={layer} onChange={(e) => setLayer(e.target.value as Layer)} data-testid="map-layer">
                  {(Object.keys(LAYER_NAMES) as Layer[]).map((l) => (
                    <option key={l} value={l} disabled={l === "fields" && !files.map2}>
                      {LAYER_NAMES[l]}
                    </option>
                  ))}
                </select>
                <label className="muted">zoom</label>
                <input type="range" min={1} max={4} value={zoom} onChange={(e) => setZoom(+e.target.value)} />
                <span className="muted">×{zoom}</span>
              </>
            )}
            {view === "globe" && (
              <>
                <label className="muted">
                  <input type="checkbox" checked={spin} onChange={(e) => setSpin(e.target.checked)} /> spin
                </label>
                <label className="muted" title="The colours SEE RESULTS uses: who holds what">
                  <input type="checkbox" checked={results} onChange={(e) => setResults(e.target.checked)} /> SEE RESULTS colours
                </label>
                <button className="btn" onClick={() => (globe?.tiltBy(-8), bump())}>
                  ▲ tilt
                </button>
                <button className="btn" onClick={() => (globe?.tiltBy(8), bump())}>
                  ▼ tilt
                </button>
                <span className="muted">
                  rotation {globe?.rotation}/398 · tilt {globe?.tilt}
                </span>
              </>
            )}
            {view === "screen" && (
              <>
                {(["◀", "▲", "▼", "▶"] as const).map((a) => (
                  <button key={a} className="btn" onClick={() => setScreenView((v) => scrollMapView(v, ({ "▲": 0, "▶": 1, "▼": 2, "◀": 3 } as const)[a]))}>
                    {a}
                  </button>
                ))}
                <span className="muted">centre {degrees(screenView.lon, screenView.lat)}</span>
              </>
            )}
            {save && (
              <>
                <label className="muted">
                  <input type="checkbox" checked={showPlaces} onChange={(e) => setShowPlaces(e.target.checked)} /> places
                </label>
                {withSave?.hasBits && (
                  <label className="muted" title="A save keeps who holds each area and where it's green: the game puts these over MAP.HSQ's when it loads">
                    <input type="checkbox" checked={saveZones} onChange={(e) => setSaveZones(e.target.checked)} /> zones from the save
                  </label>
                )}
              </>
            )}
          </div>

          <div className="row" style={{ alignItems: "flex-start", gap: 14, flexWrap: "wrap" }}>
            <div tabIndex={0} style={{ outline: "none", maxWidth: "100%", overflow: "auto" }}>
              {flat && (
                <div style={{ position: "relative", width: WORLD_W * zoom, height: WORLD_ROWS * zoom }}>
                  <canvas
                    ref={flatRef}
                    data-testid="map-flat"
                    style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", filter: tint.filter, cursor: editing ? "crosshair" : "pointer" }}
                    onMouseMove={(e) => {
                      const { cell, x, y } = flatCellAt(e);
                      setHover(cell);
                      if (editing && stroke.current && !e.altKey) paintAt(x, y);
                    }}
                    onMouseLeave={() => {
                      setHover(null);
                      endStroke();
                    }}
                    onMouseDown={(e) => {
                      const { cell, x, y } = flatCellAt(e);
                      if (cell === null) return;
                      if (editing && e.altKey) return pickValue(cell);
                      if (editing) {
                        stroke.current = [];
                        paintAt(x, y);
                      } else goTo(cell);
                    }}
                    onMouseUp={endStroke}
                  />
                  <canvas ref={overRef} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }} />
                </div>
              )}
              {view === "globe" && (
                <canvas
                  ref={globeRef}
                  data-testid="map-globe"
                  style={{ width: GLOBE_CROP.w * GLOBE_SCALE, height: GLOBE_CROP.h * GLOBE_SCALE * ASPECT, imageRendering: "pixelated", filter: tint.filter, cursor: "grab", background: "#000" }}
                  onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, moved: false })}
                  onMouseMove={(e) => {
                    const p = globeXY(e);
                    setHover(globeCell(p.x, p.y)?.cell ?? null);
                    const d = drag.current;
                    if (!d || !globe) return;
                    const dx = Math.round((e.clientX - d.x) / GLOBE_SCALE);
                    const dy = Math.round((e.clientY - d.y) / (GLOBE_SCALE * ASPECT));
                    if (!dx && !dy) return;
                    d.moved = true;
                    if (dx) globe.rotate(-dx * 2);
                    if (dy) globe.tiltBy(dy);
                    d.x = e.clientX;
                    d.y = e.clientY;
                    bump();
                  }}
                  onMouseUp={(e) => {
                    const d = drag.current;
                    drag.current = null;
                    if (d?.moved) return;
                    const p = globeXY(e);
                    const hit = globeCell(p.x, p.y);
                    if (!hit) return;
                    setPicked(hit.cell);
                    setScreenView(clampMapView(hit.pos));
                  }}
                  onMouseLeave={() => {
                    drag.current = null;
                    setHover(null);
                  }}
                />
              )}
              {view === "screen" && (
                <canvas
                  ref={screenRef}
                  data-testid="map-screen"
                  style={{ width: SCREEN_CROP.w * SCREEN_SCALE, height: SCREEN_CROP.h * SCREEN_SCALE * ASPECT, imageRendering: "pixelated", filter: tint.filter, cursor: "grab" }}
                  onMouseDown={(e) => (drag.current = { x: e.clientX, y: e.clientY, moved: false })}
                  onMouseMove={(e) => {
                    const p = screenXY(e);
                    setHover(screenCell(p.x, p.y)?.cell ?? null);
                    const d = drag.current;
                    if (!d || !geo) return;
                    const dx = (e.clientX - d.x) / (SCREEN_SCALE * 4);
                    const dy = (e.clientY - d.y) / (SCREEN_SCALE * ASPECT * 4);
                    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;
                    d.moved = true;
                    setScreenView((v) => {
                      const lat = v.lat - Math.trunc(dy);
                      return clampMapView({ lon: (v.lon - Math.trunc(dx) * Math.round(0x10000 / geo.rowLength(lat))) & 0xffff, lat });
                    });
                    if (Math.abs(dx) >= 1) d.x = e.clientX;
                    if (Math.abs(dy) >= 1) d.y = e.clientY;
                  }}
                  onMouseUp={(e) => {
                    const d = drag.current;
                    drag.current = null;
                    if (d?.moved) return;
                    const p = screenXY(e);
                    const hit = screenCell(p.x, p.y);
                    if (hit) setPicked(hit.cell);
                  }}
                  onMouseLeave={() => {
                    drag.current = null;
                    setHover(null);
                  }}
                />
              )}
              <div className="small muted" style={{ marginTop: 6, maxWidth: 820 }}>
                {VIEW_HINTS[view]} {flat && !editing && "Click a cell to pick it (and turn the globe to it)."}
              </div>
              <div style={{ marginTop: 6 }}>{tint.controls}</div>
            </div>

            <div className="col small" style={{ minWidth: 260, maxWidth: 340, gap: 6 }} data-testid="map-inspector">
              <b>{hover !== null ? "Under the pointer" : picked !== null ? "Picked cell" : "Point at a cell"}</b>
              {info ? (
                <>
                  <div>
                    {degrees(info.lon, info.lat)} <span className="muted">(latitude row {info.lat}, longitude {hex(info.lon, 4)})</span>
                  </div>
                  <div className="muted">
                    row of {info.length} cells, column {info.column} · byte {hex(info.cell, 4)} of MAP.HSQ
                  </div>
                  <div>
                    value <b>{hex(info.byte)}</b> · height <b>{info.height}</b>{" "}
                    <span className="swatch" style={{ background: css(HEIGHT_RAMP[info.height]), width: 10, height: 10, display: "inline-block" }} />
                  </div>
                  <div>
                    zone <b>{ZONE_NAMES[info.zone]}</b>
                    {ZONE_COLOURS[info.zone] && <span className="swatch" style={{ background: css(ZONE_COLOURS[info.zone]!), width: 10, height: 10, display: "inline-block", marginLeft: 4 }} />}
                    {withSave && saveZones && withSave.hasBits && <span className="muted"> (from the save)</span>}
                  </div>
                  {info.field !== null && (
                    <div>
                      spice field <b>{info.field || "none"}</b>
                      {info.field > 0 && <span className="swatch" style={{ background: css(fieldColour(info.field)), width: 10, height: 10, display: "inline-block", marginLeft: 4 }} />}
                      {fieldOwner && (
                        <span className="muted">
                          {" "}
                          · {fieldOwner.name}'s, density {fieldOwner.density}
                        </span>
                      )}
                      {info.field > 0 && (
                        <button className="btn" style={{ marginLeft: 6 }} onClick={() => (setPickedField(pickedField === info.field ? null : info.field), setLayer("fields"))}>
                          {pickedField === info.field ? "all fields" : "show this field"}
                        </button>
                      )}
                    </div>
                  )}
                  {placeHere.map((p) => (
                    <div key={p.n}>
                      📍 <b>{p.name}</b> <span className="muted">({KIND_NAMES(p.kind)}, location {p.n})</span>
                    </div>
                  ))}
                </>
              ) : (
                <div className="muted">Move over the map to see a cell's row, value, height, zone and spice field.</div>
              )}

              <b style={{ marginTop: 8 }}>Legend</b>
              {layer === "height" || (flat && layer !== "zones" && layer !== "fields") ? (
                <div className="row" style={{ gap: 1, flexWrap: "wrap" }}>
                  {HEIGHT_RAMP.slice(4).map((c, i) => (
                    <span key={i} title={`height ${i + 4}`} style={{ background: css(flat ? (layer === "height" ? c : cellColour(layer, 0, { cells: Uint8Array.of(i + 4), gamePal, resultsPal })) : c), width: 16, height: 12, display: "inline-block" }} />
                  ))}
                  <span className="muted" style={{ marginLeft: 4 }}>
                    height 4 → 15
                  </span>
                </div>
              ) : layer === "zones" ? (
                ZONE_NAMES.map((z, i) => (
                  <div key={z}>
                    <span style={{ background: ZONE_COLOURS[i] ? css(ZONE_COLOURS[i]!) : "#807870", width: 12, height: 10, display: "inline-block", marginRight: 4 }} />
                    {z} <span className="muted">(bits {hex(i << 4)})</span>
                  </div>
                ))
              ) : (
                <div className="muted">A colour per spice field (MAP2.HSQ); dark = no spice.{density && " Brighter = denser (the save's places +0x12)."}</div>
              )}

              {stats && (
                <>
                  <b style={{ marginTop: 8 }}>Counts</b>
                  <div className="muted">
                    {stats.inRows.toLocaleString("en")} cells in 197 rows ({files.cells.length.toLocaleString("en")} bytes; the rest are gaps between rows)
                  </div>
                  <div className="row" style={{ alignItems: "flex-end", gap: 2, height: 46 }} title="cells per height">
                    {stats.heights.map((n, h) => (
                      <span key={h} title={`height ${h}: ${n} cells`} style={{ background: css(HEIGHT_RAMP[h]), width: 12, height: Math.max(1, (40 * n) / Math.max(...stats.heights)), display: "inline-block" }} />
                    ))}
                  </div>
                  {stats.zones.map((n, z) => (
                    <div key={z}>
                      {ZONE_NAMES[z]}: {n.toLocaleString("en")} <span className="muted">({((100 * n) / stats.inRows).toFixed(1)} %)</span>
                    </div>
                  ))}
                  {files.map2 && (
                    <div>
                      spice fields: {[...stats.fields.keys()].filter((f) => f).length} <span className="muted">({(stats.inRows - (stats.fields.get(0) ?? 0)).toLocaleString("en")} cells with spice)</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </Panel>
      )}

      {files && geo && flat && (
        <Panel
          title="Edit the map"
          right={
            <div className="row small" style={{ flexWrap: "wrap" }}>
              <label className="muted">
                <input type="checkbox" checked={editing} onChange={(e) => setEditing(e.target.checked)} data-testid="map-edit" /> ✎ paint
              </label>
              <button className="btn" disabled={!undo.current.length} onClick={doUndo} title="Ctrl+Z">
                ↶ undo
              </button>
              <button className="btn" disabled={!redo.current.length} onClick={doRedo} title="Ctrl+Shift+Z">
                ↷ redo
              </button>
              {dirty.map && <UseInGame name="MAP.HSQ" from="map" build={() => hsqCompress(files.cells)} />}
              {dirty.map && (
                <button className="btn primary" onClick={() => downloadBytes("MAP.HSQ", hsqCompress(files.cells))}>
                  ⤓ MAP.HSQ
                </button>
              )}
              {dirty.map2 && files.map2 && <UseInGame name="MAP2.HSQ" from="map" build={() => hsqCompress(files.map2!)} />}
              {dirty.map2 && files.map2 && (
                <button className="btn primary" onClick={() => downloadBytes("MAP2.HSQ", hsqCompress(files.map2!))}>
                  ⤓ MAP2.HSQ
                </button>
              )}
              {dirty.save && save && (
                <>
                  <button className="btn primary" title="The save with the zones you painted" onClick={() => downloadBytes(save.name, savedBytes())} data-testid="map-save-export">
                    ⤓ {save.name}
                  </button>
                  <button className="btn" title="Put this save into your game files in the Game tab, then load it from the game's own menu" onClick={() => sendTo("game", save.name, savedBytes())}>
                    ▶ Play this save
                  </button>
                  <button className="btn" title="Open it in the Play tab (the rebuilt game)" onClick={() => sendTo("play", save.name, savedBytes())} data-testid="map-save-play">
                    🚶 Walk &amp; talk
                  </button>
                </>
              )}
            </div>
          }
        >
          <div className="row small" style={{ flexWrap: "wrap", gap: 10 }}>
            <label className="muted">brush</label>
            {(["height", "zone", "field"] as Tool[]).map((t) => (
              <button key={t} className={"btn" + (tool === t ? " primary" : "")} disabled={t === "field" && !files.map2} onClick={() => (setTool(t), setEditing(true), t === "field" ? setLayer("fields") : t === "zone" ? setLayer("zones") : undefined)}>
                {t === "height" ? "height" : t === "zone" ? "zone" : "spice field"}
              </button>
            ))}
            {tool === "height" && (
              <>
                <input type="range" min={0} max={15} value={value.height} onChange={(e) => setValue((v) => ({ ...v, height: +e.target.value }))} />
                <span className="swatch" style={{ background: css(HEIGHT_RAMP[value.height]), width: 16, height: 14, display: "inline-block" }} /> {value.height}
              </>
            )}
            {tool === "zone" &&
              ZONE_NAMES.map((z, i) => (
                <button key={z} className={"btn" + (value.zone === i ? " primary" : "")} onClick={() => setValue((v) => ({ ...v, zone: i }))}>
                  {z}
                </button>
              ))}
            {tool === "field" && (
              <>
                <input type="number" min={0} max={255} value={value.field} style={{ width: 60 }} onChange={(e) => setValue((v) => ({ ...v, field: Math.max(0, Math.min(255, +e.target.value || 0)) }))} />
                {value.field > 0 && <span className="swatch" style={{ background: css(fieldColour(value.field)), width: 16, height: 14, display: "inline-block" }} />}
                <span className="muted">{value.field ? (withSave?.places.find((p) => p.field === value.field)?.name ?? "") : "no spice"}</span>
              </>
            )}
            <label className="muted">size</label>
            <input type="range" min={0} max={8} value={radius} onChange={(e) => setRadius(+e.target.value)} />
            <span className="muted">{radius}</span>
          </div>
          <div className="small muted" style={{ marginTop: 6 }}>
            {editing ? "✎ paint is on: drag over the map. Alt+click takes the cell's values. " : "Tick ✎ paint, then drag over the map. "}
            {tool === "zone" ? (
              onSave ? (
                <>
                  <b>Zones go into {save!.name}</b> (a save keeps its own: they replace MAP.HSQ's when it loads), so load it to see them: green
                  turns the desert views on foot green (VG01–10) and shows on the globe and map; Fremen / Harkonnen areas count in SEE RESULTS.
                  Untick “zones from the save” to paint MAP.HSQ's instead (only new games see those).
                </>
              ) : (
                <>
                  Zones go into MAP.HSQ: a new game starts with them, a save brings its own. Open a save above to paint its zones instead.
                </>
              )
            ) : tool === "height" ? (
              "Height changes MAP.HSQ (the globe's and the map's shading)."
            ) : (
              "Spice fields change MAP2.HSQ: SEE SPICE DENSITY, and which place a cell's spice goes to."
            )}{" "}
            Export or ▶ use when done.
          </div>
        </Panel>
      )}

      {withSave && showPlaces && withSave.places.length > 0 && (
        <Panel title={`Places in ${save!.name}`}>
          <div style={{ maxHeight: 220, overflow: "auto" }}>
            <table className="small" style={{ borderCollapse: "collapse", width: "100%" }}>
              <thead>
                <tr className="muted">
                  <th style={{ textAlign: "left" }}>place</th>
                  <th>kind</th>
                  <th>where</th>
                  <th>field</th>
                  <th>density</th>
                </tr>
              </thead>
              <tbody>
                {withSave.places.map((p) => (
                  <tr key={p.n} style={{ cursor: "pointer", background: picked === p.cell ? "rgba(255,64,255,0.15)" : undefined }} onClick={() => goTo(p.cell)}>
                    <td>{p.name}</td>
                    <td className="muted">{KIND_NAMES(p.kind)}</td>
                    <td className="muted">{degrees(p.lon, p.lat)}</td>
                    <td>
                      {p.field > 0 && <span className="swatch" style={{ background: css(fieldColour(p.field)), width: 8, height: 8, display: "inline-block", marginRight: 3 }} />}
                      {p.field || "–"}
                    </td>
                    <td>{p.field ? p.density : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </div>
  );
}
