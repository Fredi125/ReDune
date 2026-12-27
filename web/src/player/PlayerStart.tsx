import { canPickFolder } from "../game/folder";

/**
 * The player package's first screen, over the (empty) game picture: ask for the
 * player's own Dune, and say what's still missing.
 */
export function PlayerStart(props: { busy: boolean; over: boolean; status: string; exe: boolean; data: boolean; onFolder: () => void; onFiles: () => void }) {
  const part = (ok: boolean, name: string, what: string) => (
    <li className={ok ? "ok" : ""}>
      <span aria-hidden="true">{ok ? "✓" : "○"}</span> <code>{name}</code> {what}
    </li>
  );
  const some = props.exe !== props.data;
  return (
    <div className={"player-start" + (props.over ? " over" : "")} data-testid="player-start">
      <h2>Where is your Dune?</h2>
      <p>
        This plays your own copy of <b>Dune</b> (1992, the CD version). Choose the folder it's in:
      </p>
      <ul>
        {part(props.exe, "DNCDPRG.EXE", "the game")}
        {part(props.data, "DUNE.DAT", "its data (the big one, often only on the CD)")}
      </ul>
      <div className="row" style={{ justifyContent: "center" }}>
        <button className="btn primary big" disabled={props.busy} onClick={props.onFolder} data-testid="player-folder">
          📁 Choose the folder…
        </button>
        <button className="btn" disabled={props.busy} onClick={props.onFiles} data-testid="player-files">
          {some ? `Choose ${props.exe ? "DUNE.DAT" : "DNCDPRG.EXE"}…` : "or the two files…"}
        </button>
      </div>
      <p className="small muted">
        {canPickFolder() ? "The browser asks whether this page may view the folder: say yes." : "The browser may call this “uploading” the folder: say yes."} Only Dune's own files are read, nothing
        leaves this computer, and you're only asked once. Or drop the folder here.
      </p>
      {props.status && (
        <p className="small" data-testid="player-status">
          {props.status}
        </p>
      )}
    </div>
  );
}
