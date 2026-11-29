import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { cache } from "react";
import Shell from "@/components/Shell";
import ConfirmButton from "@/components/ConfirmButton";
import KeepTyped from "@/components/KeepTyped";
import Notice from "@/components/Notice";
import SubmitButton from "@/components/SubmitButton";
import { discardRevision, saveReport } from "@/app/f/actions";
import { actionLine } from "@/lib/calls";
import { fmtShortDate, fmtStamp, todayIn } from "@/lib/dates";
import { requireFacility } from "@/lib/load";
import { itemsText, weekWords } from "@/lib/report";
import { store } from "@/lib/store";

type Params = { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ found?: string }> };

// The gate and the report, once per request, for the title and the page.
const load = cache(async (slug: string, id: string) => {
  const access = await requireFacility(slug);
  if (access.viewer !== "rgs") redirect(`/f/${access.facility.slug}/reports`);
  const r = await store.report(id);
  if (!r || r.facilityId !== access.facility.id) notFound();
  return { ...access, r };
});

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug, id } = await params;
  const { facility, r, today } = await load(slug, id);
  return { title: `Edit the week of ${weekWords(r.weekOf, today)} · ${facility.name}` };
}

export default async function EditReport({ params, searchParams }: Params) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const { facility, viewer, today, r } = await load(slug, id);
  const base = `/f/${facility.slug}`;
  const approved = r.status === "approved";
  // An approved report with changes waiting opens on those changes.
  const words = r.revision ?? r;
  const approvedOn = r.approvedAt ? fmtShortDate(todayIn(facility.timezone, new Date(r.approvedAt)), today) : "";

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/reports">
      <Link href={`${base}/reports/${r.id}`} className="hit inline-block py-1 text-sm text-muted hover:text-flare">
        Back to the report
      </Link>
      <p className="eyebrow mt-4">
        {approved ? `Approved ${approvedOn}` : "Draft"} · {facility.name}
      </p>
      <h1 className="mt-2 text-3xl sm:text-4xl">Week of {weekWords(r.weekOf, today)}</h1>
      {approved ? (
        <p className="mt-3 max-w-2xl text-[15px] text-muted">
          The grower reads this report as you approved it on {approvedOn}. What you save here waits as unpublished changes,
          and the grower sees them once you approve again.
        </p>
      ) : (
        <p className="mt-3 max-w-2xl text-[15px] text-muted">
          The draft below was put together from the week&apos;s entries, the calendar and the week&apos;s call notes. Edit until
          it says what you would say, then approve. The grower sees it only after that.
        </p>
      )}
      {sp.found === "draft" && (
        <Notice tone="info" className="mt-4">
          This week already had a draft, so it opened instead of a new one.
        </Notice>
      )}
      {r.revision && (
        <Notice tone="info" className="mt-4">
          The boxes hold your unpublished changes, saved {fmtStamp(r.revision.savedAt, facility.timezone)}.
        </Notice>
      )}

      <form action={saveReport} className="mt-8 space-y-6">
        <KeepTyped id={`${facility.slug}:report:${r.id}`} />
        <input type="hidden" name="slug" value={facility.slug} />
        <input type="hidden" name="id" value={r.id} />
        <div>
          <label className="label" htmlFor="note">
            From your consultant (your words, at the top)
          </label>
          <textarea id="note" name="note" className="field min-h-[120px]" defaultValue={words.note} maxLength={8000} />
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <div>
            <label className="label" htmlFor="behind">
              Week behind
            </label>
            <textarea id="behind" name="behind" className="field min-h-[260px]" defaultValue={itemsText(words.behind)} aria-describedby="items-hint" />
          </div>
          <div>
            <label className="label" htmlFor="ahead">
              Week ahead
            </label>
            <textarea id="ahead" name="ahead" className="field min-h-[260px]" defaultValue={itemsText(words.ahead)} aria-describedby="items-hint" />
          </div>
          <div>
            <label className="label" htmlFor="actions">
              Priority actions
            </label>
            <textarea id="actions" name="actions" className="field min-h-[160px]" defaultValue={words.actions.map((a) => actionLine(a, r.weekOf)).join("\n")} aria-describedby="actions-hint" />
            <span id="actions-hint" className="hint">
              One per line, starting with grower: or consultant:, with a date if it has one: &quot;grower: verify emitter rates by
              Dec 3&quot;.
            </span>
          </div>
          <div>
            <label className="label" htmlFor="exceptions">
              KPI exceptions
            </label>
            <textarea id="exceptions" name="exceptions" className="field min-h-[160px]" defaultValue={itemsText(words.exceptions)} aria-describedby="items-hint" />
          </div>
        </div>
        <p id="items-hint" className="hint">
          One item per line. A line indented further than the one above it belongs to that item, which is how a grower&apos;s
          note typed on two lines stays one item.
        </p>
        <div className="flex flex-wrap gap-3">
          {approved ? (
            <>
              <SubmitButton name="approve" value="yes" pendingText="Approving…">
                Save and approve again
              </SubmitButton>
              <SubmitButton className="btn-ghost">Save without publishing</SubmitButton>
              <SubmitButton className="btn-ghost" name="unapprove" value="yes" pendingText="Pulling back…">
                Save and pull back to draft
              </SubmitButton>
              {r.revision && (
                <ConfirmButton className="btn-ghost" formAction={discardRevision} confirmText="Press again to discard" pendingText="Discarding…">
                  Discard the changes
                </ConfirmButton>
              )}
            </>
          ) : (
            <>
              <SubmitButton className="btn-ghost">Save draft</SubmitButton>
              <SubmitButton name="approve" value="yes" pendingText="Approving…">
                Save and approve
              </SubmitButton>
            </>
          )}
        </div>
      </form>
    </Shell>
  );
}
