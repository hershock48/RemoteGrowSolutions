"use client";

import { useEffect, useRef } from "react";

/**
 * One look for every line that says what just happened: saved, refused, or
 * worth knowing.
 *
 *   <Notice tone="ok" className="mt-3">Added to Wed, Dec 2.</Notice>
 *   <Notice tone="error" className="mt-3">A room needs a name.</Notice>
 *   <Notice tone="info">Entries from earlier runs are kept with their run.</Notice>
 *
 * ok and info are role=status, error is role=alert. When it first appears
 * off screen it scrolls itself into view, and an error also takes focus
 * (tabIndex -1), so a keyboard or screen-reader user lands on it rather than
 * at the top of a long page. Each tone has its own mark (a tick, a bang, an
 * i), so the tone does not rest on the border colour. No margin of its own:
 * pass it in className. Children can hold links and buttons.
 */

export type NoticeTone = "ok" | "error" | "info";

const BORDER: Record<NoticeTone, string> = { ok: "border-ok/50", error: "border-alert/70", info: "border-line" };
const MARK: Record<NoticeTone, string> = { ok: "text-ok", error: "text-alert", info: "text-muted" };

export default function Notice({ tone = "ok", className = "", children }: { tone?: NoticeTone; className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    // A frame later, so a landing on #section has been scrolled first.
    const frame = requestAnimationFrame(() => {
      const r = el.getBoundingClientRect();
      // An error that has taken focus keeps the view: a line that appears
      // after it (KeepTyped's "back in the form") must not scroll it away.
      const errorHeld = tone !== "error" && document.activeElement?.getAttribute("role") === "alert";
      if (!errorHeld && (r.top < 0 || r.bottom > window.innerHeight)) {
        const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "center", behavior: still ? "auto" : "smooth" });
      }
      if (tone === "error") el.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
    // On first render only: a notice that stays on screen does not pull the page back to itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- see the line above
  }, []);

  return (
    <div
      ref={ref}
      role={tone === "error" ? "alert" : "status"}
      tabIndex={tone === "error" ? -1 : undefined}
      className={`flex scroll-my-24 items-start gap-2.5 rounded-lg border bg-ink-panel px-4 py-3 text-sm text-bone ${BORDER[tone]} ${className}`}
    >
      {/* Coloured through an HTML span so a contrast theme can force it (see StatusMark). */}
      <span className={`mt-px inline-flex shrink-0 ${MARK[tone]}`} aria-hidden="true">
        <svg viewBox="0 0 16 16" width="16" height="16" focusable="false">
          <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {tone === "ok" && <path d="M4.8 8.3 7 10.4 11.2 5.8" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />}
          {tone === "error" && <path d="M8 4.2v4.6M8 11.3v.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
          {tone === "info" && <path d="M8 7.2v4.4M8 4.6v.2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />}
        </svg>
      </span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
