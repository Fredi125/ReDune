/**
 * The Rooms tab's place picker: the game's four kinds of place (palace,
 * sietches, villages, Harkonnen fortresses), each one click away. The room
 * file is found in the files the game will use (the active profile, then the
 * player's own files or DUNE.DAT, then the repo's gamedata on the dev
 * server), so nobody has to browse for SIET.SAL.
 */
import { STATION_ROOMS } from "../engine/stationLayout";
import { layoutsFor, outsideBackdrops, roomLooks, usesSkyPalette } from "../codecs/roomGraph";
import { hdRoomId, hdViewId, parseHdPath } from "../game/hdOverlay";

export const PLACES = [
  { sal: "PALACE.SAL", icon: "🏰", name: "Palace" },
  { sal: "SIET.SAL", icon: "⛰", name: "Sietches" },
  { sal: "VILG.SAL", icon: "🏘", name: "Villages" },
  { sal: "HARK.SAL", icon: "🛡", name: "Harkonnen fortresses" },
] as const;

const stem = (sal: string) => sal.toUpperCase().replace(/\.SAL$/, "");

export interface PlaceInfo {
  layouts: number;
  /** Distinct indoor pictures (section bytes, story looks included), each can get an HD picture. */
  interior: number[];
  /** Outside views (backdrops, and the palace balcony): lit by the sky. */
  outside: number;
  /** Their HD ids (`view/DS1`, `room/PALACE/0x4B`). */
  outsideIds: string[];
}

const infoCache = new Map<string, PlaceInfo>();

export function placeInfo(sal: string): PlaceInfo {
  const k = sal.toUpperCase();
  const have = infoCache.get(k);
  if (have) return have;
  const layouts = layoutsFor(k);
  const interior = new Set<number>();
  const outside = new Set<string>();
  for (const l of layouts)
    for (const r of l.rooms) {
      if (usesSkyPalette(l, r)) {
        const bds = outsideBackdrops(l, r);
        if (bds.length) bds.forEach((b) => outside.add(hdViewId(b)));
        else outside.add(hdRoomId(stem(k), r.sectionByte));
      } else roomLooks(r).forEach((b) => interior.add(b));
    }
  const info = { layouts: layouts.length, interior: [...interior], outside: outside.size, outsideIds: [...outside] };
  infoCache.set(k, info);
  return info;
}

/** The HD room and view ids a profile has pictures for. */
export function hdIdsOf(files: readonly { path: string }[] | undefined): Set<string> {
  const out = new Set<string>();
  for (const f of files ?? []) {
    const r = parseHdPath(f.path);
    if (r) out.add(r.id);
  }
  return out;
}

/** How many of a place's indoor pictures have an HD picture. */
export function hdDone(sal: string, ids: Set<string>, looks: readonly number[] = placeInfo(sal).interior): number {
  return looks.filter((b) => ids.has(hdRoomId(stem(sal), b))).length;
}

export function PlacePicker(props: {
  current: string;
  hdIds: Set<string>;
  busy: string;
  msg: string;
  onOpen: (sal: string) => void;
  /** The desert meetings' pictures: how many painted, open / shut. */
  meetings?: { done: number; of: number; open: boolean; onToggle: () => void };
  /** The desert views on foot (dunes, green): how many painted, open / shut. */
  desert?: { done: number; of: number; open: boolean; onToggle: () => void };
  /** The ornithopter's and the harvester's pictures: how many painted, open / shut. */
  vehicles?: { done: number; of: number; open: boolean; onToggle: () => void };
  /** The old testing station at Celimyn-Tuek (ours): how many painted, open / shut. */
  station?: { done: number; of: number; open: boolean; onToggle: () => void };
}) {
  const cur = props.current.toUpperCase();
  return (
    <div className="places-wrap">
      <div className="places" role="group" aria-label="Places">
        {PLACES.map((p) => {
          const info = placeInfo(p.sal);
          const n = info.interior.length;
          const done = hdDone(p.sal, props.hdIds, info.interior);
          const views = info.outsideIds.filter((id) => props.hdIds.has(id)).length;
          const sel = !props.meetings?.open && !props.desert?.open && !props.vehicles?.open && !props.station?.open && cur.endsWith(p.sal);
          return (
            <button
              key={p.sal}
              className={"place" + (sel ? " sel" : "")}
              onClick={() => props.onOpen(p.sal)}
              disabled={props.busy === p.sal}
              title={`Open ${p.sal}: ${info.layouts} layout${info.layouts === 1 ? "" : "s"}, ${n ? `${n} indoor picture${n === 1 ? "" : "s"}` : "no indoor rooms"}, ${info.outside} outside view${info.outside === 1 ? "" : "s"}.`}
            >
              <span className="place-icon" aria-hidden>
                {p.icon}
              </span>
              <span className="place-text">
                <b>{p.name}</b>
                <span className="muted">
                  {n ? `${n} room picture${n === 1 ? "" : "s"}` : "outside only"}
                  {info.layouts > 1 ? ` · ${info.layouts} layouts` : ""}
                </span>
                <span className={"place-hd" + (done + views ? " some" : "") + (done === n && views === info.outside ? " all" : "")}>
                  HD {n > 0 ? `${done} of ${n} rooms · ` : ""}
                  {views} of {info.outside} views
                </span>
              </span>
            </button>
          );
        })}
        {props.desert && (
          <button
            className={"place" + (props.desert.open ? " sel" : "")}
            onClick={props.desert.onToggle}
            data-testid="place-desert"
            title="What you see on foot in the desert: the 19 dune views and the 10 green ones, with HD pictures lit by the sky"
          >
            <span className="place-icon" aria-hidden>
              🌄
            </span>
            <span className="place-text">
              <b>Desert views</b>
              <span className="muted">{props.desert.of} views on foot</span>
              <span className={"place-hd" + (props.desert.done ? " some" : "") + (props.desert.done === props.desert.of ? " all" : "")}>
                HD {props.desert.done} of {props.desert.of} views
              </span>
            </span>
          </button>
        )}
        {props.meetings && (
          <button
            className={"place" + (props.meetings.open ? " sel" : "")}
            onClick={props.meetings.onToggle}
            data-testid="place-meetings"
            title="The pictures of the meetings on foot in the desert (stray Fremen, the quests' finds, the villages' squares and people), with templates and prompts"
          >
            <span className="place-icon" aria-hidden>
              🏜
            </span>
            <span className="place-text">
              <b>Desert meetings</b>
              <span className="muted">{props.meetings.of} meeting pictures</span>
              <span className={"place-hd" + (props.meetings.done ? " some" : "") + (props.meetings.done === props.meetings.of ? " all" : "")}>
                HD {props.meetings.done} of {props.meetings.of}
              </span>
            </span>
          </button>
        )}
        {props.vehicles && (
          <button
            className={"place" + (props.vehicles.open ? " sel" : "")}
            onClick={props.vehicles.onToggle}
            data-testid="place-vehicles"
            title="The ornithopters parked outside the places and the harvester in the desert views: HD pictures, templates and prompts"
          >
            <span className="place-icon" aria-hidden>
              🚁
            </span>
            <span className="place-text">
              <b>Vehicles</b>
              <span className="muted">ornithopter, harvester</span>
              <span className={"place-hd" + (props.vehicles.done ? " some" : "") + (props.vehicles.done === props.vehicles.of ? " all" : "")}>
                HD {props.vehicles.done} of {props.vehicles.of}
              </span>
            </span>
          </button>
        )}
        {props.station && (
          <button
            className={"place" + (props.station.open ? " sel" : "")}
            onClick={props.station.onToggle}
            data-testid="place-station"
            title="The abandoned testing station at Celimyn-Tuek (not in the original): its rooms and views, templates, prompts and its on/off switch"
          >
            <span className="place-icon" aria-hidden>
              🏚
            </span>
            <span className="place-text">
              <b>Old station</b>
              <span className="muted">Celimyn-Tuek, {STATION_ROOMS - 1} rooms</span>
              <span className={"place-hd" + (props.station.done ? " some" : "") + (props.station.done === props.station.of ? " all" : "")}>
                HD {props.station.done} of {props.station.of}
              </span>
            </span>
          </button>
        )}
      </div>
      {props.msg && <div className="small muted">{props.msg}</div>}
    </div>
  );
}
