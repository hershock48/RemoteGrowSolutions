"use client";

import { useEffect, useState } from "react";

/**
 * Opens the browser's print dialog, where "Save as PDF" is one of the
 * printers. It needs a script to work, so until the page's script has run it
 * holds its place unseen and out of reach: with scripts off there is no dead
 * button, and the browser's own Print still prints the page as cleanly.
 */
export default function PrintButton({ className = "btn-ghost", children = "Print or save as PDF" }: { className?: string; children?: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return (
    <button
      type="button"
      className={`no-print ${className} ${ready ? "" : "invisible"}`}
      aria-hidden={ready ? undefined : true}
      tabIndex={ready ? undefined : -1}
      onClick={() => window.print()}
    >
      {children}
    </button>
  );
}
