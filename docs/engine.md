# The rebuilt game logic (`web/src/engine/`)

The Play tab runs parts of Dune's logic in our own code instead of the
original program. Each piece is ported from DNCDPRG.EXE (CD v3.7; addresses
are into the Cryogenic listing `doc/DNCDPRG.lst`) and works on the game's own
memory as a save holds it, so a save written back is what the original game
would have saved, and loads in it.

## What is rebuilt

| Piece | File | From |
|---|---|---|
| Save files, byte for byte | `codecs/compression.ts` `savDecode` / `savEncode` | `decompress_sav` @0xB4BB, `compress_sav` @0xB4EA, `create_save_cl` @0xB389 |
| The game's memory (DS:0..0x1260, DS:0xAA76 dialogue table) | `engine/memory.ts` | `create_save_in_memory` @0xB427 |
| Where you are, locations, characters | `engine/world.ts` | DS:4 / DS:6, DS:0xE4 + 28n, DS:0xFD8 |
| Who is in the room (DS:0x12), who is drawn (DS:0x12 xor DS:0x10) | `inRoom` | loc_03093 @0x3093, `sal_read_position_markers` @0x3D83 |
| Rooms and their exits | `roomInfo` | the room graph, DS:0x1225 / DS:0x13C4 |
| Walking between rooms (visited flag, sietch count, followers come along) | `walk` | `ui_click_move_room` @0x3F27, loc_040C3 @0x40C3 |
| Talking: a character's lines, in order, said once unless they repeat | `engine/talk.ts` `Talk` | loc_093DF @0x93DF, loc_09472 @0x9472, loc_09F9E @0x9F9E |
| The greeting when you walk in | `greeting` | loc_096F1 @0x96F1 |
| Conditions | `conditionHolds` (CONDIT VM) | `evaluate_condition_ax` @0xA396 |
| Text with names and numbers filled in | `engine/text.ts` `formatString` | `format_interpolated_string` @0x8944 |
| Drawing the room with its characters | `engine/scene.ts` | `draw_SAL` @0x3B59, loc_03D12 @0x3D12, DN386 entry 35 @0x0C5D (shrunk sprites) |

### Numbering

* A line's **condition n** is CONDIT entry n − 1; **phrase n** is string n − 1.
  Entries whose lines start before entry 48's read PHRASE<lang>1.HSQ, the
  others PHRASE<lang>2.HSQ. (The Story and Play tabs used to show the entry
  and string one off.)
* Character **id** owns DIALOGUE entries id×8 … id×8+7: talking goes through
  id×8 … id×8+3, id×8+4 greets you on arrival, 5–7 are used elsewhere.
* Text codes: 0x80 hi lo = insert string hi·256+lo; 0x81–0x8F = insert the
  string number at DS:0x11EB + 2·(code & 15) (0x81/0x82 a location's two name
  parts, 0x8B the player's name); 0x90–0x9F a = the number at DS:a (a word
  for 0x92); 0xA0–0xEF font codes; 0xF0+ end. String numbers count from 1;
  bit 0x800 = a PHRASE string, otherwise COMMAND<lang>.HSQ.

### Characters in a room

A section's first byte is its number of character slots. Each character
drawn takes slot (id + DS:0xC5 & 15) mod slots, or the first free one; the
section's placements of sprite 0 then draw slot slots−1, slots−2, … in
order: PERS.HSQ sprites 2·id and 2·id+1 at that position, with the
placement's flags. Ids from 15 share look 15; Gurney looks different from
stage 0x15 to 0x1F (sprite 0x11, 0x35 lower), the captain once handcuffed
(sprite 0x12, DS:0x10A7 bit 0x10). Checked against an in-game frame: Leto
in the throne room matches pixel for pixel.

Shrunk sprites (flags & 7) are mirrored **after** shrinking (the driver
starts at the far edge and steps back), so destination column i takes
source column ⌊i·div/256⌋ counted from that edge.

## Not rebuilt yet

* Line actions (byte 0 & 0x0F, handlers @0xA107) and topics (byte 2 bits 3-2).
* Story events when entering a room (loc_0A1E2 @0xA1E2), autosaves.
* The desert, the map and globe, flying, troops, spice, time passing.
* Phrase voices and the talking heads.
