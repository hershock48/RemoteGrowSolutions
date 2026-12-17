import type { NextConfig } from "next";

/**
 * MI-Gas Mgmt runs on its own host (mi-gasmgmt.vercel.app until it has a
 * domain of its own). There is no pitch/demo split here: the public pages ARE
 * the product's front door, and everything behind a login is noindexed by its
 * own layout. Any vercel.app preview is still noindex, same as every other
 * Glazed Web build. So is mgmt.mi-gas.net, since co-management is hidden on
 * mi-gas.net on Jake's say-so; take it out of the list when he wants it found.
 */
const PREVIEW_HOSTS = "([a-z0-9-]+\\.vercel\\.app|mgmt\\.mi-gas\\.net)";

/**
 * Only directives that cannot break a script, a style or an upload. There is
 * no script-src on purpose: Next writes inline scripts, and a nonce would make
 * every page dynamic. Photos ride in the entry form to this site, and a video
 * goes from the browser straight to the storage host by fetch, which
 * form-action does not govern. No page is framed, by this site or any other.
 */
const CSP = ["frame-ancestors 'none'", "base-uri 'self'", "form-action 'self'", "object-src 'none'"].join("; ");

/**
 * Browser features the site never uses, turned off. Camera and microphone
 * stay allowed for the site itself: the entry form takes photos and video.
 * Fullscreen and picture-in-picture stay too, for the canopy video's controls.
 */
const PERMISSIONS = ["camera=(self)", "microphone=(self)", "geolocation=()", "payment=()", "usb=()", "accelerometer=()", "gyroscope=()", "magnetometer=()", "browsing-topics=()"].join(", ");

const nextConfig: NextConfig = {
  // Every response announced "x-powered-by: Next.js". It tells nobody anything they need.
  poweredByHeader: false,
  // Both drivers load at runtime through dynamic import and neither bundles:
  // pg wants its native-optional friends left alone, and PGlite ships WASM.
  serverExternalPackages: ["pg", "@electric-sql/pglite"],
  // A canopy photo (4 MB) or a sensor export (3 MB) rides in a server action.
  // The default limit is 1 MB, which refused both before the action ran.
  // The hosting turns away any request over about 4.5 MB before the app sees
  // it, so this sits just under that and well over what the forms send (the
  // entry form holds its two photos to 4 MB together, the export form to
  // 3 MB). It was 5 MB until 2026-11-30, which only held on a laptop: between
  // 4.5 and 5 MB the live site answered with the hosting's own error page.
  experimental: { serverActions: { bodySizeLimit: 4_450_000 } },
  /**
   * The first address, from when this was Remote Grow Solutions, forwards to
   * the new one (2026-12-17). Left alone there: /api, because the storage
   * host's upload callback goes to the project's own vercel.app address and
   * does not follow a redirect; /_next and a form sent from a page that was
   * already open, so a grower in the middle of an entry does not lose it.
   */
  async redirects() {
    return [
      {
        source: "/:path((?!api/|_next/).*)",
        has: [{ type: "host", value: "remotegrowsolutions.vercel.app" }],
        missing: [{ type: "header", key: "next-action" }],
        destination: "https://mi-gasmgmt.vercel.app/:path",
        permanent: false,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        has: [{ type: "host", value: PREVIEW_HOSTS }],
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // DENY matches frame-ancestors 'none', for browsers that only read this one.
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: CSP },
          { key: "Permissions-Policy", value: PERMISSIONS },
        ],
      },
    ];
  },
};

export default nextConfig;
