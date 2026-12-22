/**
 * The game's videos (.HNM) as the rebuilt game plays them: on the way by
 * ornithopter or worm, arriving, the worm called, the collapse, the credits.
 *
 * Each has its pace in the two bytes before its name in the game's resource
 * table (DS:0x33A3): the second one is the ticks per frame of the 200.299 Hz
 * timer (hnm_wait_for_frame @0xCAD4). The desert videos bring no colours for
 * the sand and the sky: those are SKYDN.HSQ's for the hour (set_sky_palette
 * @0x388D, laid over the video's own).
 */
import { HnmFile } from "../codecs/hnm";
import type { RGB } from "../codecs/sprite";
import { GAME_TICK_HZ } from "./globeScreen";

/** Ticks per frame (DS:0xDBFF). */
export const VIDEO_TICKS: Readonly<Record<string, number>> = {
  "DFL2.HNM": 0x12,
  "MNT1.HNM": 0x10,
  "MNT2.HNM": 0x10,
  "MNT3.HNM": 0x10,
  "MNT4.HNM": 0x10,
  "SIET.HNM": 0x10,
  "PALACE.HNM": 0x10,
  "FORT.HNM": 0x10,
  "VER.HNM": 0x19,
  "CREDITS.HNM": 7,
  "DEAD.HNM": 0x42,
  "DEAD2.HNM": 0x0a,
};
export const videoFrameMs = (name: string) => ((VIDEO_TICKS[name] ?? 0x10) / GAME_TICK_HZ) * 1000;

export type FileLoader = (name: string) => Promise<Uint8Array | null>;

/** Videos read once. */
export class Videos {
  private cache = new Map<string, Promise<HnmFile | null>>();
  constructor(private load: FileLoader) {}
  get(name: string): Promise<HnmFile | null> {
    let p = this.cache.get(name);
    if (!p) {
      p = this.load(name).then(
        (b) => {
          try {
            return b ? new HnmFile(b) : null;
          } catch {
            return null;
          }
        },
        () => null,
      );
      this.cache.set(name, p);
    }
    return p;
  }
}

/** One video running: `next()` decodes a frame. */
export class VideoRun {
  readonly fb = new Uint8Array(64000);
  readonly pal: Uint8Array;
  at = -1;
  constructor(
    readonly file: HnmFile,
    readonly name: string,
  ) {
    this.pal = file.palette.slice();
  }
  get done(): boolean {
    return this.at >= this.file.frameCount - 1;
  }
  /** The next frame; false when there's none (the last one stays). */
  next(): boolean {
    if (this.done) return false;
    this.at++;
    this.file.decodeFrame(this.at, this.fb, this.pal);
    return true;
  }
  /** The frame as RGBA, `rows` high, `over` (the sky's colours) before its own. */
  rgba(over: ReadonlyMap<number, RGB> | null, rows = 152): Uint8ClampedArray<ArrayBuffer> {
    return indexedRgba(this.fb, this.pal, over, rows);
  }
}

export function indexedRgba(fb: Uint8Array, pal: Uint8Array, over: ReadonlyMap<number, RGB> | null, rows = 152): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(320 * rows * 4);
  const lut = new Uint8Array(256 * 3);
  lut.set(pal.subarray(0, 768));
  over?.forEach((c, k) => lut.set(c, k * 3));
  for (let i = 0; i < 320 * rows; i++) {
    const c = fb[i] * 3;
    out[i * 4] = lut[c];
    out[i * 4 + 1] = lut[c + 1];
    out[i * 4 + 2] = lut[c + 2];
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** The videos of a journey by the game's numbers ([487Eh], DS:0xDC00). */
export const RIDE_VIDEOS: Readonly<Record<number, string>> = { 1: "DFL2.HNM", 2: "MNT1.HNM", 3: "MNT2.HNM", 4: "MNT3.HNM", 5: "MNT4.HNM", 6: "SIET.HNM", 7: "PALACE.HNM", 9: "FORT.HNM" };

/**
 * loc_04EC6 @0x4EC6: the next video on the way: on a worm always the dunes;
 * in the air the dunes (2), up into the mountains (3), over them (4) and
 * down again (5), by how high the land ahead is (`height` 0–15).
 */
export function nextRideVideo(worm: boolean, cur: number, height: number): number {
  if (worm) return 1;
  if ((height & 0x0f) < 8) return cur <= 2 ? 2 : cur <= 4 ? 5 : 2;
  return cur <= 2 || cur === 5 ? 3 : 4;
}

/** loc_0488A: the video of arriving by air (6 a sietch, 7 the palace, 9 a fortress; a village has none: null). */
export function arrivalVideo(kind: number): number | null {
  if (kind < 0x20) return 6;
  if (kind === 0x20) return 7;
  return kind < 0x28 ? null : 9;
}
