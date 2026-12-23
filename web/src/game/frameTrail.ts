/**
 * The game's last frames, for a problem report (problemReport.ts): most of
 * what goes wrong with the pictures is over before anybody can take a
 * screenshot of it. Each frame keeps only the rows that changed, with the
 * time and what we showed for it, so the frames can be put through the
 * matcher (hdFrames.ts) again.
 *
 * As a file: "RDFR1\n", the length of the header (4 bytes, low first), the
 * header (JSON: w, h, shots with t, shown and the rows they bring), then those
 * rows, w × 3 bytes each. The first shot brings every row.
 */
export interface TrailShot {
  /** performance.now() when it came */
  t: number;
  /** what we showed: an HD picture's key, "" for the game's own; "+old" with what was there before still over it */
  shown: string;
  /** the rows it changed */
  rows: number[];
}
interface Kept extends TrailShot {
  data: Uint8Array;
}
export interface TrailCopy {
  w: number;
  h: number;
  shots: TrailShot[];
  /** each shot's rows, one after the other */
  data: Uint8Array[];
}

const MAGIC = "RDFR1\n";

export class FrameTrail {
  private shots: Kept[] = [];
  /** the frame as it is now, and as it was before the first shot kept */
  private now: Uint8Array;
  private base: Uint8Array;
  private bytes = 0;

  constructor(
    readonly w = 320,
    readonly h = 200,
    /** how long back, and how much, it keeps */
    readonly longest = 20_000,
    readonly most = 24 << 20,
  ) {
    this.now = new Uint8Array(w * h * 3);
    this.base = new Uint8Array(w * h * 3);
  }

  clear(): void {
    this.shots = [];
    this.bytes = 0;
    this.now.fill(0);
    this.base.fill(0);
  }
  get length(): number {
    return this.shots.length;
  }

  /** A frame of the game as it came (`stride` bytes a pixel), and what we made of it. */
  add(frame: Uint8Array | null, stride: number, w: number, h: number, t: number, shown: string): void {
    if (!frame || w !== this.w || h !== this.h) return;
    const { now } = this;
    const rows: number[] = [];
    const line = w * 3;
    for (let y = 0; y < h; y++) {
      let i = y * line;
      let o = y * w * stride;
      const end = i + line;
      while (i < end && now[i] === frame[o] && now[i + 1] === frame[o + 1] && now[i + 2] === frame[o + 2]) {
        i += 3;
        o += stride;
      }
      if (i === end) continue;
      rows.push(y);
      for (; i < end; i += 3, o += stride) {
        now[i] = frame[o];
        now[i + 1] = frame[o + 1];
        now[i + 2] = frame[o + 2];
      }
    }
    const last = this.shots[this.shots.length - 1];
    if (!rows.length && last?.shown === shown) return;
    const data = new Uint8Array(rows.length * line);
    rows.forEach((y, k) => data.set(now.subarray(y * line, (y + 1) * line), k * line));
    this.shots.push({ t, shown, rows, data });
    this.bytes += data.length;
    // (the last one always stays: it's what's on the screen)
    while (this.shots.length > 1 && (this.bytes > this.most || t - this.shots[0].t > this.longest)) {
      const old = this.shots.shift()!;
      this.bytes -= old.data.length;
      put(this.base, old, old.data, line);
    }
  }

  /** What's kept now, by itself: the first shot brings a whole frame. */
  copy(): TrailCopy {
    const { w, h } = this;
    if (!this.shots.length) return { w, h, shots: [], data: [] };
    const [first, ...rest] = this.shots;
    const whole = this.base.slice();
    put(whole, first, first.data, w * 3);
    return {
      w,
      h,
      shots: [{ t: first.t, shown: first.shown, rows: Array.from({ length: h }, (_, y) => y) }, ...rest.map(({ t, shown, rows }) => ({ t, shown, rows }))],
      data: [whole, ...rest.map((s) => s.data)],
    };
  }
}

function put(into: Uint8Array, s: TrailShot, data: Uint8Array, line: number): void {
  s.rows.forEach((y, k) => into.set(data.subarray(k * line, (k + 1) * line), y * line));
}

/** The frames one after the other, RGB: each call of `see` gets the same buffer. */
export function playTrail(c: TrailCopy, see: (frame: Uint8Array, shot: TrailShot, n: number) => void | false): void {
  const px = new Uint8Array(c.w * c.h * 3);
  for (let n = 0; n < c.shots.length; n++) {
    put(px, c.shots[n], c.data[n], c.w * 3);
    if (see(px, c.shots[n], n) === false) return;
  }
}
/** Frame `n` by itself. */
export function trailFrame(c: TrailCopy, n: number): Uint8Array | null {
  if (n < 0 || n >= c.shots.length) return null;
  let out: Uint8Array | null = null;
  playTrail(c, (px, _s, k) => (k === n ? ((out = px), false) : undefined));
  return out;
}

export function writeTrail(c: TrailCopy): Uint8Array {
  const enc = new TextEncoder();
  const head = enc.encode(JSON.stringify({ w: c.w, h: c.h, shots: c.shots }));
  const magic = enc.encode(MAGIC);
  const out = new Uint8Array(magic.length + 4 + head.length + c.data.reduce((n, d) => n + d.length, 0));
  out.set(magic);
  new DataView(out.buffer).setUint32(magic.length, head.length, true);
  let o = magic.length + 4;
  out.set(head, o);
  o += head.length;
  for (const d of c.data) {
    out.set(d, o);
    o += d.length;
  }
  return out;
}

export function readTrail(file: Uint8Array): TrailCopy {
  const m = MAGIC.length;
  if (new TextDecoder().decode(file.subarray(0, m)) !== MAGIC) throw new Error("not a file of frames");
  const n = new DataView(file.buffer, file.byteOffset, file.byteLength).getUint32(m, true);
  const { w, h, shots } = JSON.parse(new TextDecoder().decode(file.subarray(m + 4, m + 4 + n))) as { w: number; h: number; shots: TrailShot[] };
  let o = m + 4 + n;
  const data = shots.map((s) => {
    const d = file.subarray(o, o + s.rows.length * w * 3);
    o += d.length;
    if (d.length !== s.rows.length * w * 3) throw new Error("the file of frames is cut off");
    return d;
  });
  return { w, h, shots, data };
}
