import type { MetadataRoute } from "next";
// Relative, not "@/", so the unit tests can load this file under plain Node.
import { SITE } from "../lib/site";

/**
 * The home-screen app. A grower adds the site to the phone's home screen and
 * it opens like an app, with no address bar, on the ground colour. It starts
 * at /login and counts on the sign-in page (app/login/page.tsx) to send a
 * grower who is still signed in straight on to the facility. Without that
 * step the app opens on the sign-in form every time.
 *
 * The icons are the MI Gas mark and nothing new: app/icon.svg, drawn at 192
 * and 512 into public/ (the two sizes Android asks for), and the SVG itself.
 * app/apple-icon.png is the same mark on a full square, so it is the one a
 * phone may crop to its own shape ("maskable"). It is 180px; a 512px cut of it
 * would be sharper on a large Android icon.
 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: SITE.name,
    short_name: SITE.short,
    description: SITE.tagline,
    start_url: "/login",
    scope: "/",
    display: "standalone",
    background_color: "#060403",
    theme_color: "#060403",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png", purpose: "maskable" },
    ],
  };
}
