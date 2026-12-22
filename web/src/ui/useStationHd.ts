/**
 * The old testing station's pictures for the Play tab (game/hdStation.ts):
 * a set of their own, with the views from outside and the pictures of the room
 * you're in and the rooms next to it (`look`), made again at every step and
 * when the profile's pictures change or a room looks different. Until the new
 * one is ready the last one stays: the room you walked into is in it. Null
 * while there's none yet, or when the profile has no pictures.
 */
import { useEffect, useMemo, useState } from "react";
import type { SceneFiles } from "../engine/scene";
import { lookKey, NEW_LOOK, roomsAround, stationFilesKey, stationHdFiles, type StationFile, type StationLook } from "../game/hdStation";
import { indexPlayHd, PlayHd } from "../game/playHd";

export function useStationHd(on: boolean, profileFiles: readonly StationFile[], files: SceneFiles, look: StationLook = NEW_LOOK): PlayHd | null {
  const [have, setHave] = useState<{ hd: PlayHd; rooms: number[] } | null>(null);
  const key = useMemo(() => (on ? stationFilesKey(profileFiles, look) : ""), [on, profileFiles, lookKey(look)]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!key) {
      setHave(null);
      return;
    }
    let live = true;
    const rooms = roomsAround(look.room);
    (async () => {
      const [set, pers, orny, mois, tk] = await Promise.all([stationHdFiles(profileFiles, look), files.sheet("PERS.HSQ"), files.sheet("ORNY.HSQ"), files.sheet("MOIS.HSQ"), files.sheet("ORNYTK.HSQ")]);
      if (!live) return;
      const index = indexPlayHd(set);
      setHave(index.pictures.size || index.chars.size ? { rooms, hd: new PlayHd(index, pers?.file ?? null, new Map([["ORNY.HSQ", orny?.file ?? null], ["MOIS.HSQ", mois?.file ?? null], ["ORNYTK.HSQ", tk?.file ?? null]]), true) } : null);
    })().catch(() => live && setHave(null));
    return () => {
      live = false;
    };
  }, [key, files]); // eslint-disable-line react-hooks/exhaustive-deps
  // (somewhere else altogether, the same caves are other rooms': nothing until its own set is there)
  return have?.rooms.includes(look.room ?? 1) ? have.hd : null;
}
