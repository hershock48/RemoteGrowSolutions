import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { doorFor, isAdmin, whoFor, type Viewer } from "./auth";
import { canSetup, type Who } from "./people";
import { store } from "./store";
import { addDays, todayIn, weekStart } from "./dates";
import { nowOf, runEntries } from "./now";
import { planOf, type Plan } from "./plan";
import { evaluateRoom, facilitySummary, roomState, SEVERITY_RANK, type Flag, type RoomState, type Summary } from "./rules";
import type { CalEvent, Checkin, Cycle, Facility, Room } from "./types";

/**
 * Loaders the screens share, so the gate and the dashboard arithmetic are
 * written once.
 */

export type Access = { facility: Facility; viewer: Viewer; today: string; who: Who };

/** Load the facility and decide who is looking, or send them to the right door and, after it, back here. */
export async function requireFacility(slug: string): Promise<Access> {
  const facility = await store.facilityBySlug(slug.toLowerCase());
  if (!facility) {
    if (await isAdmin()) notFound();
    redirect(await doorFor(slug));
  }
  const who = await whoFor(facility);
  if (!who) redirect(await doorFor(facility.slug));
  return { facility, viewer: who.viewer, today: todayIn(facility.timezone), who };
}

/**
 * A setup page: rooms, the profile, the people (lib/people.ts). Somebody on
 * the crew is sent to the facility's home, which says why.
 */
export async function requireSetup(slug: string): Promise<Access> {
  const a = await requireFacility(slug);
  if (!canSetup(a.who, a.facility)) redirect(`/f/${a.facility.slug}?note=crew`);
  return a;
}

export async function requireAdmin(next = "/admin"): Promise<void> {
  if (!(await isAdmin())) redirect(`/admin/login?next=${encodeURIComponent(next)}`);
}

export type Dashboard = {
  rooms: Room[];
  cycles: Cycle[];
  activeCycle: Map<string, Cycle>;
  recent: Map<string, Checkin[]>;
  flags: Flag[];
  /** Counted over the flower rooms with a run on and something to judge (lib/rules.ts facilitySummary). */
  summary: Summary;
  /** Flower rooms with no run on. */
  idle: Room[];
  /** Flower rooms whose run has nothing entered and nothing owed yet: flipped this morning, say. */
  waiting: Room[];
  /** Every room's status, worked out once (lib/rules.ts roomState), so Home, Rooms and the consultant home say the same. */
  states: Map<string, RoomState>;
  /** Open tasks before today plus everything dated this week. */
  events: CalEvent[];
  weekOf: string;
};

/**
 * The rooms, their runs and this week's open items: the part of the
 * dashboard the checklist needs, without the entry history or the rules.
 * Once per request, so the dashboard and the grower's open-today line
 * (lib/board.ts) share one read.
 */
export const loadPlan = cache(async (facilityId: string, today: string): Promise<Plan & { weekOf: string }> => {
  const weekOf = weekStart(today);
  const [rooms, cycles, overdue, week] = await Promise.all([
    store.rooms(facilityId),
    store.cycles(facilityId),
    store.openEventsBefore(facilityId, weekOf),
    store.eventsBetween(facilityId, weekOf, addDays(weekOf, 6)),
  ]);
  return { ...planOf(rooms, cycles, overdue, week), weekOf };
});

/** What loadDashboard reads, when the caller has read it for many facilities at once (loadBoards). */
export type DashboardReads = { rooms: Room[]; cycles: Cycle[]; recent: Map<string, Checkin[]>; overdue: CalEvent[]; week: CalEvent[] };

export async function loadDashboard(facility: Facility, today: string, reads?: DashboardReads): Promise<Dashboard> {
  // Handed its reads by loadBoards, it works them out the same way loadPlan does.
  const [{ rooms: live, cycles, activeCycle, events, weekOf }, recent] = reads
    ? [{ ...planOf(reads.rooms, reads.cycles, reads.overdue, reads.week), weekOf: weekStart(today) }, reads.recent]
    : await Promise.all([loadPlan(facility.id, today), store.recentCheckins(facility.id)]);
  const flags = live
    .flatMap((room) =>
      evaluateRoom({ room, cycle: activeCycle.get(room.id) ?? null, checkins: recent.get(room.id) ?? [], events, today, timeZone: facility.timezone })
    )
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const states = new Map(live.map((room) => [room.id, roomState(room, activeCycle.get(room.id), flags, nowOf(runEntries(room, activeCycle.get(room.id), recent.get(room.id) ?? []), today))]));
  const { summary, idle, waiting } = facilitySummary(live, (id) => activeCycle.has(id), states, flags);
  return { rooms: live, cycles, activeCycle, recent, flags, summary, idle, waiting, states, events, weekOf };
}

export type Board = { facility: Facility; today: string; d: Dashboard };

/**
 * Every facility's dashboard for the consultant home. The rooms, runs,
 * latest entries and calendar of all facilities are read together, four
 * queries whatever the number of facilities, then each facility is judged by
 * loadDashboard on its own share, so a card's counts are the facility's own.
 * Each facility keeps its own today and its own week, so one in another
 * timezone is not judged on the wrong day around midnight. `cycles` holds
 * the active runs only, which is all the judging reads.
 */
export async function loadBoards(facilities: Facility[]): Promise<Board[]> {
  if (!facilities.length) return [];
  const todays = facilities.map((f) => todayIn(f.timezone));
  const weeks = todays.map(weekStart).sort();
  const [rooms, cycles, entries, events] = await Promise.all([
    store.roomsOfAll(),
    store.activeCyclesOfAll(),
    store.latestCheckinsOfAll(),
    store.eventsOfAll(weeks[0], addDays(weeks[weeks.length - 1], 6)),
  ]);
  const of = <T extends { facilityId: string }>(list: T[], id: string) => list.filter((x) => x.facilityId === id);
  return Promise.all(
    facilities.map(async (facility, i) => {
      const today = todays[i];
      const weekOf = weekStart(today);
      const end = addDays(weekOf, 6);
      const recent = new Map<string, Checkin[]>();
      for (const c of of(entries, facility.id)) recent.set(c.roomId, [...(recent.get(c.roomId) ?? []), c]);
      const mine = of(events, facility.id);
      const d = await loadDashboard(facility, today, {
        rooms: of(rooms, facility.id),
        cycles: of(cycles, facility.id),
        recent,
        overdue: mine.filter((e) => e.date < weekOf && !e.doneAt),
        week: mine.filter((e) => e.date >= weekOf && e.date <= end),
      });
      return { facility, today, d };
    })
  );
}
