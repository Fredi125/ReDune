/**
 * "Save into the repo's packs/": writes the active profile into
 * packs/<folder>/ through the dev server, ready to commit with git. Shown in
 * the profile bar's ⤓ Save menu and the Game tab's Profile panel, only under
 * `npm run dev`.
 */
import { useEffect, useState } from "react";
import { defaultPackFolder, PACK_NAME_RE } from "../game/packFiles";
import { useProfiles } from "./ProfileContext";
import { saveToRepoPack, useRepoPacks } from "./repoPacks";

export function SaveToPack(props: { onSaved?: (msg: string) => void }) {
  const pf = useProfiles();
  const repo = useRepoPacks();
  const p = pf.active;
  const [folder, setFolder] = useState(() => (p ? defaultPackFolder(p.name, repo.packs) : ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Suggest a folder whenever another profile becomes active.
  useEffect(() => {
    setFolder(p ? defaultPackFolder(p.name, repo.packs) : "");
    setMsg(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p?.id, repo.available]);

  if (!repo.available) return null;
  if (!p) return <div className="small muted">Choose a profile first: “Original game” has no changes to save.</div>;
  if (!p.files.length) return <div className="small muted">“{p.name}” has no files yet.</div>;

  const valid = PACK_NAME_RE.test(folder);
  const there = repo.packs.find((x) => x.name.toLowerCase() === folder.toLowerCase());
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await saveToRepoPack(p, there ? there.name : folder);
      const parts = [`${r.written.length} file${r.written.length === 1 ? "" : "s"} written`];
      if (r.removed.length) parts.push(`${r.removed.length} old one${r.removed.length === 1 ? "" : "s"} removed`);
      const text = `Saved “${p.name}” to ${r.dir}/ (${parts.join(", ")}). Commit it with git to keep it: git add ${r.dir}`;
      const extra = r.untouched.length ? ` · left alone (not from this profile): ${r.untouched.join(", ")}` : "";
      setMsg({ ok: true, text: text + extra });
      props.onSaved?.(`Saved to ${r.dir}/`);
    } catch (e) {
      setMsg({ ok: false, text: `Couldn't save: ${e instanceof Error ? e.message : e}` });
    }
    setBusy(false);
  };

  return (
    <div className="save-pack">
      <div className="row" style={{ gap: 4, alignItems: "center" }}>
        <span className="small muted">packs/</span>
        <input
          value={folder}
          onChange={(e) => setFolder(e.target.value.trim())}
          onKeyDown={(e) => e.key === "Enter" && valid && !busy && save()}
          spellCheck={false}
          style={{ width: 150 }}
          title="The folder under packs/ (letters, digits, _ . -)"
        />
        <button className="btn primary" disabled={!valid || busy} onClick={save} title="Write this profile's files there (the dev server does it)">
          {busy ? "Saving…" : "💾 Save"}
        </button>
      </div>
      <div className="small muted" style={{ maxWidth: 340 }}>
        {!valid
          ? "Letters, digits, _ . - only."
          : there
            ? `Replaces packs/${there.name}/${there.title ? ` (“${there.title}”)` : ""}: the profile's ${p.files.length === 1 ? "file is" : `${p.files.length} files are`} written, and files an earlier save put there that the profile no longer has are removed.`
            : `A new folder with the profile's ${p.files.length} file${p.files.length === 1 ? "" : "s"}.`}
      </div>
      {msg && <div className={"small " + (msg.ok ? "ok" : "bad")} style={{ maxWidth: 340, overflowWrap: "anywhere" }}>{msg.text}</div>}
    </div>
  );
}
