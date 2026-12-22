import type { Metadata } from "next";
import Link from "next/link";
import { reviewAll } from "@/app/f/actions";
import ConsultantHeader from "@/components/ConsultantHeader";
import EntryLog from "@/components/EntryLog";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import { plural } from "@/lib/consultant";
import { addDays, daysAgo, fmtDayName } from "@/lib/dates";
import { loadBoards, requireAdmin } from "@/lib/load";
import { REVIEW_WINDOW_DAYS, toReview, waitingActions } from "@/lib/review";
import { store } from "@/lib/store";

export const metadata: Metadata = { title: "Review", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/**
 * The consultant's queue: where he left off (lib/review.ts). For each
 * facility, in the order the home lists them, what a grower has not handed
 * in, what is with the grower to do, and every entry of the last two weeks he
 * has not marked, oldest first, with the form that marks it. Asked for in the
 * review Jake sent on 2026-12-22: Missing, Unreviewed, Reviewed, Action
 * assigned, Resolved. The last three are read on the entry itself, on the
 * room's Entries tab.
 */
export default async function ReviewQueue() {
  await requireAdmin("/admin/review");
  const facilities = await store.listFacilities();
  const boards = await loadBoards(facilities);
  // The earliest day any facility's queue reaches, in the zone furthest behind.
  const since = boards.map((b) => addDays(b.today, -REVIEW_WINDOW_DAYS)).sort()[0] ?? "9999-12-31";
  const [entries, open] = await Promise.all([store.checkinsOfAllSince(since), store.openReviewActionsOfAll()]);
  const blocks = boards
    .map((b) => {
      const queue = toReview(
        entries.filter((c) => c.facilityId === b.facility.id),
        b.today
      );
      const waiting = waitingActions(open.filter((e) => e.facilityId === b.facility.id));
      const missing = b.d.flags.filter((f) => f.severity === "missing");
      return { ...b, queue, waiting, missing };
    })
    .sort((a, z) => z.queue.length - a.queue.length || z.missing.length - a.missing.length || a.facility.name.localeCompare(z.facility.name));
  // An entry changed after its review still names the action that review assigned.
  const actionIds = blocks.flatMap((b) => b.queue.map((c) => c.review?.actionId).filter((id): id is string => !!id));
  const actions = new Map((await store.eventsByIds(actionIds)).map((e) => [e.id, e]));
  const total = blocks.reduce((n, b) => n + b.queue.length, 0);
  const busy = blocks.filter((b) => b.queue.length || b.waiting.length || b.missing.length);
  const quiet = blocks.filter((b) => !b.queue.length && !b.waiting.length && !b.missing.length);

  return (
    <>
      <ConsultantHeader />
      <main id="main" className="wrap flex-1 py-8 sm:py-10">
        <p className="eyebrow">
          <Link href="/admin" className="hit underline decoration-1 underline-offset-2 hover:text-bone">
            Today
          </Link>{" "}
          · review
        </p>
        <h1 className="mt-2 text-3xl sm:text-4xl">{total ? `${plural(total, "entry", "entries")} to review` : "Every entry is reviewed"}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted">
          Entries from the last {REVIEW_WINDOW_DAYS} days that you have not marked, oldest first. Marking one tells the grower it was read. A note goes to the grower with it, and an action becomes an item on the room&apos;s list that the grower ticks
          when it is done.
        </p>

        {busy.map(({ facility: f, today, d, queue, waiting, missing }) => {
          const roomOf = new Map(d.rooms.map((r) => [r.id, r]));
          const back = `/admin/review#${f.slug}`;
          return (
            <section key={f.id} id={f.slug} className="mt-10 scroll-mt-24">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
                <h2 className="text-2xl text-bone">
                  <Link href={`/f/${f.slug}`} className="hit hover:text-flare">
                    {f.name}
                  </Link>
                </h2>
                {queue.length > 1 && (
                  <form action={reviewAll}>
                    <input type="hidden" name="slug" value={f.slug} />
                    <input type="hidden" name="back" value={back} />
                    <SubmitButton className="btn-small" pendingText="Marking…">
                      Mark all {queue.length} reviewed
                    </SubmitButton>
                  </form>
                )}
              </div>

              {missing.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Missing</h3>
                  <ul className="mt-1 text-sm leading-6">
                    {missing.map((m) => (
                      <li key={`${m.roomId}-${m.code}`}>
                        <Link href={`/f/${f.slug}/rooms/${m.roomId}`} className="flex items-start gap-2 py-0.5 text-muted hover:text-bone">
                          <StatusMark tone="miss" label="" className="mt-1.5 shrink-0" />
                          <span className="min-w-0">
                            <span className="font-semibold text-bone">{m.roomName}:</span> {m.text}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {waiting.length > 0 && (
                <div className="mt-4">
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Action assigned, with the grower</h3>
                  <ul className="mt-1 text-sm leading-6">
                    {waiting.map((e) => {
                      const late = e.date < today;
                      return (
                        <li key={e.id}>
                          <Link href={e.roomId ? `/f/${f.slug}/rooms/${e.roomId}#tasks` : `/f/${f.slug}/calendar`} className="flex items-start gap-2 py-0.5 text-muted hover:text-bone">
                            <StatusMark tone={late ? "warn" : "none"} label="" className="mt-1.5 shrink-0" />
                            <span className="min-w-0">
                              <span className="font-semibold text-bone">{e.roomId ? `${roomOf.get(e.roomId)?.name ?? "A room"}: ` : ""}</span>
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

              <div className="mt-4">
                <h3 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Unreviewed</h3>
                <div className="mt-2">
                  {queue.length ? (
                    <EntryLog
                      checkins={queue}
                      timezone={f.timezone}
                      limit={queue.length}
                      targetsFor={(c) => roomOf.get(c.roomId)?.targets}
                      room={(c) => {
                        const r = roomOf.get(c.roomId);
                        return r ? { name: r.name, href: `/f/${f.slug}/rooms/${r.id}#entries` } : undefined;
                      }}
                      review={{ viewer: "rgs", slug: f.slug, today, back, actions }}
                    />
                  ) : (
                    <p className="card px-5 py-4 text-sm text-muted">Nothing waiting. Every entry of the last {REVIEW_WINDOW_DAYS} days is marked.</p>
                  )}
                </div>
              </div>
            </section>
          );
        })}

        {quiet.length > 0 && (
          <p className="mt-10 text-sm text-muted">
            Nothing waiting at{" "}
            {quiet.map((b, i) => (
              <span key={b.facility.id}>
                {i > 0 ? ", " : ""}
                <Link href={`/f/${b.facility.slug}`} className="font-semibold text-bone hover:text-flare">
                  {b.facility.name}
                </Link>
              </span>
            ))}
            .
          </p>
        )}
        {blocks.length === 0 && <p className="card mt-8 p-6 text-sm text-muted">No facilities yet.</p>}
      </main>
    </>
  );
}
