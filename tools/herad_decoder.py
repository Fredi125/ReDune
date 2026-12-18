#!/usr/bin/env python
"""
Dune 1992 HERAD Music Format Decoder

Decodes HERAD (Hérault) music files used by Cryo Interactive in three variants:
  - HSQ (OPL2/AdLib): up to 9 tracks, one monophonic OPL channel per track
  - AGD (Tandy/PCjr): same container + 32 bytes of Tandy channel params
  - M32 (Roland MT-32): 1 track, MIDI channelized status bytes

Ground truth is the shipped driver: DNADL (AdLib) — whose logic Cryogenic ported
to C# as DNADP (Apache-2.0; tables byte-identical to DNADL) — and DNMID (MT-32).
This module is kept byte-identical with web/src/codecs/herad.ts (MIDI parity).

HERAD container (decompressed, all variants):
    @0x00  u16  instrument block offset — ABSOLUTE file offset
    @0x02  u16 x <=21  track offsets, 0-terminated — RELATIVE TO FILE+2 (the
           driver's song base is file+2, so track i's data starts at offset+2)
    @0x2C  u16  loopStart bar      @0x2E  u16  loopEnd bar
    @0x30  u16  loopCount          @0x32  u16  speed (tempo increment)
    AGD only: 32 bytes of Tandy params @0x34..0x53 (first track offset 0x52)

  Timing: DNCDPRG programs the PIT with 0x1745 -> 200.299 Hz. Each timer IRQ
  decrements the high byte of a 16-bit accumulator; when it goes negative the
  driver processes one song tick and adds `speed` -> ticks/s = 200.299*256/speed
  (ARRAKIS: speed 1067 -> 48.06 ticks/s). 24 ticks per beat, 96 per bar.

  Track = initial VLQ delay, then [event][VLQ delay] pairs. The driver reads a
  2-byte word (status, data1) and dispatches on (status >> 4) & 7:
    AdLib/Tandy: 0 note-off (note, vel)   1 note-on (note, vel)
                 2-3 ignored (1 data byte)   4 program   5 aftertouch
                 6 pitch bend (1 byte, 0x40 centre)   7 end of track
    MT-32:       note off/on 3 bytes, 0xA0 ignored (2), control 3, program 2,
                 channel pressure 2, pitch bend 3 (lsb, msb), 7 end of track

  Instrument block (OPL2): 40-byte records at the instrument offset; see
  web/src/codecs/herad.ts HeradInstrument for the field map (bytes 27, 30-39 are
  per-note HERAD macros: transpose, pitch slide, velocity/aftertouch scaling).

Game music files (10 tracks x 3 variants = 30 files):
  ARRAKIS   - Main Arrakis theme       MORNING  - Morning/dawn theme
  BAGDAD    - Smuggler theme            SEKENCE  - Cutscene music
  CRYOMUS   - Cryo logo jingle          SIETCHM  - Sietch interior
  WARSONG   - Battle music              WATER    - Ecology theme
  WORMINTR  - Worm encounter            WORMSUIT - Worm riding

Usage:
  python herad_decoder.py gamedata/ARRAKIS.HSQ           # Analyze single file
  python herad_decoder.py gamedata/ARRAKIS.AGD           # Analyze AGD variant
  python herad_decoder.py gamedata/ARRAKIS.M32           # Analyze M32 variant
  python herad_decoder.py gamedata/*.HSQ --stats          # Summary of all files
  python herad_decoder.py gamedata/ARRAKIS.HSQ --tracks   # Show track details
  python herad_decoder.py gamedata/ARRAKIS.HSQ --events 0 # Dump events for track 0
  python herad_decoder.py gamedata/ARRAKIS.HSQ --midi DIR # Export to MIDI
"""

import argparse
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from compression import hsq_decompress


# =============================================================================
# HERAD CONSTANTS
# =============================================================================

HEADER_MIN = 0x34               # header up to and including the speed word
MAX_TRACK_SLOTS = 21            # offset table @0x02..0x2B
INST_SIZE = 40

PIT_DIVISOR = 0x1745            # DNCDPRG set_pit_timer_frequency
TIMER_HZ = 1193182 / PIT_DIVISOR  # 200.299 Hz
TICKS_PER_BEAT = 24
TICKS_PER_BAR = 96

# Format types
FMT_OPL2 = 'OPL2'    # HSQ files (AdLib/Sound Blaster)
FMT_AGD = 'AGD'       # Tandy/PCjr
FMT_M32 = 'M32'       # Roland MT-32/LAPC-I

# Note names for display
NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']


def note_name(note_num: int) -> str:
    """Convert MIDI note number to name (e.g. 0x37=55 -> G3)."""
    octave = (note_num // 12) - 1
    name = NOTE_NAMES[note_num % 12]
    return f"{name}{octave}"


def ticks_per_second(speed: int) -> float:
    """Average driver ticks per second for a header speed word."""
    return TIMER_HZ * 256 / max(256, speed)


def midi_tempo(speed: int) -> int:
    """MIDI tempo (us per quarter at 24 ticks/quarter), integer-exact (matches TS)."""
    s = max(256, speed)
    num = 24_000_000 * s * PIT_DIVISOR
    den = 1193182 * 256
    return (num + den // 2) // den


# =============================================================================
# HERAD PARSER
# =============================================================================

def detect_format(data: bytes, filepath: str = '') -> str:
    """Detect HERAD variant from file extension, else the AGD track-0 offset."""
    ext = os.path.splitext(filepath)[1].upper() if filepath else ''
    if ext == '.M32':
        return FMT_M32
    if ext == '.AGD':
        return FMT_AGD
    if len(data) >= 4 and struct.unpack_from('<H', data, 2)[0] == 0x0052:
        return FMT_AGD
    return FMT_OPL2


def is_herad_file(data: bytes, filepath: str = '') -> bool:
    """Check if data looks like a HERAD file (first track offset 0x32 or 0x52)."""
    if len(data) < HEADER_MIN:
        return False
    sig = struct.unpack_from('<H', data, 2)[0]
    ext = os.path.splitext(filepath)[1].upper() if filepath else ''
    return sig in (0x0032, 0x0052) or ext in ('.AGD', '.M32')


def parse_herad(data: bytes, filepath: str = '') -> dict:
    """Parse HERAD container structure from decompressed data."""
    fmt = detect_format(data, filepath)
    if len(data) < HEADER_MIN:
        raise ValueError(f"File too small ({len(data)} bytes)")
    w = lambda o: struct.unpack_from('<H', data, o)[0]

    inst_offset = w(0)
    track_offsets = []
    for i in range(1, MAX_TRACK_SLOTS + 1):
        off = w(i * 2)
        if off == 0:
            break
        track_offsets.append(off)

    tracks = []
    for ti, raw in enumerate(track_offsets):
        start = raw + 2
        end = track_offsets[ti + 1] + 2 if ti + 1 < len(track_offsets) else inst_offset
        if start < len(data) and end <= len(data) and end > start:
            tracks.append({'index': ti, 'offset': start, 'size': end - start,
                           'data': data[start:end]})

    speed = w(0x32)
    agd_params = data[0x34:0x54] if fmt == FMT_AGD and track_offsets and track_offsets[0] == 0x52 else None
    inst_data = data[inst_offset:] if inst_offset < len(data) else b''
    return {
        'format': fmt,
        'file_size': len(data),
        'inst_offset': inst_offset,
        'track_offsets': track_offsets,
        'n_tracks': len(tracks),
        'tracks': tracks,
        'loop_start': w(0x2C),
        'loop_end': w(0x2E),
        'loop_count': w(0x30),
        'speed': speed,
        'ticks_per_second': ticks_per_second(speed),
        'inst_size': len(inst_data),
        'inst_data': inst_data,
        'agd_params': agd_params,
    }


def encode_herad(orig: bytes, info: dict, tracks=None, inst_block=None) -> bytes:
    """Reassemble a HERAD file from its parts (inverse of parse_herad).

    With no overrides the output is byte-identical to the decompressed original:
    the header up to track 0's data (incl. loop/speed words and AGD params) is
    kept verbatim; only inst_offset @0 (absolute) and the track table @2..
    (relative to file+2) are rewritten. Pass ``tracks`` (per-track event bytes)
    and/or ``inst_block`` to rebuild after edits.
    """
    if not info['tracks']:
        return bytes(orig)
    first_data = info['tracks'][0]['offset']
    if tracks is None:
        tracks = [t['data'] for t in info['tracks']]
    if inst_block is None:
        inst_block = orig[info['inst_offset']:]

    starts = []
    cur = first_data
    for t in tracks:
        starts.append(cur)
        cur += len(t)
    inst_offset = cur

    out = bytearray(orig[:first_data])
    struct.pack_into('<H', out, 0, inst_offset)
    for i, s in enumerate(starts):
        struct.pack_into('<H', out, (i + 1) * 2, s - 2)
    for t in tracks:
        out += t
    out += inst_block
    return bytes(out)


def read_delay(data: bytes, pos: int) -> tuple:
    """Driver VLQ delay (7 bits/byte, big-endian), saturating at 0xFFFF."""
    value = 0
    while pos < len(data):
        b = data[pos]
        pos += 1
        value = value * 128 + (b & 0x7F)
        if not (b & 0x80):
            break
    return min(value, 0xFFFF), pos


def parse_track_events(track_data: bytes, fmt: str = FMT_OPL2) -> list:
    """Parse one track exactly as the driver walks it.

    Returns a list of (delta, event_type, event_data) tuples, where delta is the
    driver-tick delay before the event. Types: NOTE_ON/NOTE_OFF [note, vel],
    PROG_CHG [prog], AFTERTOUCH [value], PITCH_BEND [value] (AdLib) or
    [lsb, msb] (MT-32), CONTROL [cc, value] (MT-32), IGNORED [status, data1],
    END []. For M32 the channel (status low nibble) is appended to event_data.
    """
    events = []
    m32 = fmt == FMT_M32
    t = track_data
    delta, pos = read_delay(t, 0)
    while pos < len(t):
        status = t[pos]
        kind = (status >> 4) & 7
        if kind == 7:
            events.append((delta, 'END', []))
            break
        if pos + 1 >= len(t):
            break
        d1 = t[pos + 1]
        pos += 2
        ch = status & 0x0F
        needs3 = kind in (0, 1, 3, 6) if m32 else kind in (0, 1)
        d2 = 0
        if needs3:
            if pos >= len(t):
                break
            d2 = t[pos]
            pos += 1
        if kind == 0:
            ev = (delta, 'NOTE_OFF', [d1, d2, ch] if m32 else [d1, d2])
        elif kind == 1:
            ev = (delta, 'NOTE_ON', [d1, d2, ch] if m32 else [d1, d2])
        elif kind == 4:
            ev = (delta, 'PROG_CHG', [d1, ch] if m32 else [d1])
        elif kind == 5:
            ev = (delta, 'AFTERTOUCH', [d1, ch] if m32 else [d1])
        elif kind == 6:
            ev = (delta, 'PITCH_BEND', [d1, d2, ch] if m32 else [d1])
        elif kind == 3 and m32:
            ev = (delta, 'CONTROL', [d1, d2, ch])
        else:
            ev = (delta, 'IGNORED', [status, d1])
        events.append(ev)
        if pos >= len(t):
            break
        delta, pos = read_delay(t, pos)
    return events


# =============================================================================
# DISPLAY MODES
# =============================================================================

FORMAT_LABELS = {
    FMT_OPL2: 'OPL2/AdLib',
    FMT_AGD: 'Tandy/PCjr',
    FMT_M32: 'Roland MT-32',
}


def _song_ticks(events: list) -> int:
    """Ticks until the track's last note event."""
    t = last = 0
    for delta, etype, _ in events:
        t += delta
        if etype in ('NOTE_ON', 'NOTE_OFF'):
            last = t
    return last


def show_file(filepath: str, data: bytes):
    """Analyze a HERAD music file."""
    fname = os.path.basename(filepath)
    info = parse_herad(data, filepath)
    fmt = info['format']
    tps = info['ticks_per_second']

    print(f"=== {fname} ({info['file_size']:,} bytes decompressed) ===")
    print(f"  Format:           {FORMAT_LABELS.get(fmt, fmt)}")
    print(f"  Tracks:           {info['n_tracks']}")
    print(f"  Tempo:            speed {info['speed']} -> {tps:.2f} ticks/s "
          f"({tps * 60 / TICKS_PER_BEAT:.1f} BPM at {TICKS_PER_BEAT} ticks/beat)")
    print(f"  Loop:             bars {info['loop_start']}..{info['loop_end']} "
          f"x{info['loop_count']}")
    if info['tracks']:
        first = info['tracks'][0]['offset']
        print(f"  Track data:       0x{first:04X}-0x{info['inst_offset']:04X} "
              f"({info['inst_offset'] - first:,} bytes)")
    print(f"  Instrument data:  0x{info['inst_offset']:04X}-0x{info['file_size']:04X} "
          f"({info['inst_size']:,} bytes)")
    if info['agd_params']:
        print(f"  AGD params:       0x0034-0x0053 (32 bytes Tandy channel config)")

    total_notes = 0
    print(f"\n  {'Track':>5}  {'Offset':>8}  {'Size':>6}  {'Notes':>5}  {'Events':>6}  {'Length':>8}")
    print(f"  {'-----':>5}  {'--------':>8}  {'------':>6}  {'-----':>5}  {'------':>6}  {'--------':>8}")
    for track in info['tracks']:
        events = parse_track_events(track['data'], fmt)
        note_ons = sum(1 for _, etype, _ in events if etype == 'NOTE_ON')
        total_notes += note_ons
        secs = _song_ticks(events) / tps
        print(f"  {track['index']:5d}  0x{track['offset']:04X}  {track['size']:6,}  "
              f"{note_ons:5d}  {len(events):6d}  {secs:7.1f}s")
    print(f"\n  Total notes: {total_notes}")


def show_tracks(filepath: str, data: bytes):
    """Show detailed track information."""
    fname = os.path.basename(filepath)
    info = parse_herad(data, filepath)
    fmt = info['format']

    print(f"=== {fname} Track Details ({FORMAT_LABELS.get(fmt, fmt)}) ===\n")

    for track in info['tracks']:
        events = parse_track_events(track['data'], fmt)
        note_ons = [e for _, etype, e in events if etype == 'NOTE_ON']
        prog_chgs = [e for _, etype, e in events if etype == 'PROG_CHG']
        bends = sum(1 for _, etype, _ in events if etype == 'PITCH_BEND')
        touches = sum(1 for _, etype, _ in events if etype == 'AFTERTOUCH')

        all_notes = [n[0] for n in note_ons]
        note_range = ""
        if all_notes:
            lo, hi = min(all_notes), max(all_notes)
            note_range = f"{note_name(lo)}-{note_name(hi)} ({lo}-{hi})"
        velocities = [n[1] for n in note_ons]
        vel_str = f"vel {min(velocities)}-{max(velocities)}" if velocities else ""

        print(f"Track {track['index']}:")
        print(f"  Offset: 0x{track['offset']:04X}, Size: {track['size']:,} bytes")
        print(f"  Events: {len(events)} ({len(note_ons)} notes, {bends} bends, {touches} aftertouch)")
        if note_range:
            print(f"  Notes:  {note_range} {vel_str}")
        if prog_chgs:
            print(f"  Instruments: {', '.join(str(p[0]) for p in prog_chgs)}")
        if fmt == FMT_M32:
            channels = sorted({e[-1] for _, etype, e in events if etype in ('NOTE_ON', 'NOTE_OFF')})
            if channels:
                print(f"  Channels: {', '.join(str(c) for c in channels)}")
        print()


def show_events(filepath: str, data: bytes, track_idx: int):
    """Dump all events for a specific track."""
    fname = os.path.basename(filepath)
    info = parse_herad(data, filepath)
    fmt = info['format']

    if track_idx >= len(info['tracks']):
        print(f"Track {track_idx} out of range (0-{len(info['tracks'])-1})",
              file=sys.stderr)
        return

    track = info['tracks'][track_idx]
    events = parse_track_events(track['data'], fmt)

    print(f"=== {fname} Track {track_idx} Events ({FORMAT_LABELS.get(fmt, fmt)}) ===")
    print(f"  Offset: 0x{track['offset']:04X}, Size: {track['size']:,} bytes")
    print(f"  Events: {len(events)}\n")
    print(f"  {'#':>4}  {'Delta':>7}  {'Abs':>9}  {'Type':>12}  Details")
    print(f"  {'----':>4}  {'-------':>7}  {'---------':>9}  {'------------':>12}  -------")

    abs_time = 0
    for i, (delta, etype, edata) in enumerate(events):
        abs_time += delta
        ch_str = f" ch={edata[-1]}" if fmt == FMT_M32 and etype not in ('IGNORED', 'END') and edata else ""
        detail = ""
        if etype in ('NOTE_ON', 'NOTE_OFF'):
            detail = f"note={note_name(edata[0])} ({edata[0]})  vel={edata[1]}{ch_str}"
        elif etype == 'PROG_CHG':
            detail = f"instrument={edata[0]}{ch_str}"
        elif etype == 'CONTROL':
            detail = f"cc=0x{edata[0]:02X}  value={edata[1]}{ch_str}"
        elif etype == 'PITCH_BEND':
            detail = (f"bend={edata[0] | (edata[1] << 7)}{ch_str}" if fmt == FMT_M32
                      else f"bend=0x{edata[0]:02X} ({edata[0] - 0x40:+d} from centre)")
        elif etype == 'AFTERTOUCH':
            detail = f"value={edata[0]}{ch_str}"
        elif etype == 'IGNORED':
            detail = f"status=0x{edata[0]:02X} data=0x{edata[1]:02X}"
        print(f"  {i:4d}  {delta:7d}  {abs_time:9d}  {etype:>12}  {detail}")
        if i >= 999:
            remaining = len(events) - i - 1
            if remaining > 0:
                print(f"  ... ({remaining} more events)")
            break


def show_stats(filepaths: list):
    """Show summary statistics for multiple HERAD files."""
    print(f"{'File':<18} {'Format':<6} {'Size':>7}  {'Tracks':>6}  {'Notes':>6}  "
          f"{'Speed':>5}  {'BPM':>6}  {'Loop':>11}")
    print('-' * 78)
    for filepath in filepaths:
        raw = open(filepath, 'rb').read()
        try:
            data = hsq_decompress(raw)
        except Exception:
            data = raw
        if not is_herad_file(data, filepath):
            continue
        fname = os.path.basename(filepath)
        info = parse_herad(data, filepath)
        fmt = info['format']
        total_notes = sum(sum(1 for _, etype, _ in parse_track_events(t['data'], fmt) if etype == 'NOTE_ON')
                          for t in info['tracks'])
        bpm = info['ticks_per_second'] * 60 / TICKS_PER_BEAT
        loop = f"{info['loop_start']}-{info['loop_end']}x{info['loop_count']}"
        print(f"{fname:<18} {fmt:<6} {info['file_size']:>7,}  {info['n_tracks']:>6}  {total_notes:>6}  "
              f"{info['speed']:>5}  {bpm:>6.1f}  {loop:>11}")


# =============================================================================
# MIDI EXPORT
# =============================================================================

def write_midi_vlq(value: int) -> bytes:
    """Encode a value as MIDI variable-length quantity."""
    if value < 0:
        value = 0
    buf = [value & 0x7F]
    value >>= 7
    while value > 0:
        buf.append(0x80 | (value & 0x7F))
        value >>= 7
    buf.reverse()
    return bytes(buf)


def _bend_to_midi(v: int, coarse: bool) -> int:
    """AdLib bend byte -> 14-bit MIDI bend for a +/-12 semitone range (integer-exact)."""
    if coarse:
        x = (v - 64) * 2048
        val = 8192 + (2 * x + 15) // 30
    else:
        x = ((v - 63) if v >= 64 else (v - 64)) * 64
        val = 8192 + (2 * x + 3) // 6
    return max(0, min(16383, val))


def midi_bytes(data: bytes, filepath: str = '') -> bytes:
    """Convert a decompressed HERAD buffer to a Standard MIDI File (format 1).

    24 ticks per quarter, real tempo from the header speed word. AdLib/Tandy
    tracks follow the driver's channel semantics (monophonic channel per track,
    note + instrument transpose for OPL2 patches, note-off releases only the
    sounding note, bends apply to the sounding note and reset at note-on,
    aftertouch -> channel pressure). MT-32 events pass through on their channels.
    Byte-identical with web/src/codecs/herad.ts exportMidi.
    """
    info = parse_herad(data, filepath)
    fmt = info['format']
    header = b'MThd' + struct.pack('>IHHH', 6, 1, len(info['tracks']), TICKS_PER_BEAT)
    tempo = midi_tempo(info['speed'])
    inst_off = info['inst_offset']

    def inst_at(prog: int, byte: int) -> int:
        o = inst_off + prog * INST_SIZE
        if fmt != FMT_OPL2 or o + INST_SIZE > len(data):
            return 0
        return data[o + byte]

    chunks = []
    for ti, track in enumerate(info['tracks']):
        events = parse_track_events(track['data'], fmt)
        ev = bytearray()
        pending = [0]

        def emit(*b):
            ev.extend(write_midi_vlq(pending[0]))
            ev.extend(bytes(b))
            pending[0] = 0

        if ti == 0:
            emit(0xFF, 0x51, 0x03, (tempo >> 16) & 0xFF, (tempo >> 8) & 0xFF, tempo & 0xFF)
        if fmt == FMT_M32:
            for delta, etype, ed in events:
                pending[0] += delta
                ch = ed[-1] & 0x0F if ed else 0
                if etype == 'NOTE_ON':
                    emit(0x90 | ch, ed[0] & 0x7F, ed[1] & 0x7F)
                elif etype == 'NOTE_OFF':
                    emit(0x80 | ch, ed[0] & 0x7F, ed[1] & 0x7F)
                elif etype == 'PROG_CHG':
                    emit(0xC0 | ch, ed[0] & 0x7F)
                elif etype == 'CONTROL':
                    emit(0xB0 | ch, ed[0] & 0x7F, ed[1] & 0x7F)
                elif etype == 'AFTERTOUCH':
                    emit(0xD0 | ch, ed[0] & 0x7F)
                elif etype == 'PITCH_BEND':
                    emit(0xE0 | ch, ed[0] & 0x7F, ed[1] & 0x7F)
                elif etype == 'END':
                    break
        else:
            ch = min(ti, 15)
            if any(etype == 'PITCH_BEND' for _, etype, _ in events):
                emit(0xB0 | ch, 0x65, 0x00)   # RPN 0 = pitch-bend sensitivity
                emit(0xB0 | ch, 0x64, 0x00)
                emit(0xB0 | ch, 0x06, 0x0C)   # 12 semitones
                emit(0xB0 | ch, 0x26, 0x00)
            transpose = 0
            coarse = False
            sounding = -1
            bent = False
            for delta, etype, ed in events:
                pending[0] += delta
                if etype == 'NOTE_ON':
                    n = (ed[0] + transpose) & 0xFF
                    if sounding >= 0:
                        emit(0x80 | ch, min(sounding, 127), 64)
                    if bent:
                        emit(0xE0 | ch, 0x00, 0x40)
                        bent = False
                    emit(0x90 | ch, min(n, 127), max(1, min(ed[1], 127)))
                    sounding = n
                elif etype == 'NOTE_OFF':
                    n = (ed[0] + transpose) & 0xFF
                    if sounding == n:
                        emit(0x80 | ch, min(n, 127), 64)
                        sounding = -1
                elif etype == 'PROG_CHG':
                    emit(0xC0 | ch, min(ed[0], 127))
                    transpose = inst_at(ed[0], 34)
                    coarse = inst_at(ed[0], 33) != 0
                elif etype == 'AFTERTOUCH':
                    emit(0xD0 | ch, ed[0] & 0x7F)
                elif etype == 'PITCH_BEND':
                    if sounding >= 0:
                        b = _bend_to_midi(ed[0], coarse)
                        emit(0xE0 | ch, b & 0x7F, b >> 7)
                        bent = b != 8192
                elif etype == 'END':
                    break
            if sounding >= 0:
                emit(0x80 | ch, min(sounding, 127), 64)
        emit(0xFF, 0x2F, 0x00)
        chunks.append(b'MTrk' + struct.pack('>I', len(ev)) + bytes(ev))
    return header + b''.join(chunks)


def export_midi(filepath: str, data: bytes, outpath: str):
    """Write the Standard MIDI File for a decompressed HERAD buffer."""
    midi = midi_bytes(data, filepath)
    with open(outpath, 'wb') as f:
        f.write(midi)
    info = parse_herad(data, filepath)
    fname = os.path.basename(filepath)
    print(f"Exported {fname} ({FORMAT_LABELS.get(info['format'], info['format'])}) -> {outpath} "
          f"({len(midi):,} bytes, {info['n_tracks']} tracks, "
          f"{info['ticks_per_second'] * 60 / TICKS_PER_BEAT:.1f} BPM)")


# =============================================================================
# MAIN
# =============================================================================

def main():
    p = argparse.ArgumentParser(
        description='Dune 1992 HERAD Music Format Decoder (HSQ/AGD/M32)',
        formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument('files', nargs='+', help='HERAD music file(s) (HSQ, AGD, or M32)')
    p.add_argument('--raw', action='store_true',
                   help='Input is already decompressed')
    p.add_argument('--tracks', action='store_true',
                   help='Show detailed track information')
    p.add_argument('--events', type=int, default=None, metavar='N',
                   help='Dump events for track N')
    p.add_argument('--stats', action='store_true',
                   help='Show summary statistics for all files')
    p.add_argument('--midi', type=str, default=None, metavar='DIR',
                   help='Export to MIDI files in DIR')
    args = p.parse_args()

    if args.stats:
        show_stats(args.files)
        return 0

    for filepath in args.files:
        if not os.path.exists(filepath):
            print(f"File not found: {filepath}", file=sys.stderr)
            continue

        raw = open(filepath, 'rb').read()
        if args.raw:
            data = raw
        else:
            try:
                data = hsq_decompress(raw)
            except Exception:
                print(f"HSQ decompression failed for {filepath}", file=sys.stderr)
                continue

        if not is_herad_file(data, filepath):
            sig = struct.unpack_from('<H', data, 2)[0] if len(data) >= 4 else 0
            print(f"Not a HERAD file: {filepath} (signature=0x{sig:04X})",
                  file=sys.stderr)
            continue

        data = bytes(data)

        if args.midi:
            os.makedirs(args.midi, exist_ok=True)
            base = os.path.splitext(os.path.basename(filepath))[0]
            ext = os.path.splitext(filepath)[1].lower().replace('.', '_')
            outpath = os.path.join(args.midi, f"{base}{ext}.mid")
            export_midi(filepath, data, outpath)
        elif args.events is not None:
            show_events(filepath, data, args.events)
        elif args.tracks:
            show_tracks(filepath, data)
        else:
            show_file(filepath, data)

        print()

    return 0


if __name__ == '__main__':
    sys.exit(main() or 0)
