import "server-only";

import { cache } from "react";
import { loadDashboard, loadPlan, type Dashboard } from "./load";
import { store } from "./store";
import { addDays, weekStart } from "./dates";
import { DEFAULT_TASKS } from "./tasks";
import { roomBoard, uploadDays, type RoomBoard } from "./roomboard";
import type { Facility, TaskTemplate } from "./types";

export type { DayColumn, RoomBoard } from "./roomboard";

/**
 * The task board: for every flower room with a run on, what is done and what
 * is not, today and for each day of the week. Both the overview's room cards
 * and each room's own page read from this, so it is loaded once per request
 * and shared.
 *
 * The checklist is the board without the dashboard. The quiet line at the
 * bottom of a grower's screen counts from it on every page, and it reads no
 * entry history and runs no rules, so a page that shows no board pays little
 * for the line. The cards and the line are one computation and cannot
 * disagree.
 * The columns themselves are worked out in lib/roomboard.ts.
 */

export type Checklist = {
  facility: Facility;
  tasks: TaskTemplate[];
  rooms: RoomBoard[];
  openToday: number;
  /** The grower's own facility-wide items still open and due by today: a call's action items, mostly. */
  facilityDue: number;
  today: string;
  photosOn: boolean;
};
export type Board = Checklist & { dash: Dashboard };

const facilityById = cache((id: string) => store.facilityById(id));

export const loadBoard = cache(async (facilityId: string, today: string): Promise<Board | null> => {
  const facility = await facilityById(facilityId);
  if (!facility) return null;
  const [list, dash] = await Promise.all([loadChecklist(facilityId, today), loadDashboard(facility, today)]);
  return list && { ...list, dash };
});

export const loadChecklist = cache(async (facilityId: string, today: string): Promise<Checklist | null> => {
  const facility = await facilityById(facilityId);
  if (!facility) return null;
  // The dashboard's own rooms, runs and open items, without its history.
  const dash = await loadPlan(facility.id, today);
  const weekOf = weekStart(today);
  const weekEnd = addDays(weekOf, 6);
  const [entries, ticks, uploads, dated] = await Promise.all([
    store.checkinsBetween(facility.id, weekOf, weekEnd),
    store.ticksBetween(facility.id, weekOf, weekEnd),
    // Half a day of slack either side of the week, for the facility's offset from UTC.
    store.seriesSince(facility.id, Date.parse(`${weekOf}T00:00:00Z`) - 14 * 3_600_000),
    // Scheduled items from the last two months, done ones included, so the
    // "assigned" line can be judged as it stood on each day of the week.
    store.eventsBetween(facility.id, addDays(weekOf, -60), weekEnd),
  ]);
  // Anything still open from further back comes from the dashboard's own list.
  const assigned = [...dated, ...dash.events.filter((e) => !dated.some((x) => x.id === e.id))].filter((e) => e.kind !== "flip" && e.kind !== "harvest");
  const tasks = facility.tasks?.length ? facility.tasks : DEFAULT_TASKS;
  const tickIds = new Set(ticks.map((t) => t.id));
  const photosOn = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  const exports = uploads.flatMap((u) => uploadDays(u, facility.timezone).map((day) => ({ roomId: u.roomId, kind: u.kind, day })));

  const rooms: RoomBoard[] = [];
  for (const room of dash.rooms) {
    const cycle = dash.activeCycle.get(room.id);
    if (room.kind !== "flower" || !cycle) continue;
    rooms.push(
      roomBoard({
        room,
        cycle,
        tasks,
        entries: entries.filter((e) => e.roomId === room.id),
        tickIds,
        uploads: exports.filter((u) => u.roomId === room.id),
        assigned,
        today,
        timeZone: facility.timezone,
        photosOn,
      })
    );
  }
  const openToday = rooms.reduce((n, r) => n + r.today.filter((s) => !s.done).length, 0);
  const facilityDue = assigned.filter((e) => !e.roomId && e.owner !== "rgs" && !e.doneAt && e.date <= today).length;
  return { facility, tasks, rooms, openToday, facilityDue, today, photosOn };
});
