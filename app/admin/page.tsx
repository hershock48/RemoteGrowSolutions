import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { loadDemoFacility, removeDemoFacility, setInquiryStatus } from "@/app/f/actions";
import ConfirmButton from "@/components/ConfirmButton";
import ConsultantHeader from "@/components/ConsultantHeader";
import Notice from "@/components/Notice";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import { byNeed, callLine, cardTone, lastEntryLine, mailHref, plural, reportLine, roomLines, telHref, unjudgedLines } from "@/lib/consultant";
import { DEMO_PASSCODE, DEMO_PEOPLE, DEMO_SLUG, isDemoFacility } from "@/lib/demo";
import { loadBoards, requireAdmin } from "@/lib/load";
import { nowOf, runEntries } from "@/lib/now";
import { REVIEW_WINDOW_DAYS, reviewCounts, reviewLine } from "@/lib/review";
import { store } from "@/lib/store";
import { addDays, fmtStamp, todayIn, weekStart } from "@/lib/dates";
import { quote, usd } from "@/lib/pricing";
import { levelOf, SITE } from "@/lib/site";
import type { Inquiry, Room } from "@/lib/types";

export const metadata: Metadata = { title: "Consultant", robots: { index: false, follow: false } };
// The build has no passcode set, so the gate short-circuits before it reads a
// cookie and Next would happily prerender the redirect for ever. Never static.
export const dynamic = "force-dynamic";

const STATUS_WORD: Record<Inquiry["status"], string> = { new: "New", contacted: "Contacted", onboarded: "Onboarded", passed: "Passed" };

/**
 * The consultant's morning: who needs him. Facilities with a room missing its
 * entries come first, then those with a room out of range, then the rest by
 * name (lib/consultant.ts). Each card names the rooms behind its counts and
 * says when the last call was written up and where the report stands. Then
 * the inquiries from the public page, and the demo's controls at the foot,
 * away from New facility. Every facility is read in a fixed handful of
 * queries (loadBoards), not a dashboard each.
 */
export default async function Admin({ searchParams }: { searchParams: Promise<{ demo?: string; set?: string }> }) {
  await requireAdmin("/admin");
  const sp = await searchParams;
  const facilities = await store.listFacilities();
  // The earliest week a card can ask a report about: the last full week, in the zone furthest behind.
  const since = facilities.map((f) => weekStart(addDays(todayIn(f.timezone), -7))).sort()[0] ?? "9999-12-31";
  // The earliest day a review queue reaches (lib/review.ts), in the zone furthest behind.
  const queueFrom = facilities.map((f) => addDays(todayIn(f.timezone), -REVIEW_WINDOW_DAYS)).sort()[0] ?? "9999-12-31";
  const [boards, calls, reports, inquiries, recent, assigned] = await Promise.all([
    loadBoards(facilities),
    store.latestCallOfAll(),
    store.reportsOfAllSince(since),
    store.inquiries(),
    store.checkinsOfAllSince(queueFrom),
    store.openReviewActionsOfAll(),
  ]);
  const reviewOf = new Map(
    boards.map((b) => [
      b.facility.id,
      reviewCounts(
        recent.filter((c) => c.facilityId === b.facility.id),
        assigned.filter((e) => e.facilityId === b.facility.id),
        b.today
      ),
    ])
  );
  const toReviewAll = [...reviewOf.values()].reduce((n, c) => n + c.unreviewed, 0);
  const cards = byNeed(boards.map((b) => ({ ...b, name: b.facility.name, summary: b.d.summary })));
  const demo = facilities.find((f) => f.slug === DEMO_SLUG);
  const open = inquiries.filter((i) => i.status === "new" || i.status === "contacted");
  const closed = inquiries.filter((i) => i.status === "onboarded" || i.status === "passed");
  const fresh = inquiries.filter((i) => i.status === "new").length;
  const totalFlags = boards.reduce((n, b) => n + b.d.summary.flagged + b.d.summary.missing, 0);
  const justSet = sp.set ? inquiries.find((i) => i.id === sp.set) : undefined;

  return (
    <>
      <ConsultantHeader />
      <main id="main" className="wrap flex-1 py-8 sm:py-10">
        {store.backend !== "postgres" && (
          <p className="warn-band mb-6" role="status">
            {store.backend === "pglite-memory"
              ? "Demo deployment: no database is attached, so this is sample data that resets on its own. Attach a Postgres database (Vercel > Storage > Neon) before a real facility uses it."
              : "Development storage: embedded Postgres in .data/."}
          </p>
        )}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Today</p>
            <h1 className="mt-2 text-3xl sm:text-4xl">
              {facilities.length} facilit{facilities.length === 1 ? "y" : "ies"}, {totalFlags} room{totalFlags === 1 ? "" : "s"} flagged
            </h1>
            <p className="mt-1 text-sm">
              <Link href="/admin/review" className="inline-block py-1 font-semibold text-flare underline underline-offset-2 hover:text-bone">
                {toReviewAll ? `${plural(toReviewAll, "entry", "entries")} to review` : "Review queue: nothing waiting"}
              </Link>
            </p>
            {fresh > 0 && (
              <p className="mt-1 text-sm">
                <a href="#inquiries" className="inline-block py-1 font-semibold text-flare underline underline-offset-2 hover:text-bone">
                  {fresh} new inquir{fresh === 1 ? "y" : "ies"}
                </a>
              </p>
            )}
          </div>
          <Link href="/admin/facilities/new" className="btn-primary">
            New facility
          </Link>
        </div>

        {/* grid-cols-1 caps the one column at the screen's width, so a long word in a card cannot widen the page. */}
        <ul className="mt-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {cards.length === 0 && (
            <li className="card p-6 text-sm text-muted">
              No facilities yet. Create the first one, give the grower its sign-in name and passcode by phone, and have
              them fill in the profile and rooms.
            </li>
          )}
          {cards.map(({ facility: f, today, d }) => {
            const q = quote(f.lightsTotal, f.flowerRooms);
            const flower = d.rooms.some((r) => r.kind === "flower");
            const running = d.rooms.some((r) => r.kind === "flower" && d.activeCycle.has(r.id));
            // Green only when a running flower room is in range: an empty or idle
            // facility, or one whose runs have nothing due yet, is never green.
            const mark = cardTone(d.summary, running, flower);
            // Every room behind the counts: its worst flag, or why its readings
            // cannot be judged ("Old reading", "Partial data"), as lib/rules.ts roomState decides.
            const nowFor = (r: Room) => nowOf(runEntries(r, d.activeCycle.get(r.id), d.recent.get(r.id) ?? []), today);
            const { lines, rest } = roomLines(d.rooms, d.flags, 3, unjudgedLines(d.rooms, d.states, nowFor, today));
            // The flower rooms the three counts leave out, by name when there is one.
            const named = (rooms: { name: string }[], what: string) => (rooms.length === 0 ? "" : rooms.length === 1 ? `${what} ${rooms[0].name}.` : `${what} ${rooms.length} flower rooms.`);
            const uncounted = [named(d.idle, "No run in"), named(d.waiting, "Nothing due yet in")].filter(Boolean).join(" ");
            // Counts left blank at onboarding are stored as 0. A 0 is not a count, and it priced the facility at the lowest tier.
            const counted = f.flowerRooms > 0 && f.lightsTotal > 0;
            const counts = [f.flowerRooms ? plural(f.flowerRooms, "flower room") : "", f.lightsTotal ? plural(f.lightsTotal, "light") : ""].filter(Boolean).join(" · ");
            const report = reportLine(
              reports.filter((r) => r.facilityId === f.id),
              today
            );
            const reportHref = !report.report ? `/f/${f.slug}/reports` : report.report.status === "approved" ? `/f/${f.slug}/reports/${report.report.id}` : `/f/${f.slug}/reports/${report.report.id}/edit`;
            return (
              <li key={f.id} className="card flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h2 className="text-xl font-bold tracking-normal [overflow-wrap:anywhere]">
                      <Link href={`/f/${f.slug}`} className="hit text-bone hover:text-flare">
                        {f.name}
                      </Link>
                    </h2>
                    <p className="text-xs text-muted">
                      {counts || "Room and light counts not filled in"}
                      {levelOf(f.level) ? ` · ${levelOf(f.level)!.name} level` : " · level not set"}
                    </p>
                    <p className="text-xs text-muted">
                      {counted ? (
                        <>
                          {q.tier.name}, {usd(q.tier.monthly)}
                          {q.tier.open ? "+" : ""} a month
                        </>
                      ) : (
                        "The tier is worked out once the counts are in"
                      )}
                    </p>
                  </div>
                  <StatusMark tone={mark.tone} label={mark.label} size={14} className="mt-1.5" />
                </div>
                <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg bg-ink px-2 py-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">On target</dt>
                    <dd className="font-display text-xl font-bold text-ok">{d.summary.onTarget}</dd>
                  </div>
                  <div className="rounded-lg bg-ink px-2 py-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Attention</dt>
                    <dd className={`font-display text-xl font-bold ${d.summary.flagged ? "text-warn" : "text-bone"}`}>{d.summary.flagged}</dd>
                  </div>
                  <div className="rounded-lg bg-ink px-2 py-2">
                    <dt className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted">Missing</dt>
                    <dd className={`font-display text-xl font-bold ${d.summary.missing ? "text-miss" : "text-bone"}`}>{d.summary.missing}</dd>
                  </div>
                </dl>
                {lines.length > 0 && (
                  <ul className="mt-3 text-[13px] leading-5">
                    {lines.map((l) => (
                      <li key={l.roomId}>
                        <Link href={`/f/${f.slug}/rooms/${l.roomId}${l.code === "overdue" ? "#tasks" : ""}`} className="flex items-start gap-2 py-1 text-muted hover:text-bone">
                          <StatusMark tone={l.tone} label="" className="mt-1" />
                          <span className="min-w-0">
                            <span className="font-semibold text-bone">{l.roomName}:</span> {l.text}
                            {l.more ? ` The room page lists ${l.more} more.` : ""}
                          </span>
                        </Link>
                      </li>
                    ))}
                    {rest > 0 && (
                      <li>
                        <Link href={`/f/${f.slug}/rooms`} className="block py-1 pl-5 text-muted hover:text-bone">
                          {plural(rest, "more room")} {rest === 1 ? "is" : "are"} flagged on the Rooms tab.
                        </Link>
                      </li>
                    )}
                  </ul>
                )}
                {!flower ? (
                  <Link href={`/f/${f.slug}/rooms/new`} className="mt-2 inline-block py-1 text-xs text-muted underline decoration-1 underline-offset-2 hover:text-flare">
                    No flower rooms yet.
                  </Link>
                ) : (
                  uncounted && (
                    <Link href={`/f/${f.slug}/rooms`} className="mt-2 inline-block py-1 text-xs text-muted underline decoration-1 underline-offset-2 hover:text-flare">
                      {uncounted}
                    </Link>
                  )
                )}
                <div className="mt-3 text-xs text-muted">
                  <p>{lastEntryLine(d.rooms.flatMap((r) => d.recent.get(r.id) ?? []), today)}</p>
                  <p>
                    <Link href={`/admin/review#${f.slug}`} className={`inline-block py-1 hover:text-bone ${reviewOf.get(f.id)?.unreviewed ? "font-semibold text-bone" : ""}`}>
                      {reviewLine(reviewOf.get(f.id) ?? { unreviewed: 0, waiting: 0, overdue: 0 })}
                    </Link>
                  </p>
                  <p>
                    <Link href={`/f/${f.slug}/notes`} className="inline-block py-1 hover:text-bone">
                      {callLine(
                        calls.filter((c) => c.facilityId === f.id),
                        today
                      )}
                    </Link>
                  </p>
                  <p>
                    <Link href={reportHref} className="inline-block py-1 hover:text-bone">
                      {report.text}
                    </Link>
                  </p>
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-3">
                  <Link href={`/f/${f.slug}`} className="btn-small">
                    Open
                  </Link>
                  <Link href={`/f/${f.slug}/notes/new`} className="btn-small">
                    Write up a call
                  </Link>
                  <Link href={`/f/${f.slug}/reports`} className="btn-small">
                    Reports
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>

        <section id="inquiries" className="mt-14 scroll-mt-24">
          <h2 className="text-2xl text-bone">Inquiries</h2>
          <p className="mt-1 text-sm text-muted">From the public page. {open.length} open.</p>
          {justSet && (
            <Notice className="mt-4">
              {justSet.name} is marked {STATUS_WORD[justSet.status]}.
              {justSet.status === "onboarded" || justSet.status === "passed" ? " It is folded under Onboarded or passed." : ""}
            </Notice>
          )}
          <ul className="card mt-4 divide-y divide-line">
            {open.length === 0 && <li className="px-5 py-4 text-sm text-muted">{inquiries.length ? "None open." : "None yet."}</li>}
            {open.map((i) => (
              <InquiryRow key={i.id} i={i} />
            ))}
          </ul>
          {closed.length > 0 && (
            <details className="mt-4">
              {/* The app's summary look with its marker, so it reads as something that opens. py-3 makes it 44px tall. */}
              <summary className="cursor-pointer py-3 text-sm font-semibold text-flare">Onboarded or passed ({closed.length})</summary>
              <ul className="card mt-2 divide-y divide-line">
                {closed.map((i) => (
                  <InquiryRow key={i.id} i={i} />
                ))}
              </ul>
            </details>
          )}
        </section>

        <section id="demo" className="mt-14 scroll-mt-24">
          <h2 className="text-2xl text-bone">Demo</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            A sample facility with four flower rooms and three weeks of entries, for showing the product.
            {/* The sample's sign-in is given only while the name demo is, or can become, the sample's. */}
            {demo && !isDemoFacility(demo) ? null : (
              <>
                {demo ? " Its grower sign-in is " : " Loading it adds it to this page. Its grower sign-in will be "}
                <code className="text-bone">{DEMO_SLUG}</code>, passcode <code className="text-bone">{DEMO_PASSCODE}</code>. Two of its crew sign in by name, with{" "}
                <code className="text-bone">{DEMO_PEOPLE[0].passcode}</code> and <code className="text-bone">{DEMO_PEOPLE[1].passcode}</code>.
              </>
            )}
          </p>
          {sp.demo === "loaded" && (
            <Notice className="mt-4 max-w-2xl">
              {/* With no database attached there is no Remove, and the sample is always there to rebuild. */}
              {store.backend === "pglite-memory" ? "The demo facility is rebuilt." : "The demo facility is loaded. Remove it here when you are done showing it."}
            </Notice>
          )}
          {sp.demo === "removed" && <Notice className="mt-4 max-w-2xl">The demo facility is removed, with its entries and files.</Notice>}
          {sp.demo === "other" && (
            <Notice tone="error" className="mt-4 max-w-2xl">
              The sign-in name {DEMO_SLUG} belongs to a facility that is not the sample, so nothing was changed.
            </Notice>
          )}
          {demo && !isDemoFacility(demo) ? (
            <p className="mt-4 max-w-2xl text-sm text-muted">
              {demo.name} uses the sign-in name {DEMO_SLUG}, so the sample cannot be loaded here.
            </p>
          ) : (
            <>
              {/* A two-press button must stay under the finger once armed. Its armed words are longer than
                  its label, so it grows to the right. Below sm each button has its own row, so the pressed
                  one never wraps to the next line. */}
              <div className="mt-4 flex flex-col items-start gap-3 sm:flex-row">
                {demo ? (
                  <>
                    <form action={loadDemoFacility}>
                      <ConfirmButton className="btn-ghost" confirmText="Press again to rebuild the demo" pendingText="Rebuilding…">
                        Rebuild the demo facility
                      </ConfirmButton>
                    </form>
                    {store.backend !== "pglite-memory" && (
                      <form action={removeDemoFacility}>
                        <ConfirmButton className="btn-ghost" confirmText="Press again to remove the demo">
                          Remove the demo facility
                        </ConfirmButton>
                      </form>
                    )}
                  </>
                ) : (
                  <form action={loadDemoFacility}>
                    <SubmitButton className="btn-ghost" pendingText="Loading…">
                      Load the demo facility
                    </SubmitButton>
                  </form>
                )}
              </div>
              {demo && (
                <p className="hint mt-3 max-w-2xl">
                  {store.backend === "pglite-memory"
                    ? "Rebuilding puts the sample back as it was. With no database attached it also comes back on its own at every start."
                    : "Rebuilding puts the sample back as it was and wipes anything typed into it since."}
                </p>
              )}
            </>
          )}
        </section>
      </main>
    </>
  );
}

function InquiryRow({ i }: { i: Inquiry }) {
  // The email and the phone are boxes of their own on one line, 28px tall with
  // py-1, so a wrapped email and the phone never cover each other's words (a
  // 44px overlay on inline links did).
  const contact = "max-w-full py-1 text-bone underline decoration-edge underline-offset-2 hover:text-flare";
  // Only a plain address or number becomes a link: the words are the visitor's (lib/consultant.ts).
  const mail = mailHref(i.email);
  const tel = telHref(i.phone);
  const contacts: React.ReactNode[] = [
    i.email &&
      (mail ? (
        <a key="email" href={mail} className={contact}>
          {i.email}
        </a>
      ) : (
        <span key="email" className="py-1">
          {i.email}
        </span>
      )),
    i.phone &&
      (tel ? (
        <a key="phone" href={tel} className={contact}>
          {i.phone}
        </a>
      ) : (
        <span key="phone" className="py-1">
          {i.phone}
        </span>
      )),
  ].filter(Boolean);
  const parts: React.ReactNode[] = [i.state, i.lights || i.rooms ? `${i.lights || "?"} lights, ${i.rooms || "?"} rooms` : "", i.sensors].filter(Boolean);
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4">
      {/* At least 16rem, so on a phone the status controls go under the words instead of squeezing them. */}
      <div className="min-w-[min(100%,16rem)] flex-1">
        <p className="font-semibold text-bone">
          {i.name}
          {i.facility ? <span className="text-muted"> · {i.facility}</span> : null}
        </p>
        {contacts.length > 0 && <p className="flex flex-wrap gap-x-4 text-sm text-muted [overflow-wrap:anywhere]">{contacts}</p>}
        {parts.length > 0 && (
          <p className="text-sm text-muted [overflow-wrap:anywhere]">
            {parts.map((part, n) => (
              <Fragment key={n}>
                {n ? " · " : ""}
                {part}
              </Fragment>
            ))}
          </p>
        )}
        {i.note && <p className="mt-1 whitespace-pre-line text-sm text-bone/85">{i.note}</p>}
        <p className="mt-1 text-xs text-muted">{fmtStamp(i.createdAt, SITE.timezone)}</p>
        {i.facilitySlug && (
          <p className="text-xs">
            <Link href={`/f/${i.facilitySlug}/profile`} className="inline-block py-1 text-bone underline decoration-edge underline-offset-2 hover:text-flare">
              Became the facility {i.facilitySlug}
            </Link>
          </p>
        )}
      </div>
      <form action={setInquiryStatus} className="flex items-center gap-2">
        <input type="hidden" name="id" value={i.id} />
        <label className="sr-only" htmlFor={`st-${i.id}`}>
          Status
        </label>
        <select id={`st-${i.id}`} name="status" className="field !min-h-[36px] !py-1 text-sm" defaultValue={i.status}>
          <option value="new">New</option>
          <option value="contacted">Contacted</option>
          <option value="onboarded">Onboarded</option>
          <option value="passed">Passed</option>
        </select>
        <SubmitButton className="btn-small" pendingText="Setting…">
          Set
        </SubmitButton>
      </form>
      {i.status !== "onboarded" && (
        <Link href={`/admin/facilities/new?from=${i.id}`} className="btn-small">
          Create facility
        </Link>
      )}
    </li>
  );
}
