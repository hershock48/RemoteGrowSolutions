import { gaugeState, trendWord } from "@/lib/gauge";
import { STATUS_HEX } from "@/lib/status";
import type { Range } from "@/lib/types";

/**
 * One reading as a ring, the way Aroya's room view shows a room at a glance
 * (Jake named their customer interface as the reference, 2026-11-16): the
 * number in the middle, its name above, its setpoint under it.
 *
 * What is ours and not theirs: the ring's COLOUR IS THE STATUS. Green inside
 * the room's own setpoint, yellow outside it, grey with no reading or with a
 * reading too old to count (lib/now.ts), which also prints its day. The faint
 * arc is the setpoint band, so how far a reading sits from its range can be
 * read from the ring before the number is.
 *
 * The scale puts the band in the middle third: a reading at the low setpoint
 * fills a third of the ring, at the high setpoint two thirds. A ceiling
 * (runoff EC) puts the band in the first two thirds. A reading with no
 * setpoint has no scale, so it draws no arc at all and says "No target": a
 * half ring for every such value claimed a position it did not have.
 *
 * `trend` (the run's latest values, oldest first) draws as a small line under
 * the setpoint, so a drift shows beside the ring that hints at it, and
 * `href` makes the whole ring a link to the reading's chart. Server-rendered SVG.
 */

const R = 30;
const C = 2 * Math.PI * R;

export type GaugeProps = {
  label: string;
  unit: string;
  value?: number;
  range?: Range;
  ceiling?: number;
  digits?: number;
  trend?: number[];
  href?: string;
  /** The reading's own day, printed under the ring when it is not the newest entry's: "Nov 26", or "Nov 17, 11 days ago". */
  from?: string;
  /** Too old to count (lib/now.ts): drawn grey, never inside or outside its setpoint. */
  stale?: boolean;
};

const STROKE = { ok: STATUS_HEX.ok, warn: STATUS_HEX.warn, none: "#A89C90", miss: "#5A4A3F", stale: STATUS_HEX.stale } as const;

export default function Gauge(p: GaugeProps) {
  const judged = gaugeState(p);
  const stale = p.stale && p.value !== undefined;
  const { fill, band } = judged;
  const tone = stale ? "stale" : judged.tone;
  const shown = p.value === undefined ? "" : p.digits !== undefined ? p.value.toFixed(p.digits) : Math.abs(p.value) >= 100 ? Math.round(p.value).toLocaleString("en-US") : String(Math.round(p.value * 10) / 10);
  const target = p.range ? `${p.range[0]} to ${p.range[1]}` : p.ceiling !== undefined ? `under ${p.ceiling}` : null;
  const state = tone === "stale" ? "too old to count" : tone === "ok" ? "inside its setpoint" : tone === "warn" ? "outside its setpoint" : tone === "miss" ? "no reading" : "no target";
  const trend = p.trend && p.trend.length >= 3 ? p.trend : null;
  const way = trend ? trendWord(trend, p.range, p.ceiling) : null;
  // With no reading there is no state to name, only the setpoint it would be judged by.
  const words = `${p.label}: ${p.value === undefined ? `no reading${target ? `, setpoint ${target}` : ""}` : `${shown} ${p.unit}${p.from ? `, from ${p.from}` : ""}, ${state}${target ? ` (${target})` : ""}`}${way ? `, ${way}` : ""}`;
  const body = (
    <>
      <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted" aria-hidden={p.href ? true : undefined}>
        {p.label}
      </p>
      <svg viewBox="0 0 80 80" className="mt-1.5 h-[84px] w-[84px] sm:h-24 sm:w-24" role={p.href ? undefined : "img"} aria-label={p.href ? undefined : words} aria-hidden={p.href ? true : undefined}>
        <g transform="rotate(-90 40 40)" fill="none" strokeWidth={6}>
          <circle cx={40} cy={40} r={R} stroke="#241b17" />
          {band && <circle cx={40} cy={40} r={R} stroke={STATUS_HEX.ok} strokeOpacity={0.22} strokeDasharray={`${((band[1] - band[0]) * C).toFixed(1)} ${C.toFixed(1)}`} strokeDashoffset={(-band[0] * C).toFixed(1)} />}
          {fill > 0 && <circle cx={40} cy={40} r={R} stroke={STROKE[tone]} strokeLinecap="round" strokeDasharray={`${(fill * C).toFixed(1)} ${C.toFixed(1)}`} />}
        </g>
        <text x={40} y={p.value === undefined ? 44 : 42} textAnchor="middle" fontSize={p.value === undefined ? 9 : shown.length > 4 ? 14 : 17} fontWeight={700} fill={p.value === undefined || stale ? "#A89C90" : "#F7F3EC"} fontFamily="var(--font-display)">
          {p.value === undefined ? "No reading" : shown}
        </text>
        {p.value !== undefined && (
          <text x={40} y={54} textAnchor="middle" fontSize={8} fill="#A89C90">
            {p.unit}
          </text>
        )}
      </svg>
      <p className="mt-1 text-[11px] leading-tight text-muted" aria-hidden={p.href ? true : undefined}>
        {target ? target : "No target"}
      </p>
      {p.from && (
        <p className={`mt-0.5 text-[11px] leading-tight ${stale ? "font-semibold text-muted" : "text-muted"}`} aria-hidden="true">
          {p.from}
        </p>
      )}
      {trend && <Spark values={trend} />}
    </>
  );
  if (!p.href) return <div className="flex flex-col items-center text-center">{body}</div>;
  return (
    <a href={p.href} aria-label={`${words}. Open its chart.`} className="-m-1.5 flex flex-col items-center rounded-lg p-1.5 text-center hover:bg-ink-raised/70">
      {body}
    </a>
  );
}

/** The run's latest values as a small muted line, the newest marked. Never a status colour. */
function Spark({ values }: { values: number[] }) {
  const W = 64;
  const H = 16;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const pts = values.map((v, i) => [1.5 + (i / (values.length - 1)) * (W - 3), H - 1.5 - ((v - lo) / span) * (H - 3)] as const);
  const [lx, ly] = pts[pts.length - 1];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="mt-1.5 text-muted" aria-hidden="true" focusable="false">
      <polyline points={pts.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")} fill="none" stroke="currentColor" strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" opacity={0.8} />
      <circle cx={lx.toFixed(1)} cy={ly.toFixed(1)} r={1.8} fill="currentColor" />
    </svg>
  );
}
