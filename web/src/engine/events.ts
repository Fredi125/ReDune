/**
 * What happens in a room around a step, ported from DNCDPRG.EXE (CD v3.7;
 * addresses in the Cryogenic listing doc/DNCDPRG.lst).
 *
 * Leaving: ui_click_move_room (@0x3F27) sets DS:0x0C to the room you head
 * for, DS:0x23 = 1 and the answer to "yes", then loc_036D3 lets the first
 * character in the room with something to say about it speak (entry
 * id*8+4, loc_03520 @0x3520). If their line answers no ("Where are you
 * going so fast? I have to talk to you!", "DON'T USE THIS DOOR!") you stay,
 * and the conversation goes on.
 *
 * Arriving: once the room is drawn, loc_035AD (@0x35AD) sets DS:0x1A = 1 and
 * does the same with DS:0x23 = 5: the first character with a line for it
 * greets you, then talks.
 */
import type { ConditFile } from "../codecs/condit";
import type { Dir } from "../codecs/roomGraph";
import { DIALOGUE_ENTRIES, type Line, newTalkState, type TalkState } from "./lines";
import type { GameMemory } from "./memory";
import { type Format, makeCtx, sayFrom, Talk } from "./talk";
import { sendShipment, type Shipment } from "./emperor";
import { stopFollowing } from "./emperor";
import { setScene } from "./sceneQueue";
import { FINALE, VICTORY_STAGE } from "./scenes";
import { type Autosave, beginWalk, CHARACTER_COUNT, CHARACTER_SIZE, CHARACTERS, finishWalk } from "./world";

export interface RoomEvent {
  /** who spoke */
  id: number;
  line: Line;
  /** the conversation it opens (null when a scripted scene took over) */
  talk: Talk | null;
}

/**
 * The first character where the player is (in record order, followers too:
 * loc_036EE) whose entry id*8+4 has a line for the moment says it.
 */
export function roomEvent(cf: ConditFile, mem: GameMemory, format?: Format, state: TalkState = newTalkState()): RoomEvent | null {
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  for (let i = 0; i < CHARACTER_COUNT; i++) {
    const si = CHARACTERS + CHARACTER_SIZE * i;
    if (mem.u16(si) !== dx || mem.u16(si + 2) !== bx) continue;
    const id = mem.u8(si + 0x0e);
    if (id * 8 + 4 >= DIALOGUE_ENTRIES) continue;
    const ctx = makeCtx(cf, mem, format, state);
    const line = sayFrom(ctx, id, id * 8 + 4, true);
    if (!line) continue;
    // loc_03542: they've told you their news; then, unless a scene started, the talk (loc_093DF)
    dropNewsOf(mem, id, mem.u16(0x114e));
    mem.set8(0xe7, 0);
    const talk = state.scene || mem.u8(0x23) >= 0x64 ? null : new Talk(cf, mem, id, { format, state });
    return { id, line, talk };
  }
  return null;
}

/** loc_02A51 @0x2A51: drop the news a character had for you (the troop leader's only for this location). */
function dropNewsOf(mem: GameMemory, id: number, location: number): void {
  const n = mem.u8(0x1190);
  if (!n) return;
  const keep: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const ax = mem.u16(0x1191 + 4 * i);
    const di = mem.u16(0x1193 + 4 * i);
    if (ax >> 8 === id && (id !== 0x0f || di === location)) continue;
    keep.push([ax, di]);
  }
  if (keep.length === n) return;
  mem.set8(0x1190, keep.length);
  keep.forEach(([ax, di], i) => {
    mem.set16(0x1191 + 4 * i, ax);
    mem.set16(0x1193 + 4 * i, di);
  });
  mem.set16(0x1191 + 4 * keep.length, 0);
  mem.set16(0x1193 + 4 * keep.length, 0);
}

export interface WalkResult {
  moved: boolean;
  /** someone spoke as you tried to leave */
  leave: RoomEvent | null;
  /** someone greeted you in the new room */
  arrive: RoomEvent | null;
  /** the spice that left for the Emperor as you walked into the communication room with Duncan (loc_02566) */
  shipment?: Shipment | null;
}

/** @0x4072: into the great room of the Harkonnens' palace (DS:4 = 0x3002): the end of the story (loc_16FC). */
export function finaleBegins(mem: GameMemory): boolean {
  if (mem.u16(4) !== 0x3002 || (mem.u16(6) & 0xff) !== 0x80) return false;
  mem.set8(0x2a, VICTORY_STAGE);
  setScene(mem, FINALE);
  return true;
}

/**
 * loc_040D5 @0x40D5: as you leave by ornithopter or worm: DS:0x23 = 7, the
 * first character there with a line for it speaks, and those who only came
 * along for now (+0x0F: 0x40 | 2) stay behind.
 */
export function departure(cf: ConditFile, mem: GameMemory, format?: Format): RoomEvent | null {
  mem.set8(0x23, 7);
  const e = roomEvent(cf, mem, format);
  mem.set8(0x23, 0);
  const dx = mem.u16(4);
  const bx = mem.u16(6);
  for (let k = 0; k < CHARACTER_COUNT; k++) {
    const si = CHARACTERS + CHARACTER_SIZE * k;
    if (mem.u16(si) === dx && mem.u16(si + 2) === bx) stopFollowing(mem, mem.u8(si + 0x0e));
  }
  return e;
}

/** A step through an exit, with the characters' say on leaving and arriving. */
export function tryWalk(cf: ConditFile, mem: GameMemory, dir: Dir, format?: Format, autosave?: Autosave): WalkResult | null {
  const room = beginWalk(mem, dir, autosave);
  if (room === null) return null;
  mem.set8(0x23, 1);
  const state = newTalkState();
  const leave = roomEvent(cf, mem, format, state);
  // loc_036D3 ends with DS:0x23 = 0; only a yes lets you go (loc_0A1E2 @0xA1E2)
  mem.set8(0x23, 0);
  if (state.answer !== 0xff) return { moved: false, leave, arrive: null };
  finishWalk(mem, room);
  mem.set8(0x1a, 1);
  if (finaleBegins(mem)) return { moved: true, leave, arrive: null };
  // loc_035AD @0x35C4: the shipment leaves before anyone speaks
  const shipment = sendShipment(makeCtx(cf, mem, format));
  const arrive = roomEvent(cf, mem, format);
  return { moved: true, leave, arrive, shipment };
}
