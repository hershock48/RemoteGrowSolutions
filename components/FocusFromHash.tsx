"use client";

import { useEffect } from "react";

/**
 * A tick box's form lands back on its own page at an address that names the
 * box (#tick-pitchers-2026-11-27). The page is drawn anew after the save, so
 * the box the grower pressed is a new element and focus fell to the top of
 * the page: a keyboard user tabbed through the whole week again after every
 * tick (review, 2026-11-28). This puts focus back on the box the address
 * names. The router has already scrolled to it.
 */
export default function FocusFromHash() {
  useEffect(() => {
    let id = "";
    try {
      id = decodeURIComponent(location.hash.slice(1));
    } catch {
      return;
    }
    const el = id ? document.getElementById(id) : null;
    // Only a button, and only when nothing else has focus, so a later tap or a typed box is never taken over.
    if (el instanceof HTMLButtonElement && (document.activeElement === null || document.activeElement === document.body)) el.focus({ preventScroll: true });
  }, []);
  return null;
}
