import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import Shell from "@/components/Shell";
import FocusTarget from "@/components/FocusTarget";
import Notice from "@/components/Notice";
import PrintButton, { PrintOnArrival } from "@/components/PrintButton";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { fmtDayName, fmtShortDate } from "@/lib/dates";
import { SITE } from "@/lib/site";
import type { CallNote } from "@/lib/types";

type Params = { params: Promise<{ slug: string }>; searchParams: Promise<{ saved?: string; id?: string; ticked?: string; all?: string; print?: string }> };

// One gate per request, shared by the title and the page.
const access = cache(requireFacility);

/** How many calls the page opens with, about six weeks of them. */
const NEWEST = 6;

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { facility } = await access((await params).slug);
  return { title: `Call notes · ${facility.name}` };
}

/**
 * The weekly call, written down. The grower sees the client version once the
 * consultant approves it; the consultant sees both. The client version is
 * the deliverable the grower keeps for good, which is why it is printable
 * and never carries the internal record.
 */
export default async function Notes({ params, searchParams }: Params) {
  const { slug } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await access(slug);
  // The newest few in full and how many there are. Every one only when asked
  // for: a year of calls was a 40,000 px page on a phone.
  const delivered = viewer !== "rgs";
  const [newest, total] = await Promise.all([store.calls(facility.id, { delivered, limit: sp.all ? undefined : NEWEST }), store.countCalls(facility.id, { delivered })]);
  // The call just saved (saveCall names it in id) is always on the page. When
  // it is older than the newest few (an old call edited, or one written up
  // weeks late), every call is listed.
  const listed = sp.id && newest.length < total && !newest.some((n) => n.id === sp.id) ? await store.calls(facility.id, { delivered }) : newest;
  // Newest call first by the day it was held, then by when it was written.
  const notes = [...listed].sort((a, b) => b.heldOn.localeCompare(a.heldOn) || b.createdAt - a.createdAt);
  const base = `/f/${facility.slug}`;

  // What the last save did, said beside the note it was about.
  const saved = viewer === "rgs" && sp.saved ? notes.find((n) => n.id === sp.id) ?? null : null;
  const said = saved ? await savedWords(saved, sp.saved!, sp.ticked, facility.id, today) : null;

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/notes">
      <div className="print-sheet">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="eyebrow">Call notes · {facility.name}</p>
            <h1 className="mt-2 text-3xl sm:text-4xl">What was decided, and who does what</h1>
            <p className="mt-3 max-w-2xl text-[15px] text-muted">
              A written summary of every weekly call: recommendations, action items and what is coming. These are yours to
              keep, whether or not the subscription continues.
            </p>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            {viewer === "rgs" && (
              <Link href={`${base}/notes/new`} className="btn-primary">
                Write up a call
              </Link>
            )}
            {/* The sheet holds every call: with only the newest few listed, the button prints from the whole list. */}
            {notes.length > 0 && <PrintButton href={notes.length < total ? `${base}/notes?all=1&print=1` : undefined} />}
          </div>
        </div>
        {sp.saved && !saved && viewer === "rgs" && <Notice className="no-print mt-4">Saved.</Notice>}

        <div className="mt-8 space-y-6">
          {notes.length === 0 && <p className="card px-5 py-4 text-sm text-muted">No call notes yet.</p>}
          {notes.map((n, i) => {
            const dated = n.actions.filter((a) => a.due).length;
            return (
              // "older" is where Show all lands: the first call the short list left out.
              <div key={n.id} id={i === NEWEST ? "older" : undefined} className="scroll-mt-28 space-y-3">
                {saved?.id === n.id && said && <Notice className="no-print">{said}</Notice>}
                <article id={n.id} className="card print-break scroll-mt-24 p-6 sm:p-8">
                  <header className="flex flex-wrap items-baseline justify-between gap-2">
                    <h2 className="text-xl text-bone">Call of {fmtDayName(n.heldOn, today)}</h2>
                    <div className="flex items-center gap-2">
                      {viewer === "rgs" && <span className={`pill ${n.approvedAt ? "text-ok" : "text-warn"}`}>{n.approvedAt ? "Delivered" : "Not yet delivered"}</span>}
                      {viewer === "rgs" && (
                        <Link href={`${base}/notes/new?edit=${n.id}`} className="hit no-print btn-small" aria-label={`Edit the call of ${fmtDayName(n.heldOn, today)}`}>
                          Edit
                        </Link>
                      )}
                    </div>
                  </header>
                  {n.client ? <p className="mt-4 whitespace-pre-line text-[15px] leading-relaxed text-bone/90">{n.client}</p> : <p className="mt-4 text-sm text-muted">No client summary written yet.</p>}
                  {n.actions.length > 0 && (
                    <div className="mt-5">
                      <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-muted">Action items</h3>
                      <ul className="mt-2 space-y-2 text-[15px]">
                        {n.actions.map((a, i) => (
                          <li key={i} className="grid grid-cols-[7.25rem_1fr] items-baseline gap-x-2">
                            <span className="pill justify-self-start">{a.owner === "rgs" ? "Consultant" : "Grower"}</span>
                            <span>
                              <span className="text-bone/90">{a.text}</span>
                              {a.due && <span className="text-muted"> by {fmtShortDate(a.due, today)}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                      {viewer === "rgs" && !n.approvedAt && dated > 0 && (
                        <p className="no-print mt-3 text-xs text-muted">
                          {dated === 1 ? "Its dated item goes" : `Its ${dated} dated items go`} on the calendar when you deliver the summary.
                        </p>
                      )}
                    </div>
                  )}
                  {viewer === "rgs" && n.internal && (
                    <details className="no-print mt-5 rounded-lg border border-line bg-ink p-4">
                      <summary className="cursor-pointer py-1.5 text-sm font-semibold text-flare">Internal record (consultant only)</summary>
                      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-muted">{n.internal}</p>
                    </details>
                  )}
                </article>
              </div>
            );
          })}
        </div>
        {notes.length < total && (
          <p className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted">
            These are the newest {notes.length} of {total} calls.
            {/* The sentence prints, so a saved PDF says it holds only these. */}
            <Link href={`${base}/notes?all=1#older`} className="no-print btn-small hit">
              Show all {total} calls
            </Link>
          </p>
        )}
      </div>
      {sp.all && <FocusTarget id="older" />}
      {sp.print === "1" && <PrintOnArrival />}
      <div className="print-footer" aria-hidden="true">
        {SITE.name} · {facility.name} · call notes
      </div>
    </Shell>
  );
}

/** What a save did, in a sentence or three: who can read it now, and what is on the calendar. */
async function savedWords(n: CallNote, kind: string, tickedId: string | undefined, facilityId: string, today: string): Promise<string> {
  const lead =
    kind === "delivered" ? "Delivered. The grower can read the client summary now." : kind === "updated" ? "Saved. The grower reads this version now." : "Saved. The grower sees nothing until you deliver it.";
  const parts = [lead];
  const dated = n.actions.filter((a) => a.due);
  const undated = n.actions.length - dated.length;
  if (n.approvedAt) {
    const live = new Set((await store.callEvents(facilityId, n.id)).map((e) => e.id));
    const on = dated.filter((a) => a.eventId && live.has(a.eventId)).length;
    if (on > 0) parts.push(on === 1 ? "1 item is on the calendar." : `${on} items are on the calendar.`);
  }
  if (undated > 0 && n.actions.length > 0) parts.push(undated === 1 ? "1 item has no date, so it stays in the note only." : `${undated} items have no date, so they stay in the note only.`);
  const ticked = tickedId ? await store.event(tickedId) : null;
  if (ticked && ticked.facilityId === facilityId) parts.push(`"${ticked.title}" on ${fmtDayName(ticked.date, today)} is ticked on the calendar.`);
  return parts.join(" ");
}
