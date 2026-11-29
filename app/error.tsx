"use client";

import { usePathname } from "next/navigation";

/**
 * What a page shows when it fails to render, or when a form's send fails on
 * the way (the wifi dropped as Save was pressed). Next's own screen for this
 * is blank white with no way on. This one keeps the site's look, says it
 * plainly, and offers Try again, which is Next's retry(): router.refresh()
 * and reset() inside startTransition, so the page is fetched again rather
 * than redrawn from what failed.
 *
 * Facility screens have their own boundary (app/f/[slug]/error.tsx) with a
 * way back into the facility. This one covers the public pages, the sign-in
 * pages and the consultant's. Its code loads with every page, so it imports
 * nothing heavy: plain links, which also make the way out a fresh load.
 */
// Not named Error: that name would hide the global Error the digest check needs.
export default function PageError({ error, retry }: { error: unknown; retry: () => void }) {
  const path = usePathname() ?? "";
  const home = path.startsWith("/admin") ? { href: "/admin", label: "Consultant home" } : { href: "/", label: "Home" };
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <main id="main" className="wrap flex-1 pb-24 pt-14 sm:pt-20">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="mt-5 text-3xl sm:text-5xl">This page could not be shown</h1>
      <p className="mt-4 max-w-xl text-lg text-muted">The connection may have dropped, or the site hit a fault. Try again in a moment.</p>
      <p className="mt-3 max-w-xl text-[15px] text-muted">If you were typing in a form, open it again. What you typed is kept on this device, and the form offers to put it back.</p>
      <div className="mt-8 flex flex-wrap gap-3">
        <button type="button" className="btn-primary" onClick={() => retry()}>
          Try again
        </button>
        <a href={home.href} className="btn-ghost">
          {home.label}
        </a>
      </div>
      {digest && <p className="mt-10 text-xs text-muted">If it keeps happening, pass on this code with the time it happened: {digest}</p>}
    </main>
  );
}
