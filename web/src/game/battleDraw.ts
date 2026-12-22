/**
 * The battle round you: the night attack picture (intro_28_night_attack_start
 * @0x0ACD), from ATTACK.HSQ: the sky (sprites 2 and 3 repeated across), the
 * place as a silhouette by its kind (DS:0x11DD), the ground (1), and the
 * shots flying over it (the frame task loc_00B45 @0x0B45, every 3 ticks):
 *
 * - bursts of 1–8 shots, one every 9 steps, from the defenders' two posts or
 *   the attackers' (DS:0x1592): slow bolts (sprites 4–19, four ways,
 *   DS:0x15A2) or fast tracers (0x14–0x1B) in any direction upwards;
 * - explosions near the horizon (0x1C–0x2D, a sprite a step);
 * - now and then the sky lights up (colours 0x80–0x9B from the palettes in
 *   sprites 0x36 / 0x37) and fades back to the night's (0x35).
 */
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { headingVector } from "../engine/travel";
import { GAME_TICK_HZ } from "./globeScreen";

/** The task's period in ms (3 ticks). */
export const BATTLE_STEP_MS = (3 / GAME_TICK_HZ) * 1000;

/** loc_0503C: the silhouette (ATTACK sprite) of a place's kind (+8). */
export function battleSprite(kind: number): number {
  if (kind < 0x20) return 0x2f;
  if (kind === 0x30) return 0x30;
  return kind < 0x28 ? 0x30 : 0x33;
}

const POSTS = [
  [0x7d, 0x65],
  [0x64, 0x65],
  [0xef, 0x7a],
  [0x10f, 0x7d],
] as const;
const BOLTS = [
  [4, -6],
  [6, -4],
  [-6, -4],
  [-4, -6],
] as const;
const FLASH_START = 0x80;
const FLASH_COUNT = 28;

interface Shot {
  x: number;
  y: number;
  sprite: number;
  dx: number;
  dy: number;
  /** a tracer's fractions (1/32 of a pixel) */
  fx: number;
  fy: number;
}

export class BattleView {
  private sprites: (Sprite | null)[] = [];
  private back = new Uint8Array(320 * 152);
  private shots: Shot[] = [];
  private night: RGB[] = [];
  private flashes: RGB[][] = [];
  private now: number[][] = [];
  private wait = 0;
  private left = 0;
  private post = 0;
  private tracer = false;
  private angle = 0;
  private bolt = 0;
  private flash = 0;
  private quiet = 0;
  private booms = 0;

  constructor(
    private file: SpriteFile,
    kind: number,
    private rnd: () => number = Math.random,
  ) {
    for (let i = 0; i < file.count; i++) {
      try {
        this.sprites.push(decodeSprite(file.data, i));
      } catch {
        this.sprites.push(null);
      }
    }
    for (let x = 0; x < 320; x += 40) {
      this.blit(this.back, 2, x, 0);
      this.blit(this.back, 3, x, 0x51);
    }
    this.blit(this.back, battleSprite(kind), 0, 0x4c);
    this.blit(this.back, 1, 0, 0x86);
    this.night = this.colours(0x35);
    this.flashes = [this.colours(0x36), this.colours(0x37)];
    this.now = this.night.map((c) => [...c]);
  }

  /** The 28 colours kept in a sprite's place (its data from +6: 6-bit levels). */
  private colours(i: number): RGB[] {
    const d = this.file.data;
    const o = this.file.palEnd + (d[this.file.palEnd + 2 * i] | (d[this.file.palEnd + 2 * i + 1] << 8)) + 6;
    const v = (k: number) => Math.floor((((d[k] ?? 0) & 63) * 255) / 63);
    return Array.from({ length: FLASH_COUNT }, (_, k) => [v(o + 3 * k), v(o + 3 * k + 1), v(o + 3 * k + 2)] as RGB);
  }

  private blit(fb: Uint8Array, i: number, x0: number, y0: number): void {
    const s = this.sprites[i];
    if (!s) return;
    for (let y = 0; y < s.height; y++) {
      const Y = y0 + y;
      if (Y < 0 || Y >= 152) continue;
      for (let x = 0; x < s.width; x++) {
        const X = x0 + x;
        const c = s.pixels[y * s.width + x];
        if (X >= 0 && X < 320 && (s.depth === 8 || c !== s.paletteOffset)) fb[Y * 320 + X] = c;
      }
    }
  }

  private int(mask: number): number {
    return Math.floor(this.rnd() * (mask + 1));
  }

  /** loc_00B45: a step of the battle. `hard`: during a massive attack bolts only, no pauses. */
  step(hard = false): { shot: boolean; boom: boolean } {
    let boom = false;
    let shot = false;
    // the sky fading back
    if (this.flash > 0) {
      this.flash--;
      if (this.flash === 0x10 || this.flash === 0x0a) this.now = this.flashes[this.flash === 0x10 ? 1 : 0].map((c) => [...c]);
      else if (this.flash < 0x10)
        this.now.forEach((c, k) => {
          for (let j = 0; j < 3; j++) c[j] += Math.trunc((this.night[k][j] - c[j]) / Math.max(1, this.flash));
        });
      if (!this.flash) this.now = this.night.map((c) => [...c]);
    }
    // explosions near the horizon
    if (this.quiet > 0 && !hard) this.quiet--;
    else if (--this.booms < 0) {
      this.booms = this.int(0x7f);
      this.quiet = this.int(0xff);
    } else {
      const y = this.int(0x7f);
      const x = this.int(0x1ff);
      if (y >= 0x30 && y < 0x60 && x < 0x140) {
        this.shots.push({ x, y, sprite: 0x1c + (y & 7), dx: 0, dy: 0, fx: 0, fy: 0 });
        boom = true;
      }
    }
    // the bursts
    if (--this.wait < 0) {
      if (--this.left < 0) {
        if (!this.int(3)) this.flash = 0x0b;
        if (!this.int(15)) this.flash = 0x11;
        this.left = this.int(7);
        this.post = this.int(3);
        this.tracer = !hard && this.int(1) === 1;
        this.bolt = this.int(3);
        this.angle = this.int(0x3f);
      } else if (this.tracer && this.int(1)) this.angle = Math.max(0, Math.min(0x3f, this.angle + (this.int(1) ? 10 : -10)));
      this.wait = 8;
      const [x, y] = POSTS[this.post];
      if (this.tracer) {
        const v = headingVector((this.angle + 0xe0) & 0xff);
        this.shots.push({ x, y, sprite: 0x14, dx: v.dx, dy: v.bx, fx: 0, fy: 0 });
      } else this.shots.push({ x, y, sprite: 4 + 4 * this.bolt, dx: BOLTS[this.bolt][0], dy: BOLTS[this.bolt][1], fx: 0, fy: 0 });
      shot = true;
    }
    this.shots = this.shots.filter((s) => {
      if (s.sprite < 0x14) {
        s.sprite = (s.sprite & ~3) + this.int(3);
        s.x += s.dx;
        s.y += s.dy;
      } else if (s.sprite < 0x1c) {
        s.sprite = 0x14 + this.int(7);
        // loc_00CEA twice: its direction in 32nds of a pixel
        s.fx += s.dx * 8;
        s.fy += s.dy * 8;
        const mx = Math.trunc(s.fx / 32);
        const my = Math.trunc(s.fy / 32);
        s.fx -= mx * 32;
        s.fy -= my * 32;
        s.x += mx;
        s.y += my;
      } else if (++s.sprite > 0x2d) return false;
      return s.x < 0x140 && s.x > -20 && s.y > -20;
    });
    return { shot, boom };
  }

  /** The picture now, 320×152 RGBA. */
  rgba(): Uint8ClampedArray<ArrayBuffer> {
    const fb = this.back.slice();
    for (const s of this.shots) {
      const sp = this.sprites[s.sprite];
      if (sp) this.blit(fb, s.sprite, Math.round(s.x) - (sp.width >> 1), Math.round(s.y) - (sp.height >> 1));
    }
    const out = new Uint8ClampedArray(320 * 152 * 4);
    for (let i = 0; i < fb.length; i++) {
      const v = fb[i];
      const c = v >= FLASH_START && v < FLASH_START + FLASH_COUNT ? this.now[v - FLASH_START] : this.file.palette.get(v) ?? [0, 0, 0];
      out[i * 4] = c[0];
      out[i * 4 + 1] = c[1];
      out[i * 4 + 2] = c[2];
      out[i * 4 + 3] = 255;
    }
    return out;
  }
}
