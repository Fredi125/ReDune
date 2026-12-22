/**
 * What plays over the Play tab's picture for a while: an ornithopter taking
 * off or landing, a video, the end of the game. A film draws itself for the
 * time since it began and says when it's over; ui/FilmLayer.tsx runs it.
 */
import type { SpriteFile } from "../codecs/sprite";
import type { RGB } from "../codecs/sprite";
import { sceneRgba, type Scene } from "../engine/scene";
import { GAME_TICK_HZ } from "./globeScreen";
import { ornyAnchors } from "./hdVehicles";
import { LAST_POSE, posePieces, poseShift } from "./ornyFlight";
import type { PlayHd } from "./playHd";
import { type Pic, PIC_H, PIC_W, putSprite } from "./storyArt";
import { type Videos, videoFrameMs, VideoRun } from "./videos";

export type FilmCtx = CanvasRenderingContext2D;
export interface Film {
  width: number;
  height: number;
  /** smooth when it's scaled (HD pictures), sharp otherwise */
  smooth?: boolean;
  /** its own sound (the introduction's scenes in the book) */
  sound?: { samples: Uint8Array; rate: number };
  /** draw the moment `ms`; false once it's over */
  draw(ctx: FilmCtx, ms: number): boolean;
}

const ticksMs = (n: number) => (n / GAME_TICK_HZ) * 1000;
/** loc_047FB: a pose every 20 ticks. */
export const POSE_MS = ticksMs(20);

export function putPic(ctx: FilmCtx, pic: Pic): void {
  ctx.putImageData(new ImageData(pic, PIC_W, pic.length / 4 / PIC_W), 0, 0);
}

/**
 * An ornithopter taking off from a place's view (loc_047CE) or landing
 * there (@0x48E5): poses 0–0x21, or back from 0x1F. In HD when the profile
 * has both pictures, else from ORNYTK.HSQ.
 */
export async function flightFilm(o: { scene: Scene; sietch: boolean; landing: boolean; flying: SpriteFile; parked: SpriteFile; hd: PlayHd | null; folder?: string | null }): Promise<Film> {
  const { scene, landing } = o;
  const at = ornyAnchors(o.sietch, 1)[0];
  const from = landing ? 0x1f : 0;
  const steps = landing ? from + 1 : LAST_POSE + 1;
  const poseAt = (ms: number) => (landing ? Math.max(0, from - Math.floor(ms / POSE_MS)) : Math.min(LAST_POSE, Math.floor(ms / POSE_MS)));
  const over = (ms: number) => ms < steps * POSE_MS;
  const hd = o.hd ? await o.hd.flight(scene, at, o.folder ?? null).catch(() => null) : null;
  if (hd)
    return {
      width: hd.width,
      height: hd.height,
      smooth: true,
      draw(ctx, ms) {
        ctx.drawImage(hd.base as CanvasImageSource, 0, 0);
        hd.draw(ctx, poseAt(ms), landing);
        ctx.drawImage(hd.others as CanvasImageSource, 0, 0);
        return over(ms);
      },
    };
  const room = sceneRgba(scene, PIC_H, true);
  const parked = scene.figures.filter((f) => f.vehicle).length;
  const rest = ornyAnchors(o.sietch, parked).slice(1);
  return {
    width: PIC_W,
    height: PIC_H,
    draw(ctx, ms) {
      const pic = room.slice() as Pic;
      const pose = poseAt(ms);
      const by = poseShift(pose, landing);
      const colours: ReadonlyMap<number, RGB> = scene.palette;
      for (const p of posePieces(pose)) putSprite(pic, o.flying, p.sprite, at.x + by.x + p.x, at.y + by.y + p.y, colours);
      for (const a of rest) for (const p of posePieces(0)) putSprite(pic, o.flying, p.sprite, a.x + p.x, a.y + p.y, colours);
      putPic(ctx, pic);
      return over(ms);
    },
  };
}

/** A video once through (`over`: the sky's colours), its last frame left for `hold` ms. */
export async function videoFilm(videos: Videos, name: string, over: ReadonlyMap<number, RGB> | null, hold = 0): Promise<Film | null> {
  const file = await videos.get(name);
  if (!file) return null;
  const run = new VideoRun(file, name);
  const per = videoFrameMs(name);
  return {
    width: PIC_W,
    height: PIC_H,
    draw(ctx, ms) {
      const n = Math.min(file.frameCount - 1, Math.floor(ms / per));
      let moved = false;
      while (run.at < n && run.next()) moved = true;
      if (moved) putPic(ctx, run.rgba(over));
      return ms < file.frameCount * per + hold;
    },
  };
}

/** HNM's sound (~11111 Hz) */
const HNM_RATE = 11111;
/**
 * One of the introduction's scenes, whole (loc_0B1EE): 160×95, blown up
 * to twice that over the whole screen (the game lights every other pixel of
 * every other row, DN386 entry 17 @0x1A91; here they're filled in smoothly).
 */
export async function sceneFilm(videos: Videos, name: string): Promise<Film | null> {
  const file = await videos.get(name);
  if (!file) return null;
  const run = new VideoRun(file, name);
  const per = videoFrameMs(name);
  const small = document.createElement("canvas");
  small.width = 160;
  small.height = 100;
  const at = small.getContext("2d")!;
  const samples = file.extractSound();
  return {
    width: 640,
    height: 400,
    smooth: true,
    sound: samples.length ? { samples, rate: HNM_RATE } : undefined,
    draw(ctx, ms) {
      const n = Math.min(file.frameCount - 1, Math.floor(ms / per));
      let moved = false;
      while (run.at < n && run.next()) moved = true;
      if (moved) {
        const all = run.rgba(null, 100);
        const px = new Uint8ClampedArray(160 * 100 * 4);
        for (let y = 0; y < 100; y++) px.set(all.subarray(y * 1280, y * 1280 + 640), y * 640);
        at.putImageData(new ImageData(px, 160, 100), 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(small, 0, 0, 640, 400);
      }
      return ms < file.frameCount * per;
    },
  };
}

/** Pictures one after another: each mixes in over `fade` ms (in place of the palette fades), then stays `stay` ms. */
export function slideFilm(slides: { pic: Pic; fade: number; stay: number }[], mix: (a: Pic, b: Pic, t: number) => Pic): Film {
  return {
    width: PIC_W,
    height: PIC_H,
    draw(ctx, ms) {
      let t = ms;
      for (let i = 0; i < slides.length; i++) {
        const s = slides[i];
        if (t < s.fade && i > 0) {
          putPic(ctx, mix(slides[i - 1].pic, s.pic, t / s.fade));
          return true;
        }
        t -= s.fade;
        if (t < s.stay || i === slides.length - 1) {
          putPic(ctx, s.pic);
          return t < s.stay;
        }
        t -= s.stay;
      }
      return false;
    },
  };
}
export { ticksMs };
