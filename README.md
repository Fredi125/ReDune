# dune1992-re

Reverse engineering and modding toolkit for **Dune** (1992, Cryo Interactive).

Targets the CD version 3.7 (`DNCDPRG.EXE`). Decoded from the DOS executable disassembly, cross-referenced with the [Cryogenic/Spice86](https://github.com/OpenRakis/Cryogenic) C# reimplementation and [DuneEdit2](https://github.com/OpenRakis/OpenRakis) source.

## Tools

### Save Editor (`tools/save_editor.py`)

Read and modify save game files. Handles F7 RLE compression transparently.

```bash
# View save file summary
python3 tools/save_editor.py DUNE37S1.SAV

# Edit game state
python3 tools/save_editor.py DUNE37S1.SAV --set stage=0x50 --set spice=9999 -o modified.SAV

# Edit troops and sietches
python3 tools/save_editor.py DUNE37S1.SAV --set-troop 5 job=4 population=200 equip=0x80
python3 tools/save_editor.py DUNE37S1.SAV --set-sietch 3 water=255 spice=255

# Inspect data
python3 tools/save_editor.py DUNE37S1.SAV --troops
python3 tools/save_editor.py DUNE37S1.SAV --troop 5
python3 tools/save_editor.py DUNE37S1.SAV --hex 0x4449
```

**Editable fields:**
- Globals: `stage`, `spice`, `charisma`, `rallied`, `day`, `hour`, `contact`
- Troops (DS:0x8AA, see `docs/save_format.md`): `job` (0–11, only the low nibble of the occupation is changed), `population` (0–255), `motivation`, `spice_skill`, `army_skill`, `eco_skill`, `equipment` (bits 0x80 harvesters … 0x02 bulbs), `occupation`, `flags`, `dissatisfaction`, `map_x`, `map_y`
- Sietches: `status`, `equipment`, `water`, `spice`, `spice_density`, `region`

### CONDIT Decompiler (`tools/condit_decompiler.py`)

Decompile the event condition bytecodes that gate dialogue and story events.

```bash
# Decompile all conditions
python3 tools/condit_decompiler.py CONDIT.HSQ

# Single entry with detail
python3 tools/condit_decompiler.py CONDIT.HSQ --entry 1

# Show the 41 shared bytecode chains
python3 tools/condit_decompiler.py CONDIT.HSQ --chains

# Statistics
python3 tools/condit_decompiler.py CONDIT.HSQ --stats
```

### CONDIT Recompiler (`tools/condit_recompiler.py`)

Compile human-readable expressions back into CONDIT bytecodes.

```bash
# Compile a single expression
python3 tools/condit_recompiler.py "byte[0x2A] == 0x50"

# Roundtrip test against original CONDIT.HSQ
python3 tools/condit_recompiler.py --test CONDIT.HSQ
```

### Dialogue Decompiler (`tools/dialogue_decompiler.py`)

Decompile DIALOGUE.HSQ bytecodes controlling NPC conversation triggers.

```bash
python3 tools/dialogue_decompiler.py DIALOGUE.HSQ --full
python3 tools/dialogue_decompiler.py DIALOGUE.HSQ --entry 5
python3 tools/dialogue_decompiler.py DIALOGUE.HSQ --stats
```

### Phrase Text Extractor (`tools/phrase_dumper.py`)

Extract dialogue text strings from PHRASE*.HSQ files.

```bash
python3 tools/phrase_dumper.py PHRASE11.HSQ --stats
python3 tools/phrase_dumper.py PHRASE11.HSQ --index 0x35
python3 tools/phrase_dumper.py PHRASE11.HSQ --search "spice"
python3 tools/phrase_dumper.py PHRASE11.HSQ --range 0x35-0x5E
```

### NPC & Smuggler Decoder (`tools/npc_smuggler_decoder.py`)

Decode NPC and smuggler data blocks from save files.

```bash
python3 tools/npc_smuggler_decoder.py DUNE37S1.SAV --npcs
python3 tools/npc_smuggler_decoder.py DUNE37S1.SAV --smugglers
python3 tools/npc_smuggler_decoder.py DUNE37S1.SAV --npc 3
```

### SAL Scene Decoder (`tools/sal_decoder.py`)

Decode room/scene layout files (sprite placement, polygons, UI regions).

```bash
python3 tools/sal_decoder.py PALACE.SAL --stats
python3 tools/sal_decoder.py PALACE.SAL --section 5
python3 tools/sal_decoder.py VILG.SAL --raw
```

### BIN File Decoder (`tools/bin_decoder.py`)

Decode DNCHAR font, TABLAT latitude table, VER animations, THE_END remap table.

```bash
python3 tools/bin_decoder.py DNCHAR.BIN --render          # ASCII font preview
python3 tools/bin_decoder.py DNCHAR.BIN --char 65         # single character 'A'
python3 tools/bin_decoder.py TABLAT.BIN
python3 tools/bin_decoder.py VER.BIN --raw
```

### HSQ Decompressor (`tools/hsq_decompress.py`)

Decompress HSQ (LZ77-variant) compressed game resources.

```bash
python3 tools/hsq_decompress.py CONDIT.HSQ
python3 tools/hsq_decompress.py DIALOGUE.HSQ PHRASE11.HSQ  # batch
python3 tools/hsq_decompress.py CONDIT.HSQ --info           # header only
```

### Save Explorer UI (`ui/save_explorer.jsx`)

Interactive React dashboard for exploring save file data. Shows globals, troops (with skill bars and filtering), sietches, and CONDIT bytecode chains.

### Web Asset Studio (`web/`)

A fully client-side **viewer / editor / recompiler** (React + Vite + TypeScript).
Every codec is a TypeScript port of the Python tools, **validated byte-for-byte**
against them (`npm test` cross-checks against `lib/` using the real game files).
Nothing is uploaded — you load your own legal game files and everything is
decoded in the browser.

```bash
cd web
npm install
npm run dev        # http://localhost:5173
npm test           # validate TS codecs vs the Python reference
npm run build      # production bundle in web/dist/
```

- **Game** — run **your own** Dune CD (v3.7) in the browser. Pick your game folder (or a `.zip`)
  containing `DNCDPRG.EXE` and either `DUNE.DAT` **or the extracted game files** (the game
  reads loose files natively; voices go in their `PA\`..`PZ\` folders, missing voices are just
  silent). Press ▶ Start. It runs in DOSBox compiled to
  WebAssembly (the `emulators` package from js-dos, GPL-2.0) with upscaling filters (sharp
  pixels, smooth, Scale2x/Scale4x, CRT), 4:3 or square pixels, fullscreen, and screenshots at
  320×200. Your files and saves are kept in this browser for next time (untick the box to forget
  them), and in-game saves are copied out every 2 s, so a refresh doesn't lose them; "⚔ edit" opens
  a save in the Save editor, and its "▶ Play this save" sends it back.
  - **Profiles** — every studio tab's export has a "▶ Use in game" button (Text, Story, CONDIT,
    Sprites, Rooms, Map, Music, Font, Audio, Archive). It stores the edited file in a named profile
    that the game uses on every start; "Original game" always plays your own files unchanged, so
    switching back is the revert. The **profile bar** at the top of every tab picks the active
    profile, starts a new one and loads one (⤒ Load: a pack from the repo's `packs/` folder, a
    pack folder, or a shared `.zip`); "N changes →" opens its file list in the Game tab, where
    profiles can be duplicated, renamed, shared and deleted, and each file reverted on its own.
    `packs/remaster` is a ready-made profile: every room, view, character and desert meeting repainted. Your own files are never overwritten, and
    DUNE.DAT is never rebuilt (its index entries for changed files are renamed instead).
  - **HD room pictures** — a repainted room (PNG, JPG or WebP, any size; 1920×1094 fits a 4:3
    screen) added from the Rooms tab replaces that room's walls, floor and furniture on screen.
    Characters, the cursor and the menu stay drawn by the game on top. The picture follows the
    game's room-change dissolve and palette fades from their first step, so the original doesn't
    flash up first. **🖼 HD / Original** (top right of the Game tab, the button on the game screen,
    or the `` ` `` key while playing) switches between the picture and the original at any time.
    The Game tab recognises the room by comparing each frame with its own render of the empty room
    (exact to the game's colours). Outside views,
    whose colours follow the time of day, aren't supported yet.
- **Sprites** — decode any sprite `*.HSQ` (palette + RLE/raw bipixels) to canvas, export PNG,
  replace a sprite with a PNG, and **change its colours**: click a pixel (or 🎨) to pick colours,
  then set one exactly or shift a group's hue / saturation / lightness. Colours are the sheet's
  own VGA palette (64 levels per channel), baked into the exported `.HSQ`; only the palette bytes
  change, so everything else stays byte-identical.
- **Rooms** — decode `*.SAL` room layouts, composite them with their decoration sprites and
  GLOBDATA gradient-shaded polygons on a canvas, edit/add/move sprite placements, and re-export a
  **byte-identical** `.SAL`. A **location map** (from the game's own exit table) shows every room
  of the palace, a sietch or a fortress with a thumbnail; click a room or use the arrow keys to
  walk to the next one. Each room opens with its own furniture sheet, found in the files you gave
  the Game tab, and outside views get the real sky palette for the hour you pick. **Click the
  room** to pick the colour under the cursor: the Colours panel shows which piece drew it (sprite,
  wall or floor shape), selects that piece's colours or the room's walls & floors in one click,
  blinks the selection to show where it is, and "▶ Use POR.HSQ in game" saves the recoloured sheet
  in your profile. A sheet's colours show in every room that uses it. **🖼 HD picture**: download
  the empty room as a 1920×1094 template, paint over it (or hand it to an image generator), add it
  back, and preview it over the room; it's saved in your profile for the Game tab.
- **Archive** — open `DUNE.DAT`, extract/decompress files, replace them with your edited assets,
  and rebuild a working `DUNE.DAT` — the full mod loop, in-browser.
- **Map** — render `MAP.HSQ` world terrain as a heatmap.
- **Font** — view the `DNCHAR.BIN` bitmap font (glyph atlas + live text preview).
- **Text** — view/edit `PHRASE*.HSQ` dialogue and `COMMAND*.HSQ` UI strings (translations/mods),
  re-export a working `.HSQ`.
- **Audio** — decode and play sound effects (`SN*.HSQ/.VOC`) in-browser; export WAV.
- **Music** — play HERAD songs (`*.HSQ`) through a port of the game's own AdLib driver at the real
  tempo, tune them live, and export MIDI for all three variants (`.HSQ/.AGD/.M32`).
- **Video** — decode and play `*.HNM` cutscenes on canvas (frame stepper + soundtrack); export WAV.
- **Story** — cross-reference `DIALOGUE.HSQ` × `CONDIT.HSQ` × `PHRASE*.HSQ`: every dialogue option,
  the condition that gates it, and the line spoken.
- **Save editor** — load `DUNE*.SAV`, edit globals / troops / sietches, export a working save.
- **CONDIT studio** — browse & decompile the 713 condition entries, recompile expressions,
  patch in-place and re-export `CONDIT.HSQ` (warns if a non-CONDIT file is loaded).

The one-click **"Load sample"** buttons work out of the box under `npm run dev`: the dev
server serves the repo's `gamedata/` at `/game/<name>` (no symlink needed). You can also
load any file by hand with **Choose file…**.

#### Windows notes

- PowerShell (5.1) doesn't accept `&&` — run commands on separate lines (or use `;`).
- **Binary files must not be line-ending-converted.** The repo ships a `.gitattributes`
  that marks game data as binary. If you cloned *before* it existed, your `*.SAV`/`*.HSQ`
  may be corrupted (a save will fail to decompress). Fix it once:
  ```powershell
  git config core.autocrlf false
  git rm --cached -r . > $null
  git reset --hard            # re-checks-out all files with correct bytes
  ```
  Quick check: `SampleSave.SAV` must be exactly **10218** bytes, `gamedata\CONDIT.HSQ` **5618** bytes.
- The "Load sample" buttons work under `npm run dev` with no extra setup (the dev server
  serves `gamedata/`). You can always load files by hand with **Choose file…**.

## Architecture

```
lib/compression.py  — HSQ compressor/decompressor, F7 RLE codec
lib/png.py          — pure-stdlib PNG writer (used by the export tools)
lib/constants.py    — Save offsets, game stages, DS variable map, equipment flags
tools/              — CLI tools built on lib/ (decoders, encoders, exporters, extract_all)
ui/                 — Original single-file React save explorer (snapshot)
web/                — Web Asset Studio: in-browser viewer/editor/recompiler (TS codec ports)
docs/               — Format specifications
```

## Key Discoveries

- **HSQ bit queue**: Each uint16 provides 16 raw data bits. The sentinel is added by the decompressor's `0x8000 | (word >> 1)`, not stored in the word. Header checksum: sum of all 6 bytes ≡ 0xAB (mod 256).
- **Save files**: the game's memory image, run-length packed (`F7 count value`); DS:x is at decoded offset 0x441F + x (`docs/save_format.md`)
- **CONDIT shared chains**: The 713 condition entries point into just 41 bytecode chains. Multiple dialogue/event indices share bytecode, entering at different offsets to evaluate different subsets of conditions.
- **GameStage (DS:0x2A)**: Single byte at save offset 0x4449 controls all story progression. Referenced 70+ times in CONDIT bytecodes.
- **16-hour days**: `GameElapsedTime & 0xF` = hour (0-15), `(GameElapsedTime + 3) >> 4` = the day the game shows.
- **DNCHAR font format**: First 256 bytes = width table, bytes 256+ = 9-byte monochrome bitmaps. Confirmed from ASM: bitmap pointer `word_219C4 = 0CFECh` = load address + 256.
- **SAL scene layout**: 4 scene files define all room layouts with 1,758 sprites, 105 polygons, 20 rect fills total across 48 sections.

## Requirements

- Python 3.8+
- No external dependencies (stdlib only)

## License

This is a reverse engineering research project. Game data files are not included. You need a legal copy of Dune (1992) to use these tools.
