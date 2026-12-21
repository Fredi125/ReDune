/**
 * The desert meetings' rules (WORLD/EVENTS.JSON in the active profile,
 * engine/encounters.ts), read and saved the way the Play and Game tabs do.
 */
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_EVENTS, EVENTS_PATH, eventRulesJson, type EventRules, parseEventRules } from "../engine/encounters";
import { keyOf } from "../game/files";
import { useProfiles } from "./ProfileContext";

export function useEventRules(from: string): { rules: EventRules; problems: string[]; save: (r: EventRules) => Promise<{ profile: { name: string } } | null>; inProfile: boolean } {
  const profiles = useProfiles();
  const file = profiles.active?.files.find((f) => keyOf(f.path) === EVENTS_PATH) ?? null;
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    if (!file) setText(null);
    else file.blob.text().then((t) => live && setText(t));
    return () => {
      live = false;
    };
  }, [file]);
  const parsed = useMemo(() => (text ? parseEventRules(text) : { rules: DEFAULT_EVENTS, problems: [] as string[] }), [text]);
  const save = (r: EventRules) => profiles.addFiles([{ path: EVENTS_PATH, blob: new Blob([eventRulesJson(r)], { type: "application/json" }) }], from);
  return { ...parsed, save, inProfile: !!file };
}
