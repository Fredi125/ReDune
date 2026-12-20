/**
 * Ours, under the map screen: the spice behind SEE SPICE DENSITY, from the
 * save. Every place you've found with its spice field (+0x10), the field's
 * density (+0x12, 0–250; the window shows it once the place is prospected,
 * +0x0A & 0x40), the spice kept there (+0x11), its harvesters (+0x14) and
 * your troops there or on their way, by what they do (the window's TROOP
 * OCCUPATION counts), with the people mining it; totals per region.
 */
import { useMemo, useState } from "react";
import type { GameMemory } from "../engine/memory";
import { spiceRows, type SpiceRow } from "../engine/density";

interface Props {
  mem: GameMemory;
  /** the save changed */
  rev: number;
  /** centre the map on a place */
  onPlace: (row: SpiceRow) => void;
}

/** The region's name: the places' first name (Carthag-Tabr, Carthag (Atreides) → Carthag). */
const regionName = (r: SpiceRow) => r.place.name.split(/[- ]/)[0];

export function SpiceStats({ mem, rev, onPlace }: Props) {
  const [byRegion, setByRegion] = useState(true);
  const rows = useMemo(() => spiceRows(mem), [mem, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  const regions = useMemo(() => {
    const m = new Map<number, SpiceRow[]>();
    for (const r of rows) m.set(r.place.region, [...(m.get(r.place.region) ?? []), r]);
    return [...m.entries()].map(([region, rs]) => ({
      region,
      name: regionName(rs[0]),
      rows: rs,
      places: rs.length,
      prospected: rs.filter((r) => r.prospected).length,
      density: rs.filter((r) => r.prospected).reduce((n, r) => n + r.density, 0),
      stock: rs.reduce((n, r) => n + r.stock, 0),
      harvesters: rs.reduce((n, r) => n + r.harvesters, 0),
      spice: rs.reduce((n, r) => n + r.troops.spice, 0),
      army: rs.reduce((n, r) => n + r.troops.army, 0),
      ecology: rs.reduce((n, r) => n + r.troops.ecology, 0),
      miners: rs.reduce((n, r) => n + r.miners, 0),
    }));
  }, [rows]);
  const total = regions.reduce(
    (t, g) => ({ stock: t.stock + g.stock, harvesters: t.harvesters + g.harvesters, spice: t.spice + g.spice, miners: t.miners + g.miners, prospected: t.prospected + g.prospected }),
    { stock: 0, harvesters: 0, spice: 0, miners: 0, prospected: 0 },
  );
  const bar = (d: number) => (
    <span title={`density ${d} of 250 (the window's shade ${d >> 4})`} style={{ display: "inline-block", width: 50, height: 6, background: "var(--panel2, #333)", verticalAlign: "middle", marginRight: 4 }}>
      <span style={{ display: "block", width: `${Math.min(100, (d / 250) * 100)}%`, height: "100%", background: "var(--amber)" }} />
    </span>
  );
  const row = (r: SpiceRow) => (
    <tr key={r.place.n} onClick={() => onPlace(r)} style={{ cursor: "pointer" }} title="centre the map here" data-testid="spice-row">
      <td>{r.place.name}</td>
      <td className="muted">{r.field}</td>
      <td>
        {bar(r.density)}
        {r.density}
        {!r.prospected && <span className="muted"> (not prospected)</span>}
      </td>
      <td>{r.stock}</td>
      <td>{r.harvesters || <span className="muted">0</span>}</td>
      <td>
        {r.troops.spice}/{r.troops.army}/{r.troops.ecology}
      </td>
      <td>{r.miners || <span className="muted">0</span>}</td>
    </tr>
  );
  return (
    <details open style={{ width: 960, maxWidth: "100%", marginTop: 8 }} data-testid="spice-stats">
      <summary className="small">
        📊 Spice production — {rows.length} places found, {total.prospected} prospected, {total.harvesters} harvesters, {total.spice} spice troops ({total.miners} people), {total.stock} spice kept
      </summary>
      <div className="row small" style={{ gap: 8, margin: "4px 0" }}>
        <label>
          <input type="checkbox" checked={byRegion} onChange={(e) => setByRegion(e.target.checked)} /> by region
        </label>
        <span className="muted">From the save: density +0x12 (the window's shades are density ÷ 16), spice kept +0x11, harvesters +0x14; troops = yours there or on their way: spice / army / ecology.</span>
      </div>
      <div style={{ maxHeight: 320, overflow: "auto" }}>
        <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ textAlign: "left" }}>
              <th>Place</th>
              <th>Field</th>
              <th>Density</th>
              <th>Spice kept</th>
              <th>Harvesters</th>
              <th>Troops s/a/e</th>
              <th>Miners</th>
            </tr>
          </thead>
          <tbody>
            {byRegion
              ? regions.flatMap((g) => [
                  <tr key={"r" + g.region} style={{ background: "var(--panel2, #222)" }} data-testid="spice-region">
                    <td>
                      <b>{g.name}</b> <span className="muted">({g.places})</span>
                    </td>
                    <td />
                    <td>{g.prospected ? `avg ${Math.round(g.density / g.prospected)} (${g.prospected} prospected)` : <span className="muted">none prospected</span>}</td>
                    <td>{g.stock}</td>
                    <td>{g.harvesters}</td>
                    <td>
                      {g.spice}/{g.army}/{g.ecology}
                    </td>
                    <td>{g.miners}</td>
                  </tr>,
                  ...g.rows.map(row),
                ])
              : [...rows].sort((a, b) => b.density - a.density).map(row)}
          </tbody>
        </table>
      </div>
    </details>
  );
}
