# Profile packs

Each folder here is a ReDune game profile, laid out exactly like a profile
`.zip` from the Game tab's "⤓ Share .zip": a `REDUNE-PROFILE.JSON` manifest
plus the changed files at the paths the game (or the browser) uses them.

| Path | What it is |
|------|------------|
| `REDUNE-PROFILE.JSON` | Name of the profile and where each file came from. |
| `HD/ROOM/<SAL>/0X<NN>.PNG\|WEBP\|JPG` | An HD picture for one room. `<SAL>` is the room file without `.SAL` (`PALACE`), `<NN>` the room table's section byte in hex (`61` = the throne room). Drawn by the browser over the running game; never copied onto the game's drive. See `docs/hd_asset_overrides.md`. |
| `HD/VIEW/<view>@<LL>.PNG` | An HD picture for a view from outside (`DS1`, `DP0`…), painted for the sky light `<LL>` (hex, `09` = daytime) and recoloured by the browser for the other hours. More than one light = keyframes. The balcony is `HD/ROOM/PALACE/0X4B@09.PNG`. |
| `COMMAND1.HSQ`, `POR.HSQ`, … | A changed game file, under its own name (voices keep their folder, `PA/PA190I.VOC`). |

To use a pack, pick **⤒ Load** in the profile bar at the top of ReDune and
choose the pack's folder (or a `.zip` of it). Under `npm run dev` the packs in
this folder are also listed there for one-click loading.

To save a profile here, run `npm run dev` and pick **⤓ Save ▾ → packs/** in
the profile bar (or **📦 Save to packs/…** in the Game tab), choose the
folder name and **💾 Save**; then commit the folder with git. Saving again
into the same folder replaces what the last save put there: files the old
`REDUNE-PROFILE.JSON` listed that the profile no longer has are removed, and
so is a picture's old copy in another format; anything else you put in the
folder by hand is left alone (and still loaded with the pack). Notes in the
manifest are kept.

Packs hold your own work. Don't put Cryo's original files here.

## Packs

- **remaster** ("Remaster") — the whole game repainted: palace, sietches,
  fortresses, views, characters, vehicles, desert meetings, quest trails and
  the old station. It replaces **remastered**, which has the same files.