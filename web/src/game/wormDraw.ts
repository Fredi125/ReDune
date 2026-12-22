/**
 * The worm you ride, seen from its back: VER.HSQ's four pieces moved by
 * VER.BIN (resource 0xBE), drawn over the dunes video a frame each time
 * (loc_04285 @0x4285 sets it up, loc_04D6C @0x4D6C draws a frame).
 *
 * VER.BIN is an animation block like the talking heads' (codecs/portrait.ts)
 * without the size word: x, y (0, 9), the far corner, then at +8 where the
 * animation table starts, from there; +10 the group table (offsets from
 * +10): pieces [sprite + 1, dx, dy] ended by 0; the one animation, 238
 * frames of groups + 2, 0 ends a frame, 0xFF the animation (it loops).
 */
import { decodeSprite, type Sprite, type SpriteFile } from "../codecs/sprite";

const u16 = (d: Uint8Array, o: number) => d[o] | (d[o + 1] << 8);

export class WormBack {
  readonly x: number;
  readonly y: number;
  readonly frames: number[][] = [];
  private groups: [number, number, number][][] = [];
  private sprites: (Sprite | null)[] = [];

  constructor(bin: Uint8Array, sheet: SpriteFile) {
    this.x = u16(bin, 0);
    this.y = u16(bin, 2);
    const table = 8 + u16(bin, 8);
    let fr: number[] = [];
    let most = 0;
    for (let p = table + u16(bin, table); p < bin.length && bin[p] !== 0xff; p++) {
      let v = bin[p];
      if (!v) {
        this.frames.push(fr);
        fr = [];
        continue;
      }
      if (v === 1) v = 0x100 + bin[++p];
      fr.push(v - 2);
      most = Math.max(most, v - 2);
    }
    for (let g = 0; g <= most; g++) {
      const pieces: [number, number, number][] = [];
      for (let p = 10 + u16(bin, 10 + 2 * g); p + 2 < bin.length && bin[p]; p += 3) pieces.push([bin[p] - 1, bin[p + 1], bin[p + 2]]);
      this.groups.push(pieces);
    }
    for (let i = 0; i < sheet.count; i++) {
      try {
        this.sprites.push(decodeSprite(sheet.data, i));
      } catch {
        this.sprites.push(null);
      }
    }
  }

  /** Frame n over a 320-wide indexed picture. */
  draw(fb: Uint8Array, n: number, rows = 152): void {
    if (!this.frames.length) return;
    for (const g of this.frames[n % this.frames.length])
      for (const [i, dx, dy] of this.groups[g] ?? []) {
        const s = this.sprites[i];
        if (!s) continue;
        for (let y = 0; y < s.height; y++) {
          const Y = this.y + dy + y;
          if (Y >= rows) break;
          for (let x = 0; x < s.width; x++) {
            const X = this.x + dx + x;
            const c = s.pixels[y * s.width + x];
            if (X < 320 && c !== s.paletteOffset) fb[Y * 320 + X] = c;
          }
        }
      }
  }
}
