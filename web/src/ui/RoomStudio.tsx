import { useEffect, useMemo, useRef, useState } from "react";
import { encodeSal, loadSal, sectionCounts, type SalFile } from "../codecs/sal";
import { loadSpriteFile, type RGB, type Sprite, type SpriteFile } from "../codecs/sprite";
import { skyPalette, skyPaletteId } from "../codecs/sky";
import { loadGradientTables, type GradTable } from "../codecs/globdata";
import { recommendedDecoration, SAL_FURNITURE_SHEETS } from "../codecs/constants";
import {
  layoutLabel,
  layoutsFor,
  outsideBackdrops,
  roomForSection,
  roomLooks,
  roomName,
  roomView,
  SHEET_BY_NIBBLE,
  usesSkyPalette,
  type Dir,
  type Layout,
} from "../codecs/roomGraph";
import { createAssetSource } from "../game/assetSource";
import { renderRoomIndexed } from "../game/roomRender";
import { downloadBytes, fetchGame, hex, LoadBar, NumberField, Panel, Tag } from "./shared";
import { useIncoming } from "./routing";
import { buildSpriteCanvases, RoomCanvas } from "./RoomCanvas";
import { RoomMiniMap } from "./RoomMiniMap";
import { useTint } from "./tint";
import { UseInGame } from "./UseInGame";

/** A decoded sprite sheet, kept by file name. */
interface Sheet {
  sprites: (Sprite | null)[];
  palette: Map<number, RGB>;
  count: number;
  source: string;
}
type SheetState = Sheet | "loading" | "missing";

const SHEET_CHOICES = [...new Set([...SHEET_BY_NIBBLE.filter((s): s is string => !!s), ...SAL_FURNITURE_SHEETS])];
const DIR_ARROW: Record<Dir, string> = { up: "↑", right: "→", down: "↓", left: "←" };
const baseName = (n: string) => (n.replace(/\\/g, "/").split("/").pop() || n).toUpperCase();

/** A room render as an image URL, cut to the 320×152 room area. */
/** The room's palette: the sky's (for outside views) with its sheet's on top, as the game loads them. */
function mergePalettes(sky: Map<number, RGB> | null, sheet: Map<number, RGB> | null | undefined): Map<number, RGB> | null {
  if (!sky) return sheet ?? null;
  const m = new Map(sky);
  sheet?.forEach((v, k) => m.set(k, v));
  return m;
}

function thumbUrl(section: Parameters<typeof renderRoomIndexed>[0], sprites: (Sprite | null)[] | null, palette: Map<number, RGB> | null, backdrop: Sprite | null): string {
  const r = renderRoomIndexed(section, sprites, undefined, backdrop);
  const c = document.createElement("canvas");
  c.width = 320;
  c.height = 152;
  const ctx = c.getContext("2d");
  if (!ctx) return "";
  const img = ctx.createImageData(320, 152);
  for (let i = 0; i < 320 * 152; i++) {
    const v = r.index[i];
    const rgb = r.drawn[i] ? palette?.get(v) ?? [v, v, v] : [16, 16, 24];
    img.data[i * 4] = rgb[0];
    img.data[i * 4 + 1] = rgb[1];
    img.data[i * 4 + 2] = rgb[2];
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL();
}

export function RoomStudio() {
  const tint = useTint();
  const [sal, setSal] = useState<SalFile | null>(null);
  const [salName, setSalName] = useState("");
  const [sel, setSel] = useState(0);
  const [, setRev] = useState(0);
  const rev = useRef(0);
  const bump = () => {
    rev.current++;
    setRev(rev.current);
  };

  const [sheetOverride, setSheetOverride] = useState("");
  const [sheets, setSheets] = useState<Map<string, SheetState>>(() => new Map());
  const requested = useRef(new Set<string>());
  const source = useMemo(() => createAssetSource(fetchGame), []);
  const [layoutIdx, setLayoutIdx] = useState(0);
  const [room, setRoom] = useState<number | null>(null);
  const [outsideIdx, setOutsideIdx] = useState(0);
  const [sky, setSky] = useState<SpriteFile | null | "missing">(null);
  const [hour, setHour] = useState(4);
  const [day, setDay] = useState(0);
  const [gradTables, setGradTables] = useState<GradTable[] | null>(null);
  const [gradName, setGradName] = useState("");

  const [scale, setScale] = useState(2);
  const [show, setShow] = useState({ sprites: true, polys: true, rects: true });
  const [bg, setBg] = useState("#101018");

  const loadSalFile = (n: string, bytes: Uint8Array) => {
    try {
      const s = loadSal(bytes);
      setSal(s);
      setSalName(n);
      setSel(0);
      setLayoutIdx(0);
      const first = layoutsFor(baseName(n))[0];
      setRoom(first ? roomForSection(first, 0)?.room.room ?? null : null);
      setOutsideIdx(0);
      bump();
    } catch (e) {
      alert("Not a SAL room file: " + e);
    }
  };

  const toSheet = (bytes: Uint8Array, from: string): Sheet => {
    const sf = loadSpriteFile(bytes);
    return { sprites: buildSpriteCanvases(sf), palette: sf.palette, count: sf.count, source: from };
  };

  /** Ask for a sheet by name: from the files you gave the Game tab, or the repo. */
  const need = (name: string | null | undefined) => {
    if (!name) return;
    const k = baseName(name);
    if (requested.current.has(k)) return;
    requested.current.add(k);
    setSheets((m) => new Map(m).set(k, "loading"));
    source.find(k).then((found) => {
      let st: SheetState = "missing";
      if (found) {
        try {
          st = toSheet(found.bytes, found.source);
        } catch {
          st = "missing";
        }
      }
      setSheets((m) => new Map(m).set(k, st));
    });
  };

  const loadGrad = (n: string, bytes: Uint8Array) => {
    try {
      setGradTables(loadGradientTables(bytes));
      setGradName(n);
      bump();
    } catch (e) {
      alert("Not GLOBDATA.HSQ: " + e);
    }
  };

  useIncoming("rooms", loadSalFile);

  const section = sal && sel < sal.sections.length ? sal.sections[sel] : null;
  const layouts = useMemo(() => (salName ? layoutsFor(baseName(salName)) : []), [salName]);
  const layout: Layout | null = layouts[layoutIdx] ?? null;
  const roomRec = layout && room ? layout.rooms[room - 1] ?? null : null;
  // Which of the room's looks the selected section is (its own, or a story variant).
  const look = roomRec ? roomLooks(roomRec).find((b) => roomView(b).salSection === sel) ?? null : null;
  const inRoom = roomRec !== null && look !== null;
  const autoSheet = inRoom ? roomView(look!).sheet : salName ? recommendedDecoration(salName) ?? null : null;
  const sheetName = sheetOverride || autoSheet;
  const sheetState = sheetName ? sheets.get(baseName(sheetName)) : undefined;
  const sheet = sheetState && typeof sheetState === "object" ? sheetState : null;
  const backdrops = inRoom && layout ? outsideBackdrops(layout, roomRec!) : [];
  const backdropName = backdrops.length ? backdrops[Math.min(outsideIdx, backdrops.length - 1)] : null;
  const backdropState = backdropName ? sheets.get(backdropName) : undefined;
  const backdropSheet = backdropState && typeof backdropState === "object" ? backdropState : null;
  const backdrop = useMemo(() => {
    if (!backdropName || !backdropSheet) return null;
    const st = sheets.get(backdropName);
    return st && typeof st === "object" && st.sprites[0]?.depth === 8 ? st.sprites[0] : null;
  }, [backdropName, backdropSheet, sheets]);
  const tip = sheetName ?? undefined;
  const skyLit = inRoom && layout ? usesSkyPalette(layout, roomRec!) : false;
  const skyPal = useMemo(() => (sky && sky !== "missing" ? skyPalette(sky, skyPaletteId(hour, day)) : null), [sky, hour, day]);
  const roomPalette = useMemo(() => mergePalettes(skyLit ? skyPal : null, sheet?.palette), [skyLit, skyPal, sheet]);

  // The sky palettes, for the views from outside.
  useEffect(() => {
    if (!layout || sky) return;
    source.find("SKYDN.HSQ").then((f) => {
      try {
        setSky(f ? loadSpriteFile(f.bytes) : "missing");
      } catch {
        setSky("missing");
      }
    });
  }, [layout, sky, source]);

  // Fetch what the current room needs, and every room's sheet for the map.
  useEffect(() => {
    need(sheetName);
    need(backdropName);
    if (layout)
      for (const r of layout.rooms) {
        need(r.sheet);
        need(outsideBackdrops(layout, r)[0]);
      }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheetName, backdropName, layout]);

  const sheetOf = (name: string | null | undefined): Sheet | null => {
    const st = name ? sheets.get(baseName(name)) : undefined;
    return st && typeof st === "object" ? st : null;
  };

  // Small pictures of every room for the mini map (redrawn when you edit).
  const thumbs = useMemo(() => {
    const out = new Map<number, string>();
    if (!sal || !layout) return out;
    for (const r of layout.rooms) {
      const b = r.room === room && look !== null ? look : r.sectionByte;
      const v = roomView(b);
      const sec = sal.sections[v.salSection];
      if (!sec) continue;
      const sh = r.room === room && sheetOverride ? sheetOf(sheetOverride) : sheetOf(v.sheet);
      const bdName = outsideBackdrops(layout, r)[r.room === room ? Math.min(outsideIdx, 9) : 0];
      const bd = sheetOf(bdName)?.sprites[0] ?? null;
      if (v.sheet && !sh) continue; // not loaded yet
      const pal = mergePalettes(usesSkyPalette(layout, r) ? skyPal : null, sh?.palette);
      out.set(r.room, thumbUrl(sec, sh?.sprites ?? null, pal, bd && bd.depth === 8 ? bd : null));
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sal, layout, sheets, room, look, sheetOverride, outsideIdx, skyPal, rev.current]);

  const goRoom = (n: number, sectionByte?: number) => {
    if (!layout) return;
    const r = layout.rooms[n - 1];
    if (!r) return;
    setRoom(n);
    setSel(roomView(sectionByte ?? r.sectionByte).salSection);
    setSheetOverride("");
    setOutsideIdx(0);
  };
  const exitTo = (d: Dir) => {
    const e = roomRec?.exits[d];
    return e && e.kind === "room" ? e : null;
  };

  // Arrow keys walk between rooms, as in the game (not while typing).
  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName)) return;
      const d = ({ ArrowUp: "up", ArrowRight: "right", ArrowDown: "down", ArrowLeft: "left" } as Record<string, Dir>)[ev.key];
      if (!d || !roomRec) return;
      const e = roomRec.exits[d];
      if (e.kind !== "room") return;
      ev.preventDefault();
      goRoom(e.room);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const loadDeco = (n: string, bytes: Uint8Array) => {
    try {
      const k = baseName(n);
      const sh = toSheet(bytes, "loaded here");
      requested.current.add(k);
      setSheets((m) => new Map(m).set(k, sh));
      if (k !== (autoSheet ? baseName(autoSheet) : "")) setSheetOverride(k);
      bump();
    } catch (e) {
      alert("Not a sprite sheet: " + e);
    }
  };

  const editCmd = (ci: number, patch: Record<string, number>) => {
    if (!section) return;
    Object.assign(section.commands[ci], patch);
    bump();
  };
  const delCmd = (ci: number) => {
    if (!section) return;
    section.commands.splice(ci, 1);
    bump();
  };
  const addSprite = () => {
    if (!section) return;
    const ti = section.commands.findIndex((c) => c.type === "terminator");
    const ins = { type: "sprite" as const, spriteIndex: 0, x: 160, y: 100, paletteOffset: 0, flags: 0 };
    if (ti >= 0) section.commands.splice(ti, 0, ins);
    else section.commands.push(ins);
    bump();
  };

  return (
    <div className="col">
      <LoadBar accept=".SAL,.sal" sampleName="PALACE.SAL" hint="Load a room file: SIET / PALACE / VILG / HARK .SAL" onLoad={loadSalFile} />

      {sal && (
        <>
          <div className="row">
            <div className="grow small muted">
              Furniture sheet:{" "}
              {sheetName ? <b>{sheetName}</b> : <b>none</b>}{" "}
              {!sheetName ? (
                <>(this room draws from its backdrop only)</>
              ) : sheetState === "loading" ? (
                <>loading…</>
              ) : sheetState === "missing" ? (
                <span style={{ color: "var(--amber)" }}>not found in your game files: load it below</span>
              ) : sheet ? (
                <>
                  ({sheet.count} sprites, from {sheet.source})
                </>
              ) : null}
              <label style={{ marginLeft: 10 }}>
                use:{" "}
                <select
                  value={sheetOverride}
                  onChange={(e) => setSheetOverride(e.target.value)}
                  title="The game picks each room's sheet itself (from the room's section number). Pick another to try it."
                >
                  <option value="">{inRoom ? `this room's own${autoSheet ? ` (${autoSheet})` : ""}` : `auto${autoSheet ? ` (${autoSheet})` : ""}`}</option>
                  {SHEET_CHOICES.map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
          <LoadBar
            accept=".HSQ,.hsq"
            sampleName={sheetState === "missing" ? tip : undefined}
            hint={
              sheetState === "missing"
                ? `Load ${tip} (or add your game files in the 🕹 Game tab, and every room's sheet is found by itself).`
                : "Rooms find their own sheets in the files you gave the 🕹 Game tab. Load any other sprite sheet here to try it."
            }
            onLoad={loadDeco}
          />
          <LoadBar
            accept=".HSQ,.hsq"
            sampleName="GLOBDATA.HSQ"
            hint={gradTables ? `${gradName} loaded ✓ — polygons shaded with real gradient ramps.` : "Optional: load GLOBDATA.HSQ for authentic polygon gradient shading."}
            onLoad={loadGrad}
          />

          <div className="row" style={{ alignItems: "flex-start" }}>
            {/* location map + sections */}
            <div className="col" style={{ width: 280, flexShrink: 0, gap: 8 }}>
              {layout && (
                <Panel title="Location map" accent="var(--amber)">
                  {layouts.length > 1 && (
                    <select
                      value={layoutIdx}
                      onChange={(e) => {
                        const i = +e.target.value;
                        setLayoutIdx(i);
                        setRoom(1);
                        setSel(layouts[i].rooms[0].salSection);
                        setSheetOverride("");
                        setOutsideIdx(0);
                      }}
                      style={{ width: "100%", marginBottom: 8 }}
                      title="Which location's rooms to show. The number is the location's appearance byte in the save (sietch record +0x09)."
                    >
                      {layouts.map((l, i) => (
                        <option key={l.ptr} value={i}>
                          {layoutLabel(l, i)}
                        </option>
                      ))}
                    </select>
                  )}
                  <RoomMiniMap layout={layout} current={inRoom ? room : null} thumbs={thumbs} onPick={(n) => goRoom(n)} />
                  <div className="small" style={{ marginTop: 6 }}>
                    {inRoom && roomRec ? (
                      <>
                        <b>
                          {roomRec.room}. {roomName(layout, roomRec)}
                        </b>{" "}
                        <span className="muted">
                          · section #{sel}
                          {autoSheet ? ` · ${autoSheet}` : ""}
                        </span>
                      </>
                    ) : (
                      <span className="muted">Section #{sel} isn't one of this location's rooms.</span>
                    )}
                  </div>
                  {inRoom && roomRec && roomRec.variants.length > 0 && (
                    <div className="row small" style={{ gap: 4, marginTop: 6, flexWrap: "wrap" }}>
                      <span className="muted">look:</span>
                      {roomLooks(roomRec).map((b, i) => (
                        <button
                          key={b}
                          className={"btn small" + (b === look ? " primary" : "")}
                          onClick={() => goRoom(roomRec.room, b)}
                          title={`Section #${roomView(b).salSection}${i ? " (the story changes the room to this later)" : " (the room's first look)"}`}
                        >
                          {i === 0 ? "first" : `later ${i}`}
                        </button>
                      ))}
                    </div>
                  )}
                  {skyLit && sky && sky !== "missing" && (
                    <div className="row small" style={{ gap: 4, marginTop: 6 }}>
                      <span className="muted" title="Outside views take their colours from SKYDN.HSQ, picked by the time of day (the save's DateTime word).">
                        light:
                      </span>
                      <select value={hour} onChange={(e) => setHour(+e.target.value)} title="Game hour (0–15)">
                        {Array.from({ length: 16 }, (_, h) => (
                          <option key={h} value={h}>
                            hour {h}
                          </option>
                        ))}
                      </select>
                      <select value={day} onChange={(e) => setDay(+e.target.value)} title="The sky palette also changes over an 8-day cycle.">
                        {Array.from({ length: 8 }, (_, d) => (
                          <option key={d} value={d}>
                            day {d + 1}
                          </option>
                        ))}
                      </select>
                      <span className="muted">palette {skyPaletteId(hour, day)}</span>
                    </div>
                  )}
                  {backdrops.length > 1 && (
                    <div className="row small" style={{ gap: 4, marginTop: 6 }}>
                      <span className="muted">seen from:</span>
                      <select value={Math.min(outsideIdx, backdrops.length - 1)} onChange={(e) => setOutsideIdx(+e.target.value)} title="The outside view depends on the way you arrived.">
                        {backdrops.map((b, i) => (
                          <option key={b} value={i}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="small muted" style={{ marginTop: 6, lineHeight: 1.5 }}>
                    Click a room, or use the arrow keys. <span style={{ color: "var(--amber)" }}>Dashed</span>: a door the story opens later.{" "}
                    <span style={{ color: "var(--blue)" }}>Dots</span>: ways out into the desert.
                    {skyLit && sky === "missing" && (
                      <>
                        {" "}
                        This view takes its colours from SKYDN.HSQ, which isn't in your game files, so it shows in grey.
                      </>
                    )}
                  </div>
                </Panel>
              )}
              <Panel title={`${salName} — ${sal.sectionCount} sections`}>
                <div className="scroll" style={{ maxHeight: layout ? 240 : 460 }}>
                  {sal.sections.map((s) => {
                    const c = sectionCounts(s);
                    const used = layout ? roomForSection(layout, s.index) : null;
                    return (
                      <div
                        key={s.index}
                        className={"clickable" + (s.index === sel ? " sel" : "")}
                        style={{ padding: "5px 8px", borderRadius: 4, cursor: "pointer", fontSize: 11 }}
                        onClick={() => {
                          setSel(s.index);
                          setSheetOverride("");
                          if (used) setRoom(used.room.room);
                        }}
                      >
                        <b>#{s.index}</b>{" "}
                        {used && (
                          <span>
                            {roomName(layout!, used.room)}
                            {used.sectionByte !== used.room.sectionByte ? " (later)" : ""}{" "}
                          </span>
                        )}
                        <span className="muted">
                          · {c.sprites}spr {c.polys}ply {c.rects}rct
                        </span>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            </div>

            {/* canvas */}
            <div className="grow">
              <Panel
                title={
                  section
                    ? inRoom && layout && roomRec
                      ? `${roomName(layout, roomRec)} — section #${section.index}`
                      : `Section #${section.index} (slots ${section.spriteSlots})`
                    : "Room"
                }
                right={
                  <div className="row small">
                    {inRoom && roomRec && (
                      <span className="dpad" title="Walk to the next room (arrow keys work too)">
                        {(["", "up", "", "left", "down", "right"] as const).map((d, i) =>
                          d ? (
                            <button
                              key={i}
                              className="btn small"
                              disabled={!exitTo(d)}
                              onClick={() => exitTo(d) && goRoom(exitTo(d)!.room)}
                              title={(() => {
                                const e = roomRec.exits[d];
                                if (e.kind === "room") return `${d}: ${e.room}. ${roomName(layout!, layout!.rooms[e.room - 1])}${e.locked ? " (the story opens this door later)" : ""}`;
                                if (e.kind === "outside") return `${d}: out into the desert`;
                                return `${d}: no way`;
                              })()}
                            >
                              {DIR_ARROW[d]}
                            </button>
                          ) : (
                            <span key={i} />
                          ),
                        )}
                      </span>
                    )}
                    <label className="muted">scale</label>
                    <input type="range" min={1} max={4} value={scale} onChange={(e) => setScale(+e.target.value)} />
                    {(["sprites", "polys", "rects"] as const).map((k) => (
                      <label key={k} className="muted">
                        <input type="checkbox" checked={show[k]} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} /> {k}
                      </label>
                    ))}
                    <input type="color" value={bg} onChange={(e) => setBg(e.target.value)} title="background" />
                    <UseInGame name={salName || "SCENE.SAL"} from="rooms" build={() => (sal ? encodeSal(sal.sections) : null)} />
                    <button className="btn primary" onClick={() => sal && downloadBytes(salName || "SCENE.SAL", encodeSal(sal.sections))}>
                      ⤓ Export .SAL
                    </button>
                  </div>
                }
              >
                {section && (
                  <RoomCanvas
                    section={section}
                    sprites={sheet?.sprites ?? null}
                    palette={roomPalette}
                    backdrop={backdrop}
                    gradTables={gradTables}
                    scale={scale}
                    show={show}
                    bg={bg}
                    rev={rev.current}
                    filter={tint.filter}
                  />
                )}
                <div style={{ marginTop: 8 }}>{tint.controls}</div>
                {(() => {
                  const spriteCmds = (section?.commands ?? []).filter((c) => c.type === "sprite") as { spriteIndex: number }[];
                  const have = sheet?.sprites.length ?? 0;
                  const decoName = sheetName ?? "";
                  const maxIdx = spriteCmds.reduce((m, c) => Math.max(m, c.spriteIndex), -1);
                  const skipped = have > 0 ? spriteCmds.filter((c) => c.spriteIndex >= have).length : 0;
                  return (
                    <div className="small" style={{ marginTop: 8 }}>
                      {have > 0 && skipped > 0 ? (
                        <span style={{ color: "var(--amber)" }}>
                          ⚠ {skipped}/{spriteCmds.length} room sprites skipped — needs ≥{maxIdx + 1} sprites, but {decoName} has {have}. Pick a different sheet above.
                        </span>
                      ) : (
                        <span className="muted">{have > 0 ? `All ${spriteCmds.length} room sprites in range (${decoName} has ${have}).` : sheetName ? `Waiting for ${sheetName} (idx 0 = NPC slot, drawn from PERS in-game).` : "Index 0 placements are NPC slots (drawn from PERS in-game), so the room shows empty."}</span>
                      )}{" "}
                      <span className="muted">Polygons fill with the engine's planar gradient (+LFSR dither where polyType&0x3E).</span>
                    </div>
                  );
                })()}
              </Panel>
            </div>

            {/* command editor */}
            <div style={{ width: 290, flexShrink: 0 }}>
              <Panel
                title="Layout commands"
                accent="var(--blue)"
                right={
                  <button className="btn small" onClick={addSprite}>
                    + sprite
                  </button>
                }
              >
                <div className="scroll" style={{ maxHeight: 440 }}>
                  {section?.commands.map((cmd, ci) => {
                    if (cmd.type === "sprite") {
                      return (
                        <div key={ci} style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0" }}>
                          <div className="row small" style={{ justifyContent: "space-between" }}>
                            <Tag color="var(--amber)">sprite</Tag>
                            <button className="btn small" onClick={() => delCmd(ci)}>
                              ✕
                            </button>
                          </div>
                          <div className="row" style={{ gap: 4, marginTop: 4 }}>
                            <NumberField label="idx" value={cmd.spriteIndex} min={-1} max={511} onChange={(v) => editCmd(ci, { spriteIndex: v })} style={{ width: 58 }} />
                            <NumberField label="x" value={cmd.x} max={511} onChange={(v) => editCmd(ci, { x: v })} style={{ width: 58 }} />
                            <NumberField label="y" value={cmd.y} max={255} onChange={(v) => editCmd(ci, { y: v })} style={{ width: 58 }} />
                            <NumberField label="pal" value={cmd.paletteOffset} max={255} onChange={(v) => editCmd(ci, { paletteOffset: v })} style={{ width: 58 }} />
                          </div>
                        </div>
                      );
                    }
                    if (cmd.type === "rect_fill") {
                      return (
                        <div key={ci} style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0" }}>
                          <div className="row small" style={{ justifyContent: "space-between" }}>
                            <Tag color="var(--green)">rect {hex(cmd.header & 0xff)}</Tag>
                            <button className="btn small" onClick={() => delCmd(ci)}>
                              ✕
                            </button>
                          </div>
                          <div className="row" style={{ gap: 4, marginTop: 4 }}>
                            <NumberField label="x1" value={cmd.x1} onChange={(v) => editCmd(ci, { x1: v })} style={{ width: 58 }} />
                            <NumberField label="y1" value={cmd.y1} onChange={(v) => editCmd(ci, { y1: v })} style={{ width: 58 }} />
                            <NumberField label="x2" value={cmd.x2} onChange={(v) => editCmd(ci, { x2: v })} style={{ width: 58 }} />
                            <NumberField label="y2" value={cmd.y2} onChange={(v) => editCmd(ci, { y2: v })} style={{ width: 58 }} />
                          </div>
                        </div>
                      );
                    }
                    if (cmd.type === "polygon") {
                      return (
                        <div key={ci} className="small" style={{ borderBottom: "1px solid #1e1a14", padding: "6px 0", color: "var(--muted)" }}>
                          <Tag color="var(--purple)">poly {hex(cmd.polyType)}/{hex(cmd.polySubtype)}</Tag>{" "}
                          {cmd.verticesPass1.length + cmd.verticesPass2.length} verts · init ({cmd.initX},{cmd.initY})
                        </div>
                      );
                    }
                    return null;
                  })}
                </div>
              </Panel>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
