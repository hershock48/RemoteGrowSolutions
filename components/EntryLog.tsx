import { fmtDay, fmtWhen } from "@/lib/dates";
import { ml } from "@/lib/irrigation";
import Link from "next/link";
import type { Checkin } from "@/lib/types";

/**
 * What the customer entered, date by date, in the groups the owner's own
 * write-up used: day, environment, lights, irrigation, runoff, substrate,
 * then what they saw. One card per entry, newest first, nothing derived
 * except the daily volume and the runoff percentage the form computed at
 * the time. This is the page the consultant opens to read a room.
 *
 * Markup: a group is a heading plus one <dl> of <div><dt/><dd/></div> pairs,
 * which is the only shape a definition list may take (the auditor flagged
 * the first draft, which had the group label inside the list).
 */
const fmt = (v: number | undefined, unit = "", d?: number) => (v === undefined ? null : `${d !== undefined ? v.toFixed(d) : v}${unit}`);

type Group = { name: string; items: [string, string][] };

export default function EntryLog({ checkins, timezone, limit = 40, editBase, moreHref }: { checkins: Checkin[]; timezone: string; limit?: number; editBase?: string; moreHref?: string }) {
  if (!checkins.length) return <p className="card px-5 py-4 text-sm text-muted">No entries yet.</p>;
  const shown = checkins.slice(0, limit);
  return (
    <div className="space-y-3">
      {shown.map((c) => {
        const raw: { name: string; items: [string, string | null][] }[] = [
          {
            name: "Environment",
            items: [
              ["Temp", fmt(c.tempF, " °F")],
              ["RH", fmt(c.rh, "%")],
              ["CO₂", fmt(c.co2, " ppm")],
            ],
          },
          { name: "Lights", items: [["PPFD", fmt(c.ppfd)]] },
          {
            name: "Irrigation",
            items: [
              ["Feed EC", fmt(c.feedEc)],
              ["Feed pH", fmt(c.feedPh)],
              ["Shot", fmt(c.shotMin, " min")],
              ["Shots", fmt(c.shotsPerDay, " a day")],
              ["Daily", c.feedMl !== undefined ? `${ml(c.feedMl)} mL` : null],
            ],
          },
          {
            name: "Runoff",
            items: [
              ["EC", fmt(c.runoffEc)],
              ["pH", fmt(c.runoffPh)],
              ["Volume", fmt(c.runoffMl === undefined ? undefined : Math.round(c.runoffMl), " mL")],
              ["Percent", fmt(c.runoffPct, "%", 1)],
            ],
          },
          {
            name: "Substrate",
            items: [
              ["WC", fmt(c.substrateWc, "%")],
              ["EC", fmt(c.substrateEc)],
              ["Dryback", fmt(c.dryback, "%")],
            ],
          },
        ];
        const groups: Group[] = raw.map((g) => ({ name: g.name, items: g.items.filter((i): i is [string, string] => i[1] !== null) })).filter((g) => g.items.length);
        return (
          <article key={c.id} className="card p-4 sm:p-5">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-display text-lg font-bold text-bone">
                {c.dayOfFlower !== undefined ? `Day ${c.dayOfFlower}` : fmtDay(c.day)}
                <span className="ml-2 text-sm font-normal text-muted">{fmtDay(c.day, { weekday: "short", month: "short", day: "numeric" })}</span>
              </h3>
              <span className="text-xs text-muted">
                Entered {fmtWhen(c.at, timezone)} by the {c.submittedBy === "rgs" ? "consultant" : "grower"}
                {editBase && (
                  <Link href={`${editBase}&day=${c.day}`} className="ml-3 font-semibold text-flare hover:underline" aria-label={`Add to the entry for ${fmtDay(c.day)}`}>
                    Add to it
                  </Link>
                )}
              </span>
            </header>
            <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {groups.map((g) => (
                <section key={g.name} aria-label={g.name}>
                  <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{g.name}</h4>
                  <dl>
                    {g.items.map(([k, v]) => (
                      <div key={k} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1 text-sm last:border-b-0">
                        <dt className="text-muted">{k}</dt>
                        <dd className="whitespace-nowrap font-semibold text-bone">{v}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ))}
            </div>
            {c.zones && c.zones.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line/60 pt-3 text-[13px] text-muted" aria-label="Runoff by feed zone">
                {[...new Set(c.zones.map((z) => z.zone))].map((zone) => (
                  <li key={zone}>
                    <span className="font-semibold text-bone">Zone {zone}</span>{" "}
                    {c.zones!
                      .filter((z) => z.zone === zone)
                      .map((z) => `${z.source === "row" ? "row" : z.n === 1 ? "A" : "B"} ${z.ml === 0 ? "0 mL, N/A" : [z.ec !== undefined ? `EC ${z.ec}` : null, z.ph !== undefined ? `pH ${z.ph}` : null, z.ml !== undefined ? `${z.ml} mL` : null].filter(Boolean).join(" ")}`)
                      .join(" · ")}
                  </li>
                ))}
              </ul>
            )}
            {(c.observations || c.photoUrl || c.sheetUrl) && (
              <p className="mt-3 text-[15px] leading-relaxed text-bone/90">
                {c.observations}
                {c.photoUrl && (
                  <a href={c.photoUrl} target="_blank" rel="noopener" className="ml-2 text-flare underline decoration-1 underline-offset-2">
                    Canopy photo
                  </a>
                )}
                {c.sheetUrl && (
                  <a href={c.sheetUrl} target="_blank" rel="noopener" className="ml-2 text-flare underline decoration-1 underline-offset-2">
                    Runoff sheet photo
                  </a>
                )}
              </p>
            )}
            {c.videoUrl && (
              <div className="mt-3">
                {/* preload="none": a log of sixteen days must not start sixteen downloads. */}
                <video controls preload="none" playsInline src={c.videoUrl} className="aspect-video w-full max-w-md rounded-lg border border-line bg-black" aria-label={`Canopy video, ${c.day}`} />
                <a href={c.videoUrl} target="_blank" rel="noopener" className="mt-1 inline-block text-sm text-flare hover:underline">
                  Open the canopy video on its own
                </a>
              </div>
            )}
          </article>
        );
      })}
      {checkins.length > limit && (
        <p className="text-xs text-muted">
          Showing the latest {limit} of {checkins.length} entries.
          {moreHref && (
            <>
              {" "}
              <Link href={moreHref} className="font-semibold text-flare hover:underline">
                See every entry of this run
              </Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}
