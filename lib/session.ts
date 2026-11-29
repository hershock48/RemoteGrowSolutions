import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * The two sign-in cookies, written and read here, apart from Next, so the
 * doors (lib/auth.ts), the proxy that renews them (proxy.ts) and the tests
 * compute the same thing.
 *
 * Until 2026-11-28 a cookie was a hash with no time in it. It was the same on
 * every sign-in, nothing on the server ever said it was too old, and Sign out
 * only cleared the browser's copy, so a copied value worked until the
 * passcode changed. Now each value carries the moment it was issued, signed:
 *
 *   grower      <slug>.<issued>.<tag>.<mac>
 *   consultant  <issued>.<tag>.<mac>
 *
 * issued is in seconds. tag is a short keyed hash of the facility's stored
 * passcode hash, or of the consultant passcode, so a new passcode still signs
 * every device out. mac is an HMAC of everything before it with the server's
 * secret, so nobody outside the server can make one or move its time, not
 * even someone holding a copy of the database. The server refuses a value
 * older than its lifetime, whatever expiry a browser was told to keep.
 *
 * A sign-in that is used keeps going: proxy.ts issues it again, with the
 * current time, once it is older than renewAfter. The proxy needs only the
 * secret for that, never the database, because everything it must check is
 * inside the signed value.
 */

export const CLIENT_COOKIE = "rgs_client";
export const ADMIN_COOKIE = "rgs_admin";
/** Which door this browser last signed in through. It only picks a sign-in page and opens nothing. */
export const DOOR_COOKIE = "rgs_door";
/** The page a request was for, handed from proxy.ts to the page, so a sign-in can lead back to it. */
export const PATH_HEADER = "x-rgs-path";

export type Kind = "client" | "admin";

const HOUR = 60 * 60;
const DAY = 24 * HOUR;

/**
 * Lifetimes in seconds. Growers enter readings every day on a phone the crew
 * shares, and being sent to sign in each morning was the complaint, so their
 * sign-in lasts thirty days from its last use. The consultant's keeps the
 * eighteen hours it always had, counted from his last use instead of from
 * signing in.
 */
export const LIFE: Record<Kind, { maxAge: number; renewAfter: number }> = {
  client: { maxAge: 30 * DAY, renewAfter: DAY },
  admin: { maxAge: 18 * HOUR, renewAfter: HOUR },
};

/** The door hint lasts half a year; it carries no authority. */
const DOOR_MAX_AGE = 180 * DAY;

/**
 * Cookies issued before this change carry no time. They keep opening the
 * door as they always did, and each still runs out in its browser 18 hours
 * after it was issued, so nobody is signed out in the middle of an entry by
 * the change itself. They are never renewed, and none is honoured after this
 * date, so a copied one does not outlive the change by long. A deployment of
 * this code after that date signs everybody out once instead.
 */
export const OLD_COOKIES_UNTIL = Date.UTC(2026, 11, 15);

/** The development key, used when nothing else is set and the build is not a production one. */
export const DEV_KEY = "rgs-dev-cookie";
/**
 * The grower cookie's key on a deployment with no secret and no database: a
 * demo. Its server runs as several copies, each with its own start-up key,
 * and the demo facility's grower cookie must hold from one copy to the next
 * (lib/demo.ts). Nothing behind that door is real, so a fixed word is fine.
 */
export const DEMO_CLIENT_KEY = "rgs-demo-cookie";

const hmac = (key: string, text: string) => createHmac("sha256", `rgs-session-v3:${key}`).update(text).digest("hex");

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * The connection variable, found as lib/store.ts connectionVar finds it. A
 * copy, because proxy.ts must not load the store. If the two ever disagreed,
 * lib/auth.ts and proxy.ts would still agree with each other (both use this
 * one), so no sign-in would break.
 */
export function databaseVar(env: Record<string, string | undefined>): string | null {
  if (env.DATABASE_URL) return "DATABASE_URL";
  if (env.POSTGRES_URL) return "POSTGRES_URL";
  const keys = Object.keys(env).sort();
  return keys.find((k) => k.endsWith("_DATABASE_URL") && env[k]) ?? keys.find((k) => k.endsWith("_POSTGRES_URL") && env[k]) ?? null;
}

/**
 * The secret both cookies are signed with: RGS_SECRET_KEY, else the database
 * address, else the development word outside production. Null on a
 * production server with neither, where lib/auth.ts makes a key per process.
 */
export function sharedSecret(env: Record<string, string | undefined>): string | null {
  const v = databaseVar(env);
  const set = env.RGS_SECRET_KEY?.trim() || (v ? env[v] : "") || "";
  if (set) return set;
  return env.NODE_ENV === "production" ? null : DEV_KEY;
}

/** A short mark of the passcode a cookie was issued under. Keyed, so a consultant passcode cannot be guessed from it offline. */
export const tagOf = (key: string, kind: Kind, secret: string): string => hmac(key, `tag|${kind}|${secret}`).slice(0, 16);

/** A fresh cookie value, issued at nowMs. slug is "" for the consultant. */
export function sessionValue(key: string, kind: Kind, slug: string, tag: string, nowMs: number): string {
  const issued = Math.floor(nowMs / 1000);
  const body = kind === "client" ? `${slug}.${issued}.${tag}` : `${issued}.${tag}`;
  return `${body}.${hmac(key, `${kind}|${body}`)}`;
}

export type Session = { kind: Kind; slug: string; issued: number; tag: string };

/** Who and when, from a cookie value: null when it is not ours, not this kind, or past its lifetime. */
export function readSession(key: string, kind: Kind, value: string, nowMs: number): Session | null {
  const parts = value.split(".");
  if (parts.length !== (kind === "client" ? 4 : 3)) return null;
  const mac = parts.pop()!;
  const body = parts.join(".");
  if (!same(mac, hmac(key, `${kind}|${body}`))) return null;
  const [slug, issuedText, tag] = kind === "client" ? parts : ["", ...parts];
  const issued = Number(issuedText);
  if (!Number.isSafeInteger(issued)) return null;
  const age = nowMs / 1000 - issued;
  // A few minutes ahead is two servers whose clocks disagree; more is not a time we wrote.
  if (age < -300 || age >= LIFE[kind].maxAge) return null;
  return { kind, slug, issued, tag };
}

/** The same sign-in issued again at nowMs, when it is still good and old enough to be due. Null otherwise. */
export function renewedValue(key: string, kind: Kind, value: string, nowMs: number): string | null {
  const s = readSession(key, kind, value, nowMs);
  if (!s || nowMs / 1000 - s.issued < LIFE[kind].renewAfter) return null;
  return sessionValue(key, kind, s.slug, s.tag, nowMs);
}

/** Whether a read session was issued under this passcode (the consultant's, or the facility's stored hash). */
export const tagFits = (key: string, s: Session, secret: string): boolean => same(s.tag, tagOf(key, s.kind, secret));

/** The grower cookie as it was before 2026-11-28, after the slug and the dot. */
export const oldClientToken = (passcodeHash: string): string => createHash("sha256").update(`rgs-client-v1:${passcodeHash}`).digest("hex");

export function cookieOptions(kind: Kind | "door", production: boolean) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: production,
    maxAge: kind === "door" ? DOOR_MAX_AGE : LIFE[kind].maxAge,
    path: "/",
  };
}
