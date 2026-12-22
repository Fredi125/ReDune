# Dune 1992 — VGA rendering overlays (`DN386.HSQ` / `DNVGA.HSQ`)

`DNCDPRG.EXE` (the published `OpenRakis/asm/cd/DNCDPRG.ASM`) is **loader + CONDIT
VM + HSQ decompressor only** — it has *no* VGA palette, framebuffer, globe or
sprite code (verified: zero `3C8h`/`3C9h`, zero `0A000h`). The actual rendering
lives in two HSQ-compressed real-mode overlays:

| Overlay | Role | Decompressed |
|---------|------|--------------|
| `DN386.HSQ` | 386 main VGA renderer | 15010 B |
| `DNVGA.HSQ` | generic-VGA twin (same structure, offsets shifted a few bytes) | 14998 B |

They are **pure rendering drivers**: a jump-table blit/fill/clear/scale ABI plus
palette and a couple of screen-effect routines. The higher-level *game logic*
(which cel to draw, the globe's longitude origin, scene scripting) lives in a
separate segment the project calls **"CS1"** (e.g. `calc_SAL_index@CS1:0x5E4F`,
the globe caller `sub_1BA75` — offsets > 64 KB that fit neither DNCDPRG nor these
15 KB overlays), which has **not** been disassembled here.

Decompress + disassemble (objdump does 16-bit x86 faithfully — verified against
hand-decode):

```bash
python3 -c "import sys;sys.path.insert(0,'lib');from compression import hsq_decompress;\
open('/tmp/dn386.bin','wb').write(hsq_decompress(open('gamedata/DN386.HSQ','rb').read()))"
objdump -D -b binary -m i386 -M i8086,addr16,data16 \
  --start-address=0xSTART --stop-address=0xSTOP /tmp/dn386.bin
```

All addresses below are **file offsets into the decompressed `DN386.bin`**.

## ABI — the far jump table (46 slots of 3 bytes @ 0x0000)

The game keeps a far pointer per slot at **DS:0x38B5** (4 bytes each: the
offset `0x100 + 3n`, the segment filled in by
`load_driver_ax_with_vtable_at_si` @0xE57B with the driver's load segment −
0x10, so the driver runs at org 0x100; it loads 0x2E slots). Slot n is called
as `call [0x38B5 + 4n]`. Slots 20 and 34 are three `retf` bytes (stubs); the
others are `E9 rel16` jumps.

| # | Target | Role |
|---|--------|------|
| 0 | 0x0867 | mode-13h init (`int 10h`, AL=0x13) |
| 1 | 0x08D9 | get framebuffer params (AX=0xA000, CX=0xFA00=64000) |
| 2 | 0x08E2 | string find/install (utility, not graphics) |
| 3 | 0x16FC | save/restore box, 4-bit expand |
| 4 | 0x17B4 | restore page from 0xFA00 back-buffer (stride 0x140) |
| **5** | **0x0E2D** | **sprite blit — main entry** |
| **6** | **0x1315** | **clipped sprite draw** |
| 7 | 0x1ABD | 1-bpp mono/mask blit (cursor / shadow / glyphs) |
| 8 | 0x185F | block copy with clip rect |
| 9–10 | 0x17E1/0x17E3 | filled-rect / horizontal-line (`rep stos`) |
| 11,13,15 | 0x19E4 | clear page (0x3E80 dwords = 64000 B) |
| 12,14,16 | 0x19F5 | scaled blits (4 sub-pixel phases) |
| 17 | 0x1A91 | stretch blit (stride 0x280 = 2× vertical) |
| 18 | 0x1AAE | copy 0x2F80 dwords |
| 19 | 0x186F | dotted line (16-bit pattern, clipped) |
| 20 | — | `retf` stub |
| 21 | 0x0B14 | not traced |
| 22 | 0x229B | not traced |
| **23** | **0x1B8C** | **the globe, whole** (below; `GlobeDrawer.drawAll`) |
| **24** | **0x1BDD** | **the globe, one row** (CF once it's all drawn: 110 calls a pass) |
| 25 | 0x1B0E | not traced |
| 26 | 0x1B45 | not traced |
| 27 | 0x24A6 | screen transitions (below) |
| 28 | 0x0875 | not traced |
| **29** | **0x1E1E** | **the SEE DUNE MAP view** (below; `drawMapView`) |
| 30 | 0x30FC | a second effect dispatcher (`AX & 0xFE`, mod 0x1A, 13 routines @cs:0x31E2), not decoded |
| 31 | 0x1831 | not traced |
| 32 | 0x0A00 | write the pending palette (the DAC entries marked changed) |
| 33 | 0x0AEE | set the page base `cs:0x1A3` (see below) |
| 34 | — | `retf` stub |
| 35 | 0x0C5D | shrunk / mirrored sprites (`blitSprite`) |
| 36 | 0x38F5 | polygon spans: planar gradient + LFSR dither (rooms) |
| 37 | 0x3920 | not traced |
| 38 | 0x0940 | not traced |
| 39 | 0x09D1 | palette fade (followed by the HD overlay) |
| 40–45 | 0x09A4, 0x0968, 0x230C, 0x3630, 0x0B1B, 0x0976 | not traced |

Entry 7 draws text too: one glyph a call, ink in BL, the cell's paper in
BH, **BH = 0 leaves the cell as it is** (transparent text: the map's box,
the results). Entries 9/10 fill a rectangle with AL (the panel's frieze
elements with flag 0x40 are cleared to 0 that way, @0x17E1).

`0x0AF8` is the shared **coordinate → framebuffer-offset** helper used by almost
every primitive: clamps Y ≤ 199, computes `DI = y*320 + x + base` (`y*320` via
the `y·256 + y·64` shift trick); `base` at `cs:0x1A3` is set by `0x0AEE`
(`mov dx,0x140; mul dx`).

## Sprite blit (entry 0x0E2D) — validated against our codec

The blitter was checked line-by-line against `tools/sprite_decoder.py` /
`web/src/codecs/sprite.ts` and matches exactly:

- Sprite flags in the first word (`DI`): `0x6000`=h-flip, `0x4000`=v-flip,
  `0x2000`=decode-mode; `and ax,0x1FF` = 9-bit width.
- Row blitters `0x0B2D` (forward) / `0x0BB8` (mirrored, `std`) / `0x144B`
  (clipped): `lods al; or al,al; js` selects a **transparent-skip run** vs a
  **literal run** (header byte-1 bit 7 = compression flag); **two 4-bit pixels
  per byte** (`and dl,al` low nibble, `shr ah,4` high nibble); palette index
  **0 = transparent** (skip without writing); `add dh,al` applies the sprite's
  palette offset; end-of-row `add di,0x140` (320 stride).
- `0x1315` is the clipping front-end: clip bounds from `[bp+0..6]` (x0,x1,y0,y1),
  trims source/width/height, then enters the same blitter family.

**Conclusion:** the project's sprite codec is faithful to the engine. The
overlays contain **no per-sprite frame-cel sequence tables and no animation
timer** (no `int 1Ah`, no BDA-tick read) — the cel order + timing are owned by
the CS1 game-logic caller, which hands the blitter an explicit source pointer
each tick. `detectAnimations` (grouping same-size frames) therefore remains the
correct heuristic until CS1 is recovered.

## Globe / planet sphere-fill (0x1B8C)

**✓ Ported** (Dec 2026, `web/src/game/globeRender.ts`): entries 23, 24 and
29, instruction by instruction, checked pixel for pixel against the real
DN386 run in an x86 emulator (Unicorn): 303 cases (204 map views, 90 globes
incl. SEE RESULTS' colours, 9 tilts with the row-a-tick task), all
identical; 21 of them are kept as hashes in the tests ("Globe and map
screen"). Entry 23 is slot 23 of the table above (DS:0x3911, called
@0xB985), entry 24 slot 24 (DS:0x3915, @0xB9B2); an older note here called
it `gfx_vtable_func_29`, which is the map view (DS:0x3929, @0xB70F).

- **Geometry:** disc centred at **screen column 160, rows 79–80** (cursor seeds
  `0x6360` = 79·320+160 and `0x64A0` = 80·320+160), filled **symmetrically
  outward** (`std;stosb` left + `cld;stosb` right about col 160). Source pitch is
  **200 bytes per scanline** (`add 0xC8` per step) = the GLOBDATA latitude-block
  size; per-row half-width follows TABLAT (199·cos lat); radius constants
  `mov cx,0x58` (=88). Top hemisphere fills upward (row stride −320), bottom
  downward (+320), flipped at the equator marker.
- **Palette (verified @0x1D1E):**

  ```
  AL = src & 0x0F ;  AH = src & 0x30
  if (AH == 0x10 && AL < 8) AL += 0x0C
  AL += 0x10
  ```

  The planet disc is drawn in the fixed low palette **bank 0x10–0x1F** (a few
  shades reach 0x23 via the special case) — **not** the 0x80–0xBF colour-cycle
  band, and **not** a 256-level ramp. Its colours: ONMAP.HSQ's palette sets
  0x14–0x1F, nothing sets 0x10–0x13 (they keep the VGA's default greys);
  SEE RESULTS draws green and Fremen cells in the 0x20 band and the
  Harkonnens' in the 0x30 band, FRESK.HSQ's colours (`globePalette` in
  `web/src/game/globeScreen.ts`).
- **Rotation:** the caller's: DS:0x494C (the longitude × 398, `GlobeView`)
  turns a column after each whole pass (the frame task loc_0B9AE), the tilt
  ramp (0x8B77) follows the latitude. Entry 24 keeps its place (row, side)
  in the driver's own code segment between calls.

## The map view (entry 29 @0x1E1E)

36 map rows from the latitude 18 rows above the view's (DS:0x197E), 89
cells of each around its longitude (DS:0x197C), 4 pixels a cell shaded
towards the next cell, the three pixel rows between two map rows blended and
stretched by how much longer one row is than the other, the ends of the
rows near the poles masked with a dark rim (cs:0x8EF); 312×144 pixels at
(4,4) in 0x10 + the shade. It writes each row's centre column into
TABLAT's +4 word, the word the globe's rotation table uses too
(`recalculate_globe_rotation_table` @0xB9F6). `drawMapView` in
`web/src/game/globeRender.ts`.

## The spice density view (entry 42 @0x230C) and dotted lines (entry 19 @0x186F)

Entry 42 (di = width, cx = rows, dx/bl = x/y, bh = mode, si = the rows at
DS:0x4C60 200 a row, ax = the top row's latitude, bp = a 256-byte table):
each cell is table[field] when the cells to its right and below are the
same field, else 0x70 (the last of a row looks below only). In mode 0xFF
(TROOP OCCUPATION) a table entry other than 0x70 is a 2-bit pattern:
(entry & 3) + 0x71 is shown, and every entry is turned left by two bits
after each row. Rows from |latitude| 70 are cut in by cs:0x2334
(2, 4, 6, 8, 0x0B … 0x4B): zeros, then 0x1C 0x19 0x18 0x17 at the left and
0x17 0x18 0x19 0x1C at the right. With cs:0x1BD set (the grey display
mode) it also writes the palette (not ported). Entry 19 draws a line from
(dx, bx) to (di, cx) in al with a 16-bit pattern in bp: one bit rolled out
of the top a pixel, drawn when 1, inside the rectangle at si
(DS:0x276A). Level and upright lines (@0x18A2 / 0x18EE) run from their
left / top end with both ends drawn; the others (@0x1944) step from
(dx, bx) along the longer way, the error starting at half of it, the
first point left out and the last drawn (160 random lines checked). Entry 43 (@0x3630) xors 0x0F along a w × h outline kept
within 4…316 × 4…148 (the density window's drag outline and its legend
box). `densityRows`, `drawDensity`, `patternLine` in
`web/src/game/globeRender.ts`, `xorOutline` in `game/globeScreen.ts`;
checked against the driver in an x86 emulator (118 random cases).

## Globe caller — `sub_1BA75` lives in DNCDPRG.EXE ("CS1"), not a missing binary

The driver primitive above only *fills* the disc; the projection is set up by the
game logic. That logic is **`DNCDPRG.EXE` itself** — the project's "CS1" segment
is the same EXE, just disassembled completely in `asm/cd/DNCDPRG_RECENT.ASM`
(base `0x10000`; the older `asm/cd/DNCDPRG.ASM` was truncated at 64 KB, which is
why the SAL/globe/sprite code looked "missing"). A label `sub_1XXXX` there is at
EXE offset `0xXXXX`. (Independent corroboration: `madmoose/dune-disassembly`'s
`DNCDPRG.map`, same `0000:XXXX` seg:offset convention as "CS1:".)

`globe_draw_screen` (`sub_1B8A7`) decompresses `GLOBDATA.HSQ` (resource 0x92),
reads the orientation, and calls `globe_setup_projection` (`sub_1BA75` @0xBA75):

- **Orientation** = a 2-word struct: longitude `ds:0x197C`, latitude `ds:0x197E`.
  The player moves the view with `add ds:0x197C,ax` / `add ds:0x197E,ax`.
- **Longitude** (DX): `dx * 0x18E` (398), high word → `0x494C` (projection scale).
- **Latitude** (BX): clamped to ±0x62 (98) → `0x2460`, then folded into a
  **196-entry (0xC4 = 2·98) triangle ramp** at `0x8B77` (the per-scanline
  gradient the fill consumes).
- **Fly-to-target transition** (`sub_1BA9E`): steps longitude in ±0x20 (32) and
  latitude in ±0x18 (24) chunks per frame.
- **Sphere projection tables** `word_23DFA` / `word_23DFC` @0x23DFA, indexed `<<3`
  by latitude (`sub_1BAF2`).

So the globe's **longitude origin/rotation** = the `0x197C`/`0x197E` struct
driven by input (the open item is resolved); only the literal RGB of palette
bank 0x10–0x1F remains runtime data. Captured in `lib/constants.py` (`GLOBE_*`,
and `CS1_FUNCTIONS` globe entries) and applied in `web/src/codecs/map.ts`.

**Also revises an earlier note:** DNCDPRG.EXE is *not* render-free — it holds the
gfx orchestration (`set_a000_as_frame_buffer`, `draw_sprite` @0xC22F, a gfx
vtable incl. `pal2→pal1` palette copy, scene-sequence loaders) that *drives* the
DN386/DNVGA primitives. Only the low-level blit/fill/palette loops are in the
overlays; the callers are in the EXE.

## Palette colour-cycling (0x0AC4) — verified in both overlays

`mov si,0x73F` (palette work buffer) → `rep movsw` (0x5E words) rotates the band
one slot with wrap, then `mov bx,0x80; mov cx,0x40` (start 0x80, count 64) →
DAC writer at `0x0A50` (`mov dx,0x3C8` @0x0A6C, 6-bit RGB triplets, optional
grayscale-blend path gated on `cs:0x1BD`). This is the single hardcoded cycle
band: **DAC indices 0x80–0xBF (64 colours)**, one slot/frame. Exposed as
`ENGINE_CYCLE_RANGE` in `web/src/codecs/palette.ts`. (The globe does **not** use
this band; it animates some other element, e.g. the star/space backdrop.)

## Screen-effect animations (not sprite cels)

Two genuine internal phase counters exist (in both overlays), driving full-screen
effects rather than character animation:

- **Wipe/transition @0x2C42** (counter `cs:0x24FA`): `incw` per call, count ×6
  scanlines/frame, paired with the **double-buffer page-flip @0x2447**
  (`xchg cs:0x24F4, cs:0x24F6`). It scrolls: the old page moves by one or two
  rows a step while the new one comes in behind it.

### Screen transitions (the game's `transition`, DNCDPRG @0xC108)

The game draws the next screen into the back buffer, then calls
`transition` with an effect number in AL; it reaches the driver through a far
entry that jumps to **@0x24A6**. That stores the source (back buffer) and
target segments at `cs:0x24F4/24F6/24F8`, sets CX = 0x98 (152 rows, the room
area), takes `AX & 0xFE` modulo 0x3E and jumps through the **31-entry effect
table @0x2468** (code offsets there are file offset + 0x100, like every
`cs:` data reference in this file).

| Effect (AL) | Routine | What it does |
|-------------|---------|--------------|
| 0x10 | 0x2CB4 | **room change**: the dissolve below, over the room's 152 rows |
| 0x34 | 0x2CB1 | the same dissolve over all 200 rows |
| 0x28 | 0x2E90 | **mosaic** 2×2, 2×2, 2×2, palette, 2×2 (Paul's visions, below) |
| 0x26 | 0x2E78 | mosaic 2×2, 4×4, palette, 4×4, 2×2 (Paul's visions) |
| 0x06 | 0x2E44 | mosaic 2×2, 4×4, 8×8, palette, 8×8, 4×4, 2×2 |
| 0x2E | 0x2E62 | mosaic 8×8, 8×8, 8×8, 4×4, 4×4, 2×2, 2×2 (no palette step) |
| 0x08, 0x3C | 0x28F7, 0x28F2 | pixel-by-pixel fizzle in an LFSR order (0x08: the comm room's messages; 0x3C: after the collapse video, `loc_00E77`) |
| 0x36, 0x38 | 0x24E7, 0x256F | palette fades (the Water of Life, DNCDPRG @0x2CFF / @0x2D10) |
| 0x3A | 0x25ED | palette swap, then the whole picture copied (after `loc_015A8`) |
| 0x22 | 0x2C35 | page-flip scroll wipe (DNCDPRG @0x1527) |
| 0x18 | 0x2BAA | vertical scroll with a band of colour 7 |
| 0x02 | 0x294A | block reveal (`ui_transition_to_map_interface`, DNCDPRG @0x5A50): 8×4 blocks in a square spiral from the middle, one side of it a tick, 74 ticks |
| 0x04 | 0x3025 | **the flip** (`loc_00EA6` / `loc_00EB9`: Paul's mirror, so every save and load): the old picture squeezed to its middle row in 8 steps, black, the new one opened the same way (below) |
| 0x0E | 0x29B3 | page turn (the book): on for DX ≥ 0, back for DX < 0; 58 steps of 3 ticks (below) |
| 0x00 | 0x2BAC → 0x2BE6 | the globe opens (DX = 0xFFFF): the picture moves up 8 rows every 6 ticks, 152 rows, a band of colour 7 behind it and the next picture under that |

When `transition` returns, the game copies the back buffer to the screen
whole (`gfx_copy_whole_framebuf_to_screen` @0xC12A), so every effect ends on
the clean picture.

**The dissolve (@0x2CB1).** 16 passes write colour 0 to one pixel of every
4×4 square (every 4th byte of every 4th row, `add di,3` / `add di,0x500`),
in the order of the table **@0x2EC8**: offsets
`321, 960, 643, 2, 320, 962, 0, 641, 3, 961, 322, 963, 642, 1, 323, 640`
(= `y·320 + x` within the square), waiting 3 timer ticks a pass (@0x2431).
Then @0x2CE8 applies the pending palette (@0xA00: the DAC entries marked
changed since the last write) and runs the same 16 passes copying from the
back buffer. A variant @0x2D1D copies straight over the old picture and
applies the palette after pass 8. The HD overlay recognises a room part-way
through these (`transitionMatch`, `web/src/game/hdOverlay.ts`).

The game only dissolves when the kind of palette changes (DNCDPRG
`loc_02DFB` @0x2E29: DS:0x46DF against DS:0x46E0, swapped). Indoors to
indoors is an instant copy; going between a room and a view lit by the sky
(outside, the desert on foot, the balcony, the garden) dissolves, with the
sky's light set in the middle. That light is the hour's
(`skyPaletteId`), so after hours indoors a view comes back in a light the
overlay hasn't seen it in. `revealedLight` / `findRoomLit`
(`web/src/game/hdSky.ts`) find it from the pixels drawn so far (voted per
palette index, black left out), relight the sky plates and follow the
dissolve from its first pass. The match also says which of the 16 phases
(or which wipe blocks) are drawn, and the figures and parked vehicles are
looked for on those pixels only, so their HD versions dissolve with the
room (`drawnTest`, `findCharacters` / `findVehicles` with a drawn test).

**The flip (@0x3025).** Eight steps down, eight up (the palette between
them), each drawn whole by @0x3062: from the middle (rows 75 and 76)
outwards it copies `run` rows, leaves out `skip`, and so on; the rest of the
152 rows is black. The table @0x2FE5 (`run, skip`): `17,1  7,1  4,1  2,1  3,2
4,5  1,2  1,5`, so the picture is 95, 88, 80, 67, 61, 47, 34 and 17 % high.

**In place, no black.** 0x02 (the map) writes the new palette first, then
blocks from the middle outwards; 0x08 / 0x3C change pixels one by one.

**Pixel by pixel (@0x28F2 / @0x28F7).** A 15-bit shift register (CX from 1;
`shr`, and `xor ch, 0x44` when a bit falls out) names the pixels: each turn
copies pixel CX and, when it's still in the room's rows, CX + 0x7FFF (the
`add si, 0x7FFE` @0x2917 comes after a `movsb`). 0x50 turns a tick for 0x3C (410
ticks), 0x96 for 0x08 (219); pixel 0 comes last.

**The page (@0x29B3).** The page is first laid out as its own back (@0x2B34):
columns from the right as rows of 200, bottom to top, colours 0x60 / 0x61 two
higher (the paper a little lighter), the paper copied over where Paul's head
stands up (@0x2B91). Then the fold, a 45° line, goes 8 pixels a step from the
lower right corner to the left edge: @0x2A8E shows the next page where it has
passed, @0x2A38 draws the curl, a triangle of the back. Turning back runs the
line the other way (@0x2AE4).

**The rings (@0x2646).** A second table (@0x30E2, file offset) holds effects
drawn over the picture as it stands, for `room_frame_task` (DNCDPRG @0xC0B6,
room 4 of any place of kind < 0x20): 0x0C is ring k = 1…65 on a sietch's
pool, an ellipse with half axes 8k and k round (176, 91), its upper half
half as high, drawn (@0x27CE, a midpoint walk) in 4×4 blocks that take the
colour of their corner pixel; rows 71–148 only, no block over a colour below
0x80 or taking one from 0xF0 up. 0x0A (@0x3405) moves the vision (VIS.HSQ)
every 6 ticks: colours 0x80–0xBF go round and a wave of 116 rows (the table
@0x338C, up to 5 pixels aside) runs down rows 0–0x93. 6 (@0x37E4) opens a
box in 15 XORed outlines of 3 ticks from a point, 8 closes it. 0x18 (@0x327E)
opens the menu panel.

**What the overlay does with them** (`web/src/game/hdFrames.ts`,
`hdTransitions.ts`; the geometry is checked against the real driver run in an
x86 emulator: all 16 flip steps, all 65 rings). A frame mid-change is part one
picture, part another, so the last picture that stood still is kept: a pixel
that still has its colour still shows the old HD picture (the renderer copies
what it last drew, people and all: `OldLayer`), and the pixels that changed
say which room is coming. The flip squeezes both (`squash`), the pool's
blocks are taken off the frame and a smooth ring runs over the HD picture
(`ring`).

**The mosaics** (stages @0x2EB2 2×2, @0x2EEA 4×4, @0x2F22 8×8; drawers
@0x2FBA, @0x2F82, @0x2F38). A pass fills the room's 152 rows with N×N
blocks, each the colour of one back-buffer pixel at the same offset in
every block (`lods`, `add si,N−1`), block row by block row, top to bottom.
A stage runs passes for 36 ticks of the game's clock (DS:0xCE7A, passed in
BP; `cmp ax,0x24` @0x2F7D), the offset moving on each pass through its
table, cyclically: 2×2 @0x2EA8 `[0, 0x141, 1, 0x140]`, 4×4 @0x2EC8 (the
dissolve's table), 8×8 @0x2F00 `[0x3C3, 0x640, 0x505, 0x284, 0x3C0, 0x644,
0x280, 0x503, 0x285, 0x643, 0x3C4, 0x645, 0x504, 0x283, 0x3C5, 0x502]`
(`y·320 + x`). "palette" in the table is the pending-palette write @0xA00.

The visions: `loc_02B2A` (DNCDPRG) runs on the walking menu (BP 0x1F0E)
while news waits to be told from afar (DS:0x1190), from chapter 0x14 on.
Ticks since DS:0xDC5A: 0x32–0x95 → effect 0x28, 0xFA–0x15D → 0x26, from
0x1C2 the news is told (`loc_02BD2`). Each time it first copies the back
buffer to the screen and calls `transition` with BP = 0x0F66 (draws
nothing), so the room is the same before and after. The HD overlay
(`mosaicMatch`, `web/src/game/hdOverlay.ts`) finds the pass in each 8-row
band of the frame against the last plain frame of the room (a frame can
catch the driver part-way down), and the renderer reads the HD picture, the
figures and the mask at each block's pixel, so the picture blurs block for
block with the game. The last pulse is another effect: `loc_02C92` goes from
the room to the vision (VIS.HSQ, resource 0x23, and a face over it) with
0x06, and `loc_0189A` back with 0x06; coming back there's no plain frame of
the room to compare with, so the one from before the vision is used, or the
empty rooms (`HdFrames.mosaicIn`).

**The ornithopter's take-off and landing** aren't effects: loc_047FB draws a
pose every 20 ticks over the place's view (ORNYTK.HSQ; engine side in
`web/src/game/ornyFlight.ts`).
- **Looping scroll @0x3408** (counter `cs:0x3501`): increments and wraps at a
  caller-supplied limit; runs a short RET-terminated row micro-program — a cyclic
  background-scroll effect.

Both take their parameters from the caller; neither is a frame-sequence table.
