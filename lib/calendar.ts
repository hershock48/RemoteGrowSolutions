import { addDays, flowerDay, isISODate, weekStart } from "./dates";
import type { CalEvent, Cycle, EventKind, Room } from "./types";

/**
 * The calendar's rules, apart from the page so they can be tested: which
 * week an address asks for, what a save writes over the stored item, and how
 * a week reads as a list of days.
 */

/** The years the calendar pages through. A week outside them is a typing slip or a tampered address. */
export const FIRST_DAY = "2000-01-01";
export const LAST_DAY = "2099-12-31";

export const inCalendarYears = (day: string) => isISODate(day) && day >= FIRST_DAY && day <= LAST_DAY;

/** The Monday of the week the address asks for, or of this week when the value is missing, not a day, or outside the years above. */
export function weekFrom(param: unknown, today: string): string {
  return typeof param === "string" && inCalendarYears(param) ? weekStart(param) : weekStart(today);
}

/**
 * One value of a search param. A key repeated in the address arrives as a
 * list, and the first value counts: "?edit=a&edit=a" used to fail the whole
 * screen.
 */
export const firstParam = (v: unknown): string | undefined => (typeof v === "string" ? v : Array.isArray(v) && typeof v[0] === "string" ? v[0] : undefined);

export const EVENT_KINDS: EventKind[] = ["task", "milestone", "transplant", "flip", "harvest", "call", "review"];

/**
 * The flip and the planned harvest a run writes when it starts. Recording
 * the harvest finds its item by kind and run, so a change form must never
 * turn one into a task or move it to another room.
 */
export const isRunItem = (e: Pick<CalEvent, "source" | "cycleId" | "kind">) => e.source === "auto" && !!e.cycleId && (e.kind === "flip" || e.kind === "harvest");

/**
 * What a form sent. undefined means the form had no such field, which is not
 * the same as an empty one: roomId "" is the whole facility.
 */
export type EventForm = { title: string; date: string; kind?: string; roomId?: string; owner?: string; note?: string };

/**
 * The item a save writes: the stored item, with what the form sent laid over
 * it. A field the form did not send keeps its stored value, and so does
 * anything stored that no form knows about. A run's own item keeps its kind
 * and room whatever was sent. `roomId` must already be checked to belong to
 * the facility.
 */
export function mergeEvent(existing: CalEvent | null, sent: EventForm, ctx: { id: string; facilityId: string; viewer: "client" | "rgs"; now: number }): CalEvent {
  const locked = !!existing && isRunItem(existing);
  const kind = locked ? existing.kind : EVENT_KINDS.includes(sent.kind as EventKind) ? (sent.kind as EventKind) : (existing?.kind ?? "task");
  const roomId = locked || sent.roomId === undefined ? existing?.roomId : sent.roomId || undefined;
  const owner = sent.owner === undefined ? (existing?.owner ?? "client") : sent.owner === "rgs" ? "rgs" : "client";
  const note = sent.note === undefined ? existing?.note : sent.note || undefined;
  return {
    ...existing,
    id: existing?.id ?? ctx.id,
    facilityId: ctx.facilityId,
    roomId,
    cycleId: existing?.cycleId,
    date: sent.date,
    title: sent.title,
    kind,
    owner,
    doneAt: existing?.doneAt,
    doneBy: existing?.doneBy,
    source: existing?.source ?? "manual",
    note,
    createdBy: existing?.createdBy ?? ctx.viewer,
    createdAt: existing?.createdAt ?? ctx.now,
    updatedAt: existing ? ctx.now : undefined,
  };
}

/**
 * A room's items more than four weeks out, nearest first: three of them, and
 * the one just added from the room wherever it falls, so a save never seems
 * to vanish. The rest are left to the calendar.
 */
export function laterOnRoom(later: CalEvent[], added?: string): { shown: CalEvent[]; rest: CalEvent[] } {
  const shown = later.filter((e, i) => i < 3 || e.id === added);
  return { shown, rest: later.filter((e) => !shown.includes(e)) };
}

/** Open work dated before today. A flip or a harvest that is past is history, not a late task. */
export const isLate = (e: CalEvent, today: string) => !e.doneAt && e.kind !== "flip" && e.kind !== "harvest" && e.date < today;

/** By day, then in the order the items were made, so a tick never moves an item within its day. */
export const byDay = (a: CalEvent, b: CalEvent) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt || a.id.localeCompare(b.id);

/** A run on now, named by its room. */
export type RoomRun = { roomId: string; name: string; flipDate: string };

/**
 * The runs on now, one per room, in the order of the Rooms tab (rooms as the
 * store lists them, oldest first). A run in an archived room is left out.
 * The newest run wins if a room somehow has two.
 */
export function runsInRoomOrder(rooms: Room[], cycles: Cycle[]): RoomRun[] {
  const out: RoomRun[] = [];
  for (const r of rooms) {
    if (r.archivedAt) continue;
    const run = cycles.filter((c) => c.roomId === r.id && c.status === "active").sort((a, b) => b.createdAt - a.createdAt)[0];
    if (run) out.push({ roomId: r.id, name: r.name, flipDate: run.flipDate });
  }
  return out;
}

/** Each run's flower day on `day`, in room order. A run that has not flipped yet by then is left out. */
export function flowerDaysOn(runs: RoomRun[], day: string): { roomId: string; name: string; n: number }[] {
  return runs.flatMap((r) => {
    const n = flowerDay(r.flipDate, day);
    return n === null ? [] : [{ roomId: r.roomId, name: r.name, n }];
  });
}

/** The parts of a day's line, "Flower 01 day 52", "Flower 02 day 38". None when no run is on. */
export const flowerDayParts = (runs: RoomRun[], day: string) => flowerDaysOn(runs, day).map((r) => `${r.name} day ${r.n}`);

/** The parts of a week's line, "Flower 01 days 54 to 60", "Flower 02 days 1 to 3". */
export function flowerWeekParts(runs: RoomRun[], week: string): string[] {
  const end = addDays(week, 6);
  return runs.flatMap((r) => {
    const last = flowerDay(r.flipDate, end);
    if (last === null) return [];
    const first = flowerDay(r.flipDate, week) ?? 1;
    return [first === last ? `${r.name} day ${last}` : `${r.name} days ${first} to ${last}`];
  });
}

export type AgendaDay = { day: string; isToday: boolean; items: CalEvent[] };

/**
 * The week as a list of days for a narrow screen: today, when it is in the
 * week, even with nothing on it, and every day that holds an item, open or
 * done, in date order. Earlier days of this week stay in, so an open item
 * from Tuesday is not lost on Saturday. Another week has no "today".
 */
export function agendaDays(week: string, events: CalEvent[], today: string): AgendaDay[] {
  const out: AgendaDay[] = [];
  for (let i = 0; i < 7; i++) {
    const day = addDays(week, i);
    const items = events.filter((e) => e.date === day).sort(byDay);
    if (items.length || day === today) out.push({ day, isToday: day === today, items });
  }
  return out;
}
