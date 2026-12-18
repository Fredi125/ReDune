import { useEffect, useRef } from "react";
import { decodeSprite, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import type { SalSection } from "../codecs/sal";
import type { GradTable } from "../codecs/globdata";
import { blitSprite, drawBackdrop, drawLine, fillPolygon, type PixelSink } from "../game/roomRender";

/** Decode every sprite of a furniture sheet (null where one doesn't decode). */
export function buildSpriteCanvases(sf: SpriteFile): (Sprite | null)[] {
  const out: (Sprite | null)[] = [];
  for (let i = 0; i < sf.count; i++) {
    try {
      const s = decodeSprite(sf.data, i);
      out.push(s.width && s.height ? s : null);
    } catch {
      out.push(null);
    }
  }
  return out;
}

function hexToRgb(s: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(s.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];
}

/** Composite one SAL room section (gradient polygons, line fills, decoration sprites). */
export function RoomCanvas(props: {
  section: SalSection;
  sprites: (Sprite | null)[] | null;
  palette: Map<number, RGB> | null;
  /** full-screen 8-bit backdrop under the room (a location's outside view) */
  backdrop?: Sprite | null;
  gradTables: GradTable[] | null;
  scale: number;
  show: { sprites: boolean; polys: boolean; rects: boolean };
  bg: string;
  rev: number;
  filter?: string;
  /** Clicked the room at (x, y) in game pixels. */
  onPick?: (x: number, y: number, ev: React.MouseEvent) => void;
  /** The pointer moved over (x, y), or left the room (null). */
  onHover?: (p: { x: number; y: number } | null) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const W = 320;
  const H = 200;

  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingEnabled = false;

    // Polygons + line fills go into an ImageData (per-pixel, so the planar
    // gradient + LFSR dither are faithful); sprites are composited on top.
    const img = ctx.createImageData(W, H);
    const data = img.data;
    const bg = hexToRgb(props.bg) ?? [16, 16, 24];
    for (let i = 0; i < W * H; i++) {
      data[i * 4] = bg[0];
      data[i * 4 + 1] = bg[1];
      data[i * 4 + 2] = bg[2];
      data[i * 4 + 3] = 255;
    }
    const pal = props.palette;
    const put: PixelSink = (x, y, idx) => {
      if (x < 0 || x >= W || y < 0 || y >= H) return;
      const o = (y * W + x) * 4;
      const rgb = pal?.get(idx & 0xff);
      if (rgb) {
        data[o] = rgb[0];
        data[o + 1] = rgb[1];
        data[o + 2] = rgb[2];
      } else {
        data[o] = data[o + 1] = data[o + 2] = idx & 0xff; // grayscale fallback
      }
      data[o + 3] = 255;
    };

    if (props.backdrop) drawBackdrop(props.backdrop, put);
    for (const cmd of props.section.commands) {
      if (cmd.type === "polygon" && props.show.polys) {
        fillPolygon(cmd, put);
      } else if (cmd.type === "rect_fill" && props.show.rects) {
        drawLine(cmd.x1, cmd.y1, cmd.x2, cmd.y2, cmd.header & 0xff, put);
      }
    }
    // Furniture sprites with the placement's mirror/shrink/palette bits (draw_sprite).
    // Index 0 is an NPC slot (the engine draws it from PERS, only when someone is
    // there), not a sheet sprite, so the room is shown empty.
    if (props.show.sprites && props.sprites) {
      for (const cmd of props.section.commands) {
        if (cmd.type !== "sprite" || cmd.spriteIndex <= 0) continue;
        const sp = props.sprites[cmd.spriteIndex];
        if (sp) blitSprite(sp, cmd.x, cmd.y, cmd.flags, cmd.paletteOffset, put);
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [props.section, props.sprites, props.palette, props.backdrop, props.show, props.bg, props.rev]);

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * W);
    const y = Math.floor(((e.clientY - r.top) / r.height) * H);
    return x >= 0 && y >= 0 && x < W && y < H ? { x, y } : null;
  };
  const last = useRef("");
  return (
    <canvas
      ref={ref}
      className={"pixel" + (props.onPick ? " pick-canvas" : "")}
      style={{ width: W * props.scale, height: H * props.scale, border: "1px solid var(--border)", background: props.bg, filter: props.filter ?? "none" }}
      onClick={(e) => {
        const p = at(e);
        if (p && props.onPick) props.onPick(p.x, p.y, e);
      }}
      onMouseMove={(e) => {
        if (!props.onHover) return;
        const p = at(e);
        const k = p ? `${p.x},${p.y}` : "";
        if (k !== last.current) {
          last.current = k;
          props.onHover(p);
        }
      }}
      onMouseLeave={() => {
        last.current = "";
        props.onHover?.(null);
      }}
    />
  );
}
