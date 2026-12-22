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
| The troops' captain, chief and leaders seated in your room; the Fremen's looks by troop | `roomSeating`, `seatCharacters`, `fremenLook` | loc_03127 @0x3127, loc_0316E, loc_06603, loc_09123 @0x9123 |
| Rooms and their exits | `roomInfo` | the room graph, DS:0x1225 / DS:0x13C4 |
| Walking between rooms (visited flag, sietch count, followers come along) | `walk`, `beginWalk` / `finishWalk` | `ui_click_move_room` @0x3F27, loc_04057, loc_040C3 @0x40C3 |
| Someone stops you as you leave, or speaks as you walk in | `engine/events.ts` `tryWalk`, `roomEvent` | loc_036D3 @0x36D3, loc_036EE, loc_03520 @0x3520, loc_035AD @0x35AD |
| Talking: a character's lines, in order, said once unless they repeat | `engine/talk.ts` `Talk` | loc_093DF @0x93DF, loc_09472 @0x9472, loc_09F9E @0x9F9E |
| Saying a line: its action, its page in the book, the said flag | `engine/lines.ts` `sayLine` | loc_09FF7 @0x9FF7, loc_0A03F @0xA03F |
| Line actions (byte 0 & 15) | `engine/actions.ts` `runAction` | the table @0xA107 (below) |
| ACCEPT / REFUSE / ARGUE | `Talk.choose` | menu DS:0x1FFE, loc_0241A / loc_02432 / loc_02453 → loc_02496 |
| The smuggler's shop: meeting him, his offers, haggling, buying | `engine/smuggler.ts` | loc_02318, loc_0235F, loc_02388, loc_0241A / loc_0243E / loc_0245F, loc_023E6, loc_023D5 (below) |
| Duncan's bills and the Emperor's shipment amounts | `duncanSetup`, `duncanDecides`, `emperorOptions` | loc_02239 @0x2239, loc_022B1, loc_024EE @0x24EE |
| The random numbers | `engine/random.ts` | `rand_masked` @0xE3B7, `rand` @0xE3CC |
| "Come with me" / "Stay here" | `Talk.follow` / `Talk.stay` | loc_095C1 @0x95C1, loc_09533 @0x9533, loc_0956D, loc_01E01 |
| The story's chapters (GameStage, what each new stage changes) | `engine/story.ts` `setGamePhase` | `set_game_phase` @0x121F, its table @0x11E7 |
| The book: its pages, topics, turning, films | `bookPages`, `addBookPage`; `engine/book.ts`; `game/bookDraw.ts`, `ui/BookLayer.tsx` | page list at CS:0xAA, end DS:0x11BD; loc_0B039 @0xB039, menu DS:0x2032, clicks DS:0x1E28…0x1E60, films DS:0x2426 |
| The four logs, the saves the game makes by itself, SAVE / LOAD / RESTART / EXIT GAME | `engine/logs.ts`, `world.ts` `Autosave`, `game/playLogs.ts` | `create_save_cl` @0xB389, @0x3F72, @0x3F88, menus DS:0x207A, 0x208A, 0x20A2, 0x20B6, 0x20C2 |
| The screen effects between pictures, in HD too | `game/screenFx.ts`, `fxRules.ts`, `ui/ScreenFx.tsx` | `transition` @0xC108 → DN386 @0x24A6 (docs/vga_overlays.md) |
| Messages and news | `addMessage` / `addNews` | loc_026DA @0x26DA, loc_029F0 @0x29F0, loc_02A51 @0x2A51 |
| Charisma (and the troops' motivation with it) | `increaseCharisma` | `increase_charisma` @0x6F78 |
| Conditions | `conditionHolds` (CONDIT VM) | `evaluate_condition_ax` @0xA396 |
| Text with names and numbers filled in | `engine/text.ts` `formatString` | `format_interpolated_string` @0x8944 |
| Drawing the room with its characters | `engine/scene.ts` | `draw_SAL` @0x3B59, loc_03D12 @0x3D12, DN386 entry 35 @0x0C5D (shrunk sprites) |
| The map: which cell a position is in, location cells marked | `engine/travel.ts` `WorldMap` | `map_func` @0xB58B, `tablat_lookup` @0xB5A0, start-up @0x00D1 / @0x0169 |
| TAKE AN ORNITHOPTER, free equipment | `canTakeOrnithopter`, `freeEquipment` | menu 0x20F2 (@0x2F2B), loc_07F27 @0x7F27 |
| Flying: take-off, steering, each step, landing | `takeOff`, `travelStep`, `step`, `fly`, `land`, `enterAt` | loc_042D9, loc_050DB, loc_04703, loc_04944, loc_05124 / loc_05133, loc_05198, loc_051CB, loc_05206, loc_04B3B, loc_04FFB, loc_04FC3, loc_04002 |
| Companions spotting places on the way, warning of the Harkonnens' zone | `travelStep` → `spotPlaces`, `zoneCheck`; `engine/news.ts` `tripLine` | loc_04101 @0x4101, loc_0B56C, loc_04182, loc_035E9, loc_0366F |
| Heading out over the desert; riding a worm; who has moved by the time you arrive | `setCourse`, `rideWorm`, `peopleMove` | loc_04944, @0x42D1 / @0x50EA → loc_04703, loc_02170 |
| Battles where you are: MASSIVE ATTACK, FIGHT FOR A WHOLE DAY | `engine/battle.ts`, `fightAllDay` | loc_0503C, loc_01BEC, loc_07317, @0x0FC5 |
| The scripted scenes, the finale | `engine/scenes.ts` `SceneRun`, `events.ts` `finaleBegins` | loc_01771 @0x1771, loc_01707, the scripts CS:0x128F…0x1370, @0x4072 |
| The epidemic, Chani among the sick | `engine/epidemic.ts` | loc_01E43, loc_01D9F, loc_01EDA |
| Films and pictures in place of the room | `game/films.ts`, `videos.ts`, `storyArt.ts`, `storyShots.ts`, `battleDraw.ts`, `wormDraw.ts`, `rideDraw.ts`, `palacePlan.ts`; `ui/PlayShow.tsx`, `ui/FilmLayer.tsx` | below ("Journeys, battles and scenes on the screen") |
| New places from packs (WORLD/PLACES.JSON) | `engine/places.ts` | — (the rebuilt game only) |
| Walking out into the desert, each step, walking back in | `engine/desert.ts` `stepOut`, `walkDesert`, `footStep` | `ui_click_move_room` @0x3F27 → loc_03FD2, @0x3F49, loc_03FF5, loc_0B5CF @0xB5CF, loc_04002 |
| The sun, collapsing, waking up in the last place | `walkDesert` → `collapse` | loc_02DBF → loc_03723 @0x3723, loc_00E77, loc_00FD9, @0x401F, @0x3780 |
| What you see out there (the place's own views, dunes, green dunes) | `desertView` | loc_0380C @0x380C, the table DS:0x1972 |
| The desert's menu: WAIT FOR EVENING / MORNING, CALL A WORM | `waitCommand`, `waitFor`, `canCallWorm` | loc_02FAA @0x2FAA, @0x0F48, @0x0F67 |
| Troops: who is at a location, Fremen or Harkonnen, their population; DS:0xAA / DS:0xAC | `engine/troops.ts`, `refreshPopulations` | DS:0x8AA, the chain from location +9; swift-dune `Troop.swift`, `refreshResultsPopulations` |
| Meetings in the desert (WORLD/EVENTS.JSON): stray Fremen, the finds at quests' ends, village squares | `engine/encounters.ts` `rollEncounter`, `questMeeting`, `villageMeeting` | — (not in the original). Also in the Game tab, below |
| Your map on foot: one square a step; quests at some sietches, a path from B to a meeting at Q | `engine/footMap.ts` `stepSquare`, `questTime`, `layPath`, `footStepTo`, `FootMaps`, `questsUp`; `ui/FootMapView.tsx` | — (not in the original; a step = loc_0B5CF's) |
| The old testing station at Celimyn-Tuek: rooms of its own, what's done and found in them | `engine/station.ts`, `stationLayout.ts`, `stationRules.ts`; `game/stationLive.ts`, `game/hdStation.ts` | — (not in the original; its rooms use the game's own exit records, loc_03EFE). Also in the Game tab, below |
| The map and meetings on top of the original game (Game tab) | `game/memLink.ts`, `game/memLinkWorker.js`, `ui/GameLive.tsx` | — (the running program's memory, below) |
| HD pictures of rooms, views and characters; new places' own pictures | `game/playHd.ts` `PlayHd`, `ui/PlacePictures.tsx` | — (the profile's `HD/` files, below) |
| The command panel under the picture, pixel for pixel, and where it takes clicks | `game/panelRender.ts` `drawPanel`, `panelHit`; `ui/PlayScreen.tsx` `PlayPanel` | `ui_set_and_draw_frieze_sides` @0xD795 (sets DS:0x1C36…0x1C66), loc_0D741, loc_0D763, `ui_draw_date_and_time_indicator` @0x1A34, `ui_draw_head_and_shoulders` @0x1797, the element list DS:0x1AE6 (clicks @0xE00A) |
| The menus: walking, outside, on foot, flying, talking, the Mixer Panel, Others... | `engine/panel.ts` `walkMenu`, `talkMenu`, `MIXER_MENU`, `menuPage` | loc_02EFB, loc_03090, loc_02FAA, loc_02FD7, DS:0x1F7E + loc_090BD, DS:0x201A |
| The compass, the dial, the day, the followers' faces, Paul's head | `compass`, `sunMoon`, `dayLabel`, `followerFaces`, `headFrame` | loc_03020, DS:0x1E7E, DS:0x1152 / 0x1153, DS:0xE8, `ui_head_animate_up` @0x17E6 |
| Close-ups while someone talks | `ui/PlayScreen.tsx` `CloseUps`, `talkingFrames` | the talking heads' animation block (`codecs/portrait.ts`) |
| The speech bubble; what quests say in it | `game/bubble.ts`, `ui/QuestScreen.tsx` | `draw_speech_bubble` @0x8F28, loc_08E16, loc_08DF0, DS:0x2224, DS:0x22A8 (below) |
| Music by situation, soft and hard changes, CD-style order | `engine/music.ts` `musicSituation`, `musicFor`; `audio/gameAudio.ts` `GameAudio` | loc_0AA96, DS:0x375C, loc_0AD5E, loc_0ADBE, the playlist DS:0x37FA (loc_0ACE6) |
| Sound effects | `SFX`, `dripsHere`, `GameAudio.sound` | `audio_start_voc` @0xAB15; played @0xB031, room_frame_task @0xC0B6, @0x4D45, @0x47F6, @0x4904 (below) |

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
placement's flags. Gurney looks different from stage 0x15 to 0x1F (sprite
0x11, 0x35 lower), the captain once handcuffed (sprite 0x12, DS:0x10A7 bit
0x10). Checked against an in-game frame: Leto in the throne room matches
pixel for pixel.

**The troops' men in the room** (`roomSeating`, `seatCharacters`; run by
`markPresent` as loc_03093 runs loc_03127 before DS:0x12). Characters 12–15
are first put out of the way (+2 = 0x7F80); then the place's troop chain
(+9, each troop's +1: loc_06603) is walked and each troop seated
(loc_0316E): in room 2; a troop not counted (+3 bit 0x20) in room 3 of a
fortress (kind ≥ 0x28); a Fremen troop in room 1 during a battle (DS:0x2B);
an uncounted Harkonnen troop nowhere. A Harkonnen troop gives the captain
(12; its +0x0F bit 0x10 from the troop's +3, DS:0xED/0xEE), a troop not
yours yet (+3 ≥ 0x80) the Fremen chief (14, DS:0x4756), yours the troop
leaders (15, DS:0x4758 + 2n, at most eight; troop 3 also DS:0x476B). In a
smuggler's village (kind 0x21) the smuggler stands in your room too. The
leaders after the first get the slot ids 0x10, 0x11… after the 16
characters (sal_read_position_markers @0x3DD4); the Play tab draws them as
figures 16, 17… and a click on one talks to character 15. Those DS words
lie past the saved data, so the seating is worked out from the place each
time.

**The Fremen's looks** (`fremenLook`, loc_09123 via loc_03D2F): the chief
and each leader are drawn by their troop, look 0x0E + troop id % 3
(0x0E blue, 0x0F brown, 0x10 green; FRM1/FRM2/FRM3 for the close-ups, also
the leader's face in the box on the map screen, whom loc_07A96 seats as
leader 0); at GameStage 0xC8 the leaders keep 0x0F. Look 0x10 (PERS
0x20/0x21) is drawn in 0xD7–0xDF, which only SIET1.HSQ sets: green in a
sietch cave.

**The troops' people** (`engine/roomTroops.ts`, loc_03127, run with the
room's menu loc_03093 on every room entry, after each talk and on loading;
ours from `markPresent`): characters 12–15 go nowhere first (+2 = 0x7F80),
then each troop at the place you're inside (its +9, then each one's +1,
loc_06603) whose people stand in this room (loc_0316E: room 2, a
fortress's 3 for troops with +3 & 0x20, 1 for yours while the Harkonnens
raid the place, DS:0x2B; a Harkonnen troop without 0x20 isn't shown) puts
someone there: one of yours its **chief**, character 15 (DS:0x10C8), the
troop in the next of 8 slots of DS:0x4758 ([476Ah] & 7: a ninth starts
again at the first; the prospectors, troop 3, note their slot + 1 in
DS:0x476B); a troop not with you yet **a Fremen**, character 14, DS:0x4756;
a Harkonnen troop its **captain**, character 12 (in chains when +3 & 0x10:
his +0x0F bit 4, DS:0xED = 0xFF, else the troop's +0x15). In a smuggler's
village (kind 0x21) he stands in the room too and you meet him
(loc_02318); then the place's talk variables are set (loc_0331E). Each
chief has a figure (the 2nd, 3rd… seated as ids 0x10, 0x11…,
sal_read_position_markers @0x3DD4; a click on one talks with his troop)
and a menu line (loc_030CA): 0x87 "Fremen
Chief", 0x88 "2nd Fremen Chief" … 0x8E "8th Fremen Chief", and from
GameStage 5 the prospectors' slot says 0x8F "Prospector Chief". A line
picked (loc_0937E: string − 0x87, 0x8F the prospectors' slot) puts the
slot in DS:0x476C, checks Chani's news (loc_01EBE) and takes the talk's
variables from that troop (loc_031F6), so each chief speaks of his own
troop; the Fremen talk with DS:0x4756's (loc_09373). His talk menu's
GIVE ORDERS TO TROOP (0x5A03): the talk ends, DS:0x46F3 = 1, the map
opens on you without its box (loc_05A1A) and the troop is picked
(loc_08685); see the map's troop menu below. Checked: the three sample
saves' characters 12, 14 and 15 stand exactly where the game put them
(Stilgar.SAV: troop 7's chief in Habbanya-Tabr's room 2); more chiefs and
the prospectors by linking troops in (`test/roomTroops.test.ts`).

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
| 3 | @0xA1F7 | a scripted scene, picked by the stage | ✓ |
| 4 / 5 | @0xA244 / A248 | a question: the ACCEPT / REFUSE / ARGUE menu, the choice goes to DS:0x9F (1/2/3) and DS:0x1A + 1; [476Dh] = 0 / 1 (an offer); the smuggler haggles | ✓ |
| 6 | @0xA1E8 | ends the conversation | ✓ |
| 8 | @0xA125 | by speaker: Jessica's powers (charisma, DS:0x1176, DS:0xD5); Stilgar's Water of Life once the line is shown (DS:0x0A bits 3 and 1, DS:0xD5 = 0xFF, the vision; charisma under 100 = death); the captain reveals a fortress; the smuggler's next offer (stage 0x3C); Duncan works out the Emperor's options and finds a bill | ✓ |
| 9 | @0xA157 | Duncan acts on your answer: the amount for the Emperor, or paying, refusing or putting off a bill; Stilgar starts the final attack (`convergeOnPalace`) | ✓ (the shipment itself leaves from the comms room) |
| 10 / 13 | @0xA25B / A28E | they hold up a screen, with a number on it for some phrases (DS:0x1984) / a window with the map round the place they talk about | ✓ |
| 11 | @0xA219 | the first time: GameStage + 1, the book's message (and Duncan comes to the palace at stage 1) | ✓ |
| 12 | @0xA235 | the first time: the next chapter, `set_game_phase((stage & 0xFC) + 4)` | ✓ |
| 14 | @0xA1ED | the first time: DS:0xC2 + 1 (the attack on the Harkonnen palace; 7 is the end) | ✓ |
| 15 | @0xA172 | Jessica: DS:0xF5 + 1 ("you look so tired"); Duncan: the Emperor's answer (messages 0x70B–0xC0B by DS:0xBE) | ✓ |

### The smuggler's shop

Six smugglers, one per Pyons village (appearance 0x21), each a 17-byte
record from DS:0x10D8 (ends at a byte 0xFF):

| Offset | Field |
|---|---|
| +0 | region (matched against the village's) |
| +1 | patience: answers before he stops haggling |
| +2 | flags: 8 met, 0x20 bill put off, 0x40 bill refused (a purchase clears both) |
| +3 | the day you last dealt with him |
| +4..+8 | stock of items 0..4 (harvester, ornithopter, krys knives, laser guns, weirding modules) |
| +9..+0x0D | prices: (p & 0x7F)·2 in DS:0xA0 units (×10 kg); bit 7 = restocked daily |
| +0x0E | word: what you owe him |
| +0x10 | the day of that bill |

* **Walking in** (loc_03127 → loc_02318, every room entry in a 0x21
  location): he stands where you are ([10A8h] = DS:4 / DS:6), his record is
  copied to DS:0x1C (flags), 0x1D (patience), 0x1F (days since the bill),
  0x20 (the bill), DS:0x10B4 points at it, DS:0x1E = days since your last
  deal (1 the first time, and he's marked met), no offer (DS:0x9D = 0), and
  the item to start from is (DS:0 & 7) mod [1141h]. The Play tab does this
  when you talk to him and DS:0x10B4 isn't his yet.
* **"Let me see if I have something for you"** (action 8, loc_02388): the
  story moves to 0x3C, his mood DS:0x9E = rand & 3, the day is noted, and he
  offers the next item he has in stock among the first [1141h] kinds (3;
  chapters 0x4C and 0x5C add laser guns and weirding modules): DS:0x11F1 =
  string 0xE8 + item (text code 0x83), DS:0x9D = its price. None left: DS:0x9D
  stays 0 ("I have nothing to trade at the moment").
* **Your answer** (the menu's handlers check [47C4h] = 13, the smuggler):
  * ACCEPT (loc_023E6): the price goes on his bill (+0x0E, DS:0x20; DS:0x22
    counts smugglers you owe), the day is noted, his stock − 1, and the
    location you're at ([114Eh]) gets the item (+0x14 + item).
  * REFUSE: one time in 8 (rand & 7 = 0) he insists, DS:0x9E |= 0x10 ("of
    the highest quality!") and the answer counts as ARGUE; otherwise he takes
    the offer back.
  * ARGUE: one time in 4 he insists; otherwise his mood moves on (+1 & 3,
    which picks his next line) and, unless (rand & 1) + answers so far ≥ his
    patience, he takes 1/8 off (loc_023D5: p − p >> 3); past his patience he
    takes the offer back ("Forget it!", or "I never haggle" at patience 0).
* **Duncan** (action 8, loc_02239): DS:0x1A and DS:0x20 = 0, DS:0x9F = 3 if
  you have spice; the Emperor's options (loc_022B1) at DS:0xB4..0xBA from
  his demand DS:0xBC (bx) and your spice (ax): ax < bx → ax, ¾ax, ½ax, ¼ax;
  else bx, ax and two of ¾ax, ½ax, 1.5bx, 2bx, with DS:0xBF bits 1–2 = how
  far above the demand you can go. Then a bill: the oldest one you haven't put
  off or refused, otherwise the next unpaid one after DS:0x113F (round
  robin); DS:0x11F7 = its smuggler's region (text code 0x86).
* **After your answer** (action 9, loc_024EE): for the Emperor (a question,
  [476Dh] = 0) ACCEPT sets DS:0xC0 = option ([1Ah] − 1) & 3 and DS:0x1158 =
  0xFFFF; the shipment leaves when you walk into the comms room (loc_035AD
  → loc_02566, `engine/emperor.ts`). For a bill (an offer, [476Dh] = 1) ACCEPT pays
  it (DS:0xA0 − bill, DS:0x1172 + bill, DS:0x22 − 1), REFUSE sets flag 0x40,
  ARGUE flag 0x20.
* **Random numbers** aren't saved (DS:0xD824 / 0xD826, seeded from the clock
  at start-up), so a haggle goes differently from the original's; tests fix
  the seed (`setSeed`).

### The book

Each page is a word in the saved CS block (CS:0xAA, 0xA2 bytes, before the
dialogue table in the save): `(line − 0xAA78) / 4 | speaker << 11`, ending
at DS:0x11BD (a 0 word after the last). The narrator's pages come from entry
135 (`bookMessage`), said silently whenever the stage changes.

A click on the book in the panel opens it over the picture (`BookLayer`):

* **The cover** (BOOK.HSQ picture 0) and the menu DS:0x2032: ALL TOPICS,
  PAUL ON DUNE, SPICE, THE FREMEN (dim while they have no page), Close book.
  A page's topic is its line's byte 2 & 0x1C (4, 8, 0x0C; 0 = none): a topic
  opens at its first page and turns only its own.
* **Turning**: the open book in the panel, left half back (DS:0x1E28), right
  half on (DS:0x1E36), its edges close it (DS:0x1E44 / 0x1E60); ← → and a
  click on the page's halves are ours.
* **A page** (loc_0B039): the paper is picture 3 tiled over 320×152 with an
  edge of colour 0x53; "And the Duke said to Paul:" (string 0xF3 + speaker;
  nothing for the narrator, 0x10) and the line, in the tall font, colour
  0x64, straight on both sides and centred up and down between the margins
  0x3C / 0x32 / 10 / 10 (DS:0x2265). A, D, E, L, O, P, S, T and U are painted
  as first letters (pictures 5–0x0D, widths @0xD0DA), an ornament (4) under
  the words, the topic at (0xFA, 0x8B) from page 2, the number at (0x132, 3).
* **Films**: twelve pages have one (DS:0x2426 → videos 0x19–0x24: IRULAN,
  SEQA, L, M, P, G, J, K, I, D, N, R), shown as a strip in the corner
  (pictures 0x0E + n); a click on it plays the film. After the last page:
  CREDITS.HNM.

### Logs: saving and loading

The game has four logs, DUNE37S1…S4.SAV. **Two are yours**: SAVE GAME /
LOAD GAME at the mirror, on the globe and at the end, with their day and time
written into the line ("Log 1: DAY  5 /  4.30 p.m.", loc_0B2CD; the sixteen
times of a day are string 0x117), then " SAVE SUCCESSFUL" for 300 ticks. **Two
it saves by itself** as you walk in from outside, before anybody speaks:
LAST ENTERING INTO A PLACE on every such step (DS:0x0B = 1, @0x3F72), and
LAST ENTERING NEW SIETCH the first time you walk into a place (its record's
+0x0A bit 0x10, @0x3F88). `beginWalk` calls `autosave` at the same two spots.

The Play tab keeps them in the browser (`redune.play.log.<slot>`), and one of
ours: **where you stopped**, kept up to date while you play, so a closed or
reloaded page loses nothing. The 📜 buttons list what's kept; ⤓ downloads any
of them as a real save, which loads in the original. RESTART GAME goes back to
the save you opened (the game's own beginning isn't in a save). EXIT GAME asks
first, like the game (DS:0x20B6), and closes the save.

### The story's chapters

`set_game_phase` only moves forward. It clears DS:0xFF, adds the book's
message, then for stages up to 0x6C calls the stage's handler (the table
@0x11E7). Rebuilt: 0x04–0x64 (doors opening in the palace, locations found,
Jessica, Leto, Gurney, Thufir, Kynes and Chani moving, charisma, messages and
news, the scenes some chapters start; 0x64, loc_01F13: Chani held in the
southernmost Harkonnen fortress none of your troops is attacking).

### Leaving and arriving

`ui_click_move_room` sets DS:0x0C to the room you head for, DS:0x23 = 1 and
the answer to yes, then the first character in the room (record order,
followers too) with a line for it in entry id×8+4 says it: at the start Leto
stops you at the door to room 4 until you've talked to him ("Where are you
going so fast? I have to talk to you!", condition 28). Unless the answer is
still yes you stay, and the conversation goes on. Then DS:0x23 = 5, the room
changes and the same happens once more on arrival (DS:0x1A = 1).

### Map and flying

Positions are a longitude word (a full turn = 0x10000) and a latitude
(−98..98, a map row each, south positive). Inside a location the position is
the record's +2/+4 (`get_map_position` @0x407E); outside, DS:4 = longitude and
DS:6 = latitude (a signed word; its low byte is never 0x80, which means
inside).

MAP.HSQ is one byte a cell in rows of different lengths, the equator row at
0x62FC; TABLAT.BIN's words, byte-swapped on loading (@0x00D1), give per
|latitude| the row's offset from the equator row and half its length. A
position's cell is `0x62FC ± offset + round(length × longitude / 0x10000)`.
At start-up every location's cell gets bit 0x40 and the record's +6 its cell,
the longitude snapped to the cell's start (@0x0169); in all three sample saves
all 70 locations' +6 and +2 are what that gives. The step table DS:0x4880
holds `0x10000 / row length` (rounded) per |latitude|: a step is about a cell
whatever the row.

TAKE AN ORNITHOPTER is offered at a location (DS:8 ≠ 0xFF), in a sietch or
the first two rooms elsewhere, when an ornithopter is free: the location's
+0x15 minus one for each of its troops (the chain from +9, next at troop +1)
whose equipment bits (+0x19, bit 6) use one. Taking off you're put in the
first room, DS:0x11C9 = 4, the route is set (DS:0x11C5 = the destination,
DS:0x11C7 = the heading to it, DS:0x11CC = 0x80), the mode gets bit 0
(`or [11C9h], mode >> 2`), DS:8 = 0xFF, the first step is taken, DS:0x114E =
0 and the location you left (DS:0x1150) has an ornithopter less.

The heading (loc_05133) is a byte, 0 north, 0x40 east, 0x80 south, 0xC0 west:
the latitude difference counts 256 times the longitude one (both halved first
if it doesn't fit a byte), and `0x20 × small / large` gives the angle within
the octant. Each step (loc_04B3B) passes an hour every 16 steps (DS:2 + 1),
steers for the destination (loc_051CB; on a route to a point, near a pole it
turns east or west instead), turns the heading into a direction with one part
±0x20 (loc_05198), moves `table × direction / 32` (latitude in 1/256 rows,
carried in DS:0x11CC, at most a row a step: a longer latitude step shortens
the longitude one to match) and takes the characters following you along.
Past ±0x60 you've crossed a pole: heading + 0x80, longitude + 0x8000.

Flying with someone (DS:0x10 ≠ 0), each location in the 9 × 9 cells around
you that isn't on the map yet and whose chapter has come (+0x0B ≤ GameStage)
is spotted if it's within ±0x60 of the heading: it's found (loc_0425B) and
becomes the destination (loc_04101). That's how Stilgar.SAV's flights end at
places nobody asked for.

**Celimyn-Tuek, the place nobody finds.** Record 69 (DS:0x870, lon 16886,
lat 39, 16 from Habbanya-Tabr and Habbanya-Tuek) starts undiscovered with
stage gate 0xFF, so it is never spotted from the air (GameStage stops at
0xC8), and no chapter's list (loc_0105B's tables) names it. Its neighbour
Celimyn-Harg, also 0xFF, is found at chapter 0x48. The code never reads its
address, it's no fortress (espionage, troops arriving and the green find
only those) and on foot you only reach your own place, so in the original
it stays hidden for good; everything else about it is a working sietch
(look 3, spice field 0x35 at density 140, a harvester, an ornithopter,
3 krys knives, no troop, no water). The Save editor's SIETCHES panel says
so and, for any undiscovered place, has **Reveal on the map**: the engine's
`revealPlace` (`engine/story.ts`, next to `discover`; loc_0425B: +0x0A bit 0x80 off, +0x0B = 0, a sietch counts in
DS:0x27) on the save's bytes; Tuono-Harg is left to the game, since finding
it moves the story to chapter 0x10. Once revealed, the original and the
Play tab fly there and walk into its cave like any other
(`test/hiddenPlaces.test.ts`). With our additions on it is
[the old testing station](#the-old-testing-station-celimyn-tuek) instead.

You land when the cell under you is the destination's (+6): a new random byte
DS:0xC5 (where people stand), the ornithopter stays there (+0x15 + 1), and
loc_04002 walks you in: DS:0x114E = DS:0x1150 = the record, DS:0x9A = DS:0x98
= 0, the location is found, you're in its first room (DS:4 = kind << 8 | 1,
DS:6 = number << 8 | 0x80, DS:8/9 = kind and number), a fortress or village
is marked visited, and the characters following you come along.

**Only a heading.** A click on the open desert instead of a place (di ≥
0xFFF0 at loc_04944) gives just the direction: DS:0x11CB = 0xFF, DS:0x11C8 =
1 (no steering), DS:0x11C5 = the place you left. You go on that way until
you choose otherwise: BACK TO STARTING POINT, TOWARDS NEAREST PLACE (from
chapter 0x32), CHANGE DESTINATION. With somebody along that's how places
not on the map are found.

**The Harkonnens' zone** (loc_04182, `zoneCheck`): in an ornithopter over
their cells (bits 0x30), on the way to one of their fortresses or nowhere in
particular, a warning the first step, then DS:0x4726 falls by 0x20 a step
and at the eighth you're shot down (the end, reason 2). A companion gives the
warning (DS:0x23 = 4, entry 132; loc_0366F picks the first or second face in
the panel by bit 7 of DS:0); alone it's on the instrument panel's screen
(string 0xBF). Not on a worm, and not on the way to a sietch or village.

**Riding a worm** (CALL A WORM in the desert or in a battle from chapter
0x4F; GO THERE RIDING A WORM in a place's box): the same journey with
DS:0x11C9 = 8 | 2. The first one is a chapter (0x50).

Choosing uses our flat map (every row stretched to the same width; TAKE AN
ORNITHOPTER, CALL A WORM, CHANGE DESTINATION or the 🗺 flat map button opens
it): the places found, you, and the route so far. The way itself is on the
screen (see "Journeys, battles and scenes on the screen"). SEE DUNE MAP
opens the game's own map screen (see "The map screen and the globe"). Flights from each sample save's location to every place on its map arrive
(49 of 49, tested), with the time, the ornithopters and the followers as
above.

### New places

The original keeps exactly 70 locations in a fixed table that ends with a
byte 0xFF at DS:0x8A8 (the troops start right after; the code's
`cmp word ptr [si], 0FFh` is a sign-extended byte, i.e. 0xFFFF), so new
places can't go there. A profile's `WORLD/PLACES.JSON` adds places for the
rebuilt game: each gets a record like the game's past the saved data
(location 160 on, DS:0x1264: DS:6 holds the number in a byte, so up to 96),
its cell is marked on the map, and everything above works for it (flying
there, the first room, being spotted with someone along). Its rooms and
outside view are those of the location it's "like"; it can have pictures of
its own (`HD/PLACE/<folder>/`, see [HD pictures](#hd-pictures)), and borrows
that location's HD pictures for rooms it has none for.

```json
{ "places": [ { "name": "Oasis of the Lost", "lon": 30000, "lat": 22, "like": "Carthag-Tuek",
               "found": "start", "ornithopters": 1 } ] }
```

`found` is `"start"` (on the map from the start) or a GameStage from which
it's spotted. The Play tab's map has an editor for this file (📍 New places:
＋, click the map, rooms like, found, ornithopters). The places aren't
written to the save, and a save made at one won't open there in the
original (the Play tab warns).

### The desert on foot

A room's exits 0xFC–0xFF lead outside (sietch room 1 is `[1, 2, 0xFE,
0xFD, 0xFC]`): `ui_click_move_room` @0x3F27 → loc_03FD2 takes the direction
`−exit` (0xFF north, 0xFE east, 0xFD south, 0xFC west), clears DS:0xE7 and
the place you're in (DS:0x114E; DS:0x1150 keeps it), puts you at the
place's position (record +2, +4 & 0xFF) and sets DS:8 = DS:9 = 0xFF.

Each step takes the word at DS:0x1454 + 2·direction (`[_, 0xFF00, 0x0001,
0x0100, 0x00FF]`) into loc_0B5CF: its high byte is added to the latitude
fraction (DS:6's high byte); a carry or borrow moves the latitude one row
(not past ±0x61), and its low byte, sign-extended, is added to the
longitude. So a step is a 256th of a row north or south, or one longitude
unit east or west: you barely move. With a fraction of 0 you're back on a
row, and loc_04002 lets you in when the cell is a location's (bit 0x40)
with the same longitude: walking back the way you came takes you home.

Each step outside also counts: [4735h] (not saved) up to 0x7F, and DS:0xF4
up to 0x14 (the hourly update takes it down; ≥ 0x10 is Paul's sunburnt
face, loc_0917A). After drawing, loc_03723 shows the sun (QSUN.HSQ) at the
20th, 36th, 52nd and 68th step, longer each time, and at the 68th you
collapse: loc_00E77 (DEAD3.HNM to the WORMSUIT music), 5 hours pass
(loc_00FD9), and @0x401F you wake up in the last place (DS:0x1150): room 2
of a sietch or Harkonnen place, room 10 of the palace, room 1 of a village
(@0x3780). DS:0xE7 goes up, which the arrival talk reads (Gurney: "You were
found unconscious in the desert...").

What you see (loc_0380C): close to the place you left, on its longitude,
its own views (sietch DS0–4, palace DP1/DP0/DP2/DP3, village VIL1–6 by
region, Harkonnen DF1–4 or DH0–3, by how many rows you are from it, the
table DS:0x1972); further away the dunes DN20–38, or VG01–10 when the place
you left is green (+0x0A bit 0) or a nearby cell is (& 0x30 == 0x10),
picked by `((lat << 8 | fraction) ^ lon) + 1` modulo 19 or 10. All under
the SKYDN sky for the hour.

The menu out there (loc_02FAA): SEE DUNE MAP, CALL A WORM (from stage
0x4F), WAIT FOR EVENING before hour 11 (to
hour 12) or WAIT FOR MORNING after (to the next day's hour 0).

**Longer walks** (rebuilt game only): a profile's `WORLD/DESERT.JSON`
`{ "cellsPerStep": 1, "collapseAfter": 400 }` makes a step a whole map cell
(up to 8) and moves the collapse (`null` = never; the sun comes 48, 32 and
16 steps before it). Walking onto a location's cell takes you in (also one
not on your map yet: then it's found).

**Your map** (not in the original; `engine/footMap.ts`, `ui/FootMapView.tsx`;
with the original's steps, in the Play tab and over the original game in the
Game tab). A step on foot moves you exactly one longitude unit (DS:4 ± 1) or
a 256th of a row (DS:7, carrying into DS:6: loc_0B5CF), so a step is one
square of a grid: x = longitude − the place's, y = (latitude·256 +
fraction) − the place's latitude·256, north = −y. The place you left
(DS:0x1150) is S at 0,0 (stepping back onto it takes you in, loc_04002); a
map cell is ~165 squares wide, so a walk never leaves the cell, which is
why this map has squares, not cells:

```
XXXXXXX     X  a square you've walked on
XXBSXXX     S  the place you left
X--XXXX     B  where a quest's path starts, at most 4 squares from S
X----QX     -  the path; Q its end, where a meeting waits
```

**Quests.** Some sietches have them (appearance below 0x20; `sietches`, a
share, the same ones all game: seeded by the location number), and each
of those gets a new one every few days (`every`, its own pace and phase:
`questTime` gives the quest's number k and the day the next comes). A quest
waits until you've been to its Q, then nothing until the next one; one not
done is replaced by the next. Quests done are remembered in the browser,
shared by the Play and Game tabs (`QuestLog`, "place:k" → the time on the
game's clock DS:2 it was done, an hour a tick, localStorage
`redune.quests.log`, the latest 1000, `game/questStore.ts`): one counts as
done only from that hour on, so going back to an older save brings it back,
even one from an hour earlier the same day. When the clock goes back (a save
loaded) the foot maps drawn since are dropped and drawn again; a quest done
since a map was drawn marks it met. Schedules built on the log stay in days
(`dayOf`: spots busy for days). A log from before
the hour stamps (`redune.quests.done`, game days) is moved once, each entry
to the first hour of its day (`migrateDayLog`, `dayStart`), so it counts
as before. They aren't written to the save. The quest list's **forget**
clears them.
Its path (`layPath`, seeded by the place and k, so walking in and out
doesn't change it) starts at B, any square up to `near` from S in any
direction, then goes on away from S along an axis B is off it, forward or
sideways, never back, so it never crosses itself or returns to S. What
shows of it depends on what Paul can sense (`reveal`, three levels):
without his powers only the squares you stand on, so B is found by walking
round S and the path by trying each way; with them (`telepathy`, below) B
shows once you're next to it, and the path's next square once you're on
the one before (not other path squares you happen to be next to); after
the Water of Life (DS:0x0A bit 1, `drankWaterOfLife`, set by loc_02CCF
when Stilgar's water doesn't kill you) B shows from afar, as soon as
you're out. Before the first reading where you are isn't known, so a new
map shows nothing but S. **A path goes one way** (`fm.followed`, the
furthest square reached in order, `fm.on`, where on it you are): from B
each step may go to the next square (or back along it, or off onto plain
desert and back on); reaching a later square by cutting across a bend
loses the trail (`fm.lost`): its squares are plain desert, with no clue
and no meeting at Q, until you're back at B. **Readings far apart** (the
Game tab polls 4×/s, 12×/s on foot, and a quick walker can step twice in
between) are filled in by `route`: the orders of the x and y steps that
keep you on the trail best (then over squares you've walked), a straight
line when the gap is longer than 10; a walk out starts again from S.

**What a path square shows** (`trailClue`, `game/trailClues.ts`): B and
the "-" squares are the plain desert view with one clue that someone
passed this way, seeded by the place, the quest and the square (the same
each visit, never twice the same kind in a row): on the dunes footprints,
a stone cairn, half-buried debris, a cloth on a stick, or one of three
quieter ones, something only a little out of place: the neck of a
half-buried water flask, two faint drag marks running off, a spent
thumper leaning in churned sand; in the green desert footprints, a cairn
among the plants, a broken dew collector, staked seedlings, or a narrow
stone-edged channel of damp sand, a dropped seed pouch with a few seeds
spilt, plants trodden flat one way. It's drawn over the view (`drawTrailClue`: on the
evenest sand among ten seeded spots in rows 118–142, lit like the sand
under it; pixel-sharp over the game's 320×152 view, smooth over an HD
one), or a profile picture `HD/TRAIL/<PHASE>_<KIND>.PNG` (DUNES_CAIRN,
GREEN_DEWTRAP …) replaces the view out in the open desert, recoloured for
the hour like the meetings' pictures. Play tab, and the Game tab over the
running game (`TrailClueLayer`). At Q the meeting
comes (`fm.met`; the kind is picked among those on, `pathKinds`, apart from
the squares; a patrol only with a Harkonnen troop to come from, the water
trader only by a sietch with a wind-trap with room; where the desert round
the sietch is green no patrol and no spice blow). Out of a place without quests the map
says so on the first step and names the nearest sietch on your map that
has one waiting; the Live panel / desert panel list them all, nearest
first (`questsUp`). The line under the map gives the way back to S
("3 north, 2 west"). What you've walked is kept per place and day until the
page closes (`FootMaps`, not saved).

```json
{ "quests": { "sietches": 0.5, "every": [2, 4], "near": 4, "length": [6, 12] } }
```

An older file's `"paths"` (Dec 2026: a chance a day at every place) still
gives the length.

**Which meeting** (`questKind`): drawn from the meetings that can happen
there and then, by `"weights"` (1 for any not listed, 0 = never; the
spice cache is 0.4, so it comes up about half as often as each other one:
7 % of early quests instead of 14 %), and never the one the sietch's
quest before had, worked out from its first quest on so it's the same each
time it's asked (0.03 ms at quest 200). Changing the weights changes which
meeting a quest has, not where its path runs.

```json
{ "quests": { "weights": { "spiceCache": 0.4, "cistern": 2 } } }
```

**When they come, and the hints** (`desert.ts`). No meetings at all, by
chance or at a quest's end, before you have stillsuits: `hasStillsuits` =
GameStage ≥ 0x04 (`STILLSUITS_STAGE`). The stillsuit maker's line after
"Here's some stillsuits for both of you" (DIALOGUE entry 113, record 3) has
action 12, the next chapter (2–3 → 0x04), and Leto's "We've got the
stillsuits. Good work Paul!" is said from 0x04 on. Before that your map
draws only where you've walked and says why there's no quest. The hints
(B from afar, the path next to you) need Paul's powers: `telepathy` = DS:0x1176 ≥ 2. That
word is how far Paul's mind reaches: 1 at the start, 30 after Jessica's
first line about his powers (loc_0A186, +0x14 each time), the whole planet
after the Water of Life. Below 2 the game only lets you talk to the troop
of the sietch you're in (@0x8731; also @0x86D6, @0x87DF), and from 2 on
troops elsewhere answer within that range (@0x7810). The Play tab's Game
state panel has a "Paul's powers" switch (1 ⇄ 30) to try both.

**The cell mini-map** (Play tab with longer walks, not in the original): 41 × 21 cells around
you, the places you know, a dashed line to the nearest one; your **trail**
since you left (`DesertWalk.trail`: DS:4 / DS:6 after each step, the place
you left first) in white; the place you came from (DS:0x1150) ringed, or
an arrow on the edge when it's off the map, with its distance. With the
original's steps (a 256th of
a row) the trail stays inside the cell you left. Three zooms (`ui/desertMapView.ts`, ＋ / −,
the buttons or the mouse wheel, remembered in the browser): **close**, the
cells as the game's area routine reads them (loc_0B56C); **region**, the
flat map (rows stretched to 398, as on the Play tab's map) 164 × 84 around
you; **Dune**, the whole flat map turned so your longitude is in the middle.
Pointing at a dot names it, with its distance and direction. The Game tab
(the original program) has none of this; its 🚶 Continue in Play tab opens
the save the game wrote last.

### Meetings in the desert

**Their pictures can be clicked, too** (`engine/meetingSpots.ts`, both tabs):
four to seven things in each of the fifteen `HD/EVENT/` pictures (the camp in
all five looks) and on each of the twelve village squares, there with a
meeting or, in the Play tab, without one. A click says what there is to see,
often a hint at what a choice is about; only what's lying there for the
taking is taken by it (the spice cache, a wreck's weapons rack, an old
cistern). The people on a village's square are found by their figure,
wherever `HD/VILLAGE/<TILE><n>.JSON` puts them. A **spy among the
deserters** gives himself away to whoever looks closely: one of the three
nearest has something that doesn't fit (before: only Paul's powers or Thufir
could tell). The areas are the Remaster pack's, as in the old station.
Tests: `web/test/spots.test.ts`.

Not in the original: `WORLD/EVENTS.JSON` in the profile, every meeting on
unless the file turns it off (switches on each meeting's card in the Rooms
tab → 🏜 Desert meetings, in the Play tab's desert panel and the Game tab's
Live panel; they write the active profile's file). With the original's steps they wait
at quests' ends (above); with the Play tab's longer walks stray Fremen
come by chance as below. The first one: **stray Fremen**. After a
step out there (not one that took you in, showed the sun or ended in a
collapse, and not while someone with you speaks), from the `after`-th step
since you left, a `chance` per step (the game's `rand` @0xE3CC) and at most
once every `everyHours` hours of game time, you come upon 2 to 4 Fremen
(PERS look 0x0F drawn into the view, their colours moved to a free block of
the view's palette). 💧 GIVE THEM WATER (it isn't counted) and they offer to
join the troop at the nearest sietch: the nearest Fremen troop (not
Harkonnen, occupation bit 0x20 clear, below 255) at a sietch on your map,
else the nearest one anywhere (then unnamed). ACCEPT adds 25–75 (`troops`)
to its population (+0x1A, at most 255) and recomputes DS:0xAA / DS:0xAC as
the results screen does; the save keeps it, so the original plays on with
the bigger troop. REFUSE changes nothing. They can't be walked past: they
need water, so the meeting only ends through it. 🚁 SEND TWO
ORNITHOPTERS (one from worm riding, GameStage ≥ 0x4F: `strayOrnisNeeded`)
gives them water and sends free ornithopters of the sietch you walked out
of (DS:0x1150, `freeEquipment` +0x15) to find the rest of the band: the
offer is half as big again (25–75 → 37–112, at most 255). The
ornithopters come back (none are spent); without enough of them the choice
is dimmed and says why (`strayOrniChoice`, `sendOrnis`).

```json
{ "strayFremen": { "on": true, "chance": 0.05, "after": 10, "troops": [25, 75], "everyHours": 16,
                   "text": { "meet": "...", "thanks": "... {place} ...", "joined": "{n} Fremen join the troop at {place}: {before} → {after}." } } }
```

Lines that can be replaced: `meet`, `thanks`, `thanksAlone`, `joined`,
`refused`, `left`.

**Removed** (Dec 2026): the **tracks in the sand**, which led to a place
not on your map yet whose chapter had come. A place found that way could
be far ahead of the story's own reveal, so they're gone, with the broken
patrol's survivors' tracks and the crashed trader's return. An
EVENTS.JSON that still names `tracks` or `traderReturns` (or weighs them
in `quests.weights`) loads without complaint and is written back without
them (`RETIRED_KINDS`). A pack place with `"onFoot": true`
(WORLD/PLACES.JSON, the map's place editor: 👣 only on foot) is never
spotted from the air, only found by walking onto its cell, which walks
you in and puts it on your map (`enterAt` → @0x401F). When stray Fremen
last met you isn't saved: reopening a save starts afresh.

Ten **finds** at quests' ends (`QUEST_FINDS`, `takeFind`, the botanists
among them), each with its
choices (`findChoices`) or WALK ON; four of them stay where they were met
(**permanent spots**, below); the save (or the running game) keeps what
they change:

| Meeting | Choice | What it changes |
|---|---|---|
| `spiceCache`: a smuggler's buried jars | TAKE THE SPICE | your spice, DS:0xA0 (tens of kg), + `kg` (250–750, a whole number of tens; at most 0xFFFF) |
| `wreck`: a crashed Harkonnen ornithopter | SALVAGE THE WRECK | at the sietch you left, laser guns +0x14 + item 3 and krys knives + item 2 (the counts the smuggler's sale adds to; at most 255), one row of `loot` by its odds (`rollLoot`, a 32-bit draw): 1 laser gun 40 %, 2 krys knives 30 %, a krys and a laser 20 %, 2 laser guns 10 % |
| `scouts`: a Harkonnen patrol (never where the desert round the sietch is green) | SEND YOUR FREMEN / BEND A SOLDIER'S MIND / STEAL THEIR LASER GUNS | `share` (8–20 %, at most a fifth) of the nearest Harkonnen troop with more than 20 men; three choices, each dimmed with its reason when it can't be made (below) |
| `cistern`: an old Fremen cistern under the plants | CARRY THE WATER HOME | the nearest sietch on your map with a wind-trap (+0x0A bit 0x20) and room gets `water` (20–50) in its reserve +0x1B (at most 0xFA); only where the desert round the sietch you left (DS:0x1150) is green: its +0x0A bit 0, or a green cell by it (`greenAround`, desert.ts's test) |
| `trader`: a wanderer with a water tank on his crawler (only by a sietch with a wind-trap with room: never at one without) | TRADE WITH HIM | water for the wind-trap of the sietch the quest is at (`homeSietch` = DS:0x1150, `traderDeal`), for one of `offers` that sietch (or your stock) can pay: 300 kg of spice / 30 water, 2 krys knives / 25, a laser gun / 30, a weirding module / 50 (+0x16 / +0x17 / +0x18 at that sietch, spice from DS:0xA0) |
| `crashedTrader`: a trader's crashed ornithopter (only from GameStage 0x4F, when Paul can ride a worm: CALL A WORM, `WORM_STAGE`) | GIVE HIM AN ORNITHOPTER / SEND FREMEN TO REPAIR IT | an ornithopter of the sietch you left (+0x15 − 1; only one its troops don't use, `freeOrnis` = travel.ts `freeEquipment`, else dimmed: "no ornithopter at X" / "X's ornithopter is used by its troops") for `spice` (2000–2500 kg in tens, to DS:0xA0); or, with a troop of yours there (`squadAt`, else dimmed), its Fremen mend his for `repair` (500 kg); a full stock takes what fits. Drawn: his ornithopter at `CRASH_ORNI` (renderView `orniAt`) and the trader (the smuggler's look 0x0D) beside it |
| `reverendMothers`: a Fremen Reverend Mother and her Sayyadinas in a small cave (only once Paul's powers have woken, DS:0x1176 ≥ 2) | FACE THEIR TEST / REFUSE THE TEST, then the answers | in their own view (`MOTHERS_VIEW` = DS0, a rock with a cave; Harah's look 0x08 three times): one of `questions` (14 of Fremen lore, `TRIAL_QUESTIONS`), its answers shuffled as menu lines (at most `MAX_ANSWER` = 24 characters; the widest default is 109 px of the menu's 130); a right answer adds `power` (1–10) to DS:0x1176, a wrong one takes as much away (never below `MIN_POWER` 2, never above 0xFFFF) and she says its `why`; refusing changes nothing |
| `spiceBlow`: a spice blow, the sand still settling (only from GameStage 0x4F, `WORM_STAGE`; never where the desert round the sietch is green: no spice blows out of wet sand) | HARVEST IT / GATHER WHAT YOU CAN | HARVEST: the field of the sietch you left gets `density` (20–60) more (+0x12, at most `DENSITY_MAX` 250), but with a harvester there (+0x14, else dimmed); `worm` % (35) a worm comes and takes it (−1) unless an ornithopter its troops don't use lifts it away (`freeOrnis`); GATHER: `spice` (100–300 kg) to DS:0xA0, at half the worm's chance you run with nothing |
| `deserters`: Harkonnen soldiers who've had enough (with a Harkonnen troop and a Fremen one) | TAKE THEM IN / READ THEIR MINDS or LET THUFIR QUESTION THEM / SEND THEM AWAY | `men` (5–15, never the whole garrison) leave the nearest Harkonnen troop for the nearest Fremen troop (+0x1A) and teach it their drill: army skill +`train` (4–12, +0x17, at most `TRAIN_MAX` 0x50 = Efficient); `spies` % (35) one is a spy: taken in unknown, the Harkonnens raid the troop (`raid` 10–25 % of it and the men taken in lost, no training, no charisma); probing first (Paul's powers, or Thufir with you; else dimmed) finds him: TAKE THE OTHERS IN |
| `botanists`: Fremen botanists who answer to no sietch | GIVE THEM WATER | met at a quest's end and staying there (a permanent spot), or, when a pack gives `place`, always on the same square near it (`square` [x east, y south] in steps, else 5–7 squares out, seeded by the place); F on your map once found; they ask `water` (15–25) from the nearest wind-trap that has it and give `spice` (300–500 kg), or once the camp has grown a spare harvester `harvester` % of the time (+0x14); both grow a quarter with each look; then they're busy `every` (3) days |

```json
{ "spiceCache": { "on": true, "kg": [250, 750] },
  "scouts": { "on": true, "share": [8, 20], "safeAt": 2, "risk": [50, 50], "seen": 20,
              "rewards": { "lasers": 25, "spice": 25, "orni": 15, "fortress": 25, "nothing": 10 } },
  "wreck": { "on": true, "loot": [{ "lasers": 1, "percent": 40 }, { "krys": 2, "percent": 30 },
                                  { "lasers": 1, "krys": 1, "percent": 20 }, { "lasers": 2, "percent": 10 }],
  "text": { "meet": "...", "done": "... {n} ... {place}: {before} → {after}.", "nothing": "...", "left": "..." } } }
{ "cistern": { "on": true, "water": [20, 50] },
  "trader": { "on": true, "offers": [{ "spice": 300, "water": 30 }, { "krys": 2, "water": 25 },
                                     { "lasers": 1, "water": 30 }, { "weirding": 1, "water": 50 }] },
  "botanists": { "on": true, "place": "", "square": null, "every": 3, "water": [15, 25], "spice": [300, 500], "harvester": 25 } }
{ "spiceBlow": { "on": true, "density": [20, 60], "spice": [100, 300], "worm": 35 },
  "deserters": { "on": true, "men": [5, 15], "spies": 35, "raid": [10, 25], "train": [4, 12] } }
{ "crashedTrader": { "on": true, "spice": [2000, 2500], "repair": 500 },
  "reverendMothers": { "on": true, "power": [1, 10],
    "questions": [{ "q": "What is fear?", "right": "the mind-killer", "wrong": ["a teacher", "a friend of the wise"],
                    "why": "Fear is the mind-killer, the little death that brings total obliteration." }] } }
```

A meeting can bring its own view (`FindEncounter.view`: the Reverend
Mothers' rock) and ornithopters (`ornis`: the crash); the Play tab draws
them in place of the square's view. The test has two steps: stage `met`
(FACE / REFUSE), `asked` (the answers), `done`; the Game tab's buttons
follow (`findChoices` again after each step). `questions` replaces the
whole list (the default ones aren't written back); a question's `why` is
optional ("The answer is …"). DS:0xD5, which Jessica's lessons set from the
power, is left alone.

**The Harkonnen patrol** (`engine/patrol.ts`; `findChoices` lists the
choices with what blocks them, the Play tab dims those menu lines and lists
each choice's odds under the meeting, the Game tab disables the buttons):

* **SEND YOUR FREMEN**, only with a troop of yours at the sietch the quest
  is from (`squadAt`: the most men, weighted by army level). The overview
  gives its men, job, army skill (+0x17) and level (skill / 16, the game's
  names COMMAND 0xD1…: On trial, Novice, Average, Efficient, Skilled,
  Expert), equipment (+0x19) and the risk. With surprise each Fremen counts
  twice, a quarter more per level: hurt = min(patrol, men · 2 · (1 + level
  / 4)). Your losses: `risk[0]` % chance (50) of losing 1 to `risk[1]` % (50)
  of the Harkonnen hurt at level 0, scaled by (1 − level / `safeAt`), so
  half that at Novice and none from Average (`safeAt` 2, the game's third
  level); the troop keeps one man (+0x1A).
* **BEND A SOLDIER'S MIND**, with Paul's powers (DS:0x1176 ≥ 2, else dimmed:
  Jessica hasn't told him yet): 0.8 · min(1, power / 100) of the patrol,
  × 0.5–1.25 by chance, between 1 and 80 % of it hurt; no risk. Power 30
  (Jessica's first lesson) hurts 12–30 %, after the Water of Life 40–80 %.
* **STEAL THEIR LASER GUNS**: 1 or 2 for the sietch (+0x17); `seen` % (20)
  a sentry sees you and you run with nothing.

A patrol with half or more hurt breaks (below that a 2 · hurt / men
chance), and its camp gives one of `rewards` by percent: 1–2 laser guns or
its ornithopter (+0x15) for the sietch, 150–400 kg of spice (DS:0xA0),
none of them getting back to their garrison (it loses the hurt, never below
10; DS:0xAC recomputed), or nothing. The garrison changes only then. An
older file's `men` is reported (no longer used); `text` can replace any of
the lines (`meet`, `fremen`, `fremenHeld`, `lost`, `safe`, `powers`,
`powersHeld`, `steal`, `seen`, `broke`, `lasers`, `spice`, `orni`,
`fortress`, `none`, `left`).

**Permanent spots** (`SpotKind`, footMap.ts `Spot` / `SpotMark`,
encounters.ts `spotsNow`, `spotOpen`, `spotMeeting`, `questMeeting`): four
meetings stay on the square where a quest ended and can be met again:

| Spot | Letter | A game has | Again after | On a revisit |
| --- | --- | --- | --- | --- |
| the botanists' camp | F | 2 | `botanists.every` (3) days | the camp's next trade; it grows a look each time |
| the Reverend Mothers' cave | M | 1 | 5 days (`afterWater.every` = 2 after the Water of Life) | another question; after the Water of Life their council's menu: raise, train, Fedaykin, the tau, the sight (below) |
| a spice blow | `*` | 4, one per region | 2 days | SEND A HARVESTER: a harvester of the sietch the quest started from (+0x14 − 1) renews its field by 2 or 3 levels (`RENEW_LEVELS`, a level = `DENSITY_LEVEL` 16 of +0x12, at most 250); dimmed without a harvester ("no harvester at X") or when the field is full |
| a cistern | C | 4, one per region | 3 days | its water again for the nearest wind-trap |

A region is the place's first name code (`LocationRec.region`, COMMAND
string region − 1): the two spots of a kind that keeps one per region never
share one. When a quest's meeting is a spot kind and the game hasn't its
share (`spotOpen`), the quest's Q becomes the spot (`FootMaps.spotFound`);
once the share is reached the kind isn't laid for new paths there, and
paths are laid round every spot's square (`layPath`'s `avoid`). From then
on the letter is on that sietch's maps once you've stood on it (or with
Paul's powers next to it; from afar after the Water of Life), the meeting
comes when you step on it, and a busy spot says when it can be met again
("in 2 days"). The save doesn't hold the spots: the browser keeps them in
the quest log (`QuestLog`), a spot as `spot|<kind>|<sietch>|<region>|<lon>|<latF>`
→ the hour found, each use `<key>:trade:<n>` → the hour, so an older save
forgets the spots found and the uses made after it. Caps and days per kind
are `spots` in WORLD/EVENTS.JSON (`max` 0–12, 0 = the meeting never stays;
`every` 1–60; the botanists' days stay `botanists.every`):

```json
{ "spots": { "botanists": { "max": 2 }, "reverendMothers": { "max": 1, "every": 5 },
             "spiceBlow": { "max": 4, "every": 2 }, "cistern": { "max": 4, "every": 3 } } }
```

**The Reverend Mothers after the Water of Life** (`engine/council.ts`;
DS:0x0A bit 1, set by loc_02CCF): the cave stops testing Paul. Its Reverend
Mother speaks to him as Muad'Dib and lists what she and her Sayyadinas can
do, one thing a visit, then the cave is empty for `afterWater.every` (2)
days. Every line is always listed, the ones that can't be done dimmed with
the reason under the picture; WALK ON uses nothing up. In the Play tab a
menu longer than the game's five lines turns pages with "Others...". The
first three work at the sietch the cave belongs to (the one its quest
started from), the last two at the **closest** place that fits: Paul's reach
is no limit any more (Jessica's line then sets DS:0x1176 to 0xFFE2,
loc_0A186), so none of them asks for it. "Closest" is in map rows
(`apart`): the longitude gap in cells of the row between the two places,
and the rows.

* **RAISE A NEW TROOP**: only once that sietch has a wind-trap (+0x0A bit
  0x20; dimmed until then: "no wind-trap at X yet: there's no water there
  for more mouths"), and only while it is still a Fremen sietch. The game
  has 67 troop records and every sample save uses all of them, so a new
  troop needs a free one (`raisePlan`, in this order):
  1. a lost Fremen troop already at the sietch (+3 bit 0x20) is gathered
     again;
  2. with fewer than 8 Fremen troops there (loc_085CC's limit), a record
     left by a removed troop (+4 = 0xFBC, a Harkonnen troop wiped out or
     merged) or a lost Fremen troop elsewhere becomes a new troop at the
     sietch: its map spot +6/+8 the sietch's, the stats of loc_075EA's troop
     changing sides (motivation 0x14 + 0..15, spice and army skill 0x0A +
     0..31, no equipment), `men` (100–227, Stilgar with you a quarter more)
     Fremen;
  3. else the closest troop on your map not working for you yet (+3 & 0xE0
     = 0x80, at a place you've found) is called to work for you where it is
     (with none, the reason says how many wait in sietches you haven't found);
  4. else the Fremen who come join the smallest of your troops at the
     sietch (at most 255 men a troop).

  Every troop raised is hired through **loc_066CE**, the routine the
  Fremen chief's "come with me" calls (@0x9620 from loc_0961B, the chief's
  troop = DS:0x4756; `recruitTroop`, troopWork.ts): only a troop with +3
  bit 0x80 that isn't Harkonnen (+0x10 bit 0x80); DS:0x28 + 1 (troops
  working for you; at DS:0x1178, 255 until chapter 0x48 sets it to DS:0x28
  + 2, `set_game_phase(0x4C)`); charisma + 1 (@0x6F78); +3 = (+3 & 0x20) |
  2 (waiting for orders), loc_06B25; +0x14 = the day (DS:2 >> 4); a place
  not claimed yet (+0x0B = 0) gets +0x0B = 2 and its area (loc_0644E,
  `claimArea` 0x20). loc_0961B then gives the prospectors (troop 3, DS:0x8E0)
  +0x15 and DS:0x36 + 0x18 and seats the room again. The Play tab's chief
  now hires his troop this way (`Talk.follow`).
* **TRAIN THE FREMEN**: the Sayyadinas teach your troops at the sietch the
  weirding way: army skill (+0x17) + `train` (4–10) for each of them not on the move (`skillUp`); dimmed with no
  troop of yours there.
* **SWEAR IN FEDAYKIN** (`fedaykinPlan` / `swearIn`): a troop there that the
  Sayyadinas have trained (the best fighters of them) becomes Muad'Dib's
  death commandos: army skill to its top (0x5F), motivation (+0x15) to 100,
  for `water` (40) of the sietch's reserve (+0x1B); `max` (3) troops a game.
* **SHARE THE TAU** (`tauPlan` / `shareTau`): the closest sietch or taken
  fortress with a troop of yours whose motivation isn't full: each troop
  there gains `motivation` (20–40, one draw), for `spice` from your stock
  (DS:0xA0): the top price × troops / 8, never under the low one (300–600
  kg); every `every` (5) days.
* **LOOK INTO A FORTRESS** (`sightPlan` / `lookInto`): the closest Harkonnen
  fortress on your map you don't know everything of: its men, equipment and
  stock, on the map's info layer from then on (all three stages of
  `intelOf`, `learnIntel`), and the troops the game hides there come to
  light (+0x10 bit 0x10, which its own espionage clears: loc_072B0); every
  `every` (4) days. It never puts a place on your map.

The rites are kept in the quest log by the game's hour, so an older save
forgets the ones held after it: `mothers|trained|<troop>`,
`mothers|fedaykin|<troop>`, `mothers|tau|<n>`, `mothers|sight|<n>`
(`councilPast`, `councilUsed`; both tabs call `spotUse` when a visit is
used). Training done before this log existed isn't in it: such a troop is
trained once more before it can swear.

`reverendMothers.afterWater` in WORLD/EVENTS.JSON: `on` (false: the test
goes on after the Water of Life), `every` (1–60 days), `men` (1–255),
`train` (0–80), and `fedaykin`, `tau`, `sight`, each with its own `on`
(false: not listed); the Rooms tab's Desert meetings card has one switch for
the whole council. The lines are `council`, `raised`, `regathered`,
`called`, `reinforced`, `trained`, `sworn`, `tau`, `sight` in `text`.

```json
{ "reverendMothers": { "afterWater": { "on": true, "every": 2, "men": [100, 227], "train": [4, 10],
    "fedaykin": { "on": true, "max": 3, "water": 40 },
    "tau": { "on": true, "every": 5, "spice": [300, 600], "motivation": [20, 40] },
    "sight": { "on": true, "every": 4 } } } }
```

**The botanists' camp** (`campEncounter`): each trade grows the camp, five
looks (`CAMP_LOOKS`: tents and a shade over a few beds → beds and a dew
collector → palms and a third tent → a wall → stone houses and a
wind-trap), drawn over the desert view by `game/campDraw.ts` (seeded
pieces, sharp at 320×152) or an HD picture per look,
`HD/EVENT/BOTANISTS<n>.PNG` (the plain `BOTANISTS.PNG` for any look
without one; Rooms tab → 🏜 Desert meetings has a card per look with a
template showing the camp and a prompt that keeps the five looks one
place). A pack that sets `botanists.place` pins one camp near that
sietch instead (logged `camp:<place>:found` / `camp:<place>:trade:<n>`, as
before; such entries in an older log come back as a spot).

**Charisma for deeds** (`engine/deeds.ts`, `doDeed`; `"charisma"` in
WORLD/EVENTS.JSON, raw amounts, 0 = none): the Fremen hear what you do in
the desert. Water given to stray Fremen +2, walking past them −2 (no
longer offered: they can't be walked past), the
crashed trader saved +2, a patrol broken +2, the Reverend Mothers' test
passed +4, a cistern carried home +2, the botanists helped +2, deserters
taken in +2 (raw DS:0x29, the game shows half). The game's own
`increase_charisma_by_al` @0x6F78 does it (`charismaUp`, troopWork.ts): at
most 0xC8, and every 4 points raise the motivation (+0x15) of each troop
working for you; a fall goes through loc_06FB0's rule (never below 1,
motivation down with it). In the game charisma is seen only on SEE RESULTS
("CHARISMA = n", @0xBDFA); the Water of Life needs 100 raw (@0x2CEE), and
"come with me" (loc_095C1) can be refused with a big army and little
charisma.

```json
{ "charisma": { "water": 2, "passBy": -2, "rescue": 2, "patrol": 2, "test": 4, "cistern": 2, "botanists": 2, "deserters": 2 },
  "companions": true }
```

**Companions** (`companions`, character flag 0x40 = follows you; off with
`"companions": false`): Gurney or Stilgar with you, your Fremen fight a
patrol one army level better (each); Stilgar also brings half as many stray
Fremen again and halves a spice blow's worm; Thufir halves the sentries'
chance when you steal laser guns and questions deserters; Chani strikes
one wrong answer from the Reverend Mothers' test and halves the water a
sick child needs; Harah finds half as much water again in a cistern.
Kynes isn't one: he leaves his sietch only at the end; nor are Duncan and
Jessica, who never leave the palace (even marked as following they change
nothing). The meeting's text says who helped.

**Quests that don't wait** (`"quests": { "timed": 0.25, "lasts": [1, 2] }`):
a share of the quests (drawn per sietch and quest from their own seed, so
the schedule of the others doesn't change) is gone `lasts` days after it
comes up, if that's before the next one. The map draws their B, path and Q
in orange (`TIMED_COLOURS`) until you've met them, the hint and the quest
list say "gone after today" / "gone in n days", and a gone quest is
neither listed nor laid ("…'s quest didn't wait: it's gone").

The **follow-ups** (the crashed trader coming back with a gift, a broken
patrol's survivors' tracks) were removed in Dec 2026: the trader already
paid for his rescue, and the tracks could reveal places early. Old
`follow|…` entries in the browser's quest log are ignored.

**Village squares** (`engine/villages.ts`; the meetings in
`encounters.ts`, `villageMeeting` / `villageUsed`; rebuilt game and the Game
tab): the six villages (location kind 0x21, regions 1/3/5/6/9/11) each have
two squares **V** beside their own, always on your map once you're out
(before the stillsuits too, quiet; `VILLAGE_TILES`): the **market square**
one step west (−1, 0) and **the houses** one step east (+1, 0), where the
village's life goes on. Each has a view of its own that stays the same
every visit: the village's close view VIL1–6 (by region: Arrakeen,
Carthag, Oxtyn, Haga, Ergsun, Sihaya), mirrored for the houses until the
profile has a picture (`villageTileView`). Each square has its meeting on
the village's own days: a phase seeded per village and meeting, `start =
day − ((day + phase) mod every)`, up while `day − start < min(lasts,
every)` and its key `village|<n>|<kind>|<start>` isn't done by the hour
(DS:2) in the quest log, so an older save brings it back like any quest.
Meetings come only from the stillsuits (GameStage ≥ 0x04); on other days a
square says what's next ("Market day comes in 2 days") and its quiet line
(`market.text.quiet` / `sickChild.text.quiet`).

* **Market day** (`market`, every 3 days for 1, on the market square): one
  deal, paid from your spice (DS:0xA0, 10 kg a unit). BUY A KRYS KNIFE:
  the village smuggler's krys price (his record's prices[2] × 10 kg; 200 kg
  without one) × `krys` (70 %), to the nearest sietch on your map that can
  keep it (+0x16 + 1, at most 255). BUY WATER: `water` (20–30) measures for
  `waterPrice` (150 kg) to the nearest wind-trap with room (+0x1B, at most
  0xFA). A choice you can't make is dimmed with why (the price and your
  stock, no sietch, no wind-trap).
* **A sick child** (`sickChild`, every 5 days for 2, at the houses): GIVE
  THEM WATER takes `water` (5–15) measures from the nearest wind-trap that
  has them (half with Chani: she knows the fever); charisma +2 raw (+1
  shown, the deed `child`); Paul's power DS:0x1176 + `power` (2; only once
  he has his powers, ≥ 2, so his reach doesn't come early); and the mother
  names a sietch near by (`childQuestAt`: the nearest on your map with no
  quest up, else the nearest), where a quest is then up until done
  (`told|<place>|<hour>` in the quest log, read by `questNow`). WALK ON
  turns her away: charisma −2 raw (−1 shown, the deed `childRefused`), and
  she's gone for her days.

Neither ever ends a quest's path (`pathKinds` leaves them out).

**Pictures and people** (`game/hdVillage.ts`, `ui/VillagePictures.tsx`):
a square's picture is `HD/VILLAGE/MARKET<n>.PNG` / `HOMES<n>.PNG` for
village view n, painted **without people**: the people are drawn over it
at their spots, so the square looks the same on a quiet day. They're not
the game's characters, each has an id (`QUEST_CHARS`: MERCHANT, BUYER,
WATERSELLER at the market; MOTHER, NEIGHBOUR at the houses), a picture
`HD/QUEST/<ID>.PNG` (else the HD/CHAR picture of the look they're drawn
from, else the game's pixels: `figurePicKey`) and a spot per square in
`HD/VILLAGE/<TILE><n>.JSON` keyed by id (`parseSpots`). The Rooms tab's
🏜 Desert meetings has a 🏘 Village squares section: pick a village and a
square, its template (the village view, or its HD picture when the
profile has one) and prompt, the picture, the people placed by dragging
(size, cut line, save / cancel / undo / reset, "show them" on or off), and
each person's own template and prompt.

The Remaster pack has all twelve squares and the five people. A person's
picture may be up to twice as wide as the game's figure it stands in for
(`fitWidePicture`, `wideBox` in `game/hdChars.ts`: a held-out hand or a child
in someone's arms isn't cut off). The smaller ones stand further back, so that
everybody's eyes are at the height of the horizon. They take 60 % of the hour's
light, from the ground's change since daylight (`peopleMap` in
`game/playHd.ts`), and while they're in the picture the bubble has four lines
at most, so it ends above their heads (`linesOver` in `game/bubble.ts`).

```json
{ "market": { "on": true, "every": 3, "lasts": 1, "krys": 70, "water": [20, 30], "waterPrice": 150 },
  "sickChild": { "on": true, "every": 5, "lasts": 2, "water": [5, 15], "power": 2 } }
```

### The old testing station (Celimyn-Tuek)

Not in the original: the sietch nobody finds is an abandoned building you
walk through room by room, like the palace (`engine/station.ts`). It's one
of the Emperor's botanical testing stations from before the spice, used
later by the smugglers of the house of Tuek. "Iron rusts only where there
is water." It stands on something much older, dark metal that never rusts:
in the shaft below it the botanists hung a worm, drowned it and took its
teeth and its Water of Life. What told them how is a thinking machine from
before the Butlerian Jihad, and when they understood what they were
listening to they left in one night. The round plates on the walls are how
it watches; the weather room can lean on storms because it does it.

**Where it lives.** Record 69 with place kind (+8) **0x1F**, which no place
of the game has. loc_03EFE @0x3EFE finds a room's exits through a word per
kind at DS:0x13C4 + 2 · kind; for 0x1F that's **DS:0x1402**, 0x134C in the
EXE (a sietch's layout).

*What was done* there is saved: 0x68 bytes, **DS:0xBC06..0xBC6D**, at the end
of the saved dialogue area that DIALOGUE.HSQ (0x1190 of 0x11F8 bytes) doesn't
fill: zero in every sample save and read by nothing.

*The rooms*, 44 records of 5 bytes `[section, up, right, down, left]`, follow
from that (`stationRoomRecord`, `DOORS` in `engine/stationLayout.ts`) and
aren't saved. The running game finds them at **DS:0x2306..0x2405**: 256 zero
bytes in the EXE's own data after a file name. No instruction and no table
in the EXE points into them, no copy or clear runs over them, and they're
still zero in a memory dump of the running game. That's room for 51. (Until
version 5 the rooms sat in the saved bytes, and sixteen filled them.)

| Offset | Size | What |
|---|---|---|
| 0xBC06 | 3 | "RS", version 7 |
| 0xBC09 | 6 | rooms whose page was read (a bit each, room 1's first) |
| 0xBC0F | 8 | the west wing's tiny finds (a bit each, `FINDS` in `stationWest.ts`) |
| 0xBC17 | 2 | the west wing: 1 the west line, 2 the sand dug through, 4 the far tower's key, 8 Wen laid to rest, 0x10 the lamp lit, 0x20 the old call off, 0x40 the little makers released, 0x80 the crawler dug out; and what people opened (the gates below): 0x100 the hall, 0x200 the near tower, 0x400 the shaft's guns, 0x800 the storm masts, 0x1000 the garden's beds, 0x2000 the vault's mist |
| 0xBC19 | 1 | how far the mouse is on its way |
| 0xBC1A | 4 | hours when the signal room and the lamp are ready again |
| 0xBC1E | 6 | rooms you've set foot in (a bit each): the plan |
| 0xBC24 | 1 | rooms in use again: 1 the stove, 2 the mess hall, 4 the infirmary, 8 the drill floor, 0x10 the seed school, 0x20 the chart room, 0x40 medicines picked, 0x80 the papers being sorted |
| 0xBC25 | 6 | the day the rooms' good was counted up to (+ 1), and the hours when Paul can sit down with them again and the papers are sorted |
| 0xBC2B | 2 | the hour your people will have another go after a try that went wrong |
| 0xBC2D | 2 | who lives there for good, a bit for each crew (`stationCrews.ts`) |
| 0xBC2F | 42 | free |
| 0xBC59 | 1 | flags: 1 power, 2 seeker gone, 4 crates, 8 logbook, 0x10 vault open, 0x20 shutter, 0x40 ornithopter mended, 0x80 garden in flower |
| 0xBC5A | 2 | free (the rooms read, until version 5) |
| 0xBC5C | 1 | two bits each: the vault's sign; what was taken from it; the worm's teeth (1 taken, 2 laid to rest); the machine (1 used, 2 sealed, 3 broken) |
| 0xBC5D | 1 | waterings (low half), victories the machine gave (high half) |
| 0xBC5E | 12 | hours (DS:2) when the gallery or the dial, the pump, the weather room, the seedlings, the machine and the press are ready again (0 = now) |
| 0xBC6A | 1 | flags: 1 the stairs climbed, 2 the blue water shared, 4 something knocked back, 8 the satchel found, 0x10 the main line, 0x20 the third pipe, 0x40 the press |
| 0xBC6B | 1 | the robot: its parts (1 heart, 2 arm, 4 eye), 8 it has been awake, 0x70 its job (1 search, 2 fortress, 3 water), 0x80 Thufir has asked it |
| 0xBC6C | 1 | the day it's back (the game's day, low byte) |
| 0xBC6D | 1 | its story: 1 / 2 / 4 what it remembers (glass, globe, moulds), 0x18 how it ended (1 let go, 2 sent in to the machine), 0xE0 trips with water |

Older saves are brought up to date as they're opened, in either tab,
wherever Paul is (`update`), and what was done stays done: version 1 had
nine rooms, version 2 twelve, versions 3 to 5 sixteen, with the gate hall as
room 2, 4 and 3. Whoever stood in a room whose number changed is still in it.
Version 6 had hardly a door shut: what somebody has *done* there stays done,
and the gates it takes to have done it are open (`gatesFromPast`: anything
done or taken digs the hall out, something from behind the near tower takes
the tower, the stairs or the teeth silence the guns, …); rooms Paul only
walked through open none. Every shut door is shut from one side only, so
nobody is locked in. To try the gates on a station that has been explored:
Save editor → Sietches → Celimyn-Tuek → **Start the old station over** (`startStationOver`).

So everything done there goes with the save, and loading an older one brings
the older station back. In plain DOSBox, without our tool, DS:0x1402 is the
EXE's and the rooms are a sietch's caves; nothing else changes.

```
                                                                                   12 Machine room
                                                                                   │
                                    14 Globe ── 13 Glass hall ── 44 Smooth ─────── 11 Worm hall ── 15 Moulds ── 16 Workshop
                                                                    passage        │
                                                                                   10 Shaft
                                                                                   │
 36 Lamp room      29 Infirmary 26 Signal  23 Lockers ─ 21 Wash ──── 19 Kitchen    │
 │                 │            │  room    │              house       │            │
 35 Far ─ 28 Drying 27 Dark ═══ 25 Tower ─ 22 Crossing ─ 20 Passage ─ 18 Mess      6 Long gallery ─ 8 Seed vault
 │ tower  │  room ─┤ passage    │          │                           │  hall      │
 34 Sand ─ 33 Filter 32 Crawler 30 Tanks   24 Records    2 Quarters ─ 3 West ───── 17 Gate hall ─── 5 Hangar ─ 7 Weather ─ 9 Garden
   lock   │  room ─┤  bay                  │                           │  corridor  │                │         room
          41 Stores ─ 40 Buried ═ 39 Sanded ─ 38 Crossing ─ 37 Wall ─ 31 Outer      1 At the door    4 Cistern
                      passage     passage       in the sand    passage   passage
                                  │                            │
                                  43 Den                       42 Buttress
```

(═ shut by something of the wing's own; the other shut doors are below. From
the dark passage a chute drops into the crawler bay, one way.)

**Three rooms have the numbers they have**, because the game does something of
its own in every sietch room of that number:

* **Room 2**: it seats the place's troops there (loc_03127), and their
  leader stops you on the way to any room above 3 unless Stilgar is there
  (DIALOGUE entry 124, "Wait… I haven't finished yet!"; its condition reads
  DS:0x0C, the room you head for). So it's the quarters, whose only way out
  is **room 3**, the corridor: your people have the bunks and Paul walks past
  them freely. As room 2 the gate hall was shut off by a troop there.
* **Room 4**: a sietch's pool. `room_frame_task` @0xC0B6 (added @0x3A7C for
  room 4 of any place kind below 0x20) lets a ring run over the picture every
  12 ticks (DN386's second effect table, 0x0C @0x2646) and drips when it comes
  round. So it's the cistern, with the pool's own cave (0x7D). As room 4 the
  gate hall had rings running over its sand.

A sietch has twelve caves to draw, so each stands for several rooms here. A
room and all the rooms next to it have different ones, though: with the room
you're in known, a cave can only be one of them, and that's whose HD picture
goes over it (`game/hdStation.ts` `roomsAround`; the Game tab keeps the caves'
plates and changes only the pictures on them, `game/stationSet.ts`).

The game keeps nothing by room number that 44 of them could run over: its
one list by room (@0x1985, the picture of who's where) leaves out those above
12, and an exit is a signed byte.

A shut way leads back into the same room until it opens (the compass is
only redrawn when the room changes).

**Finding it** (from chapter 0x48, `from`): spotted from the air like any
sietch, or told of by people met in the desert (`stationRumour`, once). On
foot only with a pack's longer walks (WORLD/DESERT.JSON): the original's
steps never leave the place you came from. Its store is empty at first.

* **Gate hall.** Full of sand until a troop digs it out (the gates, below).
  The steel door ahead opens once the generator runs. LOOK
  AT THE PLATE (what it's like says what became of the machine); under the
  fallen wall plate a satchel: 1–2 bulbs and a warning, once.
* **The west corridor** leads from the gate hall to the quarters, and up and
  down into the west wing (below).
* **Quarters.** The logbook's riddle names the vault's sign (one of four,
  drawn when the station is made). With power, the work list on the board
  by the doorway: the three jobs below. The smugglers' crates: 2–3 laser guns
  and 2–3 krys knives for the closest sietch.
* **Cistern.** With power, every 3 days: 20–35 water for each of the two
  closest wind-traps with room, or water for the garden.
* **Hangar.** A power cell out of a free harvester or ornithopter of the
  closest sietch with one starts the generator, which also opens the hatch
  to the weather room. For 500 kg the old
  ornithopter is mended: a free one parked at the station.
* **Long gallery.** A hunter-seeker hunts what moves: STAND STILL gets you
  past; snatching it is even odds (sure after the Water of Life, +charisma);
  running never works. A failure shuts the gallery for a day. Then the
  vault's dial with the four signs: a wrong one jams it for 2 days. KNOCK
  ON A PLATE: something knocks back, once.
* **Seed vault.** Three crates, one can be taken: 10 bulbs, 3 weirding
  modules or 1 atomic. Then it shuts for good.
* **Weather room.** The shutter to the garden. Every 4 days one of: a storm
  over the closest place the Harkonnens hold (15–30 % of its men), or the
  spice at the three closest sietches prospected.
* **Garden.** From the first watering on something is coming up (a picture of
  its own, `SPROUTING`); three bring it into flower (charisma, another
  picture: section 0x7C); then 4–6 bulbs every 4 days.
* **Shaft.** Its stairs are taller than a man: from GameStage 0x4F (`climb`,
  Paul's maker hooks), or with Stilgar or Chani along.
* **Worm hall.** The last door opens by itself once you choose about the
  teeth: 3–5 krys knives for the closest sietch and charisma −4, or +4 for
  laying them to rest. The blue water, once, after the Water of Life or with
  Chani: motivation +20–40 for your troops at one sietch.
* **Smooth passage**, between the worm hall and the glass hall: a groove worn
  into dark metal by feet, and prints of twenty-one bare pairs of them that
  all go one way.
* **Glass hall, globe, hall of moulds.** Nothing to win there: glass columns
  with empty harnesses, Arrakis as it was with its seas, moulds in the shape
  of men. Each has two things to look at.
* **Workshop.** A robot the botanists were mending. Its heart comes out of a
  free harvester, its arm out of an ornithopter, its eye out of a laser gun,
  each from the closest sietch with one to spare, in any order. With the
  third it wakes, and that costs 10 charisma as the game shows it
  (`robotWoken`, −20 raw): machines like it were outlawed long ago. What it
  does from there: "The robot" below.
* **The machine room.** The machine speaks of what you did with the teeth; the
  Fremen with you stay outside. ASK IT FOR A VICTORY, every 5 days: 40–60 %
  of the closest Harkonnen garrison marches into the desert, charisma −6;
  after the third it can't be sealed or broken any more. SEAL IT IN:
  charisma +2, shut for good. BREAK IT: a free atomic of the closest sietch
  with one (the seed vault can supply it), charisma +8, motivation +15 for
  every troop, and the weather room's storms and sands stop for good.

**The west wing** (`engine/stationWest.ts`). From outside the station is
mostly the long wall that runs off to the left with its slits and buttresses,
and two round towers behind it. That's these 26 rooms and the corridor: a
labyrinth of two rows that keep meeting, with dead ends, a one-way chute and
doors that open late. Many rooms are only passed through, and nearly every one
has something small in it: `FINDS`, thirty of them, each once. Pouches of
spice (30–150 kg), a krys knife or two, a laser gun, bulbs, water for a
wind-trap; and what the wing's own business needs:

* **The west line.** Three fuses lie in the wash house, the records office
  and the smuggler's den. In the cabinet at the near tower's foot, with the
  generator running, they light the wing, open the steel door there and show
  what couldn't be seen in the dark.
* **The second shift.** Nine people never came off on the last night. Eight
  of their tags hang where they worked (the roster in the locker room says
  where); on the board there they give up the far tower's key. Up there is the
  ninth, Wen, who kept the lamp lit for the others. LAY WEN TO REST: charisma
  +4 (`wen`).
* **The lamp.** With its spare lens (in the stores) and the west line it burns
  again: charisma +4 (`lamp`), and every 4 days people who saw it join your
  closest troop (10–25).
* **The signal room.** Once the old call is switched off, every 4 days one
  of: LISTEN TO THE HARKONNENS (everything about the closest place of theirs
  you don't know all of, kept like what spies learn), or SPEAK TO YOUR PEOPLE
  (motivation +3–6 for every troop).
* **The mouse** is always one room ahead (`MOUSE_WAY`: its page opens by
  itself where it is). Follow it home and it shares its seeds, and Paul's
  power goes up by 1 (once he has his powers).
* **The tanks.** Once the third pipe is clear, the little makers go down it:
  spice density +15–25 at the station.
* **The infirmary's** medicines: 10–20 men of the closest troop back on
  their feet.
* **Work for a troop** (or the robot): dig through the sand, which joins the
  two ends of the passage behind the wall, and dig out the botanists' own
  crawler, a harvester for the station.
* **The sand lock** lets you out into the desert to the west; it only opens
  from inside.
* **The plan** hangs in the records office. Once taken, both tabs draw the
  rooms you've been in, the ways you've seen and not taken and the shut doors
  over a corner of the picture (`stationPlan`, `ui/StationPlan.tsx`).

**Rooms in use again** (`engine/stationUse.ts`). With the west line on, a troop
of `crew` (30) men there can put five rooms of the wing back into use, for
200 kg of spice each and something of their own. It has to be people: the robot
does the heavy work elsewhere, but nobody would sit down in a room it has made
ready. Each room has two looks, before and after (`HD/STATION/<ROOM>INUSE`), and
while a troop is there its Fremen stand in it. From then on it does **every
troop at the station** good, once a day; so a tired or beaten troop can be sent
here to recover:

| Room | What it takes | A day, for each troop there |
|---|---|---|
| Mess hall | the stove in the kitchen lit (200 kg), and second shift off (its tags on the board, Wen at rest): nobody sits down where nine dead people are still expected | motivation +4 |
| Infirmary | medicines picked in the drying room | 5 men, up to 200 |
| Drill floor (the crawler bay) | the crawler dug out; a laser gun to practise with | army skill +3, up to 63 |
| Seed school (the drying room) | 2 bulbs | ecology skill +3, up to 63 |
| Chart room (the records office) | the papers sorted, which takes 3 days | spice skill +3, up to 63 |

63 is the top of "Efficient": beyond it only fighting and the Reverend Mothers
take a troop. Opening the mess hall also gives every troop of yours +2
motivation as word gets round, each room is a deed (`room`, +2 raw charisma),
and in the mess hall Paul can SIT DOWN WITH THEM every 2 days: motivation
+5–10 for the troops there, and somebody mentions a room that still has
something small in it. `roomsWork` counts by the game's days: the Play tab calls
it as time passes, the Game tab at every reading (`workRooms`: only the bytes
that changed are written); days nobody counted (a save played on in plain
DOSBox) are made up for, three at most. EVENTS.JSON `station.rooms`: `spice`,
`mess`, `sick`, `full`, `drill`, `school`, `charts`, `top`, `word`, `meal`,
`meals`, `sort`, `seeds`. The board in the quarters lists the rooms that are
left, the map's card those in use.

**The gates** (`engine/stationGates.ts`). Paul finds the door, the hall, the
corridor and the quarters; the other 40 rooms want something first, and
nearly always people.

| What's shut | What it wants | The choice |
|---|---|---|
| the hall's way right and the corridor's two stairs: the hangar, the cistern, the near half of the west wing | sand: a troop, `crew` (30) men in all | DIG OUT THE HALL |
| the gallery, the weather room | power: the generator (hangar) | A HARVESTER'S / ORNITHOPTER'S CELL |
| the gate at the gallery's end, and everything below it | the main line (hangar), once the hunter-seeker is gone | COUPLE THE MAIN LINE |
| the near tower, and the far half of the wing behind it | fighters: the crew of a Harkonnen ornithopter holds it | TAKE THE TOWER (army, sure at 32) |
| the shaft's stairs | fighters: the main line has woken two old guns, pointing down | SILENCE THE GUNS (army, 48) |
| the storm shutter, LEAN ON A STORM, READ THE SANDS | people who know plants and weather: every needle says storm | SET THE MASTS (ecology, 32) |
| the garden's water | the beds are salt and dead roots | WORK THE BEDS (ecology, 48) |
| the vault's crates | a mist that keeps the seeds asleep, and whoever breathes it | DRAW OFF THE MIST (ecology, 63) |

The last five are **tried** (`gateTry`), by the troop there with at least
`crew` men that's best at it. How often it works is in the menu ("SET THE
MASTS  59 %"), and who goes, with what, and what it costs if it goes wrong
in the bubble while the pointer is on it: `least` (25) % with next to no skill
up to 100 % at the gate's own skill (+0x17 army, +0x18 ecology; a troop with
none at all can't try), + 5 for krys knives, 10 for laser guns, 15 for
weirding modules, 10 each for Gurney and Stilgar with Paul; for plants + 10
for bulbs and 10 for Chani. **A failure** costs that troop 10–20 % of its men
(never the last one) and every troop there 8 motivation (`motivationDown`,
the game's own, with its floor of 4), and nobody tries anything again that
day. A success teaches them (+ 2 skill); the tower also leaves 1–2 laser guns
in the station's store and the guns 2.

SEND FOR DIGGERS / FIGHTERS / PLANTERS (`troopFor`): when nobody there can do
it, or somebody better could come, the best trained troop Paul can reach
(for digging the closest) is sent with the game's own order (loc_084A6,
`sendTroop`), with its odds and the hours it needs in the bubble; nobody who's
fighting, spying or prospecting.

What's shut says so (`shutWays`: sand, power, fighters, plants or something
to find, and in words). Walking into it: in the Play tab the bubble says
what's in the way and the menu opens on what to do about it; in the original
a shut door leads back into its own room, which leaves DS:0x0B = DS:0x0D, and
the note over the picture says it. On the plan each shut door has the sign of
what it wants (`game/gateIcons.ts`). **What comes next** (`trails`): the way
down, the garden, the vault and the west wing, each one step at a time and
only once you've seen its start; the board lists them, the strip shows the one
of the room you're in (in the west wing the wing's, else the way down).

EVENTS.JSON `station.gates`: `tower`, `guns`, `masts`, `beds`, `air` (the
skill that makes it sure; 0 = always), `least`, `lost` [from, to] %, `morale`,
`rest` (days). Checked with `test/stationGates.test.ts`, in the Play tab at
every gate and in the Game tab with a stand-in for the original (a troop sent
for, the hall dug out and the game's room table with it, the tower lost once
and taken the day after).

**Who lives there** (`engine/stationCrews.ts`). Most of the work leaves
something that has to be looked after, so when a troop has done it a few of
its men stay for good: they come off its +0x1A (for a gate that's tried, off
the troop that tried it; else off the biggest there) and never go back.

| Crew | Men | Room | After the choice | What they do |
|---|---|---|---|---|
| sweepers | 4 | the gate hall | `digHall` | keep the sand out |
| mechanics | 6 | the hangar | `main` | look after the generator |
| smiths | 4 | the hangar | `press` | keep the press warm (the press a day sooner) |
| pump men | 5 | the cistern | `pipe` | look after the pump (the pump a day sooner) |
| weather watchers | 3 | the weather room | `masts` | watch the weather (the weather room a day sooner) |
| gardeners | 6 | the garden under the dune | `beds` | look after the beds (the seedlings a day sooner) |
| guards | 6 | the foot of the tower | `takeTower` | hold the tower (the signal room a day sooner) |
| sentries | 2 | the shaft | `guns` | listen at the shaft |
| cooks | 2 | the kitchen | `stove` | keep the fire in |
| healers | 2 | the infirmary | `sickbay` | sit with the sick |
| drill masters | 2 | the crawler bay | `drill` | teach whoever comes |
| teachers | 2 | the drying room | `school` | look after the trays |
| chart readers | 2 | the records office | `charts` | read the charts |

The choice says how many stay, in the bubble, before you make it, and the
answer says out of which troop. A job is never held up by it: when no troop
there would be left with a man, when the robot did the work, or when it was
done in an older save, the room offers it afterwards (LEAVE 6 MECHANICS,
choice `stay`). They're hands: the `crew` (30) men the station's own work
takes are those of the troops there and those who live there (`workers`), so
with everybody moved in (46) it runs without a troop. What they look after is
ready `sooner` (1) days earlier (`daysWith`), never in less than one.

You see them: `WORKERS` says who stands where in a room, and
`pictureFor` draws them over any look of it (`HD/CREW/<ID>`, `game/hdCrew.ts`;
one of the profile's Fremen until there's a picture), in the light of the room
round them; a troop's people make room. They can be clicked, and say something
else from one day to the next. The board and the plan have a small man for
rooms somebody lives in, the work list in the quarters names them all, and
starting the station over sends them away. EVENTS.JSON `station.crews`: how many of each (0 = nobody
stays) and `sooner`. Checked with `test/stationCrews.test.ts`, in the Play tab
in all twelve rooms and in the Game tab with a stand-in for the original (the
hall dug out, 148 → 144 men; the tower taken, 128 → 122).

**The status board** (`engine/stationBoard.ts`, `game/boardRender.ts`,
`ui/StationBoard.tsx`; both tabs, over the room and never in the way of the
compass). A strip at the bottom right shows the power lines, how many things
are ready anywhere, the instruments of the room you're in and what comes next; ▾ folds it to
its first line (remembered in the browser). A click on it opens the whole
board: the upper level, the levels below and the west wing, a line per
instrument with its lamp (dark = off or in need of something, amber = waiting
for a day to come, green = ready now, gold = working, crossed out = gone for
good) and a word or two; pointing at a line says why at the foot. Click or Esc
closes it. It draws with the game's small font and the menu's colours. Only
rooms you've walked through are on it, so it gives nothing away, and what it
calls ready is what the room's own page would let you do (`roomPage`,
`stationVisit` without going there). It reads the game and writes nothing.
On the plan, rooms whose lamps burn are brighter (`roomLit`). Checked with
`test/stationBoard.test.ts`.


**Work for a troop.** The station is a sietch of the game's, so MOVE TROOP
reaches it, and a troop there can mine the field it lies on by the game's own
rules. The station's own work takes `crew` (30) men of yours who are there,
and what they brought with them (`there`: free in its store, or in a troop's
hands):

1. **Couple the main line** (hangar): a harvester's cell and an
   ornithopter's. Light in the gallery and everything below it.
2. **Clear the third pipe** (cistern, once the main line is on). Then, every
   3 days with the pump: FLOOD THE DEEP SAND for 2 bulbs (the station's, else
   the closest sietch's): spice density +30–50 (+0x12, at most 250), the
   field bigger by 30 (+0x11, so it lasts longer) and prospected. A worm
   comes 25 % of the time and takes a harvester that's there, unless an
   ornithopter is there too.
3. **Set up the press** (hangar, once the main line is on): a laser gun for
   its cutting head. Then, every 2 days, one of: a harvester (400 kg), an
   ornithopter (1000 kg), a laser gun (a krys knife and 400 kg), a weirding
   module (2 laser guns and 800 kg). It goes into the station's store.

**The robot** (`engine/robot.ts`), once it's awake. It takes one job at a
time and is away for days; the workshop stands empty until it's back
(HEAR ITS REPORT).

* **SEND IT TO SEARCH** (3–4 days): it finds one permanent spot you haven't
  met yet (a cistern where it's green, a spice blow from GameStage 0x4F, a
  botanists' camp) by one of the four sietches closest to the station that
  has room for one, within the game's limits (`spotOpen`), where a quest's
  path from there would end (`layPath`). It goes into the quest log like a
  spot met on foot. It never finds the Reverend Mothers, and never shows a
  place.
* **SEND IT TO A FORTRESS** (4–5 days): at the closest place the Harkonnens
  hold it breaks 2–4 laser guns, 1–2 ornithopters and 1–2 harvesters, free
  ones first, then out of the garrison's hands. No man is hurt. 20 % of the
  time it's seen and comes home without its arm: another ornithopter mends
  it, without costing charisma again.
* **SEND IT WITH WATER** (2 days): charisma +2 as shown (`robotWater`) for
  each of the first five trips: what waking it cost.
* **At home** it does the station's work when there aren't `crew` men there
  (`hands`, `robotWorked`); troops of yours that are there lose 5 motivation
  each time.

*Who won?* In the glass hall, the globe and the hall of moulds FETCH THE
ROBOT gives it a memory back (Thufir, with Paul, can shake one loose, once).
With all three it knows what the machine wants for what it lends: the robot,
the pattern of the ninety-nine moulds. Then LET IT GO (for good; charisma +5,
`robotFreed`, ten seedlings for the station's store) or, once you've been in
the machine's room, SEND IT IN: the machine is broken as by an atomic, and
the robot with it.

A room's page opens by itself the first time, later with 🔎 Look round.
**The pictures can be clicked** in every room (`engine/stationSpots.ts` the
gate hall and the way down to the worm, `stationThings.ts` all the others;
about 285 things): the ways on, what the choices are about, and things
there's only something to see of. What costs nothing is done at once (a tag
off its hook, a drawer, the logbook: `act`), what costs something or can be
done only once opens the menu on it (`menu`), and one that can't be done yet
says why. Each room follows what was done in it: a find that's taken leaves
a bare hook, the robot sits, stands or is gone, your people can be spoken to
in the rooms in use. Every choice has its thing and every way its place, but
for the ways behind you (the compass has those). With the station's plan in
your hands a way says where it leads, for the rooms you've been in. The
areas are read off the Remaster pack's pictures, so they count only where
the profile's own picture is shown; on foot the gateway in STEP1–STEP4 leads
back. In the Game tab they're clicked in the picture while the room's page is
open (a way only says where it goes: the game does the walking). The plan on
the screen lets the pointer through to what's behind it.
What can't be done is dimmed with its reason. The map's card shows what's
ready (`stationStatus`). Switched off (Rooms tab → 🏚 Old station, or
`on: false`), Celimyn-Tuek is the original's hidden sietch again, once
Paul isn't inside. The numbers, WORLD/EVENTS.JSON `station`:

```json
{ "station": { "on": true, "from": 72, "rumour": true, "lasers": [2, 3], "krys": [2, 3], "repair": 500,
    "water": [20, 35], "pump": 3, "jam": 2, "vault": { "atomics": 1, "weirding": 3, "bulbs": 10 },
    "storm": [15, 30], "weather": 4, "waterings": 3, "bulbs": [4, 6], "seeds": 4,
    "satchel": [1, 2], "climb": 79, "teeth": [3, 5], "blue": [20, 40], "victory": [40, 60], "ask": 5, "asks": 3, "morale": 15,
    "gates": { "tower": 32, "guns": 48, "masts": 32, "beds": 48, "air": 63, "least": 25, "lost": [10, 20], "morale": 8, "rest": 1 },
    "crew": 30, "flood": [30, 50], "field": 30, "feed": 2, "worm": 25, "work": 2,
    "press": { "harvester": 400, "ornithopter": 1000, "laser": 400, "weirding": 800 },
    "robot": { "search": [3, 4], "fortress": [4, 5], "water": 2, "trips": 5, "seen": 20, "grudge": 5, "seeds": 10,
               "breaks": { "lasers": [2, 4], "ornithopters": [1, 2], "harvesters": [1, 2] } } } }
```

**Its pictures** (`game/hdStation.ts`, `HD/STATION/<SLOT>.PNG`). The game
draws the station with a sietch's caves and views (section bytes 0x72–0x7D,
DS0–DS4), so its pictures go over those, in a set of files of their own
(`stationHdFiles`) used only while the station is what you see
(`stationInView`): the profile's own caves stay the sietches'. A room
nobody painted takes a room of the profile with its shape, drained and
rusted. All twelve caves of a sietch are taken, so a room that looks
different later keeps its section byte and gets another file
(`StationLook`): GATECLEAR (the hall dug out), CORRIDORSAND, CROSSINGHELD,
SHAFTGUNS and VAULTSLEEP (until somebody has opened them), CONTROLON (the
storm masts set) and GARDENTENDED (the beds worked), which only show when
they're painted; GATEON, QUARTERSON, CISTERNON and HANGARON once the
generator runs; GALLERYON, SHAFTON, WORMHALLON, GLASSON, GLOBEON and
MOULDSON once the main line is coupled; GATEOPEN and GALLERYOPEN once the
machine was used, MACHINEBROKEN, ROBOTAWAKE, ROBOTGONE (the workshop while
the robot is out). Until they're painted they're
made from the room's own picture (`pictureFor`; GATEON and GATEOPEN from
GATECLEAR's if there is one): its lamps are lit
(`lightPixels`: each has a place, a reach and a colour; what's near gets
brighter in that colour, the corners stay dark), and `openPlate` draws the
hatch open. From 1 to 4 steps away there's a picture each (STEP1–STEP4; NEAR
and FAR are the older names of the first and the last); one that isn't there
is cut out of the picture from further away. In the Remaster pack every room
and every later look is painted (STEP1 is the older `NEAR@09`), so there the
stand-ins above are only for profiles of your own. `HD/STATION/<SLOT>.JSON` says
where people left there stand. The outside views aren't painted over the sietch's, so they're
recoloured for the hour by height (`bandTransfer`).

**In the original** (`game/stationLive.ts`): the live link writes the rooms,
then DS:0x1402, then the record, and puts the word back at every start (it
isn't saved). If the word holds anything but 0x134C or ours, it's not the
version we know and nothing is written.

Checked with `test/station.test.ts` and in headless Chromium: the Play tab
through the rooms, the choices and a troop's work, and the Game tab with a stand-in
DNCDPRG.EXE (a data segment from Stilgar.SAV and the frames the game would
draw): the link puts it in, each room shows its picture, the choices write
the program's memory (a game with the version 2 station gets the new rooms),
the lit pictures come once the main line is coupled,
a sietch afterwards has its own pictures back. Not
yet checked with the real game.

### The status panel

Not in the original (`engine/status.ts`, `ui/StatusPanel.tsx`): 📊 in the
Play tab and over the running game in the Game tab (on foot a tab beside the
map), read from memory: the day and hour, GameStage, spice (DS:0xA0) with
the last day's mining (DS:0xA6) and what the Emperor asks (DS:0xBC),
charisma (DS:0x29 shown halved like SEE RESULTS, with how far the Water of
Life's 50 is), Paul's reach once his powers wake (DS:0x1176 ≥ 2, the
sietches in reach from where you are), your troops by job and men, the
Harkonnens', sietches found, fortresses held, and who follows you.

### The map's info layer

Also not in the original (`engine/mapInfo.ts`, `ui/MapInfoLayer.tsx`): labels
over SEE DUNE MAP in the Play tab and over the original game's map screen
in the Game tab. `mapInfo(mem, map, opts)` reads memory and never changes it
(forecasts run on `mem.clone()`):

* **Per place found** (+0x0A bit 7 clear): its kind (calc_SAL_index's
  ranges), spice kept +0x11 and density +0x12, prospected (bit 6), wind-trap
  (bit 5) and water +0x1B, under attack (bit 1), equipment +0x14…+0x1A, the
  troops in its list (+9, then each one's +1) with their job (+3 & 0x0F),
  men (+0x1A), Harkonnens (+0x10 bit 7) and equipment (+0x19), in Paul's
  reach or not (contactDistance), the troops on their way to it, and its
  quest (the foot map's `questTime`, gone once done or past its days; B
  only after the Water of Life, as on foot). Only the quests you'd hear
  of: at the sietches Paul reaches (DS:0x1176 ≥ 2 and contactDistance
  within it; all of Dune after the Water of Life) and at the place you're
  at; none elsewhere, and `quests` counts only those.
* **Paul's reach** as an outline round you: contactDistance rounds the
  longitude down by your row's step, so the edge is (reach + 1) · step − 1
  across and reach rows up and down (none before DS:0x1176 ≥ 2, none once
  he reaches all of Dune).
* **Troops on the move** (+3 bit 6): their route an hour at a time, 4 steps
  or 8 with an ornithopter, loc_08604's step on a copy until within 7 cells
  (`troopArrival`). The next hour is exact; further out it's an estimate
  ("about"): the coin DS:0 is rotated by every troop and the rest of the
  hour too (a 26-hour trip in ModMe.SAV takes 27). Running the whole update
  ahead isn't done: the random numbers (`engine/random.ts`) live outside
  memory and the update writes the map.
* **The Emperor** (`emperorForecast`, loc_020A4): the next demand's day
  (DS:0x118D) and range, (224…287) · (150 · DS:0xC3 + 100) / 256, × (511 −
  2 · mood) / 256 when DS:0xBE bit 7 is clear; a demand waiting (DS:0xBF bit
  4): days late and the days left before loc_02131 ends the game, by mood;
  the last chapters' countdown (DS:0xC2).
* **The next raid** (`raidForecast`, loc_01F64): the first hour 4 on an even
  day past the gates (0x70 hours after DS:0x1154 before chapter 0x3C, one
  skipped when DS:0x11BC is set), a 1 in 2 coin, the sietch and fortress
  ui_comm picks (on a copy: it writes the place's variables).

**What you know of the Harkonnens** (`intelOf`, `noteIntel`): a place
they hold (`harkonnenHeld`: +8 ≥ 0x28 and not +0x0A bit 3, the game's own
test loc_05D36) shows their men and equipment only once you've spied on it
or fought there. The stages follow espionage (troopWork.ts, loc_072B0):
the hours since your spy got there bx = DS:2 − its +0x0A, against
bp = ((0x50 − its skill +0x17) as a signed byte) >> 1 and ax = bp >> 1:

| stage | when | shown |
| --- | --- | --- |
| 0 | nothing yet | the place, "no troop seen" |
| 1 | a troop of yours there, or a spy 1 hour in | men rounded to 50, "200?" |
| 2 | ax < bx (the game finds hidden troops) or 3 hours | exact men and their equipment |
| 3 | bp < bx (the game measures strength), 6 hours, done (+0x10 bit 0x40), an attack there (job 6) or a battle (+0x0A bit 1) | the place's stock too |

What's learnt is kept (`intel|<place>|<stage>` in the quest log with the
hour, so an older save hides it again). Hidden troops (+0x10 & 0x90) are
never shown, as the game draws no figure for them, and Harkonnens on their
way to a held place show only from stage 2.

**The game's own box** (loc_05F25 / loc_0600E): a click on a place opens a
106-wide box (`gameBox`: 15 right of it, back 0x82 when that passes 0xD2,
centred on it within rows 4..0x94) of height 0x58 / 0x3C / 0x1E by kind
(loc_06252, `gameBoxKind`: 1 for a battle or a village, 2 for a held or
unvisited place, the palace or a pack place, else 0); DS:0x46F8 is the
place whose box is up, DS:0x1668 its rect. The tall font puts the type at
(12, 4) in 0x9A and the name at (4, 13) in 0x96; water only when DS:0x0A
bit 5.

**The layer** (`game/mapCard.ts` with the game's ONMAP icons and DNCHAR
fonts, drawn into a 320-wide canvas over the screen): a label by each place
(the density bar in its SEE SPICE DENSITY shade with the water bar under
it; your men and the Harkonnens' with the ONMAP figures 0x82/0x83/0x84 by
job; "+n", ">" for troops coming, "!" for a quest or an attack), and a card
for the place under the pointer in the box's colours (navy 0xF0, edges
0xF8/0xF5, text 0xFB): where the game's box would go, else its other side,
under or over the place; with the game's box up the card docks under,
over or beside it and drops what the box already shows. Spice (spice icon
0x70, density bar, number), water (0x75, of 250), spice kept, equipment
icons, troops by job, troops coming, quests, attacks, raids, and a line
per permanent spot found from that place (its colour, ready or in n days).
**Spot marks**: a framed 4×4 square per kind found from a place, drawn just
above-right of it on the map (`drawSpotMarks`, `spotMarksAt`): green the
botanists, violet the Reverend Mothers, orange a spice blow, blue a
cistern; dimmed while busy. The outline
and routes are clipped to the map's view (MAP_VIEW), and a strip at the
bottom keeps to one line (`stripLines`): the quests up and which sietches
(the first three), Paul's reach, the spots found on foot, and the Emperor
only while he presses (a demand waiting, his count, a last warning).
What's coming (`comingLines`: his next demand, the next raid, each troop
on its way) is behind the ➜ coming button, shown on hover and kept open
by a click (⚠ on it when something is close). Buttons for off, the spice
and troops lenses (both on, each on its own) and folding (kept per
browser, `redune.mapInfo2`). Labels hide
while the density window, a troop contact or an order is up. The strip's
clicks don't reach the game.

**In the Game tab** the live link adds five reads that aren't in a save:
DS:0x46EB (0x80 on the map screen, set at loc_05A7E and cleared by
loc_05ADF; 0xC0 while SEE SPICE DENSITY is open), the view's centre
DS:0x197C / 0x197E, DS:0x1954 (the troop picked), the troop leader's box
DS:0x46EF (his talk record while the box is up: loc_07C02 sets it,
loc_07B58 clears it) and the game's box DS:0x46F8 / DS:0x1668 (the card
docks to it). Places are put where the game draws them (`mapScreenPos`),
the layer is shown only while DS:0x46EB has bit 7 and hides its tags with
the density window or while the leader's box is up. ⚠ The picked troop
DS:0x1954 stays set after his box closes (for NEXT TROOP), until CUT
CONTACT (loc_08751) or leaving the map (loc_05ADF): the labels used to
follow it, so after a contact they stayed hidden until you left the map
and came back (fixed Dec 2026: they follow the box). Checked with the
stand-in program showing the map screen: tags, card, lenses, scrolling,
a contact (labels gone with the box up, back once it closes, the troop
still picked), density, leaving the map.

### The screen: panel, menus, close-ups

The Play tab draws the game's 320×200 screen: the room in rows 0–151 and
the command panel under it in rows 152–199, with Paul's head rising into the
room from row 137 (`game/panelRender.ts`, from ICONES.HSQ and the small
DNCHAR font). Checked against a 320×200 frame of the original (throne
room, hour 3): rows 152–199 match pixel for pixel (15,360 of 15,360).

* **Friezes**: four sets (DS:0x1C36 closed book, 0x1C46 globe, 0x1C56 open
  book, 0x1C66 map) each give the flags and sprite of elements 0–3 of the
  panel's element list DS:0x1AE6 (14 bytes each: x0, y0, x1, y1, flags,
  sprite, handler; 24 elements, DS:0x1AE4). Flag 0x80 = takes clicks (the
  loop @0xE00A), 0x40 = clear the rect to colour 0 first (DN386 entry 9
  @0x17E1), 0x20 = don't draw the sprite. So the book (element 3, handler
  0xAED6) is clicked with the closed set only, the globe button (element 0,
  0xB8C6) with the map's only (flags 0xC0; its sprite 0x0D is see-through,
  so frieze 6's hole stays black), the faces (elements 21–22, 0x9215)
  always; the menu lines get 0x80 when enabled (@0xD4CC).
* **The compass** on a 0xF0 ground (loc_0D741: the rect DS:0x2458 while
  the right frieze is sprite 3–5, which it always is): background 0x21
  indoors, 0x22 a place's outside view, 0x23 the desert, an arrow per exit
  (loc_03020), the red centre for the palace plan.
* **With the closed book only** (`ui_set_and_draw_frieze_sides_closed_book`
  @0xD75A): the dial (DS:0x1E7E: sun x, y, moon x, y for each hour, clipped
  to (6,181)–(30,190)), the day under it ((day mod 365) + 1) and the
  followers' faces (loc_0D763: frame 0x40, then 0x41 + id; 0xFF draws the
  frame again).
* **Paul's head**: 0x0F at (126,148), then 0x10 + DS:0xE8 at (150,137)
  (`ui_draw_head_and_shoulders` @0x1797). It sinks while someone talks and
  rises again a frame every 8 ticks (`ui_head_animate_up` @0x17E6; not
  while flying).
* **Menu lines**: ICONES 0x1B at (92, 159 + 8n), text in ink 0xFA on 0xF3,
  disabled lines 0xF5; the line under the pointer swaps ink and paper (the
  game moves that highlight with the keyboard).
* **Colours**: the scene's palette, with POR.HSQ's band 0xDF–0xFF where the
  scene has none, so the panel takes the colours of where you are (brown
  in the palace, blue-violet in the desert at dusk) as in the game.

**Menus** (`engine/panel.ts`): walking (loc_02EFB + loc_03090: SEE DUNE MAP;
outside TAKE AN ORNITHOPTER, dim when none is free, or during the attack
MASSIVE ATTACK / FIGHT FOR A WHOLE DAY / CALL A WORM; the comm room's
messages; the mirror in room 9; Mixer Panel; then the people here by name,
string 0x78 + id), on foot (SEE DUNE MAP, CALL A WORM dim before GameStage
0x4F, WAIT FOR EVENING up to hour 10, then WAIT FOR MORNING), flying
(loc_02FD7: SKIP TO DESTINATION or BACK TO STARTING POINT / TOWARDS NEAREST
PLACE, CHANGE DESTINATION), the talk menu (DS:0x1F7E: TALK TO ME, then COME
WITH ME / STAY HERE / GIVE ORDERS TO TROOP / WORK FOR ME (loc_090BD), WHAT ?,
STOP TALKING) and the Mixer Panel (DS:0x201A: music off, game relative,
CD-style). More than five lines go four at a time with "Others...". SEE
DUNE MAP (loc_0186B) opens the map screen, its EXIT MAPS closes it. The
desert meetings (ours) put their choices in the menu.

**Close-ups**: while someone talks, their close-up (the talking heads,
`codecs/portrait.ts`) covers the room's left side and their figure leaves the
room; the face's animations (Leto: 20, 14, 22, 10 frames, each a whole face:
group 0 plus eyes and mouth) play one after another, 10 frames a second,
while the line shows (55 ms a character, 1.8–7 s), then it rests.

**The speech bubble** (`game/bubble.ts`; `draw_speech_bubble` @0x8F28, laid
out by loc_08E16 / loc_08DF0): ICONES 0x1C (33×29) tiled over a rectangle,
the words in colour 0xF0 in DNCHAR's tall font, 10 rows a line, both sides
straight. Three sizes (DS:0x2224, by how much there is to say), and it
starts further right or left for each head (DS:0x22A8), so it never covers
the face.

**Quests speak in it too** (`ui/QuestScreen.tsx`): the desert's meetings,
the village squares, the permanent spots and the old station say what they
have to say in the bubble, a page at a time (the small arrow = more), and
their choices are the lines of the game's menu. While the pointer is on one
the bubble says what it takes, or why it can't be made ("Not now: …"). In
the Game tab the same is drawn over the paused game: in the colours its
panel has at that hour, voted off the frame (`panelPaletteOf`; the
fallback's when they couldn't be read), with Space / Enter / click for the
next page, ↑ ↓ and Enter or a click for a choice, Esc to leave; by touch the
first tap says, the second does. The small notes over the running game are
strips of the bubble.

**Ours, not the game's yet**: the talking heads' timing.

### Screen effects

The original draws the next screen out of sight and lets an effect bring it on
(`transition` @0xC108 with a number → the driver's table @0x2468).
`game/screenFx.ts` ports the ones the game uses here as **maps**: for each step,
which pixel of the picture before or after each of the 320×200 shows. So an
HD picture dissolves, flips or turns like the original, in its own detail
(`paintFx`). `ui/ScreenFx.tsx` lies over the screen: when what's shown changes
(`look`) it holds a copy of the screen as it was until the next one is drawn,
then runs the effect between them; clicks go through it.

| Change | Effect | From |
|---|---|---|
| a room in lamp light ↔ one lit by the sky; off the ground → on the way | 0x10, the room's rows | `loc_02DFB` (DS:0x46DF), @0x47BA |
| room ↔ map; the book opens, closes, plays a film; waking up after a collapse | 0x34, the whole screen | @0x5A2D, @0x18A8, @0xAEFA, @0x3765 |
| map → globe / globe → map | 0x00 slides up / 0x02 blocks from the middle | @0xB8DB / @0x5A50 |
| Paul's mirror | 0x04, the flip | loc_00EA6 / loc_00EB9 |
| a page of the book | 0x0E, turned on or back | @0xB02C |
| collapsing; a message in the comm room | 0x3C; 0x08, pixel by pixel | loc_00E77; @0x28B2 |
| Paul's visions | 0x28 and 0x26 (pulses), 0x06 | loc_02B2A |

Between two rooms in the same light there's none, as in the game. ✨ in the
header switches them off (off from the start when the system asks for less
motion). **Checked** against the real driver run in an x86 emulator: every
step of the dissolves, blocks, slide, flip, both page turns (58 steps each) and
both pixel-by-pixel ones (410 and 219 steps) has no pixel different; the
mosaics match in every band the driver had finished drawing.

**News from afar** (loc_02B2A): when whoever tells it is in the room, it's
said on the spot; else the room pulses after 0x32 and 0xFA ticks and at 0x1C2
the vision opens: VIS.HSQ with its colours
0x80–0xBF going round and a wave running down it (`visionDraw.ts`: the
driver's table @0x338C), the teller's face and words over it.

### The map screen and the globe

`engine/globe.ts` (what's shown, what a click does), `game/globeRender.ts`
(the VGA driver's entries 23, 24 and 29, ported instruction by instruction:
docs/vga_overlays.md), `game/globeScreen.ts` (the screens put together the
way the game fills its buffers), `ui/PlayGlobe.tsx`.

**The map screen** (SEE DUNE MAP, loc_05A1A; drawn by
`ui_main_view_map_interface` @0x5A9A): four outlines (0xF6, 0xF8, 0xFA, 0xFC,
loc_05B69), the view centred on DS:0x197C / 0x197E (where you are to start,
loc_05B5D; |latitude| ≤ 75, `map_draw_zoomed_globe` @0xB6C3), the green
cells (ONMAP 0x78, 0x79 when the next one is green too, loc_0633B), the
places you've found (loc_05DCE: ONMAP 0x7A + the kind of place, +5 for a
sietch out of Paul's reach, loc_07C8F) and you (ICONES 0x4C, loc_06314).
For 1000 ticks (5 s), or until you scroll, a box says "DUNE MAP / Map to
command rallied troops / Number of rallied troops = n" (string 0xE2, n =
DS:0x28; loc_05BB0). The panel: the map's frieze set (DS:0x1C66, the globe
button on the left), the compass DS:0x1CCA in place of the walking one: its
arrows scroll 4098 longitude units or 12 rows and repeat while held, its
centre comes back to you. The menu (DS:0x20F2, loc_0878C): EXIT MAPS, GIVE
ORDERS TO TROOP (dim unless the place you're in has a troop that isn't the
Harkonnens') or, with Paul's powers (DS:0x1176 ≥ 2), CONTACT FREMEN TROOPS,
SEE SPICE DENSITY (dim before GameStage 5), TAKE AN ORNITHOPTER (dim when
none is free) and from GameStage 5 FIND PROSPECTORS. Hovering a place shows
its name (ours).

**The old station's figure** (`game/stationFigure.ts`; ours): Celimyn-Tuek
has a rusted wall with buttresses, a tower and a gateway there instead of a
sietch's cliff, 27×17 in ONMAP's own colours (0xA8–0xAE, 0xD3–0xD5), darker
out of Paul's reach like the game's figures. In the Play tab it's the
place's marker. In the Game tab the original has drawn its sietch into the
frame already: `putStationFigure` looks for that sprite (0x7A / 0x7F) where
the place is, through fades and up to 20 pixels off while the map scrolls,
and swaps only the pixels that really show it, so the pointer, boxes and
Paul's marker stay on top. Nothing in the game's memory or files changes.

**The globe** (the globe button, loc_0B8C6; drawn by @0xB827): in fb1 the
ground 0xF0, the ring (FRESK 2 at (91,20)), the planet (entry 23) and the
two frescoes (FRESK 0 / 1). The frame task loc_0B9AE redraws a row a tick
(entry 24: 55 rows up from row 79, 54 down from row 80, then CF: 110 ticks,
0.55 s), then the picture goes to the screen with the cursor (ICONES 0x36,
loc_0BAF2) on where you are, and the planet turns a column of 398. The
buttons round the globe button (DS:0x1DC6, the globe's frieze set
DS:0x1C46) tilt by 8 rows and turn by 32 columns while held; its middle
turns back to you (loc_0BA9E: at most 32 columns and 24 rows a step).
Over the planet the menu becomes one lit line, SEE MAP OF THIS AREA
(DS:0x2062); a click reads the position under the pointer (loc_0BD25: the
left half one column further out than drawn, the centre row the southern
way, like the game), a rectangle grows from there in 8 steps of 10 ticks
(loc_0BC99) and the map opens there. EXIT GLOBE turns back to you first.
The menu (DS:0x204A): EXIT GLOBE, SEE RESULTS (STANDARD VISION while they
show), LOAD GAME and SAVE GAME (the Play tab's file picker and download),
EXIT GAME (the save is closed). Music: WATER on the globe, SEKENCE on the map
(situations 1 and 2 below).

**SEE RESULTS** (loc_0B96B; the figures loc_0BED7 / loc_0C02E): the
globe in the results' colours (green and Fremen cells in the 0x20 band,
the Harkonnens' in the 0x30 band); the day and Paul's charisma (DS:0x29 / 2)
in the tall font (DS:0x2482), the figures in the small font (DS:0x2494)
and the two banners (DS:0x2506) written where the frescoes were, which then
slide apart 16 pixels a picture (7 pictures, the last at −112). The six
figures, kept at DS:0xA2…0xAC: the areas held (per cent of 0xC5F9 − 0x187
cells; cells with bits 0x30 = 0x30 the Harkonnens', 0x10 / 0x20 yours, + 1),
the spice (yours, DS:0xA6: DS:0xA0 + DS:0x1172 − DS:0x1170, never below
0, and only ever raised; the Harkonnens', DS:0xA8, as it is) and the men (the troops' populations, +0x1A: the Harkonnens'
by +0x10 bit 7, yours with +3 bit 7 clear, none with +3 bit 5). Each gets an
arrow (DS:0x116A: up, down, or kept when unchanged; DS:0x115C is set first),
and six bars (DS:0x24EE) grow a pixel every 12 ticks (frame task @0xBE57)
to (per cent / 2 + 1), (spice / 16 + 1), (men / 256 + 1), at most 30.
These are written to memory like the game, so a save made after shows them.

**The map's bits** come from the save (bits 0x30 of every cell, the save's
first 0x317F bytes: docs/save_format.md) and are applied over MAP.HSQ when
the save opens (`WorldMap.applySaved`). A snapshot of the running game
(Game tab → 🚶 Continue in Play tab) doesn't carry them: there the results
show no green or held areas.

**Checked**: entries 23, 24 and 29 against the real DN386 run in an x86
emulator (303 cases pixel for pixel, 21 kept in the tests); on the sample
saves, the places and you on the map, the menus, the results (SampleSave:
21 % / 2 %, 4200 / 490 spice, 74410 / 9830 men, "5th day on DUNE",
CHARISMA = 3), the cursor turned back to you in the middle and a click there
reading your position; in the browser, the whole round (map, scrolling,
globe, turning, results, a click on the planet, back).

**Ours**: the timing of the frescoes' slide (6 ticks a picture) and of
turning back (12 ticks a step): the game draws them as fast as the machine
goes.

**Ours: the map sharper and wider** (`game/mapWide.ts`, buttons
`ui/MapZoomBar.tsx` over the map's top right, `-` / `+` keys, kept in the
browser; 2× to start with). "Game" is the game's own 320 × 152 picture
above. The others draw SEE DUNE MAP on a 960 × 456 canvas (3 pixels for
each of the game's), 1×, 1.5×, 2×, 3× as many cells each way or "All" of
Dune (every row in view, the map's sinusoidal shape, black past a row's
end or a pole):

* The ground: per canvas pixel the height blended between the four cells
  round it, then the nearest of the shades 0x10 + height, as entry 29's
  pixels are (index 0x10 + (16h + 8) / 16), so its bands and rings stay
  with smooth edges. Entry 29 ramps each cell's 4 pixels in from the cell
  before (loc 0x1EF4: the first pixel is the last cell's shade), so a
  cell's own shade shows a cell east of its longitude; kept, so the ground
  sits under the places as in the game. At 1× the middle of each 3 × 3
  block is the game's pixel: 93 % the same shade, the rest one off (the
  game's fractions are quarters of a cell, ours exact).
* The green cells (loc_0633B), shrunk with the cells; the places and you
  (loc_05DCE, loc_06314) and the troops' figures (loc_06715) 3, 2, 2, 1.5
  and 1 times their size, in units of that many canvas pixels, so the
  game's slots round a place and walk cycles keep their look (no `y &
  0xFF` there: the units go past 255). Clicks and hovering find them in the
  same units. A layer laid over the canvas in the game's 320 × 152
  coordinates places things with `WideMap.gamePos` (fractions kept).
* The boxes (the frame, the leader's box with his face drawn at the
  canvas's resolution, SEE SPICE DENSITY's window, the equipment panels,
  the rallied-troops box) are drawn by the game's routines into the 320 ×
  152 picture twice, over the frame with the view cleared to 0 and to
  0x80: the pixels the same in both are a box's and go over the map 3×.
  The window's dragged outline (XOR 0x0F over the map) is the canvas's
  colours turned round instead.
* The view's centre stays within ±75 at 1× like the game's, nearer the
  equator the wider (its bottom row at 92 or less; on the equator for
  "All"); a scroll goes k times the game's step; the density window's
  dotted box of the map's view is k times 80 × 40 cells.

### The troops on the map

`engine/mapTroops.ts`, drawn by `MapFigures` in `game/globeScreen.ts`.
After the map is drawn, loc_06715 puts an ONMAP figure in the particle
list (DS:0x3CBE, 17 bytes each) for every troop chained from a place in
view (+9, then each one's +1; the places are DS:0xA5C0's list, 6 bytes:
the record, x, y | DS:0x46EB << 8) and then every troop on the move
(+3 & 0x40, DS:0x8AA … 0xFBB) whose spot is near the view (−16 < x < 328,
−16 < y < 160, signed). None for a troop with +0x10 & 0x10.

* **Which figure** (loc_06770): a Fremen troop not with you yet (+3 & 0x80,
  +0x10 & 0x80 clear) only a mark (DS:0x181F, ONMAP 0x60) at a place you've
  visited (+0x0A & 0x10); on the move, walking towards where it goes
  (loc_06827: DS:0x18BF by its kind, job / 4, and the way, north / east /
  south / west by the bigger of the longitude gap's high byte and the
  latitude gap); resting (+3 & 0x30) DS:0x16B6 by job, a spice troop with
  machines (+0x19 bits 0x80 harvester / 0x40 ornithopter / both) showing
  them parked (DS:0x1813 / 0x1817 / 0x181B); at work DS:0x179C by job,
  machines at work (DS:0x17BC, 0x17C9, 0x1806), an attack or training
  swaying by its slot (loc_067ED: + 0, 0x0A, 0x14, 0x1E), a training troop
  at a place with +0x0A & 2 standing (DS:0x16AA).
* **Where**: one at a place stands at its slot (+2 − 1; the other eight
  when the place's +0x0A & 2) round the place's marker, DS:0x1672
  (16 × x, y); the y uses the marker's low byte. One on the move where it
  is (+6 / +8) at the map's scale.
* **Animations** (3 bytes a frame: ONMAP sprite, then a step x, y; 0 ends):
  put up (loc_0C5CF) centred by the first frame's size, the frame pointer
  at a random frame (loc_0E3DF, `GameRandom.upTo`); the map's frame task
  (loc_06B34) runs every 15 ticks and on every fourth run steps every
  animated figure: its next frame, moved by its step (the rectangle keeps
  the first frame's size, loc_0C661), back to the first after the last
  (a one-shot, flag 2, stops). On the other runs only the troop picked for
  orders (DS:0x4752) steps. Drawn smallest x2 + y2 first (DS:0x2786 =
  0xC835, a tie the later one first), clipped to the view.
* **Ours**: hovering a figure names the troop, its occupation (COMMAND 0x24
  + job: Spice Mining … Bulb growing) and its population.

### SEE SPICE DENSITY

`engine/density.ts`, drawn by `drawDensityWindow` in `game/globeScreen.ts`
(the driver's entries 42 and 19 in `game/globeRender.ts`, 43 in
`globeScreen.ts`); menu line 0x64 (loc_053F1), dim before GameStage 5.

* **The window**: ONMAP 0x8D (170 × 108) at DS:0x11C1 / 0x11C3 (75, 15 to
  start; kept where you leave it), over the map (the info box goes,
  loc_05BEB; the troop figures stay under it: the particles' screen updates
  skip DS:0xDBE0 / 0xDBE2's rectangles). Its view (DS:0x46E3, from +5, +7,
  160 × 89, also the clip for what's drawn in it) is centred on DS:0x1980 /
  0x1982, the map's centre when it opens (the two pairs and DS:0xDCF6 /
  0xDCFA are swapped while it's drawn, loc_0B69A).
* **The rows** (map_draw_zoomed_globe @0xB714 with DS:0x46EB & 0x80 clear):
  one cell a pixel out of **MAP2.HSQ** (resource 0x3A: every cell's spice
  field, 1–76, 0 none, MAP.HSQ's layout), into DS:0x4C60 200 a row; the
  latitude kept within ±42 and written back, rows shorter than 160 centred
  (the bytes beside them left as they were).
* **The colours** (loc_057E5, a 256-byte table on the stack): 0x70 for
  every field, then for each place you've found (+0x0A & 0x80 clear) its
  field (+0x10): SPICE DENSITY (DS:0x4722 = 0) 0x50 + density (+0x12) / 16
  if prospected (+0x0A & 0x40), else 0x75 (0x78 in the grey display mode,
  DS:0x2942 bit 1, not saved); TROOP OCCUPATION (0xFF) a pattern of your
  troops there or on their way (loc_06639: the chain, plus every troop
  moving to it, +4, or +0x0C when +3 & 3 = 3; loc_05728: +3 < 0x80, job 2
  not counted, job / 4 = spice / army / ecology), loc_0586E: 0x55 spice,
  0xAA army, 0xFF ecology, two or three kinds striped towards the one with
  more (0x66 / 0x9A / 0x65, 0x77 / 0xDF / 0x75, 0xBB / 0xEF / 0xBA, 0xDE /
  0x9B / 0x7B / 0x67).
* **Entry 42** (DN386 @0x230C): a cell is its field's colour when the cells
  to its right and below are the same field, else 0x70 (the last of a row
  looks below only; the last row at the 90th row of the buffer). With
  TROOP OCCUPATION an entry other than 0x70 shows (entry & 3) + 0x71 (0x71
  none, 0x72 orange spice, 0x73 red army, 0x74 green ecology) and every
  entry is turned left two bits after each row, so mixed fields are
  striped. From |latitude| 70 the rows are cut in (cs:0x2334: zeros, then
  0x1C 0x19 0x18 0x17 … 0x17 0x18 0x19 0x1C). Then the places you know and
  you, at a cell a pixel (loc_05DCE / loc_06314 with DS:0x46EB = 0x40,
  loc_0B647 cl = 0), clipped to the view.
* **The caption strip** (loc_05605: filled 0xF5 from (+6, +0x62) to
  (+0xA4, +0x6A), the small font): "SPICE DENSITY" (COMMAND 0x65) in 0xFE
  on 0xF5 with the legend: '-' at +0x59, ONMAP 0x80 (16 shades) at (+0x5F,
  +0x63), 0x81 at (+0x9B, +0x63), '+' 0x41 after the '-' (loc_0563E);
  "TROOP OCCUPATION" (0x68) alone. Over a place in the view (the nearest,
  x + y apart under 9, loc_05E6D) its kind (0x44 + class: "Sietch: " …)
  and name (first name, ' ' or '-' from the third second name, second
  name + 0x0C), then for a place from 0x138 that isn't a village of the
  first kind (appearance 0x21) your troops there: ONMAP 0x82 / 0x83 / 0x84
  at +0x71, 0x12 apart, each with ':' and the count (+ '0') in 0xFB, or
  "no troops" (0x66) in 0xFB (loc_05692). The pointer on the strip draws
  the title inverted (0xFEF5, loc_057AD); over the view in SPICE DENSITY
  the shade under it is boxed on the legend (entry 44 reads the screen's
  colour; − 0x50 under 16 → a 5 × 7 outline xor 0x0F, entry 43, at +0x5E
  + 4 a shade).
* **The dotted box** (loc_054AD): the map's view, 80 × 40 cells round its
  centre (x −0x28…+0x27, y −0x14…+0x13 at a cell a pixel), kept inside the
  view (signed at the left / top, unsigned at the right / bottom), none if
  flat; draw_rect_outline in 0xFB with DS:0x2772 = 0x5555 (entry 19: the
  pattern starts again each line, a pixel for every 1 rolled out of the
  top).
* **Clicks** (loc_05944 / loc_05923): the title bar's left 10 pixels close
  it; the rest of it held drags an outline (entry 43) kept within x 5–145,
  y 5–29, and the window is put where it's let go; the caption strip
  switches SPICE DENSITY ⇄ TROOP OCCUPATION; a place in the view closes it
  and centres the map there (loc_05B55). The compass scrolls the window's
  view (loc_08858, the map's steps); the map stays. The menu line again (or
  Esc, ours) closes it.
* **On opening** (loc_05584): DS:0x115A has a bit per region where a
  fortress was taken (loc_07443: 0x8000 rol region). For each such region
  whose fortresses (appearance ≥ 0x28) all have +0x0A & 8, the Harkonnens'
  cells (bits 0x30) of its places' fields (and field 0x42 for region 7)
  lose bit 0x10 (MAP2 == field): Fremen land now. Written to the save's map
  bits too; DS:0x115A is cleared.
* **Ours**: the 📊 Spice production table under the map screen
  (`ui/SpiceStats.tsx`): every place you've found with its field, density
  (shown even when not prospected), spice kept (+0x11), harvesters
  (+0x14), your troops there by kind, the people mining (jobs 0, 1, 3,
  +0x1A), totals per region; a click centres the map there.
* **Checked**: entry 42 and the dotted lines against the real DN386 in an
  x86 emulator (118 random cases, both modes, stale buffer bytes, polar
  rows, clips; 5 kept in the tests); the tables, troop counts and figures
  on SampleSave; in the browser: opening, hovering a place (caption with
  its troops), the strip, scrolling the view, TROOP OCCUPATION, dragging,
  clicking a place, the close box, the table, the figures animating.
* **Not done**: the grey display mode's palette (entry 42's write at
  cs:0x1BD).

### FIND PROSPECTORS and talking to a troop on the map

`engine/troopTalk.ts`, drawn by `game/globeScreen.ts` (`MapFigures.setMarker`,
`drawTroopTalk`), wired in `ui/PlayGlobe.tsx`.

* **FIND PROSPECTORS** (DS:0x20F2's last line from GameStage 5 → loc_05B1E):
  DS:0x1955 = 3 and the map centred on troop 3 (DS:0x8E0, its +6 / +8);
  loc_05B10 redraws it. Then, unless SEE SPICE DENSITY's window is open
  (DS:0x46EB & 0x40), it goes on as CONTACT FREMEN TROOPS, but only if Paul
  reaches the troop: DS:0x1176 ≥ 2, or the troop isn't on the move (+3 &
  0x40) and is at your place (+4 = DS:0x114E).
* **CONTACT FREMEN TROOPS / GIVE ORDERS TO TROOP** (one menu slot, 0x86CC):
  nothing when DS:0x28 = 0. Without the powers (DS:0x1176 < 2,
  loc_086B9): the map back on you and the first troop of your place (its
  +9). With them: the last troop (DS:0x1955) if it's yours (+3 < 0x80)
  and has a figure on the map (loc_06917), else NEXT TROOP.
* **NEXT TROOP** (0x86FA): among the figures (DS:0x3CBE count, records of
  0x11 from 0x3CC0, +0x0A the troop) of troops that are yours, the one
  whose id comes next after the picked one (smallest non-zero id − picked,
  mod 256; the picked one itself never); without the powers only one at
  your place. None: nothing happens.
* **Picking** (loc_08685): the talk before ends (loc_07B58: in reach, the
  troop's report flags cleared, +0x10 &= 0x3F0, +0x12 &= 0xE5FF, +0x14 =
  today; a troop with +0x12 & 0x800 during stages 0x60–0x63 moves the story
  to 0x64, loc_01EBE), the box over the map and the density window go,
  DS:0x1954 / 0x1955 = the troop. A marker (loc_0697C, ONMAP 0x85…0x8C,
  anim 0x18FD; 0x1916, slower, when it's out of reach) is put where the
  troop's figure is (loc_0686E, the same spot as `troopMarkers`) and steps
  on every run of the map task (the figures only every fourth).
* **The menu** (loc_0780A): out of reach (loc_07C63: as loc_07C8F with the
  troop's +6 / +8) or captured (+3 & 0x20, not 0x22): NEXT TROOP / NO MORE
  ORDERS (DS:0x2122). On the move: CHANGE DESTINATION / NEXT TROOP /
  Cancel (DS:0x214A). Else DS:0x210A: ASK FOR MORE INFORMATION, CHANGE
  TROOP OCCUPATION, MODIFY EQUIPMENT, MOVE TROOP, CUT CONTACT (NO MORE
  ORDERS when it came from a talk's GIVE ORDERS TO TROOP, [46F3h]);
  loc_07847 dims what can't be done yet: nothing with +0x12 & 0x400;
  occupation unless the job is 1; job 2 shows SELECT TROOP OCCUPATION; MOVE
  TROOP from stage 5; MODIFY EQUIPMENT from stage 4 when +0x10 has no 0x200,
  the place is a sietch (kind < 0x28) or has +0x0A & 8, and there is
  equipment there or with the troop.
* **The leader talks** (loc_07C02 → loc_09719): character 15 from DIALOGUE
  entry 122 (DS:0xAB6A), mask 0x20, the next line after the last one said
  ([47BAh]; from the start after a line with action 6, or when none is
  left). In reach, the leader's news about this place goes (loc_02A51);
  out of reach DS:0x4C = 0xFF (TOO FAR TO BE CONTACTED). The talk's
  variables come from the troop (loc_031F6: DS:0x2C…0x4A, the strings
  DS:0x11F1…0x11FF; how long it's had the job, COMMAND 0x70–0x74 with 0x73
  "for 12 days" rewritten in place, string_replace_number @0xE2E3 =
  `withNumber` in `engine/text.ts`; its average and current production,
  loc_0329D / loc_0708A, which also writes +0x0C and the up/down bits of
  +0x10; motivation loc_06EFD; skills as 0xD1 + skill / 16) and from its
  place (loc_0331E: name, kind, stocks; the forces of each side loc_033BE
  / loc_0342D and their balance DS:0x9C; the troops at and going there by
  side, job and skill loc_034A5; free equipment DS:0x53; Gurney, Stilgar
  and Chani there DS:0xF7; the nearest place of each kind and its heading
  loc_05274, DS:0x11FD = 0xDA + the heading of the nearest sietch not
  found). A line with action 7 is a report: the troop's equipment is
  drawn by it (loc_07EFB / loc_07E1E: ONMAP 0x63, 0x68, 0x71–0x74, 0x77
  from (x0 + 0x80, y0 + 0x2D), stacked, one pixel past each width; "none"
  0x69 when it has none).
* **The box** (loc_079EE): DS:0x18E9, x 5…0xE8, 0x43 high, at y 5 when the
  figure is low (its y ≥ 0x4C), else at 0x50; filled 0xFB, edged 0xF5; the
  face's square 61 × 61 (0xE4 in a 0xF5 edge) at +4, +3; the words in the
  tall font from +0x49, +3, 0x99 wide (DS:0x2244), 6 lines.
* **ASK FOR MORE INFORMATION** (0x7BED): the next line. **CUT CONTACT /
  NO MORE ORDERS** (DS:0x210A's last line → loc_08763; DS:0x2122's NO MORE
  ORDERS → loc_08770, read from the data segment): the map's menu again,
  the troop still marked (DS:0x46F3 = 0); when a chief's GIVE ORDERS TO
  TROOP opened the map (DS:0x46F3), loc_08763 goes back to the room
  (loc_0186B, which EXIT MAPS also is). **Cancel / Esc**: the troop let go
  (loc_08751).
* **A click on the map** (loc_05C76): on the figure of one of your troops
  (loc_06946: the figures from the last drawn, x0 < x < x1, y0 < y < y1,
  hidden ones skipped, +3 < 0x80) it's picked (loc_0872C: without the
  powers only one at your place; the one picked already talks on,
  loc_07C02). Elsewhere with a troop picked: loc_08763 as above. A click
  on a place opens its box (loc_05FB0): see A place's box below.
* **Ours**: the face is the top of the leader's close-up (FRM*, by his look)
  scaled into the square: how the game makes it isn't decoded. Lines are cut
  to the width by our word wrap (the game's own paging isn't), the spaces
  a line starts with kept.
* **Checked**: on the three saves (tests): SampleSave's troop 1 ("My troop
  is settled in Carthag-Tuek. We've been doing Spice Mining, for  3
  days.", its report, what it mines), Stilgar's prospectors on the move,
  ModMe's out of reach and, with more power, in reach (the report with
  the ornithopter and the knife); in the browser, all of it on the map.
* **A right click on a figure** puts up the troop's box: see A troop's
  box below. The leader's voice: see Voices. The orders are below.

### A place's box

`engine/placeBox.ts`, drawn by `game/globeScreen.ts` (`drawPlaceBox`), on
the map in `ui/PlayGlobe.tsx`.

* **Which click** (loc_05C76, in this order): inside the open box, nothing
  (loc_07E97); on one of your troops' figures, that troop (above); else the
  nearest place marker of the list DS:0xA5C0 (loc_05E6D: Manhattan
  distance, the first of equals) if it's under 0x14 pixels and not the
  place whose box is open already (DS:0x46F8); else the box is closed
  (loc_05F79), the leader's box cleared (loc_079DE), the density window
  closed (loc_058FA) and a troop in contact let go (loc_08763). On the
  wider map the markers are at their wide places and the distance is in
  the game's pixels.
* **Opening it** (loc_05FB0): the density window closed, a troop in
  contact let go (loc_07B36 → loc_08770) and its leader's box cleared;
  the menu: none at your own place (DS:0x114E); not at a place (DS:8 =
  0xFF): DS:0x20E6 (GO THERE RIDING A WORM, Cancel) once the worms are
  yours (DS:0x0A & 0x40), else none; none from past the second room
  (DS:0x0B > 2) of a palace, village or fortress (DS:8 ≥ 0x20); else DS:0x20DA (GO THERE FLYING AN ORNI,
  Cancel), dimmed with no free ornithopter (loc_07F27, DS:0x46FF). The
  menu goes up through loc_0D323 with 0x5F91 as its clean-up, which closes
  the box.
* **Size and place** (DS:0x1668, edge 0xF8, inside 0x10): 0x6A wide, high
  by its level DS:0x11D0 = 0x58 / 0x3C / 0x1E; x = the marker + 0x0F, or
  0x82 to the left of that from 0xD2; y = the marker − half the height,
  kept within 4 … 0x94 − height.
* **Level** (loc_06252): a battle there (loc_0627E: status & 2, or a place
  not yours or held with fighting, `battleCount`) 1; a place not yours or
  held 2; one never visited (no status 0x10) 2; else a sietch or fortress
  0, a village 1, a palace (0x20, from 0x30) 2.
* **What's in it** (loc_0600E): the kind (string 0x44 + kind, tall font,
  0x9A) at x + 0x0C, y + 4, the name (0x96) at x + 4, y + 13; at level 0
  with the ecology begun (DS:0x0A & 0x20) "water: " (0x6C, small font,
  0x90) and, with a wind-trap (status 0x20), the water kept (+0x1B, three
  digits loc_0E295) and as many drops ONMAP 0x75 in a row (loc_0617A) at
  y + 30, else "No wind-trap" (0x6D); then, 12 lower, "Battle:" (0x4C)
  and the balance ONMAP 0x8E + ((balance + 15) >> 5) at + 0x2F, + 6, or
  "Equipment:" (0x6E) and the place's equipment (+0x14 … +0x1A) laid out
  like a troop's down to the box's bottom, or "none" (0x69).
* **The balance** (loc_060F8 / loc_06155, the troops there): the
  Harkonnens' men (+0x10 & 0x80, population) against your attacking
  troops' (+3 = 6), each weighed by the other side's arms (+0x0C, +0x0E):
  r1 = yours·256 / (yours + their weapons), r2 = theirs·256 / (theirs +
  your weapons), (r1 − r2)·256 / max with idiv, halved + 0x80 (one byte:
  256 wraps to 0).
* **GO THERE FLYING AN ORNI** (0x50DB) / **GO THERE RIDING A WORM**
  (0x50EA, out in the desert once DS:0x0A bit 6 is set): leaves the map and
  sets off for the place. **Cancel / Esc**: the box closed.
* **Opening** (loc_0C0E8 → the driver's second table, 6 @0x37E4): 15
  outlines XORed over the map, 3 ticks each, from the marker to the box
  (`growingBox`). Closing runs them backwards in the game; ours just goes.
* **Checked**: tests on Stilgar.SAV (the levels of all its places, the
  layout, water, palaces, battles, the menus, drawing with ONMAP and
  DNCHAR); in the browser at 2× and at the game's size: opening, a click
  inside, the same place again closing it, Cancel, a troop let go, and
  flying there.

### A troop's box

`engine/troopBox.ts`, drawn by `game/globeScreen.ts` (`drawTroopBox`), on
the map in `ui/PlayGlobe.tsx`.

* **A right click on the map** (the mouse table DS:0x1A9E: [0] 0x5C03 the
  pointer, [+2] 0x5C76 a click, [+4] 0x5CE4 a right click). loc_05CE4: the
  box over the map goes (loc_05BEB); with another box up ([DBE0h] not
  DS:0x18DF: the place's, the density window, the leader's) nothing; in
  the troop's box (loc_0D6FE) it closes (loc_079DE); on the figure of one
  of your troops (loc_06946: carry only for +3 < 0x80, so not the
  Harkonnen's) the same troop again closes it, another one lets the troop
  in contact go and closes the place's box (loc_07B36: loc_08770,
  loc_05F79, loc_079DE), then loc_078BC; anywhere else nothing.
* **loc_078BC**: only for a troop Paul reaches (loc_07C63 < DS:0x1176,
  strictly) whose figure is up (loc_06917: the particle list DS:0x3CAF,
  +0x0C & 0x40 hidden). The box DS:0x18DF goes by the figure's corner as
  the place's goes by its marker (loc_05F25 with height 0x64: 0x6A wide,
  y − 50 within 4 … 0x94 − 0x64, 15 right, 0x82 left from x 0xD2);
  DS:0x46FA = the troop, DS:0x1955 its id.
* **loc_078E9** (also run by the hourly update @0x1C2A while the box is
  up): the troop's talk variables (loc_031F6), DS:0x11F3 + 0x0C (COMMAND
  0x24 + job, the job's name); filled 0xF0, edged 0xFB; the small font on
  0xF0: at (+0x0C, +4) in 0x9A "Settled in " (0x3A) or, on the move,
  "Going to " (0x3B); at (+4, +13) in 0x96 the place (DS:0x2C); then at
  +4 in 0x9A, from +23: captured (+3 & 0x20) "Captured" (0x41, "Freed
  Prisoner" 0x42 for +3 = 0x22), 0x11 lower; else 0x3C (the job, then
  "2430 men  Motiv. 48%": DS:0x3C with a 0 after it, DS:0x36), 0x0F
  lower, and unless it awaits orders (+3 = 2) its skill (the string in
  DS:0x11F7 + (job >> 1 & 6): "On trial", "Novice"…), 10 lower, and
  unless it's on the move one of "Repairing" (0x3F, +0x10 & 0x200),
  "Inactive" (0x40: no +0x10 & 0x100, or +0x12 & 0x30), the spice
  (0x3D "Average / Current … kgs/h", mining: +3 = 0), "Covered Area"
  (0x43, prospecting) or the losses (0x3E, attacking: +3 = 6), 0x11
  lower; 4 lower "Equipment:" (0x6E) in 0x96, 8 lower the equipment
  (loc_07EFB: +0x19's bits 7…1, loc_07E3D down to the box's bottom, or
  "none" 0x69 0x0C right and 5 below).
* **Ours**: the box also shows while the pointer is over the figure of a
  troop it would show for (it goes when the pointer leaves; a right click
  keeps it, as the game's does), over the leader's box too, and the
  figure just clicked shows none until the pointer leaves it. It's worked
  out on a copy of the memory, so showing it changes nothing (the game
  writes the talk variables and the troop's production, loc_0329D). Over
  a troop it doesn't show for, a line of text says what the troop is and,
  for yours, that it's out of Paul's reach.
* **Checked**: tests on Stilgar.SAV (which troops get one, the lines and
  rows of a mining troop, one awaiting orders, the prospectors on the
  move, captured and freed, the strings, the memory unchanged, drawing
  with ONMAP and DNCHAR); in the browser at the game's size, 2× and All:
  the four troops in reach on hover, a far one's line, right clicks
  keeping, moving and closing the box, a click picking the troop.

### Troop orders

`engine/troopOrders.ts` (the orders), `engine/density.ts` (`troopPickMarker`,
`routeLines`), drawn by `game/globeScreen.ts` (`drawDensityWindow`'s troop,
`drawEquipmentPanels`), wired in `ui/PlayGlobe.tsx`.

* **The leader's answers** (loc_07BB9, loc_07BBE without the talk's
  variables): DS:0x23 = the event (0x0A occupation, 0x0B going somewhere,
  0x0C equipment, 0x0E nothing of the kind near, 0x0F it has all it
  needs, 0x10 its own place), then character 15's first line in DIALOGUE
  entry 124 (0x0F · 8 + 4) that holds, mask 0x20; a line with action 2
  answers no ([47A5h] = 0). The talk starts again from the top after it
  ([47BAh] = 0).
* **CHANGE / SELECT TROOP OCCUPATION** (0x69B3): by the line of work
  ((+3 & 0x0F) >> 2): waiting (job 2) SPICE / ARMY / ECOLOGY (DS:0x215A);
  spice GO & SEARCH FOR EQUIPMENT / ARMY / ECOLOGY (0x216E); army SEARCH /
  ESPIONAGE / SPICE / ECOLOGY (0x2182; ESPIONAGE only when the nearest
  fortress not found is under 30 away, DS:0xE2), ATTACK alone while spying
  (job 5, 0x219A); ecology SEARCH / WIND-TRAP / SPICE / ARMY (0x21A6).
  The first line is dimmed before GameStage 0x10 (not for job 2), ECOLOGY
  until DS:0x0A bit 0x20; Cancel 0xA3 closes it.
* **Setting the job** (loc_06A89): the job it has already closes the menu.
  Else loc_06ACB: +3 = the job (ECOLOGY at the place DS:0x7C8 with its
  +0x1A = 0 is job 0x0A), +0x12 &= 0xCF, +0x10 bit 0x100 when it can work
  (loc_06C15 by job: mining needs no +0x10 0x200 / +0x12 0x30, a density
  and a prospected place not green; prospecting a place neither; ecology
  a wind-trap, water (+0x1B) and a bulb), +3 bit 0x10 when it can't
  (loc_06BB6), the job's time restarts (+0x0A = the hour, +0x0C
  = +0x0E = 0), and outside job 2 +0x12 |= 0x2000 << line. Then the answer;
  a no puts +0x12 and the old job back, a yes outside spice drops the
  harvester (+0x19 &= 0x7F). SPICE for the prospectors is job 1.
* **GO & SEARCH FOR EQUIPMENT** (0x7734 / 0x775C / 0x776D): the item its
  line needs first (army: krys, laser gun, weirding module, atomics; ecology
  a bulb; spice a harvester, then an ornithopter; all there: event 0x0F),
  its name at DS:0x1203 (0xE8 + item). One free at its place (two for an
  ornithopter where you are, loc_077D7) is taken at once (the equipment
  answer). Else the nearest found place (loc_07F90: not a fortress, under
  50 the longer way, villages a quarter as far) with one free, not
  counting searchers already heading there for it (loc_08018) nor the
  ornithopter you came in before stage 0x50; none: event 0x0E. It becomes
  the line's search (+3 = line | 3), and on a yes +0x0E = item | bit << 8,
  +0x0C = its place, and it's sent (loc_084A6).
* **ESPIONAGE** (0x6A45): job line | 1, +0x10 &= 0xBF, the place's
  variables, then the answer to going to the nearest fortress not found
  (DS:0xE4, loc_082DA); a no puts it back on its line's first job.
* **MODIFY EQUIPMENT** (0x7CBB): the leader talks from the top, up to three
  times, until his report is up ([46F4h]); DS:0x3D = +0x19; the panels
  (loc_07DD9) round his box: the troop's (DS:0x1936, x0 + 0x7D, y0 + 0x2B
  to the box's corner, 0xFB / 0xF5) with its row where the report's is
  (loc_07E1E, 0xF0), the place's (DS:0x1940, x0 + 0x30 to the box's right,
  0x28 high under the box, or 0x6D higher when that reaches y 0x70; 0x1E /
  0x19) with its unused equipment (loc_07F27) from x + 0x50 and "  Sietch:"
  / "(unused eqp.)" (0x6F) at x + 8 (5 lower when the place has nothing:
  loc_07E3D moves bx for "none" before the label is drawn). A click in the
  troop's panel gives an item back, in the place's takes one when the troop
  has none of the kind (loc_07E97 / loc_07EB8, the x ranges loc_07E3D
  keeps at DS:0x4C60). Done (0x7D68): the row back into +0x19 (each
  count's bit 0, loc_07F11), DS:0x3D = got, 0x3E = gave back, 0x3F = 0x40
  for an ornithopter taken where you are; ecology checks its work; event
  0x0C; no line said, the leader talks again.
* **MOVE TROOP / CHANGE DESTINATION** (0x8064): "Show me where you want me
  to go..." (0x54; the prospectors "Show me 3 sietchs…" 0x55, their route
  so far from DS:0x11D3) in the box's words (cleared; 0x26 lower when the
  box is low, 0x19 high, loc_080DF), then the density window over it,
  SPICE DENSITY (loc_0541F). The window marks the troop instead of you
  (loc_062F2: ICONES 0x36 at its place, or where it is on its way) and
  draws its route dotted (loc_0813E: 0x0C, pattern 0x5555, clipped to the
  view; from +6 / +8 to +4, the prospectors' through the places picked; a
  segment whose x runs against its longitude by 0x50 or more went round:
  its start moved 400). The menu: Cancel (DS:0x212E), the prospectors' ADD
  A DESTINATION (lit with 1–2 picked, a `ret`) / GIVE NEW DESTINATIONS /
  Done / Cancel (DS:0x2136). A click outside the window or on its box
  gives up; its caption and title work as ever; a place in its view
  (loc_05E6D, within 9) is picked (loc_08256): others go at once; the
  prospectors take sietches (or places taken, +0x0A bit 8), three in turn,
  a fourth starting over, and go after the third (50 ticks later) or Done.
* **Going** (loc_08214 → loc_082DA): the prospectors' picks go to
  DS:0x11D3 and they head for the first; the answer: its own place is
  event 0x10 (a no: it stays), else 0x0B with the variables and the name
  of where it'd go (+4 = there for a moment). A yes sends it (loc_084A6)
  and the troop is let go with its marker and box (loc_08770: the map's
  menu); the window stays, the answer over it. A no: back to the troop's
  menu.
* **Sending** (loc_084A6): the prospectors skip route places they're at;
  on the move already only +4 changes (a search turns back to its line's
  job). Else the troops at its place that waited on it take their job
  again (loc_06EBF), it leaves the place's list (loc_0858C: +9, +1), an
  attacking troop going to a sietch loses 3 motivation (below 5: 4 and
  +0x12 |= 0x20), +4 = there, +3 |= 0x40, +2 = 0, its equipment leaves the
  place's counts (loc_07F75), and it makes 7 steps at once (loc_08604: a
  cell each, the longer way always, the other on a coin, rol word DS:0;
  there within 7 cells both ways).
* **Checked**: on the saves (tests): the menus, ARMY yes on ModMe and no
  on SampleSave (stage 0x10, the job kept), ECOLOGY without a wind-trap,
  the search for a krys (sent to Tuono-Clam) and for bulbs (none near),
  the equipment swap and its answer, the prospectors' three picks, staying
  put, a troop sent off 7 cells, its marker and route; in the browser,
  all of it on the map screen. The diagonal dotted lines were checked
  against the driver in an x86 emulator (160 random lines).
* **Since the hourly update** (next section) a troop that gets there
  within its first 7 steps arrives at once (loc_08357), an attacker leaving
  a place under attack may leave it to the Harkonnens (loc_05098 /
  loc_074B6), and losing heart stops the troop (+3 bit 0x10). The map
  screen's note says what it did and what isn't rebuilt.

### The hourly update

`engine/hourly.ts` (the hour, the day) and `engine/troopWork.ts` (the
troops' hour); hour 3 is `engine/emperor.ts`, hour 4 `engine/raids.ts`
(below). Every place time passes in the Play tab goes through it:
WAIT FOR EVENING / MORNING, collapsing in the desert (5 hours), flying (an
hour every 16 steps). The log says what happened
("8 hours pass: 1230 kg of spice mined; troop 3 finishes prospecting
Habbanya-Clam; troop 3 leaves for Ergsun-Timin; …"). Live memory (the Game
tab) only moves the clock: the original runs its own update there.

**The hour** (loc_00FD9: DS:2 + 1, then loc_01B23):

* DS:0xF4 (tiredness from walking) − 1; under 0x10 it's 0 and DS:0xF5
  (Jessica's remark) too. So the collapse's five hours rest it away.
* A new day when DS:0x1174's day ≠ DS:2's ([46DEh]): loc_01C46 — the
  chapter's day count (DS:0xFE = GameStage, DS:0xFF + 1, 1 on a new
  chapter); loc_01D66: a character at a place in a room its layout doesn't
  have (the table CS:0x1D35, last room per kind) goes to room 1; DS:0xD5;
  the day's spice (DS:0xA6 = held + sent out today (DS:0x1172) − held
  yesterday (DS:0x1170), DS:0xAE yesterday's, DS:0xB0 / 0xB2 the rise / the
  fall); loc_01CDA (the fortresses left, DS:0xA8 their spice); loc_0C02E
  (who holds Dune, the men on each side: `globe.ts` `countHolders`); the
  smugglers' stock (an item sold out whose price has bit 7 comes back as
  0–3, two bits of a random word each).
* Until the end (DS:0xC2 < 7): the troops' hour (below); on a new day
  the wind-traps (map_func_qq @0x63F0: + (green cells among the 6 from the
  place's cell − 1) / 2 + 1, at most 250 — the three sample saves show the
  +1 a day of bare sand) and the green drift (loc_065B6: a shift register,
  tap 0x402, kept in CS:0x65B4, picks 0x46 columns of cells 0x7FF apart;
  green ones go back to the Fremen's sand); then the hour's task (CS:0x1DB3):
  hour 8 the news that troops wait for orders (string 0x30B: DS:0xBF bit
  0x10, Paul not riding, not in a fortress, DS:0xC2 = 0), hour 15 the
  Harkonnen troops (up to DS:0xFA0, so not troop 67) of 1–199 men + 1 on a
  coin (rol DS:0). Then the talk variables of the place you were at
  (loc_0331E with DS:0x11CE) and DS:0x11F7 put back.

**The troops' hour** (loc_06C6F, troops 1–67): before it, in the chapters
0x2D–0x2F with an army troop where Gurney (character DS:0x1018) is, the
next chapter (0x30). Then each troop:

* resting (+0x12 & 0x430): only moves; after an hour when an ecology troop
  worked (DS:0xFA) its +0x12 bits 0x30 clear;
* under 20 men: joins the smallest of yours there it fits into
  (loc_06D19: people, equipment, +0x12 bit 0x200; it's gone, loc_066B1);
* not yours or lost (+3 & 0xA0): nothing;
* on the move (+3 bit 0x40): 4 steps, 8 with an ornithopter (loc_08308),
  not the one you're talking to (DS:0x1954), arriving within 7 cells;
* else its job (the table @0x6C26), then every 64 hours the skills of the
  lines it worked before wear by 1 (loc_06D7B).

The jobs:

* **Mining** (loc_06FE5): what loc_0708A gives, +0x0E counting (spice
  skill + 1 each 128), a tenth to DS:0xA0 (the rest kept, [46E1h]), the
  place's spice (+0x12) − (production + +0x13) / +0x11 (the rest in
  +0x13). Once a day at its hour (id & 15) with a harvester, after the
  stillsuits: from GameStage 0x35 a raid (loc_071BC), then the region's worm
  risk (DS:0x1141) against a random byte: a worm comes (+0x10 bit 0x4000)
  and, without an ornithopter, kills 2, stops the work till its next hour
  (0x200) or eats the harvester (0x1000, message 6).
* **Prospecting** (loc_070CC): (+0x11 · 16) / (motivation + spice skill)
  hours, the percentage in +0x0E; then the place is prospected (+0x0A bit
  0x40, spice skill + 2) and the prospectors go on along DS:0x11D3 (others
  say so, message 0x0E).
* **Army** (loc_071EF): army skill + 1 every 200 / 250 / 300 / 400 hours
  (weirding or atomics / laser / krys / nothing) over 2 · (target − skill)
  + motivation (at least 30); the target 0xA0 where Gurney is, else the
  army troops' mean there. Where agents were found (+0x0A bit 4) it roots
  them out first (0x40 − skill hours).
* **Espionage** (loc_072B0): after (0x50 − army skill) / 4 hours the
  hidden troops there show (+0x10 bit 0x10 cleared), after twice that the
  Harkonnens' strength per troop (+0x0E); among others it may be caught
  (random 6 bits ≥ its skill, from skill / 2 hours on: loc_0668F, charisma
  − 4, which lowers every troop's motivation, loc_06FB0).
* **Attack** (@0x739E): the strengths (loc_033BE); none left, the place is
  taken; a random byte under the balance (DS:0x9C) and it strikes (its
  strength over their troops, each hit by loc_0758D: dx · (0xFF − 2 · army
  skill) / 256; a troop with no one left is lost, its krys left behind 3
  times in 4); else they strike back (DS:0x94 / DS:0x60), and a troop with
  no one left is taken prisoner (30–157 men back, lost) and, with no
  attacker left, the place is theirs again (loc_074B6). At the Harkonnens'
  palace (DS:0x11C) the war is won: DS:0xC2 + 1, every cell of theirs
  yours, message 0x0A (the finale: "Journeys, battles and scenes on the screen").
* **Ecology** (loc_07693): the first hour the place starts green (+0x0A
  bit 0, its spice gone, centre +0x0C / +0x0E, radius +0x0B = 4); then +
  ecology skill / 4 an hour in +0x0F, and when it runs over: ecology
  skill + 1, 12 water used (none left: it stops), radius + 1 up to 12,
  the centre 2 rows on, the green spreads (loc_06515: the disc loc_064B2,
  every cell not green the Fremen's, one in four of the lower kinds
  green, a place it reaches loses its spice and a fortress there is
  taken). DS:0xFA notes the work.
* **Wind-trap** (loc_07711): motivation + 1, water + loc_0348A ((motivation
  · 2 + spice skill) · men / 4096, at least 1); running over 255 the
  wind-trap stands (+0x0A bit 0x20, +8 bit 8, 5 water), back to ecology.
* **Bulbs** at DS:0x7C8 (loc_0767D): none there, DS:0xEC counts 256 hours
  to 16 bulbs, then ecology.

On a new day each working troop also has the day's part (loc_06E20): a
fortress taken two days ago is a sietch (+8 & 7, DS:0x27 + 1, the people
and you there see its layout, its Harkonnens gone, +0x0B = 5); a sietch's
area grows (+0x0B up to 12, the disc painted the Fremen's); a troop not
visited for 8 days loses 1 motivation; troops both content and restless
at a sietch quarrel (those under 40 stop, message 0x302).

**Arriving** (loc_08357): +6/+8 = the place's. A sietch or a fortress you
hold (loc_05D36), not under attack: spies and attackers back to their
line, a search takes its item there (loc_0841F: one left free, then home,
still moving) or, home again, settles; the others settle (loc_083BC: in
the place's list with a slot, loc_0851F; a ninth Fremen troop pushes a
lost one out, loc_085CC; its equipment counted there; its job again).
Else it settles and a spy finds the fortress, another takes it when no
one's there (loc_07429) or your troops there go to battle (loc_083FD).

**A place taken** (loc_07429; a fortress loc_07443): message 7 unless
you're there; a fortress: the area round it (radius 5) yours, +0x0B =
the day + 2, charisma + 4, every troop + 1 motivation, +0x0A bit 8,
DS:0x115A its region's bit, the first Harkonnen troop there joins its
people (+3 0xA0, new men and skills), the rest gone (one may hide, 0xAC);
your troops there train as an army. With one fortress left: DS:0xC2 = 1.
**Taken back** (loc_074B6): a sietch becomes a fortress (DS:0x27 − 1, the
people there moved), your troops there are lost, the area theirs.

Cells changed (green, the Fremen's 0x20, the Harkonnens' 0x30) go to the
Play tab's map and to the save's packed bits (4 cells a byte), so SEE
RESULTS, SEE SPICE DENSITY and a save made after show them.

* **Checked** (tests on the three saves): the disc's shape (radius 1–2
  overrun as the routine does), mining against DS:0xA0, a new day's
  bookkeeping, the wind-traps' +1 a day against the saves, the green drift
  and its save bits, Harkonnen growth, a troop of 10 merging, a troop sent
  off and settling (2 hours), the prospectors finishing and going on,
  ecology starting the green, Tsympo-Siet taken (16 hours) and a sietch
  two days later, a week on each save with every troop list whole; in the
  browser, WAIT FOR EVENING on ModMe ("8 hours pass: 1230 kg of spice
  mined; …").
* **Not rebuilt**: the battle where you are (DS:0x2B, loc_06144), the
  chapter-0x5C / 0x5D scenes (loc_01E43, loc_01D9F), the end once the
  palace falls, and the map's redraw each hour (loc_01C18; a troop's box,
  loc_078E9 @0x1C2A, is worked out again on every redraw in ours). The report lists those that
  would have run.

#### Hour 3: the Emperor's spice shipments (`engine/emperor.ts`)

The shipments run once DS:0xBF bit 7 is set. Their state:

| Address | Meaning |
|---|---|
| DS:0xBF | 0x80 running, 0x10 a demand waits, 0x20 it was read, 0x40 more sent than asked, 0x08 less, 0x01 Duncan reported |
| DS:0xBE | the Emperor's mood (0xFF pleased … 0 furious) |
| DS:0xBC | the amount asked (tens of kg) |
| DS:0xC0 | what Duncan will send; DS:0x1158 = 0xFFFF while his choice waits |
| DS:0xC3 | demands so far |
| DS:0x118D | the day of the next demand; DS:0xCF days left |
| DS:0x11BB | times he was fooled |

* **loc_020A4** at hour 3 (day = DS:2 >> 4): on DS:0x118D's day a new
  demand (loc_020D2): `(DS:0xC3 · 150 + 100) · (224…287) / 256`, the
  result times `(0x1FF − 2·mood) / 256` while the mood is under 0x80
  (16-bit overflow → 0xFFFF), DS:0xCF = 0, DS:0xBF |= 0x90, his message
  0x20B (pleased) or 0x30B. Past the day with the demand still waiting, a
  reminder (loc_02131): the table at CS:0x2161, index 4 · days late +
  min(mood level, 2), gives line 4, 5 or 6, or 0 = the end. The mood level
  (loc_024D2) counts the thresholds 1, 0x40, 0x80, 0x90, 0xFF the mood is
  under. A third time fooled (DS:0x11BB) also ends it.
* **The shipment** (loc_02566, from loc_035AD @0x35C4 on walking into
  palace room 8 with Duncan there, DS:0x11C9 = 0, DS:0xC0 and DS:0x1158
  set): Duncan stops following (loc_040E6), DS:0xA0 −= the amount (into
  DS:0x1172), `q = amount · 256 / asked` (at most 0x1FF) halved, at least
  1, is the new mood; more or less than asked sets 0x40 / 0x08; the next
  demand 5–8 days on plus `rand((DS:0xC3 >> 1) & 3)`; sound 1.
* **The start** (loc_02BA1 → loc_01071): in chapter 0x14, alone in the
  desert (DS:0x10 = 0, DS:8 = 0xFF), 1000 ticks idle (waiting there takes
  1000 off, loc_00F84): GameStage 0x15, Gurney to palace room 11, Jessica
  to room 10, the first demand today, DS:0x0A |= 1 (news on), "a message
  has arrived" and the narrator's book page (entry 135).
* **The comm room's messages** (list DS:0x1179, count DS:0xC8, unread
  DS:0xC9): VIEW NEW MESSAGES / Messages already seen (loc_0283A /
  loc_0283E) list them newest first, string sender + 0x78 (0x83 =
  EMPEROR SHADDAM IV), then Cancel. Reading one (loc_0290B): DS:0x24 = its
  line, a new one is marked seen (|0x80, DS:0xC9 − 1), the Emperor's
  demand read sets DS:0xBF |= 0x20, the sender says entry sender · 8 + 4
  (92 for the Emperor); the menu DS:0x1FF2 gives " Viewed" (loc_02999:
  DS:0x24 = 0, line 12 ends the game, loc_028E1) and " WHAT ? ". Sounds 10
  and 9 for the screen on and off.

#### Hour 4: the Harkonnens' raids (`engine/raids.ts`)

**loc_01F64**: before chapter 0x3C only 0x70 hours after DS:0x1154, only
on even days (DS:2 & 0x10 = 0), not if DS:0x11BC was set (cleared now),
and on a coin (`rol DS:0`). The target (ui_comm @0x2017): the first
sietch by region order (+8 < 0x20, not +0x0A & 0x82, nearest the
Harkonnens: +4 lowest under 0x64, not sick, with men there:
DS:0x60 − DS:0x63 ≠ 0). The attacker: the fortress at DS:0xE4 if
DS:0xE2 < 30, else DS:0xDE if DS:0xDC < 30 (never 0x11C), and only if its
battle count gives cx ≠ 0, dx = 0. Then DS:0xC4 + 1; up to two Harkonnen
troops of its chain get job 0x8D and march (7 steps at once, as loc_084A6)
and arrive; the sietch gets +0x0A |= 2, every troop there attacks, the
characters there move to its first room (loc_040AE), and the news
0x0F0C ("The Harkonnens are attacking -!", 0x0F0D with the prospectors
there). If you're at that sietch, DS:4 = its first room, DS:0x0B = 1,
DS:0x2B = 1: the battle round you (loc_06144; "Journeys, battles and scenes on
the screen").

#### News (`engine/news.ts`)

The list DS:0x1190 (count) holds words `[kind | speaker << 8, place]` from
DS:0x1191, at most 10 (the oldest dropped, loc_02A34). The idle task
**loc_02B2A** tells the first one when nothing runs (DS:0x46D9, 0x4774,
0x11C9 = 0), the walking menu is up (bp 0x1F0E), not on the map screen
(DS:0xFB ≥ 0; the byte is kept across a load @0xB3CD, so a save's value
means nothing and the Play tab uses its own screen), from chapter 0x15
(0x14 is the shipments' start, above), after 0x32 ticks idle:

* **in person** (loc_02AD8) when the speaker is with you (DS:0x12; the
  troop leader 0x0F only at the place it's about): entry 132 with
  DS:0xEA = the kind, then the talk goes on with them (loc_03542);
* **from afar** (loc_02BD2): the speaker's face over the room for 3000
  ticks; a troop's news (speaker ≥ 0x0E) with a place shows the troop
  leader's face (0x0E) if the place has a troop (troop 3 for kind 0x0E);
  a chief's news without a place, or a speaker ≥ 0x10, is dropped unsaid;
  kind 1 sets DS:0xEB = 1.

Entry 132's kinds: 1 a message arrived, 2 nothing coming, 3 saboteurs, 4
something terrible in the palace, 5 Jessica, 6 a worm took a harvester, 7
a battle won, 8 disease, 9 cured, 10 a shield down, 11 the Emperor's
shipments, 12 the Harkonnens attack -, 13 the prospectors, 14 prospecting
finished.

#### The end (`engine/ending.ts`)

DS:0x46D9 (not saved) holds why the game ended; the main loop then shows
string reason + 0xBA (COMMAND entry reason + 0xB9: 2 → 187, 3 → 188 the
Water of Life, 4 → 189, 6 → 191, 7 → 192 the Emperor's Sardaukar) and
the menu DS:0x20A2, RESTART GAME (string 186) / EXIT GAME (187); song 13.
The Play tab shows the text over the room; RESTART GAME reopens the save
as it was loaded, EXIT GAME closes it. The hours stop passing once it's
set. Set by: the Emperor fooled (reason 7: three days late, line 12, the
third time), drinking the Water of Life with charisma under 100
(reason 3, loc_02D26).

* **Checked**: Stilgar.SAV's demand state; a demand on its day (218–280
  for the second), the reminders by mood (pleased: lines 4, 5, 6, then the
  end; unhappy: 6, then the end with ×383/256 more asked); shipments of
  exactly, twice and half what was asked and none at all; none without
  Duncan or outside room 8; the message list, reading, Viewed, line 12;
  the start at chapter 0x14; the raid on Stilgar.SAV (Carthag-Tabr from
  Arrakeen-Tsymyn: troops 27 and 28 sent, the sietch under attack, the
  news) and every gate; news in person, from afar, a troop's, a dropped
  one. In the browser on a palace save made from Stilgar.SAV: Thufir's
  news from afar, walking into the comm room (Duncan ships 2,330 kg),
  reading both messages, the end text, RESTART GAME.

### Journeys, battles and scenes on the screen

The original draws these over the picture while the rest waits; the Play tab
has a layer for each over the room (`ui/PlayShow.tsx`) and one for films
that run by themselves (`ui/FilmLayer.tsx`, `game/films.ts`; a click, Space,
Enter or Esc skips one).

* **Leaving** (loc_04703): first DS:0x23 = 7, a companion's goodbye ("I'm
  staying here", `departure`), then an ornithopter's take-off (loc_047CE /
  loc_047FB: ORNYTK.HSQ, poses 0–0x21, 20 ticks each, sound 6) over the
  place's view, the others left parked, or a worm coming up (VER.HNM, sound
  8). In HD when the profile has the view and the ornithopter: the flying
  pieces made from the parked painting (`game/ornyFlight.ts`,
  `PlayHd.flight`).
* **On the way** (loc_04F0C): the land under you as videos chosen by the
  height ahead (loc_04EC6 / loc_04E8E: MNT1 dunes, MNT2 up into mountains,
  MNT3 over them, MNT4 down; on a worm always DFL2 with the worm's back,
  VER.HSQ by VER.BIN, over it), each at its own pace (the second byte before
  its name in the table DS:0x33A3 = ticks a frame) in SKYDN.HSQ's colours for
  the hour (they bring none for sand and sky). Top right the small map (loc_049A0,
  (204, 4)–(316, 60)): places, the way so far (ICONES 0x2F), where to
  (0x2E), you (0x30). A step takes 0x300 ticks (3.8 s) in the game; the Play
  tab goes 6× by default (⏩ slider, 1–40×); SKIP TO DESTINATION at once.
  Whoever is with you can be talked to: the cabin (ORNYCAB.HSQ) behind them.
* **Arriving** (loc_0488A): by air SIET.HNM, PALACE.HNM or FORT.HNM, at a
  village (and at the old station and packs' places, which have looks of
  their own) the ornithopter landing (@0x48E5, ORNYTK backwards from 0x1F,
  sound 7); off a worm straight in. Into a battle: straight in.
* **The battle** (`battleDraw.ts`: ATTACK.HSQ, the picture of
  intro_28_night_attack_start @0x0ACD; the shots, tracers, explosions and
  flashes of its frame task loc_00B45 every 3 ticks): in place of a place's
  view while DS:0x2B is set. MASSIVE ATTACK and FIGHT FOR A WHOLE DAY show it
  a few seconds, then say what came of it (ours).
* **Scenes** (loc_01707, a click an operation, "Continue..." / "WHAT ?"): the
  line that started it stays up first; then the room with its cast, each
  speaker's close-up; the night (hours pass to 13) and the kiss
  (CHANKISS.HSQ over the room, 1½ times as big from row 50: DN386 entry 37,
  mode 3); the prospectors' leader's words over the map.
* **The finale**: walking into the Harkonnens' great hall (DS:4 = 0x3002)
  sets stage 0xC8 and starts the script at 0x128F: everybody in the hall,
  the sunset (loc_014AC: FINAL.HSQ 0–2, Chani, Paul), the hawk and THE END
  (loc_014C9), the cast with their rooms (loc_0167C, 600 ticks each, names =
  COMMAND strings 0x121 + n), CREDITS.HNM. Afterwards you're back in the hall
  (the original leaves the game).
* **A line's own pictures**: a screen held up (action 10: the head's
  animation 5, its last frame held, the string in the small font with its
  numbers filled in); the map window (action 13: PALPLAN.HSQ 7, the place in
  the middle with a ring). The game shows that window where the words go,
  and only when they aren't written (DS:0x28E7 ≠ 1); ours goes under the
  bubble.
* **Faces**: every talking head's own animations now (`portraitFace`,
  loc_09123 / loc_091A0): the smugglers' by region, the Fremen's by troop,
  the captain's in chains, Paul's by day (`paulFace`).
* **The mirror** (palace room 9, loc_00ED0; RESTART, LOAD, SAVE, EXIT GAME)
  and **the palace plan** (the panel's middle, `ui_draw_palace_plan`
  @0x18EE: a dot for everybody, those with you below, the red one is you).
* **The vision** after the Water of Life (@0x2CF5: VIS.HSQ, 3 hours, then
  DS:0x23 = 0x11).
* **Checked**: `test/lateGame.test.ts` (every script's lines at its stage,
  the worm, the zone, battles, the epidemic, the march on the palace) and
  `test/playShow.test.ts` (videos, worm, battle, pictures, plan, headings,
  companions' words). In the browser on saves made from Stilgar.SAV and
  SampleSave.SAV, with HD pictures: taking off, flying, spotting
  Celimyn-Tuek, landing, skipping, a save made in the air, changing course,
  the zone alone and with company, a worm from the menu and from a place's
  box, a battle lost and one won, the comm room and Chani's scenes, the
  whole ending, the vision, the mirror, the plan, Duncan's tablet, the map
  window. The pace and how long a massive attack shows are ours; not
  compared with the original running.
* **Collapsing in the desert** (loc_00E77): DEAD3.HNM to the WORMSUIT song,
  each frame brought on pixel by pixel (0x3C, 410 ticks), then through black
  into the room where you wake.
* **When the story ends badly** (loc_00D8E): the clock goes to a morning
  (DS:2 = 0x16C5), DEAD.HNM (Paul turns to sand, only the ring is left) to
  WORMSUIT, and on its last picture who tells it: his small portrait (two
  59×59 pictures near the end of each head's file) in a box at (20, 3), his
  words beside it with no bubble (DS:0x224C). The teller by reason
  (DS:0x225D): the captain when you're shot down, Stilgar, Feyd, the Baron,
  the Emperor. Then RESTART (DEAD2.HNM, the same film backwards), LOAD, EXIT.

### Music and sounds

`engine/music.ts` picks the song the way loc_0AA96 does, from where you are
and what's on screen; `audio/gameAudio.ts` plays it with the rebuilt
AdLib driver (`audio/heradDriver.ts`, `audio/opl2.ts`), looping, as the
game does in this mode:

| Situation | Song (DS:0x375C) |
|---|---|
| 0 a scripted scene (10 at GameStage 0x48) | WATER, soft |
| 1 the globe | WATER, soft |
| 2 the map | SEKENCE |
| 3 the book | WATER, soft |
| 4 someone came to talk to you (DS:0xEA) | WORMINTR, soft |
| 5 outside on foot, or a place's outside view | WORMINTR |
| 6 flying, 7 riding a worm (DS:0x11C9 & 3) | WARSONG, soft |
| 8 a sietch, layouts 0–6 | SIETCHM, soft |
| 9 a sietch, layouts 7 and up | BAGDAD, soft |
| 10 a sietch from GameStage 0x48 (unless DS:6 bit 0); the palace's room 3 | MORNING, soft |
| 11 the palace | ARRAKIS, soft |
| 12 a village or fortress | WORMSUIT, soft |
| 13 game over | WORMSUIT, soft |

Soft (bit 7, loc_0AD5E): a different song fades out over 300 ticks of the
200.3 Hz driver timer (1.5 s, loc_0ADBE) and the new one starts. Otherwise
the song playing finishes first. The Mixer Panel's CD-style mode plays the
playlist DS:0x37FA (9 songs) once each, whatever happens; music off is off.
The ♪ / 🔊 sliders above the screen set the volumes (kept in the browser,
`redune.play.audio`); browsers start sound only after a click or a key.

Sounds (sound n = resource n + 0xAE, `audio_start_voc` @0xAB15, one at a
time): a page of the book (2, @0xB031), water dripping in sietch room 4
(4: room_frame_task @0xC0B6 runs the colour cycle every 12 ticks and drips
when it comes round; here every 3.8 s, the period isn't checked), a
harvester at work in a view (5, @0x4D45), taking off (6, @0x47F6), landing
(7, @0x4904; our "there at once" cuts the take-off short), a scripted scene
(1, @0x2638), a battle (3, the night attack's @0x0B1E), a worm coming up (8,
@0x4924), the comm room's screen off / on (9 / 10, @0x277B / @0x28BD).
A film's own sound plays with it, the music quiet meanwhile
(`GameAudio.film`).

### Voices

`engine/voice.ts` names a line's recording the way
create_voc_file_name_from_bx (@0xA8BC) does, `audio/gameAudio.ts` plays it
(`voice`), `ui/useLineVoice.ts` starts it with each new line in the Play tab
and moves the close-up's mouth with it. A file is
`P<s>\P<s><nnn><I|O><v>.VOC`:

* `s` = `'A'` + the speaker (0–14, the two Fremen 14 and 15 share O):
  A Leto, B Jessica, C Thufir, D Duncan, E Gurney, F Stilgar, G Kynes,
  H Chani, I Harah, J the Baron, K Feyd, L the Emperor, M the Harkonnen
  captain, N the smuggler, O a Fremen.
* `nnn` = the phrase − the speaker's base: DS:0xD7F4, 17 words built by
  loc_0CFB9 from the DIALOGUE table, one per 8 entries: the first line of
  the first non-empty entry, its phrase − 1 (an empty entry's first word is
  0xFFFF: `cmp word [si], 0FFh` sign-extends). Stilgar.SAV: 0 49 136 201
  286 381 0 20 94 139 146 155 173 186 210 242 437.
* `I` indoors (DS:0xEA ≤ 0, DS:6 = 0x80, DS:4 ≠ 1), else `O`; when that file
  is missing the other one (`xor [37E2h], 6`).
* `v` = `'A'` + (page | DS:0x47E0): a text page break (0xFE) adds 0x1000 to
  the number (@0x94E8), so page 2 of a line is variant B; DS:0x47E0 is the
  value lines with byte 0 bit 4 (0x10) note while their text is made
  (loc_08A3B for inserted strings: an occupation is told by 0x84, an item by
  0x86–0x88 and 0x85; loc_08ACC for numbers: "in Ï days" = min(8, DS:0xCF));
  nothing inserted → `rand & 3` at the end of the first page. Reset per line
  (loc_088AF).

A VOC's 26-byte header is skipped whatever it says; the first block (type
5, text) holds the lip-sync bytes from its third byte to 0xFF, one per
FREQ.HSQ length / 32 (28,224 samples at 22,222 Hz → 39.7 ms). The mouth
changes frame on every new byte and rests on 0; which frame a byte picks
(via DS:0x47D2, the head's last animation entry) isn't traced, so frames
step in turn. 953 of the 955 lines of characters 0–15 have a recording
(not the Emperor's 91:156–157); every page of the 38 multi-page lines and
every variant the 0x10 lines can pick is there (`test/voice.test.ts`). A
voice stops the sound playing and no sound starts while it talks; a line
whose file is missing stays silent (the text shows for its reading time).
**On the map screen** (`ui/useMapVoice.ts`) the troop leader speaks too:
what he says in his box (loc_07C02 → loc_09719, ASK FOR MORE INFORMATION,
his answer to an occupation loc_07BBE) are DIALOGUE lines of character 15,
voiced like any other (loc_09EFD, folder PO: "My troop is settled in
Habbanya-Tabr, awaiting your orders." = PO046I + a variant); the prompt his
box shows while you pick MOVE TROOP's destination (loc_080DF, COMMAND 0x54 /
0x55) is a string numbered past the lines (loc_088AF, @0x8110: [4780h] +=
0x10A + DS:0xD810), PO15EI / PO15FI.VOC (`promptVoice`). His face in the
box moves with the voice (speaker < 0x10, loc_09F1C), cut to the same
square as at rest; CUT CONTACT or leaving the map stops him. All 26 lines
the leaders say on Stilgar.SAV's map have their file.

**The narrator** (loc_0AB4F, speaker 0x19) says the COMMAND strings,
`PZ/PZ<nnn>I.VOC` with nnn = the string's number, 105 files: 0x2A new
messages, 0x2B old ones, 0x1A + the sender for one of them, 0x29 leaving them,
0x27 a call coming in; 0x2BC as the flying map opens, 0x2BC + ((region − 1)
<< 4 | subregion) the place you set off for, 0x2AC + the eighth of the circle
for a heading. The game has no recording for one place, Habbanya-Harg. Not
yet: his lines told by a companion (DS:0x47DC, 0x3E8 up).

### HD pictures

The Play tab shows the active profile's HD pictures (`game/playHd.ts`,
🖼 HD on / off in the header, or the `` ` `` key). Unlike the Game tab it
doesn't have to recognise anything on screen: `renderScene` already knows
the room (SAL file and section byte → `room/<SAL>/0x<NN>`, room 1 →
`view/<backdrop>`), draws it once without characters (`roomDrawn`, with
the command that drew each pixel, `cmdOwner`) and keeps each character's
sprite apart (`figures`: slot, look, box, mirrored or flipped).

* **Rooms and views** use the same files as the Game tab
  (`HD/ROOM/<SAL>/0X<NN>.PNG`, `HD/VIEW/<backdrop>@<light>.PNG`). Views are
  recoloured to the hour on the CPU with the Game tab's colour map
  (`colourTransfer` + `tintPicture`; daytime, light 9 + 4·day, needs none),
  cached per light.
* **Characters** are put where the room's spots say
  (`HD/ROOM/<SAL>/0X<NN>.JSON`, moved / resized / cut as in the Game tab),
  as the game's pixels scaled up, or as their `HD/CHAR/0X<look>.PNG`
  picture, mirrored like the sprite and hidden behind the furniture drawn
  after their slot (`slotCovers`). Clicking a character works on the HD
  picture where it is drawn.
* **New places** (location 160 on) look for their own pictures first:
  `HD/PLACE/<folder>/ROOM<n>.PNG` for room *n* of the layout, the outside
  view `ROOM1@09.PNG` (painted in daylight), spots `ROOM<n>.JSON`. The folder
  is `art` in WORLD/PLACES.JSON, else the name in capitals (`artFolder`:
  accents dropped, other characters `_`, 32 at most); renaming a place in
  the editor keeps its folder once it has pictures. Without one, a room
  takes the picture of the location the place is like. A place's own view
  is recoloured by height only (`bandTransfer`: one colour map per eighth of
  the picture's height, blended between them), because its shapes needn't
  match the borrowed view's and a local map would print those shapes onto
  it. The map's place editor (📍 New places → 🖼 pictures) lists the
  layout's rooms with a template, a prompt for an image generator, add /
  replace / remove. These files are for the Play tab only: the Game tab
  never sees new places, and keeps `HD/PLACE/` off the game's drive.
* **Desert meetings** have one picture each, `HD/EVENT/<KIND>.PNG`
  (`game/hdEvents.ts`, Rooms tab → 🏜 Desert meetings), shown in place of
  the desert view while the meeting is on, the people in it included (the
  figures aren't drawn on top). Painted in daylight; `eventTint` recolours
  it by height from the meeting's desert view (DN20 stray Fremen, DN32 spice cache, DN29 wreck, DN35 patrol, VG06 cistern, DN30
  trader, DN25 botanists, DN33 crashed trader, DS0 the Reverend Mothers'
  cave) in daylight to the
  same view now (`bandTransfer`, nothing to do in daytime), then mixed
  back 40 % towards the painted colours (`EVENT_TINT` 0.6, `softenTint`):
  a whole picture recoloured like a dark desert view went too purple at
  dusk. The Game tab
  draws it over the paused game's room area (`GameLive`, the renderer's
  view rect), the meeting's text and choices below.

* **Vehicles** (`engine/vehicles.ts`, `game/hdVehicles.ts`): the
  ornithopters parked in front of a place's first view (loc_03A24 after
  draw_SAL: room 1, one per ornithopter the troops don't use, [46FFh] from
  loc_07F27; `get_orni_position` @0x3A95: (149, 57) at a sietch, else
  (202, 73), each next one +70, +10 and in front; `draw_orni` @0x3AA9:
  body sprite 0, cockpit 1 at +6,+30, legs 2+ at +4,+50, wings 8+ at
  −81,−3) and the harvester (loc_04E12 → loc_04D06: in the place's views
  while DS:4 / DS:6 are its longitude and row, k = DS:7 steps away up to its
  harvesters [di+0x14], at x 5 + 4k, y 41, MOIS animation 1; mining, with
  VOC 5 and the plume, animation 0, when k ≤ the troops there mining with a
  harvester, +3 = 0 and +0x19 bit 7, loc_04E04). `renderScene` draws the
  ornithopters, `renderView(…, { harvester, ornithopters })` the harvester
  (owners `OWNER_VEHICLE` − n); with HD/VEHICLE pictures the Play tab draws
  them recoloured for the hour (`vehicleMap`).

## In the original game (the Game tab's live link)

The desert mini-map and the meetings also work on top of the original game
in the Game tab, without rebuilding anything: the page reads and writes the
running program's memory (`game/memLink.ts`, `ui/GameLive.tsx`).

* **The link.** `vite.config.ts` appends `game/memLinkWorker.js` to the
  emulator's worker script (`wdosbox.js`, served by us, never from a CDN).
  There DOSBox's memory is the wasm heap, `self.Module.HEAPU8`. The script
  says hello at start; `catchWorkers` (wrapped round `bootDos`) watches the
  workers the emulator creates and keeps the one that does. Messages carry
  `redune: "mem"` and no `name`, and a capture listener stops them before
  the emulator's own handler (which would log each as unknown).
* **Finding the game.** By the table DS:0x2774, the sprite shrink divisors
  `00 01 20 01 … 80 02` (read by draw_sprite @0xC271), which the data
  segment always holds and the save doesn't. A copy counts only if DOS
  memory lies under it on the same 16-byte grid within 640 KB: the BIOS data
  area says 640 KB at 0x413 and at least 8 of the first 32 interrupt
  vectors point at a segment ≥ 0xC000. That rules out the copies in files
  (the EXE in the emulator's file system). The result is the data segment
  (`MemLink.ds`); if the table goes (the program quits), reads say `lost`
  and it is looked for again.
* **Reading.** A snapshot four times a second: DS:0..0x1261 and the
  dialogue table DS:0xAA76 (as the save holds them, `GameMemory.fromLive`),
  plus DS:0x4735, the steps since you left (not saved). The Live panel under
  the game shows where you are, the day, hour and chapter.
* **On foot** (`onFoot`): your map (above) over the game screen (top right;
  ✕ puts it away, 🗺 brings it back, remembered per browser) and under it,
  from DS:4 / DS:6 read after each step and the place you left (DS:0x1150).
  It needs no MAP.HSQ (meetings do, for the nearest troops and wind-traps).
* **Meetings** (the profile's WORLD/EVENTS.JSON, the same switches as in the
  Play tab): at the end of a quest's path (Q). The game is paused
  (`ci.pause()`), the meeting shown over it; GIVE THEM WATER / ACCEPT and
  the finds' choices work on a fresh snapshot and `writeChanges` writes back
  the bytes the engine changed (a troop's population at +0x1A, your spice,
  a sietch's laser guns) before ▶ Back to the game resumes it. Under the
  game, the sietches with a quest waiting, nearest first.
* **When there's no link**, the screen says why after 8 s (`whyNoLink`
  fetches the emulator file the page gets: without our script it's an older
  dev server or build). The worker's hello is taken whenever it comes, and
  one that hasn't said it 3 s after the boot is asked once. The emulator
  files are served with `Cache-Control: no-cache`.
* **The old testing station**: its rooms, pages and pictures
  ([above](#the-old-testing-station-celimyn-tuek)).
* **Not here:** longer walks (Play tab only). New places come one at a
  time, through the moving sietch (below).

Checked in headless Chromium with a stand-in DNCDPRG.EXE (a COM program that
loads a data segment built from SampleSave.SAV and replays the engine's own
steps out of Carthag-Tuek on a key): found at segment 0x1192, the where line,
out onto (1,0), round to B, along the path, the meeting at Q, ACCEPT → 37
Fremen in the program's memory (190 → 227), no second meeting. With the real
game (CD 3.7, Dec 2026): the link finds it and stays linked; the desert map
and meetings there not checked yet.

### The moving sietch: new places in the original

The original's location table can't grow (see [New places](#new-places)),
but it has one record nothing uses: Celimyn-Tuek, location 69 (DS:0x870,
see [Map and flying](#map-and-flying); ours makes it
[the old testing station](#the-old-testing-station-celimyn-tuek), which
gives way like the sietch did). The live link lends that record to
the profile's new places (`WORLD/PLACES.JSON`), one at a time
(`engine/spareSlot.ts`, `game/spareLive.ts`, panel in `ui/GameLive.tsx`).

* **What makes a place there.** The record's +0/+1 name (draw_location_name
  @0x62A6: COMMAND string +0, "-", string +1 + 0x0C, so only the game's own
  pairs: 12 regions × second names 3–11 = Tabr…Pyort), +2/+4 the position
  snapped to its cell (loc_0B5C5), +6 the cell (the offset in the map's
  segment, `map_func` @0xB58B), +8 a sietch look (< 0x20: fortresses,
  palaces and villages have rooms and people the record can't bring),
  +0x0A/+0x0B found / stage gate, +0x10 the spice field under it in MAP2 and
  +0x11 that field's size, +0x12 density, +0x14…0x1A equipment. Start-up
  (@0x0169, once, never after loading a save) fills +6, +0x10 and +0x11 for
  every location: +0x11 = (the field's cells in MAP2's first 0xC5F9 bytes
  + 7) >> 4, the counts starting at 7 @0x0175 (checked on all 70 records of
  3 saves). It also sets bit 0x40 on each location's cell @0x01A1, and that
  bit is what landing and walking in (loc_04002 @0x400C), spotting from the
  air (loc_04101 @0x4118) and the outside views (loc_04E12 @0x4E29) look for
  before they look up the record by its cell (loc_0409A). A save doesn't
  bring it back (restore_from_save_memory @0xB473 keeps the bits outside
  0x30), so the link writes the record **and** the bit: the new cell's on
  first, then the record, then the old cell's off (unless another location
  is there). The map's segment comes from its far pointer DS:0xDCFE / 0xDD00
  (offset = 0x62FC, the equator row; any other offset and the link leaves
  the record alone). Every 2 s the bits are checked again (a save loaded in
  the game has its own record but the map keeps the bits of before).
* **Which place.** Each new place in the pack that has a sietch's rooms and
  a cell of its own gets a record: the name the pack gives it (`gameName`,
  e.g. `"Habbanya-Pyort"`, the Play tab's 📍 New places has a list of the
  free ones), else the first free second name in the region of the real
  location nearest to it; `found: "start"` = found with gate 0, a GameStage
  = undiscovered with that gate (spotted from the air with someone along,
  as loc_04101), `onFoot` = gate 0xFF. The record goes to the nearest place
  that's found or whose chapter has come (Celimyn-Tuek's own included once
  found), and stays where it is while the one it holds is no more than 3
  cells further than the nearest. On the map screen (DS:0x46EB bit 0x80) the
  new places are marked over the game's map, and pointing at one brings it
  there, so it can be clicked and flown to like the others.
* **What holds it** (`slotPins`): you're in it (DS:6 = 69 << 8 | 0x80, or
  DS:0x114E = 69), based at it (DS:0x1150, unless flying), flying to it
  (DS:0x11C5), a troop there or on its way (+4), a character there (+2 of
  their record), a battle there (+0x0A bit 0x02), or the game's box for it
  open (DS:0x46F8). So a troop stationed at a new place keeps the record
  there, and from a new place you fly to a real one before another new
  place can come.
* **Kept between visits.** The record a place leaves (spice, equipment,
  found, water) is kept in the browser by its picture folder and the game's
  hour (DS:2, localStorage `redune.spare.stash`, 32 a place); coming back,
  the latest one at or before the hour now is written back (an older save
  gets the place as it was then, a first visit the pack's record). Bytes
  0–7 (name, position, cell, look) always come from the pack.
* **A save made with the record moved** keeps the place in record 69. In
  the Game tab the link puts the bit back within 2 s of loading it. The
  original on its own doesn't: start-up marks the cells of the EXE's own
  records before any save is loaded, so the place shows on the map but you
  can't land or walk in, and Celimyn-Tuek's old cell keeps a bit with no
  record (harmless: loc_0409A then reports none, and its callers go on as
  for plain desert). The Play tab knows the record from the pack (a place's
  clash says "in this save it's in Celimyn-Tuek's record").

Checked with `test/spareSlot.test.ts` (25: names, the field size rule on
210 records, the choice, the stash, the pins; with the rebuilt engine:
taking off to the record pins it, flying there lands in its first room,
a place spotted from the air on the way to Arrakeen-Tabr, a save written
with it moved) and in headless Chromium with a stand-in DNCDPRG.EXE (a COM
program holding Stilgar.SAV's data segment and MAP.HSQ at the game's far
pointer, dumping the record and both cells on a key): the record moved to
"Oasis East" (Habbanya-Tsymyn) next to you, the bit on its cell set and
Celimyn-Tuek's cleared; on the map screen pointing at "West Spring" moved
it there (Habbanya-Pyort, look 5). Not yet checked with the real game.

## Not rebuilt yet

* The Emperor's shipment shown in the comm room (loc_02566: its pictures and
  effects 0x08 / 0x06; what's sent and what he says is there).
* The game's own beginning (the introduction; RESTART GAME goes back to the
  save you opened).
* The talking heads' exact timing; how a troop leader's box opens on the map
  (the driver's second table, 2 @0x350E) and boxes closing in outlines.
