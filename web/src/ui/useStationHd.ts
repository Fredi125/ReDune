/**
 * The old testing station's pictures for the Play tab (game/hdStation.ts):
 * a set of their own, made the first time the station is on your map and
 * again when the profile's pictures change. Null while it's being made, or
 * when the profile has none.
 */
import { useEffect, useMemo, useState } from "react";
import type { SceneFiles } from "../engine/scene";
import { stationFilesKey, stationHdFiles, type StationFile } from "../game/hdStation";
import { indexPlayHd, PlayHd } from "../game/playHd";

export function useStationHd(on: boolean, profileFiles: readonly StationFile[], files: SceneFiles): PlayHd | null {
  const [hd, setHd] = useState<PlayHd | null>(null);
  const key = useMemo(() => (on ? stationFilesKey(profileFiles) : ""), [on, profileFiles]);
  useEffect(() => {
    if (!key) {
      setHd(null);
      return;
    }
    let live = true;
    (async () => {
      const [set, pers, orny, mois] = await Promise.all([stationHdFiles(profileFiles), files.sheet("PERS.HSQ"), files.sheet("ORNY.HSQ"), files.sheet("MOIS.HSQ")]);
      if (!live) return;
      const index = indexPlayHd(set);
      setHd(index.pictures.size || index.chars.size ? new PlayHd(index, pers?.file ?? null, new Map([["ORNY.HSQ", orny?.file ?? null], ["MOIS.HSQ", mois?.file ?? null]]), true) : null);
    })().catch(() => live && setHd(null));
    return () => {
      live = false;
    };
  }, [key, files]); // eslint-disable-line react-hooks/exhaustive-deps
  return hd;
}
