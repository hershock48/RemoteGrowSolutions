"use client";

import { useEffect, useState } from "react";

/**
 * Opens the browser's print dialog, where "Save as PDF" is one of the
 * printers. It needs a script to work, so until the page's script has run it
 * holds its place unseen and out of reach: with scripts off there is no dead
 * button, and the browser's own Print still prints the page as cleanly.
 *
 * `href` is for a list that shows only its newest few (call notes): the
 * button opens the whole list there, and that page prints itself on arrival
 * (PrintOnArrival below), so the sheet holds every item.
 */
export default function PrintButton({ className = "btn-ghost", children = "Print or save as PDF", href }: { className?: string; children?: React.ReactNode; href?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <button
      type="button"
      className={`no-print ${className} ${ready ? "" : "invisible"}`}
      aria-hidden={ready ? undefined : true}
      tabIndex={ready ? undefined : -1}
      onClick={() => (href ? window.location.assign(href) : window.print())}
    >
      {children}
    </button>
  );
}

/**
 * Prints the page once it has loaded, for an address that asks for it with
 * print=1, then takes print=1 off the address so a reload or Back does not
 * print again.
 */
export function PrintOnArrival() {
  useEffect(() => {
    const u = new URL(window.location.href);
    if (u.searchParams.get("print") !== "1") return;
    u.searchParams.delete("print");
    window.history.replaceState(null, "", `${u.pathname}${u.search}${u.hash}`);
    const go = () => window.print();
    if (document.readyState === "complete") go();
    else window.addEventListener("load", go, { once: true });
  }, []);
  return null;
}
