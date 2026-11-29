"use client";

import { useParams } from "next/navigation";

/**
 * A facility screen that failed: the page threw, or a save failed on the way
 * (the wifi dropped as Save was pressed, the server refused the request whole).
 * The facility's header cannot be drawn here, since each page loads it, so
 * the way back is a link to the facility's Home.
 *
 * Try again is Next's retry(): router.refresh() and reset() inside
 * startTransition, so the screen is fetched again and the address, with its
 * room and day, stays as it was. Its code loads with every facility page, so
 * it imports nothing heavy.
 */
export default function FacilityError({ error, retry }: { error: unknown; retry: () => void }) {
  const params = useParams<{ slug?: string }>();
  const home = params?.slug ? `/f/${params.slug}` : "/login";
  const digest = error instanceof Error ? (error as Error & { digest?: string }).digest : undefined;
  return (
    <main id="main" className="wrap flex-1 py-10 sm:py-14">
      <p className="eyebrow">Something went wrong</p>
      <h1 className="mt-2 text-3xl sm:text-4xl">This screen could not be shown</h1>
      <p className="mt-3 max-w-2xl text-[15px] text-muted">The connection may have dropped, or the site hit a fault. Try again in a moment.</p>
      <p className="mt-2 max-w-2xl text-[15px] text-muted">If you were typing in a form, open it again. What you typed is kept on this device, and the form offers to put it back.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button type="button" className="btn-primary" onClick={() => retry()}>
          Try again
        </button>
        <a href={home} className="btn-ghost">
          Facility home
        </a>
      </div>
      {digest && <p className="mt-10 text-xs text-muted">If it keeps happening, pass on this code with the time it happened: {digest}</p>}
    </main>
  );
}
