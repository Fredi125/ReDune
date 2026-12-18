/**
 * ReDune — faithful port of Dune's AdLib music driver (DNADL) song engine.
 *
 * This drives an OPL2 *through register writes* exactly like the shipped driver:
 * the same timer, tick accumulator, per-track channels, event handlers, pitch
 * and bend tables, HERAD macros and loop structure. It produces no audio itself;
 * hand it any `OplSink` (the OPL2 core in opl2.ts) and step it per timer IRQ.
 *
 * Provenance: logic follows Cryogenic's C# port of the DNADP driver
 * (https://github.com/OpenRakis/Cryogenic, src/Cryogenic/Overrides/AdpDriverCode.cs,
 * Apache-2.0, © OpenRakis contributors), checked against our own DNADL disassembly
 * (docs/adlib_driver.md) — DNADL and DNADP have byte-identical F-number,
 * pitch-bend and operator-slot tables. Cryogenic addresses in brackets.
 *
 * Model (per DNADP):
 * - Timer: PIT 0x1745 → 200.299 Hz. Each IRQ decrements the high byte of a 16-bit
 *   accumulator; when it goes negative the driver runs one song tick and adds the
 *   header speed word [0473/04D3].
 * - Channel i plays track i (9 channels, monophonic). A wait counter is decremented
 *   each tick; at 0 events are processed until a non-zero delay is read [04D3].
 * - Note on: note += instrument transpose, retrigger if a note sounds, pitch from
 *   (note − 24) → octave/key → F-number table; velocity scales operator levels and
 *   feedback by the instrument's sensitivities [062C/0740/0A58].
 * - Note off releases only the sounding note [065B].
 * - Pitch bend re-pitches the sounding note: fine mode 32 units/semitone with the
 *   0x83 delta table, coarse mode (instrument byte 33) 5 units/semitone with the
 *   0x90/0x95 tables [07EF]. Per-note slides add `slideRange` to the bend each tick
 *   for `slideDur` ticks [04D3].
 * - Aftertouch lowers attenuation from the velocity-scaled levels and adds
 *   feedback [06A8].
 * - Bars are 96 ticks; at bar `loopStart` channel waits/pointers are snapshotted,
 *   at bar `loopEnd` they are restored `loopCount − 1` times [0553].
 * - When channel 0 reaches end-of-track the song ends (the game restarts it) [066F].
 */
import {
  HERAD_COARSE_BEND_HI, HERAD_COARSE_BEND_LO, HERAD_FINE_BEND, HERAD_FNUM, HERAD_TICKS_PER_BAR, HERAD_TIMER_HZ,
  type HeradInfo, type HeradInstrument,
} from "../codecs/herad";

export interface OplSink {
  write(reg: number, val: number): void;
}

/** Operator slot offsets per channel (DNADL @0x71 / @0x7A). */
export const SLOT_MOD = [0x00, 0x01, 0x02, 0x08, 0x09, 0x0a, 0x10, 0x11, 0x12];
export const SLOT_CAR = [0x03, 0x04, 0x05, 0x0b, 0x0c, 0x0d, 0x13, 0x14, 0x15];

/** Envelope-type override: keep each patch's bit, or force all voices one way. */
export type EgMode = "faithful" | "sustain" | "pluck";

/** OPL 0xC0 value the driver derives from a patch: feedback bits 1-3, bit 0 = additive. */
export function patchC0(inst: HeradInstrument): number {
  return (((inst.feedback & 7) << 1) | (~inst.con & 1)) & 0xff;
}

/**
 * Write a patch's operator registers — the driver's instrument loader (DNADL
 * @0x958): 0x20 AM/VIB/EG/KSR/MULT, 0x40 KSL/TL, 0x60 AR/DR, 0x80 SL/RR, 0xE0
 * waveform, 0xC0 feedback/connection. `masterAtten` is the driver's global
 * volume byte added to TL (0 = full volume).
 */
export function writeInstrumentRegs(opl: OplSink, ch: number, inst: HeradInstrument, egMode: EgMode = "faithful", masterAtten = 0): void {
  const m = SLOT_MOD[ch];
  const c = SLOT_CAR[ch];
  const eg = (v: boolean) => (egMode === "sustain" ? true : egMode === "pluck" ? false : v);
  const r20 = (am: boolean, vib: boolean, e: boolean, ksr: boolean, mul: number) =>
    (am ? 0x80 : 0) | (vib ? 0x40 : 0) | (eg(e) ? 0x20 : 0) | (ksr ? 0x10 : 0) | (mul & 0x0f);
  const tl = (t: number) => Math.min(0x3f, (t & 0x3f) + masterAtten);
  opl.write(0xc0 + ch, patchC0(inst) & 0x0f);
  opl.write(0xe0 + m, inst.modWave & 3);
  opl.write(0x40 + m, ((inst.modKsl & 3) << 6) | tl(inst.modOut));
  opl.write(0x60 + m, ((inst.modA & 15) << 4) | (inst.modD & 15));
  opl.write(0x80 + m, ((inst.modS & 15) << 4) | (inst.modR & 15));
  opl.write(0x20 + m, r20(inst.modAm, inst.modVib, inst.modEgType, inst.modKsr, inst.modMul));
  opl.write(0xe0 + c, inst.carWave & 3);
  opl.write(0x40 + c, ((inst.carKsl & 3) << 6) | tl(inst.carOut));
  opl.write(0x60 + c, ((inst.carA & 15) << 4) | (inst.carD & 15));
  opl.write(0x80 + c, ((inst.carS & 15) << 4) | (inst.carR & 15));
  opl.write(0x20 + c, r20(inst.carAm, inst.carVib, inst.carEgType, inst.carKsr, inst.carMul));
}

/** Driver note → (A0, B0-without-key-on) register pair [0A58]: (note − 24) → octave/key, clipped to 0 outside 0..95. */
export function notePitchRegs(note: number): number {
  let v = (note & 0xff) - 24;
  if (v < 0 || v >= 0x60) v = 0;
  const octave = Math.floor(v / 12);
  const fnum = HERAD_FNUM[v % 12];
  return (((fnum >> 8) | (octave << 2)) << 8) | (fnum & 0xff);
}

/** Re-pitch for a bend byte (0x40 = centre) [07EF]. Returns the A0/B0 pair (without key-on). */
export function bendPitchRegs(note: number, bend: number, coarse: boolean): number {
  const v8 = ((note & 0xff) - 24) & 0xff;
  let octave = Math.floor(v8 / 12);
  let key = v8 % 12;
  let fnum: number;
  if (!coarse) {
    if (bend < 0x40) {
      const d = 0x40 - bend;
      key -= d >> 5;
      if (key < 0) {
        key += 12;
        if (--octave < 0) { octave = 0; key = 0; }
      }
      const delta = (HERAD_FINE_BEND[key] * ((d & 0x1f) << 3)) >> 8;
      fnum = HERAD_FNUM[key] - delta;
    } else {
      const u = bend - 0x40 + 1;
      key += u >> 5;
      if (key >= 12) { key -= 12; octave++; }
      const delta = (HERAD_FINE_BEND[key + 1] * ((u & 0x1f) << 3)) >> 8;
      fnum = HERAD_FNUM[key] + delta;
    }
  } else if (bend < 0x40) {
    const d = 0x40 - bend;
    key -= Math.floor(d / 5);
    if (key < 0) {
      key += 12;
      if (--octave < 0) { octave = 0; key = 0; }
    }
    fnum = HERAD_FNUM[key] - (key >= 6 ? HERAD_COARSE_BEND_HI : HERAD_COARSE_BEND_LO)[d % 5];
  } else {
    const d = bend - 0x40;
    key += Math.floor(d / 5);
    while (key >= 12) { key -= 12; octave++; } // driver wraps once; extra wraps only for out-of-range bytes
    fnum = HERAD_FNUM[key] + (key >= 6 ? HERAD_COARSE_BEND_HI : HERAD_COARSE_BEND_LO)[d % 5];
  }
  return (((((fnum >> 8) & 0xff) | (octave << 2)) & 0xff) << 8) | (fnum & 0xff);
}

/** One sounding note, for engines that schedule notes rather than registers (WebAudio). */
export interface DriverNote {
  ch: number;
  prog: number;
  /** Driver note (after transpose); pitch = notePitchRegs(note). */
  note: number;
  vel: number;
  startTick: number;
  endTick: number;
}

export interface DriverOptions {
  /** Extra semitones added like the instrument transpose (user knob). */
  transpose?: number;
  egMode?: EgMode;
  /** Honour the header bar loop (faithful default: true). */
  loops?: boolean;
  /** Record a note timeline (DriverNote[]). */
  logNotes?: boolean;
}

interface Chan {
  track: Uint8Array | null;
  pos: number;
  wait: number; // 0xFFFF = stopped
  prog: number;
  note: number; // sounding note incl. transpose, 0 = none
  transpose: number;
  coarse: boolean;
  base: [number, number]; // patch 0x40 values (mod, car)
  cur: [number, number]; // after velocity scaling
  velSens: [number, number];
  atSens: [number, number];
  c0: number;
  fbVel: number;
  fbAt: number;
  slideCount: number;
  slideDur: number;
  slideRange: number;
  slidePhase: number;
  freq: number; // last A0/B0 pair without key-on
  noteRef: DriverNote | null;
}

const s8 = (v: number) => (v & 0x80 ? (v & 0xff) - 256 : v & 0xff);

/** Velocity / aftertouch sensitivity shift: (value >> (n − |s|)), choosing value or 0x80−value by sign [0740]. */
function scaled(sens: number, pos: number, neg: number, n: number): number {
  const s = s8(sens);
  const x = s < 0 ? neg : pos;
  const sh = (n - Math.abs(s)) & 0xff; // x86 `shr al, cl` masks the count to 5 bits
  return (x >> (sh & 31)) & 0xff;
}

export class HeradDriver {
  readonly speed: number;
  /** Song ticks processed so far (tick 0 runs at open). */
  tick = 0;
  /** Channel 0 reached end-of-track. */
  done = false;
  readonly notes: DriverNote[] = [];
  private readonly ch: Chan[];
  private acc = 0;
  private bar = 1;
  private sub = 0x60;
  private loopLeft = 0;
  private snapshot: { wait: number; pos: number }[] | null = null;

  constructor(
    private readonly info: HeradInfo,
    private readonly insts: HeradInstrument[],
    private readonly opl: OplSink,
    private readonly opts: DriverOptions = {},
  ) {
    this.speed = info.speed;
    this.ch = Array.from({ length: 9 }, (_, i) => {
      const t = info.tracks[i]?.data ?? null;
      return {
        track: t, pos: 0, wait: 0xffff, prog: 0xff, note: 0, transpose: 0, coarse: false,
        base: [0, 0], cur: [0, 0], velSens: [0, 0], atSens: [0, 0], c0: 0, fbVel: 0, fbAt: 0,
        slideCount: 0, slideDur: 0, slideRange: 0, slidePhase: 0x40, freq: 0, noteRef: null,
      } as Chan;
    });
  }

  /** Chip init + song open [01D6/03B2]; runs tick 0. */
  open(): void {
    this.opl.write(0x01, 0x20); // waveform select enable
    this.opl.write(0xbd, 0x00); // melodic mode, shallow AM/VIB depth
    this.opl.write(0x08, 0x40); // note-select (NTS)
    for (const c of this.ch) {
      if (!c.track) continue;
      const [d, p] = this.readDelay(c.track, 0);
      c.pos = p;
      c.wait = (d + 1) & 0xffff;
    }
    this.acc = 0;
    this.loopLeft = 0;
    this.processTick();
  }

  /** One timer IRQ (200.299 Hz). Returns true when a song tick was processed. */
  irq(): boolean {
    if (this.done) return false;
    const hi = (((this.acc >> 8) & 0xff) - 1) & 0xff;
    this.acc = (this.acc & 0xff) | (hi << 8);
    if (!(hi & 0x80)) return false;
    this.processTick();
    return true;
  }

  /** Release every channel (end of a one-shot render). */
  allNotesOff(): void {
    for (let i = 0; i < 9; i++) {
      const c = this.ch[i];
      if (c.note) this.noteOffRegs(i);
      c.note = 0;
      this.closeNote(c);
    }
  }

  private readDelay(t: Uint8Array, pos: number): [number, number] {
    let v = 0;
    while (pos < t.length) {
      const b = t[pos++];
      v = v * 128 + (b & 0x7f);
      if (!(b & 0x80)) break;
    }
    return [Math.min(v, 0xffff), pos];
  }

  private processTick(): void {
    this.acc = (this.acc + this.speed) & 0xffff;
    this.loopCheck();
    for (let i = 0; i < 9; i++) {
      const c = this.ch[i];
      if (!c.track) continue;
      c.wait = (c.wait - 1) & 0xffff;
      if (c.wait !== 0) {
        if (c.slideCount !== 0) { // driver also requires a stream pointer — c.track checked above
          c.slideCount--;
          c.slidePhase = (c.slidePhase + c.slideRange) & 0xff;
          this.bend(i, c.slidePhase);
        }
        continue;
      }
      while (c.wait === 0 && !this.done) this.event(i, c);
    }
    if (--this.sub === 0) {
      this.sub = 0x60;
      this.bar++;
    }
    this.tick++;
  }

  private loopCheck(): void {
    if (this.opts.loops === false) return;
    const { loopStart, loopEnd, loopCount } = this.info;
    if (this.loopLeft === 0) {
      if (loopCount > 0 && loopStart === this.bar && this.sub === 0x60) {
        this.snapshot = this.ch.map((c) => ({ wait: c.wait, pos: c.pos }));
        this.loopLeft = (loopCount - 1) & 0xffff;
      }
      return;
    }
    if (loopEnd === this.bar && this.snapshot) {
      this.loopLeft = (this.loopLeft - 1) & 0xffff;
      this.snapshot.forEach((s, i) => {
        this.ch[i].wait = s.wait;
        this.ch[i].pos = s.pos;
      });
      this.bar = loopStart;
    }
  }

  private event(i: number, c: Chan): void {
    const t = c.track!;
    if (c.pos + 1 >= t.length) {
      this.endOfTrack(i, c);
      return;
    }
    const status = t[c.pos];
    const d1 = t[c.pos + 1];
    c.pos += 2;
    const kind = (status >> 4) & 7;
    const readWait = () => {
      const [d, p] = this.readDelay(t, c.pos);
      c.wait = d;
      c.pos = p;
    };
    switch (kind) {
      case 0: { // note off [065B]
        c.pos++;
        readWait();
        const n = (d1 + c.transpose + (this.opts.transpose ?? 0)) & 0xff;
        if (c.note === n) {
          c.note = 0;
          this.noteOffRegs(i);
          this.closeNote(c);
        }
        break;
      }
      case 1: { // note on [062C]
        const vel = t[c.pos++] ?? 0;
        readWait();
        this.velocity(i, c, vel);
        if (c.note !== 0) {
          this.opl.write(0xa0 + i, 0);
          this.opl.write(0xb0 + i, 0);
          this.closeNote(c);
        }
        const n = (d1 + c.transpose + (this.opts.transpose ?? 0)) & 0xff;
        c.note = n;
        c.slideCount = c.slideDur;
        c.slidePhase = 0x40;
        c.freq = notePitchRegs(n);
        this.opl.write(0xa0 + i, c.freq & 0xff);
        this.opl.write(0xb0 + i, (c.freq >> 8) | 0x20);
        if (this.opts.logNotes) {
          c.noteRef = { ch: i, prog: c.prog, note: n, vel, startTick: this.tick, endTick: -1 };
          this.notes.push(c.noteRef);
        }
        break;
      }
      case 4: // program change [05AA]
        readWait();
        if (c.prog !== d1) {
          c.prog = d1;
          this.loadPatch(i, c, d1);
        }
        break;
      case 5: // aftertouch / volume modulation [06A8]
        readWait();
        this.aftertouch(i, c, d1);
        break;
      case 6: // pitch bend [07EA]
        readWait();
        this.bend(i, d1);
        break;
      case 7:
        c.pos -= 2;
        this.endOfTrack(i, c);
        break;
      default: // 2-3: ignored [08E1]
        readWait();
    }
  }

  private endOfTrack(i: number, c: Chan): void {
    c.wait = 0xffff;
    if (i === 0) this.done = true;
  }

  private closeNote(c: Chan): void {
    if (c.noteRef) {
      c.noteRef.endTick = this.tick;
      c.noteRef = null;
    }
  }

  private noteOffRegs(i: number): void {
    const f = this.ch[i].freq;
    this.opl.write(0xa0 + i, f & 0xff);
    this.opl.write(0xb0 + i, (f >> 8) & 0xdf);
  }

  private loadPatch(i: number, c: Chan, prog: number): void {
    const inst = this.insts[prog];
    if (!inst) return;
    c.coarse = inst.slideCoarse !== 0;
    c.transpose = inst.transpose & 0xff;
    c.base = [((inst.modKsl & 3) << 6) | (inst.modOut & 0x3f), ((inst.carKsl & 3) << 6) | (inst.carOut & 0x3f)];
    c.cur = [c.base[0], c.base[1]];
    c.velSens = [inst.modOutVel & 0xff, inst.carOutVel & 0xff];
    c.atSens = [inst.modLvlAT & 0xff, inst.carLvlAT & 0xff];
    c.c0 = patchC0(inst);
    c.fbVel = inst.fbVel & 0xff;
    c.fbAt = inst.fbAftertouch & 0xff;
    c.slideRange = inst.slideRange & 0xff;
    c.slideDur = inst.slideDur & 0xff;
    c.slideCount = 0;
    writeInstrumentRegs(this.opl, i, inst, this.opts.egMode ?? "faithful");
  }

  /** Velocity → operator levels + feedback [0740]. */
  private velocity(i: number, c: Chan, vel: number): void {
    const pos = (0x80 - vel) & 0xff;
    const neg = vel & 0xff;
    const lv = [c.base[0], c.base[1]];
    const slots = [SLOT_MOD[i], SLOT_CAR[i]];
    for (let k = 0; k < 2; k++) {
      if (!c.velSens[k]) continue;
      const add = scaled(c.velSens[k], pos, neg, 4);
      lv[k] = (lv[k] & 0xc0) | Math.min(0x3f, (lv[k] & 0x3f) + add);
      this.opl.write(0x40 + slots[k], lv[k]);
    }
    c.cur = [lv[0], lv[1]];
    if (!c.fbVel) return;
    let fb = ((scaled(c.fbVel, pos, neg, 6) & 0xfe) + c.c0) & 0xff;
    if (fb > 0x0f) fb = (fb & 0x0f) | 0x0e;
    this.opl.write(0xc0 + i, fb);
  }

  /** Aftertouch → lower attenuation from the velocity-scaled levels, + feedback [06A8]. */
  private aftertouch(i: number, c: Chan, value: number): void {
    const pos = value & 0xff;
    const neg = (0x80 - value) & 0xff;
    const slots = [SLOT_MOD[i], SLOT_CAR[i]];
    for (let k = 0; k < 2; k++) {
      if (!c.atSens[k]) continue;
      const sub = scaled(c.atSens[k], pos, neg, 4);
      const lvl = c.cur[k] & 0x3f;
      this.opl.write(0x40 + slots[k], (c.cur[k] & 0xc0) | (lvl >= sub ? lvl - sub : 0));
    }
    if (!c.fbAt) return;
    let fb = ((scaled(c.fbAt, pos, neg, 6) & 0xfe) + c.c0) & 0xff;
    if (fb > 0x0f) fb = (fb & 0x0f) | 0x0e;
    this.opl.write(0xc0 + i, fb);
  }

  private bend(i: number, value: number): void {
    const c = this.ch[i];
    if (c.note === 0) return;
    c.freq = bendPitchRegs(c.note, value, c.coarse);
    this.opl.write(0xa0 + i, c.freq & 0xff);
    this.opl.write(0xb0 + i, ((c.freq >> 8) | 0x20) & 0xff);
  }
}

/** Ticks per bar (exported for UIs that show bar positions). */
export const DRIVER_TICKS_PER_BAR = HERAD_TICKS_PER_BAR;

export interface TimedNote extends DriverNote {
  start: number; // seconds
  end: number;
}

/**
 * The driver's note timeline (no audio): run it over the IRQ grid and time-stamp
 * every note — for engines that schedule notes instead of chip registers.
 */
export function heradTimeline(
  info: HeradInfo,
  insts: HeradInstrument[],
  opts: DriverOptions & { tempoScale?: number; capSeconds?: number } = {},
): { notes: TimedNote[]; duration: number } {
  const drv = new HeradDriver(info, insts, { write: () => {} }, { ...opts, logNotes: true });
  drv.open();
  const irqHz = HERAD_TIMER_HZ * (opts.tempoScale ?? 1);
  const cap = Math.ceil((opts.capSeconds ?? 1800) * irqHz);
  const tickTime: number[] = [0];
  let k = 0;
  while (!drv.done && k < cap) {
    k++;
    if (drv.irq()) tickTime[drv.tick - 1] = k / irqHz;
  }
  const duration = k / irqHz;
  drv.allNotesOff();
  tickTime[drv.tick] = duration;
  const at = (t: number) => (t >= 0 && tickTime[t] !== undefined ? tickTime[t] : duration);
  return { notes: drv.notes.map((n) => ({ ...n, start: at(n.startTick), end: at(n.endTick) })), duration };
}
