/**
 * The profile bar at the top of every tab: see which profile is active, switch
 * to another (or back to the original game), make a new one, or load one from
 * a pack folder, a shared .zip or (under `npm run dev`) the repo's packs/,
 * and save it as a .zip or into packs/ (to commit).
 * The Game tab's Profile panel has the rest (rename, duplicate, delete,
 * per-file revert).
 */
import { useEffect, useRef, useState } from "react";
import { ORIGINAL } from "../game/profiles";
import { useProfiles } from "./ProfileContext";
import { refreshRepoPacks, useRepoPacks, type RepoPack } from "./repoPacks";
import { SaveToPack } from "./SaveToPack";

export function ProfileBar(props: { onShowProfile?: () => void }) {
  const pf = useProfiles();
  const [menu, setMenu] = useState<"" | "load" | "save">("");
  const repo = useRepoPacks();
  const packs = repo.packs.length ? repo.packs : null;
  const [busy, setBusy] = useState("");
  const [flash, setFlash] = useState("");
  const zipInput = useRef<HTMLInputElement>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // Folders need the non-standard attribute, which React doesn't pass through.
  useEffect(() => {
    dirInput.current?.setAttribute("webkitdirectory", "");
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setMenu("");
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(""), 6000);
    return () => clearTimeout(t);
  }, [flash]);

  const done = (what: string, ok: boolean) => {
    setBusy("");
    setMenu("");
    if (ok) setFlash(what);
  };

  const loadRepoPack = async (p: RepoPack) => {
    setBusy(`Loading ${p.name}…`);
    try {
      const entries = [];
      for (const f of p.files) {
        const r = await fetch(`packs/${encodeURIComponent(p.name)}/${f.path.split("/").map(encodeURIComponent).join("/")}`);
        if (!r.ok) throw new Error(`${f.path}: HTTP ${r.status}`);
        entries.push({ path: f.path, blob: await r.blob() });
      }
      const prof = await pf.importEntries(entries, p.name);
      done(prof ? `Loaded “${prof.name}” from packs/${p.name}` : "", !!prof);
    } catch (e) {
      pf.setNote(`Couldn't load packs/${p.name}: ${e instanceof Error ? e.message : e}`);
      done("", false);
    }
  };

  const locked = pf.locked;
  const count = pf.active?.files.length ?? 0;

  return (
    <div className="profile-bar" ref={box}>
      <span className="small muted">Profile</span>
      <select
        value={pf.activeId}
        disabled={!!locked}
        title={locked || "The changes the game starts with, and the files the Studio tabs open"}
        onChange={(e) => {
          pf.select(e.target.value);
          const p = pf.profiles.find((x) => x.id === e.target.value);
          setFlash(p ? `Switched to “${p.name}”` : "Back to the original game");
        }}
      >
        <option value={ORIGINAL}>Original game (no changes)</option>
        {pf.profiles.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} · {p.files.length} file{p.files.length === 1 ? "" : "s"}
          </option>
        ))}
      </select>
      <button
        className="btn"
        disabled={!!locked}
        title={locked || "Start a new, empty profile (it becomes the active one)"}
        onClick={() => {
          const p = pf.create();
          setFlash(`Created “${p.name}”`);
        }}
      >
        ＋ New
      </button>
      <div className="profile-bar-menu">
        <button className="btn" disabled={!!locked || !!busy} title={locked || "Load a profile someone shared, or one of your packs"} onClick={() => {
            // Re-read packs/: files may have been added or saved since.
            if (menu !== "load") void refreshRepoPacks();
            setMenu((m) => (m === "load" ? "" : "load"));
          }}>
          {busy || "⤒ Load ▾"}
        </button>
        {menu === "load" && (
          <div className="profile-bar-pop">
            {packs && (
              <>
                <div className="small muted">From the repo's packs/</div>
                {packs.map((p) => (
                  <button key={p.name} className="btn" onClick={() => loadRepoPack(p)} title={p.files.map((f) => f.path).join("\n")}>
                    📦 {p.name} <span className="muted">({p.files.filter((f) => !/REDUNE-PROFILE\.JSON$/i.test(f.path)).length})</span>
                  </button>
                ))}
                <hr />
              </>
            )}
            <button className="btn" onClick={() => dirInput.current?.click()} title="A folder with REDUNE-PROFILE.JSON and the changed files (like packs/remastered)">
              📁 a pack folder…
            </button>
            <button className="btn" onClick={() => zipInput.current?.click()} title="A .zip made with “⤓ Share .zip” in the Game tab">
              🗜 a shared .zip…
            </button>
          </div>
        )}
      </div>
      {pf.active && (
        <div className="profile-bar-menu">
          <button className="btn" title="Keep or share this profile: a .zip, or (npm run dev) a folder in the repo's packs/" onClick={() => setMenu((m) => (m === "save" ? "" : "save"))}>
            ⤓ Save ▾
          </button>
          {menu === "save" && (
            <div className="profile-bar-pop">
              <button
                className="btn"
                disabled={!count}
                title="Download its changed files as one .zip: load it back with ⤒ Load → a shared .zip"
                onClick={async () => {
                  await pf.share();
                  done(`Downloaded “${pf.active!.name}” as a .zip`, true);
                }}
              >
                🗜 as a .zip (to keep or share)
              </button>
              {repo.available && (
                <>
                  <hr />
                  <div className="small muted">Into the repo's packs/ (to commit with git)</div>
                  <SaveToPack onSaved={(m) => setFlash(m)} />
                </>
              )}
            </div>
          )}
        </div>
      )}
      {pf.active && (
        <button className="btn" title="Rename, duplicate, share or delete it, and see its files (Game tab)" onClick={props.onShowProfile}>
          {count} change{count === 1 ? "" : "s"} →
        </button>
      )}
      {flash && <span className="small ok">{flash}</span>}
      <input
        ref={zipInput}
        type="file"
        accept=".zip,application/zip"
        style={{ display: "none" }}
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (!f) return;
          setBusy(`Loading ${f.name}…`);
          const p = await pf.importZip(f, f.name);
          done(p ? `Loaded “${p.name}”` : "", !!p);
        }}
      />
      <input
        ref={dirInput}
        type="file"
        multiple
        style={{ display: "none" }}
        onChange={async (e) => {
          const list = Array.from(e.target.files || []);
          e.target.value = "";
          if (!list.length) return;
          const folder = (list[0].webkitRelativePath || list[0].name).split("/")[0] || "Pack";
          setBusy(`Loading ${folder}…`);
          const p = await pf.importEntries(
            list.map((f) => ({ path: f.webkitRelativePath || f.name, blob: f })),
            folder,
          );
          done(p ? `Loaded “${p.name}” from ${folder}/` : "", !!p);
        }}
      />
    </div>
  );
}
