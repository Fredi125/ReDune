/**
 * The globe and the map screen, drawn the way DN386.HSQ draws them (the
 * game's VGA driver; entries called through the gfx table DS:0x38B5, see
 * docs/vga_overlays.md). Ported instruction by instruction and checked
 * pixel for pixel against the driver run in an x86 emulator (test
 * "Globe and map screen").
 *
 * Both read the world map the way the game keeps it: MAP.HSQ (one byte per
 * cell, the equator row at 0x62FC, low nibble = the ground's height, bits
 * 0x30 = 0x10 green) and TABLAT.BIN at DS:0x4948 (per |latitude| k the row's
 * offset from the equator row, half its length, and two words the drawing
 * routines fill in: +4, +6).
 *
 * - `drawMapView`: entry 29 (@0x1E1E), the SEE DUNE MAP screen. 36 map rows
 *   from the latitude 18 rows above you, 89 cells of each around your
 *   longitude, 4 pixels a cell (shaded from one cell to the next), the three
 *   rows between two map rows blended and stretched by how much longer one
 *   is than the other, the edges masked near the poles; 312×144 pixels at
 *   (4,4), colour 0x10 + the shade.
 * - `GlobeDrawer`: entries 23 (@0x1B8C, the whole globe) and 24 (@0x1BDD,
 *   one row: the globe screen redraws a row a tick). GLOBDATA.HSQ gives the
 *   rows (pixel pairs out from the centre column, 55 rows up from row 79 and
 *   54 down from row 80) and per pixel which map row and how far round it;
 *   the tilt ramp and the rotation (`GlobeView`) say where on Dune that is.
 */

const s8 = (v: number) => ((v & 0xff) << 24) >> 24;
const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
const u16 = (v: number) => v & 0xffff;

export const EQUATOR = 0x62fc;
export const TABLAT_RECORDS = 99;
export const SCREEN_W = 320;

/** DS:0x4948: TABLAT as the game keeps it, 4 words per |latitude|. */
export class GameTablat {
  readonly w = new Uint16Array(TABLAT_RECORDS * 4);
  constructor(tablatBin: Uint8Array) {
    if (tablatBin.length < TABLAT_RECORDS * 8) throw new Error("TABLAT.BIN is too short");
    // initialize_resources @0x00D1 swaps every word's bytes on loading.
    for (let i = 0; i < this.w.length; i++) this.w[i] = (tablatBin[2 * i] << 8) | tablatBin[2 * i + 1];
  }
  rowOffset(k: number): number {
    return this.w[4 * k];
  }
  half(k: number): number {
    return this.w[4 * k + 1];
  }
}

/** The world map's bytes as the drawing routines read them (16-bit offsets in one segment). */
export function mapByte(map: Uint8Array, off: number): number {
  return map[u16(off)] ?? 0;
}

// ---------------------------------------------------------------------------
// Entry 29: the SEE DUNE MAP view.

/** cs:0x8EF, the dark rim drawn where a polar row ends (4 left, 4 right; shades, ×16). */
const BEVEL = [0xc0, 0x90, 0x80, 0x70, 0x70, 0x80, 0x90, 0xc0];
/** cs:0x8F7: per row band from |latitude| 86 to 92 in the north, 4 lines × (margin, half width). */
const NORTH_MASK = [
  0x05, 0x97, 0x03, 0x99, 0x02, 0x9a, 0x01, 0x9b, 0x10, 0x8c, 0x0d, 0x8f, 0x0b, 0x91, 0x08, 0x94, 0x1c, 0x80, 0x19, 0x83,
  0x16, 0x86, 0x12, 0x8a, 0x2c, 0x70, 0x27, 0x75, 0x24, 0x78, 0x20, 0x7c, 0x3f, 0x5d, 0x39, 0x63, 0x34, 0x68, 0x30, 0x6c,
  0x59, 0x43, 0x51, 0x4b, 0x4a, 0x52, 0x44, 0x58, 0x8a, 0x12, 0x77, 0x25, 0x6b, 0x31, 0x61, 0x3b,
];
/** cs:0x92F: the same from latitude 87 to 93 in the south. */
const SOUTH_MASK = [
  0x01, 0x9b, 0x02, 0x9a, 0x03, 0x99, 0x05, 0x97, 0x08, 0x94, 0x0b, 0x91, 0x0d, 0x8f, 0x10, 0x8c, 0x13, 0x89, 0x16, 0x86,
  0x19, 0x83, 0x1c, 0x80, 0x20, 0x7c, 0x24, 0x78, 0x27, 0x75, 0x2c, 0x70, 0x30, 0x6c, 0x34, 0x68, 0x39, 0x63, 0x3f, 0x5d,
  0x44, 0x58, 0x4a, 0x52, 0x51, 0x4b, 0x59, 0x43, 0x61, 0x3b, 0x6b, 0x31, 0x77, 0x25, 0x8a, 0x12,
];

/** The map view's rectangle on screen (DS:0x1482 = 4,4 – 316,148) and its centre (DS:0xDCF6/0xDCF8). */
export const MAP_VIEW = { x0: 4, y0: 4, x1: 316, y1: 148, cx: 160, cy: 76 } as const;
/** map_draw_zoomed_globe @0xB6C3: the view's centre latitude is kept within ±75. */
export const MAP_VIEW_MAX_LAT = 75;

/**
 * Entry 29 (DN386 @0x1E1E): 36 map rows from `topLat` down, centred on
 * `lon`, into `fb` (320 wide) from offset `dest` (the game passes (4,4)).
 * Writes each drawn row's centre column to TABLAT +4 like the driver.
 */
export function drawMapView(fb: Uint8Array, map: Uint8Array, tab: GameTablat, lon: number, topLat: number, dest = 4 * SCREEN_W + 4): void {
  const buf = new Uint8Array(0x1000); // the work lines at DS:0x4C60, 400 bytes apart
  lon = u16(lon);
  const shade = (c: number) => ((c << 4) | 8) & 0xff;

  /** loc 0x1EF4: one map row, 89 cells shaded 4 pixels each, into the line at `di0`. */
  const buildRow = (di0: number, rowOffset: number, hl: number, k: number) => {
    let si = u16(EQUATOR + rowOffset);
    const rowlen = u16(hl * 2);
    const p = lon * rowlen;
    const col = Math.floor(p / 0x10000) & 0xffff;
    tab.w[4 * k + 2] = col;
    let di = di0 - ((p >>> 14) & 3);
    let ax = col;
    let bx = rowlen;
    let cx: number;
    let al = 0;
    const emit = (cell: number) => {
      const dh = shade(cell);
      const dl = s8(dh - al) >> 2;
      if (dl === 0) {
        buf[di] = buf[di + 1] = buf[di + 2] = buf[di + 3] = al;
      } else {
        buf[di] = al;
        buf[di + 1] = (al + dl) & 0xff;
        buf[di + 2] = (al + 2 * dl) & 0xff;
        buf[di + 3] = (al + 3 * dl) & 0xff;
      }
      di += 4;
      al = dh;
    };
    const run = (n: number) => {
      for (let i = 0; i < n; i++) {
        emit(mapByte(map, si));
        si = u16(si + 1);
      }
    };
    if (bx >= 0x58) {
      ax = u16(ax - 0x2c);
      if (s16(ax) < 0) ax = u16(ax + bx);
      bx = u16(bx - ax);
      cx = u16(0x59 - bx);
    } else {
      di += u16((0x58 - bx) << 1);
      ax = u16(ax - (bx >> 1));
      if (s16(ax) < 0) ax = u16(ax + bx);
      cx = bx;
      bx = u16(bx - ax);
      cx = u16(cx + 1 - bx);
    }
    if (s16(cx) < 0) {
      // the cells don't run past the row's end
      cx = u16(cx + bx);
      si = u16(si + ax);
      al = shade(mapByte(map, si - 1));
      run(cx);
      return;
    }
    if (bx === 0) {
      al = ax & 0xff;
      run(cx);
      return;
    }
    const rowStart = si;
    si = u16(si + ax);
    al = shade(mapByte(map, si - 1));
    run(bx);
    si = rowStart;
    run(cx);
  };

  let maskTable = SOUTH_MASK;
  let maskK = 87;

  /** 0x1FDD / 0x200D + the shared tail: blend the band, mask the poles, draw it, keep the bottom row. */
  const band = (k: number, north: boolean) => {
    let cx: number, dx: number;
    let si: number, bp: number, bx: number, l3: number, di: number;
    if (north) {
      cx = tab.half(k + 1);
      dx = tab.half(k);
      si = 0x13c;
      bp = 0x2cc;
      bx = 0x45c;
      l3 = 0x5ec;
      di = 0x77c;
    } else {
      cx = tab.half(k);
      dx = tab.half(k - 1);
      l3 = 0x2cc;
      bx = 0x45c;
      bp = 0x5ec;
      si = 0x77c;
      di = 0x13c;
    }
    const start = { si, bp, bx, l3, di };
    dx = u16(dx - cx);
    const step = Math.floor((dx * 0x10000) / cx) & 0xffff;
    let q = step >>> 1;
    let h = q;
    q >>>= 1;
    let c3 = u16(h + q);
    q = u16(q + 0x80);
    c3 = u16(c3 + 0x80);
    h = u16(h + 0x80);
    const inc1 = q >>> 8;
    const inc2 = h >>> 8;
    const inc3 = c3 >>> 8;
    let a1 = inc1;
    let a2 = inc2;
    let a3 = inc3;
    let acc = step;
    for (let n = 0; n < 0xb0; n++) {
      let al = buf[si++];
      const ah = (s8(buf[di++] - al) >> 2) & 0xff;
      al = (al + ah) & 0xff;
      buf[bp++] = al;
      a1 += inc1;
      if (a1 > 0xff) {
        a1 &= 0xff;
        buf[bp++] = al;
      }
      al = (al + ah) & 0xff;
      buf[bx++] = al;
      a2 += inc2;
      if (a2 > 0xff) {
        a2 &= 0xff;
        buf[bx++] = al;
      }
      al = (al + ah) & 0xff;
      buf[l3++] = al;
      a3 += inc3;
      if (a3 > 0xff) {
        a3 &= 0xff;
        buf[l3++] = al;
      }
      acc += step;
      if (acc > 0xffff) {
        acc &= 0xffff;
        di++;
      }
    }
    // the same from the centre leftwards
    si = start.si - 1;
    di = start.di - 1;
    l3 = start.l3 - 1;
    bp = start.bp;
    bx = start.bx;
    a1 = inc1;
    a2 = inc2;
    a3 = inc3;
    acc = step;
    for (let n = 0; n < 0xb0; n++) {
      let al = buf[si--];
      const ah = (s8(buf[di--] - al) >> 2) & 0xff;
      al = (al + ah) & 0xff;
      buf[--bp] = al;
      a1 += inc1;
      if (a1 > 0xff) {
        a1 &= 0xff;
        buf[--bp] = al;
      }
      al = (al + ah) & 0xff;
      buf[--bx] = al;
      a2 += inc2;
      if (a2 > 0xff) {
        a2 &= 0xff;
        buf[--bx] = al;
      }
      al = (al + ah) & 0xff;
      buf[l3--] = al;
      a3 += inc3;
      if (a3 > 0xff) {
        a3 &= 0xff;
        buf[l3--] = al;
      }
      acc += step;
      if (acc > 0xffff) {
        acc &= 0xffff;
        di--;
      }
    }
    // 0x2158: near the poles the band's lines end in a rim and black
    if (k >= maskK) {
      let p = (k - maskK) * 8;
      let o = 0xa0;
      for (let line = 0; line < 4; line++, p += 2) {
        const margin = maskTable[p];
        let b: number;
        if (margin > 4) {
          buf.fill(0, o, o + margin - 4);
          o += margin - 4;
          for (b = 0; b < 4; b++) buf[o++] = BEVEL[b];
        } else {
          for (b = 4 - margin; b < 4; b++) buf[o++] = BEVEL[b];
        }
        o += 2 * maskTable[p + 1];
        if (margin > 4) {
          for (; b < 8; b++) buf[o++] = BEVEL[b];
          buf.fill(0, o, o + margin - 4);
          o += margin - 4;
        } else {
          for (let i = 0; i < margin; i++) buf[o++] = BEVEL[b++];
        }
        o += 0x58;
      }
    }
    // 0x21FC: 4 lines of 312 pixels, colour 0x10 + shade / 16
    for (let line = 0; line < 4; line++) {
      const src = 0xa0 + line * 0x190;
      const dst = dest + line * SCREEN_W;
      for (let x = 0; x < 312; x++) {
        if (dst + x < fb.length) fb[dst + x] = (buf[src + x] >> 4) + 0x10;
      }
    }
    dest += 4 * SCREEN_W;
    buf.copyWithin(0x8c, 0x6cc, 0x6cc + 0x159 * 4);
  };

  let count = 36;
  let k: number;
  const south = () => {
    do {
      k++;
      buildRow(0x6cc, tab.rowOffset(k), tab.half(k), k);
      band(k, false);
    } while (--count);
  };
  if (s16(topLat << 3) >= 0) {
    k = s16(topLat);
    buildRow(0x8c, tab.rowOffset(k), tab.half(k), k);
    south();
    return;
  }
  k = -s16(topLat);
  maskTable = NORTH_MASK;
  maskK = 86;
  buildRow(0x8c, u16(-tab.rowOffset(k)), tab.half(k), k);
  for (;;) {
    k--;
    const off = u16(-tab.rowOffset(k));
    if (off === 0) {
      maskTable = SOUTH_MASK;
      maskK = 87;
      buildRow(0x6cc, 0, tab.half(k), k);
      band(k, true);
      if (--count) south();
      return;
    }
    buildRow(0x6cc, off, tab.half(k), k);
    band(k, true);
    if (!--count) return;
  }
}

// ---------------------------------------------------------------------------
// The globe: tilt, rotation (game side) and entries 23/24 (driver).

/** 398: the equator row's length, the rotation's full turn. */
export const GLOBE_TURN = 0x18e;
export const GLOBE_MAX_TILT = 0x62;
/** The tilt ramp DS:0x8B77: 196 words, its centre (n = 0) at DS:0x8C3B. */
export const RAMP_WORDS = 196;
export const RAMP_CENTRE = 98;

/**
 * loc_0BA2D: per vertical step n from the globe's centre (ramp[98 + n]
 * northwards, ramp[98 − n] southwards) the latitude seen: a word whose sign
 * says north (negative) or south, its low byte the latitude, negative
 * again past a pole (longitude mirrored).
 */
export function globeRamp(tilt: number): Uint16Array {
  const out = new Uint16Array(RAMP_WORDS);
  let di = 0;
  const stos = (v: number) => {
    if (di < RAMP_WORDS) out[di] = u16(v);
    di++;
  };
  const dec8 = (v: number) => (v & 0xff00) | ((v - 1) & 0xff);
  const inc8 = (v: number) => (v & 0xff00) | ((v + 1) & 0xff);
  let bx = 0x62;
  let cx = 0xc4;
  let ax = u16(tilt + bx);
  if (s16(ax) > bx) {
    bx = -0x62;
    ax = (ax & 0xff00) | ((ax + 2 * bx) & 0xff);
    for (;;) {
      ax = dec8(ax);
      stos(ax);
      if (s8(ax) <= bx) break;
      if (--cx === 0) break;
    }
    bx = 0x62;
    ax = bx;
    cx--;
  }
  for (;;) {
    stos(ax);
    ax = dec8(ax);
    if (s8(ax) < 0) break;
    if (--cx === 0) break;
  }
  if (--cx <= 0) return out;
  ax = u16(-ax);
  for (;;) {
    stos(ax);
    ax = inc8(ax);
    if (s8(ax) > bx) break;
    if (--cx === 0) break;
  }
  if (--cx <= 0) return out;
  ax = (ax & 0xff00) | (-ax & 0xff);
  while (cx > 0) {
    ax = inc8(ax);
    stos(ax);
    cx--;
  }
  return out;
}

/** The globe's orientation: rotation DS:0x494C (0–397, = TABLAT record 0's +4) and tilt DS:0x2460. */
export class GlobeView {
  tilt = 0x20;
  ramp: Uint16Array = globeRamp(0x20);
  constructor(readonly tab: GameTablat) {}
  get rotation(): number {
    return this.tab.w[2];
  }

  /** set_globe_tilt_and_rotation @0xBA75: facing a position (|tilt| at least 32, towards its hemisphere). */
  face(lon: number, lat: number): void {
    const rot = Math.floor((GLOBE_TURN * u16(lon)) / 0x10000);
    this.tab.w[2] = rot;
    this.tab.w[3] = 0;
    let t = u16(lat);
    if (t < 0x20) t = 0x20;
    if (t >= 0xffe0) t = 0xffe0;
    this.tilt = s16(t);
    this.recalculate();
    this.ramp = globeRamp(this.tilt);
  }

  /** globe_rotation_increment_ax @0xB9E0. */
  rotate(by: number): void {
    let dx = u16(this.rotation + by);
    if (s16(dx) < 0) dx = u16(dx + GLOBE_TURN);
    if (s16(dx - GLOBE_TURN) >= 0) dx = u16(dx - GLOBE_TURN);
    this.tab.w[2] = dx;
    this.recalculate();
  }

  /** globe_increment_tilt_by_ax @0xBA15: ±98 at most. */
  tiltBy(by: number): void {
    let t = s16(by + this.tilt);
    if (t >= GLOBE_MAX_TILT) t = GLOBE_MAX_TILT;
    if (t <= -GLOBE_MAX_TILT) t = -GLOBE_MAX_TILT;
    this.tilt = t;
    this.ramp = globeRamp(t);
  }

  /** recalculate_globe_rotation_table @0xB9F6: each row's column facing you, 16.16 (+4, +6). */
  recalculate(): void {
    const angle = Math.floor(((this.rotation << 16) | 0x8000) / GLOBE_TURN) & 0xffff;
    for (let k = 1; k < TABLAT_RECORDS; k++) {
      const v = (2 * this.tab.half(k) * angle) >>> 0;
      this.tab.w[4 * k + 2] = v >>> 16;
      this.tab.w[4 * k + 3] = v & 0xffff;
    }
  }
}

/** The globe's GLOBDATA.HSQ offsets (loaded at DS:0x4C60): rows from 1, column records at 0xCDA, 200 bytes each. */
const LIST_START = 1;
const COLUMNS = 0xcda;
const NORTH_ROW = 79 * SCREEN_W + 160;
const SOUTH_ROW = 80 * SCREEN_W + 160;

/** Entries 23/24: the globe a row at a time (the state lives in the driver's code segment). */
export class GlobeDrawer {
  private list = LIST_START;
  private step = u16(-SCREEN_W);
  private south = false;
  private left = NORTH_ROW - 1;
  private right = NORTH_ROW;
  private rowStart = NORTH_ROW;

  constructor(readonly globdata: Uint8Array) {
    if (globdata.length < COLUMNS + 64 * 200) throw new Error("GLOBDATA.HSQ is too short");
  }

  /** Entry 23's set-up: start again from the centre row, northwards. */
  reset(): void {
    this.step = u16(-SCREEN_W);
    this.initNorth(LIST_START);
  }

  private initNorth(list: number): void {
    this.list = list;
    this.south = false;
    this.rowStart = this.right = NORTH_ROW;
    this.left = NORTH_ROW - 1;
  }

  /**
   * Entry 23 (@0x1B8C): the whole globe. `results` = SEE RESULTS: green and
   * Fremen-held cells (bits 0x10 / 0x20) in the 0x20 band, the Harkonnens'
   * (0x30) in the 0x30 band.
   */
  drawAll(fb: Uint8Array, map: Uint8Array, view: GlobeView, results: boolean): void {
    this.reset();
    while (!this.row(fb, map, view, results));
  }

  /**
   * Entry 24 (@0x1BDD): the next row. Returns true (CF) once the globe is
   * done; that call draws nothing and the next one starts again.
   */
  row(fb: Uint8Array, map: Uint8Array, view: GlobeView, results: boolean): boolean {
    const g = this.globdata;
    const tab = view.tab.w;
    const ramp = view.ramp;
    let di = this.list;
    let al = g[di++];
    if (s8(al) < 0) {
      di = LIST_START;
      this.step = u16(-this.step);
      if (s16(this.step) < 0) {
        this.initNorth(di);
        return true;
      }
      this.south = true;
      this.rowStart = this.right = SOUTH_ROW;
      this.left = SOUTH_ROW - 1;
      di = di - s8(g[di - 1]);
      al = g[di++];
    }
    let col = COLUMNS;
    for (;;) {
      const n = this.south ? -al : al;
      const w = ramp[RAMP_CENTRE + n] ?? 0;
      let lat = s8(w);
      const over = lat < 0;
      if (over) lat = -lat;
      const b = g[col + lat];
      let ax = g[col + lat + 100];
      let bx = tab[2 * b];
      const cx = tab[2 * b + 1];
      let dx = tab[2 * b + 2];
      if (over) ax = u16(cx - ax);
      if (s16(w) < 0) bx = u16(-bx);
      const len = u16(cx + cx);
      let bp = u16(dx - ax);
      if (s16(bp) < 0) bp = u16(bp + len);
      bp = u16(bp + bx);
      dx = u16(dx + ax);
      const cl = mapByte(map, EQUATOR + bp);
      fb[this.left] = results ? resultsColour(cl) : globeColour(cl);
      this.left = u16(this.left - 1);
      bp = u16(dx - len);
      if (s16(bp) < 0) bp = u16(bp + len);
      bp = u16(bp + bx);
      const cr = mapByte(map, EQUATOR + bp);
      fb[this.right] = results ? resultsColour(cr) : globeColour(cr);
      this.right = u16(this.right + 1);
      col += 200;
      al = g[di++];
      if (s8(al) < 0) break;
    }
    this.list = di;
    this.rowStart = u16(this.step + this.rowStart);
    this.right = this.rowStart;
    this.left = u16(this.rowStart - 1);
    return false;
  }
}

/** Entry 23's colours: 0x10 + height, green ground 12 brighter (0x1C–0x23). */
export function globeColour(cell: number): number {
  let c = cell & 0x0f;
  if ((cell & 0x30) === 0x10 && c < 8) c += 0x0c;
  return c + 0x10;
}

/** SEE RESULTS (patched at 0x1D1C → 0x1D9B): sand 0x10+, cells with bit 0x10 or 0x20 0x20+, both 0x30+. */
export function resultsColour(cell: number): number {
  const c = (cell & 0x0f) | 0x10;
  const z = cell & 0x30;
  if (z < 0x10) return c;
  return c + 0x10 + (((z - 0x10) >> 1) & 0x10);
}

/** A full globe pass in rows (55 up, 54 down, the call that ends it). */
export const GLOBE_PASS_CALLS = 110;

// ---------------------------------------------------------------------------
// SEE SPICE DENSITY: the view's rows (map_draw_zoomed_globe @0xB714, the
// half used when DS:0x46EB & 0x80 is clear, in DNCDPRG.EXE) and DN386
// entry 42 (@0x230C), which colours them.

/** DS:0x4C60, where the rows go: 200 bytes a row. */
export const ROWS_STRIDE = 200;

/**
 * map_draw_zoomed_globe @0xB714: `h` rows of `w` cells round (lon, lat)
 * out of `map` (MAP2.HSQ for the density: the same layout as MAP.HSQ),
 * one a byte, into `buf` (200 a row; a row shorter than `w` is centred and
 * the bytes beside it are left as they were). The latitude is kept within
 * ±(0x56 − (h − 1) / 2) and returned with the top row's.
 */
export function densityRows(buf: Uint8Array, map: Uint8Array, tab: GameTablat, lon: number, lat: number, w: number, h: number): { lat: number; top: number } {
  const half = (h - 1) >> 1;
  const limit = 0x56 - half;
  let l = s16(lat);
  if (Math.abs(l) >= limit) l = l < 0 ? -limit : limit;
  const top = l - half;
  let k = top;
  let di = 0;
  for (let r = 0; r < h; r++, k++) {
    const a = Math.abs(k);
    const off = k < 0 ? -tab.rowOffset(a) : tab.rowOffset(a);
    const width = 2 * tab.half(a);
    // [bp+6] = the column at the view's longitude (shared with entry 29's scratch)
    const col = Math.floor(((lon & 0xffff) * width) / 0x10000);
    tab.w[4 * a + 3] = col;
    let at = di;
    let n = w;
    if (width < n) {
      at += (n - width) >> 1;
      n = width;
    }
    let start = col - (n >> 1);
    if (start < 0) start += width;
    const src = u16(EQUATOR + off);
    const first = width - start;
    const rest = n - first;
    if (rest < 0) for (let i = 0; i < n; i++) buf[at++] = mapByte(map, src + start + i);
    else {
      for (let i = 0; i < first; i++) buf[at++] = mapByte(map, src + start + i);
      for (let i = 0; i < rest; i++) buf[at++] = mapByte(map, src + i);
    }
    di += ROWS_STRIDE;
  }
  return { lat: l, top };
}

/** cs:0x2334: how far a row is cut in at |latitude| 70 and over (entry 22 and 42). */
const POLE_CUT = [0x02, 0x04, 0x06, 0x08, 0x0b, 0x0e, 0x10, 0x13, 0x16, 0x19, 0x1c, 0x20, 0x24, 0x29, 0x2f, 0x36, 0x41, 0x4b];
/** What entry 42 gives an edge between fields, a field it has nothing for, and the cut. */
export const DENSITY_EDGE = 0x70;

/**
 * DN386 entry 42 (@0x230C): `rows` × `w` cells of `buf` (200 a row, from
 * the latitude `lat` down) onto `fb` (320 wide) at (x, y). A cell is its
 * table colour when the cell to its right and the one below are the same
 * field, else 0x70 (the last of a row only looks below, the last row at
 * the row after it). Rows from |latitude| 70 are cut in at both ends
 * (colour 0, then 0x1C 0x19 0x18 0x17 … 0x17 0x18 0x19 0x1C). With
 * `occupation` (TROOP OCCUPATION) a table entry other than 0x70 is a
 * pattern: (entry & 3) + 0x71 shown, then every entry turned left by two
 * bits after each row; the table is changed. The grey display mode's
 * palette write (cs:0x1BD set) isn't done.
 */
export function drawDensity(fb: Uint8Array, buf: Uint8Array, table: Uint8Array, occupation: boolean, x: number, y: number, w: number, rows: number, lat: number): void {
  // 0xAF8: the screen offset (y clamped to 199)
  let row = (y >= 200 ? 199 : y) * SCREEN_W + x;
  let si = 0;
  let ax = lat;
  for (let r = 0; r < rows; r++) {
    let di = row;
    let s = si;
    let cx = w;
    // 0x2246: the cut near the poles
    let cut = 0;
    const a = Math.abs(s16(ax)) - 0x46;
    if (a >= 0) {
      cut = POLE_CUT[a] ?? 0x4b;
      s += cut;
      cx -= 2 * cut;
      if (cx < 0) {
        fb.fill(0, di, di + w);
        cx = 0;
        cut = 0;
      } else {
        for (let i = 0; i < cut - 4; i++) fb[di++] = 0;
        if (cut >= 4) {
          fb[di++] = 0x1c;
          fb[di++] = 0x19;
        }
        fb[di++] = 0x18;
        fb[di++] = 0x17;
      }
    }
    if (cx > 0) {
      const colour = (v: number) => {
        const c = table[v];
        return occupation && c !== DENSITY_EDGE ? (c & 3) + 0x71 : c;
      };
      for (let i = 0; i < cx - 1; i++, s++) {
        const v = buf[s] ?? 0;
        fb[di++] = v === (buf[s + 1] ?? 0) && v === (buf[s + ROWS_STRIDE] ?? 0) ? colour(v) : DENSITY_EDGE;
      }
      const v = buf[s] ?? 0;
      fb[di++] = v === (buf[s + ROWS_STRIDE] ?? 0) ? colour(v) : DENSITY_EDGE;
    }
    // 0x2287
    if (cut) {
      fb[di++] = 0x17;
      fb[di++] = 0x18;
      if (cut >= 4) {
        fb[di++] = 0x19;
        fb[di++] = 0x1c;
        for (let i = 0; i < cut - 4; i++) fb[di++] = 0;
      }
    }
    ax = u16(ax + 1);
    if (occupation) for (let i = 0; i < 256; i++) if (table[i] !== DENSITY_EDGE) table[i] = ((table[i] << 2) | (table[i] >> 6)) & 0xff;
    si += ROWS_STRIDE;
    row += SCREEN_W;
  }
}

/**
 * DN386 entry 19 (@0x186F): a line, a pixel for every bit of `pattern`
 * turned out at the top (it starts again for every line), inside `clip`
 * (right and bottom excluded). Level and upright lines (@0x18A2 / 0x18EE)
 * run from their left / top end, both ends drawn; others (@0x1944) step
 * from (x1, y1) along the longer way, the error starting at half of it,
 * the first point left out and the last drawn.
 */
export function patternLine(fb: Uint8Array, width: number, x1: number, y1: number, x2: number, y2: number, colour: number, pattern: number, clip: { x0: number; y0: number; x1: number; y1: number }): void {
  let p = pattern & 0xffff;
  const bit = () => {
    const c = p & 0x8000;
    p = ((p << 1) | (c ? 1 : 0)) & 0xffff;
    return !!c;
  };
  if (y1 === y2) {
    if (y1 < clip.y0 || y1 >= clip.y1) return;
    const x0 = Math.min(x1, x2);
    const n = Math.abs(x2 - x1) + 1;
    for (let i = 0, x = x0; i < n; i++, x++) if (bit() && x >= clip.x0 && x < clip.x1) fb[y1 * width + x] = colour;
  } else if (x1 === x2) {
    let y0 = Math.min(y1, y2);
    let n = Math.abs(y2 - y1);
    if (y0 >= 200) return;
    if (y0 < 0) {
      n += y0;
      y0 = 0;
    }
    if (x1 < clip.x0 || x1 >= clip.x1) return;
    for (let i = 0, y = y0; i <= n; i++, y++) if (bit() && y >= clip.y0 && y < clip.y1) fb[y * width + x1] = colour;
  } else {
    const sy = y2 > y1 ? 1 : -1;
    const sx = x2 > x1 ? 1 : -1;
    const dy = Math.abs(y2 - y1);
    const dx = Math.abs(x2 - x1);
    // the straight step along the longer way, the diagonal one when the error runs over
    const major = dx > dy ? dx : dy;
    const minor = dx > dy ? dy : dx;
    const straight = dx > dy ? [sx, 0] : [0, sy];
    let err = major >> 1;
    let x = x1;
    let y = y1;
    for (let i = 0; i < major; i++) {
      err += minor;
      if (err >= major) {
        err -= major;
        x += sx;
        y += sy;
      } else {
        x += straight[0];
        y += straight[1];
      }
      if (bit() && x >= clip.x0 && y >= clip.y0 && x < clip.x1 && y < clip.y1) fb[y * width + x] = colour;
    }
  }
}
