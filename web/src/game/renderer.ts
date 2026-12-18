/**
 * Draws emulator frames into a canvas with selectable upscaling filters
 * (WebGL2; falls back to a 2D canvas with just pixels/smooth).
 *
 *   pixels   nearest-neighbour, hard square pixels
 *   sharp    "sharp bilinear": integer pre-scale then a 1-texel smooth edge
 *   smooth   plain bilinear
 *   scale2x  EPX/Scale2x pixel-art edge smoothing, then sharp
 *   scale4x  Scale2x applied twice, then sharp
 *   crt      scanlines + aperture-grille mask, a nod to a 1992 monitor
 */
import { fitRect, type AspectMode, type Rect } from "./config";
import { TINT_FS } from "./hdSky";

export type FilterId = "pixels" | "sharp" | "smooth" | "scale2x" | "scale4x" | "crt";

export const FILTERS: { id: FilterId; label: string }[] = [
  { id: "sharp", label: "Sharp pixels (recommended)" },
  { id: "pixels", label: "Raw pixels" },
  { id: "smooth", label: "Smooth" },
  { id: "scale2x", label: "Scale2x edges" },
  { id: "scale4x", label: "Scale4x edges" },
  { id: "crt", label: "CRT scanlines" },
];

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

// Scale2x (EPX): each source pixel becomes 2x2; a corner takes a neighbour's
// colour when two adjacent neighbours agree and the opposite ones don't.
const EPX_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform ivec2 uSize;
out vec4 o;
vec3 px(ivec2 p) { return texelFetch(uTex, clamp(p, ivec2(0), uSize - 1), 0).rgb; }
bool eq(vec3 a, vec3 b) { return all(lessThan(abs(a - b), vec3(0.002))); }
void main() {
  ivec2 op = ivec2(gl_FragCoord.xy);
  ivec2 s = op / 2;
  ivec2 q = op - s * 2;
  vec3 P = px(s), A = px(s + ivec2(0, -1)), B = px(s + ivec2(1, 0));
  vec3 C = px(s + ivec2(-1, 0)), D = px(s + ivec2(0, 1));
  vec3 r = P;
  if (q.x == 0 && q.y == 0) { if (eq(C, A) && !eq(C, D) && !eq(A, B)) r = A; }
  else if (q.x == 1 && q.y == 0) { if (eq(A, B) && !eq(A, C) && !eq(B, D)) r = B; }
  else if (q.x == 0 && q.y == 1) { if (eq(D, C) && !eq(D, B) && !eq(C, A)) r = C; }
  else { if (eq(B, D) && !eq(B, A) && !eq(D, C)) r = D; }
  o = vec4(r, 1.0);
}`;

const OUT_FS = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexSize;
uniform vec2 uOutSize;
uniform float uLines;
uniform int uMode;
uniform sampler2D uHd;
uniform sampler2D uMask;
uniform int uHdOn;
uniform vec4 uHdRect;
uniform float uHdGain;
in vec2 vUv;
out vec4 o;
vec3 sharp(vec2 uv) {
  vec2 texel = uv * uTexSize;
  vec2 scale = max(floor(uOutSize / uTexSize), vec2(1.0));
  vec2 cd = fract(texel) - 0.5;
  vec2 rr = 0.5 - 0.5 / scale;
  vec2 f = (cd - clamp(cd, -rr, rr)) * scale + 0.5;
  return texture(uTex, (floor(texel) + f) / uTexSize).rgb;
}
void main() {
  vec3 c;
  if (uMode == 0) {
    c = texelFetch(uTex, ivec2(min(floor(vUv * uTexSize), uTexSize - 1.0)), 0).rgb;
  } else if (uMode == 1) {
    c = texture(uTex, vUv).rgb;
  } else {
    c = sharp(vUv);
  }
  // HD picture behind the game's own foreground (mask: 1 = the game's pixel).
  if (uHdOn == 1) {
    vec2 r = (vUv - uHdRect.xy) / uHdRect.zw;
    if (r.x >= 0.0 && r.y >= 0.0 && r.x <= 1.0 && r.y <= 1.0) {
      float m = smoothstep(0.2, 0.8, texture(uMask, vUv).r);
      c = mix(texture(uHd, r).rgb * uHdGain, c, m);
    }
  }
  if (uMode == 3) {
    float row = fract(vUv.y * uLines);
    float scan = 0.55 + 0.45 * sin(row * 3.14159265);
    vec3 mask = vec3(0.82);
    int m = int(mod(gl_FragCoord.x, 3.0));
    if (m == 0) mask.r = 1.18; else if (m == 1) mask.g = 1.18; else mask.b = 1.18;
    c = clamp(c * scan * mask * 1.32, 0.0, 1.0);
  }
  o = vec4(c, 1.0);
}`;

/** An HD picture shown in this frame (see game/hdOverlay.ts). */
export interface FrameOverlay {
  /** Identifies the picture; it is uploaded once per key. */
  key: string;
  image: TexImageSource;
  /** Where it goes, in frame pixels (a room: 0, 0, 320, 152). */
  rect: { x: number; y: number; w: number; h: number };
  /** Frame-sized, 255 = the game's own pixel, 0 = the picture. */
  mask: Uint8Array;
  /** Brightness while the game fades the room in or out (1 = full). */
  gain: number;
  /**
   * A view lit by the sky: recolour the picture from the empty view at the
   * light it was painted for (`ref`) to the frame's colours (`cur`), both RGBA
   * 320×152 (see hdSky.ts). Done on the GPU when `version` changes.
   */
  tint?: { ref: Uint8Array; cur: Uint8Array; version: number };
}

/** The widest recoloured picture kept (larger pictures are drawn into this). */
const TINT_MAX_W = 2560;

interface Pass {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export class GameRenderer {
  readonly canvas: HTMLCanvasElement;
  filter: FilterId = "sharp";
  aspect: AspectMode = "4:3";
  integer = false;
  /** Picture rect in CSS pixels, relative to the canvas (for mouse mapping). */
  view: Rect = { x: 0, y: 0, w: 1, h: 1 };
  frameW = 0;
  frameH = 0;
  readonly webgl: boolean;

  private gl: WebGL2RenderingContext | null;
  private ctx2d: CanvasRenderingContext2D | null = null;
  private src: WebGLTexture | null = null;
  private epx: WebGLProgram | null = null;
  private out: WebGLProgram | null = null;
  private passes: Pass[] = [];
  private raf = 0;
  private pending: { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null; overlay: FrameOverlay | null } | null = null;
  private overlay: FrameOverlay | null = null;
  /** One texture per HD picture, uploaded ahead of time (see preloadOverlays). */
  private hdTexs = new Map<string, { tex: WebGLTexture; image: TexImageSource }>();
  private maskTex: WebGLTexture | null = null;
  private tintProg: WebGLProgram | null = null;
  /** Per sky-lit picture: its recoloured copy, and the colours it was made for. */
  private tinted = new Map<string, { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number; ref: Uint8Array | null; refTex: WebGLTexture; version: number }>();
  private curTex: WebGLTexture | null = null;
  private curVersion = -1;
  private scratch: ImageData | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = canvas.getContext("webgl2", { preserveDrawingBuffer: true, antialias: false, alpha: false });
    this.webgl = !!this.gl;
    if (this.gl) this.initGl(this.gl);
    else this.ctx2d = canvas.getContext("2d");
  }

  private initGl(gl: WebGL2RenderingContext) {
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "shader error");
      return s;
    };
    const link = (fs: string) => {
      const p = gl.createProgram()!;
      gl.attachShader(p, compile(gl.VERTEX_SHADER, VS));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.bindAttribLocation(p, 0, "aPos");
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || "link error");
      return p;
    };
    this.epx = link(EPX_FS);
    this.out = link(OUT_FS);
    this.tintProg = link(TINT_FS);
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.src = this.makeTex();
    this.maskTex = this.makeTex();
    this.curTex = this.makeTex();
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  private makeTex(): WebGLTexture {
    const gl = this.gl!;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** Queue a frame from the emulator (and its HD overlay, if any); drawn on the next animation frame. */
  pushFrame(w: number, h: number, rgb: Uint8Array | null, rgba: Uint8Array | null, overlay: FrameOverlay | null = null) {
    this.pending = { w, h, rgb, rgba, overlay };
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  /** Redraw now (after a filter/size change). */
  redraw() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  private flush() {
    this.raf = 0;
    if (this.pending) {
      const { w, h, rgb, rgba, overlay } = this.pending;
      this.pending = null;
      this.upload(w, h, rgb, rgba);
      this.uploadOverlay(overlay, w, h);
    }
    this.draw();
  }

  private upload(w: number, h: number, rgb: Uint8Array | null, rgba: Uint8Array | null) {
    this.frameW = w;
    this.frameH = h;
    const gl = this.gl;
    if (gl) {
      gl.bindTexture(gl.TEXTURE_2D, this.src);
      if (rgba) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      else if (rgb) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, w, h, 0, gl.RGB, gl.UNSIGNED_BYTE, rgb);
      return;
    }
    if (!this.scratch || this.scratch.width !== w || this.scratch.height !== h) this.scratch = new ImageData(w, h);
    const d = this.scratch.data;
    if (rgba) d.set(rgba.subarray(0, d.length));
    else if (rgb) for (let i = 0, j = 0; j < d.length; i += 3, j += 4) {
      d[j] = rgb[i];
      d[j + 1] = rgb[i + 1];
      d[j + 2] = rgb[i + 2];
      d[j + 3] = 255;
    }
  }

  private uploadOverlay(o: FrameOverlay | null, w: number, h: number) {
    const gl = this.gl;
    this.overlay = gl && o && o.mask.length >= w * h ? o : null;
    if (!gl || !this.overlay) return;
    const have = this.hdTexs.get(o!.key);
    if (!have || have.image !== o!.image) this.uploadHd(o!.key, o!.image);
    if (o!.tint) this.tint(o!);
    gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, o!.mask);
  }

  /** Recolour a sky-lit picture to the frame's colours (only when they, or the picture, changed). */
  private tint(o: FrameOverlay) {
    const gl = this.gl!;
    const t = o.tint!;
    const src = this.hdTexs.get(o.key);
    if (!src) return;
    const img = o.image as { width: number; height: number };
    const w = Math.min(TINT_MAX_W, img.width || 1);
    const h = Math.max(1, Math.round(((img.height || 1) * w) / (img.width || 1)));
    let d = this.tinted.get(o.key);
    if (!d) {
      d = { tex: this.makeTex(), fbo: gl.createFramebuffer()!, w: 0, h: 0, ref: null, refTex: this.makeTex(), version: -1 };
      this.tinted.set(o.key, d);
    }
    if (d.w !== w || d.h !== h) {
      // Sized storage can't be resized: a new texture for the new size.
      gl.deleteTexture(d.tex);
      d.tex = this.makeTex();
      gl.bindTexture(gl.TEXTURE_2D, d.tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, d.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, d.tex, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      d.w = w;
      d.h = h;
      d.version = -1;
    }
    if (d.ref !== t.ref) {
      gl.bindTexture(gl.TEXTURE_2D, d.refTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 320, 152, 0, gl.RGBA, gl.UNSIGNED_BYTE, t.ref);
      d.ref = t.ref;
      d.version = -1;
    }
    if (this.curVersion !== t.version) {
      gl.bindTexture(gl.TEXTURE_2D, this.curTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 320, 152, 0, gl.RGBA, gl.UNSIGNED_BYTE, t.cur);
      this.curVersion = t.version;
    }
    if (d.version === t.version) return;
    gl.useProgram(this.tintProg);
    gl.bindFramebuffer(gl.FRAMEBUFFER, d.fbo);
    gl.viewport(0, 0, w, h);
    const u = (n: string) => gl.getUniformLocation(this.tintProg!, n);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, d.refTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.curTex);
    gl.uniform1i(u("uHd"), 0);
    gl.uniform1i(u("uRef"), 1);
    gl.uniform1i(u("uCur"), 2);
    gl.uniform2f(u("uOut"), w, h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, d.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    d.version = t.version;
  }

  private uploadHd(key: string, image: TexImageSource) {
    const gl = this.gl!;
    let t = this.hdTexs.get(key);
    if (!t) {
      t = { tex: this.makeTex(), image };
      this.hdTexs.set(key, t);
    }
    t.image = image;
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /**
   * Upload the HD pictures now, so the first frame of a room already has its
   * picture (uploading and mipmapping a 2K image takes a frame or two), and
   * drop the ones no longer in the profile.
   */
  preloadOverlays(pictures: { key: string; image: TexImageSource }[]) {
    const gl = this.gl;
    if (!gl) return;
    const keep = new Set(pictures.map((p) => p.key));
    for (const [k, t] of this.hdTexs)
      if (!keep.has(k)) {
        gl.deleteTexture(t.tex);
        this.hdTexs.delete(k);
      }
    for (const [k, t] of this.tinted)
      if (!keep.has(k) || this.hdTexs.get(k)?.image !== pictures.find((p) => p.key === k)?.image) {
        gl.deleteTexture(t.tex);
        gl.deleteTexture(t.refTex);
        gl.deleteFramebuffer(t.fbo);
        this.tinted.delete(k);
      }
    for (const p of pictures) if (this.hdTexs.get(p.key)?.image !== p.image) this.uploadHd(p.key, p.image);
  }

  /** Is an HD picture showing in the current frame? Its key, or "". */
  get overlayKey(): string {
    return this.overlay?.key ?? "";
  }

  /** Match the canvas backing store to its CSS size. */
  private resize(): { cw: number; ch: number; dpr: number } {
    const dpr = window.devicePixelRatio || 1;
    const cw = this.canvas.clientWidth || 640;
    const ch = this.canvas.clientHeight || 480;
    const bw = Math.max(1, Math.round(cw * dpr));
    const bh = Math.max(1, Math.round(ch * dpr));
    if (this.canvas.width !== bw || this.canvas.height !== bh) {
      this.canvas.width = bw;
      this.canvas.height = bh;
    }
    return { cw, ch, dpr };
  }

  private ensurePasses(n: number) {
    const gl = this.gl!;
    for (let i = 0; i < n; i++) {
      const w = this.frameW << (i + 1);
      const h = this.frameH << (i + 1);
      let p = this.passes[i];
      if (!p) {
        p = { tex: this.makeTex(), fbo: gl.createFramebuffer()!, w: 0, h: 0 };
        this.passes[i] = p;
      }
      if (p.w !== w || p.h !== h) {
        gl.bindTexture(gl.TEXTURE_2D, p.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.fbo);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, p.tex, 0);
        p.w = w;
        p.h = h;
      }
    }
  }

  draw() {
    const { cw, ch, dpr } = this.resize();
    const fw = this.frameW || 320;
    const fh = this.frameH || 200;
    this.view = fitRect(fw, fh, cw, ch, this.aspect, this.integer);
    const v = this.view;
    const gl = this.gl;
    if (!gl) {
      const c = this.ctx2d;
      if (!c) return;
      c.fillStyle = "#000";
      c.fillRect(0, 0, this.canvas.width, this.canvas.height);
      if (!this.scratch) return;
      const tmp = document.createElement("canvas");
      tmp.width = fw;
      tmp.height = fh;
      tmp.getContext("2d")!.putImageData(this.scratch, 0, 0);
      c.imageSmoothingEnabled = this.filter === "smooth";
      c.drawImage(tmp, v.x * dpr, v.y * dpr, v.w * dpr, v.h * dpr);
      return;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.frameW) return;

    let tex = this.src!;
    let tw = fw;
    let th = fh;
    const epxPasses = this.filter === "scale2x" ? 1 : this.filter === "scale4x" ? 2 : 0;
    if (epxPasses) {
      this.ensurePasses(epxPasses);
      gl.useProgram(this.epx);
      for (let i = 0; i < epxPasses; i++) {
        const p = this.passes[i];
        gl.bindFramebuffer(gl.FRAMEBUFFER, p.fbo);
        gl.viewport(0, 0, p.w, p.h);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(gl.getUniformLocation(this.epx!, "uTex"), 0);
        gl.uniform2i(gl.getUniformLocation(this.epx!, "uSize"), tw, th);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        tex = p.tex;
        tw = p.w;
        th = p.h;
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    const ow = v.w * dpr;
    const oh = v.h * dpr;
    gl.viewport(Math.round(v.x * dpr), Math.round(this.canvas.height - (v.y + v.h) * dpr), Math.round(ow), Math.round(oh));
    gl.useProgram(this.out);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const u = (n: string) => gl.getUniformLocation(this.out!, n);
    const mode = this.filter === "pixels" ? 0 : this.filter === "smooth" ? 1 : this.filter === "crt" ? 3 : 2;
    gl.uniform1i(u("uTex"), 0);
    gl.uniform2f(u("uTexSize"), tw, th);
    gl.uniform2f(u("uOutSize"), ow, oh);
    gl.uniform1f(u("uLines"), fh);
    gl.uniform1i(u("uMode"), mode);
    const o = this.overlay;
    gl.uniform1i(u("uHdOn"), o ? 1 : 0);
    gl.uniform1i(u("uHd"), 1);
    gl.uniform1i(u("uMask"), 2);
    if (o) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, (o.tint ? this.tinted.get(o.key)?.tex : null) ?? this.hdTexs.get(o.key)?.tex ?? null);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u("uHdRect"), o.rect.x / fw, o.rect.y / fh, o.rect.w / fw, o.rect.h / fh);
      gl.uniform1f(u("uHdGain"), o.gain);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
