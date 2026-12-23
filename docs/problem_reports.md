# Problem reports

**Game tab → 🐞 Report a problem** (F8 while playing; in full screen the small
🐞 at the top right). The moment is kept when it's pressed and the game is
paused; you say what went wrong, can go back to the frame where it did (the
game's last 20 seconds are kept while it runs), and save it all as
`redune-report-<date>-<time>.zip`. **Nothing is sent anywhere**: the file is on
your computer, to attach to a message. It works with the game stopped too (a
start that fails).

## What's in one

| File | |
|---|---|
| `REPORT.TXT` | what the player wrote, where they were, what was open, what happened before; to read |
| `REPORT.JSON` | the same for a program (`ProblemReport`, `web/src/game/problemReport.ts`) |
| `SCREEN.PNG` | the screen with everything we draw over the game (`ui/stageShot.ts`) |
| `GAME.PNG` | the game's own 320×200 frame under it |
| `FRAMES.BIN` | its last frames: 20 s or 24 MB, only the rows that changed, each with its time and the HD picture we showed for it (`game/frameTrail.ts`) |
| `NOW.SAV` | the game's memory at that moment as a save |
| `MEMORY.BIN` | the whole data segment, DS:0..0xFFFF |
| `SAVES/` | the four newest saves |
| `PROFILE/` | the profile's `WORLD/` files and character spots (`.JSON`, up to 64 KB each) |

`REPORT.JSON` also has which ReDune it is (`redune-build.json`, from git:
`vite.config.ts`), the browser and graphics card, the emulator's settings, the
names and sizes of the profile's files, which HD pictures were known
(`hd.rooms`), the page's own notes in the browser (`redune.*`: quests done and
the like) and the log (`game/gameLog.ts`: the live link, where you went, what
was said and chosen on our pages, saves written, errors of the page). None of
the game's files and none of the profile's pictures are in it.

**`NOW.SAV`** (`game/liveSave.ts`) is what `create_save_in_memory` @0xB427
would write at that moment, read through the live link: the data segment's
saved part and the dialogue table, the map's bits 0x30 from the map's own
segment (far pointer DS:0xDCFE), and the book's pages CS:0xAA from the code
segment, 0xF4B paragraphs below the data segment (known by the bytes at
CS:0xB427). For all sample saves it's the save byte for byte. What can't be
read comes from the newest save, else it's empty, and the report says which.

## Opening one

```bash
cd web
npm run report -- ~/Downloads/redune-report-….zip          # into a folder next to it
npm run report -- report.zip out --from 6 --to 2           # the sheet's frames: 6 to 2 s before
npm run report -- report.zip out --every 3 --no-replay
```

It prints the report, writes its files, puts the frames round the moment
pointed at (or the last 3 s) on one sheet, `FRAMES.PNG` (numbered; framed green
= an HD picture was shown, yellow = with the one before still over it, red =
the game's own), lists what was shown over time, and puts all the frames
through the HD matcher **as it is now** (`game/hdFrames.ts`): where that's
another answer than the player got, it says so, which is how a fix is checked.
In the old station only the rooms round the last one are known to it.

To be where the player was: open `NOW.SAV` in the Play tab (or the Save
editor, or put it among the Game tab's saves).

Tests: `web/test/problemReport.test.ts`.
