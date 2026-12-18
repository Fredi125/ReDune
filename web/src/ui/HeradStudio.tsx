import { useEffect, useMemo, useRef, useState } from "react";
import { encodeHerad, HERAD_TICKS_PER_BEAT, loadHerad, parseTrackEvents, writeInstrument, type HeradInstrument, type HeradLoad } from "../codecs/herad";
import { hsqCompress } from "../codecs/compression";
import { oplWaves, playFmNote, type FmTuning } from "../audio/heradFm";
import { heradTimeline } from "../audio/heradDriver";
import { OPL2, HeradStream, noteBaseHz, noteOff, noteOn, programChannel, heradSongSeconds, DEFAULT_SYNTH_PARAMS, type SynthParams } from "../audio/opl2";
import { downloadBytes, hex, LoadBar, NumberField, Panel, Tag } from "./shared";
import { useIncoming } from "./routing";
import { UseInGame } from "./UseInGame";

const FMT_LABEL: Record<string, string> = { OPL2: "OPL2 / AdLib", AGD: "Tandy / PCjr", M32: "Roland MT-32" };
const MAX_VOICES = 6000;
const FULL_SONG_CAP = 900; // seconds rendered for a full Play
const CHUNK_SEC = 1; // streamed OPL2 buffer length
const AHEAD_SEC = 3; // how far ahead of the playhead the stream keeps rendered

// Fallback patch for files with no OPL instrument block (e.g. M32).
const DEFAULT_INST: HeradInstrument = {
  index: 0, mode: 0, voice: 0, feedback: 0, con: 1,
  modKsl: 0, modMul: 1, carKsl: 0, carMul: 1, modOut: 22, carOut: 0, panning: 0,
  modA: 11, modD: 6, modS: 4, modR: 6, carA: 13, carD: 7, carS: 2, carR: 6,
  modWave: 0, carWave: 0, modEgType: true, carEgType: true, modKsr: false, carKsr: false,
  modAm: false, modVib: false, carAm: false, carVib: false,
  fbAftertouch: 0, modOutVel: 0, carOutVel: 1, fbVel: 0, slideCoarse: 0, transpose: 0, slideDur: 0, slideRange: 0,
  modLvlAT: 0, carLvlAT: 0,
};

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * One tuning control: a slider for feel + a typeable numeric field for
 * precision. The value is only *committed* to the parent (which reprocesses the
 * song) when the edit finishes — releasing the slider, or blurring / pressing
 * Enter in the field — so dragging or typing doesn't lag from per-step
 * re-renders. A local draft drives the live display until then.
 */
function Knob(props: {
  label: string; value: number; min: number; max: number; step?: number;
  onChange: (v: number) => void; unit?: string; title?: string; def?: number;
  disabled?: boolean; accent?: boolean;
}) {
  const step = props.step ?? 1;
  const clamp = (v: number) => Math.min(props.max, Math.max(props.min, +v.toFixed(4)));
  const [draft, setDraft] = useState(props.value); // live position while interacting
  const [txt, setTxt] = useState<string | null>(null); // raw typed text (keeps decimals intact)
  const editing = txt !== null;
  // Re-sync the draft when the applied value changes externally (preset/reset/other engine),
  // but not while the field is being typed into.
  useEffect(() => { if (!editing) setDraft(props.value); }, [props.value, editing]);
  const commit = (v: number) => props.onChange(clamp(v)); // -> parent state -> reprocess
  const shown = editing ? txt! : String(draft);
  return (
    <div className={"knob" + (props.disabled ? " off" : "")} title={props.title}>
      <span className="knob-l" onDoubleClick={() => props.def !== undefined && commit(props.def)} title={props.def !== undefined ? "Double-click to reset" : props.title}>
        {props.label}
      </span>
      <input
        type="range" min={props.min} max={props.max} step={step} value={draft} disabled={props.disabled}
        onChange={(e) => setDraft(+e.target.value)} /* visual only — no reprocess */
        onPointerUp={(e) => commit(+e.currentTarget.value)} /* commit on release */
        onKeyUp={(e) => commit(+e.currentTarget.value)} /* arrow-key adjust */
        onBlur={(e) => commit(+e.currentTarget.value)}
      />
      <span className="knob-vc">
        <input
          type="text" inputMode="decimal" className="knob-n" disabled={props.disabled}
          value={shown}
          style={props.accent && !props.disabled ? { color: "var(--amber)" } : undefined}
          onFocus={(e) => { setTxt(String(props.value)); e.currentTarget.select(); }}
          onChange={(e) => { setTxt(e.target.value); const v = parseFloat(e.target.value); if (!Number.isNaN(v)) setDraft(clamp(v)); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          onBlur={(e) => { const v = parseFloat(e.currentTarget.value); commit(Number.isNaN(v) ? props.value : v); setTxt(null); }} /* commit on leaving the field */
        />
        {props.unit && <span className="knob-u">{props.unit}</span>}
      </span>
    </div>
  );
}

// One-click starting points around the faithful driver + chip behaviour.
const TUNE_PRESETS: { name: string; title: string; p: Partial<SynthParams> }[] = [
  { name: "Faithful", title: "Exactly what the shipped driver and the OPL2 chip do", p: {} },
  { name: "Bright", title: "More FM depth + feedback: sharper, buzzier timbre", p: { fmDepth: 1.4, feedbackScale: 1.4 } },
  { name: "Mellow", title: "Less FM, longer envelopes: softer, rounder", p: { fmDepth: 0.65, envScale: 1.4 } },
  { name: "Organ", title: "Force sustaining envelopes — everything holds", p: { egMode: "sustain" } },
  { name: "Pluck", title: "Force percussive envelopes — everything decays", p: { egMode: "pluck" } },
];

export function HeradStudio() {
  const [name, setName] = useState("");
  const [loaded, setLoaded] = useState<HeradLoad | null>(null);
  const [error, setError] = useState("");
  const [tune, setTune] = useState<SynthParams>(DEFAULT_SYNTH_PARAMS);
  const [playing, setPlaying] = useState(false);
  const [engine, setEngine] = useState<"opl2" | "webaudio">("opl2");
  const ctxRef = useRef<AudioContext | null>(null);
  const stopTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pumpTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playRef = useRef<{ startCtxTime: number; fromSec: number } | null>(null);
  const genRef = useRef(0); // bumps on every stop/start so a superseded stream stops pumping
  const [insts, setInsts] = useState<HeradInstrument[]>([]);
  const [selInst, setSelInst] = useState(0);
  const [edited, setEdited] = useState(false);
  const setTuneField = <K extends keyof SynthParams>(k: K, v: SynthParams[K]) => setTune((t) => ({ ...t, [k]: v }));

  const load = (n: string, bytes: Uint8Array) => {
    stop();
    setError("");
    try {
      const l = loadHerad(bytes, n);
      setLoaded(l);
      setInsts(l.instruments.map((x) => ({ ...x })));
      setSelInst(0);
      setEdited(false);
      setName(n);
    } catch (e) {
      setLoaded(null);
      setError(String(e));
    }
  };

  const setInstField = (field: keyof HeradInstrument, value: number) => {
    setInsts((prev) => prev.map((ins, i) => (i === selInst ? { ...ins, [field]: value } : ins)));
    setEdited(true);
  };

  // Re-encode (byte-identical when unedited) with the edited instrument patches,
  // re-compressing to HSQ if the source was. This closes the music mod loop.
  const buildFile = (): Uint8Array | null => {
    if (!loaded) return null;
    let block: Uint8Array = loaded.data.slice(loaded.info.instOffset);
    insts.forEach((ins, i) => {
      block = writeInstrument(block, i, ins);
    });
    const rebuilt = encodeHerad(loaded.data, loaded.info, { instrumentBlock: block });
    return loaded.wasHsq ? hsqCompress(rebuilt) : rebuilt;
  };
  const exportFile = () => {
    const out = buildFile();
    if (out) downloadBytes(name || "music.hsq", out);
  };

  const songBpm = loaded ? (loaded.info.ticksPerSecond * 60 * tune.tempoScale) / HERAD_TICKS_PER_BEAT : 0;
  const songSeconds = useMemo(
    () => (loaded && loaded.info.format === "OPL2" ? heradSongSeconds(loaded.info, insts.length ? insts : [DEFAULT_INST], tune) : 0),
    [loaded, insts, tune],
  );

  const previewInst = () => {
    const ins = insts[selInst];
    if (!ins) return;
    stop();
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    // Driver pitch: (note + patch transpose − 24) → note 72 = C at block 4 (~261 Hz) before the operator MULT.
    const note = 72 + ins.transpose + tune.transpose;
    if (engine === "opl2") {
      // Render a short note through the OPL2 core and play the buffer.
      const opl = new OPL2(ctx.sampleRate);
      opl.fmDepth = tune.fmDepth;
      opl.envScale = tune.envScale;
      opl.feedbackScale = tune.feedbackScale;
      programChannel(opl, 0, ins, tune.egMode);
      noteOn(opl, 0, note);
      const n = Math.floor(ctx.sampleRate * 0.9);
      const arr = new Float32Array(n);
      const offAt = Math.floor(n * 0.6);
      let peak = 1e-6;
      for (let i = 0; i < n; i++) {
        if (i === offAt) noteOff(opl, 0, note);
        arr[i] = opl.generate();
        peak = Math.max(peak, Math.abs(arr[i]));
      }
      for (let i = 0; i < n; i++) arr[i] *= 0.8 / peak;
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      buf.getChannelData(0).set(arr);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start();
    } else {
      const master = ctx.createGain();
      master.gain.value = 0.5 * tune.gain;
      master.connect(ctx.destination);
      const t0 = ctx.currentTime + 0.05;
      const fmTune: FmTuning = { fmDepth: tune.fmDepth, egMode: tune.egMode };
      playFmNote(ctx, master, oplWaves(ctx), ins, noteBaseHz(note), 110, t0, t0 + 0.6, fmTune);
    }
    stopTimer.current = setTimeout(stop, 1200);
  };

  // Stream the driver + OPL2 core from `fromSec`: render ~1 s buffers a few
  // seconds ahead of the playhead and schedule them back-to-back, so playback
  // starts at once for any song length and the page never blocks on a full render.
  const startOpl2 = (fromSec = 0) => {
    if (!loaded) return;
    stop();
    const gen = genRef.current;
    try {
      const ctx = new AudioContext();
      ctxRef.current = ctx;
      const insArr = insts.length ? insts : [DEFAULT_INST];
      const stream = new HeradStream(loaded.info, insArr, ctx.sampleRate, tune, fromSec, FULL_SONG_CAP);
      const master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      const startCtxTime = ctx.currentTime + 0.1;
      let next = startCtxTime;
      const pump = () => {
        if (gen !== genRef.current) return; // stopped or superseded
        while (!stream.done && next - ctx.currentTime < AHEAD_SEC) {
          const data = stream.next(CHUNK_SEC);
          if (data.length === 0) break;
          const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
          buf.getChannelData(0).set(data);
          const src = ctx.createBufferSource();
          src.buffer = buf;
          src.connect(master);
          src.start(next);
          next += data.length / ctx.sampleRate;
        }
        if (stream.done) stopTimer.current = setTimeout(stop, Math.max(0, next - ctx.currentTime + 0.2) * 1000);
        else pumpTimer.current = setTimeout(pump, 250);
      };
      pump();
      playRef.current = { startCtxTime, fromSec };
      setPlaying(true);
    } catch (e) {
      setError(String(e));
      stop();
    }
  };

  const trackStats = useMemo(() => {
    if (!loaded) return [];
    return loaded.info.tracks.map((t) => {
      const ev = parseTrackEvents(t.data, loaded.info.format);
      const count = (ty: string) => ev.filter((e) => e.type === ty).length;
      return { index: t.index, size: t.size, events: ev.length, notes: count("NOTE_ON"), bends: count("PITCH_BEND"), touch: count("AFTERTOUCH") };
    });
  }, [loaded]);

  const stop = () => {
    genRef.current++; // stop any stream pump
    if (stopTimer.current) clearTimeout(stopTimer.current);
    if (pumpTimer.current) clearTimeout(pumpTimer.current);
    stopTimer.current = null;
    pumpTimer.current = null;
    if (ctxRef.current) {
      ctxRef.current.close().catch(() => {});
      ctxRef.current = null;
    }
    playRef.current = null;
    setPlaying(false);
  };

  // Live WebAudio FM playback: schedule the driver's note timeline from `fromSec`.
  const startWeb = (fromSec = 0) => {
    if (!loaded) return;
    stop();
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    const master = ctx.createGain();
    master.gain.value = 0.42 * tune.gain;
    master.connect(ctx.destination);
    const waves = oplWaves(ctx);
    const fmTune: FmTuning = { fmDepth: tune.fmDepth, egMode: tune.egMode };
    const t0 = ctx.currentTime + 0.08;
    const insArr = insts.length ? insts : [DEFAULT_INST];
    const { notes } = heradTimeline(loaded.info, insArr, { transpose: tune.transpose, egMode: tune.egMode, loops: tune.loops, tempoScale: tune.tempoScale, capSeconds: FULL_SONG_CAP });
    let voices = 0;
    let maxEnd = t0;
    for (const nt of notes) {
      if (nt.end < fromSec) continue; // already finished before our start point
      if (voices >= MAX_VOICES) break;
      const inst = insArr[nt.prog] ?? insArr[0];
      const st = t0 + Math.max(0, nt.start - fromSec);
      const en = t0 + Math.max(0, nt.end - fromSec);
      const end = playFmNote(ctx, master, waves, inst, noteBaseHz(nt.note), nt.vel, st, Math.max(st + 0.01, en), fmTune);
      maxEnd = Math.max(maxEnd, end);
      voices++;
    }
    playRef.current = { startCtxTime: t0, fromSec };
    setPlaying(true);
    stopTimer.current = setTimeout(stop, Math.max(500, (maxEnd - ctx.currentTime + 0.3) * 1000));
  };

  const begin = (fromSec = 0) => (engine === "opl2" ? startOpl2(fromSec) : startWeb(fromSec));

  /** Song-seconds at the playhead (for re-tuning without losing your place). */
  const currentPos = () => {
    const pr = playRef.current;
    const ctx = ctxRef.current;
    if (!pr || !ctx) return 0;
    return pr.fromSec + Math.max(0, ctx.currentTime - pr.startCtxTime);
  };

  useEffect(() => () => stop(), []);
  useIncoming("music", load);

  // Live re-tune: while playing, a committed tuning/patch change restarts the
  // stream at the playhead with the new settings, so you hear it straight away
  // and the song keeps going.
  useEffect(() => {
    if (!playing) return;
    const pos = currentPos();
    const id = setTimeout(() => begin(pos), 60);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tune, insts]);

  const synthable = loaded?.info.format === "OPL2";
  const ins = insts[selInst];

  return (
    <div className="col">
      <LoadBar
        accept=".HSQ,.hsq,.AGD,.agd,.M32,.m32"
        sampleName="ARRAKIS.HSQ"
        hint="Load HERAD music: *.HSQ (OPL2/AdLib), *.AGD (Tandy), *.M32 (Roland MT-32)."
        onLoad={load}
      />
      {error && <div className="warn small">Not a HERAD music file: {error}</div>}

      {loaded && (
        <Panel
          title={`${name} — ${FMT_LABEL[loaded.info.format] ?? loaded.info.format}`}
          accent="var(--purple)"
          right={
            <div className="row small">
              <label className="muted">engine</label>
              <select value={engine} disabled={playing} title="OPL2 = the ported DNADL driver driving a YM3812 model (bends, velocity, aftertouch, loops); WebAudio = lightweight FM approximation of the same note timeline" onChange={(e) => setEngine(e.target.value as "opl2" | "webaudio")}>
                <option value="opl2">OPL2 (faithful)</option>
                <option value="webaudio">WebAudio FM</option>
              </select>
              <button className="btn primary" disabled={!synthable} title={synthable ? undefined : "Only the AdLib (.HSQ) variant carries OPL2 patches — use ⤓ MIDI for AGD/M32"} onClick={() => (playing ? stop() : begin(0))}>{playing ? "■ Stop" : "▶ Play"}</button>
              <button className="btn" title="Standard MIDI at the song's real tempo. For a General MIDI rendition, export the .M32 variant — it is the composer's MIDI arrangement." onClick={() => downloadBytes(name.replace(/\.[^.]+$/, "") + ".mid", loaded.midi)}>⤓ MIDI</button>
              {edited && <Tag color="var(--amber)">edited</Tag>}
              <UseInGame name={name} from="music" build={buildFile} />
              <button className="btn primary" onClick={exportFile} title="Re-encode (byte-identical when unedited) and re-compress to HSQ">⤓ Export {loaded.wasHsq ? ".HSQ" : "file"}</button>
            </div>
          }
        >
          <div className="row" style={{ gap: 8, marginBottom: 10 }}>
            <Tag color="var(--blue)">{loaded.info.tracks.length} tracks</Tag>
            <Tag color="var(--green)">{loaded.instruments.length} FM patches</Tag>
            <Tag color="var(--amber)">{songBpm.toFixed(1)} BPM (speed {loaded.info.speed})</Tag>
            {loaded.info.loopCount > 1 && <Tag color="var(--purple)">loop bars {loaded.info.loopStart}–{loaded.info.loopEnd} ×{loaded.info.loopCount}</Tag>}
            {songSeconds > 0 && <Tag color="var(--dim)">{mmss(songSeconds)}</Tag>}
          </div>

          <div className="tune-panel">
            <div className="row" style={{ justifyContent: "space-between", marginBottom: 8, alignItems: "baseline" }}>
              <b className="small">🎛 Live tuning{playing ? <span className="muted" style={{ fontWeight: 400 }}> · changes apply at the playhead when you release / press Enter</span> : <span className="muted" style={{ fontWeight: 400 }}> · press ▶ Play, then tweak</span>}</b>
              <div className="row small" style={{ gap: 4 }}>
                {TUNE_PRESETS.map((p) => (
                  <button key={p.name} className="btn small" title={p.title} onClick={() => setTune({ ...DEFAULT_SYNTH_PARAMS, ...p.p })}>{p.name}</button>
                ))}
                <button className="btn small" title="Restore the faithful defaults" onClick={() => setTune(DEFAULT_SYNTH_PARAMS)}>↺ reset</button>
              </div>
            </div>
            <div className="tune-grid">
              <Knob label="tempo" value={Math.round(tune.tempoScale * 100)} min={25} max={300} step={1} unit="%" def={100} accent onChange={(v) => setTuneField("tempoScale", v / 100)} title={`Speed relative to the song's own tempo (100% = ${loaded.info.ticksPerSecond.toFixed(2)} ticks/s from the header speed word, the driver's 200.3 Hz timer).`} />
              <Knob label="transpose" value={tune.transpose} min={-24} max={24} step={1} unit="st" def={0} onChange={(v) => setTuneField("transpose", v)} title="Shift every note by semitones (±2 octaves), like the instruments' own transpose macro." />
              <Knob label="volume" value={Math.round(tune.gain * 100)} min={0} max={150} step={5} unit="%" def={100} onChange={(v) => setTuneField("gain", v / 100)} title="Master output level." />
              <Knob label="FM depth" value={tune.fmDepth} min={0} max={3} step={0.05} unit="×" def={1} onChange={(v) => setTuneField("fmDepth", v)} title="× the chip's FM modulation depth — higher = brighter/buzzier, lower = purer/cleaner." />
              <Knob label="envelope" value={tune.envScale} min={0.25} max={3} step={0.05} unit="×" def={1} disabled={engine === "webaudio"} onChange={(v) => setTuneField("envScale", v)} title="× the chip's envelope times — higher = slower attacks & longer decays. (OPL2 engine)" />
              <Knob label="feedback" value={tune.feedbackScale} min={0} max={2} step={0.05} unit="×" def={1} disabled={engine === "webaudio"} onChange={(v) => setTuneField("feedbackScale", v)} title="× modulator self-feedback — adds grit/edge. (OPL2 engine)" />
            </div>
            <div className="small muted" style={{ marginTop: 6, opacity: 0.8 }}>
              Drag a slider (applies on release), or click a number to type an exact value then press Enter. ↑/↓ arrows nudge; double-click a knob's name to reset it. 100% / 1× everywhere is the faithful sound.
            </div>
            <div className="row small" style={{ gap: 14, marginTop: 8 }}>
              <label className="muted" title="Envelope type: 'faithful' uses each patch's decoded bit; or force every voice to sustain (hold) or pluck (decay).">
                envelope type{" "}
                <select value={tune.egMode} onChange={(e) => setTuneField("egMode", e.target.value as SynthParams["egMode"])}>
                  <option value="faithful">faithful (per-patch)</option>
                  <option value="sustain">force sustain</option>
                  <option value="pluck">force pluck</option>
                </select>
              </label>
              <label className="muted" title="Repeat the bar range the header marks as the loop, as the game's driver does.">
                <input type="checkbox" checked={tune.loops} onChange={(e) => setTuneField("loops", e.target.checked)} /> play loop repeat
              </label>
            </div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Track</th>
                <th>Bytes</th>
                <th>Events</th>
                <th>Notes</th>
                <th>Bends</th>
                <th>Aftertouch</th>
              </tr>
            </thead>
            <tbody>
              {trackStats.map((t) => (
                <tr key={t.index}>
                  <td className="muted">{t.index}</td>
                  <td className="muted small">{t.size}</td>
                  <td className="small">{t.events}</td>
                  <td className="small" style={{ color: "var(--amber)" }}>{t.notes}</td>
                  <td className="small">{t.bends}</td>
                  <td className="small">{t.touch}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {ins && (
            <div style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
              <div className="row small" style={{ marginBottom: 8 }}>
                <b>FM instrument editor</b>
                <label className="muted">patch</label>
                <select value={selInst} onChange={(e) => setSelInst(+e.target.value)}>
                  {insts.map((_, i) => (<option key={i} value={i}>#{i}</option>))}
                </select>
                <button className="btn small" onClick={previewInst}>♪ test note</button>
                <span className="muted small">edits feed ▶ Play and ⤓ Export</span>
              </div>
              <div className="row" style={{ gap: 16, flexWrap: "wrap" }}>
                <div>
                  <div className="small muted">routing</div>
                  <NumberField label="feedback (0-7)" value={ins.feedback} max={7} onChange={(v) => setInstField("feedback", v)} />
                  <NumberField label="con (1 FM / 0 add)" value={ins.con} max={127} onChange={(v) => setInstField("con", v)} />
                </div>
                <div>
                  <div className="small muted">modulator</div>
                  <NumberField label="mult (0-15)" value={ins.modMul} max={15} onChange={(v) => setInstField("modMul", v)} />
                  <NumberField label="level (0-63)" value={ins.modOut} max={63} onChange={(v) => setInstField("modOut", v)} />
                  <NumberField label="wave (0-3)" value={ins.modWave} max={3} onChange={(v) => setInstField("modWave", v)} />
                  <NumberField label="attack (0-15)" value={ins.modA} max={15} onChange={(v) => setInstField("modA", v)} />
                </div>
                <div>
                  <div className="small muted">carrier</div>
                  <NumberField label="mult (0-15)" value={ins.carMul} max={15} onChange={(v) => setInstField("carMul", v)} />
                  <NumberField label="level (0-63)" value={ins.carOut} max={63} onChange={(v) => setInstField("carOut", v)} />
                  <NumberField label="wave (0-3)" value={ins.carWave} max={3} onChange={(v) => setInstField("carWave", v)} />
                  <NumberField label="attack (0-15)" value={ins.carA} max={15} onChange={(v) => setInstField("carA", v)} />
                </div>
                <div>
                  <div className="small muted">HERAD macros</div>
                  <NumberField label="transpose (st)" value={ins.transpose} min={-128} max={127} onChange={(v) => setInstField("transpose", v)} />
                  <NumberField label="vel → car level" value={ins.carOutVel} min={-4} max={4} onChange={(v) => setInstField("carOutVel", v)} />
                  <NumberField label="slide ticks" value={ins.slideDur} max={255} onChange={(v) => setInstField("slideDur", v)} />
                  <NumberField label="slide step" value={ins.slideRange} min={-128} max={127} onChange={(v) => setInstField("slideRange", v)} />
                </div>
              </div>
              <div className="small muted" style={{ marginTop: 6 }}>
                Patch #{selInst} writes back to the 40-byte record at {hex(loaded.info.instOffset + selInst * 40)}; unedited
                fields and unknown bytes are preserved (byte-identical round-trip verified).
              </div>
            </div>
          )}
          <div className="small muted" style={{ marginTop: 10 }}>
            <b>▶ Play</b> runs a port of Dune's own AdLib driver (DNADL) feeding a YM3812 model: the song's real tempo
            (header speed word on the game's 200.3&nbsp;Hz timer), one monophonic channel per track, each instrument's
            transpose, pitch bends and slides, velocity and aftertouch shaping, and the header's bar loop — then the chip's
            FM depth, feedback, envelope timing, key-scale level and vibrato/tremolo. Audio is streamed a few seconds
            ahead, so playback starts at once and a tweak takes effect right at the playhead.
            <b> WebAudio FM</b> plays the same note timeline with a lighter synth. <b>⤓ MIDI</b> exports at the real tempo.
          </div>
        </Panel>
      )}
    </div>
  );
}
