import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import type { Facility, Person } from "./types";
import { q } from "./forms";
import { adminCookieValue, hashPasscode, newSalt } from "./passcode";
import {
  ADMIN_COOKIE,
  CLIENT_COOKIE,
  cookieOptions,
  DEMO_CLIENT_KEY,
  DOOR_COOKIE,
  OLD_COOKIES_UNTIL,
  oldClientToken,
  PATH_HEADER,
  readSession,
  sessionValue,
  sharedSecret,
  tagFits,
  tagOf,
} from "./session";
import { people, sharedOn, type Who } from "./people";
import { facilityPath } from "./signin";
import { backend } from "./store";

export { hashPasscode, newSalt };

/**
 * Two doors, both in the anchor workroom shape (glaze/catalog/apps.md): a
 * passcode, a cookie that carries a HASH and never the secret, an unset
 * variable in production that CLOSES the door rather than fitting a known
 * lock, and a rate limiter on the login action.
 *
 *   The consultant door. RGS_ADMIN_PASSCODE opens /admin and every facility.
 *
 *   The facility door. Each facility has its own passcode, chosen when the
 *   consultant creates it and told to the grower by phone. Stored as a
 *   scrypt hash (lib/passcode.ts). The cookie is signed with the server's
 *   secret and carries the time it was issued (lib/session.ts), so a stolen
 *   cookie opens one facility until thirty days pass without it being used,
 *   and never yields the passcode. Changing the passcode changes the hash
 *   and logs every device out, which is the right behaviour when a head
 *   grower leaves.
 *
 * What a facility passcode protects: the facility's own rooms, readings,
 * photos, calendar, call notes and reports. Nothing behind either door
 * moves money. This is a gate, not a vault; it is sized for a grower on a
 * phone in a room, with the limiter doing the work a longer passcode would.
 */

const DEV_ADMIN = "rgs-dev";
/** The consultant passcode on a demo deployment (no database attached, nothing real behind the door). */
export const DEMO_ADMIN = "rgs-demo";

/**
 * A deployment with no database is a demo: it seeds the demo facility itself
 * (lib/store.ts) and, if no consultant passcode is set either, opens the
 * consultant door on a published one, because nothing behind it is real and
 * resets on its own. A set passcode is honoured in demo mode too. Attaching a
 * database ends demo mode; the door then closes until the real passcode is
 * set. Development on the laptop is not demo mode; it has its own fallback.
 */
export function isDemoDeployment(): boolean {
  return process.env.NODE_ENV === "production" && backend() === "pglite-memory";
}

/** True when the consultant door is open on the published demo passcode. */
export function usesDemoAdmin(): boolean {
  return isDemoDeployment() && !process.env.RGS_ADMIN_PASSCODE?.trim();
}
const MIN_LENGTH = 4;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const production = () => process.env.NODE_ENV === "production";

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/* ------------------------------ consultant ------------------------------ */

export function adminPasscode(): string | null {
  const set = process.env.RGS_ADMIN_PASSCODE?.trim();
  if (set) {
    if (set.length < MIN_LENGTH) {
      console.error(`[rgs] RGS_ADMIN_PASSCODE is shorter than ${MIN_LENGTH} characters, so the consultant side is closed.`);
      return null;
    }
    return set;
  }
  if (process.env.NODE_ENV !== "production") return DEV_ADMIN;
  return usesDemoAdmin() ? DEMO_ADMIN : null;
}

/**
 * THE SECRET THE SIGN-IN COOKIES ARE SIGNED WITH (lib/passcode.ts says why the
 * consultant's needs one; since 2026-11-28 the grower's is signed too).
 * RGS_SECRET_KEY when the deployment sets it; otherwise the database address,
 * which carries the database password and is on every real deployment.
 * Setting or changing either signs everybody out once.
 *
 * A production process with neither is a demo with nothing real behind it. It
 * signs with a key made at start-up, so a cookie still cannot be computed
 * from outside; it just does not outlive the process. Development uses a
 * fixed word, since its passcode is published in this file anyway.
 */
// Kept on globalThis, like the database handle and the limiters: a page and a
// route handler are built as separate bundles, and each would otherwise make
// its own key. Found 2026-11-28 on a local build with no database address:
// the consultant was signed in on every page and "signed out" at /api/video,
// so a video would not upload. A deployment with a database never used this key.
const keyHolder = globalThis as typeof globalThis & { __rgsProcessKey?: string };
const PROCESS_KEY = (keyHolder.__rgsProcessKey ??= randomBytes(32).toString("hex"));
// The same choice proxy.ts makes (lib/session.ts sharedSecret), so the two
// always agree on whether a cookie is ours.
function cookieKey(): string {
  return sharedSecret(process.env) ?? PROCESS_KEY;
}
/** The grower cookie's key: the same secret, except on a demo, where it must hold across the server's copies (lib/session.ts DEMO_CLIENT_KEY). */
function growerKey(): string {
  return sharedSecret(process.env) ?? DEMO_CLIENT_KEY;
}

export function adminMatches(candidate: string): boolean {
  const p = adminPasscode();
  // Hashed first so the comparison takes the same time whatever was typed.
  return p !== null && same(sha(`rgs-admin-try:${candidate}`), sha(`rgs-admin-try:${p}`));
}

export async function isAdmin(): Promise<boolean> {
  const p = adminPasscode();
  if (p === null) return false;
  const got = (await cookies()).get(ADMIN_COOKIE)?.value;
  if (!got) return false;
  const key = cookieKey();
  const s = readSession(key, "admin", got, Date.now());
  if (s) return tagFits(key, s, p);
  // A cookie from before the issue time was added (lib/session.ts OLD_COOKIES_UNTIL).
  return Date.now() < OLD_COOKIES_UNTIL && same(got, adminCookieValue(p, key));
}

export async function setAdminCookie(): Promise<void> {
  const p = adminPasscode();
  if (p === null) return;
  const key = cookieKey();
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, sessionValue(key, "admin", "", tagOf(key, "admin", p), Date.now()), cookieOptions("admin", production()));
  // When this browser is next found signed out on a facility page, it is sent to this door.
  jar.set(DOOR_COOKIE, "rgs", cookieOptions("door", production()));
}

/* ------------------------------ facility ------------------------------ */

export function facilityMatches(f: Facility, candidate: string): boolean {
  return same(hashPasscode(f.passcodeSalt, candidate), f.passcodeHash);
}

/**
 * Whose passcode this is at the facility: the shared one, a person's, or
 * nobody's (lib/people.ts). The shared passcode is tried first and every
 * person's after it, each a full hash, so a wrong try takes the same time
 * whoever is listed.
 */
export function whoMatches(f: Facility, candidate: string): { person?: Person } | null {
  let hit: { person?: Person } | null = null;
  if (facilityMatches(f, candidate) && sharedOn(f)) hit = {};
  for (const p of people(f)) if (same(hashPasscode(p.passcodeSalt, candidate), p.passcodeHash) && !hit) hit = { person: p };
  return hit;
}

/** Whether the passcode is one a person listed at the facility signs in with. */
export function personMatches(f: Facility, candidate: string): boolean {
  let hit = false;
  for (const p of people(f)) if (same(hashPasscode(p.passcodeSalt, candidate), p.passcodeHash)) hit = true;
  return hit;
}

/**
 * The session cookie's tag is made from the hash of the passcode that opened
 * it (lib/session.ts), so the cookie says whose it is with nothing added to
 * it: a person's cookie fits only that person's passcode, and stops fitting
 * the moment they are removed or their passcode changes.
 */
export async function setClientCookie(f: Facility, person?: Person): Promise<void> {
  const key = growerKey();
  const jar = await cookies();
  jar.set(CLIENT_COOKIE, sessionValue(key, "client", f.slug, tagOf(key, "client", (person ?? f).passcodeHash), Date.now()), cookieOptions("client", production()));
  // A grower signed in here: a lapsed sign-in on this browser goes to the grower's door again.
  jar.set(DOOR_COOKIE, "", { ...cookieOptions("door", production()), maxAge: 0 });
}

/** The grower session this request carries for the facility: the shared passcode's, a person's, or none. */
export async function clientOf(f: Facility): Promise<{ person?: Person } | null> {
  const got = (await cookies()).get(CLIENT_COOKIE)?.value;
  if (!got) return null;
  const key = growerKey();
  const s = readSession(key, "client", got, Date.now());
  if (s) {
    if (s.slug !== f.slug) return null;
    if (sharedOn(f) && tagFits(key, s, f.passcodeHash)) return {};
    const person = people(f).find((p) => tagFits(key, s, p.passcodeHash));
    return person ? { person } : null;
  }
  const dot = got.indexOf(".");
  return Date.now() < OLD_COOKIES_UNTIL && sharedOn(f) && dot > 0 && got.slice(0, dot) === f.slug && same(got.slice(dot + 1), oldClientToken(f.passcodeHash)) ? {} : null;
}

export async function isClientOf(f: Facility): Promise<boolean> {
  return (await clientOf(f)) !== null;
}

/** Which facility the client cookie names, before the record is loaded. */
export async function clientSlug(): Promise<string | null> {
  const got = (await cookies()).get(CLIENT_COOKIE)?.value;
  if (!got) return null;
  const dot = got.indexOf(".");
  return dot > 0 ? got.slice(0, dot) : null;
}

export type Viewer = "rgs" | "client";

/** Who this request is at the facility (lib/people.ts), or null when it is signed out. */
export async function whoFor(f: Facility): Promise<Who | null> {
  if (await isAdmin()) return { viewer: "rgs" };
  const c = await clientOf(f);
  return c ? { viewer: "client", ...c } : null;
}

/** Who is looking at this facility, or null for nobody allowed. */
export async function viewerFor(f: Facility): Promise<Viewer | null> {
  return (await whoFor(f))?.viewer ?? null;
}

/**
 * Where to send somebody this facility's door does not let in, so that after
 * signing in they land on the page they were on: the path proxy.ts handed on,
 * when it is a page of this facility, else the facility's home. A browser
 * the consultant last signed in on goes to his door; any other goes to the
 * grower's, which links to his. A form post comes back to its form, where
 * KeepTyped offers what was typed.
 */
export async function doorFor(slug: string): Promise<string> {
  const here = (await headers()).get(PATH_HEADER) ?? "";
  const next = facilityPath(here, slug) ? here : `/f/${slug}`;
  if ((await cookies()).get(DOOR_COOKIE)?.value === "rgs") return `/admin/login${q({ next })}`;
  return `/login${q({ slug, next })}`;
}

export async function clearCookies(): Promise<void> {
  const jar = await cookies();
  for (const name of [ADMIN_COOKIE, CLIENT_COOKIE, DOOR_COOKIE]) jar.set(name, "", { ...cookieOptions("door", production()), maxAge: 0 });
}

export const PASSCODE_MIN = MIN_LENGTH;
