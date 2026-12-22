/**
 * The scripted scenes (DS:0x4774 while one plays), ported from DNCDPRG.EXE
 * (CD v3.7; addresses in the Cryogenic listing doc/DNCDPRG.lst): the family
 * council, the talk on the balcony, Stilgar meeting the Duke, the night with
 * Chani, Liet Kynes, the council of war, and the end of the game.
 *
 * loc_01771 @0x1771 starts one: [477Ah] = its script (bytes in CS), no cast
 * yet ([4778h] = 0), the room you're in kept ([4776h]), the voices of the
 * news silenced (loc_0B2B9). Then loc_01707 runs the script, an operation a
 * click ("Continue...", string 0xA2, menus DS:0x1FAE / 0x1FBA; " WHAT ? "
 * says the line again). An operation's byte is an offset into the table at
 * 0x1475:
 *
 *   0x00  room n who…   you're in palace room `room` (DS:4) and those
 *                       characters stand in its slots, first to last (0xFF:
 *                       nobody) → goes straight on
 *   0x02  id            that character says their next line for scenes
 *                       (dialogue entry id·8 + 7, each line once)
 *   0x04                the room again, without a close-up → straight on
 *   0x06  id            their face, saying nothing → straight on
 *   0x08                wait
 *   0x0A                the hours pass to 13 (night); two lovers in the room
 *                       (CHANKISS.HSQ 0)
 *   0x0C                the kiss (CHANKISS.HSQ 1 over the room zoomed in)
 *   0x0E  0x10          the prospectors' leader's line without his face, the
 *                       second time a frame round the map
 *   0x12  room n who…   as 0x00, dissolving, then Chani at sunset (0x14AC)
 *   0x14                THE END (FINAL.HSQ), see ui
 *   0x16                the cast, "in order of appearance", then the credits
 *   0xFF                the end of the scene (0x1736): back where you were
 */
import type { Ctx, Line } from "./lines";
import { sayFrom } from "./talk";
import { passHours } from "./hourly";
export { clearScene, pendingScene, setScene } from "./sceneQueue";

const LETO = 0;
const JESSICA = 1;
const THUFIR = 2;
const DUNCAN = 3;
const GURNEY = 4;
const STILGAR = 5;
const KYNES = 6;
const CHANI = 7;
const HARAH = 8;
const BARON = 9;
const FEYD = 0x0a;
const EMPEROR = 0x0b;
/** a troop leader; in a cast list nobody is 0xFF */
export const LEADER = 0x0f;
const _ = 0xff;

export type SceneOp =
  | { op: "room"; room: number; cast: readonly number[]; dissolve?: boolean }
  | { op: "say"; who: number }
  | { op: "clear" }
  | { op: "show"; who: number }
  | { op: "wait" }
  | { op: "night" }
  | { op: "kiss" }
  | { op: "voice"; map?: boolean }
  | { op: "theEnd" }
  | { op: "cast" };

const room = (n: number, ...cast: number[]): SceneOp => ({ op: "room", room: n, cast });
const say = (...who: number[]): SceneOp[] => who.map((w) => ({ op: "say", who: w }));
const show = (who: number): SceneOp => ({ op: "show", who });
const clear: SceneOp = { op: "clear" };
const wait: SceneOp = { op: "wait" };
const night: SceneOp = { op: "night" };
const kiss: SceneOp = { op: "kiss" };

/** The scripts by their address in CS. */
export const SCENES: Readonly<Record<number, { name: string; ops: readonly SceneOp[] }>> = {
  0x12f8: { name: "The prospectors' map", ops: [{ op: "voice" }, { op: "voice", map: true }] },
  0x1321: {
    name: "The communication room",
    ops: [
      room(8, _, _, _, _, _, _, _, LETO, JESSICA),
      wait,
      ...say(LETO, JESSICA),
      room(8, LETO, JESSICA, DUNCAN, _, GURNEY),
      wait,
      ...say(LETO, LETO, JESSICA),
      room(8, _, JESSICA, DUNCAN, _, GURNEY),
      show(LETO),
      wait,
      ...say(LETO),
    ],
  },
  0x134f: {
    name: "On the balcony",
    ops: [...say(JESSICA, LETO, JESSICA), clear, wait, ...say(LETO), room(5, LETO, JESSICA, DUNCAN, HARAH), wait, ...say(LETO, DUNCAN, LETO, HARAH), clear, wait, ...say(LETO, LETO)],
  },
  0x1370: {
    name: "Stilgar and the Duke",
    ops: [
      ...say(JESSICA),
      room(10, JESSICA, STILGAR, LETO),
      wait,
      ...say(STILGAR, STILGAR, LETO, STILGAR),
      clear,
      wait,
      ...say(STILGAR, JESSICA),
      room(10, JESSICA, STILGAR),
      show(LETO),
      wait,
      ...say(LETO),
    ],
  },
  0x1313: { name: "Chani", ops: [...say(CHANI), night, kiss, clear, ...say(CHANI), kiss, night, ...say(STILGAR, CHANI)] },
  0x12fb: { name: "Liet Kynes", ops: [room(2, STILGAR, CHANI, KYNES), wait, ...say(CHANI, KYNES, CHANI, STILGAR, KYNES), clear, wait, ...say(CHANI, KYNES)] },
  0x12db: {
    name: "The council of war",
    ops: [room(2, JESSICA, THUFIR, GURNEY, STILGAR, CHANI), ...say(THUFIR, JESSICA, THUFIR, CHANI, STILGAR), clear, wait, ...say(GURNEY, THUFIR, JESSICA, THUFIR)],
  },
  0x128f: {
    name: "The Emperor Paul Atreides",
    ops: [
      room(2, DUNCAN, JESSICA, CHANI, THUFIR, GURNEY, STILGAR, LEADER, LEADER, LEADER, LEADER, LEADER, LEADER, LEADER, FEYD, EMPEROR, BARON),
      wait,
      ...say(GURNEY),
      clear,
      wait,
      ...say(EMPEROR, DUNCAN, THUFIR, EMPEROR, THUFIR),
      clear,
      wait,
      ...say(STILGAR, BARON, CHANI, FEYD),
      clear,
      wait,
      ...say(STILGAR, EMPEROR, THUFIR, JESSICA),
      { op: "room", room: 2, cast: [DUNCAN, JESSICA, _, THUFIR, GURNEY, STILGAR, LEADER, LEADER, LEADER, LEADER, LEADER, LEADER, LEADER, FEYD, EMPEROR, BARON], dissolve: true },
      wait,
      { op: "theEnd" },
      { op: "cast" },
    ],
  },
};

export const FINALE = 0x128f;

/** loc_16FC: the stage once the war is won. */
export const VICTORY_STAGE = 0xc8;

/** What's on the screen in a scene. */
export interface SceneShot {
  picture: "room" | "night" | "kiss" | "sunset" | "theEnd" | "cast";
  /** the characters in the room's slots (null: whoever is there) */
  cast: readonly number[] | null;
  /** whose face shows, and what they say (null: nothing) */
  who: number | null;
  line: Line | null;
  /** only their words (the prospectors' leader) */
  voiceOnly: boolean;
  /** with the planet's map */
  map: boolean;
  /** this shot dissolves in */
  dissolve: boolean;
}

/** A scene being played: `next()` for each click. */
export class SceneRun {
  private at = 0;
  readonly ops: readonly SceneOp[];
  readonly name: string;
  shot: SceneShot = { picture: "room", cast: null, who: null, line: null, voiceOnly: false, map: false, dissolve: false };
  done = false;
  /** the hours the night took */
  hours = 0;
  private readonly home: number;

  constructor(
    readonly ctx: Ctx,
    readonly script: number,
  ) {
    const s = SCENES[script];
    this.ops = s?.ops ?? [];
    this.name = s?.name ?? "";
    this.home = ctx.mem.u8(4);
  }

  /** How far it is, for the page. */
  get progress(): { at: number; of: number } {
    return { at: this.at, of: this.ops.length };
  }

  /** loc_01707: on to the next thing to look at (or the end). */
  next(): SceneShot {
    const { mem } = this.ctx;
    this.shot = { ...this.shot, line: null, voiceOnly: false, map: false, dissolve: false };
    while (!this.done) {
      const op = this.ops[this.at++];
      if (!op) {
        // loc_01736: back in the room it began in
        mem.set8(4, this.home);
        this.shot = { picture: "room", cast: null, who: null, line: null, voiceOnly: false, map: false, dissolve: false };
        this.done = true;
        break;
      }
      switch (op.op) {
        case "room":
          mem.set8(4, op.room);
          this.shot = { ...this.shot, picture: "room", cast: op.cast, who: null, dissolve: this.shot.dissolve || !!op.dissolve };
          if (!op.dissolve) continue;
          // loc_01498: Chani before the sunset's colours
          this.shot = { ...this.shot, who: CHANI };
          return this.shot;
        case "clear":
          this.shot = { ...this.shot, picture: "room", who: null };
          continue;
        case "show":
          this.shot = { ...this.shot, picture: "room", who: op.who };
          continue;
        case "wait":
          return this.shot;
        case "say": {
          this.shot = { ...this.shot, picture: "room", who: op.who, line: sayFrom(this.ctx, op.who, op.who * 8 + 7, true, 0x80) };
          return this.shot;
        }
        case "voice":
          this.shot = { ...this.shot, picture: "room", who: LEADER, line: sayFrom(this.ctx, LEADER, LEADER * 8 + 7, true, 0x80), voiceOnly: true, map: !!op.map };
          return this.shot;
        case "night": {
          // loc_01422: an hour at a time until it's 13
          for (let guard = 0; guard < 16 && (mem.u16(2) & 15) < 13; guard++) {
            passHours(this.ctx, 1);
            this.hours++;
          }
          this.shot = { ...this.shot, picture: "night", who: null };
          return this.shot;
        }
        case "kiss":
          this.shot = { ...this.shot, picture: "kiss", who: null };
          return this.shot;
        case "theEnd":
          this.shot = { ...this.shot, picture: "theEnd", who: null, cast: null };
          return this.shot;
        case "cast":
          this.shot = { ...this.shot, picture: "cast", who: null, cast: null };
          return this.shot;
      }
    }
    return this.shot;
  }
}
