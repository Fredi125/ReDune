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

  /** Write back what an engine call changed in `after` (bytes that differ from `before`), in runs. */
  async writeChanges(before: GameMemory, after: GameMemory): Promise<number> {
    const a = before.liveImage();
    const b = after.liveImage();
    let n = 0;
    for (let i = 0; i < b.length; ) {
      if (a[i] === b[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < b.length && a[j] !== b[j]) j++;
      if (!(await this.write(i, b.subarray(i, j)))) return -1;
      n += j - i;
      i = j;
    }
    return n;
  }
}

/**
 * Run `boot` (which starts the emulator) and catch the emulator's worker: it
 * says hello from our script. Gives the link, or null if no worker did (an
 * emulator build without the script).
 */
export async function catchWorkers<T>(boot: () => Promise<T>): Promise<{ result: T; link: Promise<MemLink | null> }> {
  const Original = window.Worker;
  let found: (w: Worker | null) => void = () => {};
  const link = new Promise<Worker | null>((ok) => (found = ok));
  const timer = setTimeout(() => found(null), 20000);
  class Spy extends Original {
    constructor(url: string | URL, opts?: WorkerOptions) {
      super(url, opts);
      const hello = (e: MessageEvent) => {
        if (e.data?.redune !== "hello") return;
        this.removeEventListener("message", hello);
        clearTimeout(timer);
        found(this);
      };
      this.addEventListener("message", hello);
    }
  }
  window.Worker = Spy;
  try {
    const result = await boot();
    return { result, link: link.then((w) => (w ? new MemLink(w) : null)) };
  } finally {
    window.Worker = Original;
  }
}
