/**
 * ReDune codecs — HERAD music decoder, re-encoder + Standard MIDI File exporter.
 * Port of tools/herad_decoder.py (parse_herad / parse_track_events / midi_bytes);
 * the two are kept byte-identical (MIDI parity test).
 *
 * Three variants share one container: OPL2/AdLib (.HSQ), AGD (Tandy/PCjr), M32
 * (Roland MT-32). Ground truth is the shipped driver — DNADL (AdLib), whose logic
 * Cryogenic ported to C# as DNADP (Apache-2.0; the F-number and pitch-bend tables
 * are byte-identical between DNADL and DNADP), plus DNMID for MT-32.
 *
 * Container (all variants):
 *   @0x00  u16  instrument block offset — ABSOLUTE file offset
 *   @0x02  u16 × ≤21  track offsets, 0-terminated — RELATIVE TO FILE+2 (the driver's
 *          song base is file+2, so track i's data starts at offset+2)
 *   @0x2C  u16  loopStart bar   @0x2E u16 loopEnd bar   @0x30 u16 loopCount
 *   @0x32  u16  speed — tempo accumulator increment (driver reads songBase+0x30)
 *   AGD only: 32 bytes of Tandy channel params @0x34..0x53 (first track at 0x52).
 * Each track = initial VLQ delay, then [event][VLQ delay] pairs. The driver reads a
 * 2-byte word (status, data1) per event and dispatches on (status >> 4) & 7.
 */
import { isHsq, hsqDecompress } from "./compression";

export const FMT_OPL2 = "OPL2";
export const FMT_AGD = "AGD";
export const FMT_M32 = "M32";
export type HeradFmt = typeof FMT_OPL2 | typeof FMT_AGD | typeof FMT_M32;

export const HERAD_INST_SIZE = 40;
const HEADER_MIN = 0x34;
const MAX_TRACK_SLOTS = 21;

/** DNCDPRG `set_pit_timer_frequency` programs the PIT with 0x1745 → 200.299 Hz. */
export const HERAD_PIT_DIVISOR = 0x1745;
export const HERAD_TIMER_HZ = 1193182 / HERAD_PIT_DIVISOR;
/** Musical grid: 24 driver ticks per beat, 96 per bar (driver bar counter reloads 0x60). */
export const HERAD_TICKS_PER_BEAT = 24;
export const HERAD_TICKS_PER_BAR = 96;

/** F-number per semitone C..B (DNADL @0x47). */
export const HERAD_FNUM = [343, 364, 385, 408, 433, 459, 486, 515, 546, 579, 614, 650];
/** Fine pitch-bend F-number deltas per semitone (DNADL @0x83; @0x84 = one key up). */
export const HERAD_FINE_BEND = [19, 21, 21, 23, 25, 26, 27, 29, 31, 33, 35, 36, 37];
/** Coarse pitch-bend deltas per remainder step, keys 0-5 / 6-11 (DNADL @0x90 / @0x95). */
export const HERAD_COARSE_BEND_LO = [0, 5, 10, 15, 20];
export const HERAD_COARSE_BEND_HI = [0, 6, 12, 18, 24];
/** OPL2 frequency-multiplier ratios indexed by the 4-bit MULT field. */
export const OPL_MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15];

function u16(d: Uint8Array, o: number): number {
  return d[o] | (d[o + 1] << 8);
}
const i8 = (b: number) => (b > 127 ? b - 256 : b);
function extOf(name: string): string {
  const m = /\.([^.]+)$/.exec(name);
  return m ? "." + m[1].toUpperCase() : "";
}

export function detectFormat(data: Uint8Array, name = ""): HeradFmt {
  const ext = extOf(name);
  if (ext === ".M32") return FMT_M32;
  if (ext === ".AGD") return FMT_AGD;
  if (data.length >= 4 && u16(data, 2) === 0x0052) return FMT_AGD; // Tandy params push track 0 to 0x52
  return FMT_OPL2;
}

/** Average driver ticks per second for a header speed word (one tick at most per timer IRQ). */
export function heradTicksPerSecond(speed: number): number {
  return (HERAD_TIMER_HZ * 256) / Math.max(256, speed);
}

/** MIDI tempo (µs per quarter at 24 ticks/quarter), integer-exact so Python and TS agree. */
export function heradMidiTempo(speed: number): number {
  const s = Math.max(256, speed);
  const num = 24_000_000 * s * HERAD_PIT_DIVISOR;
  const den = 1193182 * 256;
  return Math.floor((num + den / 2) / den);
}

export interface HeradTrack {
  index: number;
  /** Absolute file offset of the track's first byte (table value + 2). */
  offset: number;
  size: number;
  data: Uint8Array;
}
export interface HeradInfo {
  format: HeradFmt;
  fileSize: number;
  instOffset: number;
  /** Raw offset-table values (relative to file+2). */
  trackOffsets: number[];
  tracks: HeradTrack[];
  loopStart: number;
  loopEnd: number;
  loopCount: number;
  speed: number;
  ticksPerSecond: number;
}

export function parseHerad(data: Uint8Array, name = ""): HeradInfo {
  const format = detectFormat(data, name);
  if (data.length < HEADER_MIN) throw new Error(`HERAD file too small (${data.length} bytes)`);
  const instOffset = u16(data, 0);
  const trackOffsets: number[] = [];
  for (let i = 1; i <= MAX_TRACK_SLOTS; i++) {
    const off = u16(data, i * 2);
    if (off === 0) break;
    trackOffsets.push(off);
  }
  const tracks: HeradTrack[] = [];
  for (let ti = 0; ti < trackOffsets.length; ti++) {
    const start = trackOffsets[ti] + 2;
    const end = ti + 1 < trackOffsets.length ? trackOffsets[ti + 1] + 2 : instOffset;
    if (start < data.length && end <= data.length && end > start) {
      tracks.push({ index: ti, offset: start, size: end - start, data: data.subarray(start, end) });
    }
  }
  const speed = u16(data, 0x32);
  return {
    format, fileSize: data.length, instOffset, trackOffsets, tracks,
    loopStart: u16(data, 0x2c), loopEnd: u16(data, 0x2e), loopCount: u16(data, 0x30),
    speed, ticksPerSecond: heradTicksPerSecond(speed),
  };
}

/** Driver VLQ delay: 7 bits/byte big-endian, saturating at 0xFFFF (DNADP ReadWaitValue). */
function readDelay(t: Uint8Array, pos: number): [number, number] {
  let v = 0;
  while (pos < t.length) {
    const b = t[pos++];
    v = v * 128 + (b & 0x7f);
    if (!(b & 0x80)) break;
  }
  return [Math.min(v, 0xffff), pos];
}

export type HeradEventType = "NOTE_ON" | "NOTE_OFF" | "PROG_CHG" | "AFTERTOUCH" | "PITCH_BEND" | "CONTROL" | "IGNORED" | "END";
/** `delta` = driver ticks since the previous event (the first is the track's initial delay). */
export interface HeradEvent {
  delta: number;
  type: HeradEventType;
  data: number[];
}

/**
 * Parse one track exactly as the driver walks it. AdLib/Tandy handlers by
 * (status>>4)&7: 0 note-off (note, vel), 1 note-on (note, vel), 2-3 ignored
 * (1 data byte), 4 program, 5 aftertouch, 6 pitch bend (1 byte, 0x40 = centre),
 * 7 end of track. MT-32 (DNMID): note on/off 3 bytes, 0xA0 ignored (2 bytes),
 * control 3, program 2, pressure 2, pitch bend 3 (lsb, msb), 7 end; the channel
 * is the status low nibble and is appended to `data`.
 */
export function parseTrackEvents(track: Uint8Array, fmt: HeradFmt): HeradEvent[] {
  const events: HeradEvent[] = [];
  const m32 = fmt === FMT_M32;
  let [delta, pos] = readDelay(track, 0);
  while (pos < track.length) {
    const status = track[pos];
    const kind = (status >> 4) & 7;
    if (kind === 7) {
      events.push({ delta, type: "END", data: [] });
      break;
    }
    if (pos + 1 >= track.length) break;
    const d1 = track[pos + 1];
    pos += 2;
    const ch = status & 0x0f;
    const needs3 = m32 ? kind === 0 || kind === 1 || kind === 3 || kind === 6 : kind === 0 || kind === 1;
    let d2 = 0;
    if (needs3) {
      if (pos >= track.length) break;
      d2 = track[pos++];
    }
    let ev: HeradEvent;
    if (kind === 0) ev = { delta, type: "NOTE_OFF", data: m32 ? [d1, d2, ch] : [d1, d2] };
    else if (kind === 1) ev = { delta, type: "NOTE_ON", data: m32 ? [d1, d2, ch] : [d1, d2] };
    else if (kind === 4) ev = { delta, type: "PROG_CHG", data: m32 ? [d1, ch] : [d1] };
    else if (kind === 5) ev = { delta, type: "AFTERTOUCH", data: m32 ? [d1, ch] : [d1] };
    else if (kind === 6) ev = { delta, type: "PITCH_BEND", data: m32 ? [d1, d2, ch] : [d1] };
    else if (kind === 3 && m32) ev = { delta, type: "CONTROL", data: [d1, d2, ch] };
    else ev = { delta, type: "IGNORED", data: [status, d1] };
    events.push(ev);
    if (pos >= track.length) break;
    [delta, pos] = readDelay(track, pos);
  }
  return events;
}

function midiVlq(value: number): number[] {
  if (value < 0) value = 0;
  const buf = [value & 0x7f];
  value = Math.floor(value / 128);
  while (value > 0) {
    buf.push(0x80 | (value & 0x7f));
    value = Math.floor(value / 128);
  }
  return buf.reverse();
}

/** AdLib bend byte → 14-bit MIDI bend value for a ±12-semitone bend range (integer-exact). */
function bendToMidi(v: number, coarse: boolean): number {
  let val: number;
  if (coarse) {
    const x = (v - 64) * 2048; // (v-64)/5 semitones × 8192/12
    val = 8192 + Math.floor((2 * x + 15) / 30);
  } else {
    const x = (v >= 64 ? v - 63 : v - 64) * 64; // 32 units per semitone (driver's inc ax on the up side)
    val = 8192 + Math.floor((2 * x + 3) / 6);
  }
  return Math.max(0, Math.min(16383, val));
}

/**
 * Convert a (decompressed) HERAD buffer to a Standard MIDI File (format 1,
 * 24 ticks per quarter, real tempo from the header speed word). AdLib/Tandy
 * tracks are rendered with the driver's channel semantics: one monophonic
 * channel per track, note numbers include the instrument's transpose macro
 * (OPL2 patches only), a note-off only releases the sounding note, bends apply
 * to the sounding note and reset at each note-on, aftertouch → channel
 * pressure. MT-32 events pass through on their own channels.
 */
export function exportMidi(data: Uint8Array, name = ""): Uint8Array {
  const info = parseHerad(data, name);
  const fmt = info.format;
  const out: number[] = [];
  const pushStr = (s: string) => {
    for (let i = 0; i < s.length; i++) out.push(s.charCodeAt(i));
  };
  const pushBE32 = (v: number) => out.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
  const pushBE16 = (v: number) => out.push((v >> 8) & 0xff, v & 0xff);

  pushStr("MThd");
  pushBE32(6);
  pushBE16(1);
  pushBE16(info.tracks.length);
  pushBE16(HERAD_TICKS_PER_BEAT);

  const tempo = heradMidiTempo(info.speed);
  const instAt = (p: number, b: number): number => {
    const o = info.instOffset + p * HERAD_INST_SIZE + b;
    return fmt === FMT_OPL2 && o < data.length && info.instOffset + (p + 1) * HERAD_INST_SIZE <= data.length ? data[o] : 0;
  };

  for (let ti = 0; ti < info.tracks.length; ti++) {
    const events = parseTrackEvents(info.tracks[ti].data, fmt);
    const ev: number[] = [];
    let pending = 0;
    const emit = (...bytes: number[]) => {
      ev.push(...midiVlq(pending), ...bytes);
      pending = 0;
    };
    if (ti === 0) emit(0xff, 0x51, 0x03, (tempo >> 16) & 0xff, (tempo >> 8) & 0xff, tempo & 0xff);
    if (fmt === FMT_M32) {
      for (const e of events) {
        pending += e.delta;
        const ch = e.data.length ? e.data[e.data.length - 1] & 0x0f : 0;
        if (e.type === "NOTE_ON") emit(0x90 | ch, e.data[0] & 0x7f, e.data[1] & 0x7f);
        else if (e.type === "NOTE_OFF") emit(0x80 | ch, e.data[0] & 0x7f, e.data[1] & 0x7f);
        else if (e.type === "PROG_CHG") emit(0xc0 | ch, e.data[0] & 0x7f);
        else if (e.type === "CONTROL") emit(0xb0 | ch, e.data[0] & 0x7f, e.data[1] & 0x7f);
        else if (e.type === "AFTERTOUCH") emit(0xd0 | ch, e.data[0] & 0x7f);
        else if (e.type === "PITCH_BEND") emit(0xe0 | ch, e.data[0] & 0x7f, e.data[1] & 0x7f);
        else if (e.type === "END") break;
      }
    } else {
      const ch = Math.min(ti, 15);
      if (events.some((e) => e.type === "PITCH_BEND")) {
        // RPN 0 (pitch-bend sensitivity) = ±12 semitones
        emit(0xb0 | ch, 0x65, 0x00);
        emit(0xb0 | ch, 0x64, 0x00);
        emit(0xb0 | ch, 0x06, 0x0c);
        emit(0xb0 | ch, 0x26, 0x00);
      }
      let transpose = 0;
      let coarse = false;
      let sounding = -1;
      let bent = false;
      for (const e of events) {
        pending += e.delta;
        if (e.type === "NOTE_ON") {
          const n = (e.data[0] + transpose) & 0xff;
          if (sounding >= 0) emit(0x80 | ch, Math.min(sounding, 127), 64);
          if (bent) {
            emit(0xe0 | ch, 0x00, 0x40);
            bent = false;
          }
          emit(0x90 | ch, Math.min(n, 127), Math.max(1, Math.min(e.data[1], 127)));
          sounding = n;
        } else if (e.type === "NOTE_OFF") {
          const n = (e.data[0] + transpose) & 0xff;
          if (sounding === n) {
            emit(0x80 | ch, Math.min(n, 127), 64);
            sounding = -1;
          }
        } else if (e.type === "PROG_CHG") {
          emit(0xc0 | ch, Math.min(e.data[0], 127));
          transpose = instAt(e.data[0], 34);
          coarse = instAt(e.data[0], 33) !== 0;
        } else if (e.type === "AFTERTOUCH") {
          emit(0xd0 | ch, e.data[0] & 0x7f);
        } else if (e.type === "PITCH_BEND") {
          if (sounding >= 0) {
            const b = bendToMidi(e.data[0], coarse);
            emit(0xe0 | ch, b & 0x7f, b >> 7);
            bent = b !== 8192;
          }
        } else if (e.type === "END") break;
      }
      if (sounding >= 0) emit(0x80 | ch, Math.min(sounding, 127), 64);
    }
    emit(0xff, 0x2f, 0x00);
    pushStr("MTrk");
    pushBE32(ev.length);
    for (const x of ev) out.push(x);
  }
  return Uint8Array.from(out);
}

export interface HeradLoad {
  info: HeradInfo;
  midi: Uint8Array;
  instruments: HeradInstrument[];
  /** Decompressed HERAD bytes (the encoder's input for re-export). */
  data: Uint8Array;
  /** True if the source was HSQ-compressed (re-compress on export). */
  wasHsq: boolean;
}

/**
 * A HERAD OPL2 instrument (40-byte record at instOffset + 40·n). The driver's
 * instrument loader reads the OPL fields from record+2 onward; bytes 27 and
 * 30-39 are HERAD *macros* applied per note by the driver (field order also
 * matches swift-dune's reverse engineering).
 */
export interface HeradInstrument {
  index: number;
  mode: number; // +0
  voice: number; // +1
  modKsl: number; // +2 (low 2 bits)
  modMul: number; // +3
  feedback: number; // +4
  modA: number; // +5
  modS: number; // +6
  /** +7 bit0 — envelope type: true = sustaining (hold at SL), false = percussive. */
  modEgType: boolean;
  modD: number; // +8
  modR: number; // +9
  modOut: number; // +10 total level (attenuation 0..63, 0 = loudest)
  modAm: boolean; // +11 tremolo
  modVib: boolean; // +12 vibrato
  /** +13 key-scale rate. */
  modKsr: boolean;
  con: number; // +14 (>0 = FM, 0 = additive)
  carKsl: number; // +15
  carMul: number; // +16
  panning: number; // +17
  carA: number; // +18
  carS: number; // +19
  carEgType: boolean; // +20
  carD: number; // +21
  carR: number; // +22
  carOut: number; // +23
  carAm: boolean; // +24
  carVib: boolean; // +25
  carKsr: boolean; // +26
  fbAftertouch: number; // +27 macro: aftertouch → feedback sensitivity
  modWave: number; // +28
  carWave: number; // +29
  modOutVel: number; // +30 macro: velocity → modulator level sensitivity (−4..4)
  carOutVel: number; // +31 macro: velocity → carrier level sensitivity
  fbVel: number; // +32 macro: velocity → feedback sensitivity
  slideCoarse: number; // +33 macro: nonzero = coarse pitch bend (5 units/semitone)
  transpose: number; // +34 macro: semitones added to every note (wrapping byte add)
  slideDur: number; // +35 macro: per-note pitch slide length (ticks)
  slideRange: number; // +36 macro: bend added per slide tick (signed)
  modLvlAT: number; // +38 macro: aftertouch → modulator level sensitivity
  carLvlAT: number; // +39 macro: aftertouch → carrier level sensitivity
}

/** Parse the OPL2 instrument block (40-byte records starting at instOffset). */
export function parseInstruments(data: Uint8Array, instOffset: number): HeradInstrument[] {
  const out: HeradInstrument[] = [];
  if (instOffset <= 0 || instOffset >= data.length) return out;
  const n = Math.floor((data.length - instOffset) / HERAD_INST_SIZE);
  for (let i = 0; i < n; i++) {
    const o = instOffset + i * HERAD_INST_SIZE;
    const b = (k: number) => data[o + k];
    out.push({
      index: i,
      mode: i8(b(0)), voice: b(1),
      modKsl: b(2) & 3, modMul: b(3) & 15, feedback: b(4) & 7, modA: b(5) & 15, modS: b(6) & 15,
      modEgType: (b(7) & 1) !== 0, modD: b(8) & 15, modR: b(9) & 15, modOut: b(10) & 63,
      modAm: (b(11) & 1) !== 0, modVib: (b(12) & 1) !== 0, modKsr: (b(13) & 1) !== 0,
      con: i8(b(14)),
      carKsl: b(15) & 3, carMul: b(16) & 15, panning: b(17), carA: b(18) & 15, carS: b(19) & 15,
      carEgType: (b(20) & 1) !== 0, carD: b(21) & 15, carR: b(22) & 15, carOut: b(23) & 63,
      carAm: (b(24) & 1) !== 0, carVib: (b(25) & 1) !== 0, carKsr: (b(26) & 1) !== 0,
      fbAftertouch: i8(b(27)), modWave: b(28) & 3, carWave: b(29) & 3,
      modOutVel: i8(b(30)), carOutVel: i8(b(31)), fbVel: i8(b(32)),
      slideCoarse: b(33), transpose: i8(b(34)), slideDur: b(35), slideRange: i8(b(36)),
      modLvlAT: i8(b(38)), carLvlAT: i8(b(39)),
    });
  }
  return out;
}

/** Load a HERAD file (decompressing HSQ if needed) and produce its MIDI + instruments. */
export function loadHerad(raw: Uint8Array, name = ""): HeradLoad {
  const wasHsq = isHsq(raw);
  const data = wasHsq ? hsqDecompress(raw) : raw;
  const info = parseHerad(data, name);
  return { info, midi: exportMidi(data, name), instruments: parseInstruments(data, info.instOffset), data, wasHsq };
}

// ---------------------------------------------------------------------------
// Re-encoder (recompiler): rebuild a HERAD file from its parts. Byte-identical
// for an unedited file (verbatim header up to track 0's data, verbatim track
// slices, verbatim instrument block); supports replacing track bytes and/or the
// instrument block. Offsets are written in the container's own conventions.
// ---------------------------------------------------------------------------

export function encodeHerad(orig: Uint8Array, info: HeradInfo, opts?: { tracks?: Uint8Array[]; instrumentBlock?: Uint8Array }): Uint8Array {
  if (info.tracks.length === 0) return orig.slice();
  const firstData = info.tracks[0].offset; // header (incl. loop/speed + AGD params) ends here
  const tracks = opts?.tracks ?? info.tracks.map((t) => t.data);
  const instBlock = opts?.instrumentBlock ?? orig.slice(info.instOffset);

  const starts: number[] = [];
  let cur = firstData;
  for (const t of tracks) {
    starts.push(cur);
    cur += t.length;
  }
  const instOffset = cur;

  const out = new Uint8Array(instOffset + instBlock.length);
  out.set(orig.subarray(0, firstData), 0);
  out[0] = instOffset & 0xff; // absolute
  out[1] = (instOffset >> 8) & 0xff;
  for (let i = 0; i < starts.length; i++) {
    const rel = starts[i] - 2; // relative to file+2
    out[(i + 1) * 2] = rel & 0xff;
    out[(i + 1) * 2 + 1] = (rel >> 8) & 0xff;
  }
  let p = firstData;
  for (const t of tracks) {
    out.set(t, p);
    p += t.length;
  }
  out.set(instBlock, instOffset);
  return out;
}

/**
 * Patch one 40-byte instrument record (in a copy of the block) from an edited
 * HeradInstrument, writing only the bits parseInstruments reads and leaving every
 * other bit untouched — so an unedited write is exact.
 */
export function writeInstrument(block: Uint8Array, index: number, inst: HeradInstrument): Uint8Array {
  const out = block.slice();
  const o = index * HERAD_INST_SIZE;
  if (o + HERAD_INST_SIZE > out.length) return out;
  const lo = (k: number, mask: number, v: number) => (out[o + k] = (out[o + k] & ~mask & 0xff) | (v & mask));
  const full = (k: number, v: number) => (out[o + k] = v & 0xff);
  const bit = (k: number, v: boolean) => lo(k, 1, v ? 1 : 0);
  full(0, inst.mode);
  full(1, inst.voice);
  lo(2, 3, inst.modKsl);
  lo(3, 15, inst.modMul);
  lo(4, 7, inst.feedback);
  lo(5, 15, inst.modA);
  lo(6, 15, inst.modS);
  bit(7, inst.modEgType);
  lo(8, 15, inst.modD);
  lo(9, 15, inst.modR);
  lo(10, 63, inst.modOut);
  bit(11, inst.modAm);
  bit(12, inst.modVib);
  bit(13, inst.modKsr);
  full(14, inst.con);
  lo(15, 3, inst.carKsl);
  lo(16, 15, inst.carMul);
  full(17, inst.panning);
  lo(18, 15, inst.carA);
  lo(19, 15, inst.carS);
  bit(20, inst.carEgType);
  lo(21, 15, inst.carD);
  lo(22, 15, inst.carR);
  lo(23, 63, inst.carOut);
  bit(24, inst.carAm);
  bit(25, inst.carVib);
  bit(26, inst.carKsr);
  full(27, inst.fbAftertouch);
  lo(28, 3, inst.modWave);
  lo(29, 3, inst.carWave);
  full(30, inst.modOutVel);
  full(31, inst.carOutVel);
  full(32, inst.fbVel);
  full(33, inst.slideCoarse);
  full(34, inst.transpose);
  full(35, inst.slideDur);
  full(36, inst.slideRange);
  full(38, inst.modLvlAT);
  full(39, inst.carLvlAT);
  return out;
}
