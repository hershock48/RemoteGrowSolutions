import type { CalEvent, Cycle, Room } from "./types";

/**
 * What the dashboard and the checklist both start from: the rooms still in
 * use, the run on in each, and the dated items open this week. Kept apart from
 * the store so it is read one way everywhere and can be tested on its own.
 */
export type Plan = { rooms: Room[]; cycles: Cycle[]; activeCycle: Map<string, Cycle>; events: CalEvent[] };

/**
 * `cycles` newest first, as store.cycles returns them, so a room with two
 * runs marked active (a start that raced an end) shows the newer.
 * `overdue` is everything open from before the week, `week` everything dated
 * in it; an item in both is listed once.
 */
export function planOf(rooms: Room[], cycles: Cycle[], overdue: CalEvent[], week: CalEvent[]): Plan {
  const live = rooms.filter((r) => !r.archivedAt);
  const activeCycle = new Map<string, Cycle>();
  for (const c of cycles) if (c.status === "active" && !activeCycle.has(c.roomId)) activeCycle.set(c.roomId, c);
  const events = [...overdue, ...week.filter((e) => !overdue.some((o) => o.id === e.id))];
  return { rooms: live, cycles, activeCycle, events };
}

/** The grower's open-today line: each room with lines still open today, in the board's order, and the sum. */
export function openByRoom(rooms: { room: { id: string; name: string }; today: { done: boolean }[] }[]) {
  const open = rooms.map((r) => ({ id: r.room.id, name: r.room.name, n: r.today.filter((s) => !s.done).length })).filter((r) => r.n > 0);
  return { open, total: open.reduce((n, r) => n + r.n, 0) };
}
