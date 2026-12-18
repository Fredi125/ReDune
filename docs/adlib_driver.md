# Dune 1992 — Sound Drivers (`DN*.HSQ`) and the OPL2 Register Map

The `DN*.HSQ` files are HSQ-compressed real-mode (8086) **sound drivers**, one
per output device. They are the *authoritative* description of how Dune programs
each chip — this is the code that actually shipped, so it beats any third-party
player as a reference. (An earlier version of this page said adplug's HERAD event
model does not fit Dune's files. That came from our own track mis-slicing, not
from adplug; the driver remains the reference.) Decode/annotate any of them with:

```bash
python tools/driver_decoder.py gamedata/DNADL.HSQ        # annotated landmarks
python tools/driver_decoder.py gamedata/DNADL.HSQ --asm  # + full disassembly
```

| Driver | Device | Audio ports |
|--------|--------|-------------|
| `DNADL` | AdLib / OPL2 (YM3812) | 0x388/0x389 |
| `DNADG` / `DNADP` | AdLib Gold / variants | 0x388/0x389 |
| `DNSDB` / `DNSBP` | Sound Blaster (+ OPL) | base detected at runtime; programs the PIC (0x20/0x21, 0xA0/0xA1) for its IRQ |
| `DNMID` | Roland MT-32 / MPU-401 | MPU-401 base configured at runtime |
| `DNPCS` / `DNPCS2` | PC speaker | 0x61 (speaker gate) + PIT |
| `DN386` | 386 main / dispatcher | — |
| `DNVGA` | VGA setup | — |

All drivers share a common ABI: the file begins with a **7-entry jump table**
(`E9 rel16` ×7 = init / play / stop / … ), so the engine calls a driver the same
way regardless of device.

## OPL2 register-write protocol (`DNADL`, ground truth)

The register writer lives at **0x0A35**. Convention: **AL = register**, **AH =
value** (callers load `AX = (value<<8)|reg`).

```
0A35  mov dx,0x388     ; OPL address port
0A38  out dx,al        ; select register (AL)
0A39  in al,dx  ×7     ; ~3.3 µs post-select delay (read status port)
0A40  inc dx           ; -> 0x389 data port
0A41  mov al,ah
0A43  out dx,al        ; write value (AH)
0A44  in al,dx  ×~35   ; ~23 µs post-write delay
```

**Init** (entry 0, @0x01D6) is textbook OPL2 bring-up:

| reg | value | meaning |
|-----|-------|---------|
| 0x01 | 0x20 | enable **waveform-select** (WSE) |
| 0xBD | 0x00 | rhythm mode off, shallow AM (1 dB) / VIB (7 cents) |
| 0x08 | 0x40 | NTS (note-select) |

## Channel → operator slot offsets (@0x0071 / @0x007A)

The two operators of channel *c* live at `base + slot[c]`:

```
modulator slots @0x71:  00 01 02 08 09 0A 10 11 12
carrier   slots @0x7A:  03 04 05 0B 0C 0D 13 14 15
```

## Instrument load (@0x0958, ground truth)

Loading a 2-op patch writes exactly the six standard OPL2 register groups
(operator regs use `base + slot`, channel reg uses `base + channel`):

| reg base | per | OPL2 meaning |
|----------|-----|--------------|
| 0x20 | operator | AM / VIB / EG-type / KSR / **multiplier** |
| 0x40 | operator | KSL / **total level** (attenuation) |
| 0x60 | operator | **attack** / **decay** rate |
| 0x80 | operator | **sustain** level / **release** rate |
| 0xE0 | operator | **waveform** select (0–3 on OPL2) |
| 0xC0 | channel  | **feedback** / connection (FM vs AM) |

This is the target layout for the HERAD 40-byte instrument patch decoded by
`parseInstruments` (`herad_decoder.py` / `web/src/codecs/herad.ts`): its
`mod*/car*` fields are the per-operator 0x20/0x40/0x60/0x80/0xE0 bytes, and
`feedback`/`connection` are the 0xC0 byte.

## Note → frequency (@0x0047)

Note-on uses one octave of **F-numbers** plus a block (octave), written by the
frequency routine at **0x0A27** to `0xA0+ch` (F-number low) and `0xB0+ch`
(F-number high | block<<2 | key-on 0x20):

```
fnum[key] @0x47:
  0x157 0x16C 0x181 0x198 0x1B1 0x1CB 0x1E6 0x203 0x222 0x243 0x266 0x28A
p     = note − 24          (after adding the patch's transpose byte)
block = p // 12,  key = p % 12      (p outside 0..95 → F-number 0)
```

So HERAD note 69 (A4) is block 3, F-number 0x243 = 220 Hz at MULT 1. A carrier
MULT of 2 (OPL `MULT` code 2) makes it 440 Hz. (We used `block = note // 12`
before, which played everything an octave high.) The table is **equal
temperament** within F-number quantization (≤ ~8 cents).

## Driver semantics (`DNADL`/`DNADP`, via Cryogenic's port)

Ground-truthed from the driver code. Ported in `web/src/audio/heradDriver.ts`,
which credits Cryogenic (Apache-2.0):

- **Timer.** The game programs the PIT at divisor `0x1745` → 200.299 Hz. The
  driver runs one song tick each time a 16-bit accumulator's high byte
  underflows, then adds the header `speed`: `ticks/s = 200.299·256/speed`
  (ARRAKIS: 48.06 ticks/s = 120.1 BPM at 24 ticks/beat).
- **Channels.** Track *i* owns OPL channel *i*, monophonic: a note-on while a
  note sounds retriggers it, and a note-off only releases the sounding note.
- **Transpose.** `note += patch[+34]` (byte wrap) before the pitch mapping above.
- **MULT is literal.** The chip multiplies both operators by their `MULT`, and
  the driver does nothing to undo it. A carrier MULT of 4 really does sound two
  octaves above the F-number base: that is the patch designer's intent, paired
  with the `note − 24` offset. (We once "corrected" this by dividing the pitch
  by carMul. That was wrong and has been removed.)
- **Velocity.** Each level gets `(0x80 − vel) >> (4 − s)`, where `s` is the
  patch's sensitivity (a negative `s` uses `vel` instead of `0x80 − vel`).
  Feedback uses `>> (6 − s)`, is masked `& 0xFE` and added to the C0 base; a
  result above 0x0F becomes `(x & 0x0F) | 0x0E`.
- **Aftertouch** (event kind 5, ~9 000 uses) re-scales the velocity-scaled
  levels the same way, with value / `0x80 − value` swapped.
- **Pitch bend** (kind 6, 0x40 = centre). Fine patches: 32 units per
  semitone, interpolated with the FINE table @0x83 (@0x84 bending up). Coarse
  patches (`patch[+33] ≠ 0`): 5 units per semitone via tables @0x90/@0x95,
  chosen by key ≥ 6. A bend only changes the sounding note and is not stored.
- **Slides.** A note-on loads `counter = patch[+35]` and `phase = 0x40`. Each
  tick without an event adds `patch[+36]` to the phase and re-bends.
- **Loops.** At bar `loopStart` the driver snapshots every track's wait and
  pointer; at `loopEnd` it restores them, `loopCount − 1` times.
- **End.** When track 0 reaches end-of-track, the song stops.

## The OPL2 software synth (`web/src/audio/opl2.ts`)

`class OPL2` is a sample-accurate YM3812 model driven only by register writes.
`HeradDriver` makes the writes, exactly as `DNADL` would, on its own 200 Hz
timer. What the model reproduces:

- FM depth: a full-scale modulator moves the carrier phase ±4 cycles.
  Feedback is `(out + prev)·2^(fb − 7)`. Additive voices sum both operators.
- The 4 waveforms via the log-sin/exp attenuation pipeline.
- Yamaha envelope timing: attack 2826 ms and decay 39 281 ms (0→96 dB) at rate
  1, halving per step; KSR via NTS; sustaining vs percussive EG type.
- KSL (the ROM table + the 0/3/1.5/6 dB-per-octave shifts).
- Tremolo and vibrato at the shallow depths the driver sets.

It is not register-cycle-exact, so tiny timing and rounding differences from a
real chip remain. `HeradStream` renders it in 1 s chunks for playback, and
`renderHeradOpl2` renders a whole song offline.

> **Companion finding (graphics):** the *palette* hardware code is **not** in
> `DNCDPRG.EXE` (it has no `3C8h`/`3C9h` I/O) — it lives in the `DNVGA`/`DN386`
> overlays, where the one hardcoded colour-cycle band is **DAC 0x80–0xBF** (64
> entries, one slot/frame; rotate routine @DNVGA 0x0ADC / DN386 0x0AC4). See
> `web/src/codecs/palette.ts` (`ENGINE_CYCLE_RANGE`).

## What the static analysis cannot resolve

Sound Blaster / MT-32 *audio* base ports are configured at runtime (from
autodetect or the install config), so they don't appear as immediates in the
disassembly. `DNSDB`'s visible ports are the **PIC** writes (0x20/0x21, 0xA0/0xA1)
where it installs/acknowledges its DMA IRQ. The exact SB/MT-32 byte streams would
need dynamic tracing; the OPL2 map above, by contrast, is fully static and
complete.
