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
| The game's memory (DS:0..0x1260, DS:0xAA76 dialogue table, the book at CS:0xAA) | `engine/memory.ts` | `create_save_in_memory` @0xB427 |
| Where you are, locations, characters | `engine/world.ts` | DS:4 / DS:6, DS:0xE4 + 28n, DS:0xFD8 |
| Who is in the room (DS:0x12), who is drawn (DS:0x12 xor DS:0x10) | `inRoom` | loc_03093 @0x3093, `sal_read_position_markers` @0x3D83 |
| Rooms and their exits | `roomInfo` | the room graph, DS:0x1225 / DS:0x13C4 |
| Walking between rooms (visited flag, sietch count, followers come along) | `walk`, `beginWalk` / `finishWalk` | `ui_click_move_room` @0x3F27, loc_04057, loc_040C3 @0x40C3 |
| Someone stops you as you leave, or speaks as you walk in | `engine/events.ts` `tryWalk`, `roomEvent` | loc_036D3 @0x36D3, loc_036EE, loc_03520 @0x3520, loc_035AD @0x35AD |
| Talking: a character's lines, in order, said once unless they repeat | `engine/talk.ts` `Talk` | loc_093DF @0x93DF, loc_09472 @0x9472, loc_09F9E @0x9F9E |
| Saying a line: its action, its page in the book, the said flag | `engine/lines.ts` `sayLine` | loc_09FF7 @0x9FF7, loc_0A03F @0xA03F |
| Line actions (byte 0 & 15) | `engine/actions.ts` `runAction` | the table @0xA107 (below) |
| ACCEPT / REFUSE / ARGUE | `Talk.choose` | menu DS:0x1FFE, loc_0241A / loc_02432 / loc_02453 → loc_02496 |
| "Come with me" / "Stay here" | `Talk.follow` / `Talk.stay` | loc_095C1 @0x95C1, loc_09533 @0x9533, loc_0956D, loc_01E01 |
| The story's chapters (GameStage, what each new stage changes) | `engine/story.ts` `setGamePhase` | `set_game_phase` @0x121F, its table @0x11E7 |
| The book | `bookPages`, `addBookPage` | page list at CS:0xAA, end DS:0x11BD; shown by loc_0B039 @0xB039 |
| Messages and news | `addMessage` / `addNews` | loc_026DA @0x26DA, loc_029F0 @0x29F0, loc_02A51 @0x2A51 |
| Charisma (and the troops' motivation with it) | `increaseCharisma` | `increase_charisma` @0x6F78 |
| Conditions | `conditionHolds` (CONDIT VM) | `evaluate_condition_ax` @0xA396 |
| Text with names and numbers filled in | `engine/text.ts` `formatString` | `format_interpolated_string` @0x8944 |
| Drawing the room with its characters | `engine/scene.ts` | `draw_SAL` @0x3B59, loc_03D12 @0x3D12, DN386 entry 35 @0x0C5D (shrunk sprites) |

### Numbering

* A line's **condition n** is CONDIT entry n − 1; **phrase n** is string n − 1.
  Entries whose lines start before entry 48's read PHRASE<lang>1.HSQ, the
  others PHRASE<lang>2.HSQ. (The Story and Play tabs used to show the entry
  and string one off.)
* Character **id** owns DIALOGUE entries id×8 … id×8+7: talking goes through
  id×8 … id×8+3; id×8+4 is said as you walk in or try to leave, id×8+5 is
  the answer to "come with me", id×8+6 to "stay here", 7 is used elsewhere.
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

### Saying a line

A line is 4 bytes: byte 0 = said (0x80), repeats (0x40), skipped by the
0x20 scans (0x20), action (& 15); byte 1 + byte 2 bits 7–6 = condition;
byte 2 bits 3–2 = the book's chapter; byte 2 bits 1–0 + byte 3 = phrase.
Saying it (loc_09FF7) fills in the text first, then runs the action (which
can still tell whether this is the first time), adds the book page if the
line has a chapter and wasn't said before, then sets DS:0x19 = 0xFF and the
said bit.

| Action | Handler | What it does | |
|---|---|---|---|
| 1 / 2 / 7 | @0xA1D0 / A1D6 / A1DC | the answer [47A5h] = yes 0xFF / no 0 / 0x80: "no" keeps you in the room, or the follower where they are | ✓ |
| 3 | @0xA1F7 | a scripted scene, picked by the stage | not rebuilt |
| 4 / 5 | @0xA244 / A248 | a question: the ACCEPT / REFUSE / ARGUE menu, the choice goes to DS:0x9F (1/2/3) and DS:0x1A + 1 | ✓ (the smuggler's haggling isn't) |
| 6 | @0xA1E8 | ends the conversation | ✓ |
| 8 | @0xA125 | by speaker: Jessica's powers (charisma, DS:0x1176, DS:0xD5); Stilgar's Water of Life once the line is shown (DS:0x0A bits 3 and 1, DS:0xD5 = 0xFF; charisma under 100 = death); the captain reveals a fortress; the smuggler opens shop (stage 0x3C); Duncan works out the Emperor's shipment | ✓ but the shop, the shipment, the vision and the game over |
| 9 | @0xA157 | Duncan sends the shipment; Stilgar starts the final attack | not rebuilt |
| 10 / 13 | @0xA25B / A28E | a picture for the phrase / the map on a location | not rebuilt |
| 11 | @0xA219 | the first time: GameStage + 1, the book's message (and Duncan comes to the palace at stage 1) | ✓ |
| 12 | @0xA235 | the first time: the next chapter, `set_game_phase((stage & 0xFC) + 4)` | ✓ |
| 14 | @0xA1ED | the first time: DS:0xC2 + 1 (the attack on the Harkonnen palace; 7 is the end) | ✓ |
| 15 | @0xA172 | Jessica: DS:0xF5 + 1 ("you look so tired"); Duncan: the Emperor's answer (messages 0x70B–0xC0B by DS:0xBE) | ✓ |

### The book

Each page is a word in the saved CS block (CS:0xAA, 0xA2 bytes, before the
dialogue table in the save): `(line − 0xAA78) / 4 | speaker << 11`, ending
at DS:0x11BD (a 0 word after the last). The book shows the chapter's title
(COMMAND string 0x103 + chapter), then per page "And the Duke said to Paul:"
(string 0xF3 + speaker; nothing for the narrator, 0x10) and the line's
phrase. The narrator's pages come from entry 135 (`bookMessage`), said
silently whenever the stage changes.

### The story's chapters

`set_game_phase` only moves forward. It clears DS:0xFF, adds the book's
message, then for stages up to 0x6C calls the stage's handler (the table
@0x11E7). Rebuilt: 0x04–0x60 (doors opening in the palace, locations found,
Jessica, Leto, Gurney, Thufir, Kynes and Chani moving, charisma, messages and
news); not yet: 0x64 (loc_01F13) and the scenes some chapters start.

### Leaving and arriving

`ui_click_move_room` sets DS:0x0C to the room you head for, DS:0x23 = 1 and
the answer to yes, then the first character in the room (record order,
followers too) with a line for it in entry id×8+4 says it: at the start Leto
stops you at the door to room 4 until you've talked to him ("Where are you
going so fast? I have to talk to you!", condition 28). Unless the answer is
still yes you stay, and the conversation goes on. Then DS:0x23 = 5, the room
changes and the same happens once more on arrival (DS:0x1A = 1).

## Not rebuilt yet

* Scripted scenes (action 3, some chapters), pictures and the map (actions
  10 and 13), the chapter of stage 0x64.
* The smuggler's shop and haggling, Duncan's spice shipments to the Emperor,
  the final attack, the chief's troop joining you, the troop count Thufir
  makes before talking at DS:0xC2 = 4 (loc_09F40 → loc_01243).
* The vision after the Water of Life (3 hours, then an arrival event with
  DS:0x23 = 0x11) and the game over.
* Autosaves, the desert, the map and globe, flying, troops, spice, time passing.
* Phrase voices (WHAT? replays one) and the talking heads.
