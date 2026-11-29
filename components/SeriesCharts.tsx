import ConfirmButton from "@/components/ConfirmButton";
import SensorView, { type SensorColumn } from "@/components/SensorView";
import { deleteSeries } from "@/app/f/actions";
import { diffDays, fmtShortDate, fmtStamp } from "@/lib/dates";
import { parseHHMM } from "@/lib/schedule";
import { flowerDayOf, isCelsius, SERIES_COLUMNS, toF } from "@/lib/sensorcsv";
import type { Series } from "@/lib/chart";
import type { Schedule, SensorSeries } from "@/lib/types";

const SLOT: Record<string, Series["slot"]> = { wc: "primary", ec: "secondary", temp: "secondary", rh: "third", vpd: "primary", co2: "fourth" };
const DAY = 86_400_000;
const dayOf = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * An uploaded sensor export, drawn: one chart, with a button per reading
 * (water content, EC; or temperature, RH, VPD, CO₂), because those do not
 * share a scale and a shared axis flattens one of them.
 *
 * In a run, the x axis is the flower day with the clock, so the sawtooth
 * lines up with everything else on the page, and only the run's own days
 * are drawn: a reading from before the flip or after the harvest belongs to
 * another run's page. Outside any run, x is the calendar day.
 *
 * Under the line: what the export holds, when it was uploaded, a Remove
 * that asks twice, and a word when a temperature came in Celsius.
 */
export default function SeriesCharts({
  series,
  flipDate,
  endDay,
  slug,
  timezone,
  today,
  pick,
  back,
  schedule,
}: {
  series: SensorSeries;
  /** The run's flip date, when the export is drawn in a run. */
  flipDate?: string;
  /** The run's last day (harvest, or today while it is on). Readings after it are left off. */
  endDay?: string;
  slug: string;
  timezone: string;
  today: string;
  /** ?sensor= from the address: "exportId.column" picks the reading drawn first. Given twice, the first counts. */
  pick?: string | string[];
  /** Where Remove lands, with its #section. */
  back: string;
  /** The room's lights, to shade the nights. */
  schedule?: Schedule;
}) {
  const n = series.t.length;
  const t0 = series.t[0] ?? 0;
  const lastDay = flipDate && endDay ? diffDays(flipDate, endDay) + 1 : Infinity;
  // Rows inside the run's days (all of them outside a run).
  const rows: number[] = [];
  series.t.forEach((t, i) => {
    const d = flipDate ? flowerDayOf(t, flipDate) : 0;
    if (!flipDate || (d >= 1 && d < lastDay + 1)) rows.push(i);
  });
  const before = flipDate ? series.t.filter((t) => flowerDayOf(t, flipDate) < 1).length : 0;
  const after = flipDate ? series.t.filter((t) => flowerDayOf(t, flipDate) >= lastDay + 1).length : 0;
  const day0 = dayOf(t0);
  const xOf = (t: number) => (flipDate ? flowerDayOf(t, flipDate) : (t - Date.parse(`${day0}T00:00:00Z`)) / DAY + 1);
  const xs = rows.map((i) => Math.round(xOf(series.t[i]) * 1e5) / 1e5);

  // An export stored before temperatures were checked for Celsius carries no
  // units: read it the same way now, by its values, and convert it for the
  // chart only. A newer one says what its header said, °F included.
  const legacyC = !series.units && series.cols.temp ? isCelsius("", [], series.cols.temp) : false;
  // In the order growers read them (water content before EC), not the
  // order the database hands the keys back in.
  const cols: SensorColumn[] = Object.keys(SERIES_COLUMNS)
    .filter((k) => series.cols[k])
    .map((k) => {
      const all = series.cols[k];
      const ys = rows.map((i) => {
        const v = all[i];
        return typeof v === "number" ? (k === "temp" && legacyC ? toF(v) : v) : null;
      });
      const meta = SERIES_COLUMNS[k];
      return { key: k, label: meta.label, unit: meta.unit, slot: SLOT[k] ?? "primary", minSpan: meta.minSpan, ys };
    })
    .filter((c) => c.ys.filter((v) => v !== null).length > 1);

  const on = parseHHMM(schedule?.lightsOn);
  const off = parseHHMM(schedule?.lightsOff);
  const lights = on !== null && off !== null && on !== off ? { on, off, text: `${schedule!.lightsOff} to ${schedule!.lightsOn}` } : undefined;
  const stamp = fmtStamp(series.uploadedAt, timezone);
  const span = n ? `${fmtShortDate(dayOf(series.t[0]), today)}${dayOf(series.t[n - 1]) !== dayOf(series.t[0]) ? ` to ${fmtShortDate(dayOf(series.t[n - 1]), today)}` : ""}` : "";
  // ?sensor=a&sensor=b arrives as a list; a list has no startsWith.
  const asked = Array.isArray(pick) ? pick[0] : pick;
  const wanted = typeof asked === "string" && asked.startsWith(`${series.id}.`) ? asked.slice(series.id.length + 1) : "";
  const first = Math.max(0, cols.findIndex((c) => c.key === wanted));
  const here = back.split("#")[0];
  const hrefs = cols.map((c) => `${here}${here.includes("?") ? "&" : "?"}sensor=${encodeURIComponent(`${series.id}.${c.key}`)}#sensor-${series.id}`);
  const notes = [
    series.units?.temp === "C" && cols.some((c) => c.key === "temp") ? "The temperature was in °C in the export and is drawn in °F." : "",
    legacyC && cols.some((c) => c.key === "temp") ? "The temperature reads under 45, so it is taken as °C and drawn in °F." : "",
    // By date, not by count: a long file is thinned for the chart, so a count
    // of drawn points would undersell what was left off.
    before && flipDate ? `Readings from before this run's flip on ${fmtShortDate(flipDate, today)} are left off.` : "",
    after && endDay ? `Readings from after ${endDay === today ? "today" : `this run's harvest on ${fmtShortDate(endDay, today)}`} are left off.` : "",
  ].filter(Boolean);
  // What the file held, before thinning. Exports stored before 2026-11-28 only know what was kept.
  const count = (series.rows ?? n).toLocaleString("en-US");

  return (
    <div id={`sensor-${series.id}`} className="scroll-mt-28">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 text-xs text-muted">
          {series.label} · {count} readings{span ? `, ${span}` : ""} · uploaded {stamp} by the {series.by === "rgs" ? "consultant" : "grower"}
        </p>
        <form action={deleteSeries}>
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="id" value={series.id} />
          <input type="hidden" name="back" value={back} />
          <ConfirmButton className="py-1 text-xs font-semibold text-muted hover:text-miss" aria-label={`Remove the export ${series.label}, uploaded ${stamp}`} confirmText="Press again to remove it">
            Remove
          </ConfirmButton>
        </form>
      </div>
      {notes.length > 0 && <p className="mt-1 text-xs text-muted">{notes.join(" ")}</p>}
      {cols.length === 0 ? (
        <p className="mt-2 text-sm text-muted">None of this export&apos;s readings fall in this run&apos;s days.</p>
      ) : (
        <SensorView id={series.id} xs={xs} cols={cols} first={first} flip={!!flipDate} day0={flipDate ?? day0} hrefs={hrefs} name={`from the export ${series.label}`} today={today} lights={lights} />
      )}
    </div>
  );
}
