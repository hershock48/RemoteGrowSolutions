"use client";

import { useEffect } from "react";

/**
 * Writes the real heights of the signed-in header and the grower's
 * open-today line to `--shell-header` and `--open-today` on <html>. The
 * scroll padding in app/globals.css reads them, so a focused box or a
 * #section never lands under either. Until this runs, globals.css holds
 * values close to the drawn ones. Rendered by components/Shell.
 *
 * Chrome scrolls a writing box that takes focus only far enough to show its
 * caret, so Tab could leave most of a box under the line or the header. Such
 * a box is brought into view whole, and the scroll padding keeps it clear of
 * both. Only for the keyboard: a box that was tapped is already where the
 * finger is.
 */
export default function ShellInsets() {
  useEffect(() => {
    const root = document.documentElement;
    const parts: [string, Element | null][] = [
      ["--shell-header", document.querySelector("header[data-shell]")],
      ["--open-today", document.querySelector("aside[data-open-today]")],
    ];
    const set = () => {
      for (const [name, el] of parts) {
        if (el) root.style.setProperty(name, `${Math.ceil(el.getBoundingClientRect().height)}px`);
        else root.style.removeProperty(name);
      }
    };
    set();
    const ro = new ResizeObserver(set);
    for (const [, el] of parts) if (el) ro.observe(el);
    let pointer = false;
    const onPointer = () => {
      pointer = true;
    };
    const onKey = () => {
      pointer = false;
    };
    const onFocus = (e: FocusEvent) => {
      if (e.target instanceof HTMLTextAreaElement && !pointer) e.target.scrollIntoView({ block: "nearest" });
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("focusin", onFocus);
    return () => {
      ro.disconnect();
      for (const [name] of parts) root.style.removeProperty(name);
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("focusin", onFocus);
    };
  }, []);
  return null;
}
