import type { Metadata, Viewport } from "next";
import { Archivo, Inter } from "next/font/google";
import "./globals.css";
import GrowText from "@/components/GrowText";
import { SITE } from "@/lib/site";

/**
 * Two faces, the same two the MI Gas site uses: Archivo for anything that has
 * to sound like a facility, Inter for what you read. Both self-hosted at build
 * time through next/font, so nothing is fetched from a font CDN at runtime.
 */
const display = Archivo({ subsets: ["latin"], weight: ["600", "700", "800"], variable: "--font-display", display: "swap" });
const sans = Inter({ subsets: ["latin"], variable: "--font-sans", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE.url),
  // A page names itself first, then what it belongs to, and the template
  // adds the product once: "Flower 02 · Northstar Cultivation · MI-Gas x
  // Plantsman". The default is the home page's own title.
  title: { default: `${SITE.name} - ${SITE.tagline}`, template: `%s · ${SITE.short}` },
  description:
    "Subscription cultivation management for commercial grows: daily data from every flower room, scheduled calls, a weekly report and exception-based review of every room.",
  // Only what is true of every page. Next fills og:title and og:description
  // from each page's own title and description; a page with an address worth
  // sharing sets its own og:url. Here they said every page was the home page.
  openGraph: {
    type: "website",
    siteName: SITE.name,
  },
  // The home-screen app (app/manifest.ts). iPhone takes the name under the
  // icon from here and the icon from app/apple-icon.png.
  appleWebApp: { capable: true, title: SITE.short, statusBarStyle: "black" },
};

/** The browser's own bars in the ground colour, and the installed app's too. */
export const viewport: Viewport = { themeColor: "#060403" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable}`}>
      <body className="min-h-screen flex flex-col">
        <a className="skip" href="#main">
          Skip to content
        </a>
        {children}
        <GrowText />
      </body>
    </html>
  );
}
