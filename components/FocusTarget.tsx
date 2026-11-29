"use client";

import { useEffect } from "react";

/**
 * Moves keyboard focus to the item a Show all link lands on, the #id in the
 * address. Next scrolls to the #id and leaves focus where it was. The longer
 * list no longer has the link that was pressed, so focus fell back to the top
 * of the page and a screen reader was told nothing.
 *
 *   {sp.all && <FocusTarget id="older" />}
 *
 * Focus goes to the item's heading, or to its first link when it has no
 * heading, so a screen reader reads the item's name. It acts only when the
 * item is on screen, so a Back to the page keeps its own place.
 */
export default function FocusTarget({ id }: { id: string }) {
  useEffect(() => {
    if (window.location.hash !== `#${id}`) return;
    const el = document.getElementById(id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom < 0 || r.top > window.innerHeight) return;
    const to = el.querySelector<HTMLElement>("h2, h3, a[href]") ?? el;
    if (!to.hasAttribute("tabindex") && to.tabIndex < 0) {
      // Focusable for this landing only, as a skip link's target is.
      to.setAttribute("tabindex", "-1");
      to.addEventListener("blur", () => to.removeAttribute("tabindex"), { once: true });
    }
    to.focus({ preventScroll: true });
  }, [id]);
  return null;
}
