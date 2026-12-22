/**
 * The game's screen effects over the Play tab's screen (game/screenFx.ts):
 * when what's shown changes (`look`), the screen as it was stays on this
 * layer until the next one is ready, then the effect runs from one to the
 * other, HD pictures and everybody in them included, and the layer goes
 * away. It takes both from the canvases on the screen, so it doesn't matter
 * who draws them. Clicks go through it: nobody has to wait for an effect.
 */
import { type MutableRefObject, type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type { RGB } from "../codecs/sprite";
import { effectBetween, type Look } from "../game/fxRules";
import { GAME_TICK_HZ } from "../game/globeScreen";
import { FX_H, FX_W, type FxName, type FxRun, paintFx, startFx } from "../game/screenFx";

/** Canvas pixels per pixel of the game. */
const SCALE = 4;
const W = FX_W * SCALE;
const H = FX_H * SCALE;
/** the longest the old screen waits for the next one */
const PATIENCE_MS = 2500;
/** the effects that leave the panel alone */
const ROOM_ONLY: ReadonlySet<FxName> = new Set(["room", "globe", "flip", "page", "pageBack", "collapse", "message", "pulse", "pulseMore", "vision"]);
const FLAT: ReadonlySet<FxName> = new Set(["pulse", "pulseMore", "vision"]);

/** What the canvases inside `stage` show, at 4 pixels per pixel of the game (null: it isn't on the page). */
function snapshot(stage: HTMLElement, skip: HTMLCanvasElement | null): Uint32Array | null {
  const box = stage.getBoundingClientRect();
  if (box.width < 32) return null;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  const k = W / box.width;
  const list = [...stage.querySelectorAll("canvas")]
    .filter((x) => x !== skip && x.width && x.height)
    .map((el, i) => ({ el, i, css: getComputedStyle(el), at: el.getBoundingClientRect() }))
    .filter((x) => x.at.width > 0 && x.at.height > 0 && x.css.visibility !== "hidden")
    .sort((a, b) => (+a.css.zIndex || 0) - (+b.css.zIndex || 0) || a.i - b.i);
  for (const { el, css, at } of list) {
    ctx.imageSmoothingEnabled = css.imageRendering !== "pixelated";
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = +css.opacity || 0;
    const x = Math.round((at.left - box.left) * k);
    const y = Math.round((at.top - box.top) * k);
    ctx.drawImage(el, x, y, Math.round((at.right - box.left) * k) - x, Math.round((at.bottom - box.top) * k) - y);
  }
  return new Uint32Array(ctx.getImageData(0, 0, W, H).data.buffer);
}

const word = (c: RGB) => (0xff000000 | (c[2] << 16) | (c[1] << 8) | c[0]) >>> 0;

export interface ScreenFxProps {
  /** the box with the picture and the panel, 320×200 at its top */
  stage: RefObject<HTMLElement | null>;
  look: Look;
  /** what `look` says is on the canvases (or will be once this render's effects have run) */
  ready: boolean;
  on: boolean;
  /** another one: the next change comes without an effect (another save) */
  epoch: unknown;
  /** an effect over the screen as it is (Paul's visions), each time `n` changes */
  pulse?: { n: number; fx: FxName };
  /** the paper's colours and those of its back, for a page turned */
  fold?: readonly (readonly [RGB, RGB])[];
  /** the colour of the band ahead of the globe */
  band?: RGB;
  /** set while an effect runs or waits */
  busy?: MutableRefObject<boolean>;
}

interface Pending {
  fx: FxName;
  before: Uint32Array;
}

export function ScreenFx(p: ScreenFxProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const was = useRef({ look: p.look, epoch: p.epoch });
  const pending = useRef<Pending | null>(null);
  const run = useRef<{ stop: () => void } | null>(null);
  const colours = useRef(p);
  colours.current = p;
  const stop = () => {
    run.current?.stop();
    run.current = null;
    pending.current = null;
    if (ref.current) {
      ref.current.style.display = "none";
      ref.current.dataset.fx = "";
    }
    if (p.busy) p.busy.current = false;
  };
  // While rendering, the page still shows the screen before: the moment to keep it.
  if (was.current.look !== p.look || was.current.epoch !== p.epoch) {
    const fx = p.on && was.current.epoch === p.epoch ? effectBetween(was.current.look, p.look) : null;
    was.current = { look: p.look, epoch: p.epoch };
    const before = fx && p.stage.current ? snapshot(p.stage.current, null) : null;
    pending.current = fx && before ? { fx, before } : null;
    run.current?.stop();
    run.current = null;
  }

  const show = (data: Uint32Array, roomOnly: boolean) => {
    const c = ref.current;
    if (!c) return;
    const img = new ImageData(new Uint8ClampedArray(data.buffer as ArrayBuffer), W, H);
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    ctx.putImageData(img, 0, 0, 0, 0, W, roomOnly ? 152 * SCALE : H);
    c.style.display = "block";
  };

  const start = (fx: FxName, before: Uint32Array, after: Uint32Array) => {
    const c = ref.current;
    if (!c) return;
    const effect: FxRun = startFx(fx);
    const out = new Uint32Array(W * H);
    const { fold, band } = colours.current;
    const pics = { before, after, scale: SCALE, flat: FLAT.has(fx), band: band && word(band), fold: fold && new Map(fold.map(([a, b]) => [word(a), word(b)])) };
    let raf = 0;
    let due = 0;
    const t0 = performance.now();
    c.dataset.fx = fx;
    c.dataset.ran = `${c.dataset.ran ?? ""} ${fx}`.trim();
    if (p.busy) p.busy.current = true;
    const frame = () => {
      const ticks = ((performance.now() - t0) * GAME_TICK_HZ) / 1000;
      let moved = false;
      while (ticks >= due) {
        if (!effect.next()) return stop();
        due += effect.wait;
        moved = true;
      }
      if (moved) {
        paintFx(effect.map, pics, out);
        show(out, false);
      }
      raf = requestAnimationFrame(frame);
    };
    run.current = { stop: () => cancelAnimationFrame(raf) };
    frame();
  };

  // the screen before stays up at once…
  useLayoutEffect(() => {
    const w = pending.current;
    if (w && !run.current) {
      show(w.before, ROOM_ONLY.has(w.fx));
      if (ref.current) ref.current.dataset.fx = "waiting";
    } else if (!w && !run.current && ref.current && ref.current.style.display !== "none") stop();
  });
  // …and once the next one is drawn, the effect goes from one to the other
  useEffect(() => {
    if (!pending.current) return;
    if (p.busy) p.busy.current = true;
    const go = () => {
      const w = pending.current;
      const stage = colours.current.stage.current;
      if (!w) return;
      pending.current = null;
      const after = stage && snapshot(stage, ref.current);
      if (after) start(w.fx, w.before, after);
      else stop();
    };
    let raf = 0;
    let timer = 0;
    if (p.ready) raf = requestAnimationFrame(() => (raf = requestAnimationFrame(go)));
    else timer = window.setTimeout(go, PATIENCE_MS);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
    };
  }, [p.look, p.ready, p.epoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const pulse = p.pulse?.n ?? 0;
  const pulsed = useRef(pulse);
  useEffect(() => {
    if (pulse === pulsed.current) return;
    pulsed.current = pulse;
    if (!p.on || !p.pulse || !p.stage.current || pending.current || run.current) return;
    const now = snapshot(p.stage.current, ref.current);
    if (now) start(p.pulse.fx, now, now);
  }, [pulse]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => stop, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <canvas ref={ref} width={W} height={H} data-testid="play-fx" data-fx="" style={{ position: "absolute", left: 0, top: 0, width: "100%", aspectRatio: "320 / 200", zIndex: 6, pointerEvents: "none", display: "none" }} />;
}
