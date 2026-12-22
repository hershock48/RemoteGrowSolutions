import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import Shell from "@/components/Shell";
import LineChart, { Legend } from "@/components/LineChart";
import EntryLog from "@/components/EntryLog";
import MediaList from "@/components/MediaList";
import Gauge from "@/components/Gauge";
import RoomVisual from "@/components/RoomVisual";
import ScheduleView from "@/components/ScheduleView";
import SeriesCharts from "@/components/SeriesCharts";
import ExportField from "@/components/ExportField";
import KeepTyped from "@/components/KeepTyped";
import OnceToken from "@/components/OnceToken";
import SubmitButton from "@/components/SubmitButton";
import { TodayList, WeekGrid } from "@/components/TaskList";
import ConfirmButton from "@/components/ConfirmButton";
import Notice from "@/components/Notice";
import { BoxError, RunDate } from "@/components/RunFields";
import RoomTabs from "@/components/RoomTabs";
import StatusMark from "@/components/StatusMark";
import { changeLine, changeWords } from "@/lib/roomform";
import { deleteEvent, endCycle, saveEvent, startCycle, toggleEvent, uploadSeries } from "@/app/f/actions";
import { loadBoard } from "@/lib/board";
import { FIRST_DAY, firstParam, LAST_DAY, laterOnRoom } from "@/lib/calendar";
import { requireFacility } from "@/lib/load";
import { canSetup } from "@/lib/people";
import { store } from "@/lib/store";
import { addDays, daysAgo, diffDays, flowerDay, fmtDay, fmtDayName, fmtShortDate, fmtWhen, isISODate, minutesNowIn } from "@/lib/dates";
import { nowOf, runEntries as currentRun, type Reading } from "@/lib/now";
import { evaluateRoom, roomState } from "@/lib/rules";
import { RUN_ERR_FIELD, runErrText, type RunField } from "@/lib/runs";
import { buildSchedule, isLit, parseHHMM } from "@/lib/schedule";
import { DATED_WINDOW_DAYS, datedFrom, datedReadings, drybackSeries, ecSeries, exportsForRoom, exportsOfRun, lastRunOfStrain, MIN_SPAN, ownHarvest, rhSeries, runDays, runoffSeries, runReadings, tempSeries, withRunTargets } from "@/lib/series";
import { tally, URGENT_LINE } from "@/lib/tasks";
import { vpdKpa } from "@/lib/vpd";
import { dateTicks, xDomain, type Series } from "@/lib/chart";
import type { CalEvent, Phase, Range } from "@/lib/types";

// Named for the room and the facility, behind the same door and the same
// checks as the page, so a name never reaches a visitor the page turns away.
export async function generateMetadata({ params }: { params: Promise<{ slug: string; id: string }> }): Promise<Metadata> {
  const { slug, id } = await params;
  const { facility } = await requireFacility(slug);
  const room = await store.room(id);
  if (!room || room.facilityId !== facility.id) notFound();
  return { title: `${room.name} · ${facility.name}` };
}

/**
 * One room, the same on both sides, in the order Jake reads it (2026-11-16):
 * the room drawn from its profile beside the profile itself, the checklist
 * for today and the week, the irrigation schedule with every shot, then the
 * environment against its setpoints. Uploaded sensor exports draw as graphs
 * under the heading they belong to, and a link opens the live platform.
 * The dated entries and the run sit below.
 *
 * Above all of it: a row of ring gauges, one per reading, coloured by
 * status, and the run as a strip of weeks. That is the shape of the room
 * view on Aroya, which he named as the reference for presenting a profile.
 */

const MESSAGES: Record<string, string> = {
  checkin: "Saved. The checklist below has been updated.",
  cleared: "Everything was cleared, so that day has no entry now.",
  export: "Export added. Substrate readings are drawn above, and temperature, RH, VPD and CO₂ on the Environment tab.",
  "export-removed": "Export removed.",
  room: "The room profile is saved.",
  added: "Room added.",
  "1": "Saved.",
};
const ERRORS: Record<string, string> = {
  "export-size": "That file is over 3 MB. Export a shorter date range and upload again.",
  "paste-size": "That is more than the box takes. Upload the export as a file, or paste fewer rows.",
  "export-empty": "Choose a file or paste the rows first.",
  "export-read": "No time column and no reading columns were found in that export. It needs a header row with a time or date column.",
  "export-rows": "That export has no rows to draw. It needs a header row and at least two rows of readings.",
  "export-cols": "None of the columns look like water content, EC, temperature, humidity, VPD or CO₂. Those are read by their header.",
  "export-time": "The time column could not be read. It needs a date and a time on every row.",
  date: "Pick a date from 2000 to 2099.",
  title: "Give the item a name.",
};

// A message is shown beside the thing it is about, because the page is long
// and every action lands back on its own section.
const WHERE: Record<string, "tasks" | "graphs" | "scheduled"> = { checkin: "tasks", cleared: "tasks", export: "graphs", "export-removed": "graphs", "export-size": "graphs", "paste-size": "graphs", "export-empty": "graphs", "export-read": "graphs", "export-rows": "graphs", "export-cols": "graphs", "export-time": "graphs", date: "tasks", title: "tasks", event: "scheduled" };

/** The room's kind as its page names it. */
const KIND_NAME = { flower: "Flower", veg: "Veg", mom: "Mother", clone: "Clone" } as const;

const phaseLine = (p?: Phase) => (p ? `${p.start}, ${p.shots} shot${p.shots === 1 ? "" : "s"} of ${p.shotMin} min${p.shots > 1 ? `, ${p.everyMin} min apart` : ""}` : "Not set");

// What the run forms say when they land back here. Shown in the run card, where the redirect lands.
const RUN_SAVED = new Set(["run", "harvest", "removed", "reopened"]);

export default async function RoomPage({ params, searchParams }: { params: Promise<{ slug: string; id: string }>; searchParams: Promise<{ saved?: string; err?: string; day?: string; item?: string; sensor?: string | string[]; run?: string; with?: string }> }) {
  const { slug, id } = await params;
  const sp = await searchParams;
  const { facility, viewer, today, who } = await requireFacility(slug);
  // Rooms and runs are setup, which the crew does not change (lib/people.ts): they are not offered its buttons.
  const setup = canSetup(who, facility);
  const room = await store.room(id);
  if (!room || room.facilityId !== facility.id) notFound();
  const [cycle, checkins, cycles, open, upcoming, spans, board, withEntries, rooms] = await Promise.all([
    store.activeCycle(room.id),
    store.checkinsForRoom(room.id, 200),
    store.cycles(facility.id),
    store.openEventsBefore(facility.id, addDays(today, 1)),
    store.eventsForRoom(room.id, facility.id, addDays(today, -90)),
    store.seriesSpans(room.id, 40),
    loadBoard(facility.id, today),
    store.runsWithEntries(facility.id),
    store.rooms(facility.id),
  ]);
  const rb = board?.rooms.find((r) => r.room.id === room.id) ?? null;
  const flags = evaluateRoom({ room, cycle, checkins, events: open, today, timeZone: facility.timezone }).filter((f) => f.severity !== "info");
  const base = `/f/${facility.slug}`;
  const here = `${base}/rooms/${room.id}`;
  const runHref = (id: string) => `${here}/runs/${id}`;
  const entryHref = `${base}/checkin?room=${room.id}`;
  const day = cycle ? flowerDay(cycle.flipDate, today) : null;
  // The run's own length, from its planned harvest: "Day 62 of 77", not "of 63".
  const total = cycle ? runDays(room, cycle) : room.flowerDays;
  const past = cycles.filter((c) => c.roomId === room.id && c.status === "harvested").sort((a, b) => (b.harvestedOn ?? "").localeCompare(a.harvestedOn ?? ""));
  /* A veg, mother or clone room keeps no runs (README: advisory, entries when
     there is something to report). Its page drops what only a run has, and
     its charts are drawn by date. Until 2026-11-30 it wore the flower room's
     page: "Day of flower: No active run", a Run section, and charts that
     could never draw, because every chart read a run's entries. A room that
     was a flower room once and still has a run on keeps the flower page, so
     that run can be closed. */
  const advisory = room.kind !== "flower" && !cycle;
  // Charts follow the active run; with none, the last finished one, so a
  // room between runs still shows what happened. An advisory room charts no
  // run: one that was a flower room once would otherwise head its charts
  // "last run", judge them by that run's targets and put that run's exports
  // on a flower-day axis (found on the double check of 2026-11-30).
  const charted = advisory ? null : (cycle ?? past[0] ?? null);
  // Its own entries: those filed under a past run stay with that run's page.
  const own = advisory ? checkins.filter((c) => !c.cycleId || !past.some((p) => p.id === c.cycleId)) : checkins;
  const windowFrom = advisory ? datedFrom(own) : null;
  const rs = advisory ? (windowFrom ? datedReadings(own, windowFrom) : []) : charted ? runReadings(checkins, charted) : [];
  // The x axis of those charts: days since the window's first day, said as dates.
  const dateOf = (x: number) => (windowFrom ? fmtDay(addDays(windowFrom, Math.round(x))) : "");
  const byDate = (series: Series[]) => (advisory && windowFrom ? { xLabel: "Date", xTicks: dateTicks(xDomain(series.filter((q) => q.points.length)), dateOf), xWords: dateOf, tableStep: 1 } : {});
  // Sensor exports: those with readings in the charted run, drawn on its
  // flower days, and those in no run of this room, drawn by date. An export
  // from an earlier run is drawn on that run's page.
  const shown = exportsForRoom(spans, cycles.filter((c) => c.roomId === room.id), charted, today);
  const uploaded = await store.seriesByIds(shown.map((s) => s.id));
  const inRun = new Set(charted ? exportsOfRun(shown, charted, today).map((s) => s.id) : []);
  const chartedEnd = charted?.status === "harvested" && charted.harvestedOn ? charted.harvestedOn : today;
  // Compare draws runs of live flower rooms only, so an archived room offers no link.
  const lastOfStrain = charted && room.kind === "flower" && !room.archivedAt ? lastRunOfStrain(charted, cycles, withEntries, rooms) : null;
  // A finished run is drawn against the targets it ended with, when it kept them.
  const judged = withRunTargets(room, charted);
  const jt = judged.targets;
  // The same run, newest first, for the videos, the sheet photos and "all entries".
  const runEntries = rs.map((r) => r.c).sort((a, b) => b.day.localeCompare(a.day) || b.at - a.at);
  const sheets = runEntries.filter((c) => c.sheetUrl);
  // "Entries by date" is this run's list. An entry that carries an EARLIER
  // finished run's id is left to that run's own page: listed here by date, the
  // flower day jumped from 33 back up to 64 with nothing to say a different
  // run had begun (seen on the demo, 2026-11-28). Entries with no run id, a
  // veg day or a day between runs, belong to no run page and stay here.
  const earlierRuns = new Set(past.filter((c) => c.id !== charted?.id).map((c) => c.id));
  const listed = checkins.filter((c) => !c.cycleId || !earlierRuns.has(c.cycleId));
  const heldBack = checkins.length - listed.length;
  const t = room.targets;
  const latest = checkins[0];
  const ec = ecSeries(rs, judged);
  const vpd: Series[] = [
    {
      name: "VPD kPa",
      slot: "primary",
      band: jt.vpd,
      dots: true,
      minSpan: MIN_SPAN.vpd,
      points: rs.filter((r) => r.c.tempF !== undefined && r.c.rh !== undefined).map((r) => ({ x: r.day, y: vpdKpa(r.c.tempF, r.c.rh) ?? 0 })),
    },
  ];
  const co2: Series[] = [{ name: "CO₂ ppm", slot: "fourth", band: jt.co2, dots: true, minSpan: MIN_SPAN.co2, points: rs.filter((r) => r.c.co2 !== undefined).map((r) => ({ x: r.day, y: r.c.co2! })) }];
  const runoffPctSeries = runoffSeries(rs, judged);
  const dryback = drybackSeries(rs);
  const temp = tempSeries(rs, judged);
  const rhS = rhSeries(rs, judged);
  const any = (...groups: Series[][]) => groups.some((g) => g.some((q) => q.points.length > 0));
  // A flower room always shows its charts, empty or not, so the page keeps its shape from day 1.
  const runoffCharts = !advisory || any(ec, runoffPctSeries);
  const envCharts = !advisory || any(temp, rhS, vpd, co2);
  const windowNote = `The ${DATED_WINDOW_DAYS} days up to the newest entry, by date.`;
  // The run's latest values of a reading, oldest first: the line under its
  // ring (RC10). Only while a run is on, as the rings speak for the room now.
  const trend = (pick: (c: (typeof rs)[number]["c"]) => number | undefined) =>
    cycle || advisory
      ? rs
          .map((r) => pick(r.c))
          .filter((v): v is number => v !== undefined && Number.isFinite(v))
          .slice(-14)
      : undefined;
  // The entry log marks readings against today's targets for the run that is on only.
  const inThisRun = new Set(cycle || advisory ? rs.map((r) => r.c.id) : []);
  // The rings read this run only, each reading with its own day (lib/now.ts).
  const now = nowOf(currentRun(room, cycle, checkins), today);
  const from = (r?: Reading) => (!r ? undefined : !r.current ? `${fmtShortDate(r.day, today)}, ${daysAgo(r.day, today)}` : r.day !== now.day ? fmtShortDate(r.day, today) : undefined);
  const ring = (r?: Reading) => ({ value: r?.v, stale: r ? !r.current : undefined, from: from(r) });
  const weeks = Math.max(1, Math.ceil(total / 7));
  const week = day ? Math.min(weeks, Math.ceil(day / 7)) : 0;
  const built = buildSchedule(room.schedule, room.emittersPerPlant, room.emitterGph, room.containerGal);
  const lightsOn = parseHHMM(room.schedule?.lightsOn);
  const zoneEntry = checkins.find((c) => c.zones?.length);
  const zoneCount = Math.max(1, Math.floor(room.feedZones ?? 1));
  const substrate = uploaded.filter((s) => s.kind === "substrate");
  const environment = uploaded.filter((s) => s.kind === "environment");
  const sensors = facility.sensors ?? [];
  // "None yet" is an answer on the profile, never the name of a platform.
  const platform = room.sensorPlatform && room.sensorPlatform !== "None yet" ? room.sensorPlatform : "";
  const live = sensors.find((s) => s.liveUrl && room.sensorPlatform && s.platform.toLowerCase() === room.sensorPlatform.toLowerCase()) ?? sensors.find((s) => s.liveUrl);
  // The same status as the room's card on Home and its row on Rooms. The drawing has no grey of its own, so an old reading draws plain.
  const state = roomState(room, cycle, flags, now);
  const tone = state.tone === "stale" ? "none" : state.tone;

  // Scheduled items for this room: everything open, plus what was closed in the last week.
  const items = new Map<string, CalEvent>();
  for (const e of open) if (e.roomId === room.id && e.kind !== "flip" && e.kind !== "harvest") items.set(e.id, e);
  // A done item stays for a week after it was TICKED, whatever its date, so a
  // tick made by mistake on an old item can be taken back.
  const weekAgo = Date.now() - 7 * 86_400_000;
  for (const e of upcoming) if (e.kind !== "flip" && e.kind !== "harvest" && (e.doneAt ? e.doneAt >= weekAgo : true)) items.set(e.id, e);
  // Items more than four weeks out are listed under "Later": three of them,
  // and the one just added from here wherever it falls. The calendar has the
  // rest. An item added for far ahead used to vanish from here.
  const added = sp.saved === "event" ? firstParam(sp.item) : undefined;
  const dated = [...items.values()].sort((a, b) => a.date.localeCompare(b.date));
  const later = dated.filter((e) => diffDays(today, e.date) > 28);
  const { shown: laterShown, rest } = laterOnRoom(later, added);
  const scheduled: (CalEvent | "later" | "more")[] = [...dated.filter((e) => diffDays(today, e.date) <= 28), ...(later.length ? (["later"] as const) : []), ...laterShown, ...(rest.length ? (["more"] as const) : [])];
  // After an Add from here: what went on the list, and for which day.
  const addedItem = added ? dated.find((e) => e.id === added) : undefined;
  const addedDay = addedItem?.date ?? firstParam(sp.day);
  const scheduledLine = addedItem ? `Scheduled "${addedItem.title}" for ${fmtDayName(addedItem.date, today)}.` : isISODate(addedDay) ? `Scheduled for ${fmtDayName(addedDay, today)}.` : "The item is scheduled.";
  const tasksToday = rb ? tally(rb.today) : null;

  // The run forms: the run a message is about, the run a date ran into, and
  // the box a refusal belongs beside. One whose box is not on the page (a run
  // was started in another tab meanwhile) is said at the top of the card.
  const named = sp.run ? (cycles.find((c) => c.id === sp.run && c.roomId === room.id) ?? null) : null;
  const other = sp.with ? (cycles.find((c) => c.id === sp.with && c.roomId === room.id) ?? null) : null;
  const runErr = runErrText(sp.err, { run: named ?? cycle, other, today });
  const runField: RunField | undefined = sp.err === "overlap" ? "flipDate" : sp.err ? RUN_ERR_FIELD[sp.err] : undefined;
  const startForm = !cycle && room.kind === "flower" && setup;
  const besideBox = !!runErr && !!runField && (startForm ? runField === "flipDate" || runField === "plannedHarvest" : !!cycle && (runField === "harvestedOn" || runField === "dryGrams"));
  const boxErr = (f: RunField) => (besideBox && runField === f ? runErr : null);
  const savedRun = sp.saved && RUN_SAVED.has(sp.saved) ? sp.saved : null;
  const savedText =
    savedRun === "run" && cycle
      ? `${cycle.genetic || "The run"} has started. Today is day ${day ?? 0} of ${total}.`
      : savedRun === "harvest" && named?.harvestedOn
        ? `The harvest of ${named.genetic || "the run"} is recorded for ${fmtShortDate(named.harvestedOn, today)}. The run is listed under Past runs.`
        : savedRun === "removed"
          ? "The run was removed. Its flip and planned harvest left the calendar too."
          : savedRun === "reopened" && named
            ? `The run was removed. Its flip and planned harvest left the calendar too. ${named.genetic || "The run before it"} is on again, because starting the removed run had closed it.`
            : null;
  const startKeep = `${facility.slug}:start:${room.id}`;
  const endKeep = (id: string) => `${facility.slug}:harvest:${id}`;

  const liveLink = (what: string) =>
    live ? (
      <a href={live.liveUrl} target="_blank" rel="noopener noreferrer" className="btn-small">
        Open {what} live in {live.platform}
      </a>
    ) : setup ? (
      <Link href={`${base}/profile#sensors`} className="py-1 text-xs font-semibold text-flare hover:underline">
        Connect {platform || "a sensor platform"} for live {what}
      </Link>
    ) : null;

  // The actions the consultant assigned from this room's entries (lib/review.ts), by id, for the line under each entry.
  const reviewActions = new Map([...open, ...upcoming].filter((e) => e.source === "review").map((e) => [e.id, e]));
  const landed = WHERE[sp.saved ?? ""] ?? WHERE[sp.err ?? ""];
  const initialTab = landed === "graphs" ? "irrigation" : landed ? "tasks" : savedRun || sp.run || sp.with || (sp.err && runErr) ? "run" : "overview";

  return (
    <Shell facility={facility} viewer={viewer} backend={store.backend} current="/rooms">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">
            {KIND_NAME[room.kind]} room{room.archivedAt ? " · archived" : ""}
          </p>
          <h1 className="mt-2 text-3xl sm:text-4xl">{room.name}</h1>
          {cycle && (
            <p className="mt-2 text-[15px] text-muted">
              <span className="font-semibold text-bone">Day {day ?? 0}</span> of {total} · {cycle.genetic || "Unnamed run"}
            </p>
          )}
          {advisory && !room.archivedAt && <p className="mt-2 max-w-xl text-[15px] text-muted">An advisory room. It keeps no runs and has no daily list, so nothing here counts as missed. Enter data when there is something to report.</p>}
          {/* A new flower room opens here, and its start form is screens below, at the foot of the page. */}
          {startForm && !room.archivedAt && (
            <p className="mt-2 text-[15px] text-muted">
              This room has no run on.{" "}
              <a href="#run" className="hit font-semibold text-flare hover:underline">
                Start the run
              </a>{" "}
              when the room flips.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {/* An archived room takes no new entries (the entry page says so too). */}
          {room.archivedAt ? (
            <p className="max-w-xs self-center text-sm text-muted">Archived, so it takes no new entries. To enter data, untick Archive on its profile.</p>
          ) : (
            <Link href={entryHref} className="btn-primary">
              Enter data
            </Link>
          )}
          {setup && (
            <Link href={`${here}/edit`} className="btn-ghost">
              Edit room profile
            </Link>
          )}
        </div>
      </div>

      {cycle && week > 0 && (
        <ol className="mt-5 flex gap-1" aria-label={`The run by week: week ${week} of ${weeks}`}>
          {Array.from({ length: weeks }, (_, i) => {
            const state = i + 1 < week ? "done" : i + 1 === week ? "now" : "next";
            return (
              <li key={i} className="min-w-0 flex-1" aria-current={state === "now" ? "step" : undefined}>
                <span className={`block h-1.5 rounded-full ${state === "done" ? "bg-ok/70" : state === "now" ? "bg-flare" : "bg-line"}`} />
                <span className={`mt-1 block text-center text-[10px] ${state === "now" ? "font-semibold text-flare" : "text-muted"}`} aria-hidden="true">
                  W{i + 1}
                </span>
              </li>
            );
          })}
        </ol>
      )}

      {sp.saved && store.backend === "pglite-memory" && (
        <p className="warn-band mt-6" role="status">
          This is the demo, which has no database. What you just saved may not appear below. On a site with its database attached, it shows at once.
        </p>
      )}
      {sp.saved && !WHERE[sp.saved] && !RUN_SAVED.has(sp.saved) && <Notice className="mt-3">{MESSAGES[sp.saved] ?? "Saved."}</Notice>}

      {/* The page as tabs (components/RoomTabs.tsx). Every panel is sent; one shows. */}
      <RoomTabs
        initial={initialTab}
        tabs={[
          ["overview", "Overview"],
          ["tasks", "Tasks"],
          ["runoff", "Runoff"],
          ["irrigation", "Irrigation"],
          ["environment", "Environment"],
          ["videos", "Videos"],
          ["entries", "Entries"],
          ...(advisory && !past.length ? [] : ([["run", advisory ? "Past runs" : "Run"]] as [string, string][])),
        ]}
      >
      <div data-panel="overview" id="overview">
      {/* ── Latest readings, as rings ── */}
      <section aria-label="Latest readings" className="card mt-6 p-4 sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="eyebrow">Latest readings</h2>
          <span className="text-xs text-muted">
            {now.day ? `Newest entry ${fmtShortDate(now.day, today)}` : room.kind !== "flower" ? "Nothing entered yet" : !cycle ? "No run on, so no current readings" : "Nothing entered in this run yet"}. Green is inside the setpoint, yellow is outside it, grey with a date is too old to count.
          </span>
        </div>
        {/* A flower room shows all eight. An advisory room shows temperature
            and RH, and any other reading it has entered or has a setpoint for,
            so a mother room is not a row of six rings that say "No reading". */}
        <div className={`mt-4 grid grid-cols-2 gap-x-3 gap-y-5 sm:grid-cols-4 ${advisory ? "" : "xl:grid-cols-8"}`}>
          <Gauge label="Temp" unit="°F" {...ring(now.tempF)} range={t.tempF} trend={trend((c) => c.tempF)} href={envCharts ? "#chart-temp" : undefined} />
          <Gauge label="RH" unit="%" {...ring(now.rh)} range={t.rh} trend={trend((c) => c.rh)} href={envCharts ? "#chart-rh" : undefined} />
          {(!advisory || now.vpd || t.vpd) && <Gauge label="VPD" unit="kPa" {...ring(now.vpd)} range={t.vpd} digits={2} trend={trend((c) => vpdKpa(c.tempF, c.rh))} href={envCharts ? "#chart-vpd" : undefined} />}
          {(!advisory || now.co2 || t.co2) && <Gauge label="CO₂" unit="ppm" {...ring(now.co2)} range={t.co2} trend={trend((c) => c.co2)} href={envCharts ? "#chart-co2" : undefined} />}
          {(!advisory || now.substrateWc) && <Gauge label="Substrate WC" unit="%" {...ring(now.substrateWc)} trend={trend((c) => c.substrateWc)} href={substrate.length ? "#chart-substrate" : undefined} />}
          {(!advisory || now.substrateEc) && <Gauge label="Substrate EC" unit="mS/cm" {...ring(now.substrateEc)} trend={trend((c) => c.substrateEc)} href={substrate.length ? "#chart-substrate" : undefined} />}
          {(!advisory || now.runoffEc || t.runoffEcMax !== undefined) && <Gauge label="Runoff EC" unit="mS/cm" {...ring(now.runoffEc)} ceiling={t.runoffEcMax} trend={trend((c) => c.runoffEc)} href={!advisory || any(ec) ? "#chart-ec" : undefined} />}
          {(!advisory || now.runoffPct) && <Gauge label="Runoff" unit="%" {...ring(now.runoffPct)} range={t.runoffPct} digits={1} trend={trend((c) => c.runoffPct)} href={!advisory || any(runoffPctSeries) ? "#chart-runoff" : undefined} />}
        </div>
      </section>

      {/* ── The room and its profile ── */}
      <section className="mt-6 grid gap-6 lg:grid-cols-[1.15fr_1fr]" aria-label="Room profile">
        <div className="card p-4 sm:p-5">
          <RoomVisual room={room} tone={tone} progress={cycle && day ? Math.min(1, day / total) : undefined} lit={isLit(room.schedule, minutesNowIn(facility.timezone))} />
          {flags.length > 0 && (
            <ul className="mt-3 space-y-0.5 border-t border-line pt-3 text-sm text-muted">
              {flags.map((f, i) => (
                <li key={`${f.code}-${i}`} className="flex items-start gap-2">
                  {/* The words say what is wrong; the mark's shape says missing or outside, apart from its colour. */}
                  <StatusMark tone={f.severity === "missing" ? "miss" : "warn"} label="" className="mt-1" />
                  {f.text}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="eyebrow">Room profile</h2>
            {setup && (
              <Link href={`${here}/edit`} className="py-1 text-xs font-semibold text-flare hover:underline">
                Edit the room profile
              </Link>
            )}
          </div>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-5 gap-y-1.5 text-sm">
            {!advisory && (
              <>
                <dt className="text-muted">Day of flower</dt>
                <dd className="text-bone">{cycle ? `${day ?? 0} of ${total}, flipped ${fmtDay(cycle.flipDate)}` : "No active run"}</dd>
              </>
            )}
            {advisory && room.kind === "veg" && room.vegDays > 0 && (
              <>
                <dt className="text-muted">Veg duration</dt>
                <dd className="text-bone">{room.vegDays} days</dd>
              </>
            )}
            <dt className="text-muted">Genetics</dt>
            <dd className="text-bone">{cycle?.genetic || room.genetics || "Not recorded"}</dd>
            <dt className="text-muted">Feed EC / pH</dt>
            <dd className="text-bone">
              {t.feedEc ? `${t.feedEc[0]} to ${t.feedEc[1]} target` : "No target"}
              {latest?.feedEc !== undefined ? ` · last ${latest.feedEc}${latest.feedPh !== undefined ? ` / ${latest.feedPh}` : ""}` : ""}
            </dd>
            <dt className="text-muted">Lighting</dt>
            <dd className="text-bone">
              {room.schedule ? `${room.schedule.lightsOn} to ${room.schedule.lightsOff}${built.photoperiodMin ? ` (${Math.round((built.photoperiodMin / 60) * 10) / 10} h)` : ""}` : "Schedule not set"}
              {t.ppfd ? ` · PPFD ${t.ppfd[0]} to ${t.ppfd[1]}` : ""}
            </dd>
            <dt className="text-muted">Target temp</dt>
            <dd className="text-bone">{t.tempF[0]} to {t.tempF[1]} °F</dd>
            <dt className="text-muted">Target RH</dt>
            <dd className="text-bone">{t.rh[0]} to {t.rh[1]} %</dd>
            {/* P1 and P2 are a flower room's steering. An advisory room shows them only when it has them. */}
            {(!advisory || room.schedule?.p1) && (
              <>
                <dt className="text-muted">P1 timing</dt>
                <dd className="text-bone">{phaseLine(room.schedule?.p1)}</dd>
              </>
            )}
            {(!advisory || room.schedule?.p2) && (
              <>
                <dt className="text-muted">P2 timing</dt>
                <dd className="text-bone">{phaseLine(room.schedule?.p2)}</dd>
              </>
            )}
            <dt className="text-muted">Lights</dt>
            <dd className="text-bone">{room.fixtureCount ? `${room.fixtureCount} × ${room.fixtureModel || "fixtures"}` : room.fixtureModel || "Not recorded"}</dd>
            <dt className="text-muted">Substrate</dt>
            <dd className="text-bone">
              {room.substrate}
              {room.containerGal ? `, ${room.containerGal} gal` : ""}
            </dd>
            <dt className="text-muted">Drippers</dt>
            <dd className="text-bone">
              {room.emittersPerPlant} per plant at {room.emitterGph} GPH
            </dd>
            <dt className="text-muted">Sensors</dt>
            <dd className="text-bone">{room.sensorPlatform || "Not recorded"}</dd>
          </dl>
          {/* Who last moved the setpoints, the kind or the archive box, and how:
              each can turn flags off, so the consultant sees it here (RX08).
              Older rooms have no record. */}
          {room.targetChanges?.length ? (
            <div className="mt-3 border-t border-line pt-3 text-sm text-bone">
              <p>
                {changeLine(room.targetChanges[0], facility.timezone, today)}: {changeWords(room.targetChanges[0])}.
              </p>
              {room.targetChanges.length > 1 && (
                <details className="mt-1 text-xs text-muted">
                  <summary className="cursor-pointer py-1 font-semibold text-flare">Earlier changes</summary>
                  <ul className="mt-1 space-y-1">
                    {room.targetChanges.slice(1).map((c) => (
                      <li key={c.at}>
                        {changeLine(c, facility.timezone, today)}: {changeWords(c)}.
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          ) : null}
        </div>
      </section>

      </div>

      {/* ── Tasks ── */}
      <div data-panel="tasks">
      <section id="tasks" className="mt-10 scroll-mt-28">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl text-bone">Tasks</h2>
          {tasksToday && (
            <span className="flex items-center gap-2 text-sm text-muted">
              <StatusMark tone={tasksToday.done === tasksToday.total ? "ok" : "warn"} label="" />
              {tasksToday.done}/{tasksToday.total} today
            </span>
          )}
        </div>
        {sp.saved && WHERE[sp.saved] === "tasks" && <Notice className="mt-3">{sp.saved === "checkin" && isISODate(sp.day) && sp.day < today ? `Saved the entry for ${fmtDayName(sp.day, today)}.` : MESSAGES[sp.saved]}</Notice>}
        {sp.err && WHERE[sp.err] === "tasks" && <Notice tone="error" className="mt-3">{ERRORS[sp.err]}</Notice>}
        {rb ? (
          <div className="mt-4 grid gap-6 lg:grid-cols-[1fr_1.1fr]">
            <div className="card min-w-0 p-4 sm:p-5">
              <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">{fmtDay(today, { weekday: "long", month: "short", day: "numeric" })}</h3>
              <div className="mt-2">
                <TodayList states={rb.today} slug={facility.slug} roomId={room.id} day={today} back={`${here}#tasks`} entryHref={entryHref} />
              </div>
              <p className="mt-3 border-t border-line pt-3 text-xs text-muted">{URGENT_LINE}</p>
            </div>
            <div className="min-w-0 space-y-6">
              <div className="card min-w-0 p-4 sm:p-5">
                <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">Week of {fmtDay(rb.week[0].day)}</h3>
                <div className="mt-2">
                  <WeekGrid week={rb.week} today={today} slug={facility.slug} roomId={room.id} back={`${here}#tasks`} />
                </div>
              </div>
            </div>
          </div>
        ) : (
          <p className="card mt-4 px-5 py-4 text-sm text-muted">
            {room.kind === "flower" ? "The daily list starts when the room has a run on." : "An advisory room has no daily list. Scheduled items for this room are below."}
            {startForm && !room.archivedAt && (
              <>
                {" "}
                <a href="#run" className="hit font-semibold text-flare hover:underline">
                  Start the run
                </a>
              </>
            )}
          </p>
        )}

        <div className="card mt-6 p-4 sm:p-5">
          <h3 className="text-sm font-semibold uppercase tracking-[0.14em] text-muted">Scheduled for this room</h3>
          {sp.saved && WHERE[sp.saved] === "scheduled" && <Notice className="mt-3">{scheduledLine}</Notice>}
          <ul className="mt-2 divide-y divide-line">
            {scheduled.length === 0 && <li className="py-2.5 text-sm text-muted">Nothing scheduled.</li>}
            {scheduled.map((e) => {
              if (e === "later") return <li key={e} className="pb-1 pt-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-muted">Later</li>;
              if (e === "more")
                return (
                  <li key={e} className="py-2.5 text-sm">
                    <Link href={`${base}/calendar?week=${rest[0].date}`} className="inline-block py-0.5 font-semibold text-flare hover:underline">
                      {rest.length} more on the calendar
                    </Link>
                  </li>
                );
              const late = !e.doneAt && diffDays(e.date, today) > 0;
              return (
                <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-[15px]">
                  <form action={toggleEvent} className="flex">
                    <input type="hidden" name="slug" value={facility.slug} />
                    <input type="hidden" name="id" value={e.id} />
                    <input type="hidden" name="back" value={`${here}#tasks`} />
                    <button
                      type="submit"
                      aria-pressed={!!e.doneAt}
                      aria-label={e.doneAt ? `"${e.title}" is done. Untick it` : `Tick "${e.title}"`}
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border text-sm font-bold hover:border-flare ${e.doneAt ? "border-ok bg-ok text-ink" : "border-edge text-transparent"}`}
                    >
                      ✓
                    </button>
                  </form>
                  <span className={`flex w-20 shrink-0 items-center gap-1 text-sm ${late ? "font-semibold text-miss" : "text-muted"}`}>
                    {late && <StatusMark tone="miss" size={10} label="Past due," />}
                    {fmtDay(e.date)}
                  </span>
                  <span className={`min-w-0 flex-1 ${e.doneAt ? "text-muted" : "text-bone"}`}>
                    {e.title}
                    <span className="ml-2 text-xs text-muted">{e.owner === "rgs" ? "consultant" : "grower"}</span>
                  </span>
                  <form action={deleteEvent} hidden={e.source === "review" && viewer !== "rgs"}>
                    <input type="hidden" name="slug" value={facility.slug} />
                    <input type="hidden" name="id" value={e.id} />
                    <input type="hidden" name="back" value={`${here}#tasks`} />
                    {/* Removing is for good, so it takes a second press. */}
                    <ConfirmButton className="py-1 text-xs font-semibold text-muted hover:text-miss" confirmText="Press again" aria-label={`Remove "${e.title}"`}>
                      Remove
                    </ConfirmButton>
                  </form>
                </li>
              );
            })}
          </ul>
          {/* An archived room takes nothing new, as it takes no entries. */}
          {!room.archivedAt && (
            <details className="mt-2 border-t border-line pt-3">
              <summary className="cursor-pointer py-1 text-sm font-semibold text-flare">Schedule something for this room</summary>
              <form action={saveEvent} className="mt-3 grid gap-3 sm:grid-cols-[1fr_170px_150px_auto] sm:items-end">
                <input type="hidden" name="slug" value={facility.slug} />
                <input type="hidden" name="roomId" value={room.id} />
                <input type="hidden" name="back" value={`${here}#tasks`} />
                <input type="hidden" name="kind" value="task" />
                <OnceToken />
                <div>
                  <label className="label" htmlFor="ev-title">
                    What
                  </label>
                  <input id="ev-title" name="title" className="field" maxLength={120} placeholder="Defoliation, day 21" required />
                </div>
                <div>
                  <label className="label" htmlFor="ev-date">
                    When
                  </label>
                  <input id="ev-date" name="date" type="date" className="field" min={FIRST_DAY} max={LAST_DAY} defaultValue={today} required />
                </div>
                <div>
                  <label className="label" htmlFor="ev-owner">
                    Who
                  </label>
                  <select id="ev-owner" name="owner" className="field" defaultValue="client">
                    <option value="client">Grower</option>
                    <option value="rgs">Consultant</option>
                  </select>
                </div>
                <SubmitButton className="btn-ghost" pendingText="Adding…">
                  Add
                </SubmitButton>
              </form>
            </details>
          )}
        </div>
      </section>

      </div>

      {/* ── Runoff ── The feed against what comes out of the pot, and the reads by zone. */}
      <div data-panel="runoff">
      <section id="runoff" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl text-bone">Runoff</h2>
          {liveLink("irrigation graphs")}
        </div>
        {judged !== room && <p className="mt-4 text-xs text-muted">The charts below are the last run's, against the targets the room had when that run ended.</p>}
        {!runoffCharts && <p className="card mt-4 px-5 py-4 text-sm text-muted">No feed or runoff readings entered yet. They are charted here by date once an entry has them.</p>}
        {runoffCharts && advisory && <p className="mt-4 text-xs text-muted">{windowNote}</p>}
        {runoffCharts && (
        <div className="mt-4 grid gap-6 lg:grid-cols-2">
          {(!advisory || any(ec)) && (
          <div id="chart-ec" className="card min-w-0 scroll-mt-28 p-4 sm:p-5 lg:col-span-2">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
              <h3 className="text-lg text-bone">
                Feed against runoff EC
                {charted && <span className="ml-2 text-sm font-normal text-muted">{charted.status === "harvested" ? "last run" : "this run"}</span>}
              </h3>
              <Legend series={ec} />
            </div>
            <div className="mt-3">
              <LineChart series={ec} height={200} yLabel="mS/cm" marker={day ?? undefined} ariaLabel={`Feed and runoff EC for ${room.name} by ${advisory ? "date" : "flower day"}`} {...byDate(ec)} />
            </div>
            {charted && lastOfStrain && (
              // mt-3 keeps the link clear of the 44px hit area of "Show the numbers" above it.
              <p className="mt-3 text-sm">
                <Link href={`${base}/compare?run=${charted.id}&run=${lastOfStrain.id}`} className="inline-flex min-h-[24px] items-center font-semibold text-flare hover:underline">
                  Compare with the last {lastOfStrain.genetic} run
                </Link>
              </p>
            )}
          </div>
          )}
          {(!advisory || any(runoffPctSeries)) && (
          <div id="chart-runoff" className="card min-w-0 scroll-mt-28 p-4 sm:p-5">
            <h3 className="text-lg text-bone">Runoff %</h3>
            <p className="text-xs text-muted">Target {jt.runoffPct[0]} to {jt.runoffPct[1]}</p>
            <div className="mt-2">
              <LineChart series={runoffPctSeries} width={400} height={240} ariaLabel={`Runoff percentage for ${room.name}`} {...byDate(runoffPctSeries)} />
            </div>
          </div>
          )}
        </div>
        )}

        {/* An advisory room shows the zone table once it has a zone read or a sheet photo. */}
        {(!advisory || zoneEntry || sheets.length > 0) && (
        <div className="card mt-6 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-lg text-bone">
              Runoff by feed zone
              {zoneEntry && <span className="ml-2 text-sm font-normal text-muted">{zoneEntry.dayOfFlower !== undefined ? `day ${zoneEntry.dayOfFlower}, ` : ""}{fmtDay(zoneEntry.day)}</span>}
            </h3>
            {!room.archivedAt && (
              <Link href={entryHref} className="py-1 text-xs font-semibold text-flare hover:underline">
                Enter runoff reads
              </Link>
            )}
          </div>
          {zoneEntry?.zones?.length ? (
            <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Runoff by feed zone, scrolls sideways on a phone">
              <table className="tbl min-w-[420px]">
                <thead>
                  <tr>
                    <th scope="col">Zone</th>
                    <th scope="col">Read</th>
                    <th scope="col">EC</th>
                    <th scope="col">pH</th>
                    <th scope="col">Volume, mL</th>
                  </tr>
                </thead>
                <tbody>
                  {zoneEntry.zones.map((z) => (
                    <tr key={`${z.zone}-${z.source}-${z.n}`}>
                      <td className="font-semibold">Zone {z.zone}</td>
                      <td className="text-muted">{z.source === "row" ? "Whole row" : `Plant ${z.n === 1 ? "A" : "B"}`}</td>
                      <td className={z.ec !== undefined && t.runoffEcMax !== undefined && z.ec > t.runoffEcMax ? "font-semibold !text-warn" : ""}>
                        {z.ec !== undefined && t.runoffEcMax !== undefined && z.ec > t.runoffEcMax && <StatusMark tone="warn" size={10} label="Above the ceiling:" className="mr-1" />}
                        {z.ec ?? (z.ml === 0 ? "N/A" : "")}
                      </td>
                      <td>{z.ph ?? (z.ml === 0 ? "N/A" : "")}</td>
                      <td>{z.ml ?? ""}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="mt-2 text-sm text-muted">
              No zone reads yet. This room has {zoneCount} feed zone{zoneCount === 1 ? "" : "s"}; each gets two plants, or a whole-row collection.{" "}
              <Link href={`${base}/guide`} className="hit font-semibold text-flare hover:underline">
                How to take a runoff read
              </Link>
            </p>
          )}
          {sheets.length > 0 && (
            <p className="mt-3 border-t border-line pt-3 text-sm text-muted">
              <span className="font-semibold text-bone">Photos of the paper sheet, newest first:</span>{" "}
              {sheets.slice(0, 10).map((c, i) => (
                <span key={c.id}>
                  {i > 0 ? " · " : ""}
                  <a href={c.sheetUrl} target="_blank" rel="noopener" className="text-flare underline decoration-1 underline-offset-2">
                    {c.dayOfFlower !== undefined ? `day ${c.dayOfFlower}, ` : ""}
                    {fmtDay(c.day)}
                  </a>
                </span>
              ))}
              {sheets.length > 10 && charted && (
                <>
                  {" · "}
                  <Link href={`${runHref(charted.id)}#sheets`} className="font-semibold text-flare hover:underline">
                    all {sheets.length}
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
        )}

      </section>
      </div>

      {/* ── Irrigation ── The schedule, dryback, and the substrate sensors. */}
      <div data-panel="irrigation">
      <section id="irrigation" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl text-bone">Irrigation</h2>
          {liveLink("irrigation graphs")}
        </div>
        <div className="card mt-4 p-4 sm:p-5">
          <ScheduleView room={room} editHref={setup ? `${here}/edit#schedule` : undefined} advisory={advisory} />
        </div>
        {judged !== room && <p className="mt-4 text-xs text-muted">The charts below are the last run's, against the targets the room had when that run ended.</p>}
        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          {(!advisory || any(dryback)) && (
          <div className="card min-w-0 p-4 sm:p-5">
            <h3 className="text-lg text-bone">Dryback %</h3>
            <p className="text-xs text-muted">Growers enter dryback with each day&apos;s readings. The room profile has no dryback target.</p>
            <div className="mt-2">
              <LineChart series={dryback} width={400} height={240} marker={day ?? undefined} ariaLabel={`Dryback for ${room.name} by ${advisory ? "date" : "flower day"}`} {...byDate(dryback)} />
            </div>
          </div>
          )}
        </div>

        {substrate.map((s, i) => (
          <div key={s.id} id={i === 0 ? "chart-substrate" : undefined} className="card mt-6 scroll-mt-28 p-4 sm:p-5">
            <h3 className="text-lg text-bone">Substrate sensors</h3>
            <div className="mt-1">
              <SeriesCharts series={s} flipDate={inRun.has(s.id) ? charted?.flipDate : undefined} endDay={chartedEnd} slug={facility.slug} timezone={facility.timezone} today={today} pick={sp.sensor} back={`${here}#graphs`} schedule={room.schedule} />
            </div>
          </div>
        ))}
      </section>

      {/* ── Sensor exports ── */}
      <section id="graphs" className="card mt-10 scroll-mt-28 p-4 sm:p-5">
        <h2 className="text-lg text-bone">{room.archivedAt ? "Sensor graphs" : "Add a sensor graph"}</h2>
        {sp.saved && WHERE[sp.saved] === "graphs" && <Notice className="mt-3">{MESSAGES[sp.saved]}</Notice>}
        {sp.err && WHERE[sp.err] === "graphs" && <Notice tone="error" className="mt-3">{ERRORS[sp.err]}</Notice>}
        {room.archivedAt ? (
          <p className="mt-1 max-w-3xl text-sm text-muted">Archived, so it takes no new exports. To add one, untick Archive on its profile.</p>
        ) : (
          <>
            <p className="mt-1 max-w-3xl text-sm text-muted">
              Export the room from {platform || "Aroya, Growlink or TrolMaster"} as a CSV and upload it. Water content, substrate EC, temperature, RH, VPD and CO₂ columns are read by their headers. Substrate readings are drawn above, and the rest on the Environment tab. Readings from an earlier run are drawn on that run&apos;s page.
            </p>
            <form action={uploadSeries} className="mt-4 grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
              {/* A refused paste comes back into the box (KeepTyped); a picked file cannot. */}
              <KeepTyped id={`${facility.slug}:export:${room.id}`} done={sp.saved === "export"} />
              <OnceToken />
              <input type="hidden" name="slug" value={facility.slug} />
              <input type="hidden" name="roomId" value={room.id} />
              <div>
                <label className="label" htmlFor="export">
                  CSV export, up to 3 MB
                </label>
                <ExportField id="export" name="export" className="block w-full text-sm text-muted file:mr-3 file:rounded-full file:border file:border-edge file:bg-ink file:px-4 file:py-2 file:text-sm file:font-semibold file:text-bone" />
              </div>
              <div>
                <label className="label" htmlFor="paste">
                  Or paste the rows
                </label>
                <textarea id="paste" name="paste" className="field min-h-[44px]" rows={1} placeholder="time,wc,ec" />
              </div>
              <SubmitButton className="btn-ghost" pendingText="Uploading…">
                Upload and draw
              </SubmitButton>
            </form>
          </>
        )}
      </section>

      </div>

      <div data-panel="environment">
      {/* ── Environment ── */}
      <section id="environment" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl text-bone">Environment</h2>
          {liveLink("environment graphs")}
        </div>
        <p className="mt-2 text-xs text-muted">
          {/* Between runs the charts are the last run's, judged as it ended (withRunTargets), while the profile shows the next run's setpoints. */}
          {judged !== room ? "From the last run's entries, against the targets the room had when that run ended." : advisory ? `${windowNote} Against the setpoints on the room profile.` : "From the dated entries, against the setpoints on the room profile."} VPD is air VPD worked out from temperature and RH.
        </p>
        {!envCharts && <p className="card mt-4 px-5 py-4 text-sm text-muted">No temperature, RH or CO₂ readings entered yet. They are charted here by date once an entry has them.</p>}
        {envCharts && (
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          {[
            { id: "chart-temp", title: "Temperature °F", series: temp, label: `Temperature for ${room.name}` },
            { id: "chart-rh", title: "RH %", series: rhS, label: `Relative humidity for ${room.name}` },
            { id: "chart-vpd", title: "VPD kPa", series: vpd, label: `Vapour pressure deficit for ${room.name}` },
            { id: "chart-co2", title: "CO₂ ppm", series: co2, label: `Carbon dioxide for ${room.name}` },
          ].map((c) => (
            <div key={c.title} id={c.id} className="card min-w-0 scroll-mt-28 p-4">
              <h3 className="text-sm font-semibold text-bone">{c.title}</h3>
              <div className="mt-2">
                <LineChart series={c.series} width={400} height={210} marker={day ?? undefined} ariaLabel={c.label} {...byDate(c.series)} />
              </div>
            </div>
          ))}
        </div>
        )}
        {environment.map((s) => (
          <div key={s.id} className="card mt-6 p-4 sm:p-5">
            <h3 className="text-lg text-bone">Environment sensors</h3>
            <div className="mt-1">
              <SeriesCharts series={s} flipDate={inRun.has(s.id) ? charted?.flipDate : undefined} endDay={chartedEnd} slug={facility.slug} timezone={facility.timezone} today={today} pick={sp.sensor} back={`${here}#graphs`} schedule={room.schedule} />
            </div>
          </div>
        ))}
        {!room.archivedAt && (
          <p className="mt-4 text-sm text-muted">
            A sensor export is drawn here once it is uploaded.{" "}
            <a href="#graphs" className="hit font-semibold text-flare hover:underline">
              Add a sensor graph
            </a>
          </p>
        )}
      </section>
      </div>

      {/* ── Videos ── */}
      <div data-panel="videos">
      <section id="videos" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl text-bone">Canopy videos and photos</h2>
          <span className="text-xs text-muted">{advisory ? "Newest first." : charted ? (charted.status === "harvested" ? "Last run, newest first." : "This run, newest first.") : ""}</span>
        </div>
        <div className="mt-3">
          <MediaList
            entries={advisory ? listed : runEntries}
            limit={advisory ? 12 : 6}
            moreHref={!advisory && charted ? `${runHref(charted.id)}#videos` : undefined}
            emptyText={advisory ? "No canopy video or photo yet. One is attached on the day's entry, under Observations." : charted ? "No canopy video or photo in this run yet. One is attached on the day's entry, under Observations." : "Videos and photos are kept by run, and this room has no run yet."}
          />
        </div>
      </section>

      </div>

      {/* ── Entries ── */}
      <div data-panel="entries">
      <section id="entries" className="mt-12 scroll-mt-28">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl text-bone">Entries by date</h2>
          <span className="text-xs text-muted">
            Newest first.
            {charted && (
              <>
                {" "}
                <Link href={`${runHref(charted.id)}#entries`} className="hit font-semibold text-flare hover:underline">
                  Every entry of {charted.status === "harvested" ? "the last run" : "this run"}
                </Link>
              </>
            )}
          </span>
        </div>
        <div className="mt-3">
          <EntryLog checkins={listed} timezone={facility.timezone} editBase={entryHref} moreHref={charted ? `${runHref(charted.id)}#entries` : undefined} targets={cycle || advisory ? t : undefined} judge={(c) => inThisRun.has(c.id)} review={{ viewer, slug: facility.slug, today, back: `${here}#entries`, actions: reviewActions }} />
          {heldBack > 0 && (
            <p className="mt-3 text-xs text-muted">
              Entries from earlier runs are kept with their run.{" "}
              <a href="#run" className="font-semibold text-flare hover:underline">
                Open one under Past runs
              </a>
            </p>
          )}
          {advisory && latest && (
            <p className="mt-3 text-xs text-muted">
              Last entry {fmtWhen(latest.at, facility.timezone)} by the {latest.submittedBy === "rgs" ? "consultant" : "grower"}.
            </p>
          )}
        </div>
      </section>

      </div>

      {/* ── The run ── An advisory room has no run. One that was a flower room once keeps its past runs. */}
      {(!advisory || past.length > 0) && (
      <div data-panel="run">
      <section id="run" className={`mt-12 grid scroll-mt-28 gap-6 ${advisory ? "" : "lg:grid-cols-2"}`}>
        {!advisory && (
        <div className="card p-5">
          <h2 className="eyebrow">Current run</h2>
          {savedText && (
            <Notice tone="ok" className="mt-3">
              {savedText}
            </Notice>
          )}
          {runErr && !besideBox && (
            <Notice tone="error" className="mt-3">
              {runErr}
            </Notice>
          )}
          {/* The form a save came from is gone from the page, so its kept copy is let go here. */}
          {savedRun === "run" && <KeepTyped id={startKeep} done />}
          {savedRun === "harvest" && named && <KeepTyped id={endKeep(named.id)} done />}
          {cycle ? (
            <>
              <p className="mt-2 font-display text-2xl font-bold text-bone">
                Day {day ?? 0} <span className="text-base font-semibold text-muted">of {total}</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {cycle.genetic || "Unnamed run"}. Flipped {fmtDay(cycle.flipDate)}, planned harvest {fmtDay(ownHarvest(cycle) ?? addDays(cycle.flipDate, total - 1))}.
              </p>
              <p className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
                <Link href={runHref(cycle.id)} className="py-1 font-semibold text-flare hover:underline">
                  Everything from this run
                </Link>
                {setup && (
                  <Link href={`${runHref(cycle.id)}?correct=1#correct`} className="py-1 font-semibold text-flare hover:underline">
                    Correct this run
                  </Link>
                )}
              </p>
              {setup && (
                <details className="mt-3" open={besideBox || undefined}>
                  <summary className="cursor-pointer py-2 text-sm font-semibold text-flare">Record the harvest</summary>
                  <form action={endCycle} className="mt-2 space-y-3">
                    <KeepTyped id={endKeep(cycle.id)} />
                    <OnceToken />
                    <input type="hidden" name="slug" value={facility.slug} />
                    <input type="hidden" name="cycleId" value={cycle.id} />
                    <RunDate id="harvestedOn" label="Harvested on" defaultValue={today} min={cycle.flipDate} max={today} error={boxErr("harvestedOn")} />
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
                        aria-invalid={boxErr("dryGrams") ? true : undefined}
                        aria-describedby={boxErr("dryGrams") ? "dryGrams-err" : "dryGrams-hint"}
                      />
                      <span id="dryGrams-hint" className="hint">
                        Feeds the grams per square foot on the quarterly report.
                      </span>
                      <BoxError id="dryGrams-err" text={boxErr("dryGrams")} />
                    </div>
                    <div>
                      <label className="label" htmlFor="cnote">
                        Note
                      </label>
                      <input id="cnote" name="note" className="field" maxLength={1000} />
                    </div>
                    <SubmitButton className="btn-ghost w-full" pendingText="Closing the run…">
                      Close this run
                    </SubmitButton>
                  </form>
                </details>
              )}
            </>
          ) : (
            <>
              <p className="mt-2 text-sm text-muted">{room.kind === "flower" ? "No active run. Start one when the room flips." : "Runs are tracked on flower rooms."}</p>
              {startForm && (
                <form action={startCycle} className="mt-4 space-y-3">
                  <KeepTyped id={startKeep} />
                  <OnceToken />
                  <input type="hidden" name="slug" value={facility.slug} />
                  <input type="hidden" name="roomId" value={room.id} />
                  <div>
                    <label className="label" htmlFor="genetic">
                      Genetic
                    </label>
                    <input id="genetic" name="genetic" className="field" defaultValue={room.genetics} maxLength={120} />
                  </div>
                  <RunDate id="flipDate" label="Flip date" defaultValue={today} max={today} error={boxErr("flipDate")} />
                  <RunDate id="plannedHarvest" label="Planned harvest (optional)" hint={`Blank uses the ${room.flowerDays}-day flower duration on the profile.`} error={boxErr("plannedHarvest")} />
                  <SubmitButton className="btn-primary w-full" pendingText="Starting the run…">
                    Start the run
                  </SubmitButton>
                </form>
              )}
            </>
          )}
        </div>
        )}

        <div className="card p-5">
          <h2 className="eyebrow">Past runs</h2>
          {past.length === 0 && <p className="mt-2 text-sm text-muted">None recorded yet.</p>}
          {past.length > 0 && <p className="mt-1 text-xs text-muted">Open one for its charts, videos, runoff sheets and every entry.</p>}
          <ul className="mt-2 space-y-2 text-sm">
            {past.map((c) => (
              <li key={c.id} className="text-muted">
                <Link href={runHref(c.id)} className="font-semibold text-flare hover:underline">
                  {c.genetic || "Run"}
                </Link>
                , {fmtDay(c.flipDate)} to {c.harvestedOn ? fmtDay(c.harvestedOn) : "?"}
                {c.outcome?.dryGrams && room.canopySqft ? `, ${(c.outcome.dryGrams / room.canopySqft).toFixed(1)} g/sq ft` : c.outcome?.dryGrams ? `, ${c.outcome.dryGrams} g dry` : ""}
                {c.outcome?.note ? `. ${c.outcome.note}` : ""}
              </li>
            ))}
          </ul>
          {latest && !advisory && (
            <p className="mt-4 border-t border-line pt-3 text-xs text-muted">
              Last entry {fmtWhen(latest.at, facility.timezone)} by the {latest.submittedBy === "rgs" ? "consultant" : "grower"}.
            </p>
          )}
          {lightsOn === null && room.kind === "flower" && (
            <p className="mt-2 text-xs text-muted">
              The lighting and irrigation schedule is not on the profile yet.
              {setup && (
                <>
                  {" "}
                  <Link href={`${here}/edit#schedule`} className="font-semibold text-flare hover:underline">
                    Add the schedule
                  </Link>
                </>
              )}
            </p>
          )}
        </div>
      </section>
      </div>
      )}
      </RoomTabs>
    </Shell>
  );
}
