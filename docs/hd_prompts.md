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

1. Rooms tab → any room with an HD picture → **👥 Characters in the
   picture** → **🖼 HD pictures of the characters** → **⤓ template** next to
   the character (e.g. `CHAR_03_Duncan_Idaho_216x540.png`): the game's
   figure, blown up, on transparency.
2. Attach the template to the image generator, with the prompt below.
3. **🖼 add…** the result. Any size works: if it isn't the template's
   shape, it is laid over the game's figure head to feet, so ask for the whole
   figure with nothing cropped. A plain background is taken out; keep it one
   flat colour that isn't in the figure.
4. The room preview then shows it at the first spot, with other characters
   at the rest. Click its thumbnail to see it at every spot, to line them
   all up (only in the preview: in the game each spot shows whoever the story
   puts there).

```
Repaint the attached figure as a high-resolution painting of the same
character: [Duncan Idaho], from the 1992 Dune video game.

Keep the pose, the proportions and the direction the figure faces exactly as
in the attachment, with the same clothes and colours: the game draws this
painting exactly where the original figure stands, mirrored in some places,
so the head, shoulders and feet must stay where they are. Show the whole
figure from the top of the head to the feet, nothing cropped, standing on
nothing (no floor, no shadow on the ground).

Style: detailed painted concept art in the spirit of the original game, with
even, neutral light (the figure is shown in many different rooms), sharp
edges around the figure.

Background: transparent. If that isn't possible, one flat plain colour
(pure green #00FF00) that appears nowhere in the figure, with no gradient,
texture or vignette. No text, frame, border or logo.

Portrait format, the figure filling the height of the picture.
```

For Gurney lying down (stages 0x15–0x1F) say "lying on his back, wounded" and
"landscape format"; for the captain in chains, "a Harkonnen officer, his arms
chained". The talking close-ups shown during a conversation (LETO.HSQ,
JESS.HSQ, …, with their moving faces) are other pictures, not covered yet.
