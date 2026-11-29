import type { CalEvent, Checkin, Cycle, Room, TaskTemplate } from "./types";
import { addDays, todayIn, weekStart } from "./dates";
import { runStart } from "./now";
import { taskStates, type TaskState } from "./tasks";

/**
 * One room's checklist for the week, worked out from what was loaded and
 * nothing else, so it can be tested without the store. lib/board.ts loads the
 * facility's week and calls this once per flower room with a run on.
 */

/**
 * One day of the week. `before` is a day before the run could owe anything
 * (lib/now.ts runStart) that holds no entry: drawn like a day still to come,
 * never as missed. A day with an entry always shows what was done on it.
 * `entry` says whether the room has an entry for the day, which is what makes
 * a past weekday missed (lib/rules.ts) rather than partly done.
 */
export type DayColumn = { day: string; future: boolean; before: boolean; entry: boolean; states: TaskState[] };

export type RoomBoard = {
  room: Room;
  cycle: Cycle;
  /** Today's daily items followed by the week's weekly ones. */
  today: TaskState[];
  /** Monday to Sunday. Weekend columns are empty when the list is weekdays only. */
  week: DayColumn[];
  weekly: TaskState[];
  entryToday: Checkin | null;
};

/** A sensor export as the store lists it: who, what kind, when, and the days its readings fall on. */
export type UploadRow = { roomId: string; kind: "substrate" | "environment"; uploadedAt: number; days?: string[] };

/**
 * The days an export speaks for: the day it was uploaded, and every day it
 * holds a reading for. A grower who sends Wednesday to Friday in one file on
 * Saturday has sent the graphs for Wednesday, Thursday and Friday. Reading
 * days come from the export's own clock (lib/sensorcsv.ts keeps wall time),
 * and only days with a reading count, so a gap in the file ticks nothing.
 */
export function uploadDays(u: UploadRow, timeZone: string): string[] {
  return [...new Set([todayIn(timeZone, new Date(u.uploadedAt)), ...(u.days ?? [])])];
}

export type RoomBoardInput = {
  room: Room;
  cycle: Cycle;
  tasks: TaskTemplate[];
  /** This room's entries in the week. */
  entries: Checkin[];
  /** Hand ticks in the week, by tickKey. */
  tickIds: Set<string>;
  /** This room's exports, one row per day each speaks for. */
  uploads: { kind: "substrate" | "environment"; day: string }[];
  /** Scheduled items, done ones included, from far enough back to judge every day of the week. */
  assigned: CalEvent[];
  today: string;
  timeZone: string;
  photosOn: boolean;
};

export function roomBoard({ room, cycle, tasks, entries, tickIds, uploads, assigned, today, timeZone, photosOn }: RoomBoardInput): RoomBoard {
  const weekOf = weekStart(today);
  const daily = tasks.filter((t) => t.cadence !== "weekly");
  const weeklyTasks = tasks.filter((t) => t.cadence === "weekly");
  const doneDay = (ms: number) => todayIn(timeZone, new Date(ms));
  const start = runStart(room, cycle, timeZone);
  // The grower's own items only. The consultant's items are his to do, and one
  // of them turned the grower's day red (found 2026-11-28).
  const theirs = assigned.filter((e) => e.roomId === room.id && e.owner !== "rgs" && e.kind !== "flip" && e.kind !== "harvest");
  const ctx = (day: string) => ({
    room,
    day,
    entries,
    ticks: tickIds,
    uploads,
    // Open ON THAT DAY: dated on or before it, and not yet done by its end.
    // Counting what is open now turned Monday green when Monday's item was
    // ticked on Wednesday.
    openAssigned: theirs.filter((e) => e.date <= day && (!e.doneAt || doneDay(e.doneAt) > day)).length,
    photosOn,
  });
  // A day still to come, or one before the run started, has its lines and none of them done.
  const blank = (day: string) => taskStates(daily, { ...ctx(day), entries: [], ticks: new Set(), uploads: [] }).map((s) => ({ ...s, done: false, how: null }));
  const week: DayColumn[] = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(weekOf, i);
    const future = day > today;
    const entry = entries.some((e) => e.day === day);
    // A run added on Wednesday with Monday and Tuesday already entered drew
    // those two days blank, "before the run started" (review, 2026-11-28).
    const before = !future && day < start && !entry;
    return { day, future, before, entry, states: future || before ? blank(day) : taskStates(daily, ctx(day)) };
  });
  const weekly = taskStates(weeklyTasks, ctx(today));
  const todayCol = week.find((c) => c.day === today)!;
  return { room, cycle, today: [...todayCol.states, ...weekly], week, weekly, entryToday: entries.find((e) => e.day === today) ?? null };
}
