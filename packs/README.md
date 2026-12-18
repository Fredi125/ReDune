# Profile packs

Each folder here is a ReDune game profile, laid out exactly like a profile
`.zip` from the Game tab's "⤓ Share .zip": a `REDUNE-PROFILE.JSON` manifest
plus the changed files at the paths the game (or the browser) uses them.

| Path | What it is |
|------|------------|
| `REDUNE-PROFILE.JSON` | Name of the profile and where each file came from. |
| `HD/ROOM/<SAL>/0X<NN>.PNG\|WEBP\|JPG` | An HD picture for one room. `<SAL>` is the room file without `.SAL` (`PALACE`), `<NN>` the room table's section byte in hex (`61` = the throne room). Drawn by the browser over the running game; never copied onto the game's drive. See `docs/hd_asset_overrides.md`. |
| `COMMAND1.HSQ`, `POR.HSQ`, … | A changed game file, under its own name (voices keep their folder, `PA/PA190I.VOC`). |

To use a pack, pick **⤒ Load** in the profile bar at the top of ReDune and
choose the pack's folder (or a `.zip` of it). Under `npm run dev` the packs in
this folder are also listed there for one-click loading.

Packs hold your own work. Don't put Cryo's original files here.

## Packs

- **remastered** — the palace throne room repainted (`HD/ROOM/PALACE/0X61.WEBP`).
