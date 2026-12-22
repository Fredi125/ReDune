# Dune 1992 Game Resource Formats

Complete format documentation for Dune (1992, Cryo Interactive, CD version 3.7).
Decoded from DNCDPRG.EXE disassembly and the [Cryogenic](https://github.com/OpenRakis/Cryogenic) reimplementation.

---

## HSQ Compression

LZ77-variant used for most game resources (`.HSQ` extension). 186 resource files use this format.

### Header (6 bytes)
```
Offset  Size  Field
0x00    2     Decompressed size (uint16 LE)
0x02    1     Checksum byte
0x03    2     Compressed size (uint16 LE, == file size)
0x05    1     Checksum byte
```

**Header checksum**: Sum of all 6 header bytes ≡ 0xAB (mod 256). Byte 2 is always 0x00 in game files.

### Bitstream Decoder

Uses a 16-bit queue with sentinel mechanism. Each uint16 provides 16 raw data bits.
The decompressor adds the sentinel implicitly via `queue = 0x8000 | (word >> 1)`.

- **Bit 1**: Literal byte follows
- **Bit 0, Bit 1**: Long back-reference
  - uint16 word: bits[2:0] = count, bits[15:3] = 13-bit offset
  - If count == 0: read extra byte for count (0 = EOF, else copy count+2 bytes)
  - Otherwise: copy count+2 bytes from offset
  - Offset encoding: `(word >> 3) - 8192` (signed negative)
- **Bit 0, Bit 0**: Short back-reference
  - 2 more bits for count (0-3), 1 byte for offset
  - Copy count+2 bytes from `(byte - 256)` offset

### Compression

Compressor uses hash-chain LZ77 matching (32K hash table, chain depth 64).
All 186 game HSQ files roundtrip correctly through decompress→compress→decompress.

Reference: `lib/compression.py` — `hsq_compress()`, `hsq_decompress()`

---

## DIALOGUE.HSQ (Dialogue Script Table)

Dialogue script table controlling NPC conversations. **Not a bytecode VM** — it uses
fixed 4-byte records that reference CONDIT conditions and PHRASE text strings.

4,496 bytes decompressed. 136 entries, 988 records total, 480 unique phrase IDs.

### Structure
```
Offset table:  136 × uint16 LE → dialogue entry offsets (N = first_offset / 2)
Data region:   Lists of 4-byte records, each terminated by 0xFFFF
```

### Record Format (4 bytes)
```
Byte 0: Flags + Action Code
  Bit 7 (0x80): "Already spoken" flag (set at runtime, persisted in save)
  Bit 6 (0x40): "Repeatable" — can be shown again after being spoken
  Bits 5-4:     Additional flags (0x20, 0x10 observed)
  Bits 3-0:     NPC action code (0-15, index into CS:0xA107 jump table)

Byte 1: NPC/Character ID
  Low byte of the CONDIT condition index

Byte 2: Condition type + Menu flag + Phrase ID (high)
  Bits 7-6: Condition type (0-3):
    0 = unconditional (always show)
    1 = check CONDIT[256 + byte1]
    2 = check CONDIT[512 + byte1]
    3 = (not observed)
  Bits 3-2: Menu option flag (nonzero → clickable dialogue choice)
  Bits 1-0: High 2 bits of 10-bit phrase ID

Byte 3: Phrase ID (low byte)
  Full phrase ID = ((byte2 & 0x03) << 8) | byte3
  Looked up in PHRASE*.HSQ with 0x800 OR-mask
```

### CONDIT Integration

Full CONDIT index = `(condition_type × 256) + byte1`:
- Type 0 → indices 0-255 (unconditional, 462 records)
- Type 1 → indices 256-511 (conditional, 324 records)
- Type 2 → indices 512-712 (conditional, 202 records)

This maps exactly to CONDIT.HSQ's 713 entry offset table.

### Processing Logic (sub_19F9E)

1. Read 4-byte records until `0xFFFF` terminator
2. Check "already spoken" (bit 7): if set and not repeatable (bit 6), skip
3. Evaluate CONDIT condition: if FALSE, skip
4. Call action function from bits 3-0 (if nonzero)
5. If menu flag (bits 3-2 of byte 2) set, add to dialogue menu
6. Set "spoken" bit (byte 0 |= 0x80)
7. Display phrase text

### Save File Mapping

Dialogue state persisted at save offset **0x3338**. Only byte 0 of records changes
at runtime (bit 7 gets set when lines are spoken).

Reference: `tools/dialogue_decompiler.py`, `tools/dialogue_browser.py`

---

## CONDIT.HSQ (Event Condition System)

Stack-based expression evaluator controlling game event triggers.

### Key Facts
- 10,907 bytes decompressed
- 713 entry offset table → 41 unique bytecode chains
- Multiple entries share chains via offset overlap
- Evaluator: `sub_C266` (main loop), `sub_C1DB` (operand reader)

### Recompilation
Expressions can be recompiled back to bytecodes. Example:
```
byte[0x2A] == 0x50  →  01 2A 80 50 00 FF
```

Roundtrip accuracy: 63.7% of original bytecodes match exactly (differences due
to equivalent encodings: byte vs word operands, different immediate widths).

Reference: `tools/condit_decompiler.py`, `tools/condit_recompiler.py`

---

## PHRASE*.HSQ (Dialogue Text Strings)

Packed string table for dialogue and UI text.

### Structure
- **Header**: uint16 LE offset to string data start
- **Index table**: N × uint16 LE offsets (relative to data start)
- **String data**: Null-terminated strings, one per index entry

### Encoding
- Standard ASCII text with inline formatting codes
- Phrase files: PHRASE11.HSQ through PHRASE14.HSQ (language variants)
- String indices correspond to DIALOGUE bytecode references

Reference: `tools/phrase_dumper.py`

---

## SAL (Scene Assembly Layout)

Room/scene layout format defining sprite placement, polygons, and UI regions.

### Files
| File | Sections | Sprites | Polygons | Rect fills |
|------|----------|---------|----------|------------|
| VILG.SAL | 11 | 407 | 34 | 3 |
| PALACE.SAL | 15 | 677 | 36 | 8 |
| SIET.SAL | 14 | 475 | 26 | 7 |
| HARK.SAL | 8 | 199 | 9 | 2 |

### Structure
```
Offset table: N × uint16 LE (N = first_offset / 2)
Per section:
  - 1 byte: sprite slot count
  - Command stream until 0xFFFF terminator
```

### Command Types

**Sprite** (most common): `sprite_id > 0x01, !(mod & 0x80)`
- 5 bytes: sprite_id, modifier, x (uint16 LE), y_byte
- modifier bits control flipping, layering

**Marker**: `sprite_id == 0x01`
- 5 bytes: navigation hotspots, NPC positions, interaction zones

**Polygon**: `mod & 0x80, !(mod & 0x40)`
- Variable length: color byte + 12-bit packed vertex coordinates
- Used for floors, walls, shaped regions

**Rect Fill**: `mod & 0x80, mod & 0x40`
- 10 bytes: solid color rectangle (x, y, w, h, color)

Source: OpenRakis `dunesal.c`
Reference: `tools/sal_decoder.py`

### Room graph (how the sections connect)

SAL files hold no links between rooms. The game keeps them in its data
segment (DNCDPRG.EXE CD v3.7; `web/src/codecs/roomGraph.ts`):

- `DS:0x13C4`: 49 words, one per location type 0x00–0x30 (the location
  record's appearance byte, save +0x09), each pointing at that location's
  room list. 24 distinct lists: 17 sietch layouts (0x11–0x1F reuse
  0x01–0x0F), the palace (0x20, 12 rooms), one village list (0x21–0x27, one
  room), 4 fortress layouts (0x28–0x2B, reused by 0x2C–0x2F) and 0x30.
- `DS:0x1225–0x13C3`: 5-byte room records `[section, up, right, down, left]`,
  rooms numbered from 1 (`loc_03efe` @0x3EFE, called by
  `ui_click_room_up/right/down/left` @0x3F15).
- **Section byte** (`draw_SAL` @0x3B59): `(b - 1) & 0x0F` = section in the SAL
  file, `(b - 1) >> 4` = furniture sheet, resource `0x13 + n`: 1 PROUGE,
  2 COMM, 3 EQUI, 4 BALCON, 5 CORR, 6 POR, 7 SIET1, 10 BUNK, 12 SERRE,
  13 BOTA; 0 opens nothing (the sprites come from the outside backdrop).
- **Exit byte**: 0 none, 1–0x7F a room, `0x80 | room` a door the story opens
  later (the intro clears the bit, e.g. `and byte [1259h], 7Fh` @0x1188 opens
  the greenhouse), 0xFC–0xFF out into the desert. Every door leads back the
  opposite way (checked for all 24 lists).
- **Room 1** of every location is the view from outside: a full-screen 8-bit
  backdrop chosen by arrival direction (`loc_0380c` @0x380C; SIET DS0–DS4,
  PALACE DP1/DP0/DP2/DP3, VILG VIL1–VIL6 close by (by the village's
  region: `VIL<min(6, (region >> 1) + 1)>`, Arrakeen 1 … Sihaya 6) then
  DV1–DV4, HARK DF1–DF4, 0x30 DH0–DH3),
  coloured by a sky palette from `SKYDN.HSQ` (sub-resource
  `table[hour] + 4·(day & 7)`, table @DS:0x2280; colours 73–223 and 240–255;
  `web/src/codecs/sky.ts`). The palace balcony (room 5) uses it too.
- **Rooms drawn over the sky** (`loc_039EC` @0x39EC, by DS:4): the palace
  balcony (0x2005) and the garden of sietch layout 0x10 (0x1005: room 5,
  section byte 0xDE, BOTA.HSQ). Both call `draw_sky` @0x38B4 before the SAL
  section: `SKY.HSQ` sprites 0–3 (40×20, the last 40×18, colours 0x80–0xAF,
  opaque) in rows 0/20/40/60, each tiled every 40 px, 320×78 in all
  (`skyTiles`). The balcony's picture covers it; the garden leaves its top
  73 rows to it (13,526 px). DS:0x22E3 picks the palette file
  (`open_sky_or_skydn_palette_al_sub_bl` @0x3971 opens resource 0x28 +
  [0x22E3]): 1 = `SKYDN.HSQ` for the balcony (and the views), 0 = `SKY.HSQ`
  for the garden. **SKY.HSQ** = those 4 sky sprites + 32 palettes (ids 8–39,
  the same `table[hour] + 4·(day & 7)`), 291 bytes each: 0xF0 bytes to
  colours 128–207 and 0x30 to 240–255 (the last colour comes from the next
  entry's first bytes, as the game reads it); 30 of the 32 lights differ
  (daytime differs per day, unlike SKYDN's). `roomSky`, `sectionSky`,
  `roomGraph.ts skyFileOf`.
- **Later looks**: the story rewrites some section bytes: the equipment room
  0x3A → 0x39 (`dec byte [122Ah]` @0x1011) and the communications room
  0x26 → 0x27/0x28 (`mov [1248h], ch` @0x2F83). With these, the palace uses
  all 15 PALACE.SAL sections; room 10 (section 0, POR) is the throne room.

---

## BIN Files

Uncompressed binary data files with various formats.

### DNCHAR.BIN / DNCHAR2.BIN (Game Font)

2304 bytes. Bitmap font used for in-game text rendering.

```
Offset   Size   Field
0x000    256    Width table (1 byte per character, values 2-8 pixels)
0x100    2048   Bitmap data (227 chars × 9 bytes, 9 rows × 8px mono)
```

- Loaded at DS:0x0CEECh; bitmap pointer `word_219C4` = 0x0CFECh (= load + 256)
- Font renderer: `sub_1D096` in DNCDPRG.ASM
- DNCHAR2.BIN: alternate charset used when language_setting == 6 (Fremen/Dutch)
- Character rendering: MSB-first monochrome, 8 pixels wide, variable display width

### TABLAT.BIN (Latitude Table)

792 bytes = 99 × 8-byte records. Globe/map latitude lookup for the world view.

Each 8-byte record maps a latitude index to rendering parameters.

### VER.BIN (the worm's back)

1532 bytes. How VER.HSQ's four pieces move: the worm you ride, seen from its
back, drawn over the dunes video (`web/src/game/wormDraw.ts`, loc_04285 /
loc_04D6C; an older note here took it for an intro animation: "ver" is
French for worm). The talking heads' animation block without its size word:

```
+0, +2   u16 ×2  x, y of the picture (0, 9)
+4, +6   u16 ×2  its far corner
+8       u16     where the animation table starts (from +8)
+10      u16 …   group table: offsets from +10; a group = [sprite + 1, dx, dy] …, 0
…        u16 …   one animation, 238 frames of group + 2 (1 = + 0x100, the next byte), 0 ends a frame, 0xFF the end
```

### THE_END.BIN (Identity Remap Table)

4096 bytes = 2048 × uint16 LE. Sequential identity mapping (value[i] = i).
Used as a default/passthrough palette remapping table for the ending sequence.

Reference: `tools/bin_decoder.py`

---

## Save Files (DUNE*.SAV)

### F7 RLE Compression

~13KB compressed → ~22KB decompressed.

```
[time:2] [F7] [last run] [len:2] [stream: F7 count value | 1-2 literal bytes]
```

Decoded = 6 header bytes + the 0x567A-byte memory image; DS:x = 0x441F + x.
Full layout: `docs/save_format.md` (corrected Dec 2026: the globals were one
byte early before, and the old encoder wrote a header the game misreads).

### Critical Offsets (0-indexed, CD v3.7)

| Offset | Size | Field |
|--------|------|-------|
| 0x4449 | 1 | GameStage (DS:0x2A) — master story progression (0x00-0xC8) |
| 0x4421 | 2 | Game time (DS:2) — hour = t & 15, day = (t + 3) >> 4 |
| 0x44BF | 2 | Spice stockpile (DS:0xA0, uint16 LE, ×10 = displayed kg) |
| 0x4448 | 1 | Charisma (DS:0x29; raw, GUI shows value/2) |
| 0x451E | 1960 | Sietch block: 70 × 28 bytes (records start at 0x451F = DS:0x100) |
| 0x4CC9 | 1836 | Troop block DS:0x8AA: 68 × 27 bytes (layout in docs/save_format.md) |
| 0x53F7 | 256 | Characters (DS:0xFD8): 16 × 16 bytes |
| 0x54F6 | ~156 | Smuggler block: 6 × 26 bytes |

### Characters (16 entries at 0x53F7)

Bytes 0-3: where they are (room, place kind, 0x80 inside, location number);
+0x0E the id (0 Leto … 15 Fremen troop leader), +0x0F flags (0x40 = follows
you). See `docs/save_format.md`.

### Smuggler Data (6 entries at 0x54F6)

Each 26-byte record: type, location, spice price, equipment price,
available equipment, trade flags.

Reference: `tools/save_editor.py`, `tools/npc_smuggler_decoder.py`

---

## MAP.HSQ (World Map Terrain)

50,681 bytes decompressed (`RES_MAP_SIZE = 0x0C5F9`), one byte a cell.

**Not a rectangle.** The cells are 197 latitude rows (−98 … 98, north =
negative, first in the file) of different lengths, placed by TABLAT.BIN:
99 records of 8 bytes, words **big-endian**, record k = |latitude| k:
+0 the row's offset from the equator row, +2 half its length (+4/+6 are
filled at run time: the globe's rotation, the column facing you). The
equator row starts at **0x62FC** and has 398 cells; the polar rows have 6.
`map_func` @0xB58B:

    cell = 0x62FC − offset[|lat|] (north) or + offset[|lat|] (south)
         + round(lon × 2·half[|lat|] / 0x10000)     (lon a 16-bit word)

The rows cover 50,282 bytes once each; the other 399 are 1–2 byte gaps
between them (7 of them non-zero). Reading the file 320 wide, as the first
viewers here did, gives stripes: every row is a different length.

| Bits | Meaning |
|------|---------|
| 0x0F | height 0–15 (4–15 used: 19,750 cells at 4 … 49 at 15); the globe draws colour 0x10 + height, the map screen shades it (DN386 entries 23/24/29) |
| 0x30 | zone: 0x10 green (vegetation), 0x20 held by the Fremen, 0x30 by the Harkonnens; the file has 39,836 desert, 102 Fremen (round Arrakeen), 10,344 Harkonnen (the north). A save's 2-bit map bits (4 cells a byte, top bits first) replace these when it loads (`restore_from_save_memory` @0xB473) |
| 0x40 | a location's cell: set at start-up from the location table (@0x0169), never in the file |

Views (web Map tab, `web/src/game/mapViews.ts`; `tools/map_decoder.py
--world`, `--stored`): rows stretched to 398 columns (a column = a
longitude), or at their real lengths, centred; the game's globe and SEE
DUNE MAP view are the driver ports in `web/src/game/globeRender.ts`.

Zones in a save: 0x317F bytes before DS:0 (save offset 6), four cells a
byte, the first in the top two bits (docs/save_format.md). Green painted
into MAP.HSQ only reaches new games; the Map tab paints an opened save's
zones instead when it shows them. What reads them: the desert view on foot
(loc_0380C: green VG01–10 when one of the cells from 1 left to 2 right of
yours is 0x10), the globe and map screen (green colours), SEE RESULTS
(@0xBFE3: 0x30 counts for the Harkonnens, the rest for you), the hourly
ecology and wind-trap updates.

### Related ASM Functions
- `map_func` @0xB58B: a position's cell (TABLAT offsets, rounded column)
- `create_save_in_memory` @0xB427: the cells' 0x30 bits → the save's map bits (0xC5FC / 4 bytes)
- `restore_from_save_memory` @0xB473: the save's map bits → the cells' 0x30 bits

### Related Resources
- **TABLAT.BIN**: the rows (above)
- **GLOBDATA.HSQ**: the globe's projection
- **MAP2.HSQ**: the spice fields, same layout (below)
- **ONMAP.HSQ**: the map and globe colours 0x14–0x1F (0x10–0x13 are VGA greys)

Reference: `tools/map_decoder.py`

### MAP2.HSQ (spice fields)

Resource 0x3A, 50,681 bytes decompressed: the same layout as MAP.HSQ (the
equator row at 0x62FC, TABLAT's offsets), one byte a cell, the **spice
field** the cell belongs to: 1–76 (a place's +0x10, every place has its
own; 0x42 is Arrakeen's region's extra field), 0 = no spice. Read by SEE
SPICE DENSITY (`map_draw_zoomed_globe` @0xB714, a cell a pixel; DN386 entry
42 colours each field from a 256-entry table) and by loc_05584, which gives
a region's fields back to the Fremen when its fortresses have all fallen
(docs/engine.md "SEE SPICE DENSITY").

---

## GLOBDATA.HSQ (Globe Rendering Data)

16,091 bytes decompressed. Dual-purpose data resource containing polygon
shading tables and globe projection mappings.

### Part 1: Gradient Tables (0x0000-0x0B34, 2869 bytes)

55 variable-length gradient tables for polygon shading fills.

```
Table format:
  Byte 0:     Marker byte (table length = 256 - marker)
  Bytes 1-N:  Incrementing color indices (gradient ramp)
```

Marker range: 0xBF-0xF1 (table sizes 14-64 entries). Base colors 0x00-0x56.
Terminated by 0xFF sentinel bytes.

Used by `_sub_13BE9_SAL_polygon` for shaded polygon fills in SAL scenes.
The polygon renderer selects a table by color, then indexes into it by
shade level to produce smooth gradient-filled regions.

### Part 2: Globe Projection (0x0B35-0x3EDA, 13222 bytes)

Globe latitude scanline data for the spinning world map view.

```
Layout:
  0x0B35-0x0CDA:  422 bytes zero prefix (padding)
  0x0CDB-0x3EDA:  64 × 200-byte scanline blocks
```

Each 200-byte block represents one latitude line (equator to pole;
the other hemisphere is mirrored):

```
Block structure (200 bytes):
  Bytes 0-97:   98-byte longitude ramp (x → longitude coordinate mapping)
  Byte 98:      0x00 separator
  Bytes 99-199: 101-byte terrain/shade data (99 values + 2 zero padding)
```

**Longitude ramp**: Maps screen x-pixel positions to globe longitude
coordinates. At the equator (block 0), the mapping is linear (02, 04, 06,
..., C4). At higher latitudes, values advance non-linearly due to sphere
curvature, and the maximum longitude decreases (0xC4 at equator → 0x0E
at pole).

**Terrain data**: Shade/terrain type indices for each longitude position
at this latitude, looked up during rendering to determine pixel colors
(cross-referenced with the gradient tables from Part 1).

### Buffer Reuse

At runtime, `RESOURCE_GLOBDATA` is also used for map terrain histograms
(256 × uint16 LE counting byte values in MAP.HSQ), overwriting the
loaded file content. This histogram is used for sietch terrain frequency
calculations.

### Related ASM Functions
- `sub_1B8A7`: loads GLOBDATA.HSQ (resource index 0x92)
- `sub_1BA75`: globe rendering setup (latitude calculations)
- the VGA driver's globe: entries 23 (@0x1B8C, the whole globe) and 24
  (@0x1BDD, one row a tick), called through DS:0x3911 / 0x3915 with TABLAT +
  GLOBDATA + MAP; entry 29 (@0x1E1E, DS:0x3929, from `map_draw_zoomed_globe`)
  draws the SEE DUNE MAP view. Ported in `web/src/game/globeRender.ts`
  (docs/vga_overlays.md)
- `_sub_13BE9_SAL_polygon`: polygon shading using gradient tables

Reference: `tools/globdata_decoder.py`

---

## Sprite Graphics (133 HSQ files)

Character portraits, backgrounds, UI elements, and game sprites.
Format based on OpenRakis `dunespr.c`.

### File Structure (decompressed)
```
uint16 LE at offset 0 → pointer to offset table (= end of palette data)
Palette data:       bytes 2..pal_end (VGA color chunks)
Offset table:       N × uint16 LE at pal_end (sprite offsets relative to pal_end)
Sprite data:        4-byte headers + 4-bit bipixel pixel data
```

### Palette Chunks
```
start_index (byte), count (byte), count × 3 bytes (R, G, B, 6-bit VGA 0-63)
Terminator: 0xFF 0xFF
```

### Sprite Header (4 bytes)
```
byte 0:  width_low
byte 1:  bit7 = compression flag, bits 6-0 = width_high
byte 2:  height
byte 3:  palette_offset (base color index)
```
Width = `width_low | (width_high << 8)` (15-bit).

The pixel data starts right after these 4 bytes, **with or without a palette
in the file**. An older rule (from `dunespr.c`) skipped 2 more bytes when the
file has no palette (`pal_end == 2`); it's wrong. In the 66 palette-less sheets,
447 of the 448 compressed streams end exactly where the next sprite starts with
no skip (PALPLAN #7 has 2 bytes of padding), and all 77 raw sprites are exactly
header + pixels. The skip knocked the RLE stream out of step: the balcony picture came out
wrapped by 370 pixels (its left pillars on the right) and every outside view
(DS*/DP*/DF*/DH*/DV*/VIL*/DN*), the Irulan strips, ICONES, ORNY, SKY, SUN…
were shifted. Fixed in `decode_sprite`/`decodeSprite` and the encoder (it
wrote 2 zero bytes into re-encoded sprites of those sheets).

### Pixel Data
4-bit color indices packed as bipixels (2 pixels per byte):
- Low nibble = first pixel, high nibble = second pixel
- Final color = `palette_offset + nibble_value`

**Uncompressed**: pairs of bytes → 4 pixels per pair, scanline wrap at width.

**RLE compressed**: signed repetition codes with 4-byte scanline alignment:
- Negative code: repeat 1 bipixel `(-code + 1)` times
- Positive code: read `(code + 1)` literal bipixels

### 8-bit scene backgrounds (palette_offset 0xFE / 0xFF)

The full-screen scene backgrounds (room interiors `DS*`/`DP*`/`DH*`/`DV*`/`DF*`/
`VIL*`, the `INT*` landscapes, `VG*` village, `PALAIS`, `BOOK`, the `IRUL*`
subtitle strips, …) are **8-bit (256-colour)**, *not* nibble-packed. The
`palette_offset` byte is the discriminator: 0xFE or 0xFF marks 8-bit mode; it
is a flag, **not** a colour base to add. ~82 files use this mode.

**What the two values mean (ground truth, DN386 sprite blit @0x0E2D):** 0xFF
skips colour-0 pixels (transparent; compressed @0xD07, raw @0xF27), 0xFE draws
every pixel, colour 0 included (opaque; compressed @0xDC5 `rep movsb`, raw
@0xEDA `rep movs`). Whether the colours come with the picture is a property
of the file (its palette block), not of this byte: BALCON.HSQ has no palette,
and its 320×152 balcony picture (0xFE) is drawn opaque over the sky, in the sky
palette with the character sheet's colours (PERS.HSQ 1–15, 224–239) for the
rest. An earlier note here read 0xFE as "carries its own palette".

Pixel data is one byte per pixel (a direct palette index). The RLE control byte
is the same as the 4-bit path but the repeated/literal unit is a whole pixel,
and there is **no per-scanline alignment**:
- Negative code: repeat the next byte `(-code + 1)` times
- Positive code: read `(code + 1)` literal bytes

Decoded by `decode_sprite` / `decodeSprite` (the `palette_offset >= 0xFE`
branch); verified byte-for-byte Python↔TS. Palette-less ones (0xFF) need an
external scene palette to render in colour.

### Talking heads (the close-ups' animation block)

The close-ups shown while you talk (LETO, JESS, HAWA, IDAH, GURN, STIL, KYNE,
CHAN, HARA, BARO, FEYD, EMPR, HARK, SMUG, FRM1, FRM2, FRM3 and PAUL .HSQ)
are ordinary sprite sheets of pieces (shoulders, head, mouths, eyes…)
followed, right after the last sprite's stream, by a block that puts them
together (`web/src/codecs/portrait.ts`, layout as read by swift-dune's
SpriteAnimation.swift, checked on all 18 files):

| Offset | Size | Field |
|---|---|---|
| +0 | u16 | the block's size from +2 to the end of the file |
| +2, +4 | u16 ×2 | x, y of the picture in the room area |
| +6, +8 | u16 ×2 | width, height of its box (height always 152) |
| +10 | u16 | where the animation table starts (from +12, + 2) |
| +12 | u16 … | group table: offsets (from +12) of the groups, the first also the table's size. A group = 3-byte pieces `[sprite + 1, x, y]` (from the box's corner), ended by 0; sprite byte 0xFF draws nothing |
| … | u16 … | animation table: offsets (from the table) of the animations; frames are bytes = group + 2, 0 ends a frame, 0xFF ends the animation |

The group table's last offset is a group too (fixed Dec 2026: it was
dropped; MOIS.HSQ's group 10 = sprite 5, the last puff of the harvester's
dust). MOIS.HSQ (the harvester) and ORNYTK.HSQ (an ornithopter taking off)
carry the same block: MOIS animation 0 = working (plume groups 0, 2, 4–10
+ body groups 1 | 3), animation 1 = parked.

Frame 0 of animation 0 is the character at rest; animation 4 is the one
they talk with, 5 holding something up (Duncan's tablet, the Emperor's
projector; loc_09A7B, loc_0A25B). In the files with several faces (SMUG,
FRM1–3, PAUL) animation n − 1 is face n's (DS:0x47D0; loc_0994F), and HARK's
5–9 are the captain in chains (DS:0xF0). Box widths: LETO 148, JESS
175, HAWA 179, IDAH 205, GURN 173, STIL 186, KYNE 256, CHAN 175, HARA 202,
BARO 154, FEYD 187, EMPR 175, HARK 133, SMUG 143, FRM1 198, FRM2 188, FRM3
149, PAUL 318. CHANKISS and PERS have no block. Entries count − 3 and count − 2
of a head's sheet are its small portrait (59×59, the second drawn over the
first), shown beside the words when the story ends badly (loc_00D8E). The Rooms tab exports the
close-up at rest (⤓ close-up) as a reference for HD character pictures.

### File Categories
- **Backgrounds** (320×152): DH*, DN2*, DP*, DS*, DV*, DF*, INT*, VG*, VIL*, etc.
- **Portraits**: CHAN (42×26 thumbs + 120×94 main), EMPR, FEYD, GURN, STIL, etc.
- **UI/Icons**: GENERIC (91 sprites), ICONES (77), ONMAP (155×15x15)
- **Scenes**: BACK (320×152), BOOK, FRESK, FRM1-3, MIRROR, STARS
- **BOOK.HSQ**: 0 the cover (320×150), 3 the paper (a tile), 4 the ornament,
  5–0x0D the painted letters A D E L O P S T U, 0x0E on the strips of film, one
  per page with a video (`web/src/game/bookDraw.ts`; docs/engine.md "The book")

Reference: `tools/sprite_decoder.py`, OpenRakis `dunespr.c`

---

## COMMAND*.HSQ (String Tables)

UI text strings for the game interface. 7 language variants (COMMAND1-7).

### Structure
```
Offset table: N × uint16 LE (N = first_offset / 2)
String data:  0xFF-terminated ASCII strings
```

### Content (COMMAND1 = English, 333 strings)
```
  0-22:    Location names (Arrakeen, Carthag, Tabr, Tuek, etc.)
  23-46:   Job descriptions (Spice Mining, Military Training, etc.)
  47-66:   Status format templates (with inline variable placeholders)
  67-74:   Location type labels (Sietch, Palace, Village, Fort)
  75-80:   Battle/troop UI commands
  241:     Copy protection question
  259-301: Character names (Paul, Leto, Jessica, Stilgar, Chani, etc.)
  279-286: Intro story text
  305-332: Debug/cheat menu commands
```

Reference: `tools/command_decoder.py`

---

## SN*.HSQ (Creative Voice Files)

Sound Blaster digitized audio in Creative Voice File (VOC) format.
10 files: 6 HSQ-compressed (SN1-SN4, SN6, SNA), 4 uncompressed (SN5, SN7-SN9).

### VOC Header (26 bytes)
```
Offset  Size  Field
0x00    20    Magic: "Creative Voice File\x1A"
0x14    2     Header size (uint16 LE, always 0x001A = 26)
0x16    2     Version (uint16 LE, typically 0x010A = 1.10)
0x18    2     Version check (uint16 LE, 0x1129 + version)
```

### VOC Data Blocks

| Type | Name | Data | Description |
|------|------|------|-------------|
| 0x01 | Sound data | sr_byte + codec + samples | Digitized audio |
| 0x03 | Silence | length (uint16 LE) + sr_byte | Silent gap |
| 0x06 | Repeat start | count (uint16 LE) | Loop begin (0xFFFF = infinite) |
| 0x07 | Repeat end | (empty) | Loop end |
| 0x00 | Terminator | — | End of file |

Block header: `type` (1 byte) + `length` (24-bit LE, 3 bytes).

**Sound data block** (type 0x01):
- `sr_byte`: sample rate = `1000000 / (256 - sr_byte)`
- `codec`: 0x00 = 8-bit unsigned PCM, 0x01 = 4-bit Creative ADPCM
- Sample data: `length - 2` bytes

### Sound Effects

| File | Rate (Hz) | Duration | Blocks | Codec | Description |
|------|-----------|----------|--------|-------|-------------|
| SN1.HSQ | 10,416 | 1.82s | 3 (repeat ∞) | PCM8 | Worm / sandstorm |
| SN2.HSQ | 12,658 | 1.54s | 1 | PCM8 | Ornithopter engine |
| SN3.HSQ | 6,756 | 2.91s | 1 (repeat ∞) | PCM8 | Spice harvester |
| SN4.HSQ | 14,285 | 0.65s | 1 | PCM8 | Click/beep |
| SN5.VOC | 5,025 | 3.91s | 1 (repeat ∞) | PCM8 | Wind / ambient |
| SN6.HSQ | 8,928 | 2.34s | 2 (repeat 30+5) | PCM8 | Multi-part effect |
| SN7.VOC | 8,928 | 1.52s | 2 (repeat 10) | ADPCM | Rhythmic effect |
| SN8.VOC | 4,000 | 4.94s | 2 (repeat 10) | PCM8 | Deep rumble |
| SN9.VOC | 7,407 | 0.55s | 1 | PCM8 | Short burst |
| SNA.HSQ | 7,692 | 2.48s | 2 (repeat ∞) | PCM8 | Ambient sound |

Reference: `tools/sound_decoder.py`

---

## FREQ.HSQ (Frequency Sample)

Sound frequency calibration sample. Starts with `"Sample test to calc freq"`.
Raw PCM data (unsigned 8-bit) used for sound card frequency detection.

---

## DN*.HSQ (x86 Driver Overlays)

Executable code overlays loaded as hardware drivers. 10 files.
Start with x86 JMP instructions (`E9` near jump, `EB` short jump).

| File | Driver |
|------|--------|
| DNVGA.HSQ | VGA graphics driver |
| DN386.HSQ | 386 protected mode driver |
| DNADG.HSQ | AdLib Gold sound driver |
| DNADL.HSQ | AdLib/OPL2 sound driver |
| DNADP.HSQ | AdLib Pro driver |
| DNMID.HSQ | MIDI driver |
| DNPCS.HSQ | PC Speaker driver |
| DNPCS2.HSQ | PC Speaker driver (variant) |
| DNSBP.HSQ | Sound Blaster Pro driver |
| DNSDB.HSQ | Sound Blaster driver |

---

## Complete HSQ File Classification (186 files)

| Category | Count | Description |
|----------|-------|-------------|
| Sprite Graphics | 133 | Portraits, backgrounds, UI, animations |
| Phrase Text | 14 | Dialogue strings (7 languages × 2 parts) |
| HERAD Music | 30 | Music tracks (10 × 3 variants: HSQ/AGD/M32) |
| x86 Drivers | 10 | Hardware driver overlays |
| String Tables | 7 | UI text (7 language variants) |
| Creative Voice | 6 | VOC sound effects |
| Map Data | 3 | World map, globe data |
| VM Bytecodes | 2 | CONDIT conditions, DIALOGUE triggers |
| Sound Sample | 1 | Frequency calibration |

---

## HNM (Video)

Cryo Interactive proprietary video format (HNM version 1, `*.HNM`). 36 files
used for intro, cutscenes, location transitions, and ending sequence.

### File Structure

Chunk-based format. All multi-byte values are little-endian.

**Chunk 0 (header)**:
```
uint16 LE: headerSize (total size of header chunk)
Palette blocks:
  Series of uint16 LE entries:
    0xFFFF     → end of palette data
    0x0100     → skip 3 bytes (padding)
    Other      → low byte = start index, high byte = count (0→256)
                 followed by count × 3 bytes of 6-bit VGA RGB
0xFF fill bytes (variable, skip until non-0xFF)
Frame offset table:
  N+1 × uint32 LE (offsets relative to headerSize)
  N = (headerSize - table_position) / 4 - 1
```

**Subsequent chunks (AV frames)**:
```
uint16 LE: avFrameSize (matches frame offset delta)
Sub-chunks (tagged, processed sequentially):
```

### Sub-chunk Tags

| Tag (uint16 LE) | ASCII | Data | Description |
|-----------------|-------|------|-------------|
| 0x6C70 | `pl` | uint16 size + palette block | Palette update |
| 0x6473 | `sd` | uint16 size + PCM samples | Audio data (8-bit unsigned, 11111 Hz) |
| 0x6D6D | `mm` | uint16 size + data | Metadata (unused) |
| Other | — | 4-byte frame header + pixel data | Video frame |

### Video Frame Header (4 bytes)

When a sub-chunk tag doesn't match known tags, the tag's 2 bytes are the first
2 bytes of the frame header:

```
Byte 0: width low 8 bits
Byte 1: bit 0 = width bit 8, bits 1-7 = flags
Byte 2: height
Byte 3: mode
```

**Width**: `((byte1 & 0x01) << 8) | byte0` (9-bit, max 511)

**Flags** (`byte1 & 0xFE`):
- `0x02`: HSQ-compressed data follows (6-byte compression header)
- `0x04`: full frame (no x,y offset in decompressed data)
- `0x80`: PackBits-compressed pixel rendering

**Mode**:
- `0xFE`: opaque copy (all pixels written)
- `0xFF`: transparent (pixel value 0 = skip/transparent)

### Frame Decompression

If `flags & 0x02`, a 6-byte compression header follows the frame header:
```
uint16 LE: decompressed size
uint8:     zero (must be 0x00)
uint16 LE: compressed size
uint8:     salt (checksum byte)
```

Dispatch by sum of all 6 header bytes:
- **0xAB** (171): Standard HSQ/LZ77 (same algorithm as file-level HSQ)
- **0xAD** (173): AD codec with codebook and bitstream RLE

After decompression (or if uncompressed):
- If `flags & 0x04 == 0`: first 4 bytes = x_offset (uint16 LE) + y_offset (uint16 LE)
- Remaining data = pixel data rendered to 320×200 frame buffer

### PackBits Rendering (`flags & 0x80`)

Per scanline (width pixels):
- `cmd & 0x80`: RLE — repeat next byte `(257 - cmd)` times
- Else: literal — copy `(cmd + 1)` bytes

### AD Codec (Checksum 0xAD)

Advanced compression using codebook + bitstream RLE. Header reinterpretation:
```
uint16 LE: framesize (decompressed pixel data size)
uint16 LE: codebooksize
uint8:     flags (0x04=full frame, 0x40=color base 0x80, 0x80=alternate mode)
uint8:     salt
```

**Codebook unpacking**: LZ-like back-references with 4-bit packed lengths.
**Pixel decoding**: Bitstream-driven with 1×, 2×, 3×, 4×, and extended RLE modes.

### Video Files (36 total)

| Category | Files | Resolution | Audio | Description |
|----------|-------|------------|-------|-------------|
| Intro sequences | SEQ[ABDDGIJKMNPQR] | 160×95 | Yes | Cutscene videos with dialogue; the book's films (videos ≥ 0x19: DN386 entry 17 @0x1A91 draws them twice as big, on every other pixel of every other row) |
| Cryo logo | CRYO, CRYO2 | 320×139-200 | No | Publisher splash screens |
| Virgin logo | VIRGIN | 320×200 | No | Publisher animation |
| Title | TITLE, PRESENT | 320×200 | No | Title sequence, zoom effects |
| Locations | MTG1-3, MNT1-4, FORT, SIET, PALACE, PLANT, VER | 320×152 | No | Location background animations |
| Death scenes | DEAD, DEAD2, DEAD3 | 320×152 | No | Game over screens |
| Ending | DFL2, IRULAN | 320×152, 160×91 | IRULAN only | Ending sequence |
| Credits | CREDITS, AABBBBB | 320×152 | No | Credits roll |

All 36 files use LZ codec (0xAB). No AD codec (0xAD) observed in CD v3.7 files.

Reference: `tools/hnm_decoder.py` (analysis, BMP frame export, WAV audio extraction),
OpenRakis `HNMExtractor.cpp`, ScummVM `video.cpp`

---

## LOP (Loop Animation)

Ambient animation loops for location backgrounds (`*.LOP`). 6 files.
4 sections per file likely correspond to time-of-day phases (dawn, day, dusk, night).

### Header (24 bytes)
```
Offset  Size  Field
0x00    2     Header size (uint16 LE, always 0x0018 = 24)
0x02    2     Marker (uint16 LE, always 0xFFFF)
0x04    4     Section 0 offset (uint32 LE, relative to header end)
0x08    4     Section 1 offset
0x0C    4     Section 2 offset
0x10    4     Section 3 offset
0x14    4     End offset (= total data size after header)
```

### Section Structure (per section)
```
Offset  Size  Field
+0x00   2     Section size (uint16 LE, including this field)
+0x02   1     X offset (blit position on 320×200 screen)
+0x03   1     Y offset
+0x04   1     Width (pixels)
+0x05   1     Mode (0xFE=opaque, 0xFF=transparent-zero)
+0x06   1     Flags (bit 7: PackBits compressed)
+0x07   1     Height (pixels)
+0x08   1     Reserved (always 0x00)
+0x09   2     Data size (= section_size - 6)
+0x0B   N     Compressed pixel data
```

### PackBits Compression

Per scanline (width pixels):
- `cmd & 0x80`: RLE — repeat next byte `(257 - cmd)` times
- Else: literal — copy `(cmd + 1)` bytes as-is

### Files
| File | Size | Description |
|------|------|-------------|
| MNT1.LOP | 38,315 | Mountain sietch type 1 |
| MNT2.LOP | 38,331 | Mountain sietch type 2 |
| MNT3.LOP | 58,419 | Mountain sietch type 3 |
| MNT4.LOP | 58,189 | Mountain sietch type 4 |
| PALACE.LOP | 34,965 | Arrakeen Palace exterior |
| SIET.LOP | 35,616 | Generic sietch exterior |

Reference: `tools/lop_decoder.py`

---

## HERAD (Music)

Cryo's music format ("Hérault"), in three hardware variants of each of the 10
songs (30 files). Layout and event semantics below are ground-truthed against the
shipped sound drivers (`DNADL`/`DNADP` for AdLib, `DNMID` for MT-32) via the
Cryogenic port, not a third-party player.

- **HSQ** (OPL2/AdLib): up to 9 monophonic tracks + 40-byte FM patches
- **AGD** (Tandy/PCjr): same event model + 32 bytes of Tandy params in the header
- **M32** (Roland MT-32): one track carrying channelized MIDI-like events

### Header
```
Offset  Size  Field
0x00    2     Instrument block offset (ABSOLUTE, uint16 LE)
0x02    2×N   Track offsets, up to 21, 0x0000-terminated — RELATIVE TO FILE+2
0x2C    2     loopStart bar
0x2E    2     loopEnd bar
0x30    2     loopCount (number of passes; 0/1 = no repeat)
0x32    2     speed (timer-accumulator step; see Timing)
0x34    32    AGD only: Tandy parameters (first track then starts at 0x52)
```
Track *i* occupies `[off_i + 2, off_{i+1} + 2)`; the last track ends at the
instrument block. (Slicing at the raw offsets — 2 bytes early — makes track 0
start inside the speed word and was the cause of earlier mis-parses.)

**Identification**: the first track offset is `0x0032` (HSQ/M32) or `0x0052` (AGD).
Exception: `CRYOMUS.AGD` uses `0x0032` (identical to its HSQ).

### Timing
The game sets PIT channel 0 to divisor `0x1745` (5957, `mov ax,1745h` in
`DNCDPRG.EXE`) → **200.299 Hz**. Each interrupt decrements the high byte of a
16-bit accumulator; when it underflows one *song tick* runs and `speed` is added
back. So:

```
ticks/s = 200.299 × 256 / speed        (24 ticks per beat, 96 per bar)
ARRAKIS speed 1067 → 48.06 ticks/s → 120.1 BPM
```
(An older assumption of a fixed 240 ticks/s played everything ~5× too fast.)

| Song | speed | BPM | loop bars × passes |
|------|-------|-----|--------------------|
| ARRAKIS | 1067 | 120.1 | 13–87 ×2 |
| BAGDAD | 1133 | 113.1 | 14–38 ×2 |
| CRYOMUS | 1033 | 124.1 | 1–2 ×1 |
| MORNING | 1117 | 114.8 | 122–125 ×1 |
| SEKENCE | 1350 | 95.0 | none |
| SIETCHM | 917 | 139.8 | 20–33 ×1 |
| WARSONG | 1067 | 120.1 | 9–23 ×1 |
| WATER | 1067 | 120.1 | 1–9 ×2 |
| WORMINTR | 1033 | 124.1 | 42–45 ×1 |
| WORMSUIT | 1033 | 124.1 | 13–106 ×2 |

(HSQ values; AGD matches except WORMINTR 43–49 and WORMSUIT 73–74 ×1; the
CRYOMUS/MORNING M32 headers use speed 1067, loop 1–2.)

### Event stream (driver model)
A track is an initial VLQ delay, then repeated `[status][data1](data2)[VLQ delay]`.
The VLQ uses MIDI bit-7 continuation and saturates at 0xFFFF. The driver
dispatches on `(status >> 4) & 7`, so the high bit is ignored:

| kind | AdLib/Tandy (HSQ/AGD) | MT-32 (M32, channel = status & 0x0F) |
|------|-----------------------|--------------------------------------|
| 0 | note off: note, vel | note off: note, vel |
| 1 | note on: note, vel | note on: note, vel |
| 2 | ignored (2 bytes) | ignored (2 bytes) |
| 3 | ignored (2 bytes) | control change: cc, value |
| 4 | program change: patch | program change |
| 5 | aftertouch: value (scales levels) | channel pressure |
| 6 | pitch bend: value (0x40 = centre) | pitch bend: lsb, msb |
| 7 | end of track | end of track |

AdLib semantics (from `DNADL`): each track drives **one monophonic OPL channel**
(a new note-on retriggers); the patch's `transpose` byte is added to the note;
pitch = `note − 24` → octave/key into the F-number table; velocity and
aftertouch scale the carrier/modulator levels and feedback per the patch's
sensitivity bytes; bends are 32 units/semitone (fine) or 5 units/semitone
(coarse patches) and only affect the sounding note; the `slide` bytes sweep the
pitch after a note-on. When track 0 ends, the song ends. See
`docs/adlib_driver.md` and `web/src/audio/heradDriver.ts`.

### Instrument block (HSQ/AGD)
40-byte records at the instrument offset. The driver reads the OPL fields from
record + 2:

```
+0 mode   +1 voice  +2 modKSL +3 modMULT +4 feedback +5 modA +6 modS +7 modEG
+8 modD   +9 modR   +10 modTL +11 modAM  +12 modVIB  +13 modKSR +14 con
+15 carKSL +16 carMULT +17 pan +18 carA +19 carS +20 carEG +21 carD +22 carR
+23 carTL +24 carAM +25 carVIB +26 carKSR +27 fbAftertouch +28 modWave
+29 carWave +30 modLvlVel +31 carLvlVel +32 fbVel +33 slideCoarse
+34 transpose (signed) +35 slideDur +36 slideRange (signed) +37 unused
+38 modLvlAftertouch +39 carLvlAftertouch
```
Measured across the 10 HSQ songs: 158 patches, `transpose` nonzero in 53
(−12, +12, −7, −5, +3), velocity sensitivity in 137. M32 files carry MT-32 patch
data instead.

### Files

| Song | HSQ: tracks / notes / patches | AGD: tracks / notes / patches | M32: notes / channels |
|------|------------------|------------------|-------------|
| ARRAKIS | 9 / 3,637 / 29 | 9 / 3,637 / 29 | 3,591 / 8 |
| BAGDAD | 9 / 3,954 / 24 | 9 / 3,954 / 24 | 3,178 / 8 |
| CRYOMUS | 5 / 10 / 1 | 5 / 10 / 1 | 10 / 1 |
| MORNING | 9 / 1,934 / 21 | 9 / 1,934 / 21 | 1,934 / 8 |
| SEKENCE | 9 / 4,305 / 21 | 9 / 4,305 / 21 | 4,293 / 8 |
| SIETCHM | 9 / 2,106 / 9 | 9 / 2,106 / 9 | 2,077 / 6 |
| WARSONG | 9 / 1,451 / 10 | 9 / 1,451 / 10 | 1,422 / 9 |
| WATER | 9 / 759 / 7 | 9 / 759 / 7 | 1,229 / 5 |
| WORMINTR | 9 / 2,194 / 21 | 13 / 2,637 / 41 | 2,210 / 8 |
| WORMSUIT | 9 / 4,000 / 15 | 15 / 4,356 / 26 | 1,565 / 8 |

Note counts are note-ons with velocity > 0. (Counts published here before the
container fix were inflated by mis-sliced tracks.)

Reference: `tools/herad_decoder.py` (analysis + MIDI export via `--midi DIR`)

---

## DUNE.DAT (Archive)

Main game archive containing all resources. 2549 files including subdirectory
paths for voice files (2284 voices + 265 other entries, 263 distinct names).

### How the game finds a resource (DNCDPRG.EXE)

- `open_dune_dat` @0xE675 opens `DUNE.DAT` and simply returns if it is absent.
  The index is read by the loop @0xE6CF: each 25-byte entry's name is resolved
  against the EXE's own name table (247 names @DS:0x31FF,
  `get_res_index_in_ax_by_name_dssi` @0xF314). Names with `\P` at offset 2 are
  voices (`PA\PA190I.VOC`) and get a computed index. **Entries whose name
  doesn't resolve are skipped** (`jb loc_0E702`).
- `open_res_or_file_with_name_in_dx_size_ax` @0xF1FB looks the name up in the
  archive first (`seek_dune_dat_to_res_dsdx` @0xF2A7) and only on a miss opens
  a loose file of that name in the current directory (`strcpy_to_filename_buf`
  @0xF2FC). `open_res_or_file_or_die` @0xF229 then stops the game with a
  "file not found" message; voices use the non-fatal open (`open_pcm_voice_file`
  @0xA90B), so a missing voice is just silence.

Two consequences:

1. **The game runs without `DUNE.DAT`** from the extracted files (each name as
   stored in the archive, voices in their `PA\`..`PZ\` folders).
2. **A loose file does *not* override an archive copy**: the archive wins.
   To override without rebuilding, rename the entry in the 64 KB index so it
   no longer resolves (the web Game tab sets byte 0 to `~`, or byte 3 for a
   voice name, whose lookup depends on `\P`), then the loose file is used.
   The data area is untouched and the archive keeps its size.

### Header (64KB = 0x10000)
```
Offset  Size  Field
0x00    2     File count hint (uint16 LE, 0x0A3D = 2621 for CD v3.7)
0x02    25×N  File entry records (25 bytes each)
...           Zero-padded to 0x10000
```

**Version/magic**: The first uint16 `{0x3D, 0x0A}` serves as both file count
hint (used by ScummVM for `reserve()`) and version magic (checked by DuneExtractor).

### File Entry (25 bytes)
```
Offset  Size  Field
+0x00   16    Filename (null-padded ASCII, may include "\" subdirectory paths)
+0x10   4     File size (int32 LE)
+0x14   4     File offset (int32 LE, absolute from archive start)
+0x18   1     Flag (unused in CD version, always 0x00)
```

Entry list terminates when `name[0] == 0x00`.

### Data Region (starts at 0x10000)

File data stored at offsets specified in the header entries. HSQ-compressed files
are auto-detected by the 6-byte header checksum (sum ≡ 0xAB mod 256).

### Archive Contents (CD v3.7)

| Category | Count | Description |
|----------|-------|-------------|
| Voice files (VOC) | ~2300 | Character dialogue (PA\, PB\, etc. subdirs) |
| Sprite graphics | 133 | Portraits, backgrounds, UI |
| HNM video | 36 | Cutscenes, animations |
| HERAD music | 30 | Music (10 songs × HSQ/AGD/M32) |
| SAL scenes | 4 | Room layouts |
| LOP animations | 6 | Ambient loops |
| Game data | ~30 | BIN, MAP, CONDIT, DIALOGUE, COMMAND |
| x86 drivers | 10 | Hardware driver overlays |

### Repacking

The archive can be rebuilt from extracted files:

```bash
# Repack entire directory into DUNE.DAT
python3 tools/dat_decoder.py --repack gamedata/ -o DUNE.DAT

# Repack with specific file ordering from manifest
python3 tools/dat_decoder.py DUNE.DAT --manifest order.txt   # export ordering
python3 tools/dat_decoder.py --repack gamedata/ -o DUNE.DAT -m order.txt

# Replace single file (preserves all other files and ordering)
python3 tools/dat_decoder.py DUNE.DAT --replace COMMAND1.HSQ modified.HSQ -o NEW.DAT
```

Round-trip workflow: extract → modify → HSQ recompress → replace → verify.

Reference: `tools/dat_decoder.py`, ScummVM `archive.cpp`, OpenRakis `DuneExtractor.cs`

---

## DS Variable Map (Data Segment)

Key game state variables referenced by CONDIT/DIALOGUE bytecodes via DS offsets.
Base address: DS:0x1138. Full map in `lib/constants.py`.

Selected variables:
```
Offset  Name                 Size  Description
0x2A    GameStage            byte  Master story progression
0x1A    CharismaLevel        byte  Paul's charisma
0x44    GameElapsedTime      word  Day/hour packed
0x4D    SpiceLevel           word  Spice stockpile
0x49    ContactFlag          byte  Sietch contact status
0x1B    ArmyScore            byte  Military strength
0x1C    EcologyScore         byte  Ecology progress
0x57    WindtrapCount         byte  Windtrap installations
0x80    SietchStatusArray    array Per-sietch flags
```

---

## Tool Reference

| Tool | Formats | Description |
|------|---------|-------------|
| `tools/hsq_decompress.py` | HSQ | Decompress any HSQ file |
| `tools/save_editor.py` | DUNE*.SAV | Read/write save files |
| `tools/condit_decompiler.py` | CONDIT.HSQ | Decompile condition bytecodes |
| `tools/condit_recompiler.py` | CONDIT.HSQ | Recompile expressions to bytecodes |
| `tools/dialogue_decompiler.py` | DIALOGUE.HSQ | Decompile dialogue bytecodes |
| `tools/dialogue_browser.py` | CONDIT+DIALOGUE+PHRASE | Cross-reference dialogue pipeline |
| `tools/phrase_dumper.py` | PHRASE*.HSQ | Dump dialogue text strings |
| `tools/command_decoder.py` | COMMAND*.HSQ | Decode UI string tables |
| `tools/sprite_decoder.py` | 133 sprite HSQ files | Decode/export sprite graphics |
| `tools/map_decoder.py` | MAP.HSQ | Analyze world map terrain |
| `tools/sal_decoder.py` | *.SAL | Decode scene assembly layouts |
| `tools/bin_decoder.py` | *.BIN | Decode binary data files |
| `tools/hnm_decoder.py` | *.HNM | Decode HNM video + BMP/WAV export |
| `tools/dat_decoder.py` | DUNE.DAT | List/extract archive contents |
| `tools/lop_decoder.py` | *.LOP | Decode loop animations |
| `tools/herad_decoder.py` | HERAD music (HSQ/AGD/M32) | Decode all 3 variants + MIDI export |
| `tools/sound_decoder.py` | SN*.HSQ | Decode VOC sounds + WAV export |
| `tools/npc_smuggler_decoder.py` | DUNE*.SAV | Decode NPC/smuggler data |
| `tools/file_index.py` | All | Classify all 262 game files |
