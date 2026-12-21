/**
 * Turning a phrase into what the game prints (format_interpolated_string
 * @0x8944). Bytes below 0x80 are text; the others are codes:
 *
 *   0x80 hi lo    insert string number hi·256+lo
 *   0x81..0x8F    insert the string number in the word at DS:0x11EB + 2·(code & 15)
 *                 (the game keeps the names of the moment there: 0x81/0x82 the
 *                 location's two name parts, 0x8B the player's name, …)
 *   0x90..0x9F a  print the number at DS:a in decimal (a word for 0x92, else a byte)
 *   0xA0..0xCF    formatting for the font, kept but not printed here
 *   0xD0..0xEF    the same with arguments (0xD0: 2 bytes, 0xD1: 4, others 1)
 *   0xF0..0xFF    end of the string (or of an inserted one); in the line
 *                 itself 0xFE is a page break: the rest shows after a click
 *                 (the position is kept in [47B6h], @0x89C1), here a space
 *
 * String numbers count from 1 (get_phrase_or_command_string_si @0xCF70): with
 * bit 0x800 set it's a PHRASE string, otherwise a COMMAND<lang>.HSQ one.
 */
import type { GameMemory } from "./memory";

export interface Strings {
  /** COMMAND<lang>.HSQ strings */
  command?: { entries: { raw: Uint8Array }[] } | null;
  /** the PHRASE file in use */
  phrase?: { entries: { raw: Uint8Array }[] } | null;
  /**
   * Strings whose number the game rewrote in place
   * (string_replace_number_ending_at_es_si @0xE2E3: the 3 places ending with
   * the string's first number), by string number: COMMAND 0x73 "for 12 days"
   * gets a troop's days at its job (loc_032C7).
   */
  numbers?: ReadonlyMap<number, number>;
}

export const SUBSTITUTIONS = 0x11eb;

function stringBytes(id: number, s: Strings): Uint8Array | null {
  const n = id - 1;
  if (n < 0) return null;
  const table = n & 0x800 ? s.phrase : s.command;
  const raw = table?.entries[n & 0x7ff]?.raw ?? null;
  const v = s.numbers?.get(id);
  return raw && v !== undefined ? withNumber(raw, v) : raw;
}

/** A copy of `raw` with the 3 places ending with its first number set to `v` (999 at most, leading zeros as spaces). */
export function withNumber(raw: Uint8Array, v: number): Uint8Array {
  const out = raw.slice();
  const digit = (b: number) => b >= 0x30 && b <= 0x39;
  let i = 0;
  while (i < out.length && !digit(out[i])) i++;
  while (i < out.length && digit(out[i])) i++;
  v = Math.max(0, Math.min(999, Math.floor(v)));
  const h = Math.floor(v / 100);
  const t = Math.floor(v / 10) % 10;
  const blankH = h === 0;
  const put = (k: number, c: number) => {
    if (k >= 0 && k < out.length) out[k] = c;
  };
  put(i - 3, blankH ? 0x20 : 0x30 + h);
  put(i - 2, blankH && t === 0 ? 0x20 : 0x30 + t);
  put(i - 1, 0x30 + (v % 10));
  return out;
}

/**
 * The strings the game rewrote in this memory image (string_replace_number_ending_at_es_si
 * writes into the string itself, so the number stays until the next rewrite):
 * a text made without its own `numbers` uses these.
 */
const rewritten = new WeakMap<GameMemory, Map<number, number>>();
export function rewrittenStrings(mem: GameMemory): Map<number, number> {
  let m = rewritten.get(mem);
  if (!m) rewritten.set(mem, (m = new Map()));
  return m;
}

/** The text of a game string with its codes filled in from the game's memory. */
export function formatString(raw: Uint8Array, mem: GameMemory | null, s: Strings, depth = 0): string {
  if (!s.numbers && mem) {
    const r = rewritten.get(mem);
    if (r?.size) s = { ...s, numbers: r };
  }
  let out = "";
  let i = 0;
  // Leading spaces of the line itself are skipped (@0x894B).
  if (!depth) while (i < raw.length && raw[i] === 0x20) i++;
  while (i < raw.length) {
    const b = raw[i++];
    if (b < 0x80) {
      out += String.fromCharCode(b);
      continue;
    }
    if (b >= 0xf0) {
      if (!depth && b !== 0xff && i < raw.length) {
        out += " ";
        while (i < raw.length && raw[i] === 0x20) i++;
        continue;
      }
      break;
    }
    if (b >= 0xd0) {
      i += b === 0xd0 ? 2 : b === 0xd1 ? 4 : 1;
      continue;
    }
    if (b >= 0xa0) continue;
    if (b >= 0x90) {
      const a = raw[i++] ?? 0;
      const v = mem && mem.has(a, 2) ? (b === 0x92 ? mem.u16(a) : mem.u8(a)) : null;
      out += v === null ? "#" : String(v);
      continue;
    }
    let id: number;
    if (b === 0x80) {
      id = ((raw[i] ?? 0) << 8) | (raw[i + 1] ?? 0);
      i += 2;
    } else id = mem ? mem.u16(SUBSTITUTIONS + 2 * (b & 0x0f)) : 0;
    const inner = depth < 4 ? stringBytes(id, s) : null;
    out += inner ? formatString(inner, mem, s, depth + 1) : "…";
  }
  return out;
}
