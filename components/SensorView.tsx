"use client";

import { useState } from "react";
import LineChart from "@/components/LineChart";
import { clockTicks, clockWords, darkSpans, niceStep, spaced, tableStepFor, ticks, xDomain, type Series, type XTick } from "@/lib/chart";
import { addDays, fmtShortDate } from "@/lib/dates";

export type SensorColumn = { key: string; label: string; unit: string; slot: Series["slot"]; minSpan: number; ys: (number | null)[] };

/**
 * One export, one chart, and a row of buttons to choose the reading it
 * draws. The export's readings come once, as numbers; only the chart on
 * screen is drawn. Six charts per export, each with its own 700-point path,
 * made the room page 135 KB heavier for every upload.
 *
 * The buttons are links (?sensor=export.column), so with scripts off a tap
 * reloads the page on that reading; with scripts on the tap is taken here
 * and nothing is fetched. x is a flower day when the export sits in a run,
 * otherwise a day counted from `day0`, with the clock in the fraction.
 */
export default function SensorView({ id, xs, cols, first, flip, day0, hrefs, name, today, lights }: { id: string; xs: number[]; cols: SensorColumn[]; first: number; flip: boolean; day0: string; hrefs: string[]; name: string; today: string; lights?: { on: number; off: number; text: string } }) {
  const [k, setK] = useState(first);
  const col = cols[k] ?? cols[0];
  const series: Series[] = [
    {
      name: col.label,
      slot: col.slot,
      dots: false,
      minSpan: col.minSpan,
      points: xs.flatMap((x, i) => (typeof col.ys[i] === "number" ? [{ x, y: col.ys[i] as number }] : [])),
    },
  ];
  const dayLabel = (d: number) => (flip ? `Day ${d}` : fmtShortDate(addDays(day0, d - 1), today));
  const xd = xDomain(series);
  // Past eight days, whole days, still named by their day.
  const xt: XTick[] = clockTicks(xd, dayLabel) ?? spaced(ticks(xd, 6).filter((d) => Number.isInteger(d)).map((d) => ({ at: d, label: dayLabel(d) })), xd[1] - xd[0], niceStep(xd[1] - xd[0], 6));
  // The room's nights, from its schedule, where dryback is read.
  const dark = lights ? darkSpans(xd, lights.on, lights.off) : [];
  const words = clockWords((d) => (flip ? `day ${d}` : fmtShortDate(addDays(day0, d - 1), today)));
  return (
    <div>
      {cols.length > 1 && (
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Reading to draw">
          {cols.map((c, i) => (
            <a
              key={c.key}
              href={hrefs[i]}
              aria-current={i === k ? "true" : undefined}
              className={`btn-small ${i === k ? "!border-flare !text-flare" : "text-muted"}`}
              onClick={(e) => {
                e.preventDefault();
                setK(i);
              }}
            >
              {c.label}
            </a>
          ))}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-3">
        <h4 className="text-sm font-semibold text-bone">
          {col.label} <span className="font-normal text-muted">{col.unit}</span>
        </h4>
        {dark.length > 0 && lights && <p className="text-xs text-muted">Shaded: lights off, {lights.text}</p>}
      </div>
      <div className="mt-1">
        <LineChart
          key={`${id}-${col.key}`}
          series={series}
          dark={dark}
          height={200}
          xLabel={flip ? "Flower day and time" : "Date and time"}
          xTicks={xt}
          xWords={words}
          tableStep={tableStepFor(xd[1] - xd[0])}
          tableHead="From"
          ariaLabel={`${col.label}, ${col.unit}, ${name}`}
        />
      </div>
    </div>
  );
}
