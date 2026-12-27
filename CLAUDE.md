# CLAUDE.md — Dune 1992 Reverse Engineering Project

## Project Overview

Reverse engineering and modding toolkit for **Dune** (1992, Cryo Interactive, CD version 3.7).

This project decodes the game's binary formats through disassembly of `DNCDPRG.EXE`, cross-referencing with the [Cryogenic/Spice86](https://github.com/OpenRakis/Cryogenic) C# reimplementation and [DuneEdit2](https://github.com/OpenRakis/OpenRakis) save editor source.

## Repository Structure

```
dune1992-re/
├── CLAUDE.md           ← You are here
├── README.md           ← Project documentation
├── lib/                ← Shared Python library
│   ├── __init__.py
│   ├── compression.py  ← HSQ compressor/decompressor + F7 RLE codec
│   ├── png.py          ← Pure-stdlib PNG writer (RGB/RGBA) for export tools
│   └── constants.py    ← Game constants, offsets, enums
├── tools/              ← CLI tools (decoders, encoders, exporters)
│   ├── save_editor.py       ← Read/write save files (F7 RLE, all fields; --json)
│   ├── condit_decompiler.py ← CONDIT VM bytecode decompiler
│   ├── condit_recompiler.py ← CONDIT expression → bytecode compiler
│   ├── dialogue_decompiler.py ← DIALOGUE.HSQ bytecode decompiler
│   ├── dialogue_browser.py  ← CONDIT×DIALOGUE×PHRASE cross-reference browser
│   ├── phrase_dumper.py     ← PHRASE*.HSQ text string extractor
│   ├── npc_smuggler_decoder.py ← NPC & smuggler save data decoder
│   ├── sal_decoder.py       ← SAL scene layout decoder
│   ├── sal_encoder.py       ← SAL scene layout ENCODER (100% byte-identical round-trip)
│   ├── extract_all.py       ← Batch pipeline → web-ready PNG/WAV/JSON + manifest
│   ├── bin_decoder.py       ← BIN file decoder (font, tables, anim; --png)
│   ├── sprite_decoder.py    ← Sprite/graphics HSQ decoder (palettes, pixels; --png/--atlas)
│   ├── map_decoder.py       ← MAP.HSQ world map decoder (TABLAT rows; --world PNG)
│   ├── command_decoder.py   ← COMMAND.HSQ string table decoder
│   ├── hnm_decoder.py       ← HNM video decoder (BMP frame + WAV audio export)
│   ├── lop_decoder.py       ← LOP background animation decoder
│   ├── herad_decoder.py     ← HERAD music decoder (HSQ/AGD/M32, 30 files + MIDI at the real tempo)
│   ├── sound_decoder.py     ← VOC sound effect decoder (+ WAV export)
│   ├── dat_decoder.py       ← DUNE.DAT archive decoder & repacker (extract/repack/replace)
│   ├── globdata_decoder.py  ← GLOBDATA.HSQ decoder (gradients + globe projection)
│   ├── driver_decoder.py    ← DN*.HSQ sound-driver disassembler (OPL2 register map, ports, jump table)
│   ├── file_index.py        ← Game file catalog (262 files, 18 categories)
│   └── hsq_decompress.py   ← HSQ file decompressor
├── ui/                 ← Original single-file React save explorer (snapshot)
│   └── save_explorer.jsx   ← React save file explorer
├── web/                ← Web Asset Studio (Vite + React + TypeScript)
│   ├── src/codecs/         ← TS ports: compression, sprite, sal, text, voc, map, font, dialogue, condit, conditVM, save, globdata, dat, hnm, herad, tablat, palette, lop, portrait (validated vs Python)
│   ├── src/ui/             ← Game, Sprites, Rooms, Map, Font, Text, Audio, Music, Video, Story, Play, SaveEditor, ConditStudio, Archive
│   ├── src/game/           ← Game tab: DOSBox boot (emulators pkg), WebGL filters, audio, input, file loading, live memory link
│   ├── src/engine/         ← the game's logic rebuilt (Play tab): memory, world (walk), events (leave/arrive), talk, lines, actions, story (chapters, book), smuggler (shop, bills), travel (map, flying), places (new places from packs), desert (on foot), troops, encounters (desert meetings), villages (village squares: market day, a sick child), station + robot (the old testing station), panel (menus, compass, dial), globe (map screen, globe, results), density (SEE SPICE DENSITY), mapTroops (troops on the map), troopTalk (FIND PROSPECTORS, troop contacts), troopOrders (occupation, equipment, moving troops), hourly + troopWork (the hourly update), emperor (shipments, messages), raids, news, ending, battle, epidemic, scenes (scripted scenes, finale), music (songs, sounds), random, scene, text
│   ├── test/stationGates.test.ts ← what shuts the old station off: sand, power, fighters, planters; odds, losses, a troop sent for
│   ├── test/stationCrews.test.ts ← who stays at the old station for good after a job, and what they're worth
│   ├── test/stationBoard.test.ts ← the old station's status board: what's on it at every stage
│   ├── test/spots.test.ts  ← things to click in the station's, the meetings' and the villages' pictures
│   ├── tools/package.ts    ← makes the player package; launcher/ = its program (Go), src/player/ = its page
│   ├── tools/report.ts     ← opens a problem report from the Game tab: `npm run report -- <zip>`
│   ├── test/problemReport.test.ts ← problem reports: frames, live save, the file, the tool
│   ├── test/transitions.test.ts ← HD pictures through every screen effect, the ornithopter's flight
│   ├── test/lateGame.test.ts, playShow.test.ts ← scenes, worms, battles, the end; the films, videos and pictures
│   ├── test/screenPlay.test.ts ← screen effects (checksums of maps equal to the driver's), the book, logs, narrator, vision, the end
│   └── test/codecs.test.ts ← Byte-for-byte cross-check against lib/ using gamedata (83 checks)
├── docs/               ← Technical documentation
│   ├── save_format.md      ← Complete save file map
│   ├── condit_vm.md        ← CONDIT VM architecture
│   ├── adlib_driver.md     ← DN* sound drivers + OPL2 register map (from DNADL disasm)
│   ├── vga_overlays.md     ← DN386/DNVGA VGA render drivers (blit ABI, globe-fill, palette cycle)
│   ├── hd_asset_overrides.md ← REQUIREMENT: browser game must accept HD image swaps (IDs, layers, packs)
│   ├── player_package.md   ← `npm run package`: one program for a tester (game page + Remaster pictures)
│   ├── problem_reports.md  ← what's in a redune-report-*.zip and how to open one
│   ├── engine.md           ← the rebuilt walk & talk logic: what's ported (with addresses), what isn't
│   └── file_formats.md     ← Game resource formats (HSQ, SAL, HNM, etc.)
└── samples/            ← Example data files (not game files)
```

## Key Technical Facts

### Save Files (DUNE*.SAV)
- **The game's memory image, run-length packed** (~10KB → 6 header bytes +
  0x567A image = 22,144 B). File = `[time:2 = DS:2][F7][last run][len:2 = 4 +
  stream][stream]`; in the stream a run ≥3, or any run of 0xF7, is
  `F7 count value`, 1–2 other bytes are literal (`compress_sav`@0xB4EA,
  `decompress_sav`@0xB4BB). `savDecode`/`savEncode` (TS) and
  `sav_decode`/`sav_encode` (Python) re-encode all sample saves **byte for byte**.
- Decoded layout: map vegetation bits, CS:0xAA, **DS:0xAA76 dialogue table at
  0x3227**, **DS:0 at 0x441F** → `DS:x = 0x441F + x` (`docs/save_format.md`).
- ⚠ Fixed Dec 2026: the old globals were **one byte early** (GameStage was read
  at 0x4448, DS:0x29 charisma) and the old F7 encoder escaped the header's 0xF7,
  so saves written by the old editor had a header the game misreads (now read
  with the old decoder and written properly).
- DuneEdit2 uses **1-indexed** offsets; we use **0-indexed** (subtract 1 to convert)

### Critical Save Offsets (0-indexed, CD v3.7)
| Offset | Size | Field |
|--------|------|-------|
| 0x4449 | 1 | **GameStage** (DS:0x2A) — master story progression (0x00-0xC8) |
| 0x4421 | 2 | **Game time** (DS:2) — hour = t & 15, day = (t + 3) >> 4 |
| 0x4423 / 0x4425 | 2+2 | DS:4 room \| place kind<<8, DS:6 0x80 inside \| location<<8 |
| 0x44BF | 2 | Spice stockpile (DS:0xA0, uint16 LE, ×10 = displayed kg) |
| 0x4448 | 1 | Charisma (DS:0x29; raw; GUI shows value/2) |
| 0x3227 | 0x11F8 | DIALOGUE table DS:0xAA76 (line byte 0 bit 7 = said) |
| 0x451E | 1960 | Sietch block: 70 × 28 bytes (records really start at 0x451F = DS:0x100) |
| 0x4CC9 | 1836 | Troop block DS:0x8AA: 68 × 27 bytes, +3 occupation (job = & 0x0F), +4 location ptr, +0x19 equipment, +0x1A population (docs/save_format.md; the Save editors use it since Dec 2026, before they wrote an old layout at 0x4CC8) |
| 0x53F7 | 256 | Characters DS:0xFD8: 16 × 16 (+0..3 where, +0x0E id, +0x0F flags, 0x40 = follows you) |

### Sietch Record Layout (28 bytes, 0-indexed)
| Offset | Field | Notes |
|--------|-------|-------|
| +0x01 | Region | First name code (1-12, COMMAND[region-1]) |
| +0x02 | Subregion | Second name (1-2=faction, 3-11=Tabr..Pyort) |
| +0x09 | Appearance | ★ SAL file selector (see Room Layout below) |
| +0x0A | Troop ID | Housed troop (0-67) |
| +0x0B | Status | Bitfield: 0x10=inventory, 0x20=windtrap, 0x40=prospected, 0x80=undiscovered |
| +0x0C | Stage gate | GameStage threshold for discovery from the air; 0xFF = never by stage (only a chapter's list; Celimyn-Tuek is in none: never found, Save editor → Reveal on the map) |
| +0x11 | Spice field | Unique spice field ID (1-76) |
| +0x12 | Spice amount | Stockpile at sietch |
| +0x13 | Spice density | Mining yield (0-250) |
| +0x15-0x1B | Equipment | 7 individual counts: Harv, Orni, Knif, Gun, Weird, Atom, Bulb |

### Room Layout Architecture (SAL Files + Appearance Byte)
- **✓ Room compositor model resolved** (from `draw_SAL`@0x13B59) — 3 layers:
  1. **Backdrop** = the per-room "decoration HSQ" (`calc_SAL_index`: SIET→MAP2,
     PALACE→MIRROR, VILG→DS0, HARK→DS1) — full-screen 320×152 *scenes* (MIRROR =
     3 palace scenes), a separate layer, NOT the SAL sprite sheet.
  2. **Polygons + rect/line fills** — planar-gradient walls/floors (see below).
  3. **SAL sprite tiles** — `sprite` commands carry a 9-bit index + a per-placement
     palette offset (both decoded by `sal.ts`/`sal_decoder.py`). Index **0** = an
     NPC slot (drawn from `PERS` res 0x26 via the `loc_13D12` special case — the
     web now **skips it**, which removes the "duplicated full-scene" artifact).
     Indices 1+ are furniture from a **context sheet chosen at runtime by the
     engine section number's high nibble**: `draw_SAL` opens resource
     `0x13+nibble` (nibble = (section-1)>>4): 1 PROUGE / 2 COMM / 3 EQUI / 4 BALCON /
     5 CORR / 6 POR / 7 SIET1 / 10 BUNK / 12 SERRE / 13 BOTA; nibble 0 opens nothing.
     So the SAL geometry (low nibble = subchunk) is **reused across room contexts
     with different furniture sheets** — there is no single per-SAL furniture
     sheet. **SIET rooms = `SIET1.HSQ`** (66 sprites + own 113-colour palette,
     confirmed — renders the sietch cave). PALACE/VILG/HARK rooms are per-room
     context sheets (COMM/EQUI/BALCON/CORR/POR). The Rooms tab has a furniture-
     sheet picker (`SAL_FURNITURE_SHEETS`) + a live "N sprites skipped" diagnostic.
- **✓ Polygon/line fill ground-truthed + fixed** (`SAL_polygon`@0x13BE9 →
  `func_36` DN386@0x38F5). Fill is a **planar 8.8 fixed-point gradient**:
  `colour = (polySubtype<<8 + Δx·xOffset + Δy·yOffset) >> 8` (xOffset/yOffset are
  the ×16 slopes, Δx counted from where each row's span starts), drawn as raw palette
  indices (room scene palette, mostly the 0x80–0xBF cycle band) — **NOT** a
  GLOBDATA gradient-table lookup (that's the globe). A 2-bit Galois-LFSR
  dither (tap `((polyType&0x3E)<<8)|2`, delta `(lfsr&3)-1`) is added to **every**
  pixel by the span loop (DN386 @0x38FD); `SAL_polygon` @0x3C91 seeds the LFSR
  with **1 when `polyType & 0x3E`, else 0**. Seeded 0 it stays 0, so a flat
  polygon draws **colour − 1** (throne-room wall subtype 0x82 → index 0x81 on
  screen; confirmed against an in-game 320×200 frame). **✓ The outline is the
  game's own edge walk** (Dec 2026, `fillPolygon` in `game/roomRender.ts`):
  `draw_gradient_section` @0x3E13 writes one x per row into an edge buffer
  (DS:0x4C60: pass 1 → first word, pass 2 + closing edge → second; a down edge
  = one x per row, the x before each step down; vertical = height + 1 entries;
  horizontal = 1 entry, its left end; up = nothing), rows run from the start
  y to pass 1's end y (excluded), each filled min..max inclusive, and
  **`polyType & 1` fills right to left** (`std`, gradient + dither start at the
  right end). The dither runs on across rows, so our old float edges (one
  pixel off per row) shifted the whole pattern: sietch caves showed the
  original through HD pictures (SIET 0x76/0x7A, user screenshots). The throne
  room renders identically either way. The SAL "rect_fill" command is actually a **Bresenham line**
  (x1,y1)→(x2,y2) in `header&0xFF`, not a filled rect. `web/src/ui/RoomCanvas.tsx`
  now renders all this per-pixel into an ImageData (was: wrong GLOBDATA lookup +
  unconditional hsl/dither, the "hashed" artifacts) → clean gradient rooms.
- **✓ Sprite placement flags ground-truthed** (`draw_SAL`@0x3B59 →
  `draw_sprite_clobbering_bx_dx`@0xC22F). Flag `0x10` = mirror left-right
  (all 11 mirrored pairs in the throne room share one centre line), `0x08` =
  flip vertically (assumed, same width-word bit pair), `flags & 7` = shrink
  level via the divisor table DS:0x2774 `[0x100,0x120,0x140,0x160,0x180,0x1C0,
  0x200,0x280]` (8.8: size = size·256/div). A non-zero placement palette byte
  replaces the sprite's own palette offset. Nibble 0 of a 4-bit sprite is
  transparent (our decoder stores it as `paletteOffset + 0`). Shared renderer:
  `web/src/game/roomRender.ts` (`blitSprite`, `renderRoomIndexed`), used by the
  Rooms + Play tabs.
- **First scene (throne room) = PALACE.SAL section 0 + POR.HSQ** furniture
  sheet; the two guards are furniture, only Leto is an NPC slot. **✓ Our render
  matches an in-game 320×200 frame exactly** (all 45,932 room pixels outside
  Leto, the cursor and the menu panel's centre ornament, which rises to y≈137;
  compare at 6-bit DAC levels: DOSBox expands `v<<2|v>>4`, we `floor(v·255/63)`).
- **✓ Room graph decoded** (exit table DS:0x1225, layout pointers DS:0x13C4,
  one per appearance byte 0x00–0x30): records `[section, up, right, down,
  left]`, section byte → SAL section `(b-1)&0xF` + sheet `0x13+((b-1)>>4)`,
  exit 0x80|n = door opened later by the story, 0xFC–0xFF = out to the desert.
  Room 1 = outside view (DS*/DP*/DV*/DF*/DH* backdrop + SKYDN.HSQ sky palette).
  **Rooms drawn over the sky**: the balcony (DS:4 = 0x2005) and the garden of
  sietch layout 0x10 (0x1005, SIET 0xDE) call `draw_sky` @0x38B4 first
  (SKY.HSQ sprites 0–3 tiled, 320×78); the garden takes **SKY.HSQ**'s colours
  (128–207, 240–255; 30 lights), the balcony SKYDN's (`loc_039EC` @0x39EC,
  `codecs/sky.ts` `roomSky`/`skyTiles`). Fixed Dec 2026: the garden's sky
  was undrawn, so the Game tab never matched it (0.67 → 0.95 on a capture).
  **Places**: palace 13 indoor pictures (10 rooms + 3 story looks), sietches 12
  caves shared by 17 layouts + the sky-lit garden, fortresses 3 bunkers shared by 5, villages
  outside views only (`ui/RoomPlaces.tsx`: one-click place picker, HD progress
  per place, HD badges on the minimap). HD ids are per section byte, so one
  picture covers every layout that reuses the room.
  `web/src/codecs/roomGraph.ts` + `sky.ts`; Rooms tab location map
  (`ui/RoomMiniMap.tsx`), sheets found via `game/assetSource.ts` (profile →
  Game tab cache → DUNE.DAT → repo gamedata). Details: docs/file_formats.md.
- **4 SAL files** define all interior rooms: SIET(14sec), PALACE(15sec), VILG(11sec), HARK(8sec)
- **Appearance byte** (+0x09) selects SAL file via `calc_SAL_index` (CS1:0x5E4F):
  - `0x00-0x1F` → SIET.SAL, `0x20` → PALACE.SAL, `0x21-0x27` → VILG.SAL
  - `0x28-0x2F` → HARK.SAL, `0x30+` → HARK.SAL (clamped)
- **Sprite decoration HSQ** also selected: SIET→MAP2, PALACE→MIRROR, VILG→DS0, HARK→DS1
- **Section within SAL** selected by room navigation (the room graph above), NOT directly by the appearance byte
- **SIET.SAL overlay sections**: 12=windtrap (status 0x20), 13=vegetation (status 0x01)

### DIALOGUE.HSQ (Dialogue Script Table)
- **NOT a bytecode VM** — fixed 4-byte record table referencing CONDIT and PHRASE
- 136 entries, 988 records, 480 unique phrase IDs
- Record: `[flags+action] [npc_id] [cond_type+menu+phrase_hi] [phrase_lo]`
- Full CONDIT index = `(cond_type * 256) + npc_id` (types 0/1/2 → indices 0-712)
- All 713 CONDIT entries are used by dialogue (0 unused)
- Save offset 0x3338: persists "spoken" flag (bit 7 of byte 0)

### CONDIT VM (Event Condition System)
- **CONDIT.HSQ**: 10,907 bytes decompressed, 713 entry offset table → 41 bytecode chains
- Stack-based expression evaluator with DX accumulator
- 10 operations at jump table `off_C246`: EQ, LT, GT, NE, LE, GE, ADD, SUB, AND, OR
- Operand encoding: `01 XX`=byte var, `00/02-7F XX`=word var, `80 XX`=imm8, `81-FF XXXX`=imm16
- Bytes 0x80-0xFE are separators (push to stack), 0xFF = terminator (unwind)
- **Key discovery**: Multiple entries share bytecode chains via offset overflow

### DNCDPRG.EXE Disassembly
- Primary source: `OpenRakis/asm/cd/DNCDPRG_RECENT.ASM` (**complete** IDA pass,
  base 0x10000 → label `sub_1XXXX` = EXE offset 0xXXXX). The older
  `asm/cd/DNCDPRG.ASM` is truncated at 64 KB (SAL/globe/sprite code missing) —
  prefer RECENT. Independent symbol names: `madmoose/dune-disassembly`.
- This single EXE is the "CS1" game-logic segment (see the rendering-stack note).
- CONDIT evaluator: `sub_C266` (main loop), `sub_C1DB` (operand reader), `sub_C204` (op dispatch)
- Data segment base: DS:0x1138

## Development Guidelines

### Adding New Tools
1. Put reusable logic in `lib/` (compression, parsing, constants)
2. CLI tools go in `tools/` — use argparse, support `--help`
3. Tools should `sys.path.insert(0, ...)` to find `lib/`
4. Use constants from `lib/constants.py`, don't hardcode offsets

### Testing
```bash
# Test save editor roundtrip
python3 tools/save_editor.py samples/DUNE37S1.SAV
python3 tools/save_editor.py samples/DUNE37S1.SAV --set stage=0x50 -o /tmp/test.SAV
python3 tools/save_editor.py /tmp/test.SAV --globals  # verify stage=0x50

# Test CONDIT decompiler
python3 tools/condit_decompiler.py samples/CONDIT.HSQ --entry 0
python3 tools/condit_decompiler.py samples/CONDIT.HSQ --stats
python3 tools/condit_decompiler.py samples/CONDIT.HSQ --chains
```

### Code Style
- Python 3.8+ compatible (no walrus operator in hot paths)
- Type hints on public functions
- Docstrings with format descriptions
- Hex values uppercase: `0x4448` not `0x4448`

## Completed Work

- [x] Decode DIALOGUE.HSQ record format → `tools/dialogue_decompiler.py` (136 entries, 988 records, NOT a VM)
- [x] Full DIALOGUE×CONDIT integration: CONDIT_idx = cond_type*256 + npc_id (all 713 CONDIT entries used)
- [x] Map DS variables from Cryogenic source → `lib/constants.py`
- [x] Build CONDIT recompiler → `tools/condit_recompiler.py` (63.7% roundtrip)
- [x] Decode NPC data block (now: characters at save 0x53F7 = DS:0xFD8) → `tools/npc_smuggler_decoder.py`
- [x] Map Smuggler data (0x54F6+) → `tools/npc_smuggler_decoder.py`
- [x] Build SAL scene decoder → `tools/sal_decoder.py`
- [x] HSQ compressor → `lib/compression.py` (186/186 files roundtrip)
- [x] Analyze PHRASE*.HSQ → `tools/phrase_dumper.py`
- [x] Decode BIN files (DNCHAR font, TABLAT, VER, THE_END) → `tools/bin_decoder.py`
- [x] Decode sprite/graphics HSQ format → `tools/sprite_decoder.py` (palettes, pixel data)
- [x] **8-bit scene-background decode** → the ~82 full-screen 320×152 images (room interiors `DS*`/`DP*`/`DH*`/`DV*`/`DF*`/`VIL*`, `INT*` landscapes, `VG*`, `PALAIS`, `BOOK`, `IRUL*` subtitle strips) are **256-colour**, not 4-bit. `palette_offset 0xFE/0xFF` flags 8-bit mode (one byte/pixel, same RLE control, no scanline align). Added the branch to `decode_sprite`/`decodeSprite` (Python↔TS byte-identical, tested); **0xFE = opaque (colour 0 drawn), 0xFF = colour 0 transparent** (DN386 blit @0x0E2D; an older note here read 0xFE as "has its own palette": the palette is the file's, e.g. BALCON.HSQ has none). Was previously mis-decoded as 4-bit dither-noise. **No extra header bytes in palette-less sheets** (`pal_end == 2`): the old `dunespr.c` rule skipped 2 bytes there and wrapped/shifted every outside view, the balcony (by 370 px), IRUL*, ICONES, ORNY, SKY…; without it 447/448 compressed streams end exactly at the next sprite and all 77 raw ones fit (test "Palette-less sheets"). Encoder fixed too (it wrote 2 zero bytes).
- [x] **Web: scene-background viewing wired** → Sprites tab now renders the 8-bit backgrounds; palette-bearing ones show immediately, and a 🎨 "scene palette…" picker borrows any other file's palette to colourise the palette-less ones (also fills gaps for partial palettes like `VG*`); grayscale fallback so they're never blank. Editing 8-bit backgrounds is guarded (4-bit quantiser); export still re-emits them verbatim.
- [x] **Irulan intro subtitles decoded** → `IRUL1..9.HSQ` are 8-bit subtitle text strips (IRUL1 = "A beginning...", readable via the 8-bit decode + IRULAN.HNM palette / grayscale). Extracted the 30-pair show/clear frame timeline (`IRULAN_SUBTITLE_FRAMES` in `lib/constants.py`, verified @0x22A58). Strips are viewable in the Sprites tab today; a frame-synced subtitle overlay on the Video tab is a ready follow-up (gamedata has IRUL1-9, a subset of the full ~30-line sequence).
- [x] Decode MAP.HSQ world map → `tools/map_decoder.py`: **197 TABLAT rows** (398 cells at the equator row 0x62FC … 6 at the poles, 399 gap bytes), cell = height (0x0F) + zone (0x30: green / Fremen / Harkonnen) + location (0x40, set at start-up); `--world` / `--stored` PNGs match the web Map tab pixel for pixel. (Fixed Dec 2026: it was read 320 wide, which gave stripes.)
- [x] Decode COMMAND.HSQ string table → `tools/command_decoder.py` (all 186 HSQ files classified)
- [x] Decode HNM video format → `tools/hnm_decoder.py` (LZ frame decompression, BMP+WAV export)
- [x] Decode LOP background animations → `tools/lop_decoder.py` (4-phase PackBits, 152×190 blit)
- [x] Integrate CONDIT×DIALOGUE×PHRASE → `tools/dialogue_browser.py` (cross-reference browser)
- [x] HERAD music format decoder → `tools/herad_decoder.py` (10 tracks × 3 variants = 30 files)
- [x] HERAD → MIDI converter → `tools/herad_decoder.py --midi` (all 30 files, all variants)
- [x] HERAD AGD/M32 variant support → Tandy/PCjr + Roland MT-32 channelized MIDI
- [x] Decode VOC sound effects → `tools/sound_decoder.py` (6 SN*.HSQ files, WAV export)
- [x] Build game file catalog → `tools/file_index.py` (262 files, 18 categories)
- [x] Comprehensive format guide → `docs/file_formats.md` (all formats documented)
- [x] DUNE.DAT archive decoder → `tools/dat_decoder.py` (2549 files, list/extract/inspect)
- [x] Decode GLOBDATA.HSQ → `tools/globdata_decoder.py` (55 gradient tables + 64 globe scanlines)
- [x] DUNE.DAT repacker → `tools/dat_decoder.py --repack/--replace` (round-trip asset modification)
- [x] Decode room layout architecture → `lib/constants.py` (calc_SAL_index @ CS1:0x5E4F, appearance→SAL mapping)
- [x] Pure-stdlib PNG writer → `lib/png.py` (RGB/RGBA, used by all image exporters)
- [x] Sprite PNG/atlas export → `tools/sprite_decoder.py --png/--atlas` (PNG sheets + JSON atlas)
- [x] Image export for LOP / MAP / font → `--png` on `lop_decoder.py`, `map_decoder.py`, `bin_decoder.py`
- [x] JSON exporters → `--json` on condit/dialogue/phrase/command/save (machine-readable for the web app)
- [x] SAL scene ENCODER → `tools/sal_encoder.py` (**100% byte-identical round-trip on all 4 SAL files**)
- [x] Asset pipeline → `tools/extract_all.py` (gamedata → PNG/WAV/JSON/MIDI + manifest, **251/265** auto-extracted: sprites, sound, CONDIT/DIALOGUE/PHRASE/COMMAND, HNM→PNG+WAV, HERAD→MIDI, LOP→PNG, SAL→JSON, MAP→PNG, fonts→PNG, GLOBDATA/TABLAT/VER→JSON; only the 10 driver blobs + FREQ + 3 misc remain)
- [x] Web Archive tab "open →" routes any DUNE.DAT entry into the matching studio tab (`useOpen` + auto-detect)
- [x] Web Asset Studio → `web/` (Vite+React+TS; viewer/editor/recompiler, all in-browser)
- [x] TypeScript codec ports → `web/src/codecs/` (HSQ, F7, sprite, SAL, text, VOC, map, save, CONDIT decompile+recompile)
- [x] Codec parity tests → `web/test/codecs.test.ts` (35 checks, byte-for-byte vs Python on real game files)
- [x] Web Rooms tab → SAL decode/edit + canvas compositor (layout + decoration sprites) + byte-identical .SAL export
- [x] Web Text tab → PHRASE/COMMAND string editor (lossless edit form, re-export .HSQ) for translations/mods
- [x] Web Map tab (rebuilt Dec 2026, `ui/MapViewer.tsx` + `game/mapViews.ts`): MAP.HSQ by its real TABLAT rows (was read 320 wide: stripes). Views: 🗺 world (rows stretched to 398), ▤ as stored, 🌍 the game's own globe (DN386 23/24 + ONMAP colours; drag, spin, SEE RESULTS colours), ▣ the SEE DUNE MAP view (entry 29; arrows, drag). Colours: the game's, SEE RESULTS, height, zones, spice fields (MAP2.HSQ). Inspector (latitude/longitude, row, byte, height, zone, field and the place that owns it), counts, a save's places (table, markers on every view) and zones. Paint editor on the cells: height / zone / spice field brush, Alt+click picks, undo/redo, ⤓ MAP.HSQ / MAP2.HSQ + ▶ use in game, ⤓ PNG of any view. With a save open, the zone brush paints **the save's zones** (a save keeps its own, they replace MAP.HSQ's on load: `zonesFromBits` / `zonesToBits` = @0xB473 / @0xB427, byte for byte on all sample saves) → ⤓ the save, ▶ Play this save, 🚶 Walk & talk (green next to a sietch turns its desert views on foot VG01–10, tested). Files found like the other tabs (profile → Game tab → DUNE.DAT → gamedata); Web Audio tab → VOC sound playback + WAV export
- [x] Data-format recompile verified → MAP/MAP2/GLOBDATA decode→hsqCompress decode back to the (edited) grid losslessly (HSQ is non-unique so not byte-identical, but a valid replacement); foundation for the MAP terrain editor
- [x] CONDIT studio file-type detection (warns when a sprite/other HSQ is loaded instead of CONDIT)
- [x] Web Story tab → DIALOGUE×CONDIT×PHRASE cross-reference ("visual novel" tier: option, gating condition, spoken line)
- [x] Web Font tab → DNCHAR.BIN bitmap-font viewer (glyph atlas + live proportional text preview)
- [x] Web Archive tab → DUNE.DAT extract/replace/rebuild in-browser (byte-identical builder; closes the mod loop)
- [x] SAL polygon gradient shading → GLOBDATA gradient tables (subtype&0x7F → table → room palette), filled rooms
- [x] Web Video tab → HNM cutscene player (decode + canvas playback + soundtrack); frame checksums match Python
- [x] Web Music tab → HERAD decoder + MIDI export (OPL2/AGD/M32; byte-identical MIDI vs Python)
- [x] DIALOGUE/font/VOC re-encoders → `exportDialogueHsq`, `encodeDnchar` (byte-identical), `encodeVoc`/`wavToSamples` (WAV→VOC import); editable Story tab, font pixel editor, Audio "Replace from WAV"
- [x] Global auto-detect "Open file…" + window drag-and-drop → `web/src/ui/detect.ts` (extension + name hints + content sniff) routes any file to the right tab (`useIncoming` in every tab); verified by routing tests
- [x] **Colour editing** → `web/src/codecs/palette.ts` (`setPaletteColors` patches the 6-bit
  `[start,count,rgb…]` chunks in place, same length, so only palette bytes change;
  `recolorSpriteData`, `applyPaletteEdits`, `adjustColor` HSL shift, `spriteColorIndices`) +
  shared `ui/PaletteEditor.tsx` (VGA 16×16 grid, range/toggle select, picker/hex, hue/sat/light
  group shift). Sprites tab: click a pixel to pick, 🎨 selects a sprite's colours, baked into the
  export. Rooms tab: `renderRoomIndexed` now returns a per-pixel `owner` (command index /
  `OWNER_BACKDROP` / `OWNER_NONE`) → click-to-pick, "this piece / walls & floors / furniture"
  selections, blink, "▶ Use <sheet> in game". Sprites + Rooms tabs stay mounted once opened so
  unsaved edits survive tab switches; Rooms re-reads its sheets when reopened. ⚠ A sheet palette
  is global VGA DAC entries: recolouring POR changes rooms 4/9/10/11 and their walls/floors too.
  Throne room upper wall = polygon subtype 0x82 drawn as index 0x81 (see the polygon fill note).
- [x] Resilience pass → FileReader error/empty guards (shared LoadBar + App), try/catch in `useIncoming` (always clears), GLOBDATA.bin → Map routing

## Pending Work

### Browser game
- [x] **Stage 1: Game tab** (`web/src/ui/GameStudio.tsx`, `web/src/game/`). Runs
  the player's own `DNCDPRG.EXE` + `DUNE.DAT` in DOSBox/WebAssembly (`emulators`
  8.5.3 = js-dos core, GPL-2.0; served from `emulators/` by a Vite plugin, never
  from a CDN) in a worker. Autoexec runs `DNCDPRG.EXE ADP330 SBP2227` (the line
  Cryogenic uses; SB 220/IRQ 7). Own WebGL2 renderer: sharp / pixels / smooth /
  Scale2x / Scale4x (EPX passes) / CRT, 4:3 or square, integer scaling; own
  AudioWorklet ring buffer; keyboard (GLFW codes) + absolute mouse (0..1).
  Folder / files / zip / drag-drop loading, IndexedDB cache (on by default,
  opt-out), saves copied out every 2 s while running, on page hide and on Stop (dated when copied, kept with the file; the table shows each save's date and its game clock, DS:2 = the file's first word); Archive → "▶ Play in Game tab", Save editor ↔ Game.
  Verified with a self-made DOS test COM (mode 13h, int 33h, int 16h, OPL tone,
  file write) in headless Chromium, dev + production build, 300 MB DUNE.DAT boots
  in ~1.2 s. **Not yet verified with the real DNCDPRG.EXE** (not in gamedata/).
- [x] **Runs without DUNE.DAT** from the extracted files (all 263 in gamedata/ +
  the EXE boot in ~0.9 s; voices optional, missing = silent). The loader reads
  the archive index first and only opens a loose file on a miss (@0xF1FB), and
  skips index names that don't resolve (@0xE6CF), so loose files next to a
  DUNE.DAT are made to win by renaming their index entries (`hideDatEntries`,
  `web/src/game/files.ts`): no archive rebuild, same size. Details:
  `docs/file_formats.md` (DUNE.DAT).
- [x] **Profiles** (`web/src/game/profiles.ts`, IndexedDB store `profiles`):
  named sets of changed files layered over the player's untouched files at every
  start; "Original game" = no profile. Every studio export has "▶ Use in game"
  (`web/src/ui/UseInGame.tsx`) → active profile (a new one if on Original).
  Share/import as `.zip` (stored zip + `REDUNE-PROFILE.JSON` manifest), per-file
  revert, duplicate, rename. HD pictures live in profiles too (`HD/...` paths).
  App-wide **profile bar** (`web/src/ui/ProfileContext.tsx` provider +
  `ProfileBar.tsx` in the header): select / ＋ New / ⤒ Load (repo `packs/`
  via the dev server's `/packs/__index.json`, a pack folder, a shared .zip);
  ⤓ Save ▾ (a .zip, or under `npm run dev` straight into `packs/<folder>/`
  via `POST /packs/__save`, same-origin JSON only: `game/packFiles.ts` plans
  what is written/removed, `ui/SaveToPack.tsx`; also 📦 in the Game tab);
  locked while the game runs. Repo packs: `packs/<name>/REDUNE-PROFILE.JSON` +
  files (`packs/remaster` = the user's repaint of the whole game; the older
  copy `packs/remastered` was removed in Dec 2026).
- [x] **Stage 4 started: walk & talk rebuilt** (`web/src/engine/`, Play tab;
  `docs/engine.md`). Open a save → walk the rooms (arrow keys; followers come
  along, visited flags), see the characters where the save puts them (slot
  rules of `sal_read_position_markers`, PERS sprites; Leto in the throne room
  matches an in-game frame pixel for pixel), talk (real DIALOGUE table from
  the save + CONDIT + PHRASE, said flags, greeting on arrival, text codes
  filled in from memory: "settled in Habbanya-Tabr", "Muad'Dib"), edit
  GameStage/hour, ⤓ the save (loads in the original), ▶ play it in the Game
  tab. Dialogue numbering fixed everywhere: condition n = CONDIT entry n−1,
  phrase n = string n−1, entries from 48 speak from PHRASE<lang>2. Shrunk
  sprites are mirrored after shrinking (DN386 entry 35 @0x0C5D).
  **Line actions ported** (table @0xA107, `engine/actions.ts`): answers
  (Leto stops you at the door until you've talked to him: `events.ts`
  `tryWalk`, leave/arrive lines = entry id·8+4), questions (ACCEPT / REFUSE
  / ARGUE → DS:0x9F), end of talk, GameStage + 1 and next chapter
  (`story.ts` `setGamePhase` with the chapter handlers @0x11E7 for 0x04–0x60:
  doors, locations found, characters moving, charisma, messages, news), the
  Water of Life, Jessica's powers, Duncan's news; "come with me" / "stay
  here" (entries +5/+6, flag 0x40, DS:0x10); **the book** = the saved CS
  block CS:0xAA (page words, end DS:0x11BD), shown in the Play tab.
  **The smuggler's shop** (`engine/smuggler.ts`, records DS:0x10D8 × 17 B:
  region, patience, flags, stock/prices of 5 items, bill): meeting him
  (loc_02318), his offers (loc_02388), haggling with the game's own RNG
  (`engine/random.ts`, rand_masked @0xE3B7), buying (bill, stock, the item
  at the location), Duncan finding/paying/putting off bills and the
  Emperor's shipment amounts (loc_02239/022B1/024EE); 🛒 panel in the Play
  tab. Text after a page break (0xFE) is kept. **The map and flying**
  (`engine/travel.ts`, `ui/PlayMap.tsx`): MAP.HSQ + TABLAT (byte-swapped)
  cell lookup (`map_func` @0xB58B; all 210 sample-save locations match),
  TAKE AN ORNITHOPTER (loc_07F27 free ornithopters), take-off, the exact
  steering/step routines (loc_05133/05198/051CB/05206), an hour per 16
  steps, companions spotting places on the way (loc_04101), landing in the
  first room (loc_04FC3/loc_04002); flat map in the Play tab. ⚠ The
  location table ends with a byte 0xFF (word 0xFFFF), not 0x00FF: the engine
  used to read 38 troop records as locations. **New places**: a profile's
  `WORLD/PLACES.JSON` (`engine/places.ts`, editor on the Play tab's map),
  records from location 160 past the saved data, rooms "like" a game
  location; rebuilt game only. **The desert on foot** (`engine/desert.ts`,
  `ui/PlayDesert.tsx`): out through exits 0xFC–0xFF (loc_03FD2), the exact
  step (loc_0B5CF: a 256th of a row or one longitude unit), back in on the
  place's cell, the sun at steps 20/36/52/68 and the collapse (DEAD3.HNM,
  +5 hours, woken in the last place: loc_03723, @0x401F), the views
  (loc_0380C: the place's own, dunes DN20–38, green VG01–10), WAIT FOR
  EVENING/MORNING; a mini-map back to the nearest place and
  `WORLD/DESERT.JSON` longer walks (rebuilt game only). **Meetings in the
  desert** (`engine/encounters.ts`, profile `WORLD/EVENTS.JSON`, rebuilt
  game only): stray Fremen, give water (or send 2 free ornithopters of
  your sietch, 1 from worm riding: +50 %), ACCEPT → 25–75 join the nearest
  Fremen troop (`engine/troops.ts`: DS:0x8AA, +0x1A population, the real
  layout, now also in both Save editors). The tracks in the sand (leading
  to a place not on your map) were **removed** in Dec 2026: they could
  reveal places long before their chapter; a pack place marked `"onFoot"`
  is found by walking onto its cell (an old EVENTS.JSON naming `tracks` /
  `traderReturns` still loads, `RETIRED_KINDS`). Desert mini-map: your
  trail (white), where you came from (ring / edge arrow); zooms close /
  region / all of Dune, names on hover (`ui/desertMapView.ts`).
  Game tab → 🚶 Continue in Play tab opens its latest save there.
  **Your map on foot** (`engine/footMap.ts`, `ui/FootMapView.tsx`, Dec
  2026): a step on foot is exactly one square (loc_0B5CF: ±1 longitude or a
  256th of a row), so the map is a grid of squares round S = the place you
  left (DS:0x1150): X walked, B a quest's start up to 4 squares from S,
  `-` the path, Q its end where the meeting waits (WORLD/EVENTS.JSON
  `quests`: half the sietches, a new one every 2–4 days that waits until
  done, length 6–12; seeded; meetings on by default). No meetings before
  the stillsuits (GameStage ≥ 0x04: the stillsuit maker's line, action 12);
  what shows: without Paul's powers only the squares you stand on; with
  them (DS:0x1176 ≥ 2, the game's own test for reaching troops from afar
  @0x8731) B once you're next to it and the path's next square from the
  one before; after the Water of Life (DS:0x0A bit 1, loc_02CCF) B from
  afar. A path goes one way: cutting across a bend loses the trail (plain
  desert, no meeting) until you're back at B. Readings far apart (the
  Game tab polls 12×/s on foot) are filled in along the trail (`route`).
  Path squares show a **trail clue** over the desert view (`trailClue`,
  `game/trailClues.ts`: footprints, cairn, debris, cloth, and the quieter
  half-buried flask, drag marks, spent thumper on the dunes; footprints,
  cairn, dew collector, seedlings, and a stone-edged channel, dropped seed
  pouch, trodden plants in the green), or a profile
  picture `HD/TRAIL/<PHASE>_<KIND>.PNG` in the open desert. Finds at Q: a
  spice cache (DS:0xA0), a wreck's loot at the sietch (1 laser gun 40 %,
  2 krys 30 %, krys + laser 20 %, 2 lasers 10 %: +0x17 / +0x16), a
  Harkonnen patrol (never where it's green round the sietch;
  `engine/patrol.ts`: 8–20 % of the nearest Harkonnen
  troop; send the troop at the sietch, its losses by army level, none from
  Average; bend a soldier's mind with Paul's powers; steal laser guns;
  dimmed choices say why; a broken patrol's camp may give guns, spice, an
  ornithopter or cost its garrison), a crashed trader (from
  GameStage 0x4F: a free ornithopter of the sietch for 2000–2500 kg, or
  its Fremen mend his for 500), the Reverend Mothers' test (with Paul's
  powers: a Fremen lore question in a cave, DS0; power ±1–10, never
  below 2; **after the Water of Life** no test but the Mothers' council,
  `engine/council.ts`: one thing a visit, every 2 days, what can't be done
  dimmed with its reason: RAISE A NEW TROOP once the sietch has a wind-trap,
  from a free record, a lost troop, the closest waiting one or more men for
  yours, hired through the chief's "come with me" routine loc_066CE, now
  ported; TRAIN THE FREMEN: army skill +4–10; SWEAR IN FEDAYKIN: a troop
  trained there to the top, 40 water, 3 a game; SHARE THE TAU: motivation
  +20–40 at the closest place of yours, 300–600 kg, every 5 days; LOOK INTO
  A FORTRESS: all intel on the closest Harkonnen fortress, every 4 days; no
  reach test, it's unlimited by then), a cistern under the
  plants (only where it's green: water +0x1B for the nearest wind-trap), a
  water trader (only by a sietch with a wind-trap with room: water for it,
  for spice / krys / lasers / weirding from that sietch); and **the
  botanists' camp** (met at a
  quest's end, F on your map once found, water for spice or a spare
  harvester every 3 days, the camp grows over 5 looks: `game/campDraw.ts`,
  `HD/EVENT/BOTANISTS<n>.PNG`), a spice blow (from GameStage 0x4F, never
  where it's green round the sietch:
  harvest it, density +20–60 at the sietch's field +0x12, a worm 35 %
  takes the harvester unless a free ornithopter lifts it; or gather
  100–300 kg), Harkonnen deserters (5–15 men from the nearest Harkonnen
  troop to the nearest Fremen one, army skill +4–12; 35 % a spy among
  them brings a raid unless Paul or Thufir probes them first). Deeds
  give charisma (`engine/deeds.ts`, through @0x6F78: water +2, walking
  past −2, …) and the characters following you help (Gurney / Stilgar
  fight, Thufir sneaks and questions, Chani the test and the sick child,
  Harah the cistern; not Kynes, nor Duncan and Jessica, who never leave
  the palace). A quarter of the quests don't wait (gone after 1–2 days,
  orange on the map); the follow-ups (the crashed trader coming back, a
  broken patrol's tracks) were removed in Dec 2026. Every meeting has
  an on/off switch on its card in the Rooms tab → 🏜 Desert meetings;
  📊 a status panel (spice, charisma, Paul's reach, troops, who's with
  you) in the Play tab and over the game. Quests done are remembered in
  the browser (`QuestLog`, "place:k" → the game hour done = DS:2,
  localStorage `redune.quests.log`, old day logs moved to their day's first
  hour; Play + Game tabs; done only from that hour on, so an older save,
  even an hour earlier, brings them back; **forget** in the quest list). Used with the
  original's steps in the Play tab and over the original game in the Game
  tab (meetings only at Q there); the cell mini-map stays for longer walks.
  **The mini-map and meetings in the original game** (Game tab, Dec 2026):
  a live link reads/writes the running program's memory
  (`game/memLinkWorker.js` appended to the emulator's worker by
  `vite.config.ts`, `game/memLink.ts`, `ui/GameLive.tsx`): the data
  segment is found by the shrink table DS:0x2774 with DOS memory under it;
  snapshots 4×/s (where you are, DS:0x4735 steps); on foot the mini-map
  over the game screen + in full below; meetings pause the game and write
  the troop's population back. Checked with a stand-in DNCDPRG.EXE; with
  the real game the link finds it and stays linked (the desert map and
  meetings there not checked yet). **New places in the original**: the
  moving sietch (`engine/spareSlot.ts`, `game/spareLive.ts`): the live link
  lends Celimyn-Tuek's unused record 69 to the profile's PLACES.JSON places,
  one at a time (the nearest; on the map screen the one you point at; held
  while you're there, a troop or a character is): record + the cell's bit
  0x40 (set at start-up only), names from the game's pairs (`gameName`),
  sietch looks only, a place's record kept in the browser by game hour
  between visits; checked with a stand-in EXE, not the real game yet. `WORLD/` files keep
  their folder in shared profiles and packs, never go on the game's drive.
  **The game's screen and sound in the Play tab** (Dec 2026,
  `game/panelRender.ts`, `engine/panel.ts`, `engine/music.ts`,
  `audio/gameAudio.ts`, `ui/PlayScreen.tsx`; docs/engine.md "The screen" +
  "Music and sounds"): the command panel drawn and clicked like the game's
  (rows 152–199 match a real frame pixel for pixel: frieze sets
  DS:0x1C36…0x1C66 into the element list DS:0x1AE6, flag 0x80 = takes
  clicks @0xE00A, 0x40 = cleared to colour 0 first; the compass on its 0xF0
  ground loc_0D741; dial DS:0x1E7E, day and faces loc_0D763 with the closed
  book only; Paul's head 0x0F + 0x10 + DS:0xE8 @0x1797, lowered while
  someone talks); the game's menus (walking, outside, on foot, flying, talk
  menu DS:0x1F7E, Mixer Panel DS:0x201A, Others...; desert meetings' choices
  there too); close-ups while someone talks (their animations played in
  turn, the line in the game's own speech bubble @0x8F28, `game/bubble.ts`:
  ICONES 0x1C tiled, tall font in 0xF0, sizes DS:0x2224, a place per head
  DS:0x22A8; the book shows BOOK.HSQ's cover only); music by situation (loc_0AA96, songs
  DS:0x375C, soft = 1.5 s fade, hard = finish first, CD-style playlist
  DS:0x37FA) on the rebuilt AdLib driver; sounds: book page, sietch room 4
  drip, harvester, take-off, landing; ♪ / 🔊 sliders.
  **The map screen and the globe** (Dec 2026, `engine/globe.ts`,
  `game/globeRender.ts`, `game/globeScreen.ts`, `ui/PlayGlobe.tsx`;
  docs/engine.md "The map screen and the globe"): DN386's entries 23/24
  (the globe, whole / a row a tick) and 29 (the SEE DUNE MAP view) ported
  and checked pixel for pixel against the real driver run in an x86
  emulator (303 cases; the driver's table has 46 slots, the game's far
  pointers at DS:0x38B5: docs/vga_overlays.md). SEE DUNE MAP: the frame,
  the view, green cells, the places you know (dimmed out of reach), you,
  the rallied-troops box (string 0xE2, 5 s), the compass scrolling (held
  arrows repeat), the map menu DS:0x20F2; the globe button → the globe
  (turns a column a pass, cursor on you, tilt / turn / back buttons
  DS:0x1DC6, a click zooms to the map there); SEE RESULTS (areas held from
  the save's map bits, now applied: 4 cells a byte, top bits first; spice,
  men, arrows, bars growing, frescoes sliding; written to DS:0xA2…0xAC);
  SEKENCE / WATER. TAKE AN ORNITHOPTER and the 🗺 button open our flat
  flying map.
  **Troops on the map and SEE SPICE DENSITY** (Dec 2026,
  `engine/mapTroops.ts`, `engine/density.ts`, `ui/SpiceStats.tsx`;
  docs/engine.md): the troops' ONMAP figures (loc_06715: at their slot
  round a place, DS:0x1672, or on their way; the game's animation tables,
  stepped every 4th run of the 15-tick map task, drawn by x2 + y2); the
  density window (ONMAP 0x8D at DS:0x11C1, the view one cell a pixel from
  **MAP2.HSQ** = a spice field per cell, DN386 entry 42 ported and checked
  against the driver: 118 cases; SPICE DENSITY 0x50 + density / 16 for a
  prospected place, 0x75 not prospected; TROOP OCCUPATION striped by your
  troops' work), its caption (place + troop counts, the legend's shade
  boxed), the dotted box of the map's view, drag / close / mode / click a
  place, the compass scrolling it, regions won back on opening (loc_05584,
  DS:0x115A); our 📊 Spice production table under the map (the backlog
  item). **FIND PROSPECTORS and troop contacts** (Dec 2026,
  `engine/troopTalk.ts`; docs/engine.md): the map on troop 3 (loc_05B1E),
  then, in Paul's reach, the contact CONTACT FREMEN TROOPS / GIVE ORDERS
  TO TROOP make (loc_086CC, NEXT TROOP loc_086FA): a marker blinking on
  its figure, its leader's line (DIALOGUE 122, the talk variables of
  loc_031F6 / loc_0331E, "for 12 days" rewritten like the game) in his box
  over the map with his face and, for a report, the troop's equipment;
  the troop menus DS:0x210A / 0x2122 / 0x214A (what can't be done dimmed),
  ASK FOR MORE INFORMATION, CUT CONTACT. **A place's box** (Dec 2026,
  `engine/placeBox.ts`; docs/engine.md "A place's box"): a click near a
  place (loc_05C76 / loc_05E6D) opens its box (loc_05FB0: size by level
  loc_06252, kind, name, water and drops, the battle's balance or the
  equipment) with GO THERE FLYING AN ORNI or RIDING A WORM / Cancel.
  **A troop's box** (Dec 2026,
  `engine/troopBox.ts`; docs/engine.md "A troop's box"): a right click on
  one of your troops in Paul's reach (loc_05CE4 → loc_078BC / loc_078E9;
  in the Play tab the pointer over it too): where it is or goes, the job,
  men and motivation, the skill, the spice / covered area / losses /
  inactive, the equipment. **Troop orders** (Dec 2026,
  `engine/troopOrders.ts`; docs/engine.md "Troop orders"): the
  occupation menus DS:0x215A…0x21A6 and the job set (loc_06A89, the
  leader's answer from DIALOGUE 124 by DS:0x23, a no puts the job back),
  GO & SEARCH FOR EQUIPMENT (the nearest place with the item, loc_07F90),
  ESPIONAGE, MODIFY EQUIPMENT (the two panels loc_07DD9, clicks move
  items, Done loc_07D81), MOVE TROOP / CHANGE DESTINATION (the density
  window under the leader's box, the troop marked with its dotted route,
  DN386 entry 19's slanting lines ported and checked against the driver:
  160 cases; the prospectors take three sietches) and sending it
  (loc_084A6: 7 steps at once, loc_08604). **The hourly update** (Dec
  2026, `engine/hourly.ts`, `engine/troopWork.ts`; docs/engine.md "The
  hourly update"): waiting, collapsing and flying pass
  the hours through loc_00FD9 / loc_01B23 — tiredness, a new day's
  bookkeeping (DS:0xFE/0xFF, the day's spice DS:0xA6…0xB2, who holds
  Dune, the smugglers' stock), wind-traps filling and green drifting back
  (map_func_qq, loc_065B6), hour 8's news, hour 15's Harkonnen growth, and
  the troops' hour (loc_06C6F): small troops merging, troops on the move
  (4 / 8 steps) arriving and settling (loc_08357), mining into DS:0xA0
  with worms, prospecting along the route, army training, espionage,
  attacks and places taken (a fortress a sietch two days later) or taken
  back, ecology spreading green (the disc loc_064B2, cells written to the
  save's bits), wind-traps built, bulbs; the log says what happened. The
  Game tab's live memory is left to the original. **The Emperor, raids,
  news and the end** (Dec 2026, `engine/emperor.ts`, `engine/raids.ts`,
  `engine/news.ts`, `engine/ending.ts`; docs/engine.md "Hour 3" …):
  hour 3's demands and reminders by mood (loc_020A4, table CS:0x2161),
  the shipment when you walk into the comm room with Duncan (loc_02566),
  the start alone in the desert at chapter 0x14 (loc_01071); the comm
  room's VIEW NEW MESSAGES / Messages already seen (loc_0283A, read
  loc_0290B, " Viewed" / " WHAT ? "); hour 4's raids (loc_01F64: target
  ui_comm @0x2017, two Harkonnen troops sent, news 0x0F0C); news told
  in person or from afar on the idle walking menu (loc_02B2A, entry 132;
  DS:0xFB isn't loaded from a save, @0xB3CD); the end (DS:0x46D9: text
  string reason + 0xBA over the room, RESTART GAME / EXIT GAME, song 13;
  the Emperor's Sardaukar, the Water of Life under charisma 100). **The rest
  of the Play tab** (Dec 2026, docs/engine.md "Journeys, battles and scenes
  on the screen"): ornithopters take off and land on screen (in HD from the
  profile's parked painting: `game/films.ts`, `PlayHd.flight`), the way is
  shown (videos MNT*/DFL2 in the hour's colours, small map, ⏩ pace 6× by
  default, SKIP TO DESTINATION: `ui/PlayShow.tsx`, `game/videos.ts`,
  `rideDraw.ts`), you can head out over open desert (`setCourse`; companions
  spot places), the Harkonnen zone warns and shoots you down, worms are
  ridden (CALL A WORM, a place's box; `wormDraw.ts`: VER.BIN is the worm's
  back), battles happen where you are (`engine/battle.ts`,
  `game/battleDraw.ts`: MASSIVE ATTACK, FIGHT FOR A WHOLE DAY), the scripted
  scenes play (`engine/scenes.ts`, `game/storyArt.ts`, `storyShots.ts`), the
  march on the Harkonnens' palace and the finale with THE END, the cast and
  the credits, the epidemic (`engine/epidemic.ts`), the vision after the
  Water of Life, screens held up and the map window (line actions 10 / 13),
  the mirror, the palace plan (`game/palacePlan.ts`), everybody's own face.
  The flat map (`ui/PlayMap.tsx`) only chooses where to. **The last gaps**
  (Dec 2026, docs/engine.md "The book", "Logs", "Screen effects"): the
  original's screen effects between pictures, in HD too, ported from the
  driver as pixel maps and checked against it step by step
  (`game/screenFx.ts`, `fxRules.ts`, `ui/ScreenFx.tsx`; ✨ switches them off);
  the book on the game screen (`engine/book.ts`, `game/bookDraw.ts`,
  `ui/BookLayer.tsx`: cover, topics, pages turning, films, credits); the four
  logs incl. the two the game saves by itself, plus "where you stopped", kept
  in the browser as real saves (`engine/logs.ts`, `game/playLogs.ts`); the
  narrator (`PZ/PZ<nnn>I.VOC`); news from afar over the vision; the collapse
  and the bad endings' films (DEAD.HNM, who tells it); a place's box opening.
  Still not rebuilt: the introduction, the Emperor's shipment shown in the
  comm room (loc_02566), the talking heads' exact timing.
  **The map's info layer** (Dec 2026,
  `engine/mapInfo.ts`, `ui/MapInfoLayer.tsx`; docs/engine.md): labels
  over SEE DUNE MAP (Play tab) and over the original's map screen (Game
  tab, live link: DS:0x46EB map flag, DS:0x197C view, DS:0x46EF the
  leader's box: labels hidden while it's up, back when it closes):
  per place spice / density / troops and jobs / Harkonnen men /
  equipment / wind-trap / quests (only those you hear of: the sietches
  Paul reaches and where you are, all of Dune after the Water of Life;
  B after it), Paul's
  reach as an outline (contactDistance's exact edge), troops on the move
  with routes and arrival (exact for the next hour, "about" further:
  the coin DS:0 is shared), the Emperor's next demand (day, range) or
  days left on a late one, the next raid's hour and target; troops +
  spice lenses (both on by default), strip with on / off / fold (one
  line: the quests up and where, Paul's reach, spots found; the Emperor
  only when he presses; ➜ coming = hover / click panel with his next
  demand, the next raid and the troops on their way); never
  changes memory. Labels and cards are drawn in the game's style
  (`game/mapCard.ts`: ONMAP icons, DNCHAR fonts, the place box's colours,
  a water bar under the density bar), the card where the game's box
  would go (loc_05F25) or docked to it when it's up (DS:0x46F8 /
  DS:0x1668). Harkonnen men and equipment show only after espionage or
  a fight there, in stages (loc_072B0's thresholds: present → rough men
  → men and equipment → stock), kept once learnt (`intelOf`). Quest
  meetings are weighted (`questKind`, EVENTS.JSON `quests.weights`: the
  spice cache 0.4) and never the same twice running at a sietch.
  **Permanent spots** (`SpotKind`, `spotsNow`, `questMeeting`; docs/engine.md):
  the botanists' camp (F, 2 a game), the Reverend Mothers' cave (M, 1), a
  spice blow (`*`, 4, one per region: SEND A HARVESTER spends one of the
  sietch's +0x14 and renews its field +0x12 by 2–3 levels of 16) and a
  cistern (C, 4, one per region) stay on the square where a quest met them,
  met again every 3 / 5 / 2 / 3 days (EVENTS.JSON `spots`), kept in the
  quest log (`spot|kind|sietch|region|lon|latF`); a framed colour square
  per kind over the sietch on the map screens (`drawSpotMarks`) and a line
  on its card. Once met, the quest's path is over (`pathBecameSpot`: its
  squares show as walked, the spot stands alone). The Game and Play tabs
  share one quest log (`browserQuestLog`; each used to save its own copy
  over the other's, which could wipe a spot found in the other tab).
  **Village squares** (`engine/villages.ts`, `game/hdVillage.ts`,
  docs/engine.md): each of the six villages has two squares V, always on
  the map once you're out: the market one step west (−1, 0) and the
  houses one step east (+1, 0), each with its own persistent view (the
  village's close view VIL1–6, mirrored for the houses, until painted).
  On each village's own seeded days (from the stillsuits) come market day
  on the market square (every 3 days: a krys knife at 70 % of the village
  smuggler's price to the nearest sietch +0x16, or 20–30 water for 150 kg
  to the nearest wind-trap) and a sick child at the houses (every 5 days
  for 2: 5–15 water, half with Chani, charisma +2 raw, Paul's power +2
  once he has his powers, and the mother names a sietch near by with no
  quest up, where one is then up until done: `told|<place>|<hour>`;
  turned away, charisma −2 raw = −1 shown); quiet days have a line of
  their own. Done by the hour in the quest log (`village|n|kind|start`),
  EVENTS.JSON `market` / `sickChild` (+ `power`); both tabs (Game tab:
  pauses on V like a spot). The people are drawn over the square's
  picture, not painted in: pictures `HD/VILLAGE/MARKET<n>.PNG` /
  `HOMES<n>.PNG`, people's spots `HD/VILLAGE/<TILE><n>.JSON` (keyed by
  person), people's pictures `HD/QUEST/<ID>.PNG` (merchant, buyer, water
  seller, mother, neighbour; else their look's HD/CHAR picture). Rooms
  tab → 🏜 Desert meetings → 🏘 Village squares (`ui/VillagePictures.tsx`:
  per village and square a template, prompt and picture, the people
  placed by dragging with save / cancel / undo, each person's own
  template and prompt). The Remaster pack has the 12 squares and 5 people
  painted (Dec 2026); people's pictures may be twice as wide as the figure
  (`fitWidePicture`), take 60 % of the hour's light (`peopleMap`), and the
  bubble stays above their heads (`linesOver`).
  **The old testing station** (Dec 2026, `engine/station.ts` +
  `stationWest.ts` / `stationUse.ts` / `stationLayout.ts` / `stationRules.ts` /
  `stationHelp.ts` / `stationSpots.ts` / `stationThings.ts`, docs/engine.md): Celimyn-Tuek (record 69, never found in the original) is
  an abandoned botanical station you walk through like the palace: place
  kind 0x1F, whose layout word DS:0x1402 (0x134C in the EXE, not saved)
  points at 44 room records of ours in 256 unused zero bytes of the EXE's
  data, DS:0x2306..0x2405 (room for 51). They're worked out from what was
  done there, which alone is saved, in the spare bytes DS:0xBC06..0xBC6D
  ("RS", version 7; `update` brings versions 1–6 up to date). ⚠ Room 2 must
  be the quarters, room 3 the corridor they open to and room 4 the cistern:
  the game seats troops in room 2 and their leader stops you before any room
  above 3 (DIALOGUE entry 124), and in a sietch's room 4 it runs water rings
  and a drip (`room_frame_task` @0xC0B6). Twelve caves serve all 44: a room
  and those next to it always have different ones, so the room you're in says
  whose HD picture a cave gets (`roomsAround`, `game/stationSet.ts`). Found from chapter 0x48 (from the air, or told of by people met
  in the desert). **Gates** (Dec 2026, `engine/stationGates.ts`): at first only the hall, corridor and quarters; a troop of 30 digs out the sand (hangar, cistern, near half of the west wing), the generator opens gallery and weather room, the **main line** the way below; fighters take the near tower from Harkonnens and silence the shaft's two guns; people with ecology training set the storm masts, work the garden's beds, draw the mist off the vault. Those five are tries with odds in the menu (`gateTry`: 25 % … sure by the troop's skill, + arms / bulbs / Gurney, Stilgar, Chani; a failure costs 10–20 % of its men, 8 motivation for every troop there and the day; EVENTS.JSON `station.gates`); SEND FOR … uses the game's own MOVE TROOP order. `shutWays` (why a door is shut: bubble, Game tab note at DS:0x0B = DS:0x0D, signs on the plan) and `trails` (what comes next: strip and board). Save editor → Celimyn-Tuek → Start the old station over. **Crews** (`engine/stationCrews.ts`, word DS:0xBC2D): after 13 of the jobs 2–6 men of the troop that did it stay for good (off its +0x1A; choice `stay` = LEAVE 6 MECHANICS when nobody could), count for the 30 men the work takes, make the pump / weather room / seedlings / press / signal room ready a day sooner, and are drawn over their rooms (`HD/CREW/<ID>`, `game/hdCrew.ts`, `WORKERS`), clickable; EVENTS.JSON `station.crews`. Doors open as you work them out (`DOORS`): generator
  (a harvester's or ornithopter's cell) → long gallery (hunter-seeker;
  right the vault: a sign from the logbook's riddle, one of three crates)
  and hangar → weather room (storm over a fortress / prospecting, every 4
  days) → garden (3 waterings from the cistern, then bulbs); down from the
  gallery the shaft (stairs from GameStage 0x4F, or Stilgar / Chani), the
  worm hall (the teeth taken or laid to rest, the blue water) and the machine
  room: a thinking machine (a victory every 5 days for charisma −6, sealed,
  or broken with an atomic, which ends the storms); left of the worm hall a
  smooth passage, the glass hall and the globe, right the hall of moulds and the workshop with a
  robot to mend (harvester + ornithopter + laser gun, charisma −10); the
  **robot** awake (`engine/robot.ts`) goes out on one job at a time: search
  (3–4 days: one permanent spot not met yet, into the quest log), fortress
  (4–5 days: breaks laser guns, ornithopters, harvesters; 20 % it loses its
  arm), water to the villages (2 days, charisma +2 shown, five times), and at
  home it does the 30 men's work (troops there −5 motivation); its story
  "Who won?": three memories (glass, globe, moulds; Thufir one), then let it
  go or send it in to break the machine; the cistern's pump fills
  the two closest wind-traps every 3 days. **The west wing** (`stationWest.ts`):
  a corridor from the gate hall to the quarters and 26 rooms behind it, a
  labyrinth with 30 tiny finds: three fuses (the west line: light, the steel
  door), eight tags on the board (the far tower's key), Wen laid to rest and
  the lamp mended (men join every 4 days), the signal room (listen to the
  Harkonnens / speak to your people), the mouse, the tanks, sand and a crawler
  to dig out, and the plan (both tabs draw where you've been:
  `ui/StationPlan.tsx`). **Rooms in use again** (`stationUse.ts`): 30 men there
  and 200 kg each put the mess hall (once its nine dead are at rest and the
  stove is lit), the infirmary, a drill floor, a seed school and a chart room
  back into use; every troop at the station then gains motivation / men / army /
  ecology / spice skill once a day (`roomsWork`, both tabs), the rooms have a
  second look (`<ROOM>INUSE`) with the profile's Fremen drawn over it while a
  troop is there, and Paul can sit down with them. **The status board**
  (`engine/stationBoard.ts`, `game/boardRender.ts`, `ui/StationBoard.tsx`, both
  tabs): a strip at the bottom right with the power lines, this room's
  instruments and how many are ready elsewhere; a click opens the whole board
  (lamps + a reason per line, only rooms you've been in, writes nothing). The garden has three looks
  (GARDEN, SPROUTING, BLOOM). **Work for a troop there** (30 men
  and what they brought): couple the main line (light below), clear the third
  pipe → flood the deep sand every 3 days (spice density +30–50, a worm
  25 %), set up the press → a harvester / ornithopter / laser gun / weirding
  module out of spice every 2 days. EVENTS.JSON `station` +
  `charisma` deeds; pictures `HD/STATION/<SLOT>.PNG` (`game/hdStation.ts`:
  put over the sietch's caves and views only while the station is what you
  see; a room not painted borrows one of the profile's, aged, or another station
  room's, mirrored and toned: `game/hdStationWest.ts`; later looks
  `<ROOM>ON` with the power / main line, GATEOPEN / GALLERYOPEN /
  MACHINEBROKEN by the machine's state, ROBOTAWAKE / ROBOTGONE, made from the room's
  picture until painted: `pictureFor`, `lightPixels`; STEP1–STEP4 from
  outside), clickable in both tabs
  (`stationSpots`, areas of the Remaster pack's pictures), Rooms tab → 🏚 Old station
  (`ui/StationPictures.tsx`: switch, template, prompt, add; the plan with a
  picture per room like the Location map: `ui/StationMap.tsx`); the
  Game tab puts it into the running original (`game/stationLive.ts`,
  nothing written when DS:0x1402 isn't 0x134C or ours; checked with a
  stand-in EXE, not the real game yet). The Remaster pack has every room and
  later look painted (99 looks; no readable writing in them: the user wants it
  old and strange). **On the map screens** it has a
  figure of its own instead of a sietch's cliff (`game/stationFigure.ts`,
  27×17 in ONMAP's colours, dimmed out of reach): a marker in the Play tab,
  swapped into the original's frame in the Game tab (`putStationFigure`,
  `FramePatch`). `profiles.ts` `isHdFile` knows
  every HD folder now (`HD_FOLDER_FILES`): village squares, quest people,
  new places' pictures and the camp's looks used to be lost when a pack
  was loaded or shared.
- [x] **All quests in the game's own interface** (user request, Dec 2026):
  the desert meetings, permanent spots, village squares, the Mothers' council
  and the old station speak in the game's speech bubble, page by page, and
  their choices are the lines of its menu, with what a choice takes or why it
  can't be made while the pointer is on it (`game/bubble.ts`,
  `ui/QuestScreen.tsx`; Play tab in the menu itself, Game tab drawn over the
  paused game in the colours its panel has).
- [x] **Things to click in every picture** (Dec 2026, docs/engine.md): all 44
  station rooms (`engine/stationSpots.ts` + `stationThings.ts`: `way`, `act` =
  done at once because it costs nothing, `menu` = opens the menu on it,
  `look`), the desert meetings', the camp's and the village squares' pictures
  (`engine/meetingSpots.ts`; people on a square by their figure), both tabs.
  Areas = the Remaster pack's pictures (320×152): repaint a room with another
  layout and they move. A spy among the deserters can be told by looking.
  `test/spots.test.ts` walks every room at 18 stages: each choice has its
  thing, each way its place, nothing hidden, everything says something.
- [x] **Problem reports** (Dec 2026, docs/problem_reports.md): Game tab → 🐞
  Report a problem (F8) keeps the moment and saves a `.zip` on the player's
  computer (nothing is sent): the screen with our overlays (`ui/stageShot.ts`),
  the game's last 20 s of frames with what we showed (`game/frameTrail.ts`), its
  memory as a real save (`game/liveSave.ts`: map from DS:0xDCFE, book from the
  code segment DS − 0xF4B), saves, settings, the log (`game/gameLog.ts`; note
  things worth knowing there). **When the user sends a `redune-report-*.zip`:**
  `cd web && npm run report -- <zip>` prints it, writes its files and a sheet of
  frames, and replays the frames through the HD matcher as it is now. Checked
  with the stand-in EXE, not the real game yet.
- [x] **The player package** (Dec 2026, docs/player_package.md): `npm run
  package` → `web/release/ReDune-Remaster-<date>-windows.zip`, one program
  (`web/launcher/main.go`, everything embedded) for a tester: the Game tab
  alone (`GameStudio player`, `src/player/`), the pack as WebP (414 → 68 MB),
  their own Dune chosen once or found next to it. Never Dune's own files in it
  (`shrinkPack` refuses them). The live part's files come from the Game tab now
  (`source` prop of GameLive: it used to look once, before a new player had
  chosen any). A folder is only viewed, and only Dune's own files are read from it
  (`game/folder.ts` `findGame`; the user's had thousands of others). Checked with the stand-in EXE on Linux and under Wine; not on a
  real Windows or Mac yet.
- The old station stays **without raids** until it's well tested (user, Dec
  2026): don't add features to it unasked.
- [ ] **The robot's third ending, "Hand it over"** (user, Dec 2026: wait, it
  might break lots of game mechanics): the machine gets its pattern back and
  the ninety-nine moulds close. Needs a design with the user before it's
  built (`engine/robot.ts`; the ending has two bits, value 3 is free).
- [ ] Stage 2: own emulator core with replacement gfx/music/sound drivers + a
  harness that diffs against the original. Stage 3: HD presentation. Stage 4:
  gradual logic port.
- [ ] **Hard requirement: HD image overrides.** Any original image (room, scene,
  sprite, character, UI chrome, font, video frame) must be swappable for a newer
  HD image, e.g. a repainted palace hall. Design in `docs/hd_asset_overrides.md`:
  stable IDs from the engine's own structure (`room/<SAL>/<section>` etc.),
  overrides declare which layers they replace, menu text stays engine-drawn
  (translations), logic stays in original coordinates via a `frame` rect,
  conditional variants, fallback to upscaled originals, user-supplied packs only.
  **Rooms work now, at the js-dos stage** (`web/src/game/hdOverlay.ts`,
  `hdRooms.ts`, renderer `FrameOverlay`): frames are matched against our exact
  empty-room render at 6-bit levels (~1,400 samples; enter ≥ 0.7, stay ≥ 0.5),
  a per-pixel mask keeps the game's own pixels where they differ
  (Leto, cursor, panel ornament; 3×3 closing fills gaps without growing outlines), and the shader mixes the picture into
  the 320×152 room area. **Room changes are followed from their first step**:
  palette fades (DN386 @0x09D1, per-index majority vote) and the game's
  room-change **dissolve** (effect 0x10/0x34 → DN386 @0x2CB1: 16 passes to
  colour 0, palette @0xA00, 16 passes in, 4×4 order table @0x2EC8; effect table
  @0x2468, see `docs/vga_overlays.md`) or wipes (`transitionMatch`: samples are
  room or fill/unchanged, grouped by dissolve phase or 40×19 block; needs
  movement when leaning on the previous frame). Pictures are pre-uploaded to
  the GPU per profile. Look-alikes (two sietch caves at 0.64, the comm room's
  looks at 0.95–0.98) are checked whenever the last room isn't a perfect match
  (`rivalsOf`), so walking between any two of the 28 indoor rooms switches
  picture (tested over all 756 pairs). HD ⇄ Original switch: Game-tab header button, on-screen
  button, `` ` `` key. Pictures are profile files `HD/ROOM/<SAL>/0X<NN>.PNG`
  (kept off the DOS drive), added via the Rooms tab's 🖼 HD picture (template +
  preview). Verified end-to-end in headless Chromium with a DOS program showing
  the real in-game capture (match, fade, HD off).
  **Views from outside are HD too** (`web/src/game/hdSky.ts`): one picture per
  view, `HD/VIEW/DS1@09.PNG` (balcony `HD/ROOM/PALACE/0X4B@09.PNG`, garden
  `HD/ROOM/SIET/0XDE@09.PNG`, both with character spots), painted
  for the sky palette in its name (SKYDN: 9 = daytime on all 8 days; mornings,
  sunsets, nights differ per day: 25 looks), recoloured every time the game's
  colours change: per-index colours now (majority vote), then per original
  pixel a **local affine colour map** (9×9 window, ridge least squares
  `now ≈ A·painted + b`, pulled towards a plain brightness change;
  summed-area tables, ~8 ms), applied to each HD pixel by colour, so a
  repaint a few pixels off doesn't fringe (the earlier per-channel ratio did:
  red/blue edges at night). GPU in the output shader (`TINT_GLSL`, 3 RGBA32F
  maps), CPU twin `tintPicture` for the Rooms preview + tests: ~1.5/255 off
  the game's own sunset/night/morning, the same 2 px off). Extra pictures for other lights = keyframes (closest
  used). Views are recognised in all 928 view×light frames (27 views, the
  balcony, the garden); a light shown
  exactly relights every sky plate (`lightOf`/`relightPlate`), and a view
  dissolved in under a new light (going out after hours indoors:
  `loc_02DFB` dissolves only when the palette kind changes) is relit from the
  pixels drawn so far (`revealedLight` / `findRoomLit`), so dissolves are
  followed from the first pass (was: the original until ~70 % was drawn),
  characters and vehicles included (found on the pixels drawn so far,
  `drawnTest`).
  **Paul's visions** (`loc_02B2A` → DN386 effects 0x28 / 0x26: 2×2 / 4×4
  mosaics of the room, offsets cycling per pass; 0x06 / 0x2E reach 8×8;
  docs/vga_overlays.md): `mosaicMatch` finds the pass per 8-row band
  against the last plain frame (frames catch the driver part-way), the
  shader reads picture, figures and mask at each block's pixel, so the HD
  picture blurs block for block (stand-in DOS program: every frame of both
  effects followed). **Every transition in HD** (Dec 2026,
  `game/hdFrames.ts`, `game/hdTransitions.ts`; docs/vga_overlays.md): the
  Game tab's frame logic is one class now, `HdFrames.push` → overlay + the
  `OldLayer` (the renderer's copy of what it showed before, kept where the
  game hasn't drawn over it); followed: dissolves, map blocks, fizzles, the
  vision's way in and out (0x06, VIS.HSQ), the flip of Paul's mirror (0x04,
  every save / load: `squash`), half-copied frames, the station's picture set
  coming in mid-dissolve; a pool's rings are smooth (`ring`). Rooms tab: pictures per light, template and
  recoloured preview at the hour picked, "HD n of m views" on place cards.
  Verified in headless Chromium with a DOS program switching lights (GPU
  result within ~2/255 of the CPU recolour). **Characters in HD rooms**
  (`web/src/game/hdChars.ts`, `ui/CharSpots.tsx`): each character slot is a
  spot that can be moved / resized / cut by a line of the picture
  (`HD/ROOM/<SAL>/0X<NN>.JSON`, Rooms tab 👥: drag the figures over the
  picture; a draft per room with undo until 💾 Save, ✕ Cancel, ↺ reset;
  `packs/remaster` has the comm room's three looks placed); the Game tab finds the figures in each frame (every look at every
  slot, stamped with only what the furniture in front leaves visible; the
  same look at several slots, e.g. two troop leaders in brown, is found at
  each, `CHAR_OVERLAP`; views from outside take the slots of the room 1
  drawn on them, `viewSlotSource`: a village's smuggler at VILG.SAL
  section 0, a fortress's men at HARK.SAL 0–3, type 0x30 at 4) and the
  shader draws them at their spots under the cursor. Verified in headless
  Chromium (4 figures found, one moved). **HD pictures of the figures**:
  `HD/CHAR/0X<look>.PNG` (19 looks: characters 0–13 by id, the Fremen
  chief / troop leaders by their troop, 0x0E + troop id % 3 = blue / brown /
  green 0x10, whose robe takes SIET1.HSQ's greens (loc_09123; the room's
  seating loc_03127 is ported, `roomSeating`, 2nd leaders = ids 0x10…),
  0x11 Gurney lying, 0x12 the captain in chains), Rooms tab 👥 → 🖼 HD pictures of the
  characters (template 6 × 7.2, plain background keyed out, other shapes
  fitted head to feet by outline); the Game tab draws them from one atlas,
  mirrored/shrunk like the sprite, hidden by the furniture in front (per-slot
  cover bits) and below the cut. **The Play tab shows them too**
  (`web/src/game/playHd.ts`, 🖼 HD on / off, `` ` `` key): no matching, the
  rebuilt renderer knows the room (`hdTargetOf`), draws it empty and each
  character apart (`Scene.roomDrawn` / `cmdOwner` / `figures`), so the
  picture is used whole, views are recoloured on the CPU, characters go to
  their spots or HD pictures, and clicks follow them. **New places have
  their own pictures** (`HD/PLACE/<folder>/ROOM<n>.PNG`, outside
  `ROOM1@09.PNG`, Play tab only; map → 📍 New places → 🖼 pictures:
  template, prompt, add; else the borrowed location's), outside views
  recoloured by height (`bandTransfer`). **Villages: all six close views**
  VIL1–6 (by region, Arrakeen … Sihaya) + DV1–4 from afar (27 sky-lit
  backdrops; was VIL6 only). **Characters after their close-ups**: the
  talking heads' animation block is decoded (`codecs/portrait.ts`, all 18
  files; docs/file_formats.md), the Rooms tab exports each character's
  close-up at rest (⤓ close-up) and a prompt per character keeping the
  game's quirks (📋 prompt, `game/hdPrompts.ts`, docs/hd_prompts.md); the
  close-ups themselves stay the game's own. **Desert meetings' pictures**
  (`HD/EVENT/<KIND>.PNG`, `game/hdEvents.ts`, Rooms tab → 🏜 Desert
  meetings: preview per hour, template, prompt in the remaster's style;
  the template draws the profile's own HD Fremen 0x0E + 0x0F / captain 0x0C and
  the prompt asks to keep their look): painted in daylight, recoloured by
  height, shown in place of the desert view (Play tab) or over the paused
  game (Game tab); the trails' clue pictures in the same section (👣 Quest
  trails). **The views on foot** (DN20–38 dunes, VG01–10 green; Rooms tab
  → 🌄 Desert views, `ui/DesertViews.tsx`) take HD pictures like the
  outside views (`HD/VIEW/DN24@09.PNG`); the VG views bring 31 colours of
  their own (0x11–0xEF), now also used to recognise them in the Game tab.
  **Vehicles** (`HD/VEHICLE/ORNY.PNG`, `HARVESTER.PNG`,
  `game/hdVehicles.ts`, `engine/vehicles.ts`, Rooms tab → 🚁 Vehicles:
  template, prompt, previews over the place views at any hour): the
  ornithopters parked outside a place (loc_03A24, get_orni_position
  @0x3A95, draw_orni @0x3AA9) and the harvester in its views (loc_04E12 /
  loc_04D06, MOIS.HSQ; its dust plume stays the game's); one colour map
  from daylight per light; drawn by the Play tab, found in the frame and
  swapped in over HD views by the Game tab (character layer, slot 31,
  shader tint; a view's light is found even with machines over it, and
  gives the view's colours). **Taking off and landing** (`game/ornyFlight.ts`:
  loc_047FB, ORNYTK.HSQ, 34 poses): made from the parked painting at load
  (cut into hull, wing, legs; wing refitted per pose, legs bent), found and
  drawn in pieces in the Game tab, played by the Play tab
  (`game/films.ts`).
  `parsePortrait` now reads the last piece group (it was dropped).
  Everything else (sprites, UI, fonts, video) still needs the own-core hooks.

### Medium Priority
- [x] **Spice production stats on the map view** (user request): Play tab
  → SEE DUNE MAP → 📊 Spice production (`ui/SpiceStats.tsx`,
  `engine/density.ts` `spiceRows`): per place found its spice field
  (+0x10 DS-relative = save +0x11), density (+0x12 = save +0x13), spice
  kept (+0x11), harvesters (+0x14), your troops there by work and the
  people mining, totals per region; a click centres the map. The game's own
  SEE SPICE DENSITY window is rebuilt too (see the Play-tab entry).
- [ ] In-browser **MT-32** synthesis for true HERAD M32 playback (OPL2/AdLib is now a faithful software synth — see below; MT-32 still MIDI-export only)

- [x] **HERAD playback rebuilt on the real driver** (Dec 2026). The earlier
  playback was ~5× too fast and an octave high. Root causes, all fixed:
  tracks were sliced 2 bytes early (offsets are relative to file+2); 0xE0 bend
  bytes were swallowed as huge delays; tempo was a guessed 240 ticks/s instead of
  the header **speed @0x32** on the game's **200.299 Hz** PIT timer
  (`ticks/s = 200.299·256/speed`, ARRAKIS = 120.1 BPM); pitch used `note/12`
  instead of the driver's **`note − 24`**; and a "carrier at written pitch"
  workaround hid that the chip applies MULT literally.
  - `web/src/audio/heradDriver.ts`: port of DNADL (credits Cryogenic,
    Apache-2.0): one monophonic channel per track, patch transpose, velocity and
    aftertouch level scaling, fine/coarse pitch bend, slides, header bar loops.
  - `web/src/audio/opl2.ts`: YM3812 model with real FM depth and feedback,
    Yamaha EG timing, KSL, tremolo/vibrato, NTS; streamed playback
    (`HeradStream`, starts in ~0.2 s).
  - `web/src/codecs/herad.ts` + `tools/herad_decoder.py`: driver-faithful
    parser, full 40-byte patch fields, MIDI at the real tempo with bends and
    pressure (TS↔Python byte-identical for all 30 files).
  - Details: `docs/adlib_driver.md`, `docs/file_formats.md` (HERAD).
  - Still approximate: not register-cycle-exact; no MT-32 synth.

- [x] LOP **recompiler + TS port** → `encode_packbits`/`encode_lop`
  (`tools/lop_decoder.py`) and new `web/src/codecs/lop.ts` (parse/decode +
  `encodePackbits`/`encodeLop`): byte-identical reassembly for all 6 LOP files
  (both Python & TS), PackBits compress round-trips (`decode(encode(px))==px`),
  TS pixels match Python. LOP was previously Python-decode-only.

- [x] HERAD **re-encoder / recompiler** → `encodeHerad` + `writeInstrument`
  (`web/src/codecs/herad.ts`) and `encode_herad` (`tools/herad_decoder.py`):
  rebuilds the file from header + verbatim track slices + instrument block,
  **byte-identical** for all 30 files (OPL2/AGD/M32, both Python & TS). The
  header words @0x2C–0x33 are loopStart/loopEnd/loopCount/speed (kept
  verbatim); only inst_offset @0 + the track table @2.. are repatched. Music tab gains an FM-patch editor
  (feedback/con/mult/level/wave/ADSR per operator, test-note preview) + "⤓
  Export .HSQ" that writes edited patches back and re-compresses — closes the
  music mod loop.

- [x] True MAP globe projection (superseded Dec 2026 by the game's own globe in the Map tab) → `MapViewer` globe mode wraps the **real
  MAP.HSQ terrain** onto the sphere (GLOBDATA longitude ramps + TABLAT
  foreshortening + limb shading) with a Dune desert palette (`map.ts planetColor`),
  replacing the row-major heatmap. Verified: real terrain varies across the disc
  over the full pole-to-pole row span. Falls back to GLOBDATA bytes if MAP absent.

- [x] CONDIT VM **evaluator** (runtime, not just decompiler) → `web/src/codecs/conditVM.ts`
  (`evalCondit`/`evalBytecode`, faithful sub_C266 stack machine) + new **Play tab**:
  load DIALOGUE+CONDIT(+PHRASE), edit game state (GameStage + flags), and each
  dialogue option shows AVAILABLE/blocked live as the real condition VM evaluates
  it against the state. Verified: all 713 entries evaluate; intro-only lines
  (`GameStage == 0x00`) gate off and late-game lines (`>u 0x2F`) unlock.
- [x] Play tab → **scene player**: shared `ui/RoomCanvas.tsx` (extracted from Rooms)
  renders a SAL room backdrop (+ decoration sheet + GLOBDATA gradients); a save's
  NPC roster (`allNpcs`) is clickable → opens each NPC's `forDialogue` entry
  (verified 15/16 sample NPCs map to non-empty entries; the 16th is the 0xFF "none").

- [x] Sprite **animation metadata** (heuristic) → `detectAnimations`
  (`web/src/codecs/sprite.ts`): groups consecutive same-size frames into
  candidate sequences (CHAN → a 17-frame run; PERS → none, distinct portraits)
  + a live looping preview in the Sprites tab (group picker, fps, palette-cycle
  aware). Exact engine frame sequences/timing live in the graphics overlays
  (DN386/DNVGA), **not** DNCDPRG.EXE (which has no sprite/render code); this
  recovers plausible candidates from the sheet structure.

- [x] Palette colour-cycling → `web/src/codecs/palette.ts` (`detectCycleRanges`
  finds smooth contiguous ramps; `rotatePalette` rotates them) + animated
  shimmer preview in the Sprites tab (toggle, per-ramp checkboxes, speed).
  **GROUND TRUTH** (`ENGINE_CYCLE_RANGE`): the engine cycles exactly one band —
  VGA DAC indices **0x80–0xBF (64 colours)**, one slot/frame — verified from the
  DNVGA/DN386 overlay disasm (rotate routine @DNVGA 0x0ADC / DN386 0x0AC4,
  range immediates `mov bx,0x80; mov cx,0x40`). The Sprites tab marks that band
  ✓ verified; other detected ramps stay heuristic. (It is **not** in
  DNCDPRG.EXE — that EXE has no VGA/palette code at all; see below.)
- [x] FREQ.HSQ identified — not a data table but a ~1.27 s **silent** 8-bit /
  22 222 Hz VOC calibration buffer ("Sample test to calc freq" + 28 224 × 0x80).
  No decoder needed; documented so it's not mistaken for game audio.
- [x] `gamedata/AAAAAAAAAAA` — **confirmed non-decodable** after a rigorous
  multi-hypothesis pass (image @ widths 256/320/640, paletted, 8/16-bit audio,
  embedded-magic + HSQ/zlib decompression at multiple offsets). 5.84 MB,
  placeholder name, NOT in the 262-file catalog. **Decisive evidence**: lag-1
  byte autocorrelation ≈ 0 *everywhere* (−0.03 incl. the header region) so it is
  NOT image/audio/uncompressed (those have strong neighbour correlation); no
  audio pitch (autocorr peak 0.08); uniform ~7.0-bit block entropy throughout
  (only the trailing zero-pad differs); no magic, HSQ headers only at random
  chance, zlib/HSQ decompress fail. High-entropy, byte-decorrelated data (an
  encoded/compressed-with-unknown-scheme or capture/scratch artifact) — not a
  known game format. Safe to ignore for the editor (kept for provenance).

- [x] HERAD event parser now follows the driver's own dispatch
  (`(status>>4)&7`; see `docs/file_formats.md`). An older note here said adplug's
  HERAD model "recovers ~1.5k notes" on Dune's files. That was caused by our own
  2-byte track mis-slicing, not by adplug. OPL2/AGD note on/off balance on every
  file is locked by a regression test.

- [x] CONDIT recompiler roundtrip 63.7% → **100% (713/713)**: op-byte is the
  word-pointer jump-table offset, so `op_index = (byte & 0x1F) >> 1` (was read as
  `byte & 0x1F`, mislabeling operators and leaving AND/OR as `?16`/`?18`); word
  vars emit type byte `0x02` (was `0x00`). Fixed in `web/src/codecs/condit.ts`,
  `tools/condit_decompiler.py`, `tools/condit_recompiler.py`; docs/condit_vm.md
  corrected. All 713 entries now decompile to readable, correct operators.

- [x] Sprite re-encoder → `web/src/codecs/sprite.ts encodeSpriteFile` (raw mode, decode-equivalent round-trip) + PNG import in Sprites tab
- [x] Sprite **byte-identical** round-trip → `spriteBody` + `EncSprite.raw` verbatim passthrough (133/133 files exact); Sprites-tab export keeps unedited sprites verbatim and re-encodes only replaced ones (the RLE stream is non-unique, so unedited bytes are passed through rather than re-compressed)
- [x] Complete game state editor → NPCs + smugglers added to the web Save editor (offsets verified vs Python)
- [x] MAP globe view → `web/src/codecs/globdata.ts parseGlobe` (64 latitude scanlines, verified vs Python) + experimental sphere render in the Map tab

- [x] In-browser HERAD playback → Music tab plays decoded note events via a WebAudio synth
- [x] HERAD OPL2 instrument-patch format decoded (`parseInstruments`, 40-byte records; verified) + 2-op WebAudio FM synth driven by the real patches (`web/src/audio/heradFm.ts`)
- [x] TABLAT.BIN globe latitude table decoded (`web/src/codecs/tablat.ts`, verified vs Python); its `scale` column = 199·cos(lat) confirms the sphere geometry and drives the globe foreshortening

- [x] Sound-driver disassembly → `tools/driver_decoder.py` + `docs/adlib_driver.md`:
  the `DN*.HSQ` drivers are HSQ-compressed 8086 with a common 7-entry jump-table
  ABI. Extracted the **exact OPL2 register map** from DNADL (ground truth, not
  adplug): write routine @0xA35 (port 0x388/0x389 + delay loops, reg=AL/val=AH),
  operator-slot tables @0x71/0x7A, instrument groups 0x20/0x40/0x60/0x80/0xE0+slot
  & 0xC0+ch (@0x958), and the 12-note F-number table @0x47 → 0xA0/0xB0. The fnum
  table is equal-tempered (≤~8 cents). Pitch = `note − 24` into that table
  (see the HERAD playback entry above).

### Key RE finding — the rendering stack (3 layers) → `docs/vga_overlays.md`
1. `DNCDPRG.EXE` — the **main game binary** = loader + CONDIT VM + HSQ + all game
   logic **AND** the gfx orchestration (scene/SAL/globe/sprite callers, a gfx
   vtable incl. `pal2→pal1`, `set_a000_as_frame_buffer`, `draw_sprite` @0xC22F).
   ⚠️ Use the **complete** disasm `OpenRakis/asm/cd/DNCDPRG_RECENT.ASM` (base
   `0x10000`; label `sub_1XXXX` = EXE offset `0xXXXX`). The older `DNCDPRG.ASM`
   was **truncated at 64 KB**, which is why SAL/globe/sprite code looked
   "missing" and seemed to need a separate binary. **"CS1" = this same EXE**
   (`calc_SAL_index@0x5E4F`, globe `sub_1BA75@0xBA75`). Independent name source:
   `madmoose/dune-disassembly` `DNCDPRG.map`.
2. `DN386.HSQ` / `DNVGA.HSQ` (15 KB HSQ overlays, near-identical twins): the
   **low-level VGA driver primitives** — a 20-entry blit/fill/clear/scale ABI
   (disassembled via objdump 16-bit). Ground-truthed: **palette cycling** (band
   0x80–0xBF @0x0AC4), the **globe sphere-fill** (@0x1B8C: palette bank
   0x10–0x1F, disc centred col 160/rows 79–80, 200-byte pitch), the **sprite
   blit** (@0x0E2D/0x1315 — validated line-by-line against our sprite codec).
   They hold the loops; DNCDPRG.EXE (layer 1) is the caller.
3. The globe **orientation/rotation** is now resolved (layer 1): longitude
   `ds:0x197C` / latitude `ds:0x197E`, scaled ×398 / clamped ±98 by
   `globe_setup_projection` (`sub_1BA75`); see `lib/constants.py` `GLOBE_*`.

### Low Priority
- [ ] Cycle-exact YM3812 (OPL2) emulator for bit-perfect HERAD timbre (the OPL2 software synth is now a faithful, sample-accurate model — see Medium Priority — but not register-cycle-exact)
- [x] **"CS1" mystery resolved**: it is `DNCDPRG.EXE` itself (complete disasm `DNCDPRG_RECENT.ASM`, base 0x10000) — not a separate undiscovered binary. Globe + SAL + sprite + CONDIT are all one EXE; recorded the globe functions/vars in `lib/constants.py` (`CS1_FUNCTIONS` + `GLOBE_*`). `calc_SAL_index@0x5E4F` verified byte-for-byte (reads in-memory `[si+8]`; reconciles with save +0x09).
- [x] **Globe palette + geometry + orientation ground-truthed**: fill primitive (@0x1B8C) uses palette **bank 0x10–0x1F** (`planetPaletteIndex`, verified @0x1D1E); caller `sub_1BA75` gives longitude `0x197C`/latitude `0x197E`, ×398 scale, ±98 tilt, fly-to-target stepping (±32/±24), sphere tables @0x23DFA. Applied in `web/src/codecs/map.ts`. Its colours (Dec 2026): ONMAP.HSQ sets 0x14–0x1F, nothing sets 0x10–0x13 (VGA default greys), SEE RESULTS' 0x20 / 0x30 bands are FRESK.HSQ's; the whole globe and map view are now ported from the driver (`web/src/game/globeRender.ts`).
- [x] **Sprite blit ABI validated** (@0x0E2D/0x1315) — our sprite codec matches the engine blitter line-by-line.
- [x] **Sprite animation model ground-truthed** (DNCDPRG_RECENT.ASM): there is **no cel-sequence table** — the engine computes `celIndex = base + f(counter & mask)` and advances it on a tick budget (`anim_wait_ticks`/`sub_1E353` polling `time_passed`@0x2C32A, ~18.2 Hz / ~9 ticks ≈ **2 fps**); the COMM talking-head **ping-pongs** over ~8 cels (`sub_127B6`), no audio lip-sync. ⚠ runs of same-size cels are often **spatial** (halves `sub_1C2FD` / tiles `sub_1617A`), not animation. Applied to `detectAnimations` doc + Sprites-tab preview (≈2 fps + ping-pong toggle); constants in `lib/constants.py` (`ANIM_*`, COMM funcs). Genuine timelines: intro script @0x10337, Irulan HNM-subtitle table @0x22A58 (not cel sequences).

## External References

- **Cryogenic (Spice86)**: https://github.com/OpenRakis/Cryogenic — C# reimplementation
- **OpenRakis**: https://github.com/OpenRakis/OpenRakis — DuneEdit2 + tools
- **DNCDPRG.ASM**: IDA disassembly of the DOS executable (in OpenRakis repo)
- **DuneEdit2**: Save editor with offset definitions for multiple game versions
