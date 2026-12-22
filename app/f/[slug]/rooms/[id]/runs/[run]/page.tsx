import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import Shell from "@/components/Shell";
import LineChart, { Legend } from "@/components/LineChart";
import EntryLog from "@/components/EntryLog";
import MediaList, { hasMedia } from "@/components/MediaList";
import Notice from "@/components/Notice";
import SeriesCharts from "@/components/SeriesCharts";
import KeepTyped from "@/components/KeepTyped";
import SubmitButton from "@/components/SubmitButton";
import ConfirmButton from "@/components/ConfirmButton";
import StatusMark from "@/components/StatusMark";
import { BoxError, RunDate } from "@/components/RunFields";
import { refileRun, removeRun, saveRun } from "@/app/f/actions";
import { requireFacility } from "@/lib/load";
import { canSetup } from "@/lib/people";
import { store } from "@/lib/store";
import { isOutside } from "@/lib/chart";
import { addDays, diffDays, flowerDay, fmtDay, fmtShortDate, fmtStamp } from "@/lib/dates";
import { byWeek, closerOf, holdsNothing, RUN_ERR_FIELD, runErrText, runNote, strays, type RunField } from "@/lib/runs";
import { drybackSeries, ecSeries, lastRunOfStrain, rhSeries, runDays, runoffSeries, runReadings, runSpan, tempSeries, withRunTargets } from "@/lib/series";

type Params = Promise<{ slug: string; id: string; run: string }>;

/**
 * The facility, the room and the run, gated and checked once per request,
 * for the page's title and the page alike. The title names the run, so it
 * is never worked out for somebody the facility's door would turn away.
 */
const load = cache(async (slug: string, id: string, run: string) => {
  const access = await requireFacility(slug);
  const [room, cycle] = await Promise.all([store.room(id), store.cycle(run)]);
  if (!room || room.facilityId !== access.facility.id) notFound();
  if (!cycle || cycle.facilityId !== access.facility.id || cycle.roomId !== room.id) notFound();
  return { ...access, room, cycle };
});

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, id, run } = await params;
  const { facility, room, cycle } = await load(slug, id, run);
  return { title: `${cycle.genetic || "Unnamed run"}, ${room.name} · ${facility.name}` };
}

const FIELDS: RunField[] = ["flipDate", "plannedHarvest", "harvestedOn", "dryGrams"];

/**
 * One run of one room, whole: where it started and ended, its charts, every
 * canopy video and photo, every runoff sheet, and every day's entry.
 *
 * Until 2026-11-28 a finished run was one line under "Past runs" (genetics,
 * dates, yield). Its entries were still in the database and there was no way
 * to open them: the room page only ever read the newest 200 entries and
 * showed 40. Jake's note of 2026-11-27 asks for the videos and the runoff to
 * be "logged at end of run and stored in history", and this page is that
 * history. It works for the run that is on now as well, which is where the
 * room page sends "all entries".
 *
 * It leads with the summary and the charts. The entries fold by week of
 * flower with the latest week open, because a finished run's 46 cards made
 * a page 16,679 px long. The run's dates and yield are corrected here, and
 * its entries download as a CSV (export/route.ts).
 *
 * Nothing here is a second copy. It is the same entries, read by the run's
 * dates instead of by "the latest few".
 */
export default async function RunPage({ params, searchParams }: { params: Params; searchParams: Promise<{ saved?: string; err?: string; with?: string; at?: string; correct?: string; n?: string; sensor?: string | string[] }> }) {
  const { slug, id, run } = await params;
  const sp = await searchParams;
  const { facility, viewer, today, room, cycle, who } = await load(slug, id, run);
  // Correcting, refiling and removing a run are setup, which the crew does not change (lib/people.ts).
  const setup = canSetup(who, facility);

  const base = `/f/${facility.slug}`;
  const roomHref = `${base}/rooms/${room.id}`;
  const here = `${roomHref}/runs/${cycle.id}`;
  const on = cycle.status === "active";
  // By the run's id first: an entry made after the harvest date that was
  // written down still carries this run's id and belongs here, however late.
  const [inRange, exports, rooms, cycles, withEntries] = await Promise.all([
    store.checkinsForRun(room.id, cycle.id, cycle.flipDate, on ? today : (cycle.harvestedOn ?? today)),
    // The sensor exports with readings in this run's days, finished runs too.
    store.seriesMeeting(room.id, ...runSpan(cycle, today), 6),
    store.rooms(facility.id),
    store.cycles(facility.id),
    store.runsWithEntries(facility.id),
  ]);
  // Compare draws runs of live flower rooms only, so the link is offered only for those.
  const comparable = room.kind === "flower" && !room.archivedAt;
  const lastOfStrain = comparable ? lastRunOfStrain(cycle, cycles, withEntries, rooms) : null;
  const rs = runReadings(inRange, cycle);
  const entries = rs.map((r) => r.c).sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
  // A finished run is drawn against the targets it ended with, when it kept them.
  const judged = withRunTargets(room, cycle);
  const ec = ecSeries(rs, judged);
  const runoff = runoffSeries(rs, judged);
  const temp = tempSeries(rs, judged);
  const rh = rhSeries(rs, judged);
  const lastDay = on ? today : (cycle.harvestedOn ?? today);
  const days = Math.max(0, diffDays(cycle.flipDate, lastDay) + 1);
  const dayNow = on ? flowerDay(cycle.flipDate, today) : null;
  const sheets = entries.filter((c) => c.sheetUrl);
  const media = entries.filter(hasMedia);
  const videos = entries.filter((c) => c.videoUrl).length;
  const photos = entries.filter((c) => c.photoUrl).length;
  const perSqft = cycle.outcome?.dryGrams && room.canopySqft ? cycle.outcome.dryGrams / room.canopySqft : null;
  const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const sensors = (exports.length > 0 || sp.saved === "export" || sp.saved === "export-removed") && (
    <section id="sensors" className="mt-12 scroll-mt-28">
      <h2 className="text-2xl text-bone">Sensor exports</h2>
      {sp.saved === "export" && (
        <Notice tone="ok" className="mt-3">
          Export added. Its readings are from this run, so it is drawn here.
        </Notice>
      )}
      {sp.saved === "export-removed" && (
        <Notice tone="ok" className="mt-3">
          Export removed.
        </Notice>
      )}
      {exports.map((s) => (
        <div key={s.id} className="card mt-4 p-4 sm:p-5">
          <h3 className="text-lg text-bone">{s.kind === "substrate" ? "Substrate sensors" : "Environment sensors"}</h3>
          <div className="mt-1">
            <SeriesCharts series={s} flipDate={cycle.flipDate} endDay={lastDay} slug={facility.slug} timezone={facility.timezone} today={today} pick={sp.sensor} back={`${here}#sensors`} schedule={room.schedule} />
          </div>
        </div>
      ))}
    </section>
  );
  const weeks = byWeek(rs);
  // Readings in a week that fall outside the targets the charts are drawn against.
  const drawn = [...ec, ...runoff, ...temp, ...rh];
  const outside = (from: number, to: number) => drawn.reduce((n, s) => n + s.points.filter((p) => p.x >= from && p.x <= to && isOutside(s, p)).length, 0);
  // A week is labelled up to the run's last day (the harvest, or today while it is on), or to its newest entry if that is later.
  const lastFlowerDay = Math.max(1, on ? (dayNow ?? 1) : days);
  const weekLabel = (from: number, to: number, newest: number) => {
    const end = Math.max(from, Math.min(to, Math.max(lastFlowerDay, newest)));
    const day = (n: number) => fmtShortDate(addDays(cycle.flipDate, n - 1), today);
    return end === from ? `day ${from}, ${day(from)}` : `days ${from} to ${end}, ${day(from)} to ${day(end)}`;
  };

  // Correct this run: a refusal comes back with the box it is about.
  const other = sp.with ? await store.cycle(sp.with) : null;
  const err = runErrText(sp.err, { run: cycle, other: other && other.roomId === room.id ? other : null, today });
  const field = FIELDS.find((f) => f === sp.at) ?? (sp.err ? RUN_ERR_FIELD[sp.err] : undefined);
  const boxShown = (f: RunField) => (on ? f === "flipDate" || f === "plannedHarvest" : f !== "plannedHarvest");
  const beside = !!err && !!field && boxShown(field);
  const boxErr = (f: RunField) => (beside && field === f ? err : null);
  const removable = holdsNothing(cycle, entries.length);
  const roomRuns = cycles.filter((c) => c.roomId === room.id && c.id !== cycle.id);
  // A run closed by a stale tab's start goes back on when the run that closed it is removed, while that run holds nothing.
  const closer = closerOf(cycle, roomRuns);
  const closerEmpty = closer ? holdsNothing(closer, runReadings(await store.checkinsForRun(room.id, closer.id, closer.flipDate, today), closer).length) : false;
  // Entries on this run's days that a start before 2026-11-28 left under the run before, with a press to bring them here.
  const strayed = strays(inRange, cycle, today, roomRuns).sort((a, b) => a.day.localeCompare(b.day));
  const strayFrom = [...new Set(strayed.map((c) => inRange.find((x) => x.id === c.id)?.cycleId))].map((id) => roomRuns.find((r) => r.id === id));
  const strayN = strayed.length;
  const strayDays = strayN === 2 ? strayed.map((c) => fmtShortDate(c.day, today)).join(" and ") : strayN === 1 ? fmtShortDate(strayed[0].day, today) : strayN ? `${fmtShortDate(strayed[0].day, today)} to ${fmtShortDate(strayed[strayN - 1].day, today)}` : "";
  const strayText = strayN > 0 && setup && (
    <>
      {strayN === 1 ? `The entry for ${strayDays} is on this run's days, but it is filed under` : `${strayN === 2 ? "The entries for" : `The ${strayN} entries from`} ${strayDays} are on this run's days, but they are filed under`}{" "}
      {strayFrom.length === 1 && strayFrom[0] ? strayFrom[0].genetic || "an earlier run" : "an earlier run"}. Only that run&apos;s page shows {strayN === 1 ? "it" : "them"}.
      <span className="mt-3 block">
        <SubmitButton className="btn-small" pendingText="Filing…">
          File {strayN === 1 ? "it" : "them"} under this run
        </SubmitButton>
      </span>
    </>
  );
  const note = runNote(cycle, { today, removable });
  const noteBody = note && (
    <>
      {note}
      {closer && closerEmpty && (
        <>
          {" "}
          If it was still growing, remove{" "}
          <Link href={`${roomHref}/runs/${closer.id}?correct=1#correct`} className="hit font-semibold text-flare hover:underline">
            {closer.genetic || "Unnamed run"}
          </Link>
          , the run that closed it. This run then goes back on.
        </>
      )}
    </>
  );
  // With a refusal or the Correct form to land on, the note is plain text: a Notice scrolls itself into view and would pull the page off the form.
  const quiet = !!sp.err || sp.correct === "1";

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <p className="text-sm">
        <Link href={`${roomHref}#run`} className="hit font-semibold text-flare hover:underline">
          Back to {room.name}
        </Link>
      </p>
      <div className="mt-3">
        <p className="eyebrow">
          {room.name} · {on ? "the run that is on now" : "a finished run"}
        </p>
        <h1 className="mt-2 text-3xl sm:text-4xl">{cycle.genetic || "Unnamed run"}</h1>
        <p className="mt-2 text-[15px] text-muted">
          Flipped {fmtDay(cycle.flipDate, { month: "short", day: "numeric", year: "numeric" })}
          {on
            ? `. Day ${dayNow ?? 0} of ${runDays(room, cycle)} today.`
            : `, harvested ${fmtDay(cycle.harvestedOn ?? today, { month: "short", day: "numeric", year: "numeric" })}. ${count(days, "day", "days")} of flower.`}
          {perSqft !== null ? ` ${perSqft.toFixed(1)} g per sq ft dry.` : cycle.outcome?.dryGrams ? ` ${cycle.outcome.dryGrams.toLocaleString("en-US")} g dry.` : ""}
        </p>
        {cycle.outcome?.note && <p className="mt-2 max-w-3xl text-[15px] text-bone/90">{cycle.outcome.note}</p>}
        {cycle.correctedAt && (
          <p className="mt-2 text-xs text-muted">
            Corrected by the {cycle.correctedBy === "rgs" ? "consultant" : "grower"}, {fmtStamp(cycle.correctedAt, facility.timezone)}.
          </p>
        )}
      </div>

      {sp.saved === "run" && (
        <Notice tone="ok" className="mt-5">
          The run is corrected. Its calendar items and its entries follow the new dates.
        </Notice>
      )}
      {sp.saved === "refiled" && (
        <Notice tone="ok" className="mt-5">
          {count(Number(sp.n) || 0, "entry is", "entries are")} filed under this run now.
        </Notice>
      )}
      {noteBody &&
        (quiet ? (
          <p className="mt-5 max-w-3xl text-sm text-muted">{noteBody}</p>
        ) : (
          <Notice tone="info" className="mt-5">
            {noteBody}
          </Notice>
        ))}
      {strayText && (
        <form action={refileRun} className="mt-5">
          <input type="hidden" name="slug" value={facility.slug} />
          <input type="hidden" name="cycleId" value={cycle.id} />
          {quiet ? (
            <div className="max-w-3xl text-sm text-muted">{strayText}</div>
          ) : (
            <Notice tone="info">{strayText}</Notice>
          )}
        </form>
      )}

      <dl className="mt-6 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-4">
        {[
          ["Days with an entry", String(entries.length)],
          ["Canopy videos", String(videos)],
          ["Canopy photos", String(photos)],
          ["Runoff sheet photos", String(sheets.length)],
        ].map(([k, v]) => (
          <div key={k} className="bg-ink px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">{k}</dt>
            <dd className="mt-0.5 font-display text-lg font-bold text-bone">{v}</dd>
          </div>
        ))}
      </dl>

      {/* ── Correct this run ── */}
      {setup && (
        <details id="correct" open={!!sp.err || sp.correct === "1" || undefined} className="card mt-6 scroll-mt-28 px-4 py-2 sm:px-5">
          <summary className="cursor-pointer py-2 text-sm font-semibold text-flare">Correct this run</summary>
          <div className="pb-3">
            <p className="mt-1 max-w-3xl text-sm text-muted">
              {on
                ? "The flip and the planned harvest on the calendar move with these dates, and every entry from the flip on is filed under this run."
                : "The flip and the harvest on the calendar move with these dates, and every entry from the flip to the harvest is filed under this run."}
            </p>
            {err && !beside && (
              <Notice tone="error" className="mt-3">
                {err}
              </Notice>
            )}
            <form action={saveRun} className="mt-4 grid gap-4 sm:grid-cols-2">
              <KeepTyped id={`${facility.slug}:run:${cycle.id}`} done={sp.saved === "run"} />
              <input type="hidden" name="slug" value={facility.slug} />
              <input type="hidden" name="cycleId" value={cycle.id} />
              <input type="hidden" name="status" value={cycle.status} />
              <div className="sm:col-span-2">
                <label className="label" htmlFor="genetic">
                  Genetic
                </label>
                <input id="genetic" name="genetic" className="field" defaultValue={cycle.genetic} maxLength={120} />
              </div>
              <RunDate id="flipDate" label="Flip date" defaultValue={cycle.flipDate} max={today} error={boxErr("flipDate")} />
              {on ? (
                <RunDate id="plannedHarvest" label="Planned harvest" defaultValue={cycle.plannedHarvest} hint={`Blank uses the ${room.flowerDays}-day flower duration on the room profile.`} error={boxErr("plannedHarvest")} />
              ) : (
                <>
                  <RunDate id="harvestedOn" label="Harvested on" defaultValue={cycle.harvestedOn} max={today} error={boxErr("harvestedOn")} />
                  <div>
                    <label className="label" htmlFor="dryGrams">
                      Dry weight, grams (optional)
                    </label>
                    <input
                      id="dryGrams"
                      name="dryGrams"
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step="any"
                      className="field"
                      defaultValue={cycle.outcome?.dryGrams ?? ""}
                      aria-invalid={boxErr("dryGrams") ? true : undefined}
                      aria-describedby={boxErr("dryGrams") ? "dryGrams-err" : undefined}
                    />
                    <BoxError id="dryGrams-err" text={boxErr("dryGrams")} />
                  </div>
                  <div>
                    <label className="label" htmlFor="cnote">
                      Note
                    </label>
                    <input id="cnote" name="note" className="field" maxLength={1000} defaultValue={cycle.outcome?.note ?? ""} />
                  </div>
                </>
              )}
              <div className="sm:col-span-2">
                <SubmitButton>Save the run</SubmitButton>
              </div>
            </form>
            {removable && (
              <form action={removeRun} className="mt-5 border-t border-line pt-4">
                <input type="hidden" name="slug" value={facility.slug} />
                <input type="hidden" name="cycleId" value={cycle.id} />
                <p className="max-w-3xl text-sm text-muted">This run holds no entry, and no dry weight or note from a harvest, so it can be removed. Its flip and planned harvest leave the calendar with it.</p>
                <div className="mt-3">
                  <ConfirmButton confirmText="Press again to remove the run">Remove this run</ConfirmButton>
                </div>
              </form>
            )}
          </div>
        </details>
      )}

      {entries.length === 0 ? (
        <>
          <p className="card mt-8 px-5 py-4 text-sm text-muted">
            Nothing was entered during this run, so there are no charts, videos or entries to show. Its dates{cycle.outcome?.dryGrams ? " and yield" : ""} are all that was recorded.
          </p>
          {sensors}
        </>
      ) : (
        <>
          <section className="mt-10" aria-label="Charts for this run">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2 className="text-2xl text-bone">The run in charts</h2>
              {comparable && (
                <Link href={`${base}/compare?run=${cycle.id}${lastOfStrain ? `&run=${lastOfStrain.id}` : ""}`} className="inline-flex min-h-[24px] items-center text-sm font-semibold text-flare hover:underline">
                  {lastOfStrain ? `Compare with the last ${lastOfStrain.genetic} run` : "Compare with another run"}
                </Link>
              )}
            </div>
            <p className="mt-1 text-xs text-muted">
              {on
                ? "By flower day, against the targets on the room profile as they stand today."
                : judged !== room
                  ? "By flower day, against the targets the room had when this run ended."
                  : "By flower day, against the room's targets as they stand today, because this run ended before runs kept their own."}
            </p>
            <div className="mt-4 grid gap-6 lg:grid-cols-2">
              <div className="card min-w-0 p-4 sm:p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                  <h3 className="text-lg text-bone">Feed against runoff EC</h3>
                  <Legend series={ec} />
                </div>
                <div className="mt-3">
                  <LineChart series={ec} yLabel="mS/cm" ariaLabel={`Feed and runoff EC for this run of ${room.name} by flower day`} />
                </div>
              </div>
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-lg text-bone">Runoff %</h3>
                <div className="mt-3">
                  <LineChart series={runoff} ariaLabel={`Runoff percentage for this run of ${room.name}`} />
                </div>
              </div>
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-lg text-bone">Dryback %</h3>
                <div className="mt-3">
                  <LineChart series={drybackSeries(rs)} ariaLabel={`Dryback for this run of ${room.name}, as entered each day`} />
                </div>
              </div>
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-lg text-bone">Temperature °F</h3>
                <div className="mt-3">
                  <LineChart series={temp} ariaLabel={`Temperature for this run of ${room.name}`} />
                </div>
              </div>
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-lg text-bone">RH %</h3>
                <div className="mt-3">
                  <LineChart series={rh} ariaLabel={`Relative humidity for this run of ${room.name}`} />
                </div>
              </div>
            </div>
          </section>

          {sensors}

          <section id="videos" className="mt-12 scroll-mt-28">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl text-bone">Canopy videos and photos</h2>
              <span className="text-xs text-muted">{media.length ? "Newest first." : ""}</span>
            </div>
            <div className="mt-3">
              <MediaList entries={entries} emptyText="No canopy video or photo was attached during this run." />
            </div>
          </section>

          <section id="sheets" className="mt-12 scroll-mt-28">
            <h2 className="text-2xl text-bone">Runoff sheets</h2>
            {sheets.length === 0 ? (
              <p className="card mt-3 px-5 py-4 text-sm text-muted">No photo of a paper runoff sheet was attached during this run. Typed runoff reads are in the entries below.</p>
            ) : (
              <ul className="card mt-3 divide-y divide-line">
                {sheets.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-[15px]">
                    <span className="text-bone">
                      {c.dayOfFlower !== undefined ? `Day ${c.dayOfFlower}` : fmtDay(c.day)}
                      <span className="ml-2 text-sm text-muted">{fmtDay(c.day, { weekday: "short", month: "short", day: "numeric" })}</span>
                    </span>
                    <a href={c.sheetUrl} target="_blank" rel="noopener" className="text-sm font-semibold text-flare hover:underline">
                      Open the sheet photo
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section id="entries" className="mt-12 scroll-mt-28">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
              <h2 className="text-2xl text-bone">Every entry of this run</h2>
              <span className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
                {count(entries.length, "day", "days")}, by week of flower, newest first.
                {/* A plain file link: signed-in only, and the same entries as this page. */}
                <a href={`${here}/export`} download className="btn-small">
                  Download this run (CSV)
                </a>
              </span>
            </div>
            <div className="mt-3 space-y-3">
              {weeks.map((w, i) => {
                const n = outside(w.from, w.to);
                return (
                  <details key={w.week} open={i === 0 || undefined} className="group">
                    <summary className="card flex cursor-pointer list-none flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3 hover:border-flare [&::-webkit-details-marker]:hidden">
                      <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                        <span aria-hidden="true" className="inline-block w-3 shrink-0 text-flare group-open:rotate-90">
                          ›
                        </span>
                        <span className="shrink-0 whitespace-nowrap font-display text-lg font-bold text-bone">Week {w.week}</span>
                        <span className="text-sm text-muted">{weekLabel(w.from, w.to, w.rows[0].day)}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                        <span className="whitespace-nowrap">{count(w.rows.length, "entry", "entries")}</span>
                        {n > 0 && (
                          <span className="flex items-center gap-1.5 text-bone/90">
                            <StatusMark tone="warn" label="" />
                            {count(n, "reading", "readings")} outside the targets
                          </span>
                        )}
                      </span>
                    </summary>
                    <div className="mt-3">
                      {/* Judged by the targets the charts and the week counts use: the run's own when it kept them. */}
                      <EntryLog checkins={w.rows.map((r) => r.c)} timezone={facility.timezone} limit={w.rows.length} editBase={`${base}/checkin?room=${room.id}`} targets={judged.targets} />
                    </div>
                  </details>
                );
              })}
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}
