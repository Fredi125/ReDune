/**
 * The troop leaders' voices on the map screen (engine/voice.ts): each line
 * the leader says in his box (loc_07C02 → loc_09719 then loc_09EFD; his
 * answers about an occupation, loc_07BBE) and the prompt while you pick a
 * destination (loc_080DF, PO15EI / PO15FI.VOC) is spoken, and his mouth
 * in the box follows the voice like a close-up's (useLineVoice.ts).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type { GameAudio, VoiceTrack } from "../audio/gameAudio";
import type { Line } from "../engine/lines";
import type { GameMemory } from "../engine/memory";
import { characterLook } from "../engine/scene";
import { lineVoice, promptVoice, TROOP_LEADER_SPEAKER, voiceBases, type LineVoice } from "../engine/voice";
import { portraitOf } from "../game/hdPrompts";
import { type CloseUpImage, closeUpImage, type CloseUps, talkingFrames } from "./PlayScreen";
import { type PhraseOf, voiceMouth } from "./useLineVoice";

export interface MapVoiceInput {
  /** what the leader says in his box now (a new object is a new line) */
  line: Line | null;
  /** the COMMAND string the box asks (MOVE TROOP's destination) */
  prompt: number | null;
}

/**
 * Speak the leader's lines and prompts as they come. Returns the voice
 * playing (null when he's quiet). `on` false (another screen) stops it.
 */
export function useMapVoice(audio: GameAudio | undefined, mem: GameMemory, on: boolean, say: MapVoiceInput, phraseOf: PhraseOf | undefined): VoiceTrack | null {
  const bases = useMemo(() => voiceBases(mem), [mem]);
  const [track, setTrack] = useState<VoiceTrack | null>(null);
  const gen = useRef(0);
  const phrase = useRef(phraseOf);
  phrase.current = phraseOf;
  const speak = (v: LineVoice | null) => {
    if (!audio) return;
    const g = ++gen.current;
    if (!v) {
      audio.stopVoice();
      setTrack(null);
      return;
    }
    audio.voice(v.pages).then((t) => {
      if (g === gen.current) setTrack(t);
    });
  };
  const line = on ? say.line : null;
  const prompt = on ? say.prompt : null;
  // the prompt first: given up, its voice stops (a new line in the same change speaks next)
  const lastPrompt = useRef<number | null>(null);
  useEffect(() => {
    if (prompt === lastPrompt.current) return;
    const was = lastPrompt.current;
    lastPrompt.current = prompt;
    if (prompt) speak(promptVoice(mem, prompt, bases));
    else if (was) speak(null);
  }, [prompt, mem, bases]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastLine = useRef<Line | null>(null);
  useEffect(() => {
    if (line === lastLine.current) return;
    lastLine.current = line;
    if (!line) {
      // the contact cut (loc_07B8C: lip_sync_stop) or the map left
      if (!prompt) speak(null);
      return;
    }
    if (!line.text || line.id !== TROOP_LEADER_SPEAKER) return;
    const p = phrase.current?.(line);
    speak(p ? lineVoice(mem, line, p.raw, p.strings, bases) : null);
  }, [line, mem, bases]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => audio?.stopVoice(), [audio]);
  return on ? track : null;
}

/** The troop leader's close-up (character 15): at rest and its talking frames, for his box. */
export function useLeaderFrames(closeUps: CloseUps | undefined, mem: GameMemory, on: boolean): CloseUpImage[] | null {
  const [frames, setFrames] = useState<CloseUpImage[] | null>(null);
  useEffect(() => {
    if (!on || !closeUps) return;
    const name = portraitOf(characterLook(mem, TROOP_LEADER_SPEAKER).look);
    if (!name) return;
    let live = true;
    closeUps.get(name).then((c) => {
      if (live) setFrames(c ? talkingFrames(c.portrait).map((f) => closeUpImage(c, f)) : null);
    });
    return () => {
      live = false;
    };
  }, [closeUps, mem, on]);
  return frames;
}

/**
 * The talking frame to show while `track` speaks (-1 at rest), stepped
 * every 40 ms; `changed` is called when it moves.
 */
export function useVoiceMouth(track: VoiceTrack | null, frames: number, changed: () => void): number {
  const [mouth, setMouth] = useState(-1);
  const cb = useRef(changed);
  cb.current = changed;
  useEffect(() => {
    if (!track) {
      setMouth(-1);
      cb.current();
      return;
    }
    let at: { frame: number; lip: number | null } | null = { frame: -1, lip: null };
    let shown = -2;
    const tick = () => {
      at = voiceMouth(track, performance.now(), frames, at);
      const f = at ? at.frame : -1;
      if (f !== shown) {
        shown = f;
        setMouth(f);
        cb.current();
      }
      if (!at) window.clearInterval(t);
    };
    const t = window.setInterval(tick, 40);
    return () => window.clearInterval(t);
  }, [track, frames]);
  return mouth;
}
