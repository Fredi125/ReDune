/**
 * Pure configuration for running the player's own Dune CD in DOSBox
 * (WebAssembly build from the `emulators` package, js-dos core).
 *
 * Kept free of DOM/emulator imports so it can be unit-tested in Node.
 */

/** SHA-256 of known DNCDPRG.EXE builds (Cryogenic's README lists v3.7's). */
export const KNOWN_EXE_HASHES: Record<string, string> = {
  "5f30aeb84d67cf2e053a83c09c2890f010f2e25ee877ebec58ea15c5b30cfff9": "Dune CD v3.7",
};

export const GAME_EXE = "DNCDPRG.EXE";
export const GAME_DAT = "DUNE.DAT";

/**
 * Sound arguments passed to DNCDPRG.EXE. The first token picks the music
 * driver by its 3-letter prefix (DN<prefix>.HSQ), the second the digital-sound
 * driver. "ADP330 SBP2227" is the line Cryogenic runs the game with; SB at
 * port 220 / IRQ 7 matches DOSBox's default Sound Blaster.
 */
export const SOUND_PRESETS: { id: string; label: string; args: string }[] = [
  { id: "adp", label: "AdLib / SB Pro FM music + digital sound (recommended)", args: "ADP330 SBP2227" },
  { id: "adl", label: "Plain AdLib (OPL2) music + digital sound (untested)", args: "ADL330 SBP2227" },
  { id: "custom", label: "Custom command line…", args: "" },
];

export type CyclesSetting = "auto" | "max" | number;

export interface DosboxOptions {
  /** Arguments after DNCDPRG.EXE. */
  args: string;
  cycles: CyclesSetting;
  /** Mixer sample rate; the audio output runs at this rate too. */
  rate?: number;
  /** Program to start (defaults to DNCDPRG.EXE). */
  exe?: string;
}

/** Characters that would let the command line escape into extra DOS commands. */
const UNSAFE_ARG = /[\r\n&|<>^%]/;

/** Validate a user-typed argument string; returns an error message or null. */
export function checkArgs(args: string): string | null {
  if (UNSAFE_ARG.test(args)) return "Use letters, digits and spaces only.";
  if (args.length > 100) return "Too long for a DOS command line.";
  return null;
}

/** Build the dosbox.conf for the game. */
export function buildDosboxConf(opts: DosboxOptions): string {
  const rate = opts.rate ?? 44100;
  const exe = opts.exe ?? GAME_EXE;
  const args = checkArgs(opts.args) ? "" : opts.args.trim();
  const cycles = typeof opts.cycles === "number" ? `fixed ${Math.round(opts.cycles)}` : opts.cycles;
  return [
    "[sdl]",
    "autolock=false",
    "usescancodes=true",
    "",
    "[dosbox]",
    "machine=svga_s3",
    "memsize=16",
    "",
    "[cpu]",
    "core=auto",
    "cputype=auto",
    `cycles=${cycles}`,
    "",
    "[mixer]",
    "nosound=false",
    `rate=${rate}`,
    "blocksize=1024",
    "prebuffer=20",
    "",
    "[render]",
    "frameskip=0",
    "aspect=false",
    "scaler=none",
    "",
    "[sblaster]",
    "sbtype=sb16",
    "sbbase=220",
    "irq=7",
    "dma=1",
    "hdma=5",
    "sbmixer=true",
    "oplmode=auto",
    "oplemu=default",
    `oplrate=${rate}`,
    "",
    "[speaker]",
    "pcspeaker=true",
    "",
    "[dos]",
    "xms=true",
    "ems=true",
    "umb=true",
    "",
    "[autoexec]",
    "@echo off",
    "mount c .",
    "c:",
    args ? `${exe} ${args}` : exe,
    "",
  ].join("\n");
}

/**
 * KeyboardEvent.code → DOSBox key code as the js-dos core expects
 * (GLFW key numbering: printable keys are their ASCII code, Esc = 256, …).
 */
export const KEY_CODES: Record<string, number> = (() => {
  const m: Record<string, number> = {
    Space: 32, Quote: 39, Comma: 44, Minus: 45, Period: 46, Slash: 47,
    Semicolon: 59, Equal: 61, BracketLeft: 91, Backslash: 92, BracketRight: 93, Backquote: 96,
    Escape: 256, Enter: 257, Tab: 258, Backspace: 259, Insert: 260, Delete: 261,
    ArrowRight: 262, ArrowLeft: 263, ArrowDown: 264, ArrowUp: 265,
    PageUp: 266, PageDown: 267, Home: 268, End: 269,
    CapsLock: 280, ScrollLock: 281, NumLock: 282, PrintScreen: 283, Pause: 284,
    NumpadDecimal: 330, NumpadDivide: 331, NumpadMultiply: 332, NumpadSubtract: 333,
    NumpadAdd: 334, NumpadEnter: 335, NumpadEqual: 336,
    ShiftLeft: 340, ControlLeft: 341, AltLeft: 342,
    ShiftRight: 344, ControlRight: 345, AltRight: 346,
  };
  for (let i = 0; i < 26; i++) m["Key" + String.fromCharCode(65 + i)] = 65 + i;
  for (let i = 0; i < 10; i++) {
    m["Digit" + i] = 48 + i;
    m["Numpad" + i] = 320 + i;
  }
  for (let i = 1; i <= 12; i++) m["F" + i] = 289 + i;
  return m;
})();

/** DOM MouseEvent.button → DOSBox button (0 left, 1 right, 2 middle). */
export function mouseButton(domButton: number): number {
  return domButton === 2 ? 1 : domButton === 1 ? 2 : 0;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Map a pointer position (relative to the canvas) to the emulator's
 * normalized 0..1 mouse coordinates inside the displayed picture.
 */
export function pointerToDos(px: number, py: number, view: Rect): { x: number; y: number } {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return { x: clamp((px - view.x) / view.w), y: clamp((py - view.y) / view.h) };
}

export type AspectMode = "4:3" | "square";

/**
 * Largest picture rect for a w×h frame inside a cw×ch area. "4:3" shows the
 * 320×200 mode the way a CRT did (taller pixels); "square" keeps pixels square.
 * `integer` snaps the scale down to a whole multiple of the frame height.
 */
export function fitRect(w: number, h: number, cw: number, ch: number, aspect: AspectMode, integer = false): Rect {
  const ar = aspect === "4:3" ? 4 / 3 : w / h;
  let dh = Math.min(ch, cw / ar);
  if (integer && dh >= h) dh = Math.floor(dh / h) * h;
  const dw = dh * ar;
  return { x: Math.round((cw - dw) / 2), y: Math.round((ch - dh) / 2), w: Math.round(dw), h: Math.round(dh) };
}
