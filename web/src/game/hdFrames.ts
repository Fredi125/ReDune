/**
 * Which HD pictures go over a frame of the game, and where: the Game tab's
 * eyes (GameStudio pushes every frame through `HdFrames`, the renderer draws
 * what comes back).
 *
 * A frame by itself says a lot (`plain`): the room it shows, the light, the
 * people and machines in it, one of Paul's visions. But while the game changes
 * its picture a frame is part one thing and part another, so `HdFrames` also
 * keeps **the last picture that stood still** and compares (`changing`):
 *
 * - **the old picture** stays HD where the game hasn't drawn over it yet: a
 *   pixel that still has its colour. The renderer keeps a copy of what it last
 *   showed (`OldLayer`), people at their spots and all.
 * - **the new one** is known by the pixels that changed, not by the whole
 *   frame: once they match a room's, its HD picture comes in on exactly those.
 *   That follows every effect that draws in place, in whatever order: the
 *   dissolves, the map's blocks, the communications room's fizzle.
 * - **the flip** (Paul's mirror) squeezes the picture: the old one, then the
 *   new one, are squeezed with it (hdTransitions.ts).
 * - **a new palette** first, then the new picture (the map): the old colours
 *   are followed to their new ones.
 *
 * And a sietch's pool: the game's rings of coarse blocks are taken off the
 * frame before it's read, and the renderer lets a smooth one run over the HD
 * picture (`FrameOverlay.ring`).
 */
import { buildMask, drawnTest, ENTER, MOSAIC_OFFSETS, mosaicMask, mosaicMatch, mosaicSource, rivalsOf, type FrameMatch, type Plate, ROOM_H, ROOM_W, SCREEN_H } from "./hdOverlay";
import { bandTransfer, colourTransfer, coloursImage, findRoomLit, frameVotes, lightOf, pickKey, REF_SKY, relightAll } from "./hdSky";
import { type CharLayer, findCharacters, placeCharacters } from "./hdChars";
import { colourStamps, findVehicles, placeVehicles, vehicleColourMap } from "./hdVehicles";
import type { CharAtlas, HdRoom } from "./hdRooms";
import type { FrameOverlay, OldLayer } from "./renderer";
import { FLIP_HEIGHT, flipBorders, flipMatch, flipStepRows, ring, RING_COUNT } from "./hdTransitions";

const N = ROOM_W * ROOM_H;

export interface HdShown {
  overlay: FrameOverlay | null;
  /** what the renderer showed before the picture began to change, where it's still there */
  old: OldLayer | null;
}
const NOTHING: HdShown = { overlay: null, old: null };

/** The last picture that stood still. */
interface Still {
  px: Int32Array;
  plate: Plate | null;
  /** an HD picture was shown for it */
  hd: boolean;
  /** …with this many figures and machines on it */
  figures: number;
}
/** The picture is changing. */
interface Change {
  id: number;
  /** pixels that never changed since */
  alive: Uint8Array;
  /** share of the room's pixels that changed since, and in how many frames it grew */
  gone: number;
  grew: number;
  /** frames without movement */
  rest: number;
  /** black rows above and below in the picture that stood still */
  border: number;
  /** the picture that stood still is all blocks by itself */
  blocky: boolean;
  /** it has been squeezed flat, or all black: the old picture is over */
  over: boolean;
}

/** Up to this share of the pixels may differ from the still picture: the cursor, a small animation. */
const SAME = 0.015;
/** No new frame for this long (ms): the picture stands still. (The game sends a frame only when its screen changes.) */
export const STILL_MS = 110;

const px6 = (f: Uint8Array, o: number) => ((f[o] >> 2) << 12) | ((f[o + 1] >> 2) << 6) | (f[o + 2] >> 2);
const plateAt = (p: Plate, i: number) => (p.valid[i] ? (p.rgb6[i * 3] << 12) | (p.rgb6[i * 3 + 1] << 6) | p.rgb6[i * 3 + 2] : -1);
/** A fixed "random" number per pixel, 0–1 (for pixels that can't tell which picture they show). */
const HASH = Float32Array.from({ length: N }, (_, i) => ((Math.imul(i ^ (i >>> 7), 0x9e3779b1) >>> 8) & 0xffff) / 0x10000);

/** Counts, per dissolve pass (a pixel's place in its 4×4 square) and per 8×8 block, how much of a picture is there. */
class Tally {
  private yes = [new Int32Array(16), new Int32Array((ROOM_W / 8) * (ROOM_H / 8))];
  private all = [new Int32Array(16), new Int32Array((ROOM_W / 8) * (ROOM_H / 8))];
  private n = 0;
  private y = 0;
  private byPass = false;
  share = 0;
  add(x: number, y: number, there: boolean): void {
    const g = (y & 3) * 4 + (x & 3);
    const b = (y >> 3) * (ROOM_W / 8) + (x >> 3);
    this.all[0][g]++;
    this.all[1][b]++;
    this.n++;
    if (there) {
      this.yes[0][g]++;
      this.yes[1][b]++;
      this.y++;
    }
  }
  close(): void {
    this.share = this.n ? this.y / this.n : 0;
    // a dissolve: nearly every pass is all there, or gone
    let mixed = 0;
    for (let g = 0; g < 16; g++) {
      const f = this.all[0][g] ? this.yes[0][g] / this.all[0][g] : 0;
      if (f > 0.2 && f < 0.8) mixed++;
    }
    this.byPass = mixed <= 2;
  }
  /** Is it there at a pixel that can't tell? */
  says(x: number, y: number, i: number): boolean {
    if (this.byPass) {
      const g = (y & 3) * 4 + (x & 3);
      return this.share > 0 && this.yes[0][g] * 2 >= this.all[0][g];
    }
    const b = (y >> 3) * (ROOM_W / 8) + (x >> 3);
    const f = this.all[1][b] >= 4 ? this.yes[1][b] / this.all[1][b] : this.share;
    return f >= 0.9 || (f > 0.1 && HASH[i] < f);
  }
}

/** The mosaic a frame is made of: per band of 8 rows the block size (0 = not blocks), or null when it isn't one. */
function blockSizes(px: Int32Array): (0 | 2 | 4 | 8)[] | null {
  const out: (0 | 2 | 4 | 8)[] = [];
  let n = 0;
  for (let band = 0; band < ROOM_H / 8; band++) {
    let size: 0 | 2 | 4 | 8 = 0;
    for (const k of [8, 4, 2] as const) {
      let ok = 0;
      let lit = 0;
      const e = k - 1;
      const h = k >> 1;
      for (let x = 0; x < ROOM_W; x += 8)
        for (let j = 0; j < 8; j += k) {
          const i = (band * 8 + j) * ROOM_W + x;
          const c = px[i];
          const same = c === px[i + e] && c === px[i + e * ROOM_W] && c === px[i + e * ROOM_W + e] && c === px[i + h * ROOM_W + h] && c === px[i + (h - 1) * ROOM_W + h];
          // (black blocks say nothing: a dissolve half way is mostly black too)
          if (same && c === 0) continue;
          lit++;
          if (same) ok++;
        }
      if (lit >= 8 && ok >= lit * 0.95) {
        size = k;
        break;
      }
    }
    if (size) n++;
    out.push(size);
  }
  return n >= (ROOM_H / 8) * 0.8 ? out : null;
}

export class HdFrames {
  on = true;
  /** false: read each frame by itself (as before Dec 2026; for the tests to compare with) */
  follow = true;
  /** The characters' and vehicles' HD pictures (hdRooms.ts buildCharAtlas). */
  charAtlas: CharAtlas | null = null;

  private rooms: readonly HdRoom[] = [];
  private plates: Plate[] = [];
  private last: Plate | null = null;
  private mask = new Uint8Array(ROOM_W * SCREEN_H);
  /** The previous frame (to follow a dissolve over the old picture), and its layout. */
  private prev: Uint8Array | null = null;
  private prevStride = 0;
  /** The light the sky-lit plates are coloured for (the last one the game showed exactly). */
  private light = REF_SKY;
  /** Sky-lit views: the frame's colours per index, the same as RGBA per view pixel, and a counter bumped when they change. */
  private votes = new Int32Array(256);
  private lastVotes = new Int32Array(256).fill(-2);
  private cur = new Uint8Array(N * 4);
  /** The colour map from the picture in use (`tintKey`) to the frame's colours. */
  private coeffs = new Float32Array(N * 12);
  private tintKey = "";
  private curVersion = 0;
  /** The room pixels that differ from the empty room, before gap closing, and the figures moved to their spots. */
  private raw = new Uint8Array(N);
  /** pixels the machines are drawn on */
  private taken = new Uint8Array(N);
  private chars: CharLayer = { idx: new Uint8Array(N), list: [] };
  /** The last frame of a room drawn plainly (not mid-transition): its room rows, mask and overlay, for the game's mosaics of it (hdOverlay.ts mosaicMatch). */
  private clean: { plate: Plate; stride: number; frame: Uint8Array; mask: Uint8Array; out: FrameOverlay } | null = null;

  /** …and the one shown before the picture last changed. */
  private kept: { plate: Plate; stride: number; frame: Uint8Array; mask: Uint8Array; out: FrameOverlay } | null = null;

  // following changes
  private px = new Int32Array(N);
  private before = new Int32Array(N);
  private hasBefore = false;
  private at = 0;
  private still: Still | null = null;
  private change: Change | null = null;
  private ids = 0;
  /** what the last frame showed, read by itself */
  private shown: { plate: Plate | null; hd: boolean; figures: number } = { plate: null, hd: false, figures: 0 };
  /** the last room shown with an HD picture: the likeliest to come back */
  private lastRoom: Plate | null = null;
  private oldMask = new Uint8Array(ROOM_W * SCREEN_H);
  private newMask = new Uint8Array(ROOM_W * SCREEN_H);
  private newRaw = new Uint8Array(N);
  /** how much of the coming room is there (sort) */
  private come = new Tally();
  private work: Uint8Array | null = null;

  /**
   * The rooms with HD pictures (nothing happens when they're the same). True
   * when they changed. What it knows of the rooms that stay is kept: at every
   * step in the old station a few of them change (stationSet.ts), and it goes
   * on following the frame. Another set can also come in just as the game
   * draws one out: what's on the screen is still the old one then.
   */
  setRooms(rooms: readonly HdRoom[]): boolean {
    if (this.rooms === rooms) return false;
    const had = new Set(this.plates);
    this.rooms = rooms;
    this.plates = rooms.map((x) => x.plate);
    const here = new Set(this.plates);
    const known = (p: Plate | null) => (p && here.has(p) ? p : null);
    if (rooms.some((r) => r.sky && !had.has(r.plate))) {
      // views it hasn't seen: all of them in one light again (the loader colours them for daytime)
      this.light = REF_SKY;
      relightAll(rooms, REF_SKY);
      this.lastVotes.fill(-2);
    }
    this.tintKey = "";
    this.last = known(this.last);
    this.lastRoom = known(this.lastRoom);
    if (this.clean && !here.has(this.clean.plate)) this.clean = null;
    if (this.kept && !here.has(this.kept.plate)) this.kept = null;
    this.shown = { ...this.shown, plate: known(this.shown.plate) };
    if (this.still) this.still.plate = known(this.still.plate);
    return true;
  }

  /** Work out ahead which rooms look alike (a quarter of a second for a whole pack), not at the first step. */
  warm(): void {
    if (this.plates.length) rivalsOf(this.plates, this.plates[0]);
  }

  private reset(): HdShown {
    this.prev = null;
    this.clean = null;
    this.still = null;
    this.change = null;
    this.hasBefore = false;
    return NOTHING;
  }

  /**
   * What goes over this frame. `now` in ms. When an old layer comes back, push
   * the same frame again once no other has come for STILL_MS: the change is
   * over then, and what's left of the old picture goes.
   */
  push(frame: Uint8Array | null, stride: number, w: number, h: number, now: number): HdShown {
    if (!this.on || !this.rooms.length || !frame || w !== ROOM_W || h !== SCREEN_H) return this.reset();
    if (!this.follow) return { overlay: this.plain(frame, stride).overlay, old: null };
    const px = this.before;
    this.before = this.px;
    this.px = px;
    for (let i = 0, o = 0; i < N; i++, o += stride) px[i] = px6(frame, o);
    // the pool's ring, off the frame
    let ringNo = 0;
    const pool = this.last ?? this.still?.plate ?? null;
    if (pool && isPool(pool)) {
      ringNo = ringIn(px, pool);
      if (ringNo) {
        if (this.work?.length !== frame.length) this.work = new Uint8Array(frame.length);
        this.work.set(frame);
        frame = this.work;
        takeOffRing(px, frame, stride, pool, ringNo);
      }
    }
    if (this.hasBefore && now - this.at > STILL_MS) this.settle(this.before);
    this.hasBefore = true;
    this.at = now;
    const out = this.read(frame, stride, px);
    if (ringNo && out.overlay && !out.old) out.overlay.ring = ringNo;
    else if (out.overlay?.ring) out.overlay.ring = 0;
    return out;
  }

  /**
   * What was made of the last frame may not be the last word on it: a change is
   * under way, or a room looked half drawn (black parts of a room and what isn't
   * drawn yet look the same). Pushed again once nothing has come for STILL_MS,
   * the frame is read as a picture that stands still.
   */
  get unsettled(): boolean {
    return this.hasBefore && (this.change !== null || (this.shown.plate !== null && this.clean === null));
  }

  /** This picture stands still now. */
  private settle(px: Int32Array): void {
    const st = (this.still ??= { px: new Int32Array(N), plate: null, hd: false, figures: 0 });
    st.px.set(px);
    st.plate = this.shown.plate;
    st.hd = this.shown.hd;
    st.figures = this.shown.figures;
    this.change = null;
  }

  private read(frame: Uint8Array, stride: number, px: Int32Array): HdShown {
    const st = this.still;
    if (!st) {
      const p = this.plain(frame, stride);
      if (p.whole) this.settle(px);
      return { overlay: p.overlay, old: null };
    }
    let other = 0;
    for (let i = 0; i < N; i += 5) if (px[i] !== st.px[i]) other++;
    if (other < (N / 5) * SAME) {
      this.change = null;
      let p = this.plain(frame, stride);
      // (a few pixels of a slow effect aren't a room being drawn in: read the frame as it stands)
      if (p.match?.mode === "reveal" && p.plate === st.plate) p = this.plain(frame, stride);
      return { overlay: p.overlay, old: null };
    }
    return this.changing(frame, stride, px, st);
  }

  private begin(st: Still): Change {
    // the room as it was, people and all, for when it comes back (the layers are used again every frame)
    const k = this.clean;
    if (k) {
      const { chars } = k.out;
      this.kept = { ...k, frame: k.frame.slice(), mask: k.mask.slice(), out: { ...k.out, chars: chars && { ...chars, idx: chars.idx.slice(), list: chars.list.map((x) => ({ ...x })) } } };
    }
    const alive = new Uint8Array(N).fill(1);
    // what the renderer shows now is the last frame: the cursor may have moved since the picture stood still
    if (st.hd) st.px.set(this.before);
    return { id: ++this.ids, alive, gone: 0, grew: 0, rest: 0, border: Math.max(0, flipBorders(st.px)), blocky: !!blockSizes(st.px), over: false };
  }

  /** The picture that stood still is giving way to another. */
  private changing(frame: Uint8Array, stride: number, px: Int32Array, st: Still): HdShown {
    const c = (this.change ??= this.begin(st));
    const { alive } = c;
    let gone = 0;
    let black = 0;
    let moved = 0;
    for (let i = 0; i < N; i++) {
      if (px[i] !== this.before[i]) moved++;
      if (px[i] !== st.px[i]) alive[i] = 0;
      if (!alive[i]) gone++;
      if (px[i] === 0) black++;
    }
    gone /= N;
    if (gone - c.gone > 0.04 && this.followPalette(px, st)) {
      // the same picture in other colours: go on from there
      gone = 0;
      for (let i = 0; i < N; i++) {
        alive[i] = px[i] === st.px[i] ? 1 : 0;
        if (!alive[i]) gone++;
      }
      gone /= N;
    }
    if (gone > c.gone + 0.0015) c.grew++;
    c.rest = moved > N * 0.0015 ? 0 : c.rest + 1;
    c.gone = Math.max(c.gone, gone);

    // all black: the old picture is over (dissolved, or edge-on)
    if (black > N * 0.995) {
      c.over = true;
      alive.fill(0);
      return NOTHING;
    }
    // the flip
    const border = flipBorders(px);
    if (border > c.border + 1) {
      if (!c.over) {
        const m = flipMatch(px, (i) => st.px[i]);
        if (m && m.score >= 0.6) return { overlay: null, old: st.hd ? { id: c.id, squash: FLIP_HEIGHT[m.step] } : null };
      }
      const open = this.opening(frame, stride, px);
      if (open) return open;
      if (c.over) return NOTHING; // another picture opening (the mirror)
    }

    // blocks: a vision of the room, or the communications room going and coming
    const size = c.blocky ? null : blockSizes(px);
    if (size) {
      const cl = this.clean ?? this.kept;
      const m = cl && cl.stride === stride && this.plates.includes(cl.plate) ? mosaicMatch(frame, stride, cl.frame) : null;
      if (m) {
        this.last = cl!.plate;
        mosaicMask(frame, stride, cl!.frame, cl!.mask, m, this.mask);
        return { overlay: { ...cl!.out, mask: this.mask, mosaic: m }, old: null };
      }
      const overlay = this.mosaicIn(frame, stride, px, size);
      if (overlay || c.over) return { overlay, old: null };
    }

    let p = this.plain(frame, stride);
    if (p.overlay?.mosaic) return { overlay: p.overlay, old: null };
    // (something big moving over the same room can look like it being drawn in: read it as it stands)
    if (p.match?.mode === "reveal" && p.plate === st.plate) p = this.plain(frame, stride);
    const settled = p.overlay && p.match && p.match.mode !== "reveal" && p.match.score >= ENTER;
    // somebody stepped in, a face, the cursor: the same room as before
    if (settled && p.plate === st.plate) {
      // …or an ornithopter taking off: what changed is the room again, a figure or a machine
      let other = 0;
      const covered = (p.overlay!.chars?.list.length ?? 0) < st.figures; // (somebody's gone, or something is drawn over them)
      if (covered || c.grew >= 3) for (let i = 0; i < N; i++) if (!alive[i] && p.overlay!.mask[i]) other++;
      if (other < (covered ? 100 : N * 0.04)) {
        if (c.rest > 12) this.settle(px);
        return { overlay: p.overlay, old: null };
      }
    }
    const next = this.arriving(px, st, p.plate);
    // it stopped changing: whatever it is now, it's all there
    if (c.rest > 12) {
      this.settle(px);
      return { overlay: p.overlay, old: null };
    }
    const coming = next ?? (p.plate !== st.plate ? p.plate : null);
    if (!coming && !st.hd) return { overlay: p.overlay, old: null };
    const left = this.sort(px, st, c, coming);
    if (left < 0.01 && (settled || !coming)) {
      this.settle(px);
      return { overlay: p.overlay, old: null };
    }
    const old: OldLayer | null = st.hd && left > 0.004 ? { id: c.id, mask: this.oldMask } : null;
    const room = coming ?? st.plate;
    if (!room) return { overlay: null, old };
    const come = this.come;
    const drawn = (i: number) => !this.oldMask[i] && ((px[i] !== 0 && px[i] !== st.px[i]) || come.says(i % ROOM_W, (i / ROOM_W) | 0, i));
    const overlay = this.layers(frame, stride, room, { score: 1, gain: 1, mode: "reveal" }, drawn, this.newMask, this.newRaw);
    this.last = room;
    return { overlay, old };
  }

  /**
   * The new colours of the picture that stood still, when only its palette
   * changed (the map's comes before its picture): each of its colours shows
   * one other colour everywhere. Recolours `st.px`.
   */
  private followPalette(px: Int32Array, st: Still): boolean {
    const to = new Map<number, { c: number; n: number }>();
    for (let i = 0; i < N; i += 3) {
      const v = to.get(st.px[i]);
      if (!v) to.set(st.px[i], { c: px[i], n: 1 });
      else if (v.n === 0) {
        v.c = px[i];
        v.n = 1;
      } else v.n += v.c === px[i] ? 1 : -1;
    }
    // each colour's own count: only one that went the same way everywhere is followed
    const seen = new Map<number, { n: number; ok: number }>();
    let agree = 0;
    let n = 0;
    for (let i = 1; i < N; i += 3) {
      const v = to.get(st.px[i]);
      if (!v) continue;
      const k = seen.get(st.px[i]) ?? { n: 0, ok: 0 };
      seen.set(st.px[i], k);
      n++;
      k.n++;
      if (v.c === px[i]) {
        agree++;
        k.ok++;
      }
    }
    const colours = new Set([...to.values()].map((v) => v.c)).size;
    if (agree < n * 0.85 || to.size < 8 || colours < to.size * 0.35) return false;
    let changed = false;
    const map = new Map<number, number>();
    for (const [from, v] of to) {
      const k = seen.get(from);
      if (!k || k.ok < k.n * 0.9 || v.c === from) continue;
      map.set(from, v.c);
      changed = true;
    }
    if (changed)
      for (let i = 0; i < N; i++) {
        const v = map.get(st.px[i]);
        if (v !== undefined) st.px[i] = v;
      }
    return changed;
  }

  /** The room whose picture the changed pixels show, or null. `first`: a room the frame matches by itself. */
  private arriving(px: Int32Array, st: Still, first: Plate | null): Plate | null {
    let best: Plate | null = null;
    let bestShare = 0;
    for (const p of this.plates) {
      const { samples } = p;
      let changed = 0;
      let hit = 0;
      for (let k = 0; k < samples.length; k++) {
        const i = samples[k];
        const c = px[i];
        if (c === st.px[i] || c === 0) continue;
        changed++;
        if (c === plateAt(p, i)) hit++;
      }
      if (changed < Math.max(14, samples.length * 0.01) || hit < changed * 0.7) continue;
      const share = hit / changed + (p === first ? 0.01 : 0);
      if (share > bestShare) {
        bestShare = share;
        best = p;
      }
    }
    return best;
  }

  /**
   * Sort the frame's pixels: still the old picture (`oldMask` 255), the coming
   * room's (`newMask` 0; without one, the old room's own that something passed
   * over), or the game's own. Returns the old picture's share of the pixels
   * that can tell. A pixel can't tell where a picture is black (the dissolves
   * clear to black first) or both have the same colour: it goes with its
   * dissolve pass, or with the block it's in.
   */
  private sort(px: Int32Array, st: Still, c: Change, coming: Plate | null): number {
    const { alive } = c;
    const { newMask: mask, newRaw: raw, oldMask } = this;
    const was = st.px;
    const room = coming ?? st.plate;
    const a = new Tally();
    const b = new Tally();
    for (let y = 0, i = 0; y < ROOM_H; y++)
      for (let x = 0; x < ROOM_W; x++, i++) {
        const own = coming ? plateAt(coming, i) : -1;
        if (was[i] !== 0 && was[i] !== own) a.add(x, y, alive[i] === 1);
        if (coming && own > 0 && own !== was[i]) b.add(x, y, px[i] === own);
      }
    a.close();
    b.close();
    this.come = b;
    for (let y = 0, i = 0; y < ROOM_H; y++)
      for (let x = 0; x < ROOM_W; x++, i++) {
        const own = room ? plateAt(room, i) : -1;
        const mine = px[i] === own;
        let old = alive[i] === 1;
        let now = mine;
        if (old && (was[i] === 0 || (coming && was[i] === own))) old = a.says(x, y, i);
        if (old) now = false;
        else if (now && own === 0) now = coming !== null && b.says(x, y, i);
        oldMask[i] = old ? 255 : 0;
        mask[i] = now ? 0 : 255;
        raw[i] = now ? 0 : 1;
      }
    mask.fill(255, N);
    return a.share;
  }

  /** The room coming in out of blocks of these sizes, whichever it is. */
  private mosaicIn(frame: Uint8Array, stride: number, px: Int32Array, size: readonly (0 | 2 | 4 | 8)[]): FrameOverlay | null {
    let best: { plate: Plate; bands: ({ n: 2 | 4 | 8; ox: number; oy: number } | null)[]; score: number } | null = null;
    for (const p of this.plates) {
      let hit = 0;
      let all = 0;
      const bands = size.map((n, band) => {
        if (!n) return null;
        let top = 0;
        let topAt: { n: 2 | 4 | 8; ox: number; oy: number } | null = null;
        let count = 0;
        for (const [ox, oy] of MOSAIC_OFFSETS[n]) {
          let h = 0;
          count = 0;
          for (let x = 0, row = 0; x < ROOM_W; x += 8, row = (row + n) & 7) {
            const c = plateAt(p, (band * 8 + row + oy) * ROOM_W + x + ox);
            count++;
            if (px[(band * 8 + row) * ROOM_W + x] === c) h++;
          }
          if (h > top) {
            top = h;
            topAt = { n, ox, oy };
          }
        }
        hit += top;
        all += count;
        return topAt;
      });
      const score = all ? hit / all : 0;
      if (score >= 0.7 && (!best || score > best.score)) best = { plate: p, bands, score };
    }
    if (!best) return null;
    const { plate, bands } = best;
    const { mask, raw } = this;
    for (let i = 0; i < N; i++) {
      const m = bands[((i / ROOM_W) | 0) >> 3];
      // (a frame can catch it part-way down: bands drawn plainly)
      mask[i] = px[i] === plateAt(plate, m ? mosaicSource(i, m) : i) ? 0 : 255;
      raw[i] = 1;
    }
    mask.fill(255, N);
    this.last = plate;
    const overlay = this.layers(frame, stride, plate, { score: 1, gain: 1, mode: "reveal" }, () => false);
    return { ...overlay, mosaic: bands };
  }

  /** A room's picture opening out of the flip, squeezed like the game's. */
  private opening(frame: Uint8Array, stride: number, px: Int32Array): HdShown | null {
    let best: { plate: Plate; step: number; score: number } | null = null;
    const likely = this.lastRoom && this.plates.includes(this.lastRoom) ? [this.lastRoom, ...this.plates.filter((p) => p !== this.lastRoom)] : this.plates;
    for (const p of likely) {
      const m = flipMatch(px, (i) => plateAt(p, i));
      if (!m || (best && m.score <= best.score)) continue;
      best = { plate: p, ...m };
      if (m.score > 0.95) break;
    }
    if (!best || best.score < 0.6) return null;
    const { plate, step } = best;
    // the frame as it would be open: the rows it shows, the rest from the empty room
    const rows = flipStepRows(step);
    if (this.work?.length !== frame.length) this.work = new Uint8Array(frame.length);
    const open = this.work;
    open.set(frame);
    const has = new Uint8Array(ROOM_H);
    for (let y = 0; y < ROOM_H; y++) if (rows[y] >= 0) has[rows[y]] = 1;
    for (let y = 0; y < ROOM_H; y++) {
      if (has[y]) continue;
      for (let x = 0, i = y * ROOM_W, o = i * stride; x < ROOM_W; x++, i++, o += stride) for (let k = 0; k < 3; k++) open[o + k] = plate.rgb6[i * 3 + k] << 2;
    }
    for (let y = 0; y < ROOM_H; y++) if (rows[y] >= 0) open.set(frame.subarray(y * ROOM_W * stride, (y + 1) * ROOM_W * stride), rows[y] * ROOM_W * stride);
    const match: FrameMatch = { score: best.score, gain: 1, mode: "exact" };
    buildMask(open, stride, plate, match, this.mask, this.raw);
    const overlay = this.layers(open, stride, plate, match, (i) => has[(i / ROOM_W) | 0] === 1);
    overlay.squash = FLIP_HEIGHT[step];
    this.last = plate;
    this.lastRoom = plate;
    this.shown = { plate, hd: true, figures: overlay.chars?.list.length ?? 0 };
    this.clean = null;
    return { overlay, old: null };
  }

  /** The HD picture for a frame read by itself. `whole`: it shows a room fully drawn. */
  private plain(frame: Uint8Array, stride: number): { overlay: FrameOverlay | null; plate: Plate | null; match: FrameMatch | null; whole: boolean } {
    const none = { overlay: null, plate: null, match: null, whole: false };
    const prev = this.prev && this.prevStride === stride && this.prev.length === frame.length ? this.prev : null;
    const keepPrev = () => {
      // Keep a copy: the emulator may reuse its frame buffer.
      if (!this.prev || this.prev.length !== frame.length) this.prev = new Uint8Array(frame.length);
      this.prev.set(frame);
      this.prevStride = stride;
    };
    // Paul's visions (news from afar): the game mosaics the room it shows.
    // The picture is mosaicked the same way, block by block.
    const cl = this.clean;
    if (cl && cl.plate === this.last && cl.stride === stride) {
      const mos = mosaicMatch(frame, stride, cl.frame);
      if (mos) {
        keepPrev();
        mosaicMask(frame, stride, cl.frame, cl.mask, mos, this.mask);
        return { overlay: { ...cl.out, mask: this.mask, mosaic: mos }, plate: cl.plate, match: null, whole: false };
      }
    }
    // A view lit by the sky being dissolved in, in another light than the
    // plates are coloured for (the hour changed while you were indoors), is
    // found from the pixels drawn so far, and followed from its first passes.
    const lit = findRoomLit(frame, stride, this.rooms, this.plates, this.last, this.light, prev);
    const found = lit.found;
    this.light = lit.light;
    keepPrev();
    if (!found) {
      this.last = null;
      this.clean = null;
      this.shown = { plate: null, hd: false, figures: 0 };
      return none;
    }
    this.last = found.plate;
    const mask = buildMask(frame, stride, found.plate, found.match, this.mask, this.raw);
    const overlay = this.layers(frame, stride, found.plate, found.match, drawnTest(found.match));
    const whole = found.match.mode !== "reveal";
    this.shown = { plate: found.plate, hd: true, figures: overlay.chars?.list.length ?? 0 };
    this.lastRoom = found.plate;
    // A plain frame of the room: kept for the game's mosaics of it.
    if (!whole) this.clean = null;
    else {
      const n = N * stride;
      const c = this.clean && this.clean.frame.length === n ? this.clean : { plate: found.plate, stride, frame: new Uint8Array(n), mask: new Uint8Array(mask.length), out: overlay };
      c.plate = found.plate;
      c.stride = stride;
      c.frame.set(frame.subarray(0, n));
      c.mask.set(mask);
      c.out = overlay;
      this.clean = c;
    }
    return { overlay, plate: found.plate, match: found.match, whole };
  }

  /**
   * The picture of the room `plate` with its figures, vehicles and light, for
   * a mask (`raw`: before its gaps were closed). Mid-change the figures are looked
   * for on the pixels drawn so far (`drawn`), so they come in with the room.
   */
  private layers(frame: Uint8Array, stride: number, plate: Plate, match: FrameMatch, drawn: ((i: number) => boolean) | undefined, mask = this.mask, raw = this.raw): FrameOverlay {
    const room = this.rooms.find((x) => x.plate === plate)!;
    const rect = { x: 0, y: 0, w: ROOM_W, h: ROOM_H };
    // A picture with its own spots for the characters, or HD pictures of
    // them: the renderer draws the figures the game shows there. (`shown`:
    // the pixels to look at, when not all of them can be a figure's.)
    let chars: CharLayer | undefined;
    const people = (shown: ((i: number) => boolean) | undefined) => {
      if (!room.chars) return;
      const hits = findCharacters(frame, stride, room.chars.stamps, match.gain, shown);
      if (!hits.length) return;
      chars = placeCharacters(mask, raw, hits, room.chars.spots, this.chars, this.charAtlas?.rects);
      chars.cover = room.chars.cover;
      chars.coverKey = room.key ?? room.id;
    };
    if (!room.sky) {
      people(drawn);
      return { key: room.key ?? room.id, image: room.image, rect, mask, gain: match.gain, chars };
    }

    // Lit by the sky: recolour the picture to the colours the game shows now.
    // Mid-dissolve the undrawn pixels aren't the view, so its colours are the
    // light the plate is coloured for (a dissolve is only followed in that light).
    const sky = room.sky;
    let votes = match.mode === "reveal" ? sky.pals.get(this.light)! : frameVotes(frame, stride, plate, this.votes);
    if (match.mode !== "reveal") {
      const light = lightOf(votes, sky.hist, sky.pals);
      // A new light, shown exactly (not mid-fade): colour every sky-lit plate
      // for it, so the next view's dissolve is followed from its first step.
      if (match.mode === "mapped" && light !== null && sky.pals.get(light) !== sky.pals.get(this.light)) {
        this.light = light;
        relightAll(this.rooms, light);
      }
      // One of the game's lights: its own colours, not the votes. A wing over
      // a narrow band of the sky outvotes it (streaks in the sky behind it).
      const own = light === null ? undefined : sky.pals.get(light);
      if (own) {
        for (let i = 0; i < 256; i++) if (own[i] >= 0 && sky.hist[i]) this.votes[i] = own[i];
        votes = this.votes;
      }
    }
    // The vehicles in this view (hdVehicles.ts): parked ornithopters, one taking
    // off or landing, the harvester. Their pictures are painted in daylight,
    // recoloured for the light shown. They're in front of the people there.
    const veh = room.vehicles;
    const vehPal = veh && this.charAtlas ? sky.pals.get(this.light) : undefined;
    if (veh && vehPal && veh.light !== this.light) {
      colourStamps(veh.stamps, vehPal);
      const day = sky.pals.get(REF_SKY)!;
      veh.maps = new Map([...veh.hists].map(([k, h]) => [k, vehicleColourMap(h, day, vehPal)]));
      veh.light = this.light;
    }
    const machines = veh && vehPal ? findVehicles(frame, stride, veh.stamps, 1, drawn, (veh.last ??= new Map())) : [];
    if (machines.length && room.chars) {
      const taken = this.taken.fill(0);
      for (const h of machines) for (let j = 0; j < h.seen.length; j++) if (h.seen[j]) taken[h.stamp.pix[j]] = 1;
      people((i) => !taken[i] && (!drawn || drawn(i)));
    } else people(drawn);
    if (machines.length) {
      const layer = chars ?? this.chars;
      if (!chars) {
        layer.idx.fill(0);
        layer.list.length = 0;
      }
      if (placeVehicles(mask, raw, machines, layer, this.charAtlas!.rects, veh!.maps)) chars = layer;
    }
    let changed = false;
    for (let i = 0; i < 256; i++)
      if (this.lastVotes[i] !== votes[i]) {
        changed = true;
        break;
      }
    const key = pickKey(sky.keys, votes, sky.hist);
    if (changed || key.key !== this.tintKey) {
      this.lastVotes.set(votes);
      coloursImage(plate, votes, this.cur);
      if (key.band) bandTransfer(key.ref, this.cur, undefined, this.coeffs);
      else colourTransfer(key.stats, key.ref, this.cur, this.coeffs);
      this.tintKey = key.key;
      this.curVersion++;
    }
    return { key: key.key, image: key.image, rect, mask, gain: 1, tint: { coeffs: this.coeffs, version: this.curVersion }, chars };
  }
}

// ---- the pool's rings ------------------------------------------------------

/** A sietch's room can be its pool (room 4 of any layout). */
const isPool = (p: Plate) => p.id.startsWith("room/SIET/");

/** A plate's rings: per ring the blocks the driver draws on it, and those that show (the block's pixels aren't all its corner's colour anyway). */
interface PlateRings {
  all: number[][];
  tell: number[][];
}
const ringCache = new WeakMap<Plate, PlateRings>();
function ringsOf(p: Plate): PlateRings {
  let r = ringCache.get(p);
  if (r) return r;
  r = { all: [[]], tell: [[]] };
  for (let k = 1; k <= RING_COUNT; k++) {
    const all: number[] = [];
    const tell: number[] = [];
    for (const [x, y] of ring(k)) {
      if (x > ROOM_W - 4 || y > ROOM_H - 4) continue;
      const src = y * ROOM_W + x;
      if (p.index[src] >= 0xf0) continue;
      let bright = true;
      let same = true;
      const c = plateAt(p, src);
      for (let dy = 0; dy < 4; dy++)
        for (let dx = 0; dx < 4; dx++) {
          const i = src + dy * ROOM_W + dx;
          if (p.index[i] < 0x80) bright = false;
          if (plateAt(p, i) !== c) same = false;
        }
      if (!bright || c < 0) continue;
      all.push(src);
      if (!same) tell.push(src);
    }
    r.all.push(all);
    r.tell.push(tell);
  }
  ringCache.set(p, r);
  return r;
}
const blockIs = (px: Int32Array, src: number, c: number): boolean => {
  for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) if (px[src + dy * ROOM_W + dx] !== c) return false;
  return true;
};
/** The ring the frame shows over the room's picture (1–65), 0 = none. */
export function ringIn(px: Int32Array, p: Plate): number {
  const r = ringsOf(p);
  let best = 0;
  let bestN = 0;
  for (let k = 1; k <= RING_COUNT; k++) {
    const t = r.tell[k];
    if (t.length < 3) continue;
    let n = 0;
    for (const src of t) if (blockIs(px, src, plateAt(p, src))) n++;
    // (a frame can catch the ring half drawn)
    if (n >= 3 && n >= t.length * 0.3 && n > bestN) {
      best = k;
      bestN = n;
    }
  }
  return best;
}
/** Put the room's own pixels back where ring k (or what's left of the one before) is drawn. */
function takeOffRing(px: Int32Array, frame: Uint8Array, stride: number, p: Plate, k: number): void {
  const r = ringsOf(p);
  for (let j = Math.max(1, k - 1); j <= Math.min(RING_COUNT, k + 1); j++)
    for (const src of r.all[j]) {
      const c = plateAt(p, src);
      for (let dy = 0; dy < 4; dy++)
        for (let dx = 0; dx < 4; dx++) {
          const i = src + dy * ROOM_W + dx;
          const own = plateAt(p, i);
          if (px[i] !== c || own < 0 || own === c) continue;
          px[i] = own;
          for (let m = 0; m < 3; m++) {
            const v = p.rgb6[i * 3 + m];
            frame[i * stride + m] = (v << 2) | (v >> 4);
          }
        }
    }
}
