/**
 * The Play tab's map screen (SEE DUNE MAP) and globe, as in the game: the
 * pictures from game/globeScreen.ts, the command panel with the map's or
 * the globe's buttons, the menus DS:0x20F2 / 0x204A, and the game's timing
 * (its 200.299 Hz timer: the globe redrawn a row a tick and turned a
 * column a pass, the box over the map gone after 1000 ticks, the results'
 * bars growing every 12).
 *
 * Map: the compass scrolls (held, it repeats), its centre comes back to
 * you, the globe button opens the globe facing the map's centre. Globe:
 * the buttons round the globe button tilt and turn it, its middle turns it
 * back to you; a click on the planet opens the map there; EXIT GLOBE turns
 * back and opens the map where you are; SEE RESULTS / STANDARD VISION.
 * The troops stand, work and walk on the map (loc_06715, their figures
 * stepped by the map's frame task every 15 ticks). SEE SPICE DENSITY opens
 * its window over the map (engine/density.ts): the compass scrolls its
 * view, a click on its caption shows TROOP OCCUPATION instead, a click on
 * a place in it closes it and centres the map there, its title bar drags
 * it, the box in its corner closes it. FIND PROSPECTORS centres the map on
 * troop 3 and, when Paul reaches it, picks it as CONTACT FREMEN TROOPS /
 * GIVE ORDERS TO TROOP do (engine/troopTalk.ts): a marker blinks on its
 * figure, its leader talks in a box over the map (ASK FOR MORE INFORMATION
 * goes on, NEXT TROOP picks the next one, CUT CONTACT / Cancel let go).
 * The orders (engine/troopOrders.ts): the occupation menus, GO & SEARCH FOR
 * EQUIPMENT, ESPIONAGE, MODIFY EQUIPMENT (two panels, a click moves an
 * item, Done), MOVE TROOP / CHANGE DESTINATION (the density window opens
 * under the leader's box with "Show me where…", the troop marked in it
 * with its dotted route; a place clicked sends it, the prospectors take
 * three). The leader answers each in his box. What isn't rebuilt goes to
 * the Play tab, which says so.
 */
import { STATION_FIGURE } from "../engine/stationLayout";
import { useEffect, useMemo, useRef, useState } from "react";
import type { RGB, SpriteFile } from "../codecs/sprite";
import { hsqDecompress } from "../codecs/compression";
import type { GameMemory } from "../engine/memory";
import { mapPosition, type WorldMap } from "../engine/travel";
import { composeOverlay, invertOutline, overlayBases, WIDE_H, WIDE_S, WIDE_W, WideMap, wideScroll } from "../game/mapWide";
import { MapZoomBar, stepZoom, useMapZoom } from "./MapZoomBar";
import {
  GLOBE_CONTROLS,
  GLOBE_HOVER_MENU,
  globeButton,
  globeMenu,
  globePick,
  MAP_CONTROLS,
  MAP_INFO_STRING,
  MAP_INFO_TICKS,
  mapInfoCodes,
  mapMarkers,
  mapMenu,
  mapViewAt,
  type MapView,
  markerAt,
  onGlobe,
  RESULT_BAR_TICKS,
  resultCodes,
  scrollMapView,
  seeResults,
  titleCodes,
} from "../engine/globe";
import { HEAD_UP, type MenuEntry } from "../engine/panel";
import {
  clampDensityWindow,
  DENSITY_SIZE,
  DENSITY_TITLE,
  densityPart,
  densityShade,
  type DensityWindow,
  NO_TROOPS,
  nearestPlace,
  OCCUPATION_TITLE,
  openDensity,
  placeCaption,
  placeNameCodes,
  placeTypeCode,
  regionsWon,
  scrollDensity,
} from "../engine/density";
import { MAP_TASK_TICKS, troopMarkers } from "../engine/mapTroops";
import { troopFace, troopLook, type LocationRec } from "../engine/world";
import { clampMapView, MAP_SCROLL, mapScreenPos } from "../engine/globe";
import { GameTablat, GlobeView, MAP_VIEW } from "../game/globeRender";
import {
  type DensityCaption,
  drawDensityWindow,
  drawMapInfo,
  drawMapScreen,
  GAME_TICK_HZ,
  GlobeScreen,
  globePalette,
  drawTroopTalk,
  drawEquipmentPanels,
  type EquipmentView,
  MapFigures,
  printCodes,
  SheetArt,
  VIEW_H,
  VIEW_W,
  viewRgba,
  xorLegendBox,
  xorOutline,
  BOX_STEP_TICKS,
  BOX_STEPS,
  drawPlaceBox,
  growingBox,
  drawTroopBox,
} from "../game/globeScreen";
import { PANEL_HEAD_TOP, type PanelArt, type PanelHit } from "../game/panelRender";
import type { GameFont } from "../codecs/font";
import { PlayPanel, wrapText, type CloseUpImage, type MenuItem } from "./PlayScreen";
import { gameCodes } from "../codecs/font";
import type { Ctx } from "../engine/lines";
import { clearOrdersFromRoom, orderedFromRoom, takeOrdersPick } from "../engine/roomTroops";
import type { GameAudio } from "../audio/gameAudio";
import type { CloseUps } from "./PlayScreen";
import type { PhraseOf } from "./useLineVoice";
import { useLeaderFrames, useMapVoice, useVoiceMouth } from "./useMapVoice";
import { STR_TROOP_NONE, troopBoxCodes, troopBoxShows, troopBoxView } from "../engine/troopBox";
import type { Strings } from "../engine/text";
import { nearestSpot, PLACE_CLICK_RANGE, placeBoxView, placeMenu, type PlaceSpot, STR_BATTLE, STR_EQUIPMENT, STR_NO_WINDTRAP, STR_WATER } from "../engine/placeBox";
import {
  askMore,
  contactPick,
  contactTroop,
  endContact,
  equipmentLayout,
  findProspectors,
  MARKER_FAR,
  MARKER_NEAR,
  NO_EQUIPMENT,
  nextTroop,
  powers,
  PROSPECTORS,
  talkBox,
  type TroopContact,
  troopDs,
  troopMenu,
} from "../engine/troopTalk";
import {
  addDestination,
  clearRoute,
  closeEquipment,
  type DestinationPick,
  equipmentPanels,
  equipmentRanges,
  type EquipmentSwap,
  giveBack,
  itemAt,
  jobFor,
  type JobOrder,
  type MoveResult,
  moveMenu,
  occupationMenu,
  openEquipment,
  type OrderAnswer,
  orderMove,
  PROSPECTOR_ROUTE,
  searchForEquipment,
  setJob,
  spy,
  startMove,
  takeFrom,
} from "../engine/troopOrders";
import { SpiceStats } from "./SpiceStats";
import { mapInfo, type MapInfoOptions } from "../engine/mapInfo";
import { MapInfoLayer, useInfoSettings } from "./MapInfoLayer";

export type GameScreen = "room" | "map" | "globe";

/** What the two screens are drawn from: ONMAP.HSQ, FRESK.HSQ, GLOBDATA.HSQ, and PERS.HSQ's colours (the globe's cursor). */
export interface GlobeAssets {
  onmap: SheetArt;
  fresk: SheetArt;
  icones: SheetArt;
  globdata: Uint8Array;
  pers: Map<number, RGB> | null;
  tall: GameFont;
  small: GameFont | null;
  /** MAP2.HSQ (every cell's spice field), for SEE SPICE DENSITY; null when it isn't there */
  map2: Uint8Array | null;
}

/** Loads the screens' files once (null while loading, "missing" when a file isn't there). */
export function useGlobeAssets(
  sheet: (name: string) => Promise<SpriteFile | null>,
  bytes: (name: string) => Promise<Uint8Array | null>,
  panel: { icones: SpriteFile; tall: GameFont; small: GameFont | null } | null,
): GlobeAssets | null | { missing: string[] } {
  const [out, setOut] = useState<GlobeAssets | null | { missing: string[] }>(null);
  useEffect(() => {
    if (!panel) return;
    let live = true;
    (async () => {
      const [onmap, fresk, pers, gd, m2] = await Promise.all([sheet("ONMAP.HSQ"), sheet("FRESK.HSQ"), sheet("PERS.HSQ"), bytes("GLOBDATA.HSQ"), bytes("MAP2.HSQ")]);
      if (!live) return;
      const missing = [!onmap && "ONMAP.HSQ", !fresk && "FRESK.HSQ", !gd && "GLOBDATA.HSQ"].filter((m): m is string => !!m);
      if (missing.length || !onmap || !fresk || !gd) return setOut({ missing });
      try {
        setOut({
          onmap: new SheetArt(onmap),
          fresk: new SheetArt(fresk),
          icones: new SheetArt(panel.icones),
          globdata: hsqDecompress(gd),
          pers: pers?.palette ?? null,
          tall: panel.tall,
          small: panel.small,
          map2: (() => {
            try {
              return m2 ? hsqDecompress(m2) : null;
            } catch {
              return null;
            }
          })(),
        });
      } catch {
        setOut({ missing: ["GLOBDATA.HSQ"] });
      }
    })();
    return () => {
      live = false;
    };
  }, [sheet, bytes, panel]);
  return out;
}

const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;

export interface PlayGlobeProps {
  screen: "map" | "globe";
  setScreen: (s: GameScreen) => void;
  mem: GameMemory;
  /** the save changed (a bump of the Play tab's revision) */
  rev: number;
  map: WorldMap;
  tablat: Uint8Array;
  assets: GlobeAssets;
  panelArt: PanelArt;
  /** the colours of the room you came from, and the throne room's (the panel's band) */
  scenePal: Map<number, RGB> | null;
  porPal: Map<number, RGB> | null;
  strItem: (e: MenuEntry, run: () => void) => MenuItem;
  /** a menu of the Play tab's in place of these screens' own (LOAD GAME, SAVE GAME, EXIT GAME) */
  menu?: MenuItem[] | null;
  /** a COMMAND string's bytes (null when COMMAND isn't loaded) */
  raw: (str: number) => ArrayLike<number> | null;
  lang: number;
  /** menu lines these screens don't do themselves */
  onCommand: (e: MenuEntry) => void;
  /** SEE RESULTS wrote its figures into the save */
  onChange: () => void;
  /** show the box over the map (opened from the menu, not coming back from the globe) */
  infoBox: boolean;
  /**
   * A talk context for the troop leader's lines (null without CONDIT /
   * PHRASE): their text made with `numbers`, the COMMAND strings whose
   * number the game rewrote for the line.
   */
  talk?: (numbers: ReadonlyMap<number, number>) => Ctx | null;
  /** the leader's voice: where it plays, his talking frames and a line's phrase (none: he's silent) */
  audio?: GameAudio;
  closeUps?: CloseUps;
  phraseOf?: PhraseOf;
  /**
   * the troop leaders' close-ups at rest, by look (0x0E–0x10: FRM1–FRM3; his
   * face goes in the box's square): the contacted troop's, as the game picks
   * it (loc_07A96 seats him as leader 0, loc_09123: 0x0E + troop id % 3)
   */
  leaderFaces?: Partial<Record<number, CloseUpImage>>;
  active: boolean;
  disabled?: boolean;
  /** ours: what the info layer shows besides the save (the quests up, the botanists' camp) */
  info?: MapInfoOptions;
}

interface Script {
  gen: Generator<number>;
  wait: number;
  then?: () => void;
}

/** Two generators one after the other. */
function* chain(...gens: Generator<number>[]): Generator<number> {
  for (const g of gens) yield* g;
}

/** A pause of `n` ticks. */
function* pause(n: number): Generator<number> {
  yield n;
}

/** An order being given (its own menu replaces the troop's). */
type Order =
  /** CHANGE / SELECT TROOP OCCUPATION: the menu by its line of work */
  | { kind: "occupation"; menu: MenuEntry[] }
  /** MOVE TROOP / CHANGE DESTINATION: a place picked in the density window */
  | { kind: "move"; pick: DestinationPick; prompt: number }
  /** MODIFY EQUIPMENT: the two rows */
  | { kind: "equipment"; swap: EquipmentSwap };

export function PlayGlobe(props: PlayGlobeProps) {
  const { mem, map, assets, screen } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const tab = useMemo(() => new GameTablat(props.tablat), [props.tablat]);
  /** DS:0x197C / 0x197E */
  const [view, setView] = useState<MapView>(() => mapViewAt(mem));
  /** ours: the map sharper and wider (game/mapWide.ts), null = the game's picture */
  const [zoom, setZoom] = useMapZoom();
  const [hoverName, setHoverName] = useState<string | null>(null);
  /** SEE SPICE DENSITY's window (DS:0x46EB & 0x40), and what the pointer is on in it */
  const [density, setDensity] = useState<DensityWindow | null>(null);
  const [dHover, setDHover] = useState<{ place: LocationRec | null; strip: boolean; shade: number | null }>({ place: null, strip: false, shade: null });
  /** the title bar held (loc_05978): where the outline is and where it was grabbed */
  const [drag, setDrag] = useState<{ x: number; y: number; gx: number; gy: number } | null>(null);
  /** the map's cells changed (a region given back) */
  const [cellsRev, setCellsRev] = useState(0);
  const [overGlobe, setOverGlobe] = useState(false);
  /** DS:0x1954: the troop picked on the map and what its leader said */
  const [contact, setContact] = useState<TroopContact | null>(null);
  /** the strings the game rewrote for the leader's line (loc_032C7) */
  const numbers = useRef(new Map<number, number>());
  /** DS:0x18E9: the box stays where it was when the figure isn't on the map */
  const boxAt = useRef({ y0: 5 });
  /** the order being given to the picked troop */
  const [order, setOrder] = useState<Order | null>(null);
  /** loc_08770: sent off (moving, searching, spying): the map's menu is back, the troop still marked, its leader's box up */
  const [released, setReleased] = useState(false);
  /** the leader's answer drawn over the density window (it stays open after a move order) */
  const [boxOver, setBoxOver] = useState(false);
  /** DS:0x46F8: the place whose box is up (loc_05FB0; engine/placeBox.ts) */
  const [placeShown, setPlaceShown] = useState<number | null>(null);
  /**
   * DS:0x46FA: the troop whose box is up (loc_078BC; engine/troopBox.ts):
   * a right click puts it up as the game does (pinned), the pointer over a
   * figure shows it while it's there (ours).
   */
  const [troopShown, setTroopShown] = useState<{ troop: number; pinned: boolean } | null>(null);
  /** ours: the figure just clicked shows no box until the pointer leaves it */
  const hoverBlocked = useRef<number | null>(null);
  useEffect(() => {
    if (screen !== "map") setTroopShown(null);
  }, [screen]);
  /** what the rebuild leaves out of the last order (shown under the map) */
  const [orderNote, setOrderNote] = useState<{ done: string[]; missing: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  /** ours: the info layer over the map, and the pointer over the picture for its card */
  const [infoSettings, setInfoSettings] = useInfoSettings();
  const [hoverPt, setHoverPt] = useState<{ x: number; y: number } | null>(null);
  const [, setFrame] = useState(0);
  const repaint = () => setFrame((f) => f + 1);

  // the timer's state, read by the frame loop (refs: it runs outside React)
  const st = useRef({ info: props.infoBox ? MAP_INFO_TICKS : 0, barClock: 0, taskClock: 0, script: null as Script | null, dirty: true });
  const globeRef = useRef<GlobeScreen | null>(null);

  const mapPal = useMemo(() => globePalette({ por: props.porPal, pers: assets.pers, scene: props.scenePal, onmap: assets.onmap.file.palette }), [props.porPal, props.scenePal, assets]);
  // the info layer's labels and card in the game's fonts, icons and colours
  const cardArt = useMemo(() => (assets.small ? { onmap: assets.onmap, small: assets.small, tall: assets.tall, pal: mapPal } : null), [assets, mapPal]);
  const globePal = useMemo(() => globePalette({ por: props.porPal, pers: assets.pers, scene: props.scenePal, onmap: assets.onmap.file.palette, fresk: assets.fresk.file.palette }), [props.porPal, props.scenePal, assets]);

  // the map screen's picture (fb1) for this view; the box goes on the screen over it
  const mapArt = useMemo(() => ({ onmap: assets.onmap, icones: assets.icones }), [assets]);
  const markers = useMemo(() => mapMarkers(mem, map, view), [mem, map, view, props.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const info = useMemo(() => mapInfo(mem, map, props.info), [mem, map, props.rev, props.info, cellsRev]); // eslint-disable-line react-hooks/exhaustive-deps
  const mapFb = useMemo(() => {
    const fb = new Uint8Array(VIEW_W * VIEW_H);
    drawMapScreen(fb, mapArt, map.cells, tab, view, markers);
    return fb;
  }, [mapArt, map, tab, view, markers, cellsRev]); // eslint-disable-line react-hooks/exhaustive-deps
  // ours: the wider map (its places and you in its units, and its ground, green and markers drawn)
  const wideMap = useMemo(() => (screen === "map" && zoom ? new WideMap(map, view, zoom) : null), [screen, zoom, map, view]);
  const wideMarkers = useMemo(() => (wideMap ? wideMap.markers(mem) : []), [wideMap, mem, props.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const wideBase = useMemo(() => {
    if (!wideMap) return null;
    const rgba = wideMap.terrain(mapPal);
    wideMap.green(rgba, assets.onmap, mapPal);
    wideMap.drawMarkers(rgba, wideMarkers, mapArt, mapPal);
    return rgba;
  }, [wideMap, wideMarkers, mapPal, mapArt, assets, cellsRev]); // eslint-disable-line react-hooks/exhaustive-deps
  // loc_06715: the troops' figures, put up again with the map
  const figures = useMemo(() => {
    const spots = (wideMap ? wideMarkers : markers).filter((m) => m.place).map((m) => ({ place: m.place!, x: m.x, y: m.y }));
    return new MapFigures(assets.onmap, wideMap ? troopMarkers(mem, map, view, spots, undefined, wideMap.proj) : troopMarkers(mem, map, view, spots));
  }, [assets, mem, map, view, markers, wideMap, wideMarkers]);
  /** The troops' figures for a view (to pick a troop right after the map moved). */
  const figuresFor = (v: MapView) => {
    const w = wideMap ? new WideMap(map, v, wideMap.zoom) : null;
    const spots = (w ? w.markers(mem) : mapMarkers(mem, map, v))
      .filter((m) => m.place)
      .map((m) => ({ place: m.place!, x: m.x, y: m.y }));
    return w ? troopMarkers(mem, map, v, spots, undefined, w.proj) : troopMarkers(mem, map, v, spots);
  };
  /** Where each troop's figure is centred, on the game's screen (for tests: "id:x,y"). */
  const figureSpots = () =>
    figures.list
      .map((f) => {
        const s = assets.onmap.size(f.sprite) ?? { w: 0, h: 0 };
        const k = wideMap ? wideMap.m / WIDE_S : 1;
        return `${mem.u8(f.troop)}:${Math.floor((f.x + s.w / 2) * k)},${Math.floor((f.y + s.h / 2) * k)}`;
      })
      .join(" ");
  /** A click on the game's screen where the map's markers and figures are (units on the wider map). */
  const mapPoint = (x: number, y: number) => (wideMap ? wideMap.unitsAt(x, y) : { x, y });
  /** DS:0xA5C0: the places drawn and where on the game's screen (loc_05E6D looks among them) */
  const placeSpots = useMemo((): PlaceSpot[] => {
    if (wideMap)
      return wideMarkers.filter((m) => m.place).map((m) => ({ place: m.place!, x: Math.floor((m.x * wideMap.m) / WIDE_S), y: Math.floor((m.y * wideMap.m) / WIDE_S) }));
    return markers.filter((m) => m.place).map((m) => ({ place: m.place!, x: m.x, y: m.y }));
  }, [wideMap, wideMarkers, markers]);
  // loc_0697C: the marker over the picked troop (0x1916, slower, out of reach)
  useEffect(() => {
    figures.setMarker(contact ? contact.troop : null, contact ? (contact.far ? MARKER_FAR : MARKER_NEAR) : null);
    st.current.dirty = true;
  }, [figures, contact]);
  /** the places drawn in the window (loc_05E6D looks among them), from the last picture */
  const windowPlaces = useRef<ReturnType<typeof drawDensityWindow>>([]);
  const raw = (code: number) => {
    const b = props.raw(code);
    return b ? printCodes(b) : [];
  };
  /** the COMMAND strings, for the codes of the troop's box (format_interpolated_string) */
  const commandStrings = useMemo((): Strings => {
    const entries: { raw: Uint8Array }[] = [];
    for (let n = 1; n <= 0x200; n++) {
      const b = props.raw(n);
      entries.push({ raw: b ? Uint8Array.from(b) : new Uint8Array([0xff]) });
    }
    return { command: { entries } };
  }, [props.raw]);
  const text = (codes: number[]) => String.fromCharCode(...codes.filter((c) => c >= 0x20 && c < 0x7f)).trim();
  const infoCodes = useMemo(() => {
    const r = props.raw(MAP_INFO_STRING);
    return r ? mapInfoCodes(mem, printCodes(r)) : null;
  }, [props.raw, mem, props.rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const you = () => mapPosition(mem);
  /** loc_0B8C6: the globe facing the map's centre. */
  const openGlobe = () => {
    closeDensity();
    const gv = new GlobeView(tab);
    gv.face(view.lon, view.lat);
    const gs = new GlobeScreen({ fresk: assets.fresk, icones: assets.icones, tall: assets.tall, small: assets.small }, assets.globdata, map.cells, gv, you);
    gs.open();
    globeRef.current = gs;
    st.current.script = null;
    st.current.barClock = 0;
    props.setScreen("globe");
    st.current.dirty = true;
    repaint();
  };
  // a globe that's there when the screen is (the Play tab may open it straight away)
  if (screen === "globe" && !globeRef.current) {
    const gv = new GlobeView(tab);
    gv.face(view.lon, view.lat);
    globeRef.current = new GlobeScreen({ fresk: assets.fresk, icones: assets.icones, tall: assets.tall, small: assets.small }, assets.globdata, map.cells, gv, you);
    globeRef.current.open();
  }

  /** Run a scripted part at the game's pace, then `then`. */
  const run = (gen: Generator<number>, then?: () => void) => {
    const r = gen.next();
    st.current.dirty = true;
    if (r.done) {
      then?.();
      repaint();
      return;
    }
    st.current.script = { gen, wait: r.value, then };
    setBusy(true);
    repaint();
  };

  /** Leave the globe for the map at `v` (after the zoom). */
  const toMap = (v: MapView) => {
    setView(v);
    st.current.info = 0;
    globeRef.current = null;
    props.setScreen("map");
    st.current.dirty = true;
  };

  // The frame loop: the game's ticks since the last frame.
  useEffect(() => {
    if (!props.active) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const frame = (now: number) => {
      acc += ((now - last) * GAME_TICK_HZ) / 1000;
      last = now;
      let n = Math.floor(acc);
      acc -= n;
      n = Math.min(n, 2000);
      const s = st.current;
      const gs = globeRef.current;
      for (let i = 0; i < n; i++) {
        if (s.script) {
          if (--s.script.wait > 0) continue;
          const r = s.script.gen.next();
          s.dirty = true;
          if (r.done) {
            const then = s.script.then;
            s.script = null;
            setBusy(false);
            then?.();
          } else s.script.wait = r.value;
          continue;
        }
        if (gs && screenRef.current === "globe") {
          if (gs.tick()) s.dirty = true;
          if (gs.bars && ++s.barClock >= RESULT_BAR_TICKS) {
            s.barClock = 0;
            if (gs.barsTick()) s.dirty = true;
          }
        } else {
          if (s.info > 0 && --s.info === 0) s.dirty = true;
          const o = opening.current;
          if (o.step < BOX_STEPS && ++o.clock >= BOX_STEP_TICKS) {
            o.clock = 0;
            o.step++;
            s.dirty = true;
          }
          // loc_06B34 every 15 ticks; the figures on every fourth run
          if (++s.taskClock >= MAP_TASK_TICKS) {
            s.taskClock = 0;
            if (figuresRef.current.tick()) s.dirty = true;
          }
        }
      }
      if (s.dirty) {
        s.dirty = false;
        paintRef.current();
        setFrame((f) => f + 1);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [props.active]);

  // a place's box (loc_05EE4 / loc_0600E) by its marker, and its menu (loc_05FB0)
  const placeSpot = screen === "map" && placeShown !== null ? (placeSpots.find((p) => p.place.ds === placeShown) ?? null) : null;
  const placeView = placeSpot ? placeBoxView(mem, placeSpot, (sp) => assets.onmap.size(sp)) : null;
  const placeEntries = placeSpot ? placeMenu(mem, placeSpot.place.ds) : null;
  // loc_05F6C: it opens out of the place's marker (on the game's own screen)
  const opening = useRef({ ds: null as number | null, step: BOX_STEPS, clock: 0 });
  const boxDs = placeSpot?.place.ds ?? null;
  if (opening.current.ds !== boxDs) opening.current = { ds: boxDs, step: boxDs === null || wideMap ? BOX_STEPS : 0, clock: 0 };
  const placeText = () =>
    placeView && {
      type: raw(placeView.type.str),
      name: placeNameCodes(mem, placeView.place, raw),
      water: raw(STR_WATER),
      noWindtrap: raw(STR_NO_WINDTRAP),
      battle: raw(STR_BATTLE),
      equipment: raw(STR_EQUIPMENT),
      none: raw(NO_EQUIPMENT),
    };
  // the leader's box: placed by his troop's figure, his line cut to the text's width
  const prompt = order?.kind === "move" ? order.prompt : null;
  // his voice (loc_09EFD), his mouth in the box moving with it
  const leaderVoice = useMapVoice(props.audio, mem, screen === "map" && props.active, { line: contact?.line ?? null, prompt }, props.phraseOf);
  // his face by his troop (loc_07A96 seats him as leader 0, loc_09123: 0x0E + troop id % 3)
  const leaderLook = contact ? (mem.u8(0x2a) === 0xc8 ? 0x0f : troopLook(contact.id)) : null;
  const leaderTalk = useLeaderFrames(props.closeUps, leaderLook, screen === "map", contact && mem.u8(0x2a) !== 0xc8 ? troopFace(contact.id) : 1);
  const leaderFace = leaderLook !== null ? leaderTalk?.[0] ?? props.leaderFaces?.[leaderLook] ?? null : null;
  const leaderMouth = useVoiceMouth(leaderVoice, leaderTalk?.length ?? 0, () => {
    st.current.dirty = true;
  });
  /** the face in his box: the talking frame while he speaks, else at rest */
  const faceNow = (leaderMouth >= 0 && leaderTalk?.[leaderMouth]) || leaderFace;
  const talkView = (() => {
    if (screen !== "map" || !contact || (!prompt && !contact.line?.text)) return null;
    // with the density window open: under it while a destination is picked, over it after an answer
    if (density && !prompt && !boxOver) return null;
    const f = figures.figureOf(contact.troop);
    const box = talkBox(f ? (wideMap ? wideMap.gameY(f.y) : f.y) : null, boxAt.current);
    boxAt.current = { y0: box.y0 };
    if (prompt) {
      // loc_080DF: the words cleared, the prompt lower down when the box is low (y ≥ 0x32), 0x19 high
      const at = { y: box.text.y >= 0x32 ? box.text.y + 0x26 : box.text.y, height: 0x19 };
      const lines = talkLines(assets.tall, raw(prompt), box.text.width).slice(0, Math.floor(at.height / 10));
      return { box, lines, equipment: null, none: raw(NO_EQUIPMENT), at };
    }
    const lines = talkLines(assets.tall, gameCodes(contact.line?.text ?? ""), box.text.width).slice(0, Math.floor(box.text.height / 10));
    const e = box.equipment;
    const equipment = contact.equipment ? (equipmentLayout(contact.equipment, (sp) => assets.onmap.size(sp), e.x, e.y, e.bottom) ?? []) : null;
    return { box, lines, equipment, none: raw(NO_EQUIPMENT) };
  })();
  // a troop's box (loc_078BC / loc_078E9) by its figure's corner, on the game's screen
  const troopBox = (() => {
    if (screen !== "map" || !troopShown || density || placeView || order) return null;
    const f = figures.figureOf(troopShown.troop);
    if (!f) return null;
    const k = wideMap ? wideMap.m / WIDE_S : 1;
    const { view: v, vars } = troopBoxView(mem, troopShown.troop, Math.floor(f.x * k), Math.floor(f.y * k), (sp) => assets.onmap.size(sp));
    const texts = v.lines.map((l) => (l.place ? placeNameCodes(mem, { ds: v.placeDs } as LocationRec, raw) : troopBoxCodes(l.str, vars, commandStrings)));
    return { view: v, texts, none: raw(STR_TROOP_NONE), pinned: troopShown.pinned };
  })();
  // MODIFY EQUIPMENT: the panels round the box, and where each item is for the clicks (loc_07E3D)
  const equipView = (() => {
    if (order?.kind !== "equipment" || !talkView) return null;
    const box = talkView.box;
    const panels = equipmentPanels(box);
    const size = (sp: number) => assets.onmap.size(sp);
    const width = (sp: number) => assets.onmap.size(sp)?.w ?? 0;
    const e = box.equipment;
    const v: EquipmentView = {
      panels,
      troop: equipmentLayout(order.swap.troop, size, e.x, e.y, e.bottom),
      troopAt: { x: e.x, y: e.y },
      place: equipmentLayout(order.swap.place, size, panels.row.x, panels.row.y, panels.row.bottom),
      label: raw(0x6f),
      none: raw(NO_EQUIPMENT),
    };
    return { ...v, troopRanges: equipmentRanges(order.swap.troop, width, e.x), placeRanges: equipmentRanges(order.swap.place, width, panels.row.x) };
  })();
  /** loc_0813E: the prospectors' route is the places picked (DS:0x4718), kept from their last order (ours: DS:0x11D3 until then) */
  const routeOf = (t: number): readonly number[] | null => {
    if (t !== troopDs(PROSPECTORS)) return null;
    if (order?.kind === "move") return order.pick.route;
    return [0, 2, 4].map((k) => (mem.has(PROSPECTOR_ROUTE + k, 2) ? mem.u16(PROSPECTOR_ROUTE + k) : 0));
  };
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const figuresRef = useRef(figures);
  figuresRef.current = figures;
  /** the picture last put on the screen (entry 44 reads the colour under the pointer from it) */
  const shown = useRef<Uint8Array | null>(null);
  const paintRef = useRef(() => {});
  paintRef.current = () => {
    const c = canvas.current;
    if (!c) return;
    let fb: Uint8Array;
    let pal: Map<number, RGB>;
    const gs = globeRef.current;
    if (screen === "globe" && gs) {
      fb = gs.screen;
      pal = globePal;
    } else {
      // the boxes over the map, in the order the game puts them up
      const boxes = (fb: Uint8Array) => {
        const windowUp = !!(density && assets.map2);
        if (talkView && !(windowUp && boxOver)) drawTroopTalk(fb, assets.onmap, assets.tall, talkView);
        if (density && assets.map2) {
          const troop = contact ? { t: contact.troop, route: routeOf(contact.troop) } : undefined;
          windowPlaces.current = drawDensityWindow(fb, { ...mapArt, small: assets.small, map2: assets.map2 }, tab, mem, map, density, wideMap ? wideMap.view : view, caption(), troop, wideMap?.k ?? 1);
          c.dataset.windowPlaces = windowPlaces.current.map((m) => `${m.x},${m.y}`).join(" ");
          if (dHover.shade !== null && density.mode === "spice" && !dHover.place) xorLegendBox(fb, density, dHover.shade);
          if (drag) xorOutline(fb, drag.x, drag.y, DENSITY_SIZE.w, DENSITY_SIZE.h);
        }
        if (talkView && windowUp && boxOver) drawTroopTalk(fb, assets.onmap, assets.tall, talkView);
        if (equipView) drawEquipmentPanels(fb, assets.onmap, assets.tall, equipView);
        if (!talkView && !windowUp && st.current.info > 0 && infoCodes) drawMapInfo(fb, assets.tall, infoCodes);
        const pt = placeText();
        if (placeView && placeSpot && opening.current.step < BOX_STEPS) {
          const o = growingBox(placeSpot.x - 2, placeSpot.y - 2, placeView.rect, opening.current.step + 1);
          xorOutline(fb, o.x, o.y, o.w, o.h);
        } else if (placeView && pt) drawPlaceBox(fb, assets.onmap, assets.tall, assets.small, placeView, pt);
        if (troopBox) drawTroopBox(fb, assets.onmap, assets.small ?? assets.tall, troopBox.view, troopBox.texts, troopBox.none);
      };
      pal = mapPal;
      if (wideMap && wideBase) {
        // ours: the sharper, wider map; the boxes drawn by the game's routines and blown up over it
        const [a, b] = overlayBases();
        boxes(a);
        boxes(b);
        const rgba = wideBase.slice();
        wideMap.drawFigures(rgba, figures, assets.onmap, mapPal);
        composeOverlay(rgba, a, b, mapPal);
        if (drag && density) {
          const o = new Uint8Array(VIEW_W * VIEW_H);
          xorOutline(o, drag.x, drag.y, DENSITY_SIZE.w, DENSITY_SIZE.h);
          invertOutline(rgba, o, a, b);
        }
        shown.current = a;
        if (talkView && faceNow) {
          const under = density && !boxOver ? { x0: density.x, y0: density.y, x1: density.x + DENSITY_SIZE.w, y1: density.y + DENSITY_SIZE.h } : (troopBox?.view.rect ?? null);
          drawFace(rgba, faceNow, talkView.box.face, under, WIDE_S, leaderFace);
        }
        c.getContext("2d")!.putImageData(new ImageData(rgba, WIDE_W, WIDE_H), 0, 0);
        return;
      }
      fb = mapFb.slice();
      figures.draw(fb);
      boxes(fb);
    }
    shown.current = fb;
    const rgba = viewRgba(fb, pal);
    if (screen === "map" && talkView && faceNow) {
      // under the window, the face shows where the window leaves it
      const under = density && !boxOver ? { x0: density.x, y0: density.y, x1: density.x + DENSITY_SIZE.w, y1: density.y + DENSITY_SIZE.h } : (troopBox?.view.rect ?? null);
      drawFace(rgba, faceNow, talkView.box.face, under, 1, leaderFace);
    }
    c.getContext("2d")!.putImageData(new ImageData(rgba, VIEW_W, VIEW_H), 0, 0);
  };
  useEffect(() => {
    paintRef.current();
  });

  /** loc_05692 / loc_05746: what the caption strip says. */
  const caption = (): DensityCaption => {
    const l = dHover.place;
    if (l)
      return {
        kind: "place",
        type: raw(placeTypeCode(l.kind)),
        name: placeNameCodes(mem, l, raw),
        counts: placeCaption(mem, l).counts,
        noTroops: raw(NO_TROOPS),
      };
    return { kind: "title", codes: raw(density?.mode === "troops" ? OCCUPATION_TITLE : DENSITY_TITLE), inverted: dHover.strip };
  };
  /** loc_053F1: the menu line opens the window (or closes it when it's open). */
  const toggleDensity = () => {
    if (density) return closeDensity();
    if (!openWindow()) props.onCommand({ str: 0x64, cmd: "density" });
  };
  /** loc_0541F: the window opened on what the map's centre is on, SPICE DENSITY first. */
  const openWindow = () => {
    if (!assets.map2) return false;
    st.current.info = 0; // loc_05BEB: the box over the map goes
    setPlaceShown(null); // @0x5419: and a place's box
    setTroopShown(null);
    // loc_05584: regions whose fortresses have all fallen go back to the Fremen
    if (regionsWon(mem, map.cells, assets.map2).length) {
      setCellsRev((r) => r + 1);
      props.onChange();
    }
    setDensity(openDensity(wideMap ? wideMap.view : view, lastSpot.current));
    setDHover({ place: null, strip: false, shade: null });
    setBoxOver(false);
    return true;
  };
  /** DS:0x11C1 / 0x11C3 stay where the window was last put. */
  const lastSpot = useRef<{ x: number; y: number } | undefined>(undefined);
  const closeDensity = () => {
    if (density) lastSpot.current = { x: density.x, y: density.y };
    setDensity(null);
    setDrag(null);
    setDHover({ place: null, strip: false, shade: null });
  };

  // --- What the buttons and the menu do.
  const scroll = (dir: 0 | 1 | 2 | 3) => {
    st.current.info = 0; // loc_05BEB: the box goes on a scroll
    setPlaceShown(null); // the map drawn again without a place's box
    setTroopShown(null);
    // loc_08858: with the window open the compass moves its view (drawn again over the leader's box)
    if (density) {
      setDensity((d) => (d ? scrollDensity(d, MAP_SCROLL[dir]) : d));
      setBoxOver(false);
    } else {
      setView((v) => (zoom ? wideScroll(v, dir, zoom.k) : scrollMapView(v, dir)));
      // the map drawn again: a troop sent off keeps its marker, its leader's box goes
      if (released) setContact((c) => (c ? { ...c, line: null, equipment: null } : c));
    }
  };
  const globeCommand = (cmd: string) => {
    const gs = globeRef.current;
    if (!gs || st.current.script) return;
    if (globeButton(gs.view, cmd)) {
      gs.redraw();
      st.current.dirty = true;
      repaint();
    } else if (cmd === "home") run(gs.turnHome());
    else if (cmd === "exit" || cmd === "exitGlobe") run(chain(gs.turnHome(), gs.zoom(160, 79)), () => toMap(mapViewAt(mem)));
  };
  const seeTheResults = () => {
    const gs = globeRef.current;
    if (!gs || st.current.script) return;
    const r = seeResults(mem, map.cells);
    props.onChange();
    const raw = (s: number) => {
      const b = props.raw(s);
      return b ? printCodes(b) : [];
    };
    const texts = resultCodes(r, raw);
    for (const [k, v] of titleCodes(mem, raw, props.lang)) texts.set(k, v);
    for (const s of [0xc6, 0xc9, 0xcc, 0xaf, 0xb0]) texts.set(s, raw(s));
    st.current.barClock = 0;
    run(gs.openResults(r, texts));
  };
  const onHit = (h: PanelHit) => {
    if (props.disabled || st.current.script) return;
    if (screen === "map") {
      if (h.kind === "globe") openGlobe();
      else if (h.kind === "control") {
        if (h.id === "centre") {
          st.current.info = 0;
          setView(mapViewAt(mem));
        } else if (h.id === "up") scroll(0);
        else if (h.id === "right") scroll(1);
        else if (h.id === "down") scroll(2);
        else if (h.id === "left") scroll(3);
      }
    } else if (h.kind === "control") globeCommand(h.id);
  };
  /** loc_08685: pick troop `id` and let its leader speak (the box over the map and the density window go). */
  const pick = (id: number) => {
    const ctx = props.talk?.(numbers.current);
    if (!ctx) return props.onCommand({ str: 0x62, cmd: "contact" });
    st.current.info = 0;
    closeDensity();
    setPlaceShown(null);
    setTroopShown(null);
    const c = contactTroop(ctx, map, id, contact, numbers.current);
    if (!c && contact) endContact(ctx, contact);
    setContact(c);
    resetOrder();
    props.onChange();
  };
  /** loc_08751: let go of the troop (its talk ends, loc_07B58); the map's menu comes back. */
  const letGo = () => {
    resetOrder();
    if (!contact) return;
    const ctx = props.talk?.(numbers.current);
    if (ctx) endContact(ctx, contact);
    setContact(null);
    props.onChange();
  };
  const resetOrder = () => {
    setOrder(null);
    setReleased(false);
    setBoxOver(false);
    setOrderNote(null);
  };
  /** loc_0186B: back to the room (loc_05ADF lets the troop go, DS:0x46F3 = 0). */
  const backToRoom = () => {
    letGo();
    clearOrdersFromRoom(mem);
    props.setScreen("room");
  };
  /**
   * loc_08763 (the troop menu's last line, a click on the map away from the
   * troop): back to the room when a chief's GIVE ORDERS TO TROOP opened the
   * map, else loc_08770: the map's menu comes back, the troop still marked.
   */
  const ordersDone = () => {
    if (orderedFromRoom(mem)) return backToRoom();
    release();
  };
  // 0x5A03: the map opened by a chief's GIVE ORDERS TO TROOP picks his troop, on you, without the box (loc_05A1A)
  useEffect(() => {
    if (screen !== "map") return;
    const id = takeOrdersPick(mem);
    if (!id) return;
    st.current.info = 0;
    setView(mapViewAt(mem));
    pick(id);
  }, [screen, mem]); // eslint-disable-line react-hooks/exhaustive-deps

  // --- The orders (engine/troopOrders.ts).
  const ctxOf = () => props.talk?.(numbers.current) ?? null;
  /** loc_07BB9: the leader's answer in his box (the talk starts again from the top, [47BAh] = 0). */
  const answered = (a: OrderAnswer | null) => {
    if (!a?.line) return;
    setContact((c) => (c ? { ...c, line: a.line, numbers: a.numbers, equipment: null, next: 0 } : c));
    if (density) setBoxOver(true);
  };
  /** The troop set off: what the rebuild leaves out of its trip. */
  // what the troop did at once (arriving within its first 7 steps) and what isn't rebuilt
  const moved = (m: MoveResult | null) => {
    const done = m ? m.events.filter((e) => e.kind !== "settled").map((e) => e.text) : [];
    setOrderNote(m && (done.length || m.notes.length) ? { done, missing: m.notes } : null);
  };
  /** loc_08770: the troop sent off; the map's menu, its marker and its leader's box stay. */
  const release = () => {
    clearOrdersFromRoom(mem);
    setOrder(null);
    setReleased(true);
  };
  /** An order's Cancel (loc_0D2E2): its menu goes; a destination's window closes with it. */
  const cancelOrder = () => {
    if (order?.kind === "equipment") return equipmentDone();
    if (order?.kind === "move") closeDensity();
    setOrder(null);
  };
  /** Done (0x7D68): the row written back, the leader answers; no line, he talks from the top (loc_07DCE). */
  const equipmentDone = () => {
    const ctx = ctxOf();
    setOrder(null);
    if (!contact || !ctx || order?.kind !== "equipment") return;
    const a = closeEquipment(ctx, contact.troop, order.swap, numbers.current);
    if (a.line) answered(a);
    else setContact(askMore(ctx, map, { ...contact, next: 0 }, numbers.current));
    props.onChange();
  };
  /** loc_08214: go to the place(s) picked; the leader answers, and on a yes the troop sets off. */
  const goMove = (p: DestinationPick) => {
    const ctx = ctxOf();
    if (!ctx) return;
    const r = orderMove(ctx, map, p, numbers.current);
    props.onChange();
    if (!r) return cancelOrder();
    answered(r.answer);
    setBoxOver(true);
    if (r.answer.accepted) {
      moved(r.moved);
      release();
    } else setOrder(null);
  };
  /** loc_08256: a place clicked in the window while picking. */
  const pickPlace = (l: LocationRec) => {
    if (order?.kind !== "move") return;
    const r = addDestination(mem, order.pick, l.ds);
    if (!r) return;
    setOrder({ ...order, pick: r.pick });
    if (!r.go) return;
    // the prospectors' third place shows a moment (50 ticks) before they go
    if (r.pick.prospectors) run(pause(50), () => goMove(r.pick));
    else goMove(r.pick);
  };
  /** loc_07E97 / loc_07EB8: an item clicked in one of MODIFY EQUIPMENT's panels. */
  const equipmentClick = (x: number, y: number) => {
    if (order?.kind !== "equipment" || !equipView) return;
    const inside = (r: { x0: number; y0: number; x1: number; y1: number }) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;
    let next: EquipmentSwap | null = null;
    if (inside(equipView.panels.troop)) {
      const i = itemAt(equipView.troopRanges, x);
      if (i !== null) next = giveBack(order.swap, i);
    } else if (inside(equipView.panels.place)) {
      const i = itemAt(equipView.placeRanges, x);
      if (i !== null) next = takeFrom(order.swap, i);
    }
    if (next) setOrder({ kind: "equipment", swap: next });
  };
  /** loc_086CC (CONTACT FREMEN TROOPS / GIVE ORDERS TO TROOP) with the map at `v`. */
  const contactFrom = (v: MapView) => {
    let figs = figuresFor(v);
    const p = contactPick(mem, figs);
    if (p.centreOnYou) {
      // loc_086B9: the map on you, your place's first troop
      const y = mapViewAt(mem);
      setView(y);
      figs = figuresFor(y);
    }
    if (p.id) pick(p.id);
  };
  const runEntry = (e: MenuEntry) => {
    if (st.current.script) return;
    switch (e.cmd) {
      case "exitMaps":
        backToRoom();
        return;
      case "prospectors": {
        // loc_05B1E: the map on troop 3, then a contact if Paul reaches it
        const r = findProspectors(mem, !!density);
        const v = clampMapView(r.centre);
        st.current.info = 0;
        setView(v);
        if (r.contact) contactFrom(v);
        return;
      }
      case "contact":
      case "orders":
        contactFrom(view);
        return;
      case "askInfo": {
        // 0x7BED: the leader's next line (the equipment details, loc_07E97, aren't rebuilt)
        const ctx = props.talk?.(numbers.current);
        if (!contact || !ctx) return;
        setContact(askMore(ctx, map, contact, numbers.current));
        props.onChange();
        return;
      }
      case "nextTroop": {
        // loc_086FA: the next figure's troop by id; the same one again talks again
        if (!contact) return;
        const id = nextTroop(mem, figures.list, contact.id);
        if (!id) return;
        const ctx = props.talk?.(numbers.current);
        if (id === contact.id && ctx) {
          setContact(askMore(ctx, map, contact, numbers.current));
          props.onChange();
        } else pick(id);
        return;
      }
      case "noMoreOrders":
        // DS:0x210A's last line → loc_08763, DS:0x2122's NO MORE ORDERS → loc_08770
        if (contact && troopMenu(mem, map, contact.troop).some((x) => x.cmd === "askInfo")) ordersDone();
        else release();
        return;
      case "cancelTroop":
        letGo();
        return;
      case "flyThere":
      case "wormThere":
        // @0x50DB / @0x50EA: out of the map, off to the place (the Play tab's journey)
        setPlaceShown(null);
        props.onCommand(e);
        return;
      case "cancelPlace":
        // 0xD2E2: the map's menu back, loc_05F91 closes the box
        setPlaceShown(null);
        return;
      case "occupation":
      case "selectOccupation":
        // 0x69B3: the menu by its line of work
        if (contact) setOrder({ kind: "occupation", menu: occupationMenu(mem, contact.troop) });
        return;
      case "jobSpice":
      case "jobArmy":
      case "jobEcology":
      case "jobWindtrap":
      case "jobAttack": {
        // loc_06A89: the job, the leader's answer (a no puts the old one back); the menu closes
        const ctx = ctxOf();
        setOrder(null);
        if (!contact || !ctx) return;
        const cl = jobFor(mem, contact.troop, e.cmd as JobOrder);
        if (cl === null) return;
        answered(setJob(ctx, contact.troop, cl, numbers.current));
        props.onChange();
        return;
      }
      case "jobSearch": {
        const ctx = ctxOf();
        setOrder(null);
        if (!contact || !ctx) return;
        const r = searchForEquipment(ctx, map, contact.troop, numbers.current);
        answered(r.answer);
        if (r.kind === "sent") {
          moved(r.moved);
          release();
        }
        props.onChange();
        return;
      }
      case "jobEspionage": {
        const ctx = ctxOf();
        setOrder(null);
        if (!contact || !ctx) return;
        const r = spy(ctx, map, contact.troop, numbers.current);
        answered(r.move ?? r.job);
        if (r.moved) {
          moved(r.moved);
          release();
        }
        props.onChange();
        return;
      }
      case "cancelOrder":
        cancelOrder();
        return;
      case "equipment": {
        // 0x7CBB: the leader talks from the top, up to three times, until his report is up ([46F4h])
        const ctx = ctxOf();
        if (!contact || !ctx) return;
        let c = contact;
        if (!c.equipment) {
          c = { ...c, next: 0 };
          for (let i = 0; i < 3 && !c.equipment; i++) c = askMore(ctx, map, c, numbers.current);
        }
        setContact(c);
        setOrder({ kind: "equipment", swap: openEquipment(mem, c.troop) });
        props.onChange();
        return;
      }
      case "equipmentDone":
        equipmentDone();
        return;
      case "moveTroop":
      case "changeDestination": {
        // 0x8064: "Show me where you want me to go..." in his box, the density window over it
        if (!contact) return;
        if (!assets.map2) return props.onCommand(e);
        const m = startMove(mem, contact.troop);
        setContact((c) => (c ? { ...c, equipment: null } : c));
        setOrder({ kind: "move", pick: m.pick, prompt: m.prompt });
        openWindow();
        return;
      }
      case "addDestination":
        // 0x80C7: nothing more (the places are clicked)
        return;
      case "newDestinations":
        if (order?.kind === "move") setOrder({ ...order, pick: clearRoute(order.pick) });
        return;
      case "moveDone":
        if (order?.kind === "move") goMove(order.pick);
        return;
      case "exitGlobe":
        globeCommand("exit");
        return;
      case "results":
        seeTheResults();
        return;
      case "standard": {
        const gs = globeRef.current;
        if (gs) run(gs.closeResults());
        return;
      }
      case "seeArea":
        return;
      case "density":
        toggleDensity();
        return;
      default:
        props.onCommand(e);
    }
  };
  const gs = globeRef.current;
  const orderMenu: MenuEntry[] | null =
    order?.kind === "occupation" ? order.menu : order?.kind === "move" ? moveMenu(order.pick) : order?.kind === "equipment" ? [{ str: 0xa1, cmd: "equipmentDone" }] : null;
  const own = (): MenuItem[] =>
    screen === "map"
      ? (placeEntries ?? orderMenu ?? (contact && !released ? troopMenu(mem, map, contact.troop, orderedFromRoom(mem)) : mapMenu(mem))).map((e) => props.strItem(e, () => runEntry(e)))
      : overGlobe
        ? GLOBE_HOVER_MENU.map((e) => ({ ...props.strItem(e, () => {}), lit: true }))
        : globeMenu(!!gs?.results).map((e) => props.strItem(e, () => runEntry(e)));
  const items = props.menu ?? own();

  // the keys: arrows scroll the map / tilt and turn the globe, Esc leaves
  useEffect(() => {
    if (!props.active) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input,select,textarea")) return;
      const map: Record<string, number> = { ArrowUp: 0, ArrowRight: 1, ArrowDown: 2, ArrowLeft: 3 };
      const d = map[e.key];
      if (d !== undefined) {
        e.preventDefault();
        if (screen === "map") scroll(d as 0 | 1 | 2 | 3);
        else globeCommand(["tiltUp", "turnRight", "tiltDown", "turnLeft"][d]);
      } else if (e.key === "Escape") {
        e.preventDefault();
        if (screen === "map" && order) cancelOrder();
        else if (screen === "map" && troopShown?.pinned) setTroopShown(null);
        else if (screen === "map" && density) closeDensity();
        else if (screen === "map" && contact) letGo();
        else if (screen === "map") backToRoom();
        else globeCommand("exit");
      } else if (screen === "map" && (e.key === "+" || e.key === "=" || e.key === "-")) {
        // ours: "-" shows more of Dune, "+" less (down to the game's own picture)
        e.preventDefault();
        setZoom(stepZoom(zoom, e.key === "-" ? 1 : -1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * VIEW_W), y: Math.floor(((e.clientY - r.top) / r.height) * VIEW_H) };
  };
  const placeAt = (x: number, y: number) => {
    const p = mapPoint(x, y);
    return markerAt(wideMap ? wideMarkers : markers, p.x, p.y, (m) => (m.sheet === "STATION" ? STATION_FIGURE : (m.sheet === "ONMAP" ? assets.onmap : assets.icones).size(m.sprite)))?.place ?? null;
  };
  /** Ours: what a troop's figure is (its occupation, COMMAND 0x24 + job, and how many). */
  const troopAt = (x: number, y: number): string | null => {
    const p = mapPoint(x, y);
    const f = figures.at(p.x, p.y);
    if (!f) return null;
    const occ = mem.u8(f.troop + 3);
    const who = mem.u8(f.troop + 0x10) & 0x80 ? "Harkonnen troop" : occ & 0x80 ? "Fremen troop (not with you yet)" : "Fremen troop";
    const job = text(raw(0x24 + (occ & 0x0f)));
    const far = occ < 0x80 && !troopBoxShows(mem, map, f.troop) ? " · out of Paul's reach" : "";
    return `${who} ${mem.u8(f.troop)}${job ? ": " + job : ""}${occ & 0x40 ? " (on the move)" : ""} · population ${mem.u8(f.troop + 0x1a)}${far}`;
  };
  /**
   * loc_05C76: a click on the map. One of your troops' figures (loc_06946,
   * the last drawn first) is picked (loc_0872C: without Paul's powers only at
   * the place you're at; the troop picked already talks on, loc_07C02).
   * Near a place (loc_05E6D, under 0x14 away) its box opens (loc_05FB0),
   * the one up already closes; a click in the box does nothing (loc_07E97).
   * Elsewhere the box closes (loc_05F79), an open order's menu closes
   * (loc_0D2E2), or the troop picked is let go (loc_08763).
   */
  const mapClick = (x: number, y: number) => {
    if (placeView) {
      const r = placeView.rect;
      if (x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1) return;
    }
    if (troopBox?.pinned && inRect(troopBox.view.rect, x, y)) return;
    const p = mapPoint(x, y);
    const f = figures.at(p.x, p.y);
    // the box goes with a click (and stays away while the pointer is on the figure clicked)
    setTroopShown(null);
    hoverBlocked.current = f?.troop ?? null;
    if (f && mem.u8(f.troop + 3) < 0x80) {
      if (powers(mem) < 2 && mem.u16(f.troop + 4) !== mem.u16(0x114e)) return;
      const id = mem.u8(f.troop);
      const ctx = ctxOf();
      if (contact && contact.id === id && ctx) {
        setContact(askMore(ctx, map, contact, numbers.current));
        props.onChange();
      } else pick(id);
      return;
    }
    const near = nearestSpot(placeSpots, x, y);
    if (near && near.dist < PLACE_CLICK_RANGE && near.spot.place.ds !== placeShown) return openPlace(near.spot.place);
    setPlaceShown(null);
    if (order) return cancelOrder();
    if (contact && !released) ordersDone();
  };
  /**
   * loc_05FB0: a place's box. The density window closes (loc_058FA), the
   * troop picked is let go with its marker kept and its leader's box gone
   * (loc_07B36: loc_08770, loc_079DE), and the box and its menu come up.
   */
  const openPlace = (l: LocationRec) => {
    closeDensity();
    setTroopShown(null);
    if (contact) {
      release();
      setContact((c) => (c ? { ...c, line: null, equipment: null } : c));
    }
    setPlaceShown(l.ds);
  };
  /**
   * loc_05CE4: a right click on the map. With the place's box, the density
   * window or an order up, nothing; in the troop's box it closes
   * (loc_079DE); on a figure the same troop's box closes, another's comes
   * up (loc_07B36: the troop in contact let go, the place's box closed;
   * loc_078BC: only in Paul's reach); anywhere else nothing.
   */
  const mapRightClick = (x: number, y: number) => {
    if (screen !== "map" || props.disabled || st.current.script) return;
    st.current.info = 0; // loc_05BEB: the box over the map goes
    st.current.dirty = true;
    if (density || placeView || order) return;
    if (troopBox?.pinned && inRect(troopBox.view.rect, x, y)) return setTroopShown(null);
    const p = mapPoint(x, y);
    const f = figures.at(p.x, p.y);
    if (!f) return;
    if (troopShown?.troop === f.troop) {
      if (troopShown.pinned) return setTroopShown(null);
      // ours: the box shown by the pointer stays
      return setTroopShown({ troop: f.troop, pinned: true });
    }
    const shows = troopBoxShows(mem, map, f.troop);
    if (contact) {
      release();
      setContact((c) => (c ? { ...c, line: null, equipment: null } : c));
    }
    setPlaceShown(null);
    setTroopShown(shows ? { troop: f.troop, pinned: true } : null);
    if (shows) setHoverName(null);
  };
  /** Ours: the pointer over a troop's figure in Paul's reach shows its box (a box put up by a right click stays). */
  const troopHover = (x: number, y: number): boolean => {
    const p = mapPoint(x, y);
    const f = figures.at(p.x, p.y);
    if (hoverBlocked.current !== null && f?.troop !== hoverBlocked.current) hoverBlocked.current = null;
    if (troopShown?.pinned) return troopShown.troop === f?.troop;
    const free = !placeView && !order && !props.disabled && hoverBlocked.current === null;
    const t = f && free && troopBoxShows(mem, map, f.troop) ? f.troop : null;
    if (t === null) {
      if (troopShown) setTroopShown(null);
      return false;
    }
    if (troopShown?.troop !== t) {
      st.current.info = 0; // as the right click does (loc_05BEB)
      setTroopShown({ troop: t, pinned: false });
    }
    return true;
  };
  /** loc_05C32 / loc_05746: the pointer over the window. */
  const densityMove = (d: DensityWindow, x: number, y: number) => {
    const part = densityPart(d, x, y);
    const place = part === "view" ? (nearestPlace(windowPlaces.current, x, y)?.place ?? null) : null;
    // entry 44: the colour on the screen under the pointer, a shade of the legend
    const shade = part === "view" && !place && d.mode === "spice" && shown.current ? densityShade(shown.current[y * VIEW_W + x]) : null;
    const strip = part === "caption";
    if (place !== dHover.place || strip !== dHover.strip || shade !== dHover.shade) {
      setDHover({ place, strip, shade });
      st.current.dirty = true;
    }
    setHoverName(place?.name ?? null);
  };
  const pointer = {
    move: (x: number, y: number) => {
      if (screen === "map") {
        if (drag) {
          const p = clampDensityWindow(x - drag.gx, y - drag.gy);
          if (p.x !== drag.x || p.y !== drag.y) setDrag({ ...drag, ...p });
          return;
        }
        if (density && assets.map2) {
          if (densityPart(density, x, y)) return densityMove(density, x, y);
          if (dHover.place || dHover.strip || dHover.shade !== null) setDHover({ place: null, strip: false, shade: null });
          setHoverName(null);
        } else {
          const boxed = troopHover(x, y);
          setHoverName(placeAt(x, y)?.name ?? (boxed ? null : troopAt(x, y)));
        }
        setOverGlobe(false);
      } else setOverGlobe(onGlobe(x, y) && !st.current.script);
    },
    leave: () => {
      setHoverName(null);
      hoverBlocked.current = null;
      if (troopShown && !troopShown.pinned) setTroopShown(null);
      setOverGlobe(false);
      if (dHover.place || dHover.strip || dHover.shade !== null) setDHover({ place: null, strip: false, shade: null });
    },
    down: (x: number, y: number) => {
      // loc_05978: the title bar held drags an outline of the window
      if (screen === "map" && density && !props.disabled && densityPart(density, x, y) === "title") setDrag({ x: density.x, y: density.y, gx: x - density.x, gy: y - density.y });
    },
    up: () => {
      // loc_0599F: let go somewhere else, the window is put there
      if (!drag || !density) return;
      setDrag(null);
      if (drag.x !== density.x || drag.y !== density.y) {
        setDensity({ ...density, x: drag.x, y: drag.y });
        setBoxOver(false);
      }
    },
    click: (x: number, y: number) => {
      if (props.disabled || st.current.script) return;
      if (screen === "map" && order?.kind === "equipment") return equipmentClick(x, y);
      if (screen === "map" && density) {
        const part = densityPart(density, x, y);
        // loc_081EC: picking a destination, a click outside the window or on its box gives up
        if (order?.kind === "move" && (!part || part === "close")) return cancelOrder();
        if (part === "close") closeDensity();
        else if (part === "caption") {
          // loc_0596D: SPICE DENSITY ⇄ TROOP OCCUPATION
          setDensity({ ...density, mode: density.mode === "spice" ? "troops" : "spice" });
          setDHover((h) => ({ ...h, shade: null }));
          setBoxOver(false);
        } else if (part === "view" && dHover.place && order?.kind === "move") pickPlace(dHover.place);
        else if (part === "view" && dHover.place) {
          // loc_05923: a place clicked closes the window and centres the map on it
          const l = dHover.place;
          closeDensity();
          setView(clampMapView({ lon: mem.u16(l.ds + 2), lat: mem.u16(l.ds + 4) }));
        }
        return;
      }
      if (screen === "map") return mapClick(x, y);
      if (screen !== "globe" || !gs || !onGlobe(x, y)) return;
      // loc_0BC64: the map opens on the point clicked
      const p = globePick(assets.globdata, gs.view, x, y);
      if (!p) return;
      gs.redraw();
      run(gs.zoom(x, y), () => toMap(p));
    },
  };

  return (
    <>
      <div style={{ position: "relative", width: 960, maxWidth: "100%" }}>
        <canvas
          ref={canvas}
          width={wideMap ? WIDE_W : VIEW_W}
          height={wideMap ? WIDE_H : VIEW_H}
          data-testid={screen === "map" ? "play-map-screen" : "play-globe"}
          data-view={`${view.lon},${view.lat}`}
          data-zoom={wideMap ? wideMap.zoom.label : "game"}
          data-density={density ? `${density.mode},${density.x},${density.y},${density.view.lon},${density.view.lat}` : ""}
          data-figures={screen === "map" ? figures.list.length : ""}
          data-figure-spots={screen === "map" ? figureSpots() : ""}
          data-contact={contact ? `${contact.id},${contact.far ? "far" : "near"}` : ""}
          data-line={contact?.line?.text ?? ""}
          data-voice={leaderVoice ? `${leaderMouth}` : ""}
          data-troop-box={troopBox ? `${mem.u8(troopBox.view.troop)},${troopBox.view.rect.x0},${troopBox.view.rect.y0},${troopBox.pinned ? "pinned" : "hover"}` : ""}
          data-troop-box-text={troopBox ? troopBox.texts.map((t) => text(t.map((c) => (c === 0x0d ? 0x7c : c)))).join(" / ") + (troopBox.view.equipment.items ? ` / [${troopBox.view.equipment.items.length} items]` : " / none") : ""}
          data-place-box={placeView ? `${placeView.place.n},${placeView.level},${placeView.rect.x0},${placeView.rect.y0}` : ""}
          data-place-spots={placeSpots.map((p) => `${p.place.n}:${p.x},${p.y}`).join(" ")}
          data-order={order ? (order.kind === "move" ? `move:${order.pick.route.filter(Boolean).length}` : order.kind) : released ? "released" : ""}
          data-swap={order?.kind === "equipment" ? `${order.swap.troop.join("")}/${order.swap.place.join(",")}` : ""}
          data-results={gs?.results ? "1" : ""}
          data-rotation={gs ? gs.view.rotation : ""}
          style={{ width: "100%", display: "block", imageRendering: "pixelated", background: "#000", cursor: drag ? "grabbing" : (screen === "globe" && overGlobe) || hoverName || dHover.strip ? "pointer" : "default" }}
          onMouseMove={(e) => {
            const p = at(e);
            if (p.x !== hoverPt?.x || p.y !== hoverPt?.y) setHoverPt(p);
            pointer.move(p.x, p.y);
          }}
          onMouseLeave={() => {
            setHoverPt(null);
            pointer.leave();
            pointer.up();
          }}
          onMouseDown={(e) => {
            const p = at(e);
            pointer.down(p.x, p.y);
          }}
          onMouseUp={() => pointer.up()}
          onClick={(e) => {
            const p = at(e);
            pointer.click(p.x, p.y);
          }}
          onContextMenu={(e) => {
            if (screen !== "map") return;
            e.preventDefault();
            const p = at(e);
            mapRightClick(p.x, p.y);
          }}
        />
        {info && (
          <MapInfoLayer
            info={info}
            pos={(lon, lat) => {
              // on the wider map, where the place is drawn (in the game's pixels)
              if (wideMap) return wideMap.gamePos(lon, lat);
              const p = mapScreenPos(map, view, lon, lat);
              return { x: s16(p.x), y: s16(p.y) };
            }}
            clip={MAP_VIEW}
            settings={infoSettings}
            onSettings={setInfoSettings}
            hover={hoverPt}
            tags={screen === "map" && !density && !contact && !order}
            shownBox={placeView ? { ds: placeView.place.ds, rect: placeView.rect } : troopBox ? { ds: -1, rect: troopBox.view.rect } : null}
            testid="play-map-info"
            frameH={VIEW_H}
            art={cardArt}
          />
        )}
        {orderNote && screen === "map" && (
          <div className="small" style={{ position: "absolute", left: 8, top: 4, right: 8, background: "#000a", padding: "2px 6px", borderRadius: 4, pointerEvents: "none" }} data-testid="play-order-note">
            {orderNote.done.length > 0 && <div>✓ {orderNote.done.join("; ")}</div>}
            {orderNote.missing.length > 0 && <div className="muted">Not rebuilt yet: {orderNote.missing.join("; ")}</div>}
          </div>
        )}
        {hoverName && screen === "map" && (
          <div className="small" style={{ position: "absolute", left: 8, bottom: 30, background: "#000a", padding: "2px 6px", borderRadius: 4, pointerEvents: "none" }} data-testid="play-map-place">
            {hoverName}
          </div>
        )}
        {screen === "map" && <MapZoomBar zoom={zoom} onZoom={setZoom} />}
      </div>
      <div style={{ width: 960, maxWidth: "100%" }}>
        <PlayPanel
          art={props.panelArt}
          palette={screen === "globe" ? globePal : mapPal}
          view={{
            compass: { sprite: 0x21, arrows: [false, false, false, false], centre: false },
            sun: null,
            moon: null,
            day: { text: "", x: 0, y: 0 },
            faces: [null, null],
            head: HEAD_UP,
            frieze: screen,
            controls: screen === "map" ? MAP_CONTROLS : GLOBE_CONTROLS,
          }}
          items={items}
          onHit={onHit}
          room={pointer}
          disabled={props.disabled || busy}
          top={PANEL_HEAD_TOP}
        />
      </div>
      {screen === "map" && (
        <SpiceStats
          mem={mem}
          rev={props.rev + cellsRev}
          onPlace={(r) => {
            setView(clampMapView({ lon: mem.u16(r.place.ds + 2), lat: mem.u16(r.place.ds + 4) }));
            st.current.info = 0;
          }}
        />
      )}
    </>
  );
}

/** The line's own lines (0x0D), each cut to `width`, the spaces it starts with kept (the game prints them). */
function talkLines(font: GameFont, codes: number[], width: number): number[][] {
  const out: number[][] = [];
  let seg: number[] = [];
  const flush = () => {
    let lead = 0;
    while (lead < seg.length && seg[lead] === 0x20) lead++;
    const pad = seg.slice(0, lead);
    const padW = pad.reduce((w, c) => w + (font.widths[c & 0x7f] ?? 0), 0);
    const wrapped = wrapText(font, seg.slice(lead), Math.max(1, width - padW));
    if (!wrapped.length) out.push(pad);
    else wrapped.forEach((l, i) => out.push(i ? l : [...pad, ...l]));
    seg = [];
  };
  for (const c of codes) {
    if (c === 0x0d || c === 0x0a) flush();
    else seg.push(c);
  }
  if (seg.length) flush();
  return out;
}

/**
 * The leader's face in the box's square (ours: how the game makes the face
 * from his close-up isn't decoded): the top of the close-up, a square
 * round his head, scaled to the square inside the edge.
 */
const inRect = (r: { x0: number; y0: number; x1: number; y1: number }, x: number, y: number) => x >= r.x0 && x < r.x1 && y >= r.y0 && y < r.y1;

function drawFace(
  rgba: Uint8ClampedArray,
  img: CloseUpImage,
  r: { x0: number; y0: number; x1: number; y1: number },
  under: { x0: number; y0: number; x1: number; y1: number } | null = null,
  /** ours: canvas pixels a pixel of the game's screen (the wider map's canvas) */
  scale = 1,
  /** the picture the square is cut by (the face at rest: a talking frame keeps its square) */
  crop: CloseUpImage | null = null,
): void {
  const c = crop && crop.width === img.width && crop.height === img.height ? crop : img;
  let top = img.height;
  let sum = 0;
  let n = 0;
  const side = Math.min(img.width, Math.round(img.height * 0.6));
  for (let y = 0; y < c.height; y++)
    for (let x = 0; x < c.width; x++)
      if (c.data[(y * c.width + x) * 4 + 3]) {
        if (y < top) top = y;
        if (y < side) {
          sum += x;
          n++;
        }
      }
  if (!n) return;
  const cx = Math.round(sum / n);
  const sx0 = Math.max(0, Math.min(img.width - side, cx - (side >> 1)));
  const sy0 = Math.max(0, Math.min(img.height - side, top));
  const w = (r.x1 - r.x0 - 2) * scale;
  const h = (r.y1 - r.y0 - 2) * scale;
  const stride = VIEW_W * scale;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = sx0 + Math.floor((x * side) / w);
      const sy = sy0 + Math.floor((y * side) / h);
      const i = (sy * img.width + sx) * 4;
      if (!img.data[i + 3]) continue;
      const px = (r.x0 + 1) * scale + x;
      const py = (r.y0 + 1) * scale + y;
      if (under && px >= under.x0 * scale && px < under.x1 * scale && py >= under.y0 * scale && py < under.y1 * scale) continue;
      const o = (py * stride + px) * 4;
      rgba[o] = img.data[i];
      rgba[o + 1] = img.data[i + 1];
      rgba[o + 2] = img.data[i + 2];
      rgba[o + 3] = 255;
    }
}
