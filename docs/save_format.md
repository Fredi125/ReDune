# Dune 1992 Save File Format (CD v3.7)

## Overview

A save (`DUNE*.SAV`, ~10 KB) is the game's memory written out by
`create_save_in_memory` (@0xB427) and `create_save_cl` (@0xB389) of
DNCDPRG.EXE, run-length compressed by `compress_sav` (@0xB4EA). Decoded it is
a 6-byte header followed by a 0x567A-byte memory image (22,144 bytes in all).

All offsets below are into the **decoded** data (0-indexed, header included),
as `lib.compression.sav_decode` / `savDecode` (TS) return it.

> **Note**: DuneEdit2 uses 1-indexed offsets. Subtract 1 to convert to our 0-indexed system.

> **Corrected Dec 2026.** Earlier versions of these notes (and of ReDune's
> tools) read the globals one byte early (GameStage at 0x4448, the time at
> 0x5592, characters at 0x53F4) and wrote saves whose header the game
> misreads (the old encoder escaped the header's own 0xF7). Both are fixed:
> the codec below re-encodes every sample save byte for byte, and saves
> written by the old editor are repaired when they are opened.

## The file

```
[time:2]          the game time, DS:2 (create_save_cl)
[escape:1]        0xF7
[last run:1]      length of the stream's last run
[len:2]           4 + the stream's length (so 2 + len = file size)
[stream]          the memory image: a run of 3+ equal bytes, or any run of
                  0xF7, is `F7 count value`; one or two other bytes are
                  written as they are (decompress_sav @0xB4BB reads it back)
```

## The memory image

| Image offset | Decoded offset | Size | Contents |
|---|---|---|---|
| 0x0000 | 0x0006 | 0x317F | the map's bits 0x30, 4 cells a byte (below) |
| 0x317F | 0x3185 | 0x00A2 | CS:0x00AA |
| 0x3221 | 0x3227 | 0x11F8 | **DS:0xAA76**, the live DIALOGUE table (a line's byte 0 bit 7 = already said) |
| 0x4419 | 0x441F | 0x1261 | **DS:0x0000**, the game's variables |

The map bits keep each MAP.HSQ cell's bits 0x30 (0x10 green, 0x20 held by
the Fremen, 0x30 by the Harkonnens), two bits a cell, four cells a byte,
the first cell in the top two bits (`create_save_in_memory` @0xB427 packs
them, `restore_from_save_memory` @0xB473 puts them back over the map);
0x317F × 4 covers the 0xC5F9 cells. SEE RESULTS counts them (the areas
held), and its globe shows them.

So **DS:x is at 0x441F + x** and DS:0xAA76 + x at 0x3227 + x. The CONDIT
variables (`01 XX` = byte DS:XX, word vars DS:XX) are read straight from there.

## Offset map

```
Offset    Size    Field
--------  ------  --------------------------------------------------
0x0006    0x317F  Map bits 0x30 per cell (green / Fremen / Harkonnen), 4 cells a byte
0x3227    0x11F8  DIALOGUE table (DS:0xAA76): word k = address of entry k's lines
0x441F    0x1261  DS:0x0000 …
0x4421    2       DS:0x02  game time: hour = t & 15, day = (t + 3) >> 4
0x4423    2       DS:0x04  where you are: low = room (1-based), high = place kind
0x4425    2       DS:0x06  low = 0x80 inside a place, high = location number
0x442F    2       DS:0x10  characters following you (bit = id)
0x4431    2       DS:0x12  characters in your room (bit = id)
0x4446    1       DS:0x27  Number of Rallied Troops
0x4448    1       DS:0x29  Charisma (GUI shows value / 2; increase_charisma_by_al @0x6F78)
0x4449    1       DS:0x2A  ★ GameStage ★ (0x00-0xC8, master progression)
0x44BF    2       DS:0xA0  Spice stockpile (uint16 LE, ×10 = displayed kg)
0x451F    28×n    DS:0xE4 + 28n  location n (1 = 0x451F + 0 … ; list ends at word 0x00FF)
                    +0 region, +1 subregion (the name), +2/+4 map position,
                    +8 kind (appearance), +0x0A status (0x10 = visited)
                    (the "sietch block" at 0x451E is the same, documented 1 byte early)
0x4CC9    1836    DS:0x8AA  Troop block: 68 × 27 bytes (below)
0x53F7    16×16   DS:0xFD8  the 16 characters
0x54F6    ???     Smuggler data (not re-checked)
0x5594    1       Contact Distance (uint8, not re-checked)
```

## Characters (DS:0xFD8, 16 × 16 bytes)

| Byte | Field |
|---|---|
| +0 | room (1-based) — bytes 0-3 are where they are, in the same form as DS:4 / DS:6 |
| +1 | the place's kind |
| +2 | 0x80 when inside a place |
| +3 | location number |
| +4 | word pointer |
| +0x0E | **id**: 0 Leto, 1 Jessica, 2 Thufir, 3 Duncan, 4 Gurney, 5 Stilgar, 6 Kynes, 7 Chani, 8 Harah, 9 Baron, 10 Feyd, 11 Emperor, 12 Harkonnen captain, 13 Smuggler, 14 Fremen chief, 15 Fremen troop leader |
| +0x0F | flags: 0x40 = follows you (walking moves them with you, loc_040C3 @0x40C3) |

A character is in your room when bytes 0-3 equal DS:4 / DS:6 (loc_03093
@0x3093). Their dialogue is DIALOGUE entries id×8 … id×8+7, their pictures
PERS.HSQ sprites 2·id and 2·id+1.

## DateTime Encoding

```
GameElapsedTime (uint16 LE, DS:2, decoded offset 0x4421; also the file's first word):
  hour = value & 0xF              (16 hours a day)
  day  = (value + 3) >> 4         (the day the game shows; a day starts at hour 13)
```

Source: Cryogenic `TimeCode.cs`, DNCDPRG.EXE `sub_1AD1` / `sub_1AE0`

## GameStage Values

| Value | Name | Description |
|-------|------|-------------|
| 0x00 | Start | Intro sequence |
| 0x01 | MetGurney | Met Gurney Halleck |
| 0x04 | FindProspectors | Tasked to find spice prospectors |
| 0x08 | ProspectorsFound | Located prospector sietches |
| 0x0C | FoundComms | Found communications equipment |
| 0x10 | FoundHarvester | Located harvester |
| 0x14 | PostHarvester | After harvester acquisition |
| 0x18 | EcologyIntro | Introduced to ecology |
| 0x1C | WaterDiscovery | Discovered water sources |
| 0x20 | MidGame | Mid-game phase |
| 0x24 | SietchTuek | Sietch Tuek events |
| 0x28 | PreStilgar | Before meeting Stilgar |
| 0x2C | TakeStilgar | Taking Stilgar's sietch |
| 0x30 | PostStilgar | After Stilgar events |
| 0x35 | LetoLeft | Duke Leto departed |
| 0x38 | HarkonnenPush | Harkonnen offensive |
| 0x3C | Resistance | Fremen resistance phase |
| 0x40 | CounterAttack | Counter-attack phase |
| 0x48 | PreWorm | Before worm riding |
| 0x4F | CanWormRide | Worm riding unlocked |
| 0x50 | RodeWorm | First worm ride completed |
| 0x58 | ArmyBuilding | Building the army |
| 0x60 | FindChani | Finding Chani |
| 0x64 | ChaniKidnapped | Chani kidnapped event |
| 0x68 | ChaniReturned | Chani returned |
| 0xC8 | Ending | Victory / end game |

## Troop Record (27 bytes)

68 records at DS:0x8AA (save offset 0x4CC9; older notes and the old Save
editor used 0x4CC8, one byte early). Layout from the Swift rebuild
(swift-dune `Troop.swift`), checked against the sample saves: every troop in
a location's chain points back at it, and the totals below match the saved
DS:0xAA / DS:0xAC. (An older layout here had the population as a word at
+0x0C; that was wrong, and the Save editor used it until Dec 2026, so a
troop edited with it then may have damaged bytes: its counters or flags.)
Edited with `tools/save_editor.py --troops / --set-troop` and the web Save
editor's TROOPS tab.

```
Offset  Size  Field
------  ----  -----
+0x00   1     Troop ID (1..68; 0 ends the table)
+0x01   1     Next troop at the same location (0 = none); the location's +9 is the first
+0x02   1     Position around the location
+0x03   1     Occupation: bit 0x80 = not working for you yet, 0x40 = moving,
              0x20 = not counted in the totals; the low bits the job (below)
+0x04   2     The location: the DS address of its record
+0x06   2+2   Map position
+0x0A   2     Time it joined you
+0x0C   2+2   This job's two counters (spice: the harvest rate and total)
+0x10   2     Flags: bit 0x80 = a Harkonnen troop
+0x12   2     Dissatisfaction and what it has to say
+0x14   1     Day it joined you
+0x15   1     Motivation
+0x16   1     Spice skill
+0x17   1     Army skill
+0x18   1     Ecology skill
+0x19   1     Equipment held (bits below)
+0x1A   1     Population
```

The results screen's totals (refreshResultsPopulations in swift-dune):
DS:0xAA = your troops' populations (occupation bit 0x80 clear, not
Harkonnen), DS:0xAC = the Harkonnen's (flags bit 0x80); troops with
occupation bit 0x20 are skipped. Read with `web/src/engine/troops.ts`.

### Jobs (occupation & 0x0F)

Bits 2–3 are the speciality (0 spice, 4 army, 8 ecology), bits 0–1 the task:
the game's change-job handlers set 1 (@0x6A2B / @0x6A45), 2 = attack
(@0x6A2F), 3 = search for equipment (@0x6A33) on top of the speciality
(@0x6A71 spice, @0x6A83 army, @0x6A87 ecology), and dispatch on the result
@0x6C15. The names are COMMAND1 strings 35–46.

| Value | Job |
|-------|-----|
| 0 | Spice Mining |
| 1 | Spice Prospecting |
| 2 | Awaiting orders |
| 3 | Search for Equipment |
| 4 | Military Training |
| 5 | Espionage |
| 6 | Attacks |
| 7 | Search for Equipment |
| 8 | Irrigation & Tree Care |
| 9 | Wind-trap Assembly |
| 10 | Bulb growing |
| 11 | Search for Equipment |
| 12 | (Harkonnen troops: occupation 0x8C) |

### Equipment bits (+0x19)

From the bits the game tests when you take what a troop holds (loc_07F27):

| Bit | Equipment |
|-----|-----------|
| 0x80 | Harvesters |
| 0x40 | Ornithopters |
| 0x20 | Krysknives |
| 0x10 | Laser Guns |
| 0x08 | Weirding Modules |
| 0x04 | Atomics |
| 0x02 | Bulbs |

## Sietch Record (28 bytes)

70 records starting at offset 0x451E. Names are composed from COMMAND1.HSQ
string table: region indexes first names (strings 0-11), subregion indexes
second names (strings 12-22). Subregion 1-2 = faction suffix (Atreides/
Harkonnen), 3-11 = hyphenated sietch names (Tabr through Pyort).

> **Note**: The Tox/DuneEdit2 field offsets use 1-indexed byte numbering
> within the record. All offsets below are **0-indexed** (our convention).

```
Offset  Size  Field
------  ----  -----
+0x00   1     Byte0 (unknown; mostly 0x00, purpose TBD)
+0x01   1     Region (first name, 1-indexed: 1=Arrakeen..12=Celimyn)
+0x02   1     Subregion (second name: 1=(Atreides), 2=(Harkonnen), 3=Tabr..11=Pyort)
+0x03   1     GPS coordinate byte 1
+0x04   1     GPS coordinate byte 2
+0x05   1     GPS coordinate byte 3 (with +0x06 forms int16 Y)
+0x06   1     Coordinate sign (0x00=south or 0xFF=north hemisphere only)
+0x07   1     Screen position X
+0x08   1     Screen position Y
+0x09   1     ★ Appearance byte ★ (selects SAL file + sprite set; see below)
+0x0A   1     Housed troop ID (0-67; 0 = no troop)
+0x0B   1     ★ Status bitfield ★ (see below)
+0x0C   1     GameStage discovery threshold: spotted from the air once it's ≤ GameStage
              (loc_04101); 0 once found (loc_0425B). 0xFF = never by stage: only a
              chapter's list can find it (palaces, fortresses, Celimyn-Harg at 0x48);
              Celimyn-Tuek (record 69) is in no list, so the game never finds it
              (ours makes it the old testing station: +0x09 = 0x1F, what was
              done there in the 0x68 spare bytes DS:0xBC06, docs/engine.md)
+0x0D   1     Reserved (always 0)
+0x0E   1     Reserved (always 0)
+0x0F   1     Reserved (always 0)
+0x10   1     Reserved (always 0)
+0x11   1     Spice field ID (1-76, unique per sietch)
+0x12   1     Spice amount (stockpile at sietch, 0-138)
+0x13   1     Spice density (mining yield, 0-250)
+0x14   1     Unknown8 (mostly 0; possibly ecology/battle counter)
+0x15   1     Harvesters (equipment count, 0-2)
+0x16   1     Ornithopters (equipment count, 0-3)
+0x17   1     Knives (equipment count, 0-5)
+0x18   1     Laser guns (equipment count, 0-3)
+0x19   1     Weirding modules (equipment count, 0-3)
+0x1A   1     Atomics (equipment count, 0-3)
+0x1B   1     Bulbs (equipment count; all 0 in observed saves)
```

### Status Bitfield (+0x0B)

| Bit | Meaning |
|-----|---------|
| 0x01 | Vegetation present (prevents spice mining) |
| 0x02 | In battle |
| 0x10 | Inventory visible to player |
| 0x20 | Wind-trap constructed |
| 0x40 | Area prospected for spice |
| 0x80 | Not yet discovered (inverted: 0 = discovered) |

Common combinations observed: 0x00 (visible), 0x10 (inventory only),
0x50 (inventory + prospected), 0x70 (inventory + windtrap + prospected),
0x80 (undiscovered), 0xA0 (windtrap + undiscovered = pre-built windtrap).

### Sietch Naming

Region byte (+0x01) is 1-indexed into COMMAND first names:

| Code | Name | Code | Name | Code | Name |
|------|------|------|------|------|------|
| 1 | Arrakeen | 5 | Oxtyn | 9 | Haga |
| 2 | Carthag | 6 | Tsympo | 10 | Cielago |
| 3 | Tuono | 7 | Bledan | 11 | Sihaya |
| 4 | Habbanya | 8 | Ergsun | 12 | Celimyn |

Subregion byte (+0x02) maps to second names:

| Code | Name | Code | Name |
|------|------|------|------|
| 1 | (Atreides) | 7 | Clam |
| 2 | (Harkonnen) | 8 | Tsymyn |
| 3 | Tabr | 9 | Siet |
| 4 | Timin | 10 | Pyons |
| 5 | Tuek | 11 | Pyort |
| 6 | Harg | | |

Format: Subregion 1-2 → "Region (Faction)", Subregion 3+ → "Region-Sub"

### Appearance Byte (+0x09) — Room Layout Selection

The appearance byte determines which SAL file (room layout) and which sprite
decoration set to load when the player enters a location. Decoded from the
`calc_SAL_index` function at CS1:0x5E4F (chained threshold comparison):

| Appearance Range | SAL File    | Resource | Decoration Sprites | Location Type |
|------------------|-------------|----------|-------------------|---------------|
| 0x00 - 0x1F     | SIET.SAL    | 0xA1     | MAP2.HSQ          | Fremen sietches (14 sections) |
| 0x20             | PALACE.SAL  | 0xA2     | MIRROR.HSQ        | Atreides Palace (15 sections) |
| 0x21 - 0x27     | VILG.SAL    | 0xA3     | DS0.HSQ           | Smuggler villages (11 sections) |
| 0x28 - 0x2F     | HARK.SAL    | 0xA4     | DS1.HSQ           | Harkonnen locations (8 sections) |
| 0x30+            | HARK.SAL    | 0xA4     | DS1.HSQ           | Clamped to Harkonnen |

An alternate sprite mode (DS:0x46EB bit 7) swaps decoration files to
VIL1-5.HSQ instead of the normal set above.
(For a village's outside view the close picture is VIL1–VIL6 by the
village's region, see `docs/file_formats.md`, room graph.)

The appearance byte does **not** directly select a section within the SAL file.
Section selection (which room/view to render) is handled separately by the
game's room navigation system. Each SAL section represents one room or view
within a location.

**SIET.SAL section roles** (from content analysis):
- Section 0: Character position overlay only (6 NPC placement slots)
- Sections 1-11: Full room layouts (cave interiors, 37-69 sprites each)
- Section 12: Wind-trap overlay (drawn when status bit 0x20 is set)
- Section 13: Vegetation overlay (drawn when status bit 0x01 is set)

**Observed appearance values** (CD v3.7 sample save, 70 locations):
- 0x00-0x0B: 40 regular sietches (12 visual variants, shared across locations)
- 0x0C-0x10: 5 late-game sietches (regions 10-12, rarer variants)
- 0x20: Atreides Palace only (Carthag)
- 0x21: 6 smuggler villages (all Pyons subregion=10)
- 0x28-0x2F: 21 Harkonnen-area locations (regions 1, 6, 7, 9)
- 0x30: Harkonnen Fortress only (Arrakeen)

### Equipment Counts (+0x15 to +0x1B)

Unlike troop equipment (which uses a bitfield), sietch equipment stores
**individual counts** per item type. Each byte is a count (typically 0-5).
