"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * A thin line along the top of the screen while the next page is on its way,
 * so a tap on a link shows at once that something is happening. A signed-in
 * page is drawn on the server and can take most of a second on a phone;
 * until now the old screen sat there unchanged.
 *
 * It starts 120 ms after a click on a link to another page of this site (a
 * quicker page never shows it), and it ends when the address changes, or
 * after 12 seconds. A #section link, a new tab, a download and a modified
 * click do not start it. The old screen stays as it is underneath, so nothing
 * moves. With reduced motion the line appears without growing.
 *
 * Why not loading.tsx: every page here draws its own header (components/Shell),
 * so a loading file's fallback would replace the whole screen, header and
 * all, and one beside a room page breaks the landings on #tasks. Forms show
 * their own state (SubmitButton). Rendered once by app/f/[slug]/layout.tsx and
 * app/admin/layout.tsx.
 */
export default function NavProgress() {
  return (
    <Suspense fallback={null}>
      <Line />
    </Suspense>
  );
}

function Line() {
  const path = usePathname();
  const search = useSearchParams()?.toString() ?? "";
  const [on, setOn] = useState(false);
  const timers = useRef<number[]>([]);

  const stop = () => {
    for (const t of timers.current) window.clearTimeout(t);
    timers.current = [];
    setOn(false);
  };

  // The address changed: the next page is here.
  useEffect(stop, [path, search]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = e.target instanceof Element ? e.target.closest("a[href]") : null;
      if (!(a instanceof HTMLAnchorElement) || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const to = new URL(a.href, window.location.href);
      if (to.origin !== window.location.origin) return;
      if (to.pathname === window.location.pathname && to.search === window.location.search) return;
      stop();
      timers.current.push(window.setTimeout(() => setOn(true), 120), window.setTimeout(stop, 12_000));
    };
    // Capture, so it runs before a link's own handler takes the click.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  return on ? <div aria-hidden="true" className="nav-progress pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-flare" /> : null;
}
