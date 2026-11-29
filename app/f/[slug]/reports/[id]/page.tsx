import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";
import LineChart, { Legend } from "@/components/LineChart";
import Notice from "@/components/Notice";
import PrintButton from "@/components/PrintButton";
import StatusMark from "@/components/StatusMark";
import SubmitButton from "@/components/SubmitButton";
import { approveRevision, discardRevision } from "@/app/f/actions";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { addDays, fmtDay, fmtShortDate, fmtStamp, todayIn } from "@/lib/dates";
import { daysInWeek, runForWeek, weekWords } from "@/lib/report";
import { delta, ecSeries, previousQuarter, quarterKpis, quarterOf, runReadings } from "@/lib/series";
import { SITE } from "@/lib/site";
import type { Cycle } from "@/lib/types";

type Params = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ saved?: string; found?: string; version?: string }> };

// The gate and the report, once per request: the title needs them as well,
// and must 404 exactly where the page does, so a draft's week never reaches a grower.
const load = cache(async (slug: string, id: string) => {
  const access = await requireFacility(slug);
  const r = await store.report(id);
  if (!r || r.facilityId !== access.facility.id) notFound();
  if (r.status !== "approved" && access.viewer !== "rgs") notFound();
  return { ...access, r };
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, id } = await params;
  const { facility, r, today } = await load(slug, id);
  return { title: `Week of ${weekWords(r.weekOf, today)} · ${facility.name}` };
}

/** What a save just did, in the words of the screen it lands on. */
const SAVED: Record<string, string> = {
  draft: "Draft saved. The grower cannot see it until you approve it.",
  approved: "Approved. The grower can read it now.",
  unapproved: "Back to draft. The grower no longer sees it.",
  revision: "Changes saved and not published. The grower still reads the approved version.",
  unchanged: "Nothing differs from what the grower reads, so there is nothing waiting to publish.",
  discarded: "Changes discarded. This is the report as the grower reads it.",
  "1": "Saved.",
};

/**
 * The deliverable. Words from the consultant, then the quarter's three
 * numbers an owner cares about, then one chart per room with the report's
 * week shaded on the run, then the drafted text. It prints as a document:
 * white paper, ink, charts in their print palette, a running footer.
 *
 * Charts and KPI tiles are computed when the page renders, from the data as
 * it stands. The text is what the consultant approved. If a reading is
 * edited after approval the chart moves and the text does not, which is
 * the honest outcome for a document that says "at the time of writing".
 */
export default async function ReportPage({ params, searchParams }: Params) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const { facility, viewer, today, r } = await load(slug, id);
  const base = `/f/${facility.slug}`;
  const weekEnd = addDays(r.weekOf, 6);
  // The grower reads the approved words, always. The consultant reads the
  // unpublished changes when there are some, to see them before approving,
  // and can switch to what the grower reads.
  const pending = viewer === "rgs" ? r.revision : undefined;
  const showPending = !!pending && sp.version !== "approved";
  const words = showPending && pending ? pending : r;
  const approvedOn = r.approvedAt ? fmtShortDate(todayIn(facility.timezone, new Date(r.approvedAt)), today) : "";

  const [rooms, cycles, weekCheckins] = await Promise.all([store.rooms(facility.id), store.cycles(facility.id), store.checkinsBetween(facility.id, r.weekOf, weekEnd)]);
  const flower = rooms.filter((x) => x.kind === "flower" && !x.archivedAt);
  // The run each room's week belongs to: the one its entries carry (a room
  // that turned over mid-week charts the run with more of the week), the
  // same rule the draft names runs by (lib/report.ts).
  const runAt = (roomId: string): Cycle | null => runForWeek(roomId, cycles, weekCheckins, r.weekOf, weekEnd);
  const charts = (
    await Promise.all(
      flower.map(async (room) => {
        const cycle = runAt(room.id);
        if (!cycle || !weekCheckins.some((c) => c.roomId === room.id)) return null;
        // The run by its own id and dates, as far as the report's week. Read
        // from the room's latest 200 entries, a report more than eight months
        // old drew part of the run or none of it.
        const rs = runReadings(await store.checkinsForRun(room.id, cycle.id, cycle.flipDate, weekEnd, weekEnd), cycle).filter((x) => x.c.day <= weekEnd);
        const series = ecSeries(rs, room);
        const shade = daysInWeek(cycle, r.weekOf, weekEnd);
        return { room, cycle, series, shade };
      })
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  const q = quarterOf(r.weekOf);
  const k = quarterKpis(cycles, rooms, q);
  const p = quarterKpis(cycles, rooms, previousQuarter(q));

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/reports">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <Link href={`${base}/reports`} className="hit py-1 text-sm text-muted hover:text-flare">
          All reports
        </Link>
        <div className="flex flex-wrap gap-2">
          {viewer === "rgs" && (
            <Link href={`${base}/reports/${r.id}/edit`} className="btn-ghost">
              Edit
            </Link>
          )}
          <PrintButton />
        </div>
      </div>
      {viewer === "rgs" && sp.saved && SAVED[sp.saved] && <Notice className="no-print mt-4">{SAVED[sp.saved]}</Notice>}
      {viewer === "rgs" && sp.found === "approved" && (
        <Notice tone="info" className="no-print mt-4">
          The week of {weekWords(r.weekOf, today)} already has an approved report, shown below. Use Edit to change it.
        </Notice>
      )}
      {pending && (
        <Notice tone="info" className="no-print mt-4">
          <p>
            {showPending ? "You are reading unpublished changes" : "You are reading the report as the grower reads it"}, saved{" "}
            {fmtStamp(pending.savedAt, facility.timezone)}. The grower reads the version approved {approvedOn}.{" "}
            <Link href={showPending ? `${base}/reports/${r.id}?version=approved` : `${base}/reports/${r.id}`} className="hit font-semibold text-flare hover:underline">
              {showPending ? "See what the grower reads" : "See your changes"}
            </Link>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <form action={approveRevision}>
              <input type="hidden" name="slug" value={facility.slug} />
              <input type="hidden" name="id" value={r.id} />
              <SubmitButton className="btn-primary" pendingText="Approving…">
                Approve the changes
              </SubmitButton>
            </form>
            <form action={discardRevision}>
              <input type="hidden" name="slug" value={facility.slug} />
              <input type="hidden" name="id" value={r.id} />
              <ConfirmButton className="btn-ghost" confirmText="Press again to discard" pendingText="Discarding…">
                Discard the changes
              </ConfirmButton>
            </form>
          </div>
        </Notice>
      )}

      <article className="print-sheet card mt-6 p-7 sm:p-10 print:mt-0 print:border-0 print:p-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-6">
          <div>
            <p className="eyebrow">{SITE.name} · weekly report</p>
            <h1 className="mt-2 text-3xl sm:text-4xl">{facility.name}</h1>
            <p className="mt-2 text-[15px] text-muted">
              Week of {fmtDay(r.weekOf, { month: "long", day: "numeric" })} to {fmtDay(weekEnd, { month: "long", day: "numeric", year: "numeric" })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <span className={`pill ${r.status === "approved" ? "text-ok" : "text-warn"}`}>{r.status === "approved" ? `Approved ${approvedOn}` : "Draft, not yet sent"}</span>
            {showPending && <span className="pill text-warn">Unpublished changes</span>}
          </div>
        </header>

        {words.note && (
          <section className="mt-8 print-break">
            <h2 className="text-lg text-bone">From your consultant</h2>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-relaxed text-bone/90">{words.note}</p>
          </section>
        )}

        {/* ── The owner's numbers ── */}
        <section className="mt-8 print-break">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg text-bone">{q.label} so far</h2>
            <p className="text-xs text-muted">Changes are against all of {previousQuarter(q).label}, so a partial quarter reads low on harvests until it fills. Grams per square foot needs a dry weight recorded at harvest.</p>
          </div>
          <dl className="mt-3 grid gap-px overflow-hidden rounded-xl2 border border-line bg-line sm:grid-cols-3">
            <Kpi label="Harvests" value={String(k.harvests)} change={delta(k.harvests, p.harvests)} unit="" better="up" />
            <Kpi label="Grams per sq ft, average" value={k.gPerSqft === null ? "No weights yet" : k.gPerSqft.toFixed(1)} sub={k.gPerSqft !== null ? `${k.weighed} of ${k.harvests} weighed` : undefined} change={delta(k.gPerSqft, p.gPerSqft)} unit="" better="up" />
            <Kpi label="Days in flower, average" value={k.daysInFlower === null ? "No harvests yet" : k.daysInFlower.toFixed(0)} change={delta(k.daysInFlower, p.daysInFlower)} unit=" days" better="down" />
          </dl>
        </section>

        {/* ── One chart per room ── */}
        {charts.length > 0 && (
          <section className="mt-8">
            <h2 className="text-lg text-bone">Each run, with this week shaded</h2>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              {charts.map(({ room, cycle, series, shade }) => (
                <div key={room.id} className="card print-break p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-sm font-semibold text-bone">
                      {room.name} <span className="font-normal text-muted">· {cycle.genetic || "run"}, day {shade[0]} to {shade[1]}</span>
                    </h3>
                    <Legend series={series} />
                  </div>
                  <div className="mt-2">
                    <LineChart series={series} width={480} height={200} yLabel="mS/cm" shade={shade} ariaLabel={`${room.name}: feed and runoff EC over the run, this week shaded`} />
                  </div>
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="mt-8 grid gap-8 md:grid-cols-2">
          <Block title="Week behind" items={words.behind} />
          <Block title="Week ahead" items={words.ahead} />
        </div>

        <section className="mt-8 print-break">
          <h2 className="text-lg text-bone">Priority actions</h2>
          {words.actions.length === 0 ? (
            <p className="mt-2 text-sm text-muted">None carried.</p>
          ) : (
            <table className="tbl mt-3">
              <thead>
                <tr>
                  <th scope="col">Action</th>
                  <th scope="col">Owner</th>
                  <th scope="col">By</th>
                </tr>
              </thead>
              <tbody>
                {words.actions.map((a, i) => (
                  <tr key={i}>
                    <td>{a.text}</td>
                    <td className="text-muted">{a.owner === "rgs" ? "Consultant" : "Grower"}</td>
                    <td className="text-muted">{a.due ? fmtShortDate(a.due, today) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        {words.exceptions.length > 0 && (
          <section className="mt-8 print-break">
            <h2 className="text-lg text-bone">KPI exceptions at the time of writing</h2>
            <ul className="mt-2 space-y-1.5 text-[15px] text-bone/90">
              {words.exceptions.map((x, i) => (
                <li key={i} className="flex gap-2">
                  <StatusMark tone="warn" label="" className="mt-1.5 self-start" />
                  <span className="whitespace-pre-line">{x}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="mt-10 border-t border-line pt-4 text-xs text-muted">
          Targets are this facility&apos;s own, set at onboarding and on the weekly call. This report is yours to keep.
        </footer>
      </article>
      <div className="print-footer" aria-hidden="true">
        {SITE.name} · {facility.name} · week of {weekWords(r.weekOf)}, {weekEnd.slice(0, 4)}
      </div>
    </Shell>
  );
}

function Kpi({ label, value, sub, change, unit, better }: { label: string; value: string; sub?: string; change: number | null; unit: string; better: "up" | "down" }) {
  const good = change === null ? null : change === 0 ? null : (change > 0) === (better === "up");
  const arrow = change === null || change === 0 ? "" : change > 0 ? "▲" : "▼";
  return (
    <div className="bg-ink-panel px-5 py-4">
      <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-bold text-bone">{value}</dd>
      <dd className="mt-0.5 text-xs text-muted">
        {sub ? `${sub}. ` : ""}
        {change === null ? "No prior quarter to compare." : change === 0 ? "Level with last quarter." : (
          <span className={good ? "text-ok" : "text-warn"}>
            {arrow} {Math.abs(change) % 1 === 0 ? Math.abs(change) : Math.abs(change).toFixed(1)}
            {unit} against last quarter
          </span>
        )}
      </dd>
    </div>
  );
}

function Block({ title, items }: { title: string; items: string[] }) {
  return (
    <section className="print-break">
      <h2 className="text-lg text-bone">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-muted">Nothing recorded.</p>
      ) : (
        <ul className="mt-3 space-y-3 text-[15px] leading-relaxed text-bone/90">
          {/* An item can hold a grower's note typed on two lines: its breaks show. */}
          {items.map((x, i) => (
            <li key={i} className="whitespace-pre-line">
              {x}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
