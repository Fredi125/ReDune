# The player package

One program with the game page and the Remaster pictures inside, for somebody
who only wants to play (a tester). They need their own copy of Dune; nothing
of the studio is in it.

```bash
cd web
npm run package                          # release/ReDune-Remaster-<date>-windows.zip
npm run package -- --for windows,mac     # windows, mac (Apple chips), mac-intel, linux
npm run package -- --pack remaster       # another folder of packs/
```

It needs [Go](https://go.dev/dl) for the program; everything else comes with
`npm install`. The first time takes a minute (the pictures), later ones are
quicker (`release/cache/`). Commit first: the package says which commit it was
made from, with a `+` when there were changes since.

## What the tester does

Unzip, double-click `ReDune.exe`, choose the folder Dune is in (once), press
**Start Dune**. Or put `ReDune.exe` next to `DNCDPRG.EXE` and `DUNE.DAT`: then
nothing is asked. `READ ME FIRST.txt` in the .zip says all of it, also how to
get past Windows' "protected your PC" (the program isn't signed). F8 makes a
problem report to send back (docs/problem_reports.md).

## What's in it

| | |
|---|---|
| `ReDune.exe` | the launcher (`web/launcher/main.go`) with the page and the pictures embedded |
| `READ ME FIRST.txt` | for the tester |
| `LICENSES.txt` | js-dos' emulator (GPL-2.0), React, Go |

**Not in it**: any of Dune's own files. `tools/package.ts` stops if a pack has
one (`shrinkPack`), saves included.

**The page** (`web/player.html`, `src/player/`) is the Game tab with
`player` set: no profiles, no studio buttons, no panel of the live link; a
first screen that asks for Dune (`PlayerStart`), a short help. The pack is a
built-in profile (`setBundledProfile` in `game/store.ts`), read from one file,
`pictures.bin` (a stored .zip), and never copied into the browser's storage.
Start waits until the pictures are read, so the first room is a new one too.

**The folder** (`game/folder.ts`, the studio's Game tab too): Edge and Chrome
ask whether the page may *view* it (`showDirectoryPicker`); the old folder box,
which asks to "upload" every file in it, is only for browsers without that.
`findGame` looks for `DNCDPRG.EXE` and `DUNE.DAT` in it, up to four folders
down (they may be in two different ones), and reads only the game's own files:
in the package the two and the saves, in the studio also loose game files and
voices. Choosing the folder again keeps the saves made since (`keepSaves`).

**The pictures** are WebP at quality 88 at their full size, see-through parts
exact: 414 MB become 68 MB. `packs/remaster` itself isn't changed.

**The launcher** listens on 127.0.0.1 only, at port 41992 (always the same
one: the browser keeps the saves by address), opens the page in a window of
its own with Edge or Chrome, else in the usual browser, and ends 20 seconds
after the page is closed (`/alive`). Besides the page it gives out one thing:
`DNCDPRG.EXE`, `DUNE.DAT` and the saves next to it or one folder down
(`/local/`). Other names, other hosts (DNS rebinding) and anything but GET are
refused. `ReDune.exe --no-window` doesn't open the page; a folder after it is
where to look for Dune.

Its icon: `launcher/icon.svg`; `launcher/rsrc_windows_amd64.syso` is that and
the version as a Windows resource, made with
[go-winres](https://github.com/tc-hib/go-winres):
`go-winres make --in winres/winres.json --arch amd64` in `web/launcher`.

"Nothing of the studio" means the tester doesn't see any: it isn't encrypted,
and somebody who takes the program apart can get at the pictures.

Tests: `web/test/playerPackage.test.ts`.
