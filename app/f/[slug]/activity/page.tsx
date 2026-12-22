import type { Metadata } from "next";
import Link from "next/link";
import { cache } from "react";
import Shell from "@/components/Shell";
import { fmtDay } from "@/lib/dates";
import { requireSetup } from "@/lib/load";
import { actor } from "@/lib/people";
import { store } from "@/lib/store";

type Params = { params: Promise<{ slug: string }> };

const access = cache(requireSetup);
const LIMIT = 300;
const timeOf = (ms: number, timeZone: string) => new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(ms);

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { facility } = await access((await params).slug);
  return { title: `History · ${facility.name}` };
}

/**
 * A facility's history (lib/people.ts): who did what, newest first, for a
 * lead and for the consultant. Asked for in the review Jake sent on
 * 2026-12-22. A line is written after each save that changes something, with
 * the name of whoever was signed in. Somebody on the shared passcode is "The
 * grower (shared passcode)", which is the case for listing people. Nothing
 * from before that day is here: it was not recorded.
 */
export default async function History({ params }: Params) {
  const { facility: f, viewer } = await access((await params).slug);
  const rows = await store.activityOf(f.id, LIMIT);
  const days = new Map<string, typeof rows>();
  for (const a of rows) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: f.timezone }).format(a.at);
    days.set(day, [...(days.get(day) ?? []), a]);
  }
  return (
    <Shell facility={f} viewer={viewer} backend={store.backend} current="/profile">
      <p className="eyebrow">
        <Link href={`/f/${f.slug}/profile#people`} className="hit underline decoration-1 underline-offset-2 hover:text-bone">
          Profile
        </Link>{" "}
        · history
      </p>
      <h1 className="mt-2 text-3xl sm:text-4xl">History of changes</h1>
      <p className="mt-2 max-w-3xl text-sm text-muted">
        Who entered, changed, ticked or removed what, newest first. {rows.length >= LIMIT ? `The last ${LIMIT} lines are shown. ` : ""}Recording began on Dec 22, 2026, so nothing earlier is listed.
      </p>
      {rows.length === 0 && <p className="card mt-8 p-6 text-sm text-muted">Nothing has been recorded yet. The first save from here on starts the list.</p>}
      {[...days].map(([day, list]) => (
        <section key={day} className="mt-8">
          <h2 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{fmtDay(day, { weekday: "long", month: "long", day: "numeric" })}</h2>
          <ul className="mt-2 divide-y divide-line/60 border-y border-line/60 text-sm">
            {list.map((a) => (
              <li key={a.id} className="flex flex-wrap items-baseline gap-x-3 py-2">
                <span className="w-20 shrink-0 text-xs tabular-nums text-muted">{timeOf(a.at, f.timezone)}</span>
                <span className="min-w-0 flex-1">
                  <span className="font-semibold text-bone">{actor(a)}</span>{" "}
                  {a.href ? (
                    <Link href={a.href} className="text-muted hover:text-bone hover:underline">
                      {a.text}
                    </Link>
                  ) : (
                    <span className="text-muted">{a.text}</span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Shell>
  );
}
