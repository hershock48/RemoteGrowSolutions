import { drawing, specFromQuery } from "@/lib/roomdrawing";

/**
 * The room drawing as an image (components/RoomVisual, lib/roomdrawing).
 *
 * Every input is in the address and held to what the drawing can show, so
 * the picture says nothing that was not in the address and reads nothing
 * from the store: there is no door to check. The same address is always the
 * same picture, so the browser and the hosting keep it for a day; a room
 * that changes gets a new address. The picture carries no script, and the
 * policy below forbids one anyway, since an SVG opened on its own is a page.
 */
export function GET(request: Request): Response {
  const { svg } = drawing(specFromQuery(new URL(request.url).searchParams));
  return new Response(svg, {
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=86400, s-maxage=86400, stale-while-revalidate=604800",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    },
  });
}
