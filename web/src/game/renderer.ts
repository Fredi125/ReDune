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
import { TINT_GLSL } from "./hdSky";
import { MAX_PLACED, type CharLayer } from "./hdChars";
import { ROOM_H, ROOM_W } from "./hdOverlay";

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
${TINT_GLSL}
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
uniform int uTint;
// A mosaic of the room, per band of 8 rows (block size, the block's pixel): 0 = none.
uniform int uMosaicOn;
// The flip (Paul's mirror): the picture squeezed to this share of its height, round row 76.
uniform float uSquash;
// What was shown before the picture began to change (a copy of this very view), where it still is.
uniform int uOldOn;
uniform sampler2D uOld;
uniform sampler2D uOldMask;
uniform float uOldSquash;
// The pool's ring (hdTransitions.ts): its number, 0 = none.
uniform float uRing;
uniform vec3 uMosaic[${ROOM_H / 8}];
// Characters moved to their spots in the picture (hdChars.ts placeCharacters):
// which figure the game drew at each room pixel, and each figure's boxes in
// room pixels (where the game drew it, where it goes) and cut line.
const int MAX_CHARS = ${MAX_PLACED};
uniform int uChars;
uniform sampler2D uCharIdx;
uniform vec4 uCharSrc[MAX_CHARS];
uniform vec4 uCharDst[MAX_CHARS];
uniform vec2 uCharCut[MAX_CHARS];
// Figures with an HD picture: where it is in the atlas (0-1; negative width =
// mirrored, negative height = flipped; zero width = none, the game's pixels),
// their slot, and per room pixel one bit per slot: the furniture hides that
// slot's figure there (hdChars.ts slotCovers).
uniform sampler2D uCharPic;
uniform highp usampler2D uCharCov;
uniform vec4 uCharUv[MAX_CHARS];
uniform int uCharSlot[MAX_CHARS];
// A picture lit by the sky (a vehicle, hdVehicles.ts): its colour map from
// daylight to the light shown, 3 rows of (r, g, b, offset); identity otherwise.
uniform vec4 uCharTint[MAX_CHARS * 3];
in vec2 vUv;
out vec4 o;
// Where the sharp filter reads the frame, in its pixels.
vec2 sharpAt(vec2 uv) {
  vec2 texel = uv * uTexSize;
  vec2 scale = max(floor(uOutSize / uTexSize), vec2(1.0));
  vec2 cd = fract(texel) - 0.5;
  vec2 rr = 0.5 - 0.5 / scale;
  vec2 f = (cd - clamp(cd, -rr, rr)) * scale + 0.5;
  return floor(texel) + f;
}
vec3 sharp(vec2 uv) {
  return texture(uTex, sharpAt(uv) / uTexSize).rgb;
}
// The game's own pixels round a point of the frame, blended as the filter
// does but without the ones an HD picture (or the one before) covers: their
// colours would show as a fringe, most of all in a dissolve, where every
// second pixel is covered.
vec3 ownPixels(vec2 t, vec3 plain) {
  vec2 b = t - 0.5, i = floor(b), w = b - i;
  vec2 size = vec2(uHdOn == 1 ? textureSize(uMask, 0) : textureSize(uOldMask, 0));
  vec3 sum = vec3(0.0);
  float n = 0.0;
  for (int k = 0; k < 4; k++) {
    vec2 q = vec2(float(k & 1), float(k >> 1));
    vec2 p = clamp(i + q, vec2(0.0), uTexSize - 1.0);
    ivec2 f = ivec2((p + 0.5) / uTexSize * size);
    float m = uHdOn == 1 ? step(0.5, texelFetch(uMask, f, 0).r) : 1.0;
    if (uOldOn == 1 && uOldSquash >= 1.0) m *= 1.0 - step(0.5, texelFetch(uOldMask, f, 0).r);
    m *= mix(1.0 - w.x, w.x, q.x) * mix(1.0 - w.y, w.y, q.y);
    sum += texelFetch(uTex, ivec2(p), 0).rgb * m;
    n += m;
  }
  return n > 0.004 ? sum / n : plain;
}
float coveredAt(ivec2 p, int slot) {
  p = clamp(p, ivec2(0), ivec2(${ROOM_W - 1}, ${ROOM_H - 1}));
  uvec4 v = texelFetch(uCharCov, p, 0);
  uint b = slot < 8 ? v.r : slot < 16 ? v.g : slot < 24 ? v.b : v.a;
  return float((b >> uint(slot & 7)) & 1u);
}
// How much of the figure the furniture in front hides at room point sp
// (0-1, interpolated, so the edge is smooth at HD sizes).
float covered(vec2 sp, int slot) {
  vec2 f = sp - 0.5;
  ivec2 i = ivec2(floor(f));
  vec2 w = fract(f);
  float a = coveredAt(i, slot), b = coveredAt(i + ivec2(1, 0), slot);
  float cc = coveredAt(i + ivec2(0, 1), slot), d = coveredAt(i + ivec2(1, 1), slot);
  return smoothstep(0.25, 0.75, mix(mix(a, b, w.x), mix(cc, d, w.x), w.y));
}
// Where a point of the squeezed picture is when it's open (rows of the room, 0-1).
float opened(float y, float squash) { return 0.5 + (y - 0.5) / max(squash, 1e-3); }
// The ring over the pool: how far it bends the picture at room point rp (xy, room pixels), and how much light it adds (z).
vec3 ringAt(vec2 rp) {
  float lower = step(92.0, rp.y);
  vec2 e = vec2((rp.x - 178.0) / 8.0, (rp.y - 92.0) * mix(2.0, 1.0, lower));
  float d = length(e);
  vec2 g = vec2(e.x / 8.0, e.y * mix(2.0, 1.0, lower)) / max(d, 1e-3);
  float gl = max(length(g), 1e-3);
  float t = (d - uRing) / gl;                        // room pixels from the crest
  float w = exp(-t * t / 5.0);
  // fades as it runs out, and stays on the water (rows 71-149 of the original)
  float on = smoothstep(70.0, 74.0, rp.y) * (1.0 - smoothstep(145.0, 150.0, rp.y)) * (1.0 - smoothstep(40.0, 66.0, uRing));
  return vec3(g / gl * t * w * 1.1, (t < 0.0 ? 0.16 : -0.10) * abs(t) * w) * on;
}
void main() {
  // One output pixel in room rows (for a smooth cut line), taken here where
  // every pixel runs the same code.
  float roomPx = fwidth(vUv.y) * ${ROOM_H}.0 / max(uHdRect.w, 1e-6);
  // How fast room coordinates change per output pixel, for the figure
  // pictures' mipmap level: texture() inside the per-figure branch would get
  // broken derivatives at a box's edge (a blurred line down its side).
  vec2 rpAll = (vUv - uHdRect.xy) / max(uHdRect.zw, vec2(1e-6)) * vec2(${ROOM_W}.0, ${ROOM_H}.0);
  vec2 rpDx = dFdx(rpAll), rpDy = dFdy(rpAll);
  // Mid-mosaic, the room's layers are all read at the pixel the block takes
  // its colour from (the game's own pixels are mosaicked already).
  vec2 uv = vUv;
  if (uHdOn == 1 && uSquash < 1.0 && rpAll.y >= 0.0 && rpAll.y < ${ROOM_H}.0) uv.y = uHdRect.y + opened(rpAll.y / ${ROOM_H}.0, uSquash) * uHdRect.w;
  if (uHdOn == 1 && uMosaicOn == 1) {
    vec2 rr = rpAll / vec2(${ROOM_W}.0, ${ROOM_H}.0);
    if (rr.x >= 0.0 && rr.y >= 0.0 && rr.x < 1.0 && rr.y < 1.0) {
      vec2 p = floor(rpAll);
      vec3 mo = uMosaic[clamp(int(p.y) / 8, 0, ${ROOM_H / 8 - 1})];
      if (mo.x > 0.0) {
        vec2 s = min(p - mod(p, mo.x) + mo.yz, vec2(${ROOM_W - 1}.0, ${ROOM_H - 1}.0));
        uv = uHdRect.xy + (s + 0.5) / vec2(${ROOM_W}.0, ${ROOM_H}.0) * uHdRect.zw;
      }
    }
  }
  vec3 c;
  if (uMode == 0) {
    c = texelFetch(uTex, ivec2(min(floor(vUv * uTexSize), uTexSize - 1.0)), 0).rgb;
  } else if (uMode == 1) {
    c = texture(uTex, vUv).rgb;
  } else {
    c = sharp(vUv);
  }
  if (uMode != 0 && (uHdOn == 1 || uOldOn == 1) && vUv.y < ${ROOM_H / 200} && uSquash >= 1.0) c = ownPixels(uMode == 1 ? vUv * uTexSize : sharpAt(vUv), c);
  // HD picture behind the game's own foreground (mask: 1 = the game's pixel).
  if (uHdOn == 1) {
    vec2 r = (uv - uHdRect.xy) / uHdRect.zw;
    vec3 wave = uRing > 0.0 ? ringAt(r * vec2(${ROOM_W}.0, ${ROOM_H}.0)) : vec3(0.0);
    if (r.x >= 0.0 && r.y >= 0.0 && r.x <= 1.0 && r.y <= 1.0) {
      float m = smoothstep(0.2, 0.8, texture(uMask, uv).r);
      vec3 h = texture(uHd, clamp(r + wave.xy / vec2(${ROOM_W}.0, ${ROOM_H}.0), 0.0, 1.0)).rgb * (1.0 + wave.z);
      if (uTint == 1) h = tintHd(h, r);
      c = mix(h * uHdGain, c, m);
      // The figures, at their spots, under the game's own foreground (the cursor).
      if (uChars > 0 && m < 0.5) {
        vec2 rp = r * vec2(${ROOM_W}.0, ${ROOM_H}.0);
        for (int k = 0; k < MAX_CHARS; k++) {
          if (k >= uChars) break;
          vec4 d = uCharDst[k];
          vec2 q = (rp - d.xy) / d.zw;
          if (q.x < 0.0 || q.y < 0.0 || q.x >= 1.0 || q.y >= 1.0) continue;
          float line = uCharCut[k].x + uCharCut[k].y * q.x;
          vec4 pu = uCharUv[k];
          if (pu.z != 0.0) {
            // Its HD picture over the whole box, hidden by the furniture in
            // front where the game's figure was, and below the cut.
            float edge = clamp((line - rp.y) / max(roomPx, 1e-4) + 0.5, 0.0, 1.0);
            if (edge <= 0.0) continue;
            vec2 sp0 = uCharSrc[k].xy + q * uCharSrc[k].zw;
            float keep = edge * (1.0 - covered(sp0, uCharSlot[k]));
            if (keep <= 0.0) continue;
            vec2 pq = vec2(pu.z < 0.0 ? 1.0 - q.x : q.x, pu.w < 0.0 ? 1.0 - q.y : q.y);
            vec2 g = abs(pu.zw) / d.zw;
            vec4 t = textureGrad(uCharPic, pu.xy + pq * abs(pu.zw), rpDx * g, rpDy * g);
            // premultiplied: the offset scales with the alpha
            vec4 r0 = uCharTint[k * 3], r1 = uCharTint[k * 3 + 1], r2 = uCharTint[k * 3 + 2];
            t.rgb = clamp(vec3(dot(r0.xyz, t.rgb) + r0.w * t.a, dot(r1.xyz, t.rgb) + r1.w * t.a, dot(r2.xyz, t.rgb) + r2.w * t.a), 0.0, t.a);
            c = c * (1.0 - t.a * keep) + t.rgb * keep * uHdGain;
            continue;
          }
          if (rp.y >= line) continue;
          vec2 sp = uCharSrc[k].xy + q * uCharSrc[k].zw;
          ivec2 si = ivec2(floor(sp));
          if (abs(texelFetch(uCharIdx, si, 0).r * 255.0 - float(k + 1)) > 0.5) continue;
          vec2 fr = sp / vec2(${ROOM_W}.0, ${ROOM_H}.0);
          if (uSquash < 1.0) fr.y = 0.5 + (fr.y - 0.5) * uSquash;
          vec2 fuv = uHdRect.xy + fr * uHdRect.zw;
          c = texelFetch(uTex, ivec2(min(floor(fuv * uTexSize), uTexSize - 1.0)), 0).rgb;
        }
      }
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
  // The picture before, where the game hasn't drawn over it yet (the new one, on its own pixels, goes first).
  if (uOldOn == 1) {
    vec2 q = vec2(vUv.x, vUv.y / ${ROOM_H / 200});
    if (q.y < 1.0) {
      float y = uOldSquash < 1.0 ? opened(q.y, uOldSquash) : q.y;
      if (y >= 0.0 && y < 1.0) {
        vec2 at = vec2(vUv.x, y * ${ROOM_H / 200});
        float k = uOldSquash < 1.0 ? 1.0 : smoothstep(0.2, 0.8, texture(uOldMask, vUv).r);
        c = mix(c, texture(uOld, vec2(at.x, 1.0 - at.y)).rgb, k);
      }
    }
  }
  o = vec4(c, 1.0);
}`;

const IDENTITY_TINT = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);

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
   * A view lit by the sky: the colour map from the light the picture was
   * painted for to the frame's (hdSky.ts colourTransfer: 3 planes of RGBA
   * floats, 320×152), applied per pixel in the output shader. Uploaded when
   * `version` changes.
   */
  tint?: { coeffs: Float32Array; version: number };
  /** Characters the renderer draws at their spots in the picture (an indoor room with a spots file). */
  chars?: CharLayer;
  /**
   * The game is mosaicking the room (DN386's mosaics, hdOverlay.ts
   * MOSAIC_OFFSETS): per band of 8 rows (MOSAIC_BANDS), every N×N block
   * shows the composite (picture, figures, the mask) at the block's pixel
   * `ox, oy`, like the game's blocks; null = the band is drawn plainly.
   */
  mosaic?: readonly ({ n: number; ox: number; oy: number } | null)[];
  /** The flip (Paul's mirror): the picture is squeezed to this share of its height, round the room's middle row. */
  squash?: number;
  /** The pool's ring running over the picture: its number (hdTransitions.ts ringBlocks), 0 = none. */
  ring?: number;
}

/**
 * The picture before, while the game changes it (hdFrames.ts): the renderer
 * keeps a copy of what it showed when a new `id` first comes, and draws it
 * where the old picture still is.
 */
export interface OldLayer {
  id: number;
  /** Frame-sized, 255 = the old picture is still there (none: everywhere in the room). */
  mask?: Uint8Array;
  /** The flip: squeezed to this share of its height. */
  squash?: number;
}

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
  private pending: { w: number; h: number; rgb: Uint8Array | null; rgba: Uint8Array | null; overlay: FrameOverlay | null; old: OldLayer | null } | null = null;
  private overlay: FrameOverlay | null = null;
  /** The picture before, while it's being replaced: the layer, and the copy of the view it's drawn from. */
  private old: OldLayer | null = null;
  private oldTex: WebGLTexture | null = null;
  private oldMaskTex: WebGLTexture | null = null;
  private oldId = 0;
  private oldSize = "";
  /** The view as it's on the canvas now: its size, and whether an HD picture shows in it. */
  private drawn = { size: "", hd: false };
  /** One texture per HD picture, uploaded ahead of time (see preloadOverlays). */
  private hdTexs = new Map<string, { tex: WebGLTexture; image: TexImageSource }>();
  private maskTex: WebGLTexture | null = null;
  private charTex: WebGLTexture | null = null;
  /** The characters' HD pictures (one atlas) and the room's furniture order for them. */
  private charPicTex: WebGLTexture | null = null;
  private charPicKey = "";
  private charCovTex: WebGLTexture | null = null;
  private charCovKey = "";
  /** The colour map of a sky-lit view (three RGBA32F textures) and the version uploaded. */
  private tintTexs: WebGLTexture[] = [];
  private tintVersion = -1;
  private tintCoeffs: Float32Array | null = null;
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
    this.maskTex = this.makeTex();
    this.charTex = this.makeTex();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    // Integer texture: read texel by texel.
    this.charCovTex = this.makeTex();
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, 1, 1, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, new Uint8Array(4));
    this.charPicTex = this.makeTex();
    this.oldTex = this.makeTex();
    this.oldMaskTex = this.makeTex();
    for (const t of [this.oldTex, this.oldMaskTex]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1));
    }
    for (let i = 0; i < 3; i++) {
      const t = this.makeTex();
      // Float textures are read texel by texel (TINT_GLSL interpolates itself).
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      this.tintTexs.push(t);
    }
    // Every sampler gets its own texture unit once, for good. A sampler left at
    // unit 0 would share it with uTex, and WebGL refuses to draw when samplers of
    // different types (uCharCov is an integer one) share a unit: a black screen
    // until a frame with characters set it.
    gl.useProgram(this.out);
    const unit = (n: string, i: number) => gl.uniform1i(gl.getUniformLocation(this.out!, n), i);
    unit("uTex", 0);
    unit("uHd", 1);
    unit("uMask", 2);
    for (let i = 0; i < 3; i++) unit(`uT${i}`, 3 + i);
    unit("uCharIdx", 6);
    unit("uCharPic", 7);
    unit("uCharCov", 8);
    unit("uOld", 9);
    unit("uOldMask", 10);
    gl.activeTexture(gl.TEXTURE9);
    gl.bindTexture(gl.TEXTURE_2D, this.oldTex);
    gl.activeTexture(gl.TEXTURE10);
    gl.bindTexture(gl.TEXTURE_2D, this.oldMaskTex);
    gl.activeTexture(gl.TEXTURE8);
    gl.bindTexture(gl.TEXTURE_2D, this.charCovTex);
    gl.activeTexture(gl.TEXTURE0);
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
  pushFrame(w: number, h: number, rgb: Uint8Array | null, rgba: Uint8Array | null, overlay: FrameOverlay | null = null, old: OldLayer | null = null) {
    this.pending = { w, h, rgb, rgba, overlay, old };
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  /** Which graphics card draws it, as far as the browser says; null without WebGL2. */
  graphics(): string | null {
    const gl = this.gl;
    if (!gl) return null;
    const x = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  }

  /** Redraw now (after a filter/size change). */
  redraw() {
    if (!this.raf) this.raf = requestAnimationFrame(() => this.flush());
  }

  private flush() {
    this.raf = 0;
    if (this.pending) {
      const { w, h, rgb, rgba, overlay, old } = this.pending;
      this.pending = null;
      this.keepOld(old, w, h);
      this.upload(w, h, rgb, rgba);
      this.uploadOverlay(overlay, w, h);
    }
    this.draw();
  }

  /**
   * The picture before: when a change begins (a new `id`), what's on the
   * canvas is still the last frame, so a copy of it is the old picture with
   * everything in it (light, people, machines). If that isn't there (a resize
   * in between, no HD picture on it), the change goes without.
   */
  private keepOld(old: OldLayer | null, w: number, h: number) {
    const gl = this.gl;
    this.old = null;
    if (!gl || !old || w !== ROOM_W || (old.mask && old.mask.length < w * h)) return;
    if (old.id !== this.oldId) {
      this.oldId = old.id;
      this.oldSize = "";
      if (this.drawn.hd && this.drawn.size === this.viewSize()) {
        const [x, y, vw, vh] = this.viewPx();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE9);
        gl.bindTexture(gl.TEXTURE_2D, this.oldTex);
        gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGB8, x, y, vw, vh, 0);
        gl.activeTexture(gl.TEXTURE0);
        this.oldSize = this.drawn.size;
      }
    }
    if (!this.oldSize || this.oldSize !== this.viewSize()) return;
    if (old.mask) {
      gl.activeTexture(gl.TEXTURE10);
      gl.bindTexture(gl.TEXTURE_2D, this.oldMaskTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, old.mask);
      gl.activeTexture(gl.TEXTURE0);
    }
    this.old = old;
  }
  /** The picture's rect in canvas pixels, from the bottom left (what gl.viewport takes). */
  private viewPx(): [number, number, number, number] {
    const v = this.view;
    const dpr = window.devicePixelRatio || 1;
    return [Math.round(v.x * dpr), Math.round(this.canvas.height - (v.y + v.h) * dpr), Math.round(v.w * dpr), Math.round(v.h * dpr)];
  }
  private viewSize = () => `${this.canvas.width}x${this.canvas.height}:${this.viewPx().join()}`;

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
    if (o!.chars?.list.length) {
      gl.bindTexture(gl.TEXTURE_2D, this.charTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, ROOM_W, ROOM_H, 0, gl.RED, gl.UNSIGNED_BYTE, o!.chars.idx);
      const cov = o!.chars.cover;
      if (cov && cov.length >= ROOM_W * ROOM_H * 4 && o!.chars.coverKey !== this.charCovKey) {
        gl.bindTexture(gl.TEXTURE_2D, this.charCovTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8UI, ROOM_W, ROOM_H, 0, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, cov);
        this.charCovKey = o!.chars.coverKey ?? "";
      }
    }
  }

  /** Upload a sky-lit view's colour map (only when it changed). */
  private tint(o: FrameOverlay) {
    const gl = this.gl!;
    const t = o.tint!;
    if (this.tintVersion === t.version && this.tintCoeffs === t.coeffs) return;
    const plane = 320 * 152 * 4;
    for (let i = 0; i < 3; i++) {
      gl.bindTexture(gl.TEXTURE_2D, this.tintTexs[i]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 320, 152, 0, gl.RGBA, gl.FLOAT, t.coeffs.subarray(i * plane, (i + 1) * plane));
    }
    this.tintVersion = t.version;
    this.tintCoeffs = t.coeffs;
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

    for (const p of pictures) if (this.hdTexs.get(p.key)?.image !== p.image) this.uploadHd(p.key, p.image);
  }

  /**
   * The characters' HD pictures, packed into one image (hdRooms.ts
   * buildCharAtlas); null drops them. Uploaded once per `key`.
   */
  setCharAtlas(atlas: { key: string; image: TexImageSource } | null) {
    const gl = this.gl;
    if (!gl || !this.charPicTex) return;
    const key = atlas?.key ?? "";
    if (key === this.charPicKey) return;
    this.charPicKey = key;
    if (!atlas) return;
    gl.bindTexture(gl.TEXTURE_2D, this.charPicTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    // Premultiplied, so the soft edges don't darken as the figure is shrunk.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, atlas.image);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.redraw();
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
    gl.viewport(...this.viewPx());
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
    const old = this.old && this.oldSize === this.viewSize() ? this.old : null;
    gl.uniform1i(u("uOldOn"), old ? 1 : 0);
    gl.uniform1f(u("uOldSquash"), old?.squash ?? 1);
    gl.uniform1f(u("uSquash"), o?.squash ?? 1);
    gl.uniform1f(u("uRing"), o?.ring ?? 0);
    gl.uniform1i(u("uHdOn"), o ? 1 : 0);
    gl.uniform1i(u("uHd"), 1);
    gl.uniform1i(u("uMask"), 2);
    if (o) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, this.hdTexs.get(o.key)?.tex ?? null);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.maskTex);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform4f(u("uHdRect"), o.rect.x / fw, o.rect.y / fh, o.rect.w / fw, o.rect.h / fh);
      gl.uniform1f(u("uHdGain"), o.gain);
      gl.uniform1i(u("uTint"), o.tint ? 1 : 0);
      gl.uniform1i(u("uMosaicOn"), o.mosaic ? 1 : 0);
      if (o.mosaic) {
        const mo = new Float32Array((ROOM_H / 8) * 3);
        o.mosaic.forEach((m, b) => m && b < ROOM_H / 8 && mo.set([m.n, m.ox, m.oy], b * 3));
        gl.uniform3fv(u("uMosaic"), mo);
      }
      const chars = o.chars?.list ?? [];
      gl.uniform1i(u("uChars"), Math.min(chars.length, MAX_PLACED));
      if (chars.length) {
        const src = new Float32Array(MAX_PLACED * 4);
        const dst = new Float32Array(MAX_PLACED * 4);
        const cut = new Float32Array(MAX_PLACED * 2);
        const uv = new Float32Array(MAX_PLACED * 4);
        const slot = new Int32Array(MAX_PLACED);
        const tint = new Float32Array(MAX_PLACED * 12);
        const pics = !!this.charPicKey;
        chars.slice(0, MAX_PLACED).forEach((ch, k) => {
          src.set([ch.src.x, ch.src.y, ch.src.w, ch.src.h], k * 4);
          dst.set([ch.dst.x, ch.dst.y, ch.dst.w, ch.dst.h], k * 4);
          cut.set([Number.isFinite(ch.cut) ? ch.cut : 1e6, ch.tilt], k * 2);
          if (pics && ch.pic) uv.set([ch.pic.x, ch.pic.y, ch.mirror ? -ch.pic.w : ch.pic.w, ch.flipY ? -ch.pic.h : ch.pic.h], k * 4);
          slot[k] = Math.min(31, ch.slot);
          tint.set(ch.tint && ch.tint.length >= 12 ? ch.tint.subarray(0, 12) : IDENTITY_TINT, k * 12);
        });
        gl.uniform4fv(u("uCharSrc"), src);
        gl.uniform4fv(u("uCharDst"), dst);
        gl.uniform2fv(u("uCharCut"), cut);
        gl.uniform4fv(u("uCharUv"), uv);
        gl.uniform1iv(u("uCharSlot"), slot);
        gl.uniform4fv(u("uCharTint"), tint);
        gl.activeTexture(gl.TEXTURE6);
        gl.bindTexture(gl.TEXTURE_2D, this.charTex);
        gl.uniform1i(u("uCharIdx"), 6);
        gl.activeTexture(gl.TEXTURE7);
        gl.bindTexture(gl.TEXTURE_2D, this.charPicTex);
        gl.uniform1i(u("uCharPic"), 7);
        gl.activeTexture(gl.TEXTURE8);
        gl.bindTexture(gl.TEXTURE_2D, this.charCovTex);
        gl.uniform1i(u("uCharCov"), 8);
      }
      if (o.tint)
        for (let i = 0; i < 3; i++) {
          gl.activeTexture(gl.TEXTURE3 + i);
          gl.bindTexture(gl.TEXTURE_2D, this.tintTexs[i]);
          gl.uniform1i(u(`uT${i}`), 3 + i);
        }
      gl.activeTexture(gl.TEXTURE0);
    } else {
      gl.uniform1i(u("uTint"), 0);
      gl.uniform1i(u("uChars"), 0);
      gl.uniform1i(u("uMosaicOn"), 0);
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.drawn = { size: this.viewSize(), hd: !!o || !!old };
  }

  dispose() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }
}
