/**
 * The story's pictures put together for the Play tab: the stills of a scene
 * (the night, the kiss, the two of them in the hall, the prospectors' map),
 * the mirror, and the end of the game as films (THE END, the cast, the
 * credits). A room behind them is the profile's HD picture when there is
 * one (`hd`), else the game's.
 */
import type { GameFont } from "../codecs/font";
import type { RGB, SpriteFile } from "../codecs/sprite";
import { skyPalette, skyPaletteId, skyTiles } from "../codecs/sky";
import { talkAnimation } from "../codecs/portrait";
import type { GameMemory } from "../engine/memory";
import { characterLook, portraitFace, renderScene, type Scene, type SceneFiles } from "../engine/scene";
import type { SceneShot } from "../engine/scenes";
import { type Film, type FilmCtx, ticksMs } from "./films";
import { drawText, TALL_STEP } from "./globeScreen";
import { portraitOf } from "./hdPrompts";
import {
  baronPic,
  CARD_TICKS,
  CAST,
  castString,
  castTitlePic,
  clearPic,
  type Head,
  kissPic,
  KISS_ROOM,
  loversPic,
  mirrorPic,
  pairPic,
  paulCardPic,
  paulFace,
  type Pic,
  PIC_H,
  PIC_W,
  putHead,
  putSprite,
  roomPic,
  sunsetPic,
  theEndPic,
} from "./storyArt";
import { type Videos, videoFrameMs, VideoRun } from "./videos";
import { drawBubbleText, layoutText, LINE_STEP } from "./bubble";
import { END_TELLER, END_VIDEO } from "../engine/ending";

export interface ShotArt {
  mem: GameMemory;
  files: SceneFiles;
  head: (name: string) => Promise<Head | null>;
  /** the HD picture of a room without anybody (null: none) */
  hd: ((scene: Scene) => Promise<CanvasImageSource | null>) | null;
}

/** A picture in two layers: what's behind (an HD picture, or a part of it), and the game's pixels before it. */
export interface Still {
  name: string;
  back: { image: CanvasImageSource; x: number; y: number; w: number; h: number } | null;
  front: Pic;
}
/** Canvas pixels per game pixel with an HD picture behind. */
export const HD_SCALE = 4;
export const stillScale = (s: Still) => (s.back ? HD_SCALE : 1);

function scratch(pic: Pic): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = PIC_W;
  c.height = pic.length / 4 / PIC_W;
  c.getContext("2d")!.putImageData(new ImageData(pic, PIC_W, c.height), 0, 0);
  return c;
}
const fronts = new WeakMap<Pic, HTMLCanvasElement>();
/** Draw a still onto a canvas `scale` pixels per game pixel, at (0, 0). */
export function drawStill(ctx: FilmCtx, s: Still, scale: number, alpha = 1): void {
  ctx.globalAlpha = alpha;
  if (s.back) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    const b = s.back;
    ctx.drawImage(b.image, b.x, b.y, b.w, b.h, 0, 0, PIC_W * scale, PIC_H * scale);
  }
  let f = fronts.get(s.front);
  if (!f) fronts.set(s.front, (f = scratch(s.front)));
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(f, 0, 0, PIC_W * scale, PIC_H * scale);
  ctx.globalAlpha = 1;
}

const sheet = (a: ShotArt, n: string) => a.files.sheet(n).then((s) => s?.file ?? null);

/** A room as the back of a still: its HD picture (whole, or the part `r`), else its pixels under `front`. */
async function before(a: ShotArt, scene: Scene, name: string, front: Pic, under: SpriteFile | null, r: { x: number; y: number; w: number; h: number } = { x: 0, y: 0, w: PIC_W, h: PIC_H }): Promise<Still> {
  const image = a.hd ? await a.hd(scene).catch(() => null) : null;
  if (image) {
    const { width, height } = image as HTMLCanvasElement;
    const k = width / PIC_W;
    const kv = height / PIC_H;
    return { name, back: { image, x: r.x * k, y: r.y * kv, w: r.w * k, h: r.h * kv }, front };
  }
  const room = roomPic(scene, under);
  const pic = new Uint8ClampedArray(front.length);
  for (let y = 0; y < PIC_H; y++)
    for (let x = 0; x < PIC_W; x++) {
      const o = (y * PIC_W + x) * 4;
      const sx = r.x + Math.floor((x * r.w) / PIC_W);
      const sy = Math.min(PIC_H - 1, r.y + Math.floor((y * r.h) / PIC_H));
      const s = (sy * PIC_W + sx) * 4;
      if (front[o + 3]) pic.set(front.subarray(o, o + 4), o);
      else pic.set(room.subarray(s, s + 4), o);
    }
  return { name, back: null, front: pic };
}

/** What a shot shows in place of the room (null: the room itself). */
export async function shotStill(shot: SceneShot, a: ShotArt): Promise<Still | null> {
  if (shot.picture === "night" || shot.picture === "kiss") {
    const scene = await renderScene(a.mem, a.files, []);
    const ck = await sheet(a, "CHANKISS.HSQ");
    if (!scene || !ck) return null;
    return shot.picture === "night" ? before(a, scene, "night", loversPic(ck, scene.palette), ck) : before(a, scene, "kiss", kissPic(ck, scene.palette), ck, KISS_ROOM);
  }
  if (shot.dissolve) {
    // loc_01498: Chani and Paul before the hall with everybody in it
    const scene = await renderScene(a.mem, a.files, shot.cast);
    if (!scene) return null;
    const pic = pairPic(await a.head("CHAN.HSQ"), await a.head("PAUL.HSQ"), paulFace(a.mem));
    return before(a, scene, "hall", pic, null);
  }
  return null;
}

/** The mirror in Paul's room (loc_00ED0; Chani beside him when she's with him, DS:0x10 bit 7). */
export async function mirrorStill(a: ShotArt): Promise<Still | null> {
  const m = await sheet(a, "MIRROR.HSQ");
  if (!m) return null;
  return { name: "mirror", back: null, front: mirrorPic(m, await a.head("PAUL.HSQ"), paulFace(a.mem), a.mem.u16(0x10) & 0x80 ? await a.head("CHAN.HSQ") : null) };
}

/** DS:0x224C: the end's words, and DS:0x2254: the box with the one who tells it */
const END_WORDS = { x: 0x10, y: 0, w: 0x120, h: 0x42, left: 0x48, right: 0x10, edge: 8 } as const;
const END_BOX = { x0: 0x14, y0: 3, x1: 0x51, y1: 0x40, fill: 0xf2, line: 0xfd } as const;
/**
 * The game over (loc_00D8E): the last of DEAD.HNM (the sand, Paul's ring in
 * it), the words over it without a bubble, and in a small box the one who
 * tells it, from the two small pictures at the end of their file (DS:0x225D).
 */
export async function endStill(a: ShotArt, videos: Videos, reason: number, tall: GameFont, words: readonly number[], screen: ReadonlyMap<number, RGB> | null): Promise<Still | null> {
  const film = await videos.get(END_VIDEO);
  if (!film) return null;
  const run = new VideoRun(film, END_VIDEO);
  while (run.next());
  const pic = run.rgba(null, PIC_H);
  // the colours the video doesn't set are the screen's from before
  const colour = (c: number): RGB => {
    const own: RGB = [run.pal[c * 3], run.pal[c * 3 + 1], run.pal[c * 3 + 2]];
    return own.some((v) => v) ? own : screen?.get(c) ?? own;
  };
  const around = new Map(Array.from({ length: 256 }, (_, c) => [c, colour(c)] as const));
  const put = (x: number, y: number, c: RGB) => x >= 0 && y >= 0 && x < PIC_W && y < PIC_H && pic.set([...c, 255], (y * PIC_W + x) * 4);
  const w = END_WORDS;
  const lines = layoutText(tall, words, w.w - w.left - w.right);
  const y0 = w.y + w.edge + Math.max(0, (w.h - 2 * w.edge - lines.length * LINE_STEP) >> 1);
  drawBubbleText(tall, { rect: { x: w.x, y: w.y, w: w.w, h: w.h }, lines, x: w.x + w.left, y: y0 }, (x, y, c) => put(x, y, colour(c)));
  const who = END_TELLER[reason];
  const head = who === undefined ? null : await sheet(a, portraitOf(who) ?? "");
  if (head) {
    const b = END_BOX;
    for (let y = b.y0; y < b.y1; y++) for (let x = b.x0; x < b.x1; x++) put(x, y, colour(y === b.y0 || y === b.y1 - 1 || x === b.x0 || x === b.x1 - 1 ? b.line : b.fill));
    for (const n of [head.count - 3, head.count - 2]) putSprite(pic, head, n, b.x0 + 1, b.y0 + 1, around);
  }
  return { name: "dead", back: null, front: pic };
}

interface Slide {
  still: Still;
  fade: number;
  stay: number;
}
/** Stills one after another, each mixing in over the one before; the last one stays (stay: Infinity) until it's clicked away. */
function slides(list: Slide[], rows = PIC_H): Film {
  const scale = Math.max(...list.map((s) => stillScale(s.still)));
  return {
    width: PIC_W * scale,
    height: rows * scale,
    draw(ctx, ms) {
      let t = ms;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        const last = i === list.length - 1;
        if (t < s.fade + s.stay || last) {
          if (i && t < s.fade) drawStill(ctx, list[i - 1].still, scale);
          else ctx.clearRect(0, 0, PIC_W * scale, PIC_H * scale);
          drawStill(ctx, s.still, scale, s.fade ? Math.min(1, t / s.fade) : 1);
          return t < s.fade + s.stay;
        }
        t -= s.fade + s.stay;
      }
      return false;
    },
  };
}
const plain = (name: string, front: Pic): Still => ({ name, back: null, front });
const black = plain("black", (() => {
  const p = clearPic();
  for (let i = 3; i < p.length; i += 4) p[i] = 255;
  return p;
})());

/** loc_01498 / loc_014AC / loc_014C9: the sunset, the hawk, THE END (until it's clicked away). */
export async function endFilm(a: ShotArt): Promise<Film | null> {
  const f = await sheet(a, "FINAL.HSQ");
  if (!f) return null;
  const sunset = sunsetPic(f, await a.head("CHAN.HSQ"), await a.head("PAUL.HSQ"), paulFace(a.mem));
  return slides([
    { still: black, fade: 600, stay: 300 },
    { still: plain("sunset", sunset), fade: 3800, stay: 5000 },
    { still: black, fade: 1600, stay: 200 },
    { still: plain("hawk", theEndPic(f, false)), fade: 800, stay: ticksMs(300) },
    { still: plain("theEnd", theEndPic(f, true)), fade: 2600, stay: Infinity },
  ], 200);
}

/** Paul's vision after the Water of Life (@0x2CF5: VIS.HSQ, 3 hours). */
export async function visionFilm(a: ShotArt): Promise<Film | null> {
  const f = await sheet(a, "VIS.HSQ");
  if (!f) return null;
  const pic = clearPic();
  putSprite(pic, f, 0, 0, 0);
  return slides([
    { still: black, fade: 700, stay: 100 },
    { still: plain("vision", pic), fade: 1500, stay: 4500 },
    { still: black, fade: 900, stay: 50 },
  ]);
}

/** loc_0167C: the cast in order of appearance, each with their room and their name below, the credits, the sunset. */
export async function castFilm(a: ShotArt, o: { videos: Videos; font: GameFont | null; name: (str: number) => number[] }): Promise<Film | null> {
  const f = await sheet(a, "FINAL.HSQ");
  if (!f) return null;
  const cards: { still: Still | null; label: HTMLCanvasElement | null; ms: number }[] = [];
  const credits = await o.videos.get("CREDITS.HNM");
  for (const [i, c] of CAST.entries()) {
    let still: Still | null = null;
    if (c.kind === "title") still = plain("title", castTitlePic(f));
    else if (c.kind === "sunset") still = plain("sunset", sunsetPic(f, await a.head("CHAN.HSQ"), await a.head("PAUL.HSQ"), paulFace(a.mem)));
    else if (c.kind === "paul") {
      const [sky, dn, sand, paul] = [await sheet(a, "SKY.HSQ"), await sheet(a, "SKYDN.HSQ"), await sheet(a, "INTDS.HSQ"), await a.head("PAUL.HSQ")];
      const t = a.mem.u16(2);
      if (sand) {
        const pic = paulCardPic(sky ? skyTiles(sky) : null, dn ? skyPalette(dn, skyPaletteId(t & 15, (t >> 4) & 7), "SKYDN.HSQ") : null, sand);
        if (paul) putHead(pic, paul, talkAnimation(paul.portrait, paulFace(a.mem))[0]);
        still = plain("paul", pic);
      }
    } else if (c.who !== undefined) {
      const m = a.mem.clone();
      if (c.room !== undefined) {
        m.set16(4, c.room);
        m.set16(6, c.at!);
      }
      const head = await a.head(portraitOf(characterLook(m, c.who).look) ?? "");
      const front = clearPic();
      const who = c.who;
      const put = (pic: Pic) => {
        if (!head) return;
        const { face, shift } = portraitFace(m, who);
        // @0x16B4: moved to the card's column when it stands further left
        putHead(pic, head, talkAnimation(head.portrait, face, shift)[0], c.dx ? Math.max(0, c.dx - head.portrait.x) : 0);
      };
      if (c.kind === "baron") {
        const back = await sheet(a, "BACK.HSQ");
        const pic = back ? baronPic(back) : front;
        put(pic);
        still = plain("baron", pic);
      } else {
        const scene = await renderScene(m, a.files, []);
        put(front);
        still = scene ? await before(a, scene, `cast ${c.who}`, front, null) : plain(`cast ${c.who}`, front);
      }
    }
    if (c.kind === "credits") {
      if (credits) cards.push({ still: null, label: null, ms: credits.frameCount * videoFrameMs("CREDITS.HNM") });
      continue;
    }
    if (!still) continue;
    const codes = c.kind === "title" || c.kind === "sunset" ? [] : o.name(castString(i));
    cards.push({ still, label: codes.length && o.font ? label(o.font, codes) : null, ms: c.kind === "sunset" ? 6000 : ticksMs(CARD_TICKS) });
  }
  const scale = Math.max(1, ...cards.map((c) => (c.still ? stillScale(c.still) : 1)));
  let run: VideoRun | null = null;
  const screen = document.createElement("canvas");
  screen.width = PIC_W;
  screen.height = PIC_H;
  return {
    width: PIC_W * scale,
    height: 200 * scale,
    draw(ctx, ms) {
      let t = ms;
      for (const c of cards) {
        if (t >= c.ms) {
          t -= c.ms;
          continue;
        }
        ctx.fillStyle = "#000";
        ctx.fillRect(0, 0, PIC_W * scale, 200 * scale);
        // in and out through black, as its colours do
        const k = Math.min(1, t / 400, (c.ms - t) / 400);
        if (c.still) {
          drawStill(ctx, c.still, scale);
          if (c.label) {
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(c.label, 10 * scale, 157 * scale, c.label.width * scale, c.label.height * scale);
          }
          ctx.globalAlpha = 1 - k;
          ctx.fillRect(0, 0, PIC_W * scale, 200 * scale);
          ctx.globalAlpha = 1;
        } else if (credits) {
          run ??= new VideoRun(credits, "CREDITS.HNM");
          const n = Math.min(credits.frameCount - 1, Math.floor(t / videoFrameMs("CREDITS.HNM")));
          let moved = false;
          while (run.at < n && run.next()) moved = true;
          if (moved) screen.getContext("2d")!.putImageData(new ImageData(run.rgba(null), PIC_W, PIC_H), 0, 0);
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(screen, 0, 0, PIC_W * scale, PIC_H * scale);
        }
        return true;
      }
      return false;
    },
  };
}
/** A name in the game's tall letters. */
function label(font: GameFont, codes: number[]): HTMLCanvasElement {
  const fb = new Uint8Array(PIC_W * PIC_H);
  drawText(fb, font, codes, 0, 0, 1, null, TALL_STEP);
  const h = font.height + 1;
  const px = new Uint8ClampedArray(PIC_W * h * 4);
  const ink: RGB = [240, 214, 140];
  for (let i = 0; i < PIC_W * h; i++) if (fb[i]) px.set([...ink, 255], i * 4);
  const c = document.createElement("canvas");
  c.width = PIC_W;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(px, PIC_W, h), 0, 0);
  return c;
}
