import type { Room } from "./types";

/**
 * Whether a line of text names a room, and which one.
 *
 * Room names are free text, so a name only counts as a whole word:
 * "Defoliation, day 21" does not name room "1", and "Flower 01 flipped" names
 * "Flower 01". Case is ignored.
 *
 * A name of one or two characters, or of digits only ("A", "1", "12"), is an
 * ordinary word or number as well: "Add a second fan" is not about room A,
 * and "cut 1 plant" is not about room 1. Such a name counts only after a room
 * word ("Room A", "flower 1"), in its own case, and the room word is part of
 * what is found, so "Flower 1" names room "1" even when another room is
 * called "Flower". The items a run writes for itself ("1 flipped", "A planned
 * harvest", app/f/actions.ts) name their room too.
 */

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const EDGE = "[^\\p{L}\\p{N}]";
const ROOM_WORD = "(?:room|flower|veg|moms?|mothers?|clones?)";
const short = (name: string) => name.length <= 2 || /^\d+$/.test(name);

/** Where a room's name appears in a text, as [from, to) spans. */
function spans(text: string, raw: string): [number, number][] {
  const name = raw.trim();
  if (!name) return [];
  const out: [number, number][] = [];
  if (!short(name)) {
    for (const m of text.matchAll(new RegExp(`(^|${EDGE})${escape(name)}(?=$|${EDGE})`, "giu"))) {
      const from = (m.index ?? 0) + m[1].length;
      out.push([from, from + name.length]);
    }
    return out;
  }
  for (const m of text.matchAll(new RegExp(`(^|${EDGE})(${ROOM_WORD}\\s*[#(]?\\s*)(${escape(name)})(?=$|${EDGE})`, "giu"))) {
    if (m[3] !== name) continue;
    const from = (m.index ?? 0) + m[1].length;
    out.push([from, from + m[2].length + name.length]);
  }
  if (new RegExp(`^${escape(name)} (?:flipped|planned harvest)\\b`, "u").test(text)) out.push([0, name.length]);
  return out;
}

/** True when `text` names the room called `name`, by the rules above. */
export function namesRoom(text: string, name: string): boolean {
  return spans(text, name).length > 0;
}

/**
 * The one room a line names, or undefined. When two names overlap ("Flower"
 * and "Flower 02" in "flush Flower 02"), the longer one wins. A line that
 * still names two rooms belongs to the whole facility.
 */
export function roomNamedIn<R extends Pick<Room, "id" | "name">>(text: string, rooms: R[]): R | undefined {
  const hits: { room: R; from: number; to: number }[] = [];
  for (const room of rooms) for (const [from, to] of spans(text, room.name)) hits.push({ room, from, to });
  const kept = hits.filter((h) => !hits.some((o) => o !== h && o.to - o.from > h.to - h.from && o.from <= h.from && o.to >= h.to));
  const ids = new Set(kept.map((h) => h.room.id));
  return ids.size === 1 ? kept[0].room : undefined;
}
