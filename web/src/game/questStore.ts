/**
 * The quests you've done (engine/footMap.ts QuestLog), kept in this
 * browser between visits, for the Game and Play tabs alike: a quest done in
 * one is done in the other. A save from before it brings it back (the day
 * it was done is kept with it).
 */

import type { QuestStore } from "../engine/footMap";

const KEY = "redune.quests.done";

export const browserQuestStore: QuestStore = {
  load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY) ?? "[]");
      return Array.isArray(v) ? v.filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === "string" && typeof e[1] === "number") : [];
    } catch {
      return [];
    }
  },
  save(entries) {
    try {
      if (entries.length) localStorage.setItem(KEY, JSON.stringify(entries));
      else localStorage.removeItem(KEY);
    } catch {
      /* private window: only while the page is open */
    }
  },
};
