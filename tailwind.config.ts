import type { Config } from "tailwindcss";
import { STATUS_HEX } from "./lib/status";

/**
 * Tokens inherited from the MI Gas build (migas/tailwind.config.ts), where
 * every value was read off the owner's own logo and measured for contrast.
 * Remote Grow Solutions is his product too, and until it has a mark of its own
 * it wears his: ink grounds, bone text, ember fills, flare for small accents.
 * The contrast table in that file holds here unchanged.
 *
 * Three additions for a tool rather than a brochure: `ok`, `warn` and `miss`
 * for the severities the dashboard colours. They come from lib/status.ts,
 * which has the measurements. Until 2026-11-28 warn was flare and miss was
 * alert; status now has colours of its own, so the brand accent means only
 * the brand and a colour-blind grower can tell ok from miss.
 *
 *   ok   #75D1A3   9.6:1 on ink-raised   on-target rooms, approved reports
 *   warn #FFEF66  15.0:1                 outside a setpoint
 *   miss #F36868   5.9:1                 missing submissions
 *
 * Nothing else in the app writes a colour.
 */
const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: "#060403", panel: "#151010", raised: "#1E1715" },
        line: "#332621",
        edge: "#77604F",
        bone: "#F7F3EC",
        muted: "#A89C90",
        ember: { DEFAULT: "#D95E27", hot: "#F0722C", deep: "#8E2C11", core: "#5E1B0A" },
        flare: "#F5A83C",
        hot: "#FFEFA8",
        alert: "#FF9E8C",
        ok: STATUS_HEX.ok,
        warn: STATUS_HEX.warn,
        miss: STATUS_HEX.miss,
      },
      fontFamily: {
        display: ["var(--font-display)", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      maxWidth: { content: "1180px" },
      borderRadius: { xl2: "18px" },
    },
  },
  plugins: [],
};
export default config;
