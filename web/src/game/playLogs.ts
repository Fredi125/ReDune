/**
 * The Play tab's saves, kept in this browser: the game's four logs
 * (engine/logs.ts) and, ours, where you stopped (kept up to date while you
 * play, so a closed or reloaded page loses nothing). Each is a real save file:
 * it can be downloaded and opened in the original game.
 */
import type { LogSlot } from "../engine/logs";

export type PlaySlot = LogSlot | "now";
export const PLAY_SLOTS: readonly PlaySlot[] = ["now", 0, 1, 2, 3];

export interface PlayLog {
  /** the save's name (where it came from) */
  name: string;
  /** when it was kept (ISO) */
  kept: string;
  /** the game's clock, DS:2 */
  time: number;
  /** where you were, for the list */
  where: string;
  bytes: Uint8Array;
}

/** What the logs are kept in (localStorage; a Map in tests). */
export interface LogStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
const key = (slot: PlaySlot) => `redune.play.log.${slot}`;

const toText = (b: Uint8Array): string => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
const toBytes = (t: string): Uint8Array => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

export class PlayLogs {
  constructor(private store: LogStorage | null) {}

  /** Keep a save; false when the browser won't (a private window, no room left). */
  keep(slot: PlaySlot, log: PlayLog): boolean {
    try {
      if (!this.store) return false;
      this.store.setItem(key(slot), JSON.stringify({ name: log.name, kept: log.kept, time: log.time, where: log.where, data: toText(log.bytes) }));
      return true;
    } catch {
      return false;
    }
  }

  get(slot: PlaySlot): PlayLog | null {
    try {
      const t = this.store?.getItem(key(slot));
      if (!t) return null;
      const j = JSON.parse(t) as { name?: unknown; kept?: unknown; time?: unknown; where?: unknown; data?: unknown };
      if (typeof j.data !== "string") return null;
      return { name: String(j.name ?? "DUNE37S1.SAV"), kept: String(j.kept ?? ""), time: Number(j.time) || 0, where: String(j.where ?? ""), bytes: toBytes(j.data) };
    } catch {
      return null;
    }
  }

  drop(slot: PlaySlot): void {
    try {
      this.store?.removeItem(key(slot));
    } catch {
      /* nothing to drop */
    }
  }
}

export function browserLogs(): PlayLogs {
  try {
    return new PlayLogs(localStorage);
  } catch {
    return new PlayLogs(null);
  }
}
