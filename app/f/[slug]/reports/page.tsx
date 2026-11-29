import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import Shell from "@/components/Shell";
import FocusTarget from "@/components/FocusTarget";
import OnceToken from "@/components/OnceToken";
import SubmitButton from "@/components/SubmitButton";
import { draftWeek } from "@/app/f/actions";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { fmtShortDate, todayIn } from "@/lib/dates";
import { draftWeekFor, weekWords } from "@/lib/report";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ all?: string }> };

// One gate per request, shared by the title and the page.
const access = cache(requireFacility);

/** How many reports the list opens with, about a quarter of weeks. */
const NEWEST = 12;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { facility } = await access((await params).slug);
  return { title: `Reports · ${facility.name}` };
}

export default async function Reports({ params, searchParams }: Params) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await access(slug);
  const base = `/f/${facility.slug}`;
  const offered = draftWeekFor(today);
  // The newest few and how many there are. Every report only when asked for:
  // after a year this was 52 documents read in full to print 52 lines. The
  // week Draft report offers is looked up on its own, so the short list
  // never decides whether it has a report.
  const approved = viewer !== "rgs";
  const [reports, total, hasOne] = await Promise.all([
    store.reports(facility.id, { approved, limit: sp.all ? undefined : NEWEST }),
    store.countReports(facility.id, { approved }),
    viewer === "rgs" ? store.reportForWeek(facility.id, offered) : Promise.resolve(null),
  ]);

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/reports">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Weekly reports · {facility.name}</p>
          <h1 className="mt-2 text-3xl sm:text-4xl">Week behind, week ahead</h1>
          <p className="mt-3 max-w-2xl text-[15px] text-muted">
            Drafted from the week&apos;s entries, the calendar and the week&apos;s call notes, then read and approved by your
            consultant. Yours to keep.
          </p>
        </div>
        {viewer === "rgs" && (
          <div className="max-w-sm">
            <form action={draftWeek} className="flex flex-wrap items-end gap-2">
              <OnceToken />
              <input type="hidden" name="slug" value={facility.slug} />
              <div>
                <label className="label" htmlFor="weekOf">
                  Draft the week of
                </label>
                <input id="weekOf" name="weekOf" type="date" className="field" defaultValue={offered} aria-describedby={hasOne ? "weekOf-has" : undefined} />
              </div>
              <SubmitButton pendingText="Drafting…">Draft report</SubmitButton>
            </form>
            {hasOne && (
              <p id="weekOf-has" className="mt-2 text-xs text-muted">
                {weekWords(offered, today)} has {hasOne.status === "approved" ? "an approved report" : "a draft"} already.{" "}
                <Link href={`${base}/reports/${hasOne.id}`} className="hit font-semibold text-flare hover:underline">
                  Open it
                </Link>
              </p>
            )}
          </div>
        )}
      </div>

      <ul className="card mt-8 divide-y divide-line">
        {reports.length === 0 && <li className="px-5 py-4 text-sm text-muted">No reports yet.</li>}
        {reports.map((r, i) => {
          const n = r.actions.length;
          return (
            <li key={r.id} id={i === NEWEST ? "older" : undefined} className="flex scroll-mt-28 flex-wrap items-center gap-x-4 gap-y-1 px-5 py-4">
              <Link href={`${base}/reports/${r.id}`} className="py-1 font-semibold text-bone hover:text-flare">
                Week of {weekWords(r.weekOf, today)}
              </Link>
              <span className={`pill ${r.status === "approved" ? "text-ok" : "text-warn"}`}>
                {r.status === "approved" ? `Approved${r.approvedAt ? ` ${fmtShortDate(todayIn(facility.timezone, new Date(r.approvedAt)), today)}` : ""}` : "Draft"}
              </span>
              {viewer === "rgs" && r.revision && <span className="pill text-warn">Unpublished changes</span>}
              <span className="text-sm text-muted">
                {n === 0 ? "No priority actions" : `${n} priority action${n === 1 ? "" : "s"}`}
              </span>
              {viewer === "rgs" && (
                <Link href={`${base}/reports/${r.id}/edit`} className="hit ml-auto btn-small" aria-label={`Edit the week of ${weekWords(r.weekOf, today)}`}>
                  Edit
                </Link>
              )}
            </li>
          );
        })}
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
