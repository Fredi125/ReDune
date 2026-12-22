/**
 * The open book over the picture (engine/book.ts, game/bookDraw.ts): the
 * cover, a page, or the credits after the last. The panel's open book turns
 * the pages, and here so do the left and right halves of the page; a click on
 * the strip of film plays its scene.
 */
import { useEffect, useRef, useState } from "react";
import type { GameFont } from "../codecs/font";
import { FILM_STRIP } from "../engine/book";
import { type BookArt, drawCover, drawPage, PAGE_H, PAGE_W, pageRgba, type PageText } from "../game/bookDraw";
import { type Videos, videoFrameMs, VideoRun } from "../game/videos";

export interface BookLayerProps {
  art: BookArt;
  tall: GameFont;
  small: GameFont | null;
  /** null: the cover; "end": the credits */
  page: PageText | "end" | null;
  videos: Videos;
  onTurn: (by: 1 | -1) => void;
  onFilm: (n: number) => void;
}

export function BookLayer(p: BookLayerProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const page = p.page;
  const [over, setOver] = useState<"back" | "on" | "film">("on");
  useEffect(() => {
    const ctx = ref.current?.getContext("2d");
    if (!ctx) return;
    if (page !== "end") {
      const fb = page ? drawPage(p.art, p.tall, p.small, page) : drawCover(p.art);
      ctx.putImageData(new ImageData(pageRgba(fb, p.art.palette), PAGE_W, PAGE_H), 0, 0);
      return;
    }
    // loc_009F5: CREDITS.HNM, once through
    let live = true;
    let raf = 0;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);
    p.videos.get("CREDITS.HNM").then((f) => {
      if (!live || !f) return;
      const run = new VideoRun(f, "CREDITS.HNM");
      const per = videoFrameMs(run.name);
      const t0 = performance.now();
      const tick = () => {
        const n = Math.floor((performance.now() - t0) / per);
        let moved = false;
        while (run.at < n && run.next()) moved = true;
        if (moved) ctx.putImageData(new ImageData(run.rgba(null), PAGE_W, PAGE_H), 0, 0);
        if (!run.done) raf = requestAnimationFrame(tick);
      };
      tick();
    });
    return () => {
      live = false;
      cancelAnimationFrame(raf);
    };
  }, [p.art, p.tall, p.small, page === null || page === "end" ? page : JSON.stringify(page), p.videos]); // eslint-disable-line react-hooks/exhaustive-deps
  const where = (e: React.MouseEvent<HTMLCanvasElement>): "back" | "on" | "film" => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * PAGE_W;
    const y = ((e.clientY - r.top) / r.height) * PAGE_H;
    if (page && page !== "end" && page.film !== null && x >= FILM_STRIP.x0 && x < FILM_STRIP.x1 && y >= FILM_STRIP.y0 && y < FILM_STRIP.y1) return "film";
    return page && x < PAGE_W / 2 ? "back" : "on";
  };
  return (
    <canvas
      ref={ref}
      width={PAGE_W}
      height={PAGE_H}
      data-testid="play-book"
      data-page={page === null ? "cover" : page === "end" ? "end" : page.number}
      title={{ back: "The page before", on: page === "end" ? "" : page ? "The next page" : "Open the book", film: "Play this scene" }[over]}
      onMouseMove={(e) => setOver(where(e))}
      onClick={(e) => {
        const w = where(e);
        if (w === "film") p.onFilm((page as PageText).film!);
        else p.onTurn(w === "back" ? -1 : 1);
      }}
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", imageRendering: "pixelated", background: "#000", cursor: "pointer" }}
    />
  );
}
