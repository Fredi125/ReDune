/**
 * The Game tab's live link to the running game: reads and writes the
 * original program's data segment through a small script in the emulator's
 * worker (memLinkWorker.js, appended to wdosbox.js by vite.config.ts).
 *
 * `catchWorkers` watches the workers the emulator creates while it boots, and
 * the one that says hello is the emulator. Then `find()` locates the game's
 * data segment (DS) once the game is in memory, and `read` / `write` work in
 * DS offsets, the same ones the engine (engine/memory.ts) and the docs use.
 */
import { DIALOGUE_DS, DIALOGUE_SIZE, DS_SAVED, GameMemory } from "../engine/memory";
import { STATION_DS, STATION_SIZE } from "../engine/stationLayout";

type Reply = { ok: boolean; lost?: boolean; reason?: string; ds?: number; data?: ArrayBuffer[] };

export class MemLink {
  private seq = 0;
  private waiting = new Map<number, (r: Reply | null) => void>();
  /** the game's data segment once found */
  ds: number | null = null;
  /** why it isn't found yet */
  reason = "not looked for yet";

  constructor(private readonly worker: Worker) {
    worker.addEventListener("message", (e: MessageEvent) => {
      const d = e.data;
      if (!d || d.redune !== "mem") return;
      const done = this.waiting.get(d.id);
      if (!done) return;
      this.waiting.delete(d.id);
      done(d as Reply);
    });
  }

  private call(msg: Record<string, unknown>, transfer: Transferable[] = [], timeout = 4000): Promise<Reply | null> {
    const id = ++this.seq;
    return new Promise((ok) => {
      const t = setTimeout(() => {
        this.waiting.delete(id);
        ok(null);
      }, timeout);
      this.waiting.set(id, (r) => {
        clearTimeout(t);
        ok(r);
      });
      this.worker.postMessage({ redune: "mem", id, ...msg }, transfer);
    });
  }

  /** Look for the game's data segment; true once found. */
  async find(): Promise<boolean> {
    const r = await this.call({ op: "find" }, [], 15000);
    if (r?.ok && typeof r.ds === "number") {
      this.ds = r.ds;
      this.reason = "";
      return true;
    }
    this.ds = null;
    this.reason = r?.reason ?? "the emulator didn't answer";
    return false;
  }

  /** DS:off..off+n for each range; null when the game is gone (find again). */
  async read(ranges: [number, number][]): Promise<Uint8Array[] | null> {
    if (this.ds === null) return null;
    const r = await this.call({ op: "read", ranges });
    if (!r?.ok || !r.data) {
      if (r?.lost) this.ds = null;
      return null;
    }
    return r.data.map((b) => new Uint8Array(b));
  }

  /** Write bytes at DS:off. */
  async write(off: number, bytes: Uint8Array): Promise<boolean> {
    if (this.ds === null) return false;
    const copy = bytes.slice();
    const r = await this.call({ op: "write", off, bytes: copy.buffer }, [copy.buffer]);
    if (r?.lost) this.ds = null;
    return !!r?.ok;
  }

  /**
   * The game's state as the engine reads it: the saved part of the data
   * segment and the dialogue table, plus the bytes in `extra` (DS offsets
   * the save doesn't hold, e.g. 0x4735's steps), read in one go.
   */
  async snapshot(extra: [number, number][] = []): Promise<{ mem: GameMemory; extra: Uint8Array[] } | null> {
    const got = await this.read([[0, DS_SAVED], [DIALOGUE_DS, DIALOGUE_SIZE], ...extra]);
    if (!got) return null;
    return { mem: GameMemory.fromLive(got[0], got[1]), extra: got.slice(2) };
  }

  /**
   * Write back what an engine call changed in `after` (bytes that differ
   * from `before`), in runs: the saved part of the data segment and the old
   * station's bytes after the dialogue table (engine/stationLayout.ts).
   */
  async writeChanges(before: GameMemory, after: GameMemory): Promise<number> {
    const n = await this.diff(before, after, 0, DS_SAVED);
    if (n < 0) return -1;
    const m = await this.diff(before, after, STATION_DS, STATION_SIZE);
    return m < 0 ? -1 : n + m;
  }

  /** The same for the `size` bytes at DS:`off` only; false when it couldn't be written. */
  async writeDiff(before: GameMemory, after: GameMemory, off: number, size: number): Promise<boolean> {
    return (await this.diff(before, after, off, size)) >= 0;
  }

  /** Writes the runs of bytes that differ in DS:off..off+size; how many, or -1. */
  private async diff(before: GameMemory, after: GameMemory, off: number, size: number): Promise<number> {
    const a = before.liveBytes(off, size);
    const b = after.liveBytes(off, size);
    let n = 0;
    for (let i = 0; i < b.length; ) {
      if (a[i] === b[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < b.length && a[j] !== b[j]) j++;
      if (!(await this.write(off + i, b.subarray(i, j)))) return -1;
      n += j - i;
      i = j;
    }
    return n;
  }
}

/** The id of the "are you there" asked of a worker that hasn't said hello (MemLink's own ids count up from 1). */
const PROBE = -1;

/**
 * Run `boot` (which starts the emulator) and catch the emulator's worker: it
 * says hello from our script, whenever it does (reading a big DUNE.DAT can
 * take a while), and `onLink` gets the link. A worker that hasn't said hello
 * a few seconds after the boot is asked once whether our script is in it.
 */
export async function catchWorkers<T>(boot: () => Promise<T>, onLink: (link: MemLink) => void): Promise<T> {
  const Original = window.Worker;
  const spied: Worker[] = [];
  let linked = false;
  const take = (w: Worker) => {
    if (linked) return;
    linked = true;
    console.info("[ReDune] live link: the emulator's worker answered");
    onLink(new MemLink(w));
  };
  class Spy extends Original {
    constructor(url: string | URL, opts?: WorkerOptions) {
      super(url, opts);
      spied.push(this);
      const hello = (e: MessageEvent) => {
        const d = e.data;
        if (d?.redune !== "hello" && !(d?.redune === "mem" && d.id === PROBE)) return;
        this.removeEventListener("message", hello);
        take(this);
      };
      this.addEventListener("message", hello);
    }
  }
  window.Worker = Spy;
  try {
    const result = await boot();
    setTimeout(() => {
      if (linked) return;
      if (!spied.length) console.warn("[ReDune] live link: the emulator started no worker the page could see");
      for (const w of spied) w.postMessage({ redune: "mem", op: "find", id: PROBE });
    }, 3000);
    return result;
  } finally {
    window.Worker = Original;
  }
}

/**
 * Why there's no link: is our script in the emulator file the page gets?
 * (An emulator file served by an older dev server, or an older build, has none.)
 */
export async function whyNoLink(base: string): Promise<string> {
  try {
    const r = await fetch(new URL("wdosbox.js", base).href, { cache: "no-store" });
    if (!r.ok) return `the emulator's file couldn't be read (${r.status})`;
    const text = await r.text();
    return text.includes('redune: "hello"')
      ? "the emulator's worker didn't answer: stop and start the game again"
      : "the emulator file this page gets has no live link in it: restart the dev server (npm run dev), or rebuild (npm run build), then reload the page";
  } catch (e) {
    return `the emulator's file couldn't be read (${(e as Error).message})`;
  }
}
