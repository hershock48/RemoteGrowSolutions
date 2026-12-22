"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { doorFor, hashPasscode, isAdmin, newSalt, PASSCODE_MIN, personMatches, setClientCookie, whoFor, whoMatches, type Viewer } from "@/lib/auth";
import { addDays, diffDays, fmtDayName, isISODate, todayIn, weekStart } from "@/lib/dates";
import { int, num, q, safePath, SLUG, slugify, str } from "@/lib/forms";
import { parseActions, planCallSync } from "@/lib/calls";
import { liveLink } from "@/lib/livelink";
import { irrigation } from "@/lib/irrigation";
import { buildSchedule } from "@/lib/schedule";
import { DEFAULT_TASKS, periodFor, runoffFromZones, tickKey } from "@/lib/tasks";
import { inCalendarYears, isRunItem, mergeEvent } from "@/lib/calendar";
import { once } from "@/lib/once";
import { colsOfKind, EXPORT_MAX_BYTES, parseSensorCsv, PASTE_MAX_CHARS } from "@/lib/sensorcsv";
import { loadDashboard } from "@/lib/load";
import { activity, canSetup, hasLead, leavesNoLead, MAX_PEOPLE, nameProblem, people, PERSON_PASSCODE_MIN, roleOf, type PersonProblem, type Who } from "@/lib/people";
import { draftReport, draftWeekFor, reportLines, sameWords } from "@/lib/report";
import { REVIEW_WINDOW_DAYS, toReview } from "@/lib/review";
import { dayOf } from "@/lib/rules";
import { checkRun, holdsNothing, overlapping, refile, reopenable, sameDays, type RunErr } from "@/lib/runs";
import { exportsForRoom, exportsOfRun, runReadings } from "@/lib/series";
import { CHECKIN_FIELDS, EQUIPMENT_CATEGORIES, SERVICE_LEVELS, SITE } from "@/lib/site";
import { cleanReading, photoExt, photoFits, ZONE_PARTS, ZONE_SLOTS, zonesAfter } from "@/lib/entry";
import { open, seal, secretsReady } from "@/lib/secret";
import { newId, store } from "@/lib/store";
import { looksLikeVideo, videoPrefix } from "@/lib/video";
import { checkAroyaKey } from "@/lib/vendors";
import { formValues, postedValues, readNumbers, readSchedule, readTargets, roomChanges, staleParts, targetChanges } from "@/lib/roomform";
import { platformFrom } from "@/lib/consultant";
import { DEMO_NAME_TAKEN, DEMO_SLUG } from "@/lib/demo";
import type { Person } from "@/lib/types";
import type { CalEvent, CallNote, Checkin, Cycle, EventKind, Facility, Readiness, Report, ReportText, Room, RoomKind, SensorConnection, TaskAuto, TaskTemplate, ZoneRead } from "@/lib/types";

/**
 * Every write behind the facility door. Each action loads the facility by
 * slug and asks who is calling; a client cookie for another facility, or no
 * cookie, is a redirect to the sign-in page. Consultant-only writes check
 * isAdmin() a second time. Nothing trusts a hidden field for authority.
 *
 * Outcomes travel in the query string, so every form here works with
 * JavaScript off and a validation miss lands back on the form with a sentence.
 */

type Gate = { facility: Facility; viewer: Viewer; today: string; who: Who };

async function gate(slug: string): Promise<Gate> {
  const facility = await store.facilityBySlug(slug.toLowerCase());
  if (!facility) redirect("/login");
  const who = await whoFor(facility);
  // Signed out mid-form: to the door, then back to the form, where KeepTyped offers what was typed.
  if (!who) redirect(await doorFor(facility.slug));
  return { facility, viewer: who.viewer, today: todayIn(facility.timezone), who };
}

async function gateAdmin(slug: string) {
  const g = await gate(slug);
  if (g.viewer !== "rgs") redirect(`/f/${g.facility.slug}`);
  return g;
}

/**
 * A write to the setup: rooms, runs, the profile, the platforms, the people
 * (lib/people.ts). The crew does the daily work and is sent to the facility's
 * home, which says why. The pages do the same before they draw the form.
 */
async function gateSetup(slug: string) {
  const g = await gate(slug);
  if (!canSetup(g.who, g.facility)) redirect(`/f/${g.facility.slug}?note=crew`);
  return g;
}

/**
 * One line in the facility's history (lib/people.ts): who did what, written
 * after the save it describes. A history that cannot be written never fails
 * the save.
 */
async function record(g: Pick<Gate, "facility" | "who">, text: string, href?: string): Promise<void> {
  try {
    await store.logActivity(activity(g.facility.id, g.who, text, href));
  } catch (e) {
    console.error("[rgs] the history line was not written:", e);
  }
}

/** "Mon Dec 21" for a history line. */
const dayWords = (day: string) => fmtDayName(day);

const bad = (n: number | undefined) => n !== undefined && Number.isNaN(n);

/* ------------------------------ rooms ------------------------------ */

export async function saveRoom(fd: FormData): Promise<void> {
  const slug = str(fd, "slug", 40);
  const { facility, viewer, who } = await gateSetup(slug);
  const base = `/f/${facility.slug}`;
  const id = str(fd, "id", 40);
  const existing = id ? await store.room(id) : null;
  if (id && (!existing || existing.facilityId !== facility.id)) redirect(`${base}/rooms`);
  const back = id ? `${base}/rooms/${id}/edit` : `${base}/rooms/new`;
  // A refusal lands back on the form at the box it is about, and the form
  // puts back what was typed (KeepTyped).
  const refuse = (r: { err: string; at: string }): never => redirect(`${back}${q({ err: r.err })}#${r.at}`);

  // A FORM DRAWN BEFORE SOMEBODY ELSE'S SAVE. It carries the version it was
  // drawn from (`seen`) and its boxes as drawn (`drawn`). Saved as it stands,
  // it put the other person's targets back, minutes later, with "Saved."
  // (RE06). So nothing is saved: the form comes back showing what they
  // changed, with everything else this person typed. A save that changed
  // nothing this form shows is no conflict and goes through. A form from
  // before this check carries no `seen` and saves as it always did.
  if (existing && fd.has("seen") && (existing.updatedAt ?? existing.createdAt) > (Number(str(fd, "seen", 20)) || 0)) {
    const stored = formValues(existing);
    let drawn: Record<string, string> | null = null;
    try {
      const d: unknown = JSON.parse(str(fd, "drawn", 20000));
      if (d && typeof d === "object" && !Array.isArray(d)) drawn = d as Record<string, string>;
    } catch {
      /* no copy of the form as drawn: say so without naming the parts */
    }
    const parts = drawn ? staleParts(drawn, stored, postedValues(fd, stored)) : null;
    if (!parts || parts.taken.length || parts.both.length) redirect(`${back}${q({ err: "stale", taken: parts?.taken.join(".") || undefined, both: parts?.both.join(".") || undefined })}`);
  }

  const name = str(fd, "name", 60);
  if (!name) refuse({ err: "name", at: "f-name" });
  const kind = str(fd, "kind", 10) as RoomKind;
  if (!["flower", "veg", "mom", "clone"].includes(kind)) refuse({ err: "kind", at: "f-kind" });
  const numbers = readNumbers(fd);
  if ("err" in numbers) return refuse(numbers);
  const schedule = readSchedule(fd);
  if ("err" in schedule) return refuse(schedule);
  const read = readTargets(fd);
  if ("err" in read) return refuse(read);
  const benches = int(fd, "benches");
  const feedZones = int(fd, "feedZones");

  // A double press on Add room makes one room.
  if (!existing && !(await once(fd.get("once")))) redirect(`${base}/rooms`);
  const at = Date.now();
  const archived = str(fd, "archived", 4) === "yes";
  // Who changed the targets, and to what. A grower can change them, and a
  // wider setpoint turns the consultant's flags off (RX08), so the room says so.
  // A switch to veg (no missed-entry flags, out of the home counts) and the
  // archive box silence the room too, so they are recorded with them.
  const what = existing ? targetChanges(existing.targets, read.targets) : [];
  const other = existing ? roomChanges(existing, kind, archived) : [];
  const room: Room = {
    id: existing?.id ?? newId("room"),
    facilityId: facility.id,
    name,
    kind,
    fixtureModel: str(fd, "fixtureModel", 80),
    substrate: str(fd, "substrate", 40),
    hvac: str(fd, "hvac", 160),
    dehu: str(fd, "dehu", 160),
    controller: str(fd, "controller", 120),
    sensorPlatform: str(fd, "sensorPlatform", 60),
    genetics: str(fd, "genetics", 200),
    ...numbers.numbers,
    targets: read.targets,
    benches: benches && !bad(benches) && benches > 0 ? Math.min(24, benches) : undefined,
    feedZones: feedZones && !bad(feedZones) && feedZones > 0 ? Math.min(24, feedZones) : undefined,
    schedule: schedule.schedule,
    createdAt: existing?.createdAt ?? at,
    archivedAt: archived ? (existing?.archivedAt ?? at) : undefined,
    updatedAt: at,
    updatedBy: viewer,
    targetChanges: what.length || other.length ? [{ at, by: viewer, what, ...(other.length ? { other } : {}) }, ...(existing?.targetChanges ?? [])].slice(0, 10) : existing?.targetChanges,
  };
  await store.saveRoom(room);
  await record({ facility, who }, `${existing ? "changed" : "added"} the room ${room.name}${what.length ? `, targets: ${what.join(", ")}` : ""}`, `${base}/rooms/${room.id}`);
  revalidatePath(base, "layout");
  redirect(`${base}/rooms/${room.id}${q({ saved: existing ? "room" : "added" })}`);
}

/* ------------------------------ cycles ------------------------------ */

/*
 * A run's dates are judged by lib/runs.ts before anything is written, and a
 * refusal lands on the box it is about with what was typed kept (KeepTyped on
 * the form). Start the run never closes a run. It used to close the run that
 * was on, dated the day before the new flip, so a double press or a tab drawn
 * before somebody else's start left a run that ended before it began.
 */

/** Run ids are longer than the 40 characters other ids get: room ids are inside some. */
const runId = (fd: FormData) => str(fd, "cycleId", 80);

/**
 * Write a run's new dates and everything that follows from them: the run,
 * the flip and planned-harvest items it wrote on the calendar, and the
 * entries its dates claim or let go (refile). `others` are the room's other
 * runs. `skip` is a calendar item the caller is saving itself.
 */
async function writeRun(facility: Facility, before: Cycle, next: Cycle, today: string, others: Cycle[], skip?: string): Promise<void> {
  await store.saveCycle(next);
  for (const e of await store.eventsForCycle(facility.id, next.id)) {
    if (e.id === skip || e.source !== "auto") continue;
    const moved: CalEvent = { ...e };
    if (e.kind === "flip") moved.date = next.flipDate;
    else if (e.kind === "harvest" && next.status === "active" && next.plannedHarvest) moved.date = next.plannedHarvest;
    else if (e.kind === "harvest" && next.status === "harvested" && next.harvestedOn) {
      moved.date = next.harvestedOn;
      // A run closed by starting the next one left its harvest open on the calendar.
      moved.doneAt ??= Date.now();
      moved.doneBy ??= next.correctedBy;
    } else continue;
    if (moved.date === e.date && moved.doneAt === e.doneAt) continue;
    await store.saveEvent({ ...moved, updatedAt: Date.now() });
  }
  // Entries move only when the run's days do. A dry weight added a week after
  // the harvest used to refile the whole run, and took back the day the next
  // run had flipped on.
  if (sameDays(before, next)) return;
  const from = before.flipDate < next.flipDate ? before.flipDate : next.flipDate;
  for (const c of refile(await store.checkinsForRun(next.roomId, next.id, from, today), next, today, others)) await store.saveCheckin(c);
}

export async function startCycle(fd: FormData): Promise<void> {
  const { facility, today, who: session } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const room = await store.room(str(fd, "roomId", 40));
  if (!room || room.facilityId !== facility.id) redirect(`${base}/rooms`);
  const here = `${base}/rooms/${room.id}`;
  const flipDate = str(fd, "flipDate", 10) || today;
  const planned = str(fd, "plannedHarvest", 10);
  const genetic = str(fd, "genetic", 120) || room.genetics;
  const draft = { flipDate, plannedHarvest: planned || undefined, status: "active" as const };
  // The dates alone first, so a refused send is refused again if it comes twice.
  const wrong = checkRun(draft, today);
  if (wrong) redirect(`${here}${q({ err: wrong.err })}#run`);
  // A second press of the same form writes nothing and lands where the first did.
  if (!(await once(fd.get("once")))) redirect(`${here}${q({ saved: (await store.activeCycle(room.id)) ? "run" : undefined })}#run`);
  const others = (await store.cycles(facility.id)).filter((c) => c.roomId === room.id);
  const on = others.find((c) => c.status === "active");
  if (on) {
    // The same run sent again (Back and Start, or a second phone a moment later) is the run that is on.
    if (on.flipDate === flipDate && on.genetic === genetic) redirect(`${here}${q({ saved: "run" })}#run`);
    redirect(`${here}${q({ err: "running" })}#run`);
  }
  const clash = overlapping(draft, others);
  if (clash) redirect(`${here}${q({ err: "overlap", with: clash.id })}#run`);
  // Two phones that record the same flip at the same moment both get past the
  // checks above, so they must write the same run: its id comes from the room
  // and the flip, as an entry's comes from the room and the day, and its two
  // calendar items take theirs from it. A run corrected away from its first
  // flip keeps the id it was born with, so a taken id falls back to a new one.
  const fixed = `cyc_${room.id}_${flipDate}`;
  const id = (await store.cycle(fixed)) ? newId("cyc") : fixed;
  const itemId = (k: string) => (`ev_${id.slice(4)}_${k}`.length <= 40 ? `ev_${id.slice(4)}_${k}` : newId("ev"));
  const cycle: Cycle = {
    id,
    facilityId: facility.id,
    roomId: room.id,
    genetic,
    flipDate,
    plannedHarvest: planned || addDays(flipDate, Math.max(1, room.flowerDays) - 1),
    status: "active",
    createdAt: Date.now(),
  };
  await store.saveCycle(cycle);
  // The crop clock writes its own milestones. Source "auto" so they read as such.
  const who = (await isAdmin()) ? "rgs" : "client";
  const mk = (date: string, title: string, kind: EventKind): CalEvent => ({
    id: itemId(kind === "flip" ? "f" : "h"),
    facilityId: facility.id,
    roomId: room.id,
    cycleId: cycle.id,
    date,
    title,
    kind,
    owner: "client",
    source: "auto",
    createdBy: who,
    createdAt: Date.now(),
  });
  // The flip has happened by the time it is recorded, so it is born done.
  await store.saveEvent({ ...mk(flipDate, `${room.name} flipped`, "flip"), doneAt: Date.now(), doneBy: who });
  await store.saveEvent(mk(cycle.plannedHarvest!, `${room.name} planned harvest`, "harvest"));
  // Entries already made from the flip on belong to this run, with its flower
  // days. A flip recorded a few days late used to leave them on the run before.
  for (const c of refile(await store.checkinsForRun(room.id, cycle.id, flipDate, today), cycle, today, others)) await store.saveCheckin(c);
  await record({ facility, who: session }, `started a run in ${room.name}, flipped ${dayWords(flipDate)}`, `${here}#run`);
  revalidatePath(base, "layout");
  redirect(`${here}${q({ saved: "run" })}#run`);
}

export async function endCycle(fd: FormData): Promise<void> {
  const { facility, today, who: session } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const cycle = await store.cycle(runId(fd));
  if (!cycle || cycle.facilityId !== facility.id) redirect(`${base}/rooms`);
  const here = `${base}/rooms/${cycle.roomId}`;
  const on = str(fd, "harvestedOn", 10) || today;
  const dry = num(fd, "dryGrams");
  const wrong: RunErr | null = !isISODate(on) ? "harvest-date" : on > today ? "harvest-future" : on < cycle.flipDate ? "harvest-before-flip" : dry !== undefined && (bad(dry) || dry < 0) ? "grams" : null;
  if (wrong) redirect(`${here}${q({ err: wrong })}#run`);
  if (!(await once(fd.get("once")))) redirect(`${here}${q({ saved: "harvest", run: cycle.id })}#run`);
  // The form names the run it closes. A run that is no longer on is left as
  // it is: a tab drawn before the harvest was recorded used to close it again,
  // move its harvest date to today and wipe its weight and note.
  if (cycle.status !== "active") redirect(`${here}${q({ err: "closed", run: cycle.id })}#run`);
  const room = await store.room(cycle.roomId);
  cycle.status = "harvested";
  cycle.harvestedOn = on;
  cycle.outcome = { dryGrams: dry, note: str(fd, "note", 1000) };
  // The targets the run ended with, so its charts keep them after the room's
  // setpoints change for the next run.
  if (room) cycle.targets = room.targets;
  await store.saveCycle(cycle);
  // The run's planned-harvest milestone is done now, on the day it was done.
  const who = (await isAdmin()) ? "rgs" : "client";
  for (const e of await store.eventsForCycle(facility.id, cycle.id)) {
    if (e.kind === "harvest" && !e.doneAt) {
      e.date = cycle.harvestedOn;
      e.doneAt = Date.now();
      e.doneBy = who;
      e.updatedAt = Date.now();
      await store.saveEvent(e);
    }
  }
  await record({ facility, who: session }, `recorded a harvest on ${dayWords(on)}`, `${here}/runs/${cycle.id}`);
  revalidatePath(base, "layout");
  redirect(`${here}${q({ saved: "harvest", run: cycle.id })}#run`);
}

/**
 * Correct this run: its genetic and flip, and its planned harvest while it is
 * on, or its harvest date, dry weight and note once it is finished. Anyone who
 * can start a run can correct one. The run's calendar items and its entries
 * follow the new dates (writeRun).
 */
export async function saveRun(fd: FormData): Promise<void> {
  const { facility, viewer, today, who } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const cycle = await store.cycle(runId(fd));
  if (!cycle || cycle.facilityId !== facility.id) redirect(`${base}/rooms`);
  const room = await store.room(cycle.roomId);
  if (!room || room.facilityId !== facility.id) redirect(`${base}/rooms`);
  const here = `${base}/rooms/${room.id}/runs/${cycle.id}`;
  // A form drawn while the run was on and sent after it was closed (or the
  // other way round) holds the wrong boxes for it.
  if (str(fd, "status", 10) !== cycle.status) redirect(`${here}${q({ err: "changed" })}#correct`);
  const finished = cycle.status === "harvested";
  const flipDate = str(fd, "flipDate", 10);
  const planned = finished ? undefined : str(fd, "plannedHarvest", 10) || undefined;
  const harvestedOn = finished ? str(fd, "harvestedOn", 10) : undefined;
  const others = (await store.cycles(facility.id)).filter((c) => c.roomId === room.id && c.id !== cycle.id);
  const draft = { id: cycle.id, flipDate, plannedHarvest: planned, harvestedOn, status: cycle.status };
  // A correction that keeps the run's days is not refused for days another
  // run already shares with it (a harvest the old code moved to today): that
  // is the other run's to correct, and this one could not save its genetic.
  const wrong = checkRun(draft, today, sameDays(draft, cycle) ? [] : others);
  if (wrong) redirect(`${here}${q({ err: wrong.err, with: wrong.with, at: wrong.field })}#correct`);
  const dry = finished ? num(fd, "dryGrams") : undefined;
  if (dry !== undefined && (bad(dry) || dry < 0)) redirect(`${here}${q({ err: "grams" })}#correct`);
  const next: Cycle = {
    ...cycle,
    genetic: str(fd, "genetic", 120),
    flipDate,
    // A blank planned harvest goes back to the room's flower duration.
    plannedHarvest: finished ? cycle.plannedHarvest : (planned ?? addDays(flipDate, Math.max(1, room.flowerDays) - 1)),
    ...(finished ? { harvestedOn, outcome: { dryGrams: dry, note: str(fd, "note", 1000) } } : {}),
    correctedAt: Date.now(),
    correctedBy: viewer,
  };
  await writeRun(facility, cycle, next, today, others);
  await record({ facility, who }, `changed a run in ${room.name}`, here);
  revalidatePath(base, "layout");
  redirect(`${here}${q({ saved: "run" })}`);
}

/**
 * Remove a run that holds nothing: no entry, and no dry weight or note from
 * its harvest. A double press on Start the run used to leave one behind,
 * closed the day before its flip. Its own flip and planned-harvest items go
 * with it. A run that a stale tab started had closed the run that was on;
 * removing it puts that run back on (reopenable).
 */
export async function removeRun(fd: FormData): Promise<void> {
  const { facility, viewer, today, who } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const cycle = await store.cycle(runId(fd));
  if (!cycle || cycle.facilityId !== facility.id) redirect(`${base}/rooms`);
  const roomHref = `${base}/rooms/${cycle.roomId}`;
  const end = cycle.status === "active" ? today : (cycle.harvestedOn ?? today);
  const held = runReadings(await store.checkinsForRun(cycle.roomId, cycle.id, cycle.flipDate, end), cycle).length;
  if (!holdsNothing(cycle, held)) redirect(`${roomHref}/runs/${cycle.id}${q({ err: "kept" })}#correct`);
  const others = (await store.cycles(facility.id)).filter((c) => c.roomId === cycle.roomId && c.id !== cycle.id);
  const back = reopenable(cycle, others, today);
  for (const e of await store.eventsForCycle(facility.id, cycle.id)) if (e.source === "auto" && (e.kind === "flip" || e.kind === "harvest")) await store.deleteEvent(e.id);
  await store.deleteCycle(cycle.id);
  if (back) {
    const closed = others.find((c) => c.id === back.id)!;
    await writeRun(facility, closed, { ...back, correctedAt: Date.now(), correctedBy: viewer }, today, others.filter((c) => c.id !== back.id));
  }
  await record({ facility, who }, back ? "reopened a run" : "removed a run", `${roomHref}#run`);
  revalidatePath(base, "layout");
  redirect(`${roomHref}${q({ saved: back ? "reopened" : "removed", run: back?.id })}#run`);
}

/**
 * File the entries on a run's days under it (refile), as Start the run has
 * done since 2026-11-28. A run started before then can hold its first days
 * under the run before it; its page offers this with the count.
 */
export async function refileRun(fd: FormData): Promise<void> {
  const { facility, today } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const cycle = await store.cycle(runId(fd));
  if (!cycle || cycle.facilityId !== facility.id) redirect(`${base}/rooms`);
  const here = `${base}/rooms/${cycle.roomId}/runs/${cycle.id}`;
  const others = (await store.cycles(facility.id)).filter((c) => c.roomId === cycle.roomId && c.id !== cycle.id);
  const end = cycle.status === "active" ? today : (cycle.harvestedOn ?? today);
  const moved = refile(await store.checkinsForRun(cycle.roomId, cycle.id, cycle.flipDate, end), cycle, today, others);
  for (const c of moved) await store.saveCheckin(c);
  revalidatePath(base, "layout");
  // The top of the page, where the line that offered it was: a landing on #entries would be pulled back up by the saved line.
  redirect(`${here}${q({ saved: "refiled", n: String(moved.length) })}`);
}

/**
 * A run's own flip or planned harvest moved on the calendar moves the run's
 * date with it, or Home and the room keep the old one. It is judged like any
 * correction of the run: the code of a refusal, or null when it was written.
 */
async function moveRunWith(facility: Facility, e: CalEvent, date: string, viewer: Viewer): Promise<RunErr | null> {
  const run = e.cycleId ? await store.cycle(e.cycleId) : null;
  if (!run || run.facilityId !== facility.id) return null;
  const today = todayIn(facility.timezone);
  const next: Cycle = { ...run, correctedAt: Date.now(), correctedBy: viewer };
  if (e.kind === "flip") next.flipDate = date;
  else if (run.status === "active") next.plannedHarvest = date;
  else next.harvestedOn = date;
  const others = (await store.cycles(facility.id)).filter((c) => c.roomId === run.roomId && c.id !== run.id);
  const wrong = checkRun({ ...next, plannedHarvest: next.status === "active" ? next.plannedHarvest : undefined }, today, sameDays(next, run) ? [] : others);
  if (wrong) return wrong.err;
  await writeRun(facility, run, next, today, others, e.id);
  return null;
}

/* ------------------------------ check-ins ------------------------------ */

/**
 * One entry per room per day. Entering more later the same day adds to it:
 * temperature in the morning, runoff in the afternoon, and both land on the
 * same record, which is what lets a task tick the moment its part is in. The
 * form shows what is saved, so an emptied box takes that reading out (see
 * WHAT AN EMPTY BOX MEANS below); a zone that is re-entered replaces that
 * zone's reads.
 *
 * Readings are read as the form reads them (lib/entry.ts): a decimal comma is
 * a point, a comma that could be read two ways is refused, and so is a number
 * outside its box's limits. Each is rounded to the places its box keeps.
 */
export async function saveCheckin(fd: FormData): Promise<void> {
  const { facility, viewer, today, who } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const room = await store.room(str(fd, "roomId", 40));
  if (!room || room.facilityId !== facility.id) redirect(`${base}/checkin${q({ err: "room" })}`);

  const day = str(fd, "day", 10) || today;
  const back = `${base}/checkin?room=${room.id}${isISODate(day) ? `&day=${day}` : ""}`;
  // A reading cannot belong to a day that has not happened in the facility's timezone.
  if (!isISODate(day) || day > today) redirect(`${base}/checkin?room=${room.id}&err=date`);

  const fields = ["tempF", "rh", "ppfd", "co2", "feedEc", "feedPh", "shotMin", "shotsPerDay", "substrateWc", "substrateEc", "dryback"] as const;
  const values: Partial<Record<(typeof fields)[number], number>> = {};
  for (const f of fields) {
    const v = cleanReading(str(fd, f, 40), CHECKIN_FIELDS.find((d) => d.id === f)!);
    if (bad(v)) redirect(`${back}&err=${f}`);
    if (v !== undefined) values[f] = v;
  }

  const zoneCount = Math.max(1, Math.floor(room.feedZones ?? 1));
  const submitted: ZoneRead[] = [];
  for (let z = 1; z <= zoneCount; z++) {
    for (const { k, source, n } of ZONE_SLOTS) {
      const read: Partial<Record<(typeof ZONE_PARTS)[number]["k"], number>> = {};
      for (const p of ZONE_PARTS) {
        const v = cleanReading(str(fd, `z${z}_${k}_${p.k}`, 40), p);
        if (bad(v)) redirect(`${back}&err=z${z}_${k}_${p.k}`);
        if (v !== undefined) read[p.k] = v;
      }
      const { ec, ph, ml } = read;
      if (ec !== undefined || ph !== undefined || ml !== undefined) submitted.push({ zone: z, source, n, ec, ph, ml });
    }
  }

  const existing = await store.checkinForDay(room.id, day);
  // WHAT AN EMPTY BOX MEANS. The form shows everything on file and posts every
  // box back, so when it was drawn from the entry as it stands now, an empty
  // box means "take this out": that is the only way a wrong number can be
  // removed. The form carries the save time of the entry it was drawn from
  // (`seen`). If the entry has been saved again since, by somebody else or in
  // another tab, this form is out of date and its empty boxes mean nothing:
  // then it only ADDS, reading by reading, and never removes.
  const seen = Number(str(fd, "seen", 20)) || 0;
  const upToDate = !existing || existing.at <= seen;
  // On a form that is out of date, a box left as it was drawn holds the older
  // save, and posting it back undid the newer one (a CO2 of 1180 went back to
  // 1150). The page sends the boxes the person changed (`changed`), and then
  // only those count. A form sent with scripts off, or drawn by the code
  // before this, sends no list, and every box it holds counts.
  const changed = fd.has("changed") ? new Set(str(fd, "changed", 4000).split(" ")) : null;
  const counts = (name: string) => upToDate || !changed || changed.has(name);

  const readings: Partial<Record<(typeof fields)[number], number>> = {};
  for (const f of fields) {
    // A box the form did not show at all (shot length, on a room with a schedule) is left as it was.
    const keep = !upToDate || !fd.has(f);
    const v = (counts(f) ? values[f] : undefined) ?? (keep ? existing?.[f] : undefined);
    if (v !== undefined) readings[f] = v;
  }

  const zones = zonesAfter(submitted, existing?.zones, upToDate, changed);

  const typed = str(fd, "observations", 3000);
  const observations = upToDate ? typed : (counts("observations") && typed) || existing?.observations || "";
  // With nowhere to keep a file, one that arrives anyway counts for nothing.
  // It must not turn an otherwise empty form into an entry that holds nothing.
  const canStore = !!process.env.BLOB_READ_WRITE_TOKEN;
  const photo = fd.get("photo");
  const sheet = fd.get("sheet");
  const photoSent = canStore && photo instanceof File && photo.size > 0;
  const sheetSent = canStore && sheet instanceof File && sheet.size > 0;
  // A photo the site does not keep (a HEIF, a TIFF, over 4 MB) is left off
  // and the form says so. It used to refuse the whole entry, and every typed
  // reading went with it. The form converts or refuses most of them before
  // the send; this is for the rest, and for a form sent with scripts off.
  const hasPhoto = photoSent && photoFits(photo);
  const hasSheet = sheetSent && photoFits(sheet);
  // "Take it off this day" on the form sends the address of the photo it was
  // ticked beside, so it only ever takes off that one: a form drawn before a
  // newer photo arrived, or a tick put back from a copy kept on the phone,
  // cannot take off the newer one. A new photo wins over the tick. A form
  // drawn by the code before this one sends sheetRemove=yes, for the sheet on file.
  const ticked = (name: string, url: string | undefined, before = false) => {
    const v = str(fd, name, 600);
    return !!url && (v === url || (before && v === "yes"));
  };
  const dropSheet = !hasSheet && ticked("sheetRemove", existing?.sheetUrl, true);
  const dropPhoto = !hasPhoto && ticked("photoRemove", existing?.photoUrl);
  const keepsSheet = !!existing?.sheetUrl && !dropSheet;
  const keepsPhoto = !!existing?.photoUrl && !dropPhoto;
  if (!existing && Object.keys(values).length === 0 && submitted.length === 0 && !typed && !hasPhoto && !hasSheet) {
    redirect(`${back}&err=${photoSent ? "photo" : sheetSent ? "sheet" : "empty"}`);
  }

  // An entry that predates runoff by zone carries single runoff figures and no
  // zone reads. The zone boxes are empty for it, and that must not erase them.
  const legacyRunoff = !existing?.zones?.length ? { runoffEc: existing?.runoffEc, runoffPh: existing?.runoffPh, runoffMl: existing?.runoffMl } : {};
  const agg = zones.length ? runoffFromZones(zones) : legacyRunoff;

  // Everything was cleared: the day has no entry any more.
  if (existing && Object.keys(readings).length === 0 && zones.length === 0 && !observations && !hasPhoto && !hasSheet && !keepsSheet && !keepsPhoto && !existing.videoUrl && agg.runoffEc === undefined && agg.runoffMl === undefined) {
    await store.deleteCheckin(existing.id);
    if (existing.sheetUrl) await dropStored(existing.sheetUrl);
    if (existing.photoUrl) await dropStored(existing.photoUrl);
    await record({ facility, who }, `cleared the entry for ${room.name}, ${dayWords(day)}`, `${base}/rooms/${room.id}#entries`);
    revalidatePath(base, "layout");
    redirect(`${base}/rooms/${room.id}${q({ saved: "cleared" })}#tasks`);
  }

  const cycle = await store.activeCycle(room.id);
  // A day before the flip belongs to no run, or to an earlier one. Giving it
  // the current run's id dropped it from every chart.
  const inRun = cycle && day >= cycle.flipDate ? cycle : null;
  // The day's volume comes from the room's schedule when it has one, so the
  // grower is not asked to retype what the controller already runs.
  const built = buildSchedule(room.schedule, room.emittersPerPlant, room.emitterGph, room.containerGal);
  const dailyMl =
    built.dailyMl > 0
      ? built.dailyMl
      : irrigation({ emittersPerPlant: room.emittersPerPlant, emitterGph: room.emitterGph, shotMin: readings.shotMin ?? 0, shotsPerDay: readings.shotsPerDay ?? 0 }).dailyMl;

  const checkin: Checkin = {
    // One id per room and day, so two first saves at the same moment land on
    // one record and the second does not become a duplicate entry.
    id: existing?.id ?? `chk_${room.id}_${day}`,
    facilityId: facility.id,
    roomId: room.id,
    cycleId: existing?.cycleId ?? inRun?.id,
    at: Date.now(),
    day,
    dayOfFlower: existing?.dayOfFlower ?? dayOf(inRun, day),
    ...readings,
    ...agg,
    feedMl: dailyMl > 0 ? dailyMl : undefined,
    runoffPct: agg.runoffMl !== undefined && dailyMl > 0 ? (agg.runoffMl / dailyMl) * 100 : undefined,
    zones: zones.length ? zones : undefined,
    observations,
    photoUrl: keepsPhoto ? existing?.photoUrl : undefined,
    // The video is attached on its own, by attachVideo, and a save of the boxes never drops it.
    videoUrl: existing?.videoUrl,
    sheetUrl: keepsSheet ? existing?.sheetUrl : undefined,
    submittedBy: viewer,
    // Who typed it, when they signed in by name (lib/people.ts). The consultant adding to a grower's entry leaves no name.
    by: who.viewer === "client" && who.person ? { id: who.person.id, name: who.person.name } : undefined,
    // The consultant's review stays on the entry. A grower's save after it
    // is newer than it, which puts the entry back in his queue (lib/review.ts).
    review: existing?.review,
  };

  // The canopy photo and the photo of the paper runoff sheet ride to Vercel
  // Blob when the hosting has a store. With no token the entry saves without
  // them and the form says so beforehand. Only an image, served as the image
  // type WE name (photoExt), at a URL nobody can guess from the ids: a
  // public blob host must never serve an uploaded file with a content type
  // the browser supplied.
  const left: string[] = [];
  if (photoSent && !hasPhoto) left.push("photo");
  if (sheetSent && !hasSheet) left.push("sheet");
  if (hasPhoto || hasSheet) {
    const { put } = await import("@vercel/blob");
    // Storage that does not answer costs the photo, not the readings.
    const send = async (f: File, name: string): Promise<string | undefined> => {
      try {
        return (await put(`${facility.slug}/${room.id}/${name}.${photoExt(f.type)}`, f, { access: "public", contentType: f.type, addRandomSuffix: true })).url;
      } catch {
        left.push("store");
        return undefined;
      }
    };
    if (hasPhoto) checkin.photoUrl = (await send(photo, `${day}-${checkin.id}`)) ?? checkin.photoUrl;
    if (hasSheet) checkin.sheetUrl = (await send(sheet, `${day}-sheet-${checkin.id}`)) ?? checkin.sheetUrl;
  }

  // The day's video is attached on its own and can land while this save is on
  // its way, which the photos above make seconds long. It is read again just
  // before the write, so a save never takes a video off the day or puts a
  // removed one back, and the save time is the write's.
  checkin.videoUrl = (await store.checkinForDay(room.id, day))?.videoUrl;
  checkin.at = Date.now();
  await store.saveCheckin(checkin);
  // Files this save took off the entry leave storage once the entry is right:
  // a photo or a sheet that was ticked off, and one that a new one replaced.
  // Without this every retake was kept, and paid for, for good.
  for (const old of [existing?.photoUrl, existing?.sheetUrl]) {
    if (old && old !== checkin.photoUrl && old !== checkin.sheetUrl) await dropStored(old);
  }
  await record({ facility, who }, `${existing ? "changed" : "entered"} ${room.name} for ${dayWords(day)}`, `${base}/rooms/${room.id}#entries`);
  revalidatePath(base, "layout");
  // A photo left off lands back on the form, which says so and takes it again.
  // So does a save made while the day's video is still going up (stay): the
  // form moves on to the room once the video is on.
  const code = left.includes("store") ? "store" : left.length === 2 ? "photos" : left[0];
  if (code) redirect(`${back}&saved=${code}`);
  if (str(fd, "stay", 1) === "1") redirect(`${back}&saved=entry`);
  // A day caught up later says which day it was, beside the week it landed in.
  redirect(`${base}/rooms/${room.id}${q({ saved: "checkin", day: day !== today ? day : undefined })}#tasks`);
}

/* ------------------------------ the canopy video ------------------------------ */

type VideoResult = { ok: true; at: number; url: string | null } | { ok: false; error: string };
type VideoInput = { slug: string; roomId: string; day: string; url?: string };

/** The readings an entry can hold. An entry with none of these, no words and no files is no entry. */
const HELD = ["tempF", "rh", "ppfd", "co2", "feedEc", "feedPh", "shotMin", "shotsPerDay", "substrateWc", "substrateEc", "dryback", "runoffEc", "runoffPh", "runoffMl"] as const;
const bare = (c: Checkin) => HELD.every((k) => c[k] === undefined) && !c.zones?.length && !c.observations && !c.photoUrl && !c.videoUrl && !c.sheetUrl;

/** Take a stored file away. If storage does not answer, the entry is still right and the file is an orphan that costs pennies. */
async function dropStored(url: string): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { del } = await import("@vercel/blob");
    await del(url, { abortSignal: AbortSignal.timeout(8000) });
  } catch {
    /* see above */
  }
}

/**
 * Whether a stored file opens the way a video does (looksLikeVideo). Only the
 * first bytes are read. If storage will not say, the checks before this one
 * stand: the address, the path and the type are already confirmed.
 */
async function opensLikeVideo(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { Range: "bytes=0-15" }, cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (!res.ok || !res.body) return true;
    const reader = res.body.getReader();
    const first = await reader.read();
    void reader.cancel().catch(() => {});
    return !!first.value && looksLikeVideo(first.value);
  } catch {
    return true;
  }
}

async function videoGate(input: VideoInput): Promise<{ error: string } | { facility: Facility; viewer: Viewer; room: Room; day: string }> {
  const { facility, viewer, today } = await gate(String(input?.slug ?? "").slice(0, 40));
  const room = await store.room(String(input?.roomId ?? "").slice(0, 40));
  const day = String(input?.day ?? "").slice(0, 10);
  if (!room || room.facilityId !== facility.id) return { error: "That room is not part of this facility." };
  if (!isISODate(day) || day > today) return { error: "That day has not happened yet." };
  if (!process.env.BLOB_READ_WRITE_TOKEN) return { error: "Video uploads are not switched on for this site." };
  // The storage library retries a failing request ten times, which is minutes. Two is enough to ride out a blip.
  process.env.VERCEL_BLOB_RETRIES ??= "2";
  return { facility, viewer, room, day };
}

/**
 * Write a finished upload on the room's day. Called by the browser, so the
 * address it sends is not believed: storage is asked about it with OUR key,
 * which only answers for files in our own store, and the file has to sit
 * under this facility, this room and this day and be a video. A day with no
 * entry yet gets one that holds only the video.
 */
export async function attachVideo(input: VideoInput): Promise<VideoResult> {
  const g = await videoGate(input);
  if ("error" in g) return { ok: false, error: g.error };
  const { facility, viewer, room, day } = g;
  const { head, del } = await import("@vercel/blob");
  let stored: { url: string; pathname: string; contentType: string; size: number };
  try {
    stored = await head(String(input?.url ?? "").slice(0, 600), { abortSignal: AbortSignal.timeout(8000) });
  } catch {
    return { ok: false, error: "The video did not reach storage. Pick it again." };
  }
  if (!stored.pathname.startsWith(videoPrefix(facility.slug, room.id, day)) || !stored.contentType.startsWith("video/")) {
    return { ok: false, error: "That file does not belong to this room and day." };
  }
  // An empty file, or one renamed .mp4, ticked the canopy line and then would not play.
  if (stored.size === 0 || !(await opensLikeVideo(stored.url))) {
    try {
      await del(stored.url, { abortSignal: AbortSignal.timeout(8000) });
    } catch {
      /* an orphan in storage costs pennies */
    }
    return { ok: false, error: "That file is empty or is not a video, so it was not attached. Record the video again, then pick it." };
  }

  const existing = await store.checkinForDay(room.id, day);
  const replaced = existing?.videoUrl;
  const at = Date.now();
  let checkin: Checkin;
  if (existing) checkin = { ...existing, videoUrl: stored.url, at };
  else {
    const cycle = await store.activeCycle(room.id);
    const inRun = cycle && day >= cycle.flipDate ? cycle : null;
    checkin = { id: `chk_${room.id}_${day}`, facilityId: facility.id, roomId: room.id, cycleId: inRun?.id, at, day, dayOfFlower: dayOf(inRun, day), observations: "", videoUrl: stored.url, submittedBy: viewer };
  }
  await store.saveCheckin(checkin);
  // The one it replaces is removed from storage, or every retake would be kept and paid for.
  if (replaced && replaced !== stored.url) {
    try {
      await del(replaced, { abortSignal: AbortSignal.timeout(8000) });
    } catch {
      /* an orphan in storage costs pennies; the entry is right */
    }
  }
  revalidatePath(`/f/${facility.slug}`, "layout");
  return { ok: true, at, url: stored.url };
}

/** Take the video off a day. If the video was all the day held, the day has no entry afterwards. */
export async function removeVideo(input: VideoInput): Promise<VideoResult> {
  const g = await videoGate(input);
  if ("error" in g) return { ok: false, error: g.error };
  const { facility, room, day } = g;
  const existing = await store.checkinForDay(room.id, day);
  if (!existing?.videoUrl) return { ok: true, at: existing?.at ?? 0, url: null };
  const { del } = await import("@vercel/blob");
  try {
    await del(existing.videoUrl, { abortSignal: AbortSignal.timeout(8000) });
  } catch {
    return { ok: false, error: "Storage did not answer, so the video is still there. Try again." };
  }
  const at = Date.now();
  const next: Checkin = { ...existing, at };
  delete next.videoUrl;
  if (bare(next)) await store.deleteCheckin(existing.id);
  else await store.saveCheckin(next);
  revalidatePath(`/f/${facility.slug}`, "layout");
  return { ok: true, at: bare(next) ? 0 : at, url: null };
}

/* ------------------------------ the task list ------------------------------ */

/** Tick a task by hand, or untick it. The period is worked out here, never trusted from the form. */
export async function toggleTask(fd: FormData): Promise<void> {
  const { facility, viewer, today } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const room = await store.room(str(fd, "roomId", 40));
  if (!room || room.facilityId !== facility.id) redirect(base);
  const back = safePath(str(fd, "back", 200), `${base}/rooms/${room.id}#tasks`);
  const task = (facility.tasks?.length ? facility.tasks : DEFAULT_TASKS).find((t) => t.id === str(fd, "taskId", 40));
  const day = str(fd, "day", 10) || today;
  const period = task && isISODate(day) && day <= today ? periodFor(task, day) : null;
  if (!task || !period) redirect(back);
  const tick = { id: tickKey(room.id, task.id, period), facilityId: facility.id, roomId: room.id, taskId: task.id, period, at: Date.now(), by: viewer };
  // The boxes post the state they want, so a double press cannot undo itself.
  // A page drawn before that sends nothing, and toggles as it always did.
  const want = str(fd, "done", 1);
  if (want === "1" || want === "0") await store.setTick(tick, want === "1");
  else await store.toggleTick(tick);
  revalidatePath(base, "layout");
  redirect(back);
}

const CADENCES = ["weekdays", "daily", "weekly"] as const;
const AUTOS = ["none", "environment", "runoff", "photo", "notes", "substrate", "assigned"] as const;

/** The consultant's editor for a facility's list. A blank title removes the row. */
export async function saveTasks(fd: FormData): Promise<void> {
  const { facility } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  if (str(fd, "reset", 4) === "yes") {
    await store.saveFacility({ ...facility, tasks: undefined, updatedAt: Date.now() });
    redirect(`${base}/profile${q({ saved: "tasks" })}#tasks`);
  }
  const tasks: TaskTemplate[] = [];
  for (let i = 0; i < 40; i++) {
    const title = str(fd, `title_${i}`, 140);
    if (!title) continue;
    const cadence = str(fd, `cadence_${i}`, 10) as TaskTemplate["cadence"];
    const auto = str(fd, `auto_${i}`, 12) as TaskAuto;
    tasks.push({
      id: str(fd, `id_${i}`, 40) || `t${Date.now().toString(36)}${i}`,
      title,
      cadence: (CADENCES as readonly string[]).includes(cadence) ? cadence : "weekdays",
      auto: (AUTOS as readonly string[]).includes(auto) ? auto : "none",
    });
  }
  await store.saveFacility({ ...facility, tasks: tasks.length ? tasks : undefined, updatedAt: Date.now() });
  revalidatePath(base, "layout");
  redirect(`${base}/profile${q({ saved: "tasks" })}#tasks`);
}

/* ------------------------------ sensor platforms ------------------------------ */

/**
 * Which platform a facility runs and how the consultant sees it: the address
 * of its live graphs, and the API key the vendor issued.
 *
 * There is no username or password box, and there will not be one: no vendor
 * offers a way for another app to sign in with them. An API key is what all
 * three issue instead. A key typed here is sealed before it is stored and is
 * never sent back to the page. Leaving the box empty keeps the key on file;
 * ticking "remove" deletes it. A deployment with no database (the demo)
 * stores no keys at all.
 */
export async function saveSensors(fd: FormData): Promise<void> {
  const { facility, who } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const canStore = secretsReady() && store.backend !== "pglite-memory";
  const before = facility.sensors ?? [];
  const sensors: SensorConnection[] = [];
  // Rows, by their place in the saved list, whose address was changed to
  // https or could not be kept, or whose key the tick took off. The page
  // names them in its confirmation, so a tick pressed by mistake shows.
  const upgraded: number[] = [];
  const declined: number[] = [];
  const keyOff: number[] = [];
  for (let i = 0; i < 4; i++) {
    const platform = str(fd, `platform_${i}`, 40);
    if (!platform) continue;
    const samePlatform = before[i]?.platform === platform;
    // Only an https link is ever rendered as a link. An http address is kept
    // as https (it was dropped while the page said saved); anything that is
    // not a web address leaves the row's old one in place.
    const link = liveLink(str(fd, `liveUrl_${i}`, 300));
    if (link.ok && link.upgraded) upgraded.push(sensors.length);
    if (!link.ok) declined.push(sensors.length);
    const liveUrl = link.ok ? link.url : samePlatform ? before[i].liveUrl : "";
    // The key on file stays with its row only while the row is still the same platform.
    const kept = samePlatform ? before[i].key : undefined;
    const typed = str(fd, `key_${i}`, 400);
    const remove = str(fd, `keyRemove_${i}`, 4) === "yes";
    const key = typed && canStore ? { sealed: seal(typed), last4: typed.slice(-4), savedAt: Date.now() } : remove ? undefined : kept;
    if (kept && !key) keyOff.push(sensors.length);
    sensors.push({
      platform,
      account: str(fd, `account_${i}`, 120),
      access: str(fd, `access_${i}`, 40),
      liveUrl,
      note: str(fd, `note_${i}`, 300),
      ...(key ? { key } : {}),
    });
  }
  await store.saveFacility({ ...facility, sensors: sensors.length ? sensors : undefined, updatedAt: Date.now() });
  await record({ facility, who }, "changed the sensor platforms", `${base}/profile#sensors`);
  revalidatePath(base, "layout");
  redirect(`${base}/profile${q({ saved: "sensors", https: upgraded.join(","), kept: declined.join(","), nokey: keyOff.join(",") })}#sensors`);
}

/** Ask the vendor whether the key on file works. Aroya only: it is the one vendor whose check is documented in the open. */
export async function checkSensorKey(fd: FormData): Promise<void> {
  const { facility } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const i = Number(str(fd, "index", 2));
  const row = facility.sensors?.[i];
  if (!row?.key || row.platform !== "Aroya") redirect(`${base}/profile#sensors`);
  const plain = open(row.key.sealed);
  const check = plain
    ? await checkAroyaKey(plain)
    : { ok: false, text: "The key on file can no longer be read. Enter it again." };
  // The check can wait on Aroya for several seconds. Anything saved on the
  // facility meanwhile (the task list, the profile, this very key removed)
  // must not be undone by writing back the copy read before the wait.
  const now = (await store.facilityById(facility.id)) ?? facility;
  const sensors = (now.sensors ?? []).map((s) => (s.key && s.key.sealed === row.key!.sealed ? { ...s, key: { ...s.key, check: { at: Date.now(), ...check } } } : s));
  await store.saveFacility({ ...now, sensors, updatedAt: Date.now() });
  revalidatePath(base, "layout");
  // The row, so the confirmation can give Aroya's answer itself.
  redirect(`${base}/profile${q({ saved: "keycheck", row: String(i) })}#sensors`);
}

/** Why an export could not be read, by the reader's own sentence, for the room page's message. */
const READ_ERR: Record<string, string> = {
  "That file has no rows to draw.": "export-rows",
  "None of the columns look like water content, EC, temperature, humidity, VPD or CO₂.": "export-cols",
  "The time column could not be read. It needs a date and a time on every row.": "export-time",
};

/** A sensor export, uploaded as a file or pasted, drawn on the room page as a graph. */
export async function uploadSeries(fd: FormData): Promise<void> {
  const { facility, viewer, today, who } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const room = await store.room(str(fd, "roomId", 40));
  if (!room || room.facilityId !== facility.id) redirect(base);
  const back = `${base}/rooms/${room.id}`;
  const file = fd.get("export");
  // A paste over the limit is refused, not cut short: a cut export would be
  // drawn as if it were the whole of it.
  const pasted = fd.get("paste");
  if (typeof pasted === "string" && pasted.length > PASTE_MAX_CHARS) redirect(`${back}${q({ err: "paste-size" })}#graphs`);
  let text = str(fd, "paste", PASTE_MAX_CHARS);
  let label = "Pasted export";
  if (file instanceof File && file.size > 0) {
    if (file.size > EXPORT_MAX_BYTES) redirect(`${back}${q({ err: "export-size" })}#graphs`);
    text = await file.text();
    label = file.name.replace(/[^\w .()-]/g, "").slice(0, 80) || "Export";
  }
  if (!text.trim()) redirect(`${back}${q({ err: "export-empty" })}#graphs`);
  // Stamps that name a zone, or count from 1970, are read onto the facility's clock.
  const parsed = parseSensorCsv(text, facility.timezone);
  if (parsed.error) redirect(`${back}${q({ err: READ_ERR[parsed.error] ?? "export-read" })}#graphs`);
  // Land where it is drawn. An export whose readings all fall in an earlier
  // run is drawn on that run's page, not on the run the room page charts.
  const runs = (await store.cycles(facility.id)).filter((c) => c.roomId === room.id);
  const charted = runs.find((c) => c.status === "active") ?? runs.filter((c) => c.status === "harvested").sort((a, b) => (b.harvestedOn ?? "").localeCompare(a.harvestedOn ?? ""))[0] ?? null;
  const span = { id: "", from: parsed.t[0], to: parsed.t[parsed.t.length - 1] };
  const own = exportsForRoom([span], runs, charted, today).length ? null : (runs.filter((c) => exportsOfRun([span], c, today).length).sort((a, b) => b.flipDate.localeCompare(a.flipDate))[0] ?? null);
  const landing = own ? `${back}/runs/${own.id}${q({ saved: "export" })}#sensors` : `${back}${q({ saved: "export" })}#graphs`;
  // A second send of the same form (a double tap) lands where the first did.
  if (!(await once(fd.get("once")))) redirect(landing);
  // One export often carries substrate and climate columns together. Each
  // kind is stored on its own, so its charts sit under the right heading and
  // the right line on the checklist ticks.
  for (const kind of ["substrate", "environment"] as const) {
    const cols = colsOfKind(parsed.cols, kind);
    if (!Object.keys(cols).length) continue;
    const units = kind === "environment" && parsed.units ? { units: parsed.units } : {};
    await store.saveSeries({ id: newId("ser"), facilityId: facility.id, roomId: room.id, kind, label, uploadedAt: Date.now(), by: viewer, t: parsed.t, cols, rows: parsed.rows, ...units });
  }
  await record({ facility, who }, `uploaded a sensor export for ${room.name}`, `${back}#irrigation`);
  revalidatePath(base, "layout");
  redirect(landing);
}

export async function deleteSeries(fd: FormData): Promise<void> {
  const { facility } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const s = await store.series(str(fd, "id", 40));
  if (s && s.facilityId !== facility.id) redirect(base);
  if (s) {
    await store.deleteSeries(s.id);
    revalidatePath(base, "layout");
  }
  // Back to the page it was removed from, with a line that says so. One that
  // is already gone (a second press) lands the same way.
  const [path, hash] = safePath(str(fd, "back", 300), s ? `${base}/rooms/${s.roomId}#graphs` : base).split("#");
  redirect(`${path}${path.includes("?") ? "&" : "?"}saved=export-removed${hash ? `#${hash}` : ""}`);
}

/* ------------------------------ scheduled items ------------------------------ */

/**
 * One-off dated work: a defoliation, a transplant, an action item from a
 * call. These sit under the room they belong to (Jake, 2026-11-16: the
 * timeframe and the room are not to be separated at the tab level) and, since
 * 2026-11-28, on the facility calendar as well, which reads the same events.
 * So every form says where to go back to.
 */
export async function saveEvent(fd: FormData): Promise<void> {
  const { facility, viewer, who } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const roomId = str(fd, "roomId", 40);
  const room = roomId ? await store.room(roomId) : null;
  const owned = room && room.facilityId === facility.id ? room : null;
  const back = safePath(str(fd, "back", 200), owned ? `${base}/rooms/${owned.id}#tasks` : base);
  const [path, hash] = back.split("#");
  const withErr = (err: string) => `${path}${path.includes("?") ? "&" : "?"}err=${err}${hash ? `#${hash}` : ""}`;
  const date = str(fd, "date", 10);
  if (!inCalendarYears(date)) redirect(withErr("date"));
  const title = str(fd, "title", 120);
  if (!title) redirect(withErr("title"));
  const id = str(fd, "id", 40);
  const existing = id ? await store.event(id) : null;
  if (existing && existing.facilityId !== facility.id) redirect(back);
  // An action assigned from a review (lib/review.ts) is the consultant's to change. The grower ticks it.
  if (existing?.source === "review" && viewer !== "rgs") redirect(back);
  // A run's own flip or planned harvest takes the run's date with it (runs
  // cluster, RA06). It runs before anything is written, so a date the run
  // refuses saves nothing. The change form's back already names the item, so
  // the refusal sits under its date and not on an empty form.
  const runItem = existing && isRunItem(existing) ? existing : null;
  if (runItem && date !== runItem.date) {
    const refused = await moveRunWith(facility, runItem, date, viewer);
    if (refused) redirect(withErr(refused));
  }
  // Land where the item shows, saying what happened. From the calendar, the
  // week the item is in: an item dated outside the week on screen used to
  // save and then seem to vanish. From a room, its list, which names the item
  // however far ahead it is.
  const onCalendar = path === `${base}/calendar` || path.startsWith(`${base}/calendar?`);
  const landing = (item?: string) => {
    const what = `&day=${date}${item ? `&item=${item}` : ""}${hash ? `#${hash}` : ""}`;
    return onCalendar ? `${base}/calendar?week=${weekStart(date)}&saved=${existing ? "changed" : "added"}${what}` : `${path}${path.includes("?") ? "&" : "?"}saved=event${what}`;
  };
  if (!(await once(fd.get("once")))) redirect(landing());
  // Laid over the stored item: a field this form did not send keeps its value.
  const e = mergeEvent(
    existing,
    {
      title,
      date,
      kind: fd.has("kind") ? str(fd, "kind", 12) : undefined,
      roomId: fd.has("roomId") ? (owned?.id ?? "") : undefined,
      owner: fd.has("owner") ? str(fd, "owner", 6) : undefined,
      note: fd.has("note") ? str(fd, "note", 1000) : undefined,
    },
    { id: newId("ev"), facilityId: facility.id, viewer, now: Date.now() }
  );
  await store.saveEvent(e);
  await record({ facility, who }, `saved the calendar item "${e.title}" for ${dayWords(e.date)}`, `${base}/calendar`);
  revalidatePath(base, "layout");
  redirect(landing(e.id));
}

export async function toggleEvent(fd: FormData): Promise<void> {
  const { facility, viewer, who } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const e = await store.event(str(fd, "id", 40));
  const back = safePath(str(fd, "back", 200), base);
  if (!e || e.facilityId !== facility.id) redirect(back);
  // The form says which way (done=1 or 0), so a second tap that gets through
  // ticks again instead of unticking. A form without it flips, as before.
  const done = fd.has("done") ? str(fd, "done", 1) === "1" : !e.doneAt;
  if (done === !!e.doneAt) redirect(back);
  if (!done) {
    e.doneAt = undefined;
    e.doneBy = undefined;
  } else {
    e.doneAt = Date.now();
    e.doneBy = viewer;
  }
  e.updatedAt = Date.now();
  await store.saveEvent(e);
  await record({ facility, who }, `${done ? "ticked" : "unticked"} "${e.title}"`, e.roomId ? `${base}/rooms/${e.roomId}#tasks` : `${base}/calendar`);
  revalidatePath(base, "layout");
  redirect(back);
}

export async function deleteEvent(fd: FormData): Promise<void> {
  const { facility, viewer, who } = await gate(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const e = await store.event(str(fd, "id", 40));
  // An action assigned from a review is removed by the consultant only: the grower ticks it done.
  if (e && e.facilityId === facility.id && !(e.source === "review" && viewer !== "rgs")) {
    await store.deleteEvent(e.id);
    await record({ facility, who }, `removed the calendar item "${e.title}"`);
  }
  revalidatePath(base, "layout");
  redirect(safePath(str(fd, "back", 200), base));
}

/* ------------------------------ review ------------------------------ */

/**
 * The consultant marks an entry reviewed (lib/review.ts), with a note for the
 * grower if he wrote one and an action if he assigned one. The action is a
 * calendar item for the entry's room, the grower's to do, so it shows on the
 * room's Tasks tab, the calendar and the weekly report with everything else,
 * and ticking it there is what resolves it. Marking an entry again keeps the
 * action it already has unless a new one is typed.
 */
export async function reviewEntry(fd: FormData): Promise<void> {
  const { facility, today, who } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const back = safePath(str(fd, "back", 200), "/admin/review");
  const c = await store.checkin(str(fd, "id", 120));
  if (!c || c.facilityId !== facility.id) redirect(back);
  const note = str(fd, "note", 300);
  const action = str(fd, "action", 120);
  const due = str(fd, "due", 10);
  let actionId = c.review?.actionId;
  if (action) {
    // A second press of the same send assigns the action once.
    if (!(await once(fd.get("once")))) redirect(back);
    const e: CalEvent = {
      id: newId("ev"),
      facilityId: facility.id,
      roomId: c.roomId,
      cycleId: c.cycleId,
      date: inCalendarYears(due) ? due : today,
      title: action,
      kind: "task",
      owner: "client",
      source: "review",
      checkinId: c.id,
      createdBy: "rgs",
      createdAt: Date.now(),
    };
    await store.saveEvent(e);
    actionId = e.id;
  }
  // The entry's own save time is left alone: only the grower saving it again makes it newer than the review.
  c.review = { at: Date.now(), ...(note ? { note } : {}), ...(actionId ? { actionId } : {}) };
  await store.saveCheckin(c);
  await record({ facility, who }, `reviewed the entry for ${dayWords(c.day)}${action ? ` and assigned "${action}"` : ""}`, `${base}/rooms/${c.roomId}#entries`);
  revalidatePath(base, "layout");
  revalidatePath("/admin", "layout");
  redirect(back);
}

/** Every entry of one facility still waiting in the queue, marked reviewed in one press. Notes and actions are for one entry at a time. */
export async function reviewAll(fd: FormData): Promise<void> {
  const { facility, today, who } = await gateAdmin(str(fd, "slug", 40));
  const back = safePath(str(fd, "back", 200), "/admin/review");
  const waiting = toReview(await store.checkinsBetween(facility.id, addDays(today, -REVIEW_WINDOW_DAYS), today), today);
  const at = Date.now();
  for (const c of waiting) {
    c.review = { at, ...(c.review?.actionId ? { actionId: c.review.actionId } : {}) };
    await store.saveCheckin(c);
  }
  if (waiting.length) await record({ facility, who }, `marked ${waiting.length} ${waiting.length === 1 ? "entry" : "entries"} reviewed`);
  revalidatePath(`/f/${facility.slug}`, "layout");
  revalidatePath("/admin", "layout");
  redirect(back);
}

/* ------------------------------ profile ------------------------------ */

export async function saveProfile(fd: FormData): Promise<void> {
  const { facility, viewer, who } = await gateSetup(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const name = str(fd, "name", 120);
  if (!name) redirect(`${base}/profile${q({ err: "name" })}`);
  const counts = {
    flowerRooms: int(fd, "flowerRooms") ?? facility.flowerRooms,
    lightsTotal: int(fd, "lightsTotal") ?? facility.lightsTotal,
    canopySqft: num(fd, "canopySqft") ?? facility.canopySqft,
    vegRooms: int(fd, "vegRooms") ?? facility.vegRooms,
    momRooms: int(fd, "momRooms") ?? facility.momRooms,
  };
  if (Object.values(counts).some(bad)) redirect(`${base}/profile${q({ err: "number" })}`);
  const tz = str(fd, "timezone", 60) || facility.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    redirect(`${base}/profile${q({ err: "timezone" })}`);
  }
  const equipment: Record<string, string> = { ...facility.equipment };
  for (const c of EQUIPMENT_CATEGORIES) equipment[c.id] = str(fd, `eq_${c.id}`, 2000);
  const next: Facility = {
    ...facility,
    name,
    contact: str(fd, "contact", 120),
    email: str(fd, "email", 200),
    phone: str(fd, "phone", 40),
    state: str(fd, "state", 60),
    timezone: tz,
    ...counts,
    equipment,
    updatedAt: Date.now(),
  };
  if (viewer === "rgs") {
    const r = str(fd, "readiness", 12) as Readiness;
    if (["qualified", "conditional", "restricted"].includes(r)) next.readiness = r;
    next.readinessNote = str(fd, "readinessNote", 1000);
    // The level of service is the consultant's to set. An empty choice clears it.
    const level = str(fd, "level", 10);
    if (fd.has("level")) next.level = SERVICE_LEVELS.some((l) => l.id === level) ? (level as Facility["level"]) : undefined;
  }
  await store.saveFacility(next);
  await record({ facility, who }, "changed the facility profile", `${base}/profile`);
  revalidatePath(base, "layout");
  redirect(`${base}/profile${q({ saved: "1" })}`);
}

/** What the passcode card hears back (components/PasscodeReset.tsx). Never the passcode: only its hash is kept. */
export type PasscodeReply = { at: number } | { err: "passcode" } | null;

/**
 * The consultant's reset. It answers the card instead of redirecting, so the
 * outcome shows in the card he pressed, at the foot of a long page, and the
 * card can show the passcode its own tab sent. With scripts off Next draws
 * the page with this reply.
 */
export async function resetPasscode(_prev: PasscodeReply, fd: FormData): Promise<PasscodeReply> {
  const { facility, who } = await gateAdmin(str(fd, "slug", 40));
  const passcode = str(fd, "passcode", 200);
  // Not one a person here already signs in with: the door could not tell the two apart.
  if (passcode.length < PASSCODE_MIN || personMatches(facility, passcode)) return { err: "passcode" };
  const salt = newSalt();
  await store.saveFacility({ ...facility, passcodeSalt: salt, passcodeHash: hashPasscode(salt, passcode), updatedAt: Date.now() });
  await record({ facility, who }, "reset the shared passcode");
  return { at: Date.now() };
}

/* ------------------------------ people ------------------------------ */

const peopleBack = (slug: string, p: { saved?: string; err?: PersonProblem }) => `/f/${slug}/profile${q(p.err ? { perr: p.err } : { saved: p.saved })}#people`;

/**
 * Add a person with a sign-in of their own (lib/people.ts). The passcode is
 * typed by whoever adds them and told to them in person: it is kept only as
 * a hash and is never shown again.
 */
export async function addPerson(fd: FormData): Promise<void> {
  const g = await gateSetup(str(fd, "slug", 40));
  const { facility } = g;
  const name = str(fd, "name", 60);
  const role = str(fd, "role", 10) === "lead" ? "lead" : "crew";
  const passcode = str(fd, "passcode", 200);
  const refuse = (err: PersonProblem): never => redirect(peopleBack(facility.slug, { err }));
  // A second press of the same send: the first one is adding them.
  if (!(await once(fd.get("once")))) redirect(peopleBack(facility.slug, { saved: "person" }));
  if (people(facility).length >= MAX_PEOPLE) refuse("full");
  const named = nameProblem(facility, name);
  if (named) refuse(named);
  // A passcode that already opens this facility would sign the new person in as somebody else.
  if (passcode.length < PERSON_PASSCODE_MIN || whoMatches({ ...facility, sharedOff: false }, passcode)) refuse("passcode");
  const salt = newSalt();
  const person: Person = { id: newId("per"), name, role, passcodeSalt: salt, passcodeHash: hashPasscode(salt, passcode), addedAt: Date.now() };
  const saved = { ...facility, people: [...people(facility), person], updatedAt: Date.now() };
  await store.saveFacility(saved);
  await record(g, `added ${name} as ${role}`, `/f/${facility.slug}/profile#people`);
  // The first lead, added from the shared passcode: from here that passcode
  // does the daily work only, so whoever added them carries on as the lead
  // they just made. The card tells them to add themselves first.
  const first = role === "lead" && !hasLead(facility) && g.who.viewer === "client" && !g.who.person;
  if (first) await setClientCookie(saved, person);
  revalidatePath(`/f/${facility.slug}`, "layout");
  redirect(peopleBack(facility.slug, { saved: first ? "first" : "person" }));
}

/** Change a person's role or passcode, or remove them. A removed person's sign-in stops fitting at once (lib/auth.ts). */
export async function changePerson(fd: FormData): Promise<void> {
  const g = await gateSetup(str(fd, "slug", 40));
  const { facility, who } = g;
  const id = str(fd, "id", 40);
  const p = people(facility).find((x) => x.id === id);
  if (!p) redirect(peopleBack(facility.slug, {}));
  const refuse = (err: PersonProblem): never => redirect(peopleBack(facility.slug, { err }));
  const what = str(fd, "what", 10);
  const mine = who.viewer === "client" && who.person?.id === p.id;
  if (what === "remove") {
    if (leavesNoLead(facility, p.id)) refuse("lastlead");
    await store.saveFacility({ ...facility, people: people(facility).filter((x) => x.id !== p.id), updatedAt: Date.now() });
    await record(g, `removed ${p.name}`);
    revalidatePath(`/f/${facility.slug}`, "layout");
    // Somebody who removed themselves is signed out by it.
    redirect(mine ? "/login" : peopleBack(facility.slug, { saved: "removed" }));
  }
  if (what === "role") {
    const role = p.role === "lead" ? "crew" : "lead";
    if (role === "crew" && leavesNoLead(facility, p.id, role)) refuse("lastlead");
    await store.saveFacility({ ...facility, people: people(facility).map((x) => (x.id === p.id ? { ...x, role } : x)), updatedAt: Date.now() });
    await record(g, `made ${p.name} ${role}`);
    revalidatePath(`/f/${facility.slug}`, "layout");
    redirect(mine && role === "crew" ? `/f/${facility.slug}?note=crew` : peopleBack(facility.slug, { saved: "role" }));
  }
  if (what === "passcode") {
    const passcode = str(fd, "passcode", 200);
    const others = { ...facility, sharedOff: false, people: people(facility).filter((x) => x.id !== p.id) };
    if (passcode.length < PERSON_PASSCODE_MIN || whoMatches(others, passcode)) refuse("passcode");
    const salt = newSalt();
    const next: Person = { ...p, passcodeSalt: salt, passcodeHash: hashPasscode(salt, passcode) };
    const saved = { ...facility, people: people(facility).map((x) => (x.id === p.id ? next : x)), updatedAt: Date.now() };
    await store.saveFacility(saved);
    await record(g, `changed the passcode for ${p.name}`);
    // Their own change keeps them signed in, on the new passcode.
    if (mine) await setClientCookie(saved, next);
    revalidatePath(`/f/${facility.slug}`, "layout");
    redirect(peopleBack(facility.slug, { saved: "passcode" }));
  }
  redirect(peopleBack(facility.slug, {}));
}

/** Turn the shared passcode off, so only the people listed sign in, or back on. Off needs a lead (lib/people.ts sharedOn). */
export async function setSharedPasscode(fd: FormData): Promise<void> {
  const g = await gateSetup(str(fd, "slug", 40));
  const { facility, who } = g;
  const off = str(fd, "off", 1) === "1";
  // Somebody on the shared passcode cannot turn it off under themselves: they sign in by name first.
  if (off && (roleOf(who, facility) === "crew" || (who.viewer === "client" && !who.person) || !people(facility).some((p) => p.role === "lead"))) redirect(peopleBack(facility.slug, { err: "lastlead" }));
  await store.saveFacility({ ...facility, sharedOff: off || undefined, updatedAt: Date.now() });
  await record(g, off ? "turned the shared passcode off" : "turned the shared passcode back on");
  revalidatePath(`/f/${facility.slug}`, "layout");
  redirect(peopleBack(facility.slug, { saved: off ? "sharedoff" : "sharedon" }));
}

/* ------------------------------ calls ------------------------------ */

/**
 * The call, written up. Its action items are lines of text, read by
 * lib/calls.ts: an owner word, a date in any of the usual forms, a room by
 * name. They go on the calendar when the client summary is delivered, and
 * every save after that brings the calendar in line with the note
 * (planCallSync says exactly how, and what it leaves alone).
 */
export async function saveCall(fd: FormData): Promise<void> {
  const { facility, today } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const id = str(fd, "id", 40);
  const existing = id ? await store.call(id) : null;
  if (id && (!existing || existing.facilityId !== facility.id)) redirect(`${base}/notes`);
  const heldOn = str(fd, "heldOn", 10) || today;
  // Back to the form, still for the Call item it was started from.
  if (!isISODate(heldOn) || heldOn > today) redirect(`${base}/notes/new${q({ edit: existing?.id, event: str(fd, "event", 40), err: "date" })}`);
  // A double press, or a form the browser sent twice: the first send did the work.
  if (!(await once(fd.get("once")))) redirect(`${base}/notes`);
  const callId = existing?.id ?? newId("call");
  const deliver = str(fd, "approve", 4) === "yes";
  const approvedAt = deliver ? Date.now() : existing?.approvedAt;
  const rooms = (await store.rooms(facility.id)).filter((r) => !r.archivedAt);
  const sync = planCallSync({
    call: { id: callId, facilityId: facility.id, heldOn },
    before: existing?.actions ?? [],
    after: parseActions(str(fd, "actions", 4000), heldOn, rooms),
    events: approvedAt ? await store.callEvents(facility.id, callId) : [],
    delivered: !!approvedAt,
    now: Date.now(),
    newId: () => newId("ev"),
  });
  const note: CallNote = {
    id: callId,
    facilityId: facility.id,
    heldOn,
    weekOf: weekStart(heldOn),
    internal: str(fd, "internal", 20000),
    client: str(fd, "client", 20000),
    actions: sync.actions,
    approvedAt,
    createdAt: existing?.createdAt ?? Date.now(),
  };
  await store.saveCall(note);
  for (const e of [...sync.create, ...sync.update]) await store.saveEvent(e);
  for (const gone of sync.remove) await store.deleteEvent(gone);
  // The call has happened, so its Call item on the calendar is done. Only on
  // the first save, so an item somebody unticks later stays unticked.
  const ticked = existing ? null : await tickTheCall(facility.id, heldOn, str(fd, "event", 40), today);
  revalidatePath(base, "layout");
  // `id` names the call: the notes list says what the save did beside it,
  // and lists every call when it is older than the newest few the list opens with.
  redirect(`${base}/notes${q({ saved: deliver ? "delivered" : approvedAt ? "updated" : "draft", id: note.id, ticked: ticked?.id })}`);
}

/**
 * The Call item a write-up is for: the one it was started from (only that
 * one, and only while it is open), else the open one of that week nearest
 * the day held. A write-up is started only from a call that has happened
 * (the calendar offers it on items dated today or earlier), so a later item
 * named in the form counts as none named.
 */
async function tickTheCall(facilityId: string, heldOn: string, from: string, today: string): Promise<CalEvent | null> {
  const ours = (e: CalEvent | null): e is CalEvent => !!e && e.facilityId === facilityId && e.kind === "call";
  const found = from ? await store.event(from) : null;
  const named = found && found.date <= today ? found : null;
  const week = weekStart(heldOn);
  const target = ours(named)
    ? named.doneAt
      ? undefined
      : named
    : (await store.eventsBetween(facilityId, week, addDays(week, 6))).filter((e) => ours(e) && !e.doneAt).sort((a, b) => Math.abs(diffDays(a.date, heldOn)) - Math.abs(diffDays(b.date, heldOn)) || a.date.localeCompare(b.date))[0];
  if (!target) return null;
  await store.saveEvent({ ...target, doneAt: Date.now(), doneBy: "rgs", updatedAt: Date.now() });
  return target;
}

/* ------------------------------ reports ------------------------------ */

export async function draftWeek(fd: FormData): Promise<void> {
  const { facility, today } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const w = str(fd, "weekOf", 10);
  const weekOf = isISODate(w) ? weekStart(w) : draftWeekFor(today);
  // A week with a report is opened, never drafted over. An approved one opens
  // as the grower reads it, with a line that says so, not in the editor.
  const existing = await store.reportForWeek(facility.id, weekOf);
  if (existing) redirect(existing.status === "approved" ? `${base}/reports/${existing.id}${q({ found: "approved" })}` : `${base}/reports/${existing.id}/edit${q({ found: "draft" })}`);
  // A double press: the first send drafted it.
  if (!(await once(fd.get("once")))) redirect(`${base}/reports`);
  const end = addDays(weekOf, 6);
  const d = await loadDashboard(facility, today);
  const [checkins, events, upcoming, calls] = await Promise.all([
    store.checkinsBetween(facility.id, weekOf, end),
    store.eventsBetween(facility.id, weekOf, end),
    store.eventsBetween(facility.id, addDays(end, 1), addDays(end, 7)),
    store.calls(facility.id),
  ]);
  const held = calls.filter((c) => c.heldOn >= weekOf && c.heldOn <= end);
  const draft = draftReport({ weekOf, rooms: d.rooms, cycles: d.cycles, checkins, events, upcoming, flags: d.flags, calls: held });
  const report: Report = {
    id: newId("rep"),
    facilityId: facility.id,
    weekOf,
    status: "draft",
    ...draft,
    note: "",
    createdAt: Date.now(),
  };
  await store.saveReport(report);
  redirect(`${base}/reports/${report.id}/edit`);
}

/** The words of a report as the edit form sent them. */
const reportWords = (fd: FormData, weekOf: string): ReportText => ({
  behind: reportLines(str(fd, "behind", 20000)),
  ahead: reportLines(str(fd, "ahead", 20000)),
  exceptions: reportLines(str(fd, "exceptions", 20000)),
  actions: parseActions(str(fd, "actions", 8000), weekOf),
  note: str(fd, "note", 8000),
});

/**
 * Save a report. A draft takes the words as sent. An APPROVED report is
 * what the grower reads, so its words stay as approved and the edit waits
 * beside them as unpublished changes (Report.revision), until "Save and
 * approve again" publishes it or Discard drops it. Pulling back to draft
 * takes the report away from the grower, with the words as sent.
 */
export async function saveReport(fd: FormData): Promise<void> {
  const { facility } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const r = await store.report(str(fd, "id", 40));
  if (!r || r.facilityId !== facility.id) redirect(`${base}/reports`);
  const words = reportWords(fd, r.weekOf);
  const now = Date.now();
  let saved: string;
  if (str(fd, "approve", 4) === "yes") {
    Object.assign(r, words, { status: "approved", approvedAt: now });
    delete r.revision;
    saved = "approved";
  } else if (str(fd, "unapprove", 4) === "yes") {
    Object.assign(r, words, { status: "draft" });
    delete r.approvedAt;
    delete r.revision;
    saved = "unapproved";
  } else if (r.status === "approved") {
    if (sameWords(words, r)) {
      delete r.revision;
      saved = "unchanged";
    } else {
      r.revision = { ...words, savedAt: now };
      saved = "revision";
    }
  } else {
    Object.assign(r, words);
    saved = "draft";
  }
  r.updatedAt = now;
  await store.saveReport(r);
  revalidatePath(base, "layout");
  redirect(`${base}/reports/${r.id}${q({ saved })}`);
}

/** Publish the unpublished changes of an approved report: the grower reads them from now on. */
export async function approveRevision(fd: FormData): Promise<void> {
  const { facility } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const r = await store.report(str(fd, "id", 40));
  if (!r || r.facilityId !== facility.id) redirect(`${base}/reports`);
  if (r.status === "approved" && r.revision) {
    const { savedAt: _savedAt, ...words } = r.revision;
    Object.assign(r, words, { approvedAt: Date.now(), updatedAt: Date.now() });
    delete r.revision;
    await store.saveReport(r);
    revalidatePath(base, "layout");
  }
  redirect(`${base}/reports/${r.id}${q({ saved: "approved" })}`);
}

/** Drop the unpublished changes. The approved words are untouched. */
export async function discardRevision(fd: FormData): Promise<void> {
  const { facility } = await gateAdmin(str(fd, "slug", 40));
  const base = `/f/${facility.slug}`;
  const r = await store.report(str(fd, "id", 40));
  if (!r || r.facilityId !== facility.id) redirect(`${base}/reports`);
  if (r.revision) {
    delete r.revision;
    r.updatedAt = Date.now();
    await store.saveReport(r);
    revalidatePath(base, "layout");
  }
  redirect(`${base}/reports/${r.id}${q({ saved: "discarded" })}`);
}

/* ------------------------------ admin: facilities ------------------------------ */

export async function createFacility(fd: FormData): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login?next=/admin/facilities/new");
  const inquiryId = str(fd, "inquiryId", 40);
  const name = str(fd, "name", 120);
  // The cut at 40 can end a made name on a hyphen, which is lost when it is
  // read out by phone. components/NewPasscode.tsx makes the same name.
  const slug = slugify(str(fd, "slug", 40) || name).replace(/-+$/, "");
  const passcode = str(fd, "passcode", 200);
  const back = "/admin/facilities/new";
  // A refusal keeps the inquiry the form came from. What was typed comes back
  // through KeepTyped and the passcode from the page's memory, never through
  // the address.
  const refuse = (err: string) => redirect(`${back}${q({ err, from: inquiryId })}`);
  const made = (s: string) => `${back}${q({ made: s, from: inquiryId })}`;
  if (!name) refuse("name");
  if (!SLUG.test(slug)) refuse("slug");
  if (passcode.length < PASSCODE_MIN) refuse("passcode");
  const tz = str(fd, "timezone", 60) || SITE.timezone;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
  } catch {
    refuse("timezone");
  }
  // A second send of the same form (a double tap, a slow line) lands where
  // the first one did. Before, it said "That sign-in name is taken" about the
  // facility the first send had just made.
  if (!(await once(fd.get("once")))) {
    for (let i = 0; i < 10; i++) {
      const first = await store.facilityBySlug(slug);
      if (first) {
        if (first.name === name && Date.now() - first.createdAt < 10 * 60_000) redirect(made(first.slug));
        refuse("taken");
      }
      await new Promise((r) => setTimeout(r, 200));
    }
    refuse("again");
  }
  // "demo" is kept for the sample facility: loading or rebuilding the demo replaces whatever holds that name.
  if (slug === DEMO_SLUG) refuse("kept");
  if (await store.facilityBySlug(slug)) refuse("taken");
  const salt = newSalt();
  const platform = platformFrom(str(fd, "platform", 40));
  const f: Facility = {
    id: newId("fac"),
    slug,
    name,
    contact: str(fd, "contact", 120),
    email: str(fd, "email", 200),
    phone: str(fd, "phone", 40),
    state: str(fd, "state", 60) || "Michigan",
    timezone: tz,
    flowerRooms: int(fd, "flowerRooms") || 0,
    lightsTotal: int(fd, "lightsTotal") || 0,
    canopySqft: 0,
    vegRooms: 0,
    momRooms: 0,
    equipment: {},
    readiness: "conditional",
    readinessNote: "",
    // The platform the inquiry named, as a row on the profile's sensor list.
    sensors: platform ? [{ platform, account: "", access: "Not set up yet", liveUrl: "", note: "" }] : undefined,
    intakeNote: str(fd, "intakeNote", 3000) || undefined,
    passcodeSalt: salt,
    passcodeHash: hashPasscode(salt, passcode),
    createdAt: Date.now(),
  };
  await store.createFacility(f);
  if (inquiryId) {
    const iq = await store.inquiry(inquiryId);
    if (iq) await store.saveInquiry({ ...iq, status: "onboarded", facilitySlug: f.slug });
  }
  revalidatePath("/admin");
  // The hand-over: the sign-in name, and the passcode from the page's memory, once.
  redirect(made(f.slug));
}

/** Every stored file under a folder (photos, sheet photos, videos), for the demo's rebuild and removal. */
async function dropFolder(prefix: string): Promise<void> {
  if (!process.env.BLOB_READ_WRITE_TOKEN) return;
  try {
    const { list, del } = await import("@vercel/blob");
    let cursor: string | undefined;
    do {
      const page = await list({ prefix, cursor, abortSignal: AbortSignal.timeout(8000) });
      if (page.blobs.length) await del(page.blobs.map((b) => b.url), { abortSignal: AbortSignal.timeout(8000) });
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor);
  } catch {
    /* files left behind cost pennies; the rows are right either way */
  }
}

export async function loadDemoFacility(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login?next=/admin");
  const { seedDemoFacility } = await import("@/lib/store");
  try {
    console.log(`[rgs] ${await seedDemoFacility(todayIn(SITE.timezone))}`);
  } catch (err) {
    if (err instanceof Error && err.message === DEMO_NAME_TAKEN) redirect("/admin?demo=other#demo");
    throw err;
  }
  // The rebuilt entries point at no files, so any the old ones pointed at go.
  await dropFolder(`${DEMO_SLUG}/`);
  revalidatePath("/admin");
  redirect("/admin?demo=loaded#demo");
}

/** The demo facility out of a real store: its rows, its stored files and the sample leads. The demo only. */
export async function removeDemoFacility(): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login?next=/admin");
  const { deleteDemoFacility } = await import("@/lib/store");
  if ((await deleteDemoFacility()) === "other") redirect("/admin?demo=other#demo");
  await dropFolder(`${DEMO_SLUG}/`);
  revalidatePath("/admin");
  redirect("/admin?demo=removed#demo");
}

export async function setInquiryStatus(fd: FormData): Promise<void> {
  if (!(await isAdmin())) redirect("/admin/login");
  const iq = await store.inquiry(str(fd, "id", 40));
  const status = str(fd, "status", 12);
  if (iq && ["new", "contacted", "onboarded", "passed"].includes(status)) {
    await store.saveInquiry({ ...iq, status: status as typeof iq.status });
    revalidatePath("/admin");
    // The page says what changed: an inquiry set to Onboarded or Passed folds away out of the open list.
    redirect(`/admin${q({ set: iq.id })}#inquiries`);
  }
  revalidatePath("/admin");
  redirect("/admin#inquiries");
}
