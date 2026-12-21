/**
 * The Play tab's phrase voices: each DIALOGUE line said is spoken from its
 * VOC file (engine/voice.ts finds the name, audio/gameAudio.ts plays it), and
 * the talking head's mouth follows the voice: it moves while the voice's
 * lip-sync bytes say it does, rests on a 0, and stops with the voice.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameAudio, VoiceTrack } from "../audio/gameAudio";
import type { Line } from "../engine/lines";
import type { GameMemory } from "../engine/memory";
import type { Strings } from "../engine/text";
import { lineVoice, lipAt, voiceBases } from "../engine/voice";

/** A log entry the hook looks at (PlayRuntime's `Said`). */
export interface VoicedEntry {
  text: string;
  line?: Line;
  you?: boolean;
}

export interface LineVoiceState {
  /** the log entry spoken (its index then) */
  i: number;
  text: string;
  track: VoiceTrack;
}

/** The phrase's bytes and the strings it inserts, for a line. */
export type PhraseOf = (l: Line) => { raw: Uint8Array | null; strings: Strings };

/**
 * Speak the newest line of `log` when it appears (a line said again is a new
 * entry: WHAT? replays its voice). Returns the voice playing, for the mouth.
 */
export function useLineVoice(audio: GameAudio, mem: GameMemory | null, log: readonly VoicedEntry[], phraseOf: PhraseOf): LineVoiceState | null {
  const bases = useMemo(() => (mem ? voiceBases(mem) : []), [mem]);
  const [state, setState] = useState<LineVoiceState | null>(null);
  const last = useRef<VoicedEntry | null>(null);
  const gen = useRef(0);
  const phrase = useRef(phraseOf);
  phrase.current = phraseOf;
  useEffect(() => {
    if (!log.length) {
      last.current = null;
      return;
    }
    const i = log.length - 1;
    const e = log[i];
    if (e === last.current) return;
    last.current = e;
    if (!mem || !e.line || e.you || !e.text) return;
    const { raw, strings } = phrase.current(e.line);
    const v = lineVoice(mem, e.line, raw, strings, bases);
    if (!v) return;
    // a later line (not a note after this one) takes over
    const g = ++gen.current;
    audio.voice(v.pages).then((track) => {
      if (g === gen.current) setState(track ? { i, text: e.text, track } : null);
    });
  }, [log, mem, audio, bases]);
  // a new conversation (the log emptied) or leaving the tab: the voice stops
  useEffect(() => {
    if (!log.length) audio.stopVoice();
  }, [log.length, audio]);
  useEffect(() => () => audio.stopVoice(), [audio]);
  return state;
}

/**
 * Where the mouth is at `now` (performance.now()) while `track` speaks: -1
 * at rest, else the talking frame to show. With lip-sync bytes the frame
 * steps on each change of the byte and rests on 0; without, the frames run
 * in turn (every 100 ms) for as long as the voice lasts. `prev` is the last
 * call's result, null after the voice ends.
 */
export function voiceMouth(track: VoiceTrack, now: number, frames: number, prev: { frame: number; lip: number | null } | null): { frame: number; lip: number | null } | null {
  const ms = now - track.startedAt;
  if (ms >= track.ms) return null;
  if (ms < 0) return { frame: -1, lip: null };
  const page = [...track.pages].reverse().find((p) => p.at <= ms) ?? track.pages[0];
  const t = (ms - page.at) / 1000;
  const n = Math.max(1, frames);
  if (!page.lips || !page.lips.length) return { frame: Math.floor(ms / 100) % n, lip: null };
  const lip = lipAt(page.lips, t, track.lipStep);
  if (lip === null || lip === 0) return { frame: -1, lip };
  if (prev && prev.lip === lip) return prev;
  return { frame: ((prev?.frame ?? -1) + 1) % n, lip };
}
