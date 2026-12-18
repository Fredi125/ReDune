# Prompts for HD room pictures

How to get an HD picture for a room from an image generator (ChatGPT or
similar), to add with the Rooms tab's **🖼 add HD picture…**.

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
