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
  } else if (uMode == 2) {
    c = sharp(vUv);
  } else {
    c = sharp(vUv);
    float row = fract(vUv.y * uLines);
    float scan = 0.55 + 0.45 * sin(row * 3.14159265);
    vec3 mask = vec3(0.82);
    int m = int(mod(gl_FragCoord.x, 3.0));
    if (m == 0) mask.r = 1.18; else if (m == 1) mask.g = 1.18; else mask.b = 1.18;
    c = clamp(c * scan * mask * 1.32, 0.0, 1.0);
  }
  o = vec4(c, 1.0);
}`;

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
  private pending: { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null } | null = null;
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
    const vb = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.src = this.makeTex();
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

  /** Queue a frame from the emulator; drawn on the next animation frame. */
  pushFrame(w: number, h: number, rgb: Uint8Array | null, rgba: Uint8Array | null) {
    this.pending = { w, h, rgb, rgba };
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  /** Redraw now (after a filter/size change). */
  redraw() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  private flush() {
    this.raf = 0;
    if (this.pending) {
      const { w, h, rgb, rgba } = this.pending;
      this.pending = null;
      this.upload(w, h, rgb, rgba);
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
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
