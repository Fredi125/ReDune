/**
 * Play tab: walk and talk, rebuilt. The first slice of the game's logic
 * running in our own code (src/engine/) instead of the original program:
 * load a save, walk through the rooms, see the characters where the story
 * put them, talk to them with the game's own dialogue table, conditions and
 * phrases, and save back in the game's own format.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { loadCondit, conditionExpr, type ConditFile } from "../codecs/condit";
import { loadTextTable, type TextTable } from "../codecs/text";
import { DuneSave } from "../codecs/save";
import { GAME_STAGES } from "../codecs/constants";
import { DIRS, type Dir } from "../codecs/roomGraph";
import { createAssetSource } from "../game/assetSource";
import { loadGameFiles } from "../game/store";
import { GameMemory } from "../engine/memory";
import { characters, gameTime, inRoom, location, place, roomInfo, walk, type Way } from "../engine/world";
import { conditionHolds, DIALOGUE_ENTRIES, entryPtr, greeting, phraseIndex, Talk, type Line } from "../engine/talk";
import { renderScene, sceneRgba, SceneFiles, type Scene } from "../engine/scene";
import { formatString } from "../engine/text";
import { downloadBytes, fetchGame, hex, Panel, Tag } from "./shared";
import { useIncoming, useOpenIn } from "./routing";

const LANGUAGES: [number, string][] = [
  [1, "English"],
  [2, "Français"],
  [3, "Deutsch"],
  [4, "English (2)"],
  [5, "Italiano"],
  [6, "Español"],
  [7, "Français (2)"],
];
const ARROW: Record<Dir, string> = { up: "↑", right: "→", down: "↓", left: "←" };
const KEY_DIR: Record<string, Dir> = { ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" };
const ROOM_ROWS = 152;

interface Said {
  who: string;
  text: string;
  line?: Line;
  note?: string;
}

interface Texts {
  cf: ConditFile | null;
  command: TextTable | null;
  phrase: { 1: TextTable | null; 2: TextTable | null };
  missing: string[];
}

function wayTitle(w: Way): string {
  if (w.kind === "room") return `to room ${w.room}`;
  if (w.kind === "locked") return `room ${w.room}: a door the story opens later`;
  if (w.kind === "outside") return "out into the desert (not rebuilt yet)";
  return "";
}

export function PlayRuntime({ active = true }: { active?: boolean }) {
  const sendTo = useOpenIn();
  const source = useMemo(() => createAssetSource(fetchGame), []);
  const files = useMemo(() => new SceneFiles((n) => source.find(n).then((f) => f?.bytes ?? null)), [source]);
  const [lang, setLang] = useState(1);
  const [texts, setTexts] = useState<Texts | null>(null);
  const [save, setSave] = useState<{ sav: DuneSave; name: string; mem: GameMemory } | null>(null);
  const [rev, setRev] = useState(0);
  const [scene, setScene] = useState<Scene | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [talk, setTalk] = useState<Talk | null>(null);
  const [log, setLog] = useState<Said[]>([]);
  const [script, setScript] = useState<number | null>(null);
  const [gameSaves, setGameSaves] = useState<{ path: string; blob: Blob }[]>([]);
  const [error, setError] = useState("");
  const canvas = useRef<HTMLCanvasElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const bump = () => setRev((r) => r + 1);

  // The game's own text files, from the player's game files (or the repo's gamedata under npm run dev).
  useEffect(() => {
    let live = true;
    const get = async (n: string) => (await source.find(n))?.bytes ?? null;
    (async () => {
      const missing: string[] = [];
      const table = async (n: string) => {
        const b = await get(n);
        if (!b) missing.push(n);
        try {
          return b ? loadTextTable(b) : null;
        } catch {
          return null;
        }
      };
      const c = await get("CONDIT.HSQ");
      if (!c) missing.push("CONDIT.HSQ");
      const t: Texts = {
        cf: c ? loadCondit(c) : null,
        command: await table(`COMMAND${lang}.HSQ`),
        phrase: { 1: await table(`PHRASE${lang}1.HSQ`), 2: await table(`PHRASE${lang}2.HSQ`) },
        missing,
      };
      if (live) setTexts(t);
    })();
    return () => {
      live = false;
    };
  }, [source, lang]);

  // Saves the Game tab holds.
  useEffect(() => {
    loadGameFiles()
      .then((set) => setGameSaves(set ? [...set.values()].filter((f) => /\.SAV$/i.test(f.path) && !f.path.includes("/")) : []))
      .catch(() => {});
  }, []);

  const open = (name: string, bytes: Uint8Array) => {
    try {
      const sav = new DuneSave(bytes);
      const mem = new GameMemory(sav.data);
      setSave({ sav, name, mem });
      setTalk(null);
      setLog([]);
      setScript(null);
      setError(place(mem).inside ? "" : "This save was made out in the desert or on the map: only places' insides are rebuilt so far.");
      bump();
    } catch (e) {
      setError("Couldn't read that save: " + e);
    }
  };
  useIncoming("play", (n, b) => {
    if (/\.SAV$/i.test(n)) open(n, b);
  });

  const mem = save?.mem ?? null;

  useEffect(() => {
    if (!mem) return;
    let live = true;
    renderScene(mem, files).then((s) => live && setScene(s));
    return () => {
      live = false;
    };
  }, [mem, rev, files]);

  useEffect(() => {
    const c = canvas.current;
    if (!c || !scene) return;
    const ctx = c.getContext("2d")!;
    ctx.putImageData(new ImageData(sceneRgba(scene, ROOM_ROWS), 320, ROOM_ROWS), 0, 0);
  }, [scene]);

  const phraseText = (line: Line) => {
    const t = texts?.phrase[line.part] ?? null;
    const e = t?.entries[phraseIndex(line)];
    return e ? formatString(e.raw, mem, { command: texts?.command, phrase: t }) : `(phrase ${line.phrase} of PHRASE${lang}${line.part}.HSQ)`;
  };
  const nameOf = (id: number) => characters(mem!).find((c) => c.id === id)?.name ?? `character ${id}`;
  const lineNote = (l: Line) =>
    [l.action ? `the game would now run action ${l.action} (not rebuilt yet)` : "", l.topic ? "adds a topic" : ""].filter(Boolean).join(" · ") || undefined;

  const say = (t: Talk) => {
    const l = t.step();
    setLog((g) => [...g, l ? { who: nameOf(t.id), text: phraseText(l), line: l, note: lineNote(l) } : { who: nameOf(t.id), text: "", note: "nothing more to say" }]);
    if (!l) setTalk(null);
    bump();
  };
  const startTalk = (id: number) => {
    if (!mem || !texts?.cf) return;
    const t = new Talk(texts.cf, mem, id);
    setTalk(t);
    setScript(id);
    setLog([]);
    say(t);
  };
  const go = (d: Dir) => {
    if (!mem || !texts?.cf || !walk(mem, d)) return;
    setTalk(null);
    setHover(null);
    const first = inRoom(mem).list[0];
    const g = first ? greeting(texts.cf, mem, first.id) : null;
    setLog(g ? [{ who: first!.name, text: phraseText(g), line: g, note: lineNote(g) }] : []);
    bump();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!active || !mem || (e.target as HTMLElement)?.closest?.("input,select,textarea")) return;
      const d = KEY_DIR[e.key];
      if (d) {
        e.preventDefault();
        go(d);
      } else if ((e.key === " " || e.key === "Enter") && talk) {
        e.preventDefault();
        say(talk);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const at = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * 320);
    const y = Math.floor(((e.clientY - r.top) / r.height) * ROOM_ROWS);
    const o = scene?.owner[y * 320 + x] ?? -1;
    return o >= 0 && mem ? characters(mem)[o] : null;
  };

  const p = mem ? place(mem) : null;
  const info = mem ? roomInfo(mem) : null;
  const here = mem ? inRoom(mem) : null;
  const time = mem ? gameTime(mem) : null;
  const loc = mem && p ? location(mem, p.location) : null;
  const stage = mem?.u8(0x2a) ?? 0;
  const stageName = GAME_STAGES[stage] ?? Object.entries(GAME_STAGES).filter(([k]) => +k <= stage).pop()?.[1];

  return (
    <div className="col walk-talk">
      <input
        ref={picker}
        type="file"
        accept=".SAV,.sav"
        style={{ display: "none" }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) f.arrayBuffer().then((b) => open(f.name, new Uint8Array(b)));
          e.target.value = "";
        }}
      />
      <Panel
        title="Walk & talk — the game's logic, rebuilt"
        accent="var(--green)"
        right={
          <div className="row small" style={{ gap: 6 }}>
            <label className="muted">text</label>
            <select value={lang} onChange={(e) => setLang(+e.target.value)}>
              {LANGUAGES.map(([n, l]) => (
                <option key={n} value={n}>{l}</option>
              ))}
            </select>
          </div>
        }
      >
        <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
          <button className="btn primary" onClick={() => picker.current?.click()}>📂 Open a save…</button>
          {gameSaves.map((f) => (
            <button key={f.path} className="btn" title="A save from the Game tab" onClick={() => f.blob.arrayBuffer().then((b) => open(f.path, new Uint8Array(b)))}>
              💾 {f.path}
            </button>
          ))}
          {save && (
            <>
              <span className="grow" />
              <button className="btn" title="Download the save with what happened here; the original game loads it" onClick={() => downloadBytes(save.name, save.sav.serialize())}>⤓ {save.name}</button>
              <button className="btn" onClick={() => sendTo("game", save.name, save.sav.serialize())}>▶ Play this save in the game</button>
              <button className="btn" onClick={() => sendTo("save", save.name, save.sav.serialize())}>⚔ Save editor</button>
            </>
          )}
        </div>
        <div className="small muted" style={{ marginTop: 6 }}>
          {!save
            ? "Open a save made inside the palace, a sietch or a fortress. Your game files come from the Game tab (or the repo's gamedata/ under npm run dev)."
            : "Arrow keys walk, click someone to talk, Space or Enter for the next line. Everything happens to the save: download it or play it in the original game."}
        </div>
        {texts && texts.missing.length > 0 && (
          <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>Not found in your game files: {texts.missing.join(", ")}.</div>
        )}
        {error && <div className="small" style={{ color: "var(--red)", marginTop: 4 }}>{error}</div>}
      </Panel>

      {mem && p && info && (
        <div className="row" style={{ alignItems: "flex-start" }}>
          <div className="col" style={{ flex: "0 0 auto" }}>
            <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
              <b>{loc?.name ?? `location ${p.location}`}</b>
              <span className="muted">room {p.room}</span>
              {time && <span className="muted">day {time.day}, hour {time.hour}</span>}
              <span className="muted" title={`GameStage ${hex(stage)}`}>{stageName}</span>
            </div>
            <div style={{ position: "relative", width: 960, maxWidth: "100%" }}>
              <canvas
                ref={canvas}
                width={320}
                height={ROOM_ROWS}
                data-testid="walk-canvas"
                style={{ width: "100%", imageRendering: "pixelated", display: "block", cursor: hover ? "pointer" : "default", background: "#000" }}
                onMouseMove={(e) => setHover(at(e)?.name ?? null)}
                onMouseLeave={() => setHover(null)}
                onClick={(e) => {
                  const c = at(e);
                  if (c) startTalk(c.id);
                }}
              />
              {hover && (
                <div className="small" style={{ position: "absolute", left: 8, top: 8, background: "#000a", padding: "2px 6px", borderRadius: 4 }}>
                  talk to {hover}
                </div>
              )}
              {DIRS.map((d) => {
                const w = info.ways[d];
                const pos: React.CSSProperties =
                  d === "up" ? { top: 4, left: "50%", transform: "translateX(-50%)" } : d === "down" ? { bottom: 4, left: "50%", transform: "translateX(-50%)" } : d === "left" ? { left: 4, top: "50%", transform: "translateY(-50%)" } : { right: 4, top: "50%", transform: "translateY(-50%)" };
                return w.kind === "none" ? null : (
                  <button
                    key={d}
                    className={"btn" + (w.kind === "room" ? " primary" : "")}
                    disabled={w.kind !== "room"}
                    title={wayTitle(w)}
                    style={{ position: "absolute", ...pos, opacity: w.kind === "room" ? 0.85 : 0.45 }}
                    onClick={() => go(d)}
                  >
                    {ARROW[d]}
                    {w.kind === "locked" ? " 🔒" : w.kind === "outside" ? " ☀" : ""}
                  </button>
                );
              })}
            </div>
            <div className="panel" style={{ minHeight: 92, width: 960, maxWidth: "100%", boxSizing: "border-box" }} data-testid="walk-dialogue">
              {log.length === 0 ? (
                <div className="small muted">{here && here.drawn ? "Click someone to talk." : "Nobody to talk to here."}</div>
              ) : (
                log.map((s, i) => (
                  <div key={i} style={{ marginBottom: 6 }}>
                    <b style={{ color: "var(--amber)" }}>{s.who}</b>
                    {s.line?.greeting && <span className="small muted"> (on arrival)</span>}
                    {s.text && <span>: {s.text}</span>}
                    {s.note && <span className="small muted"> — {s.note}</span>}
                  </div>
                ))
              )}
              {talk && (
                <div className="row small" style={{ gap: 6 }}>
                  <button className="btn primary" onClick={() => say(talk)}>▶ next</button>
                  <button className="btn" onClick={() => setTalk(null)}>✕ stop</button>
                </div>
              )}
            </div>
          </div>

          <div className="col grow" style={{ minWidth: 260 }}>
            <Panel title="Here" accent="var(--amber)">
              <div data-testid="walk-here">
              {here && here.list.length ? (
                here.list.map((c) => {
                  const following = !(here.drawn & (1 << c.id));
                  const shown = scene?.shown.includes(c.index);
                  return (
                    <div key={c.index} className="row small" style={{ gap: 6, marginBottom: 4 }}>
                      <button className="btn" onClick={() => startTalk(c.id)} disabled={!texts?.cf}>💬</button>
                      <span className="grow">{c.name}</span>
                      {following ? <Tag color="var(--blue)">with you</Tag> : !shown && <Tag color="var(--dim)">no place to stand</Tag>}
                      <button className="btn small" title="Their lines and conditions" onClick={() => setScript(c.id)}>📜</button>
                    </div>
                  );
                })
              ) : (
                <div className="small muted">Nobody.</div>
              )}
              </div>
            </Panel>
            {script !== null && texts?.cf && <ScriptPanel id={script} mem={mem} cf={texts.cf} text={(l) => phraseText(l)} name={nameOf(script)} rev={rev} />}
            <Panel title="Game state" accent="var(--purple)">
              <div className="field">
                <label>GameStage ({hex(stage)})</label>
                <select
                  value={stage}
                  onChange={(e) => {
                    mem.set8(0x2a, +e.target.value);
                    bump();
                  }}
                >
                  {!(stage in GAME_STAGES) && <option value={stage}>{hex(stage)}</option>}
                  {Object.entries(GAME_STAGES).map(([v, n]) => (
                    <option key={v} value={v}>{hex(+v)} — {n}</option>
                  ))}
                </select>
              </div>
              {time && (
                <div className="row small" style={{ gap: 6, marginTop: 6 }}>
                  <label className="muted">hour</label>
                  <input
                    type="range"
                    min={0}
                    max={15}
                    value={time.hour}
                    onChange={(e) => {
                      mem.set16(2, (time.raw & ~15) | +e.target.value);
                      bump();
                    }}
                  />
                  <span>{time.hour}</span>
                </div>
              )}
              <div className="small muted" style={{ marginTop: 6 }}>
                {scene ? `${scene.salFile} room ${scene.salSection}${scene.sheet ? ` + ${scene.sheet}` : ""}${scene.backdrop ? ` · ${scene.backdrop}` : ""}${scene.sky !== null ? ` · sky ${scene.sky}` : ""}` : ""}
                {scene?.missing.length ? ` · missing ${scene.missing.join(", ")}` : ""}
              </div>
            </Panel>
          </div>
        </div>
      )}
    </div>
  );
}

/** A character's eight dialogue entries: each line, said or not, and whether its condition holds now. */
function ScriptPanel(props: { id: number; mem: GameMemory; cf: ConditFile; name: string; text: (l: Line) => string; rev: number }) {
  const { id, mem, cf } = props;
  const rows: { entry: number; si: number; b: number[]; n: number; ok: boolean; part: 1 | 2 }[] = [];
  for (let k = id * 8; k < id * 8 + 8 && k < DIALOGUE_ENTRIES; k++) {
    const start = entryPtr(mem, k);
    if (start === 0xff) continue;
    const part = start < entryPtr(mem, 48) ? 1 : 2;
    for (let si = start; mem.has(si, 4) && mem.u16(si) !== 0xffff; si += 4) {
      const b = [0, 1, 2, 3].map((i) => mem.u8(si + i));
      const n = ((b[2] >> 6) << 8) | b[1];
      rows.push({ entry: k, si, b, n, ok: conditionHolds(cf, mem, n), part });
    }
  }
  return (
    <Panel title={`${props.name}'s lines`} accent="var(--blue)">
      <div className="scroll small" style={{ maxHeight: 320 }}>
        {rows.map((r) => {
          const said = !!(r.b[0] & 0x80);
          const line = { phrase: ((r.b[2] & 3) << 8) | r.b[3], part: r.part } as Line;
          return (
            <div key={r.si} style={{ padding: "3px 0", borderBottom: "1px solid #1e1a14", opacity: r.ok ? 1 : 0.5 }}>
              <span className="muted">#{r.entry}{(r.entry & 7) === 4 ? " (arrival)" : ""}</span>{" "}
              {r.ok ? <Tag color="var(--green)">✓</Tag> : <Tag color="var(--dim)">✗</Tag>}
              {said && <Tag color="var(--dim)">said</Tag>}
              {!!(r.b[0] & 0x40) && <Tag color="var(--blue)">repeats</Tag>}{" "}
              {props.text(line)}
              <div className="muted mono" title="CONDIT condition">if {conditionExpr(cf, r.n - 1) || "(always)"}</div>
            </div>
          );
        })}
      </div>
      <div className="small muted" style={{ marginTop: 6 }}>
        Talking says the first line of entries {id * 8}–{id * 8 + 3} not said yet whose condition holds; entry {id * 8 + 4} greets you on arrival. The game uses {id * 8 + 5}–{id * 8 + 7} elsewhere (not rebuilt yet).
      </div>
    </Panel>
  );
}
