/**
 * The player package (tools/package.ts): the Game tab alone, on one built-in
 * profile, for somebody who only wants to play. No studio, no game files: the
 * player's own copy of Dune is asked for once, or found next to the program
 * (launcher/main.go serves both the page and those files).
 */
import { useEffect, useState } from "react";
import { importProfileZip, newProfile } from "../game/profiles";
import { setBundledProfile } from "../game/store";
import { GameStudio, type PlayerSetup } from "../ui/GameStudio";
import { ProfileProvider } from "../ui/ProfileContext";
import { RoutedProvider } from "../ui/routing";
import { ErrorBoundary } from "../ui/shared";

/** player.json, written by tools/package.ts. */
export interface PlayerInfo {
  /** what's in the header: "Dune (1992), remastered" */
  title: string;
  /** which one this is, for whoever hears about a problem: "test build of 25 Dec 2026 (b910498)" */
  build: string;
  /** the pictures: a profile .zip */
  pack: { file: string; size: number };
}

const mb = (n: number) => `${(n / 1e6).toFixed(0)} MB`;

async function getJson<T>(url: string): Promise<T | null> {
  const r = await fetch(url, { cache: "no-store" });
  return r.ok && (r.headers.get("content-type") || "").includes("json") ? ((await r.json()) as T) : null;
}

/** Read the built-in pictures, telling how far it is. */
async function loadPack(pack: PlayerInfo["pack"], onStep: (done: number) => void): Promise<void> {
  const r = await fetch(pack.file);
  if (!r.ok || !r.body) throw new Error(`${pack.file}: HTTP ${r.status}`);
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let done = 0;
  for (const reader = r.body.getReader(); ; ) {
    const x = await reader.read();
    if (x.done) break;
    parts.push(x.value as Uint8Array<ArrayBuffer>);
    onStep((done += x.value.length));
  }
  const p = await importProfileZip(new Blob(parts), "Remaster");
  setBundledProfile({ ...newProfile(p.name, p.files), id: "bundled" });
}

type State = { kind: "loading"; done: number; of: number } | { kind: "ready"; info: PlayerInfo; setup: PlayerSetup } | { kind: "failed"; why: string };

export function PlayerApp() {
  const [state, setState] = useState<State>({ kind: "loading", done: 0, of: 0 });
  useEffect(() => {
    let live = true;
    (async () => {
      const info = await getJson<PlayerInfo>("player.json");
      if (!info) throw new Error("player.json is missing: this page only runs from its own program");
      const [local] = await Promise.all([
        getJson<PlayerSetup["local"]>("local/index.json").catch(() => null),
        loadPack(info.pack, (done) => live && setState({ kind: "loading", done, of: info.pack.size })),
      ]);
      if (live) setState({ kind: "ready", info, setup: { local: local ?? [] } });
    })().catch((e) => live && setState({ kind: "failed", why: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, []);

  if (state.kind !== "ready")
    return (
      <div className="player-loading" data-testid="player-loading">
        <h1 className="about-logo">
          RE<span className="sun">◍</span>DUNE
        </h1>
        {state.kind === "failed" ? (
          <p style={{ color: "var(--red)" }}>It didn't start: {state.why}. Close this window and start ReDune again.</p>
        ) : (
          <p className="muted">
            Loading the pictures… {state.of > 0 && `${mb(state.done)} of ${mb(state.of)}`}
          </p>
        )}
      </div>
    );
  return (
    <ProfileProvider>
      <RoutedProvider value={{ pending: null, clear: () => {}, open: () => {}, openIn: () => {} }}>
        <div className="app player">
          <div className="row player-head">
            <h1 className="h1">REDUNE</h1>
            <span className="sub">{state.info.title}</span>
            <span className="grow" />
            <span className="sub" data-testid="player-build">
              {state.info.build}
            </span>
          </div>
          <ErrorBoundary>
            <GameStudio player={state.setup} />
          </ErrorBoundary>
          <Help />
        </div>
      </RoutedProvider>
    </ProfileProvider>
  );
}

function Help() {
  return (
    <div className="panel">
      <div className="panel-h">
        <span className="panel-title">How to play</span>
      </div>
      <div className="panel-b small player-help">
        <div>
          <b>The mouse</b> moves the game's own pointer. Left click walks, talks and picks from the menu; the arrows of the compass lead to the next room.
        </div>
        <div>
          <b>Saving:</b> in the game, <code>Others…</code> → <code>SAVE GAME</code>. Saves are copied to the list above and stay in this browser; ⤓ makes a copy of one.
        </div>
        <div>
          <b>
            <kbd>F8</kbd> reports a problem:
          </b>{" "}
          press it the moment something looks wrong, say what you expected, and send the file it saves to whoever gave you this.
        </div>
        <div>
          <b>
            <kbd>`</kbd> (left of 1)
          </b>{" "}
          switches between the new pictures and the original ones. <b>Full screen</b> is at the top right, <kbd>Esc</kbd> leaves it.
        </div>
      </div>
    </div>
  );
}
