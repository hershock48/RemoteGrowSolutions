import "server-only";

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import type { Facility } from "./types";
import { adminCookieValue, hashPasscode, newSalt } from "./passcode";
import { backend, connectionVar } from "./store";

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
 *   consultant creates it and told to the grower by phone. Stored as
 *   sha256(salt:passcode); the cookie carries sha256 of THAT, so a stolen
 *   cookie opens one facility until it expires and never yields the
 *   passcode. Changing the passcode changes the hash and logs every device
 *   out, which is the right behaviour when a head grower leaves.
 *
 * What a facility passcode protects: the facility's own rooms, readings,
 * photos, calendar, call notes and reports. Nothing behind either door
 * moves money. This is a gate, not a vault; it is sized for a grower on a
 * phone in a room, with the limiter doing the work a longer passcode would.
 */

const ADMIN_COOKIE = "rgs_admin";
const CLIENT_COOKIE = "rgs_client";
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
/** A working day and the evening after it. */
const MAX_AGE = 60 * 60 * 18;

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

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
 * THE SECRET THE CONSULTANT COOKIE IS SIGNED WITH (lib/passcode.ts says why it
 * needs one). RGS_SECRET_KEY when the deployment sets it; otherwise the
 * database address, which carries the database password and is on every real
 * deployment. Setting or changing either signs the consultant out once.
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
function cookieKey(): string {
  const v = connectionVar();
  const secret = process.env.RGS_SECRET_KEY?.trim() || (v ? process.env[v] : "") || "";
  if (secret) return secret;
  return process.env.NODE_ENV === "production" ? PROCESS_KEY : "rgs-dev-cookie";
}

const adminToken = (passcode: string) => adminCookieValue(passcode, cookieKey());

export function adminMatches(candidate: string): boolean {
  const p = adminPasscode();
  // Hashed first so the comparison takes the same time whatever was typed.
  return p !== null && same(sha(`rgs-admin-try:${candidate}`), sha(`rgs-admin-try:${p}`));
}

export async function isAdmin(): Promise<boolean> {
  const p = adminPasscode();
  if (p === null) return false;
  const got = (await cookies()).get(ADMIN_COOKIE)?.value;
  return !!got && same(got, adminToken(p));
}

export async function setAdminCookie(): Promise<void> {
  const p = adminPasscode();
  if (p === null) return;
  (await cookies()).set(ADMIN_COOKIE, adminToken(p), cookieOpts());
}

/* ------------------------------ facility ------------------------------ */

export function facilityMatches(f: Facility, candidate: string): boolean {
  return same(hashPasscode(f.passcodeSalt, candidate), f.passcodeHash);
}

const clientToken = (f: Facility) => sha(`rgs-client-v1:${f.passcodeHash}`);

export async function setClientCookie(f: Facility): Promise<void> {
  (await cookies()).set(CLIENT_COOKIE, `${f.slug}.${clientToken(f)}`, cookieOpts());
}

export async function isClientOf(f: Facility): Promise<boolean> {
  const got = (await cookies()).get(CLIENT_COOKIE)?.value;
  if (!got) return false;
  const dot = got.indexOf(".");
  if (dot < 0) return false;
  return got.slice(0, dot) === f.slug && same(got.slice(dot + 1), clientToken(f));
}

/** Which facility the client cookie names, before the record is loaded. */
export async function clientSlug(): Promise<string | null> {
  const got = (await cookies()).get(CLIENT_COOKIE)?.value;
  if (!got) return null;
  const dot = got.indexOf(".");
  return dot > 0 ? got.slice(0, dot) : null;
}

export type Viewer = "rgs" | "client";

/** Who is looking at this facility, or null for nobody allowed. */
export async function viewerFor(f: Facility): Promise<Viewer | null> {
  if (await isAdmin()) return "rgs";
  if (await isClientOf(f)) return "client";
  return null;
}

export async function clearCookies(): Promise<void> {
  const jar = await cookies();
  jar.set(ADMIN_COOKIE, "", { ...cookieOpts(), maxAge: 0 });
  jar.set(CLIENT_COOKIE, "", { ...cookieOpts(), maxAge: 0 });
}

function cookieOpts() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    maxAge: MAX_AGE,
    path: "/",
  };
}

export const PASSCODE_MIN = MIN_LENGTH;
