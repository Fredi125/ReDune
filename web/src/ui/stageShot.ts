/**
 * A picture of an element as it's on the screen, for a problem report: the
 * game's canvas with everything we draw over it (bubbles, boards, maps, some
 * of them canvases, some plain page). The page's part is copied with its
 * style sheets into an SVG and drawn over the canvas; where a browser won't
 * have that, only the canvases are in it.
 *
 * Everything is read before the first `await`, so the caller can change the
 * page right after the call.
 */
export function stageShot(el: HTMLElement, under: HTMLCanvasElement): Promise<Uint8Array | null> {
  const box = el.getBoundingClientRect();
  const w = Math.round(box.width);
  const h = Math.round(box.height);
  if (!w || !h) return Promise.resolve(null);
  const scale = Math.min(2, Math.max(1, under.width / Math.max(1, under.getBoundingClientRect().width)));
  const out = document.createElement("canvas");
  out.width = Math.round(w * scale);
  out.height = Math.round(h * scale);
  const cx = out.getContext("2d")!;
  cx.scale(scale, scale);
  cx.fillStyle = "#000";
  cx.fillRect(0, 0, w, h);
  const place = (c: Element) => {
    const r = c.getBoundingClientRect();
    return { x: r.left - box.left - el.clientLeft, y: r.top - box.top - el.clientTop, w: r.width, h: r.height };
  };
  const draw = (to: CanvasRenderingContext2D, c: HTMLCanvasElement) => {
    const r = place(c);
    if (!c.width || !c.height || !r.w || !r.h) return;
    to.imageSmoothingEnabled = getComputedStyle(c).imageRendering !== "pixelated";
    to.drawImage(c, r.x, r.y, r.w, r.h);
  };
  draw(cx, under);
  // the plain way, ready in case the other one fails: the canvases over it, in the page's order
  const plain = document.createElement("canvas");
  plain.width = out.width;
  plain.height = out.height;
  const px = plain.getContext("2d")!;
  px.drawImage(out, 0, 0);
  px.scale(scale, scale);
  const others = [...el.querySelectorAll("canvas")].filter((c) => c !== under);
  for (const c of others)
    try {
      draw(px, c);
    } catch {
      /* that one is missing then */
    }
  let svg: string | null = null;
  try {
    svg = pageOf(el, under, w, h);
  } catch {
    /* the plain way */
  }
  return (async () => {
    if (svg) {
      try {
        const img = new Image();
        img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
        await img.decode();
        cx.drawImage(img, 0, 0, w, h);
        return await png(out);
      } catch {
        /* the plain way */
      }
    }
    return png(plain).catch(() => null);
  })();
}

async function png(c: HTMLCanvasElement): Promise<Uint8Array | null> {
  const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  return b && new Uint8Array(await b.arrayBuffer());
}
/** A frame of the game (RGB or RGBA) as a PNG. */
export function framePng(px: Uint8Array, w: number, h: number): Promise<Uint8Array | null> {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  c.getContext("2d")!.putImageData(new ImageData(rgbaOf(px, w, h), w, h), 0, 0);
  return png(c);
}
export function rgbaOf(px: Uint8Array, w: number, h: number): Uint8ClampedArray<ArrayBuffer> {
  const n = px.length / (w * h);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let i = 0, o = 0; o < out.length; i += n, o += 4) {
    out[o] = px[i];
    out[o + 1] = px[i + 1];
    out[o + 2] = px[i + 2];
    out[o + 3] = 255;
  }
  return out;
}

/** The element's page part as an SVG: a copy with its canvases as pictures (the one under it left out) and the page's styles. */
function pageOf(el: HTMLElement, under: HTMLCanvasElement, w: number, h: number): string {
  const copy = el.cloneNode(true) as HTMLElement;
  const was = [...el.querySelectorAll("*")];
  const now = [...copy.querySelectorAll("*")];
  was.forEach((a, i) => {
    const b = now[i];
    if (a === under) {
      b.remove();
      return;
    }
    if (a instanceof HTMLCanvasElement) {
      const img = document.createElement("img");
      for (const at of [...b.attributes]) img.setAttribute(at.name, at.value);
      const r = a.getBoundingClientRect();
      img.style.width = `${r.width}px`;
      img.style.height = `${r.height}px`;
      if (a.width && a.height) img.setAttribute("src", a.toDataURL("image/png"));
      b.replaceWith(img);
    } else if (a instanceof HTMLInputElement) {
      b.setAttribute("value", a.value);
      if (a.checked) b.setAttribute("checked", "");
    }
  });
  Object.assign(copy.style, { width: `${w}px`, height: `${h}px`, maxHeight: "none", aspectRatio: "auto", background: "transparent", margin: "0", boxSizing: "border-box", borderColor: "transparent", boxShadow: "none" });
  let css = "";
  for (const s of document.styleSheets)
    try {
      for (const r of s.cssRules) if (!(r instanceof CSSFontFaceRule) && !(r instanceof CSSImportRule)) css += `${r.cssText}\n`;
    } catch {
      /* a style sheet from elsewhere */
    }
  const body = document.createElement("body");
  const font = getComputedStyle(el);
  body.setAttribute("style", `margin:0;background:transparent;width:${w}px;height:${h}px;overflow:hidden;font:${font.font.replace(/"/g, "'")};color:${font.color}`);
  const style = document.createElement("style");
  style.textContent = css;
  body.append(style, copy);
  const page = new XMLSerializer().serializeToString(body);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="${w}" height="${h}">${page}</foreignObject></svg>`;
}
