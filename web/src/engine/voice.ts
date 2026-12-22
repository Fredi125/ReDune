/**
 * Phrase voices (CD v3.7): which VOC file the game plays for a line, and what
 * is in it. Ported from DNCDPRG.EXE (addresses in the Cryogenic listing
 * doc/DNCDPRG.lst).
 *
 * The name (create_voc_file_name_from_bx @0xA8BC, into DS:0x37DA):
 *
 *   P<s>\P<s><nnn><I|O><v>.VOC
 *
 *   s    the speaker, 'A' + character id, ids from 14 on (the Fremen troop
 *        leaders) all 'O' (load_voc_and_lipsync_data @0xA6CC clamps to 14):
 *        A Leto, B Jessica, C Thufir, D Duncan, E Gurney, F Stilgar, G Kynes,
 *        H Chani, I Harah, J the Baron, K Feyd, L the Emperor, M the
 *        Harkonnen captain, N the smuggler, O the Fremen
 *   nnn  three hex digits: the line's phrase number less the speaker's first
 *        phrase number (DS:0xD7F4, made at start-up by loc_0CFB9 from each
 *        character's first line), so every speaker counts from 001
 *   I|O  'I' inside a building with nobody come to talk to you (DS:6 = 0x80,
 *        room DS:4 ≠ 1, DS:0xEA ≤ 0), else 'O'; when that file isn't there
 *        the other letter is tried (@0xA74A: `xor byte [37E2h], 6`)
 *   v    none, or 'A' + n: n is the page of the line (each page after a
 *        0xFE break adds 0x1000 to [4780h], @0x94E8) or'ed with the line's
 *        variant DS:0x47E0
 *
 * The variant (format_interpolated_string @0x8944): a line whose byte 0 has
 * bit 4 (0x10) has recordings for some of the names or numbers it inserts
 * (loc_08A3B for strings, loc_08ACC for numbers, the first one that matches
 * picks), or else a random one of 4 (rand_masked 3 @0x89DD) at the end of
 * its first page. Other lines have none (loc_088AF clears DS:0x47E0).
 *
 * The file (open_pcm_voice_file @0xA90B, voc_get_lipsync_data @0xA83F): a
 * 26-byte header, then VOC blocks; a first block of type 5 holds the
 * lip-sync bytes (from its third byte, up to 0xFF), one per step of the
 * talking head. The step (audio_test_frequency @0xA87E) is FREQ.HSQ's
 * length / 32: the game times its own test sound and keeps 0x800/0x10000
 * of it.
 *
 * On the map screen the troop leaders' lines (loc_07C02 → loc_09719, the
 * occupation answers loc_07BBE) are DIALOGUE lines of character 15, voiced
 * like any other (loc_09EFD: folder PO); the prompt the leader's box shows
 * while you pick a destination (loc_080DF, COMMAND 0x54 / 0x55) is numbered
 * 0x10A past the string (@0x8110: [4780h] += 0x10A + DS:0xD810), so
 * PO15EI.VOC / PO15FI.VOC (`promptVoice`).
 *
 * Not here: a character telling you the narrator's lines (DS:0x47DC,
 * numbered from 0x3E8) and the narrator's COMMAND strings (folder PZ,
 * loc_0AB4F).
 */
import type { GameMemory } from "./memory";
import { DIALOGUE_DS } from "./memory";
import type { Line } from "./lines";
import { SUBSTITUTIONS, type Strings } from "./text";

/** loc_0CFB9 builds 17 bases, one per 8 DIALOGUE entries (characters 0–16). */
export const VOICE_BASES = 17;
/** Speakers past this (the troop leaders, 14 and 15) share folder 'O' and its base. */
export const LAST_SPEAKER = 14;
/** FREQ.HSQ: 28,224 samples at 22,222 Hz; the lip-sync step is 1/32 of it. */
export const DEFAULT_LIP_STEP_S = 28224 / 22222 / 32;

const s8 = (v: number) => ((v & 0xff) << 24) >> 24;

/** DS:0xD7F4: per character, its first line's phrase number − 1 (empty entries skipped). */
export function voiceBases(mem: GameMemory): number[] {
  const out: number[] = [];
  let bx = 0;
  while (bx < 0x110 && out.length < VOICE_BASES) {
    const k = bx >> 1;
    if (k >= 0x88) break;
    const si = mem.u16(DIALOGUE_DS + bx);
    if (!mem.has(si, 4)) break;
    // `cmp word [si], 0FFh` sign-extends: an entry with no lines (0xFFFF) is skipped
    if (mem.u16(si) === 0xffff) {
      bx += 2;
      continue;
    }
    out.push((((mem.u8(si + 2) << 8) | mem.u8(si + 3)) & 0x3ff) - 1);
    bx = (bx & 0xf0) + 0x10;
  }
  return out;
}

/** 'I' (inside, nobody visiting) or 'O' (@0xA8E1). */
export function voicePlace(mem: GameMemory): "I" | "O" {
  if (s8(mem.u8(0xea)) > 0) return "O";
  if (mem.u8(6) !== 0x80) return "O";
  if (mem.u8(4) === 1) return "O";
  return "I";
}

const hex3 = (n: number) => (n & 0xfff).toString(16).toUpperCase().padStart(3, "0");

/**
 * The files to try for page `page` (0 = the first) of a line said by
 * `speaker`, in the game's order, as paths of the game folder ("PA/PA001I.VOC").
 */
export function voiceNames(bases: readonly number[], speaker: number, phrase: number, place: "I" | "O", variant = 0, page = 0): string[] {
  const bl = Math.min(speaker, LAST_SPEAKER);
  const base = bases[bl];
  if (base === undefined || speaker < 0) return [];
  const n = (phrase & 0x3ff) - base;
  if (n <= 0 || n > 0xfff) return [];
  const s = String.fromCharCode(0x41 + bl);
  const v = (page | variant) & 0xff;
  const tail = v ? String.fromCharCode(0x41 + v) : "";
  const other = place === "I" ? "O" : "I";
  return [`P${s}/P${s}${hex3(n)}${place}${tail}.VOC`, `P${s}/P${s}${hex3(n)}${other}${tail}.VOC`];
}

/** Page breaks: codes 0xF0..0xFE at the top level of a phrase with more after them (as engine/text.ts shows them). */
export function phrasePages(raw: Uint8Array): number {
  let pages = 1;
  let i = 0;
  while (i < raw.length) {
    const b = raw[i++];
    if (b < 0x80) continue;
    if (b >= 0xf0) {
      if (b === 0xff) break;
      if (i < raw.length && raw[i] !== 0xff) pages++;
      continue;
    }
    if (b >= 0xd0) i += b === 0xd0 ? 2 : b === 0xd1 ? 4 : 1;
    else if (b >= 0xa0) continue;
    else if (b >= 0x90) i++;
    else if (b === 0x80) i += 2;
  }
  return pages;
}

function stringBytes(id: number, s: Strings): Uint8Array | null {
  const n = id - 1;
  if (n < 0) return null;
  const table = n & 0x800 ? s.phrase : s.command;
  return table?.entries[n & 0x7ff]?.raw ?? null;
}

/**
 * DS:0x47E0 for a line (`byte0` its first byte): walks the first page as
 * format_interpolated_string does. `random` gives 0..3 (rand_masked 3).
 */
export function voiceVariant(raw: Uint8Array, mem: GameMemory | null, s: Strings, byte0: number, random: () => number = () => Math.floor(Math.random() * 4)): number {
  if (!(byte0 & 0x10)) return 0;
  const action = byte0 & 0x0f;
  let pending = true;
  let variant = 0;
  const set = (al: number) => {
    variant = al & 0xff;
    pending = false;
  };
  // loc_08A3B: a string is inserted (token = the code byte, [477Fh])
  const onString = (token: number, id: number) => {
    if (!pending) return;
    if (token === 0x8b) return set(id - 0x108);
    if (token === 0x84) {
      let a = (id - 0x48) & 0xffff;
      if (a === 0) return set(0);
      a = (a - 1) & 0xffff;
      if ((a & 0xff) < 3) return set(a);
      a = (a + 0x31) & 0xffff;
      if (a < 0x0c) set(a);
      return;
    }
    if (token === 0x83 || token === 0x8c) {
      const a = (id - 0xe8) & 0xff;
      if (a < 7) set(a);
      return;
    }
    if (token >= 0x86 && token <= 0x88) {
      if (action !== 1) return;
      const a = (id - 0xd1) & 0xff;
      if (a < 7) set(a);
      return;
    }
    if (token === 0x85) {
      if (action !== 1) return;
      return set(id === 0x74 ? 1 : 0);
    }
    if (token === 0x89) {
      const a = (id - 0xda) & 0xff;
      if (a < 8) set(a);
    }
  };
  // loc_08ACC: a number is printed (from DS:addr)
  const onNumber = (addr: number, value: number) => {
    if (!pending) return;
    if (addr === 0xcf) {
      const al = value & 0xff;
      return set(al <= 8 ? al : 8);
    }
    if (addr === 0x55 || addr === 0x61) {
      const al = (value - 1) & 0xff;
      return set(al <= 4 ? al : 4);
    }
    if (addr === 0x44) {
      if (action !== 1) return;
      const al = (value - 1) & 0xff;
      set(al <= 8 ? al : 8);
    }
  };
  const walk = (bytes: Uint8Array, depth: number): void => {
    let i = 0;
    if (!depth) while (i < bytes.length && bytes[i] === 0x20) i++;
    while (i < bytes.length && pending) {
      const b = bytes[i++];
      if (b < 0x80) continue;
      if (b >= 0xf0) return;
      if (b >= 0xd0) {
        i += b === 0xd0 ? 2 : b === 0xd1 ? 4 : 1;
        continue;
      }
      if (b >= 0xa0) continue;
      if (b >= 0x90) {
        const a = bytes[i++] ?? 0;
        const v = mem && mem.has(a, 2) ? (b === 0x92 ? mem.u16(a) : mem.u8(a)) : 0;
        onNumber(a, v);
        continue;
      }
      let id: number;
      if (b === 0x80) {
        id = ((bytes[i] ?? 0) << 8) | (bytes[i + 1] ?? 0);
        i += 2;
      } else id = mem ? mem.u16(SUBSTITUTIONS + 2 * (b & 0x0f)) : 0;
      onString(b, id);
      const inner = depth < 4 ? stringBytes(id, s) : null;
      if (inner) walk(inner, depth + 1);
    }
  };
  walk(raw, 0);
  // loc_089C1: the end of the first page, nothing picked: one of 4 at random
  if (pending) set(random() & 3);
  return variant;
}

/** The troop leaders' speaker: character 15, its voices in folder PO (load_voc_and_lipsync_data clamps to 14). */
export const TROOP_LEADER_SPEAKER = 0x0f;
/** @0x8110: a COMMAND string the leader says on the map is numbered this far past it. */
export const PROMPT_VOICE_OFFSET = 0x10a;

/**
 * loc_080DF: the voice of COMMAND string `str` said by the troop leader in
 * his box on the map: loc_088AF sets [4780h] to the string and the variant
 * to 0, @0x8110 adds 0x10A and DS:0xD810 (the 'O' speakers' base), and
 * loc_09EFD plays it for speaker [47C4h] (the leader). One page.
 */
export function promptVoice(mem: GameMemory, str: number, bases = voiceBases(mem)): LineVoice | null {
  const base = bases[LAST_SPEAKER];
  if (base === undefined || str <= 0) return null;
  const phrase = (str + PROMPT_VOICE_OFFSET + base) & 0xffff;
  const names = voiceNames(bases, TROOP_LEADER_SPEAKER, phrase, voicePlace(mem));
  return names.length ? { speaker: TROOP_LEADER_SPEAKER, phrase, variant: 0, pages: [names] } : null;
}

/**
 * The narrator (loc_0AB4F: speaker 0x19, always "indoors"): what he says has
 * a number of its own. Our gamedata lists 105 files, PZ/PZ001I … PZ/PZ372I.
 */
export const NARRATOR = {
  /** VIEW NEW MESSAGES / Messages already seen (loc_02841), leaving them (@0x29D4) */
  newMessages: 0x2a,
  oldMessages: 0x2b,
  messagesDone: 0x29,
  /** the communication room takes a call (@0x2619: the Emperor's) */
  call: 0x27,
  /** the flying map opens (@0x433D) */
  destination: 0x2bc,
} as const;
/** loc_0290B @0x2964: a message opened: whose it is */
export const messageNarrator = (sender: number): number => 0x1a + sender;
/** loc_0456C: where you're going: a place by its two name codes, a way by its eighth of the circle (null: some other way, 0x2BB) */
export const placeNarrator = (region: number, subregion: number): number => NARRATOR.destination + ((((region - 1) << 4) | subregion) & 0xff);
export const wayNarrator = (eighth: number | null): number => (eighth === null ? 0x2bb : 0x2ac + (eighth & 7));
/** The file of what the narrator says, as `GameAudio.voice` wants it. */
export const narratorPages = (n: number): string[][] => [[`PZ/PZ${n.toString(16).toUpperCase().padStart(3, "0")}I.VOC`]];

/** A line's voice, page by page: the files to try for each. */
export interface LineVoice {
  speaker: number;
  phrase: number;
  variant: number;
  pages: string[][];
}

/** The voice of a DIALOGUE line just said (its text formatted from `raw`, the phrase's bytes). */
export function lineVoice(mem: GameMemory, line: Pick<Line, "id" | "phrase" | "bytes">, raw: Uint8Array | null, s: Strings, bases = voiceBases(mem), random?: () => number): LineVoice | null {
  if (line.id < 0 || line.id >= 0x10 || !line.phrase) return null;
  const place = voicePlace(mem);
  const variant = raw ? voiceVariant(raw, mem, s, line.bytes[0], random) : 0;
  const n = raw ? phrasePages(raw) : 1;
  const pages: string[][] = [];
  for (let p = 0; p < n; p++) {
    const names = voiceNames(bases, line.id, line.phrase, place, variant, p);
    if (!names.length) return null;
    pages.push(names);
  }
  return { speaker: line.id, phrase: line.phrase, variant, pages };
}

/** A voice file's sound and lip-sync bytes. */
export interface VoiceFile {
  sampleRate: number;
  /** 8-bit unsigned PCM */
  samples: Uint8Array;
  /** one byte per lip-sync step (0xFF end left off), or null */
  lips: Uint8Array | null;
  seconds: number;
}

/**
 * Read a voice (or any of the game's VOC files): the header is skipped as
 * the game does (its own 26 bytes, whatever their text: FREQ.HSQ's says
 * "Sample test to calc freq"), then the blocks. 8-bit PCM (codec 0) only;
 * silences (type 3) are kept.
 */
export function readVoiceFile(data: Uint8Array): VoiceFile | null {
  if (data.length < 0x1b) return null;
  const magic = String.fromCharCode(...data.subarray(0, 19)) === "Creative Voice File";
  let pos = magic ? data[20] | (data[21] << 8) : 0x1a;
  if (pos < 0x1a || pos >= data.length) pos = 0x1a;
  let lips: Uint8Array | null = null;
  const parts: Uint8Array[] = [];
  let total = 0;
  let sampleRate = 0;
  let first = true;
  while (pos + 4 <= data.length) {
    const type = data[pos];
    if (type === 0) break;
    const size = data[pos + 1] | (data[pos + 2] << 8) | (data[pos + 3] << 16);
    const body = pos + 4;
    const end = Math.min(data.length, body + size);
    if (type === 5 && first && size >= 2) {
      // voc_get_lipsync_data: the bytes from the block's third one, up to 0xFF
      let e = body + 2;
      while (e < end && data[e] !== 0xff) e++;
      lips = data.slice(body + 2, e);
    } else if (type === 1 && size >= 2) {
      if (!sampleRate) sampleRate = Math.floor(1000000 / (256 - data[body]));
      if (data[body + 1] === 0) {
        const pcm = data.subarray(body + 2, end);
        parts.push(pcm);
        total += pcm.length;
      }
    } else if (type === 2) {
      const pcm = data.subarray(body, end);
      parts.push(pcm);
      total += pcm.length;
    } else if (type === 3 && size >= 3) {
      const n = (data[body] | (data[body + 1] << 8)) + 1;
      if (!sampleRate) sampleRate = Math.floor(1000000 / (256 - data[body + 2]));
      parts.push(new Uint8Array(n).fill(0x80));
      total += n;
    }
    first = false;
    pos = body + size;
  }
  if (!total || !sampleRate) return lips ? { sampleRate: 22222, samples: new Uint8Array(0), lips, seconds: 0 } : null;
  const samples = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    samples.set(p, o);
    o += p.length;
  }
  return { sampleRate, samples, lips, seconds: total / sampleRate };
}

/** The lip-sync step from FREQ.HSQ (decompressed): its length / 32, in seconds. */
export function lipStep(freq: Uint8Array | null): number {
  const v = freq ? readVoiceFile(freq) : null;
  return v && v.seconds > 0 ? v.seconds / 32 : DEFAULT_LIP_STEP_S;
}

/** The lip-sync value `t` seconds into a voice (null past its end or with no lip data). */
export function lipAt(lips: Uint8Array | null, t: number, step = DEFAULT_LIP_STEP_S): number | null {
  if (!lips || t < 0) return null;
  const k = Math.floor(t / step);
  return k < lips.length ? lips[k] : null;
}
