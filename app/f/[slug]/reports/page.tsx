import type { Metadata } from "next";
import Link from "next/link";
import Shell from "@/components/Shell";
import FocusTarget from "@/components/FocusTarget";
import { draftWeek } from "@/app/f/actions";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { addDays, fmtDay, weekStart } from "@/lib/dates";

export const metadata: Metadata = { title: "Reports" };

/** How many reports the list opens with, about a quarter of weeks. */
const NEWEST = 12;

export default async function Reports({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ all?: string }> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await requireFacility(slug);
  // The newest few and how many there are. Every report only when asked for:
  // after a year this was 52 documents read in full to print 52 lines.
  const approved = viewer !== "rgs";
  const [reports, total] = await Promise.all([store.reports(facility.id, { approved, limit: sp.all ? undefined : NEWEST }), store.countReports(facility.id, { approved })]);
  const base = `/f/${facility.slug}`;
  const lastWeek = weekStart(addDays(today, -7));

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/reports">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Weekly reports</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">Week behind, week ahead</h1>
          <p className="mt-3 max-w-2xl text-[15px] text-muted">
            Drafted from the week&apos;s check-ins, the calendar and the call, then read and approved by your consultant.
            Yours to keep.
          </p>
        </div>
        {viewer === "rgs" && (
          <form action={draftWeek} className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="slug" value={facility.slug} />
            <div>
              <label className="label" htmlFor="weekOf">
                Draft the week of
              </label>
              <input id="weekOf" name="weekOf" type="date" className="field" defaultValue={lastWeek} />
            </div>
            <button type="submit" className="btn-primary">
              Draft report
            </button>
          </form>
        )}
      </div>

      <ul className="card mt-8 divide-y divide-line">
        {reports.length === 0 && <li className="px-5 py-4 text-sm text-muted">No reports yet.</li>}
        {reports.map((r, i) => (
          <li key={r.id} id={i === NEWEST ? "older" : undefined} className="flex scroll-mt-28 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
            <Link href={`${base}/reports/${r.id}`} className="font-semibold text-bone hover:text-flare">
              Week of {fmtDay(r.weekOf)} to {fmtDay(addDays(r.weekOf, 6), { month: "short", day: "numeric", year: "numeric" })}
            </Link>
            <span className={`pill ${r.status === "approved" ? "text-ok" : "text-warn"}`}>{r.status}</span>
            <span className="text-sm text-muted">
              {r.behind.length} behind · {r.ahead.length} ahead · {r.actions.length} actions
            </span>
            {viewer === "rgs" && (
              <Link href={`${base}/reports/${r.id}/edit`} className="ml-auto btn-small">
                Edit
              </Link>
            )}
          </li>
        ))}
      </ul>
      {reports.length < total && (
        <p className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
          These are the newest {reports.length} of {total} reports.
          <Link href={`${base}/reports?all=1#older`} className="no-print btn-small hit">
            Show all {total} reports
          </Link>
        </p>
      )}
      {sp.all && <FocusTarget id="older" />}
    </Shell>
  );
}
