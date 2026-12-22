/**
 * Plays a film (game/films.ts) over the picture: its own canvas at the
 * film's size, stretched over the box it's in (a film of the whole screen,
 * 320×200, over the panel too); a click or a key skips it.
 */
import { useEffect, useRef } from "react";
import type { GameAudio } from "../audio/gameAudio";
import type { Film } from "../game/films";

export function FilmLayer({ film, onDone, name = "", audio }: { film: Film; onDone: () => void; name?: string; audio?: GameAudio }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    c.width = film.width;
    c.height = film.height;
    const ctx = c.getContext("2d")!;
    const quiet = film.sound && audio ? audio.film(film.sound.samples, film.sound.rate) : null;
    const t0 = performance.now();
    let raf = 0;
    let over = false;
    const end = () => {
      if (over) return;
      over = true;
      done.current();
    };
    const tick = () => {
      if (over) return;
      if (!film.draw(ctx, performance.now() - t0)) return end();
      raf = requestAnimationFrame(tick);
    };
    tick();
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    window.addEventListener("keydown", key, true);
    return () => {
      over = true;
      quiet?.();
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", key, true);
    };
  }, [film]);
  return (
    <canvas
      ref={ref}
      data-testid="play-film"
      data-film={name}
      title="Click to skip"
      onClick={() => done.current()}
      style={{ position: "absolute", left: 0, top: 0, zIndex: 4, width: "100%", height: film.height / film.width > 0.6 ? `${(200 / 152) * 100}%` : "100%", imageRendering: film.smooth ? "auto" : "pixelated", background: "#000", cursor: "pointer" }}
    />
  );
}
