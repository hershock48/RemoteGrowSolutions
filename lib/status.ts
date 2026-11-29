/**
 * The status colours, in one place. tailwind.config.ts reads them for the
 * ok, warn and miss tokens, components/StatusMark.tsx draws with them, and an
 * SVG that cannot take a Tailwind class (a gauge ring, the room drawing)
 * takes its hex from here, never a copy.
 *
 * Chosen on 2026-11-28 (FOUNDATION.md has the numbers). Before, warn was the
 * brand accent flare, and under red-green colour blindness ok and miss came
 * out the same colour. Now every pair of ok, warn, miss and flare is at
 * least 11 CIEDE2000 apart under normal, protan and deutan vision (Machado
 * 2009 and Vienot 1999 agree), and each reads at 4.5:1 or better as text on
 * every dark ground. Colour is still never the only signal: StatusMark gives
 * each tone its own shape.
 *
 *   ok     #75D1A3  inside the setpoint, done, approved     9.6:1 on ink-raised
 *   warn   #FFEF66  outside the setpoint, needs a look     15.0:1
 *   miss   #F36868  an entry that did not arrive            5.9:1
 *   stale  muted    a reading too old to count             6.6:1
 *   none   muted    nothing to judge (no run, no target)   6.6:1
 *
 * PRINT holds the same tones for paper: 5:1 or better on white, and each pair
 * at least 11 apart under the same three visions.
 */

export type Tone = "ok" | "warn" | "miss" | "stale" | "none";

export const STATUS_HEX: Record<Tone, string> = {
  ok: "#75D1A3",
  warn: "#FFEF66",
  miss: "#F36868",
  stale: "#A89C90",
  none: "#A89C90",
};

export const STATUS_PRINT_HEX: Record<Tone, string> = {
  ok: "#11795F",
  warn: "#8C6900",
  miss: "#B5244A",
  stale: "#5C4D40",
  none: "#5C4D40",
};
