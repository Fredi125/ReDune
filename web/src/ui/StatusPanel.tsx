/**
 * Paul's standing (engine/status.ts): spice, charisma (as SEE RESULTS shows
 * it), his reach once his powers wake, the troops, the places, who follows.
 * Not in the original. Over the game in the Game tab (`compact`), next to
 * the screen in the Play tab.
 */
import type { ReactNode } from "react";
import { GAME_STAGES } from "../codecs/constants";
import { kg } from "../engine/smuggler";
import { CHARISMA_MAX, type GameStatus, reachText, shownCharisma, WATER_OF_LIFE_CHARISMA } from "../engine/status";

const hex2 = (n: number) => "0x" + n.toString(16).toUpperCase().padStart(2, "0");

function Bar(props: { now: number; max: number; mark?: number; colour: string; title?: string }) {
  const pct = Math.max(0, Math.min(100, (props.now / props.max) * 100));
  return (
    <span className="status-bar" title={props.title}>
      <span style={{ width: `${pct}%`, background: props.colour }} />
      {props.mark != null && <i style={{ left: `${(props.mark / props.max) * 100}%` }} />}
    </span>
  );
}

function Row(props: { label: string; children: ReactNode; testid?: string; title?: string }) {
  return (
    <div className="status-row" data-testid={props.testid} title={props.title}>
      <span className="status-label">{props.label}</span>
      <span className="status-value">{props.children}</span>
    </div>
  );
}

export function StatusPanel(props: {
  status: GameStatus;
  /** over the game: smaller, the header holds `tabs` and ✕ */
  compact?: { tabs?: ReactNode; onHide: () => void };
}) {
  const s = props.status;
  const compact = !!props.compact;
  const charisma = shownCharisma(s.charisma);
  const needed = shownCharisma(WATER_OF_LIFE_CHARISMA);
  const jobs = s.yours.jobs.map((j) => `${j.job} ${j.troops}`).join(", ");
  const body = (
    <>
      <Row label="Time" testid="status-time">
        day {s.day}, hour {s.hour}
        {!compact && (
          <span className="muted">
            {" "}
            · chapter {hex2(s.stage)}
            {GAME_STAGES[s.stage] ? ` (${GAME_STAGES[s.stage]})` : ""}
          </span>
        )}
      </Row>
      <Row label="Spice" testid="status-spice" title="DS:0xA0; the last day's mining DS:0xA6; what the Emperor asks DS:0xBC">
        <b>{kg(s.spice)}</b>
        {s.mined > 0 && <span className="muted"> · +{kg(s.mined)} last day</span>}
        {s.shipments ? <span className="muted"> · {s.shipments}</span> : s.emperor > 0 && <span className="muted"> · Emperor asks {kg(s.emperor)}</span>}
      </Row>
      <Row
        label="Charisma"
        testid="status-charisma"
        title={`DS:0x29 = ${s.charisma} (the game shows half, on SEE RESULTS: "CHARISMA = ${charisma}"). Up with each troop that joins, the chapters, Jessica's lessons, places taken; down when a troop is lost. Every 4 raw points raise or lower your troops' motivation.`}
      >
        <b>{charisma}</b>
        <span className="muted"> / {shownCharisma(CHARISMA_MAX)}</span>{" "}
        <Bar now={charisma} max={shownCharisma(CHARISMA_MAX)} mark={s.waterOfLife ? undefined : needed} colour="#e0a040" />
        {!s.waterOfLife && (
          <span className="muted" data-testid="status-wol">
            {" "}
            {charisma >= needed ? "· enough for the Water of Life" : `· the Water of Life needs ${needed}`}
          </span>
        )}
      </Row>
      {s.reach != null && (
        <Row label="Powers" testid="status-powers" title="DS:0x1176: how far Paul's mind reaches troops and sietches (in steps)">
          reach <b>{reachText(s)}</b>
          {s.inReach != null && !s.waterOfLife && s.reach < 0x8000 && (
            <span className="muted">
              {" "}
              · {s.inReach} of {s.sietches.found} sietches from here
            </span>
          )}
        </Row>
      )}
      <Row label="Troops" testid="status-troops">
        <b>{s.yours.troops}</b> ({s.yours.men.toLocaleString("en")} men)
        {jobs && <div className="muted status-sub">{jobs}</div>}
      </Row>
      <Row label="Harkonnens" testid="status-harkonnen">
        {s.harkonnen.troops} troops ({s.harkonnen.men.toLocaleString("en")} men)
        <span className="muted">
          {" "}
          · {s.fortresses.harkonnen} of {s.fortresses.all} fortresses
        </span>
      </Row>
      <Row label="Sietches" testid="status-sietches">
        {s.sietches.found} of {s.sietches.all} found
      </Row>
      {s.followers.length > 0 && (
        <Row label="With you" testid="status-followers">
          {s.followers.join(", ")}
        </Row>
      )}
    </>
  );
  if (props.compact) {
    return (
      <div
        className="game-hud-map status-panel compact"
        data-testid="game-hud-status"
        onPointerDown={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row" style={{ gap: 4, alignItems: "center", marginBottom: 2 }}>
          {props.compact.tabs ?? <b style={{ flex: 1 }}>Status</b>}
          <button className="btn tiny" title="Hide (it stays under the game)" data-testid="game-hud-hide" onClick={props.compact.onHide}>
            ✕
          </button>
        </div>
        {body}
      </div>
    );
  }
  return (
    <div className="panel small status-panel" data-testid="status-panel">
      <div className="row" style={{ gap: 6, marginBottom: 4, alignItems: "baseline" }}>
        <b>Status</b>
        <span className="muted">(read from the game's memory, not in the original)</span>
      </div>
      {body}
    </div>
  );
}
