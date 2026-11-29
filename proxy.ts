import { NextResponse, type NextRequest } from "next/server";
import { ADMIN_COOKIE, CLIENT_COOKIE, cookieOptions, DEMO_CLIENT_KEY, PATH_HEADER, renewedValue, sharedSecret, type Kind } from "@/lib/session";
import { returnPath } from "@/lib/signin";

/**
 * Runs before every signed-in page (the matcher below). Two small jobs.
 *
 * THE WAY BACK. The page asked for rides on to it in a request header, so a
 * page, or a form posted from it, that finds nobody signed in can send the
 * person to sign in and then back to it (lib/auth.ts doorFor). A page cannot
 * learn its own address otherwise, and a form is posted to its page's address.
 *
 * RENEWAL. A sign-in that is used keeps going: a grower cookie more than a
 * day old, or a consultant cookie more than an hour old, is issued again with
 * the current time (lib/session.ts). Only on a GET. Sign out is a form posted
 * to these same paths, and a renewed cookie in its answer would undo it.
 * Prefetches are left out for the same reason: one still on its way when
 * Sign out is pressed could sign the browser back in. Everything checked is
 * inside the signed value, so no database is opened here. Where the secret
 * is made per process (a demo with no database and no RGS_SECRET_KEY) the
 * consultant cookie cannot be read here and is simply not renewed.
 *
 * Nothing here lets anybody in. The pages check every cookie themselves.
 */
export function proxy(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set(PATH_HEADER, returnPath(req.nextUrl));
  const res = NextResponse.next({ request: { headers } });
  if (req.method !== "GET") return res;
  try {
    const secret = sharedSecret(process.env);
    const keys: Record<Kind, string | null> = { client: secret ?? DEMO_CLIENT_KEY, admin: secret };
    const production = process.env.NODE_ENV === "production";
    for (const [kind, name] of [
      ["client", CLIENT_COOKIE],
      ["admin", ADMIN_COOKIE],
    ] as const) {
      const value = req.cookies.get(name)?.value;
      const key = keys[kind];
      const fresh = value && key ? renewedValue(key, kind, value, Date.now()) : null;
      if (fresh) res.cookies.set(name, fresh, cookieOptions(kind, production));
    }
  } catch {
    // A renewal that fails leaves the sign-in as it was.
  }
  return res;
}

// Written out in full: the matcher is read at build time and a shared variable would be ignored.
export const config = {
  matcher: [
    {
      source: "/f/:path*",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
    {
      source: "/admin/:path*",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
