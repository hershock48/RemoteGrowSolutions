import type { Metadata } from "next";
import Link from "next/link";
import { cache, Fragment } from "react";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";
import KeepTyped from "@/components/KeepTyped";
import Notice from "@/components/Notice";
import OnceToken from "@/components/OnceToken";
import SubmitButton from "@/components/SubmitButton";
import { deleteEvent, saveEvent, toggleEvent } from "@/app/f/actions";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { addDays, fmtDayLong, fmtDayName, fmtShortDate, fmtStamp, isISODate, todayIn, weekdayShort } from "@/lib/dates";
import { agendaDays, byDay, FIRST_DAY, firstParam, flowerDayParts, flowerDaysOn, flowerWeekParts, isLate, isRunItem, LAST_DAY, runsInRoomOrder, weekFrom } from "@/lib/calendar";
import { namesRoom } from "@/lib/roomtag";
import type { CalEvent, EventKind } from "@/lib/types";
import { runErrText } from "@/lib/runs";

type Search = Promise<Record<string, string | string[] | undefined>>;

// The title and the page share one read of the facility per request.
const access = cache(requireFacility);

// The tab names the week and the facility, so two weeks open side by side read apart.
export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Search }): Promise<Metadata> {
  const { facility, today } = await access((await params).slug);
  return { title: `Calendar, week of ${fmtShortDate(weekFrom((await searchParams).week, today), today)} · ${facility.name}` };
}

const KINDS: { v: EventKind; label: string }[] = [
  { v: "task", label: "Task" },
  { v: "milestone", label: "Milestone" },
  { v: "transplant", label: "Transplant" },
  { v: "flip", label: "Flip" },
  { v: "harvest", label: "Harvest" },
  { v: "call", label: "Call" },
  { v: "review", label: "Review" },
];

/**
 * The facility's calendar: one week at a time, every room's dated work with
 * who owns it and whether it is done. A wide screen shows the week as seven
 * columns; every screen lists it day by day, which is all a phone shows.
 * Starting a run writes its flip and planned harvest here; a call write-up
 * writes its dated action items; both sides add the rest. Every change
 * records who made it.
 *
 * THIS PAGE WAS HERE BEFORE, AND WAS TAKEN OUT. It shipped with the first
 * build on 2026-11-04 and was removed on 2026-11-16 after the owner's second
 * review: "We don't want to separate timeframe and room/profile at the tab
 * level." Dated work moved under the room it belongs to, and it is still
 * there. On 2026-11-28 it came back at Kevin's instruction, after the owner's
 * planning notes of 2026-11-27 asked for a facility-wide calendar that both
 * sides read. So there are two views of the same events on purpose: under
 * each room, where the work is done, and here, where a week is planned across
 * rooms. Nothing is stored twice. If he asks for one of them to go again,
 * removing this file and its tab is the whole of it.
 */
export default async function Calendar({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Search }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await access(slug);
  // A week value that is not a day, or is outside 2000 to 2099, is this week.
  const week = weekFrom(sp.week, today);
  // One value for each of the others, even when the address repeats a key.
  const editId = firstParam(sp.edit);
  const err = firstParam(sp.err);
  const saved = firstParam(sp.saved);
  const savedDay = firstParam(sp.day);
  const savedItem = firstParam(sp.item);
  const end = addDays(week, 6);
  const [rooms, cycles, events, overdue] = await Promise.all([
    store.rooms(facility.id),
    store.cycles(facility.id),
    store.eventsBetween(facility.id, week, end),
    store.openEventsBefore(facility.id, week),
  ]);
  events.sort(byDay);
  const base = `/f/${facility.slug}`;
  const here = `${base}/calendar?week=${week}`;
  const roomName = (id?: string) => (id ? (rooms.find((r) => r.id === id)?.name ?? "") : "");
  // The room beside an item, unless the item already names it: a run writes
  // "Flower 01 planned harvest", and "Flower 01 planned harvest · Flower 01" reads as a mistake.
  // Whole words only (lib/roomtag.ts), so room "1" still shows beside "Defoliation, day 21".
  const roomTag = (e: CalEvent) => {
    const name = roomName(e.roomId);
    return name && !namesRoom(e.title, name) ? name : "";
  };
  // An open Call item that has happened: the consultant writes it up from here.
  const writeUp = (e: CalEvent) => (viewer === "rgs" && e.kind === "call" && !e.doneAt && e.date <= today ? `${base}/notes/new?event=${e.id}` : undefined);
  const days = Array.from({ length: 7 }, (_, i) => addDays(week, i));
  // The event being edited may sit outside the displayed week (the past-due
  // list links here too), so fall back to a lookup, scoped to this facility.
  const inWeek = editId ? events.find((e) => e.id === editId) : undefined;
  const fetched = editId && !inWeek ? await store.event(editId) : null;
  const found = inWeek ?? (fetched && fetched.facilityId === facility.id ? fetched : undefined);
  // An action the consultant assigned from a review is his to change or remove. The grower ticks it done.
  const assigned = !!found && found.source === "review" && viewer !== "rgs";
  const editing = assigned ? undefined : found;
  // A run's own flip and harvest keep their kind and room: recording the
  // harvest finds its item by both.
  const locked = !!editing && isRunItem(editing);
  // The runs on now, in the Rooms tab's order. A run in a room that has since
  // been archived draws no "day 28" lines.
  const runs = runsInRoomOrder(rooms, cycles);
  // A flip or a harvest that is past is history, never an overdue task. And
  // "past due" means before today, not before the week on screen: looking a
  // week ahead must not list tomorrow's work as late.
  const late = overdue.filter((e) => isLate(e, today)).sort(byDay);
  const agenda = agendaDays(week, events, today);
  const said = savedLine(saved, isISODate(savedDay) ? savedDay : "", savedItem ? events.find((e) => e.id === savedItem) : undefined, today);
  // Why the last save was refused for its date, if it was.
  // A run's flip or planned harvest moved to a date the run cannot take (saveEvent) says why under the same box.
  const dateErr = err === "date" ? "Pick a date from 2000 to 2099." : (runErrText(err) ?? "");

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/calendar">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Calendar</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">
            {fmtShortDate(week, end)} to {fmtShortDate(end)}, {end.slice(0, 4)}
          </h1>
        </div>
        <nav aria-label="Week" className="flex flex-wrap gap-2">
          <Link href={`${base}/calendar?week=${addDays(week, -7)}`} className="btn-ghost">
            Previous
          </Link>
          <Link href={`${base}/calendar`} className="btn-ghost">
            This week
          </Link>
          <Link href={`${base}/calendar?week=${addDays(week, 7)}`} className="btn-ghost">
            Next
          </Link>
        </nav>
      </div>

      {late.length > 0 && (
        <section className="mt-6">
          <h2 className="text-sm font-semibold uppercase tracking-[0.14em] text-miss">Past due</h2>
          <ul className="card mt-2 divide-y divide-line">
            {late.map((e) => (
              <ItemRow key={e.id} e={e} slug={facility.slug} room={roomTag(e)} today={today} back={here} withDate writeUp={writeUp(e)} />
            ))}
          </ul>
        </section>
      )}

      {/* The week as seven columns, from a tablet up. Each day lists its
          items first, then each room's flower day at the foot, in room order,
          so the counters line up across the week and never push an item down. */}
      <div className="mt-8 hidden gap-px overflow-hidden rounded-xl2 border border-line bg-line md:grid md:grid-cols-7">
        {days.map((d) => {
          const todays = events.filter((e) => e.date === d);
          const counters = flowerDaysOn(runs, d);
          const isToday = d === today;
          return (
            <section key={d} className={`flex min-h-[120px] flex-col bg-ink-panel p-3 ${isToday ? "ring-1 ring-inset ring-flare" : ""}`} aria-label={`${fmtDayLong(d)}${isToday ? ", today" : ""}`}>
              <h2 className="flex flex-wrap items-baseline justify-between gap-x-1.5 text-xs font-semibold uppercase tracking-[0.12em] text-muted">
                <span>
                  {isToday && <span className="sr-only">Today, </span>}
                  {weekdayShort(d)}
                </span>
                <span className={isToday ? "text-flare" : ""}>{fmtShortDate(d)}</span>
              </h2>
              {todays.length > 0 && (
                <ul className="mt-2 space-y-1.5 text-[13px]">
                  {todays.map((e) => (
                    <li key={e.id}>
                      <Link href={`${here}&edit=${e.id}#edit`} className={`block rounded px-1.5 py-1 leading-snug hover:bg-ink ${e.doneAt ? "text-muted line-through" : "text-bone"}`}>
                        {/* Who does it is a kind of work, not a status, so it takes the accent, not a status colour. */}
                        <span className={`dot mr-1.5 align-middle ${e.owner === "rgs" ? "bg-flare" : "dot-info"}`} aria-hidden="true" />
                        {e.title}
                        {roomTag(e) ? <span className="text-muted"> · {roomTag(e)}</span> : null}
                        <span className="sr-only">{`, ${e.owner === "rgs" ? "the consultant" : "the grower"} does it${e.doneAt ? ", done" : ""}`}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {counters.length > 0 && (
                <ul className="mt-auto space-y-1 pt-3 text-xs text-muted">
                  {counters.map((c) => (
                    <li key={c.roomId}>
                      {c.name} day {c.n}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
      <p className="mt-2 hidden text-xs text-muted md:block">
        <span className="dot mr-1 bg-flare align-middle" aria-hidden="true" /> The consultant does it ·{" "}
        <span className="dot dot-info mr-1 align-middle" aria-hidden="true" /> the grower does it · &quot;day 28&quot; is that room&apos;s flower day.
      </p>

      <div className="mt-8 grid gap-8 md:mt-10 lg:grid-cols-2">
        {/* The same week, a day at a time: today, and every day that holds an
            item. On a phone this is the week, with each room's flower day
            folded into one line under the day. */}
        <section>
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 className="text-xl text-bone">Day by day</h2>
            {/* On a phone, earlier days of the week can put today a screen down. */}
            {agenda.some((a) => a.isToday) && !agenda[0].isToday && (
              <a href="#today" className="hit py-1 text-sm font-semibold text-flare hover:underline md:hidden">
                Go to today
              </a>
            )}
          </div>
          {agenda.length === 0 ? (
            <div className="card mt-3 px-4 py-3 text-sm text-muted">
              <p>Nothing scheduled this week.</p>
              <FlowerLine parts={flowerWeekParts(runs, week)} className="mt-1 text-xs md:hidden" />
            </div>
          ) : (
            <ol className="mt-3 space-y-5">
              {agenda.map((a) => {
                const line = flowerDayParts(runs, a.day);
                return (
                  <li key={a.day} id={a.isToday ? "today" : undefined} className="scroll-mt-4">
                    <h3 className={`text-xs font-semibold uppercase tracking-[0.12em] ${a.isToday ? "text-flare" : "text-muted"}`}>
                      {a.isToday ? "Today, " : ""}
                      {fmtDayName(a.day, today)}
                    </h3>
                    <div className={`card mt-1.5 ${a.isToday ? "border-flare/60" : ""}`}>
                      <ul className="divide-y divide-line">
                        {a.items.map((e) => (
                          <ItemRow key={e.id} e={e} slug={facility.slug} room={roomTag(e)} today={today} back={here} writeUp={writeUp(e)} />
                        ))}
                        {a.items.length === 0 && <li className="px-4 py-3 text-sm text-muted">Nothing scheduled today.</li>}
                      </ul>
                      <FlowerLine parts={line} className="border-t border-line px-4 py-2 text-xs text-muted md:hidden" />
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <p className="mt-2 text-xs text-muted">The same items show under the room they belong to. Ticking one here ticks it there.</p>
        </section>

        <section id="edit" className="card scroll-mt-24 p-5">
          {said && (
            <Notice tone="ok" className="mb-4">
              {said}
            </Notice>
          )}
          {assigned && (
            <Notice tone="info" className="mb-4">
              Your consultant assigned &ldquo;{found?.title}&rdquo;. Tick it done when it is. Only your consultant changes or removes it.
            </Notice>
          )}
          {editId && !editing && !assigned && (
            <Notice tone="info" className="mb-4">
              That item is not on the calendar any more.
            </Notice>
          )}
          <h2 className="text-xl text-bone">{editing ? "Change this item" : "Add to the calendar"}</h2>
          {/* Keyed by the item, so a move from one item to another (or to Add,
              or to another week) draws a fresh form. A mounted select never
              takes a new defaultValue, and the last item's kind, room and
              owner were saved over the next one. */}
          <form key={editing?.id ?? `new-${week}`} action={saveEvent} className="mt-4 grid gap-4 sm:grid-cols-2">
            <KeepTyped id={`${facility.slug}:event:${editing?.id ?? "new"}`} done={saved === "added"} />
            <OnceToken />
            <input type="hidden" name="slug" value={facility.slug} />
            <input type="hidden" name="back" value={`${editing ? `${here}&edit=${editing.id}` : here}#edit`} />
            {editing && <input type="hidden" name="id" value={editing.id} />}
            <div className="sm:col-span-2">
              <label className="label" htmlFor="title">
                What
              </label>
              <input
                id="title"
                name="title"
                className="field"
                required
                maxLength={120}
                defaultValue={editing?.title ?? ""}
                placeholder="Defoliation, EC review, transplant"
                aria-invalid={err === "title" || undefined}
                aria-describedby={err === "title" ? "title-err" : undefined}
              />
              {err === "title" && (
                <div id="title-err" className="mt-2">
                  <Notice tone="error">Give the item a name.</Notice>
                </div>
              )}
            </div>
            <div>
              <label className="label" htmlFor="date">
                When
              </label>
              <input
                id="date"
                name="date"
                type="date"
                className="field"
                required
                min={FIRST_DAY}
                max={LAST_DAY}
                defaultValue={editing?.date ?? (today >= week && today <= end ? today : week)}
                aria-invalid={!!dateErr || undefined}
                aria-describedby={dateErr ? "date-err" : undefined}
              />
              {dateErr && (
                <div id="date-err" className="mt-2">
                  <Notice tone="error">{dateErr}</Notice>
                </div>
              )}
            </div>
            {!locked && (
              <>
                <div>
                  <label className="label" htmlFor="kind">
                    Kind
                  </label>
                  <select id="kind" name="kind" className="field" defaultValue={editing?.kind ?? "task"}>
                    {KINDS.map((k) => (
                      <option key={k.v} value={k.v}>
                        {k.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="roomId">
                    Room
                  </label>
                  <select id="roomId" name="roomId" className="field" defaultValue={editing?.roomId ?? ""}>
                    <option value="">Whole facility</option>
                    {/* Archived rooms stay out of the list, except the one an item
                        being changed already points at, or saving would silently
                        drop the link. */}
                    {rooms
                      .filter((r) => !r.archivedAt || r.id === editing?.roomId)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name}
                          {r.archivedAt ? " (archived)" : ""}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}
            <div>
              <label className="label" htmlFor="owner">
                Who does it
              </label>
              <select id="owner" name="owner" className="field" defaultValue={editing?.owner ?? "client"}>
                <option value="client">The grower</option>
                <option value="rgs">The consultant</option>
              </select>
            </div>
            {locked && editing && (
              // Not sent, so the save keeps what is stored.
              <div className="sm:col-span-2">
                <p className="label">Kind and room</p>
                <p className="text-[15px] text-bone">
                  {KINDS.find((k) => k.v === editing.kind)?.label ?? editing.kind}
                  {roomName(editing.roomId) ? ` in ${roomName(editing.roomId)}` : ""}
                </p>
                <p className="hint">The run{roomName(editing.roomId) ? ` in ${roomName(editing.roomId)}` : ""} wrote this item. Its kind and room stay with the run.</p>
              </div>
            )}
            <div className="sm:col-span-2">
              <label className="label" htmlFor="note">
                Note (optional)
              </label>
              <input id="note" name="note" className="field" maxLength={1000} defaultValue={editing?.note ?? ""} />
            </div>
            <div className="flex flex-wrap gap-2 sm:col-span-2">
              <SubmitButton pendingText={editing ? "Saving…" : "Adding…"}>{editing ? "Save" : "Add"}</SubmitButton>
              {editing && (
                <Link href={here} className="btn-ghost">
                  Cancel
                </Link>
              )}
            </div>
          </form>
          {editing && (
            <form key={`remove-${editing.id}`} action={deleteEvent} className="mt-5 border-t border-line pt-4">
              <input type="hidden" name="slug" value={facility.slug} />
              <input type="hidden" name="back" value={`${here}&saved=removed&day=${editing.date}#edit`} />
              <input type="hidden" name="id" value={editing.id} />
              <ConfirmButton>Remove this item</ConfirmButton>
              <p className="mt-3 text-xs text-muted">
                Added by the {editing.createdBy === "rgs" ? "consultant" : "grower"}
                {editing.source === "auto" && editing.cycleId ? ", written by the run" : editing.source === "call" ? ", from a call write-up" : ""} on {fmtShortDate(todayIn(facility.timezone, new Date(editing.createdAt)), today)}.
                {editing.updatedAt ? ` Last changed ${fmtStamp(editing.updatedAt, facility.timezone)}.` : ""}
              </p>
            </form>
          )}
        </section>
      </div>
    </Shell>
  );
}

/**
 * Each room's flower day on one line. A part never breaks inside ("Flower
 * 04 day 6" stays together, unless one name is wider than the screen) and
 * carries its dot, so a wrapped line never starts with one.
 */
function FlowerLine({ parts, className }: { parts: string[]; className: string }) {
  if (!parts.length) return null;
  return (
    <p className={className}>
      {parts.map((p, i) => (
        <Fragment key={i}>
          <span className="inline-block">
            {p}
            {i < parts.length - 1 ? " ·" : ""}
          </span>{" "}
        </Fragment>
      ))}
    </p>
  );
}

/** The line after a save, saying what happened and where the item is now. */
function savedLine(saved: string | undefined, day: string, item: CalEvent | undefined, today: string): string {
  const on = day ? fmtDayName(day, today) : "";
  if (saved === "added") return item ? `Added "${item.title}" to ${fmtDayName(item.date, today)}.` : on ? `Added to ${on}.` : "Added the item.";
  if (saved === "changed") return item ? `Saved the change to "${item.title}". It is on ${fmtDayName(item.date, today)}.` : on ? `Saved the change. The item is on ${on}.` : "Saved the change.";
  if (saved === "removed") return on ? `Removed the item dated ${on}.` : "Removed the item.";
  return "";
}

/**
 * One item in a list: the tick, the name (which opens it for a change) and a
 * line with its date, room and owner. Two lines, so a long name never
 * squeezes beside a badge on a narrow phone.
 */
function ItemRow({ e, slug, room, today, back, withDate = false, writeUp }: { e: CalEvent; slug: string; room: string; today: string; back: string; withDate?: boolean; writeUp?: string }) {
  const late = isLate(e, today);
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <form action={toggleEvent} className="flex shrink-0">
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="id" value={e.id} />
        <input type="hidden" name="back" value={back} />
        {/* The state wanted, so a repeat of the same tap cannot undo it. */}
        <input type="hidden" name="done" value={e.doneAt ? "0" : "1"} />
        <SubmitButton
          aria-pressed={!!e.doneAt}
          aria-label={e.title}
          pendingText="…"
          className={`hit mt-px flex h-6 w-6 items-center justify-center rounded border text-sm font-bold hover:border-flare ${e.doneAt ? "border-ok bg-ok text-ink" : "border-edge text-transparent aria-busy:text-muted"}`}
        >
          ✓
        </SubmitButton>
      </form>
      <div className="min-w-0 flex-1">
        <Link href={`${back}&edit=${e.id}#edit`} className={`inline-block py-0.5 text-[15px] leading-snug hover:text-flare ${e.doneAt ? "text-muted line-through" : "text-bone"}`}>
          {e.title}
        </Link>
        <p className="text-xs text-muted">
          {withDate && <span className={late ? "font-semibold text-miss" : ""}>{fmtDayName(e.date, today)} · </span>}
          {!withDate && late && <span className="font-semibold text-miss">Past due · </span>}
          {room ? `${room} · ` : ""}
          {e.owner === "rgs" ? "Consultant" : "Grower"}
          {e.doneAt ? " · done" : ""}
        </p>
        {/* A Call item that has happened: the consultant writes it up from here (reports cluster). */}
        {writeUp && (
          <Link href={writeUp} className="hit btn-small mt-2" aria-label={`Write it up: "${e.title}", ${fmtShortDate(e.date, today)}`}>
            Write it up
          </Link>
        )}
      </div>
    </li>
  );
}
