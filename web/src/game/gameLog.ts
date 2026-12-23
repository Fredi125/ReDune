/**
 * What happened in the Game tab lately, for a problem report
 * (problemReport.ts): the live link found or lost, the rooms you went
 * through, what was read and chosen on our pages, what went wrong. Kept in
 * memory only, the last few hundred lines; nothing is sent anywhere.
 */
export interface LogLine {
  /** when (ms since 1970), and when it was last said again */
  at: number;
  until?: number;
  /** how often in a row */
  times?: number;
  what: string;
  /** something went wrong */
  bad?: boolean;
}

const MOST = 500;
const LONGEST = 600;

export class GameLog {
  private list: LogLine[] = [];
  private last = new Map<string, string>();

  note(what: string, bad = false, at = Date.now()): void {
    const text = what.length > LONGEST ? `${what.slice(0, LONGEST)}…` : what;
    const prev = this.list[this.list.length - 1];
    if (prev && prev.what === text) {
      prev.times = (prev.times ?? 1) + 1;
      prev.until = at;
      return;
    }
    this.list.push(bad ? { at, what: text, bad } : { at, what: text });
    if (this.list.length > MOST) this.list.splice(0, this.list.length - MOST);
  }
  /** Something that has a state ("where you are"): noted when it's another one than before. */
  state(name: string, what: string, at = Date.now()): void {
    if (this.last.get(name) === what) return;
    this.last.set(name, what);
    if (what) this.note(`${name}: ${what}`, false, at);
  }
  lines(): LogLine[] {
    return this.list.map((l) => ({ ...l }));
  }
  clear(): void {
    this.list = [];
    this.last.clear();
  }
}

/** The page's log. */
export const gameLog = new GameLog();

/** Note the page's own errors from now on (once). */
let watching = false;
export function watchErrors(log: GameLog = gameLog): void {
  if (watching || typeof window === "undefined") return;
  watching = true;
  const at = (stack: unknown) => (typeof stack === "string" ? ` @ ${stack.split("\n").slice(1, 4).map((l) => l.trim()).join(" < ")}` : "");
  window.addEventListener("error", (e) => {
    // (a resize observer's grumble says nothing)
    if (/ResizeObserver loop/.test(e.message)) return;
    log.note(`error: ${e.message}${at((e.error as Error | undefined)?.stack)}`, true);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const r = e.reason as Error | undefined;
    log.note(`error (not caught): ${r?.message ?? String(e.reason)}${at(r?.stack)}`, true);
  });
}
