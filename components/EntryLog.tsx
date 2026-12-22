import { fmtDayName, fmtStamp } from "@/lib/dates";
import CanopyVideo from "./CanopyVideo";
import { ml } from "@/lib/irrigation";
import { outside, type Judged } from "@/lib/rules";
import Link from "next/link";
import StatusMark from "@/components/StatusMark";
import type { CalEvent, Checkin, Targets } from "@/lib/types";
import { ReviewForm, ReviewLine } from "./ReviewLine";

/**
 * What the customer entered, date by date, in the groups the owner's own
 * write-up used: day, environment, lights, irrigation, runoff, substrate,
 * then what they saw. One card per entry, newest first, nothing derived
 * except the daily volume and the runoff percentage the form computed at
 * the time. This is the page the consultant opens to read a room.
 *
 * With `targets`, a reading outside the room's setpoint is marked the way
 * the flags judge it (lib/rules.ts outside): the value in the warning colour,
 * a mark, and the words for a screen reader. `judge` says which entries the
 * targets speak for. The room page passes the run that is on now: today's
 * targets say nothing about a run that ended under other ones.
 *
 * Markup: a group is a heading plus one <dl> of <div><dt/><dd/></div> pairs,
 * which is the only shape a definition list may take (the auditor flagged
 * the first draft, which had the group label inside the list). A group is a
 * plain block, not a region: fifteen entries of five named regions made the
 * page's landmark list unusable.
 *
 * With `review`, each entry says where it stands with the consultant
 * (components/ReviewLine.tsx), and the consultant gets the form that marks
 * it. `room` names the room in front of the day, for a list that mixes
 * rooms, and `targetsFor` gives each entry its own room's targets there.
 */
const fmt = (v: number | undefined, unit = "", d?: number) => (v === undefined ? null : `${d !== undefined ? v.toFixed(d) : v}${unit}`);

type Item = [label: string, value: string, judged?: Judged, raw?: number];
type Group = { name: string; items: Item[] };

export default function EntryLog({
  checkins,
  timezone,
  limit = 40,
  editBase,
  moreHref,
  targets,
  judge,
  targetsFor,
  review,
  room,
}: {
  checkins: Checkin[];
  timezone: string;
  limit?: number;
  editBase?: string;
  moreHref?: string;
  targets?: Targets;
  judge?: (c: Checkin) => boolean;
  targetsFor?: (c: Checkin) => Targets | undefined;
  review?: { viewer: "rgs" | "client"; slug: string; today: string; back: string; actions: Map<string, CalEvent> };
  room?: (c: Checkin) => { name: string; href: string } | undefined;
}) {
  if (!checkins.length) return <p className="card px-5 py-4 text-sm text-muted">No entries yet.</p>;
  const shown = checkins.slice(0, limit);
  return (
    <div className="space-y-3">
      {shown.map((c) => {
        const t = targetsFor ? targetsFor(c) : targets && (!judge || judge(c)) ? targets : undefined;
        const action = review && c.review?.actionId ? review.actions.get(c.review.actionId) : undefined;
        const where = room?.(c);
        const raw: { name: string; items: [string, string | null, Judged?, number?][] }[] = [
          {
            name: "Environment",
            items: [
              ["Temp", fmt(c.tempF, " °F"), "tempF", c.tempF],
              ["RH", fmt(c.rh, "%"), "rh", c.rh],
              ["CO₂", fmt(c.co2, " ppm"), "co2", c.co2],
            ],
          },
          { name: "Lights", items: [["PPFD", fmt(c.ppfd), "ppfd", c.ppfd]] },
          {
            name: "Irrigation",
            items: [
              ["Feed EC", fmt(c.feedEc), "feedEc", c.feedEc],
              ["Feed pH", fmt(c.feedPh)],
              ["Shot", fmt(c.shotMin, " min")],
              ["Shots", fmt(c.shotsPerDay, " a day")],
              ["Daily", c.feedMl !== undefined ? `${ml(c.feedMl)} mL` : null],
            ],
          },
          {
            name: "Runoff",
            items: [
              ["EC", fmt(c.runoffEc), "runoffEc", c.runoffEc],
              ["pH", fmt(c.runoffPh)],
              ["Volume", fmt(c.runoffMl === undefined ? undefined : Math.round(c.runoffMl), " mL")],
              ["Percent", fmt(c.runoffPct, "%", 1), "runoffPct", c.runoffPct],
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
        const groups: Group[] = raw.map((g) => ({ name: g.name, items: g.items.filter((i): i is Item => i[1] !== null) })).filter((g) => g.items.length);
        const day = fmtDayName(c.day);
        return (
          <article key={c.id} className="card p-4 sm:p-5">
            <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-display text-lg font-bold text-bone">
                {where && (
                  <Link href={where.href} className="mr-2 text-flare hover:underline">
                    {where.name}
                  </Link>
                )}
                {c.dayOfFlower !== undefined ? (
                  <>
                    Day {c.dayOfFlower}
                    <span className="ml-2 text-sm font-normal text-muted">{day}</span>
                  </>
                ) : (
                  day
                )}
              </h3>
              <span className="text-xs text-muted">
                Entered {fmtStamp(c.at, timezone)} by {c.submittedBy === "rgs" ? "the consultant" : (c.by?.name ?? "the grower")}
                {editBase && (
                  // The name starts with the words on screen, so voice control can say them.
                  <Link href={`${editBase}&day=${c.day}`} className="hit ml-3 inline-block py-1 font-semibold text-flare hover:underline">
                    Add to it<span className="sr-only">, the entry for {day}</span>
                  </Link>
                )}
              </span>
            </header>
            {review && <ReviewLine c={c} action={action} viewer={review.viewer} timezone={timezone} today={review.today} />}
            <div className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
              {groups.map((g) => (
                <div key={g.name}>
                  <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{g.name}</h4>
                  <dl>
                    {g.items.map(([k, v, judged, n]) => {
                      const off = t && judged ? outside(judged, n, t) : undefined;
                      return (
                        <div key={k} className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1 text-sm last:border-b-0">
                          <dt className="text-muted">{k}</dt>
                          <dd className={`flex items-baseline gap-1.5 whitespace-nowrap font-semibold ${off ? "text-warn" : "text-bone"}`}>
                            {off && <StatusMark tone="warn" size={10} label="" />}
                            {v}
                            {off && <span className="sr-only">, {off} the target</span>}
                          </dd>
                        </div>
                      );
                    })}
                  </dl>
                </div>
              ))}
            </div>
            {c.zones && c.zones.length > 0 && (
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-line/60 pt-3 text-[13px] text-muted" aria-label="Runoff by feed zone">
                {[...new Set(c.zones.map((z) => z.zone))].map((zone) => (
                  <li key={zone}>
                    <span className="font-semibold text-bone">Zone {zone}</span>{" "}
                    {c.zones!
                      .filter((z) => z.zone === zone)
                      .map((z, i) => {
                        const read = `${i > 0 ? " · " : ""}${z.source === "row" ? "row" : z.n === 1 ? "A" : "B"} `;
                        const rest = [z.ph !== undefined ? `pH ${z.ph}` : null, z.ml !== undefined ? `${z.ml} mL` : null].filter(Boolean).join(" ");
                        if (z.ml === 0) return `${read}0 mL, N/A`;
                        // A read over the ceiling is bold as well as coloured. The entry's
                        // runoff EC above carries the mark: one on every zone read weighed
                        // more than the drawing saved.
                        if (z.ec !== undefined && t && outside("runoffEc", z.ec, t))
                          return (
                            <span key={`${z.source}-${z.n}`}>
                              {read}
                              <span className="font-semibold text-warn">
                                EC {z.ec}
                                <span className="sr-only">, above the ceiling</span>
                              </span>
                              {rest && ` ${rest}`}
                            </span>
                          );
                        return `${read}${[z.ec !== undefined ? `EC ${z.ec}` : null, rest || null].filter(Boolean).join(" ")}`;
                      })}
                  </li>
                ))}
              </ul>
            )}
            {(c.observations || c.photoUrl || c.sheetUrl) && (
              // pre-line: a note typed on three lines reads on three lines.
              <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-bone/90">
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
                {/* preload="none" inside: a log of sixteen days must not start sixteen downloads. */}
                <CanopyVideo url={c.videoUrl} day={day} className="aspect-video w-full max-w-md rounded-lg border border-line bg-black" openText="Open the canopy video on its own" />
              </div>
            )}
            {review?.viewer === "rgs" && (c.review || c.submittedBy !== "rgs") && <ReviewForm c={c} action={action} slug={review.slug} back={review.back} today={review.today} />}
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
