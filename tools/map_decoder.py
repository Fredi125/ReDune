#!/usr/bin/env python
"""
Dune 1992 MAP.HSQ Decoder

Decodes the world map terrain data from MAP.HSQ.

MAP.HSQ: 50,681 bytes decompressed (RES_MAP_SIZE = 0x0C5F9).

The map is NOT a rectangle: it is 197 latitude rows (-98..98, north first)
of different lengths, placed by TABLAT.BIN (99 records x 8 bytes, words
big-endian: +0 the row's offset from the equator row at 0x62FC, +2 half the
row's length). The equator row has 398 cells, the polar rows 6; the rows
cover 50,282 bytes, the other 399 are gaps between them. map_func @0xB58B:
cell = 0x62FC -/+ offset[|lat|] + round(lon * 2*half / 0x10000) (minus north).

Each cell byte: low nibble = height (4-15 used), bits 0x30 = zone
(0x10 green, 0x20 held by the Fremen, 0x30 by the Harkonnens; a save's map
bits replace them), bit 0x40 = a location's cell (set at start-up, never in
the file). MAP2.HSQ has the same layout: the spice field of each cell.

--world FILE.png --tablat TABLAT.BIN draws it the way the web Map tab does
(rows stretched to 398 columns; --stored keeps their real lengths). The
older --png heatmap lays the bytes out 320 wide, which is not the layout.

Related ASM functions:
  - _sub_1B58B_map_func: map access using TABLAT latitude offsets
  - _sub_1B427_map_func: map data conversion (2-bit extraction)
  - sub_1B473: map region overlay (2-bit bitfield insert)

Related resources:
  - TABLAT.BIN: 99 × 8-byte latitude lookup table
  - GLOBDATA.HSQ: globe rendering parameters
"""

import argparse
import os
import struct
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'lib'))
from compression import hsq_decompress
from png import encode_png

RES_MAP_SIZE = 0x0C5F9  # 50681 bytes
MAP_EQUATOR = 0x62FC    # the equator row's first cell
MAP_MAX_LAT = 98
WORLD_W = 398           # the equator row's length
WORLD_ROWS = 2 * MAP_MAX_LAT + 1


def parse_tablat(tablat: bytes) -> list:
    """TABLAT.BIN: 99 (row offset, half length) pairs, big-endian words."""
    if len(tablat) < 99 * 8:
        raise ValueError("TABLAT.BIN is too short")
    return [((tablat[i * 8] << 8) | tablat[i * 8 + 1], (tablat[i * 8 + 2] << 8) | tablat[i * 8 + 3])
            for i in range(99)]


def map_rows(tablat: bytes) -> list:
    """The 197 rows north to south: (lat, first cell, length)."""
    t = parse_tablat(tablat)
    rows = []
    for lat in range(-MAP_MAX_LAT, MAP_MAX_LAT + 1):
        off, half = t[abs(lat)]
        rows.append((lat, MAP_EQUATOR - off if lat < 0 else MAP_EQUATOR + off, 2 * half))
    return rows


def _height_ramp() -> list:
    """The web Map tab's height colours (game/mapViews.ts HEIGHT_RAMP), rounded the same."""
    stops = [(0, (8, 8, 12)), (4, (92, 52, 24)), (7, (176, 112, 56)),
             (10, (222, 170, 104)), (13, (236, 214, 176)), (15, (250, 246, 236))]
    out = []
    for h in range(16):
        i = 0
        while i < len(stops) - 2 and stops[i + 1][0] < h:
            i += 1
        a, ca = stops[i]
        b, cb = stops[i + 1]
        t = 0.0 if h <= a else 1.0 if h >= b else (h - a) / (b - a)
        out.append(tuple(int(ca[k] + (cb[k] - ca[k]) * t + 0.5) for k in range(3)))
    return out


HEIGHT_RAMP = _height_ramp()


def world_rgb(data: bytes, tablat: bytes, stored: bool = False) -> bytes:
    """398 x 197 RGB by height: each row stretched over 398 columns, or centred at its length."""
    rgb = bytearray(WORLD_W * WORLD_ROWS * 3)
    for y, (lat, start, length) in enumerate(map_rows(tablat)):
        for x in range(WORLD_W):
            if stored:
                col = x - ((WORLD_W - length) >> 1)
                if col < 0 or col >= length:
                    continue
            else:
                col = x * length // WORLD_W
            r, g, b = HEIGHT_RAMP[data[start + col] & 0x0F]
            j = (y * WORLD_W + x) * 3
            rgb[j], rgb[j + 1], rgb[j + 2] = r, g, b
    return bytes(rgb)


def render_world_png(data: bytes, tablat: bytes, outpath: str, stored: bool = False) -> tuple:
    """The map by its real rows (see the module doc) as a 398 x 197 PNG."""
    with open(outpath, 'wb') as f:
        f.write(encode_png(WORLD_W, WORLD_ROWS, world_rgb(data, tablat, stored)))
    return (WORLD_W, WORLD_ROWS)

# Auto-detected row widths tried for layout (same set as --render).
MAP_RENDER_WIDTHS = [200, 304, 320, 400, 500]
MAP_DEFAULT_WIDTH = 320


def analyze_map(data):
    """Analyze MAP data structure and contents."""
    size = len(data)
    print(f"MAP data: {size} bytes (expected {RES_MAP_SIZE})")

    # Value distribution
    hist = [0] * 256
    for b in data:
        hist[b] += 1

    print(f"\nByte value distribution:")
    print(f"  {'Value':>5}  {'Count':>6}  {'Pct':>5}  Bar")
    print(f"  {'-'*5}  {'-'*6}  {'-'*5}  {'-'*40}")
    for v in range(256):
        if hist[v] > 0:
            pct = hist[v] * 100.0 / size
            bar = '#' * min(40, int(pct))
            print(f"  0x{v:02X}  {hist[v]:6d}  {pct:4.1f}%  {bar}")

    # Unique values
    unique = sorted(set(data))
    print(f"\nUnique values ({len(unique)}): {', '.join(f'0x{v:02X}' for v in unique)}")

    # Run analysis
    runs = []
    i = 0
    while i < size:
        run_val = data[i]
        run_len = 1
        while i + run_len < size and data[i + run_len] == run_val:
            run_len += 1
        if run_len >= 8:
            runs.append((i, run_len, run_val))
        i += run_len

    print(f"\nLong runs (≥8 identical bytes): {len(runs)}")
    if runs:
        print(f"  Top 20 longest:")
        for offset, length, val in sorted(runs, key=lambda r: -r[1])[:20]:
            print(f"    offset=0x{offset:04X}  len={length:5d}  val=0x{val:02X}")


def dump_map_region(data, offset, size=256):
    """Hex dump a region of the map data."""
    end = min(offset + size, len(data))
    for i in range(offset, end, 16):
        hex_str = ' '.join(f'{data[j]:02X}' for j in range(i, min(i + 16, end)))
        ascii_str = ''.join(
            chr(b) if 32 <= b < 127 else '.'
            for b in data[i:min(i + 16, end)]
        )
        print(f"  {i:05X}: {hex_str:<48s}  {ascii_str}")


def render_map_ascii(data, width=200, height=100):
    """Render map data as ASCII art using terrain value mapping."""
    size = len(data)
    chars = ' .:-=+*#%@'

    # Determine dimensions: try common widths
    # The map is accessed linearly, so we try various row widths
    best_width = width
    for w in [200, 304, 320, 400, 500]:
        if size % w < 10:
            best_width = w
            break

    actual_height = (size + best_width - 1) // best_width
    print(f"Rendering map as {best_width} x {actual_height} (scale: {best_width//width}:1)")

    # Scale down for display
    x_step = max(1, best_width // width)
    y_step = max(1, actual_height // height)

    for y in range(0, actual_height, y_step):
        line = []
        for x in range(0, best_width, x_step):
            idx = y * best_width + x
            if idx < size:
                val = data[idx]
                # Map terrain values to characters
                if val == 0:
                    c = ' '
                elif val <= 4:
                    c = '.'
                elif val <= 8:
                    c = ':'
                elif val <= 0x10:
                    c = '-'
                elif val <= 0x20:
                    c = '='
                elif val <= 0x30:
                    c = '+'
                elif val <= 0x40:
                    c = '*'
                else:
                    c = '#'
                line.append(c)
        print(''.join(line))


def detect_map_width(size: int) -> int:
    """Auto-detect the map row width.

    Tries 200/304/320/400/500 in order and returns the first that divides the
    data size with remainder < 10 (the same heuristic as --render). Falls back
    to 0x140 (320) when none fit.
    """
    for w in MAP_RENDER_WIDTHS:
        if size % w < 10:
            return w
    return MAP_DEFAULT_WIDTH


def map_heatmap_color(val: int) -> tuple:
    """Map a terrain byte (0x00-0xFF) to an (R, G, B) heatmap color.

    Deterministic 256-entry gradient running low->high:
      - 0x00-0x3F  black -> blue          (deep sand / lowest values)
      - 0x40-0x7F  blue  -> green         (low-mid terrain)
      - 0x80-0xBF  green -> yellow        (mid-high terrain)
      - 0xC0-0xFF  yellow -> red -> white (rock / highest values)
    Each band linearly interpolates between its two anchor colors so that
    the full 0x00..0xFF range spans black/blue (low) to red/white (high).
    """
    if val < 0x40:
        # black (0,0,0) -> blue (0,0,255)
        t = val / 0x3F
        return (0, 0, int(255 * t))
    if val < 0x80:
        # blue (0,0,255) -> green (0,255,0)
        t = (val - 0x40) / 0x3F
        return (0, int(255 * t), int(255 * (1 - t)))
    if val < 0xC0:
        # green (0,255,0) -> yellow (255,255,0)
        t = (val - 0x80) / 0x3F
        return (int(255 * t), 255, 0)
    # yellow (255,255,0) -> red (255,0,0) -> white (255,255,255)
    t = (val - 0xC0) / 0x3F
    if t < 0.5:
        # yellow -> red: drop green
        u = t / 0.5
        return (255, int(255 * (1 - u)), 0)
    # red -> white: raise green and blue
    u = (t - 0.5) / 0.5
    return (255, int(255 * u), int(255 * u))


def render_map_png(data: bytes, outpath: str, width: int = None) -> tuple:
    """Render raw MAP bytes to an indexed heatmap PNG.

    v1 heatmap: map bytes are laid out row-major at width W (auto-detected like
    --render: the first of 200/304/320/400/500 whose remainder against the data
    size is < 10, else 320, unless overridden via ``width``). Each terrain byte
    is mapped to an RGB color via the fixed :func:`map_heatmap_color` gradient
    (low = black/blue sand, mid = green/yellow, high = red/white rock). The final
    partial row is padded with black (0, 0, 0) so the RGB buffer is exactly
    width*height*3 bytes.

    Returns the chosen (width, height).
    """
    size = len(data)
    w = width if width else detect_map_width(size)
    h = (size + w - 1) // w  # round up to cover the final partial row

    # Precompute the 256-entry palette once.
    palette = [map_heatmap_color(v) for v in range(256)]

    rgb = bytearray(w * h * 3)  # zero-initialised => black padding on tail
    j = 0
    for b in data:
        r, g, bl = palette[b]
        rgb[j] = r
        rgb[j + 1] = g
        rgb[j + 2] = bl
        j += 3

    with open(outpath, 'wb') as f:
        f.write(encode_png(w, h, bytes(rgb)))
    return (w, h)


def main():
    parser = argparse.ArgumentParser(description='Dune 1992 MAP.HSQ Decoder')
    parser.add_argument('file', help='MAP.HSQ file')
    parser.add_argument('--raw', action='store_true',
                        help='Input is already decompressed')
    parser.add_argument('--stats', action='store_true',
                        help='Show map statistics and value distribution')
    parser.add_argument('--hex', type=str, metavar='OFFSET',
                        help='Hex dump at offset (decimal or 0x hex)')
    parser.add_argument('--render', action='store_true',
                        help='ASCII art rendering of map data')
    parser.add_argument('--png', type=str, metavar='FILE', default=None,
                        help='Render map bytes to a heatmap PNG file. v1 heatmap: '
                             'bytes laid out row-major at width W (auto-detected '
                             'like --render: first of 200/304/320/400/500 dividing '
                             'the size, else 320; override with --png-width); each '
                             'terrain byte -> RGB via a fixed gradient '
                             '(low=black/blue sand, mid=green/yellow, high=red/white '
                             'rock). Final partial row padded with black.')
    parser.add_argument('--png-width', type=int, default=None, metavar='W',
                        help='Override the auto-detected PNG row width')
    parser.add_argument('--world', type=str, metavar='FILE', default=None,
                        help='Draw the map by its real TABLAT rows (398 x 197, '
                             'by height) to a PNG; needs --tablat')
    parser.add_argument('--stored', action='store_true',
                        help='With --world: rows at their real lengths, centred')
    parser.add_argument('--tablat', type=str, metavar='FILE', default=None,
                        help='TABLAT.BIN (default: next to the map file)')
    parser.add_argument('--width', type=int, default=120,
                        help='ASCII render width (default: 120)')
    parser.add_argument('--height', type=int, default=60,
                        help='ASCII render height (default: 60)')
    args = parser.parse_args()

    raw = open(args.file, 'rb').read()
    if args.raw:
        data = raw
    else:
        data = hsq_decompress(raw)

    if len(data) != RES_MAP_SIZE:
        print(f"Warning: expected {RES_MAP_SIZE} bytes, got {len(data)}",
              file=sys.stderr)

    if args.stats:
        analyze_map(data)
        return 0

    if args.hex:
        offset = int(args.hex, 0)
        dump_map_region(data, offset)
        return 0

    if args.render:
        render_map_ascii(data, args.width, args.height)
        return 0

    if args.world:
        tab_path = args.tablat or os.path.join(os.path.dirname(os.path.abspath(args.file)), 'TABLAT.BIN')
        if not os.path.exists(tab_path):
            print(f"--world needs TABLAT.BIN (not found at {tab_path}; pass --tablat)", file=sys.stderr)
            return 1
        w, h = render_world_png(data, open(tab_path, 'rb').read(), args.world, args.stored)
        print(f"Wrote world map PNG {args.world}: {w} x {h} ({'stored rows' if args.stored else 'rows stretched'})")
        return 0

    if args.png:
        w, h = render_map_png(data, args.png, args.png_width)
        print(f"Wrote heatmap PNG {args.png}: {w} x {h}")
        return 0

    # Default: brief summary
    unique = len(set(data))
    hist = {}
    for b in data:
        hist[b] = hist.get(b, 0) + 1
    top3 = sorted(hist.items(), key=lambda x: -x[1])[:3]
    print(f"MAP.HSQ: {len(data)} bytes, {unique} unique values")
    print(f"  Most common: {', '.join(f'0x{v:02X} ({c} times, {c*100//len(data)}%)' for v,c in top3)}")
    return 0


if __name__ == '__main__':
    sys.exit(main() or 0)
