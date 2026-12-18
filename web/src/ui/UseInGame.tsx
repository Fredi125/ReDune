/**
 * "▶ Use in game": sends an edited file to the Game tab, which stores it in
 * the active profile (a new one if "Original game" is selected) so the game
 * uses it on every launch until you switch profiles.
 */
import { isGameResource } from "../game/files";
import type { TabId } from "./detect";
import { useOpenIn } from "./routing";

export function UseInGame(props: {
  /** The game's own file name, e.g. COMMAND1.HSQ. */
  name: string;
  /** Builds the file when clicked (null = nothing to send). */
  build: () => Uint8Array | null | undefined;
  from: TabId;
  label?: string;
  disabled?: boolean;
}) {
  const openIn = useOpenIn();
  const name = props.name.toUpperCase();
  const known = isGameResource(name);
  return (
    <button
      className="btn"
      disabled={props.disabled || !known}
      title={
        known
          ? `Save ${name} in your game profile (Game tab). The game uses it every time it starts, until you switch the profile back to “Original game”.`
          : `${props.name || "This file"} isn't one of the game's own file names, so the game wouldn't load it. Load the original file (e.g. COMMAND1.HSQ) and edit that.`
      }
      onClick={() => {
        const bytes = props.build();
        if (bytes) openIn("game", name, bytes, undefined, props.from);
      }}
    >
      {props.label || "▶ Use in game"}
    </button>
  );
}
