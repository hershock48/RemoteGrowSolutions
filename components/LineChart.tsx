import { dayWords, describe, dotsOf, fmtTick, fmtValue, isOutside, niceStep, pathOf, scale, tableOf, thin, ticks, xDomain, yDomain, type Series, type XTick, type XWords } from "@/lib/chart";

export type { XTick };

/**
 * The one chart. Server-rendered, no library, no script: axes, a light
 * grid, an optional shaded band and dashed ceiling, up to four series, dots
 * coloured when a reading sits outside its series' band or above its
 * ceiling, an optional shaded span (the report's week) and a vertical
 * marker (today). Under it, "Show the numbers" opens the readings as a
 * table, and the chart's accessible name says in a sentence per series what
 * the lines show.
 *
 * EVERY COLOUR IS A CSS VARIABLE set on `.chart` in globals.css, with a
 * print block that swaps the whole palette to ink on paper. The same markup
 * therefore draws dark on screen and prints cleanly, which is what lets the
 * weekly report carry its charts into the PDF a grower forwards.
 *
 * THE LETTERING IS HTML, the drawing is SVG. The plot stretches to the width
 * it is given (1000 units each way, preserveAspectRatio none) and every
 * stroke keeps its own width while it stretches (vector-effect in
 * globals.css), so lines are 2px and dots round at any size. The ticks, the
 * unit and the axis name are HTML at a fixed 12px placed by percentage, so
 * they read the same on a 320px phone as on a laptop. Until 2026-11-28 the
 * lettering was SVG text in a fixed 640-unit drawing, and a phone shrank it
 * to 5px. The unit sits in its own line above the plot, where it cannot
 * meet the top tick. A narrower chart drops the x ticks it has no room for
 * (each tick's level, read by container queries on .lc), so the labels never
 * run together.
 *
 * width and height are the drawing's proportions, as before: a 640 by 240
 * chart is about three times as wide as its plot is tall. On a phone the
 * plot keeps a floor of 150px, so it is taller than its proportions there.
 */

const P = 1000;
/** An x tick's level as the class that hides it on a narrower chart (globals.css). */
const LEVEL_CLASS = ["", "lc-minor", "lc-mid", "lc-fine"];

export default function LineChart({
  series,
  xLabel = "Flower day",
  yLabel,
  shade,
  marker,
  dark,
  width = 640,
  height = 240,
  ariaLabel,
  xTicks,
  xWords = dayWords,
  numbers = true,
  tableStep,
  tableHead,
}: {
  series: Series[];
  xLabel?: string;
  yLabel?: string;
  /** An x span to shade, e.g. the report's week in flower days. */
  shade?: [number, number];
  /** A vertical line at this x, e.g. today's flower day. */
  marker?: number;
  /** Spans of x drawn as night: the room's lights off, on a sensor export. */
  dark?: [number, number][];
  width?: number;
  height?: number;
  ariaLabel: string;
  /** Ticks with their own labels, in place of whole flower days. */
  xTicks?: XTick[];
  /** How the description and the table say an x value. "day 12" by default. */
  xWords?: XWords;
  /** "Show the numbers" under the chart. On by default. */
  numbers?: boolean;
  /** Group the table into spans of this many x units (a sensor export by the hour). */
  tableStep?: number;
  /** The table's first column heading. The x axis name by default. */
  tableHead?: string;
}) {
  const live = series.filter((s) => s.points.length > 0);
  if (!live.length) {
    // A <p> is not a landmark or an image, so the chart's name goes in as text.
    return (
      <p className="text-sm text-muted">
        <span className="sr-only">{ariaLabel}: </span>No readings yet.
      </p>
    );
  }
  const xd = xDomain(live, [...(shade ?? []), ...(marker !== undefined ? [marker] : [])]);
  const yd = yDomain(live);
  const sx = scale(xd, [0, P]);
  const sy = scale(yd, [P, 0]);
  const yStep = niceStep(yd[1] - yd[0], 4);
  const yt = ticks(yd, 4);
  const xt: XTick[] =
    xTicks ??
    ticks(xd, 6)
      .filter((v) => Number.isInteger(v))
      .map((v, i, all) => ({ at: v, label: String(v), level: all.length > 4 && i % 2 === 1 ? 1 : 0 }));
  const band = live.find((s) => s.band)?.band;
  const ceiling = live.find((s) => s.ceiling !== undefined)?.ceiling;
  const at = (u: number) => `${Math.round(u) / 10}%`;
  // Proportions of the plot itself, from the old drawing's margins.
  const ratio = Math.max(1.2, (width - 58) / Math.max(1, height - 48)).toFixed(2);
  const name = `${ariaLabel}. ${describe(live, xWords, yLabel && !/^%$/.test(yLabel) ? yLabel : "")}`;
  const rows = numbers ? tableOf(live, tableStep) : [];

  return (
    <div className="chart lc">
      <div role="img" aria-label={name} className="lc-frame">
        {yLabel && (
          <span className="lc-unit lc-t" data-lc-text>
            {yLabel}
          </span>
        )}
        <div className="lc-y" aria-hidden="true">
          <span className="lc-sizer lc-t">{yt.reduce((w, v) => (fmtTick(v, yStep).length > w.length ? fmtTick(v, yStep) : w), "")}</span>
          {yt.map((v) => (
            <span key={v} className="lc-t" data-lc-text style={{ top: at(sy(v)) }}>
              {fmtTick(v, yStep)}
            </span>
          ))}
        </div>
        <div className="lc-plot" style={{ "--lc-r": ratio } as React.CSSProperties}>
          <svg viewBox={`0 0 ${P} ${P}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            {/* the nights, the week, the band, the grid, the ceiling, today */}
            {dark?.map(([a, b]) => (
              <rect key={a} className="lc-dark" x={Math.round(sx(a))} y={0} width={Math.max(1, Math.round(sx(b) - sx(a)))} height={P} />
            ))}
            {shade && <rect className="lc-shade" x={Math.round(sx(shade[0]))} y={0} width={Math.max(4, Math.round(sx(shade[1]) - sx(shade[0])))} height={P} />}
            {band && <rect className="lc-band" x={0} y={Math.round(sy(band[1]))} width={P} height={Math.max(1, Math.round(sy(band[0]) - sy(band[1])))} />}
            <path className="lc-grid" d={yt.map((v) => `M0 ${Math.round(sy(v))}H${P}`).join("")} />
            {ceiling !== undefined && <path className="lc-ceiling" d={`M0 ${Math.round(sy(ceiling))}H${P}`} />}
            {marker !== undefined && <path className="lc-marker" d={`M${Math.round(sx(marker))} 0V${P}`} />}

            {/* series */}
            {live.map((s) => {
              const drawn = s.dots === false ? thin(s.points, 320) : s.points;
              const out = s.dots === false ? [] : s.points.filter((p) => isOutside(s, p));
              return (
                <g key={s.name} className={`lc-s lc-${s.slot ?? "primary"}`}>
                  <path className="lc-line" d={pathOf(drawn, sx, sy)} />
                  {s.dots !== false && <path className="lc-dot" d={dotsOf(s.points.filter((p) => !isOutside(s, p)), sx, sy)} />}
                  {out.length > 0 && (
                    <>
                      <path className="lc-ring" d={dotsOf(out, sx, sy)} />
                      <path className="lc-out" d={dotsOf(out, sx, sy)} />
                    </>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
        <div className="lc-x" aria-hidden="true">
          {xt.map((t) => {
            const u = sx(t.at);
            const edge = u < 30 ? " lc-first" : u > P - 30 ? " lc-last" : "";
            return (
              <span key={t.at} className={`lc-t${edge}${t.level ? ` ${LEVEL_CLASS[t.level]}` : ""}`} data-lc-text style={{ left: at(u) }}>
                {t.label}
              </span>
            );
          })}
        </div>
        <span className="lc-xname lc-t" data-lc-text aria-hidden="true">
          {xLabel}
        </span>
      </div>
      {numbers && rows.length > 0 && (
        <details className="lc-numbers">
          <summary className="hit">Show the numbers</summary>
          <div className="mt-2 max-h-80 overflow-auto" tabIndex={0} role="region" aria-label={`The numbers behind: ${ariaLabel}`}>
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">{tableHead ?? xLabel}</th>
                  {live.map((s) => (
                    <th key={s.name} scope="col">
                      {s.name}
                      {yLabel && !s.name.includes(yLabel) ? `, ${yLabel}` : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              {/* Plain rows, styled from globals.css: a 64-day run has a few
                  hundred cells, and each is sent twice (the page and its data). */}
              <tbody>
                {rows.map((r) => (
                  <tr key={r.x}>
                    <th scope="row">{tableStep || !Number.isInteger(r.x) ? capital(xWords(r.x)) : r.x}</th>
                    {r.cells.map((c, i) => {
                      if (!c) return <td key={i} />;
                      const v = c.lo === c.hi ? fmtValue(c.lo) : `${fmtValue(c.lo)} to ${fmtValue(c.hi)}`;
                      const word = c.out ? outWord(live[i], c) : "";
                      // Out of range says so in a word as well as the warn colour.
                      return word ? (
                        <td key={i} className="lc-hi">
                          {v} <span>{word}</span>
                        </td>
                      ) : (
                        <td key={i}>{v}</td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </div>
  );
}

/** "day 49 06:00" opens a sentence in the description, and starts a table row as "Day 49 06:00". */
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Which way a cell is out: over the ceiling, above or below the band. */
function outWord(s: Series, c: { lo: number; hi: number }): string {
  if (s.ceiling !== undefined && c.hi > s.ceiling && !(s.band && c.lo < s.band[0])) return "over";
  const high = !!s.band && c.hi > s.band[1];
  const low = !!s.band && c.lo < s.band[0];
  return high && low ? "outside" : high ? "high" : low ? "low" : "outside";
}

/** The legend the chart does not draw for itself, so it can sit in a title row. */
export function Legend({ series }: { series: Series[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {series
        .filter((s) => s.points.length)
        .map((s) => (
          <li key={s.name} className="flex items-center gap-1.5">
            <span className="chart inline-block h-2 w-5 rounded-sm" style={{ background: `var(--chart-${s.slot ?? "primary"})` }} aria-hidden="true" />
            {s.name}
          </li>
        ))}
      {/* Only what the chart draws: an empty chart draws no ceiling or target. */}
      {series.some((s) => s.ceiling !== undefined && s.points.length) && (
        <li className="flex items-center gap-1.5">
          <span className="chart inline-block h-0 w-5 border-t border-dashed" style={{ borderColor: "var(--chart-alert)" }} aria-hidden="true" />
          Ceiling
        </li>
      )}
      {series.some((s) => s.band && s.points.length) && (
        <li className="flex items-center gap-1.5">
          <span className="chart inline-block h-2.5 w-5 rounded-sm" style={{ background: "var(--chart-band-solid)" }} aria-hidden="true" />
          Target
        </li>
      )}
    </ul>
  );
}
