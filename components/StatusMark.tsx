import { STATUS_HEX, STATUS_PRINT_HEX, type Tone } from "@/lib/status";

export type { Tone };
export { STATUS_HEX, STATUS_PRINT_HEX };

/**
 * A status drawn as a shape as well as a colour, with words for a screen
 * reader, so a state never rests on colour alone (WCAG 1.4.1) and still
 * shows in a Windows contrast theme, where every colour becomes the text
 * colour and only the shape is left.
 *
 *   ok     filled circle     in range, done
 *   warn   filled triangle   outside a setpoint
 *   miss   hollow square     an entry that did not arrive
 *   stale  hollow circle     a reading too old to count
 *   none   short bar         nothing to judge: no run, no target
 *
 *   <StatusMark tone="warn" label="Outside the setpoint" />
 *   <StatusMark tone="ok" label="In range" showLabel />
 *
 * The label is visible text with showLabel and screen-reader text without
 * it. Pass an empty label only when the words beside the mark already say
 * the state. Colours come from lib/status.ts through TONE_TEXT; use those for
 * words in a status colour too, and STATUS_HEX where only a hex will do (an
 * SVG attribute). Works in server and client components.
 */

/** The text colour class for each tone. Marks draw in currentColor, so this colours them. */
export const TONE_TEXT: Record<Tone, string> = {
  ok: "text-ok",
  warn: "text-warn",
  miss: "text-miss",
  stale: "text-muted",
  none: "text-muted",
};

const SHAPES: Record<Tone, React.ReactNode> = {
  ok: <circle cx="6" cy="6" r="5" fill="currentColor" />,
  warn: <path d="M6 1.4 11 10.4H1Z" fill="currentColor" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />,
  miss: <rect x="1.75" y="1.75" width="8.5" height="8.5" rx="0.75" fill="none" stroke="currentColor" strokeWidth="2" />,
  stale: <circle cx="6" cy="6" r="4.1" fill="none" stroke="currentColor" strokeWidth="1.8" />,
  none: <rect x="1.5" y="5" width="9" height="2" rx="1" fill="currentColor" />,
};

export default function StatusMark({
  tone,
  label,
  showLabel = false,
  size = 12,
  className = "",
}: {
  tone: Tone;
  label: string;
  showLabel?: boolean;
  /** Pixels. 12 sits on a line of 13 to 15px text. */
  size?: number;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} data-tone={tone}>
      {/* The colour sits on an HTML span, not on the <svg>: a contrast theme
          forces a span's colour, and the drawing inherits it. Set on the
          <svg> itself, Chromium keeps the status colour on the theme's ground. */}
      <span className={`inline-flex shrink-0 ${TONE_TEXT[tone]}`} aria-hidden="true">
        <svg viewBox="0 0 12 12" width={size} height={size} focusable="false">
          {SHAPES[tone]}
        </svg>
      </span>
      {label && <span className={showLabel ? undefined : "sr-only"}>{label}</span>}
    </span>
  );
}
