/**
 * The map's info layer (ours): labels on the places of the game's map
 * screen, Paul's reach, the troops' routes, a card for the place under the
 * pointer and a strip of what's coming (engine/mapInfo.ts). Used over the
 * Play tab's SEE DUNE MAP and over the original game's map screen in the
 * Game tab. Everything is placed in the game's 320×200 pixels, so the
 * layer sits on a box the size of the game's picture.
 */
import { useEffect, useId, useRef, useState } from "react";
import { type EventRules, pathKinds, spotsNow } from "../engine/encounters";
import { type QuestLog, type SpotKind } from "../engine/footMap";
import { inHours, type MapInfo, type MapInfoOptions, type MovingTroop, noteIntel, type PlaceFacts } from "../engine/mapInfo";
import { type CardArt, drawCard, drawSpotMarks, drawTag, Layer, menText, type Rect, SPOT_RGB, spotMarksRect } from "../game/mapCard";
import type { GameMemory } from "../engine/memory";
import type { WorldMap } from "../engine/travel";

export interface InfoSettings {
  on: boolean;
  /** the labels' density and water bars */
  spice: boolean;
  /** the labels' troops, and the routes */
  troops: boolean;
  /** the forecast strip folded */
  folded: boolean;
}

// a new key: everything on by default again (the old one kept one lens)
const KEY = "redune.mapInfo2";
const DEFAULT_SETTINGS: InfoSettings = {
  on: true,
  spice: true,
  troops: true,
  folded: false,
};

function loadSettings(): InfoSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (v && typeof v === "object")
      return {
        on: v.on !== false,
        spice: v.spice !== false,
        troops: v.troops !== false,
        folded: !!v.folded,
      };
  } catch {
    /* not kept */
  }
  return DEFAULT_SETTINGS;
}

/** The layer's settings, kept in the browser (both tabs share them). */
export function useInfoSettings(): [InfoSettings, (s: InfoSettings) => void] {
  const [s, set] = useState(loadSettings);
  useEffect(() => {
    const on = (e: StorageEvent) => {
      if (e.key === KEY) set(loadSettings());
    };
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  return [
    s,
    (v: InfoSettings) => {
      set(v);
      try {
        localStorage.setItem(KEY, JSON.stringify(v));
      } catch {
        /* not kept */
      }
    },
  ];
}

/**
 * The quests, the permanent spots and what's been learnt of the Harkonnens
 * for the layer, from the meetings' rules (WORLD/EVENTS.JSON) and the quest
 * log (which also keeps what your spies have learnt: noteIntel).
 */
export function infoOptions(mem: GameMemory, rules: EventRules, done: QuestLog, map?: WorldMap | null): MapInfoOptions {
  noteIntel(mem, done);
  return {
    quests: { rules: rules.quests, done, kinds: pathKinds(mem, rules, map ?? undefined) },
    spots: { spots: spotsNow(mem, rules, done), done },
    intel: done,
  };
}

/**
 * The marks to draw: per sietch the kinds of spot found from it (each
 * kind once, ready if any of it is), at the sietch's point (else the
 * spot's own, for a home not on the map).
 */
export function spotMarksAt(info: MapInfo, pos: (lon: number, lat: number) => { x: number; y: number } | null): { home: string; at: { x: number; y: number }; spots: { kind: SpotKind; ready: boolean }[] }[] {
  const by = new Map<string, { home: string; at: { x: number; y: number } | null; spots: { kind: SpotKind; ready: boolean }[] }>();
  for (const c of info.spots) {
    const p = c.homeDs != null ? info.places.find((x) => x.place.ds === c.homeDs) : undefined;
    const key = p ? `ds:${p.place.ds}` : `at:${c.lon},${c.lat}`;
    let g = by.get(key);
    if (!g) by.set(key, (g = { home: c.home, at: p ? pos(p.lon, p.lat) : pos(c.lon, c.lat), spots: [] }));
    const had = g.spots.find((x) => x.kind === c.kind);
    if (had) had.ready ||= c.state.ready;
    else g.spots.push({ kind: c.kind, ready: c.state.ready });
  }
  return [...by.values()].filter((g): g is { home: string; at: { x: number; y: number }; spots: { kind: SpotKind; ready: boolean }[] } => !!g.at);
}

const W = 320;
/** The game's picture with its panel (the Game tab); the Play tab's map screen is 152 rows (VIEW_H). */
const FRAME_H = 200;

/** TROOP_JOBS by number, as a sign. */
const JOB_SIGNS: Record<number, string> = {
  0: "⛏",
  1: "🔍",
  2: "⏸",
  3: "🎒",
  4: "🛡",
  5: "👁",
  6: "⚔",
  7: "🎒",
  8: "🌱",
  9: "💧",
  10: "🌷",
  11: "🎒",
};
export const jobSign = (code: number) => JOB_SIGNS[code] ?? "•";

/** Tens of kg as the game shows spice ("2,180 kg"). */
export const kg = (tens: number) => `${(tens * 10).toLocaleString("en")} kg`;

export interface StripLine {
  key: string;
  text: string;
  warn?: boolean;
}

/** The quests you hear of (count and where), Paul's reach, the places found on foot: the strip's own line. */
export function questLine(info: MapInfo): StripLine | null {
  const bits: string[] = [];
  const up = info.places.filter((p) => p.quest);
  if (up.length) {
    const where = info.everywhere ? "" : info.reach != null ? " in Paul's reach" : " here";
    const names = up.slice(0, 3).map((p) => p.place.name).join(", ") + (up.length > 3 ? ` and ${up.length - 3} more` : "");
    bits.push(`❗ ${up.length} quest${up.length > 1 ? "s" : ""} up${where}: ${names}`);
  } else if (info.reach != null || info.everywhere) bits.push(info.everywhere ? "❗ no quest up" : "❗ no quest up in Paul's reach");
  if (info.everywhere) bits.push("🧠 all of Dune");
  else if (info.reach != null) {
    const n = info.places.filter((p) => p.inReach).length;
    bits.push(`🧠 ${info.reach} steps (${n} sietch${n === 1 ? "" : "es"})`);
  }
  if (info.spots.length) {
    const ready = info.spots.filter((c) => c.state.ready).length;
    bits.push(`◼ ${info.spots.length} found on foot (${ready} ready)`);
  }
  return bits.length ? { key: "reach", text: bits.join(" · ") } : null;
}

/** The strip's lines: the Emperor when he presses you, then the quests you hear of. */
export function stripLines(info: MapInfo): StripLine[] {
  const out = emperorLines(info).filter((l) => l.warn);
  const q = questLine(info);
  if (q) out.push(q);
  return out;
}

/** What's coming, behind the strip's ➜ button (hover or click): the Emperor's next demand, the next raid, the troops on their way. */
export function comingLines(info: MapInfo): StripLine[] {
  const out = emperorLines(info).filter((l) => !l.warn);
  const r = info.raid;
  if (r)
    out.push(
      r.sietch
        ? {
            key: "raid",
            text: `⚠ A raid can come ${inHours(r.hours)} (1 in 2): on ${r.sietch.name}${r.fortress ? ` from ${r.fortress.name}` : ""}`,
            warn: r.hours <= 16,
          }
        : {
            key: "raid",
            text: `⚠ No sietch is open to a raid now (next chance ${inHours(r.hours)})`,
          },
    );
  const goes = (m: MovingTroop) => `troop ${m.id} → ${m.to?.name ?? "?"}${m.hours != null ? ` ${inHours(m.hours, true)}` : ""}`;
  info.moving
    .filter((m) => !m.harkonnen)
    .forEach((m) => out.push({ key: `moving-${m.id}`, text: `➜ ${goes(m)}` }));
  info.moving
    .filter((m) => m.harkonnen)
    .forEach((m) => out.push({ key: `hmoving-${m.id}`, text: `➜ Harkonnens: ${goes(m)}`, warn: true }));
  return out;
}

/** The Emperor's line (warn: he's waiting, or counting down, or this is his last warning). */
function emperorLines(info: MapInfo): StripLine[] {
  const out: StripLine[] = [];
  const e = info.emperor;
  if (e) {
    const duncan = e.duncan ? ` · Duncan will send ${kg(e.duncan)}` : "";
    const last = e.lastWarning ? " (he won't be fooled again)" : "";
    if (e.kind === "pending") {
      const late = e.days ? `${e.days} day${e.days > 1 ? "s" : ""} late` : "due today";
      const end = e.daysToEnd == null ? "" : e.daysToEnd <= 0 ? ": his Sardaukar come at hour 3" : `: ${e.daysToEnd} day${e.daysToEnd > 1 ? "s" : ""} before his Sardaukar come`;
      out.push({
        key: "emperor",
        text: `👑 The Emperor waits for ${kg(e.amount[0])}, ${late}${end}${duncan}`,
        warn: true,
      });
    } else if (e.kind === "countdown")
      out.push({
        key: "emperor",
        text: `👑 ${e.days} day${e.days === 1 ? "" : "s"} left on the Emperor's count${duncan}`,
        warn: e.days <= 2,
      });
    else {
      const when = e.days <= 0 ? "today" : e.days === 1 ? "tomorrow" : `in ${e.days} days`;
      const amount = e.amount[0] >= 0xffff ? "more than he can count" : e.amount[0] === e.amount[1] ? kg(e.amount[0]) : `${(e.amount[0] * 10).toLocaleString("en")}–${kg(e.amount[1])}`;
      out.push({
        key: "emperor",
        text: `👑 Next demand ${when} (hour 3): about ${amount}${last}${duncan}`,
        warn: e.lastWarning,
      });
    }
  }
  return out;
}

/** The place's card: everything the layer knows of it. */
function PlaceCard({ p, info }: { p: PlaceFacts; info: MapInfo }) {
  const inbound = info.moving.filter((m) => m.to?.ds === p.place.ds);
  return (
    <>
      <div className="map-info-card-title">
        {p.place.name} <span className="muted">{p.kind === "other" ? "Harkonnen palace" : p.kind}</span>
      </div>
      {p.kind === "sietch" && (
        <div>
          🌶 spice kept {p.spice} · density {p.density} of 250
          {p.prospected ? "" : " (not prospected: the game shows it grey)"}
        </div>
      )}
      {(p.kind === "sietch" || p.windtrap || p.water > 0) && (
        <div>
          💧 {p.windtrap ? "wind-trap built" : "no wind-trap"}
          {p.water ? ` · water ${p.water} of 250` : ""}
        </div>
      )}
      {p.equipment.length > 0 && (p.intel == null || p.intel >= 3) && <div>🧰 {p.equipment.map((e) => `${e.n} ${e.name}`).join(", ")}</div>}
      {p.troops.length ? (
        p.troops.map((t) => (
          <div key={t.id} className={t.harkonnen ? "map-info-hark" : undefined}>
            {t.harkonnen ? "⚔" : jobSign(t.jobCode)} troop {t.id}: {t.harkonnen ? "Harkonnens" : t.yours ? t.job : `${t.job} (not yours yet)`}, {t.harkonnen ? menText(t) : t.men} men
            {t.equipment.length && t.known >= 2 ? <span className="muted"> · {t.equipment.join(", ")}</span> : null}
          </div>
        ))
      ) : (
        <div className="muted">{p.intel != null ? "no troop seen" : "no troop"}</div>
      )}
      {inbound.map((m) => (
        <div key={"in" + m.id} className={m.harkonnen ? "map-info-hark" : undefined}>
          ➜ troop {m.id} ({m.harkonnen ? "Harkonnens" : jobOf(m)}, {m.harkonnen ? menText(m) : m.men} men) comes {m.hours != null ? inHours(m.hours, true) : "later"}
        </div>
      ))}
      {p.intel != null && p.intel < 3 && <div className="muted">{["🕵 spy on it or attack it to learn more", "🕵 spied on: their men roughly", "🕵 spied on: their men, not its stock yet"][p.intel]}</div>}
      {p.inReach != null && <div>🧠 {p.inReach ? "in Paul's reach" : `out of Paul's reach (${p.distance} steps, he reaches ${info.reach})`}</div>}
      {p.quest && (
        <div className="map-info-quest">
          ❗ quest up
          {p.quest.daysLeft != null ? `, gone ${p.quest.daysLeft <= 1 ? "tomorrow" : `in ${p.quest.daysLeft} days`}` : ", waits for you"} · B{" "}
          {p.quest.start ? squareText(p.quest.start) : `within ${p.quest.near} squares on foot`}
        </div>
      )}
      {p.underAttack && <div className="map-info-hark">🔥 under attack</div>}
      {p.raidTarget && info.raid && <div className="map-info-hark">⚠ the next raid would likely hit here ({inHours(info.raid.hours)}, 1 in 2)</div>}
      {p.raidFrom && <div className="map-info-hark">⚔ the next raid would likely come from here</div>}
    </>
  );
}

const jobOf = (m: MovingTroop) => (m.job === "On the move" ? "on the move" : m.job);

/** "3 north, 2 west" of the place. */
function squareText(s: { x: number; y: number }): string {
  const parts: string[] = [];
  if (s.y) parts.push(`${Math.abs(s.y)} ${s.y < 0 ? "north" : "south"}`);
  if (s.x) parts.push(`${Math.abs(s.x)} ${s.x > 0 ? "west" : "east"}`);
  return parts.length ? `${parts.join(", ")} of it` : "at the sietch";
}

/** A place's label (the HTML one, without the game's art). */
function Tag({ p, settings }: { p: PlaceFacts; settings: InfoSettings }) {
  const badges: string[] = [];
  if (p.quest) badges.push(p.quest.daysLeft != null ? `❗${p.quest.daysLeft}d` : "❗");
  if (p.underAttack) badges.push("🔥");
  if (p.raidTarget) badges.push("⚠");
  const body: React.ReactNode[] = [];
  if (settings.spice) {
    if (p.kind === "sietch") {
      body.push(
        <span key="d" className="map-info-bars">
          {p.prospected ? (
            <span className="map-info-bar" title={`density ${p.density} of 250`}>
              <span style={{ width: `${Math.min(100, (p.density / 250) * 100)}%` }} />
            </span>
          ) : (
            <span title="not prospected">?</span>
          )}
          {(p.windtrap || p.water > 0) && (
            <span className="map-info-bar water" title={`water ${p.water} of 250`}>
              <span style={{ width: `${Math.min(100, (p.water / 250) * 100)}%` }} />
            </span>
          )}
        </span>,
      );
      body.push(<span key="s">{p.spice}</span>);
      const h = p.equipment.find((e) => e.name === "Harvesters");
      if (h)
        body.push(
          <span key="h" title={`${h.n} harvester${h.n > 1 ? "s" : ""}`}>
            🚜{h.n > 1 ? h.n : ""}
          </span>,
        );
    }
  }
  if (settings.troops) {
    for (const t of p.troops) {
      if (t.harkonnen)
        body.push(
          <span key={t.id} className="map-info-hark">
            ⚔{menText(t)}
          </span>,
        );
      else if (t.yours) body.push(<span key={t.id}>{jobSign(t.jobCode) + t.men}</span>);
    }
    if (p.incoming.length) body.push(<span key="in">➜{p.incoming.length > 1 ? p.incoming.length : ""}</span>);
    if (p.raidFrom)
      body.push(
        <span key="rf" className="map-info-hark">
          →⚠
        </span>,
      );
  }
  if (!body.length && !badges.length) return null;
  return (
    <>
      {body}
      {badges.length > 0 && <span className="map-info-badge">{badges.join("")}</span>}
    </>
  );
}

/** Where on the picture, in its pixels (also off the view: lines are clipped to it), null when it can't be placed. */
export type InfoPos = (lon: number, lat: number) => { x: number; y: number } | null;

/** A rectangle of the picture, in its pixels (x1, y1 excluded). */
export interface InfoRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function MapInfoLayer(props: {
  info: MapInfo;
  pos: InfoPos;
  /** the map's view: labels only inside it, lines clipped to it */
  clip: InfoRect;
  settings: InfoSettings;
  onSettings: (s: InfoSettings) => void;
  /** the pointer over the picture, in its pixels */
  hover: { x: number; y: number } | null;
  /** the places' labels, routes and reach (false: the strip only, e.g. on the globe or under a window) */
  tags?: boolean;
  /** the strip's place in the picture's pixels: its left, its bottom edge, its widest (default: the map view's bottom left) */
  strip?: { x: number; bottom: number; w: number };
  testid?: string;
  /** the picture's height in the game's pixels: 200 with the panel, 152 without */
  frameH?: number;
  /** the game's fonts, icons and colours: the labels and card drawn like its boxes (else plain HTML ones) */
  art?: CardArt | null;
  /** the game's own box when it's up (the Game tab: DS:0x46F8 its place, DS:0x1668 where): the card docks to it */
  shownBox?: { ds: number; rect: Rect } | null;
}) {
  const { info, pos, settings } = props;
  const H = props.frameH ?? FRAME_H;
  const clipId = useId().replace(/:/g, "");
  const tags = props.tags !== false && settings.on;
  const { clip } = props;
  const inside = (a: { x: number; y: number } | null): a is { x: number; y: number } => !!a && a.x >= clip.x0 && a.x < clip.x1 && a.y >= clip.y0 && a.y < clip.y1;
  const placed = tags ? info.places.map((p) => ({ p, at: pos(p.lon, p.lat) })).filter((v): v is { p: PlaceFacts; at: { x: number; y: number } } => inside(v.at)) : [];
  const hover = props.hover;
  let near: { p: PlaceFacts; at: { x: number; y: number } } | null = null;
  if (hover && settings.on) {
    let best = 7 * 7;
    for (const v of placed) {
      const d = (v.at.x - hover.x) ** 2 + (v.at.y - hover.y) ** 2;
      if (d <= best) {
        best = d;
        near = v;
      }
    }
  }
  const lines = stripLines(info);
  const coming = comingLines(info);
  const comingWarn = coming.some((l) => l.warn);
  // the points as they are, off the view too: the SVG clips them to it
  const pts = (path: { lon: number; lat: number }[]) => {
    const out: string[] = [];
    for (const q of path) {
      const a = pos(q.lon, q.lat);
      if (a) out.push(`${a.x},${a.y}`);
    }
    return out.length > 1 ? out.join(" ") : "";
  };
  const strip = props.strip ?? { x: 6, bottom: 146, w: 308 };
  const reach = tags && info.reachOutline ? pts(info.reachOutline) : "";
  const art = props.art ?? null;
  const canvas = useRef<HTMLCanvasElement>(null);
  // the card: a canvas of its own over the strip, so a tall card is never under it
  const cardCanvas = useRef<HTMLCanvasElement>(null);
  const stripEl = useRef<HTMLDivElement>(null);
  // what's coming (raids, troops on their way, the Emperor's next demand): shown on hover, kept open by a click
  const [comingHover, setComingHover] = useState(false);
  const [comingPinned, setComingPinned] = useState(false);
  const shown = props.shownBox ?? null;
  // the permanent spots found, as marks over the sietch each was found from
  const marks = tags ? spotMarksAt(info, pos).filter((m) => inside(m.at)) : [];
  // the game's look: labels, the camp and the card in its pixels
  useEffect(() => {
    const c = canvas.current;
    if (!c || !art) return;
    const layer = new Layer(W, H);
    // the strip at the bottom is HTML over the canvas: cards keep clear of it, labels under it aren't drawn
    const cr = c.getBoundingClientRect();
    const sr = stripEl.current?.getBoundingClientRect();
    const stripRect: Rect | null =
      sr && sr.width && cr.width && cr.height
        ? {
            x0: Math.floor(((sr.left - cr.left) / cr.width) * W),
            y0: Math.floor(((sr.top - cr.top) / cr.height) * H),
            x1: Math.ceil(((sr.right - cr.left) / cr.width) * W),
            y1: Math.ceil(((sr.bottom - cr.top) / cr.height) * H),
          }
        : null;
    const avoid: Rect[] = [...(shown ? [shown.rect] : []), ...(stripRect ? [stripRect] : [])];
    for (const { p, at } of placed) if (p.place.ds !== near?.p.place.ds) drawTag(layer, art, p, at, settings, avoid);
    for (const m of marks) drawSpotMarks(layer, m.at, m.spots);
    const top = new Layer(W, H);
    if (near) {
      drawTag(layer, art, near.p, near.at, settings, avoid);
      const cursor = hover ? [{ x0: hover.x - 1, y0: hover.y - 1, x1: hover.x + 14, y1: hover.y + 16 }] : [];
      const mine = shown && shown.ds === near.p.place.ds ? shown.rect : null;
      drawCard(top, art, near.p, info, near.at, { view: clip, shown: mine, avoid: [...(mine ? (stripRect ? [stripRect] : []) : avoid), ...cursor] });
    }
    c.getContext("2d")?.putImageData(new ImageData(layer.rgba(art.pal), W, H), 0, 0);
    cardCanvas.current?.getContext("2d")?.putImageData(new ImageData(top.rgba(art.pal), W, H), 0, 0);
  });
  return (
    <div className="map-info" data-testid={props.testid ?? "map-info"} data-tags={placed.length} data-on={settings.on ? "1" : "0"} data-art={art ? "1" : "0"} data-card={near?.p.place.name ?? ""} data-marks={marks.map((m) => `${m.home}:${m.spots.map((c) => c.kind).join("+")}`).join(" ")}>
      <div className="map-info-in">
        {tags && (
          <svg className="map-info-lines" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            <defs>
              <clipPath id={clipId}>
                <rect x={clip.x0} y={clip.y0} width={clip.x1 - clip.x0} height={clip.y1 - clip.y0} />
              </clipPath>
            </defs>
            <g clipPath={`url(#${clipId})`}>
              {reach && <polygon points={reach} className="map-info-reach" data-testid="map-info-reach-area" />}
              {settings.troops &&
                info.moving.map((m) => {
                  const p = pts(m.path);
                  return p ? <polyline key={m.id} points={p} className={m.harkonnen ? "map-info-route hark" : "map-info-route"} data-testid="map-info-route" /> : null;
                })}
            </g>
          </svg>
        )}
        {art && <canvas ref={canvas} className="map-info-canvas" width={W} height={H} data-testid="map-info-canvas" />}
        {!art && placed.map(({ p, at }) => (
          <div
            key={p.place.ds}
            className={"map-info-tag" + (p.inReach === false ? " far" : "")}
            data-testid="map-info-tag"
            data-place={p.place.name}
            style={{
              left: `${((at.x + 4) / W) * 100}%`,
              top: `${((at.y - 3) / H) * 100}%`,
            }}
          >
            <Tag p={p} settings={settings} />
          </div>
        ))}
        {!art &&
          marks.map((m) => {
            const r = spotMarksRect(m.at, m.spots.length);
            return (
              <div
                key={`${m.at.x},${m.at.y}`}
                className="map-info-marks"
                data-testid="map-info-marks"
                style={{ left: `${(r.x0 / W) * 100}%`, top: `${(r.y0 / H) * 100}%` }}
              >
                {m.spots.map((c) => (
                  <span key={c.kind} style={{ background: `rgb(${SPOT_RGB[c.kind].join(",")})`, opacity: c.ready ? 1 : 0.5 }} />
                ))}
              </div>
            );
          })}
        {near && !art && (
          <div
            className="map-info-card"
            data-testid="map-info-card"
            style={{
              left: near.at.x < W / 2 ? `${((near.at.x + 10) / W) * 100}%` : undefined,
              right: near.at.x >= W / 2 ? `${((W - near.at.x + 10) / W) * 100}%` : undefined,
              top: near.at.y < 76 ? `${((near.at.y + 6) / H) * 100}%` : undefined,
              bottom: near.at.y >= 76 ? `${((H - near.at.y + 6) / H) * 100}%` : undefined,
            }}
          >
            <PlaceCard p={near.p} info={info} />
          </div>
        )}
        <div
          ref={stripEl}
          className="map-info-strip"
          data-testid="map-info-strip"
          style={{
            left: `${(strip.x / W) * 100}%`,
            bottom: `${((H - strip.bottom) / H) * 100}%`,
            maxWidth: `${(strip.w / W) * 100}%`,
          }}
          // over the original game: a click here isn't the game's, and the keyboard stays with it
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="map-info-strip-head">
            <button
              className={"map-info-btn" + (settings.on ? " on" : "")}
              data-testid="map-info-toggle"
              title="Labels on the map (not in the original)"
              onClick={() => props.onSettings({ ...settings, on: !settings.on })}
            >
              ℹ {settings.on ? "info on" : "info off"}
            </button>
            {settings.on && (
              <>
                <button
                  className={"map-info-btn" + (settings.troops ? " on" : "")}
                  data-testid="map-info-lens-troops"
                  title="Troops and their men on the labels, routes"
                  aria-pressed={settings.troops}
                  onClick={() => props.onSettings({ ...settings, troops: !settings.troops })}
                >
                  👥 troops
                </button>
                <button
                  className={"map-info-btn" + (settings.spice ? " on" : "")}
                  data-testid="map-info-lens-spice"
                  title="Spice density and water bars on the labels"
                  aria-pressed={settings.spice}
                  onClick={() => props.onSettings({ ...settings, spice: !settings.spice })}
                >
                  🌶 spice
                </button>
                <button
                  className="map-info-btn"
                  data-testid="map-info-fold"
                  title={settings.folded ? "Show what's coming" : "Fold what's coming"}
                  onClick={() => props.onSettings({ ...settings, folded: !settings.folded })}
                >
                  {settings.folded ? "▸" : "▾"}
                </button>
                {coming.length > 0 && (
                  <span className="map-info-more" onMouseEnter={() => setComingHover(true)} onMouseLeave={() => setComingHover(false)}>
                    <button
                      className={"map-info-btn" + (comingPinned ? " on" : "") + (comingWarn ? " warn" : "")}
                      data-testid="map-info-more"
                      title="What's coming: the Emperor's next demand, raids, troops on their way (hover, or click to keep it open)"
                      aria-expanded={comingPinned || comingHover}
                      onClick={() => setComingPinned(!comingPinned)}
                    >
                      ➜ coming {comingWarn ? "⚠" : ""}
                    </button>
                    {(comingPinned || comingHover) && (
                      <div className="map-info-more-panel" data-testid="map-info-more-panel">
                        {coming.map((l) => (
                          <div key={l.key} className={"map-info-line" + (l.warn ? " warn" : "")} data-testid={`map-info-${l.key}`}>
                            {l.text}
                          </div>
                        ))}
                      </div>
                    )}
                  </span>
                )}
              </>
            )}
          </div>
          {settings.on &&
            !settings.folded &&
            lines.map((l) => (
              <div key={l.key} className={"map-info-line" + (l.warn ? " warn" : "")} data-testid={`map-info-${l.key}`}>
                {l.text}
              </div>
            ))}
        </div>
        {art && <canvas ref={cardCanvas} className="map-info-canvas" width={W} height={H} data-testid="map-info-card-canvas" />}
      </div>
    </div>
  );
}
