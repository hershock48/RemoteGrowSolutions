import { createHmac, randomBytes, scryptSync } from "node:crypto";

/**
 * Facility passcode hashing, kept free of Next imports so the seed script and
 * the auth module compute the same thing.
 *
 * scrypt, not a plain hash: a facility passcode can be four characters (a
 * grower on a phone in a room), and a leaked table of salted SHA-256 values
 * at that length is cracked in seconds. scrypt at these parameters costs
 * about 50ms per guess on one core, which turns the same leak into years.
 * The "v2" prefix is in the derived string so a future change of parameters
 * can be told apart from these.
 */
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 32;

/**
 * The value of the consultant's sign-in cookie.
 *
 * It was sha256("rgs-admin-v1:" + passcode): a value anyone could work out
 * for any passcode they cared to try, with nothing but this file. So the
 * sign-in page's limit on wrong guesses guarded nothing. A guesser never had
 * to visit it; they could put each candidate's cookie on a request for /admin
 * and watch which one was let in. With a four-digit passcode that is ten
 * thousand requests, a couple of minutes. Found on 2026-11-27, the day a
 * four-digit passcode was about to be sent to the owner.
 *
 * Now it is an HMAC keyed with a secret only the server holds (see cookieKey
 * in lib/auth.ts), so the cookie for a passcode cannot be computed from
 * outside, and the only way to try a passcode is the sign-in page, which
 * counts. "v2" in the key string keeps every v1 cookie from matching.
 *
 * Since 2026-11-28 a new sign-in gets the cookie lib/session.ts writes, which
 * also carries the time it was issued. This value is only recognised, until
 * OLD_COOKIES_UNTIL, for a consultant signed in before that.
 */
export function adminCookieValue(passcode: string, key: string): string {
  return createHmac("sha256", `rgs-admin-v2:${key}`).update(passcode).digest("hex");
}

export function newSalt(): string {
  return randomBytes(16).toString("hex");
}

export function hashPasscode(salt: string, passcode: string): string {
  return `v2$${scryptSync(passcode, `rgs-facility:${salt}`, KEYLEN, { N, r: R, p: P }).toString("hex")}`;
}
