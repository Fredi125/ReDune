/**
 * The Emperor's spice shipments and the communication room's messages,
 * ported from DNCDPRG.EXE (CD v3.7; addresses in the Cryogenic listing).
 *
 * The variables:
 *
 *   DS:0xBF   flags: 0x80 the shipments run, 0x10 a demand waits, 0x20 its
 *             message was read, 0x40 the last shipment was more than asked,
 *             0x08 one was less, 0x01 Duncan reported the answer
 *   DS:0xBE   his mood: 128 · sent / asked (1–255; 0 = furious)
 *   DS:0xBC   what he asks (tens of kilograms)
 *   DS:0xC0   what Duncan will send (his choice, loc_024EE)
 *   DS:0xC3   how many demands so far
 *   DS:0x118D the day of the next demand (the day = DS:2 >> 4, @0x1AC5)
 *   DS:0xCF   days left until then (shown in his line "in Ï days")
 *   DS:0x11BB how often he was fooled (the second time ends the game)
 *   DS:0x1158 0xFFFF while Duncan's choice waits to be sent
 *
 * Hour 3 (loc_020A4): on the day, a new demand (loc_020D2: (n · 150 + 100)
 * · (224…287) / 256, more when he's unhappy) and his message; while it
 * waits, reminders on the days after (loc_02131: lines 4–6, fewer the
 * worse his mood), then the end (loc_0215F: DS:0x46D9 = 7).
 *
 * The shipment leaves when you walk into the communication room with
 * Duncan there (loc_035AD → loc_02566): the spice goes, his mood is the
 * share sent and the next demand comes 4–7 days later (+ 0–3 later on).
 *
 * The shipments start (loc_01071) in chapter 0x14 once Paul waits alone in
 * the desert (the idle task loc_02B2A → loc_02BA1): GameStage 0x15, Gurney
 * at the palace, the first demand that day, the news switched on.
 */
import { CHARACTER_NAMES } from "../codecs/constants";
import { endGame } from "./ending";
import { characterRecord, type Ctx, type Line } from "./lines";
import type { GameMemory } from "./memory";
import { random } from "./random";
import { addMessage, addNews, bookMessage } from "./story";
import { sayFrom, stamp } from "./talk";

export const EMPEROR = 0x0b;
const DUNCAN = 3;

const kg = (v: number) => `${(v * 10).toLocaleString("en")} kg`;
const hex = (n: number, w = 2) => "0x" + n.toString(16).toUpperCase().padStart(w, "0");
/** get_ingame_day_q @0x1AC5 */
export const gameDay = (mem: GameMemory) => mem.u16(2) >> 4;

/** loc_024D2 @0x24D2: how many of 1, 0x40, 0x80, 0x90, 0xFF the mood DS:0xBE is below (0 happy … 5 furious). */
export function moodLevel(mem: GameMemory): number {
  const al = mem.u8(0xbe);
  return [1, 0x40, 0x80, 0x90, 0xff].filter((t) => al < t).length;
}

export interface EmperorEvent {
  kind: "demand" | "reminder" | "end";
  text: string;
  /** what he asks (tens of kg) */
  amount?: number;
  /** the message added (sender 0x0B | line << 8) */
  message?: number;
}

/** CS:0x2161 + 4 · days late + min(mood, 2): the reminder's line, 0 = the end. */
const REMINDERS: Record<number, number> = { 4: 4, 5: 5, 6: 6, 7: 0, 8: 5, 9: 6, 10: 0, 11: 0, 12: 6, 13: 0, 14: 0 };

/** loc_020A4 @0x20A4 (hour 3). */
export function emperorHour(ctx: Ctx): EmperorEvent | null {
  const { mem } = ctx;
  const bf = mem.u8(0xbf);
  if (!(bf & 0x80)) return null;
  const day = gameDay(mem);
  const due = mem.u16(0x118d);
  if (mem.u8(0xc2)) {
    // loc_02098: the last chapters only count the days down
    if (day !== due) mem.set8(0xcf, (due - day) & 0xff);
    return null;
  }
  if (bf & 0x10) return reminder(ctx, day, due);
  if (mem.u8(0x11bb)) return theEnd(ctx, "the Emperor won't be fooled again");
  if (day !== due) {
    mem.set8(0xcf, (due - day) & 0xff);
    return null;
  }
  return demand(ctx, 0);
}

/** loc_0215F: DS:0x46D9 = 7. */
function theEnd(ctx: Ctx, why: string): EmperorEvent {
  endGame(ctx.mem, 7);
  const text = `${why}: his Sardaukar take Dune, the end of the Atreides (game over)`;
  ctx.effects.push({ text, rebuilt: true });
  return { kind: "end", text };
}

/** loc_020D2 @0x20D2: a new demand (`ah` = the high byte the caller leaves in AX). */
function demand(ctx: Ctx, ah: number): EmperorEvent {
  const { mem } = ctx;
  const n = mem.u8(0xc3);
  mem.set8(0xc3, n + 1);
  let dx = 0xffff;
  const ax = ((ah << 8) | n) * 150;
  if (ax <= 0xffff && ax + 100 <= 0xffff) {
    const p = (random.masked(0x3f) + 0xe0) * (ax + 100);
    if (p < 0x1000000) {
      dx = (p >>> 8) & 0xffff;
      const be = mem.u8(0xbe);
      if (!(be & 0x80)) {
        // unhappy: × (511 − 2·mood) / 256
        const q = dx * (0x1ff - 2 * be);
        dx = q < 0x1000000 ? (q >>> 8) & 0xffff : 0xffff;
      }
    }
  }
  mem.set16(0xbc, dx);
  mem.set8(0xcf, 0);
  mem.set8(0xbf, mem.u8(0xbf) | 0x90);
  const message = mem.u8(0xbe) & 0x80 ? 0x20b : 0x30b;
  addMessage(ctx, message);
  const text = `the Emperor demands ${kg(dx)} of spice today (demand ${n + 1})`;
  ctx.effects.push({ text, rebuilt: true });
  return { kind: "demand", text, amount: dx, message };
}

/** loc_02131 @0x2131: a demand waits. */
function reminder(ctx: Ctx, day: number, due: number): EmperorEvent | null {
  const { mem } = ctx;
  const late = (day - due) & 0xffff;
  if (!late) return null;
  if (late >= 4) return theEnd(ctx, "four days without the Emperor's spice");
  const line = REMINDERS[4 * late + Math.min(moodLevel(mem), 2)] ?? 0;
  if (!line) return theEnd(ctx, `${late} day${late > 1 ? "s" : ""} late with the Emperor's spice`);
  const message = (line << 8) | EMPEROR;
  addMessage(ctx, message);
  const text = `the Emperor reminds you of his demand (${kg(mem.u16(0xbc))}, ${late} day${late > 1 ? "s" : ""} late)`;
  ctx.effects.push({ text, rebuilt: true });
  return { kind: "reminder", text, amount: mem.u16(0xbc), message };
}

// ---------------------------------------------------------------------------
// The shipment.

/** loc_035AD @0x35C4: walking into the communication room (room 8) with Duncan there, his choice waiting. */
export function shipmentDue(mem: GameMemory): boolean {
  return !mem.u8(0x11c9) && mem.u8(0x0b) === 8 && (mem.u16(0xc0) & mem.u16(0x1158)) !== 0 && (mem.u16(0x12) & (1 << DUNCAN)) !== 0;
}

export interface Shipment {
  /** sent (tens of kg) */
  amount: number;
  /** asked (tens of kg) */
  asked: number;
  /** DS:0xBE after */
  mood: number;
  /** the day of the next demand */
  next: number;
  text: string;
}

/** loc_02566 @0x2566: the spice leaves for the Emperor (the comm screen's animation is only drawn). */
export function sendShipment(ctx: Ctx): Shipment | null {
  const { mem } = ctx;
  if (!shipmentDue(mem)) return null;
  const amount = mem.u16(0xc0) & mem.u16(0x1158);
  stopFollowing(mem, DUNCAN);
  // loc_02524
  mem.set16(0xa0, (mem.u16(0xa0) - amount) & 0xffff);
  mem.set16(0x1172, (mem.u16(0x1172) + amount) & 0xffff);
  const asked = mem.u16(0xbc);
  let q = asked ? Math.floor((amount * 256) / asked) : 0x1ff;
  if (q >= 0x200) q = 0x1ff;
  q >>= 1;
  if (!q) q = 1;
  mem.set8(0xbe, q);
  let ah = 0x40;
  let bx = 7;
  if (q < 0xc0) {
    bx = 6;
    if (q <= 0x80) {
      bx = 5;
      ah = 0;
      if (q !== 0x80) {
        bx = 4;
        ah = 8;
        if (mem.u8(0xbf) & 8) mem.set8(0xbe, 0);
      }
    }
  }
  mem.set8(0xbf, ah | 0x80);
  let next = (mem.u16(0x118d) + bx) & 0xffff;
  next = (next + random.masked((mem.u8(0xc3) >> 1) & 3)) & 0xffff;
  mem.set16(0x118d, next);
  mem.set8(0xcf, (next - gameDay(mem)) & 0xff);
  mem.set16(0x1158, 0);
  const share = Math.round((100 * amount) / (asked || 1));
  const text = `Duncan sends the Emperor ${kg(amount)} of spice (${share} % of the ${kg(asked)} he asked): ${kg(mem.u16(0xa0))} left; his next demand on day ${next}`;
  ctx.effects.push({ text, rebuilt: true });
  return { amount, asked, mood: mem.u8(0xbe), next, text };
}

/** loc_040E6 @0x40E6 (si = Duncan): someone who came along for now (+0x0F: 0x40 | 2) stops following you. */
export function stopFollowing(mem: GameMemory, id: number): void {
  const si = characterRecord(id);
  const f = mem.u8(si + 0x0f);
  if ((f & 0x42) !== 0x42) return;
  // loc_09556
  mem.set8(si + 0x0f, f & 0xbf);
  stamp(mem, id, true);
  mem.set16(0x10, mem.u16(0x10) & ~(1 << mem.u8(si + 0x0e)) & 0xffff);
  // loc_09655: off the two faces (DS:0x1152 / 0x1153)
  const cl = mem.u8(si + 0x0e);
  if (mem.u8(0x1153) === cl) mem.set8(0x1153, 0xff);
  else if (mem.u8(0x1152) === cl) {
    mem.set8(0x1152, mem.u8(0x1153));
    mem.set8(0x1153, 0xff);
  }
}

// ---------------------------------------------------------------------------
// The start (loc_01071).

/** loc_02BA1 @0x2BA1: chapter 0x14, nobody with you, not at a location (on foot, not flying). */
export function shipmentsCanStart(mem: GameMemory): boolean {
  return mem.u8(0x2a) === 0x14 && !mem.u16(0x10) && mem.u8(8) === 0xff && !mem.u8(0x11c9);
}

/** loc_01071 @0x1071, then loc_0B17A: the shipments begin. */
export function startShipments(ctx: Ctx): string[] {
  const { mem } = ctx;
  mem.set8(0xff, 0);
  mem.set8(0x2a, 0x15);
  mem.set8(0xfdb, 1);
  mem.set16(0x1018, 0x200b);
  mem.set16(0x101a, 0x180);
  mem.set8(0xfe8, 0x0a);
  mem.set8(0xd5, 0xff);
  const out = ["the story moves on: GameStage 0x14 → 0x15", `${CHARACTER_NAMES[4]} is at the palace (room 11), ${CHARACTER_NAMES[1]} in room 10`];
  // loc_02090: the first demand today
  const day = gameDay(mem);
  mem.set16(0x118d, day);
  const e = demand(ctx, day >> 8);
  out.push(e.text);
  mem.set8(0x0a, mem.u8(0x0a) | 1);
  addNews(ctx, 1, 0);
  out.push("news from your people reach you from now on (DS:0x0A bit 0): a message waits at the palace");
  // loc_0B17A: the narrator's page ("And Paul Atreides went alone in the desert…")
  bookMessage(ctx);
  for (const t of out) ctx.effects.push({ text: t, rebuilt: true });
  return out;
}

// ---------------------------------------------------------------------------
// The communication room's messages (loc_0283A new / loc_0283E seen).

export interface Message {
  /** the word's address in the list DS:0x1179 */
  at: number;
  /** who sent it (low 6 bits: 0x0B the Emperor, …) */
  sender: number;
  /** the line (DS:0x24 while it's read) */
  line: number;
  seen: boolean;
  /** the menu's string: sender + 0x78 (0x83 EMPEROR SHADDAM IV) */
  str: number;
}

/** The messages the menu lists, newest first: unread ones, or those already seen. */
export function messageList(mem: GameMemory, seen: boolean): Message[] {
  const out: Message[] = [];
  const n = mem.u8(0xc8);
  for (let i = n - 1; i >= 0; i--) {
    const at = 0x1179 + 2 * i;
    const w = mem.u16(at);
    const isSeen = (w & 0x80) !== 0;
    if (isSeen !== seen) continue;
    out.push({ at, sender: w & 0x3f, line: w >> 8, seen: isSeen, str: (w & 0x3f) + 0x78 });
  }
  return out;
}

export interface ReadMessage {
  sender: number;
  line: Line | null;
  /** reading it ends the game (line 12: "This is the second time…") */
  ends: boolean;
}

/**
 * loc_0290B @0x290B: read a message: DS:0x24 = its line, a new one is seen
 * now (the Emperor's demand read: DS:0xBF | 0x20), the sender says entry
 * sender · 8 + 4 (loc_096F1), then " Viewed" closes it (DS:0x24 = 0).
 */
export function readMessage(ctx: Ctx, m: Message): ReadMessage {
  const { mem } = ctx;
  mem.set8(0x24, m.line);
  if (!m.seen) {
    mem.set8(m.at, mem.u8(m.at) | 0x80);
    mem.set8(0xc9, (mem.u8(0xc9) - 1) & 0xff);
    if (m.sender === EMPEROR && ((m.line - 2) & 0xff) < 2) mem.set8(0xbf, mem.u8(0xbf) | 0x20);
  }
  mem.set8(0xe9, m.sender);
  const line = sayFrom(ctx, m.sender, m.sender * 8 + 4, false);
  const ends = m.line === 0x0c;
  return { sender: m.sender, line, ends };
}

/** loc_02999 + loc_028E1: " Viewed": DS:0x24 = 0; line 12 ends the game. */
export function closeMessage(ctx: Ctx, r: ReadMessage): void {
  const { mem } = ctx;
  mem.set8(0xeb, mem.u8(0xc9));
  if (r.ends) {
    endGame(mem, 7);
    ctx.effects.push({ text: "the Emperor has been fooled twice: his Sardaukar take Dune (game over)", rebuilt: true });
  }
  mem.set8(0x24, 0);
  mem.set8(0x23, 0);
}

/** The shipments in a few words, for the status panel. */
export function emperorStatus(mem: GameMemory): string | null {
  const bf = mem.u8(0xbf);
  if (!(bf & 0x80)) return null;
  const day = gameDay(mem);
  const due = mem.u16(0x118d);
  if (bf & 0x10) {
    const late = (day - due) & 0xffff;
    return `the Emperor wants ${kg(mem.u16(0xbc))}${late ? `, ${late} day${late > 1 ? "s" : ""} late` : " today"}${mem.u16(0xc0) && mem.u16(0x1158) ? ` (Duncan will send ${kg(mem.u16(0xc0))})` : ""}`;
  }
  return `next demand on day ${due}${mem.u8(0xbe) ? "" : " (he's furious)"}`;
}

export const flagsText = (mem: GameMemory) => hex(mem.u8(0xbf));
