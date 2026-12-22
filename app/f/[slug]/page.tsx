import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/Shell";
import RoomVisual from "@/components/RoomVisual";
import StatusMark, { type Tone } from "@/components/StatusMark";
import { TodayList, WeekStrip } from "@/components/TaskList";
import TodayPanel from "@/components/TodayPanel";
import { loadBoard } from "@/lib/board";
import { requireFacility } from "@/lib/load";
import { canSetup } from "@/lib/people";
import { nowOf, runEntries } from "@/lib/now";
import { REVIEW_WINDOW_DAYS } from "@/lib/review";
import { readingMarks, type Mark } from "@/lib/rules";
import { store } from "@/lib/store";
import { addDays, daysAgo, fmtDay, fmtShortDate, minutesNowIn } from "@/lib/dates";
import { isLit } from "@/lib/schedule";
import { timeline } from "@/lib/series";
import { levelOf, READINESS } from "@/lib/site";
import { tally } from "@/lib/tasks";

/** The facility's own name, behind the same door as the page, so it never reaches a visitor who is not signed in. */
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { facility } = await requireFacility(slug);
  return { title: facility.name };
}

/**
 * Home, the same on both sides: the facility profile first, then every
 * flower room as a card. A card is the room drawn from its profile, where
 * the run stands, four coloured marks (environment, feed, runoff, tasks) and
 * the checklist for today. Colour and ticks carry the status; nothing on this
 * page tells anybody what to do in words (Jake, 2026-11-16: no counters, no
 * "needs a look", no "1 of 3, 2 to go", and no tab for the week).
 *
 * Each mark is a shape as well as a colour (components/StatusMark). A mark
 * reads the room's current run, by the rules in lib/now.ts and
 * lib/rules.ts readingMarks: a reading older than the last day an entry was
 * due is drawn as old with its date, and no mark is green while a flag of its
 * group stands.
 */

const FILL: Record<Tone, string> = { ok: "bg-ok", warn: "bg-warn", miss: "bg-miss", stale: "bg-muted", none: "bg-muted" };
/** What a screen reader hears after a mark's name. */
const SAID: Record<Tone, string> = { ok: "in range", warn: "out of range", miss: "no data", stale: "last reading, too old to count", none: "nothing to judge yet" };
const TASKS_SAID: Record<Tone, string> = { ok: "all done", warn: "open", miss: "a day missed", stale: "nothing due", none: "nothing due" };
const said = (m: Mark) =>
  m.name === "Tasks" ? TASKS_SAID[m.tone] : m.sheet ? (m.tone === "stale" ? "last handed in on the sheet photo, too old to count" : "handed in on the sheet photo, with no number to judge") : SAID[m.tone];
const KEY: { tone: Tone; words: string }[] = [
  { tone: "ok", words: "in range, done" },
  { tone: "warn", words: "out of range, open" },
  { tone: "miss", words: "no data, missed" },
  { tone: "stale", words: "old reading" },
  { tone: "none", words: "not yet, no run" },
];

export default async function Home({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ note?: string | string[] }> }) {
  const { slug } = await params;
  // Somebody on the crew who opened a setup page lands here (lib/people.ts).
  const crewNote = (await searchParams).note === "crew";
  const { facility, viewer, today, who } = await requireFacility(slug);
  // The profile is setup, which the crew does not change (lib/people.ts): they read it here without its edit links.
  const setup = canSetup(who, facility);
  const board = (await loadBoard(facility.id, today))!;
  const d = board.dash;
  // The newest report this viewer may read, and two yes-or-no answers for the
  // first-week path. A year of reports and call notes was read for these.
  // Facility dates read their own window: everything still open from before
  // today, then two weeks ahead. The dashboard's events stop at Sunday and
  // keep nothing late, so a late item and next Monday's both said "Nothing scheduled".
  const [[latestReport], approvedReports, calls, before, ahead, reviewWindow, reviewActions] = await Promise.all([
    store.reports(facility.id, { approved: viewer !== "rgs", limit: 1 }),
    store.countReports(facility.id, { approved: true }),
    store.countCalls(facility.id),
    store.openEventsBefore(facility.id, today),
    store.eventsBetween(facility.id, today, addDays(today, 13)),
    // For the panel at the top (components/TodayPanel.tsx): what waits for review, and what is with the grower.
    store.checkinsBetween(facility.id, addDays(today, -REVIEW_WINDOW_DAYS), today),
    store.openReviewActionsOf(facility.id),
  ]);
  const base = `/f/${facility.slug}`;
  const flower = d.rooms.filter((r) => r.kind === "flower");
  const others = d.rooms.filter((r) => r.kind !== "flower");
  const wide = (e: { roomId?: string; kind: string; doneAt?: number }) => !e.roomId && !e.doneAt && e.kind !== "flip" && e.kind !== "harvest";
  const late = before.filter(wide);
  // The five most recent late items, which are the likeliest to matter (a call's action due yesterday). The rest are a link away.
  const lateShown = late.slice(-5);
  const coming = ahead.filter(wide).slice(0, 6);
  const typedRooms = [facility.flowerRooms ? `${facility.flowerRooms} flower` : "", facility.vegRooms ? `${facility.vegRooms} veg` : "", facility.momRooms ? `${facility.momRooms} mother` : ""].filter(Boolean).join(", ");
  const ready = READINESS[facility.readiness];
  const level = levelOf(facility.level);
  const sensors = facility.sensors ?? [];
  const nowMin = minutesNowIn(facility.timezone);

  // The first-week path. Shown until every step is done, then never again.
  const steps = [
    { name: "Add a room and its profile", done: d.rooms.length > 0, href: `${base}/rooms/new` },
    { name: "First day of data entered", done: [...d.recent.values()].some((l) => l.length > 0), href: `${base}/rooms` },
    { name: "First call written up", done: calls > 0, href: viewer === "rgs" ? `${base}/notes/new` : `${base}/notes` },
    { name: "First report approved", done: approvedReports > 0, href: `${base}/reports` },
  ];
  const onboarding = steps.some((s) => !s.done);

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="">
      <p className="eyebrow">{fmtDay(today, { weekday: "long", month: "long", day: "numeric" })}</p>
      <h1 className="mt-2 text-3xl sm:text-4xl">{facility.name}</h1>
      {crewNote && (
        <p className="warn-band mt-4" role="status">
          Rooms, runs, the profile and the people are changed by a lead or the consultant. Your sign-in does the daily work: entries, tasks and uploads.
        </p>
      )}
      <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-muted">
        <span className={`dot ${facility.readiness === "qualified" ? "dot-ok" : facility.readiness === "conditional" ? "dot-warn" : "dot-miss"}`} aria-hidden="true" />
        <span className="font-semibold text-bone">{ready.name}.</span>
        <span>{facility.readinessNote || ready.body}</span>
      </p>
      {level && (
        <p className="mt-1 text-sm text-muted">
          <span className="font-semibold text-bone">{level.name} level.</span> {level.reviews} {level.calls}
        </p>
      )}

      <TodayPanel
        slug={facility.slug}
        viewer={viewer}
        today={today}
        boards={board.rooms}
        rooms={d.rooms}
        states={d.states}
        activeCycle={d.activeCycle}
        recent={d.recent}
        flags={d.flags}
        entries={reviewWindow}
        actions={reviewActions}
        facilityDue={board.facilityDue}
      />

      {onboarding && (
        <ol className="card mt-6 grid gap-px overflow-hidden bg-line sm:grid-cols-4">
          {steps.map((s, i) => (
            <li key={s.name} className="flex items-center gap-3 bg-ink-panel px-4 py-3">
              <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${s.done ? "bg-ok text-ink" : "border border-edge text-muted"}`} aria-hidden="true">
                {s.done ? "✓" : i + 1}
              </span>
              {s.done ? (
                <span className="text-sm text-muted">{s.name}</span>
              ) : (
                <Link href={s.href} className="text-sm font-semibold text-bone hover:text-flare">
                  {s.name}
                </Link>
              )}
            </li>
          ))}
        </ol>
      )}

      {/* ── Every flower room ── */}
      <section id="flower-rooms" className="mt-10" aria-label="Flower rooms">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h2 className="text-2xl text-bone">Flower rooms</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted" aria-label="Colour key">
            {KEY.map((k) => (
              <li key={k.tone}>
                <StatusMark tone={k.tone} label={k.words} showLabel />
              </li>
            ))}
          </ul>
        </div>
        {flower.length === 0 && (
          <p className="card mt-4 px-5 py-4 text-sm text-muted">
            No flower rooms yet.{" "}
            <Link href={`${base}/rooms/new`} className="font-semibold text-flare hover:underline">
              Add the first one.
            </Link>
          </p>
        )}
        <ul className="mt-4 grid gap-4 xl:grid-cols-2">
          {flower.map((room) => {
            const rb = board.rooms.find((r) => r.room.id === room.id);
            const cycle = d.activeCycle.get(room.id) ?? null;
            const flags = d.flags.filter((f) => f.roomId === room.id);
            const missed = flags.some((f) => f.severity === "missing");
            // The newest value of each reading in this run, as the gauges and the rules read them.
            const entries = runEntries(room, cycle, d.recent.get(room.id) ?? []);
            const now = nowOf(entries, today);
            const t = rb ? tally(rb.today) : { done: 0, total: 0 };
            const marks: Mark[] = [...readingMarks(room, cycle, flags, now), { name: "Tasks", tone: !rb || t.total === 0 ? "none" : t.done === t.total ? "ok" : missed ? "miss" : "warn" }];
            // The room's status as the Rooms table and the consultant home read it.
            const tone: Tone = d.states.get(room.id)?.tone ?? "none";
            const tl = rb ? timeline(room, rb.cycle, today) : null;
            const out = flags.filter((f) => f.severity !== "info");
            return (
              <li key={room.id} className="card flex flex-col p-4 sm:p-5">
                <div className="grid gap-x-5 gap-y-3 sm:grid-cols-[210px_1fr] sm:items-start">
                  <Link href={`${base}/rooms/${room.id}`} aria-label={`Open ${room.name}`} className="block">
                    <RoomVisual room={room} tone={tone === "stale" ? "none" : tone} compact progress={tl?.frac} lit={isLit(room.schedule, nowMin)} />
                  </Link>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <h3 className="font-display text-xl font-bold">
                        <Link href={`${base}/rooms/${room.id}`} className="text-bone hover:text-flare">
                          {room.name}
                        </Link>
                      </h3>
                      <span className="text-[13px] text-muted">{rb ? rb.cycle.genetic || "Current run" : "No active run"}</span>
                    </div>
                    {tl ? (
                      <>
                        <div className="mt-1 flex items-baseline justify-between text-[13px]">
                          <span className="font-semibold text-bone">
                            Day {tl.day} <span className="font-normal text-muted">of {tl.total}</span>
                          </span>
                          <span className="text-muted">{tl.over ? `${tl.over} day${tl.over === 1 ? "" : "s"} past planned harvest` : `harvest ${fmtDay(tl.harvestOn)}`}</span>
                        </div>
                        <div className="relative mt-1.5 h-2 w-full overflow-hidden rounded-full bg-ink" role="img" aria-label={`${room.name} day ${tl.day} of ${tl.total}`}>
                          <div className={`h-full rounded-full ${FILL[tone]}`} style={{ width: `${tl.frac * 100}%` }} />
                        </div>
                      </>
                    ) : (
                      <p className="mt-1 text-[13px] text-muted">
                        <Link href={`${base}/rooms/${room.id}#run`} className="font-semibold text-flare hover:underline">
                          Start the run
                        </Link>{" "}
                        when the room flips.
                      </p>
                    )}
                    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[13px]" aria-label={`${room.name} status`}>
                      {marks.map((m) => (
                        <li key={m.name} className="flex items-center gap-1.5 text-bone/90">
                          <StatusMark tone={m.tone} label="" />
                          {m.name}
                          {m.name === "Tasks" && t.total > 0 && (
                            <span className="text-muted">
                              {t.done}/{t.total}
                            </span>
                          )}
                          {(m.sheet || (m.tone === "stale" && m.day)) && (
                            <span className="text-muted">{[m.sheet ? "sheet photo" : "", m.tone === "stale" && m.day ? `${fmtShortDate(m.day, today)}, ${daysAgo(m.day, today)}` : ""].filter(Boolean).join(", ")}</span>
                          )}
                          <span className="sr-only">: {said(m)}</span>
                        </li>
                      ))}
                    </ul>
                    {out.length > 0 && (
                      <ul className="mt-2 space-y-0.5 text-[13px] text-muted" aria-label={`${room.name} flags`}>
                        {out.map((f, i) => (
                          <li key={`${f.code}-${i}`} className="flex items-start gap-2">
                            <StatusMark tone={f.severity === "missing" ? "miss" : "warn"} label={f.severity === "missing" ? "Missed:" : f.code === "overdue" ? "Overdue:" : "Out of range:"} className="mt-[4px]" />
                            {/* A missed day is a way in to the day: the flag's own words open the entry for it. */}
                            {f.severity === "missing" && f.day ? (
                              <Link href={`${base}/checkin?room=${room.id}&day=${f.day}`} className="inline-block py-[3px] leading-[18px] text-bone underline decoration-1 underline-offset-2 hover:text-flare">
                                {f.text}
                              </Link>
                            ) : (
                              <span className="py-[3px] leading-[18px]">{f.text}</span>
                            )}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>
                {rb && (
                  <div className="mt-4 border-t border-line pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <WeekStrip week={rb.week} today={today} />
                      <Link href={`${base}/checkin?room=${room.id}`} className={viewer === "client" && t.done < t.total ? "btn-primary !min-h-[40px] !px-4 !py-2 text-xs" : "btn-small"}>
                        Enter data for {room.name}
                      </Link>
                    </div>
                    {/* Two columns read down like his sheet; one line alone runs the full width. */}
                    <div className={rb.today.length > 1 ? "mt-3 sm:columns-2 sm:gap-6" : "mt-3"}>
                      <TodayList states={rb.today} slug={facility.slug} roomId={room.id} day={today} back={base} entryHref={`${base}/checkin?room=${room.id}`} interactive={false} dense />
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {others.length > 0 && (
          <p className="mt-4 text-sm text-muted">
            Advisory rooms:{" "}
            {others.map((r, i) => (
              <span key={r.id}>
                {i > 0 ? ", " : ""}
                <Link href={`${base}/rooms/${r.id}`} className="text-bone underline decoration-1 underline-offset-2 hover:text-flare">
                  {r.name}
                </Link>
              </span>
            ))}
            .
          </p>
        )}
      </section>

      <div className="mt-12 grid gap-8 md:grid-cols-2">
        <section id="facility-dates" className="scroll-mt-28">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg text-bone">Facility dates</h2>
            <Link href={`${base}/calendar`} className="py-1 text-xs font-semibold text-flare hover:underline">
              Open the calendar
            </Link>
          </div>
          <ul className="card mt-3 divide-y divide-line">
            {late.length === 0 && coming.length === 0 && <li className="px-4 py-3 text-sm text-muted">Nothing in the next two weeks.</li>}
            {[...lateShown.map((e) => ({ e, late: true })), ...coming.map((e) => ({ e, late: false }))].map(({ e, late: past }) => (
              <li key={e.id} className="flex items-baseline gap-3 px-4 py-2.5 text-sm">
                <span className={`w-14 shrink-0 ${past ? "font-semibold text-miss" : "text-muted"}`}>{fmtShortDate(e.date, today)}</span>
                <span className="min-w-0 flex-1 text-bone">
                  {e.title}
                  <span className="ml-2 text-xs text-muted">
                    {e.owner === "rgs" ? "consultant" : "grower"}
                    {past ? ", past due" : ""}
                  </span>
                </span>
              </li>
            ))}
            {late.length > lateShown.length && (
              <li className="px-4 py-1.5 text-sm">
                <Link href={`${base}/calendar`} className="inline-block py-1 text-muted underline decoration-1 underline-offset-2 hover:text-flare">
                  {late.length - lateShown.length} more past due.
                </Link>
              </li>
            )}
          </ul>
        </section>

        <section>
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg text-bone">Latest report</h2>
            <Link href={`${base}/reports`} className="text-xs font-semibold text-flare hover:underline">
              All reports
            </Link>
          </div>
          {latestReport ? (
            <Link href={`${base}/reports/${latestReport.id}`} className="card mt-3 block p-4 hover:border-flare">
              <p className="font-semibold text-bone">
                Week of {fmtDay(latestReport.weekOf)} to {fmtDay(addDays(latestReport.weekOf, 6))}
              </p>
              <p className="mt-1 text-sm text-muted">
                {latestReport.status === "approved" ? "Approved" : "Draft, not yet sent"} · {latestReport.actions.length} action{latestReport.actions.length === 1 ? "" : "s"}
              </p>
            </Link>
          ) : (
            <p className="card mt-3 p-4 text-sm text-muted">No report yet. The first one follows the first weekly call.</p>
          )}
        </section>
      </div>

      {/* ── The facility's own record, at the foot since 2026-12-22: the panel at the top is what gets acted on. A long email or a pasted link breaks where it must instead of pushing the page sideways. ── */}
      <section className="card mt-12 grid gap-x-10 gap-y-5 p-5 [overflow-wrap:anywhere] sm:p-6 md:grid-cols-[1.2fr_1fr]" aria-label="Facility profile">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="eyebrow">Facility profile</h2>
            {setup && (
              <Link href={`${base}/profile`} className="py-1 text-xs font-semibold text-flare hover:underline">
                Edit the profile
              </Link>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt className="text-muted">Contact</dt>
            <dd className="text-bone">{[facility.contact, facility.phone, facility.email].filter(Boolean).join(" · ") || "Not filled in yet"}</dd>
            <dt className="text-muted">Where</dt>
            <dd className="text-bone">{facility.state || "Not filled in yet"}</dd>
            {/* Counts left blank at onboarding are stored as 0, and printed "0 flower" above three flower rooms. */}
            <dt className="text-muted">Rooms</dt>
            <dd className="text-bone">
              {typedRooms || "Not filled in yet"}
              {flower.length > 0 && flower.length !== facility.flowerRooms && (
                <span className="text-muted">
                  {" "}
                  · {flower.length} flower room{flower.length === 1 ? "" : "s"} added here
                </span>
              )}
            </dd>
            <dt className="text-muted">Lights</dt>
            <dd className="text-bone">
              {facility.lightsTotal ? `${facility.lightsTotal} flowering${facility.canopySqft ? ` over ${facility.canopySqft.toLocaleString("en-US")} sq ft` : ""}` : "Not filled in yet"}
            </dd>
            <dt className="text-muted">Irrigation</dt>
            <dd className="text-bone">{facility.equipment.irrigation || "Not filled in yet"}</dd>
          </dl>
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="eyebrow">Sensor platforms</h2>
            {setup && (
              <Link href={`${base}/profile#sensors`} className="py-1 text-xs font-semibold text-flare hover:underline">
                {sensors.length ? "Edit the platforms" : "Add a platform"}
              </Link>
            )}
          </div>
          {sensors.length ? (
            <ul className="mt-3 space-y-2 text-sm">
              {sensors.map((s, i) => (
                <li key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                  <span className="flex items-center gap-2 font-semibold text-bone">
                    <span className={`dot ${s.liveUrl || s.key ? "dot-ok" : "dot-warn"}`} aria-hidden="true" />
                    {s.platform}
                  </span>
                  <span className="text-muted">
                    {s.access || "Access not set up"}
                    {s.key ? " · API key on file" : ""}
                  </span>
                  {s.liveUrl && (
                    <a href={s.liveUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-flare hover:underline">
                      Open {s.platform} live graphs
                    </a>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted">{facility.equipment.sensors || "No platform recorded yet. Aroya, Growlink and TrolMaster are set up on the profile."}</p>
          )}
        </div>
      </section>
    </Shell>
  );
}
