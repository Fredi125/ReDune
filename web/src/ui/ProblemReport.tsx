/**
 * "Report a problem" over the game (GameStudio): the moment is kept when it
 * opens (the screen, the game's last frames, its memory: game/problemReport.ts),
 * then the player says what went wrong, can point at the frame where it did,
 * and saves it all as one .zip. Nothing is sent anywhere.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { formatSize } from "../game/files";
import { trailFrame, type TrailCopy } from "../game/frameTrail";
import { rgbaOf } from "./stageShot";

/** What was kept when the box opened. */
export interface ReportMoment {
  /** performance.now() then */
  t: number;
  trail: TrailCopy;
  screen: Promise<Uint8Array | null>;
}
export interface ReportWords {
  text: string;
  moment: { frame: number; before: number } | null;
}

/** What you saw of a frame of the game, in words. */
const shownWords = (shown: string) => (shown.endsWith("+old") ? "this is the game's own frame; the HD picture was changing over it" : shown ? "this is the game's own frame; you saw an HD picture over it" : "this is the game's own frame, and it's what you saw");

export function ProblemReport(props: {
  moment: ReportMoment;
  /** makes the file and hands it over: its name and size */
  onSave: (w: ReportWords) => Promise<{ name: string; size: number }>;
  onClose: () => void;
}) {
  const { moment } = props;
  const { trail } = moment;
  const [text, setText] = useState("");
  /** the frame pointed at (its number), the last + 1 = what was on the screen */
  const now = trail.shots.length;
  const [at, setAt] = useState(now);
  const [shot, setShot] = useState<string | null>(null);
  const [state, setState] = useState<{ kind: "write" } | { kind: "saving" } | { kind: "saved"; name: string; size: number } | { kind: "failed"; why: string }>({ kind: "write" });
  const canvas = useRef<HTMLCanvasElement>(null);
  const words = useRef<HTMLTextAreaElement>(null);
  useEffect(() => words.current?.focus(), []);
  useEffect(() => {
    let live = true;
    let url: string | null = null;
    void moment.screen.then((b) => {
      if (!live || !b) return;
      url = URL.createObjectURL(new Blob([b as Uint8Array<ArrayBuffer>], { type: "image/png" }));
      setShot(url);
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [moment]);
  const frame = useMemo(() => (at < now ? trailFrame(trail, at) : null), [trail, at, now]);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !frame) return;
    c.width = trail.w;
    c.height = trail.h;
    c.getContext("2d")!.putImageData(new ImageData(rgbaOf(frame, trail.w, trail.h), trail.w, trail.h), 0, 0);
  }, [frame, trail]);
  const before = at < now ? Math.max(0, moment.t - trail.shots[at].t) : 0;

  const save = async () => {
    setState({ kind: "saving" });
    try {
      const r = await props.onSave({ text, moment: at < now ? { frame: at, before: Math.round(before) } : null });
      setState({ kind: "saved", ...r });
    } catch (e) {
      setState({ kind: "failed", why: e instanceof Error ? e.message : String(e) });
    }
  };
  // (the game under it hears none of this)
  const stop = {
    onKeyDown: (e: React.KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape" && state.kind !== "saving") props.onClose();
    },
    onKeyUp: (e: React.KeyboardEvent) => e.stopPropagation(),
    onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    onPointerUp: (e: React.PointerEvent) => e.stopPropagation(),
    onPointerMove: (e: React.PointerEvent) => e.stopPropagation(),
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
  };
  return (
    <div className="game-report" data-testid="report" role="dialog" aria-label="Report a problem" {...stop}>
      <div className="game-report-box">
        {state.kind === "saved" ? (
          <>
            <b>Saved: {state.name}</b>
            <p data-testid="report-saved">
              It's in your downloads ({formatSize(state.size)}). Attach it to your message to whoever is fixing it: it holds what they need to be where you are now. Nothing was sent.
            </p>
            <div className="row">
              <button className="btn primary" data-testid="report-done" onClick={props.onClose}>
                ▶ Back to the game
              </button>
            </div>
          </>
        ) : (
          <>
            <b>Report a problem</b>
            <div className="game-report-cols">
              <div className="col" style={{ gap: 6 }}>
                <div className="game-report-shot">
                  {at < now ? <canvas ref={canvas} data-testid="report-frame" /> : shot ? <img src={shot} alt="The screen as it was" data-testid="report-screen" /> : <span className="muted small">no picture</span>}
                </div>
                {now > 1 && (
                  <label className="col small" style={{ gap: 2 }}>
                    <span className="muted">Over in a blink? Go back to where it went wrong:</span>
                    <input type="range" min={0} max={now} value={at} data-testid="report-at" onChange={(e) => setAt(Number(e.target.value))} />
                    <span data-testid="report-at-words">{at < now ? `${(before / 1000).toFixed(1)} s before (${shownWords(trail.shots[at].shown)})` : "now, as it was on the screen"}</span>
                  </label>
                )}
              </div>
              <div className="col" style={{ gap: 6 }}>
                <textarea
                  ref={words}
                  data-testid="report-text"
                  rows={7}
                  value={text}
                  placeholder={"What went wrong, and what did you expect?\n\nFor example: I left the cistern and the old picture showed for a moment."}
                  onChange={(e) => setText(e.target.value)}
                />
                <details className="small muted">
                  <summary>What's in the file</summary>
                  <ul>
                    <li>this picture, and the game's own frames of the last seconds</li>
                    <li>the game as it is now, as a save, with its memory; your newest saves</li>
                    <li>where you are, what you did lately in this tab, errors of the page</li>
                    <li>your settings, the names of your profile's files, which browser and graphics card</li>
                  </ul>
                  No game files and none of your pictures. It's saved on your computer; nothing is sent anywhere.
                </details>
              </div>
            </div>
            {state.kind === "failed" && (
              <div className="small" style={{ color: "var(--red)" }} data-testid="report-failed">
                The report couldn't be made: {state.why}
              </div>
            )}
            <div className="row">
              <button className="btn primary" data-testid="report-save" disabled={state.kind === "saving"} onClick={() => void save()}>
                {state.kind === "saving" ? "Putting it together…" : "⤓ Save the report"}
              </button>
              <button className="btn" data-testid="report-cancel" disabled={state.kind === "saving"} onClick={props.onClose}>
                Cancel
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
