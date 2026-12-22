import Link from "next/link";
import { plural } from "@/lib/consultant";
import { daysAgo, flowerDay, fmtDayName, fmtShortDate } from "@/lib/dates";
import { reviewCounts, toReview, waitingActions } from "@/lib/review";
import type { RoomBoard } from "@/lib/roomboard";
import { SEVERITY_RANK, type Flag, type RoomState } from "@/lib/rules";
import type { CalEvent, Checkin, Cycle, Room } from "@/lib/types";
import StatusMark from "./StatusMark";

const KIND: Record<Room["kind"], string> = { flower: "Flower", veg: "Veg", mom: "Mothers", clone: "Clones" };

/**
 * The first thing on a facility's home, asked for in the review Jake sent on
 * 2026-12-22. It is the same facts the page already had, pulled to the top
 * and cut to what each side acts on:
 *
 *   the grower      today's work: each room with something still open, the
 *                   one button that opens its entry, and what the consultant
 *                   assigned
 *   the consultant  where the facility stands: what waits for his review,
 *                   what is with the grower, what is missing or out of range,
 *                   and one line per room
 *
 * The room cards, the profile and the dates are all still below it.
 */
export default function TodayPanel({
  slug,
  viewer,
  today,
  boards,
  rooms,
  states,
  activeCycle,
  recent,
  flags,
  entries,
  actions,
  facilityDue,
}: {
  slug: string;
  viewer: "rgs" | "client";
  today: string;
  /** The checklist for each flower room with a run on (lib/board.ts). */
  boards: RoomBoard[];
  rooms: Room[];
  states: Map<string, RoomState>;
  activeCycle: Map<string, Cycle>;
  recent: Map<string, Checkin[]>;
  flags: Flag[];
  /** The facility's entries of the review window (lib/review.ts). */
  entries: Checkin[];
  /** The actions assigned from a review and not ticked done. */
  actions: CalEvent[];
  facilityDue: number;
}) {
  const base = `/f/${slug}`;
  const nameOf = new Map(rooms.map((r) => [r.id, r.name]));
  const waiting = waitingActions(actions);

  if (viewer === "client") {
    const open = boards.map((b) => ({ b, left: b.today.filter((s) => !s.done) })).filter((x) => x.left.length > 0);
    const done = boards.filter((b) => b.today.length > 0 && b.today.every((s) => s.done));
    const lines = open.reduce((n, x) => n + x.left.length, 0);
    // A room's open lines, three by name and the rest counted: the room's own list has them all.
    const some = (titles: string[]) => (titles.length > 3 ? `${titles.slice(0, 3).join(", ")}, and ${titles.length - 3} more` : titles.join(", "));
    return (
      <section id="today" aria-labelledby="today-h" className="card mt-6 scroll-mt-28 p-5 sm:p-6">
        <h2 id="today-h" className="eyebrow">
          Today&apos;s work
        </h2>
        <p className="mt-2 font-display text-xl font-bold text-bone">{open.length ? `${plural(open.length, "room")} with work left today` : boards.length ? "Every room is done for today" : "Nothing is due today"}</p>
        {open.length > 0 && <p className="text-sm text-muted">{plural(lines, "line")} still open in all. The entry form ticks most of them as you fill it in.</p>}
        {waiting.length > 0 && (
          <div className="mt-4">
            <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">From your consultant</h3>
            <ul className="mt-1 text-sm leading-6">
              {waiting.map((e) => {
                const late = e.date < today;
                return (
                  <li key={e.id}>
                    <Link href={e.roomId ? `${base}/rooms/${e.roomId}#tasks` : `${base}/calendar`} className="flex items-start gap-2 py-0.5 text-muted hover:text-bone">
                      <StatusMark tone={late ? "warn" : "none"} label="" className="mt-1.5 shrink-0" />
                      <span className="min-w-0">
                        <span className="font-semibold text-bone">{e.roomId ? `${nameOf.get(e.roomId) ?? "A room"}: ` : ""}</span>
                        {e.title}, due {fmtDayName(e.date, today)}
                        {late ? `, ${daysAgo(e.date, today)}` : ""}.
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {open.length > 0 && (
          <ul className="mt-3 divide-y divide-line/60 border-y border-line/60">
            {open.map(({ b, left: l }) => (
              <li key={b.room.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3">
                <div className="min-w-0">
                  <p className="text-sm">
                    <Link href={`${base}/rooms/${b.room.id}#tasks`} className="font-semibold text-bone hover:text-flare">
                      {b.room.name}
                    </Link>
                    <span className="text-muted">
                      {" "}
                      · {b.today.length - l.length} of {b.today.length} done
                    </span>
                  </p>
                  <p className="text-[13px] text-muted">Still open: {some(l.map((s) => s.task.title))}.</p>
                </div>
                <Link href={`${base}/checkin?room=${b.room.id}`} className="btn-primary !min-h-[40px] !px-4 !py-2 text-sm">
                  {b.entryToday ? "Add to today's entry" : "Enter today's readings"}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {facilityDue > 0 && (
          <p className="mt-3 text-sm text-muted">
            <Link href="#facility-dates" className="font-semibold text-flare underline underline-offset-2 hover:text-bone">
              {plural(facilityDue, "facility item")} due
            </Link>
            , listed under Facility dates below.
          </p>
        )}
        {done.length > 0 && <p className="mt-3 text-sm text-muted">Done for today: {done.map((b) => b.room.name).join(", ")}.</p>}
      </section>
    );
  }

  const counts = reviewCounts(entries, actions, today);
  const queue = toReview(entries, today);
  const missing = flags.filter((f) => f.severity === "missing");
  const out = flags.filter((f) => f.severity === "attention");
  const issues = [...missing, ...out].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
  const shown = issues.slice(0, 8);
  const stat = (label: string, n: number, tone: string, href: string, note?: string) => (
    <Link href={href} className="rounded-lg bg-ink px-3 py-2 text-center no-underline hover:bg-ink-panel">
      <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">{label}</dt>
      <dd className={`font-display text-xl font-bold ${n ? tone : "text-bone"}`}>{n}</dd>
      {note && <dd className="text-[11px] text-muted">{note}</dd>}
    </Link>
  );
  return (
    <section id="today" aria-labelledby="today-h" className="card mt-6 scroll-mt-28 p-5 sm:p-6">
      <h2 id="today-h" className="eyebrow">
        Where it stands
      </h2>
      <dl className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {stat("To review", counts.unreviewed, "text-warn", `/admin/review#${slug}`)}
        {stat("With the grower", counts.waiting, counts.overdue ? "text-warn" : "text-bone", `/admin/review#${slug}`, counts.overdue ? `${counts.overdue} past due` : undefined)}
        {stat("Missing", missing.length, "text-miss", "#flower-rooms")}
        {stat("Out of range", out.length, "text-warn", "#flower-rooms")}
      </dl>
      {shown.length > 0 ? (
        <div className="mt-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Outstanding</h3>
          <ul className="mt-1 text-sm leading-6">
            {shown.map((f, i) => (
              <li key={`${f.roomId}-${f.code}-${i}`}>
                <Link href={`${base}/rooms/${f.roomId}`} className="flex items-start gap-2 py-0.5 text-muted hover:text-bone">
                  <StatusMark tone={f.severity === "missing" ? "miss" : "warn"} label="" className="mt-1.5 shrink-0" />
                  <span className="min-w-0">
                    <span className="font-semibold text-bone">{f.roomName}:</span> {f.text}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {issues.length > shown.length && <p className="mt-1 text-xs text-muted">And {issues.length - shown.length} more on the room cards below.</p>}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted">Nothing is missing and nothing is out of range.</p>
      )}
      {rooms.length > 0 && (
        <div className="mt-4">
          <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Rooms</h3>
          <ul className="mt-1 divide-y divide-line/60 border-y border-line/60 text-sm">
            {rooms.map((r) => {
              const cycle = activeCycle.get(r.id);
              const day = cycle ? flowerDay(cycle.flipDate, today) : null;
              const state = states.get(r.id);
              const last = (recent.get(r.id) ?? [])[0];
              const n = queue.filter((c) => c.roomId === r.id).length;
              return (
                <li key={r.id}>
                  <Link href={`${base}/rooms/${r.id}${n ? "#entries" : ""}`} className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-0.5 py-2 text-muted no-underline hover:text-bone sm:grid-cols-[minmax(7rem,1.2fr)_5rem_minmax(7rem,1fr)_minmax(8rem,1fr)_6rem]">
                    <span className="font-semibold text-bone">{r.name}</span>
                    <span className="text-xs max-sm:text-right">{day !== null ? `Day ${day}` : r.kind === "flower" ? "No run" : KIND[r.kind]}</span>
                    <span className="flex items-center gap-1.5 text-xs">
                      <StatusMark tone={state?.tone ?? "none"} label="" />
                      {state?.word ?? "Not judged"}
                    </span>
                    <span className="text-xs max-sm:text-right">{last ? `Last entry ${fmtShortDate(last.day, today)}` : "No entry yet"}</span>
                    <span className={`text-xs sm:text-right ${n ? "font-semibold text-warn" : ""}`}>{n ? `${n} to review` : "Reviewed"}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
