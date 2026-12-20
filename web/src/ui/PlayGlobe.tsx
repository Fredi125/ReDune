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
 * What isn't rebuilt (the orders themselves) goes to the Play tab, which
 * says so.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { RGB, SpriteFile } from "../codecs/sprite";
import { hsqDecompress } from "../codecs/compression";
import type { GameMemory } from "../engine/memory";
import { mapPosition, type WorldMap } from "../engine/travel";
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
import type { LocationRec } from "../engine/world";
import { clampMapView, MAP_SCROLL } from "../engine/globe";
import { GameTablat, GlobeView } from "../game/globeRender";
import {
  type DensityCaption,
  drawDensityWindow,
  drawMapInfo,
  drawMapScreen,
  GAME_TICK_HZ,
  GlobeScreen,
  globePalette,
  drawTroopTalk,
  MapFigures,
  printCodes,
  SheetArt,
  VIEW_H,
  VIEW_W,
  viewRgba,
  xorLegendBox,
  xorOutline,
} from "../game/globeScreen";
import { PANEL_HEAD_TOP, type PanelArt, type PanelHit } from "../game/panelRender";
import type { GameFont } from "../codecs/font";
import { PlayPanel, wrapText, type CloseUpImage, type MenuItem } from "./PlayScreen";
import { gameCodes } from "../codecs/font";
import type { Ctx } from "../engine/lines";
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
  talkBox,
  type TroopContact,
  troopMenu,
} from "../engine/troopTalk";
import { SpiceStats } from "./SpiceStats";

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
  /** the troop leader's close-up at rest (his face goes in the box's square) */
  leaderFace?: CloseUpImage | null;
  active: boolean;
  disabled?: boolean;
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

export function PlayGlobe(props: PlayGlobeProps) {
  const { mem, map, assets, screen } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const tab = useMemo(() => new GameTablat(props.tablat), [props.tablat]);
  /** DS:0x197C / 0x197E */
  const [view, setView] = useState<MapView>(() => mapViewAt(mem));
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
  const [busy, setBusy] = useState(false);
  const [, setFrame] = useState(0);
  const repaint = () => setFrame((f) => f + 1);

  // the timer's state, read by the frame loop (refs: it runs outside React)
  const st = useRef({ info: props.infoBox ? MAP_INFO_TICKS : 0, barClock: 0, taskClock: 0, script: null as Script | null, dirty: true });
  const globeRef = useRef<GlobeScreen | null>(null);

  const mapPal = useMemo(() => globePalette({ por: props.porPal, pers: assets.pers, scene: props.scenePal, onmap: assets.onmap.file.palette }), [props.porPal, props.scenePal, assets]);
  const globePal = useMemo(() => globePalette({ por: props.porPal, pers: assets.pers, scene: props.scenePal, onmap: assets.onmap.file.palette, fresk: assets.fresk.file.palette }), [props.porPal, props.scenePal, assets]);

  // the map screen's picture (fb1) for this view; the box goes on the screen over it
  const mapArt = useMemo(() => ({ onmap: assets.onmap, icones: assets.icones }), [assets]);
  const markers = useMemo(() => mapMarkers(mem, map, view), [mem, map, view, props.rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const mapFb = useMemo(() => {
    const fb = new Uint8Array(VIEW_W * VIEW_H);
    drawMapScreen(fb, mapArt, map.cells, tab, view, markers);
    return fb;
  }, [mapArt, map, tab, view, markers, cellsRev]); // eslint-disable-line react-hooks/exhaustive-deps
  // loc_06715: the troops' figures, put up again with the map
  const figures = useMemo(() => {
    const spots = markers.filter((m) => m.place).map((m) => ({ place: m.place!, x: m.x, y: m.y }));
    return new MapFigures(assets.onmap, troopMarkers(mem, map, view, spots));
  }, [assets, mem, map, view, markers]);
  /** The troops' figures for a view (to pick a troop right after the map moved). */
  const figuresFor = (v: MapView) => {
    const spots = mapMarkers(mem, map, v)
      .filter((m) => m.place)
      .map((m) => ({ place: m.place!, x: m.x, y: m.y }));
    return troopMarkers(mem, map, v, spots);
  };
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

  // the leader's box: placed by his troop's figure, his line cut to the text's width
  const talkView = (() => {
    if (screen !== "map" || !contact?.line?.text || density) return null;
    const f = figures.figureOf(contact.troop);
    const box = talkBox(f ? f.y : null, boxAt.current);
    boxAt.current = { y0: box.y0 };
    const lines = talkLines(assets.tall, gameCodes(contact.line.text), box.text.width).slice(0, Math.floor(box.text.height / 10));
    const e = box.equipment;
    const equipment = contact.equipment ? (equipmentLayout(contact.equipment, (sp) => assets.onmap.size(sp), e.x, e.y, e.bottom) ?? []) : null;
    return { box, lines, equipment, none: raw(NO_EQUIPMENT) };
  })();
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
      fb = mapFb.slice();
      figures.draw(fb);
      if (density && assets.map2) {
        windowPlaces.current = drawDensityWindow(fb, { ...mapArt, small: assets.small, map2: assets.map2 }, tab, mem, map, density, view, caption());
        if (dHover.shade !== null && density.mode === "spice" && !dHover.place) xorLegendBox(fb, density, dHover.shade);
        if (drag) xorOutline(fb, drag.x, drag.y, DENSITY_SIZE.w, DENSITY_SIZE.h);
      } else if (talkView) drawTroopTalk(fb, assets.onmap, assets.tall, talkView);
      else if (st.current.info > 0 && infoCodes) drawMapInfo(fb, assets.tall, infoCodes);
      pal = mapPal;
    }
    shown.current = fb;
    const rgba = viewRgba(fb, pal);
    if (screen === "map" && talkView && props.leaderFace) drawFace(rgba, props.leaderFace, talkView.box.face);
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
    if (!assets.map2) return props.onCommand({ str: 0x64, cmd: "density" });
    st.current.info = 0; // loc_05BEB: the box over the map goes
    // loc_05584: regions whose fortresses have all fallen go back to the Fremen
    if (regionsWon(mem, map.cells, assets.map2).length) {
      setCellsRev((r) => r + 1);
      props.onChange();
    }
    setDensity(openDensity(view, lastSpot.current));
    setDHover({ place: null, strip: false, shade: null });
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
    // loc_08858: with the window open the compass moves its view
    if (density) setDensity((d) => (d ? scrollDensity(d, MAP_SCROLL[dir]) : d));
    else setView((v) => scrollMapView(v, dir));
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
    const c = contactTroop(ctx, map, id, contact, numbers.current);
    if (!c && contact) endContact(ctx, contact);
    setContact(c);
    props.onChange();
  };
  /** loc_08751: let go of the troop (its talk ends, loc_07B58); the map's menu comes back. */
  const letGo = () => {
    if (!contact) return;
    const ctx = props.talk?.(numbers.current);
    if (ctx) endContact(ctx, contact);
    setContact(null);
    props.onChange();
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
        letGo();
        props.setScreen("room");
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
      case "cancelTroop":
        letGo();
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
  const items: MenuItem[] =
    screen === "map"
      ? (contact ? troopMenu(mem, map, contact.troop) : mapMenu(mem)).map((e) => props.strItem(e, () => runEntry(e)))
      : overGlobe
        ? GLOBE_HOVER_MENU.map((e) => ({ ...props.strItem(e, () => {}), lit: true }))
        : globeMenu(!!gs?.results).map((e) => props.strItem(e, () => runEntry(e)));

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
        if (screen === "map" && density) closeDensity();
        else if (screen === "map" && contact) letGo();
        else if (screen === "map") props.setScreen("room");
        else globeCommand("exit");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * VIEW_W), y: Math.floor(((e.clientY - r.top) / r.height) * VIEW_H) };
  };
  const placeAt = (x: number, y: number) => markerAt(markers, x, y, (m) => (m.sheet === "ONMAP" ? assets.onmap : assets.icones).size(m.sprite))?.place ?? null;
  /** Ours: what a troop's figure is (its occupation, COMMAND 0x24 + job, and how many). */
  const troopAt = (x: number, y: number): string | null => {
    const f = figures.at(x, y);
    if (!f) return null;
    const occ = mem.u8(f.troop + 3);
    const who = mem.u8(f.troop + 0x10) & 0x80 ? "Harkonnen troop" : occ & 0x80 ? "Fremen troop (not with you yet)" : "Fremen troop";
    const job = text(raw(0x24 + (occ & 0x0f)));
    return `${who} ${mem.u8(f.troop)}${job ? ": " + job : ""}${occ & 0x40 ? " (on the move)" : ""} · population ${mem.u8(f.troop + 0x1a)}`;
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
        } else setHoverName(placeAt(x, y)?.name ?? troopAt(x, y));
        setOverGlobe(false);
      } else setOverGlobe(onGlobe(x, y) && !st.current.script);
    },
    leave: () => {
      setHoverName(null);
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
      if (drag.x !== density.x || drag.y !== density.y) setDensity({ ...density, x: drag.x, y: drag.y });
    },
    click: (x: number, y: number) => {
      if (props.disabled || st.current.script) return;
      if (screen === "map" && density) {
        const part = densityPart(density, x, y);
        if (part === "close") closeDensity();
        else if (part === "caption") {
          // loc_0596D: SPICE DENSITY ⇄ TROOP OCCUPATION
          setDensity({ ...density, mode: density.mode === "spice" ? "troops" : "spice" });
          setDHover((h) => ({ ...h, shade: null }));
        } else if (part === "view" && dHover.place) {
          // loc_05923: a place clicked closes the window and centres the map on it
          const l = dHover.place;
          closeDensity();
          setView(clampMapView({ lon: mem.u16(l.ds + 2), lat: mem.u16(l.ds + 4) }));
        }
        return;
      }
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
          width={VIEW_W}
          height={VIEW_H}
          data-testid={screen === "map" ? "play-map-screen" : "play-globe"}
          data-view={`${view.lon},${view.lat}`}
          data-density={density ? `${density.mode},${density.x},${density.y},${density.view.lon},${density.view.lat}` : ""}
          data-figures={screen === "map" ? figures.list.length : ""}
          data-contact={contact ? `${contact.id},${contact.far ? "far" : "near"}` : ""}
          data-line={contact?.line?.text ?? ""}
          data-results={gs?.results ? "1" : ""}
          data-rotation={gs ? gs.view.rotation : ""}
          style={{ width: "100%", display: "block", imageRendering: "pixelated", background: "#000", cursor: drag ? "grabbing" : (screen === "globe" && overGlobe) || hoverName || dHover.strip ? "pointer" : "default" }}
          onMouseMove={(e) => {
            const p = at(e);
            pointer.move(p.x, p.y);
          }}
          onMouseLeave={() => {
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
        />
        {hoverName && screen === "map" && (
          <div className="small" style={{ position: "absolute", left: 8, bottom: 30, background: "#000a", padding: "2px 6px", borderRadius: 4, pointerEvents: "none" }} data-testid="play-map-place">
            {hoverName}
          </div>
        )}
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
function drawFace(rgba: Uint8ClampedArray, img: CloseUpImage, r: { x0: number; y0: number; x1: number; y1: number }): void {
  let top = img.height;
  let sum = 0;
  let n = 0;
  const side = Math.min(img.width, Math.round(img.height * 0.6));
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3]) {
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
  const w = r.x1 - r.x0 - 2;
  const h = r.y1 - r.y0 - 2;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const sx = sx0 + Math.floor((x * side) / w);
      const sy = sy0 + Math.floor((y * side) / h);
      const i = (sy * img.width + sx) * 4;
      if (!img.data[i + 3]) continue;
      const o = ((r.y0 + 1 + y) * VIEW_W + r.x0 + 1 + x) * 4;
      rgba[o] = img.data[i];
      rgba[o + 1] = img.data[i + 1];
      rgba[o + 2] = img.data[i + 2];
      rgba[o + 3] = 255;
    }
}
