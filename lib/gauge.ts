import type { Range } from "./types";

/**
 * The arithmetic of a reading's ring (components/Gauge.tsx), apart from
 * React so it can be tested: how much of the ring a value fills and in what
 * tone, and which way the run's values have gone.
 */

/**
 * How much of the ring a value fills, in which tone. The setpoint band sits in
 * the middle third, a ceiling's in the first two thirds. With no setpoint
 * there is no scale, so nothing is filled.
 */
export function gaugeState({ value, range, ceiling }: { value?: number; range?: Range; ceiling?: number }): { tone: "ok" | "warn" | "none" | "miss"; fill: number; band: [number, number] | null } {
  if (value === undefined || !Number.isFinite(value)) return { tone: "miss", fill: 0, band: range ? [1 / 3, 2 / 3] : ceiling !== undefined ? [0, 2 / 3] : null };
  const clamp = (f: number) => Math.max(0.03, Math.min(1, f));
  if (range) {
    const span = range[1] - range[0] || Math.abs(range[0]) || 1;
    return { tone: value >= range[0] && value <= range[1] ? "ok" : "warn", fill: clamp((value - (range[0] - span)) / (3 * span)), band: [1 / 3, 2 / 3] };
  }
  if (ceiling !== undefined && ceiling > 0) return { tone: value <= ceiling ? "ok" : "warn", fill: clamp(value / (ceiling * 1.5)), band: [0, 2 / 3] };
  return { tone: "none", fill: 0, band: null };
}

/**
 * Which way the run's values have gone, by the straight line through them.
 * A move of a tenth of the setpoint's width (or 5% of the value, with no
 * setpoint) is a direction; less is none.
 */
export function trendWord(values: number[], range?: Range, ceiling?: number): "rising" | "falling" | null {
  const n = values.length;
  if (n < 3) return null;
  const mx = (n - 1) / 2;
  const my = values.reduce((a, b) => a + b, 0) / n;
  let num = 0;
  let den = 0;
  values.forEach((y, i) => {
    num += (i - mx) * (y - my);
    den += (i - mx) ** 2;
  });
  const moved = (num / den) * (n - 1);
  const scale = range ? range[1] - range[0] : ceiling ? ceiling : Math.abs(my);
  const enough = (scale > 0 ? scale : 1) * (range || ceiling ? 0.1 : 0.05);
  return moved >= enough ? "rising" : moved <= -enough ? "falling" : null;
}
