/**
 * Which song plays, and the sound effects: the game's own rules.
 *
 * Songs are resources 0xA5–0xAE (song n = resource n + 0xA4, `play_music`
 * @0xAD95), sounds are resources 0xAF–0xB8 (sound n = resource n + 0xAE,
 * `audio_start_voc` @0xAB15). With the AdLib driver (ADP330, the line the
 * game is started with) a song is `<NAME>.HSQ`.
 *
 * The music follows a "situation" (loc_0AA96, checked in this order):
 *
 *   scripted scene (DS:0x4774)  GameStage 0x48 → 10, else 0
 *   game over (DS:0x46D9)       13
 *   the globe (DS:0xDD03)       1
 *   the map screen (DS:0xFB<0)  2
 *   the book (DS:0xC6)          3
 *   a visitor (DS:0xEA > 0)     4
 *   outside (DS:6 low ≠ 0x80, or room 1 = a place's outside view), by
 *   DS:0x11C9 & 3: on foot 5, ornithopter 6, worm 7
 *   a sietch (DS:5 < 0x20)      layout < 7 → 8, else 9; from GameStage 0x48 → 10
 *   the palace (DS:5 = 0x20)    room 3 → 10, else 11
 *   villages, fortresses        12
 *
 * and the table DS:0x375C gives each situation's song; bit 7 = "soft"
 * (loc_0AD5E): a different song fades out over 300 driver ticks (1.5 s,
 * loc_0ADBE) and the new one starts; without bit 7 the song playing is told
 * to stop at its end (driver SetTimerTickFlag) and the new one starts then.
 * A song otherwise loops for ever (the driver is opened with
 * DS:0x3810 & 1 = 0 in this mode, DNADP @0x066F restarts it).
 *
 * In the Mixer Panel's CD-style mode (DS:0x3810 bit 0) the songs play once
 * each from the playlist DS:0x37FA instead (loc_0ACE6), whatever happens.
 */
import type { GameMemory } from "./memory";

/** Song n (1–10) is resource 0xA4 + n. */
export const SONGS = ["", "SEKENCE", "WATER", "WORMSUIT", "WORMINTR", "WARSONG", "MORNING", "SIETCHM", "BAGDAD", "ARRAKIS", "CRYOMUS"] as const;
/** Sound n (1–10) is resource 0xAE + n. */
export const SOUNDS = ["", "SN1.HSQ", "SN2.HSQ", "SN3.HSQ", "SN4.HSQ", "SN5.VOC", "SN6.HSQ", "SN7.VOC", "SN8.VOC", "SN9.VOC", "SNA.HSQ"] as const;

/** DS:0x375C: the song of each situation; bit 7 = fade the playing song out. */
export const SITUATION_SONG = [0x82, 0x82, 0x01, 0x82, 0x84, 0x04, 0x85, 0x85, 0x87, 0x88, 0x86, 0x89, 0x83, 0x83] as const;
/** DS:0x37FA: the CD-style playlist. */
export const PLAYLIST = [9, 6, 8, 1, 4, 3, 7, 5, 2] as const;
/** loc_0ADBE: a soft change fades over 300 ticks of the 200.3 Hz driver timer. */
export const FADE_SECONDS = 300 / (1193182 / 0x1745);

export const SITUATION_NAMES = [
  "a scripted scene",
  "the globe",
  "the map",
  "the book",
  "someone came to talk to you",
  "outside, on foot",
  "flying",
  "riding a worm",
  "a sietch",
  "a sietch (layout 7 and up)",
  "morning",
  "the palace",
  "a village or fortress",
  "game over",
] as const;

/** Sound effects by the moment the game plays them (sound n, the file SOUNDS[n]). */
export const SFX = {
  /** a scripted scene starts (@0x2638) */
  scene: 1,
  /** a book page turns (@0xB031) */
  page: 2,
  /** the night attack (intro, @0x0B1E) */
  attack: 3,
  /** sietch room 4: water dripping, with the colour cycle (room_frame_task @0xC0B6) */
  drip: 4,
  /** a harvester mining (@0x4D45) */
  harvester: 5,
  /** an ornithopter takes off (@0x47F6) */
  takeOff: 6,
  /** an ornithopter lands (@0x4904) */
  landing: 7,
  /** the worm ride (GameStage 0x50, @0x4924) */
  wormRide: 8,
  /** the comm room's screen goes off (comm_fade_out_glow @0x277B) */
  commOff: 9,
  /** the comm room's screen comes on (@0x28BD) */
  commOn: 10,
} as const;
export type SfxName = keyof typeof SFX;
/** Sound n in words, for the Play tab's status line. */
export const SOUND_NAMES = ["", "scene", "book page", "night attack", "water dripping", "harvester", "take-off", "landing", "worm ride", "comm off", "comm on"] as const;

/** What's on screen that the game keeps outside its saved state. */
export interface MusicUi {
  /** DS:0x4774: a scripted scene is running */
  scene?: boolean;
  /** DS:0x46D9 */
  gameOver?: boolean;
  /** DS:0xDD03 */
  globe?: boolean;
  /** DS:0xFB bit 7: the map screen */
  map?: boolean;
  /** DS:0xC6: the book is open */
  book?: boolean;
  /** DS:0xEA > 0: a character came to you to talk (loc_02BF4) */
  visitor?: boolean;
}

/** loc_0AA96: the situation number (0–13). */
export function musicSituation(mem: GameMemory, ui: MusicUi = {}): number {
  if (ui.scene) return mem.u8(0x2a) === 0x48 ? 10 : 0;
  if (ui.gameOver) return 13;
  if (ui.globe) return 1;
  if (ui.map) return 2;
  if (ui.book) return 3;
  if (ui.visitor) return 4;
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  const room = dx & 0xff;
  const kind = dx >> 8;
  if ((bx & 0xff) !== 0x80 || room === 1) {
    const t = mem.u8(0x11c9) & 3;
    return t === 0 ? 5 : t === 1 ? 6 : 7;
  }
  if (kind < 0x20) {
    const n = kind < 7 ? 8 : 9;
    return mem.u8(0x2a) < 0x48 || bx & 1 ? n : 10;
  }
  if (kind > 0x20) return 12;
  return room === 3 ? 10 : 11;
}

export interface MusicChoice {
  situation: number;
  /** song 1–10 (0: no change) */
  song: number;
  /** fade the playing song out first (else let it finish) */
  soft: boolean;
  /** the song's file with the AdLib driver */
  file: string;
}

export function musicFor(mem: GameMemory, ui: MusicUi = {}): MusicChoice {
  const situation = musicSituation(mem, ui);
  const b = SITUATION_SONG[situation];
  const song = b & 0x3f;
  return { situation, song, soft: !!(b & 0x80), file: song ? `${SONGS[song]}.HSQ` : "" };
}

/** The song's file for a driver: .HSQ AdLib (and Sound Blaster), .AGD Tandy, .M32 Roland. */
export function songFile(song: number, ext: "HSQ" | "AGD" | "M32" = "HSQ"): string {
  return song >= 1 && song <= 10 ? `${SONGS[song]}.${ext}` : "";
}

/**
 * room_frame_task @0xC0B6: in sietch room 4 (DS:4 low = 4, kind < 0x20) the
 * colour cycle runs every 12 ticks and sound 4 drips when it comes round.
 */
export function dripsHere(mem: GameMemory): boolean {
  const dx = mem.u16(4);
  return (mem.u16(6) & 0xff) === 0x80 && (dx & 0xff) === 4 && dx >> 8 < 0x20;
}
