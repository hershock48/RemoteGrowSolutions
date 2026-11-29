import "server-only";

import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { isAdmin, viewerFor, type Viewer } from "./auth";
import { store } from "./store";
import { addDays, todayIn, weekStart } from "./dates";
import { planOf, type Plan } from "./plan";
import { evaluateRoom, SEVERITY_RANK, summarize, type Flag } from "./rules";
import type { CalEvent, Checkin, Cycle, Facility, Room } from "./types";

/**
 * Loaders the screens share, so the gate and the dashboard arithmetic are
 * written once.
 */

export type Access = { facility: Facility; viewer: Viewer; today: string };

/** Load the facility and decide who is looking, or send them to the right door. */
export async function requireFacility(slug: string): Promise<Access> {
  const facility = await store.facilityBySlug(slug.toLowerCase());
  if (!facility) {
    if (await isAdmin()) notFound();
    redirect(`/login?slug=${encodeURIComponent(slug)}`);
  }
  const viewer = await viewerFor(facility);
  if (!viewer) redirect(`/login?slug=${encodeURIComponent(facility.slug)}`);
  return { facility, viewer, today: todayIn(facility.timezone) };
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
  summary: ReturnType<typeof summarize>;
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

export async function loadDashboard(facility: Facility, today: string): Promise<Dashboard> {
  const [{ rooms: live, cycles, activeCycle, events, weekOf }, recent] = await Promise.all([loadPlan(facility.id, today), store.recentCheckins(facility.id)]);
  const flags = live
    .flatMap((room) =>
      evaluateRoom({ room, cycle: activeCycle.get(room.id) ?? null, checkins: recent.get(room.id) ?? [], events, today })
    )
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const summary = summarize(
    live.filter((r) => r.kind === "flower").map((r) => r.id),
    flags
  );
  return { rooms: live, cycles, activeCycle, recent, flags, summary, events, weekOf };
}
