/**
 * ReDune — YM3812 (OPL2) software synthesiser + HERAD song renderer.
 *
 * A sample-accurate OPL2 model programmed purely through register writes, driven
 * by the faithful DNADL driver port in `heradDriver.ts` (so every note, bend,
 * velocity/aftertouch level and loop comes from the shipped driver's logic).
 * Chip behaviour modelled from the YM3812 documentation and the well-studied
 * die-level behaviour reproduced by modern cores (Nuked-OPL3, ymfm):
 *   - 9 channels × 2 operators; phase-domain FM where a full-scale modulator
 *     deviates the carrier phase by ±4 cycles; modulator self-feedback of
 *     (out+prev)·2^(fb−7) cycles; additive channels sum both operators
 *   - the real log-sin + exp attenuation pipeline and the 4 OPL2 waveforms
 *   - envelope generator with the Yamaha rate table (decay 0→96 dB = 39 280.64 ms
 *     at rate 1, attack 0→100 % = 2 826.24 ms at rate 1, halving per step; rate 15
 *     attack is instant), KSR, NTS, EG type (sustain vs percussive)
 *   - key-scale level (KSL ROM, 0/1.5/3/6 dB per octave)
 *   - LFOs: vibrato (≈6.1 Hz, 8-step, F-number offset) and tremolo (≈3.7 Hz
 *     triangle), with the shallow depths DNADL selects (reg 0xBD = 0x00)
 * It runs at the output sample rate rather than the chip's 49 716 Hz clock, so it
 * is not cycle-exact (no bit-exact EG step patterns), but it is no longer missing
 * any feature Dune's patches use.
 */
import { HERAD_TIMER_HZ, type HeradInfo, type HeradInstrument } from "../codecs/herad";
import {
  HeradDriver, SLOT_CAR, SLOT_MOD, notePitchRegs, writeInstrumentRegs,
  type EgMode, type OplSink,
} from "./heradDriver";

export type { EgMode } from "./heradDriver";

export const OPL_RATE = 3579545 / 72; // 49715.9 Hz — the chip's native sample rate

// OPL frequency-multiplier table (reg 0x20 low nibble).
const MULT = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 12, 12, 15, 15];
// Key-scale level ROM (attenuation by F-number high bits) and per-setting shift (0, 3, 1.5, 6 dB/oct).
const KSL_ROM = [0, 32, 40, 45, 48, 51, 53, 55, 56, 58, 59, 60, 61, 62, 63, 64];
const KSL_SHIFT = [8, 1, 2, 0];
// Yamaha EG timing at rate parameter 1 (effective rate 4); each +1 parameter halves the time.
const ATTACK_S_R1 = 2.82624;
const DECAY_S_R1 = 39.28064;
// Carrier phase deviation (cycles) for a full-scale modulator.
const FM_CYCLES = 4;

// Reverse map: operator register offset → { channel, carrier }.
const OP_OF_OFFSET = new Map<number, { ch: number; car: boolean }>();
for (let c = 0; c < 9; c++) {
  OP_OF_OFFSET.set(SLOT_MOD[c], { ch: c, car: false });
  OP_OF_OFFSET.set(SLOT_CAR[c], { ch: c, car: true });
}

// --- attenuation tables (1/256-of-log2 units; amplitude = 2^(-att/256)) ----
const LOGSIN = new Float64Array(256);
const AMP_FRAC = new Float64Array(256);
const POW2_NEG = new Float64Array(64);
for (let i = 0; i < 256; i++) {
  LOGSIN[i] = Math.round(-Math.log2(Math.sin(((i + 0.5) / 256) * (Math.PI / 2))) * 256);
  AMP_FRAC[i] = Math.pow(2, -i / 256);
}
for (let w = 0; w < 64; w++) POW2_NEG[w] = Math.pow(2, -w);

/** Attenuation (≥0) → linear amplitude in [0,1], OPL-quantised. */
function attToAmp(att: number): number {
  if (att >= 0x1fff) return 0;
  const a = att | 0;
  return AMP_FRAC[a & 0xff] * POW2_NEG[(a >> 8) & 63];
}

/**
 * Signed operator output for a phase position under the selected waveform and an
 * envelope attenuation (att units): the log-sin lookup + exp, OPL-quantised.
 */
function waveOut(phase01: number, waveform: number, envAtt: number): number {
  const idx10 = ((phase01 - Math.floor(phase01)) * 1024) & 0x3ff;
  const quad = idx10 >> 8;
  const within = idx10 & 0xff;
  const mirrored = quad & 1 ? 255 - within : within;
  switch (waveform) {
    case 1: // half-sine
      return quad >= 2 ? 0 : attToAmp(LOGSIN[mirrored] + envAtt);
    case 2: // |sine|
      return attToAmp(LOGSIN[mirrored] + envAtt);
    case 3: // quarter pulse-sine
      return quad & 1 ? 0 : attToAmp(LOGSIN[within] + envAtt);
    default: { // full sine
      const a = attToAmp(LOGSIN[mirrored] + envAtt);
      return quad >= 2 ? -a : a;
    }
  }
}

// Envelope states (numeric for speed).
const OFF = 0, ATTACK = 1, DECAY = 2, SUSTAIN = 3, RELEASE = 4;
type EgState = number;

interface Operator {
  mult: number;
  tl: number; // 0..63 (0.75 dB units)
  ksl: number; // 0..3
  ar: number;
  dr: number;
  sl: number;
  rr: number;
  ksr: boolean;
  egType: boolean;
  am: boolean;
  vib: boolean;
  waveform: number;
  kslAtt: number; // eg units (0.1875 dB)
  phase: number;
  phaseInc: number; // cycles per output sample (cached; vibrato recomputes)
  eg: number; // 0 (loud) .. 511 (silent)
  state: EgState;
  attMul: number; // 0 = instant attack
  decInc: number;
  relInc: number;
  slLvl: number;
  out: number;
  prev: number;
}

function newOp(): Operator {
  return {
    mult: 1, tl: 0, ksl: 0, ar: 0, dr: 0, sl: 0, rr: 0, ksr: false, egType: false, am: false, vib: false, waveform: 0,
    kslAtt: 0, phase: 0, phaseInc: 0, eg: 511, state: OFF, attMul: 1, decInc: 0, relInc: 0, slLvl: 0, out: 0, prev: 0,
  };
}

interface Channel {
  fnum: number;
  block: number;
  keyOn: boolean;
  fb: number;
  fbFactor: number; // 2^(fb−7) × feedbackScale (cached)
  con: boolean; // true = additive
  ops: [Operator, Operator];
}

export class OPL2 implements OplSink {
  private readonly sr: number;
  private readonly chans: Channel[] = [];
  private nts = false;
  private dam = false;
  private dvb = false;
  private chipT = 0; // chip-clock samples elapsed (drives the LFOs)
  /** Tuning knobs (1 = chip-accurate). */
  fmDepth = 1;
  envScale = 1;
  feedbackScale = 1;

  constructor(sampleRate: number) {
    this.sr = sampleRate;
    for (let c = 0; c < 9; c++) this.chans.push({ fnum: 0, block: 0, keyOn: false, fb: 0, fbFactor: 0, con: false, ops: [newOp(), newOp()] });
  }

  private incFor(fnum: number, block: number, mult: number): number {
    return (fnum * (1 << block) * (OPL_RATE / (1 << 20)) * mult) / this.sr;
  }

  private effRate(param: number, ch: Channel, op: Operator): number {
    if (param <= 0) return 0;
    const ksn = (ch.block << 1) | ((this.nts ? ch.fnum >> 8 : ch.fnum >> 9) & 1);
    return Math.min(63, param * 4 + (op.ksr ? ksn : ksn >> 2));
  }

  private recalcEg(ch: Channel, op: Operator): void {
    const ar = this.effRate(op.ar, ch, op);
    if (ar >= 60) op.attMul = 0;
    else if (ar <= 0) op.attMul = 1;
    else {
      const t = ATTACK_S_R1 * Math.pow(2, -(ar - 4) / 4) * this.envScale;
      op.attMul = Math.exp(Math.log(0.5 / 511) / Math.max(1, t * this.sr));
    }
    const lin = (r: number) => (r <= 0 ? 0 : 511 / (DECAY_S_R1 * Math.pow(2, -(r - 4) / 4) * this.envScale * this.sr));
    op.decInc = lin(this.effRate(op.dr, ch, op));
    op.relInc = lin(this.effRate(op.rr, ch, op));
    op.slLvl = OPL2.slLevel(op.sl);
  }

  private refreshKsl(ch: Channel, op: Operator): void {
    let v = (KSL_ROM[(ch.fnum >> 6) & 15] << 2) - ((8 - ch.block) << 5);
    if (v < 0) v = 0;
    op.kslAtt = v >> KSL_SHIFT[op.ksl];
  }

  private static slLevel(sl: number): number {
    return sl >= 15 ? 496 : sl * 16;
  }

  write(reg: number, val: number): void {
    val &= 0xff;
    const hi = reg & 0xf0;
    const lo = reg & 0x0f;
    const opAt = (base: number) => {
      const r = OP_OF_OFFSET.get(reg - base);
      return r ? { c: this.chans[r.ch], op: this.chans[r.ch].ops[r.car ? 1 : 0] } : null;
    };
    if (reg === 0x08) this.nts = (val & 0x40) !== 0;
    else if (reg === 0xbd) {
      this.dam = (val & 0x80) !== 0;
      this.dvb = (val & 0x40) !== 0;
    } else if (reg >= 0x20 && reg <= 0x35) {
      const r = opAt(0x20);
      if (!r) return;
      r.op.am = (val & 0x80) !== 0;
      r.op.vib = (val & 0x40) !== 0;
      r.op.egType = (val & 0x20) !== 0;
      r.op.ksr = (val & 0x10) !== 0;
      r.op.mult = MULT[val & 0x0f];
      r.op.phaseInc = this.incFor(r.c.fnum, r.c.block, r.op.mult);
      this.recalcEg(r.c, r.op);
    } else if (reg >= 0x40 && reg <= 0x55) {
      const r = opAt(0x40);
      if (!r) return;
      r.op.ksl = (val >> 6) & 3;
      r.op.tl = val & 0x3f;
      this.refreshKsl(r.c, r.op);
    } else if (reg >= 0x60 && reg <= 0x75) {
      const r = opAt(0x60);
      if (!r) return;
      r.op.ar = (val >> 4) & 0x0f;
      r.op.dr = val & 0x0f;
      this.recalcEg(r.c, r.op);
    } else if (reg >= 0x80 && reg <= 0x95) {
      const r = opAt(0x80);
      if (!r) return;
      r.op.sl = (val >> 4) & 0x0f;
      r.op.rr = val & 0x0f;
      this.recalcEg(r.c, r.op);
    } else if (reg >= 0xe0 && reg <= 0xf5) {
      const r = opAt(0xe0);
      if (r) r.op.waveform = val & 0x03;
    } else if (hi === 0xa0 && lo < 9) {
      const ch = this.chans[lo];
      ch.fnum = (ch.fnum & 0x300) | val;
      this.refreshChannel(ch);
    } else if (hi === 0xb0 && lo < 9) {
      const ch = this.chans[lo];
      ch.fnum = (ch.fnum & 0xff) | ((val & 0x03) << 8);
      ch.block = (val >> 2) & 0x07;
      this.refreshChannel(ch);
      this.setKeyOn(ch, (val & 0x20) !== 0);
    } else if (hi === 0xc0 && lo < 9) {
      const ch = this.chans[lo];
      ch.fb = (val >> 1) & 0x07;
      ch.fbFactor = ch.fb > 0 ? Math.pow(2, ch.fb - 7) : 0;
      ch.con = (val & 0x01) !== 0;
    }
  }

  private refreshChannel(ch: Channel): void {
    for (const op of ch.ops) {
      op.phaseInc = this.incFor(ch.fnum, ch.block, op.mult);
      this.refreshKsl(ch, op);
      this.recalcEg(ch, op);
    }
  }

  private setKeyOn(ch: Channel, on: boolean): void {
    if (on && !ch.keyOn) {
      for (const op of ch.ops) {
        op.phase = 0;
        if (op.attMul === 0) {
          op.eg = 0;
          op.state = DECAY;
        } else op.state = ATTACK;
      }
    } else if (!on && ch.keyOn) {
      for (const op of ch.ops) if (op.state !== OFF) op.state = RELEASE;
    }
    ch.keyOn = on;
  }

  private stepEg(op: Operator): void {
    switch (op.state) {
      case ATTACK:
        op.eg *= op.attMul;
        if (op.eg <= 0.5) {
          op.eg = 0;
          op.state = DECAY;
        }
        break;
      case DECAY:
        op.eg += op.decInc;
        if (op.eg >= op.slLvl) {
          op.eg = op.slLvl;
          op.state = op.egType ? SUSTAIN : RELEASE;
        }
        break;
      case RELEASE:
        op.eg += op.relInc;
        if (op.eg >= 511) {
          op.eg = 511;
          op.state = OFF;
        }
        break;
      default:
        break;
    }
  }

  private runOp(op: Operator, ch: Channel, phaseMod: number, vibpos: number, trem: number): number {
    let inc = op.phaseInc;
    if (op.vib) {
      let range = (ch.fnum >> 7) & 7;
      if (!(vibpos & 3)) range = 0;
      else if (vibpos & 1) range >>= 1;
      range >>= this.dvb ? 0 : 1;
      if (range) inc = this.incFor(ch.fnum + (vibpos & 4 ? -range : range), ch.block, op.mult);
    }
    op.phase += inc;
    if (op.phase >= 1) op.phase -= Math.floor(op.phase);
    this.stepEg(op);
    op.prev = op.out;
    if (op.state === OFF) return (op.out = 0);
    const egAtt = op.eg + op.tl * 4 + op.kslAtt + (op.am ? trem : 0);
    return (op.out = waveOut(op.phase + phaseMod, op.waveform, egAtt * 8));
  }

  /** Generate one mono sample (sum of all channels). */
  generate(): number {
    this.chipT += OPL_RATE / this.sr;
    const t = Math.floor(this.chipT);
    const vibpos = (t >> 10) & 7;
    const tp = Math.floor(t / 64) % 210;
    const trem = (tp < 105 ? tp : 210 - tp) >> (this.dam ? 2 : 4);
    let acc = 0;
    for (let i = 0; i < 9; i++) {
      const ch = this.chans[i];
      const mod = ch.ops[0];
      const car = ch.ops[1];
      if (mod.state === OFF && car.state === OFF) continue;
      const fb = ch.fbFactor ? (mod.out + mod.prev) * ch.fbFactor * this.feedbackScale : 0;
      const mOut = this.runOp(mod, ch, fb, vibpos, trem);
      if (ch.con) acc += this.runOp(car, ch, 0, vibpos, trem) + mOut;
      else acc += this.runOp(car, ch, mOut * FM_CYCLES * this.fmDepth, vibpos, trem);
    }
    return acc;
  }
}

// --- helpers for previews / tests: program one channel, play a driver-pitched note ---

/** Write a HERAD patch into OPL channel `ch` (the driver's instrument loader). */
export function programChannel(opl: OPL2, ch: number, inst: HeradInstrument, egMode: EgMode = "faithful"): void {
  writeInstrumentRegs(opl, ch, inst, egMode);
}

/** Key on a HERAD note with the driver's pitch mapping ((note − 24) → octave/key). */
export function noteOn(opl: OPL2, ch: number, note: number): void {
  const f = notePitchRegs(note);
  opl.write(0xa0 + ch, f & 0xff);
  opl.write(0xb0 + ch, (f >> 8) | 0x20);
}

export function noteOff(opl: OPL2, ch: number, note: number): void {
  const f = notePitchRegs(note);
  opl.write(0xa0 + ch, f & 0xff);
  opl.write(0xb0 + ch, (f >> 8) & 0xdf);
}

/** Sounding frequency (Hz) of a HERAD note's channel base (before the operator MULT). */
export function noteBaseHz(note: number): number {
  const f = notePitchRegs(note);
  const fnum = f & 0x3ff;
  const block = (f >> 10) & 7;
  return fnum * (1 << block) * (OPL_RATE / (1 << 20));
}

/** Music-tab tuning knobs. Defaults are the faithful driver + chip behaviour. */
export interface SynthParams {
  tempoScale: number; // 1 = the song's own tempo (header speed word)
  transpose: number; // extra semitones, applied like the instrument transpose
  fmDepth: number; // × FM modulation depth
  envScale: number; // × envelope times (>1 = longer)
  feedbackScale: number; // × modulator self-feedback
  gain: number; // master output gain
  egMode: EgMode;
  loops: boolean; // play the header bar loop
}

export const DEFAULT_SYNTH_PARAMS: SynthParams = {
  tempoScale: 1, transpose: 0, fmDepth: 1, envScale: 1, feedbackScale: 1, gain: 1, egMode: "faithful", loops: true,
};

const NULL_SINK: OplSink = { write: () => {} };

/** Song length in seconds under `params` (dry run of the driver, no audio). */
export function heradSongSeconds(info: HeradInfo, insts: HeradInstrument[], params: SynthParams = DEFAULT_SYNTH_PARAMS, capSeconds = 1800): number {
  const drv = new HeradDriver(info, insts, NULL_SINK, { transpose: params.transpose, egMode: params.egMode, loops: params.loops });
  drv.open();
  const irqHz = HERAD_TIMER_HZ * params.tempoScale;
  const cap = Math.ceil(capSeconds * irqHz);
  let k = 0;
  while (!drv.done && k < cap) {
    drv.irq();
    k++;
  }
  return k / irqHz;
}

/**
 * Fixed output gain: raw OPL2 sums peak at ~2.4–5.7 across Dune's songs (99.9th
 * percentile 1.8–3.8), so 0.19 keeps typical peaks near 0.8 while preserving the
 * songs' natural relative levels; a soft knee above 0.8 catches the rare spikes.
 * Fixed (not per-render) so streamed chunks, re-tunes and full renders match.
 */
const OUTPUT_GAIN = 0.19;
function softClip(x: number): number {
  const a = x < 0 ? -x : x;
  if (a <= 0.8) return x;
  const y = 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2);
  return x < 0 ? -y : y;
}

/**
 * Incremental HERAD renderer: the driver + OPL2 core advanced chunk by chunk, so
 * playback can start immediately and keep rendering ahead (no multi-second wait
 * for long songs). `startSec` seeks: the driver is fast-forwarded without audio,
 * then 0.5 s of pre-roll is rendered and discarded so envelopes settle.
 */
export class HeradStream {
  readonly sampleRate: number;
  /** Song time (s) where this stream ends (song end + release tail, or the cap). */
  readonly endSec: number;
  private readonly opl: OPL2;
  private readonly drv: HeradDriver;
  private readonly irqHz: number;
  private readonly gain: number;
  private readonly endSample: number;
  private k = 0;
  private s: number;
  private released = false;

  constructor(info: HeradInfo, insts: HeradInstrument[], sampleRate: number, params: SynthParams = DEFAULT_SYNTH_PARAMS, startSec = 0, maxSeconds = 900) {
    this.sampleRate = sampleRate;
    const songEnd = info.tracks.length ? heradSongSeconds(info, insts, params, startSec + maxSeconds + 1) : 0;
    this.endSec = Math.max(startSec, Math.min(startSec + maxSeconds, songEnd + 1.5));
    this.opl = new OPL2(sampleRate);
    this.opl.fmDepth = params.fmDepth;
    this.opl.envScale = params.envScale;
    this.opl.feedbackScale = params.feedbackScale;
    this.drv = new HeradDriver(info, insts, this.opl, { transpose: params.transpose, egMode: params.egMode, loops: params.loops });
    this.drv.open();
    this.irqHz = HERAD_TIMER_HZ * params.tempoScale;
    this.gain = OUTPUT_GAIN * params.gain;
    this.endSample = Math.ceil(this.endSec * sampleRate);
    const from = Math.max(0, startSec - 0.5);
    while ((this.k + 1) / this.irqHz <= from) this.step(); // fast-forward (registers only)
    this.s = Math.floor(from * sampleRate);
    const startSample = Math.floor(startSec * sampleRate);
    while (this.s < startSample) {
      this.advanceTo(this.s);
      this.opl.generate();
      this.s++;
    }
  }

  get done(): boolean {
    return this.s >= this.endSample;
  }

  private step(): void {
    if (!this.drv.done) this.drv.irq();
    else if (!this.released) {
      this.drv.allNotesOff();
      this.released = true;
    }
    this.k++;
  }

  private advanceTo(sample: number): void {
    const t = sample / this.sampleRate;
    while ((this.k + 1) / this.irqHz <= t) this.step();
  }

  /** Render the next `seconds` of audio (fewer at the end; empty when done). */
  next(seconds: number): Float32Array {
    const n = Math.max(0, Math.min(Math.ceil(seconds * this.sampleRate), this.endSample - this.s));
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++, this.s++) {
      this.advanceTo(this.s);
      out[i] = softClip(this.opl.generate() * this.gain);
    }
    return out;
  }
}

/**
 * Offline-render a HERAD song (or a window of it) through the driver + OPL2 core
 * to a mono buffer — the whole of a HeradStream at once.
 */
export function renderHeradOpl2(
  info: HeradInfo,
  insts: HeradInstrument[],
  sampleRate: number,
  maxSeconds = 900,
  params: SynthParams = DEFAULT_SYNTH_PARAMS,
  startSec = 0,
): Float32Array {
  if (info.tracks.length === 0) return new Float32Array(0);
  const stream = new HeradStream(info, insts, sampleRate, params, startSec, maxSeconds);
  return stream.next(stream.endSec - startSec + 1);
}
