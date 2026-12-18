/**
 * Plays the emulator's mono sample stream through WebAudio with a small ring
 * buffer (AudioWorklet; ScriptProcessor where worklets are unavailable, e.g.
 * plain-http LAN addresses).
 */

const WORKLET = `
class RedunePlayer extends AudioWorkletProcessor {
  constructor() {
    super();
    this.cap = 16384; this.buf = new Float32Array(this.cap);
    this.r = 0; this.n = 0; this.started = false;
    this.port.onmessage = (e) => {
      const s = e.data;
      if (s === "clear") { this.r = 0; this.n = 0; this.started = false; return; }
      for (let i = 0; i < s.length; i++) {
        if (this.n === this.cap) { this.r = (this.r + 1) % this.cap; this.n--; }
        this.buf[(this.r + this.n) % this.cap] = s[i]; this.n++;
      }
      // Keep latency bounded: drop the oldest audio beyond ~180 ms.
      const max = Math.round(sampleRate * 0.18);
      if (this.n > max) { const d = this.n - max; this.r = (this.r + d) % this.cap; this.n = max; }
    };
  }
  process(_in, outputs) {
    const out = outputs[0];
    const ch = out[0];
    if (!this.started) {
      if (this.n >= 1024) this.started = true;
      else { for (const c of out) c.fill(0); return true; }
    }
    for (let i = 0; i < ch.length; i++) {
      let v = 0;
      if (this.n > 0) { v = this.buf[this.r]; this.r = (this.r + 1) % this.cap; this.n--; }
      ch[i] = v;
    }
    for (let c = 1; c < out.length; c++) out[c].set(ch);
    if (this.n === 0) this.started = false;
    return true;
  }
}
registerProcessor("redune-player", RedunePlayer);
`;

export class DosAudio {
  readonly ctx: AudioContext;
  private gain: GainNode;
  private node: AudioWorkletNode | ScriptProcessorNode | null = null;
  private queue: Float32Array[] = [];
  private queued = 0;
  private ready: Promise<void>;
  /** Peak level of recent audio (0..1), for a meter. */
  peak = 0;
  /** Total samples received. */
  received = 0;

  constructor(sampleRate: number) {
    this.ctx = new AudioContext({ sampleRate, latencyHint: "interactive" });
    this.gain = this.ctx.createGain();
    this.gain.connect(this.ctx.destination);
    this.ready = this.setup();
  }

  private async setup() {
    if (this.ctx.audioWorklet) {
      try {
        const url = URL.createObjectURL(new Blob([WORKLET], { type: "text/javascript" }));
        await this.ctx.audioWorklet.addModule(url);
        URL.revokeObjectURL(url);
        const n = new AudioWorkletNode(this.ctx, "redune-player", { numberOfInputs: 0, outputChannelCount: [2] });
        n.connect(this.gain);
        this.node = n;
        return;
      } catch {
        /* fall back below */
      }
    }
    const sp = this.ctx.createScriptProcessor(2048, 0, 2);
    sp.onaudioprocess = (e) => {
      const L = e.outputBuffer.getChannelData(0);
      let i = 0;
      while (i < L.length && this.queue.length) {
        const head = this.queue[0];
        const take = Math.min(head.length, L.length - i);
        L.set(head.subarray(0, take), i);
        i += take;
        this.queued -= take;
        if (take === head.length) this.queue.shift();
        else this.queue[0] = head.subarray(take);
      }
      L.fill(0, i);
      e.outputBuffer.getChannelData(1).set(L);
    };
    sp.connect(this.gain);
    this.node = sp;
  }

  push(samples: Float32Array) {
    this.received += samples.length;
    let p = 0;
    for (let i = 0; i < samples.length; i += 4) {
      const a = Math.abs(samples[i]);
      if (a > p) p = a;
    }
    this.peak = Math.max(p, this.peak * 0.9);
    const n = this.node;
    if (!n) return;
    if (n instanceof AudioWorkletNode) n.port.postMessage(samples.slice());
    else {
      this.queue.push(samples.slice());
      this.queued += samples.length;
      while (this.queued > this.ctx.sampleRate * 0.25 && this.queue.length > 1) this.queued -= this.queue.shift()!.length;
    }
  }

  setVolume(v: number) {
    this.gain.gain.value = v;
  }

  async resume() {
    await this.ready;
    if (this.ctx.state === "suspended") await this.ctx.resume().catch(() => {});
  }

  close() {
    this.node?.disconnect();
    this.ctx.close().catch(() => {});
  }
}
