import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/Shell";
import LineChart, { Legend } from "@/components/LineChart";
import EntryLog from "@/components/EntryLog";
import MediaList, { hasMedia } from "@/components/MediaList";
import Notice from "@/components/Notice";
import SeriesCharts from "@/components/SeriesCharts";
import { requireFacility } from "@/lib/load";
import { store } from "@/lib/store";
import { diffDays, flowerDay, fmtDay } from "@/lib/dates";
import { drybackSeries, ecSeries, lastRunOfStrain, rhSeries, runoffSeries, runReadings, runSpan, tempSeries } from "@/lib/series";

export const metadata: Metadata = { title: "Run" };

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
 * Nothing here is a second copy. It is the same entries, read by the run's
 * dates instead of by "the latest few".
 */
export default async function RunPage({ params, searchParams }: { params: Promise<{ slug: string; id: string; run: string }>; searchParams: Promise<{ saved?: string; sensor?: string | string[] }> }) {
  const { slug, id, run } = await params;
  const sp = await searchParams;
  const { facility, viewer, today } = await requireFacility(slug);
  const [room, cycle] = await Promise.all([store.room(id), store.cycle(run)]);
  if (!room || room.facilityId !== facility.id) notFound();
  if (!cycle || cycle.facilityId !== facility.id || cycle.roomId !== room.id) notFound();

  const base = `/f/${facility.slug}`;
  const roomHref = `${base}/rooms/${room.id}`;
  const runHref = `${roomHref}/runs/${cycle.id}`;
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
  const ec = ecSeries(rs, room);
  const lastDay = on ? today : (cycle.harvestedOn ?? today);
  const days = (diffDays(cycle.flipDate, lastDay) ?? 0) + 1;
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
            <SeriesCharts series={s} flipDate={cycle.flipDate} endDay={lastDay} slug={facility.slug} timezone={facility.timezone} today={today} pick={sp.sensor} back={`${runHref}#sensors`} schedule={room.schedule} />
          </div>
        </div>
      ))}
    </section>
  );

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <p className="text-sm">
        <Link href={`${roomHref}#run`} className="font-semibold text-flare hover:underline">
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
            ? `. Day ${dayNow ?? 0} of ${room.flowerDays} today.`
            : `, harvested ${fmtDay(cycle.harvestedOn ?? today, { month: "short", day: "numeric", year: "numeric" })}. ${count(days, "day", "days")} of flower.`}
          {perSqft !== null ? ` ${perSqft.toFixed(1)} g per sq ft dry.` : cycle.outcome?.dryGrams ? ` ${cycle.outcome.dryGrams.toLocaleString("en-US")} g dry.` : ""}
        </p>
        {cycle.outcome?.note && <p className="mt-2 max-w-3xl text-[15px] text-bone/90">{cycle.outcome.note}</p>}
      </div>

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
            <p className="mt-1 text-xs text-muted">By flower day, against the targets on the room profile as they stand today.</p>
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
                  <LineChart series={runoffSeries(rs, room)} ariaLabel={`Runoff percentage for this run of ${room.name}`} />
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
                  <LineChart series={tempSeries(rs, room)} ariaLabel={`Temperature for this run of ${room.name}`} />
                </div>
              </div>
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-lg text-bone">RH %</h3>
                <div className="mt-3">
                  <LineChart series={rhSeries(rs, room)} ariaLabel={`Relative humidity for this run of ${room.name}`} />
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
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-2xl text-bone">Every entry of this run</h2>
              <span className="text-xs text-muted">{count(entries.length, "day", "days")}, newest first.</span>
            </div>
            <div className="mt-3">
              <EntryLog checkins={entries} timezone={facility.timezone} limit={entries.length} editBase={`${base}/checkin?room=${room.id}`} />
            </div>
          </section>
        </>
      )}
    </Shell>
  );
}
