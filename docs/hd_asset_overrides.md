# HD asset overrides — design requirement for the browser game

**Requirement (from the project owner):** the browser version of Dune must let
any original image be swapped for a newer, higher-resolution one, such as a
repainted palace hall with its characters and an HD interface bar. This page
sets out what the engine has to provide for that to work. Stage 1 (the Game tab:
the original game in DOSBox with upscaling filters, from DUNE.DAT or from the
extracted files) is built, and it already swaps whole *original-format* files
without rebuilding DUNE.DAT. **HD pictures work at this stage** for every
room and every view from outside (recoloured for the time of day), by
matching frames; see §6. The rest of this page is not
built yet. It constrains the browser-port stages (js-dos shell → own emulator
core with replacement drivers → HD presentation → gradual logic port).

## 1. Stable asset IDs

An override has to name *what* it replaces in a form that survives across
versions. IDs come from the game's own structure, not from screen hashes:

| Asset | ID form | Where the engine decides it |
|-------|---------|-----------------------------|
| New place's room (rebuilt game) | `place/<folder>/<room>`, file `HD/PLACE/<folder>/ROOM<n>.PNG` | the place's layout, `WORLD/PLACES.JSON` |
| Room | `room/<SAL>/<section>`, e.g. `room/PALACE/0x21` (illustrative) | `draw_SAL` @0x13B59 (section byte: high nibble = furniture sheet, low nibble = sub-chunk) |
| Scene backdrop | `scene/<file>`, e.g. `scene/MIRROR#2` | decoration HSQ chosen by `calc_SAL_index` @0x5E4F |
| Sprite / cel | `sprite/<file>#<index>` | `draw_sprite` @0xC22F |
| Character | `npc/<id>` (+ `#<cel>` for talking frames) | PERS / COMM talking head (`sub_127B6`) |
| Video frame | `video/<HNM>#<frame>` | HNM player |
| UI chrome | `ui/<element>`, e.g. `ui/bar`, `ui/compass` | fixed screen layout |
| Font | `font/DNCHAR` | text renderer |

The decoders in `web/src/codecs/` already produce these identities (SAL file and
section, sprite index, HNM frame), so the Studio can export a template pack
right away: every original image at its ID, ready to be painted over.

## 2. Layered replacement

The engine draws a room in layers: backdrop, polygon fills, furniture sprites,
then characters (NPC slot 0). A painted image like the HD hall bakes several of
these together. Each override therefore says which layers it **replaces**, and
the engine skips those layers:

```json
{
  "id": "room/PALACE/0x21",
  "image": "palace_hall_hd.webp",
  "replaces": ["backdrop", "polygons", "furniture", "npcs"],
  "frame": { "x": 0, "y": 0, "w": 320, "h": 152 }
}
```

- A backdrop-only repaint uses `"replaces": ["backdrop", "polygons",
  "furniture"]`, and characters keep coming from their own (possibly HD) sprites.
  This is the most flexible option, because who stands in a room depends on the
  story (GameStage, the NPC roster).
- A fully baked image (characters included) should come with **conditions**,
  so it only shows when those characters are actually present (see §4).
  Otherwise the engine falls back to layered drawing.

## 3. Text and interface stay live

The HD bar in the reference image shows menu entries ("GUARDA LA MAPPA DUNE",
"JESSICA", "DUNCAN IDAHO", …). Those entries change with the conversation and
the language, so they must **never be baked into an image**:

- `ui/bar` replaces only the frame art. The engine draws the text on top with an
  HD font, in the player's language (the PHRASE/COMMAND tables already decode).
- Compass arrows, the clock and the spice counter are separate `ui/*` elements
  with their own states (normal / hover / pressed).

## 4. Coordinates, aspect ratio and conditions

- **Logic stays in original coordinates.** Each override declares where the
  original 320×152 (room) or 320×200 (screen) frame sits inside it (`frame`).
  Clicks map back through that rectangle, so hotspots and dialogue targets keep
  working at any resolution, widescreen included. Extra width outside the frame
  is decorative.
- **Conditions** select variants: `when: { stage: ">=0x50", hour: "6-18",
  npcsPresent: ["jessica"] }`. The first matching variant wins, and the
  unconditioned entry is the fallback.
- **Palette effects.** The engine cycles DAC 0x80–0xBF every frame and fades the
  palette between scenes. An HD image cannot be palette-cycled, so an override
  either ships its own animation (a short loop or shader mask) or opts out. A
  fade becomes an opacity/colour ramp in the compositor.

## 5. Fallback and packs

- Any ID without an override draws the original art through a chosen upscale
  filter (nearest, xBR-style, or an AI-upscaled pack the player generates from
  **their own** game files). The game must always run with zero overrides.
- Overrides live in **packs**: a folder or zip with `pack.json` plus images.
  Several packs can stack with a priority order, and a Studio toggle shows
  original vs HD side by side.
- **Built today:** a pack is a game profile (`REDUNE-PROFILE.JSON` + files, see
  `packs/README.md`). The profile bar at the top of every tab loads one from the
  repo's `packs/` folder (served by the dev server), from a folder or from a
  shared `.zip`; `packs/remaster` holds the user's repaint. One profile is
  active at a time (no stacking yet). In the Game tab, the 🖼 HD on / off
  button, the button on the game screen and the `` ` `` key switch between the
  pictures and the original graphics at any time.
- Packs are user content. The repo ships the format and tools, never Cryo's
  art. (The repaint in `packs/remaster` is the user's own picture.)

## 6. How the engine learns what is on screen

| Stage | How an override is matched |
|-------|-----------------------------|
| js-dos shell | **Built for rooms** (`web/src/game/hdOverlay.ts`): the emulator only hands over finished frames, so each 320×200 frame's room area is compared with our own render of the empty room, which is exact at the VGA DAC's 6-bit levels (checked against a real in-game frame: all 45,932 room pixels outside Leto, the cursor and the panel ornament agree). ~1,400 sample points decide which room is shown (score ≥ 0.7 to enter a room, ≥ 0.5 to stay in it). Room changes follow the game's own effects: a **palette fade** (DN386 @0x09D1 steps each DAC component by `trunc((target − cur) / stepsLeft)`, from black or from the last room's colours) is recognised because every palette index still shows one colour everywhere (a per-index majority vote); the **dissolve** the game uses for room changes (effects 0x10/0x34 → DN386 @0x2CB1: 16 passes to colour 0, the new palette @0xA00, then 16 passes of the new room, one pixel of every 4×4 square per pass in the order at @0x2EC8) and **wipes** are recognised part-way, from the first pass: every sample is either the room or "the other picture" (one fill colour, or unchanged since the previous frame), grouped by dissolve phase or by 40×19 block, with at most an eighth of the groups mixed. The picture then covers exactly the pixels drawn so far, so it dissolves in and out with the game's. The characters and the vehicles over it are looked for on those drawn pixels only (the match says which dissolve phases or wipe blocks are drawn: `drawnTest`), so their HD pictures and moved spots dissolve in and out with the room from the first pass instead of the game's own figures showing until the end (tests: all four figures of the conference room found from pass 1, no ghost in the empty room, ornithopters at passes 1, 2, 5 and 11). A still frame of a room sharing walls with this one is rejected (nothing moved), and the tests replay every palace room with four sheets through still/dissolve/wipe sequences without a false match. Each picture is uploaded to the GPU when the profile loads, not on first sight. Pixels that differ from the empty room (characters, cursor, highlights) stay the game's, with gaps of up to 2 px inside them closed (3×3 dilate then erode, so outlines stay exact and no ring of old room colour shows); the rest shows the picture, scaled to the 320×152 room area in the WebGL renderer. Cost ≈ 0.5 ms per frame. Pictures are profile files `HD/ROOM/<SAL>/0X<section byte>.PNG`, never put on the DOS drive. **Views from outside** (the 27 backdrops DS0–4, DP0–3, VIL1–6, DV1–4, DF1–4, DH0–3; a village's close view follows its region, VIL1 Arrakeen … VIL6 Sihaya) and the palace balcony take their colours from SKYDN.HSQ, one palette per light (`skyPaletteId(hour, day)`: daytime is palette 9 on all 8 days, mornings, sunsets and nights differ, 25 looks in all). They get **one picture per view**, `HD/VIEW/DS1@09.PNG` (the balcony: `HD/ROOM/PALACE/0X4B@09.PNG`), painted for the light in its name, and the Game tab recolours it to whatever the game shows (`web/src/game/hdSky.ts`): the colour each palette index shows now (a majority over the view), then around each original pixel the affine colour map from the view at the painted light to the view now (`now ≈ A·painted + b` over a 9×9 window, ridge least squares pulled towards a plain brightness change, via summed-area tables, ~8 ms on the CPU when the colours change). Each HD pixel goes through the map of where it is (bilinear between original pixels), so it is recoloured **by its colour**: sky-coloured paint takes the sky's change and rock-coloured paint the rock's even when the repaint is a few pixels off the original (a per-channel ratio, the first version, painted red/blue fringes along edges at night). The output shader applies it (`TINT_GLSL`, the map as three RGBA32F textures); the CPU twin (`tintPicture`) gives the Rooms tab its preview and the tests (recoloured to sunset, night or morning, an upscaled view lands within ~1.5 levels of 255 of the game's own, and the same 2 px off, with no fringes). More pictures of one view, for other lights, are keyframes: the closest one is used and recoloured the rest of the way. Views are recognised by the per-index vote in any light (all 736 view × light frames in the tests); once the game shows a light exactly, every sky-lit plate is recoloured for it, so the next view's dissolve is followed from its first pass. A view dissolved in under a light not seen yet (going out after hours indoors) is relit from the pixels drawn so far (`findRoomLit`), so it too is followed from the first pass. The game's **mosaics** (Paul's visions, DN386 effects 0x28 / 0x26, also 0x06 / 0x2E; docs/vga_overlays.md) are found per 8-row band against the last plain frame of the room (`mosaicMatch`), and the renderer reads the picture, the figures and the mask at each block's pixel, so the picture blurs with the game's. Limits: the fizzle (effects 0x08 / 0x3C) and the scroll wipes show the original while they run; rooms whose palette the game changes at runtime aren't matched; a picture covers the whole room, so furniture the story adds or removes later needs a conditional variant (§4). |
| Own emulator core | Hook the resource loader (file open + HSQ decompress) and the draw entry points named in §1 (`draw_SAL`, `draw_sprite`, HNM frame); the core then knows the ID of every layer it draws. A frame-hash fallback covers anything unhooked. |
| Logic port | **Built in the Play tab** (`web/src/game/playHd.ts`): IDs are native, the rebuilt renderer knows the room it draws (`room/<SAL>/0x<NN>`, `view/<backdrop>`), draws it once without characters and each character apart, so the picture is used whole and the characters are put at their spots (or drawn from their HD pictures) with no matching. The same profile files as the Game tab, plus `HD/PLACE/<folder>/ROOM<n>.PNG` for new places (`docs/engine.md`, HD pictures). |

**Characters in an HD room** (`web/src/game/hdChars.ts`, built for the js-dos
stage). The game draws each character as PERS.HSQ sprites `2·look` and
`2·look + 1` at one of the room's slots (the SAL section's sprite-0
placements, with their shrink and mirror flags), and furniture drawn after
the slot covers it. A repaint rarely keeps every table edge where it was, so
figures cut at the original table edge can look like they float. Each slot
of the room is a **spot** that can be moved, resized (around the figure's
feet) and cut by a line of the picture's own furniture:
`HD/ROOM/<SAL>/0X<NN>.JSON`, saved next to the picture by the Rooms tab
(👥 Characters in the picture: drag each figure into place over your
picture; changes stay a draft, kept per room, with ↶ Undo / ↷ Redo, until
💾 Save (Ctrl+S); ✕ Cancel goes back to what's saved; "↺ all back" + Save
removes the file):

```json
{ "redune": "character spots", "version": 1, "room": "room/PALACE/0x26",
  "spots": { "160,69,19": { "dx": 1.5, "dy": -10, "scale": 1.2, "cut": 88, "tilt": 0 } } }
```

Spots are keyed `x,y,flags` (the slot), in room pixels (fractions allowed),
`cut` = the room row (after the move) below which the figure is hidden at its
box's left edge, `tilt` = how much lower the line is at the right edge.
Spots left where the game puts them aren't written. In a room with a spots
file, every frame is searched for the figures (each look at each slot,
stamped with only the pixels the game shows of it there, matched at 6-bit
levels, or within one level while the room fades; at least 60 % of a stamp
must show, at most one figure per slot; the same look can be found at
several slots, two troop leaders in brown or three Fremen in green, as long
as a figure's shown pixels aren't mostly another's already found,
`CHAR_OVERLAP` = 30 %). Views from outside have slots too: those of the
room 1 drawn on them (`viewSlotSource`: a village's smuggler at VILG.SAL
section 0, the men in front of a sietch at SIET.SAL 0, of a fortress at
HARK.SAL 0–3 by type, of a type 0x30 place at 4), used for the characters'
HD pictures (no spots file for views). The found figures'
pixels show the picture (mask 0) and go to the renderer in a 320×152
figure-index texture; the output shader draws each figure at its spot
(up to 16, in the game's drawing order) under the game's own foreground,
so the cursor stays on top. Clicking still uses the game's own (original)
positions, which a few pixels' move doesn't change much.

**HD pictures of the characters** (`HD/CHAR/0X<look>.PNG`, also JPG/WEBP;
Rooms tab 👥 → 🖼 HD pictures of the characters). One picture per **look**,
the sprite pair a character is drawn with: looks 0x00–0x0D are characters
0–13 standing (the look is the character id); the Fremen chief (14) and the
troop leaders (15, and the 2nd, 3rd… seated: the game's ids 0x10…) are
drawn by their troop, look 0x0E + troop id % 3 (loc_09123): 0x0E blue,
0x0F brown, **0x10 green** (PERS 0x20/0x21; his robe is drawn in
0xD7–0xDF, which only the sietch caves' SIET1.HSQ sets, so its template and
thumbnail take those colours, `LOOK_SHEET`); 0x11 is Gurney lying down
(stages 0x15–0x1F) and 0x12 the Harkonnen captain in chains. The picture
covers the look's whole sprite box, facing the way the sprite faces; the
game's mirrored slots mirror it, its shrink levels scale it. The ⤓ template
is the figure blown up 6 × 7.2 (a game pixel is 1.2 times as tall as wide on
screen), sharp, on transparency, e.g. `CHAR_02_Thufir_Hawat_162x540.png`.
- **Background:** transparency, or one plain colour: it is flood-filled away
  from the edge (within 48 levels of the edge's median colour, with a soft
  rim), and a picture added with one is stored as a PNG with it taken out.
- **Shape:** a picture with the template's shape (±4 %) is used as it is.
  Any other shape (an image generator's 1024×1536) is laid over the figure by
  its outline: the picture's visible pixels' top and bottom on the game
  figure's head and feet, centred on it, never stretched; what falls outside
  the box is cut off (the Rooms tab says how much).
- **Game tab:** all pictures go into one atlas texture (shelf-packed, each at
  most 512 px tall, mipmapped, premultiplied) loaded with the profile. A found
  figure whose look has a picture is drawn from it over its whole box at its
  spot, under the game's own foreground, hidden where the furniture drawn
  after the slot covers it (a per-slot cover bit texture: owner > slot order,
  1-px gaps closed, visible patches under 32 px dropped, edges smoothed) and
  below the spot's cut line. Looks without a picture still show the game's
  pixels. Without a spots file a room uses the game's own spots, so pictures
  show in every room that has an HD picture.
- **Rooms tab:** the panel lists the 19 looks (thumbnail, ⤓ template, 🖼 add /
  replace, ⤓ download, ✕ remove); the spot preview draws the pictures the
  same way, plus ⤓ close-up (the character's talking close-up at rest,
  LETO.HSQ…, composed from its animation block, `codecs/portrait.ts`) and
  📋 prompt (`game/hdPrompts.ts`) to paint the figure after the close-up.
  The close-ups themselves (with their animated faces) stay the game's own.
- **Desert meetings** (rebuilt game, `HD/EVENT/<KIND>.PNG`,
  `game/hdEvents.ts`): one picture per meeting on foot, in place of the
  desert view while it is on (Play tab) or over the paused game (Game tab),
  painted in daylight and recoloured by height for the hour. Rooms tab →
  🏜 Desert meetings.
- **Village squares** (`game/hdVillage.ts`): each village's market square
  (west) and houses (east) take a picture per village view without
  people, `HD/VILLAGE/MARKET<n>.PNG` / `HOMES<n>.PNG` (n = VIL1–6; without
  one, the village's close view, mirrored for the houses); the people met
  there are drawn over it at spots kept in `HD/VILLAGE/<TILE><n>.JSON`
  (keyed by person id), each from `HD/QUEST/<ID>.PNG` (MERCHANT, BUYER,
  WATERSELLER, MOTHER, NEIGHBOUR), else their look's HD/CHAR picture.
  Rooms tab → 🏜 Desert meetings → 🏘 Village squares.
- **Who lives at the old station** (`HD/CREW/<ID>.PNG`, `game/hdCrew.ts`): 17
  people and their bedrolls, cut out or on one plain colour, drawn over the
  rooms they look after once they've moved in; Rooms tab → 🏚 Old station →
  Who lives there.
- **The old testing station** (`HD/STATION/<SLOT>.PNG`,
  `game/hdStation.ts`; Rooms tab → 🏚 Old station): GATE, QUARTERS, CISTERN,
  HANGAR, GALLERY, CONTROL, VAULT, GARDEN and BLOOM, SHAFT, WORMHALL,
  MACHINE, SMOOTHWAY, GLASS, GLOBE, MOULDS and ROBOT, the west wing's 27 (CORRIDOR,
  PASSAGE, CROSSING …: `game/hdStationWest.ts`; many take another one's
  picture, mirrored and toned, until they have their own), and from outside `DOOR@09` and
  `STEP1@09` … `STEP4@09` (daylight, recoloured by height). The game draws a
  sietch's caves and views there, one cave for several rooms; the pictures of
  the room you're in and of those next to it go over them. A
  room without one borrows a room of the profile, aged; a step without one
  is cut out of the picture from further away. The same rooms later:
  `<ROOM>ON` with the power or the main line on, GATEOPEN, GALLERYOPEN,
  MACHINEBROKEN, ROBOTAWAKE, ROBOTGONE, SPROUTING, what people open there
  (GATECLEAR, CORRIDORSAND, CROSSINGHELD, SHAFTGUNS, CONTROLON, VAULTSLEEP,
  GARDENTENDED), and `<ROOM>INUSE` for the six
  rooms your people can use again (made from the room's picture until they're
  painted: its lamps are lit, a plate is drawn open; over a room in use the
  profile's Fremen are drawn while a troop is there); `<SLOT>.JSON` places
  the people left there.
- **Quest trails** (`HD/TRAIL/<PHASE>_<KIND>.PNG`, `game/trailClues.ts`):
  a path square's clue (DUNES_CAIRN, GREEN_DEWTRAP …); without a picture
  the clue is drawn over the desert view, with one it replaces the view in
  the open desert (Play tab; Game tab over the game). Rooms tab → 🏜 Desert
  meetings → 👣 Quest trails.
- **The views on foot** (DN20–38, VG01–10) are views like the outside ones,
  `HD/VIEW/<VIEW>@<light>.PNG`, recoloured per light; Rooms tab → 🌄 Desert
  views.
- **Vehicles** (`HD/VEHICLE/ORNY.PNG`, `HD/VEHICLE/HARVESTER.PNG`,
  `game/hdVehicles.ts`; Rooms tab → 🚁 Vehicles): the ornithopters parked
  in front of a place's first view (ORNY.HSQ, draw_orni's four pieces in
  one 171×91 box) and the harvester in a place's views (MOIS.HSQ, its body
  154×75; the dust plume stays the game's). Painted in daylight; one 3×4
  colour map fitted on the machine's own colours recolours it for the light
  shown. Play tab: drawn where the engine draws them. Game tab: over an HD
  view, each machine is found in the frame like a character (stamps per
  parked position / harvester step, last-drawn first), its pixels handed to
  the picture and drawn in the character layer (slot 31, nothing in front)
  with a per-figure colour map in the shader (`uCharTint`). Rooms look for
  characters only when the profile has character pictures; the vehicles
  don't count. The light of a view is now found even when machines cover
  part of it (`lightOf` takes the light agreeing on ≥ 85 % of the view's
  pixels), and the view is recoloured with that light's own colours (a wing
  over a narrow band of sky used to outvote it: streaks behind the machine).
  People half hidden behind a machine are found on what's left of them.
- **Taking off and landing** (`game/ornyFlight.ts`): no pictures to paint.
  The 34 poses of the game's animation (ORNYTK.HSQ: loc_047FB) are made from
  ORNY.PNG when it loads: cut along the game's pieces (hull, wing, legs; the
  cut stops at the painted edges), the wing laid over each wing sprite's
  outline and mirrored for the left one, held where its struts hold it, the
  legs turned at the hips and knees. 30 pieces in the characters' atlas,
  about half a second at load. Paper-white patches a paint tool left between
  struts and legs are taken out (`clearWhiteGaps`; the file isn't changed).

**While the game changes its picture** (`game/hdFrames.ts`): the old HD
picture stays where the game hasn't drawn over it yet, the new one comes in
on the pixels that are its own, whatever the effect: dissolves, the map's
blocks, the comm room's fizzle, Paul's visions (in and out), the flip of his
mirror (squeezed), a half-copied frame, another set of pictures coming in at
the old station's door. A sietch pool's coarse rings become smooth ones. The
upscaling filter blends only the game's own pixels where a picture covers the
others (`renderer.ts` `ownPixels`), so no original colour fringes them, in a
dissolve least of all.
Measured with the driver's own recordings, original art left in the worst
frame: 0–3 % (before: up to 100 % in the flip and on the way back from a
vision), but one frame when the palette changes under a vision's largest
blocks. `test/transitions.test.ts` acts every effect out.

**Consequence:** frame matching covers rooms already, but sprites, UI chrome,
fonts and video frames need IDs the frames don't carry. Those need
our own core with hooks (stage 2) or later, which is the main reason that stage
exists.

## Studio work this enables now

- **Export a template pack** of every room, sprite and UI element, by ID.
- **Preview an override** in the Rooms tab (built: 🖼 HD picture, with a
  1920×1094 template and an opacity preview over the room; for views, the
  template and the preview follow the hour picked, and the preview is
  recoloured as the Game tab will show it); a per-picture
  `frame` isn't settable yet. Hotspots are shown in original coordinates, so alignment can be
  checked before the game exists.
