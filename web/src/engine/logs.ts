/**
 * The game's four logs (DUNE37S1…S4.SAV): two you save (menu DS:0x207A) and
 * two it saves by itself as you walk into places (world.ts `Autosave`); the
 * menu DS:0x208A loads any of them. The lines are COMMAND strings; the first
 * two have the log's day and time written into them (loc_0B2CD).
 */
export type LogSlot = 0 | 1 | 2 | 3;
/** Log 1, Log 2, LAST ENTERING INTO A PLACE, LAST ENTERING NEW SIETCH */
export const LOG_STRINGS = [0x10f, 0x110, 0x111, 0x112] as const;
export const LOG_FILES = ["DUNE37S1.SAV", "DUNE37S2.SAV", "DUNE37S3.SAV", "DUNE37S4.SAV"] as const;
/** the sixteen times of a day, 10 characters each */
export const STR_TIMES = 0x117;
export const STR_SAVED = 0x113;
export const STR_SAVE_ERROR = 0x114;
/** how long " SAVE SUCCESSFUL" stays (ticks, @0xB37C) */
export const SAVED_TICKS = 300;

export const logDay = (t: number): number => ((t + 3) >> 4) + 1;
export const logTime = (times: ArrayLike<number>, t: number): number[] => Array.from({ length: 10 }, (_, i) => times[(t & 15) * 10 + i] ?? 0x20);

/** A log's line with its day and time: "Log 1: DAY  5 /  6.00 a.m." (`line`, `times`: the strings' codes, no end byte). */
export function logLine(line: readonly number[], times: ArrayLike<number>, t: number): number[] {
  const out = line.slice();
  const slash = out.indexOf(0x2f);
  if (slash < 0) return out;
  const digit = (c: number | undefined) => c !== undefined && c >= 0x30 && c <= 0x39;
  let end = slash - 1;
  while (end > 0 && !digit(out[end])) end--;
  // the number and the spaces before it, up to three characters (string_replace_number_ending_at_es_si)
  const n = String(logDay(t));
  for (let k = 0; k < Math.max(3, n.length) && end - k > 0; k++) {
    const c = out[end - k];
    if (k >= n.length && !digit(c) && c !== 0x20) break;
    out[end - k] = k < n.length ? n.charCodeAt(n.length - 1 - k) : 0x20;
  }
  return [...out.slice(0, slash + 2), ...logTime(times, t)];
}
