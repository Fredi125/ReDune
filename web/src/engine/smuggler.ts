/**
 * The smuggler's shop and Duncan's bills, ported from DNCDPRG.EXE (CD v3.7;
 * addresses in the Cryogenic listing doc/DNCDPRG.lst).
 *
 * Six smugglers live in the Pyons villages (location appearance 0x21). Each
 * has a 17-byte record from DS:0x10D8 (the list ends at a byte 0xFF):
 *
 *   +0      region (matched against the village's region)
 *   +1      patience: how many times you can haggle before he gives up
 *   +2      flags: 8 = met, 0x20 = you told Duncan to wait with his bill,
 *           0x40 = you refused to pay it (a purchase clears both)
 *   +3      the day you last dealt with him
 *   +4..+8  how many of items 0..4 he has
 *   +9..+D  their prices: (p & 0x7F)·2 in DS:0xA0 units (×10 kg); bit 7 =
 *           restocked every day (loc_01CAE, engine/hourly.ts)
 *   +E      word: what you owe him
 *   +10     the day of that bill
 *
 * The one you're dealing with is copied to DS:0x1C (flags), 0x1D
 * (patience), 0x1F (days since the bill), 0x20 (the bill), and DS:0x10B4
 * points at it. His offer: DS:0x11F1 = string 0xE8 + item (text code 0x83
 * names it), DS:0x9D = the price, DS:0x9E = his mood while haggling (0..3,
 * 0x10 = "of the highest quality!"), DS:0x1A = your answers so far,
 * DS:0x9F = the last answer (1 ACCEPT, 2 REFUSE, 3 ARGUE). [1141h] = how
 * many kinds of items he sells (3; chapters 0x4C and 0x5C add one each).
 */
import type { Ctx } from "./lines";
import { random } from "./random";
import { setGamePhase } from "./story";
import type { GameMemory } from "./memory";
import { locations } from "./world";

export const SMUGGLERS = 0x10d8;
export const SMUGGLER_SIZE = 17;
/** What the smugglers sell, items 0..6 (COMMAND strings 0xE8 + item; the locations count them at +0x14 + item). */
export const ITEMS = ["a spice harvester", "an ornithopter", "krys knives", "laser guns", "weirding modules", "atomics", "bulbs"];
/** The price's ×10: DS:0xA0 counts spice in tens of kilograms. */
export const kg = (n: number) => `${(n * 10).toLocaleString("en")} kg`;

export interface SmugglerRec {
  ds: number;
  region: number;
  /** the village he lives in (a Pyons village of his region) */
  village: string;
  patience: number;
  flags: number;
  lastDay: number;
  stock: number[];
  /** in DS:0xA0 units */
  prices: number[];
  restocks: boolean[];
  bill: number;
  billDay: number;
}

const day = (mem: GameMemory) => (mem.u16(2) >> 4) & 0xff;
const item = (mem: GameMemory) => (mem.u16(0x11f1) - 0xe8) & 0xff;

export function smugglers(mem: GameMemory): SmugglerRec[] {
  const out: SmugglerRec[] = [];
  const villages = locations(mem).filter((l) => l.kind === 0x21);
  for (let si = SMUGGLERS; mem.has(si, SMUGGLER_SIZE) && mem.u8(si) !== 0xff && out.length < 16; si += SMUGGLER_SIZE) {
    const region = mem.u8(si);
    const p = [0, 1, 2, 3, 4].map((i) => mem.u8(si + 9 + i));
    out.push({
      ds: si,
      region,
      village: villages.find((l) => l.region === region)?.name ?? `region ${region}`,
      patience: mem.u8(si + 1),
      flags: mem.u8(si + 2),
      lastDay: mem.u8(si + 3),
      stock: [0, 1, 2, 3, 4].map((i) => mem.u8(si + 4 + i)),
      prices: p.map((b) => (b & 0x7f) << 1),
      restocks: p.map((b) => !!(b & 0x80)),
      bill: mem.u16(si + 0x0e),
      billDay: mem.u8(si + 0x10),
    });
  }
  return out;
}

const isRecord = (mem: GameMemory, si: number) => smugglers(mem).some((s) => s.ds === si);

/** The smuggler of the village at location record `locDs`, or null. */
export function smugglerAt(mem: GameMemory, locDs: number): number | null {
  if (!mem.has(locDs, 9) || mem.u8(locDs + 8) !== 0x21) return null;
  return smugglers(mem).find((s) => s.region === mem.u8(locDs))?.ds ?? null;
}

/** loc_0235F @0x235F: the smuggler `si` becomes the one you're dealing with. */
function deal(mem: GameMemory, si: number): void {
  mem.set16(0x10b4, si);
  mem.set8(0x1c, mem.u8(si + 2));
  const bill = mem.u16(si + 0x0e);
  mem.set16(0x20, bill);
  mem.set8(0x1f, bill ? day(mem) - mem.u8(si + 0x10) : 0);
  mem.set8(0x1d, mem.u8(si + 1));
}

/**
 * loc_02318 @0x2318, run when you walk into a room of a smuggler's village
 * (loc_03127): you meet him. DS:0x1E = days since your last deal (1 the first
 * time), no offer yet, and the item he starts from depends on DS:0.
 * The original searches on until a byte matches; this stops at the list's end.
 */
export function meetSmuggler(mem: GameMemory, locDs: number): number | null {
  const si = smugglerAt(mem, locDs);
  if (si === null) return null;
  deal(mem, si);
  let al = (day(mem) - mem.u8(si + 3)) & 0xff;
  if (!(mem.u8(si + 2) & 8)) {
    al = 1;
    mem.set8(si + 2, mem.u8(si + 2) | 8);
  }
  mem.set8(0x1e, al);
  mem.set8(0x9d, 0);
  const kinds = mem.u8(0x1141);
  let ax = mem.u16(0) & 7;
  if (kinds) while (ax >= kinds) ax -= kinds;
  mem.set16(0x11f1, ax + 0xe8);
  mem.set8(0x9f, 0);
  return si;
}

/**
 * The smuggler you're talking to, met if the village's setup hasn't run for
 * him yet (a save made elsewhere and moved here, say): the game meets him on
 * every room entry. [114Eh] is the location you're at.
 */
export function ensureMet(mem: GameMemory): { si: number; met: boolean } | null {
  const loc = mem.u16(0x114e);
  const si = smugglerAt(mem, loc);
  if (si === null) return null;
  if (mem.u16(0x10b4) === si) return { si, met: false };
  meetSmuggler(mem, loc);
  return { si, met: true };
}

/**
 * loc_02388 @0x2388, the smuggler's own action ("let me see if I have
 * something for you"): the story moves to 0x3C, his mood is random, and he
 * offers the next item he has, at its price.
 */
export function smugglerOffer(ctx: Ctx): void {
  const { mem } = ctx;
  setGamePhase(ctx, 0x3c);
  mem.set8(0x9e, random.masked(3));
  const di = mem.u16(0x10b4);
  if (!isRecord(mem, di)) {
    ctx.effects.push({ text: "the smuggler you're dealing with isn't set (DS:0x10B4)", rebuilt: false });
    return;
  }
  mem.set8(di + 3, day(mem));
  mem.set8(0x1a, 0);
  const kinds = mem.u8(0x1141);
  let al = item(mem);
  for (let cx = 2; ; ) {
    al = (al + 1) & 0xff;
    let out = false;
    while (al >= kinds) {
      al = (al - kinds) & 0xff;
      if (--cx === 0) {
        out = true;
        break;
      }
    }
    if (out || !kinds) break;
    if (al > 4 || mem.u8(di + 4 + al) === 0) continue;
    mem.set16(0x11f1, al + 0xe8);
    mem.set8(0x9d, (mem.u8(di + 9 + al) & 0x7f) << 1);
    ctx.effects.push({ text: `he offers ${ITEMS[al]} for ${kg(mem.u8(0x9d))} of spice (he has ${mem.u8(di + 4 + al)})`, rebuilt: true });
    return;
  }
  ctx.effects.push({ text: mem.u8(0x9d) ? `he still asks ${kg(mem.u8(0x9d))}` : "he has nothing left to offer", rebuilt: true });
}

/** loc_023E6 @0x23E6: you buy what he offers. It goes on your bill and waits for you at the location you're at. */
function buy(ctx: Ctx, di: number): void {
  const { mem } = ctx;
  mem.set8(di + 2, mem.u8(di + 2) & 0x9f);
  const ax = mem.u8(0x9d);
  mem.set8(0x9d, 0);
  mem.set16(0x20, mem.u16(0x20) + ax);
  mem.set16(di + 0x0e, mem.u16(di + 0x0e) + ax);
  if (ax === mem.u16(di + 0x0e)) mem.set8(0x22, mem.u8(0x22) + 1);
  mem.set8(di + 0x10, day(mem));
  const it = item(mem);
  mem.set8(di + 4 + it, mem.u8(di + 4 + it) - 1);
  const si = mem.u16(0x114e);
  if (mem.has(si + 0x14 + it)) mem.set8(si + 0x14 + it, mem.u8(si + 0x14 + it) + 1);
  const here = locations(mem).find((l) => l.ds === si)?.name ?? "the location";
  ctx.effects.push({ text: `you buy ${ITEMS[it] ?? `item ${it}`} for ${kg(ax)}: it waits for you at ${here}`, rebuilt: true });
  ctx.effects.push({ text: `your bill with him is ${kg(mem.u16(di + 0x0e))}; Duncan will ask you to pay it`, rebuilt: true });
}

/**
 * Your answer to the smuggler's offer (loc_0241A ACCEPT, loc_0243E REFUSE,
 * loc_0245F ARGUE): returns what goes to DS:0x9F.
 *
 *   ACCEPT  you buy it
 *   REFUSE  one time in 8 he insists ("of the highest quality!", ARGUE),
 *           otherwise he takes it back
 *   ARGUE   one time in 4 he insists; otherwise his mood moves on, and
 *           unless you've argued past his patience he takes 1/8 off
 */
export function smugglerAnswer(ctx: Ctx, choice: 1 | 2 | 3): number {
  const { mem } = ctx;
  const di = mem.u16(0x10b4);
  if (!isRecord(mem, di)) return choice;
  const insist = () => {
    mem.set8(0x9e, mem.u8(0x9e) | 0x10);
    ctx.effects.push({ text: `he insists it's worth it: still ${kg(mem.u8(0x9d))}`, rebuilt: true });
    return 3;
  };
  if (choice === 1) {
    buy(ctx, di);
    return 1;
  }
  if (choice === 2) {
    if (random.masked(7) === 0) return insist();
    mem.set8(0x9d, 0);
    ctx.effects.push({ text: "he takes the offer back", rebuilt: true });
    return 2;
  }
  const r = random.masked(3);
  if (r === 0) return insist();
  mem.set8(0x9e, (mem.u8(0x9e) + 1) & 3);
  if ((((r & 1) + mem.u8(0x1a)) & 0xff) >= mem.u8(di + 1)) {
    mem.set8(0x9d, 0);
    ctx.effects.push({ text: "he's had enough of haggling and takes the offer back", rebuilt: true });
  } else {
    const al = mem.u8(0x9d);
    mem.set8(0x9d, al - (al >> 3));
    ctx.effects.push({ text: `he comes down to ${kg(mem.u8(0x9d))}`, rebuilt: true });
  }
  return 3;
}

/**
 * loc_022B1 @0x22B1: what Duncan could send the Emperor, from what he asks
 * (DS:0xBC) and your spice (`ax`): four amounts at DS:0xB4, and DS:0xBF bits
 * 1-2 say how far above the demand you can go.
 */
export function emperorOptions(mem: GameMemory, ax: number): number[] {
  mem.set8(0xbf, mem.u8(0xbf) & 0xf9);
  const bx = mem.u16(0xbc);
  const cx = (bx + (bx >> 1)) & 0xffff;
  const dx = (bx * 2) & 0xffff;
  const si = ax >> 1;
  const di = (ax >> 2) + si;
  let o: number[];
  if (ax < bx) o = [ax, di, si, di - si];
  else if (ax < cx) {
    o = [bx, ax, di, si];
    mem.set8(0xbf, mem.u8(0xbf) | 2);
  } else if (ax < dx) {
    o = [bx, ax, di, cx];
    mem.set8(0xbf, mem.u8(0xbf) | 4);
  } else {
    o = [bx, ax, cx, dx];
    mem.set8(0xbf, mem.u8(0xbf) | 6);
  }
  o.forEach((v, i) => mem.set16(0xb4 + 2 * i, v));
  return o;
}

/**
 * loc_02239 @0x2239, Duncan's own action (before he talks about spice):
 * the Emperor's options, and a smuggler's bill to bring up: the oldest one
 * you haven't put off or refused, otherwise the next unpaid one after the
 * last he brought up (DS:0x113F). DS:0x11F7 = its smuggler's region (text
 * code 0x86).
 */
export function duncanSetup(ctx: Ctx): void {
  const { mem } = ctx;
  mem.set8(0x9f, 0);
  mem.set16(0x20, 0);
  mem.set8(0x1a, 0);
  const spice = mem.u16(0xa0);
  if (spice) mem.set8(0x9f, 3);
  const o = emperorOptions(mem, spice);
  ctx.effects.push({
    text: `Duncan works out what you could send the Emperor (he asks ${kg(mem.u16(0xbc))}, you have ${kg(spice)}): ${o.map(kg).join(", ")}`,
    rebuilt: true,
  });
  const list = smugglers(mem);
  if (!list.length) return;
  const d = day(mem);
  let best: SmugglerRec | null = null;
  let dl = 0;
  for (const s of list) {
    if (!s.bill || s.flags & 0x60) continue;
    const ah = (d - s.billDay) & 0xff;
    if (ah > dl) {
      dl = ah;
      best = s;
    }
  }
  if (!best) {
    const start = list.findIndex((s) => s.ds === mem.u16(0x113f));
    for (let k = 1; k <= list.length; k++) {
      const s = list[(Math.max(start, 0) + k) % list.length];
      if (s.bill) {
        best = s;
        mem.set16(0x113f, s.ds);
        break;
      }
      if (start >= 0 && s.ds === list[start].ds) break;
    }
  }
  if (!best) return;
  deal(mem, best.ds);
  mem.set16(0x11f7, best.region);
  ctx.effects.push({ text: `he has a bill from the smuggler of ${best.village}: ${kg(best.bill)}`, rebuilt: true });
}

/**
 * loc_024EE @0x24EE, Duncan's second action, after your answer: to the
 * Emperor's demand (a question, [476Dh] = 0) ACCEPT picks the amount shown
 * ([1Ah] − 1 = how many times you argued): DS:0xC0, sent from the
 * communications room. To a bill (an offer, [476Dh] = 1) ACCEPT pays it,
 * REFUSE refuses (flag 0x40), ARGUE puts it off (flag 0x20).
 */
export function duncanDecides(ctx: Ctx, offer: boolean): void {
  const { mem } = ctx;
  const a = mem.u8(0x9f);
  const di = mem.u16(0x10b4);
  if (a >= 2) {
    if (!offer || !isRecord(mem, di)) return;
    mem.set8(di + 2, (mem.u8(di + 2) & 0x9f) | (a === 2 ? 0x40 : 0x20));
    ctx.effects.push({ text: a === 2 ? "you refuse to pay the smuggler's bill" : "the smuggler's bill can wait", rebuilt: true });
    return;
  }
  if (!offer) {
    const v = mem.u16(0xb4 + 2 * ((mem.u8(0x1a) - 1) & 3));
    mem.set16(0xc0, v);
    mem.set16(0x1158, 0xffff);
    ctx.effects.push({ text: `Duncan will send the Emperor ${kg(v)} of spice (DS:0xC0)`, rebuilt: true });
    ctx.effects.push({ text: "the shipment leaves when you next walk into the communication room with Duncan there", rebuilt: true });
    return;
  }
  if (!isRecord(mem, di)) return;
  const ax = mem.u16(di + 0x0e);
  mem.set16(di + 0x0e, 0);
  mem.set8(0x22, mem.u8(0x22) - 1);
  mem.set16(0xa0, mem.u16(0xa0) - ax);
  mem.set16(0x1172, mem.u16(0x1172) + ax);
  ctx.effects.push({ text: `Duncan pays the smuggler ${kg(ax)}: you have ${kg(mem.u16(0xa0))} of spice left`, rebuilt: true });
}
