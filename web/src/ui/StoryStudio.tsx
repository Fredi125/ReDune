import { useMemo, useRef, useState } from "react";
import { conditEntry, exportDialogueHsq, loadDialogue, phraseFilePart, phraseRef, phraseSibling, refreshRecord, type DialogueFile, type DialogueRecord } from "../codecs/dialogue";
import { conditionExpr, loadCondit, type ConditFile } from "../codecs/condit";
import { displayText, exportTextHsq, loadTextTable, type TextTable } from "../codecs/text";
import { downloadBytes, fetchGame, hex, LoadBar, NumberField, Panel, Tag } from "./shared";
import { createAssetSource } from "../game/assetSource";
import { useIncoming } from "./routing";
import { UseInGame } from "./UseInGame";

export function StoryStudio() {
  const [dlg, setDlg] = useState<DialogueFile | null>(null);
  const [cf, setCf] = useState<ConditFile | null>(null);
  // The two PHRASE files of a language: entries before 48 speak from part 1.
  const [phrs, setPhrs] = useState<{ 1?: { table: TextTable; name: string }; 2?: { table: TextTable; name: string } }>({});
  const phr = phrs[1]?.table ?? phrs[2]?.table ?? null;
  const [sel, setSel] = useState(0);
  const [search, setSearch] = useState("");
  const [, setVer] = useState(0);
  const phrInputRef = useRef<HTMLInputElement>(null);
  const editRaw = (r: DialogueRecord, fn: () => void) => {
    fn();
    refreshRecord(r);
    setVer((v) => v + 1);
  };
  /** Load one PHRASE file, then its other half from the game files if it's there. */
  const loadPhrase = (name: string, bytes: Uint8Array) => {
    let table: TextTable;
    try {
      table = loadTextTable(bytes);
    } catch (e) {
      alert("Not a PHRASE table: " + e);
      return;
    }
    const part = phraseFilePart(name);
    setPhrs((p) => ({ ...p, [part]: { table, name } }));
    const other = phraseSibling(name);
    if (other)
      createAssetSource(fetchGame)
        .find(other)
        .then((f) => {
          if (!f) return;
          const t = loadTextTable(f.bytes);
          setPhrs((p) => (p[phraseFilePart(other)] ? p : { ...p, [phraseFilePart(other)]: { table: t, name: other } }));
        })
        .catch(() => {});
  };
  const loadPhraseFile = (file: File) => file.arrayBuffer().then((buf) => loadPhrase(file.name, new Uint8Array(buf)));

  /** The string a line says, in the PHRASE file its entry reads from. */
  const phraseOf = (entry: number, r: DialogueRecord) => {
    if (!dlg) return null;
    const ref = phraseRef(dlg, entry, r);
    const file = phrs[ref.part];
    return { ...ref, file, line: file?.table.entries[ref.index] };
  };
  const phraseText = (entry: number, r: DialogueRecord): string | null => {
    const p = phraseOf(entry, r);
    if (!p?.file) return null;
    return p.line ? displayText(p.line.raw) : `<phrase ${hex(r.phraseIdx, 3)} missing>`;
  };
  const condExpr = (r: DialogueRecord): string | null => (cf && conditEntry(r) >= 0 ? conditionExpr(cf, conditEntry(r)) : null);

  // Auto-detect sends DIALOGUE here; also accept a CONDIT/PHRASE drop by name.
  useIncoming("story", (n, b) => {
    const u = n.toUpperCase();
    try {
      if (u.includes("CONDIT")) setCf(loadCondit(b));
      else if (u.includes("PHRASE")) loadPhrase(n, b);
      else setDlg(loadDialogue(b));
    } catch (e) {
      alert("Couldn't load into Story: " + e);
    }
  });

  const nonEmpty = useMemo(() => (dlg ? dlg.entries.filter((e) => e.records.length > 0) : []), [dlg]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return nonEmpty;
    return nonEmpty.filter((e) => {
      if (String(e.entry) === q) return true;
      if (!phr) return false;
      return e.records.some((r) => (phraseText(e.entry, r) || "").toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nonEmpty, search, phrs]);

  const entry = dlg && nonEmpty.find((e) => e.entry === sel) ? dlg.entries[sel] : nonEmpty[0];

  return (
    <div className="col">
      <input ref={phrInputRef} type="file" accept=".HSQ,.hsq" style={{ display: "none" }} onChange={(e) => e.target.files?.[0] && loadPhraseFile(e.target.files[0])} />
      <LoadBar accept=".HSQ,.hsq" sampleName="DIALOGUE.HSQ" hint="Load DIALOGUE.HSQ (required) — the dialogue script table." onLoad={(_, b) => { try { setDlg(loadDialogue(b)); } catch (e) { alert("Not DIALOGUE.HSQ: " + e); } }} />
      <div className="row">
        <div className="grow">
          <LoadBar accept=".HSQ,.hsq" sampleName="CONDIT.HSQ" hint={cf ? "CONDIT loaded ✓ — conditions resolved." : "Optional: load CONDIT.HSQ to show each option's condition."} onLoad={(_, b) => { try { setCf(loadCondit(b)); } catch (e) { alert("Not CONDIT.HSQ: " + e); } }} />
        </div>
        <div className="grow">
          <LoadBar accept=".HSQ,.hsq" sampleName="PHRASE11.HSQ" hint={phr ? `${[phrs[1]?.name, phrs[2]?.name].filter(Boolean).join(" + ")} loaded ✓${phrs[1] && phrs[2] ? "" : " (entries from 48 on read PHRASE…2, the others PHRASE…1)"}` : "Optional: PHRASE{lang}1.HSQ (its PHRASE{lang}2 is found too) for the spoken text."} onLoad={loadPhrase} />
        </div>
      </div>

      {dlg && (
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div style={{ width: 200, flexShrink: 0 }}>
            <Panel title={`Dialogue — ${nonEmpty.length}/${dlg.entryCount} entries`}>
              <input className="grow mono" style={{ width: "100%", marginBottom: 8 }} placeholder={phr ? "search text / entry#" : "search entry#"} value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="scroll" style={{ maxHeight: 460 }}>
                {filtered.map((e) => (
                  <div key={e.entry} className={"clickable" + (entry && e.entry === entry.entry ? " sel" : "")} style={{ padding: "5px 8px", borderRadius: 4, fontSize: 11 }} onClick={() => setSel(e.entry)}>
                    <b>#{e.entry}</b> <span className="muted">· {e.records.length} opt</span>
                  </div>
                ))}
              </div>
            </Panel>
          </div>

          <div className="grow">
            <Panel
              title={entry ? `Entry #${entry.entry} — ${entry.records.length} options` : "Dialogue entry"}
              accent="var(--purple)"
              right={dlg ? (
                <div className="row small" style={{ gap: 6 }}>
                  {([1, 2] as const).map((k) => {
                    const f = phrs[k];
                    return f ? (
                      <span key={k} className="row" style={{ gap: 6 }}>
                        <UseInGame name={f.name} from="story" label={`▶ ${f.name} in game`} build={() => exportTextHsq(f.table.entries)} />
                        <button className="btn" title={`Re-pack edited phrases into ${f.name}`} onClick={() => downloadBytes(f.name, exportTextHsq(f.table.entries))}>⤓ {f.name}</button>
                      </span>
                    ) : null;
                  })}
                  <UseInGame name="DIALOGUE.HSQ" from="story" label="▶ DIALOGUE in game" build={() => exportDialogueHsq(dlg.entries)} />
                  <button className="btn primary" onClick={() => downloadBytes("DIALOGUE.HSQ", exportDialogueHsq(dlg.entries))}>⤓ Export DIALOGUE.HSQ</button>
                </div>
              ) : undefined}
            >
              {!cf && <div className="small muted" style={{ marginBottom: 8 }}>Load CONDIT.HSQ to resolve conditions; PHRASE to resolve text. Fields below are editable.</div>}
              <div className="scroll" style={{ maxHeight: 480 }}>
                {entry?.records.map((r, i) => {
                  const expr = condExpr(r);
                  const said = entry ? phraseOf(entry.entry, r) : null;
                  return (
                    <div key={i} style={{ borderBottom: "1px solid #1e1a14", padding: "8px 0" }}>
                      <div className="row small" style={{ gap: 4 }}>
                        <Tag color="var(--purple)">opt {i}</Tag>
                        {r.spoken && <Tag color="var(--dim)">spoken</Tag>}
                        {r.repeatable && <Tag color="var(--blue)">repeat</Tag>}
                        {!!r.menuFlag && <Tag color="var(--amber)">menu</Tag>}
                        {!!r.actionCode && <Tag color="var(--green)">act {r.actionCode}</Tag>}
                      </div>
                      <div className="small" style={{ marginTop: 4 }}>
                        <span className="muted">IF</span>{" "}
                        <span style={{ color: "var(--blue)" }}>
                          {r.conditIdx ? `condition ${r.conditIdx} (CONDIT[${conditEntry(r)}])` : "always"}
                          {expr !== null ? `: ${expr}` : ""}
                        </span>
                      </div>
                      <div className="small" style={{ marginTop: 2, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span className="muted">SAY</span> <span className="muted" title={said ? `string ${said.index} of PHRASE…${said.part}` : ""}>phrase {r.phraseIdx}{said ? ` (part ${said.part})` : ""}:</span>{" "}
                        {!said?.file ? (
                          <a className="clickable" style={{ color: "var(--blue)", textDecoration: "underline", cursor: "pointer" }} onClick={() => phrInputRef.current?.click()}>
                            load PHRASE to see / edit text…
                          </a>
                        ) : said.line ? (
                          <input
                            className="mono"
                            style={{ flex: 1, minWidth: 200, color: "var(--text)", background: "#0f0d0a", border: "1px solid var(--border)", borderRadius: 4, padding: "2px 6px" }}
                            value={said.line.text}
                            title={`Edit the phrase text — ⤓ ${said.file.name} writes a working .HSQ`}
                            onChange={(e) => { said.line!.text = e.target.value; setVer((v) => v + 1); }}
                          />
                        ) : (
                          <span className="muted">
                            ⟨not in {said.file.name}⟩{" "}
                            <a className="clickable" style={{ color: "var(--blue)", textDecoration: "underline", cursor: "pointer" }} onClick={() => phrInputRef.current?.click()}>load another…</a>
                          </span>
                        )}
                      </div>
                      <div className="row" style={{ gap: 4, marginTop: 4, alignItems: "flex-end" }}>
                        <NumberField label="NPC" value={r.npcId} max={255} onChange={(v) => editRaw(r, () => (r.raw[1] = v & 0xff))} style={{ width: 64 }} />
                        <div className="field" style={{ width: 56 }}>
                          <label>type</label>
                          <select value={r.condType} onChange={(e) => editRaw(r, () => (r.raw[2] = (r.raw[2] & ~0xc0) | ((+e.target.value & 3) << 6)))}>
                            {[0, 1, 2, 3].map((t) => (<option key={t} value={t}>{t}</option>))}
                          </select>
                        </div>
                        <NumberField label="phrase" value={r.phraseIdx} max={1023} onChange={(v) => editRaw(r, () => { r.raw[2] = (r.raw[2] & ~0x03) | ((v >> 8) & 3); r.raw[3] = v & 0xff; })} style={{ width: 76 }} />
                        <label className="small muted"><input type="checkbox" checked={r.spoken} onChange={(e) => editRaw(r, () => (r.raw[0] = (r.raw[0] & ~0x80) | (e.target.checked ? 0x80 : 0)))} /> spoken</label>
                        <label className="small muted"><input type="checkbox" checked={r.repeatable} onChange={(e) => editRaw(r, () => (r.raw[0] = (r.raw[0] & ~0x40) | (e.target.checked ? 0x40 : 0)))} /> repeat</label>
                        <label className="small muted"><input type="checkbox" checked={!!r.menuFlag} onChange={(e) => editRaw(r, () => (r.raw[2] = (r.raw[2] & ~0x0c) | (e.target.checked ? 0x04 : 0)))} /> menu</label>
                      </div>
                    </div>
                  );
                })}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}
