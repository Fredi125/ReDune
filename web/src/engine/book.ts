/**
 * The book (loc_0AED6): its cover, its pages (lines.ts `bookPages`) by
 * topic, and what comes after the last one.
 *
 * Opened, it shows the cover (DS:0xC6 bit 1) and the menu DS:0x2032: ALL
 * TOPICS, three topics and "Close book"; a topic without a page yet is dim
 * (loc_0AF00), the one picked is marked. A topic goes to its first page,
 * from a page over the cover (loc_0AF76). The two halves of the open book on
 * the panel turn the pages (DS:0x1E28 back, 0x1E36 on), only the topic's
 * (loc_0B150: byte 2 of the line & 0x1C). Back from the first is the cover;
 * on from the last is the credits' video (bit 2, loc_0B006).
 *
 * Twelve pages have a strip of film in their corner: the introduction's
 * scene they tell about, played on a click (DS:0x2426, loc_0B254, loc_0B1EE).
 */
import { bookPages, type BookPage } from "./lines";
import type { GameMemory } from "./memory";

/** Where the book is open: the cover, a page (its index), or the credits after the last. */
export type BookAt = "cover" | "end" | number;
export interface BookPlace {
  at: BookAt;
  /** DS:0x2406: 0 all topics, 1–3 one (COMMAND 0x103 + topic) */
  topic: number;
}

/** DS:0x2032 */
export const BOOK_TOPICS = [
  { str: 0xe3, topic: 0 },
  { str: 0xe5, topic: 1 },
  { str: 0xe6, topic: 2 },
  { str: 0xe7, topic: 3 },
] as const;
export const STR_CLOSE_BOOK = 0xe4;

export const onTopic = (mem: GameMemory, p: BookPage, topic: number): boolean => !topic || (mem.u8(p.ds + 2) & 0x1c) === topic << 2;

/** The topics with a page to show (loc_0AF00). */
export function topicsOpen(mem: GameMemory): boolean[] {
  const pages = bookPages(mem);
  return BOOK_TOPICS.map((t) => pages.some((p) => onTopic(mem, p, t.topic)));
}

/** A topic picked: its first page (null: there is none). */
export function openTopic(mem: GameMemory, topic: number): BookPlace | null {
  const at = bookPages(mem).findIndex((p) => onTopic(mem, p, topic));
  return at < 0 ? null : { at, topic };
}

/** The page turned on (`by` 1) or back (−1); null: there's nothing that way. */
export function turnPage(mem: GameMemory, b: BookPlace, by: 1 | -1): BookPlace | null {
  const pages = bookPages(mem);
  if (b.at === "cover") return by > 0 ? (openTopic(mem, b.topic) ?? { ...b, at: "end" }) : null;
  if (b.at === "end" && by > 0) return null;
  for (let i = b.at === "end" ? pages.length - 1 : b.at + by; i >= 0 && i < pages.length; i += by) if (onTopic(mem, pages[i], b.topic)) return { ...b, at: i };
  return { ...b, at: by > 0 ? "end" : "cover" };
}

/** DS:0x2426: the pages with a film, and the film (video 0x19 + n of DS:0x33A3). */
const FILM_WORDS = [0x8456, 0x8457, 0x8459, 0x0884, 0x1939, 0x845c, 0x2199, 0x2a3a, 0x845d, 0x3a79, 0x8461, 0x08ae];
export const BOOK_FILMS = ["IRULAN.HNM", "SEQA.HNM", "SEQL.HNM", "SEQM.HNM", "SEQP.HNM", "SEQG.HNM", "SEQJ.HNM", "SEQK.HNM", "SEQI.HNM", "SEQD.HNM", "SEQN.HNM", "SEQR.HNM"] as const;
/** The film a page has (its number 0–11: BOOK.HSQ picture 0x0E + n is the frame on its strip), or null. */
export function pageFilm(p: Pick<BookPage, "word">): number | null {
  const n = FILM_WORDS.indexOf(p.word);
  return n < 0 ? null : n;
}
/** DS:0x1C28: where a click plays it */
export const FILM_STRIP = { x0: 0, y0: 4, x1: 0x28, y1: 0x2e } as const;
