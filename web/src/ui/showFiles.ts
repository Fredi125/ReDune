/** The files the Play tab's films and views need (game/films.ts, ui/PlayShow.tsx), read once. */
import { useEffect, useMemo, useState } from "react";
import { hsqDecompress } from "../codecs/compression";
import { skyTiles } from "../codecs/sky";
import type { SpriteFile } from "../codecs/sprite";
import type { SceneFiles } from "../engine/scene";
import { Videos } from "../game/videos";
import { WormBack } from "../game/wormDraw";
import type { RideFiles } from "./PlayShow";

export interface ShowFiles extends RideFiles {
  /** ORNY.HSQ, ORNYTK.HSQ: an ornithopter parked, and in the air */
  parked: SpriteFile | null;
  flying: SpriteFile | null;
  /** ATTACK.HSQ: the battle */
  attack: SpriteFile | null;
  /** VIS.HSQ: what Paul sees from afar */
  vision: SpriteFile | null;
}

export function useShowFiles(files: SceneFiles, bytes: (name: string) => Promise<Uint8Array | null>): ShowFiles {
  const videos = useMemo(() => new Videos(bytes), [bytes]);
  const [sheets, setSheets] = useState<Omit<ShowFiles, "videos">>({ skydn: null, sky: null, pan: null, cab: null, worm: null, parked: null, flying: null, attack: null, vision: null });
  useEffect(() => {
    let live = true;
    const get = (n: string) => files.sheet(n).then((s) => s?.file ?? null, () => null);
    Promise.all([...["SKYDN.HSQ", "SKY.HSQ", "ORNYPAN.HSQ", "ORNYCAB.HSQ", "VER.HSQ", "ORNY.HSQ", "ORNYTK.HSQ", "ATTACK.HSQ", "VIS.HSQ"].map(get)]).then(async ([skydn, sky, pan, cab, ver, parked, flying, attack, vision]) => {
      let worm: WormBack | null = null;
      try {
        const bin = await bytes("VER.BIN");
        // (the file is stored as it is, or packed like the .HSQ ones)
        if (bin && ver) worm = new WormBack(bin.length > 6 && (bin.subarray(0, 6).reduce((a, b) => a + b, 0) & 0xff) === 0xab ? hsqDecompress(bin) : bin, ver);
      } catch {
        /* the dunes go by without its back */
      }
      if (live) setSheets({ skydn, sky: sky ? skyTiles(sky) : null, pan, cab, worm, parked, flying, attack, vision });
    });
    return () => {
      live = false;
    };
  }, [files, bytes]);
  return useMemo(() => ({ videos, ...sheets }), [videos, sheets]);
}
