/**
 * The Play tab's music and sound effects, as the game plays them
 * (engine/music.ts has the rules):
 *
 *   - songs are the AdLib files (<NAME>.HSQ) through our DNADL driver port
 *     and OPL2 core (audio/opl2.ts), streamed a few seconds ahead;
 *   - in "game" mode the song follows the situation: a soft change fades the
 *     song out over 1.5 s (loc_0ADBE) and starts the new one, a hard change
 *     lets the song finish (driver SetTimerTickFlag) and starts the new one
 *     then; a song otherwise loops for ever (DNADP @0x066F);
 *   - in "cd" mode (the Mixer Panel's CD-style music) the playlist DS:0x37FA
 *     plays, each song once;
 *   - sounds are the VOC files (SN*.HSQ / SN*.VOC), one at a time like the
 *     game's Sound Blaster code (audio_start_voc @0xAB15 skips a sound while
 *     one is playing);
 *   - voices (engine/voice.ts) go through the same one PCM channel: a voice
 *     stops the sound playing (pcm_stop_voc_q) and no sound starts while it
 *     speaks; a line's pages play one after the other.
 *
 * Browsers only start audio after a click or a key: call `unlock()` from one.
 */
import { loadHerad, type HeradInfo, type HeradInstrument } from "../codecs/herad";
import { decodeVoc } from "../codecs/voc";
import { hsqDecompress, isHsq } from "../codecs/compression";
import { DEFAULT_SYNTH_PARAMS, HeradStream, heradSongSeconds } from "./opl2";
import { FADE_SECONDS, PLAYLIST, SONGS, SOUNDS, songFile } from "../engine/music";
import { DEFAULT_LIP_STEP_S, lipStep, readVoiceFile } from "../engine/voice";

export type MusicMode = "off" | "game" | "cd";
export type Loader = (name: string) => Promise<Uint8Array | null>;

const CHUNK_SEC = 1;
const AHEAD_SEC = 3;
/** loc_0ACE6: in CD-style mode the next song waits 200 timer ticks. */
const CD_GAP_SEC = 1;

interface Song {
  info: HeradInfo;
  insts: HeradInstrument[];
  /** one pass, to the last note (the stream adds a 1.5 s release tail) */
  seconds: number;
}

interface Playing {
  song: number;
  gen: number;
  gain: GainNode;
  stream: HeradStream;
  /** context time the current pass started */
  passAt: number;
  /** context time the next chunk goes at */
  next: number;
  /** let this pass finish, then start the pending song */
  stopAtEnd: boolean;
  fading: boolean;
  /** the song is ending: nothing more is scheduled */
  closing: boolean;
  /** passes so far, and where the one before the current pass ends (its tail) */
  pass: number;
  prevEnd: number;
  sources: { node: AudioBufferSourceNode; pass: number }[];
}

export interface AudioStatus {
  mode: MusicMode;
  /** song playing (1–10, 0 = none) and its name */
  song: number;
  name: string;
  /** song to start next */
  pending: number;
  fading: boolean;
  /** a sound playing */
  sound: number;
  locked: boolean;
  missing: string[];
  /** the voice file speaking ("" for none) */
  voice: string;
  /** voices looked for and not found (the game is just silent then) */
  voicesMissing: number;
}

/** One page of a voice, as it plays. */
export interface VoicePage {
  name: string;
  seconds: number;
  /** lip-sync bytes, one per step (engine/voice.ts), or null */
  lips: Uint8Array | null;
  /** ms from the track's start */
  at: number;
}

/** A line's voice playing: its pages back to back, timed on performance.now()'s clock. */
export interface VoiceTrack {
  pages: VoicePage[];
  /** performance.now() when the first page starts */
  startedAt: number;
  /** all pages, in ms */
  ms: number;
  /** seconds per lip-sync byte */
  lipStep: number;
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private songs = new Map<number, Promise<Song | null>>();
  private sounds = new Map<number, Promise<AudioBuffer | null>>();
  private playing: Playing | null = null;
  private gen = 0;
  private timer: number | null = null;
  private pending = 0;
  private cdAt = 0;
  private soundOn = 0;
  private soundNode: AudioBufferSourceNode | null = null;
  private suspended = false;
  private loading = false;
  private missing = new Set<string>();
  private voiceGen = 0;
  private voiceNodes: AudioBufferSourceNode[] = [];
  private voiceName = "";
  private voiceUntil = 0;
  private voiceMissing = new Set<string>();
  private lipStepS: Promise<number> | null = null;
  mode: MusicMode = "game";
  musicVolume = 0.8;
  sfxVolume = 0.9;
  /** called when what's playing changes */
  onChange: (() => void) | null = null;

  constructor(private load: Loader) {}

  /** Start audio (from a click or key: browsers block it before that). */
  unlock(): void {
    if (!this.ctx) {
      try {
        this.ctx = new AudioContext({ latencyHint: "playback" });
      } catch {
        return;
      }
      this.musicBus = this.ctx.createGain();
      this.musicBus.gain.value = this.musicVolume;
      this.musicBus.connect(this.ctx.destination);
      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.sfxVolume;
      this.sfxBus.connect(this.ctx.destination);
      this.changed();
    }
    if (this.ctx.state === "suspended" && !this.suspended) this.ctx.resume().catch(() => {});
    if (this.playing || this.loading) return;
    if (this.pending && this.mode === "game") this.start(this.pending);
    if (this.mode === "cd") this.nextCd();
  }

  get unlocked(): boolean {
    return !!this.ctx && this.ctx.state !== "closed";
  }

  status(): AudioStatus {
    const p = this.playing;
    return {
      mode: this.mode,
      song: p?.song ?? 0,
      name: p ? SONGS[p.song] : "",
      pending: this.pending,
      fading: !!p?.fading,
      sound: this.soundOn,
      locked: !this.ctx || this.ctx.state === "suspended",
      missing: [...this.missing],
      voice: this.speaking ? this.voiceName : "",
      voicesMissing: this.voiceMissing.size,
    };
  }

  /** Pause everything while the tab is hidden; carry on after. */
  setActive(on: boolean): void {
    this.suspended = !on;
    if (!this.ctx) return;
    if (on) this.ctx.resume().catch(() => {});
    else this.ctx.suspend().catch(() => {});
  }

  setVolumes(music: number, sfx: number): void {
    this.musicVolume = music;
    this.sfxVolume = sfx;
    const t = this.ctx?.currentTime ?? 0;
    this.musicBus?.gain.setTargetAtTime(music, t, 0.05);
    this.sfxBus?.gain.setTargetAtTime(sfx, t, 0.05);
  }

  setMode(m: MusicMode): void {
    if (m === this.mode) return;
    this.mode = m;
    this.stopMusic();
    if (m === "game" && this.pending) this.start(this.pending);
    if (m === "cd") {
      this.cdAt = 0;
      this.nextCd();
    }
    this.changed();
  }

  /**
   * loc_0AD5E with the situation's song: soft = fade a different song out
   * first, hard = let the song playing finish.
   */
  situation(song: number, soft: boolean): void {
    if (!song) return;
    this.pending = song;
    if (this.mode !== "game") return this.changed();
    const p = this.playing;
    if (!p) {
      this.start(song);
      return;
    }
    if (!soft) this.finishPass(p);
    else if (song !== p.song && !p.fading) this.fadeOut(p);
    this.changed();
  }

  /**
   * audio_start_voc: sound n (1–10), unless one is playing. `cut` stops
   * the one playing first: for our own shortcuts (landing "there at once"
   * while the take-off still plays), never needed in the game's pace.
   */
  sound(n: number, cut = false): void {
    if (!this.ctx || !this.sfxBus || !SOUNDS[n]) return;
    if (this.speaking) return;
    if (this.soundOn && !cut) return;
    if (this.soundOn) {
      const old = this.soundNode;
      this.soundNode = null;
      if (old) {
        old.onended = null;
        try {
          old.stop();
        } catch {
          /* not started yet */
        }
      }
    }
    this.soundOn = n;
    this.buffer(n).then((buf) => {
      if (this.soundOn !== n) return;
      if (!buf || !this.ctx || !this.sfxBus) {
        this.soundOn = 0;
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.sfxBus);
      src.onended = () => {
        if (this.soundNode !== src) return;
        this.soundNode = null;
        this.soundOn = 0;
        this.changed();
      };
      this.soundNode = src;
      src.start();
      this.changed();
    });
  }

  /** A voice is speaking (is_voc_pcm_playing). */
  get speaking(): boolean {
    return this.voiceNodes.length > 0 && performance.now() < this.voiceUntil;
  }

  /**
   * Speak a line: `pages` are the files to try for each page (engine/voice.ts
   * `lineVoice`), the first found plays. The track comes back once it has
   * started, null when there is no voice (audio still locked, the files
   * missing: the game is silent then and the text stays up).
   */
  async voice(pages: string[][]): Promise<VoiceTrack | null> {
    this.stopVoice();
    const gen = this.voiceGen;
    if (!this.ctx || !this.sfxBus || !pages.length) return null;
    const step = await (this.lipStepS ??= this.load("FREQ.HSQ").then(
      (raw) => {
        try {
          return lipStep(raw && isHsq(raw) ? hsqDecompress(raw) : raw);
        } catch {
          return DEFAULT_LIP_STEP_S;
        }
      },
      () => DEFAULT_LIP_STEP_S,
    ));
    const found: { name: string; buf: AudioBuffer | null; seconds: number; lips: Uint8Array | null }[] = [];
    for (const names of pages) {
      let page: (typeof found)[number] | null = null;
      for (const name of names) {
        if (this.voiceMissing.has(name)) continue;
        const raw = await this.load(name).catch(() => null);
        if (gen !== this.voiceGen || !this.ctx) return null;
        const v = raw ? readVoiceFile(raw) : null;
        if (!v) {
          this.voiceMissing.add(name);
          continue;
        }
        let buf: AudioBuffer | null = null;
        if (v.samples.length) {
          buf = this.ctx.createBuffer(1, v.samples.length, v.sampleRate);
          const ch = buf.getChannelData(0);
          for (let i = 0; i < v.samples.length; i++) ch[i] = (v.samples[i] - 128) / 128;
        }
        page = { name, buf, seconds: v.seconds, lips: v.lips };
        break;
      }
      // a page without a file: the game speaks the pages it has
      if (!page) break;
      found.push(page);
    }
    if (gen !== this.voiceGen || !this.ctx || !this.sfxBus || !found.length) {
      if (gen === this.voiceGen) this.changed();
      return null;
    }
    // pcm_stop_voc_q: the sound playing stops for the voice
    if (this.soundNode) {
      const old = this.soundNode;
      this.soundNode = null;
      old.onended = null;
      stopNode(old);
      this.soundOn = 0;
    }
    const lead = 0.03;
    let t = this.ctx.currentTime + lead;
    let ms = 0;
    const out: VoicePage[] = [];
    for (const p of found) {
      out.push({ name: p.name, seconds: p.seconds, lips: p.lips, at: ms });
      if (p.buf) {
        const src = this.ctx.createBufferSource();
        src.buffer = p.buf;
        src.connect(this.sfxBus);
        src.start(t);
        this.voiceNodes.push(src);
      }
      t += p.seconds;
      ms += p.seconds * 1000;
    }
    const startedAt = performance.now() + lead * 1000;
    this.voiceName = found[0].name;
    this.voiceUntil = startedAt + ms;
    const last = this.voiceNodes[this.voiceNodes.length - 1];
    if (last)
      last.onended = () => {
        if (gen !== this.voiceGen) return;
        this.voiceNodes = [];
        this.changed();
      };
    this.changed();
    return { pages: out, startedAt, ms, lipStep: step };
  }

  /**
   * A film's own sound (8-bit samples): the music goes quiet for it (the game
   * stops it, midi_func_2_0), voices and sounds stop. Call what comes back
   * when the film is over; null when there's nothing to hear.
   */
  film(samples: Uint8Array, rate: number): (() => void) | null {
    if (!this.ctx || !this.sfxBus || !this.musicBus || !samples.length) return null;
    this.stopVoice();
    if (this.soundNode) {
      const old = this.soundNode;
      this.soundNode = null;
      old.onended = null;
      stopNode(old);
      this.soundOn = 0;
    }
    const buf = this.ctx.createBuffer(1, samples.length, rate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < samples.length; i++) ch[i] = (samples[i] - 128) / 128;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfxBus);
    this.musicBus.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
    src.start();
    let over = false;
    return () => {
      if (over) return;
      over = true;
      stopNode(src);
      if (this.ctx) this.musicBus?.gain.setTargetAtTime(this.musicVolume, this.ctx.currentTime, 0.4);
    };
  }

  /** Stop the voice speaking (a new line, leaving the talk). */
  stopVoice(): void {
    this.voiceGen++;
    const nodes = this.voiceNodes;
    this.voiceNodes = [];
    for (const n of nodes) {
      n.onended = null;
      stopNode(n);
    }
    if (nodes.length) this.changed();
  }

  close(): void {
    this.stopVoice();
    this.stopMusic();
    this.ctx?.close().catch(() => {});
    this.ctx = null;
  }

  // --- music -------------------------------------------------------------

  private changed(): void {
    this.onChange?.();
  }

  private song(n: number): Promise<Song | null> {
    let p = this.songs.get(n);
    if (!p) {
      const file = songFile(n);
      p = this.load(file).then((raw) => {
        if (!raw) {
          this.missing.add(file);
          return null;
        }
        try {
          const l = loadHerad(raw, file);
          if (!l.info.tracks.length) return null;
          return { info: l.info, insts: l.instruments, seconds: heradSongSeconds(l.info, l.instruments, DEFAULT_SYNTH_PARAMS) };
        } catch {
          this.missing.add(file);
          return null;
        }
      });
      this.songs.set(n, p);
    }
    return p;
  }

  private buffer(n: number): Promise<AudioBuffer | null> {
    let p = this.sounds.get(n);
    if (!p) {
      const file = SOUNDS[n];
      p = this.load(file).then((raw) => {
        if (!raw || !this.ctx) {
          if (!raw) this.missing.add(file);
          return null;
        }
        try {
          const v = decodeVoc(raw);
          if (!v.samples.length || !v.sampleRate) return null;
          const buf = this.ctx.createBuffer(1, v.samples.length, v.sampleRate);
          const ch = buf.getChannelData(0);
          for (let i = 0; i < v.samples.length; i++) ch[i] = (v.samples[i] - 128) / 128;
          return buf;
        } catch {
          this.missing.add(file);
          return null;
        }
      });
      this.sounds.set(n, p);
    }
    return p;
  }

  private stopMusic(): void {
    this.gen++;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    const p = this.playing;
    if (p) {
      for (const s of p.sources) stopNode(s.node);
      p.gain.disconnect();
    }
    this.playing = null;
  }

  private start(n: number): void {
    if (!this.ctx || !this.musicBus || this.mode === "off") return;
    this.stopMusic();
    const gen = this.gen;
    this.loading = true;
    this.song(n).then((s) => {
      if (gen !== this.gen || !this.ctx || !this.musicBus) return;
      this.loading = false;
      if (!s) return this.changed();
      const gain = this.ctx.createGain();
      gain.connect(this.musicBus);
      const at = this.ctx.currentTime + 0.1;
      this.playing = {
        song: n,
        gen,
        gain,
        stream: new HeradStream(s.info, s.insts, this.ctx.sampleRate, DEFAULT_SYNTH_PARAMS),
        passAt: at,
        next: at,
        stopAtEnd: this.mode === "cd",
        fading: false,
        closing: false,
        pass: 0,
        prevEnd: at,
        sources: [],
      };
      this.pump(s);
      this.changed();
    });
  }

  private pump(s: Song): void {
    const p = this.playing;
    const ctx = this.ctx;
    if (!p || !ctx || p.gen !== this.gen || p.closing) return;
    while (p.next - ctx.currentTime < AHEAD_SEC) {
      if (p.stream.done) {
        if (p.stopAtEnd || p.fading) break;
        // loop: the next pass starts where this one's last note ends (the tail overlaps)
        p.prevEnd = p.next;
        p.pass++;
        p.passAt += s.seconds > 0 ? s.seconds : p.stream.endSec;
        p.next = Math.max(p.passAt, ctx.currentTime + 0.05);
        p.stream = new HeradStream(s.info, s.insts, ctx.sampleRate, DEFAULT_SYNTH_PARAMS);
      }
      const data = p.stream.next(CHUNK_SEC);
      if (!data.length) continue;
      const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      buf.getChannelData(0).set(data);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(p.gain);
      src.start(p.next);
      const tag = { node: src, pass: p.pass };
      src.onended = () => {
        const i = p.sources.indexOf(tag);
        if (i >= 0) p.sources.splice(i, 1);
      };
      p.sources.push(tag);
      p.next += data.length / ctx.sampleRate;
    }
    if (p.stream.done && p.stopAtEnd) {
      // the song ends here: the pending song (or the playlist's next) starts then
      this.endAt(p, p.next);
      return;
    }
    this.timer = window.setTimeout(() => this.pump(s), 250);
  }

  /** Nothing more for this song: call ended() once what's queued has played. */
  private endAt(p: Playing, at: number): void {
    p.closing = true;
    if (this.timer !== null) clearTimeout(this.timer);
    const left = Math.max(0, at - (this.ctx?.currentTime ?? 0));
    this.timer = window.setTimeout(() => p.gen === this.gen && this.ended(), left * 1000 + 50);
  }

  /** SetTimerTickFlag: stop at the end of this pass (if the next pass is queued but not playing yet, drop it). */
  private finishPass(p: Playing): void {
    p.stopAtEnd = true;
    const now = this.ctx?.currentTime ?? 0;
    if (p.pass > 0 && p.passAt > now + 0.05 && !p.closing) {
      for (const s of p.sources) if (s.pass === p.pass) stopNode(s.node);
      p.sources = p.sources.filter((s) => s.pass !== p.pass);
      this.endAt(p, p.prevEnd);
    }
  }

  private fadeOut(p: Playing): void {
    if (!this.ctx) return;
    p.fading = true;
    const t = this.ctx.currentTime;
    p.gain.gain.cancelScheduledValues(t);
    p.gain.gain.setValueAtTime(p.gain.gain.value, t);
    p.gain.gain.linearRampToValueAtTime(0, t + FADE_SECONDS);
    this.endAt(p, t + FADE_SECONDS);
  }

  /** The driver stopped (end, or faded out): loc_0AD43 starts the pending song. */
  private ended(): void {
    this.stopMusic();
    if (this.mode === "game" && this.pending) this.start(this.pending);
    else if (this.mode === "cd") this.timer = window.setTimeout(() => this.nextCd(), CD_GAP_SEC * 1000);
    this.changed();
  }

  private nextCd(): void {
    if (this.mode !== "cd" || !this.ctx) return;
    const n = PLAYLIST[this.cdAt % PLAYLIST.length];
    this.cdAt++;
    this.start(n);
  }
}

function stopNode(n: AudioBufferSourceNode): void {
  try {
    n.stop();
  } catch {
    /* not started */
  }
}
