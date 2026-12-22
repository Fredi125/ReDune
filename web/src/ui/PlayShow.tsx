/**
 * What the Play tab's picture shows when it isn't a room: the way by
 * ornithopter or worm (game/rideDraw.ts), the battle round you
 * (game/battleDraw.ts) and the still pictures of the story
 * (game/storyArt.ts). Each is a canvas over the picture, 320×152.
 */
import { useEffect, useRef, useState } from "react";
import type { GameFont } from "../codecs/font";
import type { RGB, SpriteFile } from "../codecs/sprite";
import { skyPalette, skyPaletteId } from "../codecs/sky";
import type { Ctx } from "../engine/lines";
import type { GameMemory } from "../engine/memory";
import { type Flight, overDestination, travelStep, type WorldMap } from "../engine/travel";
import { BATTLE_STEP_MS, BattleView } from "../game/battleDraw";
import { putPic } from "../game/films";
import { drawStill, type Still, stillScale } from "../game/storyShots";
import type { GameTablat } from "../game/globeRender";
import { drawText, GAME_TICK_HZ, type MapArt, TALL_STEP } from "../game/globeScreen";
import { VISION_TICKS, VisionPicture } from "../game/visionDraw";
import { drawSmallMap, heightAhead, RIDE_STEP_MS } from "../game/rideDraw";
import { blankPic, cabinPic, cockpitPic, type Pic, PIC_H, PIC_W } from "../game/storyArt";
import { nextRideVideo, RIDE_VIDEOS, type Videos, videoFrameMs, VideoRun } from "../game/videos";
import type { WormBack } from "../game/wormDraw";
import type { Sprite } from "../codecs/sprite";

const LAYER = { position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", background: "#000" } as const;

/** The desert videos' colours: SKYDN.HSQ's for the hour. */
export const hourColours = (mem: GameMemory, skydn: SpriteFile | null): Map<number, RGB> | null => skyColours(mem.u16(2), skydn);
export function skyColours(t: number, skydn: SpriteFile | null): Map<number, RGB> | null {
  return skydn ? skyPalette(skydn, skyPaletteId(t & 15, (t >> 4) & 7), "SKYDN.HSQ") : null;
}

export interface RideFiles {
  videos: Videos;
  skydn: SpriteFile | null;
  /** SKY.HSQ's tiles, ORNYPAN.HSQ and ORNYCAB.HSQ, for the warning and a companion speaking */
  sky: Sprite | null;
  pan: SpriteFile | null;
  cab: SpriteFile | null;
  worm: WormBack | null;
}

export interface RideProps {
  mem: GameMemory;
  map: WorldMap;
  flight: Flight;
  ctx: () => Ctx;
  files: RideFiles;
  /** the small map's art (null: none) */
  small: { tab: GameTablat; art: MapArt; palette: Map<number, RGB> } | null;
  tall: GameFont | null;
  /** how many times the game's own pace */
  pace: number;
  /** nothing moves on (a warning, someone speaking, the map open) */
  paused: boolean;
  view: "out" | "warning" | "cabin";
  warning: number[];
  /** the first picture is up */
  onDrawn?: () => void;
  onStep: () => void;
  onArrive: () => void;
  onZone: (z: "warn" | "shot") => void;
  onSpotted: () => void;
}

export function RideLayer(props: RideProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const p = useRef(props);
  p.current = props;
  const [missing, setMissing] = useState("");
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    let live = true;
    let raf = 0;
    let id = 0;
    let run: VideoRun | null = null;
    let loading = false;
    let worm = 0;
    let last = performance.now();
    let frameLeft = 0;
    let stepLeft = RIDE_STEP_MS;
    let shown = "";
    let drawn = false;
    const next = () => {
      const { mem, map, flight, files } = p.current;
      id = nextRideVideo(flight.how === "worm", id || 2, flight.how === "worm" ? 0 : heightAhead(mem, map));
      const name = RIDE_VIDEOS[id];
      loading = true;
      files.videos.get(name).then((f) => {
        if (!live) return;
        loading = false;
        if (!f) return setMissing(name);
        run = new VideoRun(f, name);
        frameLeft = 0;
      });
    };
    next();
    const draw = () => {
      const { mem, map, flight, files, small, view, warning, tall } = p.current;
      const over = hourColours(mem, files.skydn);
      let pic: Pic = blankPic();
      if (run) {
        if (flight.how === "worm" && files.worm) {
          const fb = run.fb.slice();
          files.worm.draw(fb, worm);
          pic = new VideoRunView(run, fb).rgba(over);
        } else pic = run.rgba(over);
      }
      if (view === "warning" && files.pan) {
        pic = cockpitPic(files.pan, files.sky, over);
        if (tall) {
          // the warning on the panel's screen, a line at a time
          const ink = new Uint8Array(PIC_W * PIC_H);
          const lines: number[][] = [[]];
          for (const c of warning) (c === 0x0d ? lines.push([]) : lines[lines.length - 1].push(c));
          lines.forEach((l, i) => drawText(ink, tall, l, 0x54, 0x40 + i * 11, 1, null, TALL_STEP));
          for (let i = 0; i < ink.length; i++) if (ink[i]) pic.set([255, 90, 60, 255], i * 4);
        }
      } else if (view === "cabin" && files.cab && flight.how !== "worm") pic = cabinPic(files.cab, pic);
      if (small && view === "out") drawSmallMap(pic, { mem, map, flight, ...small });
      putPic(ctx, pic);
      if (run && !drawn) {
        drawn = true;
        p.current.onDrawn?.();
      }
    };
    const tick = (now: number) => {
      if (!live) return;
      raf = requestAnimationFrame(tick);
      const dt = Math.min(250, now - last);
      last = now;
      const { mem, map, flight, paused, pace } = p.current;
      let redraw = false;
      const key = `${p.current.view}|${mem.u16(4)}|${mem.u16(6)}|${mem.u16(2)}`;
      if (key !== shown) {
        shown = key;
        redraw = true;
      }
      if (!paused) {
        if (run && !loading) {
          frameLeft -= dt;
          if (frameLeft <= 0) {
            frameLeft += videoFrameMs(run.name);
            if (frameLeft < 0) frameLeft = 0;
            worm++;
            if (run.next()) redraw = true;
            else next();
          }
        }
        stepLeft -= dt * Math.max(0.1, pace);
        while (stepLeft <= 0 && live) {
          stepLeft += RIDE_STEP_MS;
          if (overDestination(mem, map)) {
            live = false;
            cancelAnimationFrame(raf);
            p.current.onArrive();
            return;
          }
          const seen = flight.spotted.length;
          travelStep(p.current.ctx(), map, flight);
          p.current.onStep();
          if (flight.zone === "warn" || flight.zone === "shot") {
            p.current.onZone(flight.zone);
            stepLeft = RIDE_STEP_MS;
            break;
          }
          if (flight.spotted.length > seen) {
            p.current.onSpotted();
            stepLeft = RIDE_STEP_MS;
            break;
          }
        }
      }
      if (redraw) draw();
    };
    raf = requestAnimationFrame(tick);
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [props.mem, props.map, props.flight, props.files]);
  return (
    <>
      <canvas ref={ref} width={PIC_W} height={PIC_H} data-testid="play-ride" data-how={props.flight.how ?? "orni"} data-view={props.view} style={LAYER} />
      {missing && (
        <div className="small" style={{ position: "absolute", left: 8, bottom: 8, color: "var(--red)" }}>
          {missing} isn't in your game files
        </div>
      )}
    </>
  );
}

/** A video's frame with something drawn on it, in its colours. */
class VideoRunView {
  constructor(
    private run: VideoRun,
    private fb: Uint8Array,
  ) {}
  rgba(over: ReadonlyMap<number, RGB> | null): Pic {
    const keep = this.run.fb.slice();
    this.run.fb.set(this.fb);
    const out = this.run.rgba(over);
    this.run.fb.set(keep);
    return out;
  }
}

/** The battle round you; `hard` while a massive attack goes on. */
export function BattleLayer({ sheet, kind, hard }: { sheet: SpriteFile; kind: number; hard: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const hardNow = useRef(hard);
  hardNow.current = hard;
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const view = new BattleView(sheet, kind);
    for (let i = 0; i < 60; i++) view.step();
    let last = performance.now();
    let left = 0;
    let raf = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      left += Math.min(200, now - last);
      last = now;
      if (left < 33) return;
      while (left >= BATTLE_STEP_MS) {
        view.step(hardNow.current);
        left -= BATTLE_STEP_MS;
      }
      putPic(ctx, view.rgba());
    };
    putPic(ctx, view.rgba());
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [sheet, kind]);
  return <canvas ref={ref} width={PIC_W} height={PIC_H} data-testid="play-battle" data-hard={hard ? "1" : ""} style={LAYER} />;
}

/** What Paul sees behind somebody who speaks to him from afar (game/visionDraw.ts). */
export function VisionLayer({ file }: { file: SpriteFile }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    const pic = new VisionPicture(file);
    const t0 = performance.now();
    let at = -1;
    let raf = 0;
    const tick = () => {
      const n = Math.floor(((performance.now() - t0) * GAME_TICK_HZ) / 1000 / VISION_TICKS);
      if (n !== at) putPic(ctx, pic.rgba((at = n)));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [file]);
  return <canvas ref={ref} width={PIC_W} height={PIC_H} data-testid="play-vision" style={LAYER} />;
}

/** A still picture (the night, the kiss, the mirror), its room in HD when the profile has it. */
export function StillLayer({ still }: { still: Still }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const scale = stillScale(still);
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (ctx) drawStill(ctx, still, scale);
  }, [still, scale]);
  return <canvas ref={ref} width={PIC_W * scale} height={PIC_H * scale} data-testid="play-still" data-still={still.name} style={{ ...LAYER, imageRendering: scale > 1 ? "auto" : "pixelated" }} />;
}
