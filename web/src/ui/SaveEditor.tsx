import { useRef, useState } from "react";
import { DuneSave, NPC_FIELD } from "../codecs/save";
import { CHARACTER_NAMES, EQUIPMENT_FLAGS, GAME_STAGES, NEVER_FOUND, SIETCH_STATUS_FLAGS, TROOP_JOBS, TROOP_OCCUPATION_FLAGS } from "../codecs/constants";
import type { Troop } from "../codecs/save";
import { downloadBytes, hex, LoadBar, NumberField, Panel, Tag } from "./shared";
import { GameMemory } from "../engine/memory";
import { SLOT } from "../engine/spareSlot";
import { hasStation, startStationOver } from "../engine/station";
import { location } from "../engine/world";
import { revealPlace, storyPlace } from "../engine/story";
import { useIncoming, useOpenIn } from "./routing";

const sideOf = (t: Troop) => (t.harkonnen ? "harkonnen" : t.yours ? "yours" : "fremen");
const SIDE = {
  yours: { label: "yours", color: "var(--green)" },
  fremen: { label: "Fremen", color: "var(--amber)" },
  harkonnen: { label: "Harkonnen", color: "var(--red)" },
} as const;

export function SaveEditor() {
  const savRef = useRef<DuneSave | null>(null);
  const [name, setName] = useState("");
  const [, setVer] = useState(0);
  const [sub, setSub] = useState<"globals" | "troops" | "sietches" | "npcs" | "smugglers">("globals");
  const [troopSel, setTroopSel] = useState(0);
  const [sietchSel, setSietchSel] = useState(0);
  const [npcSel, setNpcSel] = useState(0);
  const [smugSel, setSmugSel] = useState(0);
  const [troopShow, setTroopShow] = useState<"all" | "yours" | "fremen" | "harkonnen">("all");

  const sav = savRef.current;
  const sendTo = useOpenIn();
  const edit = (fn: (s: DuneSave) => void) => {
    if (savRef.current) {
      fn(savRef.current);
      setVer((v) => v + 1);
    }
  };

  const load = (n: string, bytes: Uint8Array) => {
    try {
      savRef.current = new DuneSave(bytes);
      setName(n);
      setVer((v) => v + 1);
    } catch (e) {
      alert("Could not parse save: " + e);
    }
  };

  useIncoming("save", load);

  return (
    <div className="col">
      <LoadBar
        accept=".SAV,.sav"
        sampleName="SampleSave.SAV"
        hint="Load a Dune save file (DUNE*.SAV). Edits stay in your browser; export a new .SAV when done."
        onLoad={load}
      />

      {sav && (
        <>
          <div className="row">
            <div className="tabs grow" style={{ margin: 0, borderBottom: "none" }}>
              {(["globals", "troops", "sietches", "npcs", "smugglers"] as const).map((t) => (
                <button key={t} className={"tab" + (sub === t ? " active" : "")} onClick={() => setSub(t)}>
                  {t.toUpperCase()}
                </button>
              ))}
            </div>
            <button className="btn primary" onClick={() => downloadBytes(name || "DUNE.SAV", sav.serialize())}>
              ⤓ Export .SAV
            </button>
            <button
              className="btn"
              title="Put this save into your game files in the Game tab, then load it from the game's own menu"
              onClick={() => sendTo("game", /\.SAV$/i.test(name) ? name : "DUNE37S1.SAV", sav.serialize())}
            >
              ▶ Play this save
            </button>
            <button className="btn" title="Walk around and talk in this save with the rebuilt game logic (Play tab)" onClick={() => sendTo("play", name || "DUNE37S1.SAV", sav.serialize())}>
              🚶 Walk &amp; talk
            </button>
          </div>

          {sub === "globals" && (
            <Panel title="Global state">
              <div className="row">
                <div className="field" style={{ minWidth: 220 }}>
                  <label>Game stage</label>
                  <select
                    value={sav.gameStage}
                    onChange={(e) => edit((s) => (s.gameStage = +e.target.value))}
                  >
                    {Object.entries(GAME_STAGES).map(([v, n]) => (
                      <option key={v} value={v}>
                        {hex(+v)} — {n}
                      </option>
                    ))}
                    {!(sav.gameStage in GAME_STAGES) && <option value={sav.gameStage}>{hex(sav.gameStage)} — (custom)</option>}
                  </select>
                </div>
                <NumberField label="Spice (×10 = kg)" value={sav.spice} max={65535} onChange={(v) => edit((s) => (s.spice = v))} style={{ width: 140 }} />
                <NumberField label="Charisma (÷2 shown)" value={sav.charisma} max={255} onChange={(v) => edit((s) => (s.charisma = v))} style={{ width: 140 }} />
                <NumberField label="Rallied troops" value={sav.ralliedTroops} max={255} onChange={(v) => edit((s) => (s.ralliedTroops = v))} style={{ width: 120 }} />
                <NumberField label="Day" value={sav.day} max={4095} onChange={(v) => edit((s) => s.setTime(v, undefined))} style={{ width: 100 }} />
                <NumberField label="Hour (0-15)" value={sav.hour} max={15} onChange={(v) => edit((s) => s.setTime(undefined, v))} style={{ width: 100 }} />
                <NumberField label="Contact dist" value={sav.contactDistance} max={255} onChange={(v) => edit((s) => (s.contactDistance = v))} style={{ width: 110 }} />
              </div>
              <div className="small muted" style={{ marginTop: 10 }}>
                Spice displayed in-game = value ×10 kg ({(sav.spice * 10).toLocaleString()} kg). Charisma shown in GUI = {Math.floor(sav.charisma / 2)}.
              </div>
            </Panel>
          )}

          {sub === "troops" && (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <Panel
                  title="Troops"
                  right={
                    <select className="small" value={troopShow} onChange={(e) => setTroopShow(e.target.value as typeof troopShow)} data-testid="troop-filter">
                      <option value="all">all</option>
                      <option value="yours">yours</option>
                      <option value="fremen">Fremen, not with you yet</option>
                      <option value="harkonnen">Harkonnen</option>
                    </select>
                  }
                >
                  <div className="scroll">
                    <table data-testid="troop-table">
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>At</th>
                          <th>Side</th>
                          <th>Job</th>
                          <th>Pop</th>
                          <th>Equip</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sav.allTroops()
                          .filter((t) => t.troop_id !== 0 && (troopShow === "all" || troopShow === sideOf(t)))
                          .map((t) => (
                            <tr key={t.index} className={"clickable" + (t.index === troopSel ? " sel" : "")} onClick={() => setTroopSel(t.index)}>
                              <td className="muted">{t.troop_id}</td>
                              <td>{t.location_name || "-"}</td>
                              <td style={{ color: SIDE[sideOf(t)].color }}>{SIDE[sideOf(t)].label}</td>
                              <td>{t.job_name}</td>
                              <td style={{ color: "var(--amber)" }}>{t.population}</td>
                              <td className="small muted">{t.equipment_str === "None" ? "-" : t.equipment_str}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
              <div style={{ width: 320, flexShrink: 0 }}>
                {(() => {
                  const t = sav.troop(troopSel);
                  const flags = TROOP_OCCUPATION_FLAGS.filter(([b]) => t.occupation & b).map(([, n]) => n);
                  return (
                    <Panel title={`Edit troop ${t.troop_id}${t.location_name ? ` at ${t.location_name}` : ""}`} accent="var(--red)">
                      <div className="col" data-testid="troop-edit">
                        <div className="small muted">
                          <span style={{ color: SIDE[sideOf(t)].color }}>{SIDE[sideOf(t)].label}</span> · occupation {hex(t.occupation)}
                          {flags.length ? ` (${flags.join(", ")})` : ""}
                          {t.next_troop ? ` · next troop here: ${t.next_troop}` : ""}
                        </div>
                        <div className="field">
                          <label>Job</label>
                          <select value={t.job} onChange={(e) => edit((s) => s.setTroopField(troopSel, "job", +e.target.value))} data-testid="troop-job">
                            {Array.from({ length: 16 }, (_, v) => v)
                              .filter((v) => v in TROOP_JOBS || v === t.job)
                              .map((v) => (
                                <option key={v} value={v}>
                                  {v} — {TROOP_JOBS[v] ?? "?"}
                                </option>
                              ))}
                          </select>
                        </div>
                        <NumberField label="Population" value={t.population} max={255} onChange={(v) => edit((s) => s.setTroopField(troopSel, "population", v))} />
                        <div className="row">
                          <NumberField label="Spice skill" value={t.spice_skill} max={255} onChange={(v) => edit((s) => s.setTroopField(troopSel, "spice_skill", v))} style={{ width: 88 }} />
                          <NumberField label="Army skill" value={t.army_skill} max={255} onChange={(v) => edit((s) => s.setTroopField(troopSel, "army_skill", v))} style={{ width: 88 }} />
                          <NumberField label="Eco skill" value={t.eco_skill} max={255} onChange={(v) => edit((s) => s.setTroopField(troopSel, "eco_skill", v))} style={{ width: 88 }} />
                        </div>
                        <NumberField label="Motivation" value={t.motivation} max={255} onChange={(v) => edit((s) => s.setTroopField(troopSel, "motivation", v))} style={{ width: 110 }} />
                        <div className="field">
                          <label>Equipment ({hex(t.equipment)})</label>
                          <div className="row" style={{ gap: 4 }}>
                            {EQUIPMENT_FLAGS.map(([bit, label]) => (
                              <label key={bit} className="small" style={{ cursor: "pointer" }}>
                                <input
                                  type="checkbox"
                                  checked={!!(t.equipment & bit)}
                                  onChange={(e) =>
                                    edit((s) => s.setTroopField(troopSel, "equipment", e.target.checked ? t.equipment | bit : t.equipment & ~bit))
                                  }
                                />
                                {label}
                              </label>
                            ))}
                          </div>
                        </div>
                        <div className="small muted">
                          counters {t.counter_a} / {t.counter_b} · dissatisfaction {hex(t.dissatisfaction)}
                          {t.yours || t.joined_day ? ` · joined on day ${t.joined_day}` : ""}
                        </div>
                      </div>
                    </Panel>
                  );
                })()}
              </div>
            </div>
          )}

          {sub === "sietches" && (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <Panel title="Sietches / locations">
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Name</th>
                          <th>Status</th>
                          <th>Spice</th>
                          <th>Dens</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sav.allSietches().map((s) => (
                          <tr key={s.index} className={"clickable" + (s.index === sietchSel ? " sel" : "")} onClick={() => setSietchSel(s.index)}>
                            <td className="muted">{s.index}</td>
                            <td>{s.name}</td>
                            <td className="small">
                              {s.discovered ? <Tag color="var(--amber)">D</Tag> : <Tag color="var(--dim)">?</Tag>}
                              {s.vegetation && <Tag color="var(--green)">V</Tag>}
                              {s.in_battle && <Tag color="var(--red)">B</Tag>}
                            </td>
                            <td className="muted">{s.spice_amount || "-"}</td>
                            <td className="muted">{s.spice_density || "-"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
              <div style={{ width: 300, flexShrink: 0 }}>
                {(() => {
                  const s = sav.sietch(sietchSel);
                  const setStatusBit = (bit: number, on: boolean) =>
                    edit((sv) => sv.setSietchField(sietchSel, "status", on ? s.status | bit : s.status & ~bit));
                  return (
                    <Panel title={`Edit #${sietchSel}: ${s.name}`} accent="var(--green)">
                      <div className="col">
                        <div className="field">
                          <label>Status flags ({hex(s.status)})</label>
                          <div className="col" style={{ gap: 2 }}>
                            {SIETCH_STATUS_FLAGS.map(([bit, label]) => (
                              <label key={bit} className="small" style={{ cursor: "pointer" }}>
                                <input type="checkbox" checked={!!(s.status & bit)} onChange={(e) => setStatusBit(bit, e.target.checked)} /> {label}
                              </label>
                            ))}
                          </div>
                        </div>
                        {NEVER_FOUND[sietchSel] && (
                          <div className="small" style={{ border: "1px solid var(--amber)", borderRadius: 4, padding: "4px 6px" }} data-testid="save-never-found">
                            {NEVER_FOUND[sietchSel]}
                          </div>
                        )}
                        {!s.discovered &&
                          (() => {
                            // the place as the rebuilt game reads it (the record is one byte later than the editor's offsets)
                            const place = (sv: DuneSave) => {
                              const m = new GameMemory(sv.data);
                              const l = location(m, sietchSel + 1);
                              return l ? { m, l } : null;
                            };
                            const p = place(sav);
                            const story = !!p && storyPlace(p.m, p.l);
                            return (
                              <div className="col" style={{ gap: 2 }}>
                                <button
                                  className="btn"
                                  disabled={!p || story}
                                  onClick={() =>
                                    edit((sv) => {
                                      const q = place(sv);
                                      if (q) revealPlace(q.m, q.l);
                                    })
                                  }
                                  data-testid="save-reveal-place"
                                >
                                  Reveal on the map
                                </button>
                                <span className="small muted">
                                  {story
                                    ? "Finding this sietch moves the story on (chapter 0x10), which only the game does: untick Undiscovered by hand to show it anyway."
                                    : `As the game does when you find it (loc_0425B): Undiscovered off, stage gate 0${s.appearance < 0x20 ? ", one more sietch found (DS:0x27)" : ""}.`}
                                </span>
                              </div>
                            );
                          })()}
                        {sietchSel + 1 === SLOT && hasStation(new GameMemory(sav.data)) && (
                          <div className="col" style={{ gap: 2 }}>
                            <button className="btn" onClick={() => edit((sv) => startStationOver(new GameMemory(sv.data)))} data-testid="save-station-over">
                              Start the old station over
                            </button>
                            <span className="small muted">
                              Sand in the hall, no power, nothing found: as nobody has touched it yet. Its place on the map, the troops there and their equipment stay.
                            </span>
                          </div>
                        )}
                        <div className="row">
                          <NumberField label="Spice amt" value={s.spice_amount} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "spice_amount", v))} style={{ width: 100 }} />
                          <NumberField label="Density" value={s.spice_density} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "spice_density", v))} style={{ width: 100 }} />
                          <NumberField label="Stage gate" value={s.stage_gate} max={255} hex onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "stage_gate", v))} style={{ width: 100 }} />
                        </div>
                        <div className="field">
                          <label>Equipment counts</label>
                          <div className="row">
                            <NumberField label="Harv" value={s.harvesters} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "harvesters", v))} style={{ width: 70 }} />
                            <NumberField label="Orni" value={s.ornithopters} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "ornithopters", v))} style={{ width: 70 }} />
                            <NumberField label="Atom" value={s.atomics} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "atomics", v))} style={{ width: 70 }} />
                            <NumberField label="Gun" value={s.guns} max={255} onChange={(v) => edit((sv) => sv.setSietchField(sietchSel, "guns", v))} style={{ width: 70 }} />
                          </div>
                        </div>
                      </div>
                    </Panel>
                  );
                })()}
              </div>
            </div>
          )}

          {sub === "npcs" && (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <Panel title="NPCs (16)">
                  <div className="scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Character</th>
                          <th>Location</th>
                          <th>Room</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sav.allNpcs().map((nx) => (
                          <tr key={nx.index} className={"clickable" + (nx.index === npcSel ? " sel" : "")} onClick={() => setNpcSel(nx.index)}>
                            <td className="muted">{nx.index}</td>
                            <td className="small">{nx.name}</td>
                            <td className="muted">{nx.inside === 0x80 ? nx.location : "—"}</td>
                            <td className="muted">{nx.inside === 0x80 ? nx.room : "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </div>
              <div style={{ width: 300, flexShrink: 0 }}>
                {(() => {
                  const nx = sav.npc(npcSel);
                  return (
                    <Panel title={`Edit NPC #${npcSel}`} accent="var(--purple)">
                      <div className="col">
                        <div className="field">
                          <label>Who (byte 14: also their dialogue and portrait)</label>
                          <select value={nx.id} onChange={(e) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.id, +e.target.value))}>
                            {Object.entries(CHARACTER_NAMES).map(([v, n]) => (
                              <option key={v} value={v}>{hex(+v)} — {n}</option>
                            ))}
                            {!(nx.id in CHARACTER_NAMES) && <option value={nx.id}>{hex(nx.id)} — (custom)</option>}
                          </select>
                        </div>
                        <div className="row">
                          <NumberField label="Location" value={nx.location} max={255} onChange={(v) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.location, v))} style={{ width: 88 }} />
                          <NumberField label="Room" value={nx.room} max={255} onChange={(v) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.room, v))} style={{ width: 88 }} />
                          <NumberField label="Place kind" value={nx.placeType} max={255} onChange={(v) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.placeType, v))} style={{ width: 88 }} />
                        </div>
                        <div className="row">
                          <NumberField label="Inside (0x80)" value={nx.inside} max={255} onChange={(v) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.inside, v))} style={{ width: 120 }} />
                          <NumberField label="Flags" value={nx.flags} max={255} onChange={(v) => edit((s) => s.setNpcByte(npcSel, NPC_FIELD.flags, v))} style={{ width: 120 }} />
                        </div>
                        <div className="small muted">
                          A character is in the room when location, room and place kind match the player's (the Play tab's Walk &amp; talk shows who is
                          where). Flag 0x40: follows the player.
                        </div>
                      </div>
                    </Panel>
                  );
                })()}
              </div>
            </div>
          )}

          {sub === "smugglers" && (
            <div className="row" style={{ alignItems: "flex-start" }}>
              <div className="grow">
                <Panel title="Smugglers (6)">
                  <table>
                    <thead>
                      <tr>
                        <th>#</th>
                        <th>Region</th>
                        <th>Haggle</th>
                        <th>Stock H/O/K/L/W</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sav.allSmugglers().map((sg) => (
                        <tr key={sg.index} className={"clickable" + (sg.index === smugSel ? " sel" : "")} onClick={() => setSmugSel(sg.index)}>
                          <td className="muted">{sg.index}</td>
                          <td className="muted">{sg.region}</td>
                          <td className="muted">{sg.haggle}</td>
                          <td className="small muted">{sg.harvesters}/{sg.ornithopters}/{sg.krysknives}/{sg.laserguns}/{sg.weirding}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Panel>
              </div>
              <div style={{ width: 300, flexShrink: 0 }}>
                {(() => {
                  const sg = sav.smuggler(smugSel);
                  const field = (label: string, value: number, off: number) => (
                    <NumberField label={label} value={value} max={255} onChange={(v) => edit((s) => s.setSmugglerByte(smugSel, off, v))} style={{ width: 68 }} />
                  );
                  return (
                    <Panel title={`Edit smuggler #${smugSel}`} accent="var(--green)">
                      <div className="col">
                        <div className="row">
                          {field("Region", sg.region, 0)}
                          {field("Haggle", sg.haggle, 1)}
                        </div>
                        <div className="field">
                          <label>Stock</label>
                          <div className="row">
                            {field("Harv", sg.harvesters, 4)}
                            {field("Orni", sg.ornithopters, 5)}
                            {field("Krys", sg.krysknives, 6)}
                            {field("Laser", sg.laserguns, 7)}
                            {field("Weird", sg.weirding, 8)}
                          </div>
                        </div>
                        <div className="field">
                          <label>Prices</label>
                          <div className="row">
                            {field("Harv", sg.priceHarvesters, 9)}
                            {field("Orni", sg.priceOrnithopters, 10)}
                            {field("Krys", sg.priceKrysknives, 11)}
                            {field("Laser", sg.priceLaserguns, 12)}
                            {field("Weird", sg.priceWeirding, 13)}
                          </div>
                        </div>
                      </div>
                    </Panel>
                  );
                })()}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
