"use client";

import "./globals.css";

/**
 * The last net: the root layout itself failed, so this draws its own <html>
 * and <body>. Plain markup and the site's stylesheet, nothing that could
 * fail the same way. Try again is Next's retry(), which fetches the page
 * again.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <title>Something went wrong</title>
        <main id="main" className="wrap flex-1 pb-24 pt-14 sm:pt-20">
          <p className="eyebrow">Something went wrong</p>
          <h1 className="mt-5 text-3xl sm:text-5xl">This page could not be shown</h1>
          <p className="mt-4 max-w-xl text-lg text-muted">The connection may have dropped, or the site hit a fault. Try again in a moment.</p>
          <p className="mt-3 max-w-xl text-[15px] text-muted">If you were typing in a form, open it again. What you typed is kept on this device, and the form offers to put it back.</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <button type="button" className="btn-primary" onClick={() => retry()}>
              Try again
            </button>
            <a href="/" className="btn-ghost">
              Home
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
