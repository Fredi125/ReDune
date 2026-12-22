/**
 * Which screen effect the game plays between two things on the Play tab's
 * screen (game/screenFx.ts), by what's shown ("look"):
 *
 *   room:0 / room:1   a room by its own colours / by the sky's (DS:0x46DF)
 *   map, globe        the game's map screen and globe
 *   book:cover, book:1…, book:end
 *   mirror, vision, message:<who>, cut:<frame> (the collapse), ride, film, end, flat, story, sun, battle, loading
 *
 * From room to room the game only dissolves when the kind of colours changes
 * (loc_02DFB @0x2E29): walking about indoors is instant, as it is outside.
 */
import type { FxName } from "./screenFx";

export type Look = string;
const kind = (l: Look) => l.split(":")[0];

export function effectBetween(from: Look, to: Look): FxName | null {
  if (from === to || from === "loading" || to === "loading") return null;
  const [a, b] = [kind(from), kind(to)];
  if (a === "book" && b === "book") {
    // @0xB02C: forward for a later page and for the end, back for the cover
    const at = (l: Look) => (l === "book:cover" ? 0 : l === "book:end" ? Infinity : +l.slice(5));
    return at(to) > at(from) ? "page" : "pageBack";
  }
  if (a === "cut" && b === "cut") return "collapse"; // loc_00E77
  if (a === "map" && b === "globe") return "globe"; // @0xB8DB
  if (a === "globe" && b === "map") return "map"; // @0x5A50
  if (b === "globe") return "globe";
  if (b === "film" || a === "film") return a === "film" && b === "ride" ? "room" : null; // @0x47BA: off the ground, into the air
  if (b === "end" || a === "end") return null;
  if (a === "mirror" || b === "mirror") return "flip"; // loc_00EA6, loc_00EB9
  if (a === "vision" || b === "vision") return "vision"; // loc_02C92, @0x2C8A
  if (a === "message" || b === "message") return "message"; // @0x28B2, @0x28FF
  if (a === "book" || b === "book") return "screen"; // @0xAEFA, @0x18A8
  if (a === "cut" || a === "map" || a === "globe" || b === "map") return "screen"; // @0x3765, @0x18A8, @0x5A2D
  if (a === "room" && b === "room") return "room";
  return null;
}
