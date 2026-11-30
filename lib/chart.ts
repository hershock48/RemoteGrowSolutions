/**
 * Chart arithmetic, pure. Domains, nice ticks and pixel scales for the SVG
 * line chart in components/LineChart.tsx. Kept out of the component so the
 * numbers can be tested without rendering anything.
 */

export type Pt = { x: number; y: number };
export type Series = {
  name: string;
  points: Pt[];
  /** "primary" | "secondary" | "third" | "fourth": which palette slot draws it. */
  slot?: "primary" | "secondary" | "third" | "fourth";
  /** Points outside this band are drawn as alert dots. */
  band?: [number, number];
  /** Points above this value are drawn as alert dots. */
  ceiling?: number;
  dots?: boolean;
  /**
   * The smallest y range worth drawing, in the series' own unit (2 °F, 100
   * ppm). Readings closer than this are drawn as the near-flat line they are,
   * instead of noise blown up to the full height.
   */
  minSpan?: number;
};

export type Domain = [number, number];

/** A step of 1, 2 or 5 times a power of ten that yields about `want` ticks. */
export function niceStep(range: number, want = 4): number {
  if (!(range > 0)) return 1;
  const raw = range / want;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const r = raw / mag;
  const m = r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10;
  return m * mag;
}

export function ticks([lo, hi]: Domain, want = 4): number[] {
  const step = niceStep(hi - lo, want);
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-9; v += step) out.push(round(v));
  return out;
}

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/**
 * The y domain: every value plus the band and ceiling, padded, floored at
 * zero when nothing is negative. A range narrower than the series' minSpan is
 * widened to it around its middle; with no minSpan, a flat line gets 5% of
 * its value either side, so 1100 ppm every day is not drawn as 1099 to 1101.
 */
export function yDomain(series: Series[], extra: number[] = [], pad = 0.12): Domain {
  const ys = series.flatMap((s) => s.points.map((p) => p.y)).concat(extra, ...series.map((s) => (s.band ? s.band : [])), ...series.map((s) => (s.ceiling !== undefined ? [s.ceiling] : [])));
  if (!ys.length) return [0, 1];
  let lo = Math.min(...ys);
  let hi = Math.max(...ys);
  const want = Math.max(0, ...series.map((s) => s.minSpan ?? 0));
  if (hi - lo < want) {
    const mid = (hi + lo) / 2;
    lo = mid - want / 2;
    hi = mid + want / 2;
  } else if (hi === lo) {
    const d = lo === 0 ? 1 : Math.abs(lo) * 0.05;
    lo -= d;
    hi += d;
  }
  const span = hi - lo;
  lo -= span * pad;
  hi += span * pad;
  if (lo < 0 && Math.min(...ys) >= 0) {
    lo = 0;
    // Widened around a value near zero: keep the whole minSpan above zero.
    hi = Math.max(hi, want * (1 + pad));
  }
  return [lo, hi];
}

export function xDomain(series: Series[], extra: number[] = []): Domain {
  const xs = series.flatMap((s) => s.points.map((p) => p.x)).concat(extra);
  if (!xs.length) return [0, 1];
  const lo = Math.min(...xs);
  const hi = Math.max(...xs);
  return hi === lo ? [lo - 1, hi + 1] : [lo, hi];
}

export type Scale = (v: number) => number;

export function scale([lo, hi]: Domain, [a, b]: [number, number]): Scale {
  const k = (b - a) / (hi - lo || 1);
  return (v) => a + (v - lo) * k;
}

/**
 * A line through the points, in whole units of the plot (the chart's plot is
 * 1000 units each way, so a unit is a tenth of a percent). After the first
 * point each step is written relative to the one before ("l3-12"), from
 * rounded positions, so the error never adds up. A 700-point export draws
 * in about 4 KB where it took 9 KB.
 */
export function pathOf(pts: Pt[], sx: Scale, sy: Scale): string {
  let out = "";
  let px = 0;
  let py = 0;
  pts.forEach((p, i) => {
    const x = Math.round(sx(p.x));
    const y = Math.round(sy(p.y));
    out += i === 0 ? `M${x} ${y}` : `l${x - px}${y - py < 0 ? "" : " "}${y - py}`;
    px = x;
    py = y;
  });
  return out;
}

/**
 * Dots as one path: a very short stroke at each point, which a round cap
 * draws as a circle. One element for a whole series instead of one per
 * reading, each with its own style, which is what made the run page heavy.
 */
export const dotsOf = (pts: Pt[], sx: Scale, sy: Scale): string => pts.map((p) => `M${Math.round(sx(p.x))} ${Math.round(sy(p.y))}h0.1`).join("");

export function isOutside(s: Series, p: Pt): boolean {
  if (s.band && (p.y < s.band[0] || p.y > s.band[1])) return true;
  if (s.ceiling !== undefined && p.y > s.ceiling) return true;
  return false;
}

/**
 * A tick label. With the step between ticks, it carries exactly the decimals
 * the step needs (0.5 apart reads 3.5, 4.0, 4.5), so no two ticks print the
 * same. Without a step, the old rounding.
 */
export function fmtTick(v: number, step?: number): string {
  if (step === undefined || !(step > 0)) return Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10);
  // Capped at 3 decimals, a 0.0005 step printed 0.011 twice.
  const d = Math.min(8, Math.max(0, -Math.floor(Math.log10(step) + 1e-9)));
  const s = (Math.abs(v) < step * 1e-6 ? 0 : v).toFixed(d);
  return s === "-0" ? "0" : s;
}

/** A reading as people write it: whole numbers past 100, otherwise up to two decimals. */
export const fmtValue = (v: number): string => (Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));

/**
 * Fewer points with the same shape: the lowest and highest point of every
 * bucket along x, in x order, so a short spike survives. Only for lines
 * without dots: a dot is an entered reading and is never dropped.
 */
export function thin(pts: Pt[], buckets: number): Pt[] {
  if (buckets < 1 || pts.length <= buckets * 2) return pts;
  const x0 = pts[0].x;
  const w = (pts[pts.length - 1].x - x0) / buckets;
  if (!(w > 0)) return pts;
  const out: Pt[] = [];
  let i = 0;
  while (i < pts.length) {
    const b = Math.min(buckets - 1, Math.floor((pts[i].x - x0) / w));
    let lo = i;
    let hi = i;
    let j = i;
    for (; j < pts.length && Math.min(buckets - 1, Math.floor((pts[j].x - x0) / w)) === b; j++) {
      if (pts[j].y < pts[lo].y) lo = j;
      if (pts[j].y > pts[hi].y) hi = j;
    }
    out.push(pts[Math.min(lo, hi)]);
    if (hi !== lo) out.push(pts[Math.max(lo, hi)]);
    i = j;
  }
  return out;
}

/**
 * An x tick with its own label: clock times on a sensor export. `level` is
 * the narrowest chart it is shown on, so labels never touch: 0 (or none) on
 * every chart, 1 from a 400px chart up, 2 from 600px, 3 from 850px
 * (container queries on .lc in globals.css).
 */
export type XTick = { at: number; label: string; level?: 0 | 1 | 2 | 3 };

/**
 * How many label gaps a span holds before the labels come within 6px: on a
 * 320px phone (about 208px of plot), from a 400px chart (355px), from 600px
 * (550px). A label is up to 41px ("Day 49", "Nov 14"; "06:00" is 34px), and
 * the first is drawn inward from its tick, so it reaches 41px toward its
 * neighbour: a gap needs about 66px. From 850px the plot holds the 12 gaps of
 * the finest step.
 */
const ROOM = [3.1, 5.4, 8.3];

/** The narrowest chart that has room for ticks `step` apart across `span`. */
export const levelFor = (span: number, step: number): 0 | 1 | 2 | 3 => {
  const gaps = span / step;
  return gaps <= ROOM[0] ? 0 : gaps <= ROOM[1] ? 1 : gaps <= ROOM[2] ? 2 : 3;
};

/**
 * Levels for evenly spaced ticks `step` apart across `span`: every tick on a
 * wide chart, every other one, then every fourth, as the chart narrows.
 */
export function spaced<T extends { at: number; label: string }>(ts: T[], span: number, step: number): (T & { level: 0 | 1 | 2 | 3 })[] {
  return ts.map((t, i) => ({ ...t, level: levelFor(span, (i % 4 === 0 ? 4 : i % 2 === 0 ? 2 : 1) * step) }));
}

/**
 * Ticks for a chart drawn by date, on whole days: every day up to 12 days,
 * then weeks, then fortnights and months of four weeks, so a wide chart
 * shows at most 13 labels and a phone every second or fourth of them.
 */
export function dateTicks([lo, hi]: Domain, dayLabel: (d: number) => string): XTick[] {
  const span = hi - lo;
  // Plus 0, so a window that starts on its first day is 0 and never -0.
  const first = Math.ceil(lo - 1e-9) + 0;
  if (!(span > 0)) return [{ at: first, label: dayLabel(first) }];
  const step = [1, 7, 14, 28].find((s) => span / s <= 12) ?? 28;
  const days: { at: number; label: string }[] = [];
  for (let d = first; d <= hi + 1e-9; d += step) days.push({ at: d, label: dayLabel(d) });
  return spaced(days, span, step);
}

/** A fractional day to the nearest minute: its whole day and its clock. 23:59:59.9 is the next day's 00:00. */
const atMinute = (x: number): [number, string] => {
  const all = Math.round(x * 1440);
  const m = ((all % 1440) + 1440) % 1440;
  return [Math.floor(all / 1440), `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`];
};
const hhmm = (x: number) => atMinute(x)[1];

/** "day 50 06:15": a fractional day said as the day and its clock. */
export const clockWords = (dayLabel: (d: number) => string): XWords => (x) => {
  const [d, clock] = atMinute(x);
  return `${dayLabel(d)} ${clock}`;
};

/**
 * The clock steps, in minutes: [the finest, a coarser one, the coarsest].
 * Each row takes spans of up to 12 of its finest step, so a wide chart shows
 * at most 13 labels. A tick on a coarser step is shown on a narrower chart.
 */
const CLOCK_STEPS: [number, number, number][] = [
  [5, 15, 30],
  [15, 30, 60],
  [30, 60, 120],
  [60, 120, 360],
  [180, 360, 720],
  [360, 720, 1440],
];

/**
 * Ticks for a few days of readings, where whole days alone gave one label
 * across a 24-hour export. From every 5 minutes for an hour's export to
 * every 6 hours for three days, then every day up to eight. Midnight is
 * labelled with the day, the rest with the clock. Each tick carries the
 * narrowest chart with room for it (levelFor): a 1.5-day export shows every
 * 3 hours on a laptop, every 6 on a tablet and every 12 on a phone. With no
 * step inside a very short export, its first and last reading are
 * labelled. Past eight days, undefined: the chart's own whole days.
 */
export function clockTicks([lo, hi]: Domain, dayLabel: (d: number) => string): XTick[] | undefined {
  const span = hi - lo;
  if (!(span > 0) || span > 8) return undefined;
  const out: XTick[] = [];
  const steps = CLOCK_STEPS.find(([s]) => span * 1440 <= s * 12 + 1e-6);
  if (steps) {
    // In whole minutes, so every tick sits exactly on its steps.
    const [fine, mid, wide] = steps;
    for (let m = Math.ceil((lo * 1440) / fine - 1e-6) * fine; m <= hi * 1440 + 1e-6; m += fine) {
      const on = m % wide === 0 ? wide : m % mid === 0 ? mid : fine;
      out.push({ at: m / 1440, label: m % 1440 === 0 ? dayLabel(m / 1440) : hhmm(m / 1440), level: levelFor(span * 1440, on) });
    }
  } else {
    const days: { at: number; label: string }[] = [];
    for (let d = Math.ceil(lo - 1e-9); d <= hi + 1e-9; d++) days.push({ at: d, label: dayLabel(d) });
    out.push(...spaced(days, span, 1));
  }
  if (out.length >= 2) return out;
  const ends = [{ at: lo, label: hhmm(lo) }, { at: hi, label: hhmm(hi) }];
  return ends[0].label === ends[1].label ? ends.slice(0, 1) : ends;
}

/**
 * The room's nights across a range of fractional days (the fraction is the
 * clock), from its lights-on and lights-off minutes: lights on at 06:00 and
 * off at 18:00 is dark from 18:00 to 06:00 the next morning. Dryback is read
 * across the night, so a sensor export shades it.
 */
export function darkSpans([lo, hi]: Domain, onMin: number, offMin: number): [number, number][] {
  if (onMin === offMin || !(hi > lo)) return [];
  const len = (((onMin - offMin) % 1440) + 1440) % 1440 / 1440;
  const out: [number, number][] = [];
  for (let d = Math.floor(lo) - 1; d <= Math.ceil(hi); d++) {
    const a = Math.max(lo, d + offMin / 1440);
    const b = Math.min(hi, d + offMin / 1440 + len);
    if (b > a) out.push([round(a), round(b)]);
  }
  return out;
}

/** The table's grouping for a sensor export: by the hour up to two days, then 3 hours, 6 hours, a day, a week. */
export const tableStepFor = (spanDays: number): number => (spanDays <= 2 ? 1 / 24 : spanDays <= 4 ? 1 / 8 : spanDays <= 8 ? 1 / 4 : spanDays <= 62 ? 1 : 7);

/* ------------------------------ the chart in words ------------------------------ */

/** How an x value is said: "day 12" by default. */
export type XWords = (x: number) => string;
export const dayWords: XWords = (x) => `day ${Number.isInteger(x) ? x : Math.round(x * 100) / 100}`;

/**
 * One sentence per series, for the chart's accessible name: how many
 * readings and over which days, the lowest and highest, the latest, and how
 * many sit outside the target or over the ceiling.
 *   "Runoff EC: 15 readings from day 31 to day 52, 3.6 to 4.4, latest 4.1 on day 52, 3 over the 4.5 ceiling."
 */
export function describe(series: Series[], xw: XWords = dayWords, unit = ""): string {
  const u = unit ? ` ${unit}` : "";
  return series
    .filter((s) => s.points.length)
    .map((s) => {
      const pts = [...s.points].sort((a, b) => a.x - b.x);
      const ys = pts.map((p) => p.y);
      const last = pts[pts.length - 1];
      const n = pts.length;
      const parts: string[] = [];
      if (n === 1) parts.push(`1 reading, ${fmtValue(last.y)}${u} on ${xw(last.x)}`);
      else {
        parts.push(`${n} readings from ${xw(pts[0].x)} to ${xw(last.x)}`);
        const lo = Math.min(...ys);
        const hi = Math.max(...ys);
        parts.push(lo === hi ? `all ${fmtValue(lo)}${u}` : `${fmtValue(lo)} to ${fmtValue(hi)}${u}`);
        parts.push(`latest ${fmtValue(last.y)}`);
      }
      const out = pts.filter((p) => isOutside(s, p)).length;
      if (s.ceiling !== undefined && !s.band) parts.push(out ? `${out} over the ${fmtValue(s.ceiling)} ceiling` : `none over the ${fmtValue(s.ceiling)} ceiling`);
      else if (s.band) parts.push(out ? `${out} outside the ${fmtValue(s.band[0])} to ${fmtValue(s.band[1])} target` : `all inside the ${fmtValue(s.band[0])} to ${fmtValue(s.band[1])} target`);
      return `${s.name}: ${parts.join(", ")}.`;
    })
    .join(" ");
}

export type Cell = { lo: number; hi: number; out: boolean } | null;
export type Row = { x: number; cells: Cell[] };

/**
 * The numbers behind a chart, one row per x, one cell per series, in x
 * order. A long line (a sensor export) is grouped into `step`-wide spans of
 * x, each cell holding the span's lowest and highest reading, so a week of
 * readings is a table of days, not of 700 rows.
 */
export function tableOf(series: Series[], step?: number): Row[] {
  const live = series.filter((s) => s.points.length);
  const key = (x: number) => (step ? Math.floor(x / step + 1e-9) * step : x);
  const rows = new Map<number, Cell[]>();
  live.forEach((s, i) => {
    for (const p of s.points) {
      const k = round(key(p.x));
      let cells = rows.get(k);
      if (!cells) rows.set(k, (cells = live.map(() => null)));
      const c = cells[i];
      const out = isOutside(s, p);
      cells[i] = c ? { lo: Math.min(c.lo, p.y), hi: Math.max(c.hi, p.y), out: c.out || out } : { lo: p.y, hi: p.y, out };
    }
  });
  return [...rows.entries()].sort((a, b) => a[0] - b[0]).map(([x, cells]) => ({ x, cells }));
}
