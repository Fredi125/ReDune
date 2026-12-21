/**
 * The quests you've done (engine/footMap.ts QuestLog), kept in this
 * browser between visits, for the Game and Play tabs alike: a quest done in
 * one is done in the other. A save from before it brings it back: each
 * entry keeps the time it was done on the game's clock (DS:2, an hour a
 * tick), so even a save from earlier the same day does.
 *
 * Logs from before Dec 2026 kept the game day instead (`redune.quests.done`):
 * they're read once and moved to the first hour of that day (`dayStart`),
 * which counts them done exactly as they were.
 */

import { dayStart, QuestLog, type QuestStore } from "../engine/footMap";

const KEY = "redune.quests.log";
const OLD_KEY = "redune.quests.done";

type Entry = [string, number];
const entries = (v: unknown): Entry[] => (Array.isArray(v) ? v.filter((e): e is Entry => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "number") : []);

/** An old day-stamped log as hour stamps. */
export function migrateDayLog(old: readonly Entry[]): Entry[] {
  return old.map(([k, d]) => [k, dayStart(d)]);
}

export const browserQuestStore: QuestStore = {
  load() {
    try {
      const now = localStorage.getItem(KEY);
      if (now !== null) return entries(JSON.parse(now));
      const old = localStorage.getItem(OLD_KEY);
      if (old === null) return [];
      const moved = migrateDayLog(entries(JSON.parse(old)));
      localStorage.setItem(KEY, JSON.stringify(moved));
      localStorage.removeItem(OLD_KEY);
      return moved;
    } catch {
      return [];
    }
  },
  save(list) {
    try {
      if (list.length) localStorage.setItem(KEY, JSON.stringify(list));
      else localStorage.removeItem(KEY);
      localStorage.removeItem(OLD_KEY);
    } catch {
      /* private window: only while the page is open */
    }
  },
};

let shared: QuestLog | null = null;

/**
 * The one quest log of this page, for the Game and Play tabs alike (each
 * used to keep its own copy and save it over the other's, so a spot found
 * in one tab could be wiped by the other). Read again when another window
 * changes it.
 */
export function browserQuestLog(): QuestLog {
  if (!shared) {
    const log = new QuestLog(browserQuestStore);
    shared = log;
    try {
      window.addEventListener("storage", (ev) => {
        if (ev.key === KEY || ev.key === null) log.reload();
      });
    } catch {
      /* not in a browser */
    }
  }
  return shared;
}
