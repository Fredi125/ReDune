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
 * What isn't rebuilt (troops on the map, their orders, the spice density,
 * the prospectors) goes to the Play tab, which says so.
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
import { GameTablat, GlobeView } from "../game/globeRender";
import { drawMapInfo, drawMapScreen, GAME_TICK_HZ, GlobeScreen, globePalette, printCodes, SheetArt, VIEW_H, VIEW_W, viewRgba } from "../game/globeScreen";
import { PANEL_HEAD_TOP, type PanelArt, type PanelHit } from "../game/panelRender";
import type { GameFont } from "../codecs/font";
import { PlayPanel, type MenuItem } from "./PlayScreen";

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
      const [onmap, fresk, pers, gd] = await Promise.all([sheet("ONMAP.HSQ"), sheet("FRESK.HSQ"), sheet("PERS.HSQ"), bytes("GLOBDATA.HSQ")]);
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
  const [overGlobe, setOverGlobe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [, setFrame] = useState(0);
  const repaint = () => setFrame((f) => f + 1);

  // the timer's state, read by the frame loop (refs: it runs outside React)
  const st = useRef({ info: props.infoBox ? MAP_INFO_TICKS : 0, barClock: 0, script: null as Script | null, dirty: true });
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
  }, [mapArt, map, tab, view, markers]);
  const infoCodes = useMemo(() => {
    const r = props.raw(MAP_INFO_STRING);
    return r ? mapInfoCodes(mem, printCodes(r)) : null;
  }, [props.raw, mem, props.rev]); // eslint-disable-line react-hooks/exhaustive-deps

  const you = () => mapPosition(mem);
  /** loc_0B8C6: the globe facing the map's centre. */
  const openGlobe = () => {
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
        } else if (s.info > 0 && --s.info === 0) s.dirty = true;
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

  const screenRef = useRef(screen);
  screenRef.current = screen;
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
      fb = mapFb;
      if (st.current.info > 0 && infoCodes) {
        fb = mapFb.slice();
        drawMapInfo(fb, assets.tall, infoCodes);
      }
      pal = mapPal;
    }
    c.getContext("2d")!.putImageData(new ImageData(viewRgba(fb, pal), VIEW_W, VIEW_H), 0, 0);
  };
  useEffect(() => {
    paintRef.current();
  });

  // --- What the buttons and the menu do.
  const scroll = (dir: 0 | 1 | 2 | 3) => {
    st.current.info = 0; // loc_05BEB: the box goes on a scroll
    setView((v) => scrollMapView(v, dir));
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
  const runEntry = (e: MenuEntry) => {
    if (st.current.script) return;
    switch (e.cmd) {
      case "exitMaps":
        props.setScreen("room");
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
      default:
        props.onCommand(e);
    }
  };
  const gs = globeRef.current;
  const items: MenuItem[] =
    screen === "map"
      ? mapMenu(mem).map((e) => props.strItem(e, () => runEntry(e)))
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
        if (screen === "map") props.setScreen("room");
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
  const pointer = {
    move: (x: number, y: number) => {
      if (screen === "map") {
        setHoverName(placeAt(x, y)?.name ?? null);
        setOverGlobe(false);
      } else setOverGlobe(onGlobe(x, y) && !st.current.script);
    },
    leave: () => {
      setHoverName(null);
      setOverGlobe(false);
    },
    click: (x: number, y: number) => {
      if (props.disabled || st.current.script) return;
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
          data-results={gs?.results ? "1" : ""}
          data-rotation={gs ? gs.view.rotation : ""}
          style={{ width: "100%", display: "block", imageRendering: "pixelated", background: "#000", cursor: (screen === "globe" && overGlobe) || hoverName ? "pointer" : "default" }}
          onMouseMove={(e) => {
            const p = at(e);
            pointer.move(p.x, p.y);
          }}
          onMouseLeave={pointer.leave}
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
    </>
  );
}
