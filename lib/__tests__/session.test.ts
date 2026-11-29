import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  cookieOptions,
  DEV_KEY,
  LIFE,
  OLD_COOKIES_UNTIL,
  oldClientToken,
  readSession,
  renewedValue,
  sessionValue,
  sharedSecret,
  tagFits,
  tagOf,
} from "../session";

/**
 * The sign-in cookies of 2026-11-28 (RX07, RX03, RG08). Before, a cookie was
 * the same value on every sign-in, carried no time, and opened the door until
 * the passcode changed, whatever its browser expiry said. Keys, hashes and
 * passcodes below are made up for the test.
 */

const KEY = "a-made-up-server-secret";
const HASH = "v2$made-up-stored-passcode-hash";
const T0 = Date.UTC(2026, 10, 28, 9, 0);
const H = 3_600_000;
const D = 24 * H;
const grower = (slug = "north", hash = HASH, at = T0, key = KEY) => sessionValue(key, "client", slug, tagOf(key, "client", hash), at);
const consultant = (passcode = "made-up-passcode", at = T0, key = KEY) => sessionValue(key, "admin", "", tagOf(key, "admin", passcode), at);

test("cookie: a grower cookie says which facility and when, and fits its passcode", () => {
  const v = grower();
  assert.match(v, /^north\.\d{10}\.[0-9a-f]{16}\.[0-9a-f]{64}$/);
  const s = readSession(KEY, "client", v, T0 + H);
  assert.ok(s);
  assert.equal(s.slug, "north");
  assert.equal(s.issued, T0 / 1000);
  assert.ok(tagFits(KEY, s, HASH));
  assert.ok(!tagFits(KEY, s, "v2$a-new-passcode-hash"), "a new passcode signs every device out");
});

test("cookie: two sign-ins give two values (RX07: they used to be the same)", () => {
  assert.notEqual(grower("north", HASH, T0), grower("north", HASH, T0 + 1000));
  assert.notEqual(consultant("p", T0), consultant("p", T0 + 1000));
});

test("cookie: the server refuses a value past its time, whatever expiry its browser was given", () => {
  const v = grower();
  assert.ok(readSession(KEY, "client", v, T0 + 30 * D - 1000));
  assert.equal(readSession(KEY, "client", v, T0 + 30 * D), null);
  const c = consultant();
  assert.ok(readSession(KEY, "admin", c, T0 + 18 * H - 1000));
  assert.equal(readSession(KEY, "admin", c, T0 + 18 * H), null);
  // A time ahead of the server's clock by more than a few minutes is not one we wrote.
  assert.ok(readSession(KEY, "client", grower("north", HASH, T0 + 60_000), T0));
  assert.equal(readSession(KEY, "client", grower("north", HASH, T0 + H), T0), null);
});

test("cookie: nobody outside the server can make one, move its time or reuse it as the other kind", () => {
  const v = grower();
  const [slug, issued, tag, mac] = v.split(".");
  assert.equal(readSession(KEY, "client", [slug, Number(issued) + 30 * 86400, tag, mac].join("."), T0 + 40 * D), null, "a later time breaks the signature");
  assert.equal(readSession(KEY, "client", ["south", issued, tag, mac].join("."), T0), null, "so does another facility");
  assert.equal(readSession("another-secret", "client", v, T0), null, "and another server secret");
  assert.equal(readSession(KEY, "admin", consultant().replace(/^\d+/, String(T0 / 1000 + 3600)), T0 + 2 * H), null);
  assert.equal(readSession(KEY, "admin", v, T0), null, "a grower cookie is not a consultant one");
  assert.equal(readSession(KEY, "client", consultant(), T0), null, "nor the other way round");
  for (const junk of ["", "north", "north.abc", "north.1.2.3.4", `north.x.${tag}.${mac}`]) assert.equal(readSession(KEY, "client", junk, T0), null, junk);
});

test("cookie: the consultant's mark cannot be checked against a guess without the server's secret", () => {
  // The cookie shows its tag. Without the secret a guessed passcode's tag is a different value.
  assert.notEqual(tagOf(KEY, "admin", "1234"), tagOf("", "admin", "1234"));
  assert.notEqual(tagOf(KEY, "admin", "1234"), createHash("sha256").update("1234").digest("hex").slice(0, 16));
});

test("renewal: a sign-in in use is issued again; one past its time is not", () => {
  const v = grower();
  assert.equal(renewedValue(KEY, "client", v, T0 + 23 * H), null, "under a day old: left alone");
  const fresh = renewedValue(KEY, "client", v, T0 + 25 * H);
  assert.ok(fresh);
  const s = readSession(KEY, "client", fresh, T0 + 25 * H);
  assert.ok(s && s.slug === "north" && s.issued === (T0 + 25 * H) / 1000 && tagFits(KEY, s, HASH), "same facility and passcode, today's time");
  // Thirty days from the last use, not from the first sign-in.
  assert.equal(readSession(KEY, "client", v, T0 + 30 * D + H), null);
  assert.ok(readSession(KEY, "client", fresh, T0 + 30 * D + H));
  assert.equal(renewedValue(KEY, "client", v, T0 + 31 * D), null);
  const c = consultant();
  assert.equal(renewedValue(KEY, "admin", c, T0 + 30 * 60_000), null);
  assert.ok(renewedValue(KEY, "admin", c, T0 + 2 * H));
  assert.equal(renewedValue(KEY, "admin", c, T0 + 19 * H), null);
  assert.equal(renewedValue("another-secret", "client", v, T0 + 25 * H), null, "the proxy renews only what it can read");
});

test("cookie: what the browser is told to keep", () => {
  assert.equal(cookieOptions("client", true).maxAge, 30 * 86400);
  assert.equal(cookieOptions("admin", true).maxAge, 18 * 3600);
  assert.equal(LIFE.client.renewAfter, 86400);
  const o = cookieOptions("client", true);
  assert.ok(o.httpOnly && o.secure && o.sameSite === "lax" && o.path === "/");
  assert.equal(cookieOptions("client", false).secure, false);
});

test("old cookies: the value from before 2026-11-28 is still recognised, until a date not far off", () => {
  // lib/auth.ts compares a pre-change grower cookie with this, as before.
  assert.equal(oldClientToken(HASH), createHash("sha256").update(`rgs-client-v1:${HASH}`).digest("hex"));
  assert.ok(OLD_COOKIES_UNTIL > Date.UTC(2026, 10, 28));
  assert.ok(OLD_COOKIES_UNTIL <= Date.UTC(2027, 0, 1));
  // An old value is never read as a new one, so it is never renewed.
  assert.equal(readSession(KEY, "client", `north.${oldClientToken(HASH)}`, T0), null);
  assert.equal(renewedValue(KEY, "client", `north.${oldClientToken(HASH)}`, T0), null);
});

test("secret: the same choice the store's connection makes", () => {
  assert.equal(sharedSecret({ RGS_SECRET_KEY: " set ", DATABASE_URL: "postgres://a" }), "set");
  assert.equal(sharedSecret({ DATABASE_URL: "postgres://a" }), "postgres://a");
  assert.equal(sharedSecret({ POSTGRES_URL: "postgres://b" }), "postgres://b");
  assert.equal(sharedSecret({ NEON_DATABASE_URL: "postgres://c", NODE_ENV: "production" }), "postgres://c");
  assert.equal(sharedSecret({ X_POSTGRES_URL: "postgres://d", NODE_ENV: "production" }), "postgres://d");
  assert.equal(sharedSecret({ NODE_ENV: "production" }), null, "a demo: lib/auth.ts makes a key per process");
  assert.equal(sharedSecret({ NODE_ENV: "development" }), DEV_KEY);
});
