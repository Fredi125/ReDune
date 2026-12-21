/**
 * The Play tab's map: Dune flat (MAP.HSQ, every row stretched to the same
 * width), the locations on it, and flying an ornithopter between them with
 * the rebuilt engine (engine/travel.ts). The original shows a globe here;
 * the positions, the route and the time it takes are the game's.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { planetColor } from "../codecs/map";
import type { GameMemory } from "../engine/memory";
import type { Ctx } from "../engine/lines";
import {
  canTakeOrnithopter,
  destinations,
  type Flight,
  flightDestination,
  fly,
  isPackPlace,
  land,
  MAX_LAT,
  mapPosition,
  mapXY,
  overDestination,
  takeOff,
  travelStep,
  type WorldMap,
} from "../engine/travel";
import { location, locations, type LocationRec, place } from "../engine/world";
import { placeFolder, type PackPlace } from "../engine/places";
import type { SceneFiles } from "../engine/scene";
import { keyOf } from "../game/files";
import { PlacePictures } from "./PlacePictures";
import { useProfiles } from "./ProfileContext";
import { GAME_STAGES, locationName } from "../codecs/constants";
import { SLOT, slotPlaces } from "../engine/spareSlot";
import { hex, Tag } from "./shared";

const W = 398;
const H = 2 * MAX_LAT + 1;
const SCALE = 2;

export function kindOf(l: LocationRec): { label: string; color: string } {
  if (isPackPlace(l)) return { label: "from a pack", color: "#c58cff" };
  if (l.kind < 0x20) return { label: "sietch", color: "#5fd38d" };
  if (l.kind === 0x20) return { label: "palace", color: "#6ab0ff" };
  if (l.kind < 0x28) return { label: "village", color: "#f0b44c" };
  return { label: "Harkonnen", color: "#ff6b5e" };
}

export interface TravelProps {
  mem: GameMemory;
  map: WorldMap;
  rev: number;
  /** a fresh engine context for the flight's effects */
  ctx: () => Ctx;
  /** COMMAND strings in the game's language */
  cmd: (i: number, fallback: string) => string;
  /** problems reading the pack's places */
  problems: string[];
  onChange: () => void;
  /** landed: the Play tab shows the new place and who greets you */
  onLanded: (flight: Flight) => void;
  /** the ornithopter takes off (the Play tab plays its sound) */
  onTakeOff?: () => void;
  /** take off for this place at once (a place's box on the map screen: GO THERE FLYING AN ORNI) */
  takeOffTo?: number | null;
  /** …taken (or not possible from here) */
  onTakeOffTo?: () => void;
  onClose?: () => void;
  /** the profile's places (WORLD/PLACES.JSON) and how to change them */
  places: PackPlace[];
  savePlaces: (list: PackPlace[]) => void;
  /** the game's files, for drawing a new place's room templates */
  files: SceneFiles;
}

export function TravelMap(props: TravelProps) {
  const { mem, map, rev } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [hover, setHover] = useState<{ l: LocationRec | null; lon: number; lat: number } | null>(null);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [speed, setSpeed] = useState(1);
  const [showHidden, setShowHidden] = useState(false);
  /** placing a pack place: its index, or -1 for a new one */
  const [placing, setPlacing] = useState<number | null>(null);
  const ctxRef = useRef<Ctx | null>(null);

  const terrain = useMemo(() => {
    const img = new ImageData(W, H);
    for (let r = 0; r < H; r++) {
      const lat = r - MAX_LAT;
      for (let x = 0; x < W; x++) {
        const v = map.at(Math.floor(((x + 0.5) * 0x10000) / W), lat);
        const [cr, cg, cb] = planetColor(v);
        const o = (r * W + x) * 4;
        img.data[o] = cr;
        img.data[o + 1] = cg;
        img.data[o + 2] = cb;
        img.data[o + 3] = 255;
      }
    }
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    c.getContext("2d")!.putImageData(img, 0, 0);
    return c;
  }, [map]);

  const p = place(mem);
  const flying = !!(mem.u8(0x11c9) & 3) && !!mem.u16(0x11c5);
  const dest = flying ? flightDestination(mem) : null;
  const can = canTakeOrnithopter(mem);
  const all = locations(mem);
  const shown = all.filter((l) => showHidden || !(l.status & 0x80));
  const choices = new Set(destinations(mem).map((l) => l.n));
  const picked = pick !== null ? location(mem, pick) : null;
  const here = p.inside ? location(mem, p.location) : null;

  // Draw.
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const g = c.getContext("2d")!;
    g.imageSmoothingEnabled = false;
    g.drawImage(terrain, 0, 0, W * SCALE, H * SCALE);
    const at = (lon: number, lat: number) => {
      const q = mapXY(lon, lat);
      return [q.x * W * SCALE, q.y * H * SCALE] as const;
    };
    // the route so far
    if (flight && flight.path.length > 1) {
      g.strokeStyle = "#fff";
      g.lineWidth = 2;
      g.setLineDash([4, 3]);
      g.beginPath();
      let last: readonly [number, number] | null = null;
      for (const q of flight.path) {
        const pt = at(q.lon, q.lat);
        if (!last || Math.abs(pt[0] - last[0]) > (W * SCALE) / 2) g.moveTo(pt[0], pt[1]);
        else g.lineTo(pt[0], pt[1]);
        last = pt;
      }
      g.stroke();
      g.setLineDash([]);
    }
    for (const l of shown) {
      const [x, y] = at(mem.u16(l.ds + 2), mem.u16(l.ds + 4));
      const k = kindOf(l);
      const hidden = !!(l.status & 0x80);
      g.fillStyle = hidden ? "#0008" : k.color;
      g.strokeStyle = l.n === pick || l.n === dest?.n ? "#fff" : "#000";
      g.lineWidth = l.n === pick || l.n === dest?.n ? 3 : 1.5;
      g.beginPath();
      if (l.kind === 0x20 || isPackPlace(l)) g.rect(x - 5, y - 5, 10, 10);
      else g.arc(x, y, 5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      if (hidden) {
        g.strokeStyle = k.color;
        g.lineWidth = 1.5;
        g.stroke();
      }
    }
    // you
    const me = mapPosition(mem);
    const [mx, my] = at(me.lon, me.lat);
    g.strokeStyle = "#fff";
    g.lineWidth = 2;
    g.beginPath();
    g.arc(mx, my, 9, 0, Math.PI * 2);
    g.stroke();
    if (flying || flight) {
      g.fillStyle = "#fff";
      g.font = "16px sans-serif";
      g.fillText("🚁", mx - 8, my - 10);
    }
  });

  // Fly: a few steps a frame until you're over the destination.
  useEffect(() => {
    if (!flight || flight.arrived) return;
    let raf = 0;
    const tick = () => {
      if (flight.arrived) return;
      const ctx = ctxRef.current!;
      for (let i = 0; i < speed; i++) {
        if (overDestination(mem, map)) {
          land(ctx, map, flight);
          break;
        }
        travelStep(ctx, map, flight);
        if (flight.steps > 2000) {
          flight.notes.push({ text: "the flight went on for 2000 steps without arriving: stopped", rebuilt: true });
          flight.arrived = true;
          break;
        }
      }
      props.onChange();
      if (flight.arrived) {
        if (place(mem).inside) props.onLanded(flight);
        setFlight({ ...flight });
        return;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [flight, speed]);

  const start = (to: LocationRec) => {
    ctxRef.current = props.ctx();
    setFlight(takeOff(ctxRef.current, map, to));
    props.onTakeOff?.();
    props.onChange();
  };
  // GO THERE FLYING AN ORNI from a place's box on the map screen
  useEffect(() => {
    if (props.takeOffTo == null) return;
    const to = all.find((l) => l.ds === props.takeOffTo) ?? null;
    props.onTakeOffTo?.();
    if (to && !flight && can.ok && choices.has(to.n)) start(to);
  }, [props.takeOffTo]); // eslint-disable-line react-hooks/exhaustive-deps
  const goOn = () => {
    ctxRef.current = props.ctx();
    setFlight({ steps: 0, path: [mapPosition(mem)], notes: [], arrived: false, from: mem.u16(0x1150), spotted: [] });
  };
  const landNow = () => {
    if (!flight) return;
    const ctx = ctxRef.current!;
    const done = fly(ctx, map, flight, 2000);
    if (done) props.onLanded(flight);
    setFlight({ ...flight, arrived: true });
    props.onChange();
  };

  const toMap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const fx = (e.clientX - r.left) / r.width;
    const fy = (e.clientY - r.top) / r.height;
    const lon = Math.floor(fx * 0x10000) & 0xffff;
    const lat = Math.max(-MAX_LAT, Math.min(MAX_LAT, Math.floor(fy * H) - MAX_LAT));
    let best: LocationRec | null = null;
    let bd = 12;
    for (const l of shown) {
      const q = mapXY(mem.u16(l.ds + 2), mem.u16(l.ds + 4));
      let dx = Math.abs(q.x - fx) * r.width;
      dx = Math.min(dx, r.width - dx);
      const d = Math.hypot(dx, (q.y - fy) * r.height);
      if (d < bd) {
        bd = d;
        best = l;
      }
    }
    return { l: best, lon, lat };
  };

  const flyingNow = !!flight && !flight.arrived;
  const target = flyingNow ? flightDestination(mem) : picked;

  return (
    <div className="col" style={{ gap: 6 }} data-testid="travel-map">
      <div style={{ position: "relative" }}>
        <canvas
          ref={canvas}
          width={W * SCALE}
          height={H * SCALE}
          data-testid="travel-canvas"
          style={{ width: "100%", display: "block", imageRendering: "pixelated", cursor: placing !== null ? "copy" : hover?.l ? "pointer" : "crosshair", borderRadius: 4 }}
          onMouseMove={(e) => setHover(toMap(e))}
          onMouseLeave={() => setHover(null)}
          onClick={(e) => {
            const h = toMap(e);
            if (placing !== null) {
              const list = props.places.slice();
              if (placing < 0) {
                const like = here ?? locations(mem).find((l) => !(l.status & 0x80));
                list.push({ name: `New place ${list.length + 1}`, lon: h.lon, lat: h.lat, like: like?.name, found: "start", ornithopters: 1 });
              } else list[placing] = { ...list[placing], lon: h.lon, lat: h.lat };
              props.savePlaces(list);
              setPlacing(null);
              return;
            }
            if (h.l && !flyingNow) setPick(h.l.n);
          }}
        />
        {hover && (
          <div className="small" style={{ position: "absolute", left: 8, top: 8, background: "#000b", padding: "3px 8px", borderRadius: 4, pointerEvents: "none" }}>
            {hover.l ? (
              <>
                <b>{hover.l.name}</b> · {kindOf(hover.l).label}
                {hover.l.status & 0x80 ? " · not found yet" : ""} · 🚁 {mem.u8(hover.l.ds + 0x15)}
              </>
            ) : (
              <span className="muted">desert</span>
            )}
            <span className="muted"> · lon {hover.lon}, lat {hover.lat}</span>
          </div>
        )}
      </div>

      <div className="row small" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {flyingNow ? (
          <>
            <span>
              🚁 flying to <b>{target?.name ?? "?"}</b> · {flight!.steps} steps
            </span>
            <label className="muted">speed</label>
            <input type="range" min={1} max={12} value={speed} onChange={(e) => setSpeed(+e.target.value)} />
            <button className="btn" onClick={landNow} data-testid="travel-land">⏩ there at once</button>
          </>
        ) : flying && !flight ? (
          <>
            <span>
              The save was made on the way to <b>{dest?.name ?? "?"}</b>.
            </span>
            <button className="btn primary" onClick={goOn}>▶ fly on</button>
          </>
        ) : (
          <>
            <span className="muted">{p.inside ? `You're at ${here?.name ?? "?"}.` : "You're in the desert."}</span>
            {picked ? <b>→ {picked.name}</b> : <span className="muted">Click a place to fly to.</span>}
            <button
              className="btn primary"
              data-testid="travel-fly"
              disabled={!picked || !can.ok || !choices.has(picked.n)}
              title={!can.ok ? can.why : picked && !choices.has(picked.n) ? "not on the map yet, or where you are" : ""}
              onClick={() => picked && start(picked)}
            >
              🚁 {props.cmd(88, "GO THERE FLYING AN ORNI")}
            </button>
            {!can.ok && <span className="muted">({can.why})</span>}
          </>
        )}
        <span className="grow" />
        <label className="row" style={{ gap: 4 }} title="Show the places not found yet (for pack authors)">
          <input type="checkbox" checked={showHidden} onChange={(e) => setShowHidden(e.target.checked)} /> not found yet
        </label>
        {props.onClose && !flyingNow && (
          <button className="btn" onClick={props.onClose}>✕ {props.cmd(98, "EXIT MAPS")}</button>
        )}
      </div>

      <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
        {[
          ["palace", "#6ab0ff"],
          ["sietch", "#5fd38d"],
          ["village", "#f0b44c"],
          ["Harkonnen", "#ff6b5e"],
          ["from a pack", "#c58cff"],
        ].map(([n, c]) => (
          <Tag key={n} color={c}>{n}</Tag>
        ))}
        <span className="muted">
          {all.filter((l) => !(l.status & 0x80)).length} of {all.length} places found
          {all.some(isPackPlace) ? ` · ${all.filter(isPackPlace).length} from the profile's places` : ""}
        </span>
      </div>
      {props.problems.length > 0 && (
        <div className="small" style={{ color: "var(--amber)" }}>
          Places file: {props.problems.join(" · ")}
        </div>
      )}
      {!flyingNow && (
        <PlacesEditor
          mem={mem}
          map={props.map}
          files={props.files}
          places={props.places}
          names={all.filter((l) => !isPackPlace(l)).map((l) => l.name)}
          placing={placing}
          setPlacing={setPlacing}
          save={props.savePlaces}
        />
      )}
      {flight && flight.notes.length > 0 && (
        <div className="small" data-testid="travel-notes">
          {flight.notes.map((n, i) => (
            <div key={i} style={{ color: n.rebuilt ? "var(--green)" : "var(--dim)" }}>
              {n.rebuilt ? "✓ " : "… "}
              {n.text}
              {!n.rebuilt && <span className="muted"> (not rebuilt yet)</span>}
            </div>
          ))}
        </div>
      )}
      <span hidden>{rev}</span>
    </div>
  );
}

/** The profile's new places: name, where, which rooms, when they're found. */
function PlacesEditor(props: {
  mem: GameMemory;
  map: WorldMap;
  files: SceneFiles;
  places: PackPlace[];
  names: string[];
  placing: number | null;
  setPlacing: (i: number | null) => void;
  save: (list: PackPlace[]) => void;
}) {
  const { places, placing } = props;
  const [open, setOpen] = useState(places.length > 0);
  const set = (i: number, patch: Partial<PackPlace>) => props.save(places.map((p, k) => (k === i ? { ...p, ...patch } : p)));
  const [pics, setPics] = useState<number | null>(null);
  const profiles = useProfiles();
  const hasPictures = (p: PackPlace) => !!profiles.active?.files.some((f) => keyOf(f.path).startsWith(`HD/PLACE/${placeFolder(p)}/`));
  const numberOf = (p: PackPlace) => locations(props.mem).find((l) => isPackPlace(l) && l.name === p.name)?.n ?? null;
  // In the original game (the Game tab) they come one at a time in Celimyn-Tuek's record, with a name of the game's own (engine/spareSlot.ts)
  const forOriginal = useMemo(() => slotPlaces(props.mem, props.map, null, places), [props.mem, props.map, places]);
  const freeNames = useMemo(() => {
    const used = new Set(locations(props.mem).filter((l) => l.n !== SLOT && !isPackPlace(l)).map((l) => `${l.region}:${l.subregion}`));
    const out: string[] = [];
    for (let r = 1; r <= 12; r++) for (let sub = 3; sub <= 11; sub++) if (!used.has(`${r}:${sub}`) && !(r === 12 && sub === 5)) out.push(locationName(r, sub));
    return out;
  }, [props.mem]);
  return (
    <div className="panel" style={{ padding: 8 }} data-testid="places-editor">
      <div className="row small" style={{ gap: 8, alignItems: "center" }}>
        <b>📍 New places</b>
        <span className="muted">
          {places.length ? `${places.length} in this profile (${"WORLD/PLACES.JSON"})` : "Add your own locations: they exist in the rebuilt game only"}
        </span>
        <span className="grow" />
        <button
          className={"btn small" + (placing === -1 ? " primary" : "")}
          data-testid="places-add"
          onClick={() => {
            setOpen(true);
            props.setPlacing(placing === -1 ? null : -1);
          }}
        >
          {placing === -1 ? "click the map…" : "＋ new place"}
        </button>
        {places.length > 0 && (
          <button className="btn small" onClick={() => setOpen((o) => !o)}>{open ? "hide" : "show"}</button>
        )}
      </div>
      {open &&
        places.map((p, i) => (
          <div key={i} className="row small" style={{ gap: 6, marginTop: 6, flexWrap: "wrap", alignItems: "center" }}>
            <input
              defaultValue={p.name}
              key={p.name}
              style={{ width: 160 }}
              title="Its name"
              onBlur={(e) =>
                e.target.value.trim() &&
                e.target.value !== p.name &&
                // Its pictures stay where they are: the folder is kept under the old name.
                set(i, { name: e.target.value.trim(), ...(p.art === undefined && hasPictures(p) ? { art: placeFolder(p) } : {}) })
              }
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
            />
            <button className={"btn small" + (placing === i ? " primary" : "")} title={`lon ${p.lon}, lat ${p.lat}: click, then click the map`} onClick={() => props.setPlacing(placing === i ? null : i)}>
              {placing === i ? "click the map…" : "📍 move"}
            </button>
            <label className="muted">rooms like</label>
            <select value={p.like ?? ""} onChange={(e) => set(i, { like: e.target.value || undefined })}>
              {!p.like && <option value="">the palace</option>}
              {props.names.map((n) => (
                <option key={n} value={n}>{n}</option>
              ))}
            </select>
            <label className="muted">found</label>
            <select value={p.found === "start" ? "start" : String(p.found ?? 0)} onChange={(e) => set(i, { found: e.target.value === "start" ? "start" : +e.target.value })}>
              <option value="start">on the map from the start</option>
              {Object.entries(GAME_STAGES).map(([v, n]) => (
                <option key={v} value={v}>{p.onFoot ? "found" : "spotted"} from {hex(+v)} — {n}</option>
              ))}
            </select>
            {p.found !== "start" && (
              <label className="row muted" style={{ gap: 3 }} title="Only found by following tracks in the desert (the tracks meeting must be on), never spotted from the air">
                <input type="checkbox" checked={!!p.onFoot} onChange={(e) => set(i, { onFoot: e.target.checked || undefined })} data-testid="place-on-foot" /> 👣 only on foot
              </label>
            )}
            <label className="muted" title="Ornithopters there">🚁</label>
            <input type="number" min={0} max={255} value={p.ornithopters ?? 0} style={{ width: 52 }} onChange={(e) => set(i, { ornithopters: Math.max(0, Math.min(255, +e.target.value || 0)) })} />
            <button
              className={"btn small" + (pics === i ? " primary" : "")}
              data-testid="place-pictures-open"
              title={`Its own HD pictures (HD/PLACE/${placeFolder(p)}/), for the Play tab`}
              onClick={() => setPics(pics === i ? null : i)}
            >
              🖼 pictures{hasPictures(p) ? " ✓" : ""}
            </button>
            {(() => {
              const sp = forOriginal.list.find((q) => q.name === p.name);
              const why = forOriginal.problems.find((x) => x.startsWith(`${p.name}:`));
              const gn = p.gameName;
              return sp ? (
                <label className="row muted" style={{ gap: 3 }} title="Its name in the original game (the Game tab): the moving sietch brings it there in Celimyn-Tuek's record, under one of the game's own names" data-testid="place-game-name">
                  in the original
                  <select value={gn ?? ""} onChange={(e) => set(i, { gameName: e.target.value || undefined })}>
                    <option value="">{gn ? "auto" : `${sp.gameName} (auto)`}</option>
                    {freeNames.map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </label>
              ) : (
                <span className="muted" title={why ?? ""} data-testid="place-game-name">
                  not in the original{why ? `: ${why.slice(p.name.length + 2)}` : ""}
                </span>
              );
            })()}
            <button className="btn small" title="Remove it" onClick={() => props.save(places.filter((_, k) => k !== i))}>🗑</button>
            {pics === i && (
              <div style={{ flexBasis: "100%" }}>
                <PlacePictures mem={props.mem} files={props.files} place={p} n={numberOf(p)} />
              </div>
            )}
          </div>
        ))}
      {open && places.length > 0 && (
        <div className="small muted" style={{ marginTop: 6 }}>
          “Spotted” places appear when you fly near them with someone along once the story reaches that chapter, as the game's own sietches do;
          “👣 only on foot” ones only when you follow tracks to them in the desert (or walk onto them). They
          use the rooms (and HD pictures) of the location they're like; nobody lives there yet. In the original game (the Game tab, its live link) the ones
          with a sietch's rooms come one at a time in Celimyn-Tuek's record, the sietch the game never uses: the one nearest you, or the one you point at on its
          map screen, under one of the game's own names.
        </div>
      )}
    </div>
  );
}
