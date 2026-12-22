/**
 * The vision behind somebody Paul hears from afar (loc_02C9A: VIS.HSQ), as it
 * moves (loc_02CC7 → DN386's second table, 0x0A @0x3405, every 6 ticks):
 * the colours 0x80–0xBF go round by one, and a wave runs down the picture,
 * each row pushed up to five pixels aside.
 */
import { decodeSprite, type RGB, type SpriteFile } from "../codecs/sprite";
import { blitSprite } from "./roomRender";

export const VISION_TICKS = 6;
const W = 320;
const H = 152;
/** the wave's part of the picture: DS:0x1478 */
const AREA = { x0: 8, x1: 0x138, rows: 0x94 } as const;
/** @0x338C: how far each of the wave's 116 rows is pushed */
const RUNS: readonly (readonly [number, number])[] = [
  [1, 9], [2, 7], [3, 6], [4, 6], [5, 9], [4, 7], [3, 6], [2, 5], [1, 4], [0, 3],
  [-1, 3], [-2, 4], [-3, 5], [-4, 6], [-5, 9], [-4, 6], [-3, 6], [-2, 7], [-1, 8],
];
export const WAVE: readonly number[] = RUNS.flatMap(([v, n]) => Array<number>(n).fill(v));

/** How far row `y` is pushed at step `n`. */
export function wavePush(y: number, n: number): number {
  if (y >= AREA.rows) return 0;
  return WAVE[(((y - n) % AREA.rows) + AREA.rows) % AREA.rows] ?? 0;
}

export class VisionPicture {
  private readonly index = new Uint8Array(W * H);
  private readonly palette: Map<number, RGB>;
  constructor(file: SpriteFile) {
    this.palette = file.palette;
    blitSprite(decodeSprite(file.data, 0), 0, 0, 0, 0, (x, y, c) => x >= 0 && y >= 0 && x < W && y < H && (this.index[y * W + x] = c));
  }
  rgba(n: number): Uint8ClampedArray<ArrayBuffer> {
    const out = new Uint8ClampedArray(W * H * 4);
    const lut = Array.from({ length: 256 }, (_, c) => this.palette.get(c >= 0x80 && c < 0xc0 ? 0x80 + ((c - 0x80 + n) & 0x3f) : c) ?? [0, 0, 0]);
    for (let y = 0; y < H; y++) {
      const by = wavePush(y, n);
      for (let x = 0; x < W; x++) {
        const from = by && x >= AREA.x0 + by && x < AREA.x1 + by ? x - by : x;
        const [r, g, b] = lut[this.index[y * W + from]];
        const o = (y * W + x) * 4;
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = 255;
      }
    }
    return out;
  }
}
