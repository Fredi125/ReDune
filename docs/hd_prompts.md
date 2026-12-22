# Prompts for HD pictures

How to get an HD picture for a room or a view from outside from an image
generator (ChatGPT or similar), to add with the Rooms tab's **🖼 add HD
picture…**. Characters are at the end ([Characters](#characters)).

1. Rooms tab → pick the place and the room → **⤓ template**. It's the empty
   room as the game draws it (people left out), 1920×1094.
2. Attach the template to the image generator, with the prompt below.
3. Check the result in the Rooms tab: **🖼 add HD picture…**, tick *show over
   the room*, opacity about 50 %. Rocks, pillars and doors must sit on the
   originals. If something moved, say so ("the arch on the left drifted
   right; keep it exactly where it is in the reference") and generate again.

Rules for every room:

- **Nothing moves.** The game keeps drawing its people, the cursor and the
  menu in the original positions, so the picture is laid exactly over the
  original room.
- **No people.** The game draws them. Furniture that is part of the room
  (the palace guards) is repainted with it.
- **The bottom edge stays floor:** the menu bar sits right below it.
- **Shape: 1.75:1** (1920×1094). Other shapes are stretched to fit.
- **Black gaps** are where the room draws nothing: the game shows colour 0,
  black. What you paint there shows in the game too; keep it dark to match.

## Sietch interiors

One picture per cave: sietches reuse their caves, and the Rooms tab says how
many layouts share the one you're on. The template's name has the cave's
number (`SIET_72_1920x1094.png` = cave 0x72).

```
Repaint the attached picture as a high-resolution painting of the same place:
a Fremen sietch, a cave dwelling carved inside the rock of Arrakis, from the
1992 Dune video game.

Keep the composition exactly as it is: same camera, same perspective, and
every rock formation, pillar, arch, hanging and opening in the same place, at
the same size and with the same outline. This painting will be laid precisely
over the original picture inside the game, so nothing may move, grow, shrink
or be added at the edges.

Style: detailed painted concept art in the spirit of the original game.
Sculpted sandstone, worn smooth by hands and wind, layered and organic. Warm
umber, sienna and ochre, soft golden light from hidden glowglobes, deep warm
shadows. Fabric drapes and woven fibre where the reference shows them, with
visible texture.

Areas that are pure white or pure black in the reference are empty space; in
the game they are plain black. Paint them as deep shadow or dark rock fading
into darkness, and keep them very dark.

Leave the floor clear and empty: no people, no animals, no objects in the
walkways, because the game draws the Fremen standing in this cave. No text,
frame, border, logo or interface. The bottom edge must stay floor, because the
game's menu bar sits directly below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

## Harkonnen fortress interiors

Three rooms in all, drawn with the BUNK sheet. Fortresses 1–4 share the same
two rooms, so one picture covers all four; the last fortress has a hall of its
own. Templates: `HARK_A7_1920x1094.png`, `HARK_A6_…`, `HARK_A8_…`.

| Room | Template | What's in it |
|------|----------|--------------|
| 0xA7 | `HARK_A7` | Fortresses 1–4: the octagonal hall, with a steel pole down through a round shaft, stairs on both sides, window slits, wreckage on the floor |
| 0xA6 | `HARK_A6` | Fortresses 1–4: the low vault of heavy angled plates, with chains and rings on the walls |
| 0xA8 | `HARK_A8` | The last fortress: the throne hall, with marbled pillars, a violet wall of lights, two red banners, the throne |

The player mostly sees fortresses 1–4 right after taking them, so the
bunker prompt paints them freshly conquered. Put the line for your room in
place of the brackets.

```
Repaint the attached picture as a high-resolution painting of the same place:
the inside of a Harkonnen fortress on Arrakis, from the 1992 Dune video game,
just after the Fremen have taken it.

[0xA7: An octagonal bunker hall. A steel pole runs from the ceiling down
through a round shaft in the floor, a staircase climbs on each side, narrow
window slits show the bright sky, and wreckage lies on the floor: broken
pipes, a toppled lamp stand, crates and canisters.]
[0xA6: A low vaulted chamber of heavy, angled armour plates, with iron rings
and chains bolted to the walls: a holding cell or a store room.]

Keep the composition exactly as it is: same camera, same perspective, and
every wall, plate, stair, opening, fitting and piece of wreckage in the same
place, at the same size and with the same outline. This painting will be laid
precisely over the original picture inside the game, so nothing may move,
grow, shrink or be added at the edges.

Style: detailed painted concept art in the spirit of the original game.
Harkonnen military architecture: massive, angular and brutal, with riveted
plating, poured stone, sharp facets and heavy industrial fittings. Dusty
ochre and rust brown with cold gunmetal accents, hard light falling through
the slits, deep shadows. The fortress has just been fought over and
abandoned: dust everywhere, sand blown in through the openings, scorch marks,
scratched and dented metal. The walls and fittings stay whole and
recognisable.

Areas that are pure white or pure black in the reference are empty space; in
the game they are plain black. Paint them as deep shadow fading into
darkness, and keep them very dark.

Leave the floor clear: no people, no bodies, no animals and no new objects
in the open floor, because the game draws the Fremen standing in this room.
The wreckage already in the reference stays exactly where it is. No text,
frame, border, logo or interface. The bottom edge must stay floor, because
the game's menu bar sits directly below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

The last fortress's throne hall is the Harkonnens' own seat, so this prompt
keeps it whole and opulent rather than damaged:

```
Repaint the attached picture as a high-resolution painting of the same place:
the throne hall of the last Harkonnen fortress on Arrakis, from the 1992 Dune
video game. Marbled pillars on both sides, a dark violet wall studded with
small lights, two red Harkonnen banners and a raised throne in the middle.

Keep the composition exactly as it is: same camera, same perspective, and
every pillar, banner, light, step and the throne in the same place, at the
same size and with the same outline. This painting will be laid precisely
over the original picture inside the game, so nothing may move, grow, shrink
or be added at the edges.

Style: detailed painted concept art in the spirit of the original game.
Opulent and cruel: polished veined marble in copper and bronze, deep violet
and black, blood-red banners, cold blue light pooling at the pillars' feet,
gleaming metal on the throne. Rich, heavy, oppressive.

Areas that are pure white or pure black in the reference are empty space; in
the game they are plain black. Paint them as deep shadow fading into
darkness, and keep them very dark.

Leave the throne empty and the floor clear: no people, no animals and no new
objects, because the game draws the characters in this hall. Keep the two
banners exactly as they are in the reference; no text, frame, border, other
logos or interface. The bottom edge must stay floor, because the game's menu
bar sits directly below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

## Views from outside (villages, sietches, fortresses, the palace)

One picture per view, for one light: the Game tab recolours it for every other
hour from the game's own colours, so you don't paint each hour. Pick the light
with the Rooms tab's *light* pickers before downloading the template (daytime,
hour 2–10, is the same every day); the template's name says which light it is
(`DS1@09_1920x1094.png` = DS1 in daylight). Daylight is the best start: every
detail is visible. If a sunset or a night doesn't come out the way you want,
add a picture painted for that light too (pick its hour, download its
template, add it): the closest picture is used.

```
Repaint the attached picture as a high-resolution painting of the same view:
the deep desert of Arrakis seen from outside a Fremen sietch, from the 1992
Dune video game. [For a village: a village of pans and graben at the edge of
the desert. For a fortress: a Harkonnen fortress in the desert. For the
palace: the Atreides palace at Arrakeen.]

Keep the composition exactly as it is: same camera, same horizon line, every
dune, ridge, rock and building in the same place, at the same size and with
the same outline. This painting will be laid precisely over the original
picture inside the game, so nothing may move, grow, shrink or be added at the
edges.

Keep the light and colours of the attachment: the same time of day, the same
sky colours and the same direction of the shadows, because the game recolours
this painting for every other hour from it. Style: detailed painted concept
art in the spirit of the original game, wind-rippled sand with fine texture,
soft haze toward the horizon.

No people, no vehicles, no animals: the game draws them on top. No text,
frame, border, logo or interface. The bottom edge must stay ground, because
the game's menu bar sits directly below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

## New places (the rebuilt game)

A place you add on the Play tab's map borrows the rooms of a game location,
so its pictures start from that location's rooms, but they don't have to
match them: nothing needs recognising, the Play tab knows which room you're
in. Keep the floor line and the openings where they are (the characters
stand there and the exits lead that way) and change the rest freely.

Play tab → map → 📍 New places → **🖼 pictures** next to the place: each room
of its layout has **⤓ template**, **📋 prompt** (copies the prompt below with
the place's name and the kind of room filled in) and **🖼 add picture**.

```
Paint the attached picture again as a high-resolution painting of a new place
called "<name>", from the 1992 Dune video game: <a cave room inside a Fremen
sietch / the desert outside a Fremen sietch / …>.

Use the attached picture as the layout: keep the camera, the perspective, the
horizon or floor line and where the openings are, so the game's characters
still stand on the floor where they stood. Everything else can change to make
this place its own: the rock, the materials, the light, the details.

Style: detailed painted concept art in the spirit of the original game. Leave
the floor clear: no people, no animals, because the game draws its characters
in this picture. No text, frame, border, logo or interface. The bottom edge
must stay floor: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

For the outside view (room 1), paint it in daylight: the Play tab recolours
it for mornings, sunsets and nights, by height (sky at the top, sand at the
bottom), so keep the sky above and the ground below.

## Characters

The figures standing or sitting in rooms. One picture per **look**: each of
the 16 characters has one look, used everywhere (sitting at the comm-room
table is the standing figure behind the table), plus Gurney lying down and
the Harkonnen captain in chains. The game draws the picture in every room
with an HD picture, mirrored where the game mirrors the figure, smaller
further back, hidden behind the same furniture.

The figures are tiny (about 30 × 75 pixels), so the room painting follows the
character's **close-up**, the big animated portrait shown while you talk to
them (LETO.HSQ, JESS.HSQ, …), which is where the game's art shows who they
are. The close-ups themselves stay the game's own.

1. Rooms tab → any room with an HD picture → **👥 Characters in the
   picture** → **🖼 HD pictures of the characters**. Next to the character:
   - **⤓ template** (e.g. `CHAR_03_Duncan_Idaho_216x540.png`): the game's
     figure, blown up, on transparency: the pose and size to keep;
   - **⤓ close-up** (e.g. `CHAR_03_Duncan_Idaho_closeup_IDAH.png`): the
     close-up at rest, ×4: the face, hair and clothes to follow (it needs the
     game's files in the 🕹 Game tab);
   - **📋 prompt**: copies the prompt below, filled in for that character.
2. Attach the template first and the close-up second, then paste the prompt.
3. **🖼 add…** the result. Any size works: if it isn't the template's
   shape, it is laid over the game's figure head to feet, so ask for the whole
   figure with nothing cropped. A plain background is taken out; keep it one
   flat colour that isn't in the figure.
4. The room preview then shows it at the first spot, with other characters
   at the rest. Click its thumbnail to see it at every spot, to line them
   all up (only in the preview: in the game each spot shows whoever the story
   puts there).

The prompt, for Duncan (📋 fills in each character's face, quirks, clothes
and pose from `web/src/game/hdPrompts.ts`):

```
Repaint the first attached picture (a character figure from the 1992 Dune
video game by Cryo, blown up) as a high-resolution painting of the same
character: Duncan Idaho.

The second attached picture is the same character's close-up from the game,
shown while you talk to them. Make the figure look like that close-up: a
broad, scowling face with a square jaw and heavy black brows; jet-black hair
with a widow's peak, swept out at the sides into two sharp points like horns.
Keep the quirks of the game's own art, they are what makes the character:
the two horn-like points of hair, the scowl, the arms folded across the chest
of a swordmaster. It is the game's character, not a likeness of any film
actor.

Keep the figure's pose, proportions and the direction it faces exactly as in
the first picture (standing with his arms folded across his chest): the game
draws this painting exactly where its figure stands, mirrored in some rooms,
so the head, shoulders and feet must stay where they are. Clothes: the black
Atreides uniform with grey piping on the shoulders and the red hawk on the
chest, black boots. Show the whole figure from the top of the head to the
feet, nothing cropped, on nothing (no floor, no shadow on the ground).

Style: detailed painted concept art like the close-up, with even, neutral
light (the figure is shown in many different rooms), sharp edges around the
figure.

Background: transparent. If that isn't possible, one flat plain colour (pure
green #00FF00) that appears nowhere in the figure, with no gradient, texture
or vignette. No text, frame, border or logo.

Portrait format, the figure filling the height of the picture.
```

The quirks each prompt asks to keep (read off the close-ups):

| Look | Character | Close-up | Kept |
|---|---|---|---|
| 0x00 | Duke Leto | LETO | the pointed crest of grey-streaked hair, the deep frown lines, the stiff bearing; black uniform, grey and red striped collar, silver cord |
| 0x01 | Jessica | JESS | the tall heart-shaped copper hair, the blue collar curling out like waves |
| 0x02 | Thufir Hawat | HAWA | short dark cropped hair, the sapho-red lips of a Mentat, the wide stiff grey collar, the hunched old age |
| 0x03 | Duncan Idaho | IDAH | the two horn-like points of black hair, the scowl, the folded arms |
| 0x04 | Gurney Halleck | GURN | bald with wild blond tufts, the inkvine scar, the crooked grin |
| 0x05 | Stilgar | STIL | the hood, the forked black beard, the blue-in-blue eyes, the staff |
| 0x06 | Liet Kynes | KYNE | the huge wind-blown ginger mane and beard, the warm smile, the bandolier |
| 0x07 | Chani | CHAN | the long dark curls, the tall ribbed blue collar |
| 0x08 | Harah | HARA | the smooth helmet of hair flaring at the sides |
| 0x09 | Baron Harkonnen | BARO | the floating bulk, the gaping mouth, the purple harness with hexagonal suspensor buckles |
| 0x0A | Feyd-Rautha | FEYD | the spiky copper hair, the narrow cruel eyes, hands on hips (a purple ribbed collar in the close-up) |
| 0x0B | Emperor Shaddam IV | EMPR | the three horns of hair like a crown, the gold diamond clasp |
| 0x0C | Harkonnen captain | HARK | the grimace with bared teeth, the quilted armour, the sword point down (the close-up is lit purple: the figure keeps its black and rust-red) |
| 0x0D | Smuggler | SMUG | the shaven head with two horn-like tufts, the thick beard, the sly look |
| 0x0E | Fremen in blue (chief or troop leader of troops 3, 6, 9…) | FRM1 | the spiky slicked-back hair, the goatee, the blue-in-blue eyes |
| 0x0F | Fremen in brown (troops 1, 4, 7…) | FRM2 | the spiky black hair, the goatee, the tall pointed collar |
| 0x10 | Fremen in green (troops 2, 5, 8…) | FRM3 | the spiky tufts round the bald crown, the long pointed goatee, the gaunt cheeks (asks for a magenta background: green would be keyed out of his robe) |
| 0x11 | Gurney, lying down | GURN | as Gurney, lying on his back (landscape format) |
| 0x12 | Harkonnen captain, in chains | HARK | as the captain, wrists chained in front |

## Desert meetings (quests on foot)

The meetings on foot in the desert (the rebuilt game's own events) have one
picture each, `HD/EVENT/<KIND>.PNG`. The Play tab shows it instead of the
desert view while the meeting is on; the Game tab shows it over the paused
game. It is painted in daylight and recoloured for the hour by height, like
the new places' outside views.

Rooms tab → place cards → **🏜 Desert meetings**: one card per meeting with a
preview at the hour picked (day, evening, night, morning), **⤓ template**
(`EVENT_SPICECACHE_1920x1094.png`: the game's desert view there, with the
figures the Play tab draws for stray Fremen and the patrol), **📋 prompt**,
**🖼 add…**, **⤓** download and **✕** remove.

**Your own characters in the meetings.** Stray Fremen are the Fremen
chief (look 0x0E) and the Fremen troop leader (0x0F) in turn, so even two
show both; the patrol is the Harkonnen captain (0x0C). When the profile has
their pictures (`HD/CHAR/0X0E.PNG`, `0X0F.PNG`, `0X0C.PNG`), the template
draws them, not the game's pixels: on an empty desert, at the figures'
spots and sizes. The prompt then asks to keep each look, with the
character's quirks and clothes from the characters table above, and adds
only how the meeting changes them (the Fremen worn and dusty, the patrol
camped). Paint the characters first and the meetings will match them.

| Meeting | File | Desert view | What to paint |
|---|---|---|---|
| Stray Fremen | `HD/EVENT/STRAYFREMEN.PNG` | DN20 | two to four Fremen close to death, torn stillsuits, one leaning on another; paint them in |
| A smuggler's spice cache | `HD/EVENT/SPICECACHE.PNG` | DN32 | sealed jars half buried where a dune slid, one spilling spice; no people |
| A wrecked ornithopter | `HD/EVENT/WRECK.PNG` | DN29 | a Harkonnen ornithopter half buried, wings broken, weapons rack whole; no fire |
| A Harkonnen patrol | `HD/EVENT/SCOUTS.PNG` | DN35 | a patrol camped in the hollow below, by their ornithopter; paint them in |

The prompt, for the spice cache (📋 fills in each meeting's scene):

```
Paint a high-resolution picture of a meeting in the deep desert of Arrakis,
for a remastered version of the 1992 Dune video game by Cryo: where a dune
has slid, the wind has bared a smuggler's cache in the foreground: a cluster
of sealed clay and metal jars half buried in the sand, a smuggler's mark
scratched on their lids, one cracked open and spilling rust-orange spice
that stains the sand around it. No people.

The attached picture is the game's own desert at that spot, as a guide: keep
its camera, its horizon line and its wide view, so the picture sits in the
game like the game's other desert views. The dunes and the details can
change.

Style: the same as the remastered rooms and views of the game: detailed
painted concept art in the spirit of the original, wind-rippled sand with
fine texture, soft haze toward the horizon, warm rose and ochre sand under a
deep blue sky. Paint it in full daylight: the game recolours it for
mornings, sunsets and nights by height (sky at the top, sand at the bottom),
so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand:
the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (1920×1094, about
1.75:1), with nothing cropped.
```

For a new meeting of your own, keep the second to fifth paragraphs as they
are and change only the scene: that's what keeps it in the remaster's style.

## Village squares (the market and the houses)

Each village has two squares beside it on your map on foot: the market
square one step west and the houses one step east. Each has its own
picture per village view, painted **without the people met there**: the
game draws them over it at their spots, so the square looks the same on a
quiet day.

| Square | File | View it comes from | What to paint |
|---|---|---|---|
| The market square | `HD/VILLAGE/MARKET<n>.PNG` | VIL1–6 (one per village) | the open square by the gate: awnings of spice-cloth, stalls and blankets, waterskins, the details of a market; people only far off and in doorways |
| The houses | `HD/VILLAGE/HOMES<n>.PNG` | VIL1–6, seen from the other side (mirrored) | the houses at the village's edge, washing, a cistern cover, doorways; people only far off |

The people, one picture each, used in every village:

| Person | File | Drawn from | Who |
|---|---|---|---|
| The merchant | `HD/QUEST/MERCHANT.PNG` | the smuggler 0x0D | a broad, cheerful trader in a saffron robe and a big cream turban, arms folded |
| A buyer | `HD/QUEST/BUYER.PNG` | Fremen 0x0E | a lean young man in a patched stillsuit and a brick-red cloak, not convinced by the price |
| The water seller | `HD/QUEST/WATERSELLER.PNG` | Fremen 0x0F | an old man with two fat waterskins, small brass cups on his belt and a bell |
| The mother | `HD/QUEST/MOTHER.PNG` | Harah 0x08 | a young woman in a pale blue headcloth, her sick little girl asleep in her arms |
| A neighbour | `HD/QUEST/NEIGHBOUR.PNG` | Fremen 0x0E | a stooped old man with a white beard, a grey shawl and a walking stick |

Rooms tab → place cards → **🏜 Desert meetings** → **🏘 Village squares**:
pick a village and a square; ⤓ template (the village view, or its HD
picture once the profile has one, so a new square matches it), 📋 prompt,
🖼 add…; drag the people over the picture to their spots (size, cut line,
💾 Save / ✕ Cancel / undo, "show them" to see the square empty); each
person's own ⤓ template (the game's figure blown up) and 📋 prompt.

**The Remaster pack has all of them painted**; the tables are for repainting
one. The square's prompt has a scene of its own for each village and square
(`TILE_LIFE` in `game/hdVillage.ts`: lamps under Oxtyn's mushroom roof, cloths
hanging from Tsympo's great wing, the street of small houses in Sihaya…). It
asks for the same village seen from another spot, its buildings as they are in
the attached picture, and for a wide open stretch of bare sand in the middle of
the foreground: that's where the people stand. No writing, no open water (it's
Arrakis), no animals.

## The old testing station (Celimyn-Tuek)

Rooms tab → place cards → **🏚 Old station**: a card per picture with the
same buttons as the meetings (⤓ template, 📋 prompt, 🖼 add…, ⤓, ✕), and the
station's on/off switch. **The Remaster pack has all of them painted**; the
tables are for repainting one. No picture has writing in it: signs and labels
are strange marks, since the station is thousands of years old. Its plan is drawn like the Location map (each room
with its picture, number and HD badge); a click leads to the room's card. The
prompt says what the room shows and where its ways on are, so the compass
matches the picture. Attach the ⤓ template (for
the size and the camera) and, for a room, your picture of the door too: the
inside is built of the same rusted iron. For the machine room and the four
rooms beside the worm hall attach the shaft's or the worm hall's picture: the
metal down there is the same.

| Picture | File | What to paint |
|---|---|---|
| At the door | `HD/STATION/DOOR@09.PNG` | the foot of the rusted walls, a great dark doorway in the middle |
| 1 to 4 steps back | `HD/STATION/STEP1@09.PNG` … `STEP4@09.PNG` | the same station from further and further away across the dunes, the doorway at the same place and smaller each time (a step without a picture is cut out of one from further away; `NEAR@09` and `FAR@09` are the older names of the first and the last) |
| Gate hall | `HD/STATION/GATE.PNG` | leaning iron ribs and drifts of sand, a fallen wall plate, one clean round plate low on the right; a dark doorway ahead, gaps between the ribs left and right |
| West corridor | `HD/STATION/CORRIDOR.PNG` | an iron corridor seen from the side, a dead lamp beside the stair, round plates in the wall; it goes on at both edges, a stair up in the far wall |
| Quarters | `HD/STATION/QUARTERS.PNG` | stripped bunks, a logbook, smugglers' crates; a doorway on the right (your troops sit here) |
| Cistern | `HD/STATION/CISTERN.PNG` | a black lake under an iron ceiling, a wide platform in front with an old pump, three pipes, the third going down into the floor; a stair up in the far wall (the game runs rings over the water) |
| Hangar | `HD/STATION/HANGAR.PNG` | a fallen roof, an ancient ornithopter under a tarpaulin, a generator; a doorway on the left, a stairway up to a hatch on the right |
| Long gallery | `HD/STATION/GALLERY.PNG` | iron ribs running down into darkness, round plates without rust along both walls (the nearest on the right is the vault door) |
| Weather room | `HD/STATION/CONTROL.PNG` | brass dials and levers under dust; an iron shutter on the right, the hatch back down on the left |
| Seed vault | `HD/STATION/VAULT.PNG` | three crates on a plinth, wires to the blades over the door; the round door on the left |
| Garden, dead | `HD/STATION/GARDEN.PNG` | a buried greenhouse, grey beds, one green shoot; the shutter on the left |
| Garden, beginning to grow | `HD/STATION/SPROUTING.PNG` | the same greenhouse after its first water: wet black beds, thin lines of pale green shoots, the dead stalks still between them; until it's painted, the dead one a little greener |
| Garden, in flower | `HD/STATION/BLOOM.PNG` | the same greenhouse, green and full of water |
| Shaft | `HD/STATION/SHAFT.PNG` | a vast round pit under an iron dome, dark metal without rust below the rim, eight round openings, cables down the middle; stairs down on the right |
| Worm hall | `HD/STATION/WORMHALL.PNG` | a dead worm hung head down over a basin stained blue, winches, glass vessels, a rack of teeth; a doorway right of the middle, and a way on at each edge of the picture (📋 "add the ways left and right" puts those into a picture painted before) |
| Machine room | `HD/STATION/MACHINE.PNG` | a bare round room of the same dark metal, a tall still machine without a face in the middle, round plates turned towards the viewer |
| Smooth passage | `HD/STATION/SMOOTHWAY.PNG` | a low round passage of the dark metal, a groove worn into its floor, old prints of bare feet going left |
| Glass hall | `HD/STATION/GLASS.PNG` | rows of tall glass columns, an empty harness in the shape of a man in each |
| Globe | `HD/STATION/GLOBE.PNG` | a walkway round a dark chamber, Arrakis with seas and green coasts hanging in it, lit from inside |
| Hall of moulds | `HD/STATION/MOULDS.PNG` | open moulds in the shape of men along both walls, the last one on the right wider open |
| Workshop | `HD/STATION/ROBOT.PNG` | the botanists' benches and lamps, a robot sitting against the far wall without an arm, its eye and its heart |
| Gate hall, quarters, cistern, hangar, the power on | `HD/STATION/GATEON.PNG`, `QUARTERSON`, `CISTERNON`, `HANGARON` | optional: the same picture with its lamps lit (a green one over the gate hall's far doorway, a dark slate with worn marks on the back wall of the quarters, the press in the hangar) |
| Gallery, shaft, worm hall, glass hall, globe, moulds, lit | `HD/STATION/GALLERYON.PNG`, `SHAFTON`, `WORMHALLON`, `GLASSON`, `GLOBEON`, `MOULDSON` | optional: the same picture once the main line is coupled |
| Gate hall, dug out | `HD/STATION/GATECLEAR.PNG` | the same hall without its sand: a floor of big riveted plates, pale metal up to the knee on the ribs, shovels and baskets by the fallen plate. The lit and the open one (GATEON, GATEOPEN) have no sand either |
| West corridor, full of sand | `HD/STATION/CORRIDORSAND.PNG` | the corridor as you find it: sand down the stair and over the floor, a path along the front |
| Crossing, the way to the tower held | `HD/STATION/CROSSINGHELD.PNG` | a barricade in the left opening, a gun in its slot, a hard white light behind it, burnt places on the wall |
| Shaft, the guns awake | `HD/STATION/SHAFTGUNS.PNG` | the lit shaft with two old guns on the rim beside the stairs, pointing down |
| Weather room, working | `HD/STATION/CONTROLON.PNG` | the dials lit, a clear sky and the masts in the windows, a green lamp over the shutter |
| Seed vault, the mist in it | `HD/STATION/VAULTSLEEP.PNG` | pale mist to the knee from wall to wall, frost on the drawers, the crates standing out of it |
| Garden, the beds worked | `HD/STATION/GARDENTENDED.PNG` | dark raked beds with stakes and strings, a ring of stones round the shoot, nothing else growing |
| Workshop, the robot awake | `HD/STATION/ROBOTAWAKE.PNG` | optional: the workshop's picture with the robot on its feet |
| Workshop, the robot out | `HD/STATION/ROBOTGONE.PNG` | optional: the workshop's picture without the robot, a clean patch in the dust where it sat; until it's painted, a borrowed room (never the picture with the robot in it) |
| Gate hall, the plate open | `HD/STATION/GATEOPEN.PNG` | optional: the gate hall's picture with the round plate open |
| Long gallery, a plate open | `HD/STATION/GALLERYOPEN.PNG` | optional: the gallery's picture with the third plate on the left open |
| Machine room, broken | `HD/STATION/MACHINEBROKEN.PNG` | optional: the machine room's picture with the machine a dark, rusting heap |

**The west wing** has a card for each of its rooms (`game/hdStationWest.ts`),
but they needn't all be painted. Worth painting first, because each has
something of its own in it or because others are made from it:

| Picture | File | What it shows |
|---|---|---|
| Passage | `PASSAGE` | the plain passage, nothing to tell it from any other |
| Crossing | `CROSSING` | three dark ways that look the same, a strange mark scratched beside each, an empty lantern; the dark passage, the crossing in the sand, the buried passage and the filter room are made from it, mirrored and in another tone |
| Mess hall | `MESS` | thirty places, nine of them still laid |
| Locker room | `LOCKERS` | the board with thirty hooks, nine of them empty |
| Foot of the tower | `TOWER` | a winding iron stair, a steel door on the left, the fuse cabinet; the far tower's foot is made from it |
| Signal room | `SIGNAL` | an ancient transmitter, windows sanded blind |
| Tank room | `TANKS` | six glass tanks of sand, something alive in the last one |
| Behind the front wall | `OUTER` | slits of daylight, sand |
| Crawler bay | `CRAWLER` | the botanists' crawler up to its windows in sand |
| Sand lock | `LOCK` | a round iron door on the left, pegs for nine water cans |
| Lamp room | `LAMP` | a glass room over the desert, a great lamp, a figure in the chair |
| Inside a buttress | `BUTTRESS` | a narrow cell between leaning walls, a mouse's nest; the smuggler's den is made from it |

The rest: `KITCHEN`, `WASH`, `RECORDS` (the stores are made from it),
`DARKWAY`, `DRYING`, `INFIRMARY`, `FILTERS`, `FARTOWER`, `WALLWAY` (the sanded
passage is made from it), `SANDCROSS`, `SANDWAY`, `BOOTS`, `STORES`, `DEN`. With
the west line on, `<NAME>ON` (lamps are lit in the picture there is until
it's painted); later `LAMPREST` (the empty chair), `LAMPON` (the lamp burning),
`CRAWLEROUT`, `SANDWAYOPEN`.

**Rooms in use again** (`engine/stationUse.ts`): six rooms have a second look
for when your people have put them back into use, with a card each under "In use
again". Paint them **empty**: while a troop is at the station, the profile's
Fremen (`HD/CHAR/0X0E`, `0X0F`) are drawn over them, so the prompt asks for
open floor on the left and on the right. The template is your picture of the
room as it was, with its lamps on if you have that one.

| Picture | File | What it shows |
|---|---|---|
| Mess hall, in use | `HD/STATION/MESSINUSE.PNG` | tables laid for thirty, a steaming pot, cloaks on the benches, nine cups on a shelf over the door |
| Kitchen, the stove lit | `HD/STATION/KITCHENINUSE.PNG` | fire in the stove, the smallest pot, flat bread |
| Infirmary, in use | `HD/STATION/INFIRMARYINUSE.PNG` | clean blankets, two beds slept in, bottles, bunches of herbs |
| Crawler bay, a drill floor | `HD/STATION/CRAWLERINUSE.PNG` | no crawler: trodden sand with three circles, a rack of tin knives |
| Drying room, a seed school | `HD/STATION/DRYINGINUSE.PNG` | trays of wet soil with seedlings under the hanging plants |
| Records office, a chart room | `HD/STATION/RECORDSINUSE.PNG` | the floor clear, charts of the dunes from ceiling to floor |

**Who lives there** (Rooms tab → 🏚 Old station → Who lives there; prompts in
`game/hdCrew.ts` `crewPrompt`). Attach two of your Fremen (`0X0E`, `0X0F`) and
the ⤓ template, the room without anybody in it. One figure, whole, on a
transparent background or on one plain colour (green, or magenta for whoever
carries something green). The rooms' own pictures stay empty.

| Who | File | Where | What it shows |
|---|---|---|---|
| Sweeper | `HD/CREW/SWEEPER.PNG` | the gate hall, with the sweepers | a Fremen man in his forties sweeping up sand: he bends forward with both hands on a long-handled wooden shovel, its blade low to the floor in front of him with a little sand on it. A cloth is tied over his nose and mouth and pushed down round his neck, his sleeves are rolled up, his robe is tucked up into his belt. |
| Boy with a basket | `HD/CREW/CARRIER.PNG` | the gate hall, with the sweepers | a young Fremen carrying a big round woven basket full of sand on one shoulder, one hand up to hold it, walking, the other arm out a little for balance. A strip of cloth round the forehead, dusty robe over a patched stillsuit, bare forearms. |
| Mechanic | `HD/CREW/MECHANIC.PNG` | the hangar, with the mechanics | a Fremen mechanic at work on an engine: he kneels on one knee with his back half turned to us, a long iron wrench in both hands at the height of his chest, a coil of cable over one shoulder. Beside his knee on the ground stand a small lit brass hand lantern and an open roll of tools. Dark oil stains on his sleeves and his headcloth. |
| Smith | `HD/CREW/SMITH.PNG` | the hangar, with the smiths | a broad Fremen woman who works a metal press: a scorched leather apron over her stillsuit, thick gloves to the elbow, old round goggles pushed up on her forehead, grey-streaked hair tied back. She holds a glowing orange piece of iron, a hand's length, away from herself in long tongs. |
| Pump man | `HD/CREW/PUMPMAN.PNG` | the cistern, with the pump men | an old Fremen who looks after a water pump: he leans one ear towards something, listening, one hand cupped behind it, a lit brass hand lantern held low in the other. Big iron keys and a valve handle hang from his belt. A white beard, a very patched stillsuit, wet boots. |
| Girl with water skins | `HD/CREW/FILLER.PNG` | the cistern, with the pump men | a young Fremen woman filling water skins: she kneels and holds the neck of a bulging leather water skin with both hands, very carefully, and two full skins and a small brass measuring cup lie beside her knees. Her hood is down, two long braids with water rings tied into them. |
| Weather watcher | `HD/CREW/WATCHER.PNG` | the weather room, with the weather watchers | a Fremen weather watcher sitting on a low wooden stool with his back to us, an open ledger on his knees and a stub of a pencil in his hand, his head lifted to look at something high in front of him. His cloak hangs down over the back of the stool, a wind gauge with four small cups is strapped to his shoulder. |
| Gardener | `HD/CREW/GARDENER.PNG` | the garden under the dune, with the gardeners | a Fremen woman planting: she kneels with her sleeves rolled up and both hands cupped round a small green seedling with a ball of dark wet soil. Beside her knees stands a flat wooden tray with more seedlings, and a short trowel is stuck in her belt. Soil on her cheek, a faded green headcloth. |
| Gardener with a can | `HD/CREW/WATERER.PNG` | the garden under the dune, with the gardeners | a tall Fremen man carrying a dented copper watering can with a long spout in both hands, held level like something precious, not pouring. Seed bags hang from his belt, a string of small wooden plant labels round his neck, soil on his knees. |
| Guard | `HD/CREW/GUARD.PNG` | the foot of the tower, with the guards | a Fremen guard: a lean woman in a desert cloak over a stillsuit, the hood up, a long laser rifle held slanting across her body with both hands, a krys knife at her belt, feet apart. |
| Guard off his watch | `HD/CREW/LOOKOUT.PNG` | the foot of the tower, with the guards | a Fremen guard off his watch: he sits on a battered black metal ammunition crate and warms his hands over a small iron brazier with glowing coals that stands on three legs in front of him; a laser rifle leans against the crate, a tin cup stands beside him. |
| Sentry | `HD/CREW/SENTRY.PNG` | the shaft, with the sentries | a very old Fremen keeping watch: he sits cross-legged on a folded blanket, wrapped in his cloak, his eyes shut, a krys knife in its sheath across his knees. In one hand he holds a taut thin cord that runs down out of the picture in front of him, and a small brass bell is tied to the cord. A small oil lamp stands beside him. |
| Cook | `HD/CREW/COOK.PNG` | the kitchen, with the cooks | an old Fremen woman who cooks for thirty: small, round and very upright, sleeves rolled up over strong forearms, a stained apron, a scarf round her white hair, a long wooden ladle in one hand like a sceptre and the other hand on her hip. She has an opinion about you. |
| Healer | `HD/CREW/HEALER.PNG` | the infirmary, with the healers | a Fremen healer: a calm woman in her fifties, a pale cloth tied over her robe, a small steaming bowl carried in both hands, a bunch of dried herbs and little brown bottles in loops on her belt. |
| Drill master | `HD/CREW/MASTER.PNG` | the crawler bay, with the drill masters | an old Fremen drill master: scarred, wiry, one eye white, standing with a long practice staff planted upright in one hand and the other hand behind his back, looking on. A training knife of bent tin is pushed through his belt. |
| Teacher | `HD/CREW/TEACHER.PNG` | the drying room, with the teachers | a Fremen teacher of plants: a thin man with a grey beard and a stack of small hand-drawn cards of leaves and roots under one arm, holding up a single tiny seedling between two fingers to show it to somebody. |
| Chart reader | `HD/CREW/READER.PNG` | the records office, with the chart readers | a Fremen woman who reads charts: two long rolled-up charts under one arm, one hand raised with the finger pointing, as if along a line on a wall in front of her. Ink on her fingers, a magnifying glass on a cord round her neck. |
| Bedrolls | `HD/CREW/CAMP.PNG` | the hangar, with the mechanics; the weather room, with the weather watchers | the sleeping corner of a few Fremen who live in an old abandoned desert station. Three bedrolls: two rolled up and tied, one spread out with a folded striped blanket in faded red and cream on it; a tall clay water jar with a cup turned over on its lid; a patched desert cloak and a stillsuit hood folded on a small wooden chest; one small brass lamp, lit. No people. |


All of the station's rooms can be clicked, and so can the desert meetings'
pictures (`HD/EVENT/`) and the village squares, at the places read off the
Remaster pack's pictures (`engine/stationSpots.ts`, `stationThings.ts`,
`meetingSpots.ts`): keep things where they are when you repaint one.

## Quest trails (the squares of a path)

B and the "-" squares of a quest's path show the plain desert view with one
clue that someone passed this way (footMap.ts `trailClue`, the same clue
each time you stand there). Without a picture the clue is drawn over the
game's view; a picture `HD/TRAIL/<PHASE>_<KIND>.PNG` replaces the view in
the open desert (near a place, the place's own view stays and the clue is
drawn over it). Painted in daylight, recoloured for the hour by height.

Rooms tab → place cards → **🏜 Desert meetings** → **👣 Quest trails**: a
card per clue, the same buttons as the meetings (⤓ template with the clue
roughly drawn in, 📋 prompt, 🖼 add…, ⤓, ✕).

| Clue | File | Desert view | What to paint |
|---|---|---|---|
| Footprints | `HD/TRAIL/DUNES_FOOTPRINTS.PNG` | DN24 | one person's old footprints, half filled by the wind, days old |
| A stone cairn | `HD/TRAIL/DUNES_CAIRN.PNG` | DN31 | four or five flat stones stacked, a Fremen trail marker |
| Half-buried debris | `HD/TRAIL/DUNES_DEBRIS.PNG` | DN27 | a dented canister with a rust-red band, half buried |
| A cloth on a stick | `HD/TRAIL/DUNES_CLOTH.PNG` | DN36 | a torn strip of blue cloth on a stick, stirring in the wind |
| Footprints in the green | `HD/TRAIL/GREEN_FOOTPRINTS.PNG` | VG09 | old, wind-filled footprints between the plants |
| A cairn among the plants | `HD/TRAIL/GREEN_CAIRN.PNG` | VG06 | a small cairn near the plants |
| A broken dew collector | `HD/TRAIL/GREEN_DEWTRAP.PNG` | VG03 | an egg-shaped metal dew collector, cracked, half sunk |
| Staked seedlings | `HD/TRAIL/GREEN_SEEDLINGS.PNG` | VG07 | a row of seedlings tied to thin stakes |
| A half-buried flask | `HD/TRAIL/DUNES_FLASK.PNG` | DN22 | the neck of a worn leather literjon tipped over and mostly buried, its stopper still in |
| Drag marks | `HD/TRAIL/DUNES_FURROW.PNG` | DN29 | two faint parallel furrows running off towards the dunes, softened by the wind, only odd for being too straight |
| A spent thumper | `HD/TRAIL/DUNES_THUMPER.PNG` | DN33 | a short spent thumper leaning in a ring of churned sand, dull, nearly the sand's colour |
| A stone-edged channel | `HD/TRAIL/GREEN_CHANNEL.PNG` | VG02 | a narrow line of damp sand between small flat stones, a thread of water in it |
| A dropped seed pouch | `HD/TRAIL/GREEN_POUCH.PNG` | VG05 | a small leather pouch on its side, a few dark seeds spilt from it |
| Trodden plants | `HD/TRAIL/GREEN_TRODDEN.PNG` | VG08 | a few low plants pressed flat the same way, one stalk snapped, a faint print |

The last three of each are the quiet ones: nothing that marks a trail on
purpose, only something a little out of place, so keep them small and
easy to walk past.

The prompt, for the cairn (📋 fills in each clue and, for the green ones,
the plants):

```
Paint a high-resolution picture of Arrakis's open desert, an ordinary stretch of dunes, for a remastered version of the 1992 Dune video game by Cryo, with one small clue that someone passed this way: a small cairn of four or five flat, wind-polished stones stacked in the foreground, a Fremen trail marker, its shadow on the sand. It's something to notice and follow, not a landmark: keep it small and natural, lit like the sand around it, in the lower half of the picture where the sand is close. Nobody in sight.

The attached picture is the game's own view there, with the clue roughly drawn in, as a guide: keep its camera, its horizon line and its wide view, so the picture sits in the game like the game's other desert views. The dunes and the details can change. If a second picture is attached, it's a desert already painted for this remaster: match its sky, its sand colours, its light and its brushwork, but not its layout.

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, soft haze toward the horizon, warm rose and ochre sand under a deep blue sky. Paint it in full daylight: the game recolours it for mornings, sunsets and nights by height (sky at the top, sand at the bottom), so keep the sky above and the sand below, and the light even.

No text, frame, border, logo or interface. The bottom edge must stay sand: the game's menu bar sits right below it.

Output the same wide landscape format as the attachment (1920×1094, about 1.75:1), with nothing cropped.
```

Keep the clue small: it's a hint to notice, the player has to see that the
square is part of a path without it looking like a meeting. **Attach one of
your own painted desert pictures second** (a meeting with no people, such as
`HD/EVENT/TRACKS.PNG`): the prompt asks to match its sky, sand and
brushwork but not its layout, so the clues look like the rest of your
remaster. The footprints are old and wind-filled on purpose, so a trail
square doesn't look like the Tracks meeting.

## Vehicles (the ornithopter, the harvester)

Rooms tab → place cards → **🚁 Vehicles**: ⤓ template (the game's machine
blown up 6 × 7.2 on a transparent background: the ornithopter 1026×655, the
harvester 924×540) and 📋 prompt (`vehiclePrompt`, `game/hdVehicles.ts`).
The prompt asks to keep the machine's shape, pose, size and angle exactly
(the game draws the picture where it draws its sprite: ornithopters parked
two or three in a row, each in front of the one before; the harvester at
the bottom left, cut by the menu bar), the game's quirks (the ornithopter's
insect look, its long swept-back wing and spindly legs; the harvester's
segmented tanks, tracks and scoop), the remaster's painted style, full
daylight (it's recoloured for other hours), the whole machine with nothing
around it (no ground, shadow or sky), a transparent background or flat
#00FF00, and no dust for the harvester (the game draws its own plume). A
plain background is taken out when the picture is added; a picture of
another shape is fitted into the machine's box whole, standing on its
bottom.

## The views on foot (DN20–38, VG01–10)

Away from any place, each square on foot shows one of the 19 dune views or,
once the Fremen have turned the desert there green, one of the 10 green
ones (desert.ts `desertView`). Rooms tab → place cards → **🌄 Desert
views**: pick a view, an hour, ⤓ template and 🖼 add an HD picture, the
same as the views from outside (`HD/VIEW/DN24@09.PNG`): one picture painted
for one light is recoloured for the others. **📋 prompt** copies the one
below for the view picked (`desertViewPrompt`, `game/hdPrompts.ts`; the
green views get the plants instead of the open dunes).

Like the views from outside, and unlike the meetings, these are recoloured
from the original's colours at the same spot, so **the layout must not
move** at all: a dune crest a few pixels off shows as a fringe at night.
And the same view comes back on many squares, with people, trail clues and
meetings drawn over it: keep the sand empty, no landmarks of your own.

The prompt, for an open-dune view:

```
Repaint the attached picture as a high-resolution painting of the same view, for a remastered version of the 1992 Dune video game by Cryo: the open deep desert of Arrakis seen from the sand, with rose and ochre dunes, sharp wind-cut crests, rippled slopes and deep shadowed slip faces, under a clear sky that deepens from pale blue at the horizon to dark blue at the top, with distant violet mountains along the horizon where the reference shows them.

Keep the composition exactly as it is: same camera, same horizon line, every dune crest, field of ripples, shadow and distant ridge in the same place, at the same size and with the same outline. This painting will be laid precisely over the original picture inside the game, and the game recolours it for every hour of the day from the original's colours at the same spot, so nothing may move, grow, shrink or be added at the edges.

Keep the light and colours of the attachment: the same time of day, the same sky and sand colours and the same direction of the shadows. Keep the sky clear: no clouds, no sun, no moons, no birds.

Style: the same as the remastered rooms and views of the game: detailed painted concept art in the spirit of the original, wind-rippled sand with fine texture, crisp crests, soft haze toward the horizon. If a second picture is attached, it is another of these views already painted for this remaster: match its sky, its sand colours, its light and its brushwork, but not its layout.

Leave the sand empty: no people, no animals, no footprints or tracks, no rocks, plants, bones, wrecks or buildings that aren't in the reference. The same view is shown on many squares of the desert, and the game draws its people, trail clues and meetings on top. No text, frame, border, logo or interface. The bottom edge must stay sand, because the game's menu bar sits directly below it.

Output the same wide landscape format as the attachment (1920×1094, about 1.75:1), with nothing cropped.
```

For the green views (VG01–VG10) the scene is "the green desert of Arrakis,
where the Fremen's planting has taken hold among the dunes, with huge
twisted trunks, smooth and ribbed like wind-carved sandstone and the colour
of the sand, broad serrated leaves of deep and olive green with pale spots,
round green pods where the reference shows them, clumps of low palm-like
plants on the dunes beyond…", and every trunk, leaf and plant is kept in
place.

**Paint one first, then attach it second** with each of the others (the
prompt asks to match its sky, sand, light and brushwork but not its
layout): you walk from one view to the next, so the 29 must look like one
desert. Daylight (hour 2–10) is the best light to paint them in.
