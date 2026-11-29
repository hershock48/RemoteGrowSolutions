"use client";

import { useEffect } from "react";

/**
 * Writing boxes grow with their text through `field-sizing: content`
 * (app/globals.css). A browser without it gets the same from here: every
 * `textarea.field` is sized to its text when the page is drawn and as it is
 * typed in, between the height the page asks for and the 70vh cap. Where the
 * browser has field-sizing this does nothing. Rendered once, in app/layout.tsx.
 */
export default function GrowText() {
  useEffect(() => {
    if (typeof CSS !== "undefined" && CSS.supports("field-sizing", "content")) return;
    const fit = (t: HTMLTextAreaElement) => {
      t.style.height = "auto";
      const edge = t.offsetHeight - t.clientHeight;
      t.style.height = `${t.scrollHeight + edge}px`;
    };
    // Measuring drops a box to its smallest for a moment. At the foot of a
    // page that shortens the page under the reader and the browser scrolls up
    // to match, so the scroll is put back before anything is drawn. A box
    // that is not drawn (a closed section) has nothing to measure.
    const fitStill = (boxes: Iterable<HTMLTextAreaElement>) => {
      const page = document.scrollingElement;
      const y = page?.scrollTop ?? 0;
      for (const t of boxes) if (t.isConnected && t.getClientRects().length) fit(t);
      if (page && page.scrollTop !== y) page.scrollTop = y;
    };
    // Typing, and forms put back by KeepTyped, which fires input as typing does.
    const onInput = (e: Event) => {
      if (e.target instanceof HTMLTextAreaElement && e.target.classList.contains("field")) fitStill([e.target]);
    };
    fitStill(document.querySelectorAll<HTMLTextAreaElement>("textarea.field"));
    document.addEventListener("input", onInput);
    // Boxes drawn later (a page opened from a link) and boxes whose text React
    // replaced. Typing in a box React drew rewrites its text node on every key,
    // so only the boxes a change touched are measured, never every box on the page.
    const due = new Set<HTMLTextAreaElement>();
    let queued = 0;
    const mo = new MutationObserver((records) => {
      for (const r of records) {
        if (r.target instanceof HTMLTextAreaElement) {
          if (r.target.classList.contains("field")) due.add(r.target);
          continue;
        }
        for (const n of r.addedNodes) {
          if (!(n instanceof Element)) continue;
          if (n instanceof HTMLTextAreaElement && n.classList.contains("field")) due.add(n);
          else n.querySelectorAll<HTMLTextAreaElement>("textarea.field").forEach((t) => due.add(t));
        }
      }
      if (due.size && !queued)
        queued = requestAnimationFrame(() => {
          queued = 0;
          const boxes = [...due];
          due.clear();
          fitStill(boxes);
        });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("input", onInput);
      mo.disconnect();
      cancelAnimationFrame(queued);
    };
  }, []);
  return null;
}
