"use client";

import { useEffect, useRef } from "react";

/**
 * A row that scrolls sideways and says so: while something is hidden past an
 * edge, that edge fades out (`.scroll-cue` in app/globals.css), so a clipped
 * item reads as more to come. A row that fits draws no fade, so the last item
 * is never dimmed for nothing. Before the script runs the row is a plain
 * scroller.
 *
 * Chrome leaves a link that Tab lands on where it is when part of it shows,
 * so the row brings it fully into view itself, clear of the fade
 * (scroll-padding-inline on .scroll-cue).
 */
export default function ScrollCue({ className = "", children }: { className?: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const mark = () => {
      const max = el.scrollWidth - el.clientWidth;
      const at = Math.abs(el.scrollLeft);
      const more = max <= 1 ? "" : at <= 1 ? "end" : at >= max - 1 ? "start" : "both";
      if (more) el.dataset.more = more;
      else delete el.dataset.more;
    };
    const show = (e: FocusEvent) => {
      if (e.target instanceof Element && e.target !== el) e.target.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    mark();
    el.addEventListener("scroll", mark, { passive: true });
    el.addEventListener("focusin", show);
    const ro = new ResizeObserver(mark);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", mark);
      el.removeEventListener("focusin", show);
      ro.disconnect();
    };
  }, []);
  return (
    <div ref={ref} className={`scroll-cue ${className}`}>
      {children}
    </div>
  );
}
